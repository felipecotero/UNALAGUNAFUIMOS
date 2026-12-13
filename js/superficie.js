'use strict';

// Capas georreferenciadas y material de la superficie en Cesium.
const LagunaSurface = (() => {
    const { DEM, PLANS, LAKE_CENTER, STOPS, CATASTRO, layerFor } = Sabana;
    // Cesium 1.117 omite todo el material si encuentra “slope” o “normalEC”
    // en la fuente y el proveedor no pidió normales de vértice.
    function terrainSource(provider) {
        const direct = provider.requestVertexNormals && provider.hasVertexNormals;
        const lighting = direct ? 'float tilt = materialInput.slope; float shade = 1.0;' : `
            vec3 pos = materialInput.positionToEyeEC;
            vec3 face = cross(dFdx(pos), dFdy(pos));
            vec3 up = mat3(czm_view) * normalize(absolute * vec3(1.0, 1.0, 1.0067395));
            face /= max(length(face), 1e-12);
            if (dot(face,up) < 0.0) face = -face;
            float tilt = acos(clamp(dot(face,up), 0.0, 1.0));
            float shade = clamp(1.0 + 0.88 * dot(face-up, czm_sunDirectionEC), 0.51, 1.33);`;
        return `
        uniform float u_mode;           // 0 = superposición, 1 = ancestral
        uniform float u_offset;         // altura elipsoidal - msnm
        uniform float u_lake;           // nivel de la laguna (msnm)
        uniform float u_snowLine;       // msnm (muy alto = sin nieve)
        uniform float u_contour;        // separación de curvas (0 = sin curvas)
        uniform vec4 u_contourColor;
        uniform vec3 u_origin;          // centro de la Sabana (ECEF) para el ruido
        uniform float u_timeline;       // 1 = la ciudad cambia con el tiempo
        uniform float u_year;           // año mostrado (huella urbana WSF 1985–2015)
        uniform sampler2D u_urban;      // año de urbanización por píxel (0 = nunca, n = 1984 + n)
        uniform vec4 u_urbanRect;       // oeste, sur, este, norte (grados)
        uniform vec4 u_planRect;        // plano histórico activo (no se pinta encima)

        float hash3(vec3 p) {
            p = fract(p * 0.3183099 + 0.1); p *= 17.0;
            return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
        }
        // ruido de valor en [-1, 1]
        float vnoise3(vec3 x) {
            vec3 i = floor(x), f = fract(x);
            f = f * f * (3.0 - 2.0 * f);
            float n = mix(mix(mix(hash3(i), hash3(i + vec3(1,0,0)), f.x), mix(hash3(i + vec3(0,1,0)), hash3(i + vec3(1,1,0)), f.x), f.y),
                          mix(mix(hash3(i + vec3(0,0,1)), hash3(i + vec3(1,0,1)), f.x), mix(hash3(i + vec3(0,1,1)), hash3(i + vec3(1,1,1)), f.x), f.y), f.z);
            return n * 2.0 - 1.0;
        }
        float fbm3(vec3 p) {
            float a = 0.5, s = 0.0;
            for (int i = 0; i < 4; i++) { s += a * vnoise3(p); p = p * 2.07 + 1.7; a *= 0.5; }
            return s * 1.6;
        }

        czm_material czm_getMaterial(czm_materialInput materialInput) {
            czm_material m = czm_getDefaultMaterial(materialInput);
            float h = materialInput.height - u_offset;
            vec3 absolute = (czm_inverseView * vec4(-materialInput.positionToEyeEC, 1.0)).xyz;
            vec3 world = absolute - u_origin;
            ${lighting}
            float nBig = fbm3(world / 3500.0);                 // manchas de paisaje
            float nMid = fbm3(world / 600.0 + 7.3);            // bosquetes, claros
            float nFine = vnoise3(world / 70.0);            // textura fina
            vec3 col = vec3(0.0);
            float alpha = 0.0;

            if (u_mode > 0.5) {
                // Llano: pastizales y juncales, más húmedo cerca del nivel del agua
                vec3 prado = mix(vec3(0.36, 0.47, 0.26), vec3(0.55, 0.56, 0.28), 0.5 + 0.5 * nBig);
                vec3 humedal = mix(vec3(0.24, 0.38, 0.26), vec3(0.14, 0.30, 0.25), 0.5 + 0.5 * nMid);
                float wet = (1.0 - smoothstep(u_lake + 5.0, u_lake + 45.0, h)) * (1.0 - smoothstep(0.03, 0.12, tilt));
                wet = max(wet, smoothstep(0.35, 0.6, nMid) * (1.0 - smoothstep(2560.0, 2620.0, h)) * 0.8);
                col = mix(prado, humedal, wet);
                // Bosque andino (robles, encenillos, alisos): laderas y bosquetes del llano
                vec3 bosque = mix(vec3(0.10, 0.22, 0.19), vec3(0.27, 0.39, 0.22), 0.5 + 0.5 * nMid);
                float forest = smoothstep(0.03, 0.14, tilt) + smoothstep(0.25, 0.5, nMid) * 0.7;
                forest *= 1.0 - smoothstep(3150.0, 3350.0, h + nBig * 80.0);
                col = mix(col, bosque, clamp(forest, 0.0, 1.0) * (1.0 - wet * 0.7));
                // Subpáramo y páramo (pajonales dorados con frailejones)
                vec3 paramo = mix(vec3(0.69, 0.58, 0.38), vec3(0.47, 0.51, 0.36), smoothstep(0.1, 0.6, nFine));
                float par = smoothstep(3150.0, 3400.0, h + nBig * 80.0);
                col = mix(col, paramo, par);
                // Roca desnuda en escarpes
                vec3 roca = mix(vec3(0.28, 0.27, 0.24), vec3(0.38, 0.36, 0.32), 0.5 + 0.5 * nFine);
                col = mix(col, roca, smoothstep(0.72, 1.0, tilt + nMid * 0.08) * 0.85);
                col *= 0.93 + 0.14 * (0.5 + 0.5 * nFine);
                alpha = 1.0;
            }

            // Bogotá en el tiempo: la huella urbana aparece o desaparece según el año
            if (u_timeline > 0.5) {
                vec3 wAbs = absolute;
                float lon = degrees(atan(wAbs.y, wAbs.x));
                float lat = degrees(atan(wAbs.z, length(wAbs.xy) * (1.0 - 0.00669438)));
                bool inPlan = lon > u_planRect.x && lon < u_planRect.z && lat > u_planRect.y && lat < u_planRect.w;
                vec2 uvU = vec2((lon - u_urbanRect.x) / (u_urbanRect.z - u_urbanRect.x), (lat - u_urbanRect.y) / (u_urbanRect.w - u_urbanRect.y));
                float code = (uvU.x > 0.0 && uvU.x < 1.0 && uvU.y > 0.0 && uvU.y < 1.0) ? texture(u_urban, uvU).r * 255.0 : 0.0;
                bool built = code > 0.5 && code < 31.5;
                bool builtByNow = built && (1984.0 + floor(code + 0.5)) <= u_year;
                if (inPlan) {
                    alpha = 0.0;                                  // se ve el plano histórico
                } else if (builtByNow && u_year <= 2015.0) {
                    // El ocre permite comparar la huella detectada en dos cortes.
                    col = mix(vec3(1.0, 0.79, 0.50), vec3(0.97, 0.53, 0.16), code / 31.0);
                    alpha = 0.60;
                } else if (u_mode > 0.5) {
                    if (builtByNow) alpha = 0.0;                  // la ciudad real aparece sobre el paisaje ancestral
                } else if (built && !builtByNow) {
                    // aún no construido: potreros y humedales de la Sabana
                    col = mix(vec3(0.36, 0.44, 0.20), vec3(0.47, 0.50, 0.26), 0.5 + 0.5 * nBig) * (0.9 + 0.2 * (0.5 + 0.5 * nFine));
                    alpha = 1.0;
                }
            }

            // Casquetes glaciares
            float snowEdge = u_snowLine + nBig * 90.0 + nFine * 15.0 - (1.0 - smoothstep(0.0, 0.5, tilt)) * 40.0;
            float snow = smoothstep(snowEdge - 25.0, snowEdge + 25.0, h) * (1.0 - smoothstep(0.85, 1.1, tilt));
            col = mix(col, vec3(0.93, 0.95, 0.98) * (0.94 + 0.06 * nFine), snow);
            alpha = max(alpha, snow);

            // Curvas de nivel con antialias
            if (u_contour > 0.0) {
                float d = mod(h, u_contour);
                d = min(d, u_contour - d);
                float w = fwidth(h) * 1.2 + 0.001;
                float line = (1.0 - smoothstep(0.0, w, d)) * (1.0 - smoothstep(u_contour * 0.45, u_contour, w));
                col = mix(col, u_contourColor.rgb, line * u_contourColor.a);
                alpha = max(alpha, line * u_contourColor.a);
            }
            m.diffuse = col * shade;
            m.alpha = alpha;
            return m;
        }`;
    }

    function create({Cesium: C, state, viewer, terrainOffset, satellite, baseMap, toast, caption, timeout}) {
        const { scene, imageryLayers } = viewer;
        const {globe} = scene;
        const layers = new Map();
        const rect = new C.Cartesian4();
        const material = new C.Material({
            fabric: {
                uniforms: {
                    u_mode: 0, u_offset: terrainOffset, u_lake: state.level, u_snowLine: 99999, u_contour: 0,
                    u_timeline: 0, u_year: 0, u_urban: 'data/wsf_year.png',
                    u_urbanRect: new C.Cartesian4(DEM.west, DEM.south, DEM.east, DEM.north),
                    u_planRect: rect, u_contourColor: new C.Color(1,1,1,1),
                    u_origin: C.Cartesian3.fromDegrees(LAKE_CENTER.lon, LAKE_CENTER.lat)
                },
                source: terrainSource(viewer.terrainProvider)
            },
            translucent:false,
            // Cada píxel codifica un año entero. Interpolar dos códigos
            // inventaría fechas en los bordes de la huella.
            minificationFilter:C.TextureMinificationFilter.NEAREST,
            magnificationFilter:C.TextureMagnificationFilter.NEAREST
        });
        let currentKey = '', active = false;
        async function load(key, requested) {
            const plan = PLANS[requested.plan];
            const entry = {layer:null, failed:false};
            layers.set(key,entry);
            try {
                const provider = await timeout(plan
                    ? C.SingleTileImageryProvider.fromUrl(plan.file, {
                        rectangle: C.Rectangle.fromDegrees(...plan.rect), credit: plan.credit
                    })
                    : C.ArcGisMapServerImageryProvider.fromUrl(CATASTRO + 'Ortho' + requested.ortho + '/MapServer', {
                        credit: 'Imagen ' + requested.ortho + ' · Catastro Bogotá',
                        rectangle:C.Rectangle.fromDegrees(-74.35,4.37,-73.94,4.93), maximumLevel:18
                    }), 12000);
                if (viewer.isDestroyed()) return;
                entry.layer = imageryLayers.addImageryProvider(provider);
                entry.layer.show = false;
                entry.layer.alpha = plan ? 0.99 : 1;
            } catch {
                entry.failed = true;
                if (active && currentKey === key) toast(plan
                    ? 'No se pudo cargar el plano. Prueba la vista 2D.'
                    : 'La ortofoto no está disponible. Se mantiene la huella urbana.');
            }
            if (!viewer.isDestroyed() && currentKey === key) sync();
        }
        function sync() {
            const info = layerFor(state);
            const plan = PLANS[info.plan], white = state.style === 'white';
            const key = plan ? 'plan' + info.plan : info.ortho ? 'foto' + info.ortho : '';
            currentKey = key;
            if (key && !layers.has(key)) load(key,info);
            const entry = layers.get(key);
            const show = !!entry?.layer;
            for (const [id, item] of layers) {
                if (item.layer) item.layer.show = key === id;
            }
            // Una base de relieve siempre queda bajo las fotografías. Para
            // la recreación del lago no se descargan teselas urbanas.
            const ancestral = state.style === 'ancestral';
            if (satellite) satellite.show = !white && (!ancestral || info.recent || !!info.urban);
            baseMap.show = !white;
            globe.baseColor = C.Color.fromCssColorString(white ? '#d6dfdf' : '#425e51');
            const u = material.uniforms;
            u.u_mode = ancestral ? 1 : 0;
            u.u_lake = state.level;
            u.u_snowLine = state.snow ? state.snowLine : 99999;
            u.u_contour = state.contours ? state.contourStep : 0;
            u.u_contourColor = C.Color.fromCssColorString(white ? '#516078' : '#fce4a3').withAlpha(0.64);
            u.u_timeline = !white && state.history ? 1 : 0;
            u.u_year = info.recent ? 3000 : info.urban;
            const [x,y,z,w] = plan && show ? plan.rect : [0,0,0,0];
            Object.assign(rect,{x,y,z,w});
            const needsMaterial = ancestral || state.snow || state.contours || (u.u_timeline && !info.recent);
            globe.material = needsMaterial ? material : undefined;
            if (active) {
                let note = STOPS[state.stop].source;
                if (white) note = 'Maqueta del relieve · Capas históricas ocultas';
                else if (!state.history) note = 'Capas históricas ocultas';
                else if (entry && !show && !entry.failed) note = plan ? 'Cargando plano…' : 'Cargando ortofoto de ' + info.ortho + '…';
                else if (plan && entry?.failed) note = 'Plano no disponible';
                else if (info.urban) {
                    note = 'Ocre · Huella hasta ' + info.urban + ' · DLR';
                    if (info.ortho && show) note += ' · Catastro ' + info.ortho;
                } else if (info.recent) note = satellite?.show ? 'Imagen satelital · La fecha varía según la zona' : 'Mapa físico · Sin imagen reciente';
                caption(note);
            }
            scene.requestRender();
        }
        return {
            sync,
            setActive(on) { active = on; if (on) sync(); },
            setLevel(h) { material.uniforms.u_lake = h; }
        };
    }
    return {create, terrainSource};
})();
