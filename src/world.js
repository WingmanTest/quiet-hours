// The wing: generated shell + Sculptor's GLBs placed from layout.json / blueprint §3 side-room interiors, doors with
// real hinges (layout hinge/closed_dir/swing_dir), the seam-cell prefab instanced twice, burn hero swaps + burn decal
// stages per loop, and the per-loop world mutation (blueprint §9 loop matrix).
import * as THREE from 'three';
import { buildArch } from './archbuild.js';
import { LOOPS, CRACK } from './config.js';
import { patchBurn } from './materials.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const FRAME_SQUEEZE_X = 0.994, FRAME_SQUEEZE_Y = 0.998;
// inner half-width of the jamb faces, and depth of the stop's back face behind the frame origin (from the GLBs' cross-sections)
const FRAME_INFO = { arch_door_frame_1p0: { half: 0.5, back: 0.11 }, arch_door_frame_0p9: { half: 0.45, back: 0.11 }, arch_door_frame_ext_1p0: { half: 0.5, back: 0.165 },
  hero_door_frame_scorched: { half: 0.5, back: 0.11 }, hero_d9_frame_charred: { half: 0.45, back: 0.11 }, arch_exit_wall_fd: { half: 0.55, back: 0.068 } };
// leaf panel width (local +X) and half thickness per GLB
const LEAF = { door_leaf_1p0_wired: { w: 0.96, t: 0.031 }, door_leaf_1p0_frosted: { w: 0.96, t: 0.031 }, door_leaf_1p0_peeling: { w: 0.96, t: 0.023 }, door_leaf_1p0_gasketed: { w: 0.96, t: 0.023 },
  door_leaf_1p0_blank: { w: 0.96, t: 0.023 }, door_leaf_ext_pushbar: { w: 0.96, t: 0.027 }, door_leaf_r9: { w: 0.88, t: 0.038 }, door_leaf_fd: { w: 1.06, t: 0.036 }, door_leaf_burnt: { w: 0.88, t: 0.023 } };
const D2R = Math.PI / 180;
const FACE = { S: 0, E: Math.PI / 2, N: Math.PI, W: -Math.PI / 2 };
export const SEAM = new THREE.Vector3(-6.3, 0.34, 42.3); // CELLA -> VEST
const leafYaw = (dx, dz) => Math.atan2(-dz, dx);

export const GLB_LIST = [
  'arch_exit_wall_fd', 'door_leaf_fd', 'maglock_exit', 'sign_exit_1988', 'arch_door_frame_1p0', 'arch_door_frame_0p9', 'arch_door_frame_ext_1p0',
  'hero_door_frame_scorched', 'hero_d9_frame_charred', 'door_leaf_1p0_wired', 'door_leaf_1p0_frosted', 'door_leaf_1p0_gasketed', 'door_leaf_1p0_peeling',
  'door_leaf_1p0_blank', 'door_leaf_ext_pushbar', 'door_leaf_r9', 'hero_d9_leaf_charred', 'door_leaf_burnt', 'door_leaf_booth_heavy', 'door_closer_arm',
  'troffer_2x4', 'hero_troffer_melted', 'lamp_caged', 'window_w9_viewing', 'hero_w9_cracked_glass', 'grille_accordion_r9', 'padlock_hasp_r9', 'door_slidebolt_r9',
  'locker_door_recessed', 'arch_mesh_guard_1m', 'arch_stair_flight_down', 'arch_bumper_rail_2m', 'pipe_run_2m', 'vent_grille_ceiling', 'hero_vent_warped',
  'hero_ceiling_tile_burned', 'arch_riser_chase', 'radiator_cast', 'plaque_room', 'head_count_board', 'gurney_1988', 'cot_sleepstudy_chk', 'iv_stand',
  'eeg_headbox_leads', 'eeg_monitor_wall', 'privacy_curtain_track', 'shelving_steel_tall_linen', 'gown_prop_folded', 'desk_steel_1988', 'chair_swivel',
  'recorder_dat_surveyor', 'deck_speaker_ns', 'paper_document_stack', 'window_pass_slider', 'key_board_nurses', 'fire_panel_muted', 'cabinet_keyed_ns',
  'reel_rack_ns', 'hook_wall', 'wall_clock', 'reel_deck_studer', 'audiometer_console', 'binaural_playback_rig', 'stool_booth_r9', 'stool_booth_r9_charred',
  'calibration_kit_case', 'cart_medical', 'audiometry_headphones', 'reel_tape_hero', 'reel_tape_hero_melted', 'burnt_debris_pile', 'foam_baffle_loose', 'box_archive_crushed',
  'plaque_exit_pictogram', 'fountain_recessed', 'payphone_1988', 'electrical_panel_wall', 'janitor_set', 'sign_wet_floor', 'chart_rack_wall', 'trash_bin_steel', 'microcassette',
  'dictaphone_microcassette', 'polaroid_subj04', 'key_ring_obs', 'arch_acoustic_foam_panel_sooted',
];
const DOOR_GLB = { S0: 'door_leaf_ext_pushbar', SD: 'door_leaf_ext_pushbar', V1: 'door_leaf_1p0_wired', V1A: 'door_leaf_1p0_wired', LIN: 'door_leaf_1p0_peeling', NS: 'door_leaf_1p0_frosted',
  AUD: 'door_leaf_1p0_gasketed', BTH: 'door_leaf_booth_heavy', UT: 'door_leaf_1p0_blank', FD: 'door_leaf_fd', D9: 'door_leaf_r9', TR9: 'door_leaf_burnt' };

