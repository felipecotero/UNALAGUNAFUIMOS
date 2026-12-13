'use strict';
// Mapa geográfico local. Las dos mitades de una comparación usan exactamente
// la misma proyección, escala y centro. Se dibuja solo cuando algo cambia.
const LagunaAtlas = {
    create({canvas, state, Flood, insets, reducedMotion, probe, visit, interrupt, toast, caption}) {
        const { SITES, TOWNS, RIVERS, CAMELLONES, DEM, PLANS, STOPS, clamp, layerFor } = Sabana;
        const ctx = canvas.getContext('2d', {alpha: false});
        const relief = LagunaTerrain.canvas(DEM, Flood.dem);
        const km = 110.9;
        const plans = new Map(), urban = new Map(), pointers = new Map();
        let codes, active = false, pending = 0, motion = 0;
        let view = null, width, height, ratio, hits, gesture = null;
        let waterLevel, colorKey, contourStep;
        const sheet = (factor = 1) => {
            const el = document.createElement('canvas');
            el.width = DEM.nx * factor; el.height = DEM.ny * factor;
            return el;
        };
        const water = sheet(), lines = sheet(3);
        const wet = water.getContext('2d'), pixels = wet.createImageData(water.width, water.height);
        let urbanFailed = false;
        LagunaFiles.urban().then(data => { codes = data; refresh(); }).catch(() => {
            urbanFailed = true;
            refresh();
        });

        function getPlan(id) {
            if (!plans.has(id)) {
                const img = new Image();
                plans.set(id, img);
                img.onload = refresh;
                img.onerror = () => {
                    plans.set(id, null);
                    if (active && (layerFor(state).plan === id || (state.compare && state.reference === id))) toast('No se pudo abrir el plano histórico. El relieve sigue disponible.');
                    refresh();
                };
                img.src = PLANS[id].file;
            }
            const img = plans.get(id);
            return img && img.complete && img.naturalWidth ? img : null;
        }

        function city(year) {
            if (!codes || !year) return null;
            if (!urban.has(year)) {
                // Conservamos como máximo dos años en memoria, incluso durante
                // el barrido de toda la serie WSF con el deslizador.
                if (urban.size >= 2) urban.delete(urban.keys().next().value);
                const cv = sheet(5), c = cv.getContext('2d');
                const img = c.createImageData(cv.width, cv.height), rgba = img.data;
                for (let i = 0; i < codes.length; i++) {
                    const v = codes[i];
                    if (!v || v > year - 1984) continue;
                    const p = i * 4;
                    rgba[p] = 255; rgba[p+1] = 223 - 1.45 * v; rgba[p+2] = 159 - 2.5 * v; rgba[p+3] = 244;
                }
                c.putImageData(img, 0, 0);
                urban.set(year, cv);
            }
            return urban.get(year);
        }

        function lake(level) {
            if (waterLevel === level) return water;
            waterLevel = level;
            const d = pixels.data, {dem, mask} = Flood;
            for (let i = 0; i < mask.length; i++) {
                const p = i * 4;
                if (!mask[i]) { d[p+3] = 0; continue; }
                const depth = Math.max(0, level - dem[i]);
                const shallows = Math.exp(-depth / 18);
                const edge = mask[i - 1] && mask[i + 1] && mask[i - DEM.nx] && mask[i + DEM.nx] ? 0 : 1;
                d[p] = 7 + 43 * shallows + 73 * edge;
                d[p+1] = 73 + 84 * shallows + 52 * edge;
                d[p+2] = 90 + 71 * shallows + 51 * edge;
                d[p+3] = 235;
            }
            wet.putImageData(pixels, 0, 0);
            return water;
        }

        function isolines(step) {
            if (step === contourStep) return lines;
            contourStep = step;
            const c = lines.getContext('2d');
            const img = c.createImageData(lines.width, lines.height);
            for (let j = 0; j < lines.height; j++) {
                const lat = DEM.north - (j+0.5) * DEM.step / 3;
                for (let i = 0; i < lines.width; i++) {
                    const lon = DEM.west + (i+0.5) * DEM.step / 3;
                    const h = LagunaTerrain.height(DEM, Flood.dem, lon, lat);
                    const fade = Math.abs(h / step - Math.round(h / step));
                    if (fade > 0.115) continue;
                    const p = (j * lines.width + i) * 4;
                    img.data[p] = 239; img.data[p+1] = 226; img.data[p+2] = 180;
                    img.data[p+3] = Math.round(126 * (1 - fade / 0.115));
                }
            }
            c.putImageData(img, 0, 0);
            return lines;
        }

        function resize() {
            width = canvas.clientWidth || innerWidth;
            height = canvas.clientHeight || innerHeight;
            ratio = Math.min(2, window.devicePixelRatio || 1);
            const w = Math.round(width * ratio), h = Math.round(height * ratio);
            if (canvas.width !== w || canvas.height !== h) {
                canvas.width = w; canvas.height = h;
            }
        }
        function center() {
            const {top, bottom} = insets();
            return [width / 2, (height + top - bottom) / 2];
        }
        function frame([lon, lat, span]) {
            const {top, bottom} = insets();
            const avail = Math.min(width * 1.45, Math.max(128, height - top - bottom));
            return {lon, lat, size: avail * km / span};
        }
        function limit() {
            const [cx, cy] = center();
            const size = view.size = clamp(view.size, Math.min(width, height) * 0.83, 85000);
            const marginX = Math.min(0.36, cx / size), marginY = Math.min(0.34, cy / size);
            view.lon = clamp(view.lon, DEM.west + marginX, DEM.east - marginX);
            view.lat = clamp(view.lat, DEM.south + marginY, DEM.north - marginY);
        }
        function map(lon, lat) {
            const [x, y] = center();
            return [x + (lon - view.lon) * view.size, y - (lat - view.lat) * view.size];
        }
        function coords(x, y) {
            const [cx, cy] = center();
            return [view.lon + (x-cx) / view.size, view.lat - (y-cy) / view.size];
        }
        function path(list) {
            ctx.beginPath();
            for (let i = 0; i < list.length; i += 2) {
                const p = map(list[i], list[i+1]);
                if (!i) ctx.moveTo(...p);
                else ctx.lineTo(...p);
            }
        }
        function land(style) {
            if (colorKey?.style === style) return colorKey.cv;
            const cv = sheet(), c = cv.getContext('2d');
            c.drawImage(relief, 0, 0);
            const img = c.getImageData(0, 0, cv.width, cv.height);
            for (let i = 0; i < img.data.length; i += 4) {
                const d = img.data;
                const luma = d[i] * 0.26 + d[i+1] * 0.61 + d[i+2] * 0.13;
                if (style === 'white') {
                    d[i] = luma * 0.72 + 69; d[i+1] = luma * 0.72 + 78; d[i+2] = luma * 0.72 + 74;
                } else {
                    const tint = style === 'ancestral' ? 0.84 : 0.7;
                    d[i] *= tint * 0.94; d[i+1] = d[i+1] * tint + 3; d[i+2] = d[i+2] * tint + 15;
                }
            }
            c.putImageData(img, 0, 0);
            // Desvanecer los bordes del área de datos sin inventar relieve fuera de ella.
            c.globalCompositeOperation = 'destination-in';
            for (const [x,y] of [[cv.width,0],[0,cv.height]]) {
                const fade = c.createLinearGradient(0,0,x,y);
                fade.addColorStop(0,'transparent'); fade.addColorStop(0.07,'#fff');
                fade.addColorStop(0.93,'#fff'); fade.addColorStop(1,'transparent');
                c.fillStyle = fade; c.fillRect(0,0,cv.width,cv.height);
            }
            colorKey = {style, cv};
            return cv;
        }

        function drawMap(layer, reference = false) {
            const [west, north] = map(DEM.west, DEM.north);
            const rect = [west, north, view.size, view.size * (DEM.north - DEM.south)];
            ctx.fillStyle = '#102e31';
            ctx.fillRect(0, 0, width, height);
            ctx.imageSmoothingEnabled = true;
            ctx.drawImage(land(state.style), ...rect);
            if (state.contours) ctx.drawImage(isolines(state.contourStep), ...rect);
            if (layer.plan) {
                const img = getPlan(layer.plan);
                const [w,s,e,n] = PLANS[layer.plan].rect;
                if (img) ctx.drawImage(img, ...map(w,n), (e-w) * view.size, (n-s) * view.size);
            }
            if (layer.urban || (layer.recent && state.history && state.style !== 'white')) {
                const img = city(layer.urban || 2015);
                if (img) {
                    ctx.imageSmoothingEnabled = view.size < 5200;
                    ctx.drawImage(img, ...rect);
                    ctx.imageSmoothingEnabled = true;
                }
            }
            if (!reference && state.fields) {
                for (const field of CAMELLONES) {
                    ctx.save();
                    path(field);
                    ctx.closePath();
                    ctx.fillStyle = '#425a34';
                    ctx.fill(); ctx.clip();
                    ctx.strokeStyle = '#add5a6'; ctx.lineWidth = 2;
                    const step = Math.max(4, view.size * 0.00095);
                    const [x,y] = map(field[0], field[1]);
                    for (let k = -14; k < 55; k++) {
                        const xx = x + k * step;
                        ctx.beginPath(); ctx.moveTo(xx, y); ctx.lineTo(xx - view.size * 0.01, y + view.size * 0.06); ctx.stroke();
                    }
                    ctx.restore();
                }
            }
            if (!layer.plan && (state.rivers || reference)) {
                ctx.lineCap = 'round';
                ctx.lineJoin = 'round';
                for (const river of RIVERS) {
                    path(river.c);
                    ctx.strokeStyle = '#1a4659'; ctx.lineWidth = river.w * 0.61 + 1.2; ctx.stroke();
                    ctx.strokeStyle = '#85e3ef'; ctx.lineWidth = river.w * 0.56; ctx.stroke();
                }
            }
            if (!reference && Flood.count) ctx.drawImage(lake(state.level), ...rect);
        }

        function labels(layer) {
            const occupied = [], {top,bottom} = insets();
            const endX = state.compare ? width * state.split - 10 : width - 13;
            ctx.textBaseline = 'middle';
            ctx.lineJoin = 'round';
            function mark(lon, lat, title, type, site) {
                const [x,y] = map(lon,lat);
                if (x < 10 || x > endX || y < top || y > height - bottom) return;
                const place = type === 'site';
                const selected = site && state.site === site;
                const color = place ? '#ffe2a6' : type === 'town' ? '#f8f7ed' : '#ffe4ad';
                const size = place ? 5 : 3;
                ctx.font = (place ? '600 13' : '500 12') + 'px system-ui, sans-serif';
                const w = ctx.measureText(title).width;
                const labelX = x + 10 + w > endX ? x - w - 10 : x + 10;
                const x0 = Math.min(labelX, x - size) - 4, x1 = Math.max(labelX + w, x + size) + 4;
                if (!selected && (x0 < 0 || occupied.some(([a,b,c]) => x0 < b && x1 > a && Math.abs(y-c) < 27))) return;
                occupied.push([x0,x1,y]);
                if (place) hits.push({site,x0,x1,y});
                ctx.fillStyle = color;
                ctx.strokeStyle = '#0d252adc';
                ctx.lineWidth = 2.8;
                ctx.beginPath(); ctx.arc(x,y,size,0,2*Math.PI); ctx.stroke(); ctx.fill();
                if (selected) { ctx.strokeStyle = color; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(x,y,9,0,Math.PI*2); ctx.stroke(); }
                ctx.lineWidth = 3.6;
                ctx.strokeStyle = '#14272be8';
                ctx.strokeText(title,labelX,y);
                ctx.fillText(title,labelX,y);
            }
            if (state.site) mark(state.site.lon,state.site.lat,state.site.name,'site',state.site);
            layer.markers.forEach(([name,lat,lon]) => mark(lon,lat,name,'history'));
            if (state.sites) SITES.forEach(s => { if (s !== state.site) mark(s.lon,s.lat,s.name,'site',s); });
            if (state.towns) TOWNS.forEach(([name,lat,lon]) => mark(lon,lat,name,'town'));
        }

        function draw() {
            pending = 0;
            if (!active) return;
            resize();
            if (!view) view = frame(STOPS[state.stop].frame);
            limit();
            ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
            const layer = layerFor(state);
            hits = [];
            drawMap(layer);
            const right = state.compare && (PLANS[state.reference] ? {plan:state.reference} : {urban:state.reference});
            if (right) {
                ctx.save(); ctx.beginPath(); ctx.rect(width * state.split, 0, width, height); ctx.clip();
                drawMap(right, true);
                ctx.restore();
            }
            labels(layer);
            let info = 'Mapa físico · Modelo de elevación de la Sabana';
            if (layer.plan) info = plans.get(layer.plan) === null ? 'Plano no disponible · Mapa físico' : PLANS[layer.plan].credit.split('. Wikimedia')[0];
            if (right.plan && layer.plan) info = 'Planos de Santafé (1791, copia de 1816) y Bogotá (1938)';
            if (layer.urban || (layer.recent && state.history && state.style !== 'white') || right.urban) {
                const code = layer.urban || 2015;
                if (urbanFailed) info = 'Huella urbana no disponible · Mapa físico';
                else if (!codes) info = 'Cargando la huella urbana…';
                else info = 'Ocre · Huella urbana ' + (state.compare ? 'WSF' : 'hasta ' + code) + ' · DLR';
            }
            const box = 85 * km / view.size;
            const scale = [0.01,0.02,0.05,0.1,0.2,0.5,1,2,5,10,20,50].filter(n => n <= box).at(-1) || 0.01;
            caption(info, {px: scale * view.size / km, label: scale >= 1 ? scale + ' km' : Math.round(scale*1000) + ' m'});
        }
        function refresh() {
            if (active && !pending) pending = requestAnimationFrame(draw);
        }
        function stop() {
            cancelAnimationFrame(motion);
            motion = 0;
        }
        function go(target, immediate = false) {
            stop();
            resize();
            const to = frame(target);
            if (!view || !active || immediate || reducedMotion()) {
                view = to; refresh(); return;
            }
            const from = {...view}, start = performance.now();
            const update = time => {
                const fraction = clamp((time - start) / 1100, 0, 1);
                const t = fraction * fraction * (3 - 2 * fraction);
                const blend = k => from[k] + (to[k] - from[k]) * t;
                view = {lon:blend('lon'), lat:blend('lat'), size: from.size * Math.pow(to.size/from.size, t)};
                refresh();
                motion = fraction < 1 ? requestAnimationFrame(update) : 0;
            };
            motion = requestAnimationFrame(update);
        }
        function zoom(factor, point = center()) {
            stop();
            const [lon,lat] = coords(...point);
            view.size *= factor; limit();
            const after = coords(...point);
            view.lon += lon - after[0]; view.lat += lat - after[1];
            limit(); refresh();
        }
        const touch = e => [e.clientX, e.clientY];
        function pinch() {
            const [a,b] = [...pointers.values()];
            if (!a) return null;
            return b ? {xy:[(a[0]+b[0])/2,(a[1]+b[1])/2],distance: Math.max(1,Math.hypot(a[0]-b[0],a[1]-b[1])),moved:true}
                     : {xy:a,distance:0,moved:false};
        }
        const hit = ([x,y]) => hits?.find(h => x >= h.x0 - 5 && x <= h.x1 + 5 && Math.abs(y - h.y) < 17);
        function inspect(point, tap = false) {
            const found = hit(point);
            canvas.style.cursor = found ? 'pointer' : 'grab';
            if (tap && found) { visit(found.site); return; }
            probe(...coords(...point), state.compare && point[0] > width * state.split);
        }
        canvas.addEventListener('pointerdown', e => {
            if (!active || !view || e.button !== 0) return;
            stop(); interrupt();
            canvas.setPointerCapture(e.pointerId);
            pointers.set(e.pointerId,touch(e)); gesture = pinch();
            canvas.style.cursor = 'grabbing';
        });
        canvas.addEventListener('pointermove', e => {
            if (!view || !active) return;
            if (!pointers.has(e.pointerId)) { if (!gesture && e.pointerType === 'mouse') inspect(touch(e)); return; }
            pointers.set(e.pointerId,touch(e));
            const next = pinch();
            const dx = next.xy[0]-gesture.xy[0], dy = next.xy[1]-gesture.xy[1];
            if (!gesture.moved && Math.hypot(dx,dy) < 5) return;
            view.lon -= dx / view.size; view.lat += dy / view.size;
            if (next.distance && gesture.distance) zoom(next.distance / gesture.distance, next.xy);
            gesture = {...next, moved:true};
            limit(); refresh(); probe();
        });
        function release(e) {
            if (!pointers.delete(e.pointerId)) return;
            if (e.type === 'pointerup' && !gesture.moved) inspect(touch(e),true);
            gesture = pinch();
            if (gesture) gesture.moved = true;
            else canvas.style.cursor = 'grab';
        }
        for (const event of ['pointerup','pointercancel','lostpointercapture']) canvas.addEventListener(event,release);
        canvas.addEventListener('pointerleave',() => probe());
        canvas.addEventListener('wheel', e => {
            if (!active || !view || e.altKey) return;
            e.preventDefault(); interrupt();
            zoom(Math.exp(-clamp(e.deltaY * (e.deltaMode ? 0.045 : 0.002), -0.7, 0.7)),touch(e));
        },{passive:false});
        canvas.addEventListener('keydown', e => {
            if (!active || !view) return;
            const delta = {ArrowRight:[1,0],ArrowLeft:[-1,0],ArrowUp:[0,1],ArrowDown:[0,-1]}[e.key];
            if (!delta && !['+','=','-'].includes(e.key)) return;
            e.preventDefault(); stop(); interrupt();
            if (!delta) return zoom(e.key === '-' ? 0.7 : 1.4);
            view.lon += delta[0]*66/view.size; view.lat += delta[1]*66/view.size;
            limit(); refresh();
        });
        window.addEventListener('resize',refresh);
        return {
            go, zoom, refresh, stop,
            setActive(on) {
                active = on;
                if (on) draw();
                else { stop(); pointers.clear(); gesture = null; }
            }
        };
    }
};
