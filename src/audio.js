// Echoes' audio integration (audio/INTEGRATION_README.md + audio_manifest.json): WebAudio graph with buses, decoded
// AudioBuffer loops with exact loopStart/loopEnd, live tinnitus synthesis, [VACUUM] gating, 2.000 s splice echo,
// tape decks with real varispeed, VO subtitles, HRTF emitters. iOS: context resumed on the first tap.
import { QH_BUS_GAIN_DB, QH_MASTER_B2 } from './mixb2.js';
const dB = (d) => Math.pow(10, d / 20);
export class Audio {
  constructor() { this.ready = false; this.buffers = new Map(); this.loading = new Map(); this.voices = new Set(); this.pools = {}; this.lastSplice = -99; this.echoesRetired = false; this.subs = null; this.vacuum = 0; this.listeners = []; this.hrtfCount = 0; this.decodeErrors = 0; this.decoded = 0; }
  async init() {
    this.M = await fetch('./audio/audio_manifest.json').then((r) => r.json());
    const a = document.createElement('audio'); this.fmt = a.canPlayType && a.canPlayType('audio/mp4; codecs="mp4a.40.2"') ? 'm4a' : 'ogg';
    for (const [k, p] of Object.entries(this.M.pools || {})) this.pools[k] = { cues: p.cues, mode: p.mode, i: 0, last: -1 };
  }
  unlock() { // must run SYNCHRONOUSLY inside a user-activation gesture (iOS: touch pointerup / touchend / click, or mouse pointerdown)
    // iOS ring/silent switch mutes Web Audio (session 'auto' starts as 'ambient'); 'playback' (Safari 16.4+/17+) plays through it
    try { if (navigator.audioSession && navigator.audioSession.type !== 'playback') navigator.audioSession.type = 'playback'; } catch (e) {}
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext; this.ctx = new AC({ latencyHint: 'interactive' }); this._graph();
    }
    if (this.ctx.state !== 'running') this.ctx.resume();
    const b = this.ctx.createBuffer(1, 1, 22050); const s = this.ctx.createBufferSource(); s.buffer = b; s.connect(this.ctx.destination); s.start(0);
    this._silentTag();
    this.ready = true;
  }
  _silentTag() { // fallback for iOS without the Audio Session API: a looping silent <audio> element started in the gesture puts the session in the playback category
    if (navigator.audioSession || this._sil) return;
    try {
      const a = document.createElement('audio'); a.setAttribute('playsinline', ''); a.setAttribute('aria-hidden', 'true'); a.loop = true; a.preload = 'auto';
      a.src = 'data:audio/wav;base64,UklGRjQAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YRAAAAAAAAAAAAAAAAAAAAAAAAAA'; // 1 ms of 8 kHz mono 16-bit silence
      a.style.display = 'none'; document.body.appendChild(a); const p = a.play(); if (p && p.catch) p.catch(() => {}); this._sil = a;
    } catch (e) {}
  }
  _graph() {
    const c = this.ctx; this.sr = c.sampleRate;
    this.comp = c.createDynamicsCompressor(); this.comp.threshold.value = -8; this.comp.knee.value = 0; this.comp.ratio.value = 20; this.comp.attack.value = 0.003; this.comp.release.value = 0.12;
    this.masterLP = c.createBiquadFilter(); this.masterLP.type = 'lowpass'; this.masterLP.frequency.value = 20000; this.masterLP.Q.value = 0.5;
    this.master = c.createGain(); this.master.gain.value = 0.9; this.master.connect(this.masterLP); this.masterLP.connect(this.comp);
    // Drop B2: post-compressor trim (the compressor's +4.56 dB auto makeup pushed the worst case to -1.2 dBTP; -2 dB after it gives -3.7 dBTP)
    this.masterOut = c.createGain(); this.masterOut.gain.value = dB(QH_MASTER_B2.post_trim_db); this.comp.connect(this.masterOut); this.masterOut.connect(c.destination);
    // Drop B2: every gated / ducked bus is  bus -> (vacuum gate) -> duck node -> master; the duck nodes (A.duck) are driven by QHDucker from StoryBusy.sample().
    this.duck = {};
    const bus = (name, g = 1, gated = false, duckName = null) => {
      const n = c.createGain(); n.gain.value = g; let tail = n;
      if (gated) { const v = c.createGain(); n.connect(v); this.gates.push(v); tail = v; }
      if (duckName) { let d = this.duck[duckName]; if (!d) { d = c.createGain(); d.connect(this.master); this.duck[duckName] = d; } tail.connect(d); } else tail.connect(this.master);
      this.bus[name] = n; return n;
    };
    this.bus = {}; this.gates = [];
    const BG = QH_BUS_GAIN_DB;
    bus('ambience', 1, true); bus('dread_drone', 1, true); bus('sfx_3d', dB(BG.sfx_3d), true, 'sfx_3d'); bus('vo', dB(BG.vo)); bus('tapes', dB(BG.tapes)); bus('vacuum_content', 0); bus('music', dB(BG.music), false, 'music'); bus('ui', 0.8);
    bus('tape_speaker', 1, true, 'sfx_3d'); // speaker-routed tapes: same dry path as sfx_3d, own -4 dB reverb send (reverb.js)
    // sub-buses under ambience (inside the ambience vacuum gate): layers / distant / buzz each -> own duck node -> bus.ambience; beds enter through bedDuckIn
    for (const name of ['layers', 'distant', 'buzz']) { const n = c.createGain(); n.gain.value = dB(BG[name]); const d = c.createGain(); n.connect(d); d.connect(this.bus.ambience); this.bus[name] = n; this.duck[name] = d; }
    this.duck.ambience_beds = c.createGain(); this.duck.ambience_beds.connect(this.bus.ambience); this.bedDuckIn = this.duck.ambience_beds;
    this.bus.vacuum_content.gain.value = 1; this.vacGain = c.createGain(); this.vacGain.gain.value = 0; this.bus.vacuum_content.disconnect(); this.bus.vacuum_content.connect(this.vacGain); this.vacGain.connect(this.master);
    // tinnitus: live oscillators, L -29.5 dBFS, R -6 dB rel; second carrier 4096.5 Hz -10.5 dB; slow drift LFOs; own gate
    const merger = c.createChannelMerger(2); this.tinGate = c.createGain(); this.tinGate.gain.value = 0; this.tinBoost = c.createGain(); this.tinBoost.gain.value = 1;
    const o1 = c.createOscillator(), o2 = c.createOscillator(); o1.frequency.value = 4100; o2.frequency.value = 4096.5;
    const g2 = c.createGain(); g2.gain.value = dB(-10.5); const sum = c.createGain(); o1.connect(sum); o2.connect(g2); g2.connect(sum);
    const l1 = c.createOscillator(), l1g = c.createGain(); l1.frequency.value = 0.11; l1g.gain.value = 4.5; l1.connect(l1g); l1g.connect(o1.frequency); l1g.connect(o2.frequency);
    const l2 = c.createOscillator(), l2g = c.createGain(); l2.frequency.value = 0.23; l2g.gain.value = 2.5; l2.connect(l2g); l2g.connect(o1.frequency); l2g.connect(o2.frequency);
    const gl = c.createGain(), gr = c.createGain(); gl.gain.value = dB(-29.5); gr.gain.value = dB(-29.5 - 6);
    sum.connect(this.tinBoost); this.tinBoost.connect(this.tinGate); this.tinGate.connect(gl); this.tinGate.connect(gr); gl.connect(merger, 0, 0); gr.connect(merger, 0, 1); merger.connect(this.master);
    [o1, o2, l1, l2].forEach((o) => o.start()); this.tinO = [o1, o2];
    // splice echo chain
    const hp = c.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 150; hp.Q.value = 0.5;
    const pk = c.createBiquadFilter(); pk.type = 'peaking'; pk.frequency.value = 250; pk.gain.value = 2.5; pk.Q.value = 1.2;
    const lp1 = c.createBiquadFilter(); lp1.type = 'lowpass'; lp1.frequency.value = 6000; lp1.Q.value = 0.5;
    const lp2 = c.createBiquadFilter(); lp2.type = 'lowpass'; lp2.frequency.value = 3600; lp2.Q.value = 0.7; const lp3 = c.createBiquadFilter(); lp3.type = 'lowpass'; lp3.frequency.value = 3600; lp3.Q.value = 0.7;
    const wob = c.createDelay(0.05); wob.delayTime.value = 0.002; for (const [f, a] of [[0.8, 0.00055], [1.9, 0.00019], [8.7, 0.000035]]) { const o = c.createOscillator(), g = c.createGain(); o.frequency.value = f; g.gain.value = a; o.connect(g); g.connect(wob.delayTime); o.start(); }
    this.echoIn = c.createGain(); this.echoPan = this._panner(true); this.echoIn.connect(hp); hp.connect(pk); pk.connect(lp1); lp1.connect(lp2); lp2.connect(lp3); lp3.connect(wob); wob.connect(this.echoPan); this.echoPan.connect(this.master);
    this.listener = c.listener;
  }
  _panner(hrtf) { const p = this.ctx.createPanner(); p.panningModel = hrtf ? 'HRTF' : 'equalpower'; p.distanceModel = 'inverse'; p.refDistance = 1; p.rolloffFactor = 1; p.maxDistance = 40; return p; }
  cue(id) { const al = this.M.aliases[id]; return this.M.cues[id] || (al && this.M.cues[al]) || null; }
  cueId(id) { return this.M.cues[id] ? id : this.M.aliases[id] || id; }
  async buffer(id) {
    id = this.cueId(id); if (this.buffers.has(id)) return this.buffers.get(id); if (this.loading.has(id)) return this.loading.get(id);
    const c = this.M.cues[id]; if (!c || !this.ctx) return null;
    const p = (async () => { try { const ab = await fetch(`./audio/${c.path}.${this.fmt}`).then((r) => { if (!r.ok) throw new Error(r.status); return r.arrayBuffer(); }); const b = await new Promise((res, rej) => this.ctx.decodeAudioData(ab, res, rej)); this.buffers.set(id, b); this.decoded++; return b; } catch (e) { this.decodeErrors++; console.warn('audio decode', id, e && e.message); return null; } finally { this.loading.delete(id); } })();
    this.loading.set(id, p); return p;
  }
  preload(ids) { return Promise.all(ids.map((i) => this.buffer(i))); }
  fromPool(name) { const P = this.pools[name]; if (!P) return name; if (P.mode === 'sequential_then_cycle') { const id = P.cues[P.i % P.cues.length]; P.i++; return id; } let k; do { k = Math.floor(Math.random() * P.cues.length); } while (P.cues.length > 1 && k === P.last); P.last = k; return P.cues[k]; }
  // play a cue -> handle. opts: {pos:[x,y,z], gain(dB), rate, loop, bus, when, offset, own(bool splice source), hrtf}
  play(id, opts = {}) {
    if (!this.ctx) return null; id = this.cueId(id); const c = this.M.cues[id]; if (!c) return null;
    const h = { id, stopped: false, src: null, g: null, pos: opts.pos, startedAt: 0, rate: opts.rate || 1 };
    const go = (buf) => {
      if (!buf || h.stopped) return; const ctx = this.ctx; const s = ctx.createBufferSource(); s.buffer = buf; s.playbackRate.value = h.rate;
      if (opts.loop ?? c.loop) { s.loop = true; if (c.loop_start_sec != null) { s.loopStart = c.loop_start_sec; s.loopEnd = c.loop_end_sec; } }
      const cueTrimDb = ((this.M.mix || {}).cue_gain_db || {})[id] || 0; // Drop B2 per-cue trim (102 VO lines + tapes + distant cues)
      const g = ctx.createGain(); g.gain.value = dB((opts.gain || 0) + cueTrimDb); s.connect(g);
      let out = g; if (opts.pos) { const p = this._panner(opts.hrtf !== false && this.hrtfCount < 6); if (p.panningModel === 'HRTF') { this.hrtfCount++; h.hrtf = true; } p.positionX.value = opts.pos[0]; p.positionY.value = opts.pos[1]; p.positionZ.value = opts.pos[2]; g.connect(p); out = p; h.p = p; h.lp = ctx.createBiquadFilter(); h.lp.type = 'lowpass'; h.lp.frequency.value = opts.occluded ? 1100 : 18000; p.disconnect(); g.disconnect(); g.connect(h.lp); h.lp.connect(p); }
      out.connect(opts.bed ? this.bedDuckIn : (this.bus[opts.bus || c.bus] || this.bus.sfx_3d));
      let when = opts.when || ctx.currentTime, off = opts.offset ?? (c.loop && c.loop_start_sec != null ? c.loop_start_sec : 0);
      if (when < ctx.currentTime) { // decoded late (scheduled before the buffer arrived): skip into the cue instead of replaying it from the top, out of sync
        const late = ctx.currentTime - when; when = ctx.currentTime;
        if (!(opts.loop ?? c.loop)) { if (off + late >= buf.duration) { h.ended = true; opts.onended && opts.onended(h); return; } off += late; }
      }
      if (opts.fadeIn > 0) { const tg = g.gain.value; g.gain.setValueAtTime(0, when); g.gain.linearRampToValueAtTime(tg, when + opts.fadeIn); } // optional click-free entry (beds, late-started music)
      s.start(when, off); h.startedAt = when - off / h.rate; h.src = s; h.g = g; this.voices.add(h);
      s.onended = () => { this.voices.delete(h); if (h.hrtf) this.hrtfCount--; h.ended = true; opts.onended && opts.onended(h); };
      if (opts.own) this._own(id, buf, opts);
    };
    const b = this.buffers.get(id); if (b) go(b); else this.buffer(id).then((bb) => { if (!bb && !h.stopped) { h.ended = true; opts.onended && opts.onended(h); return; } go(bb); });
    h.stop = (fade = 0.03) => { h.stopped = true; if (!h.src) return; const t = this.ctx.currentTime; h.g.gain.setTargetAtTime(0, t, fade / 3); try { h.src.stop(t + fade + 0.02); } catch (e) {} };
    h.setRate = (r, tc = 0.04) => { h.rate = r; if (h.src) h.src.playbackRate.setTargetAtTime(r, this.ctx.currentTime, tc); };
    h.setPos = (x, y, z) => { if (h.p) { h.p.positionX.value = x; h.p.positionY.value = y; h.p.positionZ.value = z; } };
    h.setGain = (d, tc = 0.05) => { if (h.g) h.g.gain.setTargetAtTime(dB(d), this.ctx.currentTime, tc); };
    return h;
  }
  // ------------------------------------------------ splice echo (Tessa's own last sound, +2.000 s, figure placement)
  setEchoSource(fn) { this.echoPosFn = fn; }
  _own(id, buf, opts) {
    if (this.echoesRetired || this.vacuum > 0.05 || !this.echoPosFn) return; const now = this.ctx.currentTime; if (now - this.lastSplice < 45) return;
    const pos = this.echoPosFn(); if (!pos) return; this.lastSplice = now;
    const c = this.M.cues[id]; const isBolt = /bolt/.test(id); const src = c && c.category === 'vo' && this.M.cues[id + '_echo'] ? this.M.cues[id + '_echo'] : null;
    const trimOf = (k) => ((this.M.mix || {}).cue_gain_db || {})[k] || 0; const tdb = trimOf(src ? id + '_echo' : id);
    const play = (b) => { const s = this.ctx.createBufferSource(); s.buffer = b; const g = this.ctx.createGain(); g.gain.value = dB((isBolt ? -8.5 : -3) + tdb); s.connect(g); g.connect(this.echoIn); s.start(now + 2.0); };
    this.echoPan.positionX.value = pos[0]; this.echoPan.positionY.value = pos[1]; this.echoPan.positionZ.value = pos[2];
    if (src) this.buffer(id + '_echo').then((b) => b && play(b)); else play(buf);
    this.play('splice_click', { when: now + 1.994, gain: -9, pos, bus: 'sfx_3d' });
    this.lastEcho = { id, at: now + 2.0 };
  }
  forceEcho(id, pos) { this.lastSplice = -99; const e = this.echoPosFn; this.echoPosFn = () => pos; this.buffer(id).then((b) => { if (b) this._own(this.cueId(id), b, {}); this.echoPosFn = e; }); }
  // ------------------------------------------------ VO with subtitles
  // Strict single-channel VO: exactly one voice AudioBufferSourceNode may be alive. A second say() is refused unless
  // opts.interrupt (catch/wake), which hard-stops the current line first. VO never feeds the splice echo (the echo
  // would replay the line 2 s later on top of the next one); L7-10 uses forceEcho explicitly.
  voActive() { const h = this.curVo; return !!(h && !h.stopped && !h.ended); }
  stopVo(fade = 0.02) { const h = this.curVo; this.curVo = null; if (h && !h.ended) { try { h.stop(fade); } catch (e) {} h.ended = true; } }
  say(id, opts = {}) {
    const c = this.cue(id); if (!c) return null; const sid = this.cueId(id);
    if (this.voActive()) { if (!opts.interrupt) return null; this.stopVo(0.015); }
    let h = null;
    h = this.play(sid, { bus: 'vo', own: false, gain: opts.gain || 0, onended: (x) => { if (this.curVo === h) this.curVo = null; opts.onended && opts.onended(x); } });
    if (!h) return null; this.curVo = h; this.voStartedAt = this.ctx ? this.ctx.currentTime : 0;
    if (this.subs && c.segments) this.subs.track(h, c.segments, c.speaker === 'tessa' ? null : (c.speaker || null), this, 1);
    return h;
  }
  // ------------------------------------------------ gates
  setVacuum(v, booth = false) { // 0..1. Room ducks in 120 ms, ring ducks; content up. Release: room 400 ms, ring last (+1.2 s, 1.6 s)
    if (!this.ctx) return; const t = this.ctx.currentTime; const was = this.vacuum; this.vacuum = v;
    if (v > 0.5 && was <= 0.5) {
      for (const g of this.gates) { g.gain.cancelScheduledValues(t); g.gain.setValueAtTime(g.gain.value, t); g.gain.linearRampToValueAtTime(0.0001, t + 0.12); }
      this.tinGate.gain.cancelScheduledValues(t); this.tinGate.gain.setValueAtTime(this.tinGate.gain.value, t); this.tinGate.gain.linearRampToValueAtTime(0, t + 0.12);
      this.vacGain.gain.cancelScheduledValues(t); this.vacGain.gain.setValueAtTime(0, t + 0.35); this.vacGain.gain.linearRampToValueAtTime(1, t + 1.0);
      if (this.heart) this.heart.stop(); this.heart = this.play('vacuum_heartbeat_bed', { bus: 'vacuum_content', loop: true });
    } else if (v <= 0.5 && was > 0.5) {
      for (const g of this.gates) { g.gain.cancelScheduledValues(t); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(1, t + 0.4); }
      this.vacGain.gain.cancelScheduledValues(t); this.vacGain.gain.setValueAtTime(this.vacGain.gain.value, t); this.vacGain.gain.linearRampToValueAtTime(0, t + 2.0);
      const peak = Math.max(0.2, (this.ringLevel ?? 0.35) * Math.max(this.ringCycleEnv || 0, 0.7));
      this.tinGate.gain.cancelScheduledValues(t); this.tinGate.gain.setValueAtTime(0, t + 1.2);
      const N = 16; const curve = new Float32Array(N); for (let i = 0; i < N; i++) curve[i] = peak * (0.5 - 0.5 * Math.cos(Math.PI * i / (N - 1))); this.tinGate.gain.setValueCurveAtTime(curve, t + 1.2 + 0.001, 1.6); this._ringCurveEnd = t + 1.2 + 1.6 + 0.02;
      const hh = this.heart; this.heart = null; if (hh) setTimeout(() => hh.stop(0.2), 2100);
    }
  }
  // Intermittent tinnitus: ~180 s cycle, quiet most of the time, then a soft 7 s fade-in, ~18 s linger, 9 s fade-out.
  // corrT < 0 keeps it off (vestibule / not yet entered). First swell starts 12 s after entering the wing.
  ringCycle(corrT) {
    if (corrT == null || corrT < 0) return 0;
    const PERIOD = 180, IN = 7, HOLD = 18, OUT = 9, DELAY = 12;
    const t = corrT - DELAY; if (t < 0) return 0;
    const p = t - Math.floor(t / PERIOD) * PERIOD;
    const sm = (u) => { const x = Math.max(0, Math.min(1, u)); return x * x * (3 - 2 * x); };
    if (p < IN) return sm(p / IN);
    if (p < IN + HOLD) return 1;
    if (p < IN + HOLD + OUT) return 1 - sm((p - IN - HOLD) / OUT);
    return 0;
  }
  setRing(level, boothDb = 0, corrT = null) {
    this.ringLevel = level; this.ringCycleEnv = this.ringCycle(corrT);
    if (!this.ctx || this.vacuum > 0.5 || this.ctx.currentTime < (this._ringCurveEnd || 0)) return;
    if (this._ringHoldUntil && this.ctx.currentTime < this._ringHoldUntil) { this.tinBoost.gain.setTargetAtTime(dB(boothDb), this.ctx.currentTime, 0.3); return; }
    this.tinGate.gain.setTargetAtTime(level * this.ringCycleEnv, this.ctx.currentTime, 0.4);
    this.tinBoost.gain.setTargetAtTime(dB(boothDb), this.ctx.currentTime, 0.3);
  }
  // escalation v2 E2-7: the tinnitus opens and glides down (cents) over `sec`, then settles back
  glide(sec = 1.0, cents = -500) {
    if (!this.ctx || !this.tinO) return; const t = this.ctx.currentTime;
    for (const o of this.tinO) { o.detune.cancelScheduledValues(t); o.detune.setValueAtTime(0, t); o.detune.linearRampToValueAtTime(cents, t + sec); o.detune.linearRampToValueAtTime(0, t + sec + 2.5); }
    const open = Math.max(0.3, this.ringLevel || 0.35); const g = this.tinGate.gain; g.cancelScheduledValues(t); g.setValueAtTime(g.value, t); g.linearRampToValueAtTime(open, t + 0.06); g.setValueAtTime(open, t + sec); g.linearRampToValueAtTime(open * 0.3, t + sec + 0.9);
    this._ringHoldUntil = t + sec + 0.9;
  }
  catchFx() { // t=0: shush, tinnitus +6 dB 1.2 s, master LP 1.8 kHz (forces the bed open even if the cycle is in its quiet stretch)
    if (!this.ctx) return; const t = this.ctx.currentTime; this.play('catch_blackout_shush', { bus: 'sfx_3d' });
    const open = Math.max(0.35, this.ringLevel || 0.35);
    this.tinGate.gain.cancelScheduledValues(t); this.tinGate.gain.setValueAtTime(open, t); this.tinGate.gain.setValueAtTime(open, t + 1.2); this.tinGate.gain.linearRampToValueAtTime(open, t + 1.6);
    this._ringHoldUntil = t + 1.8; this._catchRing = open;
    this.tinBoost.gain.cancelScheduledValues(t); this.tinBoost.gain.setValueAtTime(dB(6), t); this.tinBoost.gain.setValueAtTime(dB(6), t + 1.2); this.tinBoost.gain.linearRampToValueAtTime(1, t + 1.6);
    this.masterLP.frequency.cancelScheduledValues(t); this.masterLP.frequency.setValueAtTime(1800, t); this.masterLP.frequency.setValueAtTime(1800, t + 2.4); this.masterLP.frequency.exponentialRampToValueAtTime(20000, t + 5.4);
    for (const h of [...this.voices]) if (h.tapeVoice) h.setRate(0.0001, 0.03);
  }
  updateListener(cam) {
    if (!this.ctx) return; const l = this.ctx.listener, p = cam.position; const f = cam.getWorldDirection(this._v || (this._v = cam.position.clone()));
    if (l.positionX) { l.positionX.value = p.x; l.positionY.value = p.y; l.positionZ.value = p.z; l.forwardX.value = f.x; l.forwardY.value = f.y; l.forwardZ.value = f.z; l.upX.value = 0; l.upY.value = 1; l.upZ.value = 0; }
    else { l.setPosition(p.x, p.y, p.z); l.setOrientation(f.x, f.y, f.z, 0, 1, 0); }
  }
  // fade the master out before suspending (a hard suspend chops the waveform mid-cycle -> buzz/pop), fade back in on resume
  suspend() { const c = this.ctx; if (!c || c.state !== 'running') return; const g = this.master.gain, t = c.currentTime; g.cancelScheduledValues(t); g.setValueAtTime(g.value, t); g.linearRampToValueAtTime(0.0001, t + 0.12); clearTimeout(this._susT); this._susT = setTimeout(() => { if (c.state === 'running' && this._wantSus) c.suspend(); }, 150); this._wantSus = true; }
  resume() { const c = this.ctx; if (!c) return; this._wantSus = false; clearTimeout(this._susT); const up = () => { const g = this.master.gain, t = c.currentTime; g.cancelScheduledValues(t); g.setValueAtTime(0.0001, t); g.linearRampToValueAtTime(0.9, t + 0.15); }; if (c.state !== 'running') c.resume().then(up); else up(); }
}

