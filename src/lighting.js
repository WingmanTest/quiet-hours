// Lumen's lighting bible driven by LOOP_LIGHTING_PRESETS, generalised from the lab corridor to the whole wing.
// Fixed light count (no add/remove at runtime -> no iOS shader recompiles): hemi + 4 pooled practicals + accent
// + key SpotLight (512 shadow, cinematic30) + flashlight SpotLight (1024 shadow, cookie).
import * as THREE from 'three';
import { FLOOR, FIX_Z } from './materials.js';
const COL = (h) => new THREE.Color(h);
const hash = (n) => { const s = Math.sin(n * 127.1) * 43758.5453; return s - Math.floor(s); };
const POOL = 4;
const CAGE_COL = '#c9c1bb', CAGE_I = { CGB: 2.6, CGA: 2.6, BAYL: 1.5, LBL: 1.7, CGL: 1.3 };

// Open-ended cone along Y (tip +height/2, base -height/2) with analytically smooth side normals — no faceted volume.
function smoothCone(radius, height, segs = 32) {
  const g = new THREE.ConeGeometry(radius, height, segs, 1, true);
  const pos = g.attributes.position, nrm = new Float32Array(pos.count * 3);
  const slant = Math.hypot(radius, height) || 1, ny = radius / slant, nr = height / slant;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i), l = Math.hypot(x, z);
    if (l < 1e-8) { nrm[i * 3] = 0; nrm[i * 3 + 1] = 1; nrm[i * 3 + 2] = 0; }
    else { nrm[i * 3] = x / l * nr; nrm[i * 3 + 1] = ny; nrm[i * 3 + 2] = z / l * nr; }
  }
  g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  return g;
}

