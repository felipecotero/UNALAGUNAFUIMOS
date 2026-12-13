// Por HTTP se leen los originales. El respaldo se pide solo por file: o si falla
// una grilla. Se regenera con python3 scripts/datos-locales.py al cambiar los datos.
const LagunaFiles = (() => {
    'use strict';

    const N = 400 * 420;
    let backup;

    async function unpack(key) {
        if (!backup) {
            backup = new Promise((resolve, reject) => {
                if (typeof LagunaArchive !== 'undefined') return resolve(LagunaArchive);
                const script = document.createElement('script');
                script.src = 'data/local.js';
                const timer = setTimeout(() => {
                    script.remove();
                    reject(new Error('Se agotó el tiempo de espera del respaldo local.'));
                }, 10000);
                script.onload = () => {
                    clearTimeout(timer);
                    script.remove();
                    if (typeof LagunaArchive === 'undefined') reject(new Error('Respaldo local incompleto.'));
                    else resolve(LagunaArchive);
                };
                script.onerror = () => {
                    clearTimeout(timer);
                    script.remove();
                    reject(new Error('No se pudo abrir data/local.js.'));
                };
                document.head.append(script);
            }).catch(error => { backup = null; throw error; });
        }
        const packed = (await backup)[key];
        const bytes = Uint8Array.from(atob(packed), c => c.charCodeAt(0));
        const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
        return new Uint8Array(await new Response(stream).arrayBuffer());
    }

    async function read(url, decode, restore) {
        if (location.protocol !== 'file:') {
            const controller = new AbortController();
            const timer = setTimeout(() => controller.abort(), 6000);
            try {
                const remote = await fetch(url, { signal: controller.signal });
                if (!remote.ok) throw new Error('HTTP ' + remote.status);
                return await decode(await remote.arrayBuffer());
            } catch (error) {
                console.warn('Se usará la copia local de ' + url, error);
            } finally {
                clearTimeout(timer);
            }
        }
        return restore();
    }

    function checkHeights(grid) {
        if (grid.some(h => h <= 0 || h >= 5000) || !grid.some(h => h < 2540) || !grid.some(h => h > 3200)) {
            throw new Error('El relieve no corresponde al intervalo de cotas de la Sabana.');
        }
        return grid;
    }

    function elevation() {
        return read('data/sabana_dem.bin', buffer => {
            if (buffer.byteLength !== 2 * N) throw new Error('Tamaño incorrecto del modelo de elevación.');
            const view = new DataView(buffer);
            const heights = new Int16Array(N);
            for (let i = 0; i < N; i++) heights[i] = view.getInt16(2 * i, true);
            return checkHeights(heights);
        }, async () => {
            const bytes = await unpack('deltas');
            if (bytes.length !== 2 * N) throw new Error('Respaldo de relieve incompleto.');
            const heights = new Int16Array(N);
            for (let i = 0; i < N; i++) {
                // Deshacer el zigzag y sumar la cota de la fila anterior.
                const word = bytes[i] | (bytes[i + N] << 8);
                const delta = (word >>> 1) ^ -(word & 1);
                heights[i] = (i < 400 ? 0 : heights[i - 400]) + delta;
            }
            return checkHeights(heights);
        });
    }

    function checkUrban(grid) {
        if (grid.length !== 2000 * 2100 || !grid.includes(0) || !grid.includes(1) || !grid.includes(31) || grid.some(n => n > 31)) {
            throw new Error('Códigos WSF inválidos. Se esperaba una grilla de 1985 a 2015.');
        }
        return grid;
    }

    function readUrban() {
        return read('data/wsf_year.png', async buffer => {
            const url = URL.createObjectURL(new Blob([buffer], { type: 'image/png' }));
            try {
                const img = new Image();
                img.src = url;
                await img.decode();
                if (img.naturalWidth !== 2000 || img.naturalHeight !== 2100) throw new Error('Dimensiones WSF incorrectas.');
                const canvas = document.createElement('canvas');
                canvas.width = img.naturalWidth;
                canvas.height = img.naturalHeight;
                const ctx = canvas.getContext('2d');
                ctx.drawImage(img, 0, 0);
                const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
                const codes = new Uint8Array(canvas.width * canvas.height);
                for (let i = 0; i < codes.length; i++) codes[i] = pixels[4 * i];
                return checkUrban(codes);
            } finally {
                URL.revokeObjectURL(url);
            }
        }, async () => checkUrban(await unpack('urban')));
    }

    // El atlas y el vuelo consultan los mismos códigos, ya validados.
    let loaded;
    function urban() {
        loaded ??= readUrban().catch(error => { loaded = null; throw error; });
        return loaded;
    }

    function paintUrban(codes, year, rgba, overPhoto) {
        const threshold = year - 1984;
        for (let i = 0; i < codes.length; i++) {
            const v = codes[i];
            if (!v) continue;
            const p = i * 4;
            if (v <= threshold) {
                rgba[p] = 255; rgba[p+1] = 223 - 1.45 * v; rgba[p+2] = 159 - 2.5 * v;
                rgba[p+3] = overPhoto ? 186 : 244;
            } else if (overPhoto) {
                // Cubrir los barrios posteriores al corte sin datar edificios.
                rgba[p] = 108; rgba[p+1] = 127; rgba[p+2] = 87; rgba[p+3] = 245;
            }
        }
    }

    function urbanCanvas(codes,year,overPhoto=false) {
        const cv = document.createElement('canvas');
        cv.width = 2000; cv.height = 2100;
        const c = cv.getContext('2d');
        const img = c.createImageData(cv.width, cv.height);
        paintUrban(codes,year,img.data,overPhoto);
        c.putImageData(img,0,0);
        return cv;
    }
    return { elevation, urban, urbanCanvas, paintUrban };
})();
