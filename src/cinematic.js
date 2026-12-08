// Title cinematic (story/title_cinematic_storyboard.md DRAFT v2): PART 1 = 68 s narrated INTRO (plays once, no UI),
// PART 2 = 60 s MAIN MENU b-roll loop with QUIET HOURS + New Game (+ Continue) overlaid. Interior shots are rendered
// in-engine through the existing wing (baseline Loop-1 state, L1_intake, flashlight off); exterior shots use the
// separate EXT set (exterior.js, Sculptor's GLB models merged by material). Transitions: every cut is the same smooth fade through black (uFade; the old dissolve (frozen outgoing frame
// over the live incoming shot) is retired), K0 hold at the hand-off / loop seam.
// Audio: everything runs on a private 'cine' bus into the game's master; it fades in over 1.0 s on the first tap
// (iOS needs a gesture) from the current timeline position. Skip: hidden; 2+ taps within 1.5 s reveal it (§4.2).
import * as THREE from 'three';
import { Exterior, EXT_PRESET } from './exterior.js';
import { Q } from './config.js';

export const INTRO_LEN = 68.0, MENU_LEN = 60.0;
// 'seen' flag: deliberately NOT qh-prefixed, because Game.wipeSave() (New Game) clears every /^qh/i localStorage key
export const SEEN_KEY = 'quiet_hours_intro_seen';
export function introSeen() { try { return localStorage.getItem(SEEN_KEY) === '1' || localStorage.getItem('qh_intro_seen') === '1'; } catch (e) { return false; } }
const D2R = Math.PI / 180;
const dB = (d) => Math.pow(10, d / 20);
const clamp01 = (x) => Math.max(0, Math.min(1, x));
const ease = (u) => { u = clamp01(u); return 0.5 * u + 0.5 * u * u * (3 - 2 * u); }; // gentle in/out, never a hard start
const L = (a, b, u) => a + (b - a) * u;
// move(x0,y0,z0,yaw0,pitch0 -> x1,y1,z1,yaw1,pitch1) in degrees (yaw 0 = north/-Z, +90 = west, 180 = south)
const mv = (a, b) => (u) => { const e = ease(u); return [L(a[0], b[0], e), L(a[1], b[1], e), L(a[2], b[2], e), L(a[3], b[3], e), L(a[4], b[4], e)]; };

// out: transition into the NEXT shot. EVERY cut is now the same fade through black: 1.0 s smooth fade-out, 0.3 s hold on black
// (0.15 s either side of the cut), 1.0 s smooth fade-in ('dip'); the old 1.5 s dissolve is no longer used. 'hold' = no cut at all
// (I7 -> M1 hand-off and the M6 -> M1 loop seam are the same K0 frame, so the picture just carries on).
export const FADE = { out: 1.0, hold: 0.3, inn: 1.0, introIn: 1.2 };
const K0 = [3.0, 2.6, 47.5, 0, -4];
// outdoor camera: full smoothstep (zero velocity at both ends) + a faint wind/handheld drift that dies away at the ends so K0 is still exact
const sm = (u) => { u = clamp01(u); return u * u * (3 - 2 * u); };
const mvE = (a, b, k = 0) => (u) => { const e = sm(u), env = Math.sin(Math.PI * u), dy = (0.5 * Math.sin(u * 5.1 + k) + 0.2 * Math.sin(u * 11.3 + k * 2)) * env, dp = 0.28 * Math.sin(u * 4.3 + k * 1.7) * env;
  return [L(a[0], b[0], e), L(a[1], b[1], e), L(a[2], b[2], e), L(a[3], b[3], e) + dy, L(a[4], b[4], e) + dp]; };
