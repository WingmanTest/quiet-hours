// Figure placements (systems §4.1–4.4, §2.8): armed -> active -> consumed, "gone on next look", Figure<->Attendant
// mutex (+ Q1 / Q1b / Q1c fixes), reflections as virtual bodies behind dark glass, sighting log (camera bookmarks).
import * as THREE from 'three';
import { FIG, ATN } from './config.js';
const D2R = Math.PI / 180;
const POSE = { 'Deep End': ['stand_still', 0], 'Doorframe Peek': ['doorframe_peek', 0], 'Behind Glass': ['stand_still', 0], 'Reflection Only': ['stand_still', 0], 'Back Turned': ['stand_still', 0], 'Crouched Corner': ['crouched', 0], 'Doorway Behind': ['stand_still', 0] };
// facing (rotation.y; 0 = faces south/+Z, PI = north, PI/2 = east, -PI/2 = west)
const YAW = {
  fig_bg_corrB_1_1: 0, fig_bg_corrB_1_2: -Math.PI / 2, fig_bg_corrB_1_3: -Math.PI / 2, fig_bg_corrB_1_4: Math.PI / 2, fig_bg_corrB_1_5: 0, fig_bg_corrB_1_6: -Math.PI / 2,
  fig_bg_corrB_2_1: Math.PI, fig_bg_corrB_2_2: Math.PI / 2, fig_bg_corrB_2_3: Math.PI / 2, fig_bg_corrB_3_1: Math.PI / 2, fig_bg_corrB_3_2: Math.PI / 2, fig_bg_corrB_3_3: 0,
  fig_bg_corrB_4_1: -Math.PI / 2, fig_bg_corrB_4_2: -Math.PI / 2, fig_bg_corrB_4_3: 0, fig_bg_corrB_5_1: -Math.PI / 2, fig_bg_corrB_5_2: -Math.PI / 2, fig_bg_corrB_5_3: 0,
  fig_bg_corrB_7_1: Math.PI / 2,
};
const PANES = { W_BTH: { x: 3.05, z0: -12.8, z1: -12.2, y0: 1.2, y1: 1.75 }, W9: { x: -2.1, z0: -20.8, z1: -19.4, y0: 0.95, y1: 2.05 } };
export class Figures {
  constructor(g) {
    this.g = g; this.list = []; this.byId = {}; this.pool = []; this.root = new THREE.Group(); this.root.name = 'figures'; g.scene.add(this.root);
    const L = g.layout.figure_placements.map((p) => ({ ...p, pos: p.pos.slice() }));
    // §6 Q1b: move the AB booth reflection mark south so the reflection is visible from the AB deck (virtual (4.05,-13.64) through W_BTH)
    const q1b = L.find((p) => p.id === 'fig_bg_corrB_2_2'); if (q1b) q1b.pos = [2.05, 0, -13.64];
    // §6 Q1d: derived Loop-6 replays of the Loop-1 marks
    for (const [d, s] of Object.entries(FIG.derived)) { const src = L.find((p) => p.id === s); if (src && !L.find((p) => p.id === d)) L.push({ id: d, loop: +d.split('_')[3] || 6, pos: src.pos.slice(), type: src.type, marker: null, derivedFrom: s }); } // escalation v2: loop comes from the id (5_x / 6_x / 7_x)
    for (const p of L) {
      const src = p.derivedFrom || (p.id === 'fig_bg_corrB_6_5' ? 'fig_bg_corrB_1_5' : p.id);
      const mirror = /Reflection/.test(p.type) ? (p.id.endsWith('7_1') ? 'W9' : 'W_BTH') : null;
      const f = { id: p.id, src, loop: p.loop, real: new THREE.Vector3(p.pos[0], p.pos[1], p.pos[2]), type: p.type, mirror, state: 'armed', mesh: null, yaw: YAW[src] ?? 0,
        pose: p.id === 'fig_bg_corrB_7_1' ? 'room9_reflection' : POSE[p.type.split(' (')[0]]?.[0] || 'stand_still', centreT: 0, wasIn: false, visFrames: 0, logged: false, rec: null, activeT: 0, inViewT: 0, beamT: 0, pendingGone: false, retry: 0, maxCent: 0, startDist: 0 };
      f.crouched = f.pose === 'crouched'; f.peek = f.pose === 'doorframe_peek';
      f.show = mirror ? new THREE.Vector3(2 * PANES[mirror].x - f.real.x, f.real.y, f.real.z) : f.real.clone(); // Q1c: virtual x = 2*pane - real (7_1 -> -3.30)
      if (mirror) f.yaw = f.yaw + Math.PI; // a reflection faces back at the glass
      this.list.push(f); this.byId[f.id] = f;
    }
    this.sightings = []; this._fr = new THREE.Frustum(); this._m = new THREE.Matrix4(); this._b = new THREE.Box3(); this._v = new THREE.Vector3(); this._c = [...Array(8)].map(() => new THREE.Vector3());
    this.vacuum = false; this.activeCount = 0;
  }
  _mesh(f) {
    const A = this.g.assets; let m = this.pool.pop();
    if (!m) { m = A.inst('figure_tessa', { skinned: true, cast: true }); m.traverse((o) => { if (o.isMesh) { o.frustumCulled = false; o.castShadow = true; } }); m.userData.mixer = new THREE.AnimationMixer(m); }
    const clip = (m.userData.clips || []).find((c) => c.name === f.pose) || (m.userData.clips || [])[0];
    const mx = m.userData.mixer; mx.stopAllAction(); if (clip) { const a = mx.clipAction(clip); a.reset(); a.play(); a.paused = false; mx.setTime(0.4); a.paused = true; }
    m.position.copy(f.show); m.position.y = this.g.grid.floorAt(f.show.x, f.show.z); m.rotation.set(0, f.yaw, 0); m.visible = true; this.root.add(m); m.updateMatrixWorld(true);
    return m;
  }
  _hide(f) { if (f.mesh) { f.mesh.visible = false; f.mesh.position.set(0, -100, 0); this.root.remove(f.mesh); this.pool.push(f.mesh); f.mesh = null; } } // dormant models are always parked far under the map
  resetLoop(loop) { for (const f of this.list) { this._hide(f); if (f.loop === loop) { f.state = 'armed'; f.centreT = 0; f.wasIn = false; f.visFrames = 0; f.activeT = 0; f.pendingGone = false; f.beamT = 0; f.inViewT = 0; f.maxCent = 0; } } this.loopT = 0; }
  // after a catch: active-but-unconsumed placements return to armed (consumed stay gone, blueprint §7.3)
  rearm() { for (const f of this.list) if (f.state === 'active') { this._hide(f); f.state = 'armed'; f.centreT = 0; f.wasIn = false; f.visFrames = 0; f.pendingGone = false; } }
  // ----------------------------------------------------------------- activation rules
  _act(f, c) {
    const P = c.p, z = P.y, x = P.x, F = c.f, n = f.id.slice(-3);
    switch (f.id) {
      case 'fig_bg_corrB_1_1': case 'fig_bg_corrB_5_3': return c.loopT < 20 && z > -6;
      case 'fig_bg_corrB_1_2': return z <= -3.6 && z >= -4.6 && x < 1.4;
      case 'fig_bg_corrB_1_3': return !!c.t01Playing;
      case 'fig_bg_corrB_1_4': return !!c.calActive;
      case 'fig_bg_corrB_1_5': case 'fig_bg_corrB_3_3': return z < -33.0 && c.room !== 'LOB';
      case 'fig_bg_corrB_1_6': return this.byId.fig_bg_corrB_1_1.state === 'consumed' && z < -8 && !c.tutorialActive;
      case 'fig_bg_corrB_2_1': case 'fig_bg_corrB_4_3': return z < -13 && z > -26 && x > -1.4 && x < 1.4;
      case 'fig_bg_corrB_2_2': return !!c.deckABMounted && c.room === 'AUD';
      case 'fig_bg_corrB_2_3': return c.atnZ.some((az) => az < -15) && !c.atnZ.some((az) => az >= -15) && (this.g.world.doors.NS.angle < 30) && z < -4 && z > -14;
      case 'fig_bg_corrB_3_1': return z < -5 && z > -8.6 && x > -1.4 && x < 1.4;
      case 'fig_bg_corrB_3_2': return c.room === 'LIN' || (Math.hypot(x - 1.4, z + 4.4) < 2.2);
      case 'fig_bg_corrB_4_1': return c.room === 'AUD' && this.g.world.doors.BTH.angle > 30;
      case 'fig_bg_corrB_4_2': return c.room === 'NS';
      case 'fig_bg_corrB_5_1': return !!c.docOpen || !!c.cabinetOpen;
      case 'fig_bg_corrB_5_2': return c.room === 'NS' && !!F.f_cabinet_open;
      case 'fig_bg_corrB_6_1': return c.loopT < 20 && z > -6;
      case 'fig_bg_corrB_6_2': return z <= -3.6 && z >= -4.6;
      case 'fig_bg_corrB_6_3': return c.room === 'NS';
      case 'fig_bg_corrB_6_4': return Math.hypot(x - 2.55, z + 12.5) < 1.2;
      case 'fig_bg_corrB_6_5': return z < -33.0 && c.room !== 'LOB';
      case 'fig_bg_corrB_6_6': return z < -8 && this.byId.fig_bg_corrB_6_1.state === 'consumed';
      case 'fig_bg_corrB_7_1': return !!c.revealFig;
      // escalation v2 doorway figures (loops 5-7, re-used marks)
      case 'fig_bg_corrB_5_4': return z <= -3.6 && z >= -4.6 && x < 1.4 && c.loopT > 8;
      case 'fig_bg_corrB_6_7': return c.room === 'AUD' && this.g.world.doors.BTH.angle > 30;
      case 'fig_bg_corrB_6_8': return z < -13 && z > -26 && x > -1.4 && x < 1.4;
      case 'fig_bg_corrB_6_9': return c.room !== 'NS' && this.g.world.doors.NS.angle > 30 && z > -7.6 && z < -3.5 && x > -1.4;
      case 'fig_bg_corrB_7_2': return z < -22 && z > -33 && !c.heldBreath;
      case 'fig_bg_corrB_7_3': return z <= -5.6 && z >= -9 && x < 1.4 && x > -1.4 && c.loopT > 6 && !c.heldBreath;
    }
    return false;
  }
  _goneExtra(f, c, dt) {
    const P = c.p;
    switch (f.id) {
      case 'fig_bg_corrB_1_1': case 'fig_bg_corrB_5_3': { if (P.y < -6) return 'force'; if (c.beamDist(f.real) < 1.0) return 'now'; if (c.loopT > 20 && !f.inFr) return 'force'; return 'nodefault'; }
      case 'fig_bg_corrB_1_3': if (!c.t01Playing) return 'force'; if (f.startDist - Math.hypot(P.x + 1.5, P.y + 8.6) >= 0.5) return 'now'; return 'nodefault';
      case 'fig_bg_corrB_1_4': { let d = c.yaw - (-90 * D2R); d = Math.atan2(Math.sin(d), Math.cos(d)); if (Math.abs(d) >= 90 * D2R) return 'now'; if (!c.calActive && !f.inFr) return 'force'; return 'nodefault'; }
      case 'fig_bg_corrB_1_5': case 'fig_bg_corrB_3_3': case 'fig_bg_corrB_7_2': if (f.activeT > 6 && !f.inFr) return 'force'; break;
      case 'fig_bg_corrB_7_3': if (f.activeT > 10 && !f.inFr) return 'force'; break;
      case 'fig_bg_corrB_1_6': if (f.beamT >= 1.0) return 'now'; break;
      case 'fig_bg_corrB_2_2': if (!c.deckABMounted || c.room !== 'AUD') return 'force'; break;
      case 'fig_bg_corrB_2_3': if (this.g.world.doors.NS.angle > 30) return 'now'; break;
      case 'fig_bg_corrB_5_1': if (!c.docOpen && !c.cabinetOpen && !f.inFr) return 'force'; break;
      case 'fig_bg_corrB_7_1': return c.revealFig ? 'nodefault' : 'force';
    }
    if (f.loop === 6 && f.inViewT >= FIG.loop6Visible) return 'now';
    return null;
  }
  // §2.8 mutex: weight bed audible / Attendant in frustum / within 3.0 m of the mark (+ Q1: hold 4_2 while #3 in NS doorway band)
  _mutexBlocked(f, c) {
    for (const a of c.atns) {
      if (!a.live) continue;
      if (a.pos.distanceTo(new THREE.Vector3(f.real.x, 0, f.real.z)) < ATN.figureExclusion) return true;
      if (a.inFrustum) return true;
      if (a.bedAudible) return true;
      if (f.id === 'fig_bg_corrB_4_2' && a.n === 3 && a.pos.z <= -7.6 && a.pos.z >= -9.6 && a.pos.x < 1.4) return true;
    }
    if (f.id === 'fig_bg_corrB_1_6' && c.tutorialActive) return true;
    return false;
  }
  update(dt, c) {
    const cam = this.g.camera; this.loopT = c.loopT; this._m.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); this._fr.setFromProjectionMatrix(this._m);
    let vac = false, active = 0;
    for (const f of this.list) {
      if (f.loop !== c.loop || f.state === 'consumed' || c.loop < FIG.firstLoop || c.loop >= 8) continue; // escalation v2: loops 1-4 have zero figures, ever
      if (f.state === 'armed') {
        f.retry -= dt; if (f.retry > 0) continue; f.retry = 0.5;
        if (!this._act(f, c) || this._mutexBlocked(f, c)) continue;
        // never pop in on screen: activate only while the mark itself is out of the central region (or out of frustum)
        f.mesh = this._mesh(f); f.state = 'active'; f.activeT = 0; f.centreT = 0; f.wasIn = false; f.visFrames = 0; f.pendingGone = false; f.inViewT = 0; f.beamT = 0; f.startDist = Math.hypot(c.p.x + 1.5, c.p.y + 8.6);
        this.g.onFigure && this.g.onFigure('active', f);
      }
      if (f.state !== 'active') continue; active++;
      if (this._mutexBlocked(f, c) && f.id !== 'fig_bg_corrB_7_1') { this._hide(f); f.state = 'armed'; f.retry = 0.5; this.g.onFigure && this.g.onFigure('withdrawn', f); continue; }
      f.activeT += dt;
      const vis = this._test(f, c); // frustum/coverage/occlusion/luminance
      f.inFr = vis.inFr; if (vis.inFr) f.wasIn = true;
      if (vis.ok) { f.visFrames++; f.inViewT += dt; vac = true; if (vis.cent > f.maxCent) f.maxCent = vis.cent; if (!f.rec || vis.score > f.rec.score) f.rec = this._bookmark(f, vis, c); if (f.visFrames >= FIG.log.minFrames && !f.logged) { f.logged = true; } }
      else f.visFrames = f.logged ? f.visFrames : 0;
      if (c.flashOn && c.beamDist(f.real) < 0.6) f.beamT += dt;
      const central = vis.inFr && Math.abs(vis.ndc.x) <= FIG.goneCentreNdc && Math.abs(vis.ndc.y) <= FIG.goneCentreNdc && vis.occ;
      if (central) f.centreT += dt;
      const ex = this._goneExtra(f, c, dt);
      if (ex === 'force') { this._consume(f, c, false); continue; }
      if (ex === 'now') f.pendingGone = true; f.lookedAt = f.lookedAt || (f.centreT >= FIG.goneCentreS);
      if (ex !== 'nodefault') { if (f.centreT >= FIG.goneCentreS) f.pendingGone = true; if (f.wasIn && !vis.inFr) f.pendingGone = true; }
      if (f.pendingGone && (!vis.inFr || !central || f.id === 'fig_bg_corrB_7_1')) this._consume(f, c, true);
    }
    this.vacuum = vac; this.activeCount = active;
  }
  _consume(f, c, seen) {
    this._hide(f); f.state = 'consumed';
    if (f.logged && f.rec) { f.rec.looked_at = !!f.lookedAt; f.rec.peripheral = f.maxCent < 0.30; f.rec.dwell_ms = Math.round(f.inViewT * 1000); this.sightings.push(f.rec); }
    if (!f.mirror && f.id !== 'fig_bg_corrB_7_1') this.g.decals && this.g.decals.barePair(f.real.x, f.real.z, f.yaw + Math.PI);
    this.g.onFigure && this.g.onFigure('consumed', f, seen);
  }
  forceConsume(id) { const f = this.byId[id]; if (f && f.state === 'active') this._consume(f, null, true); else if (f) f.state = 'consumed'; }
  // ------------------------------------------------------------- §4.3 verification
  _test(f, c) {
    const cam = this.g.camera; const out = this._out || (this._out = { inFr: false, ok: false, ndc: new THREE.Vector3(), cent: 0, cov: 0, occ: false, score: 0, rect: [0, 0, 0, 0], vis: 0 });
    out.inFr = false; out.ok = false; out.occ = false;
    const s = f.show, y0 = this.g.grid.floorAt(s.x, s.z); const hx = f.crouched ? 0.35 : f.peek ? 0.15 : 0.25, hy = f.crouched ? 0.95 : 1.68, hz = f.crouched ? 0.35 : f.peek ? 0.15 : 0.2;
    this._b.min.set(s.x - hx, y0, s.z - hz); this._b.max.set(s.x + hx, y0 + hy, s.z + hz);
    if (!this._fr.intersectsBox(this._b)) return out;
    // coverage
    let x0 = 9, y0n = 9, x1 = -9, y1 = -9, k = 0; for (const xx of [this._b.min.x, this._b.max.x]) for (const yy of [this._b.min.y, this._b.max.y]) for (const zz of [this._b.min.z, this._b.max.z]) { const v = this._c[k++].set(xx, yy, zz).project(cam); if (v.z > 1) continue; x0 = Math.min(x0, v.x); x1 = Math.max(x1, v.x); y0n = Math.min(y0n, v.y); y1 = Math.max(y1, v.y); }
    const full = Math.max(1e-6, (x1 - x0) * (y1 - y0n)); const cx0 = Math.max(-1, x0), cx1 = Math.min(1, x1), cy0 = Math.max(-1, y0n), cy1 = Math.min(1, y1);
    const on = Math.max(0, cx1 - cx0) * Math.max(0, cy1 - cy0); out.cov = on / 4; out.rect = [cx0, cy0, cx1, cy1];
    out.ndc.set((x0 + x1) / 2, (y0n + y1) / 2, 0); out.inFr = on > 0;
    if (!out.inFr || out.cov < FIG.log.minCoverage || on / full < FIG.log.minOnscreen) return out;
    // occlusion: 3 sample points; mirrors: camera -> pane crossing, then mirrored point
    const pts = f.crouched ? [0.85, 0.55, 0.2] : [1.5, 1.1, 0.4]; let clear = 0; const cp = cam.position;
    for (const h of pts) {
      if (f.mirror) { const P = PANES[f.mirror]; const tx = (P.x - cp.x) / (s.x - cp.x); if (tx <= 0 || tx >= 1) continue; const z = cp.z + (s.z - cp.z) * tx, yy = cp.y + (y0 + h - cp.y) * tx; if (z < P.z0 || z > P.z1 || yy < P.y0 || yy > P.y1) continue; if (this.g.grid.los(cp.x, cp.y, cp.z, P.x + (cp.x < P.x ? -0.03 : 0.03), yy, z, 'light')) clear++; }
      else if (this.g.grid.los(cp.x, cp.y, cp.z, f.real.x, y0 + h, f.real.z, /Glass/.test(f.type) ? 'light' : 'shape')) clear++;
    }
    out.occ = clear > 0; if (!out.occ) return out;
    // luminance / legibility (analytic, cd/m^2-equivalent)
    const lit = this.g.lighting.lumAt(this._v.set(f.real.x, y0 + 1.1, f.real.z)) * 0.02;
    const glow = /Deep End|Back Turned|Glass/.test(f.type) ? 0.03 * Math.exp(-Math.pow(this.g.scene.fog ? this.g.scene.fog.density * cp.distanceTo(f.real) : 0, 2)) : 0;
    out.vis = Math.max(lit, glow) * (f.mirror ? 0.8 : 1);
    if (out.vis < FIG.log.minVis) return out;
    out.cent = 1 - Math.min(1, Math.hypot(out.ndc.x, out.ndc.y)); out.score = out.cov * out.cent * Math.min(1, out.vis / 0.05); out.ok = true; return out;
  }
  _bookmark(f, vis, c) {
    const cam = this.g.camera; const q = cam.quaternion; const L = this.g.lighting;
    return { $schema: 'qh_sighting_v1', placement: f.id, loop: c.loop, t_run_ms: Math.round(c.runT * 1000), cam_pos: [cam.position.x, cam.position.y, cam.position.z].map((v) => +v.toFixed(3)), cam_quat: [q.x, q.y, q.z, q.w].map((v) => +v.toFixed(4)), fov_y_deg: cam.fov,
      crouched: !!c.crouched, flashlight: { on: L.flashOn, intensity_cd: +L.flash.intensity.toFixed(1), flicker_slot: Math.floor(L.t * 30), battery: L.PS ? L.PS.flash.battery ?? 1 : 1 }, screen_rect_ndc: vis.rect.map((v) => +v.toFixed(3)), coverage: +vis.cov.toFixed(4),
      max_centrality: +Math.max(f.maxCent, vis.cent).toFixed(2), vis: +vis.vis.toFixed(3), dwell_ms: 0, peripheral: false, looked_at: false, catches_before: c.catches, doors_override: c.doorsOverride(), score: vis.score };
  }
  // escalation v2 L7 held breath: doorway figures are withdrawn (no prints, no log) — only the reveal reflection remains
  withdrawDoorway(loop) { for (const f of this.list) if (f.loop === loop && f.id !== 'fig_bg_corrB_7_1' && f.state !== 'consumed') { this._hide(f); f.state = 'consumed'; this.g.onFigure && this.g.onFigure('withdrawn', f); } }
  // figure bodies for the replay tableau / glass
  placeStatic(id, on) { const f = this.byId[id]; if (!f) return; if (on && !f.mesh) f.mesh = this._mesh(f); else if (!on) this._hide(f); }
  clearAll() { for (const f of this.list) this._hide(f); }
}
