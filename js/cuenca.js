// Una celda se moja cuando se supera el paso más bajo que la une a una de
// las semillas. Propagar esas cotas una sola vez da el mismo resultado que
// inundar toda la grilla desde cero en cada fotograma, también al retroceder.
const LagunaBasin = (() => {
    'use strict';
    const { DEM, FLOOD_FLOOR, FLOOD_SEEDS, WATERSHED, LEVEL_MIN, LEVEL_MAX, clamp } = Sabana;
    const { nx, ny } = DEM;
    const n = nx * ny;

    function inside(lon, lat) {
        let yes = false;
        for (let i = 0, j = WATERSHED.length - 1; i < WATERSHED.length; j = i++) {
            const [xi, yi] = WATERSHED[i], [xj, yj] = WATERSHED[j];
            if ((yi > lat) !== (yj > lat) && lon < (xj - xi) * (lat - yi) / (yj - yi) + xi) yes = !yes;
        }
        return yes;
    }

    function index(lon, lat) {
        const x = Math.floor((lon - DEM.west) / DEM.step);
        const y = Math.floor((DEM.north - lat) / DEM.step);
        return x < 0 || y < 0 || x >= nx || y >= ny ? -1 : y * nx + x;
    }

    function neighbors(i, fn) {
        if (i % nx) fn(i - 1);
        if ((i + 1) % nx) fn(i + 1);
        if (i >= nx) fn(i - nx);
        if (i < n - nx) fn(i + nx);
    }

    function entrances(dem) {
        const buckets = Array.from({length: LEVEL_MAX - FLOOD_FLOOR}, () => []);
        const seen = new Uint8Array(n);
        // Al visitar en orden de cota, el primer camino a cada celda ya es óptimo.
        let floor = 0;
        function offer(i) {
            if (i < 0 || seen[i]) return;
            seen[i] = 1;
            if (dem[i] < FLOOD_FLOOR || dem[i] >= LEVEL_MAX) return;
            if (!inside(DEM.west + (i % nx + 0.5) * DEM.step, DEM.north - (Math.floor(i / nx) + 0.5) * DEM.step)) return;
            buckets[Math.max(floor, dem[i] - FLOOD_FLOOR)].push(i);
        }
        for (const [lat, lon] of FLOOD_SEEDS) offer(index(lon, lat));
        for (; floor < buckets.length; floor++) {
            for (const i of buckets[floor]) neighbors(i, offer);
        }
        return buckets;
    }

    function create(dem) {
        if (!(dem instanceof Int16Array) || dem.length !== n) throw new Error('El modelo de la Sabana está incompleto.');
        const buckets = entrances(dem);
        const mask = new Uint8Array(n), edge = new Uint8Array(n);
        let cursor = 0, count = 0, delta = 1;
        let images, turn = 0;
        function mark(i) {
            edge[i] += delta;
        }
        function change(bucket) {
            count += delta * bucket.length;
            for (const i of bucket) {
                mask[i] = delta > 0 ? 1 : 0;
                mark(i);
                neighbors(i, mark);
            }
        }
        function compute(value) {
            const level = clamp(Math.round(value), LEVEL_MIN, LEVEL_MAX);
            const end = level === LEVEL_MIN ? 0 : level - FLOOD_FLOOR;
            delta = end >= cursor ? 1 : -1;
            while (cursor < end) change(buckets[cursor++]);
            while (cursor > end) change(buckets[--cursor]);
            return count;
        }
        // El margen de una celda solo sirve para que el relieve 3D recorte la
        // orilla. La sonda, la superficie y el atlas usan la máscara exacta.
        function draw() {
            if (!images) {
                images = [0, 1].map(() => {
                    const cv = document.createElement('canvas');
                    cv.width = nx; cv.height = ny;
                    const ctx = cv.getContext('2d');
                    const image = ctx.createImageData(nx, ny);
                    return { cv, ctx, image, pixels: new Uint32Array(image.data.buffer) };
                });
            }
            const {cv, ctx, image, pixels} = images[turn = 1 - turn];
            for (let i = 0; i < n; i++) pixels[i] = edge[i] ? 0xffffffff : 0xff000000;
            ctx.putImageData(image, 0, 0);
            return cv;
        }
        const isWet = (lon, lat) => !!mask[index(lon, lat)];
        return { dem, mask, isWet, index, compute, draw, get count() { return count; } };
    }
    return { create };
})();
