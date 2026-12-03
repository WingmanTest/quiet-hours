// Quiet Hours game state: loops 1–7 + epilogue, flags/inventory, seamless seam wrap with preset lerp (Q6),
// exit release (mag-lock + EXIT stutter), interactions, hides, catch -> chk_bed wake, L7 reveal, save.
import * as THREE from 'three';
import { LOOP_LIGHTING_PRESETS } from '../data/presets.js';
import { PLAYER, LOOPS, RELEASE, MEMO, FD_MAGLOCK, NZ, HIDES, INPUT, QA, Q } from './config.js';
import { Player } from './player.js';
import { AI, ATN_STATE as AS } from './ai.js';
import { Figures } from './figures.js';
import { Puzzles } from './puzzles.js';
import { Decals } from './decals.js';
import { TapeDeck } from './audio.js';
const D2R = Math.PI / 180;
const SEAM = new THREE.Vector3(6.3, -0.34, -42.3);
const AFTER = { 'T-02': 'L2-04', 'T-03': 'L2-07', 'T-04': 'L3-07', 'T-05': 'L3-06', 'T-06': 'L5-05', 'T-07': 'L6-04' };
const WAKE = ['WU-01', 'WU-02', 'WU-03', 'WU-04'];
export function presetFor(n) {
  if (n <= 7) return LOOP_LIGHTING_PRESETS[n];
  const P = JSON.parse(JSON.stringify(LOOP_LIGHTING_PRESETS[7])); P.id = 'L8_epilogue'; P.hemi.intensity = (P.hemi.intensity || 0.05) * 3; P.hemi.sky = '#3a3c46'; P.background = '#101116'; P.glass = null; return P;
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
    Object.assign(this, { eng, audio, hud, input }); this.scene = eng.scene; this.camera = eng.camera; this.grid = eng.grid; this.world = eng.world; this.lighting = eng.lighting; this.assets = eng.assets; this.layout = eng.layout; this.nav = eng.nav; this.navL4 = eng.navL4; this.LOOPS = LOOPS;
    this.player = new Player(this); this.ai = new AI(this); this.figures = new Figures(this); this.decals = new Decals(this.world, this.assets); this.puzzles = new Puzzles(this);
    this.decks = { AB: new TapeDeck(audio, { pos: [2.0, 0.9, -11.3] }), NS: new TapeDeck(audio, { pos: [-2.05, 0.9, -9.3] }), dict: new TapeDeck(audio, {}) };
    this.ctxFlags = {}; this.voQ = []; this.voBusy = false; this.runT = 0; this.loopT = 0; this.mode = 'idle'; this.vu = -20; this.vuT = -20; this.inOverlay = false; this.timers = [];
    this._frustum = new THREE.Frustum(); this._pm = new THREE.Matrix4();
    this.save = this.freshSave();
    audio.setEchoSource(() => this.echoPos()); audio.subs = hud.subs;
    this.ai.onState = (a, st) => this.onAtnState(a, st); this.ai.onPager = (a) => { if (!this.save.f.f_S1_15 && this.loop === 1) { this.save.f.f_S1_15 = true; this.say('S1-15'); } };
    this.ai.onBeam = (a) => { if (!this.save.f.f_S1_16 && a.linger > 0.4) { this.save.f.f_S1_16 = true; this.say('S1-16'); } };
    this.ai.onTutorialDone = () => {}; this.onBoard = (hung) => this.setBoardRing(hung);
    this.figures.g = this; this.onFigure = (ev, f, seen) => this.figureEvent(ev, f, seen);
    this.inter = []; this._buildInteractables(); this.ringMesh = null;
  }
  freshSave() { return { v: 1, loop: 1, f: {}, inv: {}, puz: { deck_AB: { ips: 15, vari: 0, drift: -(0.01 + Math.random() * 0.02), head: 0, reel: 'DEMO-HB' }, deck_NS: { ips: 7.5, route: 'speaker', reel: null, head: 0, swapped: false } }, samples: [], sightings: [], sub4k: false, catches: 0, wake: 0, runT: 0, ng: false, doors: {} }; }
  get loop() { return this.save.loop; }
  // ------------------------------------------------------------------ VO queue (no overlapping lines), NG+ lines follow
  say(id, opts = {}) { this.voQ.push({ id, opts }); this._pump(); }
  queueSay(id) { this.say(id); }
  _pump() {
    if (this.voBusy || !this.voQ.length || !this.audio.ctx) return; const { id, opts } = this.voQ.shift(); this.voBusy = true;
    if (this.loop === 4 || opts.memo) this.noise('nz_memo');
    const h = this.audio.say(id, { ...opts, onended: () => { this.voBusy = false; opts.onended && opts.onended(); if (this.save.ng && this.audio.cue(id + '_ng') && !opts.ng) this.voQ.unshift({ id: id + '_ng', opts: { ng: true } }); setTimeout(() => this._pump(), 350); } });
    if (!h) { this.voBusy = false; opts.onended && opts.onended(); setTimeout(() => this._pump(), 10); }
    else this._voGuard = setTimeout(() => { if (this.voBusy) { this.voBusy = false; this._pump(); } }, ((this.audio.cue(id) || {}).duration_sec || 6) * 1000 + 4000);
  }
  tapeId(id) { return this.save.sub4k && this.audio.cue(id + '_sub4k') ? id + '_sub4k' : id; }
  after(sec, fn) { this.timers.push({ t: this.runT + sec, fn }); }
  // ------------------------------------------------------------------ noise + VU
  noise(type, x, z) { const N = NZ[type]; if (!N) return; if (x === undefined) { x = this.player.pos.x; z = this.player.pos.y; } this.ai.noise({ type, x, z, r: type === 'nz_memo' && this.loop === 4 ? 1.0 : N.r, imp: N.imp, cls: N.cls }); this.vuT = Math.max(this.vuT, N.vu); if (N.cls === 'loud') this.lastLoud = { t: this.runT, x, z }; }
  noiseCont(type, x, z, dt) { const N = NZ[type]; this.ai.noise({ type, x, z, r: N.r, imp: N.imp, cls: N.cls, cont: true, dt }); this.vuT = Math.max(this.vuT, N.vu); this.speakerT = this.runT; }
  echoPos() { // splice echo comes from an active figure placement in this loop (scene1 §4); else from the deep end
    if (this.save.f.f_echoes_retired) return null; let best = null, bd = 1e9; const c = this.camera.position;
    for (const f of this.figures.list) if (f.loop === this.loop && f.state === 'active') { const d = f.real.distanceTo(c); if (d < bd) { bd = d; best = f; } }
    if (best) return [best.real.x, 1.4, best.real.z];
    if (this.loop === 1 && this.figures.byId.fig_bg_corrB_1_1.state !== 'consumed') return [0.3, 1.4, -21.0];
    return null;
  }
  // ------------------------------------------------------------------ start / loops
  async start(save) {
    if (save) this.save = save; this.save.loop = this.save.loop || 1; this.mode = 'play'; this.hud.show(true);
    this.enterLoop(this.save.loop, true);
  }
  enterLoop(n, fresh = false) {
    const S = this.save; S.loop = n; this.loopT = 0; this.world.applyLoop(n); this.eng.applyPreset(presetFor(n), n); this.lighting.overrides.exitFlicker = S.f['f_release_L' + n] ? 1 : -1;
    this.figures.resetLoop(n); this.ai.setLoop(n); this.decals.clearLive(); this.ctxFlags = {}; this.ai.tutorialArmed = false; this.setBoardRing(false);
    this.lighting.overrides.fx2Only = (n === 7); if (n === 7) S.sub4k = true;
    this._applyLoopProps(n); this.loopArmed = !!S.f['f_release_L' + n] && n < 8; this.sd = { latched: false, t: 0 }; this.fdOpened = false; this.l7 = null;
    if (fresh) { this.player.setPose(0, 1.75, 0); this.player.floorY = 0; }
    this._exitSign(S.f['f_release_L' + n] ? 0.9 : 0);
    if (n === 1 && fresh && !S.f.f_spawned) { S.f.f_spawned = true; this.world.setDoor('S0', 70, true); this.after(0.4, () => { this.world.setDoor('S0', 0); this.after(0.8, () => this.audio.play('door_latch', { pos: [0, 1.1, 2.75], gain: -2 })); }); this.after(1.6, () => this.say('S1-02')); this.after(4.5, () => this.say(MEMO[1], { memo: true })); }
    else if (MEMO[n] && n > 1) this.after(1.4, () => this.say(MEMO[n], { memo: true }));
    if (n === 8) { this.world.setTally(11); this.tallyPending = true; }
    this.persist();
  }
  _applyLoopProps(n) {
    const S = this.save, W = this.world, A = W.anchors;
    const ns = S.puz.deck_NS; if (A.reel_ns) A.reel_ns.visible = !!ns.reel && (n === 2 || n === 3);
    if (n === 2 && ns.reel === 'JL-11') ns.reel = 'TH-11';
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
    this.after(1.5, () => this.say('L6-05')); this.audio.forceEcho('fire_panel_mute', this.echoPos() || [0.3, 1.4, -21]);
    this.lighting.overrides.panelAmber = 0.4; this.checkRelease();
  }
  setBoardRing(on) {
    if (!this.ringMesh) { this.ringMesh = this.assets.inst('key_ring_obs', {}); this.ringMesh.position.set(-5.13, 1.42, -8.6); this.ringMesh.rotation.y = Math.PI / 2; this.scene.add(this.ringMesh); }
    this.ringMesh.visible = !!on; this.ringOnBoard = !!on;
  }
  // ------------------------------------------------------------------ interactables
  _buildInteractables() {
    const I = (o) => this.inter.push(Object.assign({ r: 0.35, reach: INPUT.tap.reach, when: () => true }, o));
    const L = () => this.loop, F = () => this.save.f, inv = () => this.save.inv;
    // doors
    for (const id of ['NS', 'AUD', 'LIN', 'BTH', 'UT', 'FD', 'S0', 'V1', 'SD', 'V1A', 'D9', 'TR9']) I({ id: 'door_' + id, door: id, r: 0.45, reach: INPUT.tap.doorReach, pos: () => this.doorCentre(id), tap: () => this.tapDoor(id) });
    for (const s of this.layout.sealed_doors) I({ id: 'sealed_' + s.id, r: 0.45, reach: INPUT.tap.doorReach, pos: () => [s.side === 'W' ? -1.42 : 1.42, 1.1, s.pos[1]], tap: () => this.rattle([s.side === 'W' ? -1.42 : 1.42, 1.1, s.pos[1]]) });
    for (const [id, z] of [['LK1', -22.55], ['LK2', -23.35]]) I({ id: 'locker_' + id, r: 0.4, reach: 1.4, pos: () => [-1.42, 1.2, z], tap: () => this.toggleHide(id === 'LK1' ? 'PH4' : 'PH5') });
    // L1
    I({ id: 'cal', pos: () => [2.55, 0.9, -12.5], r: 0.5, when: () => L() === 1 || !F().f_cal_sample_taken, tap: () => this.puzzles.open('cal', { focus: { pos: [2.55, 1.57, -12.5], yaw: -90, pitch: -4 } }) });
    I({ id: 'surveyor', pos: () => [-1.9, 0.85, -9.75], when: () => L() === 1, tap: () => this.puzzles.open('surveyor', { focus: { pos: [-1.25, 1.45, -9.75], yaw: 90, pitch: -38 } }) });
    I({ id: 'board', pos: () => [-1.38, 1.6, -1.8], r: 0.4, tap: () => { const n = this.loop >= 8 ? 12 : 11; this.read(['SUBJECTS ON WING: ' + n, 'chalk · 38 years of dust'], true); if (!F().f_S1_01b) { F().f_S1_01b = true; this.say('S1-01b'); } } });
    I({ id: 'gown', pos: () => [2.66, 1.35, -4.62], when: () => L() <= 5, tap: () => { this.read(['VANE INST. / SLEEP STUDY', '19-11-88 / SUBJ. 04-B'], true); if (L() === 3 && !F().f_L3_03) { F().f_L3_03 = true; this.say('L3-03'); } else if (!F().f_S1_04) { F().f_S1_04 = true; this.say('S1-04'); this.say('S1-04b'); } } });
    I({ id: 'smear', pos: () => [1.4, 1.1, -4.98], r: 0.3, tap: () => { if (!F().f_S1_05) { F().f_S1_05 = true; this.say('S1-05'); } } });
    I({ id: 'height', pos: () => [1.5, 1.44, -3.9], r: 0.3, when: () => L() >= 3, tap: () => { this.read(['T.L.  11', 'J.L.  11 — a centimetre taller'], true); if (!F().f_L3_02) { F().f_L3_02 = true; this.say('L3-02'); } } });
    I({ id: 'roster', pos: () => [-1.85, 0.8, -10.12], r: 0.3, tap: () => this.read(['ROSTER · EAST WING · 19-11-88', 'twelve names · Subj. 01 – 12', 'J. LIND, 11 · T. LIND, 11'], true) });
    I({ id: 'plate', pos: () => [-1.4, 1.65, -20.1], r: 0.35, tap: () => { if (L() >= 7 && F().f_padlock_open && !F().f_grille_open) return this.puzzles.open('grille', { focus: { pos: [-0.5, 1.5, -20.1], yaw: 90, pitch: -6 } }); this.read(['OBSERVATION NINE', 'AUTHORISED STAFF ONLY'], false); if (!F().f_S1_13) { F().f_S1_13 = true; this.say('S1-13'); } } });
    I({ id: 'grille', pos: () => [-1.4, 1.1, -20.4], r: 0.45, when: () => L() >= 7 && F().f_padlock_open && !F().f_grille_open, tap: () => this.puzzles.open('grille', { focus: { pos: [-0.5, 1.5, -20.1], yaw: 90, pitch: -6 } }) });
    I({ id: 'padlock', pos: () => [-1.38, 1.05, -19.4], r: 0.3, when: () => !F().f_padlock_open, tap: () => this.tapPadlock() });
    I({ id: 'bolt', pos: () => [-1.38, 0.9, -18.3], r: 0.3, when: () => !F().f_bolt_open, tap: () => this.tapBolt() });
    // L2 / L3 decks
    I({ id: 'deckAB', pos: () => [2.0, 0.95, -11.3], r: 0.45, when: () => L() === 2, tap: () => this.puzzles.open('deck', { which: 'AB', focus: { pos: [2.0, 1.5, -12.05], yaw: 0, pitch: -38 } }) });
    I({ id: 'rack', pos: () => [-3.0, 1.1, -7.25], r: 0.45, when: () => L() === 2 || L() === 3, tap: () => this.takeReel() });
    I({ id: 'deckNS', pos: () => [-2.05, 0.9, -9.3], r: 0.35, when: () => (L() === 2 || L() === 3), tap: () => { if (!this.save.puz.deck_NS.reel) { this.say('TH-01'); return; } this.puzzles.open('deck', { which: 'NS', focus: { pos: [-1.35, 1.5, -9.3], yaw: 90, pitch: -40 } }); } });
    I({ id: 't05la', pos: () => [2.6, 1.02, -4.15], r: 0.3, when: () => L() === 3, tap: () => this.puzzles.open('dicta', { tape: 'T-05' }) });
    I({ id: 't05ab', pos: () => [3.15, 0.8, -11.2], r: 0.3, when: () => L() === 4, tap: () => this.puzzles.open('dicta', { tape: 'T-05' }) });
    // L4 key board (hold-to-lift handled in update), L5 cabinet, L6 drawer + panel
    I({ id: 'ring', pos: () => [-5.13, 1.42, -8.6], r: 0.3, when: () => L() === 4 && this.ringOnBoard, hold: true, tap: () => {} });
    I({ id: 'cabinet', pos: () => [-4.6, 0.9, -10.0], r: 0.45, tap: () => this.tapCabinet() });
    I({ id: 'drawer', pos: () => [2.3, 0.82, -11.1], r: 0.35, tap: () => this.tapDrawer() });
    I({ id: 'panel', pos: () => [-3.4, 1.35, -10.15], r: 0.35, tap: () => { if (L() === 6 || F().f_panel_unmuted) this.puzzles.open('panel', { focus: { pos: [-3.4, 1.5, -9.4], yaw: 0, pitch: -8 } }); else this.read(['FIRE PANEL · NIGHT MUTE', 'key switch: MUTE'], false); } });
  }
  doorCentre(id) { const d = this.world.doors[id]; if (!d) return [0, -50, 0]; const len = d.width * 0.5, c = d.def.closed_dir; return [d.def.hinge[0] + c[0] * len, (d.y || 0) + 1.1, d.def.hinge[1] + c[1] * len]; }
  rattle(p) { this.audio.play(this.audio.fromPool('door_locked_rattle'), { pos: p, gain: -4, own: true }); this.noise('nz_door_soft', p[0], p[2]); }
  read(lines, paper) { this.puzzles.open('read', { lines, paper }); if (!this.save.f.f_TH01) { this.save.f.f_TH01 = true; } }
  tapDoor(id) {
    const W = this.world, d = W.doors[id], S = this.save, n = this.loop; const p = this.doorCentre(id);
    if (id === 'UT' || id === 'V1A' || (id === 'D9') || (id === 'TR9' && !(n >= 7 && S.f.f_bolt_open))) return this.rattle(p);
    if (id === 'BTH' && n < 4) return this.rattle(p);
    if (id === 'S0') { if (d.angle > 3) { W.setDoor('S0', 0); this.after(0.6, () => this.audio.play('door_latch', { pos: p, gain: -4, own: true })); return; } return this.rattle(p); }
    if (id === 'FD') {
      if (n >= 8) { if (!this.fdOpened) { this.fdOpened = true; W.setDoor('FD', 85); this.audio.play('door_creak_2', { pos: p, gain: -6 }); this.say('E-00'); this.after(5, () => this.say('E-01')); this.after(18, () => this.say('E-02')); this.after(36, () => this.say('E-03')); } return; }
      if (!S.f['f_release_L' + n]) return this.rattle(p);
      if (d.angle < 20) { W.setDoor('FD', 85); this.fdOpened = true; this.audio.play(this.audio.fromPool('door_creak'), { pos: p, gain: -6, own: true }); this.noise('nz_door_soft'); if (n === 1 && !S.f.f_S1_17) { S.f.f_S1_17 = true; this.say('S1-17'); } }
      return;
    }
    if (id === 'SD') { if (d.angle < 20) { W.setDoor('SD', 80); this.sd = { latched: false, t: 0, closing: false }; this.audio.play('door_creak_1', { pos: p, gain: -6, own: true }); } return; }
    const open = d.angle < 20; const tgt = open ? (id === 'V1' ? 85 : 90) : 0;
    W.setDoor(id, tgt); this.save.doors[id] = tgt;
    this.audio.play(open ? this.audio.fromPool('door_creak') : 'door_latch', { pos: p, gain: -6, own: true }); this.noise('nz_door_soft');
    if (!open && id === 'NS' && n === 1 && !S.f.f_S1_11) { S.f.f_S1_11 = true; this.after(1.2, () => { this.audio.play('room9_bolt_close', { pos: [-1.38, 0.9, -18.3], gain: -6 }); this.boltEchoT = this.runT; }); this.after(2.8, () => this.say('S1-11')); }
    if (!open && id === 'V1') this.v1Closed = true;
  }
  takeReel() {
    const ns = this.save.puz.deck_NS, n = this.loop; const want = n === 2 ? 'TH-11' : 'JL-11'; if (ns.reel === want) { this.say('TH-01'); return; }
    ns.reel = want; ns.head = 0; ns.swapped = false; ns.revPlays = 0; this.world.anchors.reel_ns.visible = true; this.audio.play('reel_swap', { pos: [-3.0, 1.1, -7.25], gain: -8 }); this.decks.NS.cueId = null;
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
    if (!S.inv.itm_key_ring_obs) { this.rattle(p); if (!S.f.f_S1_13b) { S.f.f_S1_13b = true; this.say('S1-13b'); } return; }
    if (n === 4) { this.audio.play('key_resist', { pos: p, gain: -4 }); return; }
    if (n === 5) { this.audio.play('key_resist', { pos: p, gain: -2 }); if (!S.f.f_obs_tried_L5) { S.f.f_obs_tried_L5 = true; this.say('L5-07'); } return; }
    if (n === 6) { this.audio.play('key_resist', { pos: p, gain: -2 }); if (!S.f.f_L6_06) { S.f.f_L6_06 = true; this.say('L6-06'); } return; }
    S.f.f_padlock_open = true; this.audio.play('padlock_unlock', { pos: p, gain: -2, own: true }); this.world.anchors.padlock.visible = false; this.say('L7-01b');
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
    this.after(1.6, () => this.say('L7-10', { noEcho: true, onended: () => { this.audio.forceEcho('L7-10', [-3.6, 1.4, -20.2]); this.after(2.6, () => { S.f.f_echoes_retired = true; this.audio.echoesRetired = true; }); } }));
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
      pl.hide = { id: h.id, kind: P.kind, phys: true, eye: P.eye, pos: [h.pose[0], h.pose[1]], gurney: P.gurney }; pl.hideCompromised = near;
      if (P.yawClamp) pl.yawClamp = [h.yaw_deg * D2R, P.yawClamp * D2R]; pl.pitchClamp = P.pitchClamp ? P.pitchClamp * D2R : null;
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
    this.catchT = 0; this.player.locked = true; this.hud.show(false); this.hud.subs.clear(); this.voQ.length = 0;
  }
  _catchTick(dt) {
    this.catchT += dt; const u = this.eng.post.comp.uniforms; u.uFade.value = Math.max(0, 1 - this.catchT / 0.9);
    if (this.catchT >= 2.4 && !this.woke) {
      this.woke = true; if (this.player.hide) this.exitHide(); this.player.locked = true;
      this.ai.resetAll(); this.figures.rearm(); this.decals.clearLive(); this.world.applyLoop(this.loop); this._applyLoopProps(this.loop);
      const B = this.layout.chk_bed; this.player.floorY = 0; this.player.override = { pos: new THREE.Vector3(3.15, 0.78, -2.4), yaw: 90 * D2R, pitch: 70 * D2R };
      this.wakeT = 0; this.say(WAKE[this.save.wake % 4]); this.save.wake++; this.persist();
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
  onAtnState(a, st) { if (st === AS.GRAB) this.puzzles.close(true); if (st === AS.ALERT || st === AS.APPROACH) { if (this.inOverlay && this.puzzles.cur && this.puzzles.cur.kind !== 'read') this.puzzles.close(true); } }
  figureEvent(ev, f, seen) { if (ev === 'consumed' && seen && f.rec) this.save.sightings.push(f.rec); if (ev === 'consumed' && f.id === 'fig_bg_corrB_1_1' && !this.save.f.f_S1_07) { this.save.f.f_S1_07 = true; this.after(1.0, () => this.say('S1-07')); } }
  // ------------------------------------------------------------------ L7 acts
  _l7(dt) {
    const L = this.l7 || (this.l7 = { act: 0, t: 0, w9T: 0, away: false, turnT: 0 }), pl = this.player, S = this.save; L.t += dt;
    const room = this.room;
    if (L.act === 0 && S.f.f_grille_open) L.act = 1;
    if (L.act === 1 && room === 'ALC9') {
      L.act = 2; L.t = 0; pl.locked = true; pl.lookMul = 0.35; this.glideTo(-1.65, -20.1, 90, PLAYER.eye, 0.6);
      this.after(0.6, () => { this.glide = null; pl.override = null; pl.setPose(-1.65, -20.1, 90); pl.locked = true; pl.lookMul = 0.35; });
      this.t08 = this.audio.play(this.tapeId('T-08') === 'T-08_sub4k' ? 'T-08_sub4k' : 'T-08_full', { pos: [-3.6, 0.9, -20.6], loop: true, gain: -2, bus: 'tapes' }); this.t08Id = this.t08 && this.t08.id;
      if (this.t08) this.hud.subs.track(this.t08, (this.audio.cue('T-08_full') || {}).segments || [], 'julian', this.audio, 1);
      this.after(1.2, () => this.say('L7-02')); this.eng.post.setPreset(this.eng.PS, true);
    }
    if (L.act === 2) { // beat 4: centre of the beam on W9 >= 1 s and T-08 past 03.0
      const tp = this._t08Pos(); const W9 = new THREE.Vector3(-2.2, 1.45, -20.1); const on = this.lighting.flashOn && this.lighting.flashLinger(W9) > 0.5;
      L.w9T = on ? L.w9T + dt : Math.max(0, L.w9T - dt * 0.5); if (L.w9T >= 1.0 && tp >= 3.0) { L.act = 3; L.t = 0; this.ctxFlags.revealFig = true; this.say('L7-04'); }
      if (L.t > 40 && !this.lighting.flashOn) { this.lighting.flashOn = true; this.hud.setGlyph('light', true); }
    }
    if (L.act === 3) { // beat 6: turn away >= 70°, back <= 20°; 12 s fallback eases her round herself
      const off = Math.abs(THREE.MathUtils.euclideanModulo(pl.yaw - 90 * D2R + Math.PI, Math.PI * 2) - Math.PI) / D2R;
      if (L.t > 6.0) { if (off >= 70) L.away = true; if (L.away && off <= 20) this._beat6(); }
      if (L.t > 18 && !L.away) { L.away = true; L.turnT = 0; }
      if (L.away && L.t > 18 && L.act === 3) { L.turnT += dt; const k = Math.min(1, L.turnT / 1.4); pl.yaw = THREE.MathUtils.lerp(pl.yaw, 90 * D2R, k * 0.2); if (k >= 1) this._beat6(); }
    }
    if (L.act === 4 && !L.subOff && L.t > 25) this.l7SubOff();
    if (L.act === 4 && L.subOff && L.nineAt != null && this.audio.ctx.currentTime >= L.nineAt) { L.nineAt = null; this.say('L7-09', { onended: () => { L.act = 5; pl.locked = false; pl.lookMul = 1; pl.speedCap = 0.6; this.ctxFlags.l7sub = false; this.puzzles.close(true); } }); }
  }
  _beat6() {
    const L = this.l7; if (L.act !== 3) return; L.act = 4; L.t = 0; this.figures.forceConsume('fig_bg_corrB_7_1'); this.ctxFlags.revealFig = false;
    this.ownRefl = this.figures._mesh({ pose: 'room9_reflection', show: new THREE.Vector3(-2.55, 0, -20.1), yaw: Math.PI / 2 });
    this.say('L7-06'); this.say('L7-07'); this.say('L7-08', { onended: () => { this.ctxFlags.l7sub = true; L.t = 0; this.puzzles.open('recorder', { l7: true }); } });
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
  wipeSave() { this.save = this.freshSave(); try { const req = indexedDB.open('qh_save', 1); req.onsuccess = () => req.result.transaction('slot0', 'readwrite').objectStore('slot0').delete('slot0'); } catch (e) {} }
  // ------------------------------------------------------------------ frame
  update(dt) {
    if (this.mode === 'idle' || this.mode === 'credits') { if (this.mode === 'credits' && this.replay) this.replay.update(dt); return; }
    this.runT += dt; this.loopT += dt; this.save.runT = this.runT;
    this._flushTimers();
    if (this.glide) this._tickGlide(dt);
    this.input.update(dt);
    this._events();
    if (this.mode === 'catch') { this._catchTick(dt); this._systems(dt); return; }
    const was = this.player.locked; if (this.inOverlay) this.player.locked = true;
    this.player.update(dt, this.input);
    if (this.inOverlay) this.player.locked = was;
    this.room = this.player.room;
    this._hidesAuto(dt); this._holdRing(dt); this._seam(dt); this._taps();
    if (this.loop === 1 && !this.ai.tutorialArmed && this.player.pos.y < -16 && this.player.forward().y < -0.2) this.ai.tutorialArmed = true;
    if (this.loop === 7 && this.mode === 'play') this._l7(dt);
    if (this.loop === 8) this._epi(dt);
    this._systems(dt);
    this._audioWorld();
    this.checkRelease();
    if (this.afterTape && !this.voBusy && !this.voQ.length) { const id = this.afterTape; this.afterTape = null; this.say(id); }
    this.hud.update(this.input.lastActive);
    if (this.runT - (this._saveAt || 0) > 8) { this._saveAt = this.runT; this.persist(); }
  }
  _flushTimers() { const keep = []; for (const t of this.timers) { if (this.runT >= t.t) try { t.fn(); } catch (e) { console.warn(e); } else keep.push(t); } this.timers = keep; }
  _systems(dt) {
    this.world.update(dt);
    this.camera.updateMatrixWorld(); this._pm.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse); this._frustum.setFromProjectionMatrix(this._pm);
    const pl = this.player, da = this._daCompliant();
    this.ai.update(dt, { hide: pl.hide, daCompliant: da });
    const beamDist = (p) => { const fl = this.lighting.flashLinger(p instanceof THREE.Vector3 ? p : new THREE.Vector3(p.x, p.y || 1.2, p.z)); return fl > 0 ? (1 - fl) : 99; };
    const atns = this.ai.list.map((a) => ({ live: a.live, pos: a.pos, inFrustum: a.inFrustum, bedAudible: a.s > 0.2, n: a.n, z: a.pos.z }));
    this.figures.update(dt, {
      p: pl.pos, loopT: this.loopT, loop: this.loop, room: this.room,
      t01Playing: !!(this.puzzles.cur && this.puzzles.cur.kind === 'surveyor'),
      calActive: !!this.ctxFlags.calActive, tutorialActive: this.ai.tutorialArmed,
      atnZ: atns.filter((a) => a.live).map((a) => a.pos.z),
      deckABMounted: !!this.ctxFlags.deckABMounted, docOpen: !!this.ctxFlags.docOpen, cabinetOpen: !!this.ctxFlags.cabinetOpen,
      revealFig: !!this.ctxFlags.revealFig, f: this.save.f, yaw: pl.yaw, flashOn: this.lighting.flashOn,
      beamDist, atns, runT: this.runT, crouched: pl.crouch, catches: this.save.catches, doorsOverride: () => this.save.doors,
    });
    this.audio.setVacuum(this.figures.vacuum ? 1 : 0);
    if (this.inOverlay) this.puzzles.update(dt);
    const nearest = this.ai.nearest();
    this.audio.setRing(this._ringLevel(nearest), (this.room === 'AUDC' || this.room === 'R9') ? 3 : 0);
    const u = this.eng.post.comp.uniforms;
    const dread = nearest && nearest.d < 8 ? (1 - nearest.d / 8) * (nearest.a.s || 0) : 0;
    u.uDread.value += (dread - u.uDread.value) * Math.min(1, dt * 2);
    if (this.mode !== 'catch' && !this.ending) u.uFade.value += ((this._fade ?? 1) - u.uFade.value) * Math.min(1, dt * 3);
    const D = this.world.doors;
    this.lighting.update(dt, this.runT, { room: this.room, v1Open: !!(D.V1 && D.V1.angle > 20), sdOpen: !!(D.SD && D.SD.angle > 20), camZ: this.camera.position.z });
    this.vuT += (-20 - this.vuT) * Math.min(1, dt * 1.2); this.vu += (this.vuT - this.vu) * Math.min(1, dt * 8);
    this.hud.setVu(!!pl.mic, this.vu);
    this.hud.setGlyph('light', this.lighting.flashOn); this.hud.setGlyph('mic', pl.mic); this.hud.setGlyph('crouch', pl.crouch || !!pl.hide);
    if (this.releaseT != null && this.loop < 8) {
      const k = Math.min(1, (this.runT - this.releaseT) / 1.2); const st = (Math.sin(this.runT * 17) > 0.25 || k >= 1) ? k * 0.9 : k * 0.2; this._exitSign(st);
    }
    if (this.tallyPending && this.loop === 8) {
      const b = this.world.anchors.board; if (b) { const sp = new THREE.Sphere(); if (b.geometry) { /* skip */ } const c = new THREE.Vector3(-1.38, 1.6, -1.8); if (!this._frustum.containsPoint(c)) { this.world.setTally(12); this.tallyPending = false; } }
    }
    this._hot();
    this.audio.updateListener(this.camera);
  }
  _ringLevel(nearest) {
    if (this.figures.vacuum) return 0; let v = 0.35;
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
    if (this.ambId !== want) {
      if (this.amb) this.amb.stop(1.0);
      this.amb = this.audio.play(want, { loop: true, bus: 'ambience', gain: -10 }); this.ambId = want;
    }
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
    this.lighting.flashOn = !this.lighting.flashOn;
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
    const pl = this.player; if (pl.hide && pl.hide.kind === 'dark') {
      if (this.lighting.flashOn) { this.flashInDark = (this.flashInDark || 0) + dt; if (this.flashInDark > HIDES.dark.flashAutoOff) { this.lighting.flashOn = false; this.audio.play('flashlight_off', { gain: -10 }); } }
      else this.flashInDark = 0;
      if (this.input.move.mag > 0.2 || pl.speed > HIDES.dark.still * 2) { pl.hide = null; pl.hideCompromised = false; }
      return;
    }
    const h = this.hideAt(pl.pos.x, pl.pos.y);
    if (h && h.kind === 'dark' && !pl.hide && pl.speed <= HIDES.dark.still && this.vu <= HIDES.dark.maxVu && this.input.move.mag < 0.1) {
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
  _hot() {
    const pl = this.player; let hot = false, best = null, bd = 1e9;
    for (const it of this.inter) {
      if (it.when && !it.when()) continue; const p = it.pos(); const d = Math.hypot(pl.pos.x - p[0], pl.pos.y - p[2]);
      if (d <= (it.reach || INPUT.tap.reach) + 0.3) { const pr = this._project(p[0], p[1], p[2]); if (pr && Math.hypot(pr.x - window.innerWidth / 2, pr.y - window.innerHeight / 2) < 46 && d < bd) { bd = d; best = it; hot = true; } }
    }
    this.hot = best; this.hud.setHot(hot);
  }
  _taps() {
    const taps = this.input.taps.splice(0, this.input.taps.length); if (this.inOverlay || this.mode !== 'play') return;
    for (const t of taps) this.tryTap(t.x, t.y, !!t.reticle);
  }
  tryTap(sx, sy, reticle = false) {
    const pl = this.player; let best = null, bs = 1e9;
    for (const it of this.inter) {
      if (it.when && !it.when()) continue; const p = it.pos(); const d = Math.hypot(pl.pos.x - p[0], pl.pos.y - p[2]); const reach = it.reach || INPUT.tap.reach;
      if (d > reach) continue;
      const pr = this._project(p[0], p[1], p[2]); if (!pr) continue;
      const scr = reticle ? Math.hypot(pr.x - window.innerWidth / 2, pr.y - window.innerHeight / 2) : Math.hypot(pr.x - sx, pr.y - sy);
      const score = scr + d * 20; if (scr < (reticle ? 70 : 54) * (window.innerWidth / 390) && score < bs) { bs = score; best = it; }
    }
    if (best && !best.hold) best.tap();
  }
  _holdRing(dt) {
    if (this.loop !== 4 || !this.ringOnBoard || this.save.inv.itm_key_ring_obs) { this.ringHold = 0; return; }
    const hold = this.input.lookT || this.input.mouse; if (!hold) { this.ringHold = 0; return; }
    const pr = this._project(-5.13, 1.42, -8.6); const hx = hold.x ?? hold.x0, hy = hold.y ?? hold.y0;
    if (!pr || Math.hypot(pr.x - hx, pr.y - hy) > 56) { this.ringHold = 0; return; }
    this.ringHold = (this.ringHold || 0) + dt;
    if (this.ringHold >= 2.5) this.takeRing();
  }
  takeRing() {
    this.save.inv.itm_key_ring_obs = true; this.setBoardRing(false); this.ringHold = 0;
    this.audio.play('keyring_pickup', { pos: [-5.13, 1.42, -8.6], gain: -4, own: true }); this.noise('nz_ring_clink', -5.13, -8.6);
    for (const a of this.ai.list) if (a.n === 3) a.ringTakenByPlayer = true;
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
      tap(id) { const it = g.inter.find((x) => x.id === id); if (it) it.tap(); },
      takeRing() { g.setBoardRing(true); g.takeRing(); },
      release() { g.save.f['f_release_L' + g.loop] = true; g.checkRelease(); g.loopArmed = true; },
      l7(act) { if (g.loop !== 7) g.qaApi().setLoop(7); g.save.f.f_padlock_open = true; g.save.f.f_grille_open = true; g.world.setGrille(1); g.world.anchors.padlock.visible = false; g.l7 = { act: act || 1, t: 0, w9T: 0, away: false, turnT: 0 }; },
    };
  }
}
