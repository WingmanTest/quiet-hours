// Drop A room reverb (audio/INTEGRATION_README.md Drop A §A): one shared send, exactly two convolver slots,
// normalize = false, 600 ms equal-power crossfade, 250 ms debounce on room changes, wet gains precomputed for
// 44.1 / 48 kHz (manifest.spaces[space].reverb.wet_gain_*), per-room wet trims from spaces.zone_map.
// Sends (spaces.sends_db): sfx_3d 0, footsteps -3, splice echo -2, tape speaker route -4. Never VO / tinnitus / UI / music.
const dB = (d) => Math.pow(10, d / 20);
const SPACES = ['hall', 'nurses_station', 'booth', 'linen', 'stairwell'];
const CURVE_N = 32;

export class RoomReverb {
  constructor(audio) {
    this.A = audio; this.built = false; this.ir = {}; this.irState = {}; this.slots = null;
    this.curSpace = null; this.curTrim = 0; this.curRoom = null;
    this.pendRoom = null; this.pendT = 0; this.lastRoom = undefined;
    this.crossfade = 0.6; this.debounce = 0.25; this.fading = false; this.fadeEnd = 0; this.convolversCreated = 0;
    this.log = []; this.failed = false;
  }
  get M() { return this.A.M; }
  build() {
    const A = this.A, c = A.ctx; if (this.built || !c || !this.M || !this.M.spaces) return this.built;
    try {
      const S = this.M.spaces; this.S = S;
      this.crossfade = (S.crossfade_ms ?? 600) / 1000;
      this.revIn = c.createGain(); this.revGate = c.createGain();
      // Drop B2: the old `this.revIn.connect(this.revGate)` copied every send DRY to the master (+4..5 LU on speaker tapes); the slots already feed revGate wet. Removed.
      // return: revGate -> reverb duck (A.duck.reverb_send, QHDucker) -> master
      const rd = c.createGain(); this.revGate.connect(rd); rd.connect(A.master); if (A.duck) A.duck.reverb_send = rd;
      if (Array.isArray(A.gates) && !A.gates.includes(this.revGate)) A.gates.push(this.revGate); // [VACUUM] kills the tails too
      if ((A.vacuum || 0) > 0.5) this.revGate.gain.value = 0.0001;
      this.slots = [this._slot(), this._slot()]; this.cur = 0;
      // per-bus sends
      const sd = S.sends_db || {};
      this.sends = {};
      this._send('sfx_3d', A.bus.sfx_3d, sd.sfx_3d ?? 0);
      // footsteps get their own dry bus (identical routing to sfx_3d: gated by vacuum) so they can send at -3 dB
      if (!A.bus.footsteps) {
        const n = c.createGain(), v = c.createGain(); n.gain.value = dB(-3); /* Drop B2 footsteps bus -3 dB */ n.connect(v); A.gates.push(v); A.bus.footsteps = n;
        const fd = c.createGain(); v.connect(fd); fd.connect(A.master); if (A.duck) A.duck.footsteps = fd;
        if ((A.vacuum || 0) > 0.5) v.gain.value = 0.0001;
      }
      this._send('footsteps', A.bus.footsteps, sd.footsteps ?? -3);
      if (A.bus.tape_speaker) this._send('tape_speaker', A.bus.tape_speaker, sd.tapes_speaker ?? -4); // Drop B2: speaker tapes get their own -4 dB send
      if (A.echoPan) this._send('splice_echo', A.echoPan, sd.splice_echo ?? -2);
      // ambience one-shots (0 dB) and layers (-9 dB) get dedicated inputs used by ambience.js
      this.oneshotIn = c.createGain(); this.oneshotIn.gain.value = dB(sd.ambience_oneshots ?? 0); this.oneshotIn.connect(this.revIn);
      this.layerSend = c.createGain(); this.layerSend.gain.value = dB(sd.ambience_layers ?? -9); this.layerSend.connect(this.revIn);
      this.built = true;
      for (const sp of SPACES) this.loadIR(sp);
    } catch (e) { this.failed = true; console.warn('reverb build', e && e.message); }
    return this.built;
  }
  _slot() {
    const c = this.A.ctx; const d = c.createDelay(0.1), cv = c.createConvolver(), g = c.createGain();
    cv.normalize = false; g.gain.value = 0;
    this.revIn.connect(d); d.connect(cv); cv.connect(g); g.connect(this.revGate);
    this.convolversCreated++;
    return { d, c: cv, g, space: null };
  }
  _send(name, node, db) { if (!node || db == null) return; const s = this.A.ctx.createGain(); s.gain.value = dB(db); node.connect(s); s.connect(this.revIn); this.sends[name] = s; }
  loadIR(space) {
    if (this.ir[space] || this.irState[space] === 'loading') return this.irPromises && this.irPromises[space];
    const sp = this.S[space] && this.S[space].reverb; if (!sp) return null;
    this.irState[space] = 'loading'; this.irPromises = this.irPromises || {};
    const p = this.A.buffer(sp.ir).then((b) => {
      if (b) { this.ir[space] = b; this.irState[space] = 'ok'; if (this.wantSpace === space && this.built) this._apply(space, this.wantTrim || 0, true); }
      else this.irState[space] = 'failed';
      return b;
    }).catch(() => { this.irState[space] = 'failed'; return null; });
    this.irPromises[space] = p; return p;
  }
  wetGain(space, trimDb) {
    const sp = this.S[space].reverb, sr = this.A.ctx.sampleRate;
    let base = Math.abs(sr - 48000) <= Math.abs(sr - 44100) ? sp.wet_gain_48k : sp.wet_gain_44k1;
    if (!(base > 0)) base = dB(sp.wet_db) / Math.sqrt(sp.ir_energy_per_sec * sr);
    else base *= Math.sqrt((sr >= 46050 ? 48000 : 44100) / sr); // precomputed at 44.1/48k; rescale for odd rates
    const w = base * dB(trimDb || 0);
    return Number.isFinite(w) ? w : 0;
  }
  // called every frame with the engine room id (null = unknown -> keep current) and the game clock
  setRoom(roomId, now) {
    if (!this.built) return;
    if (roomId !== this.lastRoom) { this.lastRoom = roomId; this.pendRoom = roomId; this.pendT = now; return; }
    if (this.pendRoom == null || now - this.pendT < this.debounce) return;
    const z = this.S.zone_map[this.pendRoom]; if (!z) return; // unknown room: keep current space
    if (this.pendRoom === this.curRoom) return;
    this.curRoom = this.pendRoom;
    this._apply(z.space, z.wet_trim_db || 0, false);
  }
  _apply(space, trim, fromLoad) {
    const t = this.A.ctx.currentTime, T = this.crossfade;
    const sp = this.S[space] && this.S[space].reverb; if (!sp) return;
    if (!this.ir[space]) { // IR not decoded yet (or failed): remember and retry when it lands; keep current
      this.wantSpace = space; this.wantTrim = trim; this.loadIR(space); return;
    }
    this.wantSpace = null;
    const target = this.wetGain(space, trim);
    const tgt = this.slots[this.cur], oth = this.slots[1 - this.cur];
    if (this.curSpace === space) { // same IR, only the room trim changed: ramp the audible slot's wet gain
      if (Math.abs(trim - this.curTrim) < 1e-6 && !fromLoad) return;
      this._cancel(tgt, t); tgt.g.gain.setTargetAtTime(target, t, T / 3);
      this.curTrim = trim; return;
    }
    // new space: if a fade is running, the slot that is fading OUT (oth) is snapped to 0 and reused as the idle slot
    const idle = this.curSpace == null ? tgt : oth;
    const old = this.curSpace == null ? null : tgt;
    this._cancel(idle, t); idle.g.gain.value = 0;
    if (idle.space !== space) { idle.c.normalize = false; idle.c.buffer = this.ir[space]; idle.space = space; }
    idle.d.delayTime.value = (sp.predelay_ms || 0) / 1000;
    const up = new Float32Array(CURVE_N); for (let i = 0; i < CURVE_N; i++) up[i] = target * Math.sin(i / (CURVE_N - 1) * Math.PI / 2);
    if (old) {
      this._cancel(old, t);
      const from = old.g.gain.value;
      const dn = new Float32Array(CURVE_N); for (let i = 0; i < CURVE_N; i++) dn[i] = from * Math.cos(i / (CURVE_N - 1) * Math.PI / 2);
      try { old.g.gain.setValueCurveAtTime(dn, t, T); } catch (e) { old.g.gain.setTargetAtTime(0, t, T / 3); }
    }
    try { idle.g.gain.setValueCurveAtTime(up, t, T); } catch (e) { idle.g.gain.setTargetAtTime(target, t, T / 3); }
    this.cur = this.slots.indexOf(idle);
    this.curSpace = space; this.curTrim = trim; this.fading = true; this.fadeEnd = t + T + 0.02;
    this.log.push({ t: +t.toFixed(2), room: this.curRoom, space, trim, wet: +target.toFixed(5) }); if (this.log.length > 40) this.log.shift();
  }
  _cancel(slot, t) {
    const p = slot.g.gain;
    try { if (p.cancelAndHoldAtTime) p.cancelAndHoldAtTime(t); else { const v = p.value; p.cancelScheduledValues(t); p.setValueAtTime(v, t); } } catch (e) {}
  }
  activeConvolvers() { // slots whose wet gain is (or is scheduled to be) above silence
    if (!this.slots) return 0; let n = 0; for (const s of this.slots) if (s.c.buffer && s.g.gain.value > 1e-4) n++; return n;
  }
  state() {
    return { built: this.built, room: this.curRoom, space: this.curSpace, trim: this.curTrim, sr: this.A.ctx && this.A.ctx.sampleRate,
      convolversCreated: this.convolversCreated, slotBuffers: this.slots ? this.slots.map((s) => s.space) : null,
      slotGains: this.slots ? this.slots.map((s) => +s.g.gain.value.toFixed(5)) : null, normalize: this.slots ? this.slots.map((s) => s.c.normalize) : null,
      irs: { ...this.irState }, log: this.log.slice(-12) };
  }
}
