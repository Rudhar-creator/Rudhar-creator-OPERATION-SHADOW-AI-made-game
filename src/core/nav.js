// 1 m navigation grid built from the collision world, with A* (octile heuristic,
// no diagonal corner cutting) and line-of-walk path smoothing.
const SQRT2 = Math.SQRT2;

class Heap {
  constructor() { this.ids = []; this.f = []; }
  get size() { return this.ids.length; }
  clear() { this.ids.length = 0; this.f.length = 0; }
  push(id, f) {
    const ids = this.ids, fs = this.f; let i = ids.length; ids.push(id); fs.push(f);
    while (i > 0) { const p = (i - 1) >> 1; if (fs[p] <= f) break; ids[i] = ids[p]; fs[i] = fs[p]; i = p; }
    ids[i] = id; fs[i] = f;
  }
  pop() {
    const ids = this.ids, fs = this.f; const top = ids[0]; const lastId = ids.pop(), lastF = fs.pop();
    const n = ids.length;
    if (n > 0) {
      let i = 0;
      for (;;) {
        let c = i * 2 + 1; if (c >= n) break;
        if (c + 1 < n && fs[c + 1] < fs[c]) c++;
        if (fs[c] >= lastF) break;
        ids[i] = ids[c]; fs[i] = fs[c]; i = c;
      }
      ids[i] = lastId; fs[i] = lastF;
    }
    return top;
  }
}

export class NavGrid {
  constructor(world, agentRadius = 0.45) {
    const bd = world.bounds;
    this.minX = bd.minX; this.minZ = bd.minZ;
    this.w = Math.round(bd.maxX - bd.minX); this.h = Math.round(bd.maxZ - bd.minZ);
    const N = this.w * this.h;
    this.walk = new Uint8Array(N).fill(1);
    this.floor = new Float32Array(N);
    this.g = new Float32Array(N); this.parent = new Int32Array(N);
    this.stamp = new Uint32Array(N); this.closed = new Uint32Array(N); this.searchId = 0;
    this.heap = new Heap();
    this.searches = 0;
    const b = world.b;
    // floors (low slabs such as sidewalks) raise the walking height
    for (let k = 0; k < world.n; k++) {
      const i = k * 6; if (b[i + 4] > 0.5 || b[i + 4] <= 0) continue;
      this._each(b[i], b[i + 2], b[i + 3], b[i + 5], 0, (c) => { if (b[i + 4] > this.floor[c]) this.floor[c] = b[i + 4]; });
    }
    // anything taller blocks
    for (let k = 0; k < world.n; k++) {
      const i = k * 6; if (b[i + 4] <= 0.5 || b[i + 1] >= 1.7) continue;
      this._each(b[i], b[i + 2], b[i + 3], b[i + 5], agentRadius, (c) => { this.walk[c] = 0; });
    }
    for (let x = 0; x < this.w; x++) { this.walk[x] = 0; this.walk[(this.h - 1) * this.w + x] = 0; }
    for (let z = 0; z < this.h; z++) { this.walk[z * this.w] = 0; this.walk[z * this.w + this.w - 1] = 0; }
  }

  _each(x0, z0, x1, z1, inflate, fn) {
    // cells whose centres fall inside the (inflated) rectangle
    const cx0 = Math.max(0, Math.ceil(x0 - inflate - this.minX - 0.5)), cx1 = Math.min(this.w - 1, Math.floor(x1 + inflate - this.minX - 0.5));
    const cz0 = Math.max(0, Math.ceil(z0 - inflate - this.minZ - 0.5)), cz1 = Math.min(this.h - 1, Math.floor(z1 + inflate - this.minZ - 0.5));
    for (let z = cz0; z <= cz1; z++) for (let x = cx0; x <= cx1; x++) fn(z * this.w + x);
  }

  // Keep only the region connected to a known-good seed, so nothing paths into sealed pockets.
  keepConnected(seedX, seedZ) {
    const start = this.cellAt(seedX, seedZ);
    const seen = new Uint8Array(this.walk.length); const stack = [start]; seen[start] = 1;
    const w = this.w;
    while (stack.length) {
      const c = stack.pop(); const x = c % w;
      const nb = [c - w, c + w, x > 0 ? c - 1 : -1, x < w - 1 ? c + 1 : -1];
      for (const n of nb) if (n >= 0 && n < seen.length && !seen[n] && this.walk[n]) { seen[n] = 1; stack.push(n); }
    }
    for (let i = 0; i < seen.length; i++) if (!seen[i]) this.walk[i] = 0;
  }

