// fixture_buzz.js - Quiet Hours, Drop B part 1 (Echoes, audio). Live fixture-buzz synthesis for dying lights.
// Drop-in ES module. Standard Web Audio nodes only (no AudioWorklet, no WaveShaper / saturation).
//
//   import { createFixtureBuzz, attachToLighting } from './audio/fixture_buzz.js';
//   const buzz = createFixtureBuzz(ctx, audio.bus.ambience, { maxVoices: 5 });
//   buzz.register('FX1', { kind: 'troffer', pos: [0, 2.78, -14.5] });
//   buzz.setIntensity('FX1', 0.6);          // every frame or on change, v in 0..1 (engine's fixture level)
//   buzz.setListener([x, y, z], [fx, fy, fz]);
//   buzz.update(dt);                         // once per frame (culling, fades, transient detection)
//
// Fixture kinds (world.js / layout.json): 'troffer' (fluorescent 2x4 troffers FX0-FX3, FXL) -> tube voice;
// 'cage' (caged bulkheads / wall lamp CGA, CGB, CGL, LBL, BAYL) -> warm-bulb voice. Override per fixture with {type}.
//
// Sound design (audio bible §00): body in the 120/240/360 Hz ballast harmonics (never a 50/60 Hz fundamental),
// gentle whine <= 3 kHz, crackle / ticks are short band-limited (350-2600 Hz) damped blips and clicks, not noise bursts.
// A safety chain on the module output (HP 80 Hz, LP 3.8 kHz, DynamicsCompressor limiter) keeps the output inside the
// pack's limits even when many fixtures are near (verified offline, see PRODUCTION_QA.md Drop B1).

export const FIXTURE_BUZZ_VERSION = '1.2.0-dropB1';

const dB = (x) => Math.pow(10, x / 20);
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const lerp = (a, b, t) => a + (b - a) * t;

