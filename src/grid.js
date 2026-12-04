// Level occupancy grid built from layout.json: drives wall/floor/ceiling meshing, collision, line-of-sight and the
// Attendant nav-mesh lanes. 5 cm cells. layout.json wins on "where" (systems precedence), so nothing here is hand-placed.
export const T_SOLID = 0, T_ROOM = 1, T_DOOR = 2, T_WIN = 3, T_MESH = 4, T_OPEN = 5;

export class LevelGrid {
  constructor(L) {
    this.L = L; this.cs = 0.05; this.gx = -7.2; this.gz = -43.0; this.nx = Math.round((10.2 - this.gx) / this.cs); this.nz = Math.round((3.2 - this.gz) / this.cs);
    const N = this.nx * this.nz;
    this.type = new Uint8Array(N); this.floor = new Float32Array(N); this.ceil = new Float32Array(N);
    this.room = new Int16Array(N).fill(-1); this.door = new Int16Array(N).fill(-1); this.noFace = new Uint8Array(N);
    this.roomIds = L.rooms.map((r) => r.id); this.roomById = {}; L.rooms.forEach((r, i) => (this.roomById[r.id] = i));
    this.doorIds = L.doors.map((d) => d.id);
    this.segs = []; // dynamic 2D segment colliders {ax,az,bx,bz,h0,h1,solid,id,on}
    this._build();
  }
  idx(i, j) { return j * this.nx + i; }
  ci(x) { return Math.floor((x - this.gx) / this.cs); }
  cj(z) { return Math.floor((z - this.gz) / this.cs); }
  cx(i) { return this.gx + (i + 0.5) * this.cs; }
  cz(j) { return this.gz + (j + 0.5) * this.cs; }
  forRect(r, fn) {
    const [x0, z0, x1, z1] = r; const i0 = Math.max(0, Math.ceil((x0 - this.gx) / this.cs - 0.5)), i1 = Math.min(this.nx - 1, Math.floor((x1 - this.gx) / this.cs - 0.5));
    const j0 = Math.max(0, Math.ceil((z0 - this.gz) / this.cs - 0.5)), j1 = Math.min(this.nz - 1, Math.floor((z1 - this.gz) / this.cs - 0.5));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const cx = this.cx(i), cz = this.cz(j); if (cx > x0 && cx < x1 && cz > z0 && cz < z1) fn(this.idx(i, j), i, j, cx, cz); }
  }
  _ceilNear(r, pad = 0.12) { // min ceiling of rooms touching rect r
    let c = 99; const [x0, z0, x1, z1] = r;
    for (const rm of this.L.rooms) { const q = rm.rect; if (q[0] <= x1 + pad && q[2] >= x0 - pad && q[1] <= z1 + pad && q[3] >= z0 - pad) c = Math.min(c, rm.floor_y + rm.ceil_h); }
    return c === 99 ? 2.6 : c;
  }
  _floorNear(r, pad = 0.12) { let f = 99; const [x0, z0, x1, z1] = r; for (const rm of this.L.rooms) { const q = rm.rect; if (q[0] <= x1 + pad && q[2] >= x0 - pad && q[1] <= z1 + pad && q[3] >= z0 - pad) f = Math.min(f, rm.floor_y); } return f === 99 ? 0 : f; }
  _build() {
    const L = this.L;
    // 1. rooms (AUDC gets a 0.10 m booth-panel shell inside AUD)
    L.rooms.forEach((rm, ri) => {
      if (rm.id === 'AUDC') { const [a, b, c, d] = rm.rect; this.forRect([a - 0.1, b - 0.1, c + 0.1, d + 0.1], (k) => { this.type[k] = T_SOLID; this.room[k] = -1; }); }
      this.forRect(rm.rect, (k) => { this.type[k] = T_ROOM; this.floor[k] = rm.floor_y; this.ceil[k] = rm.floor_y + rm.ceil_h; this.room[k] = ri; });
    });
    // 2. open connections (no door): ceiling = lowest adjoining room
    for (const r of L.open) { const c = this._ceilNear(r), f = this._floorNear(r); this.forRect(r, (k) => { if (this.type[k] === T_ROOM) return; this.type[k] = T_OPEN; this.floor[k] = f; this.ceil[k] = c; }); }
    // 3. door cuts (standard head 2.15, hero 0.90 doors 2.10), head measured from the lowest adjoining floor so the
    //    SD / V1A cut in Seam Cell A (floor -0.34) is the exact twin of S0 / V1 in the vestibule. The 0.34 m stair-drop
    //    ramp lives in the LAND floor (never visible from either seam cell).
    L.doors.forEach((d, di) => {
      const head = d.width < 0.95 ? 2.10 : 2.15, f = this._floorNear(d.cut, 0.06);
      this.forRect(d.cut, (k) => {
        if (this.type[k] === T_ROOM) { this.door[k] = di; return; }
        this.type[k] = T_DOOR; this.door[k] = di; this.floor[k] = f; this.ceil[k] = f + head;
      });
    });
    { const li = this.roomById.LAND; this.forRect(L.rooms[li].rect, (k, i, j, cx, cz) => { const t = Math.min(1, Math.max(0, (-38.6 - cz) / 0.8)); this.floor[k] = -0.34 * t; }); }
    // 4. windows: wall cells along the segment become sill/head openings (blocked to walk)
    for (const w of L.windows) {
      const [[ax, az], [bx, bz]] = w.seg; const alongZ = Math.abs(ax - bx) < 1e-3;
      const r = alongZ ? [ax - 0.13, Math.min(az, bz), ax + 0.13, Math.max(az, bz)] : [Math.min(ax, bx), az - 0.13, Math.max(ax, bx), az + 0.13];
      this.forRect(r, (k) => { if (this.type[k] !== T_SOLID) return; this.type[k] = T_WIN; this.floor[k] = w.sill; this.ceil[k] = w.head; });
    }
    // 5. mesh guard (see-through, blocks walking) and solids
    for (const r of L.mesh) this.forRect(r, (k) => { this.type[k] = T_MESH; this.floor[k] = 0; this.ceil[k] = 3.2; });
    for (const s of L.solids) this.forRect(s.slice(0, 4), (k) => { this.type[k] = T_SOLID; this.room[k] = -1; });
    // 6. far-exit wall is Sculptor's arch_exit_wall_fd GLB: no generated faces there
    this.forRect([-1.62, -34.32, 1.62, -33.98], (k) => { this.noFace[k] = 1; });
  }
  at(x, z) { const i = this.ci(x), j = this.cj(z); if (i < 0 || j < 0 || i >= this.nx || j >= this.nz) return -1; return this.idx(i, j); }
  roomAt(x, z) { const k = this.at(x, z); return k < 0 || this.room[k] < 0 ? null : this.roomIds[this.room[k]]; }
  roomRectAt(x, z) { for (const r of this.L.rooms) { const q = r.rect; if (x >= q[0] && x <= q[2] && z >= q[1] && z <= q[3]) return r.id; } return null; }
  floorAt(x, z) { const k = this.at(x, z); return k < 0 ? 0 : this.floor[k]; }
  walkable(k) { if (k < 0) return false; const t = this.type[k]; return t === T_ROOM || t === T_DOOR || t === T_OPEN; }
  // capsule vs grid + dynamic segments. Returns corrected [x,z].
  collide(x, z, r, y = 0.9, opts = {}) {
    const cs = this.cs;
    for (let it = 0; it < 3; it++) {
      let pushX = 0, pushZ = 0, n = 0;
      const i0 = this.ci(x - r), i1 = this.ci(x + r), j0 = this.cj(z - r), j1 = this.cj(z + r);
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        if (i < 0 || j < 0 || i >= this.nx || j >= this.nz) continue; const k = this.idx(i, j);
        if (this.walkable(k)) continue;
        const bx0 = this.gx + i * cs, bz0 = this.gz + j * cs; const px = Math.max(bx0, Math.min(x, bx0 + cs)), pz = Math.max(bz0, Math.min(z, bz0 + cs));
        let dx = x - px, dz = z - pz; let d = Math.hypot(dx, dz);
        if (d < r) { if (d < 1e-5) { dx = x - (bx0 + cs / 2); dz = z - (bz0 + cs / 2); d = Math.hypot(dx, dz) || 1; } const pen = r - Math.hypot(x - px, z - pz); pushX += (dx / d) * pen; pushZ += (dz / d) * pen; n++; }
      }
      for (const s of this.segs) {
        if (!s.on || !s.solid || (opts.ignore && opts.ignore(s))) continue;
        const q = closestOnSeg(x, z, s.ax, s.az, s.bx, s.bz); let dx = x - q[0], dz = z - q[1]; const d = Math.hypot(dx, dz); const rr = r + (s.thick || 0.03);
        if (d < rr && d > 1e-6) { pushX += (dx / d) * (rr - d); pushZ += (dz / d) * (rr - d); n++; }
      }
      if (!n) break; x += pushX / Math.max(1, n * 0.5); z += pushZ / Math.max(1, n * 0.5);
    }
    return [x, z];
  }
  // line of sight. mode 'shape' (eyes) or 'light' (beam/lens: passes windows + mesh)
  los(ax, ay, az, bx, by, bz, mode = 'shape', skip = null) {
    const dx = bx - ax, dy = by - ay, dz = bz - az; const len = Math.hypot(dx, dz); const steps = Math.max(1, Math.ceil(len / (this.cs * 0.7)));
    for (let s = 1; s < steps; s++) {
      const t = s / steps, x = ax + dx * t, y = ay + dy * t, z = az + dz * t; const k = this.at(x, z); if (k < 0) return false;
      const ty = this.type[k];
      if (ty === T_SOLID) return false;
      if (ty === T_WIN) { if (mode !== 'light' || y < this.floor[k] || y > this.ceil[k]) return false; continue; }
      if (ty === T_MESH) { if (mode === 'shape' && false) return false; continue; }
      if (y > this.ceil[k] + 0.02 || y < this.floor[k] - 0.02) return false;
    }
    for (const sg of this.segs) {
      if (!sg.on || !sg.occlude || sg === skip) continue; if (mode === 'light' && sg.glass) continue;
      const t = segSegT(ax, az, bx, bz, sg.ax, sg.az, sg.bx, sg.bz); if (t < 0) continue; const y = ay + dy * t; if (y >= sg.h0 && y <= sg.h1) return false;
    }
    return true;
  }
  addSeg(o) { const s = Object.assign({ on: true, solid: true, occlude: true, h0: 0, h1: 2.2, thick: 0.03 }, o); this.segs.push(s); return s; }
}
export function closestOnSeg(px, pz, ax, az, bx, bz) { const vx = bx - ax, vz = bz - az; const l2 = vx * vx + vz * vz || 1e-9; let t = ((px - ax) * vx + (pz - az) * vz) / l2; t = Math.max(0, Math.min(1, t)); return [ax + vx * t, az + vz * t]; }
export function segSegT(ax, az, bx, bz, cx, cz, dx, dz) { // param t on AB where it crosses CD, or -1
  const rX = bx - ax, rZ = bz - az, sX = dx - cx, sZ = dz - cz; const den = rX * sZ - rZ * sX; if (Math.abs(den) < 1e-9) return -1;
  const t = ((cx - ax) * sZ - (cz - az) * sX) / den, u = ((cx - ax) * rZ - (cz - az) * rX) / den; return t > 0 && t < 1 && u >= 0 && u <= 1 ? t : -1;
}