// ------------------------------------------------ tape deck: real varispeed (pitch follows speed), heard-segment mask
export class TapeDeck {
  constructor(audio, opt) { // opt: {recIps, ips, vari, drift, route:'phones'|'speaker', pos}
    Object.assign(this, { audio, recIps: 7.5, ips: 7.5, vari: 0, drift: 0, route: 'phones', pos: null, playing: false, head: 0, cueId: null, heard: null, onTick: null }, opt);
  }
  rate() { return (this.ips / this.recIps) * (1 + this.vari) * (1 + this.drift); }
  load(cueId) { this.stop(); this.cueId = cueId; const c = this.audio.cue(cueId); this.dur = c ? c.duration_sec : 1; this.head = 0; this.audio.buffer(cueId); }
  play() {
    if (!this.cueId) return; this.stop(true); const r = this.rate(); const c = this.audio.cue(this.cueId);
    const opts = { bus: 'tapes', rate: 0.85 * r, offset: Math.min(this.head, this.dur - 0.05), onended: (h) => { if (h === this.h) { this.playing = false; this.head = this.dur; this.onEnd && this.onEnd(); } } };
    if (this.route === 'speaker' && this.pos) { opts.pos = this.pos; opts.bus = 'tape_speaker'; }
    this.h = this.audio.play(this.cueId, opts); if (this.h) { this.h.tapeVoice = true; this.h.setRate(r, 0.04); }
    this.playing = true; this.audio.play(this.route === 'speaker' ? 'tape_transport_click' : 'tape_transport_click', { bus: 'sfx_3d', gain: -6 });
  }
  stop(silent) { if (this.h) { this.h.stop(0.09); this.h = null; } if (this.playing && !silent) this.audio.play('deck_transport_stop', { bus: 'sfx_3d', gain: -6 }); this.playing = false; }
  setRate() { if (this.h) this.h.setRate(this.rate(), 0.06); }
  tick(dt) { if (!this.playing) return; const r = this.rate(); this.head += dt * r; if (this.head >= this.dur) { this.head = this.dur; } this.onTick && this.onTick(this.head, r); }
}
