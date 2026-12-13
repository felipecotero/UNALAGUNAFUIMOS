// Luz de la laguna. Las distancias de los dos trazadores están en metros.
// El espejo consulta el relieve local y la atmósfera termina en la profundidad de la escena.
const LagunaOptics = (() => {
    'use strict';

    const profiles = {
        low:    { scale: 0.25, cloud: 10, mist: 5,  light: 0, reflection: 0  },
        medium: { scale: 0.40, cloud: 20, mist: 9,  light: 1, reflection: 14 },
        high:   { scale: 0.60, cloud: 34, mist: 15, light: 3, reflection: 26 }
    };

    function textureCanvas(width, height, fill) {
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        const pixels = ctx.createImageData(width, height);
        fill(pixels.data);
        ctx.putImageData(pixels, 0, 0);
        return canvas;
    }

    // Dos canales lineales para mantener las cotas, incluidos los cerros de más de
    // 3000 m. La interpolación bilineal se conserva al decodificar 4080·R + 15·G.
    function elevationTexture({ nx, ny }, heights) {
        return textureCanvas(nx, ny, (data) => {
            for (let i = 0; i < heights.length; i++) {
                const h = Math.min(4095, Math.max(0, heights[i]));
                data[4 * i] = h >> 4;
                data[4 * i + 1] = (h & 15) * 17;
                data[4 * i + 3] = 255;
            }
        });
    }

    // Ruido 3D periódico. Cada texel contiene dos planos vecinos del volumen.
    // El borde repetido permite interpolar sin costuras incluso con CLAMP_TO_EDGE.
    function weatherTexture() {
        const field = new Uint8Array(128 * 128);
        let seed = 9079;
        for (let i = 0; i < field.length; i++) {
            seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
            field[i] = seed >>> 24;
        }
        const at = (x, y) => field[(y & 127) * 128 + (x & 127)];
        return textureCanvas(129, 129, (data) => {
            for (let y = 0; y <= 128; y++) {
                for (let x = 0; x <= 128; x++) {
                    const i = 4 * ((128 - y) * 129 + x);
                    data[i] = at(x, y);
                    data[i + 1] = at(x + 37, y + 17);
                    data[i + 3] = 255;
                }
            }
        });
    }

    // El reflejo, las nubes y su sombra usan el mismo campo de densidad.
    const weather = `
        uniform sampler2D u_weather;
        uniform float u_time;
        uniform float u_cloud;
        uniform float u_mist;
        uniform vec3 u_sunColor;

        float noiseAt(vec3 p) {
            vec3 cell = floor(p);
            vec3 f = fract(p);
            f = f * f * (3.0 - 2.0 * f);
            vec2 xy = mod(cell.xy + vec2(37.0, 17.0) * cell.z, 128.0) + f.xy;
            vec2 pair = texture(u_weather, (xy + 0.5) / 129.0).rg;
            return mix(pair.r, pair.g, f.z);
        }

        vec3 cloudPosition(vec2 xy, float height) {
            vec2 wind = vec2(6.2, 1.7) * u_time;
            return vec3((xy - wind) / vec2(3650.0, 2750.0), (height - 3900.0) / 960.0);
        }

        float cloudBase(vec3 p) {
            float bank = noiseAt(p * vec3(0.22, 0.22, 0.14) + 0.7);
            return 0.44 * noiseAt(p) + 0.24 * noiseAt(p * 2.08 + 5.3) + 0.26 * bank + 0.03;
        }

        float cover(float n) {
            float threshold = 0.97 - 0.68 * u_cloud;
            return smoothstep(threshold - 0.075, threshold + 0.14, n) * smoothstep(0.0, 0.18, u_cloud);
        }
    `;

    const water = weather + `
        uniform sampler2D mask;
        uniform sampler2D dem;
        uniform sampler2D normalMap;
        uniform float u_level;
        uniform float u_glare;
        uniform float u_raySteps;
        uniform vec3 u_skyZenith;
        uniform vec3 u_skyHorizon;
        uniform vec2 u_extent;
        uniform vec2 u_anchor;

        float elevation(vec2 uv) {
            return dot(texture(dem, uv).rg, vec2(4080.0, 15.0));
        }

        // Rayo especular en coordenadas este/norte/arriba. Se avanza con pasos
        // cortos junto a la orilla y más largos en las montañas lejanas.
        // RGB estima el color de la ladera y A su cobertura del cielo.
        vec4 ridgeRay(vec2 uv, vec3 ray, vec3 sun, vec3 horizon, float spread) {
            if (u_raySteps < 1.0 || ray.z > 0.48) return vec4(0.0);
            float hit = 0.0;
            float d = 0.0;
            float h = 0.0;
            vec2 point = uv;
            for (int j = 0; j < 26; j++) {
                if (float(j) >= u_raySteps) break;
                float s = float(j) / (u_raySteps - 1.0);
                float t = 165.0 + s * (4800.0 + 21600.0 * s);
                float rayH = u_level + t * (max(ray.z, 0.0) + t / 12742000.0);
                vec2 pos = uv + ray.xy * t / u_extent;
                if (rayH > 4100.0 || any(lessThan(pos, vec2(0.0))) || any(greaterThan(pos, vec2(1.0)))) break;
                float ground = elevation(pos);
                if (ground <= u_level) continue;
                // Las pequeñas ondas abren un cono de reflexión. Repartir su
                // cobertura entre laderas evita saltos al cambiar de silueta.
                float feather = 3.0 + spread * t;
                float a = smoothstep(-feather, feather, ground - rayH)
                        * smoothstep(0.0, 9.0, ground - u_level)
                        * (1.0 - smoothstep(18600.0, 27000.0, t));
                if (a > hit) {
                    float portion = (a - hit) / a;
                    d = mix(d, t, portion);
                    h = mix(h, ground, portion);
                    point = mix(point, pos, portion);
                    hit = a;
                }
                if (hit > 0.99) break;
            }
            if (hit <= 0.0) return vec4(0.0);
            vec2 dh = vec2(elevation(point + vec2(280.0 / u_extent.x, 0.0)),
                           elevation(point + vec2(0.0, 280.0 / u_extent.y))) - h;
            vec3 slope = normalize(vec3(-dh, 280.0));
            vec3 hill = mix(vec3(0.055, 0.135, 0.115), vec3(0.35, 0.35, 0.28), smoothstep(2980.0, 3800.0, h));
            hill *= 0.45 + 0.75 * max(0.0, dot(sun, slope));
            float clarity = exp(-d * (0.000035 + 0.000082 * u_mist));
            return vec4(mix(horizon, hill, clarity), hit * (1.0 - smoothstep(0.32, 0.48, ray.z)));
        }

        czm_material czm_getMaterial(czm_materialInput mi) {
            czm_material m = czm_getDefaultMaterial(mi);
            vec2 st = mi.st;
            vec2 metres = (st - u_anchor) * u_extent;
            float footprint = length(fwidth(metres));
            float wet = smoothstep(0.30, 0.70, texture(mask, st).r);
            if (wet <= 0.001) { m.alpha = 0.0; return m; }

            float depth = max(u_level - elevation(st), 0.0);
            vec3 V = normalize(mi.positionToEyeEC);
            vec3 up = normalize(mi.normalEC);
            vec3 east = normalize(cross(mat3(czm_view) * vec3(0.0, 0.0, 1.0), up));
            vec3 north = cross(up, east);
            mat3 basis = mat3(east, north, up);
            vec3 sunEC = normalize(czm_sunDirectionEC);
            vec3 sun = vec3(dot(east, sunEC), dot(north, sunEC), dot(up, sunEC));
            float sunUp = smoothstep(-0.025, 0.07, sun.z);
            float daylight = 0.16 + 0.84 * smoothstep(-0.08, 0.36, sun.z);

            // El tamaño proyectado de cada onda decide su contribución.
            // Así no parpadea la superficie en el vuelo ni al mirar al horizonte.
            float fine = 1.0 - smoothstep(0.12, 2.2, footprint);
            float broad = 1.0 - smoothstep(1.8, 18.0, footprint);
            vec2 wind = u_time * vec2(0.63, 0.22);
            vec2 capillary = vec2(0.0);
            if (fine > 0.0) {
                vec2 a = texture(normalMap, fract((metres - wind) / 95.0)).rg;
                vec2 b = texture(normalMap, fract((metres.yx + wind * 0.61) / 64.0)).gr;
                capillary = (a - 0.5) + 0.68 * (b - 0.5);
            }
            vec2 ripple = texture(normalMap, fract((metres - wind * 2.3) / 690.0)).rg - 0.5;
            vec2 swell = texture(normalMap, fract((metres + wind * 4.1) / 22000.0)).rg - 0.5;
            vec2 tilt = capillary * (0.41 * fine) + ripple * (0.42 * broad) + swell * 0.095;
            vec3 N = normalize(basis * vec3(tilt, 1.0));
            float cosV = clamp(dot(N, V), 0.0, 1.0);
            float fresnel = 0.0204 + 0.9796 * pow(1.0 - cosV, 5.0);
            vec3 R = reflect(-V, N);
            vec3 ray = vec3(dot(R, east), dot(R, north), dot(R, up));
            vec3 sky = mix(u_skyHorizon, u_skyZenith, sqrt(clamp(ray.z, 0.0, 1.0)));
            float direct = 1.0;
            if (u_cloud > 0.0 && u_raySteps > 0.0) {
                vec2 p = metres + ray.xy * ((3900.0 - u_level) / max(ray.z, 0.045));
                float cloud = cover(cloudBase(cloudPosition(p, 3900.0)));
                sky = mix(sky, u_sunColor, cloud * 0.60);
                direct -= 0.85 * cloud;
            }
            float spread = 0.008 + 0.016 * broad + 0.009 * fine;
            vec4 hill = ridgeRay(st, ray, sun, u_skyHorizon, spread);
            sky = mix(sky, hill.rgb, hill.a);
            direct *= 1.0 - hill.a;

            // Extinción distinta por canal en los bajos y luz solar sobre el agua.
            vec3 shallow = vec3(0.17, 0.46, 0.40);
            vec3 deep = vec3(0.022, 0.137, 0.18);
            vec3 body = mix(deep, shallow, exp(-depth / vec3(4.0, 9.0, 12.0)));
            body *= (0.34 + 0.66 * daylight) * (1.0 + 0.35 * swell.x);
            float sr = clamp(dot(R, sunEC), 0.0, 1.0);
            vec3 spark = u_sunColor * (4.0 * pow(sr, 950.0) + 0.25 * pow(sr, 65.0));
            vec3 col = mix(body, sky * daylight, fresnel) + spark * direct * u_glare * sunUp;

            float shore = (1.0 - smoothstep(0.1, 1.9, depth)) * fine;
            float crest = length(capillary) + 0.10 * sin(depth * 3.2 - u_time * 2.1);
            float foam = shore * smoothstep(0.13, 0.29, crest);
            col = mix(col, vec3(0.82, 0.93, 0.92) * daylight, foam * 0.68);
            float alpha = 0.96 - 0.63 * exp(-depth / 2.8);
            m.diffuse = vec3(0.0);
            m.specular = 0.0;
            m.emission = col;
            m.alpha = max(alpha, max(fresnel, foam) * 0.96) * wet;
            return m;
        }
    `;

    function marchShader(profile) {
        return weather + `
            uniform sampler2D depthTexture;
            uniform mat4 u_toLocal;
            uniform vec3 u_eye;
            uniform vec3 u_up;
            uniform vec3 u_skyColor;
            uniform float u_logDepth;
            in vec2 v_textureCoordinates;

            const float R = 6371000.0;
            const int CLOUD_STEPS = ${profile.cloud};
            const int MIST_STEPS = ${profile.mist};
            const int LIGHT_STEPS = ${profile.light};

            // Segmento del rayo dentro de la esfera de radio R+h. Se conserva
            // precisión cerca de las orillas evitando restar dos radios de la Tierra.
            vec2 span(float h, float b, float endT) {
                float c = (u_eye.z - h) * (2.0 * R + u_eye.z + h);
                float delta = b * b - c;
                if (delta <= 0.0) return vec2(endT);
                float q = -b + (b < 0.0 ? sqrt(delta) : -sqrt(delta));
                float t = c / q;
                return clamp(vec2(min(q, t), max(q, t)), 0.0, endT);
            }

            float heightAt(float t, float b) {
                float radius = R + u_eye.z;
                return u_eye.z + t * (2.0 * b + t) / (2.0 * radius + t * b / radius);
            }

            float cloudProfile(float h) {
                return smoothstep(3270.0, 3600.0, h) * (1.0 - smoothstep(3970.0, 4700.0, h));
            }

            float extinction(vec2 xy, float h, bool cloud, float stride) {
                if (cloud) {
                    float profile = cloudProfile(h);
                    vec3 p = cloudPosition(xy, h);
                    float n = cloudBase(p);
                    // Cuando un paso abarca varios kilómetros, las octavas
                    // finas producirían un patrón de puntos sobre el horizonte.
                    float detail = 1.0 - smoothstep(185.0, 1100.0, stride);
                    // Separar las dos octavas finas y girarlas evita que coincidan
                    // los ejes del ruido al mirar desde el nivel del agua.
                    p.xy = mat2(0.8, -0.6, 0.6, 0.8) * p.xy;
                    if (CLOUD_STEPS > 10 && detail > 0.0) n += detail * 0.165 * (noiseAt(p * 5.71 + 2.7) - 0.5);
                    if (CLOUD_STEPS > 20 && detail > 0.0) n += detail * detail * 0.104 * (noiseAt(p.yzx * 14.13 - 1.7) - 0.5);
                    n = mix(n, 0.5, 0.65 * smoothstep(850.0, 3800.0, stride));
                    return cover(n - (1.0 - profile) * 0.19) * profile * 0.0034;
                }
                float profile = smoothstep(2460.0, 2540.0, h) * (1.0 - smoothstep(2630.0, 3070.0, h));
                vec3 p = vec3((xy - vec2(2.1, 0.7) * u_time) / 1650.0, h / 330.0);
                float n = noiseAt(p);
                if (MIST_STEPS > 5) n = 0.7 * n + 0.3 * noiseAt(2.17 * p + 0.61);
                return u_mist * profile * (0.000015 + 0.00019 * smoothstep(0.38, 0.78, n));
            }

            // Transmitancia de la luz directa. El paso crece al alejarse de la
            // muestra para captar la sombra de nubes vecinas sin integrar el cielo vacío.
            float sunlight(vec2 xy, float h, vec3 sun) {
                float opticalDepth = 0.0;
                for (int k = 0; k < LIGHT_STEPS; k++) {
                    float t = LIGHT_STEPS == 1 ? 240.0 : 125.0 + float(k) * (175.0 + float(k) * 85.0);
                    float z = h + sun.z * t;
                    if (z < 3270.0 || z > 4700.0) break;
                    float n = cloudBase(cloudPosition(xy + sun.xy * t, z));
                    opticalDepth += cover(n) * cloudProfile(z) * (LIGHT_STEPS == 1 ? 1.40 : 0.58 + 0.5 * float(k));
                }
                return exp(-opticalDepth);
            }

            void main() {
                vec2 uv = v_textureCoordinates;
                float depth = texture(depthTexture, uv).r;
                vec2 ndc = 2.0 * uv - 1.0;
                vec4 pn = czm_inverseProjection * vec4(ndc, -1.0, 1.0);
                vec3 dirEC = normalize(pn.xyz / pn.w);
                float endT = 165000.0;
                if (depth < 1.0) {
                    float viewZ;
                    if (u_logDepth > 0.5) {
                        viewZ = exp2(depth * czm_log2FarDepthFromNearPlusOne) - 1.0 + czm_currentFrustum.x;
                    } else {
                        vec4 eye = czm_inverseProjection * vec4(ndc, 2.0 * depth - 1.0, 1.0);
                        viewZ = -eye.z / eye.w;
                    }
                    endT = min(endT, max(0.0, viewZ) / max(-dirEC.z, 0.00001));
                }

                // Transformar solo la dirección evita perder precisión restando
                // dos puntos globales separados por apenas unos metros.
                vec3 ray = normalize(mat3(u_toLocal) * mat3(czm_inverseView) * dirEC);
                float b = dot(ray, u_up) * (R + u_eye.z);
                // La visibilidad se agota antes en las vistas rasantes que en
                // un vuelo alto. La distancia real del terreno sigue intacta.
                float oblique = smoothstep(0.055, 0.39, abs(dot(ray, u_up)));
                float horizon = mix(44000.0 - 12000.0 * u_mist, 165000.0,
                                    max(oblique, smoothstep(3800.0, 16000.0, u_eye.z)));
                float rayEnd = min(endT, horizon);
                vec2 top = span(4700.0, b, rayEnd);
                float fade = 1.0 - smoothstep(105000.0, 158000.0, u_eye.z);
                if (top.y <= top.x || fade <= 0.0) {
                    out_FragColor = vec4(0.0, 0.0, 0.0, 1.0);
                    return;
                }
                vec2 base = span(3270.0, b, rayEnd);
                vec2 haze = span(3070.0, b, rayEnd);
                vec2 floorT = span(2460.0, b, rayEnd);
                vec3 sun = normalize(mat3(u_toLocal) * czm_sunDirectionWC);
                float sunUp = smoothstep(-0.035, 0.16, sun.z);
                float mu = clamp(dot(ray, sun), -1.0, 1.0);
                float g = 0.58;
                float phase = (1.0 - g * g) / pow(1.0 + g * g - 2.0 * g * mu, 1.5);
                vec3 direct = u_sunColor * sunUp * (0.32 + 0.67 * phase / (phase + 2.0));

                // Muestreo estratificado fijo en pantalla. El viento anima el
                // volumen y no la posición de cada muestra, para evitar centelleos.
                float grain = fract(52.982 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
                float jitter = mix(0.055, 0.41, oblique);
                float T = 1.0;
                vec3 light = vec3(0.0);
                for (int band = 0; band < 4; band++) {
                    bool cloud = band == 0 || band == 3;
                    if ((cloud && u_cloud <= 0.0) || (!cloud && u_mist <= 0.0)) continue;
                    // Entrada y salida de las dos capas en orden de profundidad,
                    // incluidas las vistas casi horizontales desde una cumbre.
                    vec2 outer = cloud ? top : haze;
                    vec2 inner = cloud ? base : floorT;
                    float a = band < 2 ? outer.x : max(outer.x, inner.y);
                    float z = band < 2 ? min(outer.y, inner.x) : outer.y;
                    if (z <= a || T < 0.02) continue;

                    float cap = float(cloud ? CLOUD_STEPS : MIST_STEPS);
                    float count = clamp(ceil((z - a) / (cloud ? 48.0 : 38.0)), 2.0, cap);
                    float bias = 0.80 * smoothstep(2800.0, 16000.0, z - a);
                    float t0 = a;
                    for (int j = 0; j < CLOUD_STEPS; j++) {
                        if (float(j) >= count || T < 0.02) break;
                        float s = (float(j) + 1.0) / count;
                        float t1 = mix(a, z, mix(s, s * s, bias));
                        // Descorrelacionar las muestras sucesivas y reducir
                        // la variación en los rayos que rozan el horizonte.
                        float substep = 0.5 + jitter * (fract(grain + float(j) * 0.618034) - 0.5);
                        float t = mix(t0, t1, substep);
                        float dt = t1 - t0;
                        t0 = t1;
                        vec2 xy = u_eye.xy + ray.xy * t;
                        float h = heightAt(t, b);
                        float sigma = extinction(xy, h, cloud, dt) * (1.0 - smoothstep(0.35 * horizon, horizon, t));
                        // Omitir rayos de sombra cuya contribución queda por
                        // debajo de un cuarto de nivel en la textura de 8 bits.
                        if (sigma < 0.0000001 || (cloud && sigma * dt < 0.0009)) continue;

                        float shade = cloud && sunUp > 0.0 ? sunlight(xy, h, sun) : 1.0;
                        if (cloud && LIGHT_STEPS == 0) shade -= 0.38 * smoothstep(0.0, 0.003, sigma);
                        vec3 ambient = u_skyColor * (cloud ? 0.57 : 0.66);
                        float scatter = cloud ? (0.66 + 0.34 * (1.0 - exp(-sigma * 600.0))) : 0.30;
                        vec3 source = ambient + direct * (shade * scatter);
                        // La etapa de composición recibe ocho bits por canal.
                        // Comprimir solo las altas luces conserva el tono del amanecer.
                        float peak = max(source.r, max(source.g, source.b));
                        if (peak > 0.85) source *= (1.0 - 0.15 * exp((0.85 - peak) / 0.15)) / peak;
                        float distant = smoothstep(16000.0, 95000.0, t);
                        source = mix(source, u_skyColor, 0.42 * distant);
                        float trans = exp(-sigma * dt);
                        light += T * (1.0 - trans) * source;
                        T *= trans;
                    }
                }
                // Sombra suave de la cubierta sobre el valle. Sigue el mismo
                // desplazamiento y dirección del sol que las nubes reflejadas.
                if (LIGHT_STEPS > 0 && u_cloud > 0.0 && sun.z > 0.0 && depth < 1.0 && endT < 165000.0) {
                    float h = heightAt(endT, b);
                    if (h < 3900.0) {
                        vec2 p = u_eye.xy + ray.xy * endT + sun.xy * ((3900.0 - h) / max(sun.z, 0.045));
                        T *= 1.0 - 0.20 * sunUp * cover(cloudBase(cloudPosition(p, 3900.0)));
                    }
                }
                out_FragColor = vec4(light * fade, mix(1.0, T, fade));
            }
        `;
    }

    // Reconstrucción bilateral. Se da menos peso a muestras tomadas detrás
    // de la silueta de la montaña para que la nube no invada el primer plano.
    function composeShader(profile) {
        return `
            uniform sampler2D colorTexture;
            uniform sampler2D depthTexture;
            uniform sampler2D cloudTexture;
            uniform float u_logDepth;
            in vec2 v_textureCoordinates;

            void main() {
                vec2 uv = v_textureCoordinates;
                vec4 base = texture(colorTexture, uv);
                float z = texture(depthTexture, uv).r;
                vec2 grid = max(vec2(1.0), ceil(czm_viewport.zw * ${profile.scale}));
                vec2 pos = uv * grid - 0.5;
                vec2 corner = floor(pos);
                vec2 f = fract(pos);
                vec4 sum = vec4(0.0, 0.0, 0.0, 0.001);
                float total = 0.001;
                for (int i = 0; i < 4; i++) {
                    vec2 off = vec2(mod(float(i), 2.0), floor(float(i) * 0.5));
                    vec2 st = clamp(corner + off + 0.5, vec2(0.5), grid - 0.5) / grid;
                    vec2 w = mix(1.0 - f, f, off);
                    float other = texture(depthTexture, st).r;
                    float diff = abs(other - z) * (u_logDepth > 0.5 ? 90.0 : 6.0 / max(0.000001, 1.0 - z));
                    float weight = w.x * w.y / (1.0 + diff * diff);
                    sum += texture(cloudTexture, st) * weight;
                    total += weight;
                }
                vec4 air = sum / total;
                out_FragColor = vec4(base.rgb * air.a + air.rgb, base.a);
            }
        `;
    }

    function create({ Cesium, viewer, Flood, DEM, LAKE_CENTER, terrainOffset, LEVEL_DEFAULT, clamp, reducedMotion = () => false }) {
        const scene = viewer.scene;
        const { west, south, east, north } = DEM;
        const { lon, lat } = LAKE_CENTER;
        const C3 = Cesium.Cartesian3;
        const M4 = Cesium.Matrix4;
        const toLocal = M4.inverseTransformation(
            Cesium.Transforms.eastNorthUpToFixedFrame(C3.fromDegrees(lon, lat)), new M4());
        const eye = new C3();
        const up = new C3();
        const skyColor = new C3(0.58, 0.68, 0.82);
        const pattern = weatherTexture();

        const waterMaterial = new Cesium.Material({
            fabric: {
                uniforms: {
                    mask: Flood.draw(), dem: elevationTexture(DEM, Flood.dem),
                    normalMap: 'waterNormals.jpg', u_weather: pattern,
                    u_extent: new Cesium.Cartesian2((east - west) * 111320 * Math.cos(lat * Math.PI / 180), (north - south) * 110580),
                    u_anchor: new Cesium.Cartesian2((lon - west) / (east - west), (lat - south) / (north - south)),
                    u_level: LEVEL_DEFAULT, u_glare: 1, u_time: 0, u_cloud: 0.45, u_mist: 0.5,
                    u_raySteps: profiles.medium.reflection,
                    u_skyZenith: new C3(0.28, 0.46, 0.72),
                    u_skyHorizon: new C3(0.74, 0.82, 0.90),
                    u_sunColor: new C3(1, 0.96, 0.88)
                },
                source: water
            },
            translucent: true
        });
        const waterPrimitive = scene.primitives.add(new Cesium.Primitive({
            geometryInstances: new Cesium.GeometryInstance({
                geometry: new Cesium.RectangleGeometry({
                    rectangle: Cesium.Rectangle.fromDegrees(west, south, east, north),
                    height: LEVEL_DEFAULT + terrainOffset,
                    granularity: Cesium.Math.RADIANS_PER_DEGREE * 0.01,
                    vertexFormat: Cesium.MaterialAppearance.MaterialSupport.TEXTURED.vertexFormat
                })
            }),
            appearance: new Cesium.MaterialAppearance({ material: waterMaterial, translucent: true, faceForward: true }),
            shadows: Cesium.ShadowMode.RECEIVE_ONLY,
            asynchronous: false
        }));

        // Tanto el agua como la brisa avanzan en segundos, sin depender de los
        // fotogramas por segundo ni saltar al volver de una pestaña suspendida.
        const u = waterMaterial.uniforms;
        let last = performance.now();
        scene.preRender.addEventListener(() => {
            const now = performance.now();
            if (!reducedMotion()) u.u_time += Math.min((now - last) / 1000, 0.3);
            last = now;
            const camera = scene.camera;
            M4.multiplyByPoint(toLocal, camera.positionWC, eye);
            eye.z = camera.positionCartographic.height - terrainOffset;
            Cesium.Ellipsoid.WGS84.geodeticSurfaceNormal(camera.positionWC, up);
            M4.multiplyByPointAsVector(toLocal, up, up);
        });

        function buildAtmosphere(profile) {
            const logDepth = () => scene.logarithmicDepthBuffer ? 1 : 0;
            const march = new Cesium.PostProcessStage({
                name: 'lagunaRayMarch',
                textureScale: profile.scale,
                fragmentShader: marchShader(profile),
                uniforms: {
                    u_logDepth: logDepth, u_toLocal: () => toLocal, u_eye: () => eye, u_up: () => up,
                    u_mist: () => u.u_mist, u_cloud: () => u.u_cloud, u_time: () => u.u_time,
                    u_sunColor: () => u.u_sunColor, u_skyColor: () => skyColor, u_weather: pattern
                }
            });
            const compose = new Cesium.PostProcessStage({
                name: 'lagunaRayCompose',
                fragmentShader: composeShader(profile),
                uniforms: { u_logDepth: logDepth, cloudTexture: march.name }
            });
            return scene.postProcessStages.add(new Cesium.PostProcessStageComposite({
                stages: [march, compose], inputPreviousStageTexture: false, name: 'lagunaAtmosfera'
            }));
        }

        const Atmosphere = {
            quality: 'medium',
            composite: null,
            init() {
                if (this.composite || scene.context?.depthTexture === false) return;
                this.composite = buildAtmosphere(profiles[this.quality]);
                this.set(u.u_mist, u.u_cloud);
            },
            setQuality(quality) {
                if (!Object.prototype.hasOwnProperty.call(profiles, quality) || this.quality === quality) return;
                this.quality = quality;
                u.u_raySteps = profiles[quality].reflection;
                if (this.composite) {
                    // textureScale es inmutable. Retirar ambas etapas libera sus
                    // texturas antes de volver a crear el par a la nueva resolución.
                    scene.postProcessStages.remove(this.composite);
                    this.composite = null;
                    this.init();
                }
                scene.requestRender();
            },
            set(mist, cloud) {
                u.u_mist = clamp(mist, 0, 1);
                u.u_cloud = clamp(cloud, 0, 1);
                if (this.composite) this.composite.enabled = u.u_mist > 0 || u.u_cloud > 0;
                scene.requestRender();
            },
            setHour(hours) {
                const golden = clamp(1 - Math.min(Math.abs(hours - 6.2), Math.abs(hours - 17.8)) / 2.0, 0, 1);
                const twilight = clamp(Math.min(hours - 5.45, 18.6 - hours) / 0.95, 0.28, 1);
                C3.lerp(new C3(1, 0.96, 0.88), new C3(1, 0.63, 0.33), golden, u.u_sunColor);
                C3.lerp(new C3(0.28, 0.46, 0.72), new C3(0.32, 0.37, 0.55), golden, u.u_skyZenith);
                C3.lerp(new C3(0.74, 0.82, 0.90), new C3(0.99, 0.70, 0.49), golden, u.u_skyHorizon);
                C3.lerp(new C3(0.62, 0.74, 0.86), new C3(0.62, 0.51, 0.57), golden, skyColor);
                C3.multiplyByScalar(skyColor, twilight, skyColor);
                scene.requestRender();
            }
        };
        return { waterPrimitive, waterMaterial, Atmosphere };
    }

    return { create };
})();