// Coarse nav grid (0.25 m) for Attendant lanes + A*. Lanes stay >= 0.45 m off walls where possible (blueprint §9.3).
export class NavGrid {
  constructor(grid, forbiddenRooms) {
    this.g = grid; this.cs = 0.25; this.gx = grid.gx; this.gz = grid.gz; this.nx = Math.floor((grid.nx * grid.cs) / this.cs); this.nz = Math.floor((grid.nz * grid.cs) / this.cs);
    this.ok = new Uint8Array(this.nx * this.nz); this.cost = new Float32Array(this.nx * this.nz);
    const forb = new Set(forbiddenRooms);
    for (let j = 0; j < this.nz; j++) for (let i = 0; i < this.nx; i++) {
      const x = this.gx + (i + 0.5) * this.cs, z = this.gz + (j + 0.5) * this.cs; let ok = true, near = 0;
      for (const [ox, oz] of [[0, 0], [0.2, 0], [-0.2, 0], [0, 0.2], [0, -0.2], [0.14, 0.14], [-0.14, 0.14], [0.14, -0.14], [-0.14, -0.14]]) { const k = grid.at(x + ox, z + oz); if (!grid.walkable(k)) { ok = false; break; } }
      if (ok) { const rm = grid.roomRectAt(x, z); if (rm && forb.has(rm)) ok = false; }
      if (ok) for (const [ox, oz] of [[0.45, 0], [-0.45, 0], [0, 0.45], [0, -0.45]]) if (!grid.walkable(grid.at(x + ox, z + oz))) near++;
      this.ok[j * this.nx + i] = ok ? 1 : 0; this.cost[j * this.nx + i] = 1 + near * 0.6;
    }
  }
  node(x, z) { return [Math.floor((x - this.gx) / this.cs), Math.floor((z - this.gz) / this.cs)]; }
  nearestOk(i, j) { if (this.ok[j * this.nx + i]) return [i, j]; for (let r = 1; r < 8; r++) for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) { const a = i + di, b = j + dj; if (a >= 0 && b >= 0 && a < this.nx && b < this.nz && this.ok[b * this.nx + a]) return [a, b]; } return null; }
  path(ax, az, bx, bz, blocked = null) {
    const s = this.nearestOk(...this.node(ax, az)), t = this.nearestOk(...this.node(bx, bz)); if (!s || !t) return null;
    const nx = this.nx, S = s[1] * nx + s[0], Tn = t[1] * nx + t[0]; const g = new Map([[S, 0]]), came = new Map(); const open = [[0, S]]; const closed = new Set();
    const h = (n) => Math.hypot((n % nx) - t[0], Math.floor(n / nx) - t[1]); let iter = 0;
    while (open.length && iter++ < 6000) {
      let bi = 0; for (let q = 1; q < open.length; q++) if (open[q][0] < open[bi][0]) bi = q; const [, cur] = open.splice(bi, 1)[0];
      if (cur === Tn) break; if (closed.has(cur)) continue; closed.add(cur);
      const ci = cur % nx, cj = Math.floor(cur / nx);
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) { if (!di && !dj) continue; const a = ci + di, b = cj + dj; if (a < 0 || b < 0 || a >= nx || b >= this.nz) continue; const n = b * nx + a; if (!this.ok[n] || (blocked && blocked(a, b))) continue; if (di && dj && (!this.ok[cj * nx + a] || !this.ok[b * nx + ci])) continue;
        const ng = g.get(cur) + Math.hypot(di, dj) * this.cost[n]; if (ng < (g.get(n) ?? 1e9)) { g.set(n, ng); came.set(n, cur); open.push([ng + h(n), n]); } }
    }
    if (!came.has(Tn) && S !== Tn) return null;
    const pts = []; let c = Tn; while (c !== undefined && c !== S) { pts.push([this.gx + ((c % nx) + 0.5) * this.cs, this.gz + (Math.floor(c / nx) + 0.5) * this.cs]); c = came.get(c); }
    pts.reverse(); { const [ti, tj] = this.node(bx, bz); if (ti >= 0 && tj >= 0 && ti < nx && tj < this.nz && this.ok[tj * nx + ti]) pts.push([bx, bz]); } // never append a target inside a forbidden room / wall
    if (!pts.length) return [];
    // string-pull with grid LOS
    const out = []; let ox = ax, oz = az, k = 0;
    while (k < pts.length) { let far = k; for (let q = pts.length - 1; q > k; q--) if (this.g.los(ox, 1.0, oz, pts[q][0], 1.0, pts[q][1], 'shape') && this._clear(ox, oz, pts[q][0], pts[q][1])) { far = q; break; } out.push(pts[far]); ox = pts[far][0]; oz = pts[far][1]; k = far + 1; }
    return out;
  }
  _clear(ax, az, bx, bz) { const d = Math.hypot(bx - ax, bz - az), n = Math.ceil(d / 0.2); for (let s = 1; s < n; s++) { const x = ax + (bx - ax) * s / n, z = az + (bz - az) * s / n; const [i, j] = this.node(x, z); if (!this.ok[j * this.nx + i]) return false; } return true; }
}
