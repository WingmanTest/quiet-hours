// Quiet Hours game state: loops 1–7 + epilogue, flags/inventory, seamless seam wrap with preset lerp (Q6),
// exit release (mag-lock + EXIT stutter), interactions, hides, catch -> chk_bed wake, L7 reveal, save.
import * as THREE from 'three';
import { LOOP_LIGHTING_PRESETS } from '../data/presets.js';
import { PLAYER, LOOPS, RELEASE, MEMO, FD_MAGLOCK, NZ, HIDES, INPUT, QA, Q } from './config.js';
import { Player } from './player.js';
import { AI, ATN_STATE as AS } from './ai.js';
import { Figures } from './figures.js';
import { Puzzles } from './puzzles.js';
import { Recorder3D } from './recorder3d.js';
import { Deck3D } from './deck3d.js';
import { Decals } from './decals.js';
import { TapeDeck } from './audio.js';
import { currentObjective, findingsList, syncFindings, addNote } from './objectives.js';
import { QuestGlow } from './questglow.js';
import { Beats } from './beats.js';
import { Ghost } from './ghost.js';
import { dropAFor } from './dropa.js'; // Drop A audio: room reverb, surface footsteps, ambience layers
const D2R = Math.PI / 180;
const SEAM = new THREE.Vector3(6.3, -0.34, -42.3);
const AFTER = { 'T-02': 'L2-04', 'T-03': 'L2-07', 'T-04': 'L3-07', 'T-05': 'L3-06', 'T-06': 'L5-05', 'T-07': 'L6-04' };
const WAKE = ['WU-01', 'WU-02', 'WU-03', 'WU-04'];
export function presetFor(n) {
  if (n <= 7) return LOOP_LIGHTING_PRESETS[n];
  return LOOP_LIGHTING_PRESETS[8] || LOOP_LIGHTING_PRESETS[7]; // Loop 8 epilogue preset lives in data/presets.js (L8_morning)
}
// numbers lerp; colours lerp; other strings snap to B (Q6: snap strings, lerp numbers during the 1.6 s SD latch)
function lerpPreset(A, B, t) {
  if (typeof A === 'number' && typeof B === 'number') return A + (B - A) * t;
  if (typeof A === 'string' && typeof B === 'string' && /^#[0-9a-f]{6}$/i.test(A) && /^#[0-9a-f]{6}$/i.test(B)) return '#' + new THREE.Color(A).lerp(new THREE.Color(B), t).getHexString();
  if (Array.isArray(A) && Array.isArray(B) && A.length === B.length) return B.map((b, i) => lerpPreset(A[i], b, t));
  if (A && B && typeof A === 'object' && typeof B === 'object' && !Array.isArray(B)) { const o = {}; for (const k of Object.keys(B)) o[k] = k in A ? lerpPreset(A[k], B[k], t) : B[k]; return o; }
  return B;
}
export class Game {
  constructor({ eng, audio, hud, input }) {
    Object.assign(this, { eng, audio, hud, input }); this.scene = eng.scene; this.camera = eng.camera; this.grid = eng.grid; this.world = eng.world; this.lighting = eng.lighting; this.assets = eng.assets; this.layout = eng.layout; this.nav = eng.nav; this.navL4 = eng.navL4; this.navBy = eng.navBy; this.LOOPS = LOOPS;
    this.player = new Player(this); this.ai = new AI(this); this.figures = new Figures(this); this.decals = new Decals(this.world, this.assets); this.puzzles = new Puzzles(this); this.rec3d = new Recorder3D(this); this.deck3d = new Deck3D(this); this.questGlow = new QuestGlow(this);
    this.beats = new Beats(this); this.ghost = new Ghost(this); this.vacUntil = 0; // escalation v2: loop 2-4 environment beats, loop 4 translucent nurse
    this.onGhostGone = (why) => { this.beats.ghostGone(); if (why === 'look' || why === 'beam' || why === 'near') this.after(0.9, () => this.say('L4-04', { pri: 2, onended: () => this.say('L4-05', { pri: 2 }) })); }; // L4-04 "...She was right there." only right after a real sighting flicker-out; L4-05 "Her eyes. ...They're crying ink." follows it (never from the key-ring lift)
    this.decks = { AB: new TapeDeck(audio, { pos: [2.0, 0.9, -11.3] }), NS: new TapeDeck(audio, { pos: [-2.05, 0.9, -9.3] }), dict: new TapeDeck(audio, {}) };
    this.ctxFlags = {}; this.voQ = []; this.ambQ = []; this.voCur = null; this.voSeen = new Set(); this.voLastById = {}; this.voLastEnd = -99; this.voNextAt = 0; this.lastAmbT = -99; this.entered = false; this.corrT = 0; this.runT = 0; this.loopT = 0; this.mode = 'idle'; this.vu = -20; this.vuT = -20; this.inOverlay = false; this.interactLockUntil = 0; this.timers = [];
    this._frustum = new THREE.Frustum(); this._pm = new THREE.Matrix4();
    this.save = this.freshSave();
    audio.setEchoSource(() => this.echoPos()); audio.subs = hud.subs;
    this.ai.onState = (a, st) => this.onAtnState(a, st); this.ai.onPager = (a) => { if (this.loop === 1 && this.ai.list.length) this.amb('S1-15', 'f_S1_15'); if (this.loop === 6 && this.entered && this.corrT > 25) this.amb('L6-02', 'f_L6_02'); };
    this.ai.onBeam = (a) => { if (a.linger > 0.4) this.amb('S1-16', 'f_S1_16'); };
    this.ai.onTutorialDone = () => {}; this.onBoard = (hung) => this.setBoardRing(hung);
    this.figures.g = this; this.onFigure = (ev, f, seen) => this.figureEvent(ev, f, seen);
    this.inter = []; this._buildInteractables(); this.ringMesh = null; this.proxMap = [null, null, null, null]; this.proxHold = null; this.ringHold = 0; hud.onProx = (i, ph) => this.onProx(i, ph);
    this.menuOpen = false; this.objArmed = false; this.objPend = null; this.objPendT = 0; this.objSeen = null; hud.onMenu = (open) => (open ? this.openMenu() : this.closeMenu()); hud.onNewGame = () => this.restartFromBeginning(); hud.onDevLoop = (n) => this.devJumpLoop(n); // DEV (temporary)
    dropAFor(this); // Drop A audio (created up front so the first footstep already uses its floor surface)
  }
  freshSave() { return { v: 1, loop: 1, f: {}, inv: {}, puz: { deck_AB: { ips: 15, vari: 0, drift: -(0.01 + Math.random() * 0.02), head: 0, reel: 'DEMO-HB' }, deck_NS: { ips: 7.5, route: 'speaker', reel: null, head: 0, swapped: false } }, samples: [], sightings: [], sub4k: false, catches: 0, wake: 0, runT: 0, ng: false, doors: {} }; }
  get loop() { return this.save.loop; }
  // ------------------------------------------------------------------ VO manager: ONE voice, priority queue, dedupe, breathing gap
  // pri 3 = critical beats (catch/wake, L7, epilogue) · pri 2 = story / direct responses · pri 1 = ambient & inspect barks (dropped, never stacked)
  get voBusy() { return !!this.voCur; }
  voReset() { this.voQ.length = 0; this.ambQ.length = 0; this.voCur = null; this.audio.stopVo(0.015); this.voNextAt = this.runT; }
  say(id, opts = {}) {
    const rej = () => { if (opts.onended) setTimeout(() => opts.onended(), 0); return false; };
    if (!this.audio.cue(id)) return rej();
    const pri = opts.pri ?? 2;
    if (opts.interrupt) { this.voQ = this.voQ.filter((q) => q.pri >= 3); this.audio.stopVo(0.015); this.voCur = null; this.voNextAt = this.runT; }
    else {
      if (!opts.ng && !opts.repeat && this.voSeen.has(id)) return rej();
      if (opts.repeat && this.runT - (this.voLastById[id] ?? -99) < 20) return rej();
      if (this.voCur && this.voCur.id === id) return rej();
      if (this.voQ.some((q) => q.id === id)) return rej();
      if (pri <= 1 && (this.voCur || this.voQ.length || this.runT - this.voLastEnd < 7)) return false;
      const cap = pri >= 3 ? 3 : 2;
      if (this.voQ.length >= cap) {
        let lo = 0; for (let i = 1; i < this.voQ.length; i++) if (this.voQ[i].pri <= this.voQ[lo].pri) lo = i;
        if (this.voQ[lo].pri >= pri) return rej();
        const dropped = this.voQ.splice(lo, 1)[0]; if (dropped.opts.onended) setTimeout(() => dropped.opts.onended(), 0);
      }
    }
    const e = { id, opts, pri }; let at = this.voQ.length; while (at > 0 && this.voQ[at - 1].pri < pri) at--; this.voQ.splice(at, 0, e);
    this.voSeen.add(id); if (opts.repeat) this.voLastById[id] = this.runT;
    return true;
  }
  queueSay(id) { return this.say(id); }
  // set the flag only when the line was actually accepted (a tap on a clue while she is mid-sentence just stays available)
  bark(key, id, pri = 1) { if (this.save.f[key]) return false; if (this.say(id, { pri })) { this.save.f[key] = true; return true; } return false; }
  // ambient trigger that must not be lost: waits (max 40 s) until the voice is idle and the 7 s ambient cooldown has passed
  amb(id, key) { if ((key && this.save.f[key]) || this.ambQ.some((q) => q.id === id)) return; this.ambQ.push({ id, key, t: this.runT }); }
  _voTick() {
    if (this.voCur) {
      const c = this.audio.cue(this.voCur.id); if (this.runT - this.voCur.t0 > ((c && c.duration_sec) || 6) + 5) { this.audio.stopVo(0.02); this._voDone(this.voCur); }
      return;
    }
    if (!this.audio.ctx) return;
    for (let i = this.ambQ.length - 1; i >= 0; i--) if (this.runT - this.ambQ[i].t > 40) this.ambQ.splice(i, 1);
    if (this.ambQ.length && this.entered && !this.voQ.length && this.runT - this.voLastEnd >= 7 && this.runT - this.lastAmbT >= 7) {
      const q = this.ambQ[0]; if (this.say(q.id, { pri: 1 })) { this.ambQ.shift(); if (q.key) this.save.f[q.key] = true; this.lastAmbT = this.runT; }
    }
    if (!this.voQ.length || this.runT < this.voNextAt) return;
    const e = this.voQ[0]; if (e.opts.memo || (this.loop === 4 && e.opts.memo)) this.noise('nz_memo');
    const cur = { id: e.id, opts: e.opts, pri: e.pri, t0: this.runT };
    const h = this.audio.say(e.id, { gain: e.opts.gain, interrupt: false, onended: () => { if (this.voCur === cur) this._voDone(cur); } });
    if (!h) { this.voNextAt = this.runT + 0.4; e.fail = (e.fail || 0) + 1; if (e.fail > 10) { this.voQ.shift(); if (e.opts.onended) e.opts.onended(); } return; }
    this.voQ.shift(); this.voCur = cur;
  }
  _voDone(cur) {
    this.voCur = null; this.voLastEnd = this.runT; this.voNextAt = this.runT + 1.4; // breathing gap
    if (cur.opts.onended) try { cur.opts.onended(); } catch (e) { console.warn(e); }
    if (this.save.ng && !cur.opts.ng && this.audio.cue(cur.id + '_ng')) this.say(cur.id + '_ng', { ng: true, pri: cur.pri });
  }
  tapeId(id) { return this.save.sub4k && this.audio.cue(id + '_sub4k') ? id + '_sub4k' : id; }
  after(sec, fn) { this.timers.push({ t: this.runT + sec, fn }); }
  // ------------------------------------------------------------------ noise + VU
  noise(type, x, z) { const N = NZ[type]; if (!N) return; if (x === undefined) { x = this.player.pos.x; z = this.player.pos.y; } if (this.entered) this.ai.noise({ type, x, z, r: type === 'nz_memo' && this.loop === 4 ? 1.0 : N.r, imp: N.imp, cls: N.cls }); this.vuT = Math.max(this.vuT, N.vu); if (N.cls === 'loud') this.lastLoud = { t: this.runT, x, z }; }
  noiseCont(type, x, z, dt) { const N = NZ[type]; if (this.entered) this.ai.noise({ type, x, z, r: N.r, imp: N.imp, cls: N.cls, cont: true, dt }); this.vuT = Math.max(this.vuT, N.vu); this.speakerT = this.runT; }
  echoPos() { // splice echo comes from an active figure placement in this loop (scene1 §4); else from the deep end
    if (this.save.f.f_echoes_retired) return null; let best = null, bd = 1e9; const c = this.camera.position;
    for (const f of this.figures.list) if (f.loop === this.loop && f.state === 'active') { const d = f.real.distanceTo(c); if (d < bd) { bd = d; best = f; } }
    if (best) return [best.real.x, 1.4, best.real.z];
    if (this.loop === 1 && this.figures.byId.fig_bg_corrB_1_1.state !== 'consumed') return [0.3, 1.4, -21.0];
    return null;
  }
  // ------------------------------------------------------------------ start / loops
  async start(save) {
    if (save) this.save = save; this.save.loop = this.save.loop || 1; this.mode = 'play'; this.hud.show(true); this.objSeen = this.save.objSeen || null;
    this.enterLoop(this.save.loop, true);
  }
  enterLoop(n, fresh = false) {
    const S = this.save; S.loop = n; this.loopT = 0; this.world.applyLoop(n); this.eng.applyPreset(presetFor(n), n); this.lighting.overrides.exitFlicker = S.f['f_release_L' + n] ? 1 : -1;
    this.entered = false; this.corrT = 0; this.voSeen = new Set(); this.ambQ.length = 0; this.figures.resetLoop(n); this.ai.setLoop(n); this.decals.clearLive(); this.ctxFlags = {}; this.ai.tutorialArmed = false; this.setBoardRing(false); this.beats.enterLoop(n); this.ghost.enterLoop(n);
    this.lighting.overrides.fx2Only = (n === 7); if (n === 7) S.sub4k = true;
    this.objArmed = false; this.objPend = null;
    this._applyLoopProps(n); this.loopArmed = !!S.f['f_release_L' + n] && n < 8; this.sd = { latched: false, t: 0 }; this.fdOpened = false; this.l7 = null;
    if (fresh) { this.player.setPose(0, 1.75, 0); this.player.floorY = 0; }
    this._exitSign(S.f['f_release_L' + n] ? 0.9 : 0);
    if (n === 1 && fresh && !S.f.f_spawned) { S.f.f_spawned = true; this.world.setDoor('S0', 70, true); this.after(0.4, () => { this.world.setDoor('S0', 0); this.after(0.8, () => this.audio.play('door_latch', { pos: [0, 1.1, 2.75], gain: -2 })); }); this.after(3.0, () => this.say('S1-02')); }
    if (n === 8) { this.world.setTally(11); this.tallyPending = true; }
    this.persist();
  }
  _applyLoopProps(n) {
    const S = this.save, W = this.world, A = W.anchors;
    const ns = S.puz.deck_NS; if (A.reel_ns) A.reel_ns.visible = !!ns.reel && (n === 2 || n === 3);
    if (n === 2 && ns.reel === 'JL-11') ns.reel = 'TH-11';
    this._rackSlots();
    // Loop 6: AB door cracked 5 cm, lights out; Loop 7 grille/padlock reset unless opened
    if (A.padlock) A.padlock.visible = !(n >= 7 && S.f.f_padlock_open);
    if (n === 7 && S.f.f_grille_open) W.setGrille(1);
    // L5 bare prints and burn are decal/preset driven; cabinet + drawer state
  }
  _exitSign(level) { for (const m of this.world.exitMats || []) { m.emissive = m.emissive || new THREE.Color(); m.emissive.set('#b4231c'); m.emissiveIntensity = level * 3.0; m.color && m.color.set(level > 0.05 ? '#5a1612' : '#1c1414'); } }
  checkRelease() {
    const n = this.loop, S = this.save; if (n >= 8 || S.f['f_release_L' + n]) return;
    if (!RELEASE[n](S.f, S.inv)) return;
    S.f['f_release_L' + n] = true; this.loopArmed = true; this.releaseT = this.runT;
    this.audio.play('maglock_release', { pos: FD_MAGLOCK.slice(), gain: 0 });
    this.persist();
  }
  tapeHeard(id) { const k = 'f_tape_' + id + '_played'; if (this.save.f[k]) return; this.save.f[k] = true; if (AFTER[id]) this.afterTape = AFTER[id]; this.checkRelease(); }
  panelUnmute() {
    const S = this.save; if (S.f.f_panel_unmuted) return; S.f.f_panel_unmuted = true; const p = [-3.4, 1.35, -10.15];
    this.audio.play('fire_panel_mute', { pos: p, gain: -2 }); this.after(0.5, () => this.audio.play('fire_panel_printer', { pos: p, gain: -4 }));
    this.after(1.5, () => this.say('L6-05', { pri: 2 })); this.audio.forceEcho('fire_panel_mute', this.echoPos() || [0.3, 1.4, -21]);
    this.lighting.overrides.panelAmber = 0.4; this.checkRelease();
  }
  setBoardRing(on) {
    if (!this.ringMesh) { this.ringMesh = this.assets.inst('key_ring_obs', {}); this.ringMesh.position.set(-5.13, 1.42, -8.6); this.ringMesh.rotation.y = Math.PI / 2; this.scene.add(this.ringMesh); }
    this.ringMesh.visible = !!on; this.ringOnBoard = !!on;
  }
  // ------------------------------------------------------------------ interactables
  _buildInteractables() {
    const I = (o) => this.inter.push(Object.assign({ r: 0.35, reach: INPUT.tap.reach, when: () => true, usable: () => true }, o));
    const L = () => this.loop, F = () => this.save.f, inv = () => this.save.inv;
    // doors
    // doors: the anchor is the actual lever/handle point (follows the swinging leaf); a tap anywhere on the leaf counts (ray vs leaf plane)
    for (const id of ['NS', 'AUD', 'LIN', 'BTH', 'UT', 'FD', 'S0', 'V1', 'SD', 'V1A', 'D9', 'TR9']) I({ id: 'door_' + id, door: id, r: 0.45, reach: 2.0, pos: () => this.doorGeo(id).handle, usable: () => this.doorUsable(id), tap: () => this.tapDoor(id) });
    for (const sd of this.layout.sealed_doors) I({ id: 'sealed_' + sd.id, r: 0.5, reach: 2.0, usable: () => false, pos: () => [sd.side === 'W' ? -1.42 : 1.42, 1.1, sd.pos[1]], tap: () => this.rattle([sd.side === 'W' ? -1.42 : 1.42, 1.1, sd.pos[1]]) });
    // hide spots (gurney lees, linen closet, lockers); dark alcoves are automatic (hold still)
    for (const h of this.layout.hides) {
      if (h.kind === 'dark') continue; const P = HIDES.phys[h.id]; const v = h.volume; const cx = (v[0] + v[2]) / 2, cz = (v[1] + v[3]) / 2; const y = P.kind === 'locker' ? 1.2 : P.kind === 'closet' ? 1.15 : 0.8;
      const ax = P.kind === 'locker' ? -1.42 : cx;
      I({ id: 'hide_' + h.id, hide: h.id, r: 0.45, reach: P.kind === 'locker' ? 1.5 : 1.7, pos: () => [ax, y, cz], usable: () => !this.player.hide && this.canUse(h), tap: () => this.toggleHide(h.id) });
    }
    I({ id: 'unhide', screen: true, reach: 99, pos: () => [0, 0, 0], usable: () => !!(this.player.hide && this.player.hide.phys), tap: () => this.exitHide() });
    // L1
    I({ id: 'cal', pos: () => [2.28, 1.04, -12.52], r: 0.45, pr: 2.2, reach: 2.6, cone: 62, when: () => L() === 1 || !F().f_cal_sample_taken, tap: () => this.puzzles.open('cal', { focus: { pos: [1.62, 1.48, -12.52], yaw: -90, pitch: -8 } }) });
    I({ id: 'surveyor', pos: () => [-1.9, 0.85, -9.75], when: () => L() === 1, tap: () => this.puzzles.open('surveyor', { focus: { pos: [-1.25, 1.45, -9.75], yaw: 90, pitch: -38 } }) });
    I({ id: 'board', pos: () => [-1.38, 1.6, -1.8], r: 0.4, tap: () => { const n = this.loop >= 8 ? 12 : 11; this.read(['SUBJECTS ON WING: ' + n, 'chalk · 38 years of dust'], true); this.bark('f_S1_01b', 'S1-01b'); } });
    I({ id: 'gown', pos: () => [2.66, 1.35, -4.62], when: () => L() <= 5, tap: () => { this.read(['VANE INST. / SLEEP STUDY', '19-11-88 / SUBJ. 04-B'], true); if (L() === 3) this.bark('f_L3_03', 'L3-03'); else if (this.bark('f_S1_04', 'S1-04')) this.say('S1-04b', { pri: 2 }); } });
    I({ id: 'smear', pos: () => [1.4, 1.1, -4.98], r: 0.3, tap: () => { this.bark('f_S1_05', 'S1-05'); } });
    I({ id: 'height', pos: () => [1.5, 1.44, -3.9], r: 0.3, when: () => L() >= 3, tap: () => { this.read(['T.L.  11', 'J.L.  11 — a centimetre taller'], true); this.bark('f_L3_02', 'L3-02'); } });
    I({ id: 'roster', pos: () => [-1.85, 0.8, -10.12], r: 0.3, tap: () => this.read(['ROSTER · EAST WING · 19-11-88', 'twelve names · Subj. 01 – 12', 'J. LIND, 11 · T. LIND, 11'], true) });
    I({ id: 'plate', pos: () => [-1.4, 1.65, -20.1], r: 0.35, tap: () => { if (L() >= 7 && F().f_padlock_open && !F().f_grille_open) return this.puzzles.open('grille', { focus: { pos: [-0.5, 1.5, -20.1], yaw: 90, pitch: -6 } }); this.read(['OBSERVATION NINE', 'AUTHORISED STAFF ONLY'], false); this.bark('f_S1_13', 'S1-13'); } });
    I({ id: 'grille', pos: () => [-1.4, 1.1, -20.4], r: 0.45, when: () => L() >= 7 && F().f_padlock_open && !F().f_grille_open, usable: () => true, tap: () => this.puzzles.open('grille', { focus: { pos: [-0.5, 1.5, -20.1], yaw: 90, pitch: -6 } }) });
    I({ id: 'padlock', pos: () => [-1.38, 1.05, -19.4], r: 0.3, when: () => !F().f_padlock_open, usable: () => this.loop >= 7 && !!inv().itm_key_ring_obs, tap: () => this.tapPadlock() });
    I({ id: 'bolt', pos: () => { const p = this.world.anchors.bolt.position; return [p.x, p.y, p.z]; }, r: 0.3, when: () => !F().f_bolt_open, usable: () => this.loop >= 7 && !!this.l7 && this.l7.act >= 5, tap: () => this.tapBolt() });
    // L2 / L3 decks
    I({ id: 'deckAB', pos: () => [2.0, 0.95, -11.3], r: 0.7, pr: 2.2, reach: 2.6, cone: 62, when: () => L() === 2, tap: () => this.puzzles.open('deck', { which: 'AB', focus: { pos: [2.0, 1.5, -12.05], yaw: 0, pitch: -38 } }) });
    // Once this loop's reel is on the desk deck the rack is empty: no ring on it, and a tap falls through to the outlined deck.
    I({ id: 'rack', pos: () => [-3.0, 1.05, -7.3], r: 0.5, reach: 2.4, when: () => L() === 2 || L() === 3, usable: () => this.save.puz.deck_NS.reel !== (L() === 2 ? 'TH-11' : 'JL-11'), tap: () => this.takeReel() });
    I({ id: 'deckNS', pos: () => [-2.05, 0.9, -9.3], r: 0.35, usable: () => !!this.save.puz.deck_NS.reel, when: () => (L() === 2 || L() === 3), tap: () => { if (!this.save.puz.deck_NS.reel) { this.say('TH-01', { pri: 1, repeat: true }); return; } this.puzzles.open('deck', { which: 'NS', focus: { pos: [-1.35, 1.5, -9.3], yaw: 90, pitch: -40 } }); } });
    I({ id: 't05la', pos: () => [2.6, 1.02, -4.15], r: 0.3, when: () => L() === 3, tap: () => this.puzzles.open('dicta', { tape: 'T-05' }) });
    I({ id: 't05ab', pos: () => [3.15, 0.8, -11.2], r: 0.3, when: () => L() === 4, tap: () => this.puzzles.open('dicta', { tape: 'T-05' }) });
    // L4 key board (hold-to-lift handled in update), L5 cabinet, L6 drawer + panel
    I({ id: 'ring', pos: () => [-5.13, 1.42, -8.6], r: 0.3, when: () => L() === 4 && this.ringOnBoard, usable: () => !this.save.inv.itm_key_ring_obs, hold: true, tap: () => {} });
    I({ id: 'cabinet', pos: () => [-4.6, 0.9, -10.0], r: 0.45, usable: () => !!this.save.inv.itm_key_ring_obs && this.loop >= 5, tap: () => this.tapCabinet() });
    I({ id: 'drawer', pos: () => [2.5, 0.85, -11.1], r: 0.35, when: () => L() >= 6, usable: () => this.loop >= 6 && !!this.save.inv.itm_key_ring_obs, tap: () => this.tapDrawer() });
    I({ id: 'panel', pos: () => [-3.4, 1.35, -10.15], r: 0.35, usable: () => this.loop >= 6 || !!F().f_panel_unmuted, tap: () => { if (L() === 6 || F().f_panel_unmuted) this.puzzles.open('panel', { focus: { pos: [-3.4, 1.5, -9.4], yaw: 0, pitch: -8 } }); else this.read(['FIRE PANEL · NIGHT MUTE', 'key switch: MUTE'], false); } });
  }
  doorGeo(id) {
    const d = this.world.doors[id]; if (!d) return { handle: [0, -50, 0], hinge: [0, 0], end: [0, 0], dir: [1, 0], y: 0, width: 1 };
    const c = d.def.closed_dir, sw = d.def.swing_dir, a = d.angle * D2R, dx = c[0] * Math.cos(a) + sw[0] * Math.sin(a), dz = c[1] * Math.cos(a) + sw[1] * Math.sin(a);
    const hx = d.def.hinge[0], hz = d.def.hinge[1], lx = Math.max(0.5, d.width - 0.11), y = d.y || 0;
    let nx = -dz, nz = dx; const px = this.player.pos.x - (hx + dx * lx), pz = this.player.pos.y - (hz + dz * lx); if (nx * px + nz * pz < 0) { nx = -nx; nz = -nz; }
    return { handle: [hx + dx * lx + nx * 0.07, y + 1.0, hz + dz * lx + nz * 0.07], hinge: [hx, hz], end: [hx + dx * d.width, hz + dz * d.width], dir: [dx, dz], y, width: d.width, seg: d.seg };
  }
  doorCentre(id) { return this.doorGeo(id).handle; }
  doorUsable(id) {
    const n = this.loop, S = this.save, d = this.world.doors[id]; if (!d) return false; const open = d.angle > 20;
    switch (id) {
      case 'UT': case 'V1A': case 'S0': case 'D9': return false;
      case 'TR9': return false; // Rev 2.1: sealed in every loop, never usable
      case 'BTH': return n >= 4;
      case 'FD': return !open && (n >= 8 || !!S.f['f_release_L' + n]);
      case 'V1': case 'SD': return !open;
      default: return n < 7; // NS / AUD / LIN: stay shut (rattle) from Loop 7
    }
  }
  rattle(p) { this.audio.play(this.audio.fromPool('door_locked_rattle'), { pos: p, gain: -4, own: true }); this.noise('nz_door_soft', p[0], p[2]); }
  read(lines, paper) { if (lines && lines[0]) addNote(this, String(lines[0]).split(':')[0], String(lines[0]).split(':')[0]); this.puzzles.open('read', { lines, paper }); if (!this.save.f.f_TH01) { this.save.f.f_TH01 = true; } }
  tapDoor(id) {
    const W = this.world, d = W.doors[id], S = this.save, n = this.loop; const p = this.doorCentre(id);
    if (id === 'TR9') return; // sealed in every loop: no interaction, no rattle
    if (id === 'UT' || id === 'V1A' || (id === 'D9')) return this.rattle(p);
    if (id === 'BTH' && n < 4) return this.rattle(p);
    if (n >= 7 && (id === 'NS' || id === 'AUD' || id === 'LIN')) return this.rattle(p);
    if (id === 'S0') { if (d.angle > 3) { W.setDoor('S0', 0); this.after(0.6, () => this.audio.play('door_latch', { pos: p, gain: -4, own: true })); return; } return this.rattle(p); }
    if (id === 'FD') {
      if (n >= 8) { if (!this.fdOpened) { this.fdOpened = true; W.setDoor('FD', 85); this.audio.play('door_creak_2', { pos: p, gain: -6 }); this.say('E-00', { pri: 3 }); this.after(5, () => this.say('E-01', { pri: 3 })); this.after(18, () => this.say('E-02', { pri: 3 })); this.after(36, () => this.say('E-03', { pri: 3 })); } return; }
      if (!S.f['f_release_L' + n]) return this.rattle(p);
      if (d.angle < 20) { W.setDoor('FD', 85); this.fdOpened = true; this.audio.play(this.audio.fromPool('door_creak'), { pos: p, gain: -6, own: true }); this.noise('nz_door_soft'); if (n === 1 && !S.f.f_S1_17) { S.f.f_S1_17 = true; /* S1-17 ('Let's see what's out there.') cut by the user (build 31): no line, no subtitle */ } }
      return;
    }
    if (id === 'SD') { if (d.angle < 20) { W.setDoor('SD', 80); this.sd = { latched: false, t: 0, closing: false }; this.audio.play('door_creak_1', { pos: p, gain: -6, own: true }); } return; }
    const open = d.angle < 70; const tgt = open ? (id === 'V1' ? 85 : 90) : 0; // closed or only ajar: swing it fully open; fully open: close it
    W.setDoor(id, tgt); this.save.doors[id] = tgt;
    this.audio.play(open ? this.audio.fromPool('door_creak') : 'door_latch', { pos: p, gain: -6, own: true }); this.noise('nz_door_soft');
    if (!open && id === 'NS' && n === 1 && !S.f.f_S1_11) { S.f.f_S1_11 = true; this.after(1.2, () => { this.audio.play('room9_bolt_close', { pos: [-1.38, 0.9, -18.3], gain: -6 }); this.boltEchoT = this.runT; }); this.after(2.8, () => this.say('S1-11', { pri: 2 })); }
    if (!open && id === 'V1') this.v1Closed = true;
  }
  _rackSlots() { // the reel mounted on the desk deck leaves an empty slot on the rack, so a tap visibly takes it
    const rack = this.world.anchors.rack, ns = this.save.puz.deck_NS, n = this.loop; if (!rack) return;
    const out = (n === 2 || n === 3) ? ns.reel : null;
    rack.traverse((o) => { const m = /^slot_(T03|T04)_/.exec(o.name || ''); if (!m) return; o.visible = !((m[1] === 'T03' && out === 'TH-11') || (m[1] === 'T04' && out === 'JL-11')); });
  }
  takeReel() {
    const ns = this.save.puz.deck_NS, n = this.loop; const want = n === 2 ? 'TH-11' : 'JL-11'; if (ns.reel === want) { this.say('TH-01', { pri: 1, repeat: true }); return; }
    ns.reel = want; ns.head = 0; ns.swapped = false; ns.revPlays = 0; this.world.anchors.reel_ns.visible = true; this._rackSlots(); this.audio.play('reel_swap', { pos: [-3.0, 1.1, -7.25], gain: -8 }); this.decks.NS.cueId = null;
  }
  tapCabinet() {
    const n = this.loop, S = this.save; if (!S.inv.itm_key_ring_obs) return this.rattle([-4.6, 1.0, -10.0]);
    if (n < 5) { this.audio.play('key_resist', { pos: [-4.6, 1.0, -10.0], gain: -4 }); return; }
    if (!S.f.f_cabinet_open) { S.f.f_cabinet_open = true; this.audio.play('keyring_pickup', { pos: [-4.6, 1.0, -10.0], gain: -6 }); this.ctxFlags.cabinetOpen = true; }
    this.ctxFlags.cabinetOpen = true; const ov = this.puzzles.open('cabinet', { focus: { pos: [-4.6, 1.5, -9.2], yaw: 0, pitch: -28 } });
    ov.close = () => { this.ctxFlags.cabinetOpen = false; if (!S.f.f_C5) { S.f.f_C5 = true; this.after(0.8, () => this.audio.forceEcho('room9_bolt_close', [-1.38, 0.9, -18.3])); } };
  }
  tapDrawer() {
    const n = this.loop, S = this.save; if (!S.inv.itm_key_ring_obs) return;
    if (n < 6) { this.audio.play('key_resist', { pos: [2.3, 0.82, -11.1], gain: -4 }); return; }
    if (!S.f.f_drawer_open) { S.f.f_drawer_open = true; this.audio.play('keyring_pickup', { pos: [2.3, 0.82, -11.1], gain: -6 }); }
    this.puzzles.open('dicta', { tape: 'T-07' });
  }
  tapPadlock() {
    const n = this.loop, S = this.save, p = [-1.38, 1.05, -19.4];
    if (!S.inv.itm_key_ring_obs) { this.rattle(p); this.bark('f_S1_13b', 'S1-13b'); return; }
    if (n === 4) { this.audio.play('key_resist', { pos: p, gain: -4 }); return; }
    if (n === 5) { this.audio.play('key_resist', { pos: p, gain: -2 }); this.bark('f_obs_tried_L5', 'L5-07'); return; }
    if (n === 6) { this.audio.play('key_resist', { pos: p, gain: -2 }); this.bark('f_L6_06', 'L6-06'); return; }
    S.f.f_padlock_open = true; this.audio.play('padlock_unlock', { pos: p, gain: -2, own: true }); this.world.anchors.padlock.visible = false; this.say('L7-01b', { pri: 3 });
  }
  tapBolt() {
    const S = this.save; if (this.loop < 7) { this.audio.play('door_locked_rattle_1', { pos: [-1.38, 0.9, -18.3], gain: -8 }); return; }
    if (!this.l7 || this.l7.act < 5) return; this.player.eyeOverride = PLAYER.eyeCrouch;
    const ov = this.puzzles.open('bolt', { focus: { pos: [-0.75, 0.95, -18.3], yaw: 90, pitch: -4 } }); const oc = ov.close.bind(ov); ov.close = () => { oc(); this.player.eyeOverride = null; };
  }
  boltOpen() {
    const S = this.save; if (S.f.f_bolt_open) return; S.f.f_bolt_open = true; const p = [-1.38, 0.9, -18.3];
    this.audio.play('r9_bolt_chunk', { pos: p, gain: -1 }); this.after(0.186, () => this.audio.play('r9_bolt_clack', { pos: p, gain: -1 }));
    this.after(0.9, () => { this.world.setDoor('D9', 80); this.audio.play('door_creak_2', { pos: p, gain: -6 }); });
    this.after(1.6, () => this.say('L7-10', { pri: 3, onended: () => { this.audio.forceEcho('L7-10', [-3.6, 1.4, -20.2]); this.after(2.6, () => { S.f.f_echoes_retired = true; this.audio.echoesRetired = true; }); } }));
    if (this.t08) { const h = this.t08; this.after(3, () => h.stop(2.5)); this.t08 = null; }
    this.ctxFlags.revealFig = false; this.figures.forceConsume('fig_bg_corrB_7_1'); if (this.ownRefl) { this.ownRefl.visible = false; }
    // epilogue: loop 8, disarmed, board -> 12 when out of frustum, FD opens onto the east stair
    S.loop = 8; this.loopArmed = false; this.tallyPending = true; this.player.speedCap = 99; this.player.lookMul = 1; this.l7.act = 6;
    this.after(4, () => { this.eng.applyPreset(presetFor(8), 8); this._exitSign(0); }); this.persist();
  }
  l7SubOff() { // act 4: the route switches at the next T-08 loop boundary so 08.4 s is always heard whole
    if (!this.l7 || this.l7.subOff) return; this.l7.subOff = true; this.save.sub4k = false; this._t08Switch();
  }
  // ------------------------------------------------------------------ hides
  hideAt(x, z) { for (const h of this.layout.hides) { const v = h.volume; if (x >= v[0] - 0.15 && x <= v[2] + 0.15 && z >= v[1] - 0.15 && z <= v[3] + 0.15) return h; } return null; }
  canUse(h) {
    if (this.loop < 5) return false; // escalation v2: nothing hunts you before loop 5, so nothing to hide from (and no closet/alcove can ever hold you)
    if (h.kind === 'dark') return true; const P = HIDES.phys[h.id]; if (!P) return false;
    if (P.kind === 'gurney') { const G = this.world.gurneys[P.gurney]; return !!(G && G.o.visible); }
    if (P.kind === 'closet') { const d = this.world.doors.LIN; return d && d.angle >= P.doorMin; }
    return true;
  }
  toggleHide(id) {
    const pl = this.player; if (pl.hide) return this.exitHide();
    const h = id ? this.layout.hides.find((q) => q.id === id) : this.hideAt(pl.pos.x, pl.pos.y); if (!h || h.kind === 'dark' || !this.canUse(h)) return false;
    if (Math.hypot(pl.pos.x - h.pose[0], pl.pos.y - h.pose[1]) > 1.6) return false;
    const P = HIDES.phys[h.id]; const near = this.ai.list.some((a) => a.live && a.sawT != null && this.runT - a.sawT < HIDES.compromisedWindow && a.s > 0.3);
    pl.locked = true; this.glideTo(h.pose[0], h.pose[1], h.yaw_deg, P.eye, P.enter);
    this.noise(P.kind === 'locker' ? 'nz_hide_locker' : P.kind === 'closet' ? 'nz_hide_closet' : 'nz_hide_gurney');
    if (P.kind === 'locker') { this.world.setDoor(P.room, 75); this.audio.play('locker_enter', { pos: [h.pose[0], 1.2, h.pose[1]], gain: -6, own: true }); }
    this.after(P.enter, () => {
      this.glide = null; pl.override = null; pl.pos.set(h.pose[0], h.pose[1]); pl.yaw = h.yaw_deg * D2R; pl.pitch = 0;
      pl.hide = { t0: this.runT, id: h.id, kind: P.kind, phys: true, eye: P.eye, pos: [h.pose[0], h.pose[1]], gurney: P.gurney }; pl.hideCompromised = near;
      if (P.yawClamp) pl.yawClamp = [h.yaw_deg * D2R, P.yawClamp * D2R]; pl.pitchClamp = P.pitchClamp ? [-P.pitchClamp * D2R, P.pitchClamp * D2R] : null; // [min,max] (was a bare number -> NaN pitch -> black screen while hidden)
      if (P.kind === 'locker') this.world.setDoor(P.room, 4);
      this.hud.setGlyph('crouch', true);
    });
    return true;
  }
  exitHide() {
    const pl = this.player, h = pl.hide; if (!h) return; const P = HIDES.phys[h.id];
    if (P && P.kind === 'locker') { this.world.setDoor(P.room, 75); this.audio.play('locker_exit', { pos: [h.pos[0], 1.2, h.pos[1]], gain: -6, own: true }); this.after(1.2, () => this.world.setDoor(P.room, 0)); pl.pos.set(h.pos[0] + 0.55, h.pos[1]); }
    else if (P && P.kind === 'gurney') pl.pos.set(h.pos[0] + 0.5, h.pos[1]);
    pl.hide = null; pl.hideCompromised = false; pl.yawClamp = null; pl.pitchClamp = null; pl.locked = this.mode !== 'play' || (this.l7 && this.l7.act >= 2 && this.l7.act < 5); pl.crouch = false; this.hud.setGlyph('crouch', false);
    this.noise('nz_cloth_turn');
  }
  // ------------------------------------------------------------------ catch -> chk_bed wake (WU-01..04)
  onCatch(a) {
    if (this.mode !== 'play') return; this.mode = 'catch'; this.puzzles.close(true); this.audio.catchFx(); this.save.catches++; this.ai.recordCatch(this.runT);
    if (this.t08) { this.t08.stop(0.2); this.t08 = null; }
    for (const k of ['AB', 'NS', 'dict']) this.decks[k].stop(true);
    this.catchT = 0; this.player.locked = true; this.hud.show(false); this.hud.subs.clear(); this.voReset();
  }
  _catchTick(dt) {
    this.catchT += dt; const u = this.eng.post.comp.uniforms; u.uFade.value = Math.max(0, 1 - this.catchT / 0.9);
    if (this.catchT >= 2.4 && !this.woke) {
      this.woke = true; if (this.player.hide) this.exitHide(); this.player.locked = true;
      this.ai.resetAll(); this.figures.rearm(); this.decals.clearLive(); this.world.applyLoop(this.loop); this._applyLoopProps(this.loop);
      const B = this.layout.chk_bed; this.player.floorY = 0; this.player.override = { pos: new THREE.Vector3(3.15, 0.78, -2.4), yaw: 90 * D2R, pitch: 70 * D2R };
      this.wakeT = 0; this.say(WAKE[this.save.wake % 4], { pri: 3, interrupt: true, repeat: true }); this.save.wake++; this.persist();
    }
    if (this.woke) {
      this.wakeT += dt; const t = this.wakeT, cam = this.camera; u.uFade.value = Math.min(1, t / 2.0);
      // lying (3.15,0.78) pitch 70 -> sitting (2.95,1.10) -> standing exit pose (1.2,1.57) yaw 90
      const k1 = THREE.MathUtils.smoothstep(t, 1.5, 3.5), k2 = THREE.MathUtils.smoothstep(t, 4.0, 6.0);
      const x = THREE.MathUtils.lerp(THREE.MathUtils.lerp(3.15, 2.95, k1), 1.2, k2), y = THREE.MathUtils.lerp(THREE.MathUtils.lerp(0.78, 1.1, k1), 1.57, k2);
      const pitch = THREE.MathUtils.lerp(70, 0, Math.max(k1 * 0.7, k2)) * D2R;
      this.player.override = { pos: new THREE.Vector3(x, y, -2.4), yaw: 90 * D2R, pitch };
      if (t >= 6.2) { this.player.override = null; this.player.setPose(1.2, -2.4, 90); this.player.locked = false; this.mode = 'play'; this.woke = false; this.hud.show(true); }
    }
  }
  // ------------------------------------------------------------------ attendants / figures hooks
  onAtnState(a, st) { if (st === AS.ALERT && this.loop === 5 && this.runT - (this.speakerT ?? -99) < 1.5) this.amb('L2-06', 'f_L5_L2_06'); if (st === AS.GRAB) this.puzzles.close(true); if (st === AS.ALERT || st === AS.APPROACH) { if (this.inOverlay && this.puzzles.cur && this.puzzles.cur.kind !== 'read') this.puzzles.close(true); } }
  figureEvent(ev, f, seen) { if (ev === 'consumed' && seen && f.rec) this.save.sightings.push(f.rec); if (ev === 'consumed' && f.id === 'fig_bg_corrB_1_1' && this.loop !== 1) this.amb('S1-07', 'f_S1_07'); }
  // ------------------------------------------------------------------ L7 acts
  _l7(dt) {
    const L = this.l7 || (this.l7 = { act: 0, t: 0, w9T: 0, away: false, turnT: 0 }), pl = this.player, S = this.save; L.t += dt;
    const room = this.room;
    if (L.act === 0 && S.f.f_grille_open) L.act = 1;
    if (L.act === 1 && room === 'ALC9') {
      this._heldBreath();
      L.act = 2; L.t = 0; pl.locked = true; pl.lookMul = 0.35; this.glideTo(-1.65, -20.1, 90, PLAYER.eye, 0.6);
      this.after(0.6, () => { this.glide = null; pl.override = null; pl.setPose(-1.65, -20.1, 90); pl.locked = true; pl.lookMul = 0.35; });
      this.t08 = this.audio.play(this.tapeId('T-08') === 'T-08_sub4k' ? 'T-08_sub4k' : 'T-08_full', { pos: [-3.6, 0.9, -20.6], loop: true, gain: -2, bus: 'tapes' }); this.t08Id = this.t08 && this.t08.id;
      if (this.t08) this.hud.subs.track(this.t08, (this.audio.cue('T-08_full') || {}).segments || [], 'julian', this.audio, 1);
      this.after(1.2, () => this.say('L7-02', { pri: 3 })); this.eng.post.setPreset(this.eng.PS, true);
    }
    if (L.act === 2) { // beat 4: centre of the beam on W9 >= 1 s and T-08 past 03.0
      const tp = this._t08Pos(); const W9 = new THREE.Vector3(-2.2, 1.45, -20.1); const on = this.lighting.flashOn && this.lighting.flashLinger(W9) > 0.5;
      L.w9T = on ? L.w9T + dt : Math.max(0, L.w9T - dt * 0.5); if (L.w9T >= 1.0 && tp >= 3.0) { L.act = 3; L.t = 0; this.ctxFlags.revealFig = true; this.say('L7-04', { pri: 3 }); }
      if (L.t > 40 && !this.lighting.flashOn) { this.lighting.flashOn = true; this.hud.setGlyph('light', true); }
    }
    if (L.act === 3) { // beat 6: turn away >= 70°, back <= 20°; 12 s fallback eases her round herself
      const off = Math.abs(THREE.MathUtils.euclideanModulo(pl.yaw - 90 * D2R + Math.PI, Math.PI * 2) - Math.PI) / D2R;
      if (L.t > 6.0) { if (off >= 70) L.away = true; if (L.away && off <= 20) this._beat6(); }
      if (L.t > 18 && !L.away) { L.away = true; L.turnT = 0; }
      if (L.away && L.t > 18 && L.act === 3) { L.turnT += dt; const k = Math.min(1, L.turnT / 1.4); pl.yaw = THREE.MathUtils.lerp(pl.yaw, 90 * D2R, k * 0.2); if (k >= 1) this._beat6(); }
    }
    if (L.act === 4 && !L.subOff && L.t > 25) this.l7SubOff();
    if (L.act === 4 && L.subOff && L.nineAt != null && this.audio.ctx.currentTime >= L.nineAt) { L.nineAt = null; this.say('L7-09', { pri: 3, onended: () => { L.act = 5; pl.locked = false; pl.lookMul = 1; pl.speedCap = 0.6; this.ctxFlags.l7sub = false; this.puzzles.close(true); } }); }
  }
  // escalation v2 §4.7: the held breath. Every nurse stops and flickers out (nearest first, 0.4 s apart), the doorway figures go
  _heldBreath() {
    if (this.ctxFlags.heldBreath) return; this.ctxFlags.heldBreath = true;
    const k = this.ai.holdBreath(); this.figures.withdrawDoorway(7); this.heldBreathAt = this.runT;
    this.after(0.5, () => this.say('L7-03', { pri: 3 })); // before L7-02 (queued at +1.2 s)
  }
  _beat6() {
    const L = this.l7; if (L.act !== 3) return; L.act = 4; L.t = 0; this.figures.forceConsume('fig_bg_corrB_7_1'); this.ctxFlags.revealFig = false;
    this.ownRefl = this.figures._mesh({ pose: 'room9_reflection', show: new THREE.Vector3(-2.55, 0, -20.1), yaw: Math.PI / 2 });
    this.say('L7-06', { pri: 3 }); this.say('L7-07', { pri: 3 }); this.say('L7-08', { pri: 3, onended: () => { this.ctxFlags.l7sub = true; L.t = 0; this.puzzles.open('recorder', { l7: true }); } });
  }
  _t08Pos() { const h = this.t08; if (!h || !h.src) return 0; return ((this.audio.ctx.currentTime - h.startedAt) * h.rate) % 14.2; }
  _t08Switch() { // hard cut at the next loop boundary of T-08: start the full route exactly there, stop the old source there
    const h = this.t08; if (!h || !h.src) { this.l7.nineAt = this.audio.ctx ? this.audio.ctx.currentTime + 1 : 0; return; }
    const ctx = this.audio.ctx, dur = h.src.buffer.duration / h.rate, el = ctx.currentTime - h.startedAt; const at = h.startedAt + Math.ceil((el + 0.05) / dur) * dur;
    const nh = this.audio.play('T-08_full', { pos: [-3.6, 0.9, -20.6], loop: true, gain: -2, bus: 'tapes', when: at, offset: 0 });
    try { h.src.stop(at); } catch (e) {} h.stopped = true; this.t08 = nh; this.l7.nineAt = at + 8.4 + 2.0; this.t08SwitchAt = at;
  }

  // ------------------------------------------------------------------ movement helpers
  glideTo(x, z, yawDeg, eye, dur) {
    const pl = this.player;
    this.glide = { x0: pl.pos.x, z0: pl.pos.y, y0: pl.yaw, p0: pl.pitch, e0: pl.eye, x1: x, z1: z, y1: yawDeg * D2R, p1: 0, e1: eye ?? PLAYER.eye, t: 0, dur: Math.max(0.05, dur || 0.4) };
  }
  _tickGlide(dt) {
    const G = this.glide, pl = this.player; if (!G) return;
    G.t += dt; const k = Math.min(1, G.t / G.dur), s = k * k * (3 - 2 * k);
    let dy = G.y1 - G.y0; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    pl.pos.set(G.x0 + (G.x1 - G.x0) * s, G.z0 + (G.z1 - G.z0) * s);
    pl.yaw = G.y0 + dy * s; pl.pitch = G.p0 + (G.p1 - G.p0) * s; pl.eye = G.e0 + (G.e1 - G.e0) * s; pl.vel.set(0, 0);
    if (k >= 1) this.glide = null;
  }
  focusCam(f) {
    this._focus = f;
    this.player.override = { pos: new THREE.Vector3(f.pos[0], f.pos[1], f.pos[2]), yaw: f.yaw * D2R, pitch: (f.pitch || 0) * D2R };
    const w = window.innerWidth, h = window.innerHeight; this.camera.setViewOffset(w, h, 0, -Math.round(h * 0.16), w, h);
  }
  unfocusCam() { this._focus = null; if (this.player.override && !this.glide) this.player.override = null; this.camera.clearViewOffset(); }
  micLines() {
    const lines = [];
    for (const k of ['AB', 'NS', 'dict']) if (this.decks[k].playing) { lines.push({ hz: 800, a: 0.55, blob: 8 }, { hz: 1400, a: 0.35, blob: 5 }); break; }
    for (const a of this.ai.list) if (a.live) {
      const d = Math.hypot(a.pos.x - this.player.pos.x, a.pos.z - this.player.pos.y); const g = Math.max(0, 1 - d / 12);
      if (g > 0.05) lines.push({ hz: 220 + (a.n || 1) * 30, a: 0.25 * g, blob: 10 });
    }
    if (this.vuT > -10) lines.push({ hz: 450, a: 0.35, blob: 6 });
    if (this.t08) lines.push({ hz: 700, a: 0.5, blob: 7 }, { hz: 1600, a: 0.3, blob: 4 });
    return lines;
  }
  // ------------------------------------------------------------------ persist
  persist() {
    if (this._wiping) return;
    try {
      const req = indexedDB.open('qh_save', 1);
      req.onupgradeneeded = () => { if (!req.result.objectStoreNames.contains('slot0')) req.result.createObjectStore('slot0'); };
      req.onsuccess = () => { const tx = req.result.transaction('slot0', 'readwrite'); tx.objectStore('slot0').put(JSON.parse(JSON.stringify(this.save)), 'slot0'); };
    } catch (e) {}
  }
  static loadSave() {
    return new Promise((res) => {
      try {
        const req = indexedDB.open('qh_save', 1);
        req.onupgradeneeded = () => { if (!req.result.objectStoreNames.contains('slot0')) req.result.createObjectStore('slot0'); };
        req.onsuccess = () => { const tx = req.result.transaction('slot0', 'readonly'); const g = tx.objectStore('slot0').get('slot0'); g.onsuccess = () => res(g.result || null); g.onerror = () => res(null); };
        req.onerror = () => res(null);
      } catch (e) { res(null); }
    });
  }
  static hasProgress(s) {
    if (!s || typeof s !== 'object') return false;
    if ((s.loop || 1) > 1) return true;
    if (s.ng || s.catches || s.wake || s.objSeen || (s.log && s.log.length) || (s.samples && s.samples.length) || (s.sightings && s.sightings.length)) return true;
    if (s.inv && Object.keys(s.inv).length) return true;
    if (s.f && (s.f.f_spawned || Object.keys(s.f).some((k) => k !== 'f_spawned' && s.f[k]))) return true;
    return false;
  }
  wipeSave() {
    this._wiping = true; this.save = this.freshSave(); this.objSeen = null;
    const clearLocal = () => { try { const drop = []; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k && /^qh/i.test(k)) drop.push(k); } drop.forEach((k) => localStorage.removeItem(k)); } catch (e) {} };
    return new Promise((res) => {
      let done = false; const finish = () => { if (done) return; done = true; clearLocal(); res(); };
      try {
        const req = indexedDB.open('qh_save', 1);
        req.onerror = finish;
        req.onsuccess = () => {
          try {
            const tx = req.result.transaction('slot0', 'readwrite');
            tx.objectStore('slot0').delete('slot0');
            tx.oncomplete = finish; tx.onerror = finish;
          } catch (e) { finish(); }
        };
      } catch (e) { finish(); }
      setTimeout(finish, 1200);
    });
  }
  // DEV (temporary, remove before release): jump straight to loop n from the Field Log. Keeps the saved progress flags and
  // inventory; stashes the pre-jump save once under the separate IndexedDB key 'dev_backup' so it can be restored by hand.
  devJumpLoop(n) {
    n = Math.max(1, Math.min(8, n | 0));
    if (this.puzzles.cur) this.puzzles.close();
    this.closeMenu();
    if (!this._devBackedUp) { this._devBackedUp = true; try { const snap = JSON.parse(JSON.stringify(this.save)); const req = indexedDB.open('qh_save', 1); req.onsuccess = () => { const tx = req.result.transaction('slot0', 'readwrite'); tx.objectStore('slot0').put(snap, 'dev_backup'); }; } catch (e) {} }
    this.voReset(); this.timers.length = 0; this.afterTape = null;
    this.player.locked = false; this.player.override = null;
    this.enterLoop(n, true);
    for (const b of document.querySelectorAll('#flDevLoops button')) b.classList.toggle('cur', +b.dataset.loop === n);
  }
  async restartFromBeginning() {
    this._wiping = true;
    try { this.closeMenu(); } catch (e) {}
    await this.wipeSave();
    try { sessionStorage.setItem('qh_boot_fresh', '1'); } catch (e) {}
    const u = new URL(location.href); u.searchParams.delete('loop');
    location.replace(u.pathname + u.search + u.hash);
  }
  // ------------------------------------------------------------------ frame
  // Sculptor's recorder (SCU-13): the reels turn and the VU needle sways while the surveyor tape (T-01) plays. Nodes are pivoted at their centres in the GLB.
  _recorderAnim(dt) {
    const A = this.world.anchors.surveyor; if (!A || !A.visible) return;
    const c = this._rec || (this._rec = { sup: A.getObjectByName('reel_supply'), tak: A.getObjectByName('reel_takeup'), nd: A.getObjectByName('vu_needle'), w: 0, t: 0, n0: 0 });
    if (c.n0 === 0 && c.nd) c.n0 = c.nd.rotation.y || 1e-6;
    const on = !!(this.puzzles.cur && this.puzzles.cur.kind === 'surveyor'); c.w += ((on ? 1 : 0) - c.w) * Math.min(1, dt * 3); if (c.w < 0.01 && !on) return;
    c.t += dt * c.w; if (c.sup) c.sup.rotation.y -= dt * 2.2 * c.w; if (c.tak) c.tak.rotation.y -= dt * 3.1 * c.w;
    if (c.nd) c.nd.rotation.y = c.n0 + c.w * (0.22 * Math.sin(c.t * 5.3) + 0.12 * Math.sin(c.t * 13.1 + 1.7) - 0.2);
  }
  update(dt) {
    if (this.menuOpen) return; // Field Log open: the whole simulation (timers, AI, audio clock, input) is frozen
    if (this.mode === 'idle' || this.mode === 'credits') { if (this.mode === 'credits' && this.replay) this.replay.update(dt); return; }
    this.runT += dt; this.loopT += dt; this.save.runT = this.runT; this._recorderAnim(dt);
    this._flushTimers();
    this._voTick();
    if (this.glide) this._tickGlide(dt);
    this.input.update(dt);
    this._events();
    if (this.mode === 'catch') { this._catchTick(dt); this._systems(dt); return; }
    const was = this.player.locked; if (this.inOverlay) this.player.locked = true;
    this.player.update(dt, this.input);
    if (this.inOverlay) this.player.locked = was;
    this.room = this.player.room;
    this._enterCheck(dt);
    this._hidesAuto(dt); this._holdRing(dt); this._seam(dt); this._taps();
    if (this.loop === 1 && !this.ai.tutorialArmed && this.player.pos.y < -16 && this.player.forward().y < -0.2) this.ai.tutorialArmed = true;
    if (this.loop === 7 && this.mode === 'play') this._l7(dt);
    if (this.mode === 'play') { this.beats.update(dt); this.ghost.update(dt); }
    if (this.loop === 8) this._epi(dt);
    this._systems(dt);
    this._audioWorld();
    this.checkRelease();
    if (this.afterTape && !this.voCur && !this.voQ.length) { const id = this.afterTape; this.afterTape = null; this.say(id, { pri: 2 }); }
    this._objTick(dt);
    this.hud.update(this.input.lastActive);
    if (this.runT - (this._saveAt || 0) > 8) { this._saveAt = this.runT; this.persist(); }
  }
  // ------------------------------------------------------------------ Field Log (menu) + objective toast
  openMenu() {
    if (this.menuOpen || this.mode !== 'play' || this.ending) return;
    this.menuOpen = true; this.input.reset(); this.input.events.length = 0; this.input.taps.length = 0;
    syncFindings(this); this.hud.openLog(currentObjective(this).text, findingsList(this));
    this.audio.suspend(); this.persist();
  }
  closeMenu() {
    if (!this.menuOpen) return; this.menuOpen = false; this.hud.closeLog(); this.input.reset(); this.input.events.length = 0; this.input.taps.length = 0;
    this.audio.resume();
  }
  // The objective line fades in the moment V1 (the vestibule door onto the corridor) is opened, and again whenever the next step changes.
  _objTick(dt) {
    const S = this.save, play = this.mode === 'play' && !this.ending && !this.menuOpen; this.hud.setMenuVisible(this.mode === 'play' && !this.ending);
    if (!play) return;
    const D = this.world.doors; const cur = currentObjective(this); syncFindings(this);
    if (!this.objArmed) {
      if (D.V1 && D.V1.angle > 20) { this.objArmed = true; this.objPend = cur.id; this.objPendT = 0.55; } // first hallway door just opened
      return;
    }
    if (cur.id !== this.objSeen && cur.id !== this.objPend) { this.objPend = cur.id; this.objPendT = 1.6; } // the next step changed naturally
    if (this.objPend == null) return;
    if (this.objPend !== cur.id) { this.objPend = cur.id; this.objPendT = 1.0; return; }
    if (this.inOverlay || this.glide) return; // never over a puzzle / camera move; wait until the player is free again
    this.objPendT -= dt; if (this.objPendT > 0) return;
    this.objPend = null; if (this.objSeen === cur.id) return;
    this.objSeen = cur.id; S.objSeen = cur.id; this.hud.showObjective(cur.text);
  }
  // Figures / ambient wait until the player has opened V1 and stepped through it.
  // Attendants (loop 2+ only) are admitted the moment V1 itself swings open, already waiting at the far end.
  _enterCheck(dt) {
    const V1 = this.world.doors.V1;
    if (this.loop >= 2 && !this.ai.admitted && ((V1 && V1.angle > 20) || this.entered)) this.ai.admit();
    if (!this.entered) {
      if (this.player.pos.y < -0.9 && V1 && V1.angle > 20) {
        this.entered = true; this.corrT = 0; this.lastAmbT = this.runT; const n = this.loop;
        if (n === 1 && !this.flashTouched && !this.lighting.flashOn) this.after(0.9, () => { if (!this.flashTouched && !this.lighting.flashOn && this.mode === 'play') { this.lighting.flashOn = true; this.audio.play('flashlight_on', { gain: -8, bus: 'sfx_3d', own: true }); this.hud.setGlyph('light', true); } });
        if (MEMO[n] && this.mode === 'play') this.after(1.8, () => this.say(MEMO[n], { pri: 2, memo: true }));
      }
    } else this.corrT += dt;
  }
  _flushTimers() { const keep = []; for (const t of this.timers) { if (this.runT >= t.t) try { t.fn(); } catch (e) { console.warn(e); } else keep.push(t); } this.timers = keep; }
  _systems(dt) {
    this.world.update(dt);
    this.camera.updateMatrixWorld(); this._pm.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse); this._frustum.setFromProjectionMatrix(this._pm);
    const pl = this.player, da = this._daCompliant();
    if (this.entered || this.ai.admitted) this.ai.update(dt, { hide: pl.hide, daCompliant: da });
    const beamDist = (p) => { const fl = this.lighting.flashLinger(p instanceof THREE.Vector3 ? p : new THREE.Vector3(p.x, p.y || 1.2, p.z)); return fl > 0 ? (1 - fl) : 99; };
    const atns = this.ai.list.map((a) => ({ live: a.live, pos: a.pos, inFrustum: a.inFrustum, bedAudible: a.s > 0.2, n: a.n, z: a.pos.z }));
    if (this.entered) this.figures.update(dt, {
      p: pl.pos, loopT: this.corrT, loop: this.loop, room: this.room,
      t01Playing: !!(this.puzzles.cur && this.puzzles.cur.kind === 'surveyor'),
      calActive: !!this.ctxFlags.calActive, tutorialActive: this.ai.tutorialArmed,
      atnZ: atns.filter((a) => a.live).map((a) => a.pos.z),
      deckABMounted: !!this.ctxFlags.deckABMounted, docOpen: !!this.ctxFlags.docOpen, cabinetOpen: !!this.ctxFlags.cabinetOpen,
      revealFig: !!this.ctxFlags.revealFig, heldBreath: !!this.ctxFlags.heldBreath, f: this.save.f, yaw: pl.yaw, flashOn: this.lighting.flashOn,
      beamDist, atns, runT: this.runT, crouched: pl.crouch, catches: this.save.catches, doorsOverride: () => this.save.doors,
    });
    this.audio.setVacuum(this.figures.vacuum || this.runT < this.vacUntil ? 1 : 0); // vacUntil: the loop 4 booth silence (no figure)
    // tape heads follow the audio: without this the head never moved, so the heard-mask never filled and reels never counted as heard
    for (const k of ['AB', 'NS', 'dict']) this.decks[k].tick(dt);
    if (this.inOverlay) this.puzzles.update(dt);
    const nearest = this.ai.nearest();
    this.audio.setRing(this._ringLevel(nearest), (this.room === 'AUDC' || this.room === 'R9') ? 3 : 0, this.entered ? this.corrT : -1);
    const u = this.eng.post.comp.uniforms;
    const dread = nearest && nearest.d < 8 ? (1 - nearest.d / 8) * (nearest.a.s || 0) : 0;
    u.uDread.value += (dread - u.uDread.value) * Math.min(1, dt * 2);
    if (this.mode !== 'catch' && !this.ending) u.uFade.value += ((this._fade ?? 1) - u.uFade.value) * Math.min(1, dt * 3);
    const D = this.world.doors;
    this.lighting.update(dt, this.runT, { room: this.room, v1Open: !!(D.V1 && D.V1.angle > 20), sdOpen: !!(D.SD && D.SD.angle > 20), camZ: this.camera.position.z });
    this.vuT += (-20 - this.vuT) * Math.min(1, dt * 1.2); this.vu += (this.vuT - this.vu) * Math.min(1, dt * 8);
    this.hud.setVu(!!pl.mic, this.vu);
    this.hud.setGlyph('light', this.lighting.flashOn); this.hud.setGlyph('mic', pl.mic); this.hud.setGlyph('crouch', pl.crouch || !!pl.hide);
    dropAFor(this).update(dt); // Drop A audio fidelity (reverb / surfaces / ambience / one-shot scheduler)
    if (this.releaseT != null && this.loop < 8) {
      const k = Math.min(1, (this.runT - this.releaseT) / 1.2); const st = (Math.sin(this.runT * 17) > 0.25 || k >= 1) ? k * 0.9 : k * 0.2; this._exitSign(st);
    }
    if (this.tallyPending && this.loop === 8) {
      const b = this.world.anchors.board; if (b) { const sp = new THREE.Sphere(); if (b.geometry) { /* skip */ } const c = new THREE.Vector3(-1.38, 1.6, -1.8); if (!this._frustum.containsPoint(c)) { this.world.setTally(12); this.tallyPending = false; } }
    }
    this._proxUpdate();
    if (this.questGlow) this.questGlow.update(dt);
    this.audio.updateListener(this.camera);
  }
  _ringLevel(nearest) {
    if (this.figures.vacuum || this.runT < this.vacUntil) return 0; let v = 0.35;
    if (nearest && nearest.d < 10) v = Math.max(v, 0.35 + 0.55 * (1 - nearest.d / 10));
    if (this.room === 'R9' || this.room === 'ALC9') v = Math.max(v, 0.5);
    return v;
  }
  _audioWorld() {
    if (!this.audio.ctx) return;
    const room = this.room; let want = 'corridor_dread_bed';
    if (room === 'BAY' || room === 'LIN' || room === 'VEST') want = 'bay_room_tone';
    if (room === 'AUD' || room === 'AUDC' || room === 'NS') want = 'booth_room_tone';
    if (this.loop >= 5 && want === 'corridor_dread_bed') want = 'corridor_dread_bed_notched';
    // escalation v2: the corridor bed is a notch lower in loop 2 (E2), at 0.8 with a slow 0.3 Hz swell in loop 3 (E3-11, first infrasound)
    const bedG = want === 'corridor_dread_bed' ? (this.loop === 2 ? -14 : this.loop === 3 ? -12 + 1.5 * Math.sin(this.runT * 2 * Math.PI * 0.3) : -10) : -10;
    if (this.ambId !== want) {
      if (this.ambBed) this.ambBed.stop(1.0);
      this.ambBed = this.audio.play(want, { loop: true, bus: 'ambience', bed: true, gain: bedG - 3, fadeIn: this.ambId ? 0.6 : 0.25 }); this.ambId = want; // Drop B2: beds -3 dB static trim, enter via the bed duck node. Build 31 fix: `this.ambId = want` had been swallowed by this comment since v1.17, so the bed was stopped and restarted from its loop start EVERY FRAME (the constant popping); new beds now also fade in under the old one's 1 s fade-out
    } else if (this.ambBed && Math.abs((this.ambG ?? bedG) - bedG) > 0.2) this.ambBed.setGain(bedG - 3, 0.3);
    this.ambG = bedG;
  }
  _events() {
    const ev = this.input.events.splice(0, this.input.events.length);
    for (const e of ev) {
      if (e === 'back') { if (this.inOverlay) this.puzzles.back(); continue; }
      if (this.inOverlay && e !== 'rec') continue;
      if (e === 'light') this.toggleFlash();
      if (e === 'crouch') this.toggleCrouch();
      if (e === 'mic') this.toggleMic();
      if (e === 'rec') { if (this.inOverlay && this.puzzles.cur && this.puzzles.cur.kind === 'recorder') this.puzzles.back(); else this.puzzles.open('recorder'); }
    }
  }
  toggleFlash() {
    if (this.player.hide && this.player.hide.kind === 'locker') return;
    this.flashTouched = true; this.lighting.flashOn = !this.lighting.flashOn;
    this.audio.play(this.lighting.flashOn ? 'flashlight_on' : 'flashlight_off', { gain: -8, bus: 'sfx_3d', own: true });
    this.noise('nz_flash_click'); this.hud.setGlyph('light', this.lighting.flashOn);
  }
  toggleMic() { this.player.mic = !this.player.mic; this.hud.setGlyph('mic', this.player.mic); this.hud.setVu(this.player.mic, this.vu); }
  toggleCrouch() {
    const pl = this.player; if (pl.hide) return this.exitHide();
    const h = this.hideAt(pl.pos.x, pl.pos.y); if (h && h.kind !== 'dark' && this.canUse(h)) return this.toggleHide(h.id);
    pl.crouch = !pl.crouch; this.hud.setGlyph('crouch', pl.crouch);
  }
  _daCompliant() {
    const pl = this.player; if (!pl.hide || pl.hide.kind !== 'dark') return false;
    return pl.speed <= HIDES.dark.still && this.vu <= HIDES.dark.maxVu && !this.lighting.flashOn && this.input.move.mag < 0.12;
  }
  _hidesAuto(dt) {
    const pl = this.player;
    if (pl.hide && pl.hide.phys) { // never a trap: a deliberate push on the stick always climbs back out
      if (this.input.move.mag > 0.55 && this.runT - (pl.hide.t0 || 0) > 0.9) { this._hideStickT = (this._hideStickT || 0) + dt; if (this._hideStickT > 0.2) { this._hideStickT = 0; this.exitHide(); } } else this._hideStickT = 0;
    } else this._hideStickT = 0;
    if (pl.hide && pl.hide.kind === 'dark') {
      if (this.lighting.flashOn) { this.flashInDark = (this.flashInDark || 0) + dt; if (this.flashInDark > HIDES.dark.flashAutoOff) { this.lighting.flashOn = false; this.audio.play('flashlight_off', { gain: -10 }); } }
      else this.flashInDark = 0;
      if (this.input.move.mag > 0.2 || pl.speed > HIDES.dark.still * 2) { pl.hide = null; pl.hideCompromised = false; }
      return;
    }
    const h = this.hideAt(pl.pos.x, pl.pos.y);
    if (h && h.kind === 'dark' && this.loop >= 5 && this.loop < 8 && !pl.hide && pl.speed <= HIDES.dark.still && this.vu <= HIDES.dark.maxVu && this.input.move.mag < 0.1) {
      this.daT = (this.daT || 0) + dt;
      if (this.daT > 0.4) { pl.hide = { id: h.id, kind: 'dark', phys: false, eye: h.eye, pos: [h.pose[0], h.pose[1]] }; this.daT = 0; }
    } else this.daT = 0;
  }
  // ------------------------------------------------------------------ seam (Q6: lerp presets over the 1.6 s SD latch; mutate the world on the wrap frame)
  _seam(dt) {
    if (this.loop >= 8 || !this.loopArmed) return;
    const pl = this.player, D = this.world.doors, z = pl.pos.y, x = pl.pos.x;
    if (z < -39.95 && x >= 5.0 && x <= 7.6 && D.SD && D.SD.angle > 4 && !this.sd.latched && !this.sd.closing) {
      this.sd.closing = true; this.world.setDoor('SD', 0);
    }
    if (this.sd.closing && D.SD && D.SD.angle < 3 && !this.sd.latched) {
      this.sd.latched = true; this.sd.t = 0; this.sd.from = JSON.parse(JSON.stringify(this.eng.PS || presetFor(this.loop))); this.sd.to = presetFor(this.loop + 1);
    }
    if (this.sd.latched && this.sd.t < 1.6) {
      this.sd.t += dt; const k = Math.min(1, this.sd.t / 1.6);
      this.eng.applyPreset(lerpPreset(this.sd.from, this.sd.to, k), this.loop);
    }
    if (z < -40.60 && x >= 5.0 && x <= 7.6 && this.sd.latched && this.loopArmed) this._wrap();
  }
  _wrap() {
    const n = this.loop, pl = this.player;
    pl.pos.x += -6.3; pl.pos.y += 42.3; pl.floorY += 0.34; pl.vel.set(0, 0);
    this.enterLoop(n + 1, false);
  }
  _epi(dt) {
    if (this.ending) {
      this.endT += dt; this.eng.post.comp.uniforms.uFade.value = Math.max(0, 1 - this.endT / 3.2);
      if (this.endT > 3.4 && !this.creditsOn) { this.creditsOn = true; this.mode = 'credits'; this.hud.show(false); this.onCredits && this.onCredits(); }
      return;
    }
    if (this.room === 'LAND') { this.ending = true; this.endT = 0; this.player.locked = true; }
  }
  // ------------------------------------------------------------------ taps + hold-to-lift
  _project(x, y, z) {
    const v = new THREE.Vector3(x, y, z).project(this.camera); if (v.z > 1) return null;
    return { x: (v.x * 0.5 + 0.5) * window.innerWidth, y: (-v.y * 0.5 + 0.5) * window.innerHeight, z: v.z };
  }
  interactLocked() { return this.inOverlay || performance.now() < (this.interactLockUntil || 0); }
  _syncInteractLock() { const hud = this.hud && this.hud.el; if (!hud) return; hud.classList.toggle('ov-open', !!this.inOverlay); hud.classList.toggle('interact-lock', performance.now() < (this.interactLockUntil || 0)); }
  _hideProx() { const map = this.proxMap || (this.proxMap = [null, null, null, null]); for (let i = 0; i < 4; i++) { map[i] = null; this.hud.setProx(i, 0, 0, 0); } this.hot = null; this.hud.setHot(false); this.proxHold = null; this.ringHold = 0; this._syncInteractLock(); }

  // ------------------------------------------------------------------ proximity buttons + tap targeting
  _eyeTarget(p, skip) { // can the eye see this anchor? test to a point pulled 0.35 m toward the eye so props sitting in their own solid cell don't self-occlude
    const e = this.camera.position; let dx = e.x - p[0], dy = e.y - p[1], dz = e.z - p[2]; const l = Math.hypot(dx, dy, dz) || 1; const k = Math.min(0.35, l * 0.5) / l;
    // A door swung open sits beside the doorway, not in it. Leave it out of this test so a 90° leaf
    // parked between you and a visible, outlined prop (the Loop 2 AUD reel deck) does not block the tap.
    const off = [];
    for (const d of Object.values((this.world && this.world.doors) || {})) {
      if (d.seg && d.seg !== skip && d.seg.occlude && d.angle > 40) { off.push(d.seg); d.seg.occlude = false; }
    }
    let ok = false;
    try { ok = this.grid.los(e.x, e.y, e.z, p[0] + dx * k, p[1] + dy * k, p[2] + dz * k, 'shape', skip); }
    finally { for (const s of off) s.occlude = true; }
    return ok;
  }
  reachDist(it) { // horizontal distance used for reach; doors use the nearest point of the leaf
    const pl = this.player.pos;
    if (it.door) { const G = this.doorGeo(it.door), ax = G.hinge[0], az = G.hinge[1], bx = G.end[0], bz = G.end[1], vx = bx - ax, vz = bz - az; const t = Math.max(0, Math.min(1, ((pl.x - ax) * vx + (pl.y - az) * vz) / (vx * vx + vz * vz || 1))); return Math.hypot(pl.x - (ax + vx * t), pl.y - (az + vz * t)); }
    const p = it.pos(); return Math.hypot(pl.x - p[0], pl.y - p[2]);
  }
  _inFront(p) { const v = new THREE.Vector3(p[0], p[1], p[2]).project(this.camera); return v.z < 1 && v.z > -1; }
  proxReach(it) { // how close you must be for the button to appear (tap fallback keeps its own, longer reach)
    if (it.door) return it.door === 'V1' ? 1.85 : 1.6;
    return it.pr || (it.hide ? 1.4 : 1.45);
  }
  _proxUpdate() {
    const H = this.hud, W = window.innerWidth, Ht = window.innerHeight; const map = this.proxMap || (this.proxMap = [null, null, null, null]);
    const hide = () => { for (let i = 0; i < 4; i++) { map[i] = null; H.setProx(i, 0, 0, 0); } this.hot = null; H.setHot(false); };
    this._syncInteractLock();
    if (this.mode !== 'play' || this.interactLocked() || this.player.locked && !this.player.hide || this.player.override || this.glide) return hide();
    const cands = []; this.camera.updateMatrixWorld(); const eye = this.camera.position, fw = new THREE.Vector3(); this.camera.getWorldDirection(fw);
    for (const it of this.inter) {
      if (!it.when() || !it.usable()) continue;
      if (it.screen) { cands.push({ it, x: W / 2, y: Ht * 0.7, d: 0, a: 1, aim: -1 }); continue; }
      if (this.player.hide) continue;
      const reach = this.proxReach(it), d = this.reachDist(it); if (d > reach) continue;
      const p = it.pos(); const v = new THREE.Vector3(p[0], p[1], p[2]).project(this.camera); if (v.z >= 1 || v.z <= -1) continue;
      const dir = new THREE.Vector3(p[0] - eye.x, p[1] - eye.y, p[2] - eye.z).normalize(); const ang = Math.acos(Math.max(-1, Math.min(1, dir.dot(fw)))) * 180 / Math.PI; if (ang > (it.cone || 38)) continue; // must be looking reasonably toward it
      let x = (v.x * 0.5 + 0.5) * W, y = (-v.y * 0.5 + 0.5) * Ht; const ov = Math.max(30 - x, x - (W - 30), 90 - y, y - (Ht - 130), 0); if (ov > (it.door ? 110 : 45)) continue; // off-screen items get no ring (a door handle just past the edge pins to it)
      x = Math.max(30, Math.min(W - 30, x)); y = Math.max(90, Math.min(Ht - 130, y));
      const skip = it.door ? this.world.doors[it.door].seg : null; if (!this._eyeTarget(p, skip)) continue;
      cands.push({ it, x, y, d, aim: ang + d * 12, a: Math.max(0, Math.min(1, (reach - d) / 0.25 + 0.15)) * Math.max(0.35, Math.min(1, (38 - ang) / 12 + 0.35)) });
    }
    cands.sort((q, r) => q.aim - r.aim); const placed = [];
    for (const c of cands) { if (placed.length >= 2) break; if (placed.some((q) => Math.hypot(q.x - c.x, q.y - c.y) < 64)) continue; placed.push(c); } // never two rings on top of each other: the most-aimed-at / closest wins
    for (let i = 0; i < 4; i++) {
      const c = placed[i]; if (!c) { map[i] = null; H.setProx(i, 0, 0, 0); continue; }
      map[i] = c.it; const prog = c.it.hold && this.proxHold === c.it ? Math.min(1, (this.ringHold || 0) / 2.5) : (c.it.hold ? 0 : -1);
      H.setProx(i, c.x, c.y, Math.min(0.92, c.a), prog);
    }
    this.hot = placed[0] ? placed[0].it : null; H.setHot(!!this.hot);
  }
  onProx(i, phase) {
    const it = this.proxMap && this.proxMap[i];
    if (phase === 'up') { if (this.proxHold && (!it || this.proxHold === it)) { this.proxHold = null; this.ringHold = 0; } return; }
    if (!it || this.mode !== 'play' || this.interactLocked() || !it.usable() || !it.when()) return;
    if (!it.screen && this.reachDist(it) > this.proxReach(it) + 0.25) return;
    this.input.reset();
    if (it.hold) { this.proxHold = it; this.ringHold = 0; return; }
    it.tap();
  }
  _ray(sx, sy) {
    this.camera.updateMatrixWorld(); const o = this.camera.position.clone();
    const d = new THREE.Vector3((sx / window.innerWidth) * 2 - 1, -(sy / window.innerHeight) * 2 + 1, 0.5).unproject(this.camera).sub(o).normalize(); return { o, d };
  }
  _hitScore(it, ray, sx, sy) { // lower is better; null = miss
    const sc = window.innerWidth / 390;
    if (it.door) {
      const G = this.doorGeo(it.door), nx = -G.dir[1], nz = G.dir[0], den = ray.d.x * nx + ray.d.z * nz;
      if (Math.abs(den) > 1e-4) {
        const t = ((G.hinge[0] - ray.o.x) * nx + (G.hinge[1] - ray.o.z) * nz) / den;
        if (t > 0 && t < 6) { const hx = ray.o.x + ray.d.x * t, hy = ray.o.y + ray.d.y * t, hz = ray.o.z + ray.d.z * t; const u = (hx - G.hinge[0]) * G.dir[0] + (hz - G.hinge[1]) * G.dir[1];
          if (u > -0.15 && u < G.width + 0.15 && hy > G.y - 0.15 && hy < G.y + 2.45) return t; }
      }
    }
    const p = it.pos(); const v = new THREE.Vector3(p[0], p[1], p[2]).sub(ray.o); const t = v.dot(ray.d); if (t <= 0) return null;
    const perp = v.clone().addScaledVector(ray.d, -t).length(); if (perp <= Math.max(it.r, 0.34)) return t + perp;
    const pr = this._project(p[0], p[1], p[2]); if (pr && Math.hypot(pr.x - sx, pr.y - sy) <= 62 * sc) return t + 2;
    return null;
  }
  tryTap(sx, sy, reticle = false) {
    if (this.interactLocked()) return;
    if (this.player.hide) { const u = this.inter.find((x) => x.screen && x.usable()); if (u) u.tap(); return; }
    const ray = reticle ? this._ray(window.innerWidth / 2, window.innerHeight / 2) : this._ray(sx, sy); if (reticle) { sx = window.innerWidth / 2; sy = window.innerHeight / 2; }
    let best = null, bs = 1e9;
    let bestDoor = null, bd = 1e9;
    for (const it of this.inter) {
      if (it.screen || !it.when()) continue; if (this.reachDist(it) > it.reach) continue;
      // Unusable non-doors (e.g. the L6 desk drawer on Loop 2) must not swallow a tap on a live, outlined objective.
      if (!it.usable() && !it.door && !(it.id && it.id.startsWith('sealed_'))) continue;
      const sc = this._hitScore(it, ray, sx, sy); if (sc === null) continue;
      const skip = it.door ? this.world.doors[it.door].seg : null; if (!this._eyeTarget(it.pos(), skip)) continue;
      if (it.door) { if (sc < bd) { bestDoor = it; bd = sc; } continue; }
      if (sc < bs) { best = it; bs = sc; }
    }
    // An open door leaf often sits in front of a prop. If the finger is on the prop, prefer the prop.
    if (best && bestDoor) {
      const p = best.pos(), pr = this._project(p[0], p[1], p[2]), px = window.innerWidth / 390;
      if (!(pr && Math.hypot(pr.x - sx, pr.y - sy) <= 72 * px)) best = bestDoor;
    } else if (!best) best = bestDoor;
    if (best) { if (best.hold) return; if (best.usable()) best.tap(); else if (best.door) this.rattle(best.pos()); else if (best.tap && best.rattleOnTap !== false && best.id.startsWith('sealed_')) best.tap(); }
  }
  _taps() {
    const taps = this.input.taps.splice(0, this.input.taps.length); if (this.interactLocked() || this.mode !== 'play') return;
    for (const t of taps) this.tryTap(t.x, t.y, !!t.reticle);
  }
  _holdRing(dt) {
    if (this.loop !== 4 || !this.ringOnBoard || this.save.inv.itm_key_ring_obs) { this.ringHold = 0; this.proxHold = null; return; }
    let held = this.proxHold && this.proxHold.id === 'ring';
    if (!held) { // fallback: finger held on the ring itself
      const hold = this.input.lookT || this.input.mouse; const pr = this._project(-5.13, 1.42, -8.6);
      if (hold && pr && Math.hypot(pr.x - (hold.x ?? hold.x0), pr.y - (hold.y ?? hold.y0)) <= 56 && this.reachDist(this.inter.find((x) => x.id === 'ring')) <= 1.8) held = true;
    }
    if (!held) { this.ringHold = 0; return; }
    this.ringHold = (this.ringHold || 0) + dt; if (this.ringHold >= 2.5) { this.proxHold = null; this.takeRing(); }
  }
  takeRing() {
    this.save.inv.itm_key_ring_obs = true; this.setBoardRing(false); this.ringHold = 0;
    this.audio.play('keyring_pickup', { pos: [-5.13, 1.42, -8.6], gain: -4, own: true }); this.noise('nz_ring_clink', -5.13, -8.6);
    for (const a of this.ai.list) if (a.n === 3) a.ringTakenByPlayer = true;
    if (this.loop === 4) this.after(1.2, () => this.say('L4-08', { pri: 2 })); // approved keys line B: "So this is where they went. The hook was still swinging." [pause] "Somebody wanted me to have them."
    this.checkRelease(); this.persist();
  }
  // ------------------------------------------------------------------ L1 crossing + QA
  armTutorial() { this.ai.tutorialArmed = true; }
  qaApi() {
    const g = this;
    return {
      get ready() { return true; },
      get loop() { return g.loop; },
      get pos() { return { x: g.player.pos.x, y: g.camera.position.y, z: g.player.pos.y, yaw: g.player.yaw / D2R, pitch: g.player.pitch / D2R }; },
      get flags() { return g.save.f; },
      get save() { return g.save; },
      get flash() { return g.lighting.flashOn; },
      get tier() { return g.eng.tierName; },
      get fps() { return g.eng.T.targetFps; },
      get audio() { return { decoded: g.audio.decoded, errors: g.audio.decodeErrors, fmt: g.audio.fmt, running: !!(g.audio.ctx && g.audio.ctx.state === 'running') }; },
      get draws() { return g.eng.renderer.info.render.calls; },
      setLoop(n, pose) { g.save.loop = n; g.enterLoop(n, true); if (pose) g.player.setPose(pose[0], pose[1], pose[2] || 0, pose[3] || 0); },
      setPose(x, z, yaw, pitch) { g.player.setPose(x, z, yaw || 0, pitch || 0); },
      setFlash(on) { g.lighting.flashOn = !!on; g.lighting.flashLevel = on ? 1 : 0; g.hud.setGlyph('light', !!on); },
      openPuzzle(kind, o) { return g.puzzles.open(kind, o || {}); },
      closePuzzle() { g.puzzles.close(); },
      get overlay() { return { open: !!g.inOverlay, kind: g.puzzles.cur && g.puzzles.cur.kind, locked: g.interactLocked(), until: g.interactLockUntil || 0 }; },
      tap(id) { const it = g.inter.find((x) => x.id === id); if (it) it.tap(); },
      takeRing() { g.setBoardRing(true); g.takeRing(); },
      fastForward(sec, dt = 1 / 30) { const n = Math.round(sec / dt); for (let i = 0; i < n; i++) g.update(dt); },
      get ring() { const A = g.audio; return { env: A.ringCycle(g.entered ? g.corrT : -1), level: A.ringLevel, gate: A.tinGate ? A.tinGate.gain.value : 0, corrT: g.corrT, entered: g.entered, hold: !!(A._ringHoldUntil && A.ctx && A.ctx.currentTime < A._ringHoldUntil) }; },

      get vo() { return { cur: g.voCur && g.voCur.id, q: g.voQ.map((x) => x.id), active: g.audio.voActive(), entered: g.entered, corrT: g.corrT }; },
      release() { g.save.f['f_release_L' + g.loop] = true; g.checkRelease(); g.loopArmed = true; },
      l7(act) { if (g.loop !== 7) g.qaApi().setLoop(7); g.save.f.f_padlock_open = true; g.save.f.f_grille_open = true; g.world.setGrille(1); g.world.anchors.padlock.visible = false; g.l7 = { act: act || 1, t: 0, w9T: 0, away: false, turnT: 0 }; },
      // escalation v2 QA hooks
      get esc() { return { atn: g.ai.list.length, atnLive: g.ai.list.filter((a) => a.live && !a.gone).length, atnStates: g.ai.list.map((a) => a.state), atnPos: g.ai.list.map((a) => [+a.pos.x.toFixed(2), +a.pos.z.toFixed(2)]),
        figActive: g.figures.list.filter((f) => f.loop === g.loop && f.state === 'active').length, figConsumed: g.figures.list.filter((f) => f.loop === g.loop && f.state === 'consumed').length, figMeshes: g.figures.root.children.filter((m) => m.visible).length,
        ghost: g.ghost.state, ghostVisible: g.ghost.visible, ghostPos: g.ghost.mesh ? [g.ghost.mesh.position.x, g.ghost.mesh.position.z] : null, ringOnBoard: !!g.ringOnBoard, vac: g.runT < g.vacUntil, heldBreath: !!g.ctxFlags.heldBreath,
        beats: Object.fromEntries(Object.entries(g.beats.s).filter(([k, v]) => typeof v !== 'object' || v === null)), knocked: Object.keys(g.beats.s.knocked || {}), fixMul: g.lighting.overrides.fixMul.slice(), fixForce: g.lighting.overrides.fixForce.slice() }; },
      get dropA() { return g.dropA && g.dropA.state ? g.dropA.state() : null; }, // Drop A audio QA
      restartFromBeginning() { return g.restartFromBeginning(); },
      wipeSave() { return g.wipeSave(); },
    };
  }
}
