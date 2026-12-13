'use strict';

// El ambiente se sintetiza al activarlo. Los relatos conservan los controles del
// reproductor nativo y se pueden escuchar incluso sin Web Audio.
const LagunaAudio = {
    create({ $, TRACKS, esc, toast, clamp }) {
        const button = $('soundBtn'), toggle = $('toggleAmbience'), volumeSlider = $('volSlider');
        const player = $('player');
        const scene = { wet: 0.4, near: 0, overWater: false, altitude: 1, heading: 0, falls: 0, urban: 0 };
        let ctx, master, water, shore, wind, falls, city, traffic;
        let requested = false, ducked = false, volume = Number(volumeSlider.value) / 100;
        let sleepTimer, dropTimer, generation = 0;
        const enabled = () => requested && volume > 0;
        const audible = () => enabled() && !document.hidden;
        const ramp = (param, value, seconds) => param.setTargetAtTime(value, ctx.currentTime, seconds);

        function build() {
            ctx = new (window.AudioContext || window.webkitAudioContext)();
            master = ctx.createGain();
            master.gain.value = 0;
            master.connect(ctx.destination);

            // Una cama estéreo de ruido, con canales independientes y distintos
            // puntos de entrada. Los filtros se mantienen vivos al cerrar el bucle.
            const noise = ctx.createBuffer(2, Math.round(6.37 * ctx.sampleRate), ctx.sampleRate);
            const scale = Math.sqrt(ctx.sampleRate / 48000);
            for (let channel = 0; channel < 2; channel++) {
                const data = noise.getChannelData(channel);
                for (let i = 0; i < data.length; i++) data[i] = (2 * Math.random() - 1) * scale;
            }
            function modulate(param, frequency, amount) {
                const lfo = ctx.createOscillator(), depth = ctx.createGain();
                lfo.frequency.value = frequency;
                depth.gain.value = amount;
                lfo.connect(depth);
                depth.connect(param);
                lfo.start();
            }
            function layer(type, frequency, q, period, offset) {
                const source = ctx.createBufferSource(), filter = ctx.createBiquadFilter();
                const movement = ctx.createGain(), gain = ctx.createGain();
                const pan = ctx.createStereoPanner ? ctx.createStereoPanner() : ctx.createGain();
                source.buffer = noise;
                source.loop = true;
                filter.type = type;
                filter.frequency.value = frequency;
                filter.Q.value = q;
                gain.gain.value = 0;
                source.connect(filter);
                filter.connect(movement);
                movement.connect(gain);
                gain.connect(pan);
                pan.connect(master);
                modulate(movement.gain, 1 / period, 0.25);
                modulate(movement.gain, 1 / (period * 2.37), 0.14);
                modulate(filter.frequency, 1 / (period * 1.73), frequency * 0.23);
                source.start(0, offset);
                return { gain: gain.gain, pan: pan.pan, frequency: filter.frequency };
            }
            water = layer('lowpass', 430, -3, 8.1, 0);
            shore = layer('bandpass', 1050, 0.92, 3.4, 1.73);
            wind = layer('bandpass', 510, 1.2, 13.7, 3.61);
            falls = layer('bandpass', 810, 0.44, 4.9, 5.43);
            // Una base grave lejana y una franja más aguda que cruza el estéreo
            // sugieren la ciudad reciente sin tapar las voces ni imitar una sirena.
            city = layer('bandpass', 215, 2.2, 23.3, 2.85);
            traffic = layer('bandpass', 1120, 1.05, 9.7, 0.81);
            if (traffic.pan) modulate(traffic.pan, 0.045, 0.36);
        }

        // Burbujas breves a ambos lados de la balsa. Se retiran al
        // alejarnos del agua y mientras habla la narración.
        function scheduleDrop() {
            const intensity = scene.near * Math.sqrt(scene.wet);
            if (!ctx || !audible() || ducked || !scene.overWater || intensity < 0.15) {
                clearTimeout(dropTimer);
                dropTimer = null;
                return;
            }
            if (dropTimer) return;
            dropTimer = setTimeout(() => {
                dropTimer = null;
                if (ctx.state === 'running') {
                    const t = ctx.currentTime, pitch = 420 + Math.random() * 900;
                    const bubble = ctx.createOscillator(), gain = ctx.createGain();
                    bubble.frequency.setValueAtTime(pitch, t);
                    bubble.frequency.exponentialRampToValueAtTime(pitch * 1.55, t + 0.075);
                    gain.gain.setValueAtTime(0, t);
                    gain.gain.linearRampToValueAtTime(0.018 + Math.random() * 0.028, t + 0.004);
                    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
                    bubble.connect(gain);
                    if (ctx.createStereoPanner) {
                        const pan = ctx.createStereoPanner();
                        pan.pan.value = Math.random() * 1.5 - 0.75;
                        gain.connect(pan);
                        pan.connect(master);
                    } else gain.connect(master);
                    bubble.start(t);
                    bubble.stop(t + 0.13);
                }
                scheduleDrop();
            }, (350 + Math.random() * 1300) / intensity);
        }

        function mixScene() {
            if (!ctx || !audible()) return;
            const { wet, near, overWater, altitude, heading } = scene;
            const lake = Math.sqrt(wet) * (overWater ? 1 : 0.45);
            const urban = scene.urban * (0.68 + 0.32 * near) * (overWater ? 0.45 : 1);
            ramp(water.gain, lake * (0.21 + 0.46 * near), 0.8);
            ramp(water.frequency, 325 + 220 * near, 1.1);
            ramp(shore.gain, 0.12 * lake * near, 0.55);
            ramp(wind.gain, 0.085 + 0.13 * altitude + 0.045 * (1 - wet), 1.2);
            ramp(wind.frequency, 380 + 330 * altitude, 1.4);
            ramp(falls.gain, 0.29 * scene.falls, 0.6);
            ramp(city.gain, 0.28 * urban, 1.8);
            ramp(traffic.gain, 0.04 * urban, 1.4);
            // El viento conserva su dirección al girar la cámara.
            if (wind.pan) ramp(wind.pan, -0.55 * Math.cos(heading), 0.35);
            if (shore.pan) ramp(shore.pan, 0.36 * Math.sin(heading), 0.45);
            if (traffic.pan) ramp(traffic.pan, 0.31 * Math.cos(heading), 0.45);
            scheduleDrop();
        }

        function mixMaster() {
            if (!ctx) return;
            const target = audible() ? volume * (ducked ? 0.14 : 1) : 0;
            ramp(master.gain, target, target === 0 ? 0.024 : ducked ? 0.055 : 0.32);
        }

        function showAmbience() {
            const on = enabled();
            button.classList.toggle('on', on);
            button.setAttribute('aria-pressed', String(on));
            button.setAttribute('aria-label', 'Paisaje sonoro');
            button.title = on ? 'Silenciar paisaje sonoro' : 'Activar paisaje sonoro';
            toggle.checked = on;
            volumeSlider.value = Math.round(100 * volume);
            $('volVal').textContent = volumeSlider.value + '%';
            volumeSlider.setAttribute('aria-valuetext', $('volVal').textContent);
        }

        function syncAmbience() {
            const token = ++generation;
            clearTimeout(sleepTimer);
            showAmbience();
            if (!audible()) {
                scheduleDrop();
                if (ctx) {
                    mixMaster();
                    // Termina el fundido antes de detener el procesamiento de audio.
                    sleepTimer = setTimeout(() => ctx.suspend().catch(() => {}), 210);
                }
                return;
            }
            function unavailable() {
                if (token !== generation) return;
                requested = false;
                showAmbience();
                scheduleDrop();
                if (ctx) ctx.close().catch(() => {});
                ctx = null;
                toast('No se pudo activar el paisaje sonoro. Puedes escuchar los relatos en la sección Sonido.');
            }
            try {
                if (!ctx || ctx.state === 'closed') build();
                ctx.resume().catch(unavailable);
                mixScene();
                mixMaster();
            } catch { unavailable(); }
        }

        const Sound = {
            get enabled() { return enabled(); },
            setEnabled(on) {
                requested = Boolean(on);
                if (requested && !volume) volume = 0.7;
                syncAmbience();
            },
            setVolume(value) {
                if (!Number.isFinite(value)) return;
                const wasEnabled = enabled();
                volume = clamp(value, 0, 1);
                if (wasEnabled !== enabled()) syncAmbience();
                else { showAmbience(); mixMaster(); }
            },
            setDucked(value) {
                if (ducked === value) return;
                ducked = value;
                mixMaster();
                scheduleDrop();
            },
            update(state) {
                let changed = false;
                for (const key of ['wet', 'near', 'altitude', 'falls', 'urban', 'heading', 'overWater']) {
                    let value = state[key];
                    if (key === 'overWater' ? typeof value !== 'boolean' : !Number.isFinite(value)) continue;
                    if (key !== 'heading' && key !== 'overWater') value = clamp(value, 0, 1);
                    if (scene[key] !== value) { scene[key] = value; changed = true; }
                }
                if (changed) mixScene();
            },
            toggleTrack
        };
        button.addEventListener('click', () => Sound.setEnabled(!Sound.enabled));
        toggle.addEventListener('change', () => Sound.setEnabled(toggle.checked));
        volumeSlider.addEventListener('input', () => Sound.setVolume(volumeSlider.value / 100));
        document.addEventListener('visibilitychange', syncAmbience);
        showAmbience();

        // Un solo reproductor. Al alternar los relatos se conserva el punto de
        // escucha de cada uno durante la visita, sin guardar datos en el navegador.
        const positions = TRACKS.map(() => 0);
        let selected = -1, request = 0, failed = false;
        const tracks = TRACKS.map((track, index) => {
            const el = document.createElement('button');
            el.type = 'button';
            el.className = 'track';
            el.innerHTML = `<strong>${esc(track.title)}</strong><br><small>${esc(track.sub)}</small>`;
            el.setAttribute('aria-controls', 'player');
            el.addEventListener('click', () => toggleTrack(index));
            $('tracks').appendChild(el);
            return el;
        });
        function showPlayback() {
            const active = !player.paused && !player.ended && !failed;
            Sound.setDucked(active && !player.muted && player.volume > 0);
            tracks.forEach((el, index) => {
                const current = selected === index, on = active && current;
                const resume = current ? !player.ended && player.currentTime > 0 : positions[index] > 0;
                const action = on ? 'Pausar' : resume ? 'Reanudar' : 'Escuchar';
                el.classList.toggle('active', current && !failed);
                el.classList.toggle('playing', on && player.readyState >= 3);
                el.classList.toggle('loading', on && player.readyState < 3);
                el.setAttribute('aria-pressed', String(on));
                el.title = action + ' ' + TRACKS[index].title;
                el.setAttribute('aria-label', el.title + '. ' + TRACKS[index].sub);
            });
        }
        function playbackError() {
            if (failed || selected === -1) return;
            failed = true;
            showPlayback();
            toast('No se pudo reproducir este relato. Vuelve a intentarlo o elige otro.');
        }
        async function toggleTrack(index) {
            if (!Number.isInteger(index) || !tracks[index]) return;
            const token = ++request;
            if (selected === index && !player.paused && !failed) {
                player.pause();
                showPlayback();
                return;
            }
            if (selected !== index || failed) {
                if (selected >= 0 && player.readyState >= 1) {
                    positions[selected] = player.ended ? 0 : player.currentTime;
                }
                selected = index;
                failed = false;
                player.setAttribute('aria-label', TRACKS[index].title);
                player.src = TRACKS[index].src;
            }
            try {
                const playing = player.play();
                showPlayback();
                await playing;
            } catch (err) {
                if (request === token && err.name !== 'AbortError') playbackError();
            }
        }
        player.addEventListener('loadedmetadata', () => {
            if (positions[selected] > 0 && positions[selected] < player.duration) {
                player.currentTime = positions[selected];
            }
        });
        player.addEventListener('playing', () => {
            if (!player.error && !player.paused) failed = false;
            showPlayback();
        });
        for (const event of ['play', 'waiting', 'pause', 'ended', 'volumechange']) {
            player.addEventListener(event, showPlayback);
        }
        player.addEventListener('error', () => { if (player.error) playbackError(); });
        showPlayback();
        return Sound;
    }
};
