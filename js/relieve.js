// El terreno local y el mapa físico comparten la misma cuadrícula que la laguna.
// Las cotas del archivo ya están en metros sobre el nivel del mar.
const LagunaTerrain = (() => {
    'use strict';

    const clamp = (v, max) => Math.max(0, Math.min(max, v));
    const smooth = (v) => {
        const t = clamp(v, 1);
        return t * t * (3 - 2 * t);
    };

    // Los registros son centros de celda, con la primera fila al norte. Prolongar
    // el último centro hasta el borde permite consultar también las cuatro esquinas.
    function interpolate(grid, dem, lon, lat) {
        const { nx, ny, step, west, north } = grid;
        const x = clamp((lon - west) / step - 0.5, nx - 1);
        const y = clamp((north - lat) / step - 0.5, ny - 1);
        const i = Math.min(Math.floor(x), nx - 2), j = Math.min(Math.floor(y), ny - 2);
        const k = j * nx + i, a = x - i, b = y - j;
        return (1 - b) * ((1 - a) * dem[k] + a * dem[k + 1])
                 + b * ((1 - a) * dem[k + nx] + a * dem[k + nx + 1]);
    }

    function height(grid, dem, lon, lat) {
        if (!dem || dem.length !== grid.nx * grid.ny ||
            !(lon >= grid.west && lon <= grid.east && lat >= grid.south && lat <= grid.north)) return undefined;
        return interpolate(grid, dem, lon, lat);
    }

    function create(Cesium, grid, dem) {
        const { west, east, north, south } = grid;
        const tilingScheme = new Cesium.GeographicTilingScheme({
            numberOfLevelZeroTilesX: 2, numberOfLevelZeroTilesY: 1
        });
        const size = 65; // 64 intervalos. Las muestras de un nivel se repiten en el siguiente.
        const margin = 0.24;
        return new Cesium.CustomHeightmapTerrainProvider({
            width: size, height: size, tilingScheme,
            credit: 'Sabana de Bogotá · relieve local de ~280 m por celda',
            callback(x, y, level) {
                // La tesela geográfica inicial mide 180° por lado. Dividir por
                // potencias de dos conserva exactamente los vértices compartidos.
                const side = 180 / 2 ** level;
                const left = -180 + side * x, top = 90 - side * y;
                const right = left + side, bottom = top - side;
                const values = new Float32Array(size * size);
                if (left >= east + margin || right <= west - margin ||
                    top <= south - margin || bottom >= north + margin) return values;
                const delta = side / (size - 1);
                for (let row = 0; row < size; row++) {
                    const lat = top - delta * row;
                    // Fuera del área de datos la malla regresa gradualmente al
                    // elipsoide. Esta franja nunca se usa como cota de una sonda.
                    const fy = 1 - smooth(Math.max(south - lat, lat - north) / margin);
                    if (!fy) continue;
                    for (let col = 0; col < size; col++) {
                        const lon = left + delta * col;
                        const fx = 1 - smooth(Math.max(west - lon, lon - east) / margin);
                        if (fx) values[row * size + col] = fx * fy * interpolate(grid, dem, lon, lat);
                    }
                }
                return values;
            }
        });
    }

    // Tintas hipsométricas. El verde frío señala el fondo de la Sabana, el
    // ocre las laderas altas y los tonos claros las cumbres. No simulan usos del suelo.
    const inks = [
        [ 400,  32,  57,  58], [1800,  48,  87,  79], [2480,  67, 109,  96],
        [2540,  78, 130, 118], [2570, 123, 151, 117], [2660, 139, 155, 111],
        [2850, 106, 132,  95], [3150, 157, 149, 106], [3450, 192, 171, 127],
        [3800, 216, 205, 175], [4200, 243, 237, 217]
    ];

    function canvas(grid, dem, feather = false) {
        const { nx, ny, step } = grid;
        const map = document.createElement('canvas');
        map.width = nx;
        map.height = ny;
        const context = map.getContext('2d');
        const pixels = context.createImageData(nx, ny);
        const rgba = pixels.data;
        const spacing = 111320 * step;
        const at = (x, y) => dem[clamp(y, ny - 1) * nx + clamp(x, nx - 1)];
        for (let y = 0; y < ny; y++) {
            for (let x = 0; x < nx; x++) {
                const i = y * nx + x, h = dem[i];
                // Luz de atlas desde el noroeste. Al combinar dos escalas de
                // pendiente se leen tanto las cordilleras como sus quebradas.
                const w = at(x - 1, y), e = at(x + 1, y), n = at(x, y - 1), s = at(x, y + 1);
                const gx = (e - w + 0.18 * (at(x + 4, y) - at(x - 4, y))) / spacing;
                const gy = (s - n + 0.18 * (at(x, y + 4) - at(x, y - 4))) / spacing;
                const sun = (0.63 + 0.60 * gx + 0.49 * gy) / Math.sqrt(1 + gx * gx + gy * gy);
                const ridge = (h - (n + s + e + w) * 0.25) / spacing;
                const shade = Math.max(0.32, 1 + 0.84 * (sun - 0.63) + ridge * 1.15);
                let k = 1;
                while (k < inks.length - 1 && h > inks[k][0]) k++;
                const low = inks[k - 1], high = inks[k];
                const t = clamp((h - low[0]) / (high[0] - low[0]), 1);
                for (let c = 0; c < 3; c++) {
                    const tone = low[c + 1] + t * (high[c + 1] - low[c + 1]);
                    rgba[i * 4 + c] = tone * shade + (2 + 6 * c) * (1 - shade);
                }
                // Cesium extiende los píxeles del borde de una capa base al
                // resto del globo. Dejar ese borde transparente evita las estrías.
                rgba[i * 4 + 3] = feather ? 255 * smooth(Math.min(x, y, nx - 1 - x, ny - 1 - y) / 14) : 255;
            }
        }
        context.putImageData(pixels, 0, 0);
        return map;
    }

    function imagery(Cesium, grid, dem) {
        const map = canvas(grid, dem, true);
        return new Cesium.SingleTileImageryProvider({
            url: map.toDataURL('image/png'),
            tileWidth: map.width, tileHeight: map.height,
            rectangle: Cesium.Rectangle.fromDegrees(grid.west, grid.south, grid.east, grid.north),
            credit: 'Mapa físico de la Sabana · relieve sombreado'
        });
    }

    return { create, height, imagery, canvas };
})();
