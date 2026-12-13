// Un mismo territorio para el atlas y el vuelo 3D. Cada encuadre indica
// [longitud, latitud, extensión en km]. Las paradas no están a escala temporal.
const Sabana = (() => {
    'use strict';
    // Coordenadas revisadas contra Cesium World Terrain: cada punto es la cota más alta
    // del hito en ~600 m a la redonda (salvo Monserrate, en el santuario, y el Tequendama,
    // en el borde del salto). La altura de la cámara se
    // obtiene del terreno en tiempo real, no de un valor escrito a mano.
    const SITES = [
        { name: 'Cerro de Monserrate', mun: 'Bogotá', lat: 4.6058, lon: -74.0556,
          story: 'Cerro tutelar del oriente. Desde aquí la laguna se extiende hacia el occidente y el sol se pone sobre el agua al final de la tarde.' },
        { name: 'Cerro de Guadalupe', mun: 'Bogotá', lat: 4.5862, lon: -74.0532,
          story: 'Gemelo de Monserrate en los cerros orientales. Domina el sur de la Sabana, la cuenca del Tunjuelo y el camino del agua hacia el Tequendama.' },
        { name: 'Cerro El Cable', mun: 'Bogotá', lat: 4.6356, lon: -74.0331,
          story: 'Mirador de los cerros orientales sobre la ciudad. De sus quebradas bajaban aguas que alimentaban los humedales del centro de la Sabana.' },
        { name: 'Colina de Suba', mun: 'Bogotá', lat: 4.7461, lon: -74.0782,
          story: 'Al subir el agua, imagina a Suba convertida en una isla, un cerro rodeado por completo de agua, en medio del gran espejo de la Sabana.' },
        { name: 'Cerro de Majuy', mun: 'Cota', lat: 4.8153, lon: -74.1191,
          story: 'Cerro tutelar del resguardo indígena de Cota. Mira sobre las riberas del río Funza, donde floreció la agricultura hidráulica de camellones.' },
        { name: 'Cerro de Juaica', mun: 'Tabio · Tenjo', lat: 4.9049, lon: -74.1288,
          story: 'Llamado "la puerta de los dioses". Desde su cumbre se contempla el sector norte de la laguna y el valle del río Frío.' },
        { name: 'Cerro La Valvanera', mun: 'Chía', lat: 4.8610, lon: -74.0870,
          story: 'Chía, territorio de la Luna. El cerro vigila la confluencia de los ríos Frío y Funza, zona de humedales y cultivos inundables.' },
        { name: 'Cerro del Zipa', mun: 'Zipaquirá', lat: 5.0230, lon: -74.0186,
          story: 'Cerro de la sal. Sus minas dieron riqueza e intercambio al Zipa y conectaron la Sabana con otros territorios.' },
        { name: 'Laguna de Guatavita', mun: 'Guatavita · Sesquilé', lat: 4.9740, lon: -73.7824,
          story: 'Al borde de la laguna sagrada, escenario de la ceremonia de ofrenda que originó el relato de El Dorado.' },
        { name: 'Cerro Las Tres Viejas', mun: 'Sesquilé', lat: 5.0253, lon: -73.7825,
          story: 'Formación sagrada del nororiente, vecina de la laguna de Guatavita y del embalse de Tominé.' },
        { name: 'Rocas de Suesca', mun: 'Suesca', lat: 5.1050, lon: -73.8080,
          story: 'Farallones de arenisca junto al río Bogotá, en el límite norte del valle. En sus paredes se conservan pinturas rupestres.' },
        { name: 'Páramo de Guerrero', mun: 'Tausa · Zipaquirá', lat: 5.1561, lon: -74.0317,
          story: 'Fábrica de agua del norte de la Sabana: frailejones, turberas y nacimientos que alimentan el río Frío y el Neusa.' },
        { name: 'Alto de La Tribuna', mun: 'Facatativá', lat: 4.8408, lon: -74.4172,
          story: 'Borde occidental de la Sabana. Cerca están las Piedras del Tunjo, con pinturas rupestres.' },
        { name: 'Salto del Tequendama', mun: 'Soacha · San Antonio', lat: 4.5767, lon: -74.2936,
          story: 'Según el relato muisca, Bochica golpeó la roca con su bastón de oro y abrió la salida por donde se vació la laguna que inundaba la Sabana.' }
    ];

    const TOWNS = [
        ['Bogotá', 4.600, -74.080], ['Chía', 4.865, -74.058], ['Cajicá', 4.918, -74.028], ['Zipaquirá', 5.026, -74.000],
        ['Sopó', 4.908, -73.939], ['Tocancipá', 4.964, -73.912], ['Gachancipá', 4.991, -73.870], ['Nemocón', 5.067, -73.878],
        ['Cogua', 5.060, -73.980], ['Tabio', 4.917, -74.100], ['Tenjo', 4.873, -74.144], ['Subachoque', 4.930, -74.173],
        ['Cota', 4.810, -74.100], ['Funza', 4.717, -74.211], ['Mosquera', 4.706, -74.230], ['Madrid', 4.732, -74.263],
        ['Facatativá', 4.815, -74.354], ['Bojacá', 4.733, -74.342], ['El Rosal', 4.852, -74.258], ['Soacha', 4.585, -74.216],
        ['Sibaté', 4.485, -74.262], ['La Calera', 4.721, -73.971], ['Guasca', 4.866, -73.878], ['Sesquilé', 5.046, -73.815],
        ['Suesca', 5.103, -73.799], ['Chocontá', 5.145, -73.680], ['Tausa', 5.198, -73.886]
    ];

    // Trazos aproximados de ríos y quebradas (esquemáticos, no cartografía oficial).
    const RIVERS = [
        { name: 'Río Funza (Bogotá)', w: 4, c: [-73.80, 5.10, -73.88, 5.02, -73.98, 4.96, -74.03, 4.86, -74.10, 4.82, -74.15, 4.76, -74.22, 4.71, -74.25, 4.63, -74.2922, 4.5753] },
        { name: 'Río Tunjuelo', w: 3, c: [-74.08, 4.50, -74.12, 4.56, -74.15, 4.59, -74.18, 4.62, -74.25, 4.63] },
        { name: 'Río Frío', w: 3, c: [-74.13, 4.95, -74.10, 4.88, -74.04, 4.85] },
        { name: 'Río Teusacá', w: 3, c: [-74.01, 4.67, -74.00, 4.75, -73.96, 4.82, -73.99, 4.88] },
        { name: 'Río San Francisco (Vicachá)', w: 2, c: [-74.05, 4.60, -74.07, 4.605, -74.15, 4.61] },
        { name: 'Río Juan Amarillo (Salitre)', w: 2, c: [-74.06, 4.73, -74.11, 4.735, -74.16, 4.74] }
    ];

    const CAMELLONES = [
        [-74.18, 4.76, -74.14, 4.76, -74.15, 4.71, -74.19, 4.71],
        [-74.13, 4.82, -74.09, 4.82, -74.11, 4.79, -74.15, 4.79]
    ];

    // Modelo de elevación de la cuenca alta del río Bogotá (data/sabana_dem.bin):
    // grilla de 400 x 420 celdas de 0,0025° (~280 m), alturas en msnm (Int16, fila 0 = norte).
    // El agua llena toda zona más baja que el nivel que esté conectada con la Sabana
    // ("llenado de bañera"), sin salir de la cuenca ni bajar por el cañón del Tequendama.
    const DEM = { url: 'data/sabana_dem.bin', west: -74.55, south: 4.30, east: -73.55, north: 5.35, step: 0.0025, nx: 400, ny: 420 };
    const FLOOD_FLOOR = 2525;   // por debajo de esta cota ya es el cañón exterior: el agua no pasa
    const FLOOD_SEEDS = [[4.72, -74.21], [4.86, -74.06], [4.96, -73.91], [4.62, -74.19], [4.80, -74.12]];
    // Divisoria aproximada de la cuenca alta del río Bogotá (lon, lat)
    const WATERSHED = [[-74.46, 5.00], [-74.46, 4.62], [-74.32, 4.60], [-74.32, 4.42], [-74.05, 4.42], [-73.95, 4.55],
                       [-73.62, 4.80], [-73.62, 5.08], [-73.55, 5.12], [-73.55, 5.30], [-74.20, 5.30]];

    const TRACKS = [
        { title: 'Bogotá: una laguna vuelve', sub: 'Agua en el altiplano · 6:20', src: 'audio/una-laguna-vuelve.m4a' },
        { title: 'Más a fondo: una laguna vuelve', sub: 'Conversación extendida · 24:49', src: 'audio/una-laguna-vuelve-a-fondo.m4a' },
        { title: 'La Sabana y el legado acuático del río Frío', sub: 'Configurando una sociedad anfibia · 17:15', src: 'audio/sociedad-anfibia-rio-frio.m4a' }
    ];

    const LEVEL_MIN = 2540, LEVEL_MAX = 2800, LEVEL_DEFAULT = 2600;
    const LAKE_CENTER = { lat: 4.74, lon: -74.12 };
    const EYE = 1.8;            // altura de los ojos del caminante (m)
    const PLANS = {
        1816: { file: 'data/planos/plano_1816.webp', rect: [-74.105263, 4.558711, -74.04536, 4.625369],
                credit: 'Plano geométrico de Santafé de Bogotá (D. Esquiaqui, 1791; copia de 1816). Wikimedia Commons, dominio público.' },
        1938: { file: 'data/planos/plano_1938.webp', rect: [-74.112902, 4.562806, -74.034821, 4.677885],
                credit: 'Plano aerotopográfico de Bogotá, Instituto Geográfico Militar, 1938. Wikimedia Commons, dominio público.' }
    };
    const ORTHOS = [1998, 2004, 2007, 2009, 2010, 2014, 2015, 2017];
    const CATASTRO = 'https://serviciosgis.catastrobogota.gov.co/arcgis/rest/services/imagenes/';
    const MUISCA = [
        ['Bacatá (Funza), sede del Zipa', 4.716, -74.211], ['Teusaquillo', 4.5975, -74.0690], ['Suba', 4.742, -74.083],
        ['Usaquén', 4.695, -74.030], ['Fontibón', 4.677, -74.143], ['Bosa', 4.620, -74.190], ['Engativá', 4.707, -74.110],
        ['Chía, templo de la Luna', 4.861, -74.058], ['Cota', 4.810, -74.100], ['Tenjo', 4.873, -74.144], ['Soacha', 4.585, -74.216]
    ];
    const COLONIAL = [['Plaza Mayor', 4.59817, -74.07600], ['Chorro de Quevedo', 4.5974, -74.0687]];

    const STOPS = [
        {
            key: 'laguna', tick: 'Laguna', title: 'Un lago entre los cerros', period: 'Pleistoceno',
            text: 'Donde hoy se extiende Bogotá hubo un gran lago. Baja el agua y fíjate en qué partes de la Sabana aparecen primero.',
            source: 'Recreación sobre el relieve actual', frame: [-74.115, 4.767, 66],
            level: 2600, style: 'ancestral', sites: true, focus: 3
        },
        {
            key: 'muisca', tick: 'Muisca', title: 'Cultivar entre canales', period: 'Antes de 1538',
            text: 'Mucho después, los muiscas llevaron el agua entre franjas de tierra elevadas para cultivar. Busca los camellones junto al río Funza.',
            source: 'Canales y asentamientos esquemáticos', frame: [-74.145, 4.749, 22],
            level: 2540, style: 'ancestral', markers: MUISCA, rivers: true, fields: true, focus: 4
        },
        {
            key: 'santafe', tick: '1791', title: 'Santafé entre dos ríos', period: '1791 · Copia de 1816',
            text: 'Sigue el San Francisco y el San Agustín entre las cuadras rojas. ¿Qué tan lejos quedaba la Plaza Mayor del borde de la ciudad?',
            source: 'Plano de Domingo Esquiaqui', frame: [-74.0745, 4.5983, 4.4],
            level: 2540, style: 'ancestral', plan: 1816, markers: COLONIAL, focus: 0
        },
        {
            key: 'bogota', tick: '1938', title: 'La ciudad se alarga', period: '1938',
            text: 'Sigue las calles que salen del centro hacia el norte, al pie de los cerros. Compara su trazado con la ciudad de finales del siglo XX.',
            source: 'Plano aerotopográfico del Instituto Geográfico Militar', frame: [-74.0735, 4.62, 11.4],
            level: 2540, style: 'ancestral', plan: 1938, focus: 2
        },
        {
            key: 'expansion', tick: '1985', title: 'Hacia el occidente', period: '1985',
            text: 'El color ocre señala la superficie urbanizada. Avanza año a año para ver cómo los barrios se aproximan al río Bogotá.',
            source: 'Huella urbana · WSF Evolution, DLR', frame: [-74.109, 4.662, 33],
            level: 2540, style: 'sat', urban: 1985, rivers: true, focus: 3
        },
        {
            key: 'metropoli', tick: '2015', title: 'Las orillas de la ciudad', period: '2015',
            text: 'Compara los bordes de Bogotá con los de 1985. Busca el espacio que aún separa a la ciudad de los municipios vecinos.',
            source: 'Huella urbana · WSF Evolution, DLR', frame: [-74.109, 4.662, 33],
            level: 2540, style: 'sat', urban: 2015, rivers: true, focus: 3
        },
        {
            key: 'hoy', tick: 'Hoy', title: '¿Y si volviera el agua?', period: 'Presente',
            text: 'Vuelve a llenar la laguna sobre la Sabana que conoces. Busca tu barrio o sube a un cerro para escuchar desde allí.',
            source: 'Relieve actual', frame: [-74.11, 4.704, 44],
            level: 2540, style: 'sat', towns: true, rivers: true, focus: 0
        }
    ];

    const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
    // Equivalencia expresiva, solo al pedir el enlace. Nunca asigna un año al lago.
    function linkedStop(level) {
        return [2600, 2586, 2574, 2565, 2554, 2547].filter(boundary => level < boundary).length;
    }

    function layerFor(state) {
        const stop = STOPS[state.stop];
        const history = state.history && state.style !== 'white';
        const year = stop.urban ? state.year : 0;
        const ortho = history && ORTHOS.filter(o => o <= year).at(-1);
        return {
            plan: history && stop.plan || null, markers: history && stop.markers || [],
            urban: history && year ? Math.min(year, 2015) : 0, ortho: ortho || null,
            recent: stop.key === 'hoy' || !history
        };
    }

    // Estos enlaces reproducen una parada con sus datos. Las preferencias
    // del dispositivo, el audio y la posición de la cámara son personales.
    function route(params) {
        const valid = (key,min,max,otherwise) => {
            const raw = params.get(key);
            return /^\d+$/.test(raw) && +raw >= min && +raw <= max ? +raw : otherwise;
        };
        const stop = Math.max(0, STOPS.findIndex(s => [s.key,s.tick].includes(params.get('epoca'))));
        const d = STOPS[stop];
        const year = d.urban === 1985 ? valid('anio',1985,2014,1985)
            : d.urban === 2015 ? valid('anio',2015,2017,2015) : 1985;
        const left = d.plan || (d.urban ? Math.min(year,2015) : d.key === 'hoy' ? 2015 : null);
        const right = valid('comparar',1791,2015,0);
        const ref = right === 1791 ? 1816 : right;
        const reference = [1816,1938,1985,2015].includes(ref) && ref !== left ? ref : null;
        const atlas = params.get('vista') === '2d' || !!reference;
        return { stop, year:atlas ? Math.min(2015,year) : year, level:valid('agua',LEVEL_MIN,LEVEL_MAX,d.level), reference, atlas };
    }

    function stopUrl(href,state,threeD) {
        const url = new URL(href);
        const d = STOPS[state.stop];
        url.search = '';
        url.hash = '';
        const q = url.searchParams;
        q.set('epoca', /^\d/.test(d.tick) ? d.tick : d.key);
        if (d.urban && state.year !== d.urban) q.set('anio',threeD ? state.year : Math.min(2015,state.year));
        if (state.level !== d.level) q.set('agua',state.level);
        if (state.compare) q.set('comparar',state.reference === 1816 ? 1791 : state.reference);
        if (!threeD) q.set('vista','2d');
        return url.href;
    }

    function levelNote(h, count) {
        if (h === LEVEL_MIN) return 'Sin inundación simulada';
        if (!count) return 'La cota aún no alcanza la cuenca conectada';
        if (h <= 2575) return 'El agua ocupa las zonas más bajas';
        if (h <= 2615) return 'El agua rodea las colinas de Suba';
        if (h <= 2680) return 'La laguna avanza por los valles';
        return 'Las cumbres emergen como islas';
    }

    return {
        SITES, TOWNS, RIVERS, CAMELLONES, DEM, FLOOD_FLOOR, FLOOD_SEEDS, WATERSHED,
        TRACKS, LEVEL_MIN, LEVEL_MAX, LEVEL_DEFAULT, LAKE_CENTER, EYE,
        PLANS, ORTHOS, CATASTRO, MUISCA, COLONIAL, STOPS, clamp, linkedStop, layerFor, levelNote, route, stopUrl
    };
})();
