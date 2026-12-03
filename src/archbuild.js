// Generates the wing's shell (floors, ceilings, walls, reveals, soffits) from the LevelGrid with world-space UVs that
// match Sculptor's tiling conventions (walls: u = metres, v = y / 2.8; floors: 1 uv per metre; ceiling: 1.2 x 0.6 tiles)
// and the _burnmask attribute (R height, B baseboard trim) the burn ramp expects.
import * as THREE from 'three';
import { T_SOLID, T_ROOM, T_DOOR, T_WIN, T_MESH, T_OPEN } from './grid.js';

const QUARRY_ROOMS = new Set(['VEST', 'CELLA', 'LAND', 'SHAFT']);
const PLASTER_ROOMS = new Set(['LAND', 'SHAFT', 'STUB', 'ALC9', 'LK1', 'LK2', 'DA1', 'DA2', 'DA3', 'JAN', 'UT']);
function wallMatFor(room, type) {
  if (type === T_DOOR || type === T_WIN || type === T_OPEN) return 'paint';
  if (room === 'SPINE') return 'wainscot';
  if (room === 'AUDC') return 'booth';
  if (room === 'R9') return 'foam';
  return 'paint';
}
export function buildArch(grid, materials) {
  const L = grid.L, cs = grid.cs, nx = grid.nx, nz = grid.nz;
  const bufs = new Map();
  const get = (mat, z) => { const ch = Math.max(0, Math.floor((z + 43) / 8)); const k = mat + '|' + ch; let b = bufs.get(k); if (!b) { b = { mat, p: [], n: [], uv: [], bm: [], i: [] }; bufs.set(k, b); } return b; };
  const bb = { p: [], n: [], uv: [], i: [] }, ao = { p: [], n: [], uv: [], i: [] };
  const pushQ = (b, P, N, UV) => {
    const base = b.p.length / 3;
    const ax = P[1][0] - P[0][0], ay = P[1][1] - P[0][1], az = P[1][2] - P[0][2], bx = P[2][0] - P[0][0], by = P[2][1] - P[0][1], bz = P[2][2] - P[0][2];
    const cx = ay * bz - az * by, cy = az * bx - ax * bz, cz = ax * by - ay * bx;
    let order = [0, 1, 2, 3]; if (cx * N[0] + cy * N[1] + cz * N[2] < 0) order = [0, 3, 2, 1];
    for (const k of order) { b.p.push(...P[k]); b.n.push(...N); b.uv.push(...UV[k]); }
    b.i.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };
  // Institutional rubber cove base (~0.11 m tall, 0.025 m deep) + a dark contact-AO skirt on the floor.
  // Called once per wall run that meets the floor; already broken at door openings because wall runs are.
  const doorAt = (axis, plane, a, dir) => { // is the cell just beyond a run end (inside the wall mass) a door-opening cell?
    const px = axis === 'x' ? plane - dir * 0.06 : a, pz = axis === 'x' ? a : plane - dir * 0.06; const k = grid.at(px, pz); return k >= 0 && grid.type[k] === T_DOOR;
  };
  const addBase = (axis, plane, a0, a1, y0, dir) => {
    const CASING = 0.052; // steel casing width (0.05) + 2 mm
    if (doorAt(axis, plane, a0 - 0.03, dir)) a0 += CASING;
    if (doorAt(axis, plane, a1 + 0.03, dir)) a1 -= CASING;
    if (a1 - a0 < 0.04) return;
    const H = 0.11, prof = [[0.000, 0.0018], [0.014, 0.0018], [0.025, 0.030], [0.025, 0.100], [0.019, 0.110], [0.000, 0.110]];
    const pt = (a, pr) => axis === 'x' ? [plane + dir * (pr[0] + 0.001), y0 + pr[1], a] : [a, y0 + pr[1], plane + dir * (pr[0] + 0.001)];
    const nFor = (s) => {
      const dy = prof[s + 1][1] - prof[s][1], dn = prof[s + 1][0] - prof[s][0];
      // profile lives in the (n, y) plane; outward normal ≈ (dir along n, and up)
      const nx = dy, ny = -dn; const len = Math.hypot(nx, ny) || 1;
      return axis === 'x' ? [dir * nx / len, ny / len, 0] : [0, ny / len, dir * nx / len];
    };
    for (let s = 0; s < prof.length - 1; s++) {
      const P = [pt(a0, prof[s]), pt(a1, prof[s]), pt(a1, prof[s + 1]), pt(a0, prof[s + 1])];
      const u0 = a0, u1 = a1, v0 = prof[s][1] / H, v1 = prof[s + 1][1] / H;
      pushQ(bb, P, nFor(s), [[u0, v0], [u1, v0], [u1, v1], [u0, v1]]);
    }
    // end caps at door frames / run ends, facing along the run
    const cap = (a, sign) => {
      const N = axis === 'x' ? [0, 0, sign] : [sign, 0, 0];
      for (let s = 0; s < prof.length - 1; s++) {
        const p0 = pt(a, [0, prof[s][1]]), p1 = pt(a, prof[s]), p2 = pt(a, prof[s + 1]), p3 = pt(a, [0, prof[s + 1][1]]);
        pushQ(bb, [p0, p1, p2, p3], N, [[0, prof[s][1] / H], [prof[s][0] * 8, prof[s][1] / H], [prof[s + 1][0] * 8, prof[s + 1][1] / H], [0, prof[s + 1][1] / H]]);
      }
    };
    cap(a0, -1); cap(a1, 1);
    // contact AO skirt, 5 cm out from the wall, 1.2 mm above the floor so it never z-fights the VCT
    const yA = y0 + 0.0012, n0 = 0.002, n1 = 0.055;
    const q0 = axis === 'x' ? [plane + dir * n0, yA, a0] : [a0, yA, plane + dir * n0];
    const q1 = axis === 'x' ? [plane + dir * n0, yA, a1] : [a1, yA, plane + dir * n0];
    const q2 = axis === 'x' ? [plane + dir * n1, yA, a1] : [a1, yA, plane + dir * n1];
    const q3 = axis === 'x' ? [plane + dir * n1, yA, a0] : [a0, yA, plane + dir * n1];
    pushQ(ao, [q0, q1, q2, q3], [0, 1, 0], [[a0, 0], [a1, 0], [a1, 1], [a0, 1]]);
  };
  const quad = (mat, P, N, UV, BM) => {
    const zc = (P[0][2] + P[2][2]) / 2; const b = get(mat, zc); const base = b.p.length / 3;
    // winding so the face normal agrees with N
    const ax = P[1][0] - P[0][0], ay = P[1][1] - P[0][1], az = P[1][2] - P[0][2], bx = P[2][0] - P[0][0], by = P[2][1] - P[0][1], bz = P[2][2] - P[0][2];
    const cx = ay * bz - az * by, cy = az * bx - ax * bz, cz = ax * by - ay * bx;
    let order = [0, 1, 2, 3]; if (cx * N[0] + cy * N[1] + cz * N[2] < 0) order = [0, 3, 2, 1];
    for (const k of order) { b.p.push(...P[k]); b.n.push(...N); b.uv.push(...UV[k]); b.bm.push(...BM[k]); }
    b.i.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };
  const roomName = (k) => (grid.room[k] >= 0 ? grid.roomIds[grid.room[k]] : null);
  const interval = (k) => { if (k < 0) return null; const t = grid.type[k]; if (t === T_SOLID) return null; return [grid.floor[k], grid.ceil[k]]; };
  const minus = (I, J) => { if (!I) return []; if (!J) return [I]; const out = []; if (J[0] > I[0] + 0.005) out.push([I[0], Math.min(I[1], J[0])]); if (J[1] < I[1] - 0.005) out.push([Math.max(I[0], J[1]), I[1]]); return out.filter((s) => s[1] - s[0] > 0.005); };
  // ------------------------------------------------ walls (split at 0.15 m trim line)
  const wallQuad = (axis, plane, a0, a1, y0, y1, dir, mat, noBase = false) => {
    if (!noBase && y1 - y0 > 0.02 && y0 < 0.08) addBase(axis, plane, a0, a1, y0, dir);
    const segs = y0 < 0.15 && y1 > 0.15 ? [[y0, 0.15], [0.15, y1]] : [[y0, y1]];
    for (const [s0, s1] of segs) {
      const trim = s1 <= 0.1501 ? 1 : 0; const vS = mat === 'foam' ? 1.2 : 2.8; const uS = mat === 'paint' ? 0.5 : 1.0;
      const bm = (y) => [Math.min(1, Math.max(0, y / 2.8)), 0, trim];
      if (axis === 'x') { // plane x = const, run along z
        const N = [dir, 0, 0], u0 = a0 * uS * -dir, u1 = a1 * uS * -dir;
        quad(mat, [[plane, s0, a0], [plane, s0, a1], [plane, s1, a1], [plane, s1, a0]], N, [[u0, s0 / vS], [u1, s0 / vS], [u1, s1 / vS], [u0, s1 / vS]], [bm(s0), bm(s0), bm(s1), bm(s1)]);
      } else {
        const N = [0, 0, dir], u0 = a0 * uS * dir, u1 = a1 * uS * dir;
        quad(mat, [[a0, s0, plane], [a1, s0, plane], [a1, s1, plane], [a0, s1, plane]], N, [[u0, s0 / vS], [u1, s0 / vS], [u1, s1 / vS], [u0, s1 / vS]], [bm(s0), bm(s0), bm(s1), bm(s1)]);
      }
    }
  };
  const faceSet = (ka, kb) => { // faces on the boundary between a and b -> [{dir:-1 toward a / +1 toward b, y0,y1, mat}]
    if ((ka >= 0 && grid.noFace[ka]) || (kb >= 0 && grid.noFace[kb])) return [];
    const Ia = interval(ka), Ib = interval(kb); const out = [];
    // nb=1: this face is a door-opening reveal (jamb/head) -> the steel frame sits there; never put a cove on it
    const nb = (ka >= 0 && grid.type[ka] === T_DOOR) || (kb >= 0 && grid.type[kb] === T_DOOR) ? 1 : 0;
    for (const s of minus(Ia, Ib)) out.push({ d: -1, y0: s[0], y1: s[1], mat: wallMatFor(roomName(ka), grid.type[ka]), nb });
    for (const s of minus(Ib, Ia)) out.push({ d: 1, y0: s[0], y1: s[1], mat: wallMatFor(roomName(kb), grid.type[kb]), nb });
    return out;
  };
  // x-planes (between columns), runs along z
  for (let i = 0; i < nx - 1; i++) {
    const plane = grid.gx + (i + 1) * cs; const runs = new Map();
    const flush = (key, jEnd) => { const r = runs.get(key); runs.delete(key); const [d, y0, y1, mat, nb] = key.split('|'); wallQuad('x', plane, grid.gz + r * cs, grid.gz + jEnd * cs, +y0, +y1, d === '1' ? 1 : -1, mat, nb === '1'); };
    for (let j = 0; j <= nz; j++) {
      const present = new Set();
      if (j < nz) for (const f of faceSet(grid.idx(i, j), grid.idx(i + 1, j))) present.add(`${f.d}|${f.y0.toFixed(3)}|${f.y1.toFixed(3)}|${f.mat}|${f.nb}`);
      for (const k of [...runs.keys()]) if (!present.has(k)) flush(k, j);
      for (const k of present) if (!runs.has(k)) runs.set(k, j);
    }
  }
  // z-planes (between rows), runs along x
  for (let j = 0; j < nz - 1; j++) {
    const plane = grid.gz + (j + 1) * cs; const runs = new Map();
    const flush = (key, iEnd) => { const r = runs.get(key); runs.delete(key); const [d, y0, y1, mat, nb] = key.split('|'); wallQuad('z', plane, grid.gx + r * cs, grid.gx + iEnd * cs, +y0, +y1, d === '1' ? 1 : -1, mat, nb === '1'); };
    for (let i = 0; i <= nx; i++) {
      const present = new Set();
      if (i < nx) for (const f of faceSet(grid.idx(i, j), grid.idx(i, j + 1))) present.add(`${f.d}|${f.y0.toFixed(3)}|${f.y1.toFixed(3)}|${f.mat}|${f.nb}`);
      for (const k of [...runs.keys()]) if (!present.has(k)) flush(k, i);
      for (const k of present) if (!runs.has(k)) runs.set(k, i);
    }
  }
  // ------------------------------------------------ floors + ceilings (greedy rectangles)
  const greedy = (valFn, emit) => {
    const used = new Uint8Array(nx * nz);
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      const k = grid.idx(i, j); if (used[k]) continue; const v = valFn(k); if (v === null) continue;
      let w = 1; while (i + w < nx && !used[grid.idx(i + w, j)] && valFn(grid.idx(i + w, j)) === v) w++;
      let h = 1; outer: while (j + h < nz) { for (let q = 0; q < w; q++) { const kk = grid.idx(i + q, j + h); if (used[kk] || valFn(kk) !== v) break outer; } h++; }
      for (let b = 0; b < h; b++) for (let q = 0; q < w; q++) used[grid.idx(i + q, j + b)] = 1;
      emit(v, grid.gx + i * cs, grid.gz + j * cs, grid.gx + (i + w) * cs, grid.gz + (j + h) * cs);
    }
  };
  greedy((k) => { const t = grid.type[k]; if (t === T_SOLID) return null; const rn = roomName(k); const mat = t === T_WIN ? 'paint' : (QUARRY_ROOMS.has(rn) || (t === T_DOOR && grid.floor[k] < -0.1) || (t === T_DOOR && grid.door[k] >= 0 && ['S0', 'SD', 'V1', 'V1A'].includes(grid.doorIds[grid.door[k]])) ? 'quarry' : 'floor'); return mat + '|' + grid.floor[k].toFixed(3); },
    (v, x0, z0, x1, z1) => { const [mat, ys] = v.split('|'); const y = +ys; const s = mat === 'paint' ? 0.5 : 1; quad(mat, [[x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1]], [0, 1, 0], [[x0 * s, -z0 * s], [x1 * s, -z0 * s], [x1 * s, -z1 * s], [x0 * s, -z1 * s]], [[0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]]); });
  greedy((k) => { const t = grid.type[k]; if (t === T_SOLID || grid.noFace[k]) return null; const rn = roomName(k); const mat = (t === T_DOOR || t === T_WIN || t === T_OPEN) ? 'paint' : (PLASTER_ROOMS.has(rn) ? 'plaster' : (rn === 'AUDC' ? 'booth' : 'ceil')); return mat + '|' + grid.ceil[k].toFixed(3); },
    (v, x0, z0, x1, z1) => { const [mat, ys] = v.split('|'); const y = +ys; const uv = mat === 'ceil' ? (x, z) => [x / 1.2, -z / 0.6] : mat === 'paint' ? (x, z) => [x * 0.5, -z * 0.5] : (x, z) => [x * 0.5, -z * 0.5];
      quad(mat, [[x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1]], [0, -1, 0], [uv(x0, z0), uv(x1, z0), uv(x1, z1), uv(x0, z1)], [[1, 0, 0], [1, 0, 0], [1, 0, 0], [1, 0, 0]]); });
  // ------------------------------------------------ meshes
  const group = new THREE.Group(); group.name = 'arch'; let tris = 0;
  for (const b of bufs.values()) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(b.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(b.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(b.uv, 2)); g.setAttribute('_burnmask', new THREE.Float32BufferAttribute(b.bm, 3)); g.setIndex(b.i);
    g.computeBoundingBox(); g.computeBoundingSphere();
    const m = new THREE.Mesh(g, materials[b.mat] || materials.paint); m.receiveShadow = true; m.castShadow = false; m.userData.archMat = b.mat; m.matrixAutoUpdate = false; m.updateMatrix();
    group.add(m); tris += b.i.length / 3;
  }
  const finish = (buf, mat, name, shadow) => {
    if (!buf.i.length || !mat) return;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(buf.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(buf.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(buf.uv, 2)); g.setIndex(buf.i); g.computeBoundingBox(); g.computeBoundingSphere();
    const m = new THREE.Mesh(g, mat); m.name = name; m.receiveShadow = true; m.castShadow = !!shadow; m.userData.archMat = name; m.matrixAutoUpdate = false; m.updateMatrix();
    group.add(m); tris += buf.i.length / 3;
  };
  finish(bb, materials.baseboard, 'baseboard', true); finish(ao, materials.baseAO, 'baseAO', false);
  group.userData.tris = tris; return group;
}
