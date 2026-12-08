// Title cinematic EXT set (storyboard §1.2 / §7): a tiny, separate low-poly scene of the Vane Institute in snow at blue
// hour. Never connected to the playable wing. Built procedurally (no new GLBs): pixel-art canvas atlases (NearestFilter),
// merged geometry. Budget (§7.5): <= 12 draw calls, <= 15k tris, snow <= 1200 points, no shadows. Freed by dispose().
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const GLB_DIR = './assets/glb/exterior/', LAMP_I = 60;
// world transforms from assets_src/exterior/placements.json (set pieces sit at the origin; props have their origin at their base)
const SET_PIECES = ['ground_snow', 'institute_building', 'fence_gate', 'snow_drifts'];
const INSTANCES = [['tree_small', -0.7, 38.6, 0.6, 1.55], ['tree_small', 7.1, 38.2, 2.4, 1.35], ['tree_tall', -3.6, 30, 0.4, 1.0], ['tree_snapped', 10.6, 29, 2.3, 1.2],
  ['tree_crooked', -9, 25, 3.6, 1.1], ['tree_tall', 15, 24, 5.0, 0.95], ['lamp_post', 5.6, 34.6, 0, 1], ['car_sedan_1988', 8.4, 33.0, 0.18, 1], ['monument_sign', 1.4, 39.0, 0, 1]];
const hash1 = (x) => { const v = Math.sin(x * 127.1 + 311.7) * 43758.5453; return v - Math.floor(v); };
const sstep = (x) => { x = Math.max(0, Math.min(1, x)); return x * x * (3 - 2 * x); };
function radialTex(rgb, inner, power) { // soft light-pool decal (additive)
  const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d'); const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  for (let i = 0; i <= 8; i++) { const k = i / 8; gr.addColorStop(k, `rgba(${rgb},${(inner * Math.pow(1 - k, power)).toFixed(3)})`); } g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

// EXT_bluehour (§7.4) in the engine's preset shape (only the keys Post.setPreset reads)
export const EXT_PRESET = {
  id: 'EXT_bluehour', exposure: 1.0,
  post: { bloomStrength: 0.32, bloomThreshold: 0.72, sat: 0.62, contrast: 1.04, shadowTint: '#0a0c16', blackFloor: 0.004, grain: 0.03, vignette: 0.3, ca: 0.0008 },
};

const SNOW = '#b9bccb';
function rnd(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }
function canvasTex(w, h, draw, { alpha = false, repeat = false } = {}) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d', { alpha }); draw(g, w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.magFilter = THREE.NearestFilter; t.minFilter = THREE.NearestFilter; t.generateMipmaps = false;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
}
// vertex-coloured box (for the single merged "plain" mesh)
function cbox(w, h, d, x, y, z, col, ry = 0, rz = 0, rx = 0) {
  const g = new THREE.BoxGeometry(w, h, d); g.rotateX(rx); g.rotateZ(rz); g.rotateY(ry); g.translate(x, y, z);
  const c = new THREE.Color(col), n = g.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { const shade = g.attributes.normal.getY(i) > 0.5 ? 1.0 : 0.82; a[i * 3] = c.r * shade; a[i * 3 + 1] = c.g * shade; a[i * 3 + 2] = c.b * shade; }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3)); g.deleteAttribute('uv'); return g;
}
function cmound(rx, ry, rz, x, z, col) { // low snow drift (flattened low-poly sphere)
  const g = new THREE.SphereGeometry(1, 7, 4, 0, Math.PI * 2, 0, Math.PI / 2); g.scale(rx, ry, rz); g.translate(x, -0.02, z);
  const c = new THREE.Color(col), n = g.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3)); g.deleteAttribute('uv'); return g;
}
// quad in the XY plane mapped to atlas rect [u0,v0,u1,v1]
function quad(w, h, x, y, z, uv, ry = 0) {
  const g = new THREE.PlaneGeometry(w, h); const a = g.attributes.uv; const [u0, v0, u1, v1] = uv;
  for (let i = 0; i < a.count; i++) a.setXY(i, a.getX(i) ? u1 : u0, a.getY(i) ? v1 : v0);
  g.rotateY(ry); g.translate(x, y, z); return g;
}

