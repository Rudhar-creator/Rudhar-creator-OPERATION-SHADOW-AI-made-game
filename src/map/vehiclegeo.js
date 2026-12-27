// Geometry kit for the vehicles: a small multi-material mesh builder (chamfer-shaded boxes, tubes,
// lathes, wheels) plus a loft that turns a table of body sections into a smooth shell with wheel
// arches and per-panel materials. Vehicles are built once in their local frame and cached.
import * as THREE from 'three';

const _v = new THREE.Vector3(), _n = new THREE.Vector3(), _s = new THREE.Vector3(), _e = new THREE.Euler(), _q = new THREE.Quaternion(), _c = new THREE.Color();
const W3 = [0, 0, 0], SIDES = [1, -1];
export const UVS = 0.5;            // texture repeats per metre on generated surfaces (camo tiles at 2 m)
export const WHITE = [1, 1, 1];
export const grey = (k) => [k, k, k];
export const rgb = (hex, k = 1) => { _c.set(hex); return [_c.r * k, _c.g * k, _c.b * k]; }; // sRGB hex -> linear multipliers

// Rounded polygon from keys [x, y, n, r, sub, bow]: a corner fillet in n steps (0 = sharp) reaching r along each
// side, then the straight to the next key split in `sub` pieces and bowed outwards (to the right of travel) by `bow`.
// The point count depends only on n and sub, so sections with the same key layout loft into a regular grid.
export function roundPoly(keys) {
  const pts = [], K = keys.length, A = [], B = [];
  for (let k = 0; k < K; k++) {
    const key = keys[k], n = key[2] || 0;
    if (!n || k === 0 || k === K - 1) { A.push(key); B.push(null); continue; }
    const p = keys[k - 1], q = keys[k + 1], ax = p[0] - key[0], ay = p[1] - key[1], bx = q[0] - key[0], by = q[1] - key[1];
    const la = Math.hypot(ax, ay), lb = Math.hypot(bx, by), t = Math.min(key[3] || 0, la * 0.45, lb * 0.45);
    const ia = la > 1e-9 ? t / la : 0, ib = lb > 1e-9 ? t / lb : 0;
    A.push([key[0] + ax * ia, key[1] + ay * ia]); B.push([key[0] + bx * ib, key[1] + by * ib]);
  }
  for (let k = 0; k < K; k++) {
    const key = keys[k], n = key[2] || 0, a = A[k], b = B[k];
    if (b) for (let s = 0; s <= n; s++) { const u = s / n, w = 1 - u; pts.push([w * w * a[0] + 2 * u * w * key[0] + u * u * b[0], w * w * a[1] + 2 * u * w * key[1] + u * u * b[1]]); }
    else pts.push([a[0], a[1]]);
    if (k === K - 1) break;
    const sub = key[4] || 1, bow = key[5] || 0, e = b || a, f = A[k + 1], dx = f[0] - e[0], dy = f[1] - e[1], l = Math.hypot(dx, dy) || 1;
    for (let s = 1; s < sub; s++) { const u = s / sub, o = bow * 4 * u * (1 - u); pts.push([e[0] + dx * u + dy / l * o, e[1] + dy * u - dx / l * o]); }
  }
  return pts;
}
// One code per row of quads of a section: 2k inside the fillet of key k, 2k+1 on the straight after key k.
export function spanCodes(keys) {
  const out = [], K = keys.length;
  for (let k = 0; k < K - 1; k++) {
    const n = k ? keys[k][2] || 0 : 0;
    for (let s = 0; s < n; s++) out.push(2 * k);
    for (let s = 0; s < (keys[k][4] || 1); s++) out.push(2 * k + 1);
  }
  return out;
}
// x of the body side at height y (searches from the top so the floor never answers)
export function secX(pts, y) {
  for (let j = pts.length - 2; j >= 0; j--) { const a = pts[j], b = pts[j + 1]; if (b[1] > a[1] + 1e-6 && y >= a[1] - 1e-6 && y <= b[1]) return a[0] + (b[0] - a[0]) * Math.max(0, y - a[1]) / (b[1] - a[1]); }
  let m = 0; for (const p of pts) m = Math.max(m, p[0]); return m;
}

