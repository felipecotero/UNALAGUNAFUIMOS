(() => {
    'use strict';
    const { STOPS, SITES, TRACKS, DEM, LEVEL_MIN, LEVEL_MAX, LEVEL_DEFAULT, clamp, levelNote, linkedStop } = Sabana;
    const $ = id => document.getElementById(id);
    const all = sel => Array.from(document.querySelectorAll(sel));
    const click = (id, fn) => $(id).addEventListener('click',fn);
    const text = (id, value) => { if ($(id).textContent !== String(value)) $(id).textContent = value; };
    const esc = value => String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
    const pressed = (button,on) => button.setAttribute('aria-pressed',String(on));
    const label = (button,name) => {button.title = name; button.setAttribute('aria-label',name);};
    const two = value => String(value).padStart(2,'0');
    const simplify = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
    const paths = {
        info:'M12 21.5a9.5 9.5 0 1 0 0-19 9.5 9.5 0 0 0 0 19 M12 11v5.5 M12 7.5v.1',
        wave:'M2 10v4 M6 6v12 M10 2v20 M14 7v10 M18 4v16 M22 10v4',
        arrow:'M3 12h17m-6.5-6.5L20 12l-6.5 6.5',
        phones:'M3 16v-4a9 9 0 0 1 18 0v4 M3 14a2 2 0 0 1 2-2h2v8H5a2 2 0 0 1-2-2z M21 14a2 2 0 0 0-2-2h-2v8h2a2 2 0 0 0 2-2z',
        water:'M2 6q2.5-3 5 0t5 0 5 0 5 0 M2 12q2.5-3 5 0t5 0 5 0 5 0 M2 18q2.5-3 5 0t5 0 5 0 5 0',
        boat:'M2 11h20l-4 5H6z M12 11V3l6 5h-6 M2 20q3-2 5 0t5 0 5 0 5 0',
        pin:'M19.5 10C19.5 15.5 12 22 12 22S4.5 15.5 4.5 10a7.5 7.5 0 0 1 15 0 M15 10a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
        layers:'M2 7l10-5 10 5-10 5z M2 12l10 5 10-5 M2 17l10 5 10-5',
        play:'M6 3l14 9-14 9z', pause:'M6 4h3.7v16H6z M14.3 4H18v16h-3.7z',
        muted:'M11 4L6 9H3v6h3l5 5z M16 9l6 6m0-6l-6 6',
        full:'M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5',
        aim:'M20 12a8 8 0 1 1-16 0 8 8 0 1 1 16 0 M12 1v5m0 12v5M1 12h5m12 0h5M12 12v.1',
        plus:'M4 12h16M12 4v16', minus:'M4 12h16', close:'M5 5l14 14M19 5 5 19',
        chevron:'M9 5l7 7-7 7', left:'M15 5l-7 7 7 7', down:'M5 9l7 7 7-7', up:'M5 15l7-7 7 7',
        flight:'M2 11l20-8-8 19-3-8-9-3z M11 14l9-9',
        walk:'M16 4a2 2 0 1 1-4 0 2 2 0 0 1 4 0 M4 13l3-4 5-1 4 4 4 1m-8-5-2 7 5 2 1 5M10 15l-2 4-4 2',
        compare:'M9 4H3v16h6M15 4h6v16h-6M12 2v20',
        split:'M8 6l-6 6 6 6m8-12 6 6-6 6'
    };
    const icon = name => '<svg viewBox="0 0 24 24" width="20" height="20" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" fill="'+
        (['play','pause'].includes(name)?'currentColor':'none')+'" aria-hidden="true"><path d="'+paths[name]+'"/></svg>';
    all('[data-icon]').forEach(node => { node.innerHTML = icon(node.dataset.icon); });
    const params = new URLSearchParams(location.search);
    const entry = Sabana.route(params);
    const preferAtlas = entry.atlas || location.protocol === 'file:';
    const start = entry.stop;
    if (params.has('epoca')) {
        const d = STOPS[start];
        const period = d.urban ? entry.year : d.period;
        text('welcome','Tu viaje comienza en «'+d.title+'» ('+period+'). Desde allí puedes recorrer las siete épocas de la Sabana de Bogotá.');
    }
    const state = {
        stop:start, year:1985, level:LEVEL_DEFAULT, linked:false, history:true, site:null,
        style:'ancestral', sites:true, towns:false, rivers:false, fields:false, contours:false, contourStep:50,
        time:540, snow:false, snowLine:3350, shadows:true, glare:true, haze:34, cloud:32, quality:'auto',
        compare:false, split:0.5, reference:2015
    };
    const prefersMotion = matchMedia('(prefers-reduced-motion: reduce)');
    $('motion').checked = prefersMotion.matches;
    const reducedMotion = () => $('motion').checked;
    document.body.classList.toggle('reduced',reducedMotion());
    let Flood, atlas, globe, loading3d = false, want3d = !preferAtlas, open = false, is3d = false;
    let timer, playing = false, frameId, tourTimer, returnTimer, sceneId = 0, performing = false;
    const stopDuration = 14000;
    let remaining = stopDuration, deadline = 0;
    let currentTab = '', toastTimer, probeTimer, lastFocus, walked = false, return3d = false;
    let viewport = {top:85,bottom:210};
    const insets = () => viewport;
    const view = () => is3d ? globe : atlas;

    function toast(message,ms=4200) {
        if (!open) return;
        text('notification',message);
        $('notification').hidden = false;
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => { $('notification').hidden = true; },ms);
    }
    function probe(lon,lat,reference = false) {
        clearTimeout(probeTimer);
        const h = LagunaTerrain.height(DEM,Flood.dem,lon,lat);
        if (!open || h === undefined || currentTab || !$('story').hidden) {
            $('probe').hidden = true; return;
        }
        const wet = !reference && Flood.isWet(lon,lat) && h < state.level;
        const where = innerWidth > 730 ? lat.toFixed(3)+'° N · '+Math.abs(lon).toFixed(3)+'° O · ' : '';
        text('probe',where + Math.round(h)+' m s. n. m.' + (wet ? ' · ≈ '+Math.round(state.level-h)+' m de agua' : ''));
        $('probe').hidden = false;
        probeTimer = setTimeout(() => { $('probe').hidden = true; },2400);
    }
    function caption(note,scale) {
        text('sourceLine',note);
        $('scale').hidden = !scale;
        if (scale) {
            const bar = $('scale').firstElementChild;
            bar.style.width = Math.round(scale.px)+'px';
            bar.textContent = scale.label;
        }
    }
    const Sound = LagunaAudio.create({$,TRACKS,esc,toast,clamp});
    const player = $('player');
    function audioScene() {
        if (!open || !Sound.enabled || !Flood) return;
        const point = state.site;
        const water = Flood.count > 0;
        const camera = is3d ? globe.sound() : {
            near:point ? 0.75 : 0.38, altitude:point ? 0.33 : 0.45, heading:0,
            overWater:water && (!point || Flood.isWet(point.lon,point.lat)),falls:performing?0.85:0
        };
        Sound.update({...camera,
            wet:water ? clamp(0.32 + Math.sqrt(Flood.count/40000)*0.73,0,1) : 0,
            urban:state.stop < 3 ? 0 : state.stop === 3 ? 0.23 : state.stop === 6 ? 1 : 0.52 + 0.4*clamp((state.year-1985)/30,0,1)
        });
    }
    function currentTrack() {
        player.hidden = !player.getAttribute('src');
        $('trackPause').hidden = player.paused || player.ended || !!player.error;
    }
    ['play','pause','loadedmetadata','ended','error'].forEach(name => player.addEventListener(name,currentTrack));
    click('trackPause',() => player.pause());
    click('soundBtn',audioScene);
    function updateLayout() {
        if (!open) return;
        const h = $('guide').offsetHeight;
        const bottomSheet = currentTab ? $('panel') : $('story');
        const occupied = !bottomSheet.hidden && innerWidth <= 720 && innerHeight > 540
            ? innerHeight - bottomSheet.getBoundingClientRect().top + 12 : 0;
        const next = {top:$('toolbar').getBoundingClientRect().bottom+10,bottom:occupied || h || 70};
        $('explorer').style.setProperty('--guideHeight',(h || 66)+'px');
        $('explorer').style.setProperty('--navigation',Math.ceil(next.top)+'px');
        if (next.top !== viewport.top || next.bottom !== viewport.bottom) {
            viewport = next;
            atlas?.refresh();
        }
    }
    const observer = new ResizeObserver(updateLayout);
    ['toolbar','guide','story','panel'].forEach(id => observer.observe($(id)));
    window.addEventListener('resize',updateLayout);

    function fillBar(el) {
        const fraction = (Number(el.value)-Number(el.min))/(Number(el.max)-Number(el.min));
        el.style.setProperty('--fill',fraction*100+'%');
    }
    function showGuide(on) {
        $('guide').hidden = !on;
        $('restore').hidden = on;
        document.body.classList.toggle('guide-off',!on);
        updateLayout();
    }
    function mode(walk) {
        if (walked === walk) return;
        walked = walk;
        document.body.classList.toggle('walking',walk);
        $('walkpad').hidden = !walk;
        pressed($('camWalk'),walk); pressed($('camOrbit'),!walk);
        text('camHint',walk?'Arrastra para mirar. Avanza con las flechas o W A S D. Sobre la laguna vas en balsa.':'Arrastra para explorar. Haz doble clic para caminar o navegar en balsa.');
        showGuide(!walk);
        if (walk) {
            closePanel();
            document.activeElement?.blur();
        }
    }
    function qualityLabel(value) {
        const names = {low:'Ligera · El agua refleja el cielo. Menos muestras de niebla y nubes.',
            medium:'Equilibrada · El agua refleja el cielo y el relieve cercano.',
            high:'Alta · Reflejos del relieve y sombras más detalladas en las nubes.'};
        text('qualityInfo',names[value]);
    }

    function modeButton() {
        const button = $('viewMode');
        text('viewMode',is3d?'2D':'3D');
        label(button,is3d?'Ver el atlas 2D':loading3d?'Preparando el vuelo 3D':'Explorar en 3D');
        button.dataset.loading = String(loading3d);
        button.dataset.ready = String(!is3d && !!globe);
        button.setAttribute('aria-busy',String(loading3d));
        if (!is3d) $('compassRose').style.transform = '';
        if (location.protocol === 'file:') button.hidden = true;
    }
    function activate(use3d) {
        try { switchView(use3d); }
        catch (error) {
            if (!use3d) throw error;
            fail(error);
        }
    }
    function switchView(use3d) {
        cancelScene();
        if (is3d && !use3d) {globe.setActive(false); mode(false);}
        is3d = use3d && !!globe;
        document.body.classList.toggle('is3d',is3d);
        $('cesiumContainer').hidden = !is3d;
        $('credits').hidden = !is3d;
        $('atlas').hidden = is3d;
        atlas.setActive(!is3d);
        if (is3d) globe.setActive(true);
        modeButton(); syncTools(); narrative();
        view().go(STOPS[state.stop].frame,true);
        updateLayout(); audioScene();
    }
    function fail(error) {
        console.warn('Se mantiene el atlas 2D.',error?.message || 'Motor no disponible');
        want3d = false;
        if (is3d && globe) activate(false);
        if (globe) {globe.destroy();globe = null;}
        $('cesiumContainer').replaceChildren();
        $('credits').replaceChildren();
        modeButton();
        text('engineStatus','El atlas utiliza datos locales. Reintenta el vuelo con el botón 3D cuando haya conexión y WebGL.');
        toast('Seguimos en el atlas 2D. Puedes volver a intentar el vuelo con el botón 3D.',6200);
    }
    async function prepare3d() {
        if (loading3d || globe || location.protocol === 'file:') return;
        loading3d = true;
        modeButton();
        try {
            globe = await LagunaGlobe.create({$, state, Flood, reducedMotion, probe, visit, interrupt, toast, caption, fail, mode, qualityLabel});
            text('engineStatus',globe.local?'Vuelo sobre el modelo local de relieve.':'Vuelo 3D disponible. El atlas 2D utiliza el modelo de elevación local.');
            if (open && want3d && !state.compare && !performing) activate(true);
        } catch(error) {fail(error);}
        finally {loading3d = false;modeButton();}
    }
    function enter(withSound) {
        if (open || !Flood) return;
        open = true;
        Sound.setEnabled(withSound);
        $('intro').hidden = true;
        $('explorer').hidden = false;
        updateLayout();
        applyStop(start);
        state.year = entry.year;
        setWater(entry.level,false);
        activate(want3d && !!globe);
        if (entry.reference) compare(entry.reference);
        if (want3d && !globe) prepare3d();
        $('steps').children[start].focus({preventScroll:true});
        timer = setInterval(audioScene,300);
        audioScene();
    }
    function cover() {
        pause(); closePanel(); hideStory(); cancelScene();
        player.pause(); Sound.setEnabled(false);
        clearInterval(timer);
        open = false;
        if (is3d) globe.setActive(false);
        atlas.setActive(false);
        mode(false); showGuide(true);
        state.compare = false; state.linked = false; comparisonUI();
        $('explorer').hidden = true;
        $('intro').hidden = false;
        $('enterSound').focus({preventScroll:true});
    }
    function refreshLayoutForSheet() {
        document.body.classList.toggle('has-tools',!!currentTab);
        document.body.classList.toggle('sheet',!!currentTab || !$('story').hidden);
        updateLayout();
    }
    const titles = {agua:'El agua',lugares:'Lugares',mapa:'Capas y luz',sonido:'Sonido'};
    function closePanel(focus = false) {
        $('panel').hidden = true;
        currentTab = '';
        all('[data-tab]').forEach(b => b.setAttribute('aria-expanded','false'));
        if (focus && lastFocus) lastFocus.focus({preventScroll:true});
        refreshLayoutForSheet();
    }
    function tool(name,trigger) {
        interrupt();
        if (currentTab === name) {closePanel(true);return;}
        hideStory();
        lastFocus = trigger || document.querySelector('[data-tab="'+name+'"]');
        currentTab = name;
        text('panelTitle',titles[name]);
        $('panel').hidden = false;
        all('[data-tab]').forEach(b => {
            const chosen = b.dataset.tab === name;
            b.setAttribute('aria-expanded',String(chosen));
            $('tab-'+b.dataset.tab).hidden = !chosen;
        });
        $('panel').querySelector('.scroll').scrollTop = 0;
        $('probe').hidden = true;
        $('closePanel').focus({preventScroll:true});
        refreshLayoutForSheet();
    }
    function story(title,meta,body) {
        closePanel();
        text('storyTitle',title); text('storyMeta',meta);text('storyBody',body);
        $('story').hidden = false;
        $('stopScene').hidden = !performing;
        $('probe').hidden = true;
        storyLevel();
        refreshLayoutForSheet();
    }
    function hideStory() {
        if ($('story').hidden && !state.site) return;
        $('story').hidden = true;
        state.site = null;
        all('.place.active').forEach(b => b.classList.remove('active'));
        refreshLayoutForSheet();
        view()?.refresh();
    }
    function storyLevel() {
        if (!state.site) {text('storyLevel','');return;}
        const {lon,lat} = state.site;
        const h = LagunaTerrain.height(DEM,Flood.dem,lon,lat);
        if (h === undefined) {text('storyLevel','');return;}
        const under = Flood.isWet(lon,lat) && h < state.level;
        const water = under?' · ≈ '+Math.round(state.level-h)+' m bajo el agua simulada':'';
        text('storyLevel','Cota del modelo local ≈ '+Math.round(h)+' m s. n. m.'+water);
    }
    function visit(site) {
        interrupt(); closePanel();
        if (state.compare) endComparison(false);
        state.site = site;
        all('.place').forEach((b,i) => b.classList.toggle('active',SITES[i] === site));
        story(site.name,site.mun,site.story);
        view().refresh();
        if (is3d) globe.walk(site.lon,site.lat);
        else atlas.go([site.lon,site.lat,13]);
    }

    const flags = {layerSites:'sites',layerTowns:'towns',layerRivers:'rivers',layerFields:'fields',
        toggleLink:'linked',toggleHistory:'history',toggleSnow:'snow',toggleContours:'contours',toggleShadows:'shadows',toggleGlare:'glare'};
    const ranges = {timeSlider:'time',hazeSlider:'haze',cloudSlider:'cloud',snowSlider:'snowLine',contourSlider:'contourStep'};
    function describeStyle() {
        const note = state.style === 'white' ? 'La maqueta oculta las capas históricas. Activa la cartografía para recuperarlas.'
            : state.style === 'ancestral' ? 'Recreación del paisaje de la Sabana con el relieve actual.'
            : is3d ? 'La base satelital combina imágenes de distintas fechas.' : 'El mapa físico representa la altitud y la pendiente.';
        text('styleNote',note);
    }
    function syncTools() {
        for (const [id,k] of Object.entries(flags)) $(id).checked = state[k];
        $('toggleHistory').checked = state.history && state.style !== 'white';
        for (const [id,k] of Object.entries(ranges)) $(id).value = state[k];
        $('yearSlider').max = is3d ? 2017 : 2015;
        $('yearSlider').value = Math.min(state.year,Number($('yearSlider').max));
        text('yearEnd',$('yearSlider').max);
        text('yearVal',STOPS[state.stop].urban ? $('yearSlider').value : 'Elegir año');
        $('contourOpts').hidden = !state.contours; $('snowOpts').hidden = !state.snow;
        text('snowVal',state.snowLine+' m'); text('contourVal',state.contourStep+' m');
        text('cloudVal',state.cloud+'%'); text('hazeVal',state.haze+'%');
        text('timeVal',two(Math.floor(state.time/60))+':'+two(state.time%60));
        $('timeSlider').setAttribute('aria-valuetext',$('timeVal').textContent);
        all('[data-style]').forEach(b => pressed(b,b.dataset.style===state.style));
        all('[data-time]').forEach(b => pressed(b,+b.dataset.time===state.time));
        pressed($('camOrbit'),!walked); pressed($('camWalk'),walked);
        all('input[type=range]').forEach(fillBar);
        describeStyle();
    }
    function levelUI() {
        const h = state.level;
        text('levelValue',h);
        text('levelNote',levelNote(h,Flood.count));
        $('levelSlider').value = h;
        $('levelSlider').setAttribute('aria-valuetext',h+' metros sobre el nivel del mar');
        fillBar($('levelSlider'));
        $('btnDry').disabled = h === LEVEL_MIN && !frameId;
        const ready = h >= 2570;
        $('sail').title = $('camBoat').title = ready ? 'Navegar frente al cerro de Majuy' : 'Llenar la laguna a 2600 m y navegar';
        const sailLabel = ready ? ' Navegar en balsa' : ' Llenar y navegar en balsa';
        if ($('sail').lastChild.textContent !== sailLabel) $('sail').lastChild.textContent = sailLabel;
        if (state.stop === 6 && $('action').lastChild?.nodeType === Node.TEXT_NODE) {
            const action = h === LEVEL_DEFAULT ? 'Mover el agua' : 'Llenar la laguna';
            if ($('action').lastChild.textContent !== action) $('action').lastChild.textContent = action;
        }
        $('btnFill').disabled = h === LEVEL_DEFAULT && !frameId;
        storyLevel();
    }
    const actions = [['water','Mover el agua'],['play','Ver el relato'],['pin','Plaza Mayor'],['aim','Ver el plano'],['layers','Cambiar año'],['layers','Cambiar año'],['water','Llenar la laguna']];
    function narrative() {
        const i = state.stop, d = STOPS[i];
        text('counter',two(i+1)+' / '+two(STOPS.length));
        text('period',d.urban ? (is3d?state.year:Math.min(2015,state.year)) : d.period);
        text('era',d.title);
        let copy = d.text;
        if (!is3d && i === 6) copy = 'El ocre muestra la última huella disponible, de 2015. Vuelve a llenar la laguna sobre este relieve y busca tu barrio.';
        if (is3d && d.urban && state.year > 2015) copy = 'La huella urbana llega hasta 2015. El fondo muestra la imagen de Catastro disponible más reciente hasta la fecha seleccionada, si logra cargar.';
        if (state.compare) copy = 'Arrastra la división para comparar el mismo lugar. Elige otro mapa arriba a la derecha. Las alineaciones son aproximadas.';
        text('narrative',copy);
        $('action').innerHTML = icon(actions[i][0])+(i === 6 && state.level === LEVEL_DEFAULT ? 'Mover el agua' : actions[i][1]);
        $('previous').disabled = i===0;
        $('next').disabled = i===STOPS.length-1;
        if (!playing) playLabel();
        $('steps').style.setProperty('--progress',i/(STOPS.length-1)*100+'%');
        Array.from($('steps').children).forEach((button,j) => {
            if (i===j) button.setAttribute('aria-current','step');
            else button.removeAttribute('aria-current');
            button.classList.toggle('past',j<i);
        });
        updateLayout();
    }

    function applyStop(index,keepWater = false) {
        const d = STOPS[index];
        state.stop = index;
        remaining = stopDuration;
        state.year = d.urban || 1985;
        state.history = true; state.style = d.style;
        for (const k of ['sites','towns','rivers','fields']) state[k] = !!d[k];
        if (!keepWater) state.level = d.level;
        Flood.compute(state.level);
        levelUI(); syncTools(); narrative();
    }
    function travel(index,auto = false) {
        if (index < 0 || index >= STOPS.length) return;
        if (!auto) pause();
        if (!is3d) want3d = false;
        cancelScene();
        closePanel(); hideStory();
        if (state.compare) endComparison(true);
        state.linked = false;
        showGuide(true);
        applyStop(index);
        view().refresh();
        view().go(STOPS[index].frame);
        $('probe').hidden = true;
        audioScene();
    }
    function playLabel() {
        label($('play'),state.stop === STOPS.length-1 ? 'Repetir viaje'
            : remaining < stopDuration ? 'Continuar viaje' : 'Reproducir viaje');
    }
    function pause() {
        if (playing) remaining = Math.max(200,deadline-performance.now());
        clearTimeout(tourTimer);
        playing = false;
        $('play').classList.remove('playing');
        playLabel();
    }
    function interrupt() {
        if (is3d) globe.cancelLanding();
        else want3d = false;
        pause();
        if (performing || frameId) cancelScene();
    }
    function schedule() {
        clearTimeout(tourTimer);
        if (!playing) return;
        deadline = performance.now()+remaining;
        tourTimer = setTimeout(() => {
            if (!playing) return;
            if (state.stop >= STOPS.length-1) {pause();return;}
            travel(state.stop+1,true);
            if (state.stop === STOPS.length-1) {pause();return;}
            schedule();
        },remaining);
    }
    function play() {
        if (playing) {pause();return;}
        if (state.stop === STOPS.length-1) travel(0);
        else {
            cancelScene(); closePanel(); hideStory();
            if (state.compare) endComparison(true);
        }
        playing = true;
        $('play').classList.add('playing');
        label($('play'),'Pausar viaje');
        schedule();
    }
    function setWater(value,linked = state.linked) {
        const h = clamp(Math.round(value),LEVEL_MIN,LEVEL_MAX);
        state.level = h; Flood.compute(h);
        if (linked && linkedStop(h) !== state.stop) {
            if (state.compare) endComparison(false);
            applyStop(linkedStop(h),true);
            view().refresh();
        } else if (is3d) globe.syncLevel();
        else atlas.refresh();
        levelUI();
    }
    function cancelScene() {
        clearTimeout(returnTimer); sceneId++;
        cancelAnimationFrame(frameId); frameId = null;
        if (performing) {
            performing = false;
            if (is3d) globe.stop();
            else atlas.stop();
            $('stopScene').hidden = true;
        }
        if (Flood) levelUI();
    }
    function animate(target,speed,onEnd) {
        const start = performance.now(), from = state.level, token = sceneId;
        const duration = reducedMotion()?0:Math.abs(target-from)*1000/speed;
        const tick = now => {
            if (token !== sceneId) return;
            const t = duration ? clamp((now-start)/duration,0,1) : 1;
            setWater(from + (target-from)*t);
            if (is3d && performing) globe.falls.setFlow(1-t);
            if (t < 1) frameId = requestAnimationFrame(tick);
            else {frameId = null;levelUI();onEnd?.();}
        };
        frameId = requestAnimationFrame(tick);
    }
    function changeWater(target) {
        interrupt(); cancelScene();
        if (state.compare) endComparison(false);
        animate(target,Math.max(12,Math.abs(state.level-target)/7));
    }
    async function drain() {
        interrupt(); cancelScene();
        if (state.compare) endComparison(true);
        closePanel(); hideStory();
        if (state.stop !== 0 && state.stop !== 1) applyStop(0);
        state.linked = false; $('toggleLink').checked = false;
        if (state.level < 2560) setWater(LEVEL_DEFAULT);
        if (is3d) {globe.orbit();globe.stop();}
        view().refresh();
        performing = true;
        const id = sceneId;
        showGuide(false);
        story('Bochica abre el Tequendama','Relato muisca',
            'Cuentan que la gente se refugió en los cerros cuando subieron las aguas. Bochica apareció sobre el arcoíris, golpeó la roca y abrió el paso hacia el Salto del Tequendama.');
        try {
            if (is3d) {
                const ok = await globe.falls.start();
                if (!ok || id !== sceneId) return;
                const arrived = await globe.falls.viewpoint(2.5);
                if (id !== sceneId) return;
                if (!arrived) {cancelScene();return;}
                globe.falls.quake(1.25);
            } else {
                state.sites = true;
                $('layerSites').checked = true;
                atlas.go([-74.247,4.64,33]);
            }
            returnTimer = setTimeout(() => {
                if (id === sceneId && performing) {
                    if (is3d) globe.overviewDuringFalls(STOPS[0].frame);
                    else atlas.go(STOPS[0].frame);
                }
            },6800);
            animate(LEVEL_MIN,Math.max(3.6,(state.level-LEVEL_MIN)/25),() => {
                if (id !== sceneId) return;
                clearTimeout(returnTimer);
                if (is3d) globe.falls.stop(false);
                performing = false;
                $('stopScene').hidden = true;
                text('storyLevel','El agua ha bajado. Puedes volver a llenar la laguna desde Agua.');
                if (reducedMotion()) view().go(STOPS[0].frame,true);
            });
        } catch {
            if (id !== sceneId) return;
            cancelScene();
            toast('Se mostrará el descenso del agua desde la Sabana.');
            view().go(STOPS[0].frame);
            animate(LEVEL_MIN,8);
        }
    }

    function comparisonUI() {
        $('comparison').hidden = !state.compare;
        pressed($('compare'),state.compare);
        $('compare').querySelector('span').textContent = state.compare ? 'Cerrar comparación' : 'Comparar';
        const d = STOPS[state.stop];
        const left = d.plan || (d.urban ? Math.min(2015,state.year) : d.key === 'hoy' ? 2015 : null);
        text('leftCaption',d.key === 'hoy' ? 'Huella de 2015' : d.urban ? left : d.tick);
        for (const option of $('rightCaption').options) option.disabled = Number(option.value) === left;
        $('rightCaption').value = state.reference;
        $('split').value = Math.round(state.split*100);
        $('comparison').style.setProperty('--split',state.split*100+'%');
        $('split').setAttribute('aria-valuetext',Math.round(state.split*100)+' % para el mapa de la izquierda');
    }
    function endComparison(returnToView) {
        state.compare = false;
        comparisonUI();
        if (returnToView && return3d && globe) {want3d = true; activate(true);narrative();}
        else { atlas.refresh(); narrative(); }
        return3d = false;
    }
    function compare(reference) {
        interrupt(); closePanel();hideStory();
        if (state.compare) {endComparison(true);return;}
        return3d = is3d;
        if (is3d) activate(false);
        state.compare = true;state.split = 0.5;
        const useEarlier = state.stop === 3 || state.stop === 6 || (STOPS[state.stop].urban && state.year >= 2015);
        state.reference = reference || (state.stop === 2 ? 1938 : useEarlier ? 1985 : 2015);
        if (state.style === 'white') state.style = STOPS[state.stop].style;
        state.history = true;
        syncTools(); narrative(); comparisonUI(); atlas.refresh();
        $('split').focus({preventScroll:true});
    }

    function chooseYear(year) {
        interrupt();
        if (state.compare) endComparison(false);
        const jump = !STOPS[state.stop].urban;
        const idx = year < 2015 ? 4 : 5;
        state.linked = false;
        if (jump || idx !== state.stop) applyStop(idx,!jump);
        state.year = year;
        state.history = true;
        if (state.style === 'white') state.style = 'sat';
        syncTools(); narrative(); view().refresh();
        if (jump) view().go(STOPS[idx].frame);
    }
    function focusAction() {
        interrupt();
        switch(state.stop) {
            case 0: tool('agua',$('action'));break;
            case 1: drain();break;
            case 2:
                closePanel(); hideStory();
                state.history = true; state.style = STOPS[2].style;
                view().refresh(); syncTools();
                view().go([-74.076,4.59817,1.5]);break;
            case 3: view().go(STOPS[3].frame);break;
            case 4: case 5:
                tool('mapa',$('action'));
                $('yearSlider').focus({preventScroll:true});
                break;
            case 6:
                if (state.level === LEVEL_DEFAULT) tool('agua',$('action'));
                else changeWater(LEVEL_DEFAULT);
        }
    }

    function wireControls() {
        click('enterSound',() => enter(true)); click('enterSilent',() => enter(false));
        click('backCover',cover);
        click('retry',boot);
        all('[data-info]').forEach(b => b.addEventListener('click',() => {
            pause();
            $('shareBlock').hidden = !open || location.protocol === 'file:';
            $('linkField').hidden = true;
            text('linkResult','');
            $('info').showModal();
            $('info').querySelector('.scroll').scrollTop = 0;
        }));
        click('copyLink',async () => {
            const url = Sabana.stopUrl(location.href,state,is3d);
            try {
                await navigator.clipboard.writeText(url);
                text('linkResult','Enlace copiado. Conserva la época, el agua y la comparación.');
            } catch {
                $('linkField').value = url;
                $('linkField').hidden = false;
                $('linkField').select();
                text('linkResult','Selecciona y copia el enlace.');
            }
        });
        $('motion').addEventListener('change',() => {
            document.body.classList.toggle('reduced',reducedMotion());
            if (open && reducedMotion()) {cancelScene();view().stop();}
        });
        if (!document.fullscreenEnabled) $('full').hidden = true;
        click('full',async () => {
            try {
                if (document.fullscreenElement) await document.exitFullscreen();
                else await document.documentElement.requestFullscreen();
            } catch {toast('La pantalla completa no está disponible aquí.');}
        });
        document.addEventListener('fullscreenchange',() => {
            label($('full'),document.fullscreenElement?'Salir de pantalla completa':'Pantalla completa');
            updateLayout();
        });
        all('[data-tab]').forEach(b => b.addEventListener('click',() => tool(b.dataset.tab,b)));
        click('closePanel',() => closePanel(true)); closePanel();
        click('closeStory',() => {
            interrupt();
            hideStory();
            if (!walked) showGuide(true);
        });
        click('stopScene',() => {cancelScene();hideStory();showGuide(true);view().go(STOPS[state.stop].frame);});
        click('viewMode',() => {
            interrupt(); closePanel();hideStory();
            if (state.compare) endComparison(false);
            want3d = !is3d;
            if (!want3d || globe) {activate(want3d);narrative();}
            else {
                toast('Preparando el vuelo. Mientras tanto puedes recorrer el atlas.');
                prepare3d();
            }
        });
        click('frame',() => {
            interrupt(); hideStory();closePanel();
            view().go(STOPS[state.stop].frame);
            if (!walked) showGuide(true);
        });
        click('overview',() => {
            interrupt(); closePanel(); hideStory();
            view().go(STOPS[0].frame);
        });
        click('compass',() => {interrupt();globe.north();});
        click('zoomIn',() => {interrupt(); view().zoom(1.45);});
        click('zoomOut',() => {interrupt();view().zoom(1/1.45);});
        click('camWalk',() => {interrupt(); closePanel(); if (!walked) globe.land();});
        const sail = () => {
            interrupt(); closePanel(); hideStory();
            const refill = state.level < 2570;
            if (refill) {
                state.linked = false;
                $('toggleLink').checked = false;
                setWater(LEVEL_DEFAULT);
            }
            // Frente a Majuy. El punto queda a más de diez metros bajo la
            // superficie incluso en el nivel mínimo que admite esta vista.
            globe.walk(-74.12,4.788,-0.12);
            toast((refill ? 'Laguna a 2600 m. ' : '') + 'En balsa frente a Majuy. Arrastra para mirar y usa las flechas para avanzar.',7200);
        };
        click('sail',sail); click('camBoat',sail);
        const fly = () => {interrupt();closePanel(); hideStory();globe.orbit();showGuide(true);};
        click('camOrbit',fly);click('leaveWalk',fly);
        SITES.forEach((site,i) => {
            const b = document.createElement('button');
            b.className = 'place';
            b.innerHTML = '<b>'+two(i+1)+'</b><span><strong>'+esc(site.name)+'</strong><br><small>'+esc(site.mun)+'</small></span>';
            b.addEventListener('click',() => visit(site));
            $('places').append(b);
        });
        $('searchPlace').addEventListener('input',e => {
            const search = simplify(e.target.value);
            const buttons = all('.place');
            buttons.forEach((b,i) => b.hidden = !simplify(SITES[i].name+' '+SITES[i].mun).includes(search));
            $('noPlaces').hidden = buttons.some(b => !b.hidden);
        });
        STOPS.forEach((d,i) => {
            const b = document.createElement('button');
            b.textContent = d.tick;
            label(b,d.tick+' · '+d.title);
            b.addEventListener('click',() => travel(i));
            $('steps').append(b);
        });
        $('steps').addEventListener('keydown',e => {
            const next = {ArrowLeft:state.stop-1,ArrowRight:state.stop+1,Home:0,End:STOPS.length-1}[e.key];
            if (next === undefined) return;
            e.preventDefault(); travel(next);
            $('steps').children[state.stop].focus({preventScroll:true});
        });
        click('play',play);click('previous',() => travel(state.stop-1)); click('next',() => travel(state.stop+1));
        click('collapse',() => {pause();showGuide(false);$('restore').focus({preventScroll:true});});
        click('restore',() => {showGuide(true);$('collapse').focus({preventScroll:true});});
        click('action',focusAction);
        click('compare',() => compare());
        $('rightCaption').addEventListener('change',e => {
            state.reference = Number(e.target.value);
            atlas.refresh();
        });
        const split = value => {
            state.split = clamp(Math.round(value),6,94)/100;
            comparisonUI();atlas.refresh();
        };
        $('split').addEventListener('input',e => split(e.target.value));
        $('split').addEventListener('pointerdown',e => {
            e.preventDefault();
            $('split').focus({preventScroll:true});
            $('split').setPointerCapture(e.pointerId);
        });
        $('split').addEventListener('pointermove',e => {
            if ($('split').hasPointerCapture(e.pointerId)) split(e.clientX/innerWidth*100);
        });
        click('btnDrain',drain);
        click('btnFill',() => changeWater(LEVEL_DEFAULT));
        click('btnDry',() => changeWater(LEVEL_MIN));
        $('levelSlider').addEventListener('input',e => {
            const next = Number(e.target.value);
            interrupt();setWater(next);
        });
        $('yearSlider').addEventListener('input',e => chooseYear(Number(e.target.value)));
        for (const [id,key] of Object.entries(flags)) $(id).addEventListener('change',e => {
            interrupt(); state[key] = e.target.checked;
            if (key === 'linked' && state.linked) setWater(state.level);
            if (key === 'history' && state.history && state.style === 'white') state.style = STOPS[state.stop].style;
            syncTools(); view().refresh();
        });
        for (const [id,key] of Object.entries(ranges)) $(id).addEventListener('input',e => {
            state[key] = Number(e.target.value);
            syncTools(); view().refresh();
        });
        all('[data-style]').forEach(b => b.addEventListener('click',() => {
            state.style = b.dataset.style;
            syncTools(); view().refresh();
        }));
        all('[data-time]').forEach(b => b.addEventListener('click',() => {
            state.time = Number(b.dataset.time);
            syncTools(); view().refresh();
        }));
        $('quality').addEventListener('change',e => {state.quality = e.target.value; view().refresh();});
        document.addEventListener('input',e => {if (e.target.type==='range') fillBar(e.target);});
        $('explorer').addEventListener('wheel',e => {
            if (!open || !e.altKey || e.target.tagName !== 'CANVAS') return;
            e.preventDefault(); e.stopPropagation(); interrupt();
            setWater(state.level-Math.sign(e.deltaY)*Math.max(1,Math.round(Math.abs(e.deltaY)/10)));
            toast(state.level+' m s. n. m. · '+levelNote(state.level,Flood.count),1500);
        },{passive:false,capture:true});
        document.addEventListener('keydown',e => {
            if (!open || e.key!=='Escape' || $('info').open) return;
            if (currentTab) closePanel(true);
            else if (!$('story').hidden) $('closeStory').click();
            else if (state.compare) endComparison(true);
            else if (walked) fly();
            else if (playing || performing || frameId) interrupt();
            else showGuide($('guide').hidden);
        });
        document.addEventListener('visibilitychange',() => {
            if (!open) return;
            if (document.hidden) {
                pause();
                if (performing) cancelScene();
            }
            if (is3d) globe.setActive(!document.hidden);
        });
    }

    async function boot() {
        $('retry').hidden = true;
        text('loadStatus','Preparando el relieve…');
        try {
            Flood = LagunaBasin.create(await LagunaFiles.elevation());
            Flood.compute(LEVEL_DEFAULT);
            atlas = LagunaAtlas.create({canvas:$('atlas'),state,Flood,insets,reducedMotion,probe,visit,interrupt,toast,caption});
            $('enterSound').disabled = $('enterSilent').disabled = false;
            text('loadStatus','');
            text('engineStatus',location.protocol==='file:'?'Atlas local. Abre la versión web para recorrer el territorio en 3D.':'El vuelo 3D requiere conexión. El atlas utiliza los datos del proyecto.');
            modeButton();
            if (!preferAtlas) prepare3d();
        } catch (error) {
            console.warn('No se pudo preparar la Sabana.',error);
            text('loadStatus','No se pudo leer el relieve de la Sabana. Comprueba que la carpeta de datos esté disponible.');
            $('retry').hidden = false;
        }
    }
    wireControls();
    boot();
})();