// facade painter: brick, concrete floor bands, a grid of tall dark windows; lit = [[col,row,'amber'|'cool']]
function paintFacade(g, e, x0, y0, w, h, cols, rows, opt) {
  const R = rnd(opt.seed || 7);
  g.fillStyle = '#5b4d44'; g.fillRect(x0, y0, w, h);
  for (let i = 0; i < w * h / 10; i++) { const v = 62 + R() * 26 | 0; g.fillStyle = `rgb(${v + 8},${v},${v - 4})`; g.fillRect(x0 + (R() * w | 0), y0 + (R() * h | 0), 2, 1); }
  const fh = h / rows;
  for (let r = 0; r <= rows; r++) { g.fillStyle = '#8e8982'; g.fillRect(x0, y0 + Math.min(h - 3, r * fh) | 0, w, 3); }
  if (opt.parapet) { g.fillStyle = '#5c5853'; g.fillRect(x0, y0, w, 5); }
  const cw = w / cols, ww = Math.max(4, cw * 0.44 | 0), wh = fh * 0.58 | 0;
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    if (opt.door && r === rows - 1 && opt.door.includes(c)) continue;
    const x = x0 + c * cw + (cw - ww) / 2 | 0, y = y0 + r * fh + fh * 0.24 | 0;
    g.fillStyle = '#1c1c20'; g.fillRect(x - 1, y - 1, ww + 2, wh + 2);                 // dark metal frame
    const L = (opt.lit || []).find((l) => l[0] === c && l[1] === r);
    const boarded = (opt.boarded || []).some((l) => l[0] === c && l[1] === r);
    g.fillStyle = boarded ? '#4a3d31' : (L ? (L[2] === 'amber' ? '#c98a3e' : '#5d6b80') : (R() < 0.3 ? '#232733' : '#171a22')); g.fillRect(x, y, ww, wh);
    if (!boarded) { g.fillStyle = 'rgba(0,0,0,0.55)'; g.fillRect(x + (ww >> 1), y, 1, wh); g.fillRect(x, y + (wh * 0.4 | 0), ww, 1); }
    else { g.fillStyle = '#2f271f'; for (let k = 2; k < wh; k += 5) g.fillRect(x, y + k, ww, 1); }
    g.fillStyle = 'rgba(20,16,14,0.35)'; g.fillRect(x, y + wh + 1, ww, fh * 0.2 | 0);  // grime streak under the sill
    g.fillStyle = '#77726b'; g.fillRect(x - 2, y + wh + 1, ww + 4, 2);                 // sill
    if (L) { e.fillStyle = L[2] === 'amber' ? '#d9822b' : '#3a4a66'; e.fillRect(x, y, ww, wh); e.fillStyle = 'rgba(0,0,0,0.6)'; e.fillRect(x + (ww >> 1), y, 1, wh); e.fillRect(x, y + (wh * 0.4 | 0), ww, 1); }
  }
  if (opt.door) { // double entrance doors (dark glass) on the ground floor
    const c0 = opt.door[0], c1 = opt.door[opt.door.length - 1]; const x = x0 + c0 * cw + 4 | 0, x1 = x0 + (c1 + 1) * cw - 4 | 0, y = y0 + (rows - 1) * fh + fh * 0.18 | 0;
    g.fillStyle = '#1a1a1d'; g.fillRect(x, y, x1 - x, y0 + h - y); g.fillStyle = '#0b0c10'; g.fillRect(x + 3, y + 3, x1 - x - 6, y0 + h - y - 3);
    g.fillStyle = '#1a1a1d'; g.fillRect((x + x1) / 2 - 1 | 0, y, 2, y0 + h - y);
  }
}