  cellAt(x, z) {
    const cx = Math.min(this.w - 1, Math.max(0, Math.floor(x - this.minX)));
    const cz = Math.min(this.h - 1, Math.max(0, Math.floor(z - this.minZ)));
    return cz * this.w + cx;
  }
  cx(c) { return this.minX + (c % this.w) + 0.5; }
  cz(c) { return this.minZ + Math.floor(c / this.w) + 0.5; }
  isWalkable(x, z) {
    if (x < this.minX || z < this.minZ || x >= this.minX + this.w || z >= this.minZ + this.h) return false;
    return this.walk[this.cellAt(x, z)] === 1;
  }
  floorAt(x, z) { return this.floor[this.cellAt(x, z)]; }

  // Nearest walkable cell centre within maxR cells (spiral search). Returns {x,z} or null.
  nearest(x, z, maxR = 8) {
    const c = this.cellAt(x, z);
    if (this.walk[c]) return { x: this.cx(c), z: this.cz(c) };
    const cx0 = c % this.w, cz0 = Math.floor(c / this.w);
    let best = -1, bestD = 1e9;
    for (let r = 1; r <= maxR && best < 0; r++) {
      for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
        const nx = cx0 + dx, nz = cz0 + dz;
        if (nx < 0 || nz < 0 || nx >= this.w || nz >= this.h) continue;
        const n = nz * this.w + nx;
        if (this.walk[n]) { const d = dx * dx + dz * dz; if (d < bestD) { bestD = d; best = n; } }
      }
    }
    return best < 0 ? null : { x: this.cx(best), z: this.cz(best) };
  }

  lineWalkable(x0, z0, x1, z1) {
    const dx = x1 - x0, dz = z1 - z0; const len = Math.hypot(dx, dz);
    const steps = Math.ceil(len / 0.4);
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      if (!this.isWalkable(x0 + dx * t, z0 + dz * t)) return false;
    }
    return true;
  }

  randomNear(x, z, rMin, rMax, tries = 12) {
    for (let i = 0; i < tries; i++) {
      const a = Math.random() * Math.PI * 2, r = rMin + Math.random() * (rMax - rMin);
      const px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
      if (this.isWalkable(px, pz)) return { x: px, z: pz };
    }
    return null;
  }

  // A* from (sx,sz) to (tx,tz). Returns smoothed waypoints [{x,z}...] (may be partial) or null.
  findPath(sx, sz, tx, tz, maxExpand = 9000) {
    const s = this.nearest(sx, sz, 4), t = this.nearest(tx, tz, 10);
    if (!s || !t) return null;
    const w = this.w, h = this.h, walk = this.walk, g = this.g, parent = this.parent, stamp = this.stamp, closed = this.closed;
    const start = this.cellAt(s.x, s.z), goal = this.cellAt(t.x, t.z);
    if (start === goal) return [{ x: tx, z: tz }];
    const id = ++this.searchId; this.searches++;
    const heap = this.heap; heap.clear();
    const gx = goal % w, gz = (goal / w) | 0;
    const heur = (c) => { const dx = Math.abs((c % w) - gx), dz = Math.abs(((c / w) | 0) - gz); return (dx + dz) + (SQRT2 - 2) * Math.min(dx, dz); };
    g[start] = 0; parent[start] = -1; stamp[start] = id; heap.push(start, heur(start));
    let bestNode = start, bestH = heur(start), expanded = 0, found = false;
    while (heap.size) {
      const c = heap.pop();
      if (closed[c] === id) continue; closed[c] = id;
      if (c === goal) { found = true; break; }
      if (++expanded > maxExpand) break;
      const x = c % w, z = (c / w) | 0, gc = g[c];
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dz) continue;
        const nx = x + dx, nz = z + dz; if (nx < 0 || nz < 0 || nx >= w || nz >= h) continue;
        const n = nz * w + nx; if (!walk[n] || closed[n] === id) continue;
        if (dx && dz && (!walk[z * w + nx] || !walk[nz * w + x])) continue; // no corner cutting
        const ng = gc + (dx && dz ? SQRT2 : 1);
        if (stamp[n] !== id || ng < g[n]) {
          g[n] = ng; parent[n] = c; stamp[n] = id; const hh = heur(n);
          if (hh < bestH) { bestH = hh; bestNode = n; }
          heap.push(n, ng + hh);
        }
      }
    }
    let node = found ? goal : bestNode; const cells = [];
    while (node !== -1) { cells.push(node); node = parent[node]; }
    cells.reverse();
    // string pulling
    const pts = cells.map((c) => ({ x: this.cx(c), z: this.cz(c) }));
    if (found && this.isWalkable(tx, tz)) pts[pts.length - 1] = { x: tx, z: tz };
    const out = []; let anchor = { x: sx, z: sz }; let i = 0;
    while (i < pts.length) {
      let j = Math.min(pts.length - 1, i + 40);
      while (j > i && !this.lineWalkable(anchor.x, anchor.z, pts[j].x, pts[j].z)) j--;
      out.push(pts[j]); anchor = pts[j]; i = j + 1;
    }
    return out;
  }
}