// Station list for a loft: `hard` values always exist, o.crease ones are doubled (shading break), o.ends [[z, dir, r]]
// get quarter-round steps, o.fine [[z0, z1, step]] are dense zones (wheel arches) and the rest is filled to o.dz.
export function stations(hard, o = {}) {
  const out = [], add = (z, tol) => { for (const q of out) if (Math.abs(q - z) < tol) return; out.push(z); };
  for (const z of hard) add(z, 1e-4);
  for (const [z, dir, r] of o.ends || []) for (const a of [30, 60, 90]) add(z + dir * r * (1 - Math.cos(a * Math.PI / 180)), 0.012);
  for (const [z0, z1, st] of o.fine || []) { const n = Math.ceil((z1 - z0) / st); for (let k = 0; k <= n; k++) add(z0 + (z1 - z0) * k / n, st * 0.45); }
  out.sort((a, b) => a - b);
  const res = [], dz = o.dz || 0.3, cr = o.crease || [];
  for (let i = 0; i < out.length; i++) {
    res.push(out[i]); if (cr.some((c) => Math.abs(c - out[i]) < 1e-4)) res.push(out[i]);
    if (i + 1 < out.length) { const gap = out[i + 1] - out[i], n = Math.ceil(gap / dz - 1e-6); for (let k = 1; k < n; k++) res.push(out[i] + gap * k / n); }
  }
  return res;
}

// Section function for a body shell from a table of rows [z, yb, y2, x2, y3, x3, y4, x4, y5], linear in between.
// Half section keys: floor centre (0,yb) - sill (x2-in, yb) - K2 (x2,y2) - K3 (x3,y3) - K4 (x4,y4) - top centre (0,y5).
// Span codes therefore are: 1 floor, 2 sill roll, 3 lower side, 4 K2 roll, 5 K2-K3, 6 K3 roll, 7 K3-K4, 8 K4 roll, 9 top.
// o: { sill: [inset, n, r], k2: [n, r], k3: [n, r], k4: [n, r], sub: [floor, side, mid, upper, top], bow: [side, upper],
//      ends: [[z, dir, rPlan, rTop, rBottom]] } rounds the nose and tail off in plan and in profile.
export function shellSec(T, o) {
  const sill = o.sill || [0.03, 2, 0.05], k2 = o.k2 || [0, 0], k3 = o.k3 || [0, 0], k4 = o.k4 || [2, 0.05], sub = o.sub || [1, 4, 1, 1, 2], bow = o.bow || [0, 0];
  return (z) => {
    let i = 0; while (i < T.length - 2 && z > T[i + 1][0]) i++;
    const a = T[i], b = T[i + 1], u = Math.min(1, Math.max(0, (z - a[0]) / (b[0] - a[0] || 1))), L = (k) => a[k] + (b[k] - a[k]) * u;
    let yb = L(1), y2 = L(2), x2 = L(3), y3 = L(4), x3 = L(5), y4 = L(6), x4 = L(7), y5 = L(8), x1 = x2 - sill[0];
    for (const e of o.ends || []) {
      const d = Math.max(0, (z - e[0]) * e[1]), ins = (r) => (d < r ? r - Math.sqrt(Math.max(0, r * r - (r - d) * (r - d))) : 0);
      const f = Math.max(0.05, 1 - ins(e[2]) / x2), it = ins(e[3]), h = y5 - yb || 1, dn = (y) => y - it * Math.min(1, Math.max(0, (y - yb) / h)) ** 2;
      x1 *= f; x2 *= f; x3 *= f; x4 *= f; y2 = dn(y2); y3 = dn(y3); y4 = dn(y4); y5 = dn(y5); yb += ins(e[4]);
    }
    return [[0, yb, 0, 0, sub[0]], [x1, yb, sill[1], sill[2], sub[1], bow[0]], [x2, y2, k2[0], k2[1], sub[2]], [x3, y3, k3[0], k3[1], sub[3], bow[1]], [x4, y4, k4[0], k4[1], sub[4], (y5 - y4) / 4], [0, y5]];
  };
}