export class World {
  constructor({ scene, grid, assets, layout, archMats }) {
    Object.assign(this, { scene, grid, assets, L: layout, archMats });
    this.root = new THREE.Group(); this.root.name = 'world'; scene.add(this.root);
    this.doors = {}; this.fixtures = []; this.anchors = {}; this.byLoop = []; this.decalGroups = {}; this.gurneys = {}; this.loop = 1;
  }
  build() {
    const arch = buildArch(this.grid, this.archMats); this.root.add(arch); this.arch = arch;
    this._seamCell(new THREE.Vector3(0, 0, 0), 'VEST'); this._seamCell(new THREE.Vector3(6.3, -0.34, -42.3), 'CELLA');
    this._doors(); this._fixtures(); this._spine(); this._rooms(); this._roomPlaques(); this._r9(); this._east(); this._gurneys();
    for (const d of Object.values(this.doors)) d.piv.traverse((m) => { m.userData.dynamic = true; });
    this.root.updateMatrixWorld(true);
    this.batchStatic();
    this.root.traverse((o) => { if (o.isMesh && !o.userData.dynamic && !o.isSkinnedMesh) { o.matrixAutoUpdate = false; } });
    const fm = [this.archMats.floor, this.archMats.quarry]; this.floorMeshes = []; this.root.traverse((o) => { if (o.isMesh && fm.includes(o.material)) this.floorMeshes.push(o); });
  }
  // Static batching: merge every non-dynamic, single-material mesh into world-space batches keyed by
  // material + 8 m z-chunk + shadow flags + loop-visibility set. Cuts ~1000 draw calls to a few hundred.
  batchStatic() {
    const loopOf = new Map(); for (const { obj, loops } of this.byLoop) if (obj) loopOf.set(obj, loops);
    const groups = new Map(); const victims = [];
    this.root.traverse((m) => {
      if (!m.isMesh || m.isInstancedMesh || m.isSkinnedMesh || m.userData.dynamic || Array.isArray(m.material) || m.userData.archMat || !m.visible) return;
      let a = m, loops = null; while (a && a !== this.root) { if (loopOf.has(a)) { loops = loopOf.get(a); break; } if (a.userData.dynamic) return; a = a.parent; }
      const g = m.geometry; if (g.morphAttributes && Object.keys(g.morphAttributes).length) return;
      const attrs = Object.keys(g.attributes).sort().join(','); const b = new THREE.Box3().setFromObject(m); const cz = Math.floor(((b.min.z + b.max.z) / 2) / 8);
      const key = [m.material.uuid, cz, m.castShadow ? 1 : 0, m.receiveShadow ? 1 : 0, loops ? loops.join('.') : '*', attrs, g.index ? 1 : 0].join('|');
      if (!groups.has(key)) groups.set(key, { mat: m.material, loops, cast: m.castShadow, recv: m.receiveShadow, list: [] }); groups.get(key).list.push(m);
    });
    let merged = 0, removed = 0;
    for (const G of groups.values()) {
      if (G.list.length < 2) continue;
      const geos = G.list.map((m) => { const gg = m.geometry.clone(); gg.applyMatrix4(m.matrixWorld); return gg; });
      let mg = null; try { mg = mergeGeometries(geos, false); } catch (e) { mg = null; } if (!mg) continue;
      mg.computeBoundingBox(); mg.computeBoundingSphere();
      const mesh = new THREE.Mesh(mg, G.mat); mesh.castShadow = G.cast; mesh.receiveShadow = G.recv; mesh.name = 'batch'; mesh.matrixAutoUpdate = false; mesh.updateMatrixWorld(true); this.root.add(mesh);
      if (G.loops) this.byLoop.push({ obj: mesh, loops: G.loops });
      for (const m of G.list) victims.push(m); merged++;
    }
    for (const m of victims) { m.parent.remove(m); removed++; }
    this.batchInfo = { batches: merged, removed };
  }
  // ---------------------------------------------------------------- helpers
  put(id, x, y, z, face = 'S', opt = {}) {
    const o = this.assets.inst(id, opt); o.position.set(x, y, z); o.rotation.y = typeof face === 'number' ? face : FACE[face];
    if (opt.rx) o.rotation.x = opt.rx; if (opt.s) o.scale.setScalar(opt.s);
    (opt.parent || this.root).add(o); o.updateMatrixWorld(true);
    if (opt.cast) o.traverse((m) => { if (m.isMesh) m.castShadow = true; });
    if (opt.collide) this.solidBox(o, opt.collide === 'occlude');
    if (opt.loops) this.byLoop.push({ obj: o, loops: opt.loops });
    if (opt.name) { this.anchors[opt.name] = o; o.traverse((m) => { m.userData.dynamic = true; }); }
    return o;
  }
  // Sculptor wall GLBs store v = 1 - y/2.8. Generated spine walls use v = y/2.8 on the same
  // qh_wall_paint sheet, so an authored end wall reads as an upside-down dado. Flip V to match.
  _matchWallV(o) {
    o.traverse((m) => {
      if (!m.isMesh || !m.geometry || !m.geometry.attributes.uv) return;
      const n = m.material && m.material.name;
      if (n !== 'qh_wall_paint' && n !== 'qh_wall_tile_wainscot') return;
      if (m.geometry.userData.wallVMatched) return;
      const g = m.geometry.clone();
      const uv = g.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - uv.getY(i));
      uv.needsUpdate = true; g.userData.wallVMatched = true; m.geometry = g;
    });
  }
  solidBox(o, occlude = false, pad = 0) {
    const b = new THREE.Box3().setFromObject(o); const [x0, z0, x1, z1] = [b.min.x - pad, b.min.z - pad, b.max.x + pad, b.max.z + pad];
    const segs = [[x0, z0, x1, z0], [x1, z0, x1, z1], [x1, z1, x0, z1], [x0, z1, x0, z0]].map(([ax, az, bx, bz]) => this.grid.addSeg({ ax, az, bx, bz, h0: b.min.y, h1: b.max.y, occlude, thick: 0.02, id: o.userData.assetId }));
    o.userData.segs = segs; return segs;
  }
  instanced(id, mats) { // one InstancedMesh per sub-mesh of a GLB
    const g = this.assets.gltf.get(id); if (!g) return; g.scene.updateMatrixWorld(true);
    g.scene.traverse((m) => { if (!m.isMesh) return; const im = new THREE.InstancedMesh(m.geometry, m.material, mats.length);
      mats.forEach((M, k) => im.setMatrixAt(k, new THREE.Matrix4().multiplyMatrices(M, m.matrixWorld))); im.receiveShadow = true; im.computeBoundingSphere(); this.root.add(im); });
  }
  M(x, y, z, ry = 0) { return new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), ry), new THREE.Vector3(1, 1, 1)); }
  // ---------------------------------------------------------------- seam cell prefab (VEST and Seam Cell A are the same object set)
  _seamCell(o, name) {
    const g = new THREE.Group(); g.name = 'seam_' + name; g.position.copy(o); this.root.add(g);
    (this.seamFrames || (this.seamFrames = [])).push(this._seatFrame(this.put('arch_door_frame_ext_1p0', 0, 0, 2.6, 'N', { parent: g })), this._seatFrame(this.put('arch_door_frame_ext_1p0', 0, 0, 0.2, 'S', { parent: g })));
    const lamp = this.put('lamp_caged', 0, 2.6, 1.4, 'S', { parent: g, rx: Math.PI / 2 });
    this.put('sign_exit_1988', 0, 2.22, 2.57, 'N', { parent: g });
    // Aged ISO-style emergency-exit (stairs down) wall plaque beside the S0/SD seam door, on the vestibule-side end wall
    // right of the door when facing it. Back face on the wall plane z=2.60 (5 mm thick); eye height; non-emissive.
    this.put('plaque_exit_pictogram', -0.80, 1.55, 2.60, 'N', { parent: g });
    this.put('radiator_cast', 1.24, 0, 1.5, 'W', { parent: g });
    this.fixtures.push({ id: name === 'VEST' ? 'CGB' : 'CGA', kind: 'cage', pos: new THREE.Vector3(0, 2.45, 1.4).add(o), obj: lamp, room: name });
  }
  // ---------------------------------------------------------------- doors
  _doors() {
    this.anchors.fdwall = this.put('arch_exit_wall_fd', 0, 0, -34.0, 'S'); // before the leaves so FD can be fitted to its jamb/stop
    this._matchWallV(this.anchors.fdwall);
    const frames = { LIN: ['arch_door_frame_1p0', 1.4, -4.4, 'W'], NS: ['arch_door_frame_1p0', -1.4, -8.6, 'E'], AUD: ['arch_door_frame_1p0', 1.4, -12.6, 'W'],
      UT: ['arch_door_frame_1p0', 1.4, -21.5, 'W'], D9: ['arch_door_frame_0p9', -1.4, -18.55, 'E'], TR9: ['arch_door_frame_0p9', -4.3, -21.4, 'S'] };
    for (const [id, [glb, x, z, f]] of Object.entries(frames)) { const fr = this.put(glb, x, 0, z, f); this.anchors['frame_' + id] = fr; this._seatFrame(fr); }
    this.anchors.frame_D9_scorched = this.put('hero_door_frame_scorched', -1.4, 0, -18.55, 'E', { loops: [5, 6] }); this._seatFrame(this.anchors.frame_D9_scorched);
    this.anchors.frame_D9_charred = this.put('hero_d9_frame_charred', -1.4, 0, -18.55, 'E', { loops: [7, 8] }); this._seatFrame(this.anchors.frame_D9_charred);
    this.byLoop.push({ obj: this.anchors.frame_D9, loops: [1, 2, 3, 4] });
    for (const d of this.L.doors) {
      const y = this.grid.floorAt((d.cut[0] + d.cut[2]) / 2, (d.cut[1] + d.cut[3]) / 2);
      const piv = new THREE.Group(); piv.position.set(d.hinge[0], y, d.hinge[1]); this.root.add(piv);
      const glb = DOOR_GLB[d.id]; const leaf = this.assets.inst(glb, { cast: true }); piv.add(leaf); leaf.traverse((m) => { if (m.isMesh) m.userData.dynamic = true; });
      const door = { id: d.id, def: d, piv, leaf, y, angle: 0, target: 0, speed: 110, width: d.width, kind: d.kind, unlock: d.unlock, latched: false, locked: false, hold: 0 };
      this._fitDoor(door);
      door.seg = this.grid.addSeg({ ax: 0, az: 0, bx: 0, bz: 0, h0: y, h1: y + 2.1, occlude: true, thick: 0.04, id: 'door_' + d.id, door: d.id });
      if (d.id === 'S0' || d.id === 'V1' || d.id === 'SD' || d.id === 'V1A') { // closer arm + seam back-card behind the pane
        this.put('door_closer_arm', 0.05, 2.15, 0, 'S', { parent: piv });
        const bc = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.62), new THREE.MeshBasicMaterial({ color: new THREE.Color('#121218') }));
        bc.position.set(0.5, 1.55, -0.1); bc.rotation.y = Math.PI; piv.add(bc);
      }
      if (d.id === 'D9') { this.anchors.d9_leaf_charred = this.assets.inst('hero_d9_leaf_charred', { cast: true }); this.anchors.d9_leaf_charred.scale.x = leaf.scale.x; piv.add(this.anchors.d9_leaf_charred); this.anchors.d9_leaf_charred.visible = false; }
      this.doors[d.id] = door; this.setDoor(d.id, 0, true);
      if (d.id === 'TR9') { // level Rev 2.1: TR9 is SEALED in every loop (no leaf, no handle, collision blocked). The doorway reads black: unlit void card 0.03 m behind the frame.
        leaf.visible = false;
        const vc = new THREE.Mesh(new THREE.PlaneGeometry(1.0, 2.15), new THREE.MeshBasicMaterial({ color: 0x000000, fog: false })); vc.position.set(-4.3, y + 1.075, -21.78); this.root.add(vc); this.anchors.tr9_void = vc;
      }
    }
    // D9 exterior slide-bolt: corridor face of the leaf, bridging the latch edge and the south jamb.
    this._mountBolt();
    this.anchors.maglock = this.put('maglock_exit', 0.42, 2.18, -33.99, 'S');
  }

  // ---------------------------------------------------------------- door / frame fit
  // The arch generator cuts every doorway to the jamb planes (cut edges) and the steel frame's inner jamb faces sit on exactly the same
  // planes (reveal face == jamb face == z-fight; the cove end-cap did too). Seat each hallway frame 3 mm inside the opening (x) and
  // 4 mm under the head (y): the wall reveal is then permanently hidden behind the steel and nothing is coplanar.
  _seatFrame(fr) { fr.scale.set(FRAME_SQUEEZE_X, FRAME_SQUEEZE_Y, 1); fr.updateMatrixWorld(true); return fr; }
  // Leaf: fitted between the jamb faces (1.5 mm each side) and in depth so its corridor face sits 2 mm behind the stop's back face
  // (every door in this wing swings toward the back of its frame). The layout hinge is moved to the new pivot so collision, prompts
  // and the slide-bolt follow the visible leaf.
  _fitDoor(door) {
    const d = door.def, glb = DOOR_GLB[d.id], lf = LEAF[glb]; if (!lf) return;
    const cands = [...(this.seamFrames || []), this.anchors['frame_' + d.id], d.id === 'FD' ? this.anchors.fdwall : null].filter(Boolean);
    const cc = [(d.cut[0] + d.cut[2]) / 2, (d.cut[1] + d.cut[3]) / 2]; const wp = new THREE.Vector3(); let best = null, bd = 0.5;
    for (const fr of cands) { fr.getWorldPosition(wp); const dist = Math.hypot(wp.x - cc[0], wp.z - cc[1]); if (dist < bd && FRAME_INFO[fr.userData.assetId]) { bd = dist; best = fr; } }
    if (!best) return;
    const info = FRAME_INFO[best.userData.assetId]; best.getWorldPosition(wp);
    const zd = new THREE.Vector3(0, 0, 1).applyQuaternion(best.getWorldQuaternion(new THREE.Quaternion()));
    const b = [-zd.x, -zd.z], cd = d.closed_dir, sw = d.swing_dir;
    if (b[0] * sw[0] + b[1] * sw[1] < 0.5 || Math.abs(b[0] * cd[0] + b[1] * cd[1]) > 0.1) return; // only doors that swing to the back of their frame
    const half = info.half * best.scale.x;
    const hc = (d.hinge[0] - wp.x) * cd[0] + (d.hinge[1] - wp.z) * cd[1]; if (Math.abs(hc + info.half) > 0.08) return; // hinge must be on the frame's jamb
    const pb = wp.x * b[0] + wp.z * b[1] + info.back + 0.002 + lf.t, pc = wp.x * cd[0] + wp.z * cd[1] - half + 0.0015;
    const px = b[0] * pb + cd[0] * pc, pz = b[1] * pb + cd[1] * pc, W = 2 * half + 0.0005; // latch edge runs 2 mm into the (hidden) jamb steel: zero slit; hinge side keeps 1.5 mm to swing free
    door.piv.position.set(px, door.y, pz); door.leaf.scale.x = W / lf.w; d.hinge = [px, pz]; door.leafW = W; door.width = W;
  }
  setDoor(id, deg, snap = false) { const d = this.doors[id]; if (!d) return; d.target = deg; if (snap) { d.angle = deg; this._poseDoor(d); } }
  _poseDoor(d) {
    const c = d.def.closed_dir, s = d.def.swing_dir, a = d.angle * D2R; const dx = c[0] * Math.cos(a) + s[0] * Math.sin(a), dz = c[1] * Math.cos(a) + s[1] * Math.sin(a);
    d.piv.rotation.y = leafYaw(dx, dz); d.piv.updateMatrixWorld(true);
    const len = d.leafW || d.width * 0.96; d.seg.ax = d.def.hinge[0] + dx * 0.02; d.seg.az = d.def.hinge[1] + dz * 0.02; d.seg.bx = d.def.hinge[0] + dx * len; d.seg.bz = d.def.hinge[1] + dz * len;
    d.dir = [dx, dz];
  }
  // Slide-bolt GLB is authored with the barrel along +X (keep at +X, slider travels on X) and the back face at local z=0
  // (protrusion +Z). D9 sits in the west wall, hinge at z=-19, latch edge at ~z=-18.12, corridor face at local -Z of the leaf
  // (world +X). A Y-only "face E" rotation points the keep toward the hinge; we use face W + a Z-flip so the keep sits on
  // the south jamb and the body stays flush on the corridor face of the leaf, just below the lever.
  _mountBolt() {
    const d = this.doors.D9; if (!d) return;
    d.piv.updateMatrixWorld(true);
    // door_leaf_r9 panel is 0.88 m along local +X and 76 mm thick (local z ∈ [-0.038, +0.038]). Closed: local -Z is the
    // corridor (east) face, local +X runs toward the south latch. Ignore the lever, which sticks out past the panel.
    const thick = 0.038, leafLen = d.leafW || 0.88;
    const faceX = d.def.hinge[0] + thick;     // -1.6 + 0.038 = -1.562
    const latchZ = d.def.hinge[1] + leafLen;  // -19.0 + 0.88 = -18.12
    const y = 0.78;                           // below the lever (lever is at y=1.0)
    const keepLocalX = 0.12, keepOntoJamb = 0.035;
    const z0 = latchZ + keepOntoJamb - keepLocalX;
    const o = this.assets.inst('door_slidebolt_r9');
    o.position.set(faceX, y, z0);
    o.rotation.order = 'YXZ';
    o.rotation.set(0, -Math.PI / 2, 0);
    o.scale.set(1, 1, -1);
    this.root.add(o);
    o.updateMatrixWorld(true);
    this.anchors.bolt = o; o.name = 'bolt';
    o.traverse((m) => { m.userData.dynamic = true; if (m.isMesh) { m.material = m.material.clone(); m.material.side = THREE.DoubleSide; m.castShadow = true; } }); // scale.z = -1 flips winding; DoubleSide keeps the latch visible
  }
  // ---------------------------------------------------------------- fixtures (troffers + cages)
  _fixtures() {
    for (const f of this.L.fixtures) {
      if (f.id === 'CGB' || f.id === 'CGA') continue;
      const p = new THREE.Vector3(...f.pos); let obj, kind;
      if (f.id.startsWith('FX')) {
        kind = 'troffer'; const along = f.id === 'FXL' ? 'x' : 'z'; const ceil = f.id === 'FXL' ? 2.6 : 2.8;
        const mk = (glb) => along === 'z' ? this.put(glb, p.x - 0.3, ceil - 0.01, p.z + 0.6, FACE.E) : this.put(glb, p.x - 0.6, ceil - 0.01, p.z - 0.3, 0);
        obj = mk('troffer_2x4');
        if (f.id === 'FX2') { this.anchors.fx2_melted = mk('hero_troffer_melted'); this.byLoop.push({ obj: this.anchors.fx2_melted, loops: [6, 7, 8] }); this.byLoop.push({ obj, loops: [1, 2, 3, 4, 5] }); }
        // per-fixture tube material (flicker drives emissive per fixture)
        const tubeMats = [];
        for (const ob of (f.id === 'FX2' ? [obj, this.anchors.fx2_melted] : [obj])) ob.traverse((m) => { if (m.isMesh && m.material && /tube|lens/.test(m.material.name)) { m.material = m.material.clone(); m.material.userData.base = m.material.emissiveIntensity || 1; tubeMats.push(m.material); } });
        this.fixtures.push({ id: f.id, kind, pos: p, obj, tubeMats, room: f.id === 'FXL' ? 'LEG' : 'SPINE', fixIndex: f.id === 'FXL' ? -1 : +f.id[2] });
      } else {
        kind = 'cage'; const wall = f.id === 'CGL';
        obj = wall ? this.put('lamp_caged', 7.58, f.pos[1], f.pos[2], 'W') : this.put('lamp_caged', p.x, f.pos[1] + 0.15, p.z, 'S', { rx: Math.PI / 2 });
        this.fixtures.push({ id: f.id, kind, pos: p, obj, room: f.id === 'BAYL' ? 'BAY' : f.id === 'LBL' ? 'LOB' : 'LAND' });
      }
    }
  }
  // ---------------------------------------------------------------- spine dressing
  _spine() {
    const g = this.grid; const rails = [], pipes = [];
    for (const side of [-1, 1]) for (let z = -1.2; z > -33.2; z -= 2.0) {
      let ok = true; for (let zz = z + 1.0; zz >= z - 1.0; zz -= 0.05) { const k = g.at(side * 1.43, zz); if (k < 0 || g.type[k] !== 0) { ok = false; break; } }
      if (ok) rails.push(this.M(side * 1.4, 0, z, side < 0 ? FACE.E : FACE.W));
    }
    this.instanced('arch_bumper_rail_2m', rails);
    for (let z = -1.0; z > -34; z -= 2.0) pipes.push(this.M(1.12, 2.79, z, FACE.E));
    this.instanced('pipe_run_2m', pipes);
    this.put('vent_grille_ceiling', 0.65, 2.8, -10.4); this.put('vent_grille_ceiling', 0.65, 2.8, -27.2);
    this.anchors.vent19 = this.put('vent_grille_ceiling', -0.65, 2.8, -19.0, 'S', { loops: [1, 2, 3, 4, 5] });
    this.put('hero_vent_warped', -0.65, 2.8, -19.0, 'S', { loops: [6, 7, 8] });
    this.put('hero_ceiling_tile_burned', -1.2, 2.785, -21.6, 'S', { loops: [5, 6, 7, 8] });
    this.anchors.board = this.put('head_count_board', -1.4, 1.5, -1.8, 'E', { name: 'board' });
    this._matchWallV(this.put('arch_riser_chase', 1.02, 0, -15.95, 'W'));
    this.put('chart_rack_wall', 1.4, 0.95, -17.3, 'W');
    this.put('sign_wet_floor', 0.85, 0, -18.4, 0.6);
    this.put('trash_bin_steel', 1.2, 0, -32.7);
    for (const s of this.L.sealed_doors) { // P6/P7/P8: frame + blank leaf flush with the wall, room plaque
      const x = s.side === 'W' ? -1.4 : 1.4, f = s.side === 'W' ? 'E' : 'W', z = s.pos[1];
      this.put('arch_door_frame_1p0', x, 0, z, f);
      const piv = new THREE.Group(); piv.position.set(x + (s.side === 'W' ? 0.012 : -0.012), 0, s.side === 'W' ? z + 0.48 : z - 0.48); piv.rotation.y = s.side === 'W' ? leafYaw(0, -1) : leafYaw(0, 1); this.root.add(piv);
      piv.add(this.assets.inst('door_leaf_1p0_blank'));
      this.put('plaque_room', x + (s.side === 'W' ? 0.01 : -0.01), 1.62, z + (s.side === 'W' ? -0.68 : 0.68), f);
      this.grid.addSeg({ ax: x, az: z - 0.5, bx: x, bz: z + 0.5, occlude: true });
    }
    // dark alcoves + lockers
    this.put('fountain_recessed', -2.0, 0, -24.95, 'E', { collide: true });
    this.put('payphone_1988', 2.3, 1.45, -26.85, 'W');
    this.put('electrical_panel_wall', -2.3, 0.75, -30.0, 'E');
    for (const [hz, nm] of [[-22.2, 'LK1'], [-23.0, 'LK2']]) {
      const piv = new THREE.Group(); piv.position.set(-1.405, 0, hz); this.root.add(piv);
      const leaf = this.assets.inst('locker_door_recessed', { cast: true }); piv.add(leaf);
      const door = { id: nm, piv, leaf, angle: 0, target: 0, speed: 160, def: { hinge: [-1.405, hz], closed_dir: [0, -1], swing_dir: [1, 0] }, width: 0.7 };
      door.seg = this.grid.addSeg({ ax: 0, az: 0, bx: 0, bz: 0, h0: 0, h1: 2.0, occlude: true, id: 'locker_' + nm }); this._poseDoor(door); this.doors[nm] = door;
    }
  }
  // ---------------------------------------------------------------- side rooms
  _rooms() {
    // BAY (chk_bed)
    this.anchors.cot = this.put('cot_sleepstudy_chk', 2.7, 0, -2.4, 'S', { collide: true, cast: true });
    this.put('iv_stand', 1.95, 0, -3.12, 'S', { cast: true });
    this.put('eeg_headbox_leads', 3.69, 1.15, -2.4, 'W'); this.put('eeg_monitor_wall', 3.69, 1.55, -1.95, 'W');
    this.put('privacy_curtain_track', 2.65, 0, -1.47, 'S');
    // Linen Alcove
    this.put('shelving_steel_tall_linen', 2.675, 0, -4.4, 'W', { collide: true, cast: true });
    this.anchors.gown = this.put('gown_prop_folded', 2.66, 1.3, -4.62, 'W', { loops: [1, 2, 3, 4, 5] });
    this.anchors.t05_la = this.put('microcassette', 2.6, 1.02, -4.15, 'W', { loops: [3] });
    // Nurses' Station
    this.anchors.ns_desk = this.put('desk_steel_1988', -1.98, 0, -9.7, 'W', { collide: true, cast: true });
    // escalation v2: the NS chair is a per-loop prop (E2-4 turned 100° in loop 2; E3-8 out in the corridor, facing the east wall, in loop 3)
    this.anchors.ns_chair = this.put('chair_swivel', -2.75, 0, -9.45, 'E', { cast: true, name: 'ns_chair', loops: [1, 2, 4, 5, 6, 7, 8] });
    this.anchors.corr_chair = this.put('chair_swivel', 1.10, 0, -17.2, 'E', { cast: true, name: 'corr_chair', loops: [3], collide: true });
    this.anchors.surveyor = this.put('recorder_dat_surveyor', -1.9, 0.76, -9.75, 'W', { name: 'surveyor' });
    this.anchors.deck_ns = this.put('deck_speaker_ns', -2.05, 0.76, -9.3, 'W', { name: 'deck_ns' });
    this.anchors.logbook = this.put('paper_document_stack', -1.85, 0.76, -10.12, 'W');
    this.put('window_pass_slider', -1.5, 1.0, -9.7, 'E');
    this.anchors.keyboard = this.put('key_board_nurses', -5.18, 1.45, -8.6, 'E', { name: 'keyboard' });
    this.anchors.firepanel = this.put('fire_panel_muted', -3.4, 1.35, -10.19, 'S', { name: 'firepanel' });
    this.anchors.cabinet = this.put('cabinet_keyed_ns', -4.6, 0, -9.95, 'S', { collide: true, cast: true, name: 'cabinet' });
    this.anchors.rack = this.put('reel_rack_ns', -3.0, 0, -7.2, 'N', { collide: true, cast: true, name: 'rack' });
    for (const z of [-9.45, -9.7, -9.95]) this.put('hook_wall', -5.19, 1.72, z, 'E');
    this.put('wall_clock', -5.19, 2.1, -7.7, 'E');
    this.anchors.reel_ns = this.put('reel_tape_hero', -2.05, 0.99, -9.3, 'W', { loops: [] }); this.anchors.reel_ns.visible = false;
    // Audiometry booth
    this.anchors.deck_ab = this.put('reel_deck_studer', 1.98, 0, -11.15, 'N', { collide: true, cast: true, name: 'deck_ab' });
    this.anchors.reel_ab = this.put('reel_tape_hero', 1.95, 1.04, -11.2, 'N', { loops: [2] });
    this.put('desk_steel_1988', 2.98, 0, -11.17, 'N', { collide: true, cast: true });
    this.anchors.audiometer = this.put('audiometer_console', 2.6, 0.76, -11.1, 'N', { name: 'audiometer' });
    this.anchors.t05_ab = this.put('microcassette', 3.15, 0.77, -11.2, 'N', { loops: [4] });
    this.put('stool_booth_r9', 2.85, 0, -11.85, 'S', { collide: true });
    this.anchors.rig = this.put('binaural_playback_rig', 2.85, 0.65, -11.85, 'W');
    // medical cart just inside the AUD door (in the doorway sight-line) so the calibration case is the first thing you see — not lost on the floor or behind the booth partition
    this.anchors.cal_cart = this.put('cart_medical', 2.28, 0, -12.52, 'W', { collide: true, cast: true, name: 'cal_cart' });
    this.anchors.calkit = this.put('calibration_kit_case', 2.28, 0.98, -12.52, 'W', { name: 'calkit', cast: true });
    this.anchors.calkit.traverse((m) => { if (m.isMesh && m.material && /chrome/i.test(m.material.name || '')) { m.material = m.material.clone(); m.material.roughness = Math.min(0.28, m.material.roughness ?? 0.28); m.material.metalness = 1; m.material.envMapIntensity = 1.15; } });
    this.put('audiometry_headphones', 4.72, 1.45, -12.9, 'W'); this.put('stool_booth_r9', 4.0, 0, -12.7, 'S');
    // W_BTH: wired booth window (dark, faintly reflective)
    const bth = new THREE.Mesh(new THREE.PlaneGeometry(0.6, 0.55), new THREE.MeshStandardMaterial({ color: 0x050507, roughness: 0.06, metalness: 0.0, transparent: true, opacity: 0.55, envMapIntensity: 0.2 }));
    bth.position.set(3.05, 1.475, -12.5); bth.rotation.y = -Math.PI / 2; this.root.add(bth); this.anchors.wbth = bth;
    const bth2 = bth.clone(); bth2.rotation.y = Math.PI / 2; this.root.add(bth2);
    this.grid.addSeg({ ax: 3.05, az: -12.8, bx: 3.05, bz: -12.2, h0: 1.2, h1: 1.75, occlude: true, glass: true, solid: false });
    // W_NS glass (pass-through, frosted) occludes shapes but not light
    this.grid.addSeg({ ax: -1.5, az: -10.05, bx: -1.5, bz: -9.35, h0: 1.0, h1: 1.9, occlude: true, glass: true, solid: false });
    // East leg / janitor
    this.put('janitor_set', 3.6, 0, -37.05, 'S');
  }

  // Corridor room plaques: crisp dark phenolic plates, cream lettering, hung at eye level on the
  // approach (vestibule-ward) side of each key doorway so they are read as you walk the spine.
  _roomPlaques() {
    const W = 0.36, H = 0.115, T = 0.009;
    const specs = [
      { id: 'AUD', text: 'AUDIOMETRY\nBOOTH', wall: 'E', zJamb: -12.1 },
      { id: 'NS',  text: "NURSES'\nSTATION", wall: 'W', zJamb: -8.1 },
      { id: 'LIN', text: 'LINEN\nALCOVE', wall: 'E', zJamb: -3.9 },
      { id: 'UT',  text: 'UTILITY', wall: 'E', zJamb: -21.0 },
      { id: 'D9',  text: 'OBSERVATION 9', wall: 'W', zJamb: -18.05 },
    ];
    for (const s of specs) {
      const o = this._makePlaque(s.text, W, H, T);
      const x = s.wall === 'W' ? -1.392 : 1.392;
      const z = s.zJamb + 0.08 + W / 2; // 8 cm clearance past the jamb, then half the plate
      o.position.set(x, 1.55, z);
      o.rotation.y = s.wall === 'W' ? FACE.E : FACE.W;
      o.name = 'plaque_' + s.id; o.userData.plaque = s.text.replace('\n', ' ');
      this.root.add(o); this.anchors['plaque_' + s.id] = o;
    }
    // escalation v2 E3-7: the four QUIET HOURS signs (loops 3-8) get less polite down the hall. Same plaque path, same spacing.
    const signs = [[-1.392, -6.2, 'W', 'QUIET HOURS\n22:00 \u2013 06:00'], [1.392, -17.9, 'E', 'QUIET HOURS\nSUBJECTS ASLEEP'], [-1.392, -27.0, 'W', 'QUIET HOURS\nDO NOT KNOCK'], [1.392, -31.6, 'E', 'QUIET HOURS\nTHANK YOU']];
    signs.forEach(([x, z, wall, text], i) => {
      const o = this._makePlaque(text, W, H, T); o.position.set(x, 1.42, z); o.rotation.y = wall === 'W' ? FACE.E : FACE.W;
      o.name = 'sign_quiet_' + i; o.userData.plaque = text.replace('\n', ' '); this.root.add(o); this.byLoop.push({ obj: o, loops: [3, 4, 5, 6, 7, 8] }); this.anchors['sign_quiet_' + i] = o;
    });
  }
  _makePlaque(text, W, H, T) {
    const cv = document.createElement('canvas'); cv.width = 1024; cv.height = 328;
    const c = cv.getContext('2d'); const pw = cv.width, ph = cv.height;
    c.fillStyle = '#1b1715'; c.fillRect(0, 0, pw, ph);
    const img = c.getImageData(0, 0, pw, ph), d = img.data;
    for (let i = 0; i < d.length; i += 4) { const n = (Math.random() - 0.5) * 16; d[i] += n + 3; d[i + 1] += n; d[i + 2] += n - 2; }
    c.putImageData(img, 0, 0);
    c.globalAlpha = 0.07; c.strokeStyle = '#d4cbb8'; c.lineWidth = 1;
    for (let i = 0; i < 22; i++) { c.beginPath(); c.moveTo(Math.random() * pw, Math.random() * ph); c.lineTo(Math.random() * pw, Math.random() * ph); c.stroke(); }
    c.globalAlpha = 1;
    c.strokeStyle = '#d7cbb3'; c.lineWidth = 5; c.strokeRect(18, 16, pw - 36, ph - 32);
    c.strokeStyle = '#7a6d58'; c.lineWidth = 1.5; c.strokeRect(26, 24, pw - 52, ph - 48);
    const screw = (x, y) => {
      c.fillStyle = '#3a3530'; c.beginPath(); c.arc(x, y, 9, 0, Math.PI * 2); c.fill();
      c.strokeStyle = '#c4b8a0'; c.lineWidth = 1.6; c.stroke();
      c.strokeStyle = '#161412'; c.lineWidth = 1.4; c.beginPath(); c.moveTo(x - 5, y - 1.5); c.lineTo(x + 5, y + 1.5); c.stroke();
    };
    screw(36, 34); screw(pw - 36, 34); screw(36, ph - 34); screw(pw - 36, ph - 34);
    const lines = text.split('\n');
    const tracked = (str, x, y, tracking) => {
      const ch = [...str], ws = ch.map((k) => c.measureText(k).width);
      const tot = ws.reduce((a, b) => a + b, 0) + tracking * Math.max(0, ch.length - 1);
      let cx = x - tot / 2;
      for (let i = 0; i < ch.length; i++) { c.fillText(ch[i], cx + ws[i] / 2, y); cx += ws[i] + tracking; }
    };
    c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = '#efe7d6';
    if (lines.length === 1) {
      c.font = '600 112px "Helvetica Neue", Helvetica, Arial, sans-serif';
      // incised edge
      c.fillStyle = '#2a2420'; tracked(lines[0], pw / 2, ph / 2 + 3, 10);
      c.fillStyle = '#efe7d6'; tracked(lines[0], pw / 2, ph / 2, 10);
    } else {
      const sz = 80, mid = ph / 2, gap = 96;
      c.font = `600 ${sz}px "Helvetica Neue", Helvetica, Arial, sans-serif`;
      lines.forEach((ln, i) => {
        const y = mid + (i - (lines.length - 1) / 2) * gap;
        c.fillStyle = '#2a2420'; tracked(ln, pw / 2, y + 2.5, 8);
        c.fillStyle = '#efe7d6'; tracked(ln, pw / 2, y, 8);
      });
    }
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8; tex.needsUpdate = true;
    const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.52, metalness: 0.16, envMapIntensity: 0.45 });
    const g = new THREE.Group();
    const back = new THREE.Mesh(new THREE.BoxGeometry(W + 0.004, H + 0.004, 0.003), new THREE.MeshStandardMaterial({ color: 0x141210, roughness: 0.7, metalness: 0.2 }));
    back.position.z = 0.0015; g.add(back);
    const plate = new THREE.Mesh(new THREE.BoxGeometry(W, H, T), mat);
    plate.position.z = T * 0.5 + 0.002; plate.castShadow = true; plate.receiveShadow = true; g.add(plate);
    return g;
  }
  _r9() {
    this.anchors.w9 = this.put('window_w9_viewing', -2.1, 0.95, -20.1, 'E', { loops: [1, 2, 3, 4, 5, 6] });
    this.anchors.w9_cracked = this.put('hero_w9_cracked_glass', -2.1, 0.95, -20.1, 'E', { loops: [7, 8] });
    this.grid.addSeg({ ax: -2.1, az: -20.8, bx: -2.1, bz: -19.4, h0: 0.95, h1: 2.05, occlude: true, glass: true, solid: false });
    this.anchors.grille = this.put('grille_accordion_r9', -1.4, 0, -20.1, 'E', { name: 'grille' });
    const gp = this.assets.node(this.anchors.grille, 'padlock'); if (gp) gp.visible = false;
    this.anchors.grilleSeg = this.grid.addSeg({ ax: -1.4, az: -20.9, bx: -1.4, bz: -19.3, h0: 0, h1: 2.2, occlude: false, id: 'grille' });
    this.anchors.padlock = this.put('padlock_hasp_r9', -1.38, 1.05, -19.4, 'E', { name: 'padlock' });
    this.anchors.deck_r9 = this.put('reel_deck_studer', -3.75, 0, -20.6, 'E', { collide: true, name: 'deck_r9' });
    this.put('reel_tape_hero_melted', -3.72, 1.04, -20.6, 'E');
    this.anchors.stool_r9 = this.put('stool_booth_r9_charred', -2.75, 0, -20.0, 'E');
    this.put('foam_baffle_loose', -4.6, 0, -18.4, 0.7); this.put('burnt_debris_pile', -5.6, 0, -19.2, 'S');
    this.put('box_archive_crushed', -5.9, 0, -24.6, 'S'); this.put('burnt_debris_pile', -4.8, 0, -23.8, 1.2); this.put('reel_tape_hero_melted', -4.2, 0.02, -24.9, 0.3);
  }
  _east() {
    this.exitMats = []; this.anchors.fdwall.traverse((m) => { if (m.isMesh && m.material && /exit/i.test(m.material.name)) { m.material = m.material.clone(); m.material.userData.base = m.material.emissiveIntensity || 1; this.exitMats.push(m.material); } });
    for (const z of [-38.9, -37.95, -37.2]) this.put('arch_mesh_guard_1m', 7.7, 0, z, 'W');
    this.put('arch_stair_flight_down', 8.8, 0, -34.7, 'S');
  }
  _gurneys() {
    for (const [id, gz] of Object.entries(this.L.gurneys)) {
      const o = this.put('gurney_1988', 0, 0, 0, 'S', { cast: true }); o.traverse((m) => { if (m.isMesh) m.userData.dynamic = true; });
      const segs = [0, 1, 2, 3].map(() => this.grid.addSeg({ ax: 0, az: 0, bx: 0, bz: 0, h0: 0, h1: 1.0, occlude: false, id: 'gurney_' + id }));
      this.gurneys[id] = { o, segs, def: gz };
    }
  }
  placeGurney(id, on) {
    const G = this.gurneys[id]; const c = G.def.centre; const alongZ = G.def.long_axis === 'z';
    G.o.visible = on; G.o.position.set(c[0] - (alongZ ? 0 : 0.04), 0, c[1] + (alongZ ? 0.04 : 0)); G.o.rotation.y = alongZ ? FACE.E : 0; G.o.updateMatrixWorld(true);
    const hx = alongZ ? 0.34 : 0.98, hz = alongZ ? 0.98 : 0.34; const [x0, z0, x1, z1] = [c[0] - hx, c[1] - hz, c[0] + hx, c[1] + hz];
    [[x0, z0, x1, z0], [x1, z0, x1, z1], [x1, z1, x0, z1], [x0, z1, x0, z0]].forEach(([ax, az, bx, bz], k) => Object.assign(G.segs[k], { ax, az, bx, bz, on }));
  }
  // ---------------------------------------------------------------- per-loop mutation (blueprint §9)
  applyLoop(n) {
    this.loop = n; const LP = LOOPS[n];
    for (const { obj, loops } of this.byLoop) if (obj) obj.visible = loops.includes(n);
    for (const [id, deg] of Object.entries(LP.doors)) { const dd = id === 'AUD' ? 'AUD' : id; this.setDoor(dd, deg, true); }
    for (const id of ['S0', 'V1', 'SD', 'V1A', 'FD', 'D9', 'TR9', 'BTH']) this.setDoor(id, 0, true);
    this.setDoor('UT', 2.3, true);
    this.placeGurney('G1', LP.gurney === 'G1'); this.placeGurney('G3', LP.gurney === 'G3');
    this.doors.D9.leaf.visible = n < 7; this.anchors.d9_leaf_charred.visible = n >= 7;
    this.setTally(LP.board);
    this.anchors.grilleOpen = 0; this.setGrille(0); if (this.anchors.padlock) this.anchors.padlock.visible = true;
    const bs = this.assets.node(this.anchors.bolt, 'bolt_slider'); if (bs) bs.position.x = 0;
    for (const k of Object.keys(this.decalGroups)) { const g = this.decalGroups[k]; g.visible = g.userData.loops.includes(n); }
    this._escalationProps(n);
  }
  // escalation v2 per-loop props: NS chair yaw, corridor chair collision, empty key board from loop 3, deck reels at rest
  _escalationProps(n) {
    const A = this.anchors;
    if (A.ns_chair) { A.ns_chair.rotation.y = FACE.E + (n === 2 ? 100 * Math.PI / 180 : 0); A.ns_chair.updateMatrixWorld(true); }
    if (A.corr_chair && A.corr_chair.userData.segs) for (const sg of A.corr_chair.userData.segs) sg.on = n === 3;
    const kb = A.keyboard; if (kb) for (const k of ['key_STATION', 'key_AUDIO', 'key_OBS_ring']) { const nd = this.assets.node(kb, k); if (nd) nd.visible = n <= 2; }
    if (!this.hookRing && kb) { // the empty OBS split ring that is still swinging in loop 3 (E3-6)
      const piv = new THREE.Group(); piv.position.set(0.14, 0.118, 0.045); kb.add(piv);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.017, 0.0022, 6, 20), new THREE.MeshStandardMaterial({ color: 0x8d8a86, roughness: 0.35, metalness: 1.0 }));
      ring.position.set(0, -0.019, 0.004); piv.add(ring); this.hookRing = piv; piv.userData.dynamic = true; ring.userData.dynamic = true;
    }
    if (this.hookRing) { this.hookRing.visible = n === 3; this.hookRing.rotation.z = 0; }
    this.hookSwing = null; this.reelSpin = false;
  }
  swingHook(amp = 0.38) { this.hookSwing = { t: 0, amp }; }
  setReelSpin(on) { this.reelSpin = !!on; }
  setTally(n) { const b = this.anchors.board; const a = this.assets.node(b, 'chalk_tally_11'), c = this.assets.node(b, 'chalk_tally_12'); if (a) a.visible = n === 11; if (c) c.visible = n === 12; }
  setGrille(t) { // 0 closed .. 1 folded open (accordion compresses toward its south end)
    const g = this.anchors.grille; g.scale.x = 1 - 0.82 * t; g.position.z = -20.9 + 0.8 * g.scale.x; g.updateMatrixWorld(true);
    this.anchors.grilleSeg.on = t < 0.6; this.anchors.grilleOpen = t;
  }
  update(dt) {
    if (this.hookSwing && this.hookRing) { const S = this.hookSwing; S.t += dt; const k = Math.max(0, 1 - S.t / 6); this.hookRing.rotation.z = S.amp * k * k * Math.sin(S.t * 2 * Math.PI * 1.05); if (S.t > 6) this.hookSwing = null; }
    if (this.reelSpin && this.anchors.deck_ns) { if (!this._reels) this._reels = ['reel_L', 'reel_R'].map((k) => this.assets.node(this.anchors.deck_ns, k)).filter(Boolean); for (const r of this._reels) r.rotation.y -= dt * 1.1; }
    for (const d of Object.values(this.doors)) {
      if (Math.abs(d.angle - d.target) > 0.01) { const s = d.speed * dt; d.angle += Math.max(-s, Math.min(s, d.target - d.angle)); this._poseDoor(d); }
    }
  }
}
