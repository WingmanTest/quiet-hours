// Soft bone-coloured rim on the current objective's props. Fades in within ~2.5–3 m,
// only while that prop is part of the live objective. Additive Fresnel / back-face hull;
// pale warm, never green, never a arcade marker.
import * as THREE from 'three';
import { questProps } from './objectives.js';

const VERT = /* glsl */ `
  varying vec3 vN; varying vec3 vV;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vN = normalize(mat3(modelMatrix) * normal);
    vV = cameraPosition - wp.xyz;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position * 1.07, 1.0);
  }
`;
const FRAG = /* glsl */ `
  uniform float uAlpha;
  varying vec3 vN; varying vec3 vV;
  void main() {
    float rim = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 1.55);
    float f = 0.16 + 0.84 * rim;
    // bone / warm paper, kept off the QA green-dominant test (g is below r)
    gl_FragColor = vec4(0.96, 0.88, 0.76, f * uAlpha);
  }
`;

export class QuestGlow {
  constructor(g) {
    this.g = g; this.groups = new Map();
    this.proto = new THREE.ShaderMaterial({
      uniforms: { uAlpha: { value: 0 } },
      vertexShader: VERT, fragmentShader: FRAG,
      side: THREE.BackSide, transparent: true, depthWrite: false,
      blending: THREE.AdditiveBlending, toneMapped: false,
    });
  }
  _ensure(key, root) {
    let rec = this.groups.get(key);
    if (rec && rec.root === root) return rec;
    this._dispose(key);
    const mat = this.proto.clone(); mat.uniforms = { uAlpha: { value: 0 } };
    const src = [];
    root.traverse((m) => { if (m.isMesh && m.geometry && m.name !== 'qglow') src.push(m); });
    const hulls = [];
    for (const m of src) {
      const h = new THREE.Mesh(m.geometry, mat);
      h.name = 'qglow'; h.raycast = () => {}; h.renderOrder = 4;
      h.userData.dynamic = true; m.add(h); hulls.push(h);
    }
    rec = { root, mat, hulls, a: 0 };
    this.groups.set(key, rec); return rec;
  }
  _dispose(key) {
    const rec = this.groups.get(key); if (!rec) return;
    for (const h of rec.hulls) { if (h.parent) h.parent.remove(h); }
    rec.mat.dispose(); this.groups.delete(key);
  }
  update(dt) {
    const g = this.g, pl = g.player;
    const want = new Set();
    const live = g.mode === 'play' && !g.inOverlay && !g.menuOpen && !g.ending;
    if (live) {
      for (const { key, obj } of questProps(g)) {
        if (!obj || obj.visible === false) continue;
        want.add(key);
        const rec = this._ensure(key, obj);
        obj.updateMatrixWorld(true);
        const wp = new THREE.Vector3(); obj.getWorldPosition(wp);
        const d = Math.hypot(wp.x - pl.pos.x, wp.z - pl.pos.y);
        let k = 0;
        if (d <= 2.55) k = 1;
        else if (d < 3.0) k = (3.0 - d) / 0.45;
        rec.a += (k - rec.a) * Math.min(1, dt * 3.5);
        rec.mat.uniforms.uAlpha.value = rec.a * 0.62;
        for (const h of rec.hulls) h.visible = rec.a > 0.02;
      }
    }
    for (const key of [...this.groups.keys()]) {
      if (want.has(key)) continue;
      const rec = this.groups.get(key);
      rec.a += (0 - rec.a) * Math.min(1, dt * 4);
      rec.mat.uniforms.uAlpha.value = rec.a * 0.62;
      if (rec.a < 0.015) this._dispose(key);
      else for (const h of rec.hulls) h.visible = rec.a > 0.02;
    }
  }
}
