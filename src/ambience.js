// Drop A ambience layer mixer + Poisson one-shot scheduler (audio/INTEGRATION_README.md Drop A §C/§D).
// Layers: amb_hvac_duct, amb_wind_outside, amb_wind_near_window (sample-locked pair), amb_settle_bed -> ambience bus
// (vacuum-gated with the beds) and -> reverb send at -9 dB. Per-space mix from layers.mix_db, 1.5 s zone ramps,
// Loops 5-7 all layers -6 dB. One-shots: settle_oneshot / drip_distant on equal-power panners, reverb send 0 dB,
// silent while story-busy (VO / tape / recording / Attendant tell / story beat, +6 s) or in [VACUUM].
const dB = (d) => Math.pow(10, d / 20);
const LAYERS = ['hvac', 'wind', 'wind_near_window', 'settle_bed'];
const EAST_STAIR = new Set(['LOB', 'LEG', 'LAND', 'SHAFT', 'JAN', 'CELLA']);
// Virtual stair-window emitter: on the exterior (east) wall of the stair shaft. SHAFT rect x 7.8..9.8, z -39.4..-34.3.
export const STAIR_WINDOW = [9.8, -38.05]; // Drop B2: moved 1.2 m outward so near-window wind is about -3 dB at the centre of LAND (was -18.6 dB)
const WINDOW_RANGE = 7.0;
const DRIP_PUDDLE = [1.15, -16.6];
const SHAFT_C = [8.8, -36.85];