export class Exterior {
  constructor({ renderer, aspect, bh }) {
    this.disposables = []; const D = (o) => { this.disposables.push(o); return o; };
    const scene = this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(72, aspect, 0.1, 160); this.camera.rotation.order = 'YXZ'; scene.add(this.camera);
    // sky: slate zenith -> horizon with a faint amber light-pollution glow low on the right (behind the east wing)
    scene.background = D(canvasTex(64, 256, (g, w, h) => {
      const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, '#151925'); gr.addColorStop(0.42, '#1f2331'); gr.addColorStop(0.6, '#2c2d3b'); gr.addColorStop(1, '#2a2c3a');
      g.fillStyle = gr; g.fillRect(0, 0, w, h);
      const rg = g.createRadialGradient(w * 0.95, h * 0.56, 2, w * 0.95, h * 0.56, w * 0.9); rg.addColorStop(0, 'rgba(120,84,52,0.55)'); rg.addColorStop(1, 'rgba(120,84,52,0)'); g.fillStyle = rg; g.fillRect(0, 0, w, h);
    }));
    scene.background.magFilter = scene.background.minFilter = THREE.LinearFilter;
    scene.fog = new THREE.FogExp2(new THREE.Color('#252836'), 0.016);
    // lights (all unshadowed, 4 lights total): hemisphere (slate sky / snow bounce), dim cold overcast moon whose level drifts with the
    // cloud, one sodium lamp at the lamp_lens anchor (flickers / dies per shot, see fx), a faint warm entrance spill, and a headlight
    // spot that sweeps across the facade on two shots (intensity 0 otherwise: never toggled, so no shader recompiles)
    this.hemi = new THREE.HemisphereLight('#5d6884', '#7c808e', 2.6); scene.add(this.hemi);
    this.moon = new THREE.DirectionalLight('#8e9fca', 1.1); this.moon.position.set(-20, 30, 40); scene.add(this.moon);
    this.lamp = new THREE.PointLight('#d9822b', LAMP_I, 15, 1.4); this.lamp.position.set(5.6, 4.7, 34.1); scene.add(this.lamp);
    this.canopyL = new THREE.PointLight('#c9874a', 6, 8, 1.8); this.canopyL.position.set(2, 3.4, 25.6); scene.add(this.canopyL);
    this.hl = new THREE.SpotLight('#e4e6f4', 0, 95, 0.3, 0.85, 1.0); this.hl.position.set(-26, 1.0, 60); scene.add(this.hl, this.hl.target);
    this.fx = { lamp: 1, flick: 0, hl: 0, hlU: 0, hlDir: 1 }; this.lampLevel = 1;

    const fb = this.fallback = new THREE.Group(); scene.add(fb); const dn0 = this.disposables.length; // procedural stand-ins (only shown until / unless the GLB set loads)
    // ---------------------------------------------------------------- facade atlas (1 draw call)
    const em = document.createElement('canvas'); em.width = 1024; em.height = 512; const eg = em.getContext('2d', { alpha: false }); eg.fillStyle = '#000'; eg.fillRect(0, 0, 1024, 512);
    const atlas = canvasTex(1024, 512, (g) => {
      paintFacade(g, eg, 0, 0, 1024, 256, 22, 3, { seed: 3, parapet: true, lit: [[8, 2, 'cool']], boarded: [[17, 1]] });   // main block (3 storeys)
      paintFacade(g, eg, 0, 256, 224, 256, 4, 4, { seed: 5, parapet: true, door: [1, 2], lit: [[1, 0, 'amber'], [2, 0, 'amber']] }); // central bay (taller)
      paintFacade(g, eg, 256, 256, 512, 160, 11, 2, { seed: 9, parapet: true, boarded: [[6, 0]] });                     // east wing (2 storeys)
      g.fillStyle = '#4a4b52'; g.fillRect(800, 256, 224, 256);                                                          // plain concrete swatch
    });
    const emT = new THREE.CanvasTexture(em); emT.colorSpace = THREE.SRGBColorSpace; emT.magFilter = emT.minFilter = THREE.NearestFilter; emT.generateMipmaps = false; D(emT); D(atlas);
    const A = (x0, y0, x1, y1) => [x0 / 1024, 1 - y1 / 512, x1 / 1024, 1 - y0 / 512];
    const BX = 2.0; // building centre x (frame centre is x 3, so the bay sits slightly right of centre in K0)
    const facade = mergeGeometries([
      quad(32, 11.5, BX, 5.75, 22.01, A(0, 0, 1024, 256)),
      quad(8, 13.0, BX, 6.5, 23.51, A(0, 256, 224, 512)),
      quad(18, 7.5, BX + 16 + 9, 3.75, 18.01, A(256, 256, 768, 416)),
    ]);
    const facadeM = D(new THREE.MeshLambertMaterial({ map: atlas, emissiveMap: emT, emissive: new THREE.Color('#ffffff'), emissiveIntensity: 1.6 }));
    fb.add(new THREE.Mesh(D(facade), facadeM));

