// GLB loading with material de-duplication by Sculptor material name (qh_chrome_worn x30 -> 1), burn patching,
// and texture budget accounting. Mobile copies live in ./assets/glb (tools/optimize_assets.py).
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { patchBurn, patchSafeRough, patchCeiling, CEILING_MATS, burnKindFor } from './materials.js';
import { patchGrime, GRIME_KINDS } from './grime.js';

const TEX_KEYS = ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap', 'alphaMap'];
export class Assets {
  constructor(renderer) {
    this.loader = new GLTFLoader(); this.gltf = new Map(); this.mats = new Map(); this.renderer = renderer;
    this.aniso = Math.min(4, renderer.capabilities.getMaxAnisotropy()); this.dropped = 0;
  }
  async loadAll(ids, onProgress) {
    let done = 0; const uniq = [...new Set(ids)];
    const q = uniq.slice(); const workers = [];
    const one = async () => { while (q.length) { const id = q.shift(); try { await this.load(id); } catch (e) { console.warn('asset failed', id, e && e.message); } done++; onProgress && onProgress(done / uniq.length); } };
    for (let k = 0; k < 6; k++) workers.push(one());
    await Promise.all(workers);
  }
  async load(id) {
    if (this.gltf.has(id)) return this.gltf.get(id);
    const g = await this.loader.loadAsync(`./assets/glb/${id}.glb`);
    this._drop = [];
    g.scene.traverse((o) => {
      if (!o.isMesh) return;
      const arr = Array.isArray(o.material) ? o.material : [o.material];
      const out = arr.map((m) => this._canon(m));
      o.material = Array.isArray(o.material) ? out : out[0];
      o.castShadow = false; o.receiveShadow = true;
    });
    // free decoded images of dropped duplicate materials, unless a kept material still uses the same image
    const live = new Set(); for (const m of this.mats.values()) for (const k of TEX_KEYS) if (m[k]) live.add(m[k].source);
    for (const t of this._drop) if (!live.has(t.source)) { const d = t.source && t.source.data; if (d && d.close) { try { d.close(); } catch (e) {} } t.dispose(); }
    this._drop = null;
    g.scene.userData.assetId = id; this.gltf.set(id, g); return g;
  }
  _canon(m) {
    const key = m.name || m.uuid;
    if (this.mats.has(key)) { // duplicate: free its decoded images, never uploaded
      for (const k of TEX_KEYS) if (m[k] && this._drop) this._drop.push(m[k]);
      this.dropped++; return this.mats.get(key);
    }
    for (const k of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap']) if (m[k]) m[k].anisotropy = this.aniso;
    if (m.isMeshStandardMaterial) {
      const kind = burnKindFor(key); if (kind >= 0) patchBurn(m, kind);
      // GGX blows up at roughness 0 (and iOS then blooms the NaN into RGB speckles). Skip truly polished glass/lenses.
      if (!/glass|lens|window|pane|crt|lcd/.test(key)) patchSafeRough(m, 0.08);
      if (CEILING_MATS[key]) patchCeiling(m, CEILING_MATS[key]);
      if (GRIME_KINDS[key] != null) patchGrime(m, GRIME_KINDS[key]); // enemy clothing: ash, burns, streaked blood, frayed hems (grime.js)
      if (m.emissiveIntensity > 2.5) m.emissiveIntensity = 2.5;
      if (m.emissiveMap || (m.emissive && m.emissive.getHex() !== 0)) m.userData.emissiveBase = m.emissiveIntensity;
    }
    this.mats.set(key, m); return m;
  }
  has(id) { return this.gltf.has(id); }
  // static clone (shares geometry + materials)
  inst(id, opts = {}) {
    const g = this.gltf.get(id); if (!g) { const ph = new THREE.Group(); ph.name = id + '_missing'; return ph; }
    const o = opts.skinned ? SkeletonUtils.clone(g.scene) : g.scene.clone(true);
    o.userData.assetId = id; o.userData.clips = g.animations;
    if (opts.cast) o.traverse((m) => { if (m.isMesh) m.castShadow = true; });
    return o;
  }
  node(root, name) { let r = null; root.traverse((o) => { if (!r && o.name === name) r = o; }); return r; }
  mat(name) { return this.mats.get(name); }
  textureBytes() { // GPU estimate of de-duplicated material textures (RGBA8 + mips)
    const seen = new Set(); let b = 0;
    for (const m of this.mats.values()) for (const k of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap', 'alphaMap']) { const t = m[k]; if (!t || seen.has(t.source)) continue; seen.add(t.source); const d = t.source.data; if (d && d.width) b += d.width * d.height * 4 * 1.33; }
    return b;
  }
}
