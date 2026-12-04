// Decal dressing (Sculptor atlases decals_qh_01/02): per-loop sets merged into one mesh per atlas per loop-set,
// plus Tessa's live boot prints (ring buffer, C2) and bare prints left on figure consume.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
const FACE = { S: 0, E: Math.PI / 2, N: Math.PI, W: -Math.PI / 2 };
const ALL = [1, 2, 3, 4, 5, 6, 7, 8];
const R = (a, b) => { const o = []; for (let i = a; i <= b; i++) o.push(i); return o; };
// [decal, x, y, z, face|rotY, loops, scale]
function placements() {
  const P = [];
  const add = (d, x, y, z, f, loops = ALL, s = 1) => P.push([d, x, y, z, f, loops, s]);
  add('cal_mark_floor', 2.55, 0, -12.5, 'W'); add('reveal_mark_floor', -1.65, 0, -20.1, 'E');
  add('ceiling_stain_bay', 2.7, 2.6, -2.4, 0); add('height_marks_la', 1.5, 1.1, -3.885, 'S', ALL, 0.55);
  add('ash_smear_hand', 1.398, 1.08, -4.98, 'W', ALL); add('palm_print_glass', -2.085, 1.32, -19.9, 'E', ALL); add('palm_print_glass', -1.395, 1.25, -8.0, 'E', R(4, 8));
  add('water_stain_wall', -1.398, 0.2, -13.2, 'E'); add('water_stain_wall', 1.398, 0.4, -24.6, 'W'); add('grime_streak', -1.398, 0.0, -3.0, 'E'); add('grime_streak', 1.398, 0, -19.6, 'W');
  add('rust_streak', 1.398, 1.6, -16.6, 'W'); add('paint_peel_wall', -1.398, 1.6, -27.6, 'E'); add('paint_peel_wall', 1.398, 1.7, -7.4, 'W');
  add('scuff_floor', 0.4, 0, -7.0, 0.3); add('scuff_floor', -0.5, 0, -16.5, -0.2); add('scuff_floor', 0.2, 0, -28.0, 0.1); add('lino_peel', 0.9, 0, -20.4, 0.7); add('lino_peel', -0.9, 0, -31.2, 0.2);
  add('dust_wet_overlay', 0, 0, -12.0, 0, ALL, 1.2); add('dust_wet_overlay', 0, 0, -26.0, 1.2, ALL, 1.2); add('dust_wet_overlay', 0.2, 0, -19.0, 0.5, R(4, 8), 1.3);
  add('puddle_reflective_b', 0.45, 0, -16.2, 0.1); add('puddle_reflective_a', -0.35, 0, -24.8, 0.4); add('puddle_reflective_c', 0.6, 0, -9.0, 0, R(4, 8)); add('puddle_reflective_a', -0.4, 0, -30.6, 1.2, R(4, 8));
  add('drip_trail', 1.15, 0, -16.6, 0, R(4, 8));
  // escalation v2 E3-7: the four paper QUIET HOURS signs are now per-position plaques in world.js (_roomPlaques), so no decal here
  // burn (blueprint burn stages L4 -> L7), centred on the R9/TR9 epicentre
  add('ash_spill_under_door', -1.15, 0, -18.55, 'E', R(4, 8)); add('soot_plume', -1.398, 0.2, -18.55, 'E', R(5, 8), 0.9); add('decal_soot_jamb_top_0', -1.398, 2.0, -18.55, 'E', R(4, 8));
  add('decal_soot_halo_troffer_0', 0, 2.79, -23.0, 0, R(4, 8)); add('decal_soot_halo_troffer_1', 0, 2.79, -14.5, 0, R(6, 8)); add('decal_soot_vent_stain_0', -0.65, 2.795, -19.0, 0, R(4, 8)); add('decal_soot_vent_stain_1', 0.65, 2.795, -27.2, 0, R(5, 8));
  add('decal_ash_dust_floor', -0.6, 0, -21.4, 0, R(4, 8)); add('decal_ash_drift_0', -1.15, 0, -22.6, 0, R(4, 8)); add('decal_ash_drift_1', 1.15, 0, -20.4, Math.PI, R(5, 8)); add('decal_ash_drift_2', -1.1, 0, -16.8, 0, R(6, 8));
  add('decal_char_streak_radial_0', -0.7, 0, -20.6, 0.4, R(5, 8)); add('decal_char_streak_radial_1', -3.2, 0, -21.0, 1.3, R(4, 8)); add('decal_char_streak_radial_2', -4.5, 0, -23.0, 2.2, R(4, 8)); add('decal_char_streak_radial_3', -0.4, 0, -23.4, -0.8, R(6, 8));
  add('decal_blister_paint_0', -1.398, 1.2, -21.6, 'E', R(5, 8)); add('decal_blister_paint_1', 1.398, 1.3, -22.6, 'W', R(6, 8)); add('decal_blister_paint_2', -1.398, 1.4, -16.4, 'E', R(7, 8));
  add('decal_scorch_trim_band_0', -1.398, 0.9, -20.0, 'E', R(6, 8)); add('decal_scorch_trim_band_1', 1.398, 0.9, -21.0, 'W', R(7, 8)); add('decal_glass_crack_heat_0', -2.088, 1.2, -20.4, 'E', R(7, 8));
  // C2 bare ash prints: L1 at figure spots 1,2,5,6 (before Tessa gets there); L2 trail LA -> exit; L4 cross AB threshold; L5 into NS to the key board; L6 under boot treads; L7 child + adult at the glass
  const trail = (d0, x0, z0, x1, z1, loops, stride = 0.64, kind = 'fig') => {
    const L = Math.hypot(x1 - x0, z1 - z0), n = Math.floor(L / stride * 2), ux = (x1 - x0) / L, uz = (z1 - z0) / L, yaw = Math.atan2(-ux, -uz);
    for (let i = 0; i < n; i++) { const t = (i * stride / 2) / L, side = i % 2 ? 1 : -1; const px = x0 + (x1 - x0) * t - uz * side * 0.09, pz = z0 + (z1 - z0) * t + ux * side * 0.09; add(kind === 'fig' ? (side < 0 ? 'fp_fig_bare_L' : 'fp_fig_bare_R') : d0, px, 0, pz, yaw, loops); }
  };
  trail(null, 0.3, -21.6, 0.3, -20.4, [1, 6]); trail(null, 1.6, -4.0, 1.2, -4.9, [1, 6]); trail(null, 0.0, 0.8, 0.0, 1.6, [1, 6]); trail(null, 1.0, -15.0, 1.15, -16.0, [1, 6]);
  trail(null, 1.55, -4.4, 0.6, -6.5, [2]); trail(null, 0.6, -6.5, 0.0, -33.5, [2]);
  for (const [z, r] of [[-9.0, 0.3], [-14.5, 1.1], [-20.5, 2.0], [-27.5, 0.7], [-32.0, 1.6]]) add('dust_wet_overlay', 0.45 - (z + 6.5) * -0.02, 0, z, r, [2], 0.55); // E2-2: after the first six the prints read wet
  trail(null, 0.9, -12.6, 1.9, -12.6, [4]);
  // escalation v2 E3-9: in loop 3 the bare prints run into the LA and stop at the shelf with the gown
  trail(null, 0.3, -1.4, 1.2, -4.1, [3]); trail(null, 1.2, -4.1, 2.35, -4.55, [3]);
  trail(null, -1.0, -8.6, -4.8, -8.6, [5]);
  for (let i = 0; i < 4; i++) add('fp_child_bare_ash', -1.5 - 0.05 * (i % 2), 0, -19.6 - i * 0.25, -Math.PI / 2, [7, 8]);
  for (let i = 0; i < 4; i++) add('fp_adult_bare_ash', -1.62 - 0.06 * (i % 2), 0, -20.4 + i * 0.3, -Math.PI / 2, [7, 8]);
  // epilogue: bare trail stops at the service door
  trail(null, 0.2, -6.0, 0.0, 1.9, [8]);
  return P;
}
export class Decals {
  constructor(world, assets) {
    this.world = world; this.assets = assets; this.root = new THREE.Group(); this.root.name = 'decals'; world.root.add(this.root);
    const src = {}; for (const set of ['decals_qh_01', 'decals_qh_02']) { const g = assets.gltf.get(set); if (!g) continue; g.scene.updateMatrixWorld(true); g.scene.traverse((m) => { if (m.isMesh) src[m.name] = m; }); }
    this.src = src; const mats = new Map();
    const matFor = (m) => { if (!mats.has(m.material)) { const mm = m.material.clone(); mm.transparent = true; mm.depthWrite = false; mm.polygonOffset = true; mm.polygonOffsetFactor = -2; mm.polygonOffsetUnits = -4; mm.envMapIntensity = 0.3; mats.set(m.material, mm); } return mats.get(m.material); };
    this.matFor = matFor;
    const groups = new Map(); const tmp = new THREE.Object3D();
    for (const [d, x, y, z, f, loops, s] of placements()) {
      const m = src[d]; if (!m) continue;
      tmp.position.set(x, y + (y === 0 ? world.grid.floorAt(x, z) + 0.001 * (groups.size % 5) : 0), z); tmp.rotation.set(0, typeof f === 'number' ? f : FACE[f], 0); tmp.scale.setScalar(s); tmp.updateMatrix();
      const g = m.geometry.clone(); g.applyMatrix4(tmp.matrix); const key = m.material.uuid + '|' + loops.join('.');
      if (!groups.has(key)) groups.set(key, { mat: matFor(m), loops, geos: [] }); groups.get(key).geos.push(g);
    }
    for (const G of groups.values()) {
      const keep = Object.keys(G.geos[0].attributes); for (const g of G.geos) for (const a of Object.keys(g.attributes)) if (!keep.includes(a)) g.deleteAttribute(a);
      const mg = mergeGeometries(G.geos, false); if (!mg) continue; const mesh = new THREE.Mesh(mg, G.mat); mesh.renderOrder = 2; mesh.receiveShadow = true; mesh.name = 'decals'; this.root.add(mesh);
      world.byLoop.push({ obj: mesh, loops: G.loops });
    }
    // live boot prints (ring buffer) and figure bare prints
    this.boot = this._ring('fp_tessa_boot_L', 'fp_tessa_boot_R', 48); this.bare = this._ring('fp_fig_bare_L', 'fp_fig_bare_R', 24); this.side = 0;
  }
  _ring(l, r, n) {
    const out = []; for (const id of [l, r]) { const m = this.src[id]; if (!m) { out.push(null); continue; } const im = new THREE.InstancedMesh(m.geometry, this.matFor(m), n); im.count = 0; im.frustumCulled = false; im.renderOrder = 2; im.receiveShadow = true; this.root.add(im); out.push({ im, i: 0, n }); }
    return out;
  }
  _put(ring, side, x, z, yaw) {
    const R = ring[side]; if (!R) return; const m = new THREE.Matrix4().compose(new THREE.Vector3(x, this.world.grid.floorAt(x, z) + 0.003, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw), new THREE.Vector3(1, 1, 1));
    R.im.setMatrixAt(R.i % R.n, m); R.i++; R.im.count = Math.min(R.n, R.i); R.im.instanceMatrix.needsUpdate = true;
  }
  step(x, z, yaw, room) { // boots only on the dusty floors (spine, side rooms), never in the seam cells
    if (room === 'VEST' || room === 'CELLA' || room === 'LAND' || room === 'SHAFT' || room === 'AUDC') return;
    this.side ^= 1; const s = this.side ? 1 : -1; this._put(this.boot, this.side, x + Math.cos(yaw) * 0.09 * s, z - Math.sin(yaw) * 0.09 * s, yaw);
  }
  barePair(x, z, yaw) { this._put(this.bare, 0, x - Math.cos(yaw) * 0.09, z + Math.sin(yaw) * 0.09, yaw); this._put(this.bare, 1, x + Math.cos(yaw) * 0.09 + Math.sin(yaw) * -0.3, z - Math.sin(yaw) * 0.09 - Math.cos(yaw) * 0.3, yaw); }
  clearLive() { for (const ring of [this.boot, this.bare]) for (const R of ring) if (R) { R.i = 0; R.im.count = 0; } }
}