export class AmbienceLayers {
  constructor(game, reverb, busy) {
    this.g = game; this.A = game.audio; this.R = reverb; this.busy = busy;
    this.layers = {}; this.space = null; this.built = false; this.oneshots = []; this.sched = {}; this.fired = []; this.skipped = [];
    this.unloadAt = {}; this.loadState = {}; this.lastAmbOneShot = -1e9; this.distantH = null;
  }
  get L() { return (this.A.M && this.A.M.layers) || {}; }
  get S() { return (this.A.M && this.A.M.spaces) || {}; }
  build() {
    const A = this.A, c = A.ctx; if (this.built || !c || !A.bus || !A.bus.ambience) return this.built;
    try {
      for (const name of LAYERS) {
        const g = c.createGain(); g.gain.value = 0; g.connect(A.bus.layers || A.bus.ambience);
        if (this.R && this.R.layerSend) g.connect(this.R.layerSend);
        this.layers[name] = { g, src: null, cue: (this.L.cues || {})[name], targetDb: null, curDb: null };
      }
      // one-shots: own input -> ambience bus (vacuum gate) and -> reverb at 0 dB
      this.osIn = c.createGain(); this.osIn.connect(A.bus.distant || A.bus.ambience); if (this.R && this.R.oneshotIn) this.osIn.connect(this.R.oneshotIn);
      this.built = true;
      this.sched.settle = { next: this.g.runT + 6 + Math.random() * 10 };
      this.sched.drips = { next: this.g.runT + 8 + Math.random() * 12 };
    } catch (e) { console.warn('ambience build', e && e.message); }
    return this.built;
  }
  _loopPoints(cue, buf) {
    const c = this.A.cue(cue) || {}; let ls = c.loop_start_sec ?? 0, le = c.loop_end_sec ?? buf.duration;
    if (c.duration_sec && buf.duration > c.duration_sec + 0.02) { const p = this.A.M.m4a_priming_sec || 0; ls += p; le += p; }
    return [ls, le];
  }
  // start a looping layer; `lockTo` = another layer whose loop position we match (sample lock)
  _startLayer(name, lockTo) {
    const Ly = this.layers[name], A = this.A, c = A.ctx; if (!Ly || Ly.src || !Ly.cue) return;
    const buf = A.buffers.get(A.cueId(Ly.cue));
    if (!buf) {
      if (this.loadState[name] !== 'loading') { this.loadState[name] = 'loading'; A.buffer(Ly.cue).then((b) => { this.loadState[name] = b ? 'ok' : 'failed'; }); }
      return;
    }
    const [ls, le] = this._loopPoints(Ly.cue, buf); const len = Math.max(0.1, le - ls);
    const src = c.createBufferSource(); src.buffer = buf; src.loop = true; src.loopStart = ls; src.loopEnd = le;
    let when = c.currentTime + 0.03, off = ls;
    const ref = lockTo && this.layers[lockTo];
    if (ref && ref.src) { // same `when`, offset advanced by the time elapsed since the reference started
      const elapsed = when - ref.startedAt; off = ls + ((elapsed % len) + len) % len;
    }
    try { src.start(when, off); } catch (e) { return; }
    src.connect(Ly.g); Ly.src = src; Ly.startedAt = when - (off - ls); Ly.len = len;
    Ly.lockRef = ref && ref.src ? ref.src : null; Ly.startedUnlocked = !Ly.lockRef;
  }
  _stopLayer(name) { const Ly = this.layers[name]; if (Ly && Ly.src) { try { Ly.src.stop(); } catch (e) {} try { Ly.src.disconnect(); } catch (e) {} Ly.src = null; Ly.lockRef = null; } }
  _setLayerDb(name, db, tc) {
    const Ly = this.layers[name]; if (!Ly) return;
    if (Ly.curDb === db) return; Ly.curDb = db;
    const v = db == null ? 0 : dB(db); const t = this.A.ctx.currentTime;
    try { Ly.g.gain.cancelScheduledValues(t); Ly.g.gain.setTargetAtTime(v, t, tc); } catch (e) {}
  }
  roomId() {
    const pl = this.g.player; let r = null;
    try { r = this.g.grid.roomAt(pl.pos.x, pl.pos.y); } catch (e) {}
    return r || this.g.room || null;
  }
  spaceFor(room) { const z = room && this.S.zone_map && this.S.zone_map[room]; return z ? z.space : null; }
  update(dt) {
    if (!this.build()) return;
    const g = this.g, A = this.A, c = A.ctx, now = g.runT;
    const room = this.roomId(); const sp = this.spaceFor(room) || this.space || 'hall';
    const fade = ((this.L.fades && this.L.fades.zone_change_ms) || 1500) / 1000 / 3;
    const mix = (this.L.mix_db && this.L.mix_db[sp]) || {};
    const trim = g.loop >= 5 && g.loop <= 7 ? (this.L.loop5_7_trim_db ?? -6) : 0;
    // wind near the stair window: equal-power crossfade outside -> near-window over the last 4 m
    const pl = g.player; const dist = Math.hypot(pl.pos.x - STAIR_WINDOW[0], pl.pos.y - STAIR_WINDOW[1]);
    const prox = Math.max(0, Math.min(1, 1 - dist / WINDOW_RANGE));
    const windDb = mix.wind == null ? null : mix.wind + trim;
    const nearDb = (mix.wind_near_window ?? (this.L.wind_near_window && this.L.wind_near_window.recommended_gain_db) ?? -9) + trim;
    const outAmp = windDb == null ? 0 : dB(windDb) * Math.cos(prox * Math.PI / 2);
    const nearAmp = dB(nearDb) * Math.sin(prox * Math.PI / 2);
    const want = {
      hvac: mix.hvac == null ? null : mix.hvac + trim,
      settle_bed: mix.settle_bed == null ? null : mix.settle_bed + trim,
    };
    for (const name of ['hvac', 'settle_bed']) this._applyLayer(name, want[name], fade, now);
    // wind pair (linear amplitude targets -> convert back to dB for the shared setter)
    this._applyLayerAmp('wind', outAmp, fade, now);
    this._applyLayerAmp('wind_near_window', nearAmp, fade, now, 'wind');
    // sample-lock maintenance: if near-window started before outside (late load), restart it locked once outside runs
    const W = this.layers.wind, N = this.layers.wind_near_window;
    // near-window started on its own before outside was decoded: restart it once, locked to outside (it is ~silent at that moment)
    if (N.src && W.src && N.startedUnlocked && N.lockRef !== W.src) { this._stopLayer('wind_near_window'); this._startLayer('wind_near_window', 'wind'); }
    if (sp !== this.space) { this.space = sp; }
    this.windowDist = dist; this.windowProx = prox;
    this._scheduler(dt, sp, now);
    this._memory(now, room, dist);
  }
  _applyLayer(name, db, tc, now) {
    const Ly = this.layers[name];
    if (db != null) { this._startLayer(name); this.unloadAt[name] = null; }
    this._setLayerDb(name, db, tc);
  }
  _applyLayerAmp(name, amp, tc, now, lockTo) {
    const Ly = this.layers[name]; const silent = !(amp > 1e-4);
    if (!silent) { this._startLayer(name, lockTo); this.unloadAt[name] = null; }
    const key = silent ? null : +(20 * Math.log10(amp)).toFixed(2);
    this._setLayerDb(name, key, tc);
  }
  _memory(now, room, dist) {
    // near-window: load only around the east stair (LOB / LEG / LAND ...); unload 10 s after its gain reaches null
    const N = this.layers.wind_near_window;
    if (N && N.cue && (EAST_STAIR.has(room) || dist <= 8) && !N.src && this.loadState.wind_near_window !== 'loading' && this.loadState.wind_near_window !== 'failed') {
      const id = this.A.cueId(N.cue); if (!this.A.buffers.has(id)) { this.loadState.wind_near_window = 'loading'; this.A.buffer(id).then((b) => { this.loadState.wind_near_window = b ? 'ok' : 'failed'; }); }
    }
    for (const name of LAYERS) {
      const Ly = this.layers[name]; const id = Ly.cue && this.A.cueId(Ly.cue); if (!id) continue;
      const silent = Ly.curDb == null;
      if (name === 'wind_near_window' && !EAST_STAIR.has(room) && dist > 8) {
        if (silent) { if (this.unloadAt[name] == null) this.unloadAt[name] = now; else if (now - this.unloadAt[name] > 10 && this.A.buffers.has(id)) { this._stopLayer(name); this.A.buffers.delete(id); this.loadState[name] = null; } }
        continue;
      }
      if (silent) { if (this.unloadAt[name] == null) this.unloadAt[name] = now; else if (now - this.unloadAt[name] > 10 && Ly.src) this._stopLayer(name); }
    }
  }
  // ---------------- Poisson one-shot scheduler
  _scheduler(dt, sp, now) {
    const OS = this.L.oneshots || {};
    for (const kind of ['settle', 'drips', 'distant']) { // 'distant' = Drop B1 (README §G)
      const S = this.sched[kind]; if (!S) { if (kind === 'distant' && this.DS) this.sched[kind] = { next: now + 10 + Math.random() * 14 }; continue; }
      if (now < S.next) continue;
      const dist = kind === 'distant';
      const DS = this.DS && this.DS.scheduler || {};
      const o = dist ? (this.DS.per_space && this.DS.per_space[sp]) : (this.S[sp] && this.S[sp].oneshots && this.S[sp].oneshots[kind]);
      const cfg = OS[kind] || {};
      if (!o || !(o.per_min > 0)) { S.next = now + 5; continue; }
      const rate = o.per_min * (dist ? this._loopScale(this.DS.loop_scaling, this.g.loop) : (kind === 'drips' && this.g.loop >= 4 ? 1.5 : 1));
      const u = Math.min(0.999999, Math.random());
      const minGap = dist ? (DS.global_min_gap_sec ?? 14) : (cfg.min_gap_sec ?? 5);
      const gap = Math.max(minGap, -Math.log(1 - u) * 60 / rate);
      const busyNow = this.busy ? this.busy.isBusy(dist ? (DS.story_busy_window_sec ?? 6) : 6) : false;
      const gapAll = dist && now - this.lastAmbOneShot < (DS.global_min_gap_sec ?? 14); // shared across kinds
      const concurrent = dist && this._distantAlive();
      if (busyNow || gapAll || concurrent) {
        const why = this.busy ? this.busy.reasons.slice() : []; if (gapAll) why.push('global_gap'); if (concurrent) why.push('distant_playing');
        this.skipped.push({ t: +now.toFixed(2), kind, why, sinceBusy: this.busy ? +this.busy.sinceBusy().toFixed(2) : null }); if (this.skipped.length > 40) this.skipped.shift();
      } else if (dist) this._fireDistant(o, now);
      else this._fire(kind, o, cfg, now);
      S.next = now + gap;
    }
  }
  get DS() { return (this.A.M && this.A.M.distant) || null; }
  _loopScale(tbl, loop) {
    if (!tbl) return 1;
    for (const [k, v] of Object.entries(tbl)) { const m = String(k).match(/^(\d+)\s*-\s*(\d+)$/); if (m && loop >= +m[1] && loop <= +m[2]) return v; if (String(k) === String(loop)) return v; }
    return 1;
  }
  _distantAlive() {
    const h = this.distantH; if (!h || h.ended || h.stopped) return false;
    const A = this.A;
    if (!h.src && !A.buffers.has(h.id) && !A.loading.has(h.id)) return false; // failed to load: never started
    const cue = A.cue(h.id); const dur = ((cue && cue.duration_sec) || 6) + 1.0;
    return performance.now() / 1000 - (this.distantWall || 0) < dur; // wall clock: the audio clock keeps running while frames are simulated
  }
  _fireDistant(P, now) {
    const A = this.A; const W = P.weights || {}; const types = Object.keys(W).filter((t) => W[t] > 0);
    if (!types.length) return;
    let tot = types.reduce((a, t) => a + W[t], 0), r = Math.random() * tot, type = types[types.length - 1];
    for (const t of types) { r -= W[t]; if (r <= 0) { type = t; break; } }
    const dist = Math.random() < (P.far_probability ?? 0.5) ? 'far' : 'near';
    const pool = `distant_${type}_${dist}`;
    const id = A.pools[pool] ? A.fromPool(pool) : null; if (!id || !A.cue(id)) return;
    const pl = this.g.player, px = pl.pos.x, pz = pl.pos.y;
    const [d0, d1] = (P.dist_m && P.dist_m[dist]) || [8, 20]; const d = d0 + Math.random() * (d1 - d0);
    let a = Math.random() * 2 * Math.PI;
    if (type === 'elevator_groan') { // toward the stair shaft (SHAFT centre 8.8, -36.85)
      const base = Math.atan2(SHAFT_C[1] - pz, SHAFT_C[0] - px); a = base + (Math.random() - 0.5) * (Math.PI / 3);
    }
    const x = px + Math.cos(a) * d, z = pz + Math.sin(a) * d;
    const y = type === 'steps_upstairs' ? 4.2 : 1.2; // floor above
    const [g0, g1] = (P.gain_db && P.gain_db[dist]) || [-18, -12]; const gain = g0 + Math.random() * (g1 - g0);
    const occluded = Math.random() < 0.75;
    const h = A.play(id, { pos: [x, y, z], hrtf: false, occluded, gain, bus: 'distant' });
    const fix = () => { if (h && h.p && !h.__qhNoRoll) { h.p.rolloffFactor = 0; h.__qhNoRoll = true; } if (h && h.g && this.R && this.R.oneshotIn && !h.__qhOs) { try { h.g.connect(this.R.oneshotIn); h.__qhOs = true; } catch (e) {} } };
    fix(); if (h && (!h.__qhNoRoll || !h.__qhOs)) { const p = A.buffer(id); p && p.then(fix); }
    this.distantH = h; this.distantWall = performance.now() / 1000; this.lastAmbOneShot = now;
    this.fired.push({ t: +now.toFixed(2), kind: 'distant', type, dist, id, gain: +gain.toFixed(1), pos: [+x.toFixed(1), y, +z.toFixed(1)] }); if (this.fired.length > 40) this.fired.shift();
  }
  _fire(kind, o, cfg, now) {
    const A = this.A, c = A.ctx; const pool = cfg.pool || (kind === 'drips' ? 'drip_distant' : 'settle_oneshot');
    const id = A.fromPool(pool); const cue = A.cue(id); if (!cue) return;
    const pl = this.g.player; const px = pl.pos.x, pz = pl.pos.y;
    let x, z;
    if (kind === 'drips' && Math.hypot(px - DRIP_PUDDLE[0], pz - DRIP_PUDDLE[1]) < 14) { x = DRIP_PUDDLE[0]; z = DRIP_PUDDLE[1]; }
    else { const d = o.dist_m[0] + Math.random() * (o.dist_m[1] - o.dist_m[0]), a = Math.random() * 2 * Math.PI; x = px + Math.cos(a) * d; z = pz + Math.sin(a) * d; }
    const gain = o.gain_db + (Math.random() * 6 - 3);
    const rate = kind === 'drips' ? 0.94 + Math.random() * 0.12 : 1;
    const occluded = Math.random() < 0.6;
    const h = A.play(id, { pos: [x, 1.2, z], hrtf: false, occluded, gain, rate, bus: 'distant' });
    // README D gives only gain_db (+-3 dB), no distance law: keep the equal-power pan but switch off the inverse rolloff
    const noRoll = () => { if (h && h.p && !h.__qhNoRoll) { h.p.rolloffFactor = 0; h.__qhNoRoll = true; } };
    noRoll(); if (h && !h.__qhNoRoll) { const p = A.buffer(id); p && p.then(noRoll); }
    if (h && this.R && this.R.oneshotIn) { // ambience bus send is -9 for layers; one-shots get their own 0 dB send
      const hook = () => { if (h.g && !h.__qhOs) { try { h.g.connect(this.R.oneshotIn); h.__qhOs = true; } catch (e) {} } };
      hook(); if (!h.__qhOs) { const p = A.buffer(id); p && p.then(hook); }
    }
    this.lastAmbOneShot = now;
    this.fired.push({ t: +now.toFixed(2), kind, id, gain: +gain.toFixed(1), pos: [+x.toFixed(1), +z.toFixed(1)] }); if (this.fired.length > 40) this.fired.shift();
  }
  state() {
    const out = { space: this.space, windowDist: this.windowDist != null ? +this.windowDist.toFixed(2) : null, windowProx: this.windowProx != null ? +this.windowProx.toFixed(2) : null, layers: {} };
    for (const n of LAYERS) { const Ly = this.layers[n]; out.layers[n] = { db: Ly.curDb, running: !!Ly.src, load: this.loadState[n] || (Ly.cue && this.A.buffers.has(this.A.cueId(Ly.cue)) ? 'ok' : null) }; }
    const W = this.layers.wind, N = this.layers.wind_near_window;
    if (W && N && W.src && N.src) out.windLockOffsetSec = +(W.startedAt - N.startedAt).toFixed(4);
    out.fired = this.fired.slice(-10); out.skipped = this.skipped.slice(-10);
    return out;
  }
}