// outdoor light cues per shot (u = 0..1 through the shot): lamp 0..1 (0 = dead), flick = stutter amount, hl/hlU/hlDir = headlight sweep
const bump = (x) => (x <= 0 || x >= 1 ? 0 : Math.pow(Math.sin(Math.PI * x), 1.4));
const fxI1 = (u) => ({ lamp: u < 0.84 ? 1 : 0, flick: clamp01((u - 0.7) / 0.14), hl: bump((u - 0.22) / 0.4), hlU: clamp01((u - 0.22) / 0.4), hlDir: 1 });                 // car lights sweep in, then the lamp stutters and dies
const fxI7 = (u) => ({ lamp: u < 0.14 ? 0 : 1, flick: u < 0.14 ? 1 : clamp01(1 - (u - 0.14) / 0.24), hl: 0, hlU: 0, hlDir: 1 });                                          // dead lamp stutters back on, steady by K0
const fxM1 = (u) => ({ lamp: u < 0.84 ? 1 : 0, flick: Math.max(0.8 * bump((u - 0.5) / 0.2), clamp01((u - 0.72) / 0.12)), hl: 0, hlU: 0, hlDir: 1 });                      // steady at K0, a stutter mid-shot, dies before the cut
const fxM6 = (u) => ({ lamp: u < 0.2 ? 0 : 1, flick: u < 0.2 ? 1 : clamp01(1 - (u - 0.2) / 0.3), hl: bump((u - 0.25) / 0.4), hlU: clamp01((u - 0.25) / 0.4), hlDir: -1 });  // lamp relights as headlights sweep the other way, steady by K0
const INTRO = [
  { id: 'I1', t0: 0, t1: 12, ext: true, cam: mvE([-7.5, 5.2, 57, -13, 2], [3.5, 2.7, 51.5, 1, -1], 0.3), fx: fxI1, out: 'dip', bed: 'ext' },       // crane down + truck right, counter-panning
  { id: 'I2', t0: 12, t1: 21, cam: mv([0.75, 1.57, 0.95, 180, -1], [-0.35, 1.57, 0.6, 180, -1]), out: 'dip', bed: 'int' },
  { id: 'I3', t0: 21, t1: 31, cam: mv([-0.75, 1.5, -1.75, -90, -6], [-0.75, 1.5, -3.05, -90, -6]), out: 'dip', bed: 'int' },
  { id: 'I4', t0: 31, t1: 41, cam: mv([0, 1.57, 1.6, 0, 0], [0, 1.57, 0.2, 0, 0]), out: 'dip', bed: 'int' },
  { id: 'I5', t0: 41, t1: 49, cam: mv([0.75, 1.35, -6.75, 52, 4], [0.25, 1.35, -7.35, 56, 4]), out: 'dip', bed: 'int' },
  { id: 'I6', t0: 49, t1: 56, cam: mv([0.35, 0.55, -2.55, 8, -25], [0.35, 0.55, -2.76, 8, -25]), out: 'dip', bed: 'int' },
  { id: 'I7', t0: 56, t1: 68, ext: true, cam: mvE([10.5, 2.1, 56, 11, -1], K0, 1.1), fx: fxI7, out: 'hold', bed: 'ext' },                              // truck left + push in to K0
];
const MENU = [
  { id: 'M1', t0: 0, t1: 14, ext: true, cam: mvE(K0, [-5.5, 4.3, 54.5, -9.5, -1], 2.0), fx: fxM1, out: 'dip', bed: 'ext' },                          // from K0: slow crane up + pull back, arcing left
  { id: 'M2', t0: 14, t1: 24, cam: mv([0, 1.57, -3.0, 180, -8], [0, 1.57, -1.2, 180, -8]), out: 'dip', bed: 'int', doors: { V1: 88 } },
  { id: 'M3', t0: 24, t1: 33, cam: mv([-0.6, 1.45, -2.9, -52, 0], [-0.25, 1.45, -3.35, -56, 0]), out: 'dip', bed: 'int' },
  { id: 'M4', t0: 33, t1: 43, cam: mv([0.7, 1.42, -13.75, -148, -9], [1.0, 1.42, -13.45, -155, -9]), out: 'dip', bed: 'int', expMul: 3.0 },
  { id: 'M5', t0: 43, t1: 52, cam: mv([0.3, 1.57, -8.6, 0, 0], [0.3, 1.57, -10.0, 0, 0]), out: 'dip', bed: 'int' },
  { id: 'M6', t0: 52, t1: 60, ext: true, cam: mvE([9.5, 5.4, 58, 11, 3], K0, 3.3), fx: fxM6, out: 'hold', bed: 'ext' },                              // crane down + truck left into K0
];
// narration (§3; N10 cut by the user in build 30: 0:51.5-0:56.1 is silent, INTRO-10 is unused): file start = line start - 0.10 s lead (every file has 0.10 s of silence before its first sound)
const VO = [['INTRO-01', 3.5], ['INTRO-02', 7.1], ['INTRO-03', 12.0], ['INTRO-04', 16.4], ['INTRO-05', 23.3], ['INTRO-06', 30.1], ['INTRO-07', 33.7],
  ['INTRO-08', 40.5], ['INTRO-09', 46.3], ['INTRO-11', 58.1]].map(([id, t]) => ({ id, t: t - 0.10 }));
// [time s, cue, dB, playback rate]. Outdoor spots reuse existing cues as stand-ins (see Echoes brief): tree/building creaks (settle_creak, slowed), the gate (door_creak, slowed),
// chain-link rattle (door_locked_rattle) and the lamp's dying / relighting buzz (buzz_*), all low and far under the wind beds
// Echoes' exterior SFX set (audio/exterior_sfx): [time s, cue, dB, playback rate, loop?]. Branch creaks / ice cracks, gate hinges and fence rattles
// play at rate 1.0 (already heavy); gate hinges +2 dB (they read 2.5-4 dB lower than door_creak); the wind-driven fence rattle -3 dB.
// Lamp die-offs: ext_lamp_dieoff_1 pops at 8.408 s into the clip, ext_lamp_dieoff_2 at 7.705 s (measured). They start so the pop lands on the visual dropout (lamp 0 at u = 0.84):
// intro I1 0.84 * 12 = 10.08 s -> start 1.67 s; menu M1 0.84 * 14 = 11.76 s -> start 4.05 s. Lamp buzz loops are played once (loop: false).
const SPOT_INTRO = [[1.67, 'ext_lamp_dieoff_1', -27], [5.0, 'ext_branch_creak_3', -29], [8.6, 'ext_fence_rattle_wind_1', -35], [15.0, 'ext_gate_hinge_long_1', -24], [34.0, 'drip_distant_2', -20], [44.0, 'ext_ice_crack_1', -24],
  [57.6, 'ext_lamp_buzz_loop_1', -29, 1, false], [60.6, 'ext_gate_hinge_short_1', -27], [64.0, 'ext_branch_creak_4', -31]];
const SPOT_MENU = [[4.05, 'ext_lamp_dieoff_2', -28], [4.2, 'ext_gate_hinge_short_2', -27], [8.0, 'ext_branch_creak_1', -30], [18.0, 'ext_gate_hinge_long_2', -25], [21.0, 'drip_distant_3', -21], [28.0, 'ext_ice_crack_2', -24], [38.0, 'tape_transport_click', -24],
  [53.5, 'ext_lamp_buzz_loop_2', -29, 1, false], [55.2, 'ext_fence_rattle_hit_1', -33], [57.4, 'ext_branch_creak_2', -31]];
