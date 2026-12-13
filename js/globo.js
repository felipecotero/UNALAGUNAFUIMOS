'use strict';

// Adaptador de Cesium. La interfaz y el atlas se inician sin esperar a la red.
const LagunaGlobe = (() => {
    const {SITES,TOWNS,RIVERS,CAMELLONES,DEM,LEVEL_DEFAULT,LAKE_CENTER,EYE,clamp,layerFor} = Sabana;
    const base = 'https://cesium.com/downloads/cesiumjs/releases/1.117/Build/Cesium/';
    let library;
    function timeout(promise, ms) {
        let timer;
        const expired = new Promise((_,reject) => {
            timer = setTimeout(() => reject(new Error('Tiempo de espera agotado')), ms);
        });
        return Promise.race([promise,expired]).finally(() => clearTimeout(timer));
    }
    function load() {
        if (window.Cesium) return Promise.resolve(window.Cesium);
        if (!library) {
            window.CESIUM_BASE_URL = base;
            const style = document.createElement('link');
            style.rel = 'stylesheet'; style.href = base + 'Widgets/widgets.css';
            const script = document.createElement('script');
            script.src = base + 'Cesium.js';
            library = timeout(new Promise((resolve,reject) => {
                script.onload = () => window.Cesium ? resolve(window.Cesium) : reject(new Error('Cesium no disponible'));
                script.onerror = () => reject(new Error('No se pudo descargar Cesium'));
                document.head.append(style,script);
            }), 14000).catch(error => { library = null; script.remove(); style.remove(); throw error; });
        }
        return library;
    }

    async function providers(C, Flood) {
        async function terrain() {
            try {
                if (window.LAGUNA_ION_TOKEN) C.Ion.defaultAccessToken = window.LAGUNA_ION_TOKEN;
                const provider = await timeout(C.createWorldTerrainAsync({requestVertexNormals:true}), 6000);
                return {provider, offset:21, local:false};
            } catch {
                try {
                    const provider = await timeout(C.ArcGISTiledElevationTerrainProvider.fromUrl(
                        'https://elevation3d.arcgis.com/arcgis/rest/services/WorldElevation3D/Terrain3D/ImageServer'), 4500);
                    return {provider, offset:0, local:false};
                } catch {
                    return {provider:LagunaTerrain.create(C,DEM,Flood.dem), offset:0, local:true};
                }
            }
        }
        const imagery = timeout(C.ArcGisMapServerImageryProvider.fromUrl(
            'https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer'), 6500).catch(() => null);
        const [ground, satellite] = await Promise.all([terrain(),imagery]);
        return {...ground,satellite};
    }

    function landmarks(C, viewer, state) {
        const {scene, entities} = viewer;
        const markers = [], groups = {sites:[],towns:[],rivers:[],fields:[]};
        function addPoint(name,lon,lat,group,source) {
            const site = group === 'sites', town = group === 'towns';
            const color = C.Color.fromCssColorString(town ? '#ffffff' : site ? '#ffe2aa' : '#ffc57b');
            const dark = C.Color.fromCssColorString('#102827');
            const anchor = {heightReference:C.HeightReference.CLAMP_TO_GROUND,disableDepthTestDistance:Number.POSITIVE_INFINITY};
            const entity = entities.add({
                position:C.Cartesian3.fromDegrees(lon,lat),
                point:{pixelSize:town ? 6 : 9,color,outlineColor:dark,outlineWidth:1.6,...anchor},
                label:{text:name, font:town ? '12px sans-serif' : '600 13px sans-serif',
                    style:C.LabelStyle.FILL_AND_OUTLINE,fillColor:color,outlineColor:dark,
                    outlineWidth:3.5,pixelOffset:new C.Cartesian2(0,-16),...anchor},
                show:false
            });
            if (site) entity.lagunaSite = source;
            const target = C.Cartesian3.fromDegrees(lon,lat,2700);
            markers.push({entity,group,source,target,half:Math.max(30,name.length * 3.6)});
        }
        for (const place of SITES) addPoint(place.name,place.lon,place.lat,'sites',place);
        for (const [name,lat,lon] of TOWNS) addPoint(name,lon,lat,'towns');
        for (const list of [Sabana.MUISCA,Sabana.COLONIAL]) {
            for (const [name,lat,lon] of list) addPoint(name,lon,lat,'history',list);
        }
        for (const river of RIVERS) groups.rivers.push(entities.add({
            name:river.name,
            polyline:{positions:C.Cartesian3.fromDegreesArray(river.c),width:river.w * 0.82,clampToGround:true,
                material:C.Color.fromCssColorString('#80d9e7').withAlpha(0.92)}
        }));
        for (const c of CAMELLONES) groups.fields.push(entities.add({
            name:'Camellones muiscas',
            polygon:{hierarchy:C.Cartesian3.fromDegreesArray(c),
                material:new C.StripeMaterialProperty({evenColor:C.Color.fromCssColorString('#c4dba5').withAlpha(0.8),
                    oddColor:C.Color.fromCssColorString('#355d34').withAlpha(0.72),repeat:38,orientation:C.StripeOrientation.VERTICAL}),
                classificationType:C.ClassificationType.TERRAIN}
        }));

        let last = -Infinity;
        // Reducir los nombres solapados al alejarse, sin perder los puntos de acceso.
        const project = C.SceneTransforms.worldToWindowCoordinates || C.SceneTransforms.wgs84ToWindowCoordinates;
        scene.preRender.addEventListener(() => {
            if (!project || performance.now() - last < 230) return;
            last = performance.now();
            const rects = [];
            for (const {entity, target, half} of markers) {
                if (!entity.show) continue;
                const p = project(scene,target);
                const visible = p && p.x > half && p.x < viewer.canvas.clientWidth - half && p.y > 42 &&
                    p.y < viewer.canvas.clientHeight && !rects.some(([x,y,w]) => Math.abs(x-p.x) < w+half+8 && Math.abs(y-p.y) < 27);
                if (visible) rects.push([p.x,p.y,half]);
                entity.label.show = !!visible;
            }
        });
        return () => {
            const history = layerFor(state).markers;
            for (const {entity,group,source} of markers) {
                entity.show = group === 'history' ? history === source : !!state[group] && state.site !== source;
            }
            for (const k of ['rivers','fields']) groups[k].forEach(e => { e.show = !!state[k]; });
            last = -Infinity;
        };
    }

    async function create(options) {
        const { $, state, Flood, reducedMotion, probe, visit, interrupt, toast, caption, fail, mode, qualityLabel } = options;
        const C = await load();
        const {provider, offset:terrainOffset, local, satellite:imagery} = await providers(C,Flood);
        const viewer = new C.Viewer('cesiumContainer',{
            baseLayer:false, terrainProvider:provider, baseLayerPicker:false,
            geocoder:false, animation:false, timeline:false, fullscreenButton:false,
            sceneModePicker:false, navigationHelpButton:false, homeButton:false,
            infoBox:false, selectionIndicator:false, scene3DOnly:true,
            creditContainer:$('credits'),showRenderLoopErrors:false, useDefaultRenderLoop:false
        });
        try {
            return setup({ ...options, C, viewer, terrainOffset, local, imagery });
        } catch (error) {
            if (!viewer.isDestroyed()) viewer.destroy();
            throw error;
        }
    }

    function setup({$, C, viewer, terrainOffset, local, imagery, state, Flood, reducedMotion, probe, visit,
                    interrupt, toast, caption, fail, mode, qualityLabel}) {
        const { scene, camera, canvas } = viewer;
        const {globe} = scene, controller = scene.screenSpaceCameraController;
        const toDeg = C.Math.toDegrees, toRad = C.Math.toRadians;
        const normal = C.Ellipsoid.WGS84.geodeticSurfaceNormal(C.Cartesian3.fromDegrees(LAKE_CENTER.lon,LAKE_CENTER.lat),new C.Cartesian3());
        const heightAt = (lon,lat) => {
            const height = LagunaTerrain.height(DEM,Flood.dem,lon,lat);
            return height === undefined ? undefined : height + terrainOffset;
        };
        let active = false, failed = false, ticket = 0, airborne = false, landing = false, walking = false;
        let lastLevel = null, lastTime, quality, qualityPick, lastHeading;
        const keys = new Set();
        const baseMap = viewer.imageryLayers.addImageryProvider(LagunaTerrain.imagery(C,DEM,Flood.dem));
        const satellite = imagery ? viewer.imageryLayers.addImageryProvider(imagery) : null;
        scene.renderError.addEventListener((_,err) => error(err));
        function error(err) {
            if (failed) return;
            failed = true;
            viewer.useDefaultRenderLoop = false;
            setTimeout(() => fail(err), 0);
        }
        canvas.addEventListener('webglcontextlost', e => {e.preventDefault(); error(new Error('Se perdió el contexto 3D'));});
        canvas.setAttribute('aria-label','Sabana en tres dimensiones. Arrastra para desplazarte. Doble clic para llegar al terreno.');
        globe.enableLighting = true;
        globe.dynamicAtmosphereLighting = true;
        globe.dynamicAtmosphereLightingFromSun = true;
        globe.showGroundAtmosphere = true;
        globe.depthTestAgainstTerrain = true;
        scene.fog.enabled = true;
        scene.fog.density = 0.000058;
        scene.fog.minimumBrightness = 0.15;
        scene.skyAtmosphere.show = true;
        scene.shadowMap.softShadows = true;
        scene.shadowMap.darkness = 0.34;
        scene.shadowMap.maximumDistance = 40000;
        scene.shadowMap.normalOffset = true;
        controller.minimumZoomDistance = 1.2;
        controller.maximumZoomDistance = 180000;
        viewer.clock.shouldAnimate = false;
        viewer.cesiumWidget.screenSpaceEventHandler.removeInputAction(C.ScreenSpaceEventType.LEFT_DOUBLE_CLICK);
        const surface = LagunaSurface.create({Cesium:C,state,viewer,terrainOffset,satellite,baseMap,toast,caption,timeout});
        const markers = landmarks(C,viewer,state);
        const {waterMaterial,waterPrimitive,Atmosphere} = LagunaOptics.create({
            Cesium:C,viewer,Flood,DEM,LAKE_CENTER,terrainOffset,LEVEL_DEFAULT,clamp,reducedMotion
        });
        const falls = LagunaFalls.create({Cesium:C,viewer,terrainOffset,local,groundHeight,heightAt,timeout,
            reducedMotion,resetClock:timeOfDay,quality:() => quality});
        const mobile = matchMedia('(pointer:coarse)').matches || innerWidth < 700;
        const performanceProfiles = {
            low:{scale:0.84,error:2.9,shadow:1024,tiles:140,fps:30},
            medium:{scale:1,error:1.75,shadow:2048,tiles:260,fps:45},
            high:{scale:1.25,error:1.25,shadow:4096,tiles:400,fps:60}
        };
        let averageStart = 0, samples = 0, poor = 0;
        function configure(pick) {
            qualityPick = state.quality;
            quality = pick || (qualityPick === 'auto' ? (mobile ? 'low' : 'medium') : qualityPick);
            const settings = performanceProfiles[quality];
            viewer.resolutionScale = settings.scale;
            viewer.targetFrameRate = settings.fps;
            globe.maximumScreenSpaceError = settings.error;
            globe.tileCacheSize = settings.tiles;
            scene.shadowMap.size = settings.shadow;
            Atmosphere.setQuality(quality);
            qualityLabel(quality);
            averageStart = performance.now() + 4000; samples = poor = 0;
        }
        configure();
        Atmosphere.init(scene);
        function timeOfDay() {
            lastTime = state.time;
            const h = Math.floor(state.time / 60), m = state.time % 60;
            viewer.clock.currentTime = C.JulianDate.fromDate(new Date(Date.UTC(2025,2,20,h+5,m)));
            Atmosphere.setHour(h + m / 60);
        }
        function syncLevel() {
            if (lastLevel === state.level) return;
            lastLevel = state.level;
            const offset = C.Cartesian3.multiplyByScalar(normal,state.level - LEVEL_DEFAULT,new C.Cartesian3());
            waterPrimitive.modelMatrix = C.Matrix4.fromTranslation(offset);
            waterPrimitive.show = Flood.count > 0;
            if (waterPrimitive.show) waterMaterial.uniforms.mask = Flood.draw();
            waterMaterial.uniforms.u_level = state.level;
            surface.setLevel(state.level);
            scene.requestRender();
        }
        function refresh() {
            if (qualityPick !== state.quality) configure();
            if (state.time !== lastTime) timeOfDay();
            viewer.shadows = state.shadows;
            viewer.terrainShadows = state.shadows ? C.ShadowMode.ENABLED : C.ShadowMode.DISABLED;
            scene.highDynamicRange = state.glare && quality !== 'low';
            waterMaterial.uniforms.u_glare = state.glare ? 1 : 0;
            Atmosphere.set(state.haze/100,state.cloud/100);
            surface.sync();
            markers();
            syncLevel();
        }

        function setActive(on) {
            if (failed && on) return;
            if (!on) stop();
            active = on;
            viewer.useDefaultRenderLoop = on;
            surface.setActive(on);
            if (on) {
                viewer.resize();
                refresh();
                if (local || !satellite) toast(local ? 'Relieve local de la Sabana · Resolución aproximada de 280 m.' : 'Se usará el mapa físico porque falta la imagen satelital.');
            }
        }
        function setWalk(yes) {
            walking = yes;
            controller.enableRotate = controller.enableTranslate = controller.enableZoom = controller.enableTilt = !yes;
            controller.enableCollisionDetection = !yes;
            controller.lookEventTypes = yes ? [C.CameraEventType.LEFT_DRAG] :
                {eventType:C.CameraEventType.LEFT_DRAG,modifier:C.KeyboardEventModifier.SHIFT};
            keys.clear();
            mode(yes);
        }
        function cancelLanding() {
            if (landing || airborne) {
                const inFlight = airborne;
                stop();
                if (inFlight) setWalk(false);
            }
        }
        function stop() {
            ticket++;
            landing = false;
            camera.cancelFlight();
            airborne = false;
            keys.clear();
            if (falls.running || falls.systems.length) falls.stop(true);
        }
        function go([lon,lat,span], immediate = false, keepFalls = false) {
            if (!keepFalls) stop();
            setWalk(false);
            // Planos casi cenitales. En el paisaje la vista oblicua deja leer
            // las laderas y la diferencia de altura entre el agua y las islas.
            const aspect = canvas.clientWidth / Math.max(1,canvas.clientHeight);
            const plan = span < 14;
            const pitch = plan ? 87 : span > 54 ? 37 : span > 27 ? 65 : 72;
            // En vertical el ángulo del campo visual de Cesium se aplica a la altura.
            // Conserva el ancho de la Sabana, incluso al girar el teléfono.
            const spanM = span * 1000 * (aspect < 0.8 ? Math.min(1.65, (span > 54 ? 0.56 : 0.71) / aspect) : 1);
            const distance = spanM * (plan ? 1.23 : 0.94) * Math.max(1, Math.min(1.68,aspect * 0.86));
            const h = 2600 + terrainOffset + Math.sin(toRad(pitch)) * distance;
            const south = distance * Math.cos(toRad(pitch)) / 110900;
            const target = {
                destination:C.Cartesian3.fromDegrees(lon,lat - south - spanM * 0.075 / 110900,h),
                orientation:{heading:0,pitch:toRad(-pitch),roll:0}
            };
            if (!active || immediate || reducedMotion()) camera.setView(target);
            else camera.flyTo({...target,duration:2.1,maximumHeight:Math.max(camera.positionCartographic.height,h)*1.14});
        }
        async function groundHeight(lon,lat) {
            if (!local && providerHasSamples()) {
                try {
                    const [p] = await timeout(C.sampleTerrainMostDetailed(viewer.terrainProvider, [C.Cartographic.fromDegrees(lon,lat)]),3300);
                    if (Number.isFinite(p?.height) && p.height > 0) return p.height;
                } catch { /* La malla visible y el modelo local están disponibles de inmediato. */ }
            }
            const h = globe.getHeight(C.Cartographic.fromDegrees(lon,lat));
            return Number.isFinite(h) && h > 0 ? h : heightAt(lon,lat) ?? 2600 + terrainOffset;
        }
        function providerHasSamples() { return !!viewer.terrainProvider.availability; }
        function bearing(lon,lat) {
            const a = toRad(lat), b = toRad(LAKE_CENTER.lat), d = toRad(LAKE_CENTER.lon-lon);
            return Math.atan2(Math.sin(d)*Math.cos(b),Math.cos(a)*Math.sin(b)-Math.sin(a)*Math.cos(b)*Math.cos(d));
        }
        function standing(lon,lat,ground) {
            const water = state.level + terrainOffset;
            if (ground >= water || !Flood.isWet(lon,lat)) return ground + EYE;
            const t = performance.now() * 0.001;
            return water + 1.25 + (reducedMotion() ? 0 : 0.085 * Math.sin(t*1.2) + 0.05 * Math.cos(0.66*t));
        }
        async function walk(lon,lat,heading) {
            stop();
            const id = ticket;
            landing = true;
            const ground = await groundHeight(lon,lat);
            if (id !== ticket || !active) return;
            landing = false;
            setWalk(true); airborne = true;
            const end = () => { if (id === ticket) airborne = false; };
            camera.flyTo({
                destination:C.Cartesian3.fromDegrees(lon,lat,standing(lon,lat,ground)),
                orientation:{heading:heading ?? bearing(lon,lat),pitch:toRad(-4),roll:0},
                duration:reducedMotion() ? 0 : 2.8,complete:end,cancel:end
            });
        }
        function pick(x,y) {
            const ray = camera.getPickRay(new C.Cartesian2(x,y));
            const hit = ray && globe.pick(ray,scene);
            if (!hit) return null;
            const c = C.Cartographic.fromCartesian(hit);
            return [toDeg(c.longitude),toDeg(c.latitude)];
        }
        function land() {
            const xy = pick(canvas.clientWidth/2,canvas.clientHeight*0.51);
            if (xy && Flood.index(...xy) >= 0) walk(...xy,camera.heading);
            else walk(LAKE_CENTER.lon,LAKE_CENTER.lat,0);
        }
        function orbit() {
            stop(); setWalk(false);
            const p = camera.positionCartographic;
            if (p.height < 7500) camera.flyTo({
                destination:C.Cartesian3.fromRadians(p.longitude,p.latitude,p.height+4500),
                orientation:{heading:camera.heading,pitch:toRad(-36),roll:0},duration:reducedMotion()?0:1.6
            });
        }
        function zoom(factor) {
            if (walking) return orbit();
            camera.cancelFlight();
            const c = camera.positionCartographic;
            const terrain = globe.getHeight(c) ?? heightAt(toDeg(c.longitude),toDeg(c.latitude)) ?? 2600;
            const surface = Flood.isWet(toDeg(c.longitude),toDeg(c.latitude)) ? Math.max(terrain,state.level+terrainOffset) : terrain;
            const h = Math.max(1.25,c.height-surface);
            if (factor > 1) camera.zoomIn(h * (1 - 1/factor));
            else camera.zoomOut(Math.min(Math.max(0,controller.maximumZoomDistance - c.height),Math.max(25,h) * (1/factor - 1)));
        }
        function north() {
            camera.flyTo({destination:C.Cartesian3.clone(camera.positionWC),
                orientation:{heading:0,pitch:camera.pitch,roll:0}, duration:reducedMotion()?0:0.9});
        }

        const movement = {KeyW:'forward',ArrowUp:'forward',KeyS:'back',ArrowDown:'back',KeyA:'left',ArrowLeft:'left',KeyD:'right',ArrowRight:'right'};
        const events = new AbortController();
        const listen = (el,event,fn) => el.addEventListener(event,fn,{signal:events.signal});
        listen(window,'keydown',e => {
            if (!active || !walking || e.altKey || e.metaKey || e.ctrlKey || e.defaultPrevented ||
                e.target.closest('input,textarea,select,button,dialog,[contenteditable]')) return;
            if (e.key === 'Shift') keys.add('run');
            if (movement[e.code]) { keys.add(movement[e.code]); e.preventDefault(); }
        });
        listen(window,'keyup',e => keys.delete(e.key === 'Shift' ? 'run' : movement[e.code]));
        listen(window,'blur',() => keys.clear());
        for (const b of document.querySelectorAll('[data-key]')) {
            listen(b,'pointerdown',e => { e.preventDefault(); b.setPointerCapture(e.pointerId); keys.add(b.dataset.key); });
            for (const ev of ['pointerup','pointercancel','lostpointercapture']) listen(b,ev,() => keys.delete(b.dataset.key));
        }
        let lastTick = performance.now();
        scene.preRender.addEventListener(() => {
            const now = performance.now(), dt = Math.min(0.15,(now-lastTick)*0.001);
            lastTick = now;
            if (!walking || airborne) return;
            const forward = Number(keys.has('forward')) - Number(keys.has('back'));
            const right = Number(keys.has('right')) - Number(keys.has('left'));
            const step = (keys.has('run')?165:32) * dt / Math.max(1,Math.hypot(forward,right));
            const c = camera.positionCartographic, angle = camera.heading;
            const lat = c.latitude + (forward*Math.cos(angle)-right*Math.sin(angle))*step / 6378137;
            const lon = c.longitude + (forward*Math.sin(angle)+right*Math.cos(angle))*step / (6378137*Math.cos(lat));
            const ground = globe.getHeight(new C.Cartographic(lon,lat));
            const fallback = heightAt(toDeg(lon),toDeg(lat));
            const h = Number.isFinite(ground) && ground > 0 ? ground : fallback;
            if (h === undefined) return;
            const z = standing(toDeg(lon),toDeg(lat),h);
            if (!forward && !right && Math.abs(z-c.height)<0.035 && Math.abs(Math.sin(camera.roll))<0.002) return;
            camera.setView({destination:C.Cartesian3.fromRadians(lon,lat,z),orientation:{heading:angle,pitch:camera.pitch,roll:0}});
        });

        const handler = new C.ScreenSpaceEventHandler(canvas), Type = C.ScreenSpaceEventType;
        handler.setInputAction(e => {
            const site = scene.pick(e.position)?.id?.lagunaSite;
            if (site) visit(site);
        },Type.LEFT_CLICK);
        handler.setInputAction(e => {
            if (scene.pick(e.position)?.id?.lagunaSite) return;
            const xy = pick(e.position.x,e.position.y);
            if (xy && Flood.index(...xy) >= 0) walk(...xy,camera.heading);
        },Type.LEFT_DOUBLE_CLICK);
        let pending;
        handler.setInputAction(e => {pending = e.endPosition;},Type.MOUSE_MOVE);
        listen(canvas,'mouseleave',() => {pending = null; probe();});
        listen(canvas,'pointerdown',interrupt);
        listen(canvas,'wheel',() => interrupt());
        scene.postRender.addEventListener(() => {
            if (pending) {
                const xy = pick(pending.x,pending.y); pending = null;
                if (xy) probe(...xy);
                else probe();
            }
            const heading = Math.round(toDeg(camera.heading) * 10) / 10;
            if (heading !== lastHeading) {
                $('compassRose').style.transform = 'rotate('+(-heading)+'deg)';
                lastHeading = heading;
            }
            const now = performance.now();
            if (qualityPick !== 'auto' || quality !== 'medium' || now < averageStart || document.hidden) return;
            if (++samples && now-averageStart > 2800) {
                const fps = samples*1000/(now-averageStart);
                poor = fps < 21 ? poor+1 : 0;
                averageStart = now; samples = 0;
                // Cambiar las etapas fuera del render evita destruir el framebuffer en uso.
                if (poor >= 2) setTimeout(() => {
                    if (active && state.quality === 'auto') {configure('low'); refresh();}
                },0);
            }
        });

        function sound() {
            const c = camera.positionCartographic, alt = c.height - terrainOffset;
            return {heading:camera.heading,near:clamp(1-(alt-state.level)/2500,0,1),
                altitude:clamp((alt-2600)/1500,0,1), overWater:Flood.isWet(toDeg(c.longitude),toDeg(c.latitude)),
                falls:falls.running ? clamp(1 - (alt-2450)/2200,0,1) : 0};
        }
        function destroy() {
            if (viewer.isDestroyed()) return;
            stop(); events.abort(); handler.destroy(); viewer.destroy();
        }
        return {go,zoom,north,land,walk,orbit,stop,cancelLanding,refresh,syncLevel,setActive,sound,destroy,falls,
            overviewDuringFalls(frame){go(frame,false,true);},
            get walking(){return walking;}, get local(){return local;}};
    }
    return {create};
})();
