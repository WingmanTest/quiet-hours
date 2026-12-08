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
    this.ktx2Ready = getKTX2Loader(renderer).then((k) => { if (k) this.loader.setKTX2Loader(k); return k; }); // GLB KTX2 (KHR_texture_basisu) support
  }
  async loadAll(ids, onProgress) {
    await this.ktx2Ready;
    let done = 0; const uniq = [...new Set(ids)];
    const q = uniq.slice(); const workers = [];
    const one = async () => { while (q.length) { const id = q.shift(); try { await this.load(id); } catch (e) { console.warn('asset failed', id, e && e.message); } done++; onProgress && onProgress(done / uniq.length); } };
    for (let k = 0; k < 6; k++) workers.push(one());
    await Promise.all(workers);
  }
  async load(id) {
    if (this.gltf.has(id)) return this.gltf.get(id);
    await this.ktx2Ready;
    const g = await this.loader.loadAsync(id.includes('/') || /\.glb$/i.test(id) ? id : `./assets/glb/${id}.glb`);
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
  textureBytes() { // GPU estimate of de-duplicated material textures (RGBA8 + mips; compressed KTX2 from its real mip byte lengths)
    const seen = new Set(); let b = 0;
    for (const m of this.mats.values()) for (const k of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap', 'alphaMap']) { const t = m[k]; if (!t || seen.has(t.source)) continue; seen.add(t.source); b += textureGPUBytes(t); }
    return b;
  }
}

// One KTX2Loader for all GLB loads (created on first use, kept alive: three warns when several KTX2 loaders are active, and a disposed
// loader cannot be re-initialised). ktx2tex.js makes its own shell-texture loader and disposes it when done, so it is not reused here.
// ?ktx2=0 or a failed module import -> null: plain GLBs load as before; a GLB that *requires* KHR_texture_basisu then fails to load.
let ktx2P = null;
export function getKTX2Loader(renderer) {
  if (new URLSearchParams(location.search).get('ktx2') === '0') return Promise.resolve(null);
  if (!ktx2P) ktx2P = import('three/addons/loaders/KTX2Loader.js')
    .then(({ KTX2Loader }) => new KTX2Loader().setTranscoderPath(new URL('../vendor/three/addons/libs/basis/', import.meta.url).href) /* resolved from src/, so pages in tools/ work too */.setWorkerLimit(2).detectSupport(renderer))
    .catch((e) => { console.warn('KTX2Loader unavailable for GLBs', e && e.message); return null; });
  return ktx2P;
}

export function textureGPUBytes(t) {
  if (t.isCompressedTexture) { // KTX2 -> ASTC / ETC / BC / S3TC: each mip's data is exactly what is uploaded to the GPU
    let b = 0; for (const mm of t.mipmaps || []) if (mm && mm.data && mm.data.byteLength) b += mm.data.byteLength;
    if (b) return b;
    const d = t.image || {}; return d.width ? d.width * d.height * (COMPRESSED_BPP[t.format] || 1) * 1.33 : 0;
  }
  const d = t.source && t.source.data; // images / ImageBitmap / canvas, or DataTexture { data, width, height }
  return d && d.width ? d.width * d.height * 4 * 1.33 : 0;
}
// bytes per texel of the common GPU compressed formats (16-byte blocks)
const COMPRESSED_BPP = { 33776: 0.5, 33777: 0.5, 33778: 1, 33779: 1, 35840: 0.25, 35841: 0.25, 35842: 0.5, 35843: 0.5,
  36196: 0.5, 37492: 0.5, 37496: 1, 36492: 1, 36283: 0.5, 36284: 1, 36285: 0.5, 36286: 1 };
for (const [f, bw, bh] of [[37808, 4, 4], [37809, 5, 4], [37810, 5, 5], [37811, 6, 5], [37812, 6, 6], [37813, 8, 5], [37814, 8, 6], [37815, 8, 8], [37816, 10, 5], [37817, 10, 6], [37818, 10, 8], [37819, 10, 10], [37820, 12, 10], [37821, 12, 12]]) COMPRESSED_BPP[f] = 16 / (bw * bh);