// one far car pass per cinematic, on an exterior shot, never under narration: intro I1 at 0.2 s (ends ~1 s before N1 at 3.5 s, faded out 2.5-3.4 s), menu M1 at 0.5 s
const CAR = { intro: [0.2, 'ext_car_pass_2', -20], menu: [0.5, 'ext_car_pass_1', -20] };
const LVL = { ext: -22, int: -20, music: -5, snow: -22 };
// story/title_cinematic_storyboard.md §3 (N1..N11), split at the clip's own phrase segments (audio_manifest.json INTRO-xx.segments)
const SUBS = [
  [3.80, 5.59, 'The county hired me.'],
  [7.10, 8.57, 'To inspect the'], [9.37, 10.95, '...Vane Institute...'],
  [12.00, 13.79, '...before they tear it down.'],
  [16.40, 18.47, 'Forensic audiologist.'], [18.79, 20.84, 'I authenticate recordings.'], [21.14, 22.72, 'For courts, mostly.'],
  [23.30, 27.46, "The county's surveyor left a recorder running overnight..."], [27.76, 29.55, 'in the sealed east wing.'],
  [30.10, 31.70, 'It picked up knocking.'],
  [33.70, 34.81, 'On glass.'], [35.26, 38.16, 'From inside a room with no power...'], [38.51, 39.75, 'and no way in.'],
  [40.50, 43.38, "They'd like me to sign off on 'pipes'."],
  [46.30, 49.31, "That wing's been sealed since the eighties."],
  [58.10, 60.15, 'Someone wanted to be heard.'],
];
const SUBS_ON = Q.get('subs') !== '0';

const CSS = `
#title.cine { display: block; transition: opacity 1.4s; }
#title.cine-boot h1, #title.cine-boot #tChoices, #title.cine-boot #tHead, #title.cine-boot::before { transition: none !important; }
#title.cine #tWrap { margin: 0; position: absolute; inset: 0; pointer-events: none; }
#title.cine #tTap, #title.cine #tLoad { display: none !important; }
#title.cine h1 { position: absolute; left: 0; right: 0; top: 38%; transform: translateY(-50%); opacity: 0; transition: opacity 2s ease; }
#title.cine #tChoices { position: absolute; left: 0; right: 0; top: 46%; transform: translateY(-50%); margin: 0; gap: 6px; opacity: 0; transition: opacity 2s ease; pointer-events: none; }
#title.cine.has-cont #tChoices { top: 45.7%; }
#title.cine #tNew { font-size: 12px; letter-spacing: .3em; color: #eeeae4; opacity: 1; animation: breathe 3.2s ease-in-out infinite; }
#title.cine.has-cont #tNew { font-size: 11px; letter-spacing: .26em; color: #d8d3cc; animation: none; opacity: .82; }
#title.cine #tHead { position: absolute; left: 0; right: 0; top: 56%; margin: 0; opacity: 0; transition: opacity 2s ease; }
#title.cine::before { content: ""; position: absolute; left: -10%; right: -10%; top: 24%; height: 34%; background: radial-gradient(ellipse at 50% 50%, rgba(0,0,0,0.22), rgba(0,0,0,0) 68%); opacity: 0; transition: opacity 2s ease; pointer-events: none; }
#title.cine.m-title h1, #title.cine.m-title::before { opacity: 1; }
#title.cine.m-new #tChoices { opacity: 1; pointer-events: auto; }
#title.cine.m-new #tWrap { pointer-events: auto; }
#title.cine.m-head #tHead { opacity: 1; }
#title.cine.m-quick h1, #title.cine.m-quick #tChoices, #title.cine.m-quick #tHead, #title.cine.m-quick::before { transition-duration: .6s; }
#title.cine.m-gone h1, #title.cine.m-gone #tChoices, #title.cine.m-gone #tHead, #title.cine.m-gone::before { opacity: 0 !important; pointer-events: none !important; transition-duration: .6s; }
#cSkip { position: fixed; right: calc(24px + var(--sar)); bottom: calc(28px + var(--sab)); min-width: 64px; min-height: 44px; padding: 0 0 0 .3em; border: 0; background: none;
  font: 300 11px "Helvetica Neue", Helvetica, Arial, sans-serif; letter-spacing: .3em; color: #c9c4c0; text-shadow: 0 1px 1px #1a1a1c; opacity: 0; pointer-events: none;
  transition: opacity .6s ease-out; z-index: 12; touch-action: none; -webkit-tap-highlight-color: transparent; }
#cSkip.on { opacity: .6; pointer-events: auto; }
#cSkip.off { transition: opacity 1s ease-in; }
#cSkip.gone { transition: opacity .3s; opacity: 0 !important; pointer-events: none !important; }
/* tap gate: black, one faint line, no buttons (iOS needs a real user-activation gesture before Web Audio can start) */
#cGate { position: fixed; inset: 0; z-index: 40; background: #000; display: flex; align-items: center; justify-content: center; touch-action: none; -webkit-tap-highlight-color: transparent; cursor: default; }
#cGate span { font: 400 13px Georgia, "Times New Roman", "Iowan Old Style", serif; letter-spacing: .34em; padding-left: .34em; color: rgba(214,209,203,.34); text-transform: lowercase; opacity: 0; transition: opacity 1.6s ease; }
#cGate.ready span { opacity: 1; }
#cGate.out { transition: opacity .7s ease; opacity: 0; }
/* intro narration subtitles: small serif white ~70%, soft shadow, lower third above the home bar, no box */
#cSubs { position: fixed; left: 9%; right: 9%; bottom: calc(104px + var(--sab)); z-index: 11; pointer-events: none; text-align: center;
  font: 400 15px/1.38 Georgia, "Times New Roman", "Iowan Old Style", serif; letter-spacing: .012em; color: rgba(255,255,255,.7);
  text-shadow: 0 1px 3px rgba(0,0,0,.95), 0 0 12px rgba(0,0,0,.85); opacity: 0; transition: opacity .3s ease; }
#cSubs.on { opacity: 1; }
`;

// inject the cinematic title CSS at import time, so main.js can hide the stock title (zero chrome) while the wing loads
const styleEl = document.createElement('style'); styleEl.id = 'cineCss'; styleEl.textContent = CSS; document.head.appendChild(styleEl);

