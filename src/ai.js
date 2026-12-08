// Attendant AI (systems §2): 12-state FSM, 10 Hz staggered perception (beam linger, lens glare, lit silhouette,
// dark proximity, noise events), dual hiding rules, tells-before-LOS, figure mutex, L4 key-board heist (#3).
import * as THREE from 'three';
import { ATN, HIDES, NZ, PLAYER } from './config.js';
const D2R = Math.PI / 180, rnd = (a, b) => a + Math.random() * (b - a);
const S = { DORMANT: 'DORMANT', STILL: 'STILL', PATROL: 'PATROL', ALERT: 'ALERT', APPROACH: 'APPROACH', HOLD: 'HOLD', WAIT: 'WAIT', CHECK_HIDE: 'CHECK_HIDE', STALK_CLOSE: 'STALK_CLOSE', GRAB: 'GRAB', RECEDE: 'RECEDE', RESET: 'RESET', BOARD_FREEZE: 'BOARD_FREEZE', BOARD_HANG: 'BOARD_HANG', BOARD_TAKE: 'BOARD_TAKE' };
export { S as ATN_STATE };
class Attendant {
  constructor(ai, id, def, route, loop) {
    this.ai = ai; this.g = ai.g; this.id = id; this.def = def; this.n = def.n; this.loop = loop; this.P = ATN.perLoop[loop] || ATN.perLoop[Math.min(4, loop)];
    let wps = route.waypoints; if (def.routeEnd) { const k = wps.findIndex((w) => Math.hypot(w[0] - def.routeEnd[0], w[2] - def.routeEnd[1]) < 0.05); if (k >= 0) wps = wps.slice(0, k + 1); }
    this.route = wps.map((w) => new THREE.Vector3(w[0], 0, w[2])); this.closed = route.closed;
    this.mesh = this.g.assets.inst(def.glb, { skinned: true, cast: true }); this.mesh.traverse((o) => { if (o.isMesh) { o.frustumCulled = false; o.castShadow = true; } }); this.g.scene.add(this.mesh);
    this.mixer = new THREE.AnimationMixer(this.mesh); const clips = this.mesh.userData.clips || [];
    this.aWalk = clips.find((c) => c.name === 'patrol_walk'); this.aIdle = clips.find((c) => c.name === 'idle_twitch');
    this.walk = this.aWalk ? this.mixer.clipAction(this.aWalk) : null; this.idle = this.aIdle ? this.mixer.clipAction(this.aIdle) : null;
    if (this.walk) this.walk.play(); if (this.idle) { this.idle.play(); this.idle.weight = 0; }
    this.keys = this.g.assets.node(this.mesh, 'prop_keys'); this.hasRing = this.n === 3 && !!def.board; // escalation v2: from loop 5 the player already holds the ring
    this.pos = new THREE.Vector3(); this.yaw = 0; this.reset(true);
    this.percT = Math.random() * 0.1; this.bed = null; this.stepT = 0; this.pagerT = rnd(3, 6); this.clinkT = rnd(2, 5); this.lastTellOk = 0;
  }
  reset(first = false) {
    const d = this.def; let wi = 0;
    if (d.phase === 'north_end') wi = this.route.length - 1; if (d.phaseWp != null) wi = d.phaseWp;
    this.wi = wi; this.dir = 1; if (wi === this.route.length - 1 && !this.closed) this.dir = -1;
    this.pos.copy(this.route[wi]); this.path = null; this.s = 0; this.linger = 0; this.lkp = null; this.exposure = 0; this.sawT = -99; this.stimT = 0; this.giveT = 0; this.holdT = 0; this.pauseT = 0; this.timer = 0;
    // Always start hidden. Loop 2+ attendants are placed at the far end of the hall when V1 opens (see arriveAtFarEnd).
    this.state = S.DORMANT; this.graceT = first ? 0 : ATN.grace;
    this.tutorialDone = false; this.speed = 0; this.twitchT = 0; this.boardT = 0; this.ringTakenByPlayer = this.ringTakenByPlayer || false;
    if (this.n === 3) this.hasRing = !!this.def.board && !this.ringTakenByPlayer;
    this.mesh.position.copy(this.pos); this._face(this.route[Math.min(this.route.length - 1, wi + 1)] || this.route[0]); this._show();
  }
  // Stand calmly at the far exit / East-leg mouth, facing the vestibule, until she spots the player or hears a loud noise.
  arriveAtFarEnd() {
    // Loop 7 (held fix): the old far-end posts (z -31..-33) sit PAST Room 9 (z -18.5..-21.4), so the player walked toward them. L7 posts stay on the near side of Room 9 (south of D9 at z -18.55).
    const posts = this.loop === 7 ? { 1: [0.70, -16.4], 2: [-0.55, -17.4], 3: [0.90, -14.6] } : { 1: [0.62, -32.2], 2: [-0.58, -31.0], 3: [0.90, -33.05] };
    const p = posts[this.n] || posts[1];
    this.pos.set(p[0], 0, p[1]); this.path = null; this.s = 0; this.linger = 0; this.lkp = null;
    this.exposure = 0; this.stimT = 0; this.giveT = 0; this.pauseT = 0; this.timer = 0; this.graceT = 0; this.speed = 0;
    this._face(new THREE.Vector3(this.pos.x, 0, 0)); // yaw 0 — look down the spine toward V1
    this.set(S.WAIT);
    this.mesh.position.set(this.pos.x, this.g.grid.floorAt(this.pos.x, this.pos.z), this.pos.z);
    this.mesh.rotation.y = this.yaw; this._show();
  }
  // escalation v2 L7 held breath: three ballast pulses, then gone for the rest of the loop
  flickerOut(delay = 0) {
    this.flickT = -delay; this.flicking = true;
  }
  _flick(dt) {
    this.flickT += dt; if (this.flickT < 0) return false;
    if (!this.flickSnd) { this.flickSnd = true; this.g.audio.play('nurse_flicker_out', { pos: [this.pos.x, 1.6, this.pos.z], gain: -4 }); this._bedOff(); }
    const t = this.flickT; this.mesh.visible = t < 0.5 ? Math.floor(t / 0.085) % 2 === 0 : false;
    if (t >= 0.55) { this.flicking = false; this.gone = true; this.state = S.DORMANT; this.graceT = 1e9; this.mesh.visible = false; this.mesh.position.set(0, -100, 0); }
    return true;
  }
  get live() { return this.state !== S.DORMANT && this.state !== S.RESET; }
  _show() { this.mesh.visible = this.live; if (!this.live) this.mesh.position.set(0, -100, 0); if (this.keys) this.keys.visible = this.hasRing && this.state !== S.BOARD_FREEZE; }
  _face(p, rate = 0) { const yaw = Math.atan2(p.x - this.pos.x, p.z - this.pos.z); if (!rate) this.yaw = yaw; else { let d = yaw - this.yaw; d = Math.atan2(Math.sin(d), Math.cos(d)); this.yaw += Math.sign(d) * Math.min(Math.abs(d), rate); } }
  head() { return new THREE.Vector3(this.pos.x, this.pos.y + 1.57, this.pos.z); }
  set(st) { if (this.state === st) return; this.prev = this.state; this.state = st; this.timer = 0; this.path = null; this.ai.onState && this.ai.onState(this, st); }
  // ------------------------------------------------------------------ movement helpers
  _walkTo(target, speed, dt, nav) {
    if (!this.path || this.pathTarget.distanceToSquared(target) > 0.04) { this.path = (nav.path(this.pos.x, this.pos.z, target.x, target.z) || (this.ai.forbiddenAt(target.x, target.z) ? [] : [[target.x, target.z]])).map((p) => new THREE.Vector3(p[0], 0, p[1])); this.pathTarget = target.clone(); }
    let step = speed * dt;
    while (step > 0 && this.path.length) {
      const p = this.path[0]; const dx = p.x - this.pos.x, dz = p.z - this.pos.z, d = Math.hypot(dx, dz);
      if (d <= step) { this.pos.x = p.x; this.pos.z = p.z; this.path.shift(); step -= d; } else { this.pos.x += dx / d * step; this.pos.z += dz / d * step; this._face(p, 3.0 * dt); step = 0; }
    }
    this.speed = speed; return this.path.length === 0;
  }
  // ------------------------------------------------------------------ perception (10 Hz)
  perceive(dt, P) {
    const g = this.g, pl = g.player, cam = g.camera; const gain = this.P.gain * this.ai.fair.gain; const head = this.head();
    const tp = cam.position; const d = Math.hypot(tp.x - this.pos.x, tp.z - this.pos.z);
    const fwdx = Math.sin(this.yaw), fwdz = Math.cos(this.yaw); const hang = Math.acos(Math.max(-1, Math.min(1, ((tp.x - this.pos.x) * fwdx + (tp.z - this.pos.z) * fwdz) / Math.max(1e-3, d))));
    const vang = Math.atan2(tp.y - head.y, d); const inFov = hang <= ATN.fov.h / 2 * D2R && Math.abs(vang) <= ATN.fov.v / 2 * D2R;
    const hide = P.hide; let losShape = this._los(head, P, 'shape'); const losLight = g.grid.los(head.x, head.y, head.z, tp.x, tp.y, tp.z, 'light');
    if (losShape) this.sawT = g.runT;
    let stim = false; const boost = (v, lk = true) => { this.s = Math.min(1, this.s + v * gain); stim = true; if (lk) this.lkp = new THREE.Vector3(pl.pos.x, 0, pl.pos.y); };
    // board freeze (#3, L4): only light on her or noise >= -10 VU within 2 m
    if (this.state === S.BOARD_FREEZE) {
      const lit = g.lighting.flashLinger(head) > 0 && losLight; if (lit) return this._twitchGrab();
      return;
    }
    // hidden in a dark alcove: invisible unless cover broken
    const daHidden = hide && hide.kind === 'dark' && P.daCompliant && !(d < HIDES.dark.seenMouth);
    // beam on her
    const fl = g.lighting.flashLinger(head) > 0 && losLight && !(hide && hide.kind === 'locker' && d > 1.5);
    if (fl) { this.linger += dt; if (this.n === 1 && this.ai.onBeam) this.ai.onBeam(this); } else this.linger = Math.max(0, this.linger - ATN.beam.lingerDecay * dt);
    if (this.linger >= ATN.beam.lingerAlert) { this.s = Math.max(this.s, 0.60); this.lkp = new THREE.Vector3(pl.pos.x, 0, pl.pos.y); stim = true; if (this.state === S.PATROL || this.state === S.STILL || this.state === S.HOLD || this.state === S.RECEDE || this.state === S.WAIT) this.set(S.ALERT); }
    else if (fl) boost(ATN.beam.brushGain * dt);
    // lens glare (light on, beam not on her)
    const sight = ATN.sight ?? 1, glareR = ATN.lensGlare.range * sight;
    if (g.lighting.flashOn && !fl && inFov && losLight && d <= glareR && !daHidden && !(hide && hide.kind === 'locker' && d > 1.5)) boost(ATN.lensGlare.gain * (1 - d / glareR) * dt);
    // lit silhouette (light off)
    if (!g.lighting.flashOn && inFov && losShape && !daHidden && !(hide && hide.phys)) {
      const lum = g.lighting.lumAt(tp, undefined, false) * 0.2; const mul = this.n === 3 ? 1.5 : 1;
      if (lum > ATN.litSilhouette.lux) { if (d < ATN.litSilhouette.near * sight * mul) boost(ATN.litSilhouette.nearGain * dt); else if (d < ATN.litSilhouette.far * sight * mul) boost(ATN.litSilhouette.farGain * dt); }
    }
    // dark proximity
    const dark = this.n === 3 ? 4.0 : (ATN.darkSense[this.loop] ?? 1.2); if (d <= dark && !(hide && hide.kind === 'locker') && (!hide || hide.kind === 'dark' ? true : losShape)) { if (!daHidden || d < HIDES.dark.seenMouth) boost((this.n === 3 ? 0.6 : 1.0) * dt); }
    // physical hide exposure
    if (hide && hide.phys) {
      const see = this._seesHide(hide, head, d, P);
      if (see) { this.exposure += (d < HIDES.exposure.near ? HIDES.exposure.nearRate : d < HIDES.exposure.far ? HIDES.exposure.farRate : 0) * dt; } else this.exposure = Math.max(0, this.exposure - HIDES.exposure.decay * dt);
      if (this.exposure >= HIDES.exposure.catch) { this.s = 1; this.lkp = new THREE.Vector3(pl.pos.x, 0, pl.pos.y); if (this.state !== S.STALK_CLOSE && this.state !== S.GRAB) this.set(S.STALK_CLOSE); }
    } else this.exposure = Math.max(0, this.exposure - HIDES.exposure.decay * dt);
    this.losShape = losShape; this.dist = d;
    if (stim) this.stimT = 0; else { this.stimT += dt; this.s = Math.max(0, this.s - this.P.decay * this.ai.fair.decay * dt); }
    if (this.state === S.WAIT && this.s >= ATN.thresholds.alert) this.set(S.ALERT);
  }
  _los(head, P, mode) {
    const g = this.g, cam = g.camera, pl = g.player; const eye = cam.position;
    const pts = [[eye.x, eye.y, eye.z], [pl.pos.x, g.player.floorY + g.player.eye * 0.73, pl.pos.y]];
    if (P.hide && P.hide.kind === 'locker') { if (Math.hypot(eye.x - this.pos.x, eye.z - this.pos.z) > HIDES.phys.PH4.slitSee) return false; }
    for (const p of pts) { if (!g.grid.los(head.x, head.y, head.z, p[0], p[1], p[2], mode)) continue; if (P.hide && P.hide.kind === 'gurney' && this._gurneyBlocks(head, p)) continue; return true; }
    return false;
  }
  _gurneyBlocks(head, p) {
    const G = this.g.world.gurneys[this.g.player.hide.gurney]; if (!G || !G.o.visible) return false;
    for (const s of G.segs) { const t = segT(head.x, head.z, p[0], p[2], s.ax, s.az, s.bx, s.bz); if (t < 0) continue; const y = head.y + (p[1] - head.y) * t; if (y < 0.85) return true; }
    return false;
  }
  _seesHide(hide, head, d, P) {
    const pl = this.g.player; const eye = this.g.camera.position;
    if (hide.kind === 'locker') return d <= HIDES.phys.PH4.slitSee && (this.g.lighting.flashOn || pl.lookSpeed > 60) && this.state === S.CHECK_HIDE;
    if (hide.kind === 'closet') { if (this.pos.z < pl.pos.y) return false; return this._los(head, P, 'shape'); }
    return this._los(head, P, 'shape');
  }
  hear(ev) { // ev {type, x, z, r, imp, cls, cont, dt}
    if (!this.live || this.state === S.GRAB) return;
    if (this.state === S.BOARD_FREEZE) { if (NZ[ev.type] && NZ[ev.type].vu >= -10 && Math.hypot(ev.x - this.pos.x, ev.z - this.pos.z) <= (this.def.board ? this.def.board.nearHear : 2.0)) this._twitchGrab(); return; }
    const hm = this.P.hearing * (this.def.hearingMul || 1); const occ = this.ai.occlusion(ev.x, ev.z, this);
    const d = Math.hypot(ev.x - this.pos.x, ev.z - this.pos.z); if (d > ev.r * hm * occ) return;
    const imp = ev.cont ? ev.imp * ev.dt : ev.imp; this.s = Math.min(1, this.s + imp * this.P.gain * this.ai.fair.gain); this.lkp = new THREE.Vector3(ev.x, 0, ev.z); this.stimT = 0;
    if (this.s >= ATN.thresholds.alert && (this.state === S.PATROL || this.state === S.STILL || this.state === S.RECEDE || this.state === S.HOLD || this.state === S.WAIT)) this.set(S.ALERT);
  }
  _twitchGrab() { this.twitchT = 0.6; this.s = 1; this.lkp = new THREE.Vector3(this.g.player.pos.x, 0, this.g.player.pos.y); this.set(S.STALK_CLOSE); this.ai.tick(this); }
  // ------------------------------------------------------------------ FSM step
  update(dt) {
    if (this.gone) { this.mesh.visible = false; return; }
    if (this.flicking) { this.speed = 0; if (this.walk) this.walk.timeScale = 0; if (this._flick(dt)) return; }
    const g = this.g; const nav = this.ai.nav(); const P = this.ai.pctx; const pl = g.player;
    if (this.state === S.DORMANT) { this.mesh.visible = false; this.mesh.position.set(0, -100, 0); this._bedOff(); if (this.graceT > 0) this.graceT -= dt; if (this.graceT <= 0 && this.loop >= 5 && this.ai.admitted) this.arriveAtFarEnd(); this._show(); return; }
    this.percT -= dt; if (this.percT <= 0) { this.percT += 1 / ATN.perceptionHz; this.perceive(1 / ATN.perceptionHz, P); }
    this.timer += dt; let moving = false; const appSpd = this.P.approach >= 0 ? (this.P.appSpd ?? [0.60, 0.65, 0.75, 0.85][Math.min(4, this.loop) - 1]) * this.ai.fair.speed : 0.6;
    // escalation v2: a nurse never follows into a room forbidden this loop (NS on 5, NS+AUD on 6) and never closes in while a tape/doc overlay is up
    const safeRoom = this.ai.playerSafe();
    const ppos = new THREE.Vector3(pl.pos.x, 0, pl.pos.y); const dP = Math.hypot(ppos.x - this.pos.x, ppos.z - this.pos.z);
    switch (this.state) {
      case S.WAIT: { this._face(new THREE.Vector3(this.pos.x, 0, 0), 2 * dt); if (this.s >= ATN.thresholds.alert) this.set(S.ALERT); break; }
      case S.STILL: { const hold = this.loop === 1 ? 5.0 : 4.0; if (this.timer > hold) this.set(S.PATROL); break; }
      case S.PATROL: {
        if (this.pauseT > 0) { this.pauseT -= dt; break; }
        const tgt = this.route[this.wi]; const arrived = this._walkTo(tgt, ATN.speeds.patrol, dt, nav); moving = true;
        if (arrived) {
          const last = this.wi === this.route.length - 1, first = this.wi === 0;
          if (this.n === 2 && this.def.riserTap && first) this.ai.riserTap(this);
          if (this.n === 3 && this.def.board && this.loop === 4 && last && this.hasRing) { this.set(S.BOARD_HANG); break; }
          if (this.closed) { this.wi = (this.wi + 1) % this.route.length; this.pauseT = this.def.cornerPause || 3; }
          else {
            if (this.loop === 1 && last) { this.pauseT = 6; this.set(S.RECEDE); this.recedeRoute = true; break; }
            if ((last && this.dir > 0) || (first && this.dir < 0)) { this.dir *= -1; this.pauseT = this.def.endPause || 6; }
            this.wi += this.dir;
          }
          this.path = null;
        }
        break;
      }
      case S.ALERT: {
        if (this.timer < 0.25) { if (this.lkp) this._face(this.lkp, 12 * dt); }
        if (this.timer >= (this.alertHold || (this.alertHold = rnd(1.05, 1.45)))) { this.alertHold = 0; if (this.s >= this.P.approach * this.ai.fair.app) this.set(S.APPROACH); else this.set(S.PATROL); }
        break;
      }
      case S.APPROACH: {
        this.giveT += dt; if (!this.lkp) { this.set(S.HOLD); break; }
        if (this.ai.lkpInHide(this.lkp)) { const h = this.ai.lkpInHide(this.lkp); this.checkHide = h; this.set(S.CHECK_HIDE); break; }
        if (safeRoom) { this.set(S.HOLD); this.holdDur = rnd(...this.P.hold); break; }
        const arrived = this._walkTo(this.lkp, appSpd, dt, nav); moving = true;
        if (dP <= 3.5 && this.s >= 0.6 && (this.losShape || this.stimT < 0.3)) { this.set(S.STALK_CLOSE); break; }
        if (this.stimT > 1.0 || arrived) { this.set(S.HOLD); this.holdDur = rnd(...this.P.hold); }
        if (this.giveT > this.P.giveUp) this._recede();
        break;
      }
      case S.HOLD: {
        this.giveT += dt;
        if (this.timer > (this.holdDur || 5)) { if (this.s < ATN.thresholds.alert || safeRoom) this._recede(); else if (this.lkp) this.set(S.APPROACH); }
        if (!safeRoom && this.stimT < 0.05 && this.s >= ATN.thresholds.approach && this.timer > 0.5) this.set(S.APPROACH);
        if (this.giveT > this.P.giveUp) this._recede();
        break;
      }
      case S.CHECK_HIDE: {
        const h = this.checkHide; if (!h) { this._recede(); break; }
        const mouth = new THREE.Vector3(h.pose[0], 0, h.pose[1]); const v = new THREE.Vector3(this.pos.x - mouth.x, 0, this.pos.z - mouth.z);
        const standOff = HIDES.dark.standOff[0] + 0.1; let stand = mouth.clone().add(v.lengthSq() > 1e-3 ? v.normalize().multiplyScalar(standOff) : new THREE.Vector3(0.9, 0, 0));
        if (!this.atMouth) { const arr = this._walkTo(stand, ATN.speeds.patrol, dt, nav); moving = true; if (arr) { this.atMouth = true; this.timer = 0; this._face(mouth); } }
        else {
          this._face(mouth, 4 * dt);
          const occupied = pl.hide && pl.hide.id === h.id; const compromised = occupied && (pl.hideCompromised || (pl.hide.kind === 'dark' && !P.daCompliant) || this.exposure >= 1 || (pl.hide.kind === 'locker' && this.g.lighting.flashOn));
          if (compromised && occupied) { this.set(S.GRAB); this.ai.grab(this); break; }
          if (this.timer > HIDES.dark.checkHold + (h.kind === 'locker' ? 1.0 : 0)) { this.atMouth = false; this.checkHide = null; this._recede(); }
        }
        this.giveT += dt; if (this.giveT > this.P.giveUp + 4) { this.atMouth = false; this._recede(); }
        break;
      }
      case S.STALK_CLOSE: {
        if (this.twitchT > 0) { this.twitchT -= dt; this._face(ppos, 8 * dt); break; }
        if (safeRoom) { this.set(S.HOLD); this.holdDur = rnd(...this.P.hold); break; }
        const spd = Math.min(ATN.speeds.max, appSpd + ATN.speeds.stalkBonus);
        if (pl.hide && pl.hide.phys) { const h = this.ai.hideDef(pl.hide.id); if (h) { this.checkHide = h; if (dP < 1.6) { this.set(S.GRAB); this.ai.grab(this); break; } } }
        this._walkTo(ppos, spd, dt, nav); moving = true; this.path = null;
        if (dP <= ATN.reach) { this.set(S.GRAB); this.ai.grab(this); break; }
        if (this.stimT > 1.0 && !(this.dist <= (this.n === 3 ? 4 : 1.2))) { this.set(S.HOLD); this.holdDur = rnd(...this.P.hold); }
        this.giveT += dt; if (this.giveT > this.P.giveUp + 6) this._recede();
        break;
      }
      case S.GRAB: this._face(ppos, 8 * dt); break;
      case S.RECEDE: {
        if (this.pauseT > 0) { this.pauseT -= dt; break; }
        let tgt; if (this.loop === 1) tgt = new THREE.Vector3(2.0, 0, -21.5); else { let best = 0, bd = 1e9; this.route.forEach((w, i) => { const dd = w.distanceTo(this.pos); if (dd < bd) { bd = dd; best = i; } }); tgt = this.route[best]; this.recIdx = best; }
        const arr = this._walkTo(tgt, ATN.speeds.patrol, dt, nav); moving = true;
        if (arr) { this.s = 0; this.giveT = 0; this.lkp = null; if (this.loop === 1) { this.tutorialDone = true; this.set(S.DORMANT); this.graceT = 0; this.ai.onTutorialDone && this.ai.onTutorialDone(); } else { this.wi = this.recIdx ?? 0; this.set(S.PATROL); } }
        break;
      }
      case S.BOARD_HANG: { this._face(new THREE.Vector3(this.pos.x - 1, 0, this.pos.z), 4 * dt); if (this.timer > 0.3 && !this.hung) { this.hung = true; this.ai.clinkCluster(this); } if (this.timer > ATN.who.atn_corrB_4_3.board.hang) { this.hasRing = false; this.ai.board(true); this.hung = false; this.set(S.BOARD_FREEZE); } break; }
      case S.BOARD_FREEZE: {
        if (this.ringTakenByPlayer) { // Q9: frozen until the player is > 8 m away and out of LOS, then respawn at UT without the ring
          if (dP > 8 && !this.losShape) { this.reset(false); this.graceT = 99; this.hasRing = false; this.pos.copy(this.route[0]); this.wi = 0; this.dir = 1; this.set(S.PATROL); this._show(); } break; }
        if (this.timer > ATN.who.atn_corrB_4_3.board.freeze) this.set(S.BOARD_TAKE); break;
      }
      case S.BOARD_TAKE: { if (this.timer > 0.4 && !this.took) { this.took = true; this.ai.clinkCluster(this); this.ai.board(false); this.hasRing = true; } if (this.timer > ATN.who.atn_corrB_4_3.board.take) { this.took = false; this.dir = -1; this.wi = this.route.length - 2; this.set(S.PATROL); } break; }
    }
    this.mesh.position.set(this.pos.x, g.grid.floorAt(this.pos.x, this.pos.z), this.pos.z); this.mesh.rotation.y = this.yaw;
    // animation: walk when moving, mannequin freeze otherwise
    if (this.walk) { this.walk.weight = moving ? 1 : 0; this.walk.timeScale = moving ? this.speed / 0.55 : 0; }
    if (this.idle) { this.idle.weight = moving ? 0 : 1; this.idle.timeScale = this.state === S.WAIT ? 0.45 : ((this.state === S.ALERT && this.timer < 0.5) || this.twitchT > 0 ? 1.4 : 0); }
    this.mixer.update(dt);
    this._tells(dt, moving, dP); this._show();
    // doors she passes through swing open (UT ajar, NS in L4)
    for (const id of ['UT', 'NS', 'LIN', 'AUD']) { const dd = g.world.doors[id]; if (!dd) continue; const hx = (dd.def.cut[0] + dd.def.cut[2]) / 2, hz = (dd.def.cut[1] + dd.def.cut[3]) / 2; if (Math.hypot(hx - this.pos.x, hz - this.pos.z) < 1.1 && moving && dd.angle < 70) { dd.target = 75; dd.byAtn = true; this.ai.creak(dd); } }
  }
  _recede() { this.giveT = 0; this.set(S.RECEDE); this.pauseT = 0; }
  _bedOff() { if (this.bed) { this.bed.stop(1.5); this.bed = null; } }
  _tells(dt, moving, dP) {
    const g = this.g, A = g.audio; if (!A.ctx) return; const p = [this.pos.x, 1.4, this.pos.z];
    const vacBlock = this.ai.tellBlocked();
    const near = dP < 18; const visibleClose = dP < 12 && this.losShape;
    // weight bed (fades in over ~10 s within 16 m)
    if (dP < 16 && !vacBlock) { if (!this.bed) { this.bed = A.play('attendant_weight_bed', { pos: p, loop: true, gain: -60, bus: 'dread_drone' }); this.bedG = -40; } const tg = -6 - dP * 1.2 + (this.state === S.APPROACH || this.state === S.STALK_CLOSE ? 4 : 0); this.bedG += Math.sign(tg - this.bedG) * Math.min(Math.abs(tg - this.bedG), dt * 4); if (this.bed) { this.bed.setGain(this.bedG, 0.3); this.bed.setPos(...p); } }
    else this._bedOff();
    this.bedAudible = !!this.bed;
    if (vacBlock) return;
    const mic = (gain) => gain + this.ai.micGain(this.pos);
    const occ = !this.losShape;
    // pager (everyone): FAR band first, before the silhouette is fair to see
    this.pagerT -= dt; if (near && this.pagerT <= 0 && this.state !== S.BOARD_FREEZE && (this.tellStarted || dP >= 12 || occ)) { this.tellStarted = true; this.pagerT = rnd(6, 11); A.play(A.fromPool('attendant_pager'), { pos: p, gain: mic(-4 + (this.state === S.APPROACH ? 2 : 0)), occluded: occ }); this.ai.onPager && this.ai.onPager(this); }
    // clog-drag per step while walking; #3 key clink while she carries the ring
    if (moving && near) { this.stepT -= dt; if (this.stepT <= 0) { this.stepT = rnd(1.0, 1.3); A.play(A.fromPool('attendant_clog'), { pos: [this.pos.x, 0.1, this.pos.z], gain: mic(-6), occluded: occ }); } }
    if (this.n === 3 && this.hasRing && moving && near) { this.clinkT -= dt; if (this.clinkT <= 0) { this.clinkT = rnd(2.2, 4.5); A.play(A.fromPool('attendant_clink'), { pos: [this.pos.x, 1.0, this.pos.z], gain: mic(-8), occluded: occ }); } }
    if (this.n === 1 && moving && near && Math.random() < dt * 0.12) A.play('attendant_tick_1', { pos: [this.pos.x, 1.2, this.pos.z], gain: mic(-10), occluded: occ }); // clipboard clunk family
  }
  dispose() { this._bedOff(); this.g.scene.remove(this.mesh); }
}
function segT(ax, az, bx, bz, cx, cz, dx, dz) { const r = [bx - ax, bz - az], s = [dx - cx, dz - cz]; const den = r[0] * s[1] - r[1] * s[0]; if (Math.abs(den) < 1e-9) return -1; const t = ((cx - ax) * s[1] - (cz - az) * s[0]) / den, u = ((cx - ax) * r[1] - (cz - az) * r[0]) / den; return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? t : -1; }

