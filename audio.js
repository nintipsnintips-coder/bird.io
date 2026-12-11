/* Audio 100% sintetizado (WebAudio): sin archivos externos. */
(function () {
  'use strict';
  const A = {
    ctx: null, vol: { master: 0.8, music: 0.5, sfx: 0.8 }, musicOn: false, boost: false, _wind: null, _mt: null
  };
  try { Object.assign(A.vol, JSON.parse(localStorage.getItem('bird.vol') || '{}')); } catch (e) {}

  A.init = function () {
    if (A.ctx) { if (A.ctx.state === 'suspended') A.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const c = A.ctx = new AC();
    A.master = c.createGain(); A.master.connect(c.destination);
    A.musicBus = c.createGain(); A.musicBus.connect(A.master);
    A.sfxBus = c.createGain(); A.sfxBus.connect(A.master);
    const len = c.sampleRate * 2, nb = c.createBuffer(1, len, c.sampleRate), d = nb.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; b0 = 0.99765 * b0 + w * 0.099; b1 = 0.963 * b1 + w * 0.2965; b2 = 0.57 * b2 + w * 1.05; d[i] = (b0 + b1 + b2 + w * 0.18) * 0.16; }
    A.noise = nb;
    A.applyVolumes();
    A.startWind();
    if (A.musicOn) A.startMusic();
  };

  A.setVolume = function (k, v) {
    A.vol[k] = v; A.applyVolumes();
    try { localStorage.setItem('bird.vol', JSON.stringify(A.vol)); } catch (e) {}
  };
  A.applyVolumes = function () {
    if (!A.ctx) return;
    const t = A.ctx.currentTime;
    A.master.gain.setTargetAtTime(A.vol.master, t, 0.05);
    A.musicBus.gain.setTargetAtTime(A.vol.music * 0.9, t, 0.05);
    A.sfxBus.gain.setTargetAtTime(A.vol.sfx, t, 0.05);
  };

  function noiseSrc(loop) { const s = A.ctx.createBufferSource(); s.buffer = A.noise; s.loop = !!loop; if (loop) s.loopStart = Math.random(); return s; }
  function env(g, t, a, peak, dur) {
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  }
  function tone(type, f, t, a, dur, peak, dest, f2) {
    const c = A.ctx, o = c.createOscillator(), g = c.createGain();
    o.type = type; o.frequency.setValueAtTime(f, t);
    if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + dur);
    env(g, t, a, peak, dur); o.connect(g); g.connect(dest || A.sfxBus); o.start(t); o.stop(t + dur + 0.05);
    return o;
  }
  function burst(t, dur, peak, type, f, q, dest, f2) {
    const c = A.ctx, s = noiseSrc(false), fl = c.createBiquadFilter(), g = c.createGain();
    fl.type = type; fl.frequency.setValueAtTime(f, t); if (f2) fl.frequency.exponentialRampToValueAtTime(f2, t + dur); fl.Q.value = q;
    env(g, t, Math.min(0.02, dur / 3), peak, dur); s.connect(fl); fl.connect(g); g.connect(dest || A.sfxBus); s.start(t, Math.random()); s.stop(t + dur + 0.05);
  }

  /* viento de fondo */
  A.startWind = function () {
    const c = A.ctx, s = noiseSrc(true), f = c.createBiquadFilter(), g = c.createGain();
    f.type = 'bandpass'; f.frequency.value = 420; f.Q.value = 0.5; g.gain.value = 0.05;
    s.connect(f); f.connect(g); g.connect(A.sfxBus); s.start();
    A._wind = { f, g };
    const drift = () => {
      if (!A.ctx) return;
      const t = c.currentTime, b = A.boost;
      f.frequency.setTargetAtTime((b ? 1100 : 330) + Math.random() * (b ? 500 : 260), t, 0.8);
      g.gain.setTargetAtTime((b ? 0.16 : 0.045) + Math.random() * 0.03, t, 0.6);
      setTimeout(drift, 1400);
    };
    drift();
  };
  A.setBoost = function (on) {
    if (A.boost === on) return; A.boost = on;
    if (!A.ctx) return;
    if (on) burst(A.ctx.currentTime, 0.5, 0.12, 'bandpass', 400, 0.8, A.sfxBus, 2400);
  };
  A.flap = function (k) {
    if (!A.ctx) return; const t = A.ctx.currentTime;
    burst(t, 0.09, 0.03 * (k || 1), 'bandpass', 700 + Math.random() * 400, 0.9);
  };

  /* efectos */
  A.pickup = function (type, combo) {
    if (!A.ctx) return; const t = A.ctx.currentTime, up = Math.pow(1.06, Math.min(combo || 0, 9));
    if (type === 0 || type === 5) { tone('sine', (1100 + Math.random() * 500) * up, t, 0.004, 0.09, 0.09); burst(t, 0.03, 0.04, 'highpass', 4500, 1); }
    else if (type === 1) { tone('sine', 320, t, 0.008, 0.16, 0.12, null, 150); burst(t, 0.05, 0.03, 'lowpass', 700, 1); }
    else if (type === 2) {
      const o = tone('sawtooth', 190, t, 0.01, 0.2, 0.025); const l = A.ctx.createOscillator(), lg = A.ctx.createGain();
      l.frequency.value = 58; lg.gain.value = 40; l.connect(lg); lg.connect(o.frequency); l.start(t); l.stop(t + 0.25);
      tone('sine', 900 * up, t + 0.02, 0.01, 0.1, 0.05);
    }
    else if (type === 3) { burst(t, 0.07, 0.1, 'lowpass', 1800, 1); tone('sine', 190, t, 0.004, 0.14, 0.16, null, 90); }
    else if (type === 4) { [1318, 1760, 2637].forEach((f, i) => tone('sine', f, t + i * 0.04, 0.005, 0.6, 0.07 / (i + 1))); }
  };
  A.grow = function () {
    if (!A.ctx) return; const t = A.ctx.currentTime;
    [392, 523.25, 659.25].forEach((f, i) => tone('triangle', f, t + i * 0.07, 0.01, 0.55, 0.1));
    burst(t, 0.25, 0.05, 'highpass', 3000, 0.7);
  };
  A.kill = function () {
    if (!A.ctx) return; const t = A.ctx.currentTime;
    tone('sine', 110, t, 0.005, 0.3, 0.3, null, 55); tone('triangle', 440, t + 0.06, 0.01, 0.25, 0.1); tone('triangle', 660, t + 0.16, 0.01, 0.4, 0.1);
  };
  A.die = function () {
    if (!A.ctx) return; const t = A.ctx.currentTime;
    tone('triangle', 330, t, 0.01, 0.9, 0.14, null, 110); tone('sine', 80, t, 0.01, 1.1, 0.25, null, 40);
    burst(t, 0.7, 0.1, 'lowpass', 900, 0.7, A.sfxBus, 160);
  };
  A.click = function () { if (!A.ctx) return; tone('sine', 700, A.ctx.currentTime, 0.002, 0.06, 0.07); };
  A.unlock = function () { if (!A.ctx) return; const t = A.ctx.currentTime; [523, 784, 1046].forEach((f, i) => tone('sine', f, t + i * 0.08, 0.01, 0.5, 0.09)); };

  /* música ambiental muy discreta (solo menú) */
  const SCALE = [220, 261.63, 293.66, 329.63, 392, 440, 523.25, 587.33];
  A.startMusic = function () {
    A.musicOn = true; if (!A.ctx || A._mt) return;
    const c = A.ctx;
    const drone = c.createOscillator(), dg = c.createGain(), lf = c.createBiquadFilter();
    drone.type = 'sine'; drone.frequency.value = 110; lf.type = 'lowpass'; lf.frequency.value = 400;
    dg.gain.value = 0.0001; dg.gain.setTargetAtTime(0.05, c.currentTime, 2);
    drone.connect(lf); lf.connect(dg); dg.connect(A.musicBus); drone.start();
    A._drone = { drone, dg };
    const pad = () => {
      if (!A.musicOn) return;
      const t = c.currentTime, f = SCALE[(Math.random() * SCALE.length) | 0];
      const o = c.createOscillator(), g = c.createGain(), fl = c.createBiquadFilter();
      o.type = 'triangle'; o.frequency.value = f; fl.type = 'lowpass'; fl.frequency.value = 900;
      g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.045, t + 1.8); g.gain.exponentialRampToValueAtTime(0.0001, t + 6);
      o.connect(fl); fl.connect(g); g.connect(A.musicBus); o.start(t); o.stop(t + 6.2);
      if (Math.random() < 0.45) tone('sine', SCALE[(Math.random() * SCALE.length) | 0] * 2, t + 0.8, 0.005, 2.2, 0.03, A.musicBus);
      A._mt = setTimeout(pad, 2600 + Math.random() * 2400);
    };
    pad();
  };
  A.stopMusic = function () {
    A.musicOn = false; clearTimeout(A._mt); A._mt = null;
    if (A._drone && A.ctx) { const { drone, dg } = A._drone; dg.gain.setTargetAtTime(0.0001, A.ctx.currentTime, 0.6); setTimeout(() => { try { drone.stop(); } catch (e) {} }, 2500); A._drone = null; }
  };

  window.BirdAudio = A;
})();
