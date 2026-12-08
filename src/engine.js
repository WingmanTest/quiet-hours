// Renderer / scene / camera / world bootstrap + locked-30 frame pacing.
import * as THREE from 'three';
import { QH_TIERS, LOOP_LIGHTING_PRESETS, resolveTier, DEFAULT_TIER } from '../data/presets.js';
import { LevelGrid, NavGrid } from './grid.js';
import { Assets } from './assets.js';
import { World, GLB_LIST } from './world.js';
import { Lighting } from './lighting.js';
import { Post } from './post.js';
import { BURN, FLOOR, patchBurn, patchFloor, setBurnFromPreset, makeVctTextures, applyVctMaps, makeBaseboardMaterial, makeBaseAoMaterial } from './materials.js';
import { Q, PLAYER, ATN } from './config.js';
import { patchDetile, DETILE } from './detile.js';
import { applyKtx2Shell } from './ktx2tex.js';
import { patchWorldGrime, WGRIME, setWorldGrimeLoop } from './worldgrime.js';
import { LUT } from './lut.js';

export class Engine {
  constructor(stage) {
    this.tierName = resolveTier(Q.get('tier') || DEFAULT_TIER); this.T = QH_TIERS[this.tierName]; this.cine = this.tierName === 'cinematic30';
    const cssW = window.innerWidth, cssH = window.innerHeight; this.pr = Math.min(window.devicePixelRatio || 1, this.T.dprCap);
    const r = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', alpha: false, stencil: false, preserveDrawingBuffer: Q.get('qa') === '1' });
    r.setPixelRatio(this.pr); r.setSize(cssW, cssH); r.toneMapping = THREE.NoToneMapping; r.outputColorSpace = THREE.SRGBColorSpace;
    r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap; r.info.autoReset = false;
    stage.appendChild(r.domElement); this.renderer = r; this.canvas = r.domElement;
    this.bw = Math.round(cssW * this.pr); this.bh = Math.round(cssH * this.pr);
    this.scene = new THREE.Scene(); this.camera = new THREE.PerspectiveCamera(PLAYER.vfov, cssW / cssH, PLAYER.near, PLAYER.far); this.scene.add(this.camera);
    this.camera.rotation.order = 'YXZ';
    this.post = new Post(r, this.T, this.bw, this.bh);
    this.assets = new Assets(r);
    this.planar = this.cine && this.T.floorReflection.mode === 'planar' && Q.get('refl') !== '0';
    window.addEventListener('resize', () => this.resize());
  }
  resize() {
    const w = window.innerWidth, h = window.innerHeight; this.renderer.setSize(w, h); this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
    this.bw = Math.round(w * this.pr); this.bh = Math.round(h * this.pr); this.post.rt.setSize(this.bw, this.bh);
    this.post.comp.uniforms.uRes.value.set(this.bw, this.bh);
    if (this.fRT) this.fRT.setSize(Math.round(this.bw * this.T.floorReflection.res), Math.round(this.bh * this.T.floorReflection.res));
  }
  async load(onProgress) {
    this.layout = await fetch('./data/layout.json').then((r) => r.json());
    this.grid = new LevelGrid(this.layout);
    await this.assets.loadAll([...GLB_LIST, 'attendant_01_clipboard', 'attendant_02_wrench', 'attendant_03_keys', 'figure_tessa', 'deck_ns', 'decals_qh_01', 'decals_qh_02'], onProgress);
    const tl = new THREE.TextureLoader();
    const burnTex = await tl.loadAsync('./assets/tex/qh_arch_trim_burn_01_albedo.png'); burnTex.wrapS = burnTex.wrapT = THREE.RepeatWrapping; burnTex.colorSpace = THREE.SRGBColorSpace; BURN.tBurn.value = burnTex;
    const A = this.assets; const pick = (n, fb) => A.mat(n) || A.mat(fb) || new THREE.MeshStandardMaterial({ color: 0x6c6862, roughness: 0.8 });
    const aniso = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
    const vct = makeVctTextures(aniso);
    const fresh = (n, fb) => { const m = pick(n, fb).clone(); m.userData.burnPatched = m.userData.floorPatched = false; m.userData.safeRough = false; return m; };
    const archMats = { wainscot: pick('qh_wall_tile_wainscot', 'qh_wall_paint'), paint: pick('qh_wall_paint'),
      floor: applyVctMaps(fresh('qh_vct_floor'), vct), quarry: applyVctMaps(fresh('qh_quarry_tile', 'qh_vct_floor'), vct),
      ceil: pick('qh_ceiling_tile'), plaster: pick('qh_ceiling_plaster', 'qh_ceiling_tile'), booth: pick('qh_booth_perforated', 'qh_wall_paint'), foam: pick('qh_foam_eggcrate_sooted', 'qh_foam_eggcrate'),
      baseboard: makeBaseboardMaterial(), baseAO: makeBaseAoMaterial() };
    for (const [k, m] of Object.entries(archMats)) { if (k === 'baseboard' || k === 'baseAO') continue; patchBurn(m, k === 'floor' || k === 'quarry' ? 2 : (k === 'ceil' || k === 'plaster') ? 1 : 0); }
    for (const k of ['floor', 'quarry']) patchFloor(archMats[k], this.planar, this.T.floorReflection.puddleRoughMul);
    for (const m of Object.values(archMats)) for (const t of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap']) if (m[t]) { m[t].wrapS = m[t].wrapT = THREE.RepeatWrapping; if ((m === archMats.floor || m === archMats.quarry) && m[t].anisotropy < aniso) m[t].anisotropy = aniso; }
    await applyKtx2Shell(this.renderer, archMats, aniso, Q); // M4: KTX2 shell maps (per-material fallback to the GLB textures)
    // de-tiling (detile.js): per-tile flips/offsets on ceiling tiles, horizontal warp + strip mirrors on wall paint; ?detile=0 disables
    if (Q.get('detile') === '0') DETILE.uDetileAmt.value = 0;
    patchDetile(archMats.ceil, 'ceil'); patchDetile(archMats.paint, 'wall'); patchDetile(archMats.wainscot, 'wall');
    // overhaul step 1: world-space grime (chained after detile); ?grime=0 disables, ?lut=0 disables the LUT grade
    if (Q.get('grime') === '0') WGRIME.uWGrime.value = 0; if (Q.get('ao') === '0') WGRIME.uWAO.value = 0; if (Q.get('lut') === '0') { LUT.amt = 0; this.post.comp.uniforms.uLutAmt.value = 0; }
    patchWorldGrime(archMats.ceil, 'ceil'); patchWorldGrime(archMats.paint, 'wall'); patchWorldGrime(archMats.wainscot, 'wall'); patchWorldGrime(archMats.floor, 'floor'); patchWorldGrime(archMats.quarry, 'floor');
    this.archMats = archMats;
    this.world = new World({ scene: this.scene, grid: this.grid, assets: A, layout: this.layout, archMats }); this.world.build();
    this.nav = new NavGrid(this.grid, ATN.forbidden);
    this.navL4 = new NavGrid(this.grid, [...ATN.forbidden, ...ATN.forbiddenByLoop[4]]);
    // escalation v2: per-loop nav grids for the loops nurses now walk (5: NS closed to them, 6: NS + AUD)
    this.navBy = {}; for (const n of [5, 6]) this.navBy[n] = new NavGrid(this.grid, [...ATN.forbidden, ...ATN.forbiddenByLoop[n]]);
    this.lighting = new Lighting({ scene: this.scene, camera: this.camera, world: this.world, tier: this.T, tierName: this.tierName, pr: this.pr, bh: this.bh });
    if (this.planar) this._floorMirror();
  }
  _floorMirror() {
    const FR = this.T.floorReflection; this.fRT = new THREE.WebGLRenderTarget(Math.round(this.bw * FR.res), Math.round(this.bh * FR.res), { type: (this.post && this.post.ios) ? THREE.UnsignedByteType : THREE.HalfFloatType, samples: 0, depthBuffer: true });
    this.fRT.texture.minFilter = this.fRT.texture.magFilter = THREE.LinearFilter; if (this.post && this.post.ios) this.fRT.texture.colorSpace = THREE.SRGBColorSpace; this.fCam = new THREE.PerspectiveCamera();
    FLOOR.tFloorRef.value = this.fRT.texture; FLOOR.uFRI.value = FR.strength; FLOOR.uFRTexel.value.set(1 / this.fRT.width, 1 / this.fRT.height);
    this._fm = { cp: new THREE.Vector3(), d: new THREE.Vector3(), up: new THREE.Vector3(), q: new THREE.Quaternion(), bias: new THREE.Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1) };
  }
  applyPreset(PS, loop) {
    this.PS = PS; this.lighting.apply(PS); this.post.setPreset(PS, !!PS.glass); this.post.setLoop(loop); setBurnFromPreset(PS, loop); setWorldGrimeLoop(PS, loop);
    FLOOR.uFRI.value = this.planar ? this.T.floorReflection.strength * (PS.floor.wet ?? 1) : 0;
    for (const k of ['floor', 'quarry']) this.archMats[k].envMapIntensity = PS.floor.envIntensity;
  }
  renderFrame(t, hideForMirror = []) {
    const r = this.renderer; r.info.reset();
    if (this.planar && this.camera.position.y > 0.2) {
      const v = this._fm, cam = this.camera, fCam = this.fCam; cam.updateMatrixWorld();
      v.cp.setFromMatrixPosition(cam.matrixWorld); cam.getWorldQuaternion(v.q); v.d.set(0, 0, -1).applyQuaternion(v.q); v.up.set(0, 1, 0).applyQuaternion(v.q);
      fCam.position.set(v.cp.x, -v.cp.y, v.cp.z); fCam.up.set(v.up.x, -v.up.y, v.up.z); fCam.lookAt(v.cp.x + v.d.x, -(v.cp.y + v.d.y), v.cp.z + v.d.z);
      fCam.far = 30; fCam.projectionMatrix.copy(cam.projectionMatrix); fCam.projectionMatrixInverse.copy(cam.projectionMatrixInverse); fCam.updateMatrixWorld();
      FLOOR.uFRM.value.copy(v.bias).multiply(fCam.projectionMatrix).multiply(fCam.matrixWorldInverse);
      const hide = [this.lighting.ash, ...this.lighting.haze, ...this.world.floorMeshes, ...hideForMirror]; const was = hide.map((o) => o.visible); hide.forEach((o) => { o.visible = false; });
      const fri = FLOOR.uFRI.value; FLOOR.uFRI.value = 0; r.setRenderTarget(this.fRT); r.render(this.scene, fCam); FLOOR.uFRI.value = fri; hide.forEach((o, i) => { o.visible = was[i]; });
    }
    this.post.render(this.scene, this.camera, t);
  }
}
