// Drop A per-surface footsteps (audio/INTEGRATION_README.md Drop A §B).
// surf = wet patch at (x, z, loop) || surfaces._zone_surface[room] || "lino"; pool = surfaces[surf][gait].
// Accepted tags: wetlino TR9, JAN + _wet_patches; concrete LAND, UT; metal LK1, LK2, SHAFT (+ walkable treads: none, the
// SHAFT stair is visual only); mat LIN, AUDC; lino elsewhere.
// Random-mix layers (surfaces._layers): cloth_rustle / gear_jingle, listener-locked, dry like the steps.
const dB = (d) => Math.pow(10, d / 20);
const SURFACES = ['wetlino', 'concrete', 'metal', 'mat'];

function loopIn(spec, loop) {
  if (spec == null || /^all/.test(String(spec))) return true;
  const m = String(spec).match(/^(\d+)\s*-\s*(\d+)/); if (m) return loop >= +m[1] && loop <= +m[2];
  return String(spec).split(/[,\s]+/).map(Number).includes(loop);
}

export class FootSurface {
  constructor(game) {
    this.g = game; this.A = game.audio; this.lastGear = -1e9; this.stepLog = []; this.layerLog = [];
    this.want = new Set(); this.silentSince = {}; this.loadedCues = {}; this.tries = {}; // id -> AudioBuffer owned by Drop A (per-area)
  }
  get S() { return (this.A.M && this.A.M.surfaces) || {}; }
  roomAt(x, z) {
    const gr = this.g.grid; let r = null;
    try { r = gr.roomAt ? gr.roomAt(x, z) : null; } catch (e) {}
    if (!r) { try { r = gr.roomRectAt(x, z); } catch (e) {} }
    return r;
  }
  patchAt(x, z, loop) {
    const P = this.S._wet_patches && this.S._wet_patches.patches; if (!P) return null;
    for (const p of P) { const dx = x - p[0], dz = z - p[1]; if (dx * dx + dz * dz <= p[2] * p[2] && loopIn(p[3], loop)) return 'wetlino'; }
    return null;
  }
  surfaceAt(x, z, loop = this.g.loop) {
    const p = this.patchAt(x, z, loop); if (p) return p;
    const room = this.roomAt(x, z);
    return (room && this.S._zone_surface && this.S._zone_surface[room]) || this.S._default || 'lino';
  }
  poolFor(surf, gait) {
    const s = this.S[surf]; const pool = s && s[gait];
    if (pool && this.A.pools[pool]) {
      // if the surface's cues failed to load, fall back to the approved lino pool
      const cues = this.A.pools[pool].cues || [];
      if (surf !== 'lino' && cues.length) {
        const id = (c) => this.A.cueId(c);
        const failed = (c) => !!((this.failed && this.failed.has(c)) || (this.tries[c] || 0) >= 2);
        const loaded = cues.filter((c) => this.A.buffers.has(id(c)));
        if (!loaded.length && cues.every(failed)) return 'footstep_' + gait; // every variant failed to load -> approved lino set
        if (loaded.length && loaded.length < cues.length && cues.some(failed)) { // some variants failed: use a decoded one
          const lastK = '_last_' + pool; let k = Math.floor(Math.random() * loaded.length);
          if (loaded.length > 1 && loaded[k] === this[lastK]) k = (k + 1) % loaded.length;
          this[lastK] = loaded[k]; return loaded[k];
        }
      }
      return pool;
    }
    return 'footstep_' + gait;
  }
  // called from player._step: returns { pool, surface, bus }
  resolve(gait) {
    const pl = this.g.player; const surf = this.surfaceAt(pl.pos.x, pl.pos.y, this.g.loop);
    const pool = this.poolFor(surf, gait);
    this.stepLog.push({ t: +this.g.runT.toFixed(2), surface: surf, gait, pool, room: this.roomAt(pl.pos.x, pl.pos.y) }); if (this.stepLog.length > 30) this.stepLog.shift();
    return { pool, surface: surf, bus: this.A.bus && this.A.bus.footsteps ? 'footsteps' : 'sfx_3d' };
  }
  onStep(gait, stepGainDb) {
    const L = this.S._layers; if (!L || !this.A.ctx) return;
    const bus = this.A.bus && this.A.bus.footsteps ? 'footsteps' : 'sfx_3d';
    const now = this.A.ctx.currentTime;
    const fire = (name, cfg, gapOk) => {
      const pr = cfg.probability && cfg.probability[gait]; if (!(pr > 0) || Math.random() >= pr || !gapOk) return false;
      const id = this.A.fromPool(cfg.pool || name); if (!this.A.cue(id)) return false;
      const gdb = cfg.gain_db[0] + Math.random() * (cfg.gain_db[1] - cfg.gain_db[0]);
      const off = (cfg.offset_ms[0] + Math.random() * (cfg.offset_ms[1] - cfg.offset_ms[0])) / 1000;
      const when = Math.max(now, now + off);
      this.A.play(id, { gain: gdb, when, bus, own: true }); // Tessa's own foley: splice-echo source
      this.layerLog.push({ t: +this.g.runT.toFixed(2), layer: name, id, gain: +gdb.toFixed(1) }); if (this.layerLog.length > 30) this.layerLog.shift();
      return true;
    };
    if (L.cloth_rustle) fire('cloth_rustle', L.cloth_rustle, true);
    if (L.gear_jingle) { const gap = L.gear_jingle.min_gap_sec ?? 4; if (fire('gear_jingle', L.gear_jingle, this.g.runT - this.lastGear >= gap)) this.lastGear = this.g.runT; }
  }
  // ---------------- per-area loading: lino is preloaded by main.js; keep the surfaces of the current + nearby rooms resident
  nearbySurfaces() {
    const pl = this.g.player, rooms = (this.g.layout && this.g.layout.rooms) || [], out = new Set(['lino']);
    const px = pl.pos.x, pz = pl.pos.y;
    for (const r of rooms) {
      const q = r.rect; const dx = Math.max(q[0] - px, 0, px - q[2]), dz = Math.max(q[1] - pz, 0, pz - q[3]);
      if (Math.hypot(dx, dz) <= 7) { const s = this.S._zone_surface && this.S._zone_surface[r.id]; if (s) out.add(s); }
    }
    if (this.patchAt(px, pz, this.g.loop) || this._nearPatch(px, pz)) out.add('wetlino');
    return out;
  }
  _nearPatch(px, pz) {
    const P = this.S._wet_patches && this.S._wet_patches.patches; if (!P) return false;
    return P.some((p) => Math.hypot(px - p[0], pz - p[1]) <= p[2] + 7 && loopIn(p[3], this.g.loop));
  }
  cuesForSurface(s) {
    const out = []; const S = this.S[s]; if (!S) return out;
    for (const gait of ['creep', 'walk', 'hurry']) { const P = this.A.pools[S[gait]]; if (P) out.push(...P.cues); }
    return out;
  }
  manage(now) {
    if (!this.A.ctx) return;
    const want = this.nearbySurfaces();
    for (const s of SURFACES) {
      const cues = this.cuesForSurface(s);
      if (want.has(s)) {
        this.silentSince[s] = null;
        for (const c of cues) if (!this.A.buffers.has(c) && !this.A.loading.has(this.A.cueId(c)) && (this.tries[c] || 0) < 2) {
          this.tries[c] = (this.tries[c] || 0) + 1;
          this.A.buffer(c).then((b) => { if (!b) (this.failed = this.failed || new Set()).add(c); });
        }
      }
      else {
        const resident = cues.some((c) => this.A.buffers.has(c)); if (!resident) continue;
        if (this.silentSince[s] == null) this.silentSince[s] = now;
        else if (now - this.silentSince[s] > 10) for (const c of cues) this.A.buffers.delete(c);
      }
    }
    // foley layers: small (0.6 MB), load once
    if (!this._layersLoaded) { this._layersLoaded = true; for (const p of ['cloth_rustle', 'gear_jingle']) { const P = this.A.pools[p]; if (P) this.A.preload(P.cues); } }
    this.want = want;
  }
}
