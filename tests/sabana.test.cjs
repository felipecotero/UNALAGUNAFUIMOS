'use strict';

// Node 20 o superior. Ejecutar con node --test tests/sabana.test.cjs
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { pathToFileURL, fileURLToPath } = require('node:url');

const root = path.resolve(__dirname, '..');
const read = name => fs.readFileSync(path.join(root, name), 'utf8');
const context = vm.createContext({
    URL, Int16Array, Uint8Array, Blob, Response, DecompressionStream, atob, location: {protocol: 'file:'}
});
for (const file of ['js/sabana.js', 'js/cuenca.js', 'js/relieve.js', 'js/archivos.js', 'data/local.js']) {
    vm.runInContext(read(file), context, {filename:file});
}
const {Sabana, LagunaBasin, LagunaTerrain, LagunaFiles} =
    vm.runInContext('({Sabana, LagunaBasin, LagunaTerrain, LagunaFiles})', context);
const {DEM, STOPS, PLANS, LEVEL_MIN, LEVEL_MAX, FLOOD_SEEDS, FLOOD_FLOOR, WATERSHED} = Sabana;
const {nx, ny, west, north, step} = DEM;
const raw = fs.readFileSync(path.join(root, DEM.url));
const dem = Int16Array.from({length:nx*ny}, (_, i) => raw.readInt16LE(i*2));

test('el respaldo local reproduce las cotas originales y la serie urbana completa', async () => {
    assert.equal(raw.length, nx*ny*2);
    const [elevation, urban] = await Promise.all([LagunaFiles.elevation(), LagunaFiles.urban()]);
    assert.deepEqual(elevation, dem);
    assert.equal(urban.length, 2000*2100);
    assert.deepEqual([...new Set(urban)].sort((a,b) => a-b), Array.from({length:32}, (_, i) => i));
});

test('las paradas recorren el tiempo en orden y cada plano contiene su encuadre central', () => {
    const indices = new Set();
    for (let h = LEVEL_MAX; h >= LEVEL_MIN; h--) indices.add(Sabana.linkedStop(h));
    assert.deepEqual([...indices], Array.from(STOPS.keys()));
    assert.equal(new Set(STOPS.map(d => d.key)).size, STOPS.length);
    for (const [stop, d] of STOPS.entries()) {
        const [lon,lat,km] = d.frame;
        assert.ok(km > 0 && Number.isFinite(LagunaTerrain.height(DEM,dem,lon,lat)), d.key);
        assert.ok(d.level >= LEVEL_MIN && d.level <= LEVEL_MAX);
        const layer = Sabana.layerFor({stop, year:d.urban, style:d.style, history:true});
        assert.equal(layer.plan, d.plan ?? null);
        if (layer.plan) {
            const [w,s,e,n] = PLANS[layer.plan].rect;
            assert.ok(w < lon && lon < e && s < lat && lat < n, d.key);
        }
    }
});

test('la ortofoto nunca se adelanta al año elegido y la huella urbana termina en 2015', () => {
    for (let year = 1985; year <= 2017; year++) {
        const stop = STOPS.findIndex(d => d.urban === Math.min(year,2015) || (d.urban === 1985 && year < 2015));
        const {urban, ortho} = Sabana.layerFor({stop, year, history:true, style:'sat'});
        assert.equal(urban, Math.min(2015,year));
        assert.equal(ortho, [2017,2015,2014,2010,2009,2007,2004,1998].find(y => y <= year) ?? null);
    }
});

test('cada centro de celda devuelve su índice y altura de norte a sur', () => {
    const basin = LagunaBasin.create(dem);
    for (let i = 0; i < dem.length; i++) {
        const x = west + (i % nx + 0.5)*step, y = north - (Math.floor(i/nx) + 0.5)*step;
        assert.equal(basin.index(x,y), i);
        assert.ok(Math.abs(LagunaTerrain.height(DEM,dem,x,y) - dem[i]) < 1e-6);
    }
    assert.equal(LagunaTerrain.height(DEM,dem,west-step,north), undefined);
    assert.equal(basin.index(west,north+step), -1);
    const mid = (dem[0] + dem[1] + dem[nx] + dem[nx+1])/4;
    assert.ok(Math.abs(LagunaTerrain.height(DEM,dem,west+step,north-step) - mid) < 1e-6);
});

