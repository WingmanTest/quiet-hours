// Sculptor's FR-88 field recorder (SCU-13) as the device interface: while a recorder overlay (cal / surveyor / recorder) is open,
// the model fills the portrait frame in its own tiny scene (same renderer, world render skipped). Live screen + SAMPLES strip are
// CanvasTextures; touch is resolved on the panel plane against the build-script layout (assets_src/recorder/build_recorder.py).
// Palette: bone / amber / red only (zero-green rule).
import * as THREE from 'three';
const D2R = Math.PI / 180, clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const HT = 0.050; // panel top (m)
// layout rects (x0, x1, z0, z1), metres, model space; +z = toward the mic / bottom of the frame
const R = {
  screen: [-0.068, 0.068, -0.112, -0.012], vu: [-0.070, -0.004, -0.004, 0.044], reels: [0.004, 0.070, -0.004, 0.044],
  sub: [-0.029, 0.009, 0.094, 0.115], rec: [-0.072, -0.038, 0.088, 0.116], samples: [-0.072, 0.020, 0.124, 0.140],
};
const KNOB = [0.040, 0.083, 0.024]; // centre x, z, touch radius
const DEV = [-0.082, 0.082, -0.145, 0.235]; // device footprint incl. mic stub: taps outside close
export const R3D_KINDS = new Set([]); // B-43: all FR-88 close-ups (cal, surveyor, recorder) -> flat 2D faces until the 3D recorder glitch (tall mic, clipped screen, missing trim UI) is fixed
export class Recorder3D {
  constructor(g) { this.g = g; this.on = false; this.ready = false; this.ov = null; this.t = 0; this.fr = 0; this.press = null; this.ray = new THREE.Raycaster(); this.pl = new THREE.Plane(new THREE.Vector3(0, 1, 0), -(HT + 0.003)); this.v2 = new THREE.Vector2(); this.hit = new THREE.Vector3(); }
  ensure() {
    if (this.ready) return true; if (this.failed) return false;
    try { this._build(); this.ready = true; } catch (e) { this.failed = true; console.warn('recorder3d', e); (window.__errors || []).push('recorder3d: ' + (e && e.message || e)); }
    return this.ready;
  }
  _build() {
    const A = this.g.assets; if (!A.has('recorder_dat_surveyor')) throw new Error('recorder glb missing');
    const r = this.g.eng.renderer; const sc = this.scene = new THREE.Scene(); sc.background = new THREE.Color(0x050507);
    this.cam = new THREE.PerspectiveCamera(24, 1, 0.05, 4); this.cam.up.set(0, 0, -1);
    const root = this.root = A.inst('recorder_dat_surveyor'); root.position.set(0, 0, 0); root.rotation.set(0, 0, 0); root.scale.set(1, 1, 1); sc.add(root); root.updateMatrixWorld(true);
    const N = (n) => root.getObjectByName(n);
    this.n = { sw: N('switch_sub4k'), knob: N('knob_trim'), btn: N('btn_record'), lamp: N('lamp_record'), sup: N('reel_supply'), tak: N('reel_takeup'), nd: N('vu_needle') };
    this.base = {}; for (const [k, o] of Object.entries(this.n)) if (o) this.base[k] = { p: o.position.clone(), r: o.rotation.y };
    // lamp: private material so its glow is ours alone
    if (this.n.lamp) this.n.lamp.traverse((m) => { if (m.isMesh) { m.material = m.material.clone(); this.lampMat = m.material; } });
    // live screens
    this.scr = this._canvasScreen('screen_spectrogram', 512, 376); this.smp = this._canvasScreen('screen_samples', 512, 64);
    this.wf = document.createElement('canvas'); this.wf.width = 160; this.wf.height = 96; this.wfc = this.wf.getContext('2d'); this.wfc.fillStyle = '#0b0b10'; this.wfc.fillRect(0, 0, 160, 96); this.row = this.wfc.createImageData(160, 1);
    // light: warm key from the top/bottom-left, cool-neutral fill, tiny env so the metal panel reads (no tone mapping, no green)
    const key = new THREE.DirectionalLight(0xffe0c0, 2.2); key.position.set(-0.35, 1.0, 0.55); sc.add(key);
    const fill = new THREE.DirectionalLight(0xc8c4cc, 0.5); fill.position.set(0.6, 0.8, -0.4); sc.add(fill);
    sc.add(new THREE.HemisphereLight(0xd8d0c8, 0x0a0a0c, 0.35));
    const es = new THREE.Scene(); es.add(new THREE.Mesh(new THREE.BoxGeometry(8, 8, 8), new THREE.MeshBasicMaterial({ color: 0x0e0e11, side: THREE.BackSide })));
    const panel = (w, h, rgb, pos) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })); m.material.color.setRGB(...rgb); m.position.set(...pos); m.lookAt(0, 0, 0); es.add(m); };
    panel(3.5, 1.6, [1.6, 1.35, 1.1], [-0.8, 3.6, 1.6]); panel(2.0, 2.0, [0.35, 0.33, 0.36], [2.5, 2.0, -1.5]); panel(4, 0.5, [0.5, 0.42, 0.34], [0, 1.2, 3.8]);
    const pm = new THREE.PMREMGenerator(r); this.envRT = pm.fromScene(es, 0.04); sc.environment = this.envRT.texture; sc.environmentIntensity = 0.9; pm.dispose();
  }
  _canvasScreen(name, w, h) {
    const mesh = this.root.getObjectByName(name); const cv = document.createElement('canvas'); cv.width = w; cv.height = h; const c = cv.getContext('2d');
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
    const mat = new THREE.MeshBasicMaterial({ map: tex, toneMapped: false, fog: false });
    if (mesh) mesh.traverse((m) => {
      if (!m.isMesh) return; m.geometry = m.geometry.clone(); m.material = mat; // own geometry: the world instance keeps its atlas UVs
      const p = m.geometry.attributes.position, uv = new Float32Array(p.count * 2), v = new THREE.Vector3(); let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; const W = [];
      for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).applyMatrix4(m.matrixWorld); W.push(v.x, v.z); x0 = Math.min(x0, v.x); x1 = Math.max(x1, v.x); z0 = Math.min(z0, v.z); z1 = Math.max(z1, v.z); }
      for (let i = 0; i < p.count; i++) { uv[i * 2] = (W[i * 2] - x0) / (x1 - x0 || 1); uv[i * 2 + 1] = 1 - (W[i * 2 + 1] - z0) / (z1 - z0 || 1); }
      m.geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    });
    return { cv, c, tex, w, h, key: '' };
  }
  open(ov) { this.ov = ov; this.on = true; this._sub = null; this.flash = null; this.t = 0; this.press = null; this.knobA = null; this.vuA = null; this._lastStep = null; }
  close() { this.on = false; this.ov = null; this.press = null; }
  // ---------------------------------------------------------------- touch
  _frame() { const w = window.innerWidth, h = window.innerHeight; return { w, h }; }
  pick(x, y) { // css px (full-screen) -> { id, u, v } | { id: 'body' } | null (outside the device)
    if (!this.ready) return null; const { w, h } = this._frame(); this.v2.set((x / w) * 2 - 1, -(y / h) * 2 + 1); this.ray.setFromCamera(this.v2, this.cam);
    if (!this.ray.ray.intersectPlane(this.pl, this.hit)) return null; const px = this.hit.x, pz = this.hit.z;
    if (px < DEV[0] || px > DEV[1] || pz < DEV[2] || pz > DEV[3] || (pz > 0.145 && Math.abs(px) > 0.03)) return null;
    if (Math.hypot(px - KNOB[0], pz - KNOB[1]) <= KNOB[2]) return { id: 'knob' };
    for (const [id, b] of Object.entries(R)) { const m = id === 'screen' ? 0 : 0.003; if (px >= b[0] - m && px <= b[1] + m && pz >= b[2] - m && pz <= b[3] + m) return { id, u: (px - b[0]) / (b[1] - b[0]), v: (pz - b[2]) / (b[3] - b[2]) }; }
    return { id: 'body' };
  }
  screenPx(id) { // projected centre of a control in css px (QA + hint placement)
    const b = id === 'knob' ? [KNOB[0], KNOB[0], KNOB[1], KNOB[1]] : R[id]; if (!b || !this.ready) return null; this._fit();
    const v = new THREE.Vector3((b[0] + b[1]) / 2, HT + 0.003, (b[2] + b[3]) / 2).project(this.cam); const { w, h } = this._frame(); return { x: (v.x + 1) / 2 * w, y: (1 - v.y) / 2 * h };
  }
  // ---------------------------------------------------------------- frame
  _fit() {
    const { w, h } = this._frame(), asp = w / h, cam = this.cam; cam.aspect = asp;
    const halfH = Math.max(0.0905 / asp, 0.172), d = halfH / Math.tan(cam.fov * D2R / 2), tilt = 10 * D2R, cz = 0.018; // frame centre a little below the face centre: room for the hint
    cam.position.set(0, HT + d * Math.cos(tilt), cz + d * Math.sin(tilt)); cam.near = d * 0.5; cam.far = d * 2; cam.lookAt(0, HT, cz); cam.updateProjectionMatrix();
  }
  update(dt) {
    if (!this.on || !this.ov) return; this.t += dt; this.fr++; const st = this.ov.r3dState ? this.ov.r3dState() : {}; const n = this.n, B = this.base, k = Math.min(1, dt * 12);
    if (n.sw) { const tgt = B.sw.p.x + (st.sub ? 0.012 : 0); n.sw.position.x += (tgt - n.sw.position.x) * k; }
    if (this._sub != null && !!st.sub !== this._sub) this.flash = { txt: st.sub ? '4 kHz SUBTRACT · ON' : '4 kHz SUBTRACT · OFF', t: 1.6 }; this._sub = !!st.sub; if (this.flash && (this.flash.t -= dt) <= 0) this.flash = null;
    if (n.knob) { const db = clamp(Math.round((st.knob || 0) * 2) / 2, -8, 8); if (this._lastStep != null && db !== this._lastStep && this.ov.kind === 'cal') this.g.audio.play('tape_transport_click', { gain: -28 }); this._lastStep = db; const tgt = B.knob.r - db * 20 * D2R; this.knobA = this.knobA == null ? tgt : this.knobA + (tgt - this.knobA) * Math.min(1, dt * 20); n.knob.rotation.y = this.knobA; }
    if (n.btn) { const down = this.press === 'rec' ? 0.0032 : st.rec ? 0.0018 : 0; n.btn.position.y += (B.btn.p.y - down - n.btn.position.y) * Math.min(1, dt * 25); }
    if (this.lampMat) { this.lampMat.emissiveIntensity = st.rec ? (Math.sin(this.t * 9) > -0.3 ? 2.4 : 0.6) : 0.25; }
    const sp = st.reels || 0; if (n.sup) n.sup.rotation.y -= dt * 2.2 * sp; if (n.tak) n.tak.rotation.y -= dt * 3.1 * sp;
    if (n.nd) { const v = clamp(st.vu ?? -20, -20, 3); this.vuA = this.vuA == null ? v : this.vuA + (v - this.vuA) * Math.min(1, dt / 0.3 * 2.2); const kk = (this.vuA + 20) / 23; n.nd.rotation.y = B.nd.r + (48 - 96 * kk) * D2R; }
    if (this.fr % 2 === 0 || this.t < 0.05) this._drawScreen(st);
    this._drawSamples(st);
  }
  _drawScreen(st) {
    const S = this.scr, c = S.c, W = S.w, H = S.h; const px0 = 22, py0 = 34, pw = W - 44, ph = H - 84;
    c.fillStyle = '#0a0a0e'; c.fillRect(0, 0, W, H);
    if (st.screen) st.screen(c, px0, py0, pw, ph, this.t);
    else {
      this._waterfall(st.lines || [], st.hole); c.imageSmoothingEnabled = false; c.drawImage(this.wf, px0, py0, pw, ph); c.imageSmoothingEnabled = true;
      if (st.ref) { const x = px0 + st.ref / 8000 * pw; c.strokeStyle = 'rgba(200,74,50,0.7)'; c.setLineDash([5, 4]); c.beginPath(); c.moveTo(x, py0); c.lineTo(x, py0 + ph); c.stroke(); c.setLineDash([]); }
      c.fillStyle = 'rgba(170,164,172,0.85)'; c.font = '15px "Courier New",monospace'; c.textAlign = 'center'; c.textBaseline = 'top';
      for (let i = 0; i <= 8; i++) c.fillText(i ? i + 'k' : '0', px0 + i / 8 * pw, py0 + ph + 8);
    }
    c.strokeStyle = 'rgba(90,86,98,0.9)'; c.lineWidth = 1.5; c.strokeRect(px0, py0, pw, ph);
    c.font = 'bold 16px "Courier New",monospace'; c.textBaseline = 'middle'; c.textAlign = 'left'; c.fillStyle = '#aaa4ac'; c.fillText(st.top || 'LIVE  48k', px0 + 4, 17);
    c.textAlign = 'right'; c.fillStyle = st.rec ? (Math.sin(this.t * 9) > -0.3 ? '#e0583e' : '#5a2a22') : '#3a2622'; c.fillText('● REC', W - px0 - 2, 17);
    const stx = this.flash ? this.flash.txt : st.status; if (stx) { c.textAlign = 'center'; c.fillStyle = '#d6a25c'; c.font = '15px "Courier New",monospace'; c.fillText(stx, W / 2, H - 12); }
    S.tex.needsUpdate = true;
  }
  _waterfall(lines, hole) { // one new row on top, history scrolls down; amber ramp
    const c = this.wfc, Wd = this.wf.width; c.drawImage(this.wf, 0, 0, Wd, this.wf.height - 1, 0, 1, Wd, this.wf.height - 1);
    const d = this.row.data;
    for (let i = 0; i < Wd; i++) {
      const f = (i + 0.5) / Wd * 8000; let v = 0.05 + Math.random() * 0.09;
      for (const L of lines) { const bw = L.blob ? 90 + L.blob * 28 : 45; const g = Math.exp(-(((f - L.hz) / bw) ** 2)); v += clamp(L.a, 0, 1) * g * (L.blob ? 0.55 + Math.random() * 0.6 : 1); }
      if (hole && f >= hole[0] && f <= hole[1]) v *= 0.04;
      v = clamp(v, 0, 1); const hi = Math.max(0, v - 0.75) * 4;
      d[i * 4] = 11 + (226 - 11) * v + 29 * hi; d[i * 4 + 1] = 11 + (146 - 11) * v + 60 * hi; d[i * 4 + 2] = 16 + (58 - 16) * v + 70 * hi; d[i * 4 + 3] = 255;
    }
    c.putImageData(this.row, 0, 0);
  }
  _drawSamples(st) {
    const s = st.samples || { label: 'SAMPLES', text: '—', count: '' }; const key = s.label + '|' + s.text + '|' + s.count; const S = this.smp; if (key === S.key) return; S.key = key;
    const c = S.c; c.fillStyle = '#1b1915'; c.fillRect(0, 0, S.w, S.h); c.textBaseline = 'middle';
    c.font = '20px "Courier New",monospace'; c.fillStyle = '#96703e'; c.textAlign = 'left'; c.fillText(s.label, 12, S.h / 2);
    c.font = 'bold 22px "Courier New",monospace'; c.fillStyle = '#d6964a'; c.fillText(s.text, 132, S.h / 2);
    c.font = '20px "Courier New",monospace'; c.fillStyle = '#96703e'; c.textAlign = 'right'; c.fillText(s.count, S.w - 12, S.h / 2);
    S.tex.needsUpdate = true;
  }
  render() { const r = this.g.eng.renderer; this._fit(); r.info.reset(); r.setRenderTarget(null); r.render(this.scene, this.cam); }
}