function makeCookie(crisp) {
  const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d');
  const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  if (crisp) { gr.addColorStop(0.0, '#ffffff'); gr.addColorStop(0.28, '#fefeff'); gr.addColorStop(0.40, '#a2a1b4'); gr.addColorStop(0.55, '#4f4e60'); gr.addColorStop(0.72, '#1d1d25'); gr.addColorStop(1.0, '#000000'); }
  else { gr.addColorStop(0.0, '#ffffff'); gr.addColorStop(0.24, '#f6f5fb'); gr.addColorStop(0.38, '#b9b8c9'); gr.addColorStop(0.5, '#8f8ea3'); gr.addColorStop(0.58, '#a3a2b6'); gr.addColorStop(0.7, '#55546a'); gr.addColorStop(0.88, '#1c1c24'); gr.addColorStop(1.0, '#000000'); }
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  g.globalCompositeOperation = 'multiply'; let a = 7; const rnd = () => ((a = (a * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 9; i++) { const x = 30 + rnd() * 68, y = 30 + rnd() * 68, r = 6 + rnd() * 16; const b = g.createRadialGradient(x, y, 0, x, y, r); b.addColorStop(0, 'rgba(170,170,180,1)'); b.addColorStop(1, 'rgba(255,255,255,1)'); g.fillStyle = b; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
// Radial glow billboard, fully analytic: NO CanvasTexture. The old 64px canvas gradient (rgba white, alpha 1 -> 0) is un-premultiplied by
// the browser on upload; on iOS Safari the near-zero-alpha rim texels come back with per-channel noise (e.g. 255,0,128), which the additive
// sprite then drew as coloured dots around every troffer. Tight quartic falloff hugging the fluorescent lens (no milky mid-radius wash). Neutral by construction.
function makeGlowMat() {
  const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, toneMapped: false,
    uniforms: { uColor: { value: new THREE.Color(0x000000) } },
    vertexShader: `varying vec2 vUv;
      void main(){ vUv = uv; vec4 mv = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        mv.xy += position.xy * vec2(length(modelMatrix[0].xyz), length(modelMatrix[1].xyz)); gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `precision highp float; uniform vec3 uColor; varying vec2 vUv; ${SAFE}
      void main(){
        float r = min(length((vUv - 0.5) * 2.0), 1.0);
        // tight quartic: almost all energy sits on the lens, no milky mid-radius wash
        float a = qhPow(max(1.0 - r, 0.0), 4.0);
        a *= 0.94 + 0.12 * qhH21(gl_FragCoord.xy);
        gl_FragColor = qhOut(max(uColor, vec3(0.0)), a);
      }` });
  m.color = m.uniforms.uColor.value; // keeps the SpriteMaterial-style `material.color` API used by update()
  return m;
}
const GLOW_GEO = new THREE.PlaneGeometry(1, 1);
function makeGlow(sx, sy) { const m = new THREE.Mesh(GLOW_GEO, makeGlowMat()); m.frustumCulled = false; m.scale.set(sx, sy, 1); m.renderOrder = 1; return m; }
// Shared by every additive glow-layer shader (sprites, shafts, accent shaft, haze, ash). Apple's Metal compiler uses fast-math: pow(0,y)
// (log2(0) = -inf), normalize(0) and sin(huge)*43758 are undefined there, and an undefined/NaN value written into an 8-bit sRGB
// target is converted per channel, which shows up as vivid R/G/B/C/M/Y dots. So: no sin hash, no raw pow/normalize, and a
// whole-pixel finite check (IEEE exponent bits) on the final colour. Values stay clamped to [0,1] (all targets here are 8-bit on iOS).
const SAFE = `
bool qhBad(float x){ return (floatBitsToUint(x) & 0x7F800000u) == 0x7F800000u; }
float qhPow(float x, float e){ return exp2(e * log2(max(x, 1e-4))); }
vec3 qhNorm(vec3 v){ return v / max(length(v), 1e-4); }
float qhH21(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
vec4 qhOut(vec3 c, float a){ if (qhBad(c.r) || qhBad(c.g) || qhBad(c.b) || qhBad(a)) return vec4(0.0); return vec4(clamp(c, 0.0, 1.0), clamp(a, 0.0, 1.0)); }`;
const N3 = `float h(vec3 p){ vec3 p3 = fract(p * 0.1031); p3 += dot(p3, p3.zyx + 31.32); return fract((p3.x + p3.y) * p3.z); }
float n3(vec3 p){ vec3 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f); return mix(mix(mix(h(i),h(i+vec3(1,0,0)),f.x),mix(h(i+vec3(0,1,0)),h(i+vec3(1,1,0)),f.x),f.y),mix(mix(h(i+vec3(0,0,1)),h(i+vec3(1,0,1)),f.x),mix(h(i+vec3(0,1,1)),h(i+vec3(1,1,1)),f.x),f.y),f.z); }`;

// Per-fixture tone (deterministic, keyed by fixture id): each ceiling fixture gets its own colour temperature and brightness so the
// abandoned wing never reads as one uniform install. tint multiplies the loop's fluor.color (linear), iMul scales its output (all <= 1:
// the wing only gets dimmer). Zero-green rule holds: cool tones stay B >= R >= G, the faded warm one is R > G > B (#e4d8cc-ish).
// 'burnout' = the faded warm tube in Loops 1-2: slight sag plus a rare, slow dip (~every 8-17 s), never a strobe.
export const FIXTURE_TONES = {
  FX0: { tone: 'cool', tint: [1.0, 1.0, 1.0], iMul: 0.9 },             // healthy cool fluorescent (#e4e3ee)
  FX1: { tone: 'warm', tint: [1.0, 0.894, 0.706], iMul: 0.68, burnout: true }, // faded warm white, burning out
  FX2: { tone: 'cold', tint: [0.85, 0.85, 0.96], iMul: 0.8 },          // old blue-ish tube, dimmer
  FX3: { tone: 'cool_dim', tint: [0.92, 0.92, 1.02], iMul: 0.78 },     // tired cool white
  FXL: { tone: 'cold', tint: [0.88, 0.88, 0.96], iMul: 0.72 },         // east-leg troffer, dim cold
};
const CAGE_TONE = { tone: 'cage', tint: [1, 1, 1], iMul: 1 };
const WARM_ABS = COL('#e4d8cc'); // faded warm white, zero-green compliant (R > G > B, r - g = 12)
const SIDE_FILL = new Set(['LIN', 'NS', 'AUD', 'AUDC', 'UT', 'BAY', 'LEG', 'JAN']); const FILL_I = 1.1;
export class Lighting {
  constructor({ scene, camera, world, tier, tierName, pr, bh }) {
    Object.assign(this, { scene, camera, world, T: tier, cine: tierName === 'cinematic30' });
    this.hemi = new THREE.HemisphereLight(0x111111, 0x080808, 0.05); scene.add(this.hemi);
    this.roomFill = new THREE.HemisphereLight(0x6d7890, 0x2a2d36, 0); scene.add(this.roomFill); this.fillV = 0; // faint cool bounce, eased in only while you stand in a lit-able side room
    this.pool = []; for (let k = 0; k < POOL; k++) { const l = new THREE.PointLight(0xffffff, 0, 9, 2); l.position.set(0, -50, 0); scene.add(l); this.pool.push({ l, fix: null }); }
    this.accent = new THREE.PointLight(0xffffff, 0, 8, 2); this.accent.position.set(0, -50, 0); scene.add(this.accent);
    this.key = null;
    // Audio hook: called every frame for every ceiling fixture. Default no-op; audio sets lighting.onFixtureIntensity = (id, v, pos, tone) => {}.
    this.onFixtureIntensity = null;
    for (const f of world.fixtures) { const T0 = f.kind === 'cage' ? CAGE_TONE : (FIXTURE_TONES[f.id] || FIXTURE_TONES.FX0); f.fixtureId = f.id; f.tone = T0.tone; f.toneTint = T0.tint; f.iMul = T0.iMul; f.burnout = !!T0.burnout; f.seed = hash([...f.id].reduce((a, c) => a * 31 + c.charCodeAt(0), 7) % 9973); f.tc = new THREE.Color(); }
    if (this.cine && tier.keyShadow) { const k = new THREE.SpotLight(0xffffff, 0, 14, 1.3, 0.85, 2); k.castShadow = true; k.shadow.mapSize.set(tier.keyShadow, tier.keyShadow); k.shadow.camera.near = 0.1; k.shadow.camera.far = 14; k.shadow.bias = -0.0008; k.shadow.normalBias = 0.03; k.shadow.radius = tier.shadowRadius.key; k.position.set(0, -50, 0); scene.add(k); scene.add(k.target); this.key = k; }
    // flashlight
    const fl = new THREE.SpotLight(0xecebf6, 0, 24, 0.46, 0.55, 2); fl.map = makeCookie(tier.flash.crispCookie);
    fl.castShadow = true; fl.shadow.mapSize.set(tier.flashShadow, tier.flashShadow); fl.shadow.camera.near = 0.2; fl.shadow.camera.far = 24; fl.shadow.bias = -0.0005; fl.shadow.normalBias = 0.025; fl.shadow.radius = tier.shadowRadius.flash;
    camera.add(fl); fl.position.set(...tier.flash.lensOffset); const ft = new THREE.Object3D(); ft.position.set(0, -0.04, -8); camera.add(ft); fl.target = ft;
    this.flash = fl; this.flashTarget = ft; this.flashOn = false; this.flashLevel = 0; this.flashMul = 1;
    this._haze(); this._practicalFx(); this._ash(pr, bh);
    this.PS = null; this.t = 0; this.assignT = 0; this.overrides = { exitFlicker: -1, panelAmber: 1, fx2Only: false, fixMul: [1, 1, 1, 1], fixForce: [null, null, null, null], dropUntil: -1 }; // escalation v2: per-fixture multiplier (L3 walk-dark), forced level (L4 FX3 blink), synchronous drop (L2)
  }
  _beamDist() { // distance along the view ray to the first wall / floor / ceiling (coarse grid march), used to tame the beam on close surfaces
    const cam = this.camera, g = this.world.grid; if (!g) return 9; if (!this._fw) { this._fw = new THREE.Vector3(); this._fq = new THREE.Vector3(); }
    cam.getWorldDirection(this._fw); const f = this._fw, o = cam.position; let d = 6;
    if (f.y < -0.05) d = Math.min(d, (o.y - (g.floorAt(o.x, o.z) || 0)) / -f.y); if (f.y > 0.05) d = Math.min(d, (2.7 - o.y) / f.y);
    const h = Math.hypot(f.x, f.z); if (h > 0.02) for (let t = 0.2; t < Math.min(d, 3.2); t += 0.2) { const x = o.x + f.x * t, z = o.z + f.z * t; const [cx, cz] = g.collide(x, z, 0.04, 1.0, {}); if (Math.abs(cx - x) + Math.abs(cz - z) > 0.001) { d = Math.min(d, t); break; } }
    return Math.max(0.15, d);
  }
  _haze() {
    const HZ = this.T.haze, len = HZ.len;
    const mk = (gain) => new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.BackSide, fog: false,
      uniforms: { uColor: { value: COL('#ecebf6') }, uI: { value: 0 }, uTime: { value: 0 }, uTurb: { value: HZ.turbulence }, uWall: { value: HZ.wallFade }, uFresPow: { value: 2.2 }, uGain: { value: gain } },
      vertexShader: `varying vec3 vL; varying vec3 vN; varying vec3 vV; varying vec3 vW; varying float vAlong;
        void main(){ vL = position; vAlong = clamp(-position.y / ${len.toFixed(2)} + 0.5, 0.0, 1.0);
          vec4 mv = modelViewMatrix*vec4(position,1.0); vV = -mv.xyz; vN = normalMatrix * normal; vW = (modelMatrix*vec4(position,1.0)).xyz; gl_Position = projectionMatrix*mv; }`,
      fragmentShader: `precision highp float; uniform vec3 uColor; uniform float uI; uniform float uTime; uniform float uTurb; uniform float uWall; uniform float uFresPow; varying vec3 vL; varying vec3 vN; varying vec3 vV; varying vec3 vW; varying float vAlong; ${SAFE} ${N3}
        void main(){
          float fres = qhPow(abs(dot(qhNorm(vN), qhNorm(vV))), uFresPow);
          float dust = 0.55 + 0.45 * n3(vL * 3.0 + vec3(0.0, uTime * 0.15, uTime * 0.05));
          if (uTurb > 1.5) { float tb = n3(vW * vec3(1.6, 2.4, 1.6) + vec3(uTime * 0.07, -uTime * 0.11, uTime * 0.05)) * 0.6 + n3(vW * 6.5 + vec3(-uTime * 0.2, uTime * 0.08, 0.0)) * 0.4; dust = 0.25 + 1.2 * tb * tb + 0.25 * dust; }
          float wall = smoothstep(0.0, uWall, min(vW.y, 2.8 - vW.y));
          float along = smoothstep(0.0, 0.25, vAlong) * qhPow(max(0.0, 1.0 - vAlong), 1.8);
          float nearCam = smoothstep(0.85, 2.1, length(vV));
          float a = min(0.09, uI * 0.028 * fres * along * nearCam * dust * wall);
          gl_FragColor = qhOut(uColor * a, a);
        }` });
    this.haze = [];
    const add = (ang, gain, ro) => { const r = Math.tan(ang) * len; const g = smoothCone(r, len, 32); const m = new THREE.Mesh(g, mk(gain)); m.frustumCulled = false; m.renderOrder = ro; this.camera.add(m); this.haze.push(m); };
    add(0.46 * 0.9, 1, 10); if (HZ.layers > 1) add(0.46 * HZ.coreAngle, HZ.coreGain, 11);
    const dir = this.flashTarget.position.clone().sub(this.flash.position).normalize();
    for (const m of this.haze) { m.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), dir); m.position.copy(this.flash.position).addScaledVector(dir, len / 2); }
  }
  _practicalFx() {
    // glow sprites + volumetric shafts under the spine troffers; accent shaft (sodium / panel)
    this.glows = []; this.shafts = [];
    const coneMat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
      uniforms: { uColor: { value: new THREE.Color() }, uI: { value: 0 }, uTime: { value: 0 }, uDust: { value: this.cine ? 1 : 0 } },
      vertexShader: `varying vec3 vN; varying vec3 vV; varying float vH; varying vec3 vW;
        void main(){ vec4 mv = modelViewMatrix*vec4(position,1.0); vV = -mv.xyz; vN = normalMatrix * normal; vH = position.y; vW = (modelMatrix*vec4(position,1.0)).xyz; gl_Position = projectionMatrix*mv; }`,
      fragmentShader: `precision highp float; uniform vec3 uColor; uniform float uI; uniform float uTime; uniform float uDust; varying vec3 vN; varying vec3 vV; varying float vH; varying vec3 vW; ${SAFE} ${N3}
        void main(){
          float fres = qhPow(abs(dot(qhNorm(vN), qhNorm(vV))), 2.2);
          float dist = length(vV);
          // fade both near the camera and at range, so far troffers don't read as a bright milky dome
          float camFade = smoothstep(1.2, 2.8, dist) * smoothstep(14.0, 6.0, dist);
          float h = clamp(vH / 2.7, 0.0, 1.0);
          // most of the volume sits up near the fixture, not a full-height cloudy column
          float along = smoothstep(0.15, 0.55, h) * qhPow(h, 1.8);
          float dust = mix(1.0, 0.7 + 0.45 * (n3(vW * vec3(2.2, 0.9, 2.2) + vec3(0.0, -uTime * 0.12, uTime * 0.04)) * 0.65 + n3(vW * 7.0 + vec3(uTime * 0.05, -uTime * 0.2, 0.0)) * 0.35), uDust * 0.4);
          float wall = mix(1.0, smoothstep(0.0, 0.35, min(1.4 - abs(vW.x), vW.y)), uDust);
          float peak = max(uColor.r, max(uColor.g, uColor.b));
          vec3 c = max(uColor, vec3(0.0)) * (0.55 / max(0.55, peak));
          float a = min(0.035, fres * camFade * along * dust * wall * uI * 0.12);
          a *= 0.94 + 0.12 * qhH21(gl_FragCoord.xy);
          gl_FragColor = qhOut(c * a, a);
        }` });
    this.coneMat = coneMat;
    for (const f of this.world.fixtures) {
      if (f.kind !== 'troffer') continue;
      const sp = makeGlow(1.15, 0.55);
      sp.position.set(f.pos.x, f.pos.y - 0.08, f.pos.z); this.scene.add(sp); this.glows.push({ sp, f });
      if (f.fixIndex >= 0 && this.shafts.length < this.T.tubeShafts) { const g = smoothCone(0.85, 2.7, 32); g.translate(0, 1.35, 0); const m = new THREE.Mesh(g, coneMat.clone()); m.position.set(f.pos.x, 0, f.pos.z); m.scale.set(0.5, 1, 1.2); m.renderOrder = 5; this.scene.add(m); this.shafts.push({ m, f }); }
    }
    for (const f of this.world.fixtures) if (f.kind === 'cage') { const sp = makeGlow(0.9, 0.9); sp.position.copy(f.pos); this.scene.add(sp); this.glows.push({ sp, f }); }
    const am = coneMat.clone(); const g = smoothCone(1.0, 1.7, 32); g.translate(0, 0.85, 0); this.accShaft = new THREE.Mesh(g, am); this.accShaft.scale.set(0.55, 1, 0.75); this.accShaft.visible = false; this.scene.add(this.accShaft);
    // emissive accent panes (fire-panel amber behind the NS frosted door, LA sodium curtain window)
    this.paneNS = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.55), new THREE.MeshBasicMaterial({ color: 0x000000 })); this.paneNS.position.set(-3.4, 1.62, -10.17); this.scene.add(this.paneNS);
    this.paneLA = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 1.2), new THREE.MeshBasicMaterial({ color: 0x000000 })); this.paneLA.position.set(2.88, 1.4, -4.1); this.paneLA.rotation.y = -Math.PI / 2; this.scene.add(this.paneLA);
  }
  _ash(pr, bh) {
    const N = this.T.ash.maxCount; const seed = new Float32Array(N * 4); let a = 11; const rnd = () => ((a = (a * 16807) % 2147483647) / 2147483647); for (let i = 0; i < N * 4; i++) seed[i] = rnd();
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3), 3)); g.setAttribute('seed', new THREE.BufferAttribute(seed, 4));
    const mat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
      uniforms: { uT: { value: 0 }, uFall: { value: 0.05 }, uDrift: { value: 0.04 }, uCam: { value: new THREE.Vector3() }, uBox: { value: new THREE.Vector3(6, 2.7, 9) },
        uFP: { value: new THREE.Vector3() }, uFD: { value: new THREE.Vector3(0, 0, -1) }, uCosO: { value: Math.cos(0.46) }, uCosI: { value: Math.cos(0.46 * 0.45) },
        uFI: { value: 0 }, uBoost: { value: 2.5 * this.T.ash.coneMul }, uCol: { value: COL('#8e8d99') }, uOp: { value: 0.3 }, uSize: { value: 0.01 }, uScale: { value: bh / (2 * Math.tan(THREE.MathUtils.degToRad(36))) },
        uFogD: { value: 0.05 }, uClear: { value: 0 }, uPR: { value: pr } },
      vertexShader: `attribute vec4 seed; uniform float uT, uFall, uDrift, uFI, uBoost, uSize, uScale, uFogD, uClear, uCosO, uCosI, uPR; uniform vec3 uBox, uFP, uFD, uCam; varying float vA;
        void main(){ vec3 p = seed.xyz * uBox; float ph = seed.w * 6.2832;
          p.y -= uFall * uT * (0.6 + 0.8 * seed.w) + uClear * 3.0; p.x += uDrift * (sin(uT * 0.7 + ph) * 1.4 + sin(uT * 1.9 + ph * 2.0) * 0.4); p.z += uDrift * cos(uT * 0.5 + ph * 1.3);
          vec3 o = uCam - uBox * 0.5; p = mod(p - o, uBox) + o; p.y = mod(seed.y * uBox.y - uFall * uT * (0.6 + 0.8 * seed.w) - uClear * 3.0, uBox.y) + 0.05;
          vec3 L = p - uFP; float d = max(length(L), 1e-3); float cone = smoothstep(uCosO, uCosI, dot(L / d, uFD));
          float lit = 0.02 + uBoost * cone * uFI / (1.0 + d * d * 1.2) * 0.012;
          vec4 mv = modelViewMatrix * vec4(p, 1.0); float dz = -mv.z; float fog = exp(-uFogD * uFogD * dz * dz);
          vA = lit * fog * (1.0 - uClear) * (0.6 + 0.8 * fract(seed.w * 17.0));
          gl_PointSize = clamp(uSize * uScale / max(dz, 0.05), 1.0 * uPR, 4.0 * uPR); gl_Position = projectionMatrix * mv; if (dz < 0.12) gl_Position = vec4(2.0, 2.0, 2.0, 1.0); }`,
      fragmentShader: `precision highp float; uniform vec3 uCol; uniform float uOp; varying float vA; ${SAFE} void main(){ vec2 q = gl_PointCoord - 0.5; float r = dot(q, q) * 4.0; float a = (1.0 - smoothstep(0.25, 1.0, r)) * max(vA, 0.0) * uOp; gl_FragColor = qhOut(max(uCol, vec3(0.0)) * a, a); }` });
    this.ash = new THREE.Points(g, mat); this.ash.frustumCulled = false; this.ash.renderOrder = 12; this.scene.add(this.ash); this.ashN = N; this.ashClear = 0;
  }
  // ---------------------------------------------------------------- preset
  apply(PS) {
    this.PS = PS; const s = this.scene;
    s.background = COL(PS.background); if (!s.fog) s.fog = new THREE.FogExp2(COL(PS.fog.color), PS.fog.density); s.fog.color.set(PS.fog.color); s.fog.density = PS.fog.density;
    this.hemi.color.set(PS.hemi.sky); this.hemi.groundColor.set(PS.hemi.ground); this.hemi.intensity = PS.hemi.intensity;
    const F = PS.flash; this.flash.color.set(F.color); this.flash.angle = F.angle; this.flash.penumbra = F.penumbra; this.flash.distance = F.distance; this.flash.decay = F.decay;
    for (const m of this.haze) m.material.uniforms.uColor.value.set(F.color);
    const A = PS.ash; this.ash.visible = !!(A && A.enabled && A.count > 0);
    if (this.ash.visible) { const u = this.ash.material.uniforms; u.uFall.value = A.fall; u.uDrift.value = A.drift; u.uCol.value.set(A.color); u.uOp.value = A.opacity; u.uSize.value = A.size; u.uBoost.value = A.coneBoost * this.T.ash.coneMul; this.ash.geometry.setDrawRange(0, Math.min(this.ashN, Math.round(A.count * this.T.ash.scale))); u.uFogD.value = PS.fog.density; }
    this.ashClear = 0; this.ash.material.uniforms.uClear.value = 0;
    FLOOR.uStreak.value.set(...COL(PS.fluor.color).multiplyScalar(PS.floor.streak * this.T.floorReflection.streak).toArray());
    const AK = PS.accent.kind; const pos = AK === 'sodium' ? [2.55, 1.55, -4.3] : AK === 'panel' ? [-3.35, 1.5, -9.75] : AK === 'bounce' ? [-3.2, 1.48, -20.1] : [0, -50, 0];
    this.accent.position.set(...pos); this.accent.color.set(PS.accent.color); this.accent.distance = AK === 'panel' ? 7 : 8;
    this.accShaft.visible = !!(this.T.practicals.accentShaft && (AK === 'panel' || AK === 'sodium'));
    if (this.accShaft.visible) { this.accShaft.position.set(AK === 'sodium' ? 1.05 : -1.0, 0, AK === 'sodium' ? -4.4 : -8.6); this.accShaft.material.uniforms.uColor.value.copy(COL(PS.accent.color)).multiplyScalar(0.55 * this.T.practicals.shaftGain * Math.min(1.0, 0.25 + PS.accent.intensity / 5.0)); this.accShaft.material.uniforms.uI.value = 1; }
    this.assignT = 0;
  }
  fixtureLevel(f, t, raw = false) {
    const base = this._fixtureLevel(f, t); if (raw || f.fixIndex == null || f.fixIndex < 0) return f.id === 'FXL' && !raw && this.t < this.overrides.dropUntil ? 0 : base;
    const O = this.overrides, k = f.fixIndex; if (this.t < O.dropUntil) return 0;
    if (O.fixForce[k] != null) return O.fixForce[k];
    return base * (O.fixMul[k] ?? 1);
  }
  _fixtureLevel(f, t) {
    const PS = this.PS; if (!PS) return 0;
    if (this.overrides.fx2Only && f.kind !== 'cage' && f.id !== 'FX2') return 0;
    if (f.kind === 'cage') return 1;
    if (f.id === 'FXL') return PS.fluor.fixtures.some((x) => x > 0) ? 0.8 * (0.95 + 0.05 * Math.sin(t * 100)) : 0;
    const k = f.fixIndex; const base = PS.fluor.fixtures[k] || 0, mode = PS.fluor.modes[k]; if (base <= 0 || mode === 'dead') return 0;
    if (f.burnout && (this.world.loop || 1) <= 2) return base * this._burnout(f, t);
    const sl = Math.floor(t * 16 + k * 3.7), r = hash(sl + k * 11);
    if (mode === 'steady') return base;
    if (mode === 'breath') return base * (1 + (PS.fluor.breathAmp || 0.15) * Math.sin(t * 6.2832 * (PS.fluor.breathHz || 0.3)));
    if (mode === 'hum') return base * (0.95 + 0.05 * Math.sin(t * 100));
    if (mode === 'stutter') return base * (r > 0.93 ? 0.15 + 0.5 * hash(sl * 3.1) : 0.92 + 0.08 * Math.sin(t * 100));
    if (mode === 'dying') { const ph = (t + k) % 6.3; return base * (ph > 5.6 ? (hash(sl) > 0.5 ? 0.05 : 0.6) : 0.78 + 0.1 * Math.sin(t * 100) + (r > 0.9 ? -0.4 : 0)); }
    if (mode === 'strobe') { const ph = (t * 1.7 + k) % 4.0; return base * (ph < 0.35 ? (hash(sl * 7.3) > 0.45 ? 1.0 : 0.0) : (ph < 2.2 ? 0.0 : 0.55 + 0.1 * Math.sin(t * 100))); }
    return base;
  }
  // faded warm tube on its way out: steady slight sag + faint 100 Hz ripple; in ~half of each ~8-17 s window, one slow dip (0.6 s) with a
  // single weak catch before it recovers. Deterministic per fixture seed. Returns a 0..1 multiplier.
  _burnout(f, t) {
    const P = 10 + 8 * f.seed, c = Math.floor(t / P), ph = t - c * P, h1 = hash(c * 7.13 + f.seed * 101);
    let v = 0.9 + 0.05 * Math.sin(t * 0.7 + f.seed * 6.0) + 0.015 * Math.sin(t * 100);
    if (h1 > 0.5) { const d0 = 1 + (P - 3.5) * hash(c * 3.7 + f.seed * 13), u = ph - d0;
      if (u > 0 && u < 1.1) { const e = (x) => { x = Math.max(0, Math.min(1, x)); return x * x * (3 - 2 * x); }; // smooth steps only
        const dip = u < 0.35 ? e(u / 0.35) : u < 0.55 ? 1 : u < 0.64 ? 1 - 0.4 * e((u - 0.55) / 0.09) : u < 0.74 ? 0.6 + 0.4 * e((u - 0.64) / 0.1) : 1 - e((u - 0.74) / 0.36);
        v *= 1 - 0.45 * dip; } }
    return v;
  }
  fixtureCd(f) { const PS = this.PS; if (f.kind === 'cage') return CAGE_I[f.id] || 1.5; const lf = PS.fluor.lightFix, ref = Math.max(0.05, PS.fluor.fixtures[lf] || 0.5); return PS.fluor.lightIntensity / ref; }
  _fixCol(f) { // loop fluor colour x fixture tint (cached Color per fixture, no per-frame alloc)
    const c = f.tc || (f.tc = new THREE.Color()); if (f.kind === 'cage') return c.set(CAGE_COL);
    const tt = f.toneTint || [1, 1, 1]; c.set(this.PS.fluor.color);
    if (f.tone === 'warm') { // faded warm white as an absolute colour (#e4d8cc), scaled down to the loop's own tube brightness so dying-tube loops
      // (L3/L4/L6, fluor #b4b3c8) never get a brighter or pink-leaning warm (tint x dying failed zeroGreenAudit); identical to tint x fresh in L1/L2/L5/L7
      const k = Math.min(1, c.r / WARM_ABS.r, c.g / WARM_ABS.g, c.b / WARM_ABS.b); return c.copy(WARM_ABS).multiplyScalar(k); }
    c.r *= tt[0]; c.g *= tt[1]; c.b *= tt[2]; return c;
  }
  // seam rule: inside a seam cell with its doors shut, only the cell's own cage lights it (identical on both sides)
  _allowed(f, ctx) {
    if (ctx.room === 'VEST' && !ctx.v1Open) return f.id === 'CGB';
    if (ctx.room === 'CELLA' && !ctx.sdOpen) return f.id === 'CGA';
    if (f.id === 'CGB') return ctx.room === 'VEST' || (ctx.v1Open && ctx.camZ > -6);
    if (f.id === 'CGA') return ctx.room === 'CELLA' || (ctx.sdOpen && ctx.camZ < -37);
    return true;
  }
  update(dt, t, ctx) {
    const PS = this.PS; if (!PS) return; this.t = t; const cam = this.camera.position;
    { const side = SIDE_FILL.has(ctx.room) ? 1 : 0; this.fillV += (side - this.fillV) * Math.min(1, dt * 1.6); this.roomFill.intensity = FILL_I * this.fillV; { const d = this._beamDist(); const fm = Math.max(0.01, Math.min(1, Math.pow(d / 3.2, 2.2))); this.flashMul += (fm - this.flashMul) * Math.min(1, dt * 5); } } // close-surface falloff: the beam never blows a nearby wall out to white
    // re-pick pooled fixtures (4 Hz)
    this.assignT -= dt;
    if (this.assignT <= 0) {
      this.assignT = 0.25;
      const cands = this.world.fixtures.filter((f) => this._allowed(f, ctx)).map((f) => ({ f, s: (this.fixtureLevel(f, 3.3, true) > 0 || (f.fixIndex >= 0 && this.overrides.fixForce[f.fixIndex] != null) || f.kind === 'cage' ? this.fixtureCd(f) : 0) / Math.max(1, cam.distanceToSquared(f.pos)) })).filter((c) => c.s > 0).sort((a, b) => b.s - a.s).slice(0, POOL);
      const want = new Set(cands.map((c) => c.f)); const keep = this.pool.filter((p) => p.fix && want.has(p.fix)); const free = this.pool.filter((p) => !p.fix || !want.has(p.fix));
      for (const p of free) p.fix = null;
      for (const c of cands) if (!keep.some((p) => p.fix === c.f)) { const p = free.shift(); if (p) p.fix = c.f; }
      const top = cands.find((c) => c.f.kind === 'troffer' && this.fixtureLevel(c.f, 3.3, true) > 0); this.keyFix = this.key && top ? top.f : null;
    }
    let keyLevel = 0;
    for (const p of this.pool) {
      if (!p.fix) { p.l.intensity = 0; continue; }
      const f = p.fix, lv = this.fixtureLevel(f, t); const isKey = f === this.keyFix;
      p.l.position.set(f.pos.x, f.pos.y - (f.kind === 'troffer' ? 0.6 : 0.15), f.pos.z + (f.kind === 'troffer' ? 0.3 : 0));
      p.l.color.copy(this._fixCol(f)); p.l.intensity = this.fixtureCd(f) * lv * (isKey ? 0.5 : 1) * (f.iMul ?? 1); p.l.distance = f.kind === 'cage' ? 6 : 10;
      if (isKey) keyLevel = lv;
    }
    if (this.key) {
      if (this.keyFix) { const f = this.keyFix; this.key.color.copy(this._fixCol(f)); this.key.position.set(f.pos.x + 0.05, f.pos.y - 0.16, f.pos.z + 0.3); this.key.target.position.set(f.pos.x, 0, f.pos.z + 0.6); this.key.target.updateMatrixWorld(); this.key.intensity = this.fixtureCd(f) * keyLevel * 1.1 * (f.iMul ?? 1); }
      else this.key.intensity = 0;
    }
    // accent (fire-panel amber / sodium / R9 bounce)
    this.accent.intensity = PS.accent.intensity * this.overrides.panelAmber;
    this.paneNS.material.color.copy(COL(PS.accent.kind === 'panel' || this.overrides.panelAmber > 1 ? PS.accent.color : '#c2611a')).multiplyScalar(0.55 * (PS.accent.kind === 'panel' ? PS.accent.intensity : 1.4) * this.T.practicals.paneEmissiveMul * 0.25);
    this.paneLA.material.color.copy(COL(PS.accent.color)).multiplyScalar(PS.accent.kind === 'sodium' ? 0.35 * PS.accent.intensity * this.T.practicals.paneEmissiveMul * 0.5 : 0);
    if (this.accShaft.visible) this.accShaft.material.uniforms.uTime.value = t;
    // tubes + glows + shafts
    let fi = [0, 0, 0, 0];
    for (const f of this.world.fixtures) {
      const lv = this.fixtureLevel(f, t), lm = lv * (f.iMul ?? 1); if (f.fixIndex >= 0) fi[f.fixIndex] = lm;
      if (this.onFixtureIntensity && f.fixtureId) { try { this.onFixtureIntensity(f.fixtureId, Math.max(0, Math.min(1, lm)), f.pos, f.tone); } catch (e) { /* listener must never break the frame */ } }
      if (f.tubeMats) for (const m of f.tubeMats) { m.emissive.copy(this._fixCol(f)); m.emissiveIntensity = Math.min(2.2, (0.02 + lm * 2.2 * this.T.practicals.tubeEmissiveMul) * (/lens/.test(m.name) ? 0.12 : 1)); }
    }
    FLOOR.uFixI.value.set(...fi);
    for (const { sp, f } of this.glows) { const lv = this.fixtureLevel(f, t); const allowed = this._allowed(f, ctx); const gI = f.kind === 'cage' ? 0.08 * (allowed ? 1 : 0.0) : lv * (f.iMul ?? 1) * PS.fluor.glow * this.T.practicals.glowMul * 0.7; sp.material.color.copy(f.kind === 'cage' ? COL(CAGE_COL) : this._fixCol(f)).multiplyScalar(gI); sp.visible = gI > 0.001; }
    for (const { m, f } of this.shafts) { const lv = this.fixtureLevel(f, t); const u = m.material.uniforms; u.uColor.value.copy(this._fixCol(f)).multiplyScalar(0.55 * PS.fluor.cone * this.T.practicals.shaftGain * (f.iMul ?? 1)); u.uI.value = (0.5 + 0.5 * lv) * (lv > 0 ? 1 : 0); u.uTime.value = t; m.visible = lv > 0; }
    // flashlight (80 ms kill, flicker, battery)
    const F = PS.flash; const target = this.flashOn ? 1 : 0; const rate = this.flashOn ? 1 / 0.06 : 1 / 0.08; this.flashLevel += Math.max(-rate * dt, Math.min(rate * dt, target - this.flashLevel));
    let bf = 1; if (F.flickerAmp > 0) bf = hash(Math.floor(t * 24)) > 0.97 ? 1 - F.flickerAmp * 3 : 1 - F.flickerAmp * 0.2 * hash(Math.floor(t * 30));
    this.flash.intensity = F.intensity * this.T.flash.intensityMul * this.flashLevel * bf * (0.8 + 0.2 * (F.battery ?? 1)) * this.flashMul;
    for (const m of this.haze) { const u = m.material.uniforms; u.uI.value = F.haze * this.T.haze.gain * u.uGain.value * this.flashLevel * bf * this.flashMul; u.uTime.value = t; m.visible = this.flashLevel > 0.01; }
    // ash
    if (this.ash.visible) { const u = this.ash.material.uniforms; u.uT.value = t; u.uCam.value.copy(cam); this.flash.getWorldPosition(u.uFP.value); const tp = new THREE.Vector3(); this.flashTarget.getWorldPosition(tp); u.uFD.value.copy(tp).sub(u.uFP.value).normalize(); u.uFI.value = this.flash.intensity;
      const clr = PS.ash.clearAtR9; if (clr && ctx.room === 'ALC9') this.ashClear = Math.min(1, this.ashClear + dt / Math.max(0.05, clr.duration)); u.uClear.value = this.ashClear; }
  }
  flashLinger(pos) { // fraction of beam on a point (0..1): inside 70% of the cone, with distance falloff
    if (this.flashLevel < 0.5) return 0; const p = new THREE.Vector3(); this.flash.getWorldPosition(p); const tp = new THREE.Vector3(); this.flashTarget.getWorldPosition(tp);
    const d = tp.sub(p).normalize(); const v = pos.clone().sub(p); const dist = v.length(); v.normalize(); const ang = Math.acos(Math.min(1, d.dot(v)));
    if (ang > this.flash.angle * 0.7 || dist > 22) return 0; return this.flash.intensity / (dist * dist + 0.5) > 0.15 ? 1 : 0;
  }
  // analytic illuminance-ish value at a point (no GPU readback): fixtures (inverse square, exp2 fog) + accent + flashlight cone
  lumAt(p, t = this.t, withFlash = true) {
    const PS = this.PS; if (!PS) return 0; let L = 0; const fd = PS.fog.density;
    for (const f of this.world.fixtures) { const lv = this.fixtureLevel(f, t); if (lv <= 0) continue; const d2 = f.pos.distanceToSquared(p); if (d2 > 144) continue; const d = Math.sqrt(d2); L += this.fixtureCd(f) * lv * (f.iMul ?? 1) / (d2 + 0.3) * Math.exp(-(fd * d) * (fd * d)); }
    { const d2 = this.accent.position.distanceToSquared(p); L += this.accent.intensity / (d2 + 0.3); }
    if (withFlash && this.flashLevel > 0.05) {
      const fp = this._fp || (this._fp = new THREE.Vector3()), tp = this._tp || (this._tp = new THREE.Vector3()), v = this._lv || (this._lv = new THREE.Vector3());
      this.flash.getWorldPosition(fp); this.flashTarget.getWorldPosition(tp); tp.sub(fp).normalize(); v.copy(p).sub(fp); const d = v.length(); v.normalize();
      const ang = Math.acos(Math.min(1, tp.dot(v))); if (ang < this.flash.angle) { const k = ang < this.flash.angle * (1 - this.flash.penumbra) ? 1 : 1 - (ang - this.flash.angle * (1 - this.flash.penumbra)) / (this.flash.angle * this.flash.penumbra); L += this.flash.intensity * k / (d * d + 0.2) * Math.exp(-(fd * d) * (fd * d)); }
    }
    return L;
  }
}
