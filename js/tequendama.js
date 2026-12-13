'use strict';

// Secuencia del relato de Bochica. Una sola consulta del perfil del cañón
// alimenta los chorros y el rocío. Interrumpirla invalida las esperas pendientes.
const LagunaFalls = {
    create({Cesium, viewer, terrainOffset, local, groundHeight, heightAt, timeout, reducedMotion, resetClock, quality}) {
        const {clamp} = Sabana;
        let generation = 0, cleanup, shake;
        const rate = () => ({low:54,medium:145,high:260})[quality()];
        const Falls = {
            lat: 4.5753, lon: -74.2922, headingDeg: 282, systems: [], lip: null, running: false,
            dropImage() {
                const c = document.createElement('canvas'); c.width = c.height = 64;
                const g = c.getContext('2d'), grd = g.createRadialGradient(32, 32, 2, 32, 32, 30);
                grd.addColorStop(0, 'rgba(255,255,255,1)'); grd.addColorStop(0.45, 'rgba(235,245,255,0.55)'); grd.addColorStop(1, 'rgba(235,245,255,0)');
                g.fillStyle = grd; g.fillRect(0, 0, 64, 64);
                return c;
            },
            offset(lon, lat, meters, headingDeg) {
                const h = Cesium.Math.toRadians(headingDeg), R = 6378137;
                return [lon + Math.sin(h) * meters / (R * Math.cos(Cesium.Math.toRadians(lat))) * 180 / Math.PI,
                        lat + Math.cos(h) * meters / R * 180 / Math.PI];
            },
            async start() {
                this.stop(true);
                const ticket = generation;
                this.running = true;
                // Las partículas avanzan con el reloj de la escena: se deja correr en tiempo real
                viewer.clock.multiplier = 1;
                viewer.clock.shouldAnimate = true;
                const lipLon = this.lon, lipLat = this.lat;
                const top = await groundHeight(lipLon, lipLat);
                if (generation !== ticket) return false;
                this.lip = { lon: lipLon, lat: lipLat, h: top };
                const img = this.dropImage(), scene = viewer.scene;
                // Perfil del cañón aguas abajo (cada 10 m): el modelo de relieve suaviza el
                // acantilado, así que el agua se desliza pegada a él en vez de atravesarlo.
                const STEP = 10, profile = [];
                const samples = [];
                for (let d = 0; d <= 450; d += STEP) { const [lo, la] = this.offset(lipLon, lipLat, d, this.headingDeg); samples.push(Cesium.Cartographic.fromDegrees(lo, la)); }
                try {
                    if (local) throw new Error('Perfil local');
                    await timeout(Cesium.sampleTerrainMostDetailed(viewer.terrainProvider, samples), 3500);
                    samples.forEach(c => profile.push(c.height > 0 ? c.height : top));
                } catch {
                    for (const c of samples) {
                        const h = heightAt(Cesium.Math.toDegrees(c.longitude),Cesium.Math.toDegrees(c.latitude));
                        profile.push(h ?? top);
                    }
                }
                if (generation !== ticket) return false;
                const lipCart = Cesium.Cartesian3.fromDegrees(lipLon, lipLat, top);
                const enu = Cesium.Transforms.eastNorthUpToFixedFrame(lipCart);
                const hdg = Cesium.Math.toRadians(this.headingDeg);
                const downstream = Cesium.Matrix4.multiplyByPointAsVector(enu, new Cesium.Cartesian3(Math.sin(hdg), Math.cos(hdg), 0), new Cesium.Cartesian3());
                const up = new Cesium.Cartesian3(), rel = new Cesium.Cartesian3(), tmp = new Cesium.Cartesian3(), carto = new Cesium.Cartographic();
                const fall = (p, dt) => {
                    Cesium.Cartesian3.normalize(p.position, up);
                    Cesium.Cartesian3.add(p.velocity, Cesium.Cartesian3.multiplyByScalar(up, -9.8 * dt, tmp), p.velocity);
                    const d = Cesium.Cartesian3.dot(Cesium.Cartesian3.subtract(p.position, lipCart, rel), downstream);
                    const i = clamp(Math.floor(d / STEP), 0, profile.length - 2), f = clamp(d / STEP - i, 0, 1);
                    const ground = profile[i] * (1 - f) + profile[i + 1] * f + 1.5;
                    const c = Cesium.Cartographic.fromCartesian(p.position, undefined, carto);
                    if (c && c.height < ground) {
                        Cesium.Cartesian3.add(p.position, Cesium.Cartesian3.multiplyByScalar(up, ground - c.height, tmp), p.position);
                        const vUp = Cesium.Cartesian3.dot(p.velocity, up);
                        if (vUp < 0) {
                            Cesium.Cartesian3.add(p.velocity, Cesium.Cartesian3.multiplyByScalar(up, -vUp, tmp), p.velocity);
                            Cesium.Cartesian3.add(p.velocity, Cesium.Cartesian3.multiplyByScalar(downstream, -vUp * 0.7, tmp), p.velocity);
                        }
                    }
                };
                // Dirección del chorro: horizontal hacia el cañón, levemente hacia abajo
                const h = Cesium.Math.toRadians(this.headingDeg), e = Cesium.Math.toRadians(12);
                const dir = new Cesium.Cartesian3(Math.sin(h) * Math.cos(e), Math.cos(h) * Math.cos(e), -Math.sin(e));
                const z = Cesium.Cartesian3.UNIT_Z;
                const axis = Cesium.Cartesian3.normalize(Cesium.Cartesian3.cross(z, dir, new Cesium.Cartesian3()), new Cesium.Cartesian3());
                const rot = Cesium.Matrix3.fromQuaternion(Cesium.Quaternion.fromAxisAngle(axis, Math.acos(Cesium.Cartesian3.dot(z, dir))));
                for (const side of [-35, 0, 35]) {
                    const [lo, la] = this.offset(lipLon, lipLat, side, this.headingDeg + 90);
                    this.systems.push(scene.primitives.add(new Cesium.ParticleSystem({
                        image: img,
                        modelMatrix: Cesium.Transforms.eastNorthUpToFixedFrame(Cesium.Cartesian3.fromDegrees(lo, la, top + 4)),
                        emitterModelMatrix: Cesium.Matrix4.fromRotationTranslation(rot, Cesium.Cartesian3.ZERO),
                        emitter: new Cesium.ConeEmitter(Cesium.Math.toRadians(14)),
                        emissionRate: rate(),
                        minimumSpeed: 5, maximumSpeed: 11,
                        minimumParticleLife: 5.0, maximumParticleLife: 7.0,
                        startColor: new Cesium.Color(0.86, 0.93, 1.0, 0.75), endColor: new Cesium.Color(1.0, 1.0, 1.0, 0.05),
                        startScale: 1.0, endScale: 4.0,
                        minimumImageSize: new Cesium.Cartesian2(3, 3), maximumImageSize: new Cesium.Cartesian2(7, 7),
                        sizeInMeters: true,
                        updateCallback: fall
                    })));
                }
                // Rocío: nube que sube desde el pozo al pie del salto
                // Pozo: el punto más bajo del cañón en los primeros 400 m aguas abajo
                let bLon = lipLon, bLat = lipLat, bottom = top;
                for (let d = 60; d <= 400; d += STEP) {
                    const hh = profile[d/STEP];
                    if (hh >= bottom) continue;
                    bottom = hh;
                    [bLon,bLat] = this.offset(lipLon,lipLat,d,this.headingDeg);
                }
                this.systems.push(scene.primitives.add(new Cesium.ParticleSystem({
                    image: img,
                    modelMatrix: Cesium.Transforms.eastNorthUpToFixedFrame(Cesium.Cartesian3.fromDegrees(bLon, bLat, bottom + 8)),
                    emitter: new Cesium.SphereEmitter(45),
                    emissionRate: 22,
                    minimumSpeed: 0.8, maximumSpeed: 3,
                    minimumParticleLife: 5, maximumParticleLife: 9,
                    startColor: new Cesium.Color(1, 1, 1, 0.14), endColor: new Cesium.Color(1, 1, 1, 0),
                    startScale: 1.0, endScale: 2.2,
                    minimumImageSize: new Cesium.Cartesian2(18, 18), maximumImageSize: new Cesium.Cartesian2(36, 36),
                    sizeInMeters: true
                })));
                return true;
            },
            // El caudal baja a medida que la laguna se vacía
            setFlow(f) {
                this.systems.forEach((s, i) => { s.emissionRate = (i < 3 ? rate() : 22) * clamp(f, 0.08, 1); });
            },
            stop(immediate) {
                generation++;
                cancelAnimationFrame(shake);
                clearTimeout(cleanup);
                this.running = false;
                this.systems.forEach(s => { s.emissionRate = 0; });
                const release = () => {
                    if (viewer.isDestroyed()) return;
                    this.systems.forEach(s => viewer.scene.primitives.remove(s));
                    this.systems = [];
                    viewer.clock.shouldAnimate = false;
                    resetClock();
                };
                if (immediate || reducedMotion()) release();
                else cleanup = setTimeout(release, 9200);
            },
            viewpoint(duration) {
                const lip = this.lip || { lon: this.lon, lat: this.lat, h: 2450 + terrainOffset };
                const [vLon, vLat] = this.offset(lip.lon, lip.lat, 650, this.headingDeg + 20);
                return new Promise((resolve) => viewer.camera.flyTo({
                    destination: Cesium.Cartesian3.fromDegrees(vLon, vLat, lip.h + 110),
                    orientation: { heading: Cesium.Math.toRadians(this.headingDeg + 200), pitch: Cesium.Math.toRadians(-14), roll: 0 },
                    duration: reducedMotion() ? 0 : duration, complete: () => resolve(true), cancel: () => resolve(false)
                }));
            }
        };

        // Sacudida breve de la cámara (el sismo que abre la roca)
        function quake(seconds) {
            if (reducedMotion()) return;
            const cam = viewer.camera, end = performance.now() + seconds * 1000;
            const base = { heading: cam.heading, pitch: cam.pitch };
            const tick = () => {
                const left = (end - performance.now()) / (seconds * 1000);
                if (left <= 0) { cam.setView({ orientation: { heading: base.heading, pitch: base.pitch, roll: 0 } }); return; }
                const a = 0.012 * left;
                cam.setView({ orientation: { heading: base.heading + (Math.random() - 0.5) * a, pitch: base.pitch + (Math.random() - 0.5) * a, roll: (Math.random() - 0.5) * a } });
                shake = requestAnimationFrame(tick);
            };
            tick();
        }


        return Object.assign(Falls, {quake});
    }
};
