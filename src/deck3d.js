// Sculptor's B-40 hero reel deck (nurses' station, levels 2/3) as the DeckOv interface: while the NS deck overlay is open the model fills the
// portrait frame in its own tiny scene (same renderer, world render skipped), exactly like recorder3d.js does for the FR-88.
// Touch is resolved on the top control plate (plane hits against the node pivots from assets_src/deck_ns/README.md); the screen is a live
// CanvasTexture (the existing spectro() output, amber-tinted). Everything is built on open and disposed on close.
// Palette: slate / bone / amber only (zero-green rule). Fallback: if the GLB or a node is missing, ensure() fails and the flat DeckOv draws.
import * as THREE from 'three';
const D2R = Math.PI / 180, clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const PY = 0.2046; // control plate height (m)
// pick layout (x, z, half-extents / radius), metres, deck_ns space; +z = operator side (grille)
const KNOB = [-0.140, 0.098, 0.032], TOG = [0.121, 0.092, 0.030], HUB = { hubL: [-0.090, -0.050, 0.076], hubR: [0.090, -0.050, 0.076] };
const KEYS = { rew: [-0.036, 0.1275], play: [0.0, 0.1275], stop: [0.036, 0.1275] }; const KEY_HX = 0.0185, KEY_HZ = 0.021;
const BODY = new THREE.Box3(new THREE.Vector3(-0.21, -0.005, -0.16), new THREE.Vector3(0.21, 0.226, 0.165));
const KNOB_A = { 3.75: 50 * D2R, 7.5: 0, 15: -50 * D2R }, TOG_A = { phones: 32 * D2R, speaker: -32 * D2R };
const NEED = ['hubL', 'hubR', 'tapePackL', 'tapePackR', 'knob_ips', 'toggle_output', 'key_rew', 'key_play', 'key_stop', 'screen_spectrogram'];
export class Deck3D {
  constructor(g) { this.g = g; this.on = false; this.ov = null; this.scene = null; this.failed = false; this.t = 0; this.fr = 0; this.press = null; this.ray = new THREE.Raycaster(); this.pl = new THREE.Plane(new THREE.Vector3(0, 1, 0), -PY); this.v2 = new THREE.Vector2(); this.hit = new THREE.Vector3(); this.bx = new THREE.Vector3(); }
  get ready() { return !!this.scene; }
  ensure() {
    if (this.scene) return true; if (this.failed) return false;
    try { this._build(); } catch (e) { this.failed = true; this._dispose(); console.warn('deck3d', e); (window.__errors || []).push('deck3d: ' + (e && e.message || e)); }
    return !!this.scene;
  }
  _build() {
    const A = this.g.assets; if (!A.has('deck_ns')) throw new Error('deck_ns glb missing');
    const r = this.g.eng.renderer; const sc = new THREE.Scene(); sc.background = new THREE.Color(0x050507); this.scene = sc;
    this.cam = new THREE.PerspectiveCamera(26, 1, 0.05, 4);
    const root = this.root = A.inst('deck_ns'); root.position.set(0, 0, 0); root.rotation.set(0, 0, 0); root.scale.set(1, 1, 1); sc.add(root); root.updateMatrixWorld(true);
    const n = this.n = {}; for (const k of NEED) { n[k] = root.getObjectByName(k); if (!n[k]) throw new Error('deck_ns node missing: ' + k); }
    this.base = {}; for (const k of NEED) this.base[k] = { p: n[k].position.clone(), r: n[k].rotation.clone() };
    // private screen material (the Assets one is shared): emissive map = our live canvas, flipY=false (glTF uv)
    const cv = this.cv = document.createElement('canvas'); cv.width = 512; cv.height = 256; this.c2 = cv.getContext('2d'); this.c2.fillStyle = '#060607'; this.c2.fillRect(0, 0, 512, 256);
    const tex = this.tex = new THREE.CanvasTexture(cv); tex.flipY = false; tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
    n.screen_spectrogram.traverse((m) => { if (!m.isMesh) return; const mat = this.scrMat = m.material.clone(); mat.emissiveMap = tex; mat.emissive.setRGB(1, 1, 1); mat.needsUpdate = true; m.material = mat; });
    if (!this.scrMat) throw new Error('deck_ns screen mesh missing');
    // light: warm key, cool-neutral fill, tiny env so the painted steel reads (no tone mapping, no green)
    const key = new THREE.DirectionalLight(0xffe0c0, 3.4); key.position.set(-0.35, 1.0, 0.55); sc.add(key);
    const fill = new THREE.DirectionalLight(0xc8c4cc, 0.9); fill.position.set(0.6, 0.8, -0.4); sc.add(fill);
    sc.add(new THREE.HemisphereLight(0xd8d0c8, 0x0a0a0c, 0.7));
    const es = new THREE.Scene(), bg = new THREE.Mesh(new THREE.BoxGeometry(8, 8, 8), new THREE.MeshBasicMaterial({ color: 0x0e0e11, side: THREE.BackSide })); es.add(bg); const tmp = [bg];
    const panel = (w, h, rgb, pos) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })); m.material.color.setRGB(...rgb); m.position.set(...pos); m.lookAt(0, 0, 0); es.add(m); tmp.push(m); };
    panel(3.5, 1.6, [1.6, 1.35, 1.1], [-0.8, 3.6, 1.6]); panel(2.0, 2.0, [0.35, 0.33, 0.36], [2.5, 2.0, -1.5]); panel(4, 0.5, [0.5, 0.42, 0.34], [0, 1.2, 3.8]);
    const pm = new THREE.PMREMGenerator(r); this.envRT = pm.fromScene(es, 0.04); sc.environment = this.envRT.texture; sc.environmentIntensity = 1.3; pm.dispose();
    for (const m of tmp) { m.geometry.dispose(); m.material.dispose(); }
  }
  _dispose() {
    if (this.tex) { this.tex.dispose(); this.tex = null; } if (this.scrMat) { this.scrMat.dispose(); this.scrMat = null; } if (this.envRT) { this.envRT.dispose(); this.envRT = null; }
    if (this.scene) { this.scene.environment = null; this.scene.clear(); } // geometry + atlas material belong to Assets (shared), never disposed here
    this.scene = null; this.root = null; this.n = null; this.base = null; this.cv = null; this.c2 = null;
  }
  open(ov) { this.ov = ov; this.on = true; this.t = 0; this.fr = 0; this.press = null; this._pp = null; this.pulse = { rew: 0, stop: 0 }; this.knobA = null; this.togA = null; this.keyD = { rew: 0, play: 0, stop: 0 }; this.fullL = this.fullR = null; this.lift = 0; this.swapU = 0; this._swapSeen = false; }
  close() { this.on = false; this.ov = null; this.press = null; this._dispose(); }
  // ---------------------------------------------------------------- touch
  _frame() { return { w: window.innerWidth, h: window.innerHeight }; }
  pick(x, y) { // css px (full-screen) -> { id } | { id: 'body' } | null (outside the deck)
    if (!this.scene) return null; const { w, h } = this._frame(); this._fit(); this.cam.updateMatrixWorld(true); this.v2.set((x / w) * 2 - 1, -(y / h) * 2 + 1); this.ray.setFromCamera(this.v2, this.cam);
    if (this.ray.ray.intersectPlane(this.pl, this.hit)) {
      const px = this.hit.x, pz = this.hit.z;
      if (Math.hypot(px - KNOB[0], pz - KNOB[1]) <= KNOB[2]) return { id: 'knob' };
      if (Math.hypot(px - TOG[0], pz - TOG[1]) <= TOG[2]) return { id: 'toggle' };
      for (const [id, k] of Object.entries(KEYS)) if (Math.abs(px - k[0]) <= KEY_HX && Math.abs(pz - k[1]) <= KEY_HZ) return { id };
      for (const [id, k] of Object.entries(HUB)) if (Math.hypot(px - k[0], pz - k[1]) <= k[2]) return { id };
    }
    return this.ray.ray.intersectBox(BODY, this.bx) ? { id: 'body' } : null;
  }
  screenPx(id) { // projected centre of a control in css px (QA + hint placement)
    if (!this.scene) return null; this._fit(); this.cam.updateMatrixWorld(true); let p;
    if (id === 'knob') p = [KNOB[0], PY, KNOB[1]]; else if (id === 'toggle') p = [TOG[0], PY, TOG[1]]; else if (KEYS[id]) p = [KEYS[id][0], PY, KEYS[id][1]]; else if (HUB[id]) p = [HUB[id][0], 0.205, HUB[id][1]]; else if (id === 'screen') p = [0, 0.2026, 0.0825]; else return null;
    const v = new THREE.Vector3(...p).project(this.cam); const { w, h } = this._frame(); return { x: (v.x + 1) / 2 * w, y: (1 - v.y) / 2 * h };
  }
  // ---------------------------------------------------------------- frame
  _fit() {
    const { w, h } = this._frame(), asp = w / h, cam = this.cam; cam.aspect = asp;
    const halfW = 0.226, d = halfW / (Math.tan(cam.fov * D2R / 2) * asp), el = 58 * D2R, T = new THREE.Vector3(0, 0.12, 0.02);
    cam.position.set(T.x, T.y + d * Math.sin(el), T.z + d * Math.cos(el)); cam.near = d * 0.4; cam.far = d * 2.2; cam.lookAt(T); cam.updateProjectionMatrix();
  }
  update(dt) {
    if (!this.on || !this.ov || !this.scene) return; this.t += dt; this.fr++; const st = this.ov.r3dState(), n = this.n, B = this.base, k = Math.min(1, dt * 14);
    // knob + toggle (eased ~120 ms)
    const ka = KNOB_A[st.ips] ?? 0; this.knobA = this.knobA == null ? ka : this.knobA + (ka - this.knobA) * k; n.knob_ips.rotation.y = B.knob_ips.r.y + this.knobA;
    const ta = TOG_A[st.route] ?? 0; this.togA = this.togA == null ? ta : this.togA + (ta - this.togA) * Math.min(1, dt * 18); n.toggle_output.rotation.z = B.toggle_output.r.z + this.togA;
    // keys: PLAY latched while the transport runs; REW / STOP are ~120 ms momentary on every press
    if (this.press !== this._pp) { if (this.press === 'rew') this.pulse.rew = 0.12; if (this.press === 'stop') this.pulse.stop = 0.12; this._pp = this.press; }
    this.pulse.rew = Math.max(0, this.pulse.rew - dt); this.pulse.stop = Math.max(0, this.pulse.stop - dt);
    const want = { rew: this.press === 'rew' || this.pulse.rew > 0 ? 1 : 0, play: st.playing || this.press === 'play' ? 1 : 0, stop: this.press === 'stop' || this.pulse.stop > 0 ? 1 : 0 };
    for (const id of ['rew', 'play', 'stop']) { const o = n['key_' + id]; this.keyD[id] += (want[id] - this.keyD[id]) * Math.min(1, dt * 22); o.position.y = B['key_' + id].p.y - 0.004 * this.keyD[id]; }
    // swap animation: both reels lift off the spindles and spin up, the tape packs trade places (fullness eases)
    if (st.swapAnim > 0) { this._swapSeen = true; this.swapU = clamp(1 - st.swapAnim / 1.2, 0, 1); } else { this.swapU = 0; this._swapSeen = false; }
    const lift = st.swapAnim > 0 ? 0.045 * Math.sin(Math.PI * this.swapU) : 0;
    // reels: direction/speed from d.rate() (tails-out JL-11 turns backwards, as the flat deck did); fullness follows the head
    const sp = (st.playing ? st.rate * 3 : 0) + (st.swapAnim > 0 ? 9 * Math.sin(Math.PI * this.swapU) : 0), dir = st.tailsOut ? -1 : 1;
    n.hubL.rotation.y -= dt * sp * dir; n.hubR.rotation.y -= dt * sp * dir;
    const bl = !st.swapped ? 0.95 : 0.35, br = !st.swapped ? 0.35 : 0.95, mv = 0.6 * (st.prog || 0) * dir;
    const tl = clamp(bl - mv, 0.02, 1), tr = clamp(br + mv, 0.02, 1);
    this.fullL = this.fullL == null ? tl : this.fullL + (tl - this.fullL) * Math.min(1, dt * (st.swapAnim > 0 ? 4 : 12)); this.fullR = this.fullR == null ? tr : this.fullR + (tr - this.fullR) * Math.min(1, dt * (st.swapAnim > 0 ? 4 : 12));
    for (const [s, hub, pk, full] of [['L', n.hubL, n.tapePackL, this.fullL], ['R', n.hubR, n.tapePackR, this.fullR]]) {
      const sc = 0.34 + 0.66 * full; pk.scale.set(sc, 1, sc); pk.visible = !!st.reel; pk.rotation.y = hub.rotation.y;
      hub.position.y = B['hub' + s].p.y + lift; pk.position.y = B['tapePack' + s].p.y + lift;
    }
    if (this.fr % 2 === 0 || this.t < 0.05) this._drawScreen(st);
  }
  _drawScreen(st) {
    const c = this.c2, W = 512, H = 256; c.save(); c.globalCompositeOperation = 'source-over'; c.fillStyle = '#060607'; c.fillRect(0, 0, W, H);
    if (st.screen) { c.save(); c.scale(2, 2); st.screen(c, 6, 6, W / 2 - 12, H / 2 - 12, this.t); c.restore(); }
    c.globalCompositeOperation = 'multiply'; c.fillStyle = '#e09a46'; c.fillRect(0, 0, W, H); // amber phosphor: bone -> amber, black stays black
    c.restore(); this.tex.needsUpdate = true;
  }
  render() { const r = this.g.eng.renderer; if (!this.scene) return; this._fit(); r.info.reset(); r.setRenderTarget(null); r.render(this.scene, this.cam); }
}