// FNV-1a 32-bit hash of the fixture id -> deterministic per-fixture tone (same fixture sounds the same every run)
export function hashId(id) {
  let h = 0x811c9dc5; const s = String(id);
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h >>> 0;
}
function mulberry32(a) {
  return function () { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// Engine fixture kind -> buzz voice type
export const KIND_TO_TYPE = { troffer: 'tube', 'troffer_2x4': 'tube', fluorescent: 'tube', tube: 'tube',
                              cage: 'bulb', bulb: 'bulb', incandescent: 'bulb', warm: 'bulb', caged: 'bulb' };

// Per-type presets (linear gains are relative to the voice's level gain; dB values where marked)
export const PRESETS = {
  tube: {                       // fluorescent tube: magnetic ballast
    harmonics: [[120, -0.0], [240, -11.0], [360, -20.0]],   // [Hz, dB]  (120 = 2 x 60 Hz mains; no 50/60 Hz fundamental)
    spread: 0.007,               // +-0.7 % per-fixture detune of the hum (fixtures beat slowly against each other)
    whineHz: [2150, 2850],       // ballast / starter whine, always <= 3 kHz
    whineDb: -27.0,
    levelDb: -30.0,              // voice level at intensity 1 (before distance and the output trim)
    minHum: 0.12,                // hum never fully vanishes while a tube is lit a little (starter jitter)
    lpHz: [900, 2600],           // tone filter sweep across intensity (dull when dim, open when bright)
    crackleDb: -16.0,            // crackle / tick level re the voice level
    dvThreshold: 1.6,            // |dv/dt| (1/s) above which a transient fires a tick
    maxTicksPerSec: 14,
    minStep: 0.12,               // minimum |dv| per update (intensity step) for a tick: ignores the continuous 100 rad/s ripple
  },
  bulb: {                       // warm incandescent (caged bulkhead): filament
    harmonics: [[120, -3.0], [240, -6.0], [360, -26.0]],    // faint mains-ripple hum of the filament, quieter than a ballast
    spread: 0.005,
    levelDb: -36.0,
    lpHz: [700, 1900],
    tinkDb: -18.0,               // filament tink (thermal expansion of the filament / glass)
    crackleDb: -15.0,            // crackle on dips
    popDb: -9.0,                 // burn-out pop (once, when the filament fails)
    dvThreshold: 1.2,
    maxTicksPerSec: 10,
    minStep: 0.1,                // minimum |dv| per update (intensity step) for a crackle
    tinkRate: [0.12, 0.45],      // random filament tinks per second, scaled by intensity
  },
};

// lighting.js per-fixture tone names (FIXTURE_TONES / CAGE_TONE) -> buzz colour. detune in -1..1 (x spread 0.7 %), level in dB.
export const TONE_NAMES = {
  cool: { detune: 0.0 },
  cool_dim: { detune: -0.3, levelDb: -1.0 },
  cold: { detune: 0.6, whineHz: 2750 },
  warm: { detune: -0.6, whineHz: 2250 },                  // tired warm tube (FX1): lower, slightly duller whine
  cage: { type: 'bulb' },
};

export const DEFAULTS = {
  maxVoices: 5,                  // synthesized fixtures at once (4-6)
  cullDistance: 14.0,            // m; fixtures farther than this are silent
  refDistance: 1.5,              // m; inverse-distance rolloff reference
  rolloff: 1.0,
  fadeSec: 0.35,                 // fade when a voice enters / leaves the cull set
  outputDb: -3.0,                // module output trim
  limiter: { threshold: -8.0, knee: 6.0, ratio: 12.0, attack: 0.003, release: 0.12 },
  hpHz: 80.0,                    // output high-pass (kills any 20-60 Hz content)
  lpHz: 3800.0,                  // output low-pass
  panWidth: 0.8,                 // equal-power pan amount
  transientTick: true,
};

function dist3(a, b) { const dx = a[0] - b[0], dy = a[1] - b[1], dz = a[2] - b[2]; return Math.sqrt(dx * dx + dy * dy + dz * dz); }
function toArr(p) { if (!p) return [0, 0, 0]; if (Array.isArray(p)) return p; return [p.x || 0, p.y || 0, p.z || 0]; }

export function createFixtureBuzz(ctx, destinationBus, opts = {}) {
  const O = Object.assign({}, DEFAULTS, opts);
  O.limiter = Object.assign({}, DEFAULTS.limiter, opts.limiter || {});
  const P = { tube: Object.assign({}, PRESETS.tube, (opts.presets || {}).tube || {}), bulb: Object.assign({}, PRESETS.bulb, (opts.presets || {}).bulb || {}) };
  const maxVoices = clamp(Math.round(O.maxVoices), 1, 6);

  // ---- module output safety chain: sum -> HP 80 -> LP 3.8k -> limiter -> trim -> destination bus
  const sum = ctx.createGain();
  const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = O.hpHz; hp.Q.value = 0.707;
  const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = O.lpHz; lp.Q.value = 0.707;
  const lim = ctx.createDynamicsCompressor();
  lim.threshold.value = O.limiter.threshold; lim.knee.value = O.limiter.knee; lim.ratio.value = O.limiter.ratio;
  lim.attack.value = O.limiter.attack; lim.release.value = O.limiter.release;
  const trim = ctx.createGain(); trim.gain.value = dB(O.outputDb);
  sum.connect(hp); hp.connect(lp); lp.connect(lim); lim.connect(trim);
  if (destinationBus) trim.connect(destinationBus);

  // small shared buffers for transients (generated once, filtered offline-style here with simple one-pole filters)
  function makeClickBuffer(durS, band) {
    const sr = ctx.sampleRate, n = Math.max(8, Math.round(durS * sr));
    const buf = ctx.createBuffer(1, n, sr); const d = buf.getChannelData(0);
    let s = 12345; const rnd = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296 * 2 - 1; };
    for (let i = 0; i < n; i++) d[i] = rnd() * Math.exp(-i / (0.0016 * sr));
    // band-limit 350-2600 Hz with cascaded one-poles (linear, no saturation)
    const aLp = Math.exp(-2 * Math.PI * band[1] / sr), aHp = Math.exp(-2 * Math.PI * band[0] / sr);
    for (let pass = 0; pass < 2; pass++) { let y = 0; for (let i = 0; i < n; i++) { y = (1 - aLp) * d[i] + aLp * y; d[i] = y; } }
    for (let pass = 0; pass < 2; pass++) { let y = 0, x1 = 0; for (let i = 0; i < n; i++) { y = aHp * (y + d[i] - x1); x1 = d[i]; d[i] = y; } }
    let pk = 0; for (let i = 0; i < n; i++) pk = Math.max(pk, Math.abs(d[i]));
    for (let i = 0; i < n; i++) d[i] /= pk || 1;
    return buf;
  }
  const clickBuf = makeClickBuffer(0.03, [350, 2600]);

  const fixtures = new Map();   // id -> fixture state
  const voices = [];            // pooled voices (maxVoices)
  const listener = { pos: [0, 1.6, 0], fwd: [0, 0, -1] };
  let enabled = true, disposed = false, time = 0;
  const stats = { activeVoices: 0, ticks: 0, pops: 0, tinks: 0, swaps: 0 };

  function makeVoice() {
    // voice graph: hum oscillators -> humGain -\
    //              whine oscillator -> whineGain -> toneLP -> level -> fade -> panner -> sum
    //              (tick sources are created per event and connected to level)
    const v = { fixture: null, nodes: [], oscs: [] };
    v.toneLP = ctx.createBiquadFilter(); v.toneLP.type = 'lowpass'; v.toneLP.Q.value = 0.8;
    v.level = ctx.createGain(); v.level.gain.value = 1;
    v.fade = ctx.createGain(); v.fade.gain.value = 0;
    v.pan = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    v.humGain = ctx.createGain(); v.humGain.gain.value = 0;
    v.whineGain = ctx.createGain(); v.whineGain.gain.value = 0;
    v.humGain.connect(v.toneLP); v.whineGain.connect(v.toneLP);
    v.toneLP.connect(v.level); v.level.connect(v.fade);
    if (v.pan) { v.fade.connect(v.pan); v.pan.connect(sum); } else v.fade.connect(sum);
    v.oscsBuilt = null;
    return v;
  }
  for (let i = 0; i < maxVoices; i++) voices.push(makeVoice());

  function buildOscs(v, f) {
    // (re)build the continuous oscillators for the fixture's type + tone; oscillators are cheap (sine)
    const tNow = ctx.currentTime;
    for (const o of v.oscs) {
      // never hard-stop a running oscillator (click): fade the voice's continuous gains over 20 ms, stop after
      try { if (tNow > 0.001) o.stop(tNow + 0.03); else o.stop(); } catch (e) {}
    }
    v.oscs = [];
    if (tNow > 0.001) { for (const gp of [v.humGain.gain, v.whineGain.gain]) { gp.cancelScheduledValues(tNow); gp.setTargetAtTime(0, tNow, 0.006); } }
    const p = P[f.type];
    const t = f.tone;
    for (const [hz, gdb] of p.harmonics) {
      const o = ctx.createOscillator(); o.type = 'sine';
      o.frequency.value = hz * (1 + t.detune * p.spread);
      const g = ctx.createGain(); g.gain.value = dB(gdb + (hz === 120 ? 0 : t.harmTilt));
      o.connect(g); g.connect(v.humGain); o.start();
      v.oscs.push(o);
    }
    if (f.type === 'tube') {
      const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = t.whineHz;
      const g = ctx.createGain(); g.gain.value = dB(p.whineDb);
      // slow amplitude wander of the whine (LFO on gain), subtle
      const lfo = ctx.createOscillator(); lfo.type = 'sine'; lfo.frequency.value = 0.13 + 0.2 * t.r1;
      const lg = ctx.createGain(); lg.gain.value = dB(p.whineDb) * 0.35; lfo.connect(lg); lg.connect(g.gain);
      o.connect(g); g.connect(v.whineGain); o.start(); lfo.start();
      v.oscs.push(o, lfo);
    }
    v.oscsBuilt = f.id + '|' + f.type;
  }

  function setT(param, value, tc) { param.setTargetAtTime(value, ctx.currentTime, Math.max(0.005, tc)); }

  // ---- transients -------------------------------------------------------------------------------------------
  function transient(v, f, kind, strength) {
    const p = P[f.type];
    const now = ctx.currentTime;
    if (f.type === 'tube' || kind === 'crackle') {
      // short band-limited click / tick through the voice's tone filter
      const src = ctx.createBufferSource(); src.buffer = clickBuf;
      src.playbackRate.value = 0.8 + 0.5 * f.rnd();
      const g = ctx.createGain();
      const lvl = dB(p.crackleDb) * strength * (0.5 + 0.5 * f.rnd());
      g.gain.setValueAtTime(0, now); g.gain.linearRampToValueAtTime(lvl, now + 0.0015); g.gain.setTargetAtTime(0, now + 0.003, 0.006);
      src.connect(g); g.connect(v.level); src.start(now); src.stop(now + 0.05);
      src.onended = () => { try { src.disconnect(); g.disconnect(); } catch (e) {} };
      stats.ticks++;
    } else if (kind === 'tink') {
      // filament tink: a damped sine 1.6-2.6 kHz (never in 3.65-4.45 kHz), 20-45 ms decay, soft onset
      const o = ctx.createOscillator(); o.type = 'sine';
      const fq = clamp(f.tone.tinkHz * (0.94 + 0.12 * f.rnd()), 1500, 3200);
      o.frequency.setValueAtTime(fq * 1.01, now); o.frequency.exponentialRampToValueAtTime(fq, now + 0.02);
      const g = ctx.createGain(); const lvl = dB(p.tinkDb) * strength;
      g.gain.setValueAtTime(0, now); g.gain.linearRampToValueAtTime(lvl, now + 0.002); g.gain.setTargetAtTime(0, now + 0.003, r_tau(f));
      o.connect(g); g.connect(v.level); o.start(now); o.stop(now + 0.25);
      o.onended = () => { try { o.disconnect(); g.disconnect(); } catch (e) {} };
      stats.tinks++;
    } else if (kind === 'pop') {
      // burn-out pop: soft low 'thup' (190 Hz damped) + short crackle. Not a bang: slow 4 ms rise, LP'd by the output chain.
      const o = ctx.createOscillator(); o.type = 'sine';
      o.frequency.setValueAtTime(230, now); o.frequency.exponentialRampToValueAtTime(150, now + 0.08);
      const g = ctx.createGain(); const lvl = dB(p.popDb);
      g.gain.setValueAtTime(0, now); g.gain.linearRampToValueAtTime(lvl, now + 0.004); g.gain.setTargetAtTime(0, now + 0.006, 0.035);
      o.connect(g); g.connect(v.level); o.start(now); o.stop(now + 0.4);
      o.onended = () => { try { o.disconnect(); g.disconnect(); } catch (e) {} };
      for (let k = 0; k < 3; k++) {
        const src = ctx.createBufferSource(); src.buffer = clickBuf; src.playbackRate.value = 0.7 + 0.6 * f.rnd();
        const cg = ctx.createGain(); const cl = dB(p.popDb - 8) * (0.4 + 0.6 * f.rnd());
        const t0 = now + 0.004 + 0.03 * k + 0.02 * f.rnd();
        cg.gain.setValueAtTime(0, t0); cg.gain.linearRampToValueAtTime(cl, t0 + 0.0015); cg.gain.setTargetAtTime(0, t0 + 0.003, 0.008);
        src.connect(cg); cg.connect(v.level); src.start(t0); src.stop(t0 + 0.05);
        src.onended = () => { try { src.disconnect(); cg.disconnect(); } catch (e) {} };
      }
      stats.pops++;
    }
  }
  function r_tau(f) { return 0.02 + 0.025 * f.rnd(); }

  // ---- API ----------------------------------------------------------------------------------------------------
  function register(fixtureId, desc = {}) {
    const id = String(fixtureId);
    const rnd = mulberry32(hashId(id) ^ 0x9e3779b9);
    const kind = desc.kind || 'troffer';
    let type = desc.type || KIND_TO_TYPE[kind] || 'tube';
    if (type !== 'tube' && type !== 'bulb') type = 'tube';
    const p = P[type];
    const toneIn = desc.tone;
    const tone = {
      detune: (rnd() * 2 - 1), harmTilt: (rnd() * 2 - 1) * 3.0, r1: rnd(),
      whineHz: lerp(p.whineHz ? p.whineHz[0] : 2400, p.whineHz ? p.whineHz[1] : 2400, rnd()),
      tinkHz: 1700 + 800 * rnd(), levelTrimDb: (rnd() * 2 - 1) * 1.5,
    };
    // optional external per-fixture tone from the lighting worker: a number (0..1 or Hz-ish), or an object
    if (typeof toneIn === 'number' && isFinite(toneIn)) {
      const u = toneIn > 1 ? ((toneIn % 1000) / 1000) : toneIn;      // normalise to 0..1
      tone.detune = u * 2 - 1; tone.whineHz = lerp(2150, 2850, u); tone.tinkHz = 1700 + 800 * u;
    } else if (toneIn && typeof toneIn === 'object') {
      if (isFinite(toneIn.detune)) tone.detune = clamp(toneIn.detune, -1, 1);
      if (isFinite(toneIn.whineHz)) tone.whineHz = clamp(toneIn.whineHz, 1500, 3000);
      if (isFinite(toneIn.tinkHz)) tone.tinkHz = clamp(toneIn.tinkHz, 1500, 3200);
      if (isFinite(toneIn.levelDb)) tone.levelTrimDb = clamp(toneIn.levelDb, -12, 6);
      if (toneIn.type && (toneIn.type === 'tube' || toneIn.type === 'bulb')) type = toneIn.type;
    }
    // lighting.js (7 Dec) passes a tone NAME string: 'cool', 'cool_dim', 'cold', 'warm' (FX1, faded warm tube burning out), 'cage'
    if (typeof toneIn === 'string') {
      const T = TONE_NAMES[toneIn];
      if (T) {
        if (T.detune != null) tone.detune = T.detune + 0.3 * tone.detune;        // named colour + small id-seeded spread
        if (T.whineHz != null && type === 'tube') tone.whineHz = T.whineHz;
        if (T.levelDb != null) tone.levelTrimDb = T.levelDb + 0.5 * tone.levelTrimDb;
        if (T.type && !desc.type) type = T.type;
      }
      tone.name = toneIn;
    }
    const f = { id, kind, type, pos: toArr(desc.pos), tone, rnd, v: 0, vPrev: 0, vSmooth: 0, lastTick: -1, ticksThisSec: 0, tickSec: 0,
                nextTink: 1 + 3 * rnd(), burnoutArmed: true, lit: false, voice: null, distance: 99, gainDist: 0 };
    const old = fixtures.get(id);
    if (old && old.voice) { old.voice.fixture = null; }
    fixtures.set(id, f);
    return f;
  }

  function setIntensity(fixtureId, v, tone) {
    const f = fixtures.get(String(fixtureId)); if (!f) return;
    f.v = clamp(+v || 0, 0, 1.5);
    if (tone !== undefined && tone !== null) {    // optional live tone change (rare)
      if (typeof tone === 'object' && tone.type && (tone.type === 'tube' || tone.type === 'bulb') && tone.type !== f.type) { f.type = tone.type; if (f.voice) buildOscs(f.voice, f); }
    }
  }

  function setListener(pos, forward) {
    listener.pos = toArr(pos);
    if (forward) listener.fwd = toArr(forward);
  }

  function distanceGain(d) {
    if (d >= O.cullDistance) return 0;
    const g = O.refDistance / (O.refDistance + O.rolloff * Math.max(0, d - O.refDistance));
    const edge = clamp((O.cullDistance - d) / 2.0, 0, 1);    // fade the last 2 m before the cull distance
    return g * edge;
  }

  function panFor(pos) {
    const dx = pos[0] - listener.pos[0], dy = pos[1] - listener.pos[1], dz = pos[2] - listener.pos[2];
    const fw = listener.fwd; const fl = Math.hypot(fw[0], fw[2]) || 1;
    const rx = -fw[2] / fl, rz = fw[0] / fl;          // listener right vector (horizontal)
    const L = Math.hypot(dx, dy, dz) || 1;
    return clamp((dx * rx + dz * rz) / L, -1, 1) * O.panWidth;
  }

  function assignVoices() {
    const list = [...fixtures.values()];
    for (const f of list) { f.distance = dist3(f.pos, listener.pos); f.gainDist = distanceGain(f.distance); }
    const now = ctx.currentTime;
    const cand = list.filter((f) => f.gainDist > 0 && (f.v > 0.001 || f.vSmooth > 0.001 || (f.holdUntil && now < f.holdUntil)))
                     .sort((a, b) => b.gainDist - a.gainDist);
    const want = new Set(cand.slice(0, maxVoices).map((f) => f.id));
    // release voices whose fixture dropped out
    for (const v of voices) if (v.fixture && !want.has(v.fixture.id)) { releaseVoice(v); }
    // assign free voices to wanted fixtures without a voice
    for (const f of cand.slice(0, maxVoices)) {
      if (f.voice) continue;
      const free = voices.find((v) => !v.fixture);
      if (!free) break;
      free.fixture = f; f.voice = free; stats.swaps++;
      if (free.oscsBuilt !== f.id + '|' + f.type) buildOscs(free, f);
      free.fade.gain.cancelScheduledValues(ctx.currentTime);
      free.fade.gain.setTargetAtTime(1, ctx.currentTime, O.fadeSec / 3);
    }
    stats.activeVoices = voices.filter((v) => v.fixture).length;
  }

  function releaseVoice(v) {
    const f = v.fixture;
    v.fade.gain.cancelScheduledValues(ctx.currentTime);
    v.fade.gain.setTargetAtTime(0, ctx.currentTime, O.fadeSec / 3);
    // detach after the fade (so a re-assignment does not steal a fading voice mid-sound)
    v.releasing = true; v.releaseAt = ctx.currentTime + O.fadeSec * 1.5;   // audio-clock based (works in OfflineAudioContext too)
  }

  function update(dt) {
    if (disposed) return;
    dt = clamp(+dt || 0.016, 0.001, 0.1);
    time += dt;
    for (const v of voices) {          // finish pending releases
      if (v.releasing && ctx.currentTime >= v.releaseAt) { v.releasing = false; if (v.fixture && v.fixture.voice === v) v.fixture.voice = null; v.fixture = null; }
    }
    assignVoices();
    for (const f of fixtures.values()) {
      const p = P[f.type];
      const dv = (f.v - f.vPrev) / dt;              // 1/s
      // bulb: detect burn-out (lit -> 0 quickly) once
      if (f.type === 'bulb') {
        if (f.v > 0.25) { f.lit = true; f.burnoutArmed = true; }
        if (f.lit && f.burnoutArmed && f.v <= 0.02 && f.vPrev > 0.02 && dv < -1.0) {
          if (f.voice) transient(f.voice, f, 'pop', 1);
          f.burnoutArmed = false; f.lit = false; f.holdUntil = ctx.currentTime + 0.6;   // keep the voice alive while the pop rings out
        }
      }
      // smoothing of the intensity for gain / filter (avoid zipper; light flicker itself is kept for transients)
      const tc = 0.03;
      f.vSmooth += (f.v - f.vSmooth) * (1 - Math.exp(-dt / tc));
      const v = f.voice;
      if (f.type === 'bulb' && f.vSmooth > 0.05 && !(f.holdUntil && ctx.currentTime < f.holdUntil && f.v <= 0.02)) {
        f.nextTink -= dt;                                   // filament-tink clock runs whether or not the fixture holds a voice
        if (f.nextTink <= 0) {
          const rate = lerp(p.tinkRate[0], p.tinkRate[1], f.vSmooth);
          f.nextTink = -Math.log(1 - f.rnd()) / Math.max(rate, 1e-3);
          if (v && v.fixture === f && !v.releasing && enabled && f.distance < O.cullDistance) transient(v, f, 'tink', 0.5 + 0.5 * f.vSmooth);
        }
      }
      if (v && v.fixture === f && !v.releasing) {
        const aud = enabled ? 1 : 0;
        const vg = dB(p.levelDb + f.tone.levelTrimDb) * f.gainDist * aud;
        setT(v.level.gain, vg, 0.02);
        // hum follows intensity (with a small floor while faintly lit)
        const hum = f.type === 'tube' ? (p.minHum + (1 - p.minHum) * f.vSmooth) * (f.vSmooth > 0.005 ? 1 : 0) : Math.pow(f.vSmooth, 1.3);
        setT(v.humGain.gain, hum, 0.025);
        setT(v.whineGain.gain, f.type === 'tube' ? Math.pow(f.vSmooth, 1.6) * (0.6 + 0.4 * (1 - Math.min(1, Math.abs(dv) * 0.1))) : 0, 0.03);
        const lpHz = lerp(p.lpHz[0], p.lpHz[1], clamp(f.vSmooth, 0, 1));
        setT(v.toneLP.frequency, lpHz, 0.04);
        if (v.pan) setT(v.pan.pan, panFor(f.pos), 0.05);
        // transient-driven crackle / ticks
        if (O.transientTick && f.distance < O.cullDistance && enabled) {
          if (f.tickSec !== Math.floor(time)) { f.tickSec = Math.floor(time); f.ticksThisSec = 0; }
          const mag = Math.abs(dv), jump = Math.abs(f.v - f.vPrev);
          // |dv/dt| alone also fires on lighting's continuous 100 rad/s ripple (0.05-0.1 * sin(t*100): up to ~10/s),
          // so also require a real intensity step per update (ripple steps stay < ~0.08 even at 20 fps)
          if (mag > p.dvThreshold && jump >= p.minStep && time - f.lastTick > 0.035 && f.ticksThisSec < p.maxTicksPerSec) {
            const strength = clamp(mag / 8, 0.25, 1);
            if (f.type === 'bulb' && dv < 0) transient(v, f, 'crackle', strength);        // crackle on dips
            else if (f.type === 'tube') transient(v, f, 'tick', strength);               // flicker ticks, both directions
            f.lastTick = time; f.ticksThisSec++;
          }
        }
      }
      f.vPrev = f.v;
    }
  }

  function setEnabled(on) { enabled = !!on; }
  function getStats() { return Object.assign({}, stats, { fixtures: fixtures.size }); }

  function dispose() {
    disposed = true;
    for (const v of voices) for (const o of v.oscs) { try { o.stop(); } catch (e) {} }
    for (const n of [sum, hp, lp, lim, trim]) { try { n.disconnect(); } catch (e) {} }
    fixtures.clear();
  }

  return { register, setIntensity, setListener, update, dispose, setEnabled, getStats,
           output: trim, input: sum, fixtures, version: FIXTURE_BUZZ_VERSION };
}

// ---------------------------------------------------------------------------------------------------------------
// Adapter stub between the lighting worker's per-fixture listener and the buzz module.
// The lighting contract is still landing: expected shape is a listener called as (fixtureId, v 0..1, pos, tone).
// Everything name-dependent lives HERE. When Prime sends the real names, rename / re-point only this function
// (e.g. lighting.onFixtureIntensity = cb  ->  lighting.<theirName> = cb).
export function attachToLighting(lighting, buzz, opts = {}) {
  if (!lighting || !buzz) return { ok: false, reason: 'missing lighting or buzz' };
  const cb = (fixtureId, v, pos, tone) => {
    if (!buzz.fixtures.has(String(fixtureId))) {
      let kind = opts.kindOf ? opts.kindOf(fixtureId) : undefined;
      const wfx = lighting.world && lighting.world.fixtures;          // lighting's fixtures carry kind ('troffer' | 'cage')
      if (!kind && Array.isArray(wfx)) { const w = wfx.find((x) => String(x.id) === String(fixtureId) || String(x.fixtureId) === String(fixtureId)); if (w) kind = w.kind; }
      buzz.register(fixtureId, { kind, pos, tone });
    }
    else if (pos) { const f = buzz.fixtures.get(String(fixtureId)); f.pos = toArr(pos); }
    buzz.setIntensity(fixtureId, v, tone);
  };
  const names = opts.listenerNames || ['onFixtureIntensity', 'addFixtureListener', 'onFixtureChange'];
  for (const n of names) {
    if (typeof lighting[n] === 'function') {
      // a registrar (addXxxListener(cb)) vs a callback slot (lighting.onFixtureIntensity = cb)
      if (/^(add|register|subscribe)/.test(n)) lighting[n](cb); else lighting[n] = cb;
      return { ok: true, via: n, cb };
    }
    // callback slot that starts as null (lighting.js: this.onFixtureIntensity = null, called every frame per fixture)
    if (n in lighting && lighting[n] == null && !/^(add|register|subscribe)/.test(n)) { lighting[n] = cb; return { ok: true, via: n, cb }; }
  }
  if ('fixtureListener' in lighting) { lighting.fixtureListener = cb; return { ok: true, via: 'fixtureListener', cb }; }
  // fallback: register fixtures from lighting.world.fixtures (id, kind, pos, room) and let the engine call cb per frame
  const fx = lighting.world && lighting.world.fixtures;
  if (Array.isArray(fx)) for (const f of fx) buzz.register(f.id, { kind: f.kind, pos: f.pos });
  return { ok: true, via: 'manual', cb, note: 'no listener hook found: call the returned cb(fixtureId, v, pos, tone) from the lighting update' };
}