export class Geo {
  constructor() { this.b = new Map(); this.m = new THREE.Matrix4(); this.nm = new THREE.Matrix3(); this.base = null; this.stack = []; this.gr = null; }
  // parent frame for everything that follows (nests); pop() returns to the previous one
  push(x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
    this.stack.push(this.base); _e.set(rx, ry, rz, 'YXZ');
    const m = new THREE.Matrix4().compose(_v.set(x, y, z), _q.setFromEuler(_e), _s.set(sx, sy, sz));
    this.base = this.base ? m.premultiply(this.base) : m; return this.at();
  }
  pop() { this.base = this.stack.pop() || null; return this.at(); }
  // placement of the next primitives inside the current frame (YXZ rotation order, like the batch)
  at(x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
    _e.set(rx, ry, rz, 'YXZ'); this.m.compose(_v.set(x, y, z), _q.setFromEuler(_e), _s.set(sx, sy, sz));
    if (this.base) this.m.premultiply(this.base);
    this.nm.getNormalMatrix(this.m); return this;
  }
  bk(mat) { let b = this.b.get(mat); if (!b) this.b.set(mat, b = { p: [], n: [], u: [], c: [], i: [], k: 0, tinted: false }); return b; }
  vert(b, x, y, z, nx, ny, nz, u = 0, w = 0, c = WHITE) {
    _v.set(x, y, z).applyMatrix4(this.m); _n.set(nx, ny, nz).applyMatrix3(this.nm).normalize();
    b.p.push(_v.x, _v.y, _v.z); b.n.push(_n.x, _n.y, _n.z); b.u.push(u, w);
    const gr = this.gr; // road grime: [y0, y1, k] darkens everything towards the ground while it is set
    if (gr && _v.y < gr[1]) { const t = Math.max(0, (_v.y - gr[0]) / (gr[1] - gr[0])), k = gr[2] + (1 - gr[2]) * t * t * (3 - 2 * t); b.c.push(c[0] * k, c[1] * k, c[2] * k); b.tinted = true; }
    else { b.c.push(c[0], c[1], c[2]); if (c !== WHITE) b.tinted = true; }
    return b.k++;
  }
  // flat polygon, points counter-clockwise seen from outside
  poly(mat, pts, c = WHITE, two = false) {
    const b = this.bk(mat); let nx = 0, ny = 0, nz = 0;
    for (let i = 0; i < pts.length; i++) { const p = pts[i], q = pts[(i + 1) % pts.length]; nx += (p[1] - q[1]) * (p[2] + q[2]); ny += (p[2] - q[2]) * (p[0] + q[0]); nz += (p[0] - q[0]) * (p[1] + q[1]); }
    const l = Math.hypot(nx, ny, nz); if (l < 1e-10) return; nx /= l; ny /= l; nz /= l;
    const ax = Math.abs(nx), ay = Math.abs(ny), az = Math.abs(nz), ux = ax >= ay && ax >= az, vy = !ux && ay >= az;
    for (let side = 0; side < (two ? 2 : 1); side++) {
      const s = side ? -1 : 1, base = b.k;
      for (const p of pts) this.vert(b, p[0], p[1], p[2], nx * s, ny * s, nz * s, (ux ? p[2] : p[0]) * UVS, (vy ? p[2] : p[1]) * UVS, c);
      for (let k = 1; k + 1 < pts.length; k++) side ? b.i.push(base, base + k + 1, base + k) : b.i.push(base, base + k, base + k + 1);
    }
  }
  // Convex side profile [[z, y, halfWidth?], ...] swept across the width, flat shaded: slabs, wedges, armour plates
  prism(mat, prof, hw, c = WHITE, x = 0) {
    const n = prof.length; let nx = 0;
    for (let i = 0; i < n; i++) { const p = prof[i], q = prof[(i + 1) % n]; nx += (p[1] - q[1]) * (p[0] + q[0]); }
    const P = nx < 0 ? prof.slice().reverse() : prof, H = (p) => (p[2] === undefined ? hw : p[2]);
    this.poly(mat, P.map((p) => [x + H(p), p[1], p[0]]), c); this.poly(mat, P.map((p) => [x - H(p), p[1], p[0]]).reverse(), c);
    for (let i = 0; i < n; i++) { const p = P[i], q = P[(i + 1) % n]; this.poly(mat, [[x + H(p), p[1], p[0]], [x - H(p), p[1], p[0]], [x - H(q), q[1], q[0]], [x + H(q), q[1], q[0]]], c); }
  }
  // Box whose edges are chamfered by `bev` and shaded as if rounded (face normals kept, the chamfers blend them).
  // c2 tints the bottom vertices (grime gradient). 44 triangles, or 12 with bev = 0.
  box(mat, cx, cy, cz, w, h, d, bev = 0.012, c = WHITE, c2 = null) {
    const b = this.bk(mat), H = [w / 2, h / 2, d / 2], C = [cx, cy, cz], P = [], base = b.k;
    bev = Math.max(0, Math.min(bev, H[0] * 0.5, H[1] * 0.5, H[2] * 0.5));
    const id = (a, s, sb, sc) => a * 8 + (s > 0 ? 4 : 0) + (sb > 0 ? 2 : 0) + (sc > 0 ? 1 : 0);
    for (let a = 0; a < 3; a++) for (const s of [-1, 1]) for (const sb of [-1, 1]) for (const sc of [-1, 1]) {
      const p = [0, 0, 0], nr = [0, 0, 0], bb = (a + 1) % 3, cc = (a + 2) % 3;
      p[a] = s * H[a]; p[bb] = sb * (H[bb] - bev); p[cc] = sc * (H[cc] - bev); nr[a] = s; P.push(p);
      this.vert(b, C[0] + p[0], C[1] + p[1], C[2] + p[2], nr[0], nr[1], nr[2], p[bb] * UVS, p[cc] * UVS, c2 && p[1] < 0 ? c2 : c);
    }
    const face = (ids) => { // wound so it points away from the box centre
      const p0 = P[ids[0]], p1 = P[ids[1]], p2 = P[ids[2]], ux = p1[0] - p0[0], uy = p1[1] - p0[1], uz = p1[2] - p0[2], vx = p2[0] - p0[0], vy = p2[1] - p0[1], vz = p2[2] - p0[2];
      let mx = 0, my = 0, mz = 0; for (const i of ids) { mx += P[i][0]; my += P[i][1]; mz += P[i][2]; }
      const flip = (uy * vz - uz * vy) * mx + (uz * vx - ux * vz) * my + (ux * vy - uy * vx) * mz < 0;
      for (let k = 1; k + 1 < ids.length; k++) flip ? b.i.push(base + ids[0], base + ids[k + 1], base + ids[k]) : b.i.push(base + ids[0], base + ids[k], base + ids[k + 1]);
    };
    for (let a = 0; a < 3; a++) for (const s of [-1, 1]) {
      face([id(a, s, -1, -1), id(a, s, 1, -1), id(a, s, 1, 1), id(a, s, -1, 1)]);
      if (bev > 0) for (const sb of [-1, 1]) face([id(a, s, sb, -1), id(a, s, sb, 1), id((a + 1) % 3, sb, 1, s), id((a + 1) % 3, sb, -1, s)]);
    }
    if (bev > 0) for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) face([id(0, sx, sy, sz), id(1, sy, sz, sx), id(2, sz, sx, sy)]);
  }
  // Round tube along a polyline; r is one radius or one per point. caps: 1 start, 2 end, 3 both.
  tube(mat, pts, r, seg = 8, c = WHITE, caps = 3) {
    const b = this.bk(mat), n = pts.length, R = (i) => (r.length ? r[i] : r), rings = [], T = [];
    for (let i = 0; i < n; i++) { const a = pts[Math.max(0, i - 1)], d = pts[Math.min(n - 1, i + 1)], x = d[0] - a[0], y = d[1] - a[1], z = d[2] - a[2], l = Math.hypot(x, y, z) || 1; T.push([x / l, y / l, z / l]); }
    let N = Math.abs(T[0][1]) < 0.9 ? [0, 1, 0] : [1, 0, 0], v = 0; const F = [];
    for (let i = 0; i < n; i++) {
      const t = T[i], p = pts[i], dd = N[0] * t[0] + N[1] * t[1] + N[2] * t[2]; let nx = N[0] - dd * t[0], ny = N[1] - dd * t[1], nz = N[2] - dd * t[2]; const l = Math.hypot(nx, ny, nz) || 1;
      N = [nx / l, ny / l, nz / l]; const B = [t[1] * N[2] - t[2] * N[1], t[2] * N[0] - t[0] * N[2], t[0] * N[1] - t[1] * N[0]]; F.push([N, B]);
      if (i) v += Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1], p[2] - pts[i - 1][2]) * UVS;
      const ring = [];
      for (let k = 0; k <= seg; k++) { const a = k / seg * Math.PI * 2, cs = Math.cos(a), sn = Math.sin(a), dx = N[0] * cs + B[0] * sn, dy = N[1] * cs + B[1] * sn, dz = N[2] * cs + B[2] * sn; ring.push(this.vert(b, p[0] + dx * R(i), p[1] + dy * R(i), p[2] + dz * R(i), dx, dy, dz, k / seg, v, c)); }
      rings.push(ring);
    }
    for (let i = 0; i < n - 1; i++) for (let k = 0; k < seg; k++) b.i.push(rings[i][k], rings[i][k + 1], rings[i + 1][k + 1], rings[i][k], rings[i + 1][k + 1], rings[i + 1][k]);
    for (const [flag, i, s] of [[1, 0, -1], [2, n - 1, 1]]) if (caps & flag && R(i) > 0) {
      const t = T[i], p = pts[i], [Nn, B] = F[i], c0 = this.vert(b, p[0], p[1], p[2], t[0] * s, t[1] * s, t[2] * s, 0.5, 0.5, c), base = b.k;
      for (let k = 0; k < seg; k++) { const a = k / seg * Math.PI * 2, cs = Math.cos(a) * R(i), sn = Math.sin(a) * R(i); this.vert(b, p[0] + Nn[0] * cs + B[0] * sn, p[1] + Nn[1] * cs + B[1] * sn, p[2] + Nn[2] * cs + B[2] * sn, t[0] * s, t[1] * s, t[2] * s, 0.5, 0.5, c); }
      for (let k = 0; k < seg; k++) { const k1 = (k + 1) % seg; s > 0 ? b.i.push(c0, base + k, base + k1) : b.i.push(c0, base + k1, base + k); }
    }
  }
  // Profile [[x, radius], ...] turned around the local X axis. The solid lies to the right of the direction of travel
  // (over the top towards +x, down the +x face); repeat a point for a hard edge.
  lathe(mat, prof, seg = 16, c = WHITE) {
    const b = this.bk(mat), n = prof.length, nr = [], rows = [];
    for (let k = 0; k < n; k++) {
      let nx = 0, ny = 0;
      for (const [p, q] of [[prof[k - 1], prof[k]], [prof[k], prof[k + 1]]]) if (p && q) { nx -= q[1] - p[1]; ny += q[0] - p[0]; }
      const l = Math.hypot(nx, ny) || 1; nr.push([nx / l, ny / l]);
    }
    let v = 0;
    for (let k = 0; k < n; k++) {
      if (k) v += Math.hypot(prof[k][0] - prof[k - 1][0], prof[k][1] - prof[k - 1][1]) * UVS;
      const row = [], [x, r] = prof[k];
      for (let j = 0; j <= seg; j++) { const a = j / seg * Math.PI * 2, cs = Math.cos(a), sn = Math.sin(a); row.push(this.vert(b, x, r * cs, r * sn, nr[k][0], nr[k][1] * cs, nr[k][1] * sn, j / seg * 4, v, c)); }
      rows.push(row);
    }
    for (let k = 0; k < n - 1; k++) {
      if (Math.hypot(prof[k + 1][0] - prof[k][0], prof[k + 1][1] - prof[k][1]) < 1e-7) continue;
      for (let j = 0; j < seg; j++) {
        if (prof[k][1] > 1e-7) b.i.push(rows[k][j], rows[k][j + 1], rows[k + 1][j + 1]);
        if (prof[k + 1][1] > 1e-7) b.i.push(rows[k][j], rows[k + 1][j + 1], rows[k + 1][j]);
      }
    }
  }

  // Loft along Z through half sections (x >= 0, floor centre -> side -> top centre), mirrored in X, smooth normals.
  // o: { zs, sec(z) -> keys for roundPoly, mat(code, z, j, side) -> name | [name, colour, doubleSided] | null,
  //      arches: [{ z, y, r, y0 }] wheel cut-outs (y0 = floor height there), caps: 1 front | 2 back,
  //      grime: [y0, y1, k] darkening towards the ground, warp(p, side) vertex displacement (dents) }
  loft(o) {
    const zs = o.zs, N = zs.length, codes = spanCodes(o.sec(zs[0])), S = zs.map((z) => roundPoly(o.sec(z))), M = S[0].length;
    const P = new Float64Array(N * M * 3), V = new Float64Array(N * M), cl = new Uint8Array(N * M), Nn = new Float64Array(N * M * 3), skip = new Uint8Array(N * M);
    for (let i = 0; i < N; i++) {
      let len = 0;
      for (let j = 0; j < M; j++) { const p = S[i][j], q = (i * M + j) * 3; if (j) len += Math.hypot(p[0] - S[i][j - 1][0], p[1] - S[i][j - 1][1]); P[q] = p[0]; P[q + 1] = p[1]; P[q + 2] = zs[i]; V[i * M + j] = len * UVS; }
    }
    // wheel arches: every vertex inside an arch circle slides out to the circle along a ray from the arch floor point
    for (const a of o.arches || []) for (let i = 0; i < N; i++) {
      const dz = zs[i] - a.z; if (Math.abs(dz) >= a.r) continue;
      for (let j = 0; j < M; j++) {
        const q = (i * M + j) * 3, y = P[q + 1], dy = y - a.y; if (dz * dz + dy * dy >= a.r * a.r) continue;
        let rz = dz, ry = Math.max(0, y - a.y0); const rl = Math.hypot(rz, ry); if (rl < 1e-6) { rz = 0; ry = 1; } else { rz /= rl; ry /= rl; }
        const oy = a.y0 - a.y, od = oy * ry, t = -od + Math.sqrt(Math.max(0, od * od - oy * oy + a.r * a.r)), nz = a.z + rz * t, ny = a.y0 + ry * t;
        P[q] = secX(roundPoly(o.sec(nz)), ny); P[q + 1] = ny; P[q + 2] = nz; cl[i * M + j] = 1;
      }
    }
    for (let i = 0; i < N - 1; i++) for (let j = 0; j < M - 1; j++) {
      const a = i * M + j, b2 = a + M, c = b2 + 1, d = a + 1;
      if (zs[i + 1] - zs[i] < 1e-7 || (cl[a] && cl[b2] && cl[c] && cl[d])) { skip[a] = 1; continue; }
      const ux = P[d * 3] - P[b2 * 3], uy = P[d * 3 + 1] - P[b2 * 3 + 1], uz = P[d * 3 + 2] - P[b2 * 3 + 2], vx = P[c * 3] - P[a * 3], vy = P[c * 3 + 1] - P[a * 3 + 1], vz = P[c * 3 + 2] - P[a * 3 + 2];
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      for (const k of [a, b2, c, d]) { Nn[k * 3] += nx; Nn[k * 3 + 1] += ny; Nn[k * 3 + 2] += nz; }
    }
    for (let k = 0; k < N * M; k++) {
      const q = k * 3, j = k % M; if ((j === 0 || j === M - 1) && Math.abs(P[q]) < 1e-6) Nn[q] = 0; // no crease on the centre line
      const l = Math.hypot(Nn[q], Nn[q + 1], Nn[q + 2]); if (l < 1e-12) { Nn[q] = 0; Nn[q + 1] = 1; Nn[q + 2] = 0; } else { Nn[q] /= l; Nn[q + 1] /= l; Nn[q + 2] /= l; }
    }
    const gr = o.grime, shade = (y) => { if (!gr) return 1; const t = Math.min(1, Math.max(0, (y - gr[0]) / (gr[1] - gr[0]))); return gr[2] + (1 - gr[2]) * t * t * (3 - 2 * t); };
    const tone = (c, g) => (g === 1 ? c : [c[0] * g, c[1] * g, c[2] * g]);
    const cid = new Map(), maps = new Map(), colId = (c) => { let k = cid.get(c); if (k === undefined) cid.set(c, k = cid.size); return k; };
    const vtx = (b, lm, k, sg, c, flip) => {
      const key = ((k * 2 + (sg < 0 ? 1 : 0)) * 2 + flip) * 1024 + colId(c); let id = lm.get(key);
      if (id === undefined) {
        const q = k * 3, f = flip ? -1 : 1; W3[0] = sg * P[q]; W3[1] = P[q + 1]; W3[2] = P[q + 2]; if (o.warp) o.warp(W3, sg);
        id = this.vert(b, W3[0], W3[1], W3[2], f * sg * Nn[q], f * Nn[q + 1], f * Nn[q + 2], P[q + 2] * UVS, V[k], tone(c, shade(P[q + 1]))); lm.set(key, id);
      }
      return id;
    };
    for (let i = 0; i < N - 1; i++) for (let j = 0; j < M - 1; j++) {
      const a = i * M + j; if (skip[a]) continue;
      const zm = (zs[i] + zs[i + 1]) / 2, b2 = a + M, c = b2 + 1, d = a + 1;
      for (const sg of SIDES) {
        const r = o.mat(codes[j], zm, j, sg); if (!r) continue;
        const str = typeof r === 'string', mat = str ? r : r[0], col = (!str && r[1]) || WHITE, b = this.bk(mat);
        let lm = maps.get(b); if (!lm) maps.set(b, lm = new Map());
        for (let flip = 0; flip < (!str && r[2] ? 2 : 1); flip++) {
          const A = vtx(b, lm, a, sg, col, flip), B = vtx(b, lm, b2, sg, col, flip), C = vtx(b, lm, c, sg, col, flip), D = vtx(b, lm, d, sg, col, flip);
          if ((sg > 0) !== !!flip) b.i.push(A, D, C, A, C, B); else b.i.push(A, C, D, A, B, C);
        }
      }
    }
    for (const [flag, i, dir] of [[1, 0, -1], [2, N - 1, 1]]) if ((o.caps || 0) & flag) for (let j = 0; j < M - 1; j++) {
      const r = o.mat(codes[j], zs[i] - dir * 1e-3, j, 0); if (!r) continue;
      const str = typeof r === 'string', a = (i * M + j) * 3, d = a + 3, col = tone((!str && r[1]) || WHITE, shade((P[a + 1] + P[d + 1]) / 2));
      const pa = [P[a], P[a + 1], P[a + 2]], pb = [P[d], P[d + 1], P[d + 2]], pa2 = [-P[a], P[a + 1], P[a + 2]], pb2 = [-P[d], P[d + 1], P[d + 2]];
      this.poly(str ? r : r[0], dir > 0 ? [pa, pb, pb2, pa2] : [pa, pa2, pb2, pb], col);
    }
  }
  // Dark wheel house behind an arch cut by loft(): tunnel strip plus back wall, on both sides
  liner(mat, sec, a, depth = 0.32, c = WHITE, seg = 12) {
    const b = this.bk(mat), a0 = Math.asin(Math.max(-1, Math.min(1, (a.y0 - a.y) / a.r))), xi = secX(roundPoly(sec(a.z)), a.y) - depth;
    for (const sg of SIDES) {
      const o = [], n = [];
      for (let k = 0; k <= seg; k++) {
        const t = a0 + (Math.PI - 2 * a0) * k / seg, cs = Math.cos(t), sn = Math.sin(t), z = a.z + cs * a.r, y = a.y + sn * a.r, xo = secX(roundPoly(sec(z)), y) - 0.002;
        o.push(this.vert(b, sg * xo, y, z, 0, -sn, -cs, k / seg, 0, c)); n.push(this.vert(b, sg * xi, y, z, 0, -sn, -cs, k / seg, depth * UVS, c));
      }
      for (let k = 0; k < seg; k++) sg > 0 ? b.i.push(o[k], n[k + 1], o[k + 1], o[k], n[k], n[k + 1]) : b.i.push(o[k], o[k + 1], n[k + 1], o[k], n[k + 1], n[k]);
      const c0 = this.vert(b, sg * xi, a.y0, a.z, sg, 0, 0, 0.5, 0.5, c), base = b.k;
      for (let k = 0; k <= seg; k++) { const t = a0 + (Math.PI - 2 * a0) * k / seg; this.vert(b, sg * xi, a.y + Math.sin(t) * a.r, a.z + Math.cos(t) * a.r, sg, 0, 0, 0.5, 0.5, c); }
      for (let k = 0; k < seg; k++) sg > 0 ? b.i.push(c0, base + k + 1, base + k) : b.i.push(c0, base + k, base + k + 1);
    }
  }
  // Patch lying on the body side, `off` proud of it (seams, stripes, chequers). col(iz, iy, side) -> colour, or null to
  // leave that cell out; sides: 0 both, 1 right only, -1 left only.
  sideStrip(mat, sec, z0, z1, y0, y1, nz = 1, ny = 1, off = 0.004, col = null, sides = 0) {
    const b = this.bk(mat), G = [];
    for (let i = 0; i <= nz; i++) {
      const z = z0 + (z1 - z0) * i / nz, p = roundPoly(sec(z)), row = [];
      for (let j = 0; j <= ny; j++) { const y = y0 + (y1 - y0) * j / ny, x = secX(p, y), sl = secX(p, y + 0.02) - secX(p, y - 0.02), l = Math.hypot(0.04, sl); row.push([x + off, y, z, 0.04 / l, -sl / l]); }
      G.push(row);
    }
    for (const sg of sides ? [sides] : SIDES) for (let i = 0; i < nz; i++) for (let j = 0; j < ny; j++) {
      const c = col ? col(i, j, sg) : WHITE; if (!c) continue;
      const q = [G[i][j], G[i + 1][j], G[i + 1][j + 1], G[i][j + 1]].map((p) => this.vert(b, sg * p[0], p[1], p[2], sg * p[3], p[4], 0, p[2] * UVS, p[1] * UVS, c));
      sg > 0 ? b.i.push(q[0], q[3], q[2], q[0], q[2], q[1]) : b.i.push(q[0], q[1], q[2], q[0], q[2], q[3]);
    }
  }
  // Wheel with the axle on X and its outer face towards `side` (+1 right, -1 left).
  // s: { r, w, rim (radius), style: 'alloy' | 'steel' | 'mil' | 'bare', seg, tyre, metal, hub, dark, tc, mc, sy (squash),
  //      dish (how deep the rim face sits), lugs (number of off-road tread blocks) }
  wheel(x, y, z, side, s) {
    const r = s.r, h = s.w / 2, rr = s.rim || r * 0.63, seg = s.seg || 20, metal = s.metal || 'p_silver', mc = s.mc || WHITE, dark = s.dark || 'plastic_black';
    const d = s.dish || 0.09, sh = Math.min(0.06, s.w * 0.22), tyre = s.tyre || 'tire', tc = s.tc || WHITE, gr = this.gr;
    this.gr = null; this.push(x, y, z, 0, side > 0 ? 0 : Math.PI, 0, 1, s.sy || 1, 1);
    // closed back, tread with rounded shoulders, bulged side wall down to the bead
    this.lathe(tyre, [[-h, 0], [-h, r - sh], [-h, r - sh], [-h + sh * 0.35, r - sh * 0.3], [-h + sh, r], [h - sh, r], [h - sh * 0.35, r - sh * 0.3], [h, r - sh],
      [h + 0.012, (r + rr) * 0.5 + 0.012], [h, rr + 0.022], [h - 0.012, rr + 0.004]], seg, tc);
    for (let k = 0; k < (s.lugs || 0); k++) { this.at((k & 1 ? 1 : -1) * h * 0.52, 0, 0, k / s.lugs * Math.PI * 2); this.box(tyre, 0, r, 0, h * 0.9, 0.03, r * 0.17, 0, tc); }
    this.at();
    if (s.style === 'alloy') {
      this.lathe(metal, [[h + 0.004, rr + 0.01], [h + 0.004, rr - 0.008], [h + 0.004, rr - 0.008], [h - d, rr - 0.03]], seg, mc);          // lip and barrel
      this.lathe(dark, [[h - d, rr - 0.03], [h - d, 0]], seg, grey(0.5));
      this.lathe('steel', [[h - d + 0.012, rr * 0.8], [h - d + 0.012, rr * 0.34]], seg);                                                   // brake disc
      for (let k = 0; k < 5; k++) { this.at(h - 0.03, 0, 0, k * Math.PI * 0.4); this.box(metal, 0, rr * 0.5, 0, 0.03, rr - 0.02, rr * 0.3, 0.01, mc); }
      this.at(); this.lathe(metal, [[h - 0.07, rr * 0.4], [h - 0.012, rr * 0.3], [h - 0.012, rr * 0.3], [h - 0.006, 0]], 10, mc);
      this.lathe(s.hub || 'chrome', [[h - 0.012, rr * 0.15], [h - 0.002, rr * 0.11], [h - 0.002, 0]], 8);
    } else if (s.style === 'steel') {
      this.lathe(metal, [[h + 0.004, rr + 0.01], [h + 0.004, rr - 0.008], [h + 0.004, rr - 0.008], [h - d * 0.7, rr - 0.03], [h - d * 0.7, rr - 0.03], [h - d * 0.45, rr * 0.62], [h - 0.02, rr * 0.42], [h - 0.02, 0]], seg, mc);
      for (let k = 0; k < 8; k++) { this.at(h - d * 0.55, 0, 0, (k + 0.5) * Math.PI * 0.25); this.box(dark, 0, rr * 0.74, 0, 0.012, rr * 0.1, rr * 0.2, 0); } // vent slots
      this.at(); this.lathe(s.hub || 'chrome', [[h - 0.022, rr * 0.34], [h - 0.004, rr * 0.24], [h, 0]], 10);
    } else if (s.style === 'mil') {
      this.lathe(metal, [[h + 0.004, rr + 0.01], [h + 0.004, rr - 0.01], [h + 0.004, rr - 0.01], [h - d, rr - 0.04], [h - d, rr - 0.04], [h - d, rr * 0.55], [h - d, rr * 0.55], [h - d * 0.3, rr * 0.38], [h - d * 0.3, rr * 0.38], [h - d * 0.3, 0]], seg, mc);
      for (let k = 0; k < 8; k++) { this.at(h - d + 0.012, 0, 0, k * Math.PI * 0.25); this.box(s.hub || 'metal_dark', 0, rr * 0.72, 0, 0.024, 0.035, 0.035, 0); }
      this.at();
    }
    this.pop(); this.gr = gr;
  }
  // -> [{ mat, geo, tris }]
  build() {
    const out = [];
    for (const [mat, b] of this.b) {
      if (!b.i.length) continue;
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(b.p, 3)); geo.setAttribute('normal', new THREE.Float32BufferAttribute(b.n, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(b.u, 2));
      if (b.tinted) geo.setAttribute('color', new THREE.Float32BufferAttribute(b.c, 3));
      geo.setIndex(b.i); out.push({ mat, geo, tris: b.i.length / 3 });
    }
    return out;
  }
}