export class Cinematic {
  constructor({ eng, audio, titleEl, hasContinue, onStart }) {
    Object.assign(this, { eng, audio, titleEl, hasContinue, onStart });
    this.mode = 'idle'; this.t = 0; this.snowT = 0; this.fade = 1; this.extraFade = 1; this.shot = null; this.dis = null; this.audioOn = false; this.voFired = new Set(); this.spotsFired = new Set();
    this.lastMenuT = 0; this.menuLoops = 0; this.taps = []; this.skipHideAt = 0; this.wall = 0; this.events = []; this.disposed = false;
    this.styleEl = styleEl; titleEl.classList.add('cine'); requestAnimationFrame(() => requestAnimationFrame(() => titleEl.classList.remove('cine-boot'))); if (hasContinue) titleEl.classList.add('has-cont');
    document.getElementById('tChoices').classList.remove('hidden');
    const cont = document.getElementById('tContinue'); if (cont) cont.classList.toggle('hidden', !hasContinue);
    const sk = document.createElement('button'); sk.id = 'cSkip'; sk.type = 'button'; sk.textContent = 'Skip'; sk.setAttribute('aria-label', 'Skip intro'); document.body.appendChild(sk); this.skipEl = sk;
    sk.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); this._unlockAudio(); if (sk.classList.contains('on')) this.skip(); });
    this._onTap = (e) => this._tap(e); document.addEventListener('pointerdown', this._onTap, true);
    // activation listeners: iOS grants user activation on touch pointerup / touchend / click (NOT touch pointerdown), so the unlock listens to those
    this._onUp = (e) => this._activate(e);
    for (const ev of ['pointerup', 'touchend', 'click']) document.addEventListener(ev, this._onUp, true);
    this._onKey = (e) => { if (e.code === 'Enter' || e.code === 'Space') this._activate(e); }; window.addEventListener('keydown', this._onKey, true);
    this._onVis = () => { if (!document.hidden && this.audioOn && !this.disposed) { const A = this.audio; try { A.unlock(); } catch (e) {} } };
    document.addEventListener('visibilitychange', this._onVis);
    this.gated = false; this.want = null;
    if (SUBS_ON) { const sb = document.createElement('div'); sb.id = 'cSubs'; sb.setAttribute('aria-live', 'polite'); document.body.appendChild(sb); this.subsEl = sb; }
    // EXT set + dissolve resources
    const r = eng.renderer; this.ext = new Exterior({ renderer: r, aspect: eng.camera.aspect, bh: eng.bh });
    this.snapRT = new THREE.WebGLRenderTarget(eng.bw, eng.bh, { type: THREE.UnsignedByteType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
    const C = eng.post.comp;
    this.snapMat = new THREE.ShaderMaterial({ uniforms: C.uniforms, vertexShader: C.vertexShader, defines: { ...(C.defines || {}) }, depthTest: false, depthWrite: false,
      fragmentShader: C.fragmentShader.replace('#include <colorspace_fragment>', 'gl_FragColor = sRGBTransferOETF(gl_FragColor);') });
    this.ovMat = new THREE.ShaderMaterial({ uniforms: { tSnap: { value: this.snapRT.texture }, uA: { value: 0 } }, transparent: true, depthTest: false, depthWrite: false,
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
      fragmentShader: `uniform sampler2D tSnap; uniform float uA; varying vec2 vUv; void main(){ gl_FragColor = vec4(texture2D(tSnap, vUv).rgb, uA); }` });
    const qg = new THREE.BufferGeometry(); qg.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3)); qg.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2));
    this.ovQuad = new THREE.Mesh(qg, this.ovMat); this.ovQuad.frustumCulled = false; this.ovScene = new THREE.Scene(); this.ovScene.add(this.ovQuad); this.ovCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    // Post.render() ends with pass(comp, null); redirect that one pass into the snapshot target while capturing
    const post = eng.post, orig = post.pass.bind(post); this._origPass = orig;
    post.pass = (mat, target) => (this._capture && mat === post.comp && target === null) ? orig(this.snapMat, this.snapRT) : orig(mat, target);
    this._onResize = () => { this.ext.setAspect(eng.camera.aspect); this.snapRT.setSize(eng.bw, eng.bh); };
    window.addEventListener('resize', this._onResize);
    this._precompile(); this.ext.ready.then(() => { if (!this.disposed) this._precompile(); });
  }
  _precompile() { // compile the EXT programs + the snapshot variant up front so the first dissolve never hitches
    const e = this.eng; try { e.renderer.compile(this.ext.scene, this.ext.camera); this._render(MENU[0], 0, 0, true); this._render(MENU[1], 0, 0, true); } catch (err) { window.__errors && window.__errors.push('cine precompile: ' + (err && err.message || err)); }
  }
  // ------------------------------------------------------------------------------------------------ modes
  // tap gate: hold black with "tap to begin" until the first user-activation gesture, then unlock audio and start the intro / menu loop from t = 0
  showGate(want) {
    if (this.disposed) return; this.want = want; this.gated = true; this.mode = 'gate';
    const g = document.createElement('div'); g.id = 'cGate'; const sp = document.createElement('span'); sp.textContent = 'tap to begin'; g.appendChild(sp); document.body.appendChild(g); this.gateEl = g;
    requestAnimationFrame(() => requestAnimationFrame(() => g.classList.add('ready')));
    this.ev('gate');
  }
  _activate(e) {
    if (this.disposed) return;
    if (e && e.type === 'pointerup' && e.pointerType === 'mouse' && e.button !== 0) return;
    this._unlockAudio();
    if (!this.gated) return;
    this.gated = false; this.ev('gateTap:' + (e ? e.type : 'key'));
    const g = this.gateEl; this.gateEl = null;
    if (g) { // keep the (invisible) gate on top briefly so the trailing synthetic click can't land on Continue / New Game
      g.classList.add('out'); for (const ev of ['pointerdown', 'pointerup', 'touchstart', 'touchend', 'click']) g.addEventListener(ev, (x) => { x.stopPropagation(); if (x.cancelable) x.preventDefault(); }, { passive: false });
      setTimeout(() => g.remove(), 800);
    }
    if (this.want === 'menu') this.playMenu(); else this.playIntro();
  }
  playIntro() { this.mode = 'intro'; this.t = 0; this.shot = null; this._lastW = 0; if (this.audioOn) this._music(0); this.ev('intro'); } // the tap gate unlocks audio BEFORE the mode is 'intro', so _unlockAudio's own intro branch never ran: start the score here (build 30)
  playMenu(fromSkip = false) {
    this.mode = 'menu'; this.t = 0; this.menuStart = this.wall; this.shot = null; this.dis = null;
    try { localStorage.setItem(SEEN_KEY, '1'); } catch (e) {}
    const T = this.titleEl; T.classList.remove('m-gone'); this.skipEl.classList.add('gone'); this.skipEl.classList.remove('on');
    this._menuTimers(0.0);
    if (this.audioOn) this._menuAudio(0);
    this.ev('menu');
  }
  _menuTimers(delay) {
    const T = this.titleEl; clearTimeout(this._mt1); clearTimeout(this._mt2); clearTimeout(this._mt3); clearTimeout(this._mt4);
    this._mt1 = setTimeout(() => T.classList.add('m-title'), delay * 1000);
    this._mt2 = setTimeout(() => T.classList.add('m-new', 'm-head'), (delay + 1.0) * 1000);
    this._mt3 = setTimeout(() => T.classList.remove('m-head'), (delay + 1.0 + 8.0) * 1000);
  }
  skip() {
    if (this.mode !== 'intro' || this.skipping) return; this.skipping = true; this.ev('skip');
    this.skipEl.classList.add('gone'); this.skipEl.classList.remove('on');
    if (this.audioOn) { if (this.mus) { try { this.mus.stop(0.8); } catch (e) {} this.mus = null; } this.audio.stopVo(0.5); for (const h of this.voHandles || []) { try { h.stop(0.5); } catch (e) {} } this.voHandles = []; this._fadeAll(0.8); }
    this.skipT = 0; // 0..0.8 s fade to near-black, then menu at K0 fades up over 1.2 s
  }
  startGame(fresh) {
    if (this.mode === 'leaving' || this.disposed) return; this.ev('newgame'); this._unlockAudio();
    this.mode = 'leaving'; this.leaveT = 0; this.titleEl.classList.add('m-gone');
    if (this.audioOn) this._fadeAll(1.5, true);
    this.leaveFresh = fresh;
  }
  // ------------------------------------------------------------------------------------------------ input
  _tap(e) {
    if (this.disposed || this.gated) return;
    if (!e || e.pointerType === 'mouse') this._unlockAudio(); // touch pointerdown is not user activation on iOS; the pointerup/touchend listener handles it
    if (this.mode !== 'intro' || this.skipping || e.target === this.skipEl) return;
    const now = performance.now() / 1000; this.taps = this.taps.filter((x) => now - x < 1.5); this.taps.push(now);
    if (this.skipEl.classList.contains('on')) this.skipHideAt = now + 4.0;
    else if (this.taps.length >= 2) { this.skipEl.classList.remove('off'); this.skipEl.classList.add('on'); this.skipHideAt = now + 4.0; this.ev('skipShown'); }
  }
  // ------------------------------------------------------------------------------------------------ audio
  _unlockAudio() {
    if (this.disposed) return; const A = this.audio;
    if (this.audioOn) { // already wired: a later activation gesture (e.g. after an iOS interruption / app switch) just makes sure the context is running again
      if (A.ctx && A.ctx.state !== 'running') { try { A.unlock(); } catch (e) {} this.ev('audioResume:' + A.ctx.state); }
      return;
    }
    try { A.unlock(); } catch (e) { return; }
    if (!A.ctx) return; this.audioOn = true;
    const c = A.ctx; this.bus = c.createGain(); this.bus.gain.value = 0; this.bus.connect(A.master); A.bus.cine = this.bus;
    this.bus.gain.setValueAtTime(0, c.currentTime); this.bus.gain.linearRampToValueAtTime(1, c.currentTime + 1.0);
    A.preload(['ext_wind_loop', 'ext_wind_close_loop', 'ext_snowfall_loop', 'corridor_dread_bed', 'intro_score_full', 'title_theme_noring', ...VO.map((v) => v.id), ...[...SPOT_INTRO, ...SPOT_MENU].map((x) => x[1]), ...Object.values(CAR).map((x) => x[1])].filter((id, i, a) => A.cue(id) && a.indexOf(id) === i));
    this.beds = { int: A.play('corridor_dread_bed', { bus: 'cine', loop: true, gain: -60 }) };
    // the two wind beds share one gust timeline: start them together, once both are decoded, at one common audio-clock time (sample-locked)
    A.preload(['ext_wind_loop', 'ext_wind_close_loop']).then(() => {
      if (this.disposed || !this.audioOn) return; const when = c.currentTime + 0.05;
      this.beds.ext = A.play('ext_wind_loop', { bus: 'cine', loop: true, gain: -60, when });
      this.beds.ext2 = A.play('ext_wind_close_loop', { bus: 'cine', loop: true, gain: -60, when });
      this.windLockAt = when; this.ev('windLock');
    });
    this.beds.snow = A.play('ext_snowfall_loop', { bus: 'cine', loop: true, gain: -60 });
    if (this.mode === 'intro') { for (const v of VO) if (v.t < this.t - 0.05) this.voFired.add(v.id); for (const s of SPOT_INTRO) if (s[0] < this.t) this.spotsFired.add('i' + s[0]); this._music(this.t); }
    else if (this.mode === 'menu') this._menuAudio(this.t);
    this.ev('audio');
  }
  _music(off, cue = 'intro_score_full', len = 67.5) { // intro: the 68 s score, file time = intro time (starts at t = 0, fades itself in); menu: the ring-free title theme (42 s)
    if (!this.audioOn || off >= len) return; if (this.mus) { try { this.mus.stop(0.5); } catch (e) {} this.mus = null; }
    // build 31: never hand play() a cue that is still decoding (the 68 s score can take seconds on iPhone). Wait for the buffer, then start it
    // at the offset the cinematic has reached by then (this.t), fading in if it joins mid-piece. A failed decode is retried once, then the cue
    // is streamed through an <audio> element instead (no 26 MB PCM decode). A newer _music call / mode change / skip / dispose cancels it.
    const A = this.audio, tok = this._musTok = (this._musTok || 0) + 1, mode = this.mode, t0 = this.t, id = A.cueId(cue);
    const live = () => !this.disposed && this.audioOn && tok === this._musTok && this.mode === mode && !(mode === 'intro' && this.skipping);
    const at = () => off + (this.t - t0);
    const start = () => {
      if (!live()) return; const o = at(); if (o >= len) return; const c = A.ctx;
      this.mus = A.play(cue, { bus: 'cine', gain: LVL.music - 4 * (this._duck || 0), when: c.currentTime + Math.max(0, -o), offset: Math.max(0, o), fadeIn: o > 0.1 ? 0.4 : 0 });
      this.ev('music:' + id + '@' + Math.max(0, o).toFixed(2));
    };
    if (A.buffers.has(id)) { start(); return; }
    this.ev('musicWait:' + id);
    A.buffer(id).then((b) => {
      if (b) return start();
      A.loading.delete(id); this.ev('musicRetry:' + id);
      setTimeout(() => { if (!live()) return; A.buffer(id).then((b2) => { if (b2) start(); else this._musicStream(cue, at, len, live); }); }, 800);
    });
  }
  _musicStream(cue, at, len, live) { // last resort for a cue Web Audio could not decode: stream it with an <audio> element routed into the cine bus
    try {
      const A = this.audio, cm = A.cue(cue); if (!cm || !live()) return; const el = new Audio(); el.preload = 'auto'; el.setAttribute('playsinline', ''); el.src = `./audio/${cm.path}.${A.fmt}`;
      const src = A.ctx.createMediaElementSource(el), g = A.ctx.createGain(); g.gain.value = Math.pow(10, (LVL.music - 4 * (this._duck || 0)) / 20); src.connect(g); g.connect(this.bus);
      const h = { id: cue, stopped: false, g, src: null, el,
        stop: (f = 0.3) => { h.stopped = true; const t = A.ctx.currentTime; g.gain.setTargetAtTime(0, t, f / 3); setTimeout(() => { try { el.pause(); el.removeAttribute('src'); el.load(); src.disconnect(); } catch (e) {} }, (f + 0.1) * 1000); },
        setGain: (d, tc = 0.05) => g.gain.setTargetAtTime(Math.pow(10, d / 20), A.ctx.currentTime, tc) };
      el.addEventListener('loadedmetadata', () => { if (!live() || h.stopped) return; const o = at(); if (o >= len) return; try { el.currentTime = Math.max(0, o); } catch (e) {} const p = el.play(); if (p && p.catch) p.catch(() => this.ev('musicStreamFail')); }, { once: true });
      this.mus = h; this.ev('musicStream:' + cue);
    } catch (e) { this.ev('musicStreamFail'); }
  }
  _menuAudio(tm) { this.spotsFired.clear(); this._music(tm - 6.0, 'title_theme_noring', 41.5); }
  _fadeAll(sec, kill = false) {
    if (!this.audioOn) return; const c = this.audio.ctx, g = this.bus.gain, t = c.currentTime;
    g.cancelScheduledValues(t); g.setValueAtTime(g.value, t); g.linearRampToValueAtTime(0.0001, t + sec);
    if (!kill) { g.setValueAtTime(0.0001, t + sec + 0.05); g.linearRampToValueAtTime(1, t + sec + 1.25); this._refireAfter = t + sec + 0.05; }
  }
  // bed crossfade: smoothstep centred on each shot boundary (+-0.6 s), so the wind / room-tone swap happens under the black, not as a pop
  _extWeight(shot, t) {
    const list = this.mode === 'intro' ? INTRO : MENU; const ext = shot && shot.bed === 'ext' ? 1 : 0; let w = ext;
    for (const s of list) { if (s.out === 'hold' || s === list[list.length - 1]) continue; const d = t - s.t1; if (Math.abs(d) < 0.6) { const a = s.bed === 'ext' ? 1 : 0, nx = list[list.indexOf(s) + 1], b = nx.bed === 'ext' ? 1 : 0; w = L(a, b, sm((d + 0.6) / 1.2)); } }
    return w;
  }
  _audioTick(shot) {
    if (!this.audioOn) return; const A = this.audio, c = A.ctx, t = this.t;
    let voOn = false;
    if (this.mode === 'intro' && !this.skipping) {
      for (const v of VO) {
        const cue = A.cue(v.id); const dur = cue ? cue.duration_sec : 4;
        if (t >= v.t - 0.1 && t < v.t + dur) voOn = true;
        if (!this.voFired.has(v.id) && t >= v.t - 0.35) { this.voFired.add(v.id); const h = A.play(v.id, { bus: 'cine', when: c.currentTime + Math.max(0, v.t - t) }); if (h) { (this.voHandles = this.voHandles || []).push(h); this.ev('vo:' + v.id); } }
      }
      for (const [st, id, g, r, lp] of SPOT_INTRO) if (!this.spotsFired.has('i' + st) && t >= st) { this.spotsFired.add('i' + st); const o = { bus: 'cine', gain: g, rate: r || 1 }; if (lp === false) o.loop = false; A.play(id, o); }
      this._carTick('intro', t);
      A.setRing(0, 0, -1); // no tinnitus in the intro (build 30): the ringing first arrives in-game (game.js drives setRing every frame once play starts)
    } else if (this.mode === 'menu') {
      for (const [st, id, g, r, lp] of SPOT_MENU) if (!this.spotsFired.has('m' + st) && t >= st) { this.spotsFired.add('m' + st); const o = { bus: 'cine', gain: g, rate: r || 1 }; if (lp === false) o.loop = false; A.play(id, o); }
      this._carTick('menu', t);
      A.setRing(0, 0, -1); // and none in the menu
    }
    const duck = voOn ? 1 : 0; if (duck !== this._duck) { this._duck = duck; this.ev('duck:' + duck); }
    const tc = duck ? 0.08 : 0.2;
    const extW = this._extWeight(shot, t);
    const w = (x) => (x < 0.001 ? -60 : 20 * Math.log10(x));
    if (this.beds.ext) this.beds.ext.setGain(LVL.ext - 3 * duck + w(extW), tc);
    // second wind layer (brighter, with the gap moan, sample-locked to the first): swells and ebbs like gusts, so the outdoor bed isn't one flat loop
    if (this.beds.ext2) { const gust = 0.5 + 0.5 * Math.sin(this.wall * 0.37) * Math.sin(this.wall * 0.11 + 1.0); this.beds.ext2.setGain(LVL.ext - 9 + 9 * gust - 3 * duck + w(extW), 0.6); }
    if (this.beds.snow) this.beds.snow.setGain(LVL.snow - 3 * duck + w(extW), tc); // snowfall hush: same exterior weighting / fades as the wind beds
    if (this.carIntro && !this.carIntro.faded && t >= 2.5) { this.carIntro.faded = true; this.carIntro.h.stop(0.9); } // intro car pass gone before N1 (3.5 s)
    if (this.beds.int) this.beds.int.setGain(LVL.int - 3 * duck + w(1 - extW), tc);
    if (this.mus) this.mus.setGain(LVL.music - 4 * duck, tc);
  }
  _carTick(which, t) { // one distant car pass per cinematic (not per menu loop); the intro pass fades out before the first narration line (3.5 s)
    this.carDone = this.carDone || {}; if (this.carDone[which]) return; const [st, id, g] = CAR[which]; if (t < st) return; this.carDone[which] = true;
    const h = this.audio.play(id, { bus: 'cine', gain: g, loop: false }); if (h) { (this.spotHandles = this.spotHandles || []).push(h); if (which === 'intro') this.carIntro = { h, t0: t }; this.ev('car:' + which); }
  }
  _subsTick() {
    const el = this.subsEl; if (!el) return;
    let txt = '';
    if (this.mode === 'intro' && !this.skipping) { const t = this.t; for (const [a, b, s] of SUBS) if (t >= a && t <= b + 0.3) { txt = s; break; } }
    if (txt !== this._subTxt) { this._subTxt = txt; if (txt) el.textContent = txt; el.classList.toggle('on', !!txt); }
  }
  // ------------------------------------------------------------------------------------------------ frame
  _shotAt(list, t) { for (const s of list) if (t < s.t1) return s; return list[list.length - 1]; }
  _pose(cam, p) { cam.position.set(p[0], p[1], p[2]); cam.rotation.set(p[4] * D2R, p[3] * D2R, 0); }
  _render(shot, t, time, capture = false) {
    const e = this.eng, u = clamp01((t - shot.t0) / (shot.t1 - shot.t0)), p = shot.cam(u);
    this._capture = capture;
    try {
      if (shot.ext) {
        const ex = this.ext; this._pose(ex.camera, p); if (shot.fx) Object.assign(ex.fx, shot.fx(u)); ex.update(this.snowT); e.post.setPreset(EXT_PRESET, false); e.renderer.info.reset(); e.post.render(ex.scene, ex.camera, time);
      } else {
        this._pose(e.camera, p); e.post.setPreset(e.PS, !!e.PS.glass);
        if (shot.expMul) { e.post.comp.uniforms.uExposure.value *= shot.expMul; e.post.bright.uniforms.uExp.value = e.post.comp.uniforms.uExposure.value; }
        const v1 = (shot.doors && shot.doors.V1) || 0; if (this._v1 !== v1) { this._v1 = v1; e.world.setDoor('V1', v1, true); }
        e.world.update(0.033);
        e.lighting.update(0.033, time, { room: e.grid.roomRectAt(p[0], p[2]) || 'SPINE', v1Open: true, sdOpen: false, camZ: p[2] });
        e.renderFrame(time);
      }
      if (!capture) { const I = e.renderer.info.render; this.stats = { calls: I.calls, tris: I.triangles }; }
    } finally { this._capture = false; }
  }
  tick(_step, time) {
    if (this.disposed) return;
    // the timeline runs on real elapsed time (not the fixed render step) so picture stays locked to the audio clock if frames drop
    const nowW = performance.now() / 1000; const dt = this._lastW ? Math.min(0.25, Math.max(0, nowW - this._lastW)) : 1 / 30; this._lastW = nowW;
    if (this.gated) { this._lastW = nowW; this.eng.post.comp.uniforms.uFade.value = 0; this.eng.renderFrame(time); return; }
    this.wall += dt; this.snowT += dt; const e = this.eng, U = e.post.comp.uniforms;
    const nowS = performance.now() / 1000;
    if (this.skipEl.classList.contains('on') && nowS > this.skipHideAt) { this.skipEl.classList.add('off'); this.skipEl.classList.remove('on'); this.taps = []; }
    // hold on black (max 8 s) until the exterior GLB set has loaded, so the stand-ins are never seen
    if (this.ext && this.ext.pending && this.t === 0 && (this.mode === 'intro' || this.mode === 'menu') && !this.skipping) { this._gate0 = this._gate0 || nowW; if (nowW - this._gate0 < 8) { U.uFade.value = 0; this._render(this.mode === 'intro' ? INTRO[0] : MENU[0], 0, time); return; } }
    let list, len;
    if (this.mode === 'intro') {
      if (this.skipping) {
        this.skipT += dt; U.uFade.value = sm(1 - this.skipT / FADE.out) * this.fade;
        const s = this.shot || INTRO[0]; this._render(s, this.t, time);
        if (this.skipT >= FADE.out) { this.skipping = false; this.playMenu(true); this.fadeUp = { t: -FADE.hold, d: FADE.inn }; }
        return;
      }
      this.t += dt; list = INTRO; len = INTRO_LEN;
      if (this.t >= INTRO_LEN) { this.playMenu(false); list = MENU; len = MENU_LEN; }
    } else if (this.mode === 'menu' || this.mode === 'leaving') {
      this.t += dt; list = MENU; len = MENU_LEN;
      if (this.t >= MENU_LEN) { this.t -= MENU_LEN; this.menuLoops++; this.shot = null; if (this.audioOn && this.mode === 'menu') this._menuAudio(this.t); }
    } else return;
    const t = this.t, shot = this._shotAt(list, t);
    // shot change: slow dissolve = capture the outgoing frame, overlay it fading 1 -> 0 over 1.5 s
    if (this.shot && shot !== this.shot) {
      if (this.shot.out === 'dis') { this._render(this.shot, this.shot.t1 - 0.001, time, true); this.dis = { u: 0, d: 1.5, from: this.shot.bed }; }
      else this.dis = null;
      this.ev('shot:' + shot.id);
    } else if (!this.shot) this.ev('shot:' + shot.id);
    const prev = this.shot; this.shot = shot;
    // picture fade: every shot change is fade-out (FADE.out) -> hold on black (FADE.hold) -> fade-in (FADE.inn), eased, never a dissolve or a hard cut
    let f = 1; const hh = FADE.hold / 2;
    if (shot.out === 'dip') f = Math.min(f, sm((shot.t1 - hh - t) / FADE.out));
    const pi = list.indexOf(shot) - 1, pv = pi >= 0 ? list[pi] : null;
    if (pv && pv.out === 'dip') f = Math.min(f, sm((t - shot.t0 - hh) / FADE.inn));
    if (list === INTRO && shot.id === 'I1') f = Math.min(f, sm((t - hh) / FADE.introIn));
    if (this.fadeUp) { this.fadeUp.t += dt; f *= sm(this.fadeUp.t / this.fadeUp.d); if (this.fadeUp.t >= this.fadeUp.d) this.fadeUp = null; }
    if (this.mode === 'leaving') { this.leaveT += dt; f *= Math.max(0, 1 - this.leaveT / 1.2); }
    this.fade = f; U.uFade.value = f;
    this._render(shot, t, time);
    if (this.dis) {
      this.dis.u += dt / this.dis.d; const a = 1 - ease(this.dis.u);
      if (a <= 0.001) this.dis = null;
      else { const r = e.renderer, ac = r.autoClear; r.autoClear = false; this.ovMat.uniforms.uA.value = a * (this.mode === 'leaving' ? f : 1); r.setRenderTarget(null); r.render(this.ovScene, this.ovCam); r.autoClear = ac; }
    }
    this._audioTick(shot); this._subsTick();
    // New Game: 1.2 s to black, hold under black (>= 1.5 s total) while the game is created, then the caller fades the level in
    if (this.mode === 'leaving' && this.leaveT >= 1.2 && !this.started) { this.started = true; U.uFade.value = 0; const fresh = this.leaveFresh; setTimeout(() => this.onStart && this.onStart(fresh), 0); }
  }
  ev(s) { this.events.push([+this.wall.toFixed(2), s]); if (this.events.length > 200) this.events.shift(); }
  qa() { return { gated: this.gated, want: this.want, subs: this._subTxt || '', ctx: this.audio.ctx ? this.audio.ctx.state : null, mode: this.mode, t: +this.t.toFixed(2), shot: this.shot && this.shot.id, skipVisible: this.skipEl.classList.contains('on'), audio: this.audioOn, fade: +this.fade.toFixed(3), events: this.events.slice(-40), dis: !!this.dis, stats: this.stats, menuLoops: this.menuLoops }; }
  dispose() {
    if (this.disposed) return; this.disposed = true;
    document.removeEventListener('pointerdown', this._onTap, true); window.removeEventListener('resize', this._onResize);
    for (const ev of ['pointerup', 'touchend', 'click']) document.removeEventListener(ev, this._onUp, true);
    window.removeEventListener('keydown', this._onKey, true); document.removeEventListener('visibilitychange', this._onVis);
    if (this.gateEl) { this.gateEl.remove(); this.gateEl = null; } if (this.subsEl) { this.subsEl.remove(); this.subsEl = null; }
    clearTimeout(this._mt1); clearTimeout(this._mt2); clearTimeout(this._mt3);
    delete this.eng.post.pass; // restore the prototype method
    if (this._v1) this.eng.world.setDoor('V1', 0, true);
    if (this.audioOn) {
      const kill = () => { for (const h of [this.beds.ext, this.beds.ext2, this.beds.int, this.beds.snow, this.mus, ...(this.voHandles || []), ...(this.spotHandles || [])]) if (h) { try { h.stop(0.2); } catch (e) {} } try { this.bus.disconnect(); } catch (e) {} delete this.audio.bus.cine; };
      setTimeout(kill, 1600);
    }
    this.ext.dispose(); this.snapRT.dispose(); this.snapMat.dispose(); this.ovMat.dispose(); this.ovQuad.geometry.dispose();
    this.skipEl.remove(); this.ext = null;
    // keep the cine title styling until the title has faded out (main.js hides it after 1.5 s), then restore the stock title
    setTimeout(() => { this.styleEl.remove(); this.titleEl.classList.remove('cine', 'has-cont', 'm-title', 'm-new', 'm-head', 'm-gone'); }, 2000);
  }
}