// Referencia independiente: calcular el interior del polígono y llenar desde
// las semillas por los cuatro vecinos, sin conservar resultados de otra cota.
function referenceFlood() {
    const allowed = Uint8Array.from(dem, (h, i) => {
        if (h < FLOOD_FLOOR || h >= LEVEL_MAX) return 0;
        const lon = west + (i % nx + 0.5)*step, lat = north - (Math.floor(i/nx)+0.5)*step;
        let crossings = 0;
        for (let j = 0; j < WATERSHED.length; j++) {
            const [x0,y0] = WATERSHED[j], [x1,y1] = WATERSHED[(j+1) % WATERSHED.length];
            if ((y0 > lat) !== (y1 > lat) && x0 + (lat-y0)*(x1-x0)/(y1-y0) > lon) crossings++;
        }
        return crossings % 2;
    });
    const mask = Buffer.alloc(dem.length), queue = new Uint32Array(dem.length);
    return level => {
        mask.fill(0);
        let count = 0;
        function add(i) {
            if (!allowed[i] || mask[i] || dem[i] >= level) return;
            mask[i] = 1;
            queue[count++] = i;
        }
        for (const [lat,lon] of FLOOD_SEEDS) add(Math.floor((north-lat)/step)*nx + Math.floor((lon-west)/step));
        for (let head = 0; head < count; head++) {
            const i = queue[head];
            if (i % nx > 0) add(i-1);
            if (i % nx < nx-1) add(i+1);
            add(i-nx);
            add(i+nx);
        }
        return {count, mask};
    };
}

test('la inundación incremental coincide celda por celda en las 261 cotas, al subir y bajar', () => {
    const reference = referenceFlood(), basin = LagunaBasin.create(dem);
    const levels = Array.from({length:LEVEL_MAX - LEVEL_MIN + 1}, (_, i) => LEVEL_MIN + i);
    assert.equal(levels.length, 261);
    for (const h of [...levels, ...levels.reverse(), LEVEL_MAX, LEVEL_MIN, Sabana.LEVEL_DEFAULT]) {
        const {count, mask} = reference(h);
        assert.equal(basin.compute(h), count, 'Cota ' + h);
        assert.ok(mask.equals(basin.mask), 'Máscara a ' + h + ' m');
    }
});

