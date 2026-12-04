// escalation v2 (story/escalation_plan_v2.md §4.2-4.4): the environmental beats that carry Loops 2-4 now that no nurse or
// figure exists before Loop 5. Everything here is data-light and one-shot per loop; nothing is hostile and nothing chases.
//  L2: E2-2 reel turning in the dark NS (+ idle hiss), E2-4 echo of your own step from the deep end, E2-6 PA chime, E2-7 one
//      synchronous fixture drop with a tinnitus glide.  (E2-1 door swap = config, E2-2 prints = decals, E2-4 chair = world.)
//  L3: E3-1 the dark walks ahead of you, E3-2 PA line cut off, E3-3 knocks from the sealed rooms, E3-4 LA door closes behind
//      you, E3-5 gurney squeal, E3-6 empty swinging hook (+ L3-05), E3-10 louder echo (+ one after you stop).
//  L4: E4-2 booth silence (no figure), E4-4 PA whole at 0.85, E4-5 knocks earlier, the key ring left on the board.
import * as THREE from 'three';
const FIXZ = [-6.2, -14.5, -23.0, -31.0];
const SEALED = { P6: [1.45, 1.2, -29.6], P7: [-1.45, 1.2, -28.4], P8: [-1.45, 1.2, -31.6] };
const NSDOOR = [-1.5, -8.6], BOARD = [-5.13, 1.42, -8.6];
export class Beats {
  constructor(g) { this.g = g; this.s = {}; this._v = new THREE.Vector3(); }
  enterLoop(n) {
    const g = this.g; if (this.s.hiss) this.s.hiss.stop(0.2);
    this.s = { n, dropAt: 40 + Math.random() * 30, steps: 0, next: n === 2 ? 28 + Math.floor(Math.random() * 5) : 8 + Math.floor(Math.random() * 5), knocked: {}, stopEchoT: -99, deep: false };
    const O = g.lighting.overrides; O.fixMul = [1, 1, 1, 1]; O.dropUntil = -1; O.fixForce = [null, null, null, null];
    g.world.setReelSpin(n === 2); g.vacUntil = 0;
    this.s.ringPending = n === 4 && !!g.save.f.f_L4_nurse_seen;
  }
  // footstep hook (player._step): E2-4 / E3-10 echo rules
  onStep(id) {
    const g = this.g, S = this.s, z = g.player.pos.y; if (!g.entered || S.n < 2 || S.n > 3) return;
    S.lastStepT = g.runT; S.lastStepId = id; S.walking = true;
    if (S.n === 2 && z < -17) return; // first half of the spine only
    if (++S.steps < S.next) return; S.steps = 0;
    if (S.n === 2) { S.next = 28 + Math.floor(Math.random() * 5); if (Math.random() < 0.25) return; g.audio.forceEcho(id, [0.3, 1.4, -30.5]); } // not every time
    else { S.next = 8 + Math.floor(Math.random() * 5); g.audio.forceEcho(id, this._behind()); }
  }
  _behind() { const pl = this.g.player, f = pl.forward(); const z = Math.min(1.0, pl.pos.y - f.y * 7); return [Math.max(-1.0, Math.min(1.0, pl.pos.x - f.x * 2)), 1.4, z]; }
  _inView(p) { const g = this.g, c = g.camera.position; return g._frustum.containsPoint(this._v.set(p[0], p[1], p[2])) && g.grid.los(c.x, c.y, c.z, p[0], p[1], p[2], 'shape'); }
  _knock(id, gain = -4) { const S = this.s; if (S.knocked[id]) return; S.knocked[id] = true; this.g.audio.play(this.g.audio.fromPool('knock_wall'), { pos: SEALED[id], gain }); }
  _pa(rate, cut) {
    const g = this.g, pl = g.player; const pos = [0, 2.7, Math.max(-33, pl.pos.y - 3)];
    const h = g.audio.play('pa_quiet_hours_01', { pos, gain: -3, rate, bus: 'sfx_3d' }); const c = g.audio.cue('pa_quiet_hours_01');
    if (h && cut && c) { const at = (c.speech_start_sec + (c.speech_end_sec - c.speech_start_sec) * 0.80) / rate; g.after(at, () => { h.stop(0.015); g.audio.play('splice_click', { pos, gain: -6 }); }); }
  }
  update(dt) {
    const g = this.g, S = this.s, n = S.n, pl = g.player, z = pl.pos.y, x = pl.pos.x, W = g.world, room = g.room, A = g.audio;
    if (!S.n || g.mode !== 'play') return;
    if (z < -20) S.deep = true;
    if (n === 2) {
      // E2-2 the reel turns in the dark until you go in (or open the door past 40°)
      if (!S.reelDone) {
        const D = W.doors.NS; if (room === 'NS' || (D && D.angle > 40)) { S.reelDone = true; W.setReelSpin(false); if (S.hiss) { S.hiss.stop(0.25); S.hiss = null; } }
        else if (g.entered && A.ctx) { const d = Math.hypot(x - NSDOOR[0], z - NSDOOR[1]); if (!S.hiss) S.hiss = A.play('tape_hiss_idle', { pos: [-2.05, 0.95, -9.3], loop: true, gain: -60 }); if (S.hiss) S.hiss.setGain(d < 5 ? -14 - d * 2.4 : -60, 0.25); }
      }
      if (!S.chime && g.entered && z < -14) { S.chime = true; A.play('pa_chime_2note', { pos: [0, 2.7, z - 3], gain: -4 }); } // E2-6
      if (!S.dropped && g.entered && g.corrT >= S.dropAt) { S.dropped = true; g.lighting.overrides.dropUntil = g.lighting.t + 0.15; A.glide(1.0, -500); } // E2-7
    }
    if (n === 3) {
      // E3-1 whichever fixture is 8-14 m ahead drops to 0 and relights behind you
      const M = g.lighting.overrides.fixMul; for (let k = 0; k < 4; k++) { const ahead = z - FIXZ[k]; const tgt = g.entered && ahead >= 8 && ahead <= 14 ? 0 : 1; M[k] += Math.sign(tgt - M[k]) * Math.min(Math.abs(tgt - M[k]), dt * (tgt < M[k] ? 5 : 2.5)); }
      if (!S.pa && g.entered && z < -8.5) { S.pa = true; this._pa(1.0, true); } // E3-2 (the cue carries its own chime)
      // E3-3 knocks: P6 first, then P8, each at 6 m and never while the door face is in view
      for (const id of ['P6', 'P8']) { if (S.knocked[id]) continue; if (id === 'P8' && !S.knocked.P6) break; const p = SEALED[id]; if (Math.hypot(x - p[0], z - p[2]) <= 6 && !this._inView(p)) this._knock(id); break; }
      // E3-4 the LA door closes behind you, once, only when the doorway is not in view
      if (!S.laShut) { if (room === 'LIN') S.inLA = (S.inLA || 0) + dt; const D = W.doors.LIN; if (S.inLA > 0.6 && D && D.angle > 30 && !this._inView([1.5, 1.1, -4.4]) && !this._inView([1.5, 1.9, -4.4])) { S.laShut = true; W.setDoor('LIN', 0); g.after(1.4, () => A.play('door_latch', { pos: [1.5, 1.1, -4.4], gain: -3 })); } }
      if (!S.squeal && g.entered && z < -6) { S.squeal = true; A.play('door_creak_2', { pos: [-0.45, 0.35, -10.0], gain: -9, rate: 0.55 }); } // E3-5
      // E3-6 the empty OBS hook is still swinging the first time you see the board
      if (!S.hook && Math.hypot(x - BOARD[0], z - BOARD[2]) < 7 && this._inView(BOARD)) { S.hook = true; W.swingHook(0.38); }
      if (S.hook && !S.hookLine && room === 'NS' && Math.hypot(x - BOARD[0], z - BOARD[2]) < 3.2) { if (g.bark('f_L3_05', 'L3-05', 1)) S.hookLine = true; }
      // E3-10 one extra step 2 s after you stop
      if (S.walking && g.runT - (S.lastStepT || 0) > 0.5) { S.walking = false; if (g.runT - S.stopEchoT > 30 && S.lastStepId && g.entered) { S.stopEchoT = g.runT; A.forceEcho(S.lastStepId, this._behind()); } }
    }
    if (n === 4) {
      if (!S.pa && g.entered && z < -8.5) { S.pa = true; this._pa(0.85, false); } // E4-4 slower, whole sentence
      if (!S.k4 && g.entered && z < -6) { S.k4 = true; this._knock('P7', -7); g.after(3.0, () => this._knock('P6', -6)); } // E4-5 earlier, two doors, 3 s apart
      if (S.k4 && !S.knocked.P8 && Math.hypot(x - SEALED.P8[0], z - SEALED.P8[2]) <= 6 && !this._inView(SEALED.P8)) this._knock('P8');
      // E4-2 the booth goes silent the first time you step in, with nothing in the room
      if (!S.booth && room === 'AUD') { S.booth = true; g.vacUntil = g.runT + 3.5; g.after(1.0, () => g.say('L4-02', { pri: 2 })); }
      if (!S.boothC && room === 'AUDC') { S.boothC = true; g.say('L4-03', { pri: 1 }); }
      // the key ring: left on the board once she is gone; one jingle the first time you come within 6 m of the NS door
      const inv = g.save.inv.itm_key_ring_obs;
      if (!inv && !g.ringOnBoard) {
        const dNS = Math.hypot(x - NSDOOR[0], z - NSDOOR[1]);
        const failSafe = (g.entered && g.corrT > 120) || (room === 'NS' && S.deep);
        if ((S.ringPending && dNS < 6) || failSafe) { g.setBoardRing(true); if (dNS < 12) A.play(A.fromPool('keyring_jingle'), { pos: BOARD, gain: -4 }); }
      }
    }
  }
  ghostGone() { this.s.ringPending = true; }
}
