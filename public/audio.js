'use strict';
/* Jingle Shells audio.
 * Every effect is synthesised with Web Audio; the only asset is the menu song (menu.mp3).
 * Public API: window.AudioMod — used by game.js and sfxtest.html.
 */
window.AudioMod = (function () {
  const KEY = 'js_snd';                     // 0 all on, 1 music off (SFX only), 2 all off
  const LBL = ['♪ ON', '♪ SFX ONLY', '♪ MUTED'];
  const SONG_VOL = 0.5;
  const MASTER = 0.5;

  let mode = +(localStorage.getItem(KEY) || 0); if (!(mode >= 0 && mode <= 2)) mode = 0;
  let AC = null, master = null, bus = null;
  let song = null, songWanted = false, inMenu = false, fadeT = null;
  const dbg = { total: 0, by: {}, yells: 0, kit: 0, songStarts: 0, lastYell: -9 };

  // ---------- graph ----------
  function softCurve() {
    const n = 2048, c = new Float32Array(n), k = 2.2, norm = Math.tanh(k);
    for (let i = 0; i < n; i++) c[i] = Math.tanh(k * (i / (n - 1) * 2 - 1)) / norm * 0.98;
    return c;
  }
  function chain(ac, on) {
    const m = ac.createGain(); m.gain.value = on ? MASTER : 0;
    const d = ac.createGain(); d.gain.value = 1;                 // duck: huge booms pull everything else down
    const c = ac.createDynamicsCompressor();
    c.threshold.value = -12; c.knee.value = 6; c.ratio.value = 6; c.attack.value = 0.004; c.release.value = 0.22;
    const s = ac.createWaveShaper(); s.curve = softCurve(); s.oversample = '2x';
    m.connect(d); d.connect(c); c.connect(s); s.connect(ac.destination);
    return { master: m, bus: m, duck: d };
  }
  let DUCK = null;
  function duckOthers(t) {          // ~35% for ~0.8 s after the first 0.2 s of the huge boom, then ramp back
    const g = DUCK; if (!g) return;
    try {
      g.gain.cancelScheduledValues(t);
      g.gain.setValueAtTime(1, t);
      g.gain.linearRampToValueAtTime(0.36, t + 0.2);
      g.gain.setValueAtTime(0.36, t + 0.68);
      g.gain.linearRampToValueAtTime(1, t + 1.05);
    } catch (e) { }
  }
  // heavier drive, only for the bazooka shot and the huge boom: harder curve, one node per context
  const hotNodes = new WeakMap();
  function hardCurve() {
    const n = 2048, c = new Float32Array(n), k = 5.5, norm = Math.tanh(k);
    for (let i = 0; i < n; i++) { const x = i / (n - 1) * 2 - 1; c[i] = Math.tanh(k * x) / norm * 0.99; }
    return c;
  }
  function hotBus(ac, dest) {
    let h = hotNodes.get(ac);
    if (!h) { h = ac.createWaveShaper(); h.curve = hardCurve(); h.oversample = '4x'; hotNodes.set(ac, h); }
    try { h.disconnect(); } catch (e) { }
    h.connect(dest);
    return h;
  }
  function ensure() {
    if (!AC) {
      try {
        AC = new (window.AudioContext || window.webkitAudioContext)();
        const g = chain(AC, mode !== 2); master = g.master; bus = g.bus; DUCK = g.duck;
        applyLabel();
      } catch (e) { AC = null; return null; }
    }
    if (AC.state === 'suspended' && AC.resume) AC.resume().catch(function () {});
    return AC;
  }
  function applyLabel() {
    const b = document.getElementById('muteBtn');
    if (b && !b.querySelector('svg,img')) b.textContent = LBL[mode];
    if (b) b.setAttribute('data-snd', mode);
  }

  // ---------- primitives ----------
  const nbuf = new WeakMap();
  function noiseBuffer(ac, dur) {
    let m = nbuf.get(ac); if (!m) { m = {}; nbuf.set(ac, m); }
    const key = Math.max(0.25, Math.ceil(dur * 4) / 4);
    if (!m[key]) {
      const n = Math.max(1, Math.floor(ac.sampleRate * key)), b = ac.createBuffer(1, n, ac.sampleRate), d = b.getChannelData(0);
      for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
      m[key] = b;
    }
    return m[key];
  }
  function tone(ac, dest, t, type, f0, f1, dur, vol, delay) {
    const t0 = Math.max(0, t + (delay || 0));
    const o = ac.createOscillator(), g = ac.createGain();
    o.type = type; o.frequency.setValueAtTime(Math.max(20, f0), t0);
    if (f1 && f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(vol, t0 + Math.min(0.006, dur * 0.25));
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g); g.connect(dest); o.start(t0); o.stop(t0 + dur + 0.03);
  }
  function nz(ac, dest, t, dur, vol, type, f0, f1, q, delay) {
    const t0 = Math.max(0, t + (delay || 0));
    const src = ac.createBufferSource(); src.buffer = noiseBuffer(ac, dur + (delay || 0) + 0.06);
    const f = ac.createBiquadFilter(); f.type = type || 'lowpass';
    f.frequency.setValueAtTime(Math.max(30, f0), t0);
    if (f1) f.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t0 + dur);
    if (q) f.Q.value = q;
    const g = ac.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(vol, t0 + Math.min(0.004, dur * 0.3));
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(f); f.connect(g); g.connect(dest); src.start(t0); src.stop(t0 + dur + 0.02);
  }
  function brass(ac, dest, t, f, dur, vol) {
    const o1 = ac.createOscillator(), o2 = ac.createOscillator(), lp = ac.createBiquadFilter(), g = ac.createGain();
    o1.type = o2.type = 'sawtooth'; o1.frequency.value = f; o2.frequency.value = f * 1.007;
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(600, t); lp.frequency.linearRampToValueAtTime(2600, t + 0.05); lp.frequency.exponentialRampToValueAtTime(900, t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + 0.025);
    g.gain.setValueAtTime(vol, t + dur * 0.6); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o1.connect(lp); o2.connect(lp); lp.connect(g); g.connect(dest);
    o1.start(t); o2.start(t); o1.stop(t + dur + 0.02); o2.stop(t + dur + 0.02);
  }

  // ---------- effects ----------
  function fxKit(ac, dest, t) {
    // buckles: tiny metallic clicks + ringing
    for (let i = 0; i < 4; i++) nz(ac, dest, t, 0.018, 0.3, 'bandpass', 2800 + Math.random() * 2400, 0, 9, i * 0.085);
    for (let i = 0; i < 3; i++) tone(ac, dest, t, 'sine', 2700 + i * 190, 2400, 0.09, 0.05, 0.03 + i * 0.11);
    // webbing / strap rattle
    for (let i = 0; i < 10; i++) nz(ac, dest, t, 0.05, 0.10 + Math.random() * 0.1, 'bandpass', 1400 + Math.random() * 2000, 0, 2, 0.12 + i * 0.035);
    // rifle bolt: click then clack
    nz(ac, dest, t, 0.012, 0.5, 'highpass', 3000, 0, 0, 0.60);
    nz(ac, dest, t, 0.05, 0.45, 'bandpass', 1200, 700, 4, 0.73);
    tone(ac, dest, t, 'square', 320, 120, 0.05, 0.1, 0.73);
    nz(ac, dest, t, 0.04, 0.45, 'bandpass', 2100, 900, 5, 0.81);
    // boot stomps
    for (let i = 0; i < 3; i++) {
      const d = 1.0 + i * 0.19;
      tone(ac, dest, t, 'sine', 78, 42, 0.16, 0.5, d);
      nz(ac, dest, t, 0.08, 0.28, 'lowpass', 700, 160, 0, d);
    }
    // whistle + brass accent to finish
    tone(ac, dest, t, 'sine', 1650, 2100, 0.14, 0.10, 1.58);
    brass(ac, dest, t + 1.66, 196, 0.34, 0.34);
    brass(ac, dest, t + 1.72, 247, 0.30, 0.26);
    brass(ac, dest, t + 1.78, 294, 0.26, 0.2);
  }
  function fxRifle(ac, dest, t) {
    nz(ac, dest, t, 0.006, 0.95, 'highpass', 1500, 3200);        // crack
    nz(ac, dest, t, 0.11, 0.5, 'bandpass', 2400, 700, 0.9);      // body
    tone(ac, dest, t, 'sine', 155, 45, 0.1, 0.55);               // thump
    nz(ac, dest, t, 0.14, 0.14, 'lowpass', 1300, 320, 0, 0.07);  // tail / echo
  }
  function fxPistol(ac, dest, t) {
    nz(ac, dest, t, 0.005, 0.75, 'highpass', 2000, 3600);
    nz(ac, dest, t, 0.07, 0.3, 'bandpass', 1800, 620, 0.8);
    tone(ac, dest, t, 'sine', 220, 95, 0.055, 0.4);
  }
  function fxShotgun(ac, dest, t) {
    nz(ac, dest, t, 0.45, 0.9, 'lowpass', 3600, 180);
    tone(ac, dest, t, 'sine', 110, 32, 0.34, 0.75);
    nz(ac, dest, t, 0.06, 0.5, 'highpass', 1100, 700);
    // pump / rack
    nz(ac, dest, t, 0.03, 0.32, 'bandpass', 2300, 0, 6, 0.35);
    nz(ac, dest, t, 0.035, 0.36, 'bandpass', 1500, 0, 6, 0.42);
    tone(ac, dest, t, 'triangle', 420, 190, 0.05, 0.14, 0.42);
  }
  function fxMortar(ac, dest, t) {
    tone(ac, dest, t, 'sine', 95, 38, 0.4, 0.85);                // tube thump
    tone(ac, dest, t, 'triangle', 150, 60, 0.18, 0.3);
    nz(ac, dest, t, 0.3, 0.5, 'lowpass', 900, 120);
    nz(ac, dest, t, 0.05, 0.35, 'highpass', 1600, 900);
    // shell whistle, descending, quiet
    const o = ac.createOscillator(), g = ac.createGain();
    o.type = 'sine'; o.frequency.setValueAtTime(1250, t + 0.15); o.frequency.exponentialRampToValueAtTime(470, t + 1.3);
    g.gain.setValueAtTime(0.0001, t + 0.15); g.gain.linearRampToValueAtTime(0.06, t + 0.3);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 1.3);
    o.connect(g); g.connect(dest); o.start(t + 0.15); o.stop(t + 1.35);
  }
  function fxGrenade(ac, dest, t) {
    nz(ac, dest, t, 0.03, 0.45, 'bandpass', 1900, 0, 5);
    tone(ac, dest, t, 'sine', 900, 1400, 0.07, 0.16);
    tone(ac, dest, t, 'triangle', 320, 120, 0.1, 0.22);
  }
  function fxDrone(ac, dest, t) {
    tone(ac, dest, t, 'square', 620, 900, 0.3, 0.09);
    nz(ac, dest, t, 0.3, 0.1, 'bandpass', 1200, 1800, 4);
  }
  function fxBazooka(ac, dest, t) {
    // THOOMP: the loudest thing in the game. Sub-bass drop, huge LP blast, mid crack,
    // pressure thump, long rumble tail, then a soft back-blast whoosh.
    tone(ac, dest, t, 'sine', 90, 22, 0.6, 1.67);                    // sub-bass drop
    tone(ac, dest, t, 'triangle', 130, 34, 0.42, 0.88, 0.005);       // body of the thump
    tone(ac, dest, t, 'sine', 58, 28, 0.28, 1.14, 0.02);             // pressure punch
    nz(ac, dest, t, 0.55, 1.54, 'lowpass', 2400, 90);                // huge low-passed blast
    nz(ac, dest, t, 0.09, 1.23, 'lowpass', 5200, 900);               // muzzle blast front
    nz(ac, dest, t, 0.012, 0.84, 'bandpass', 2300, 1500, 1.2);       // sharp mid crack
    nz(ac, dest, t, 0.05, 0.48, 'highpass', 3200, 1200);             // snap on top
    nz(ac, dest, t, 1.9, 0.52, 'lowpass', 380, 60, 0, 0.10);         // long rumble tail
    nz(ac, dest, t, 1.6, 0.40, 'lowpass', 300, 55, 0, 0.22);         // low body under the tail
    nz(ac, dest, t, 0.9, 0.24, 'lowpass', 220, 40, 0, 0.55);         // tail swell
    // back-blast: air sucked back out of the tube, gentle, slightly behind the shot
    nz(ac, dest, t, 0.35, 0.16, 'bandpass', 700, 260, 0.7, 0.14);
    nz(ac, dest, t, 0.22, 0.09, 'highpass', 1800, 900, 0, 0.22);
    for (let i = 0; i < 4; i++) nz(ac, dest, t, 0.04, 0.10 - i * 0.015, 'bandpass', 1200 + Math.random() * 1400, 0, 3, 0.7 + Math.random() * 0.7);
  }
  // rocket in flight: quiet hiss/whoosh loop, keyed to a projectile handle
  let whooshes = {};
  // shared graph for the flight loop and its offline render
  function whooshChain(ac, dest) {
    const src = ac.createBufferSource(); src.buffer = noiseBuffer(ac, 4.0); src.loop = true;
    const bp = ac.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 900; bp.Q.value = 0.8;
    const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2400;
    const g = ac.createGain(); g.gain.value = 0.0001;
    const lfo = ac.createOscillator(), lg = ac.createGain();
    lfo.type = 'sine'; lfo.frequency.value = 7.5; lg.gain.value = 260;
    lfo.connect(lg); lg.connect(bp.frequency);
    src.connect(bp); bp.connect(lp); lp.connect(g); g.connect(dest);
    return { src: src, lfo: lfo, g: g };
  }
  function whooshStart(id) {
    if (mode === 2) return null;
    const ac = ensure(); if (!ac) return null;
    const key = id === undefined ? 'default' : String(id);
    if (whooshes[key]) return whooshes[key].h;
    try {
      const c = whooshChain(ac, bus), now = ac.currentTime;
      c.g.gain.setValueAtTime(0.0001, now);
      c.g.gain.linearRampToValueAtTime(0.055, now + 0.12);
      c.src.start(now); c.lfo.start(now);
      const h = { stop: function () { whooshStop(key); } };
      whooshes[key] = { src: c.src, lfo: c.lfo, g: c.g, h: h };
      return h;
    } catch (e) { return null; }
  }
  function whooshStop(id) {
    const key = id === undefined ? 'default' : String(id);
    const w = whooshes[key]; if (!w) return;
    delete whooshes[key];
    try {
      const ac = w.g.context, now = ac.currentTime;
      w.g.gain.cancelScheduledValues(now);
      w.g.gain.setValueAtTime(Math.max(0.0001, w.g.gain.value), now);
      w.g.gain.exponentialRampToValueAtTime(0.0001, now + 0.18);
      w.src.stop(now + 0.22); w.lfo.stop(now + 0.22);
    } catch (e) { }
  }
  function fxRocketWhoosh(ac, dest, t) {
    // offline-renderable version of the in-flight loop (same graph, 2 s with fades)
    const c = whooshChain(ac, dest), d = 2.0;
    c.g.gain.setValueAtTime(0.0001, t);
    c.g.gain.linearRampToValueAtTime(0.055, t + 0.25);
    c.g.gain.setValueAtTime(0.055, t + d - 0.35);
    c.g.gain.exponentialRampToValueAtTime(0.0001, t + d);
    c.src.start(t); c.lfo.start(t); c.src.stop(t + d + 0.05); c.lfo.stop(t + d + 0.05);
  }
  function fxBoomHuge(ac, dest, t) {
    // the bazooka crater: everything boomBig does, doubled, plus a delayed echo boom
    tone(ac, dest, t, 'sine', 140, 22, 1.5, 1.18);                   // main sub
    tone(ac, dest, t, 'sine', 70, 18, 1.2, 0.86, 0.02);              // sub floor
    tone(ac, dest, t, 'triangle', 90, 26, 1.0, 0.63, 0.01);
    nz(ac, dest, t, 1.9, 1.06, 'lowpass', 4200, 80);                 // blast sweep
    nz(ac, dest, t, 0.10, 0.71, 'highpass', 2000, 800);              // attack crack
    nz(ac, dest, t, 0.22, 0.47, 'bandpass', 1400, 400, 0.7);         // body
    nz(ac, dest, t, 3.2, 0.39, 'lowpass', 460, 50, 0, 0.18);         // long rumble
    nz(ac, dest, t, 2.0, 0.17, 'lowpass', 260, 40, 0, 0.9);          // rumble swell
    // echo boom, 0.42 s later, softer and darker
    nz(ac, dest, t, 1.4, 0.39, 'lowpass', 1400, 70, 0, 0.42);
    tone(ac, dest, t, 'sine', 90, 24, 0.9, 0.43, 0.42);
    nz(ac, dest, t, 0.35, 0.31, 'lowpass', 900, 90, 0, 0.44);
    for (let i = 0; i < 16; i++)                                     // debris crackle
      nz(ac, dest, t, 0.03 + Math.random() * 0.04, 0.07 + Math.random() * 0.12, 'bandpass', 800 + Math.random() * 2600, 0, 3, 0.15 + Math.random() * 2.4);
  }
  function fxBoom(ac, dest, t, r) {
    const big = (r === undefined ? 50 : r) >= 46, k = big ? 1 : 0.72;
    tone(ac, dest, t, 'sine', 120, 35, big ? 0.9 : 0.55, 0.95 * k);          // thump
    tone(ac, dest, t, 'triangle', 70, 30, big ? 0.7 : 0.45, 0.45 * k, 0.01);
    nz(ac, dest, t, big ? 1.1 : 0.7, 0.75 * k, 'lowpass', 3200, 110);        // blast sweep
    nz(ac, dest, t, 0.07, 0.5 * k, 'highpass', 1600, 900);                   // attack crack
    nz(ac, dest, t, big ? 1.7 : 1.0, 0.22 * k, 'lowpass', 420, 70, 0, big ? 0.12 : 0.06); // rumble
    const n = big ? 7 : 4;                                                   // crackle
    for (let i = 0; i < n; i++) nz(ac, dest, t, 0.03 + Math.random() * 0.03, (0.10 + Math.random() * 0.14) * k, 'bandpass', 900 + Math.random() * 2200, 0, 3, 0.25 + Math.random() * (big ? 1.2 : 0.6));
  }
  // comic 'tinnitus' sting: quiet 3.4 kHz sine, long fade, sits behind the boom
  function fxTinnitus(ac, dest, t) {
    const t0 = Math.max(0, t + 0.30);
    const o = ac.createOscillator(), g = ac.createGain();
    o.type = 'sine'; o.frequency.setValueAtTime(3400, t0);
    o.frequency.linearRampToValueAtTime(3250, t0 + 1.2);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(0.028, t0 + 0.08);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + 1.2);
    o.connect(g); g.connect(dest); o.start(t0); o.stop(t0 + 1.25);
  }
  function fxCrater(ac, dest, t) {
    nz(ac, dest, t, 0.2, 0.4, 'lowpass', 1600, 200);
    tone(ac, dest, t, 'sine', 150, 60, 0.18, 0.3);
  }
  function fxHit(ac, dest, t) {
    nz(ac, dest, t, 0.05, 0.3, 'bandpass', 1600, 700, 3);
    tone(ac, dest, t, 'square', 320, 130, 0.09, 0.18);
  }
  function fxDmg(ac, dest, t) {
    tone(ac, dest, t, 'triangle', 420, 160, 0.14, 0.18);
    nz(ac, dest, t, 0.05, 0.18, 'bandpass', 1200, 500, 2);
  }
  function fxJump(ac, dest, t) { tone(ac, dest, t, 'square', 250, 620, 0.14, 0.1); nz(ac, dest, t, 0.08, 0.1, 'lowpass', 900, 400); }
  function fxSplash(ac, dest, t) {
    nz(ac, dest, t, 0.5, 0.45, 'lowpass', 3000, 300);
    tone(ac, dest, t, 'sine', 320, 100, 0.3, 0.14);
    for (let i = 0; i < 4; i++) nz(ac, dest, t, 0.05, 0.1, 'bandpass', 800 + Math.random() * 1200, 0, 4, 0.1 + Math.random() * 0.3);
  }
  function fxBells(ac, dest, t) {
    for (let i = 0; i < 6; i++) {
      tone(ac, dest, t, 'sine', 1800 + (i % 3) * 300, 1700 + (i % 3) * 300, 0.25, 0.13, i * 0.09);
      tone(ac, dest, t, 'sine', 2700, 2600, 0.2, 0.06, i * 0.09);
    }
  }
  function fxPunch(ac, dest, t) {
    tone(ac, dest, t, 'sawtooth', 200, 900, 0.18, 0.2);
    tone(ac, dest, t, 'sine', 140, 60, 0.12, 0.35);
    nz(ac, dest, t, 0.1, 0.28, 'lowpass', 3000, 600);
  }
  function fxHeal(ac, dest, t) { tone(ac, dest, t, 'sine', 500, 1000, 0.3, 0.18); tone(ac, dest, t, 'sine', 750, 1500, 0.3, 0.12, 0.12); }
  function fxTp(ac, dest, t) { tone(ac, dest, t, 'sine', 1200, 200, 0.25, 0.18); tone(ac, dest, t, 'sine', 200, 1200, 0.25, 0.18, 0.25); }
  function fxTurn(ac, dest, t) { [880, 1320, 1760].forEach((f, i) => tone(ac, dest, t, 'square', f, f, 0.1 + i * 0.02, 0.08, i * 0.1)); }
  function fxDrop(ac, dest, t) { tone(ac, dest, t, 'sine', 900, 200, 0.5, 0.14); }
  function fxPing(ac, dest, t) { tone(ac, dest, t, 'sine', 2400, 1800, 0.12, 0.12); tone(ac, dest, t, 'sine', 3100, 2600, 0.1, 0.07, 0.03); }
  function fxDie(ac, dest, t) { tone(ac, dest, t, 'sawtooth', 500, 60, 0.5, 0.18); nz(ac, dest, t, 0.25, 0.12, 'lowpass', 1200, 200); }
  // ---------- intel doctrine ----------
  // orbital relay call-in: rising whine uplink, two radio chirps, tinsel shimmer on top
  function fxSatellite(ac, dest, t) {
    const o = ac.createOscillator(), g = ac.createGain(), bp = ac.createBiquadFilter();
    bp.type = 'bandpass'; bp.frequency.value = 900; bp.Q.value = 1.4;
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(320, t);
    o.frequency.exponentialRampToValueAtTime(2100, t + 0.42);         // rising whine
    o.frequency.exponentialRampToValueAtTime(1500, t + 0.62);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.16, t + 0.12);
    g.gain.setValueAtTime(0.16, t + 0.46);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.66);
    o.connect(bp); bp.connect(g); g.connect(dest); o.start(t); o.stop(t + 0.7);
    tone(ac, dest, t, 'sine', 640, 1900, 0.3, 0.10, 0.02);            // body of the sweep
    // radio chirps: two clipped bandpassed blips
    nz(ac, dest, t, 0.05, 0.22, 'bandpass', 2200, 1500, 7, 0.46);
    nz(ac, dest, t, 0.04, 0.20, 'bandpass', 2600, 1800, 9, 0.58);
    tone(ac, dest, t, 'square', 1450, 1720, 0.045, 0.09, 0.46);
    tone(ac, dest, t, 'square', 1780, 1520, 0.04, 0.08, 0.58);
    // tinsel shimmer: bright bell cluster with a little glassy sparkle
    const sf = [3100, 3720, 4180, 4650, 5240];
    for (let i = 0; i < 10; i++) {
      const f = sf[i % sf.length] * (i < 5 ? 1 : 1.19);
      tone(ac, dest, t, 'sine', f, f * 0.99, 0.16 + (i % 3) * 0.05, 0.035, 0.30 + i * 0.045);
    }
    tone(ac, dest, t, 'triangle', 2400, 3600, 0.22, 0.05, 0.36);
  }
  // laser zap: red = higher sawtooth sweep, green = lower and wetter. Sizzle tail + a bass
  // thump where it lands at ~0.34 s. Both finish inside ~0.7 s.
  function fxLaser(ac, dest, t, col) {
    const gr = col === 'green';
    const f0 = gr ? 1180 : 1850, f1 = gr ? 150 : 230;
    const o = ac.createOscillator(), g = ac.createGain(), lp = ac.createBiquadFilter();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(f1, t + 0.34);
    lp.type = 'lowpass'; lp.Q.value = gr ? 8 : 5;
    lp.frequency.setValueAtTime(gr ? 2400 : 4200, t);
    lp.frequency.exponentialRampToValueAtTime(gr ? 700 : 1500, t + 0.34);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gr ? 0.30 : 0.26, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.38);
    o.connect(lp); lp.connect(g); g.connect(dest); o.start(t); o.stop(t + 0.42);
    // a second detuned voice: green gets a wetter, chorused body
    const o2 = ac.createOscillator(), g2 = ac.createGain();
    o2.type = gr ? 'triangle' : 'square';
    o2.frequency.setValueAtTime(f0 * (gr ? 0.74 : 1.006), t);
    o2.frequency.exponentialRampToValueAtTime(f1 * (gr ? 0.8 : 1.01), t + 0.3);
    g2.gain.setValueAtTime(0.0001, t);
    g2.gain.linearRampToValueAtTime(gr ? 0.15 : 0.07, t + 0.012);
    g2.gain.exponentialRampToValueAtTime(0.0001, t + 0.3);
    o2.connect(g2); g2.connect(dest); o2.start(t); o2.stop(t + 0.34);
    // sizzle tail
    nz(ac, dest, t, 0.14, 0.30, 'highpass', 2600, 5200, 0);
    nz(ac, dest, t, 0.42, 0.16, 'bandpass', gr ? 1500 : 3000, gr ? 600 : 1400, 1.2, 0.06);
    nz(ac, dest, t, 0.30, 0.07, 'lowpass', 1800, 400, 0, 0.18);
    // the hit: bass thump + crack
    tone(ac, dest, t, 'sine', gr ? 96 : 110, 34, 0.26, 0.28, 0.34);
    tone(ac, dest, t, 'triangle', gr ? 150 : 170, 48, 0.16, 0.18, 0.35);
    nz(ac, dest, t, 0.09, 0.18, 'lowpass', 2200, 260, 0, 0.34);
    nz(ac, dest, t, 0.05, 0.12, 'highpass', 2000, 900, 0, 0.34);
  }
  // memory-wipe gadget: 'zzzt', a warbling flash, then a quick 'fwoop' (~0.8 s)
  function fxNeural(ac, dest, t) {
    // zzzt: burst of bandpassed noise + a fast square flutter
    nz(ac, dest, t, 0.10, 0.34, 'bandpass', 3400, 1800, 4);
    nz(ac, dest, t, 0.05, 0.26, 'highpass', 2800, 5200);
    const sq = ac.createOscillator(), sqg = ac.createGain();
    sq.type = 'square'; sq.frequency.setValueAtTime(1800, t);
    sq.frequency.exponentialRampToValueAtTime(600, t + 0.12);
    sqg.gain.setValueAtTime(0.0001, t); sqg.gain.linearRampToValueAtTime(0.10, t + 0.006);
    sqg.gain.exponentialRampToValueAtTime(0.0001, t + 0.14);
    sq.connect(sqg); sqg.connect(dest); sq.start(t); sq.stop(t + 0.16);
    // warbling flash: sine with a fast vibrato, brightening then dimming
    const o = ac.createOscillator(), g = ac.createGain(), lfo = ac.createOscillator(), lg = ac.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(1050, t + 0.06);
    o.frequency.exponentialRampToValueAtTime(1650, t + 0.30);
    o.frequency.exponentialRampToValueAtTime(900, t + 0.52);
    lfo.type = 'sine'; lfo.frequency.setValueAtTime(26, t); lfo.frequency.linearRampToValueAtTime(13, t + 0.5);
    lg.gain.value = 220; lfo.connect(lg); lg.connect(o.frequency);
    g.gain.setValueAtTime(0.0001, t + 0.06);
    g.gain.linearRampToValueAtTime(0.16, t + 0.14);
    g.gain.setValueAtTime(0.16, t + 0.34);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.56);
    o.connect(g); g.connect(dest); o.start(t + 0.06); o.stop(t + 0.6);
    lfo.start(t); lfo.stop(t + 0.6);
    tone(ac, dest, t, 'triangle', 2400, 3100, 0.2, 0.05, 0.1);
    // fwoop: the memory going away
    const f = ac.createOscillator(), fg = ac.createGain(), lp = ac.createBiquadFilter();
    f.type = 'sine'; f.frequency.setValueAtTime(760, t + 0.52);
    f.frequency.exponentialRampToValueAtTime(120, t + 0.78);
    lp.type = 'lowpass'; lp.frequency.setValueAtTime(2000, t + 0.52); lp.frequency.exponentialRampToValueAtTime(400, t + 0.8);
    fg.gain.setValueAtTime(0.0001, t + 0.52);
    fg.gain.linearRampToValueAtTime(0.20, t + 0.56);
    fg.gain.exponentialRampToValueAtTime(0.0001, t + 0.8);
    f.connect(lp); lp.connect(fg); fg.connect(dest); f.start(t + 0.52); f.stop(t + 0.82);
    nz(ac, dest, t, 0.22, 0.07, 'bandpass', 900, 300, 1.1, 0.56);
  }
  // mine placed: a click then two beeps
  function fxMineSet(ac, dest, t) {
    nz(ac, dest, t, 0.016, 0.34, 'highpass', 3200, 2000);
    tone(ac, dest, t, 'sine', 280, 160, 0.06, 0.12);
    tone(ac, dest, t, 'square', 1250, 1250, 0.055, 0.11, 0.13);
    tone(ac, dest, t, 'square', 1250, 1250, 0.055, 0.11, 0.29);
  }
  // mine armed: one high beep
  function fxMineArm(ac, dest, t) {
    tone(ac, dest, t, 'sine', 1980, 1980, 0.13, 0.20);
    tone(ac, dest, t, 'sine', 2960, 2960, 0.09, 0.07, 0.01);
    nz(ac, dest, t, 0.02, 0.12, 'highpass', 4000, 6000);
  }

  // ---------- elf yells: small, high, comic ----------
  const YELLS = {
    scream: { dur: 0.45, f: [680, 980, 560], F1: 780, q1: 6, F2: 1900, q2: 9, amp: 0.55 },
    fall: { dur: 0.50, f: [820, 700, 380], F1: 700, q1: 6, F2: 1500, q2: 8, amp: 0.5 },
    yipe: { dur: 0.22, f: [900, 1150, 760], F1: 980, q1: 7, F2: 2500, q2: 10, amp: 0.5 },
    oof: { dur: 0.20, f: [520, 380, 300], F1: 520, q1: 5, F2: 900, q2: 6, amp: 0.45 },
  };
  function fxYell(ac, dest, t, kind) {
    const c = YELLS[kind] || YELLS.scream, sf = 0.88 + Math.random() * 0.24;
    const o = ac.createOscillator(); o.type = 'sawtooth';
    o.frequency.setValueAtTime(c.f[0] * sf, t);
    o.frequency.linearRampToValueAtTime(c.f[1] * sf, t + c.dur * 0.35);
    o.frequency.linearRampToValueAtTime(c.f[2] * sf, t + c.dur);
    const lfo = ac.createOscillator(), lg = ac.createGain();
    lfo.frequency.value = 7 + Math.random() * 4; lg.gain.value = c.f[0] * 0.035;
    lfo.connect(lg); lg.connect(o.frequency);
    const out = ac.createGain();
    out.gain.setValueAtTime(0.0001, t);
    out.gain.linearRampToValueAtTime(c.amp, t + 0.02);
    out.gain.linearRampToValueAtTime(c.amp * 0.85, t + c.dur * 0.6);
    out.gain.exponentialRampToValueAtTime(0.0001, t + c.dur);
    out.connect(dest);
    [[c.F1, c.q1, 0.9], [c.F2, c.q2, 0.42]].forEach(function (v) {
      const b = ac.createBiquadFilter(); b.type = 'bandpass'; b.frequency.value = v[0] * sf; b.Q.value = v[1];
      const g = ac.createGain(); g.gain.value = v[2];
      o.connect(b); b.connect(g); g.connect(out);
    });
    const g0 = ac.createGain(); g0.gain.value = 0.1; o.connect(g0); g0.connect(out);
    nz(ac, dest, t, c.dur * 0.7, 0.04, 'bandpass', 1600, 0, 1.2);
    o.start(t); lfo.start(t); o.stop(t + c.dur + 0.03); lfo.stop(t + c.dur + 0.03);
  }

  const LIB = {
    kit: fxKit, rifle: fxRifle, pistol: fxPistol, shotgun: fxShotgun, mortar: fxMortar,
    bazooka: fxBazooka, rocketWhoosh: fxRocketWhoosh,
    grenade: fxGrenade, drone: fxDrone, boomBig: fxBoom, boomHuge: fxBoomHuge, tinnitus: fxTinnitus, boomSmall: fxBoom, crater: fxCrater,
    hit: fxHit, dmg: fxDmg, jump: fxJump, splash: fxSplash, bells: fxBells, punch: fxPunch,
    heal: fxHeal, tp: fxTp, turn: fxTurn, drop: fxDrop, ping: fxPing, die: fxDie,
    satellite: fxSatellite, laserRed: function (ac, dest, t) { fxLaser(ac, dest, t, 'red'); },
    laserGreen: function (ac, dest, t) { fxLaser(ac, dest, t, 'green'); },
    neural: fxNeural, mineSet: fxMineSet, mineArm: fxMineArm,
  };
  const RENDER_ARG = { boomBig: 60, boomSmall: 40 };
  ['scream', 'fall', 'yipe', 'oof'].forEach(function (k) {
    LIB['yell_' + k] = function (ac, dest, t) { fxYell(ac, dest, t, k); };
  });

  function play(name) {
    if (mode === 2) return;
    const ac = ensure(); if (!ac) return;
    const fn = LIB[name]; if (!fn) return;
    const hot = name === 'bazooka' || name === 'boomHuge';
    try { fn(ac, hot ? hotBus(ac, bus) : bus, ac.currentTime + 0.03, RENDER_ARG[name]); } catch (e) { }
    if (name === 'boomHuge') { duckOthers(ac.currentTime + 0.03); play('tinnitus'); }   // duck the world, then the ear-ring
    dbg.total++; dbg.by[name] = (dbg.by[name] || 0) + 1;
  }

  // yell rate limit: 1 per 350 ms overall, never overlapping the same elf
  let lastYellT = -9; const elfYell = {};
  function doYell(kind, id) {
    if (mode === 2) return;
    const ac = ensure(); if (!ac) return;
    const now = ac.currentTime;
    if (now - lastYellT < 0.35) return;
    if (id !== undefined && elfYell[id] && now < elfYell[id]) return;
    const d = (YELLS[kind] || YELLS.scream).dur;
    lastYellT = now; dbg.lastYell = now;
    if (id !== undefined) elfYell[id] = now + d + 0.15;
    try { fxYell(ac, bus, now + 0.03, kind); } catch (e) { }
    dbg.yells++;
  }

  // ---------- menu song ----------
  function ensureSong() {
    if (song) return song;
    try {
      song = new Audio('menu.mp3');
      song.loop = true; song.preload = 'metadata'; song.volume = 0;
      song.addEventListener('error', function () { songErr = 'error ' + (song && song.error ? song.error.code : '?'); });
    } catch (e) { song = null; }
    return song;
  }
  let fadingUp = false, songErr = '';
  function startPlay() {
    if (!inMenu) return;                      // never while a match is running
    const s = ensureSong(); if (!s) return;
    if (mode !== 0) return;
    if (fadingUp || (!s.paused && s.volume >= SONG_VOL - 0.02)) return;
    if (s.paused) {
      try {
        const p = s.play();
        // Rejected (autoplay policy / not in a gesture): leave the guard open so the next
        // pointerdown or keydown anywhere retries instead of staying silent for the session.
        if (p && p.catch) p.catch(function () { fadingUp = false; });
      } catch (e) { fadingUp = false; return; }
    }
    fadingUp = true;
    fadeTo(SONG_VOL, 1.5, function () { fadingUp = false; });
    dbg.songStarts++;
  }
  function fadeTo(target, dur, then) {
    const s = ensureSong(); if (!s) return;
    clearInterval(fadeT);
    const from = s.volume, t0 = performance.now(), ms = Math.max(30, dur * 1000);
    fadeT = setInterval(function () {
      const k = Math.min(1, (performance.now() - t0) / ms);
      s.volume = Math.max(0, Math.min(1, from + (target - from) * k));
      if (k >= 1) { clearInterval(fadeT); fadeT = null; if (then) then(); }
    }, 25);
  }
  function startMenuSong() {
    inMenu = true; songWanted = true;
    ensure();
    startPlay();
  }
  function matchStart() {
    inMenu = false; songWanted = false; fadingUp = false;
    ensure();
    const s = ensureSong();
    if (s && !s.paused) fadeTo(0, 1.5, function () { if (song && song.volume < 0.02) song.pause(); });
    play('kit'); dbg.kit++;
  }
  function lobbyBack() {
    inMenu = true; songWanted = true;
    ensure();
    startPlay();
  }
  function setMode(n) {
    mode = Math.max(0, Math.min(2, n | 0));
    try { localStorage.setItem(KEY, mode); } catch (e) { }
    if (AC) master.gain.value = mode === 2 ? 0 : MASTER;
    applyLabel();
    if (!song) { if (mode === 0 && inMenu && songWanted) startPlay(); return; }
    if (mode !== 0) { clearInterval(fadeT); fadeT = null; fadingUp = false; song.pause(); }
    else if (inMenu && songWanted) startPlay();
  }

  function stopSong() {
    songWanted = false;
    if (song) { clearInterval(fadeT); fadeT = null; song.pause(); song.volume = 0; }
  }
  function unlock() {
    const ac = ensure();
    // first gesture in a menu page: create/resume the song even if nothing else calls us
    if (inMenu && songWanted && mode === 0 && (!song || song.paused)) startPlay();
    return !!ac;
  }

  // A play() can be rejected (autoplay policy) or requested outside a gesture (e.g. the
  // 'back' websocket message calls lobbyBack()). Retrying on every pointer/key gesture in
  // the menu means one blocked attempt can never leave the lobby silent forever.
  function gestureRetry() {
    if (!inMenu || !songWanted) return;
    ensure();                                  // also resumes a suspended AudioContext
    if (mode === 0 && (!song || song.paused)) startPlay();
  }
  ['pointerdown', 'keydown', 'click'].forEach(function (ev) {
    document.addEventListener(ev, gestureRetry, true);
  });

  // Small on-screen status line in the menu so the music state is never a mystery.
  const stEl = document.createElement('div');
  stEl.id = 'musicState';
  stEl.style.cssText = 'position:fixed;left:12px;bottom:10px;z-index:50;font:bold 11px "Courier New",monospace;letter-spacing:1px;color:#d9ddd6;background:rgba(12,17,48,.85);padding:5px 9px;border:1px solid #3a5aa8;display:none;cursor:pointer';
  stEl.title = 'Click or press M to change sound';
  stEl.onclick = function () { setMode((mode + 1) % 3); };
  (document.body || document.documentElement).appendChild(stEl);
  setInterval(function () {
    const lob = document.getElementById('lobby'), show = inMenu && lob && !lob.classList.contains('hidden');
    stEl.style.display = show ? 'block' : 'none'; if (!show) return;
    let t;
    if (mode === 2) t = 'SOUND OFF - PRESS M';
    else if (mode === 1) t = 'MUSIC OFF - PRESS M';
    else if (songErr) t = 'MENU SONG FAILED TO LOAD (' + songErr + ')';
    else if (song && !song.paused && song.volume > 0.02) t = 'MUSIC ON - M TO CHANGE';
    else t = 'CLICK ANYWHERE TO START MUSIC';
    if (stEl.textContent !== t) stEl.textContent = t;
  }, 400);

  window.addEventListener('load', function () {
    applyLabel();
    if (document.getElementById('lobby') && (sessionStorage.getItem('js_cover') || sessionStorage.getItem('js_ses'))) {
      const go = function () {
        document.removeEventListener('pointerdown', go, true); document.removeEventListener('keydown', go, true);
        startMenuSong();
      };
      document.addEventListener('pointerdown', go, true); document.addEventListener('keydown', go, true);
    }
  });

  const sfx = {
    shot: function (w) {
      if (w === 'pistol') play('pistol');
      else if (w === 'shotgun') play('shotgun');
      else if (w === 'mortar') play('mortar');
      else if (w === 'bazooka') play('bazooka');
      else if (w === 'grenade') play('grenade');
      else if (w === 'teleport') play('tp');
      else if (w === 'airstrike') play('bells');
      else if (w === 'drones') play('drone');
      else play('rifle');
    },
    boom: function (r) { const d = (r === undefined ? 50 : r); play(d >= 90 ? 'boomHuge' : d >= 46 ? 'boomBig' : 'boomSmall'); },
    // in-flight rocket loop, one per projectile id. Returns { stop() }; call
    // rocketWhooshStop(id) to tear down by key. Silent, and never louder than ~0.05 gain.
    rocketWhooshStart: function (id) { return whooshStart(id); },
    rocketWhooshStop: function (id) { whooshStop(id); },
    crater: function () { play('crater'); },
    hit: function () { play('hit'); },
    dmg: function () { play('dmg'); },
    hurt: function (n, id) {           // damage yelp: only real hits, 60%
      if (!(n >= 25)) return;
      if (Math.random() > 0.6) return;
      doYell(n >= 45 ? 'scream' : (Math.random() < 0.5 ? 'yipe' : 'oof'), id);
    },
    die: function (water, id) { play('die'); doYell(water ? 'yipe' : 'scream', id); },
    yell: function (k, id) { doYell(k || 'scream', id); },
    jump: function () { play('jump'); },
    splash: function () { play('splash'); },
    bells: function () { play('bells'); },
    punch: function () { play('punch'); },
    heal: function () { play('heal'); },
    tp: function () { play('tp'); },
    turn: function () { play('turn'); },
    drop: function () { play('drop'); },
    ping: function () { play('ping'); },
    // intel doctrine: orbital call-in, laser (col 'red'|'green'), memory wipe, mine set/arm
    satellite: function () { play('satellite'); },
    laser: function (col) { play(col === 'green' ? 'laserGreen' : 'laserRed'); },
    neural: function () { play('neural'); },
    mineSet: function () { play('mineSet'); },
    mineArm: function () { play('mineArm'); },
    kit: function () { play('kit'); dbg.kit++; },
  };

  return {
    unlock: unlock,
    getMode: function () { return mode; },
    setMode: setMode,
    cycle: function () { setMode((mode + 1) % 3); },
    sfx: sfx,
    startMenuSong: startMenuSong,
    stopSong: stopSong,
    matchStart: matchStart,
    lobbyBack: lobbyBack,
    debug: function () { return { mode: mode, total: dbg.total, by: dbg.by, yells: dbg.yells, kit: dbg.kit, songStarts: dbg.songStarts, ac: AC ? AC.state : null, inMenu: inMenu, songPaused: song ? song.paused : null, songVol: song ? +song.volume.toFixed(2) : null }; },
    // offline render for testing: resolves { name, peak, rms, tail }
    renderEffect: function (name, seconds, arg) {
      const OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
      const sr = 44100, dur = seconds || 3;
      const ac = new OAC(1, Math.ceil(sr * dur), sr);
      const ch = chain(ac, true);
      const fn = LIB[name];
      if (!fn) return Promise.reject(new Error('no effect ' + name));
      fn(ac, ch.bus, 0.02, arg === undefined ? RENDER_ARG[name] : arg);
      return ac.startRendering().then(function (buf) {
        const d = buf.getChannelData(0), n = d.length;
        let peak = 0, sum = 0, tail = 0;
        for (let i = 0; i < n; i++) {
          const v = d[i], a = v < 0 ? -v : v;
          if (a > peak) peak = a;
          sum += v * v;
          if (a > 0.001) tail = i;
        }
        return { name: name, peak: peak, rms: Math.sqrt(sum / n), tail: tail / sr };
      });
    },
    list: function () { return Object.keys(LIB); },
  };
})();