    // ---------------------------------------------------------------- plain vertex-colour set: masses, roofs, snow caps,
    // canopy, chimney, fence rails/posts, gate frame, lamp pole, sign, car, drifts (1 draw call)
    const brick = '#4a3f38', conc = '#6e6c66', snow = '#d4d7e2', snowS = '#bfc2cf', metal = '#2c2c30';
    const P = [
      cbox(32, 11.5, 14, BX, 5.75, 15, brick), cbox(8, 13, 1.6, BX, 6.5, 22.7, brick), cbox(18, 7.5, 10, BX + 25, 3.75, 13, brick),
      cbox(32.4, 0.35, 14.4, BX, 11.65, 15, snow), cbox(8.4, 0.35, 2.2, BX, 13.15, 22.8, snow), cbox(18.4, 0.35, 10.4, BX + 25, 7.65, 13, snow),
      cbox(2.2, 2.2, 2.2, BX, 14.1, 20.6, brick), cbox(2.5, 0.3, 2.5, BX, 15.3, 20.6, snow),                       // rooftop plant housing
      cbox(7.4, 0.32, 3.0, BX, 3.35, 25.0, conc), cbox(7.6, 0.22, 3.1, BX, 3.6, 25.0, snow),                      // canopy + its snow
      cbox(0.3, 3.2, 0.3, BX - 3.4, 1.6, 26.2, conc), cbox(0.3, 3.2, 0.3, BX + 3.4, 1.6, 26.2, conc),
      cbox(5.2, 0.35, 1.4, BX, 0.17, 24.6, conc),                                                                     // entrance steps
      cmound(16, 0.9, 2.0, BX - 9, 22.6, snowS), cmound(12, 0.8, 1.8, BX + 11, 22.6, snowS), cmound(9, 0.7, 1.6, BX + 25, 18.5, snowS),
      cmound(7, 0.6, 1.3, -4, 36.4, snowS), cmound(7, 0.55, 1.2, 10, 36.4, snowS), cmound(1.7, 0.35, 0.8, 1.4, 39.3, snow),
      // monument sign (lettering illegible: plain weathered block) half-buried, foreground left
      cbox(1.6, 0.8, 0.45, 1.4, 0.4, 39.0, '#5e5b56'), cbox(1.9, 0.3, 0.7, 1.4, 0.1, 39.0, conc), cbox(1.7, 0.16, 0.55, 1.4, 0.86, 39.0, snow),
      // lamp pole + arm
      cbox(0.14, 4.8, 0.14, 5.6, 2.4, 34.6, metal), cbox(0.1, 0.1, 0.6, 5.6, 4.8, 34.35, metal),
      // car (1980s boxy sedan), buried to the window line, right of the gate behind the fence
      cbox(1.8, 0.9, 4.6, 8.4, 0.35, 33.0, '#3e4148', 0.18), cbox(1.6, 0.6, 2.3, 8.4, 1.05, 32.9, '#14161b', 0.18),
      cbox(1.75, 0.22, 2.4, 8.4, 1.42, 32.9, snow, 0.18), cbox(1.9, 0.2, 1.3, 8.6, 0.88, 34.6, snow, 0.18), cbox(1.9, 0.2, 1.0, 8.2, 0.88, 31.3, snow, 0.18),
      cmound(2.8, 0.75, 3.0, 8.4, 33.0, snowS),
    ];
    // fence posts (+ snow caps), top rail, gate frame
    const FZ = 36.0, gateL = 2.5, gateR = 4.6; const posts = [];
    for (let x = -12; x <= 16; x += 2.6) if (x < gateL - 0.3 || x > gateR + 0.3) posts.push(x);
    posts.push(gateL, gateR);
    for (const x of posts) { P.push(cbox(0.09, 2.15, 0.09, x, 1.07, FZ, metal)); P.push(cbox(0.13, 0.08, 0.13, x, 2.18, FZ, snow)); }
    P.push(cbox(gateL + 12, 0.05, 0.05, (gateL - 12) / 2, 2.05, FZ, metal), cbox(16 - gateR, 0.05, 0.05, (16 + gateR) / 2, 2.05, FZ, metal));
    P.push(cbox(gateL + 12, 0.09, 0.14, (gateL - 12) / 2, 2.1, FZ, snow), cbox(16 - gateR, 0.09, 0.14, (16 + gateR) / 2, 2.1, FZ, snow));
    // open, sagging gate leaf hinged on the left post, swung out toward the road
    const gW = 2.0, gA = -1.05, sag = 0.06; const gx = gateL + Math.cos(gA) * gW / 2, gz = FZ - Math.sin(gA) * gW / 2;
    P.push(cbox(gW, 0.05, 0.05, gx, 1.9, gz, metal, gA, sag), cbox(gW, 0.05, 0.05, gx, 0.2, gz, metal, gA, sag), cbox(0.05, 1.75, 0.05, gateL + Math.cos(gA) * gW, 1.0, FZ - Math.sin(gA) * gW, metal));
    this.plain = new THREE.Mesh(D(mergeGeometries(P)), D(new THREE.MeshLambertMaterial({ vertexColors: true })));
    fb.add(this.plain);
    // lamp head (emissive, 1 draw call)
    const head = new THREE.Mesh(D(new THREE.BoxGeometry(0.34, 0.12, 0.26)), D(new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffb466').multiplyScalar(2.2) })));
    head.position.set(5.6, 4.72, 34.1); fb.add(head);

    // ---------------------------------------------------------------- chain-link (alpha-tested, 1 draw call)
    const link = D(canvasTex(32, 32, (g, w, h) => {
      g.clearRect(0, 0, w, h); g.strokeStyle = '#7a7c84'; g.lineWidth = 2;
      g.beginPath(); g.moveTo(0, 0); g.lineTo(w, h); g.moveTo(w, 0); g.lineTo(0, h); g.moveTo(-w / 2, h / 2); g.lineTo(w / 2, -h / 2); g.moveTo(w / 2, h * 1.5); g.lineTo(w * 1.5, h / 2); g.moveTo(w / 2, -h / 2); g.lineTo(w * 1.5, h / 2); g.moveTo(-w / 2, h / 2); g.lineTo(w / 2, h * 1.5); g.stroke();
      g.fillStyle = 'rgba(205,208,220,1)'; g.fillRect(0, 0, w, 1);
    }, { alpha: true, repeat: true }));
    const strip = (x0, x1, z, ry = 0, cx = null, cz = null) => { const L = Math.abs(x1 - x0); const g = new THREE.PlaneGeometry(L, 2.0); const a = g.attributes.uv; for (let i = 0; i < a.count; i++) a.setXY(i, a.getX(i) * L / 0.45, a.getY(i) * 2.0 / 0.45); g.rotateY(ry); g.translate(cx ?? (x0 + x1) / 2, 1.02, cz ?? z); return g; };
    const fenceG = mergeGeometries([strip(-12, gateL, FZ), strip(gateR, 16, FZ), strip(0, gW, 0, gA, gx, gz)]);
    fb.add(new THREE.Mesh(D(fenceG), D(new THREE.MeshLambertMaterial({ map: link, alphaTest: 0.5, side: THREE.DoubleSide }))));

    // ---------------------------------------------------------------- ground snow (1 draw call)
    const gtex = D(canvasTex(128, 128, (g, w, h) => { const R = rnd(11); g.fillStyle = SNOW; g.fillRect(0, 0, w, h); for (let i = 0; i < 900; i++) { const v = R(); g.fillStyle = v < 0.5 ? 'rgba(150,154,172,0.25)' : 'rgba(225,228,240,0.35)'; g.fillRect(R() * w | 0, R() * h | 0, 1 + (R() * 2 | 0), 1); } }, { repeat: true }));
    gtex.repeat.set(40, 40);
    const ground = new THREE.Mesh(D(new THREE.PlaneGeometry(240, 240, 1, 1)), D(new THREE.MeshLambertMaterial({ color: '#c9cdda', map: gtex })));
    ground.rotation.x = -Math.PI / 2; ground.position.set(0, 0, 30); fb.add(ground);

    // ---------------------------------------------------------------- bare winter trees: crossed alpha cards (1 draw call)
    const treeT = D(canvasTex(128, 256, (g, w, h) => {
      g.clearRect(0, 0, w, h); const R = rnd(21);
      const br = (x, y, len, ang, wdt, d) => {
        const x2 = x + Math.cos(ang) * len, y2 = y - Math.sin(ang) * len; g.strokeStyle = '#0f0e10'; g.lineWidth = wdt; g.beginPath(); g.moveTo(x, y); g.lineTo(x2, y2); g.stroke();
        if (wdt > 1.2 && Math.sin(ang) > 0.1) { g.strokeStyle = '#c9ccd8'; g.lineWidth = Math.max(1, wdt * 0.35); g.beginPath(); g.moveTo(x, y - wdt * 0.45); g.lineTo(x2, y2 - wdt * 0.45); g.stroke(); }
        if (d <= 0) return; const n = 2 + (R() < 0.4 ? 1 : 0);
        for (let i = 0; i < n; i++) br(x2, y2, len * (0.62 + R() * 0.18), ang + (R() - 0.5) * 1.3, wdt * 0.66, d - 1);
      };
      br(w / 2, h, h * 0.3, Math.PI / 2, 7, 6);
    }, { alpha: true }));
    const trees = [[-0.7, 38.6, 10], [7.1, 38.2, 9], [-3.6, 30, 12], [10.6, 29, 12], [-9, 25, 12], [15, 24, 12]];
    const TG = []; for (const [x, z, s] of trees) for (const ry of [0, Math.PI / 2]) { const g = new THREE.PlaneGeometry(s * 0.6, s); g.rotateY(ry + x * 0.37); g.translate(x, s / 2 - 0.15, z); TG.push(g); }
    fb.add(new THREE.Mesh(D(mergeGeometries(TG)), D(new THREE.MeshLambertMaterial({ map: treeT, alphaTest: 0.5, side: THREE.DoubleSide }))));
    this.fbRes = this.disposables.splice(dn0); // stand-in resources: freed when the GLB set replaces them (or on dispose)

    // ---------------------------------------------------------------- falling snow: camera-following wrapped box (1 draw call)
    const N = 1000, pos = new Float32Array(N * 3), sz = new Float32Array(N), R = rnd(31);
    for (let i = 0; i < N; i++) { pos[i * 3] = R(); pos[i * 3 + 1] = R(); pos[i * 3 + 2] = R(); sz[i] = R() < 0.18 ? 0.075 + R() * 0.04 : 0.03 + R() * 0.025; }
    const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.BufferAttribute(pos, 3)); sg.setAttribute('aSize', new THREE.BufferAttribute(sz, 1));
    this.snowU = { uTime: { value: 0 }, uCam: { value: new THREE.Vector3() }, uBox: { value: new THREE.Vector3(26, 16, 30) }, uScale: { value: bh / (2 * Math.tan(THREE.MathUtils.degToRad(36))) }, uLamp: { value: this.lamp.position } };
    const snowM = new THREE.ShaderMaterial({ uniforms: this.snowU, transparent: true, depthWrite: false,
      vertexShader: `uniform float uTime, uScale; uniform vec3 uCam, uBox, uLamp; attribute float aSize; varying float vA; varying float vL;
        void main(){
          vec3 s = position; float ph = s.x * 37.0 + s.z * 11.0;
          vec3 raw = s * uBox + vec3(sin(uTime * 0.45 + ph) * 0.35 + uTime * 0.18, -uTime * (0.4 + 0.4 * fract(ph)), cos(uTime * 0.31 + ph) * 0.25);
          vec3 lo = uCam - uBox * 0.5; vec3 w = lo + mod(raw - lo, uBox);
          vec4 mv = modelViewMatrix * vec4(w, 1.0); float d = -mv.z;
          gl_PointSize = clamp(aSize * uScale / max(d, 0.1), 1.0, 26.0);
          vA = smoothstep(0.3, 1.2, d) * (1.0 - smoothstep(14.0, 24.0, d));
          vL = 1.0 - smoothstep(0.0, 6.0, distance(w, uLamp));
          gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `varying float vA; varying float vL; void main(){ float d = length(gl_PointCoord - 0.5); float a = smoothstep(0.5, 0.12, d) * vA * 0.55;
          if (a < 0.01) discard; vec3 c = mix(vec3(0.78, 0.8, 0.88), vec3(1.25, 0.9, 0.62), vL * 0.7); gl_FragColor = vec4(c, a); }` });
    this.snow = new THREE.Points(D(sg), D(snowM)); this.snow.frustumCulled = false; this.snow.renderOrder = 5; scene.add(this.snow);
    this._fwd = new THREE.Vector3(); this.glbRes = []; this.glbLoaded = false; this.pending = true;
    this.ready = this._loadGlb().catch((e) => { window.__errors && window.__errors.push('exterior glb: ' + (e && e.message || e)); console.warn('exterior glb fallback', e); }).finally(() => { this.pending = false; });
  }
  setAspect(a) { this.camera.aspect = a; this.camera.updateProjectionMatrix(); }
  // snow runs on its own clock (never reset at the loop seam / hand-off, §5.2). fx (set by the cinematic per shot): lamp 0..1 base level,
  // flick 0..1 stutter amount, hl 0..1 headlight sweep strength, hlU 0..1 sweep progress, hlDir +-1.
  update(t) {
    this.snowU.uTime.value = t; this.camera.getWorldDirection(this._fwd);
    this.snowU.uCam.value.copy(this.camera.position).addScaledVector(this._fwd, 9.0);
    const fx = this.fx;
    // sodium lamp: faint mains wobble + (when flick > 0) bursts of dropouts; fx.lamp = 0 is fully dead
    let lv = 1 + 0.035 * Math.sin(t * 5.3) * Math.sin(t * 13.7 + 1.3);
    if (fx.flick > 0) { const h = hash1(Math.floor(t * 15)); if (h < 0.55 * fx.flick) lv *= 0.1 + 0.6 * hash1(Math.floor(t * 15) + 7); }
    lv *= fx.lamp; this.lampLevel = lv;
    this.lamp.intensity = LAMP_I * lv; if (this.lensMat) this.lensMat.color.copy(this.lensCol).multiplyScalar(0.12 + 0.88 * lv);
    if (this.lampPool) this.lampPool.material.opacity = 0.5 * lv;
    if (this.lampHalo) this.lampHalo.material.opacity = 0.8 * Math.min(1, lv);
    // entrance spill breathes very slowly (a failing tube behind the doors)
    const br = 1 + 0.12 * Math.sin(t * 0.9) + 0.08 * Math.sin(t * 2.3 + 1.0); this.canopyL.intensity = 6 * br; if (this.doorPool) this.doorPool.material.opacity = 0.34 * br;
    // overcast: the moon key drifts a few percent as cloud passes
    this.moon.intensity = 1.1 * (1 + 0.12 * Math.sin(t * 0.21) * Math.sin(t * 0.07 + 1.0));
    // headlights of something turning in far off the road: a cold spot swinging across the facade and trees
    if (fx.hl > 0.001) { const u = fx.hlU, d = fx.hlDir; this.hl.position.set(d > 0 ? -28 + 5 * u : 32 - 5 * u, 1.0, 61); this.hl.target.position.set(d > 0 ? -14 + 36 * u : 24 - 36 * u, 2.5, 24); }
    this.hl.intensity = 220 * fx.hl;
    // the gate leaf sways a little in the wind
    if (this.gateLeaf) this.gateLeaf.rotation.y = -1.05 + 0.03 * Math.sin(t * 0.55) + 0.012 * Math.sin(t * 1.7 + 2.0) + 0.02 * Math.max(0, Math.sin(t * 0.23)) ;
  }
  // ---------------------------------------------------------------- GLB set (Sculptor): swaps in for the procedural stand-ins when loaded
  async _loadGlb() {
    const loader = new GLTFLoader(), names = [...SET_PIECES, ...new Set(INSTANCES.map((i) => i[0]))], G = {};
    await Promise.all(names.map(async (n) => { G[n] = (await loader.loadAsync(GLB_DIR + n + '.glb')).scene; }));
    if (this.disposed) return;
    const mats = {}, aniso = 4;
    const prep = (tx, srgb) => { if (!tx) return null; tx.anisotropy = aniso; if (srgb) tx.colorSpace = THREE.SRGBColorSpace; return tx; };
    const conv = (m) => {
      if (mats[m.name]) return mats[m.name]; let o;
      if (m.name === 'qh_ext_lamp_lens') { this.lensCol = new THREE.Color('#ffb466').multiplyScalar(2.2); o = this.lensMat = new THREE.MeshBasicMaterial({ color: this.lensCol.clone() }); }
      else if (m.name === 'qh_ext_chainlink') {
        // chain-link: mip-mapped + anisotropic alpha BLEND (not alpha-test) so the 64 px mesh fades to a soft haze with distance instead of shimmering
        const tx = prep(m.map, true); tx.generateMipmaps = true; tx.minFilter = THREE.LinearMipmapLinearFilter; tx.magFilter = THREE.LinearFilter; tx.needsUpdate = true;
        o = new THREE.MeshLambertMaterial({ map: tx, transparent: true, alphaTest: 0.02, depthWrite: false, side: THREE.DoubleSide });
      } else {
        o = new THREE.MeshLambertMaterial({ map: prep(m.map, true), normalMap: prep(m.normalMap, false), vertexColors: !!m.vertexColors });
        if (m.emissiveMap) { o.emissiveMap = prep(m.emissiveMap, true); o.emissive = new THREE.Color('#ffffff'); o.emissiveIntensity = Math.max(1.6, m.emissiveIntensity || 1); }
        // the GLB albedos are physically dark (facade avg 0.04 linear): lift them to the old stand-in brightness so the blue-hour read survives the unlit-ish Lambert path
        const lift = { qh_ext_facade: 1.9, qh_ext_props: 1.35, qh_ext_ground_snow: 1.5, qh_ext_bark_frost: 1.2 }[m.name]; if (lift) o.color.setScalar(lift);
      }
      o.name = m.name; mats[m.name] = o; this.glbRes.push(o, o.map, o.normalMap, o.emissiveMap); return o;
    };
    // pull the gate leaf out so it can sway; everything else is baked into world space and merged by material
    const leaf = G.fence_gate.getObjectByName('gate_leaf'); if (leaf) { leaf.parent.remove(leaf); }
    const buckets = new Map(), M = new THREE.Matrix4(), IM = new THREE.Matrix4();
    const take = (root, mtx) => { root.updateMatrixWorld(true); root.traverse((o) => {
      if (!o.isMesh) return; const m = conv(o.material); const g = o.geometry.clone(); g.applyMatrix4(IM.multiplyMatrices(mtx, o.matrixWorld));
      for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(k)) g.deleteAttribute(k);
      if (!buckets.has(m)) buckets.set(m, []); buckets.get(m).push(g); }); };
    for (const n of SET_PIECES) take(G[n], M.identity());
    for (const [n, x, z, ry, sc] of INSTANCES) take(G[n], new THREE.Matrix4().compose(new THREE.Vector3(x, 0, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), ry), new THREE.Vector3(sc, sc, sc)));
    const grp = this.glbGroup = new THREE.Group();
    let tris = 0;
    for (const [m, gs] of buckets) {
      const anyCol = gs.some((g) => g.attributes.color), anyIdx = gs.every((g) => g.index);
      for (let i = 0; i < gs.length; i++) { const g = gs[i], n = g.attributes.position.count;
        if (anyCol && !g.attributes.color) g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3).fill(1), 3));
        if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
        if (!anyIdx && g.index) gs[i] = g.toNonIndexed(); }
      if (anyCol) m.vertexColors = true;
      const mg = mergeGeometries(gs); gs.forEach((g) => g.dispose()); if (!mg) continue; tris += (mg.index ? mg.index.count : mg.attributes.position.count) / 3;
      const mesh = new THREE.Mesh(mg, m); if (m.name === 'qh_ext_chainlink') mesh.renderOrder = 2; grp.add(mesh); this.glbRes.push(mg);
    }
    if (leaf) { leaf.rotation.set(0, -1.05, 0); leaf.traverse((o) => { if (o.isMesh) { o.material = conv(o.material); o.renderOrder = 2; } }); grp.add(leaf); this.gateLeaf = leaf; }
    // fake light pools (additive decals): sodium pool under the lamp, faint warm spill in front of the entrance
    const mkPool = (x, z, r, rgb, inner, op, name) => { const tx = radialTex(rgb, inner, 1.6); const mat = new THREE.MeshBasicMaterial({ map: tx, transparent: true, opacity: op, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
      const m = new THREE.Mesh(new THREE.PlaneGeometry(r * 2, r * 2), mat); m.rotation.x = -Math.PI / 2; m.position.set(x, 0.04, z); m.renderOrder = 1; grp.add(m); this.glbRes.push(tx, mat, m.geometry); return m; };
    this.lampPool = mkPool(5.6, 34.4, 6.0, '255,170,90', 0.55, 0.5); this.doorPool = mkPool(2.0, 27.8, 5.0, '255,160,90', 0.35, 0.34);
    // small additive halo on the lamp head (reads as a lit sodium lamp at distance); level follows the flicker
    { const tx = radialTex('255,176,100', 0.9, 2.2); const mat = new THREE.SpriteMaterial({ map: tx, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
      const sp = new THREE.Sprite(mat); sp.scale.set(2.2, 2.2, 1); sp.position.set(5.6, 4.7, 34.1); sp.renderOrder = 3; grp.add(sp); this.lampHalo = sp; this.glbRes.push(tx, mat); }
    this.scene.add(grp); this.glbTris = tris;
    // drop the procedural stand-ins
    this.scene.remove(this.fallback); for (const o of this.fbRes) { try { o.dispose(); } catch (e) {} } this.fbRes = [];
    this.glbLoaded = true;
  }
  dispose() {
    this.disposed = true; for (const o of [...this.disposables, ...(this.fbRes || []), ...(this.glbRes || [])]) { try { if (!o) continue; o.dispose(); } catch (e) {} }
    this.disposables.length = 0; this.scene.clear(); this.scene.background = null;
  }
}
