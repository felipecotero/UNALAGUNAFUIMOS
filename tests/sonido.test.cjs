'use strict';

// Pruebas de eventos y mezcla, sin altavoces ni temporizadores reales.
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const read = file => fs.readFileSync(path.join(__dirname, '..', 'js', file), 'utf8');
const {TRACKS, clamp} = vm.runInNewContext(read('sabana.js') + '\nSabana');
const source = new vm.Script(read('sonido.js') + '\nLagunaAudio', {filename:'sonido.js'});

class Control extends EventTarget {
    children = [];
    attrs = {};
    classList = { toggle() {} };
    appendChild(el) { this.children.push(el); }
    setAttribute(name, value) { this.attrs[name] = String(value); }
    emit(name) { this.dispatchEvent(new Event(name)); }
    get pressed() { return this.attrs['aria-pressed'] === 'true'; }
}

class Player extends Control {
    paused = true;
    volume = 1;
    reloads = 0;
    set src(url) {
        this.url = url;
        this.reloads++;
        Object.assign(this, {paused:true, ended:false, error:null, currentTime:0, readyState:0});
    }
    async play() {
        if (this.failure) throw this.failure;
        this.paused = false;
        this.emit('play');
    }
    ready() {
        this.duration = 320;
        this.readyState = 4;
        this.emit('loadedmetadata');
        this.emit('playing');
    }
    pause() { this.paused = true; this.emit('pause'); }
}

// Capturar el destino de cada rampa del bus conectado a la salida. Permite
// comprobar cuánto cede el ambiente sin suponer un orden para sus capas.
class AudioContext {
    sampleRate = 8000;
    currentTime = 0;
    destination = {};
    createBuffer(channels, length) { return {getChannelData:() => new Float32Array(length)}; }
    node() {
        const param = () => ({setTargetAtTime(value) { this.value = value; }});
        const node = {
            gain:param(), frequency:param(), Q:param(), pan:param(), start() {},
            connect:target => { if (target === this.destination) this.master = node.gain; }
        };
        return node;
    }
    createGain() { return this.node(); }
    createBiquadFilter() { return this.node(); }
    createBufferSource() { return this.node(); }
    createOscillator() { return this.node(); }
    createStereoPanner() { return this.node(); }
    async resume() { this.state = 'running'; }
    async suspend() { this.state = 'suspended'; }
    async close() { this.state = 'closed'; }
}

function setup({webAudio = true} = {}) {
    const notices = [], timers = new Set();
    const document = new Control();
    document.createElement = () => new Control();
    const player = new Player();
    const ui = {player, soundBtn:new Control(), toggleAmbience:new Control(),
                volSlider:new Control(), volVal:new Control(), tracks:new Control()};
    ui.volSlider.value = '70';
    const ctx = new AudioContext();
    const engine = source.runInNewContext({
        document, window:webAudio ? {AudioContext:class { constructor() { return ctx; } }} : {},
        setTimeout(fn) { timers.add(fn); return fn; },
        clearTimeout(fn) { timers.delete(fn); }
    });
    const sound = engine.create({$:id => ui[id], TRACKS, clamp, esc:String, toast:msg => notices.push(msg)});
    return {sound, ctx, notices, timers, document, ...ui, buttons:ui.tracks.children};
}

test('pausar no recarga el medio y alternar relatos conserva cada posición', async () => {
    const {sound, player, buttons} = setup();
    await sound.toggleTrack(0);
    player.ready();
    player.currentTime = 92.75;
    buttons[0].emit('click');
    assert.ok(player.paused && !buttons[0].pressed);
    await sound.toggleTrack(0);
    assert.equal(player.reloads, 1);
    assert.equal(player.currentTime, 92.75);
    await sound.toggleTrack(1);
    player.ready();
    player.currentTime = 41;
    for (const [index, seconds] of [[0,92.75], [1,41]]) {
        await sound.toggleTrack(index);
        player.ready();
        assert.equal(player.url, TRACKS[index].src);
        assert.equal(player.currentTime, seconds);
        assert.deepEqual(buttons.filter(b => b.pressed), [buttons[index]]);
    }
    player.ended = player.paused = true;
    player.emit('ended');
    await sound.toggleTrack(0);
    player.ready();
    await sound.toggleTrack(1);
    player.ready();
    assert.equal(player.currentTime, 0);
});

test('solo una narración audible atenúa el ambiente y conserva el volumen elegido', async () => {
    const {sound, ctx, player, soundBtn, toggleAmbience, volSlider} = setup();
    soundBtn.emit('click');
    assert.ok(toggleAmbience.checked && soundBtn.pressed);
    volSlider.value = '36';
    volSlider.emit('input');
    assert.equal(ctx.master.value, 0.36);
    await sound.toggleTrack(0);
    player.ready();
    const ducked = ctx.master.value;
    assert.ok(ducked > 0 && ducked < 0.36);
    player.muted = true; player.emit('volumechange');
    assert.equal(ctx.master.value, 0.36);
    player.muted = false; player.emit('volumechange');
    assert.equal(ctx.master.value, ducked);
    sound.setEnabled(false);
    assert.equal(ctx.master.value, 0);
    assert.equal(player.paused, false);
    sound.setEnabled(true);
    assert.equal(ctx.master.value, ducked);
    player.pause();
    assert.equal(ctx.master.value, 0.36);
});

test('un error avisa una sola vez, restaura el ambiente y permite reintentar', async () => {
    const {sound, ctx, player, buttons, notices} = setup();
    sound.setEnabled(true);
    player.failure = new Error('Carga fallida');
    await sound.toggleTrack(1);
    player.error = {code:4};
    player.emit('error');
    assert.equal(notices.length, 1);
    assert.equal(buttons[1].pressed, false);
    assert.equal(ctx.master.value, 0.7);
    player.failure = null;
    await sound.toggleTrack(1);
    player.ready();
    assert.ok(buttons[1].pressed && ctx.master.value < 0.7);
});

test('un rechazo tardío del relato anterior no interrumpe el nuevo', async () => {
    const {sound, player, buttons, notices} = setup();
    player.failure = new Error('Reproducción anterior');
    const first = sound.toggleTrack(0);
    player.failure = null;
    await Promise.all([first, sound.toggleTrack(2)]);
    player.ready();
    assert.equal(notices.length, 0);
    assert.ok(buttons[2].pressed && !buttons[0].pressed);
});

test('sin Web Audio se puede escuchar la narración nativa', async () => {
    const {sound, player, buttons, notices} = setup({webAudio:false});
    sound.setEnabled(true);
    assert.equal(sound.enabled, false);
    assert.equal(notices.length, 1);
    await sound.toggleTrack(0);
    player.ready();
    assert.ok(buttons[0].pressed && !player.paused);
});

test('ocultar la página suspende el ambiente sin olvidar la elección de escucha', () => {
    const {sound, ctx, timers, document} = setup();
    sound.setEnabled(true);
    sound.update({wet:1, near:1, overWater:true});
    document.hidden = true;
    document.emit('visibilitychange');
    for (const fn of [...timers]) { timers.delete(fn); fn(); }
    assert.equal(ctx.state, 'suspended');
    assert.equal(ctx.master.value, 0);
    assert.ok(sound.enabled);
    document.hidden = false;
    document.emit('visibilitychange');
    assert.equal(ctx.state, 'running');
    assert.equal(ctx.master.value, 0.7);
});