test('la página encuentra los recursos locales y los identificadores de sus controles', () => {
    const html = read('v3/index.html');
    const base = new URL(html.match(/<base\s+href="([^"]+)"/)?.[1] ?? '', pathToFileURL(path.join(root, 'v3/index.html')));
    const ids = Array.from(html.matchAll(/\bid="([^"]+)"/g), m => m[1]);
    assert.equal(new Set(ids).size, ids.length, 'Identificadores repetidos');
    const assets = [...Sabana.TRACKS.map(t => t.src), ...Object.values(PLANS).map(p => p.file),
                    DEM.url, 'data/wsf_year.png', 'waterNormals.jpg', 'data/local.js'];
    for (const [,url] of html.matchAll(/<(?:script|img|link)\b[^>]*?\b(?:src|href)="([^"]+)"/g)) assets.push(url);
    for (const asset of new Set(assets)) {
        const url = new URL(asset, base);
        if (url.protocol !== 'file:') continue;
        const file = fileURLToPath(url);
        assert.ok(fs.statSync(file).size > 0, asset);
        if (!file.endsWith('.js')) continue;
        const source = fs.readFileSync(file, 'utf8');
        new vm.Script(source, {filename:file});
        for (const [,id] of source.matchAll(/(?:\$|\bclick|\btext)\(\s*['"]([\w-]+)['"]\s*[,)]/g)) {
            assert.ok(ids.includes(id), asset + ' referencia #' + id);
        }
    }
});

test('las capas del globo funcionan también en terrenos sin normales de vértice', () => {
    const terrainSource = vm.runInContext(read('js/superficie.js') + '\nLagunaSurface.terrainSource', context);
    for (const requestVertexNormals of [false, true]) {
        for (const hasVertexNormals of [false, true]) {
            const shader = terrainSource({requestVertexNormals, hasVertexNormals});
            // Cesium 1.117 busca ambos términos en todo el código del material.
            assert.equal(/slope|normalEC/.test(shader), requestVertexNormals && hasVertexNormals);
            assert.doesNotMatch(shader, /sampler2D/);
            assert.match(shader, /czm_getMaterial/);
        }
    }
});

test('los enlaces conservan las siete paradas, el agua, el año y los mapas compatibles', () => {
    const root = 'https://example.org/proyecto/v3/?anterior=1#rastro';
    for (const [stop,d] of STOPS.entries()) {
        const state = {stop,year:d.urban || 1985,level:d.level};
        const link = new URL(Sabana.stopUrl(root,state,true));
        assert.equal(link.hash,'');
        assert.equal(link.searchParams.has('anterior'),false);
        assert.equal(Sabana.route(link.searchParams).stop,stop);
        const reference = d.plan === 1816 ? 1938 : 1816;
        const shared = {...state,level:2592,year:d.urban === 1985 ? 2009 : state.year,reference,compare:true};
        const result = Sabana.route(new URL(Sabana.stopUrl(root,shared,false)).searchParams);
        for (const field of ['stop','level','year','reference']) assert.equal(result[field],shared[field],field);
        assert.ok(result.atlas);
    }
    const parse = query => Sabana.route(new URLSearchParams(query));
    assert.equal(parse('epoca=1938&comparar=1938').reference,null);
    assert.equal(parse('epoca=hoy&comparar=2015').reference,null);
    assert.equal(parse('epoca=1791&comparar=1938').reference,1938);
    assert.equal(parse('epoca=2015&anio=2017&vista=2d').year,2015);
    assert.equal(parse('epoca=2015&anio=2017').year,2017);
    assert.equal(parse('epoca=1985&anio=2100').year,1985);
    const invalid = parse('epoca=abcd&agua=9999&comparar=2016');
    assert.equal(invalid.stop,0);
    assert.equal(invalid.level,STOPS[0].level);
    assert.equal(invalid.reference,null);
});

test('la huella urbana aplica los mismos años en el atlas y sobre la foto aérea', () => {
    const codes = Uint8Array.from([0,1,7,15,31]);
    for (let year = 1985; year <= 2015; year++) {
        for (const photo of [true,false]) {
            const raster = new Uint8ClampedArray(4 * codes.length);
            LagunaFiles.paintUrban(codes,year,raster,photo);
            for (const [i,code] of codes.entries()) {
                const built = code > 0 && code + 1984 <= year;
                assert.equal(raster[4*i] === 255,built);
                assert.equal(raster[4*i+3] !== 0,built || (photo && !!code));
            }
        }
    }
});

test('la entrada principal conserva el enlace completo al abrir V3 y la copia local', () => {
    const html = read('index.html');
    const script = html.match(/<script>([\s\S]+?)<\/script>/)[1];
    for (const protocol of ['https:','file:']) {
        let output;
        const search = '?epoca=1791&comparar=1938&vista=2d';
        const hash = '#viaje';
        const location = {protocol,search,hash,replace(value) { output=value; }};
        vm.runInNewContext(script,{location});
        assert.equal(output,(protocol === 'https:' ? './v3/' : './v3/index.html') + search + hash);
    }
    const route = /UNALAGUNAFUIMOS\/(SUBPRODUCTOS[^"]+)/;
    const image = html.match(route)[1];
    assert.ok(fs.statSync(path.join(root,decodeURIComponent(image))).size > 0);
});

test('un plano que termina de cargar tarde no desplaza la época elegida en 3D', async () => {
    const visible = new Set();
    let pending, finishPlan, note;
    const map = vm.runInNewContext(read('js/superficie.js') + '\nLagunaSurface', {
        Sabana, setTimeout(fn) { pending = fn; return fn; },
        clearTimeout(fn) { if (fn === pending) pending = null; },
        LagunaFiles:{
            urban:async () => [1, 31],
            urbanCanvas:(_, year) => ({width:2000,height:2100,year})
        }
    });
    const Cesium = {
        Color:class {static fromCssColorString(){return new this();} withAlpha(){return this;}},
        Cartesian3:{fromDegrees(){}}, Cartesian4:class {},
        Rectangle:{fromDegrees:(...rect)=>rect},
        Material:class {constructor({fabric}) {this.uniforms=fabric.uniforms;}},
        SingleTileImageryProvider:class {static fromUrl(){return new Promise(r=>{finishPlan=r;});}},
        ArcGisMapServerImageryProvider:{fromUrl:async ()=>({photo:true})}
    };
    const viewer = {
        terrainProvider:{}, isDestroyed:()=>false, scene:{globe:{},requestRender(){}},
        imageryLayers:{
            addImageryProvider(provider) {
                const layer = {provider,show:true};
                visible.add(layer);
                return layer;
            },
            remove(item){visible.delete(item);},
            raiseToTop(item){assert.ok(visible.has(item));}
        }
    };
    const state = {stop:2,level:2540,history:true,style:'ancestral'};
    const surface = map.create({Cesium,state,viewer,terrainOffset:0,satellite:{},baseMap:{},toast:assert.fail,
        caption:s=>{note=s;}, timeout:p=>p});
    surface.setActive(true);
    assert.match(note,/Cargando plano/);
    Object.assign(state,{stop:4,year:1985,style:'sat'});
    surface.sync();
    finishPlan({plan:true});
    await new Promise(r=>setImmediate(r));
    assert.match(note,/1985/);
    const shown = () => [...visible].filter(layer=>layer.show);
    assert.equal(shown().length,1);
    assert.equal((await shown()[0].provider.requestImage()).year,1985);
    state.year=1990;
    surface.sync();
    assert.equal(typeof pending,'function');
    state.stop=6;
    surface.sync();
    assert.equal(pending,null);
    assert.equal(shown().length,0);
    state.stop=2;
    state.style='ancestral';
    surface.sync();
    assert.deepEqual(shown().map(l=>l.provider.plan),[true]);
    assert.equal(viewer.scene.globe.material.uniforms.u_planRect.x,PLANS[1816].rect[0]);
});

test('por HTTPS se puede entrar sin volver a descargar las dos grillas', async () => {
    const html = read('v3/index.html');
    const files = Array.from(html.matchAll(/<script defer src="([^"?]+)/g),m => m[1]);
    assert.ok(files.includes('data/local.js'));
    assert.ok(files.indexOf('data/local.js') < files.indexOf('js/archivos.js'));
    const scope = vm.createContext({location:{protocol:'https:'},Int16Array,Uint8Array,Blob,Response,
        DecompressionStream,atob,fetch:()=>assert.fail('Solicitud de red innecesaria')});
    const loaders = vm.runInContext(read('data/local.js') + '\n' + read('js/archivos.js') + '\nLagunaFiles',scope);
    const [heights,wsf] = await Promise.all([loaders.elevation(),loaders.urban()]);
    assert.deepEqual(heights,dem);
    assert.equal(wsf.length,4200000);
});

test('una respuesta vacía obliga a reintentar el original sin caché', async () => {
    const requested = [];
    const scope = vm.createContext({
        location:{protocol:'https:'},Int16Array,AbortController,setTimeout,clearTimeout,
        async fetch(url,opts) {
            requested.push(opts.cache);
            return new Response(requested.length === 1 ? new Uint8Array(0) : raw);
        }
    });
    const loaders = vm.runInContext(read('js/archivos.js')+'\nLagunaFiles',scope);
    assert.deepEqual(await loaders.elevation(),dem);
    assert.deepEqual(requested,['default','reload']);
});