export class AI {
  constructor(g) { this.g = g; this.list = []; this.pctx = {}; this.fair = { gain: 1, decay: 1, speed: 1, app: 1 }; this.catches = []; this.vacEndT = -99; this.tutorialArmed = false; this.admitted = false; }
  nav() { return (this.g.navBy && this.g.navBy[this.g.loop]) || (this.g.loop === 4 ? this.g.navL4 : this.g.nav); }
  forbiddenAt(x, z) { const r = this.g.grid.roomRectAt(x, z); return !!r && (ATN.forbidden.includes(r) || (ATN.forbiddenByLoop[this.g.loop] || []).includes(r)); }
  // the player is somewhere a nurse may not follow this loop, or reading a tape/document overlay (escalation v2 §4.5)
  playerSafe() { const pl = this.g.player; if (this.g.inOverlay) return true; const r = this.g.grid.roomRectAt(pl.pos.x, pl.pos.y); return !!r && (ATN.forbiddenByLoop[this.g.loop] || []).includes(r) && this.g.loop >= 5; }
  // L7 held breath: every nurse goes out, nearest first, 0.4 s apart
  holdBreath() {
    const pl = this.g.player; const L = this.list.filter((a) => a.live && !a.gone).sort((a, b) => Math.hypot(a.pos.x - pl.pos.x, a.pos.z - pl.pos.y) - Math.hypot(b.pos.x - pl.pos.x, b.pos.z - pl.pos.y));
    L.forEach((a, i) => a.flickerOut(i * 0.4)); for (const a of this.list) if (!a.live) { a.gone = true; a.graceT = 1e9; }
    this.grabbing = null; return L.length;
  }
  setLoop(loop) {
    for (const a of this.list) a.dispose(); this.list = []; this.tutorialArmed = false; this.admitted = false; this.catchesLoop = [];
    const LP = this.g.LOOPS[loop]; if (!LP || loop < 5 || loop > 7) return; // escalation v2: loops 1-4 have no Attendants (loop 4's nurse is ghost.js), loop 8 none
    for (const id of LP.attendants) { const def = ATN.who[id]; const route = def && this.g.layout.attendant_routes.find((r) => r.id === (def.route || id)); if (def && route) this.list.push(new Attendant(this, id, def, route, loop)); }
    this.catchesLoop = []; this.fair = { gain: 1, decay: 1, speed: 1, app: 1 };
  }
  // Called the moment V1 (hallway entry) swings open on loop 2+. Places every attendant at the far end, waiting.
  admit() {
    if (this.g.loop < 5 || this.admitted) return;
    this.admitted = true; this.admitT = this.g.runT;
    for (const a of this.list) a.arriveAtFarEnd();
  }
  hideDef(id) { return this.g.layout.hides.find((h) => h.id === id); }
  lkpInHide(p) { for (const h of this.g.layout.hides) { const v = h.volume; if (p.x >= v[0] - 0.05 && p.x <= v[2] + 0.05 && p.z >= v[1] - 0.05 && p.z <= v[3] + 0.05) return h; } return null; }
  occlusion(x, z, a) {
    const g = this.g, room = g.grid.roomRectAt(x, z); const D = g.world.doors;
    if (room === 'AUDC') return D.BTH.angle < 5 ? 0.0 : 0.35;
    if (room === 'AUD') return D.AUD.angle < 5 ? 0.10 : 0.35;
    if (g.player.hide && g.player.hide.kind === 'locker') return 0.6;
    const rid = ['NS', 'LIN']; for (const r of rid) if (room === r) { const ang = D[r].angle; return ang < 1 ? 0.4 : ang < 6 ? 0.7 : ang < 30 ? 0.85 : 1.0; }
    return 1.0;
  }
  micGain(pos) { // hypercardioid capsule when raised: on-axis +12 dB, 15–60° taper, off-axis -8, rear -15
    const pl = this.g.player; if (!pl.mic) return 0; const cam = this.g.camera.position; const f = pl.forward(); const vx = pos.x - cam.x, vz = pos.z - cam.z; const d = Math.hypot(vx, vz) || 1;
    const a = Math.acos(Math.max(-1, Math.min(1, (vx * f.x + vz * f.y) / d))) / D2R; if (a <= 15) return 12; if (a <= 60) return 12 * (1 - (a - 15) / 45); if (a <= 150) return -8; return -15;
  }
  tellBlocked() { return this.g.figures.vacuum || this.g.runT < this.vacEndT + 2.0; }
  noise(ev) { for (const a of this.list) a.hear(ev); }
  grab(a) { if (this.grabbing) return;
    if (a.P.firstGrace && !this.catchesLoop.length && this.g.runT - (this.admitT ?? -1e9) < a.P.firstGrace) { a.set(S.HOLD); a.holdDur = rnd(...a.P.hold); a.s = Math.min(a.s, 0.5); return; } // L5: no catch in the first 30 s after she arrives
    this.grabbing = a; for (const b of this.list) if (b !== a && b.live) b.set(S.HOLD); this.g.onCatch(a); }
  tick(a) { const A = this.g.audio; A.play(A.fromPool('attendant_tick'), { pos: [a.pos.x, 1.6, a.pos.z], gain: -2 }); }
  clinkCluster(a) { const A = this.g.audio; for (let k = 0; k < 3; k++) setTimeout(() => A.play(A.fromPool('attendant_clink'), { pos: [a.pos.x - 0.4, 1.45, a.pos.z], gain: -6 + this.micGain(a.pos) }), k * 180); }
  riserTap(a) { this.g.audio.play('attendant_wrench_tap', { pos: [1.25, 1.2, -15.95], gain: -3 + this.micGain(new THREE.Vector3(1.25, 0, -15.95)) }); }
  creak(d) { if (d._creakT && this.g.runT - d._creakT < 4) return; d._creakT = this.g.runT; this.g.audio.play(this.g.audio.fromPool('door_creak'), { pos: [d.def.hinge[0], 1.2, d.def.hinge[1]], gain: -8 }); }
  board(hung) { this.g.onBoard && this.g.onBoard(hung); }
  resetAll() { this.grabbing = null; for (const a of this.list) { a.reset(false); a.graceT = ATN.grace; } }
  update(dt, pctx) {
    this.pctx = pctx; const fr = this.g._frustum;
    for (const a of this.list) { a.update(dt); a.inFrustum = a.live && fr && fr.intersectsSphere(new THREE.Sphere(new THREE.Vector3(a.pos.x, 0.9, a.pos.z), 0.6)) && a.losShape; }
  }
  // signals for HUD/audio/lighting
  nearest() { let best = null, bd = 1e9; for (const a of this.list) if (a.live) { const d = a.dist ?? 99; if (d < bd) { bd = d; best = a; } } return best ? { a: best, d: bd } : null; }
  anyAlertOnPlayer() { return this.list.some((a) => a.live && (a.state === S.ALERT || a.state === S.APPROACH || a.state === S.STALK_CLOSE) && a.s >= ATN.thresholds.alert); }
  recordCatch(t) { this.catchesLoop.push(t); const recent = this.catchesLoop.filter((x) => t - x < 300); if (recent.length >= 3) { const step = Math.min(2, Math.floor(recent.length / 3)); this.fair = { gain: 1, decay: 1 + 0.10 * step, speed: 1 - 0.15 * step, app: 1 }; } }
}
