// Procedural geometry kit for props: a small mesh builder (soft-bevelled boxes, lathes, tubes,
// extrusions, parametric surfaces) that bakes ONE BufferGeometry per material per prop. Models are
// cached by key and emitted into the static batch with put(), so every copy shares its geometry.
// UVs follow the registry convention: tile > 0 -> metres / tile, tile 0 -> 0..1 per face.
import * as THREE from 'three';

const _v = new THREE.Vector3(), _n = new THREE.Vector3(), _a = new THREE.Vector3(), _b = new THREE.Vector3(), _t = new THREE.Vector3();
const _m4 = new THREE.Matrix4(), _m3 = new THREE.Matrix3(), _q = new THREE.Quaternion(), _e = new THREE.Euler();
const _p = new THREE.Vector3(), _s = new THREE.Vector3(), _c = new THREE.Color();
const NO = {}, WHITE = [1, 1, 1];
export const TAU = Math.PI * 2;
// materials that are light sources / images: a per-prop tint must not dim them
const UNLIT = /^(l_|n_|blink_|pool_|beam_|store_|decal_)/;

// A tint is [r, g, b] linear multipliers, a THREE.Color, a hex colour (sRGB) or a small number (grey multiplier).
export function tintOf(t) {
  if (t === undefined || t === null) return null;
  if (typeof t === 'number') { if (t <= 4) return [t, t, t]; _c.set(t); return [_c.r, _c.g, _c.b]; }
  if (t.isColor) return [t.r, t.g, t.b];
  return t;
}
export const smooth = (a, b, x) => { const k = Math.min(1, Math.max(0, (x - a) / (b - a))); return k * k * (3 - 2 * k); };
// Own deterministic generator: the map's shared ctx.R() stream must never be consumed for looks.
export function rng(seed) { let s = (seed >>> 0) || 1; return () => { s = (s + 0x6d2b79f5) >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
export const posRng = (x, z) => rng(Math.imul(Math.round(x * 37) | 0, 73856093) ^ Math.imul(Math.round(z * 41) | 0, 19349663) ^ 0x9e3779b9);
// Points of a circular arc as a lathe profile: [[cr + r cos a, cy + r sin a * sy], ...]
export function arcP(r, a0, a1, n, cr = 0, cy = 0, sy = 1) { const out = []; for (let i = 0; i <= n; i++) { const a = a0 + (a1 - a0) * i / n; out.push([Math.max(0, cr + r * Math.cos(a)), cy + r * Math.sin(a) * sy]); } return out; }

// unit box faces: normal, u, v (u x v = n)
const BF = [[[1, 0, 0], [0, 0, -1], [0, 1, 0]], [[-1, 0, 0], [0, 0, 1], [0, 1, 0]], [[0, 0, 1], [1, 0, 0], [0, 1, 0]], [[0, 0, -1], [-1, 0, 0], [0, 1, 0]], [[0, 1, 0], [1, 0, 0], [0, 0, -1]], [[0, -1, 0], [1, 0, 0], [0, 0, 1]]];
const faceOf = (axis, sign) => (axis === 0 ? (sign > 0 ? 0 : 1) : axis === 1 ? (sign > 0 ? 4 : 5) : (sign > 0 ? 2 : 3));

// One material's worth of triangles. Every primitive takes o = { p:[x,y,z], r:[rx,ry,rz] (YXZ order),
// s: scale or [sx,sy,sz], t: tint, t2: tint at the primitive's lowest point (vertical gradient),
// uv:[u0,v0,u1,v1] explicit UV rectangle, abs: keep the primitive's 0..1 UVs, flip }.
export class Part {
  constructor(tile, base) { this.tile = tile; this.base = base; this.pos = []; this.nor = []; this.uv = []; this.col = []; this.idx = []; this.tinted = false; }
  get tris() { return this.idx.length / 3; }
  get count() { return this.pos.length / 3; }

  // P/N/U/I in primitive space. um/vm: metres spanned by u/v = 1 (for tiled materials);
  // proj: flat primitive, tiled materials get box-projected UVs so neighbours line up.
  _add(P, N, U, I, o, um = 1, vm = 1, proj = false) {
    const base = this.count, n = P.length / 3, tile = this.tile, s = o.s, uv = o.uv;
    _p.set(0, 0, 0); if (o.p) _p.fromArray(o.p);
    if (o.r) { _e.set(o.r[0], o.r[1], o.r[2], 'YXZ'); _q.setFromEuler(_e); } else _q.identity();
    if (s === undefined) _s.set(1, 1, 1); else if (typeof s === 'number') _s.set(s, s, s); else _s.fromArray(s);
    _m4.compose(_p, _q, _s); if (this.base.on) _m4.premultiply(this.base.m);
    _m3.getNormalMatrix(_m4);
    const flip = (_m4.determinant() < 0) !== !!o.flip;
    const t = tintOf(o.t), t2 = tintOf(o.t2), tt = t || WHITE, tb = t2 || tt; if (t || t2) this.tinted = true;
    let y0 = 0, yr = 0;
    if (t2) { let lo = Infinity, hi = -Infinity; for (let i = 1; i < P.length; i += 3) { if (P[i] < lo) lo = P[i]; if (P[i] > hi) hi = P[i]; } y0 = lo; yr = hi > lo ? 1 / (hi - lo) : 0; }
    for (let i = 0; i < n; i++) {
      _v.set(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]); const k = t2 ? (_v.y - y0) * yr : 1;
      _v.applyMatrix4(_m4); _n.set(N[i * 3], N[i * 3 + 1], N[i * 3 + 2]).applyMatrix3(_m3).normalize();
      this.pos.push(_v.x, _v.y, _v.z); this.nor.push(_n.x, _n.y, _n.z);
      this.col.push(tb[0] + (tt[0] - tb[0]) * k, tb[1] + (tt[1] - tb[1]) * k, tb[2] + (tt[2] - tb[2]) * k);
      const u = U[i * 2], w = U[i * 2 + 1];
      if (uv) this.uv.push(uv[0] + (uv[2] - uv[0]) * u, uv[1] + (uv[3] - uv[1]) * w);
      else if (o.abs || tile <= 0) this.uv.push(u, w);
      else if (proj) {
        const ax = Math.abs(_n.x), ay = Math.abs(_n.y), az = Math.abs(_n.z);
        if (ay >= ax && ay >= az) this.uv.push(_v.x / tile, _v.z / tile); else if (ax >= az) this.uv.push(_v.z / tile, _v.y / tile); else this.uv.push(_v.x / tile, _v.y / tile);
      } else this.uv.push(u * um / tile, w * vm / tile);
    }
    if (flip) for (let i = 0; i < I.length; i += 3) this.idx.push(base + I[i], base + I[i + 2], base + I[i + 1]);
    else for (let i = 0; i < I.length; i++) this.idx.push(base + I[i]);
    return this;
  }

  // Box centred on its origin. o.c > 0 bevels every edge (the bevel shares the face normals, so it
  // shades like a rounded edge for 44 triangles); o.skip: [faceIdx] with 0 +X, 1 -X, 2 +Z, 3 -Z, 4 top, 5 bottom.
  box(w, h, d, o = NO) {
    const H = [w / 2, h / 2, d / 2], P = [], N = [], U = [], I = [], c = o.c ? Math.min(o.c, H[0] * 0.95, H[1] * 0.95, H[2] * 0.95) : 0, id = {};
    for (let f = 0; f < 6; f++) {
      const [n, u, v] = BF[f], skip = o.skip && o.skip.includes(f);
      if (skip && !c) continue;
      const b = P.length / 3;
      for (let k = 0; k < 4; k++) {
        const su = k === 0 || k === 3 ? -1 : 1, sv = k < 2 ? -1 : 1; let key = '';
        for (let a = 0; a < 3; a++) { const sg = u[a] * su + v[a] * sv; key += n[a] + sg > 0 ? '+' : '-'; P.push(n[a] * H[a] + sg * (H[a] - c)); }
        id[f + key] = b + k; N.push(n[0], n[1], n[2]); U.push(su > 0 ? 1 : 0, sv > 0 ? 1 : 0);
      }
      if (!skip) I.push(b, b + 1, b + 2, b, b + 2, b + 3);
    }
    if (c) {
      const tri = (i0, i1, i2, dx, dy, dz) => {
        const ax = P[i1 * 3] - P[i0 * 3], ay = P[i1 * 3 + 1] - P[i0 * 3 + 1], az = P[i1 * 3 + 2] - P[i0 * 3 + 2], bx = P[i2 * 3] - P[i0 * 3], by = P[i2 * 3 + 1] - P[i0 * 3 + 1], bz = P[i2 * 3 + 2] - P[i0 * 3 + 2];
        if ((ay * bz - az * by) * dx + (az * bx - ax * bz) * dy + (ax * by - ay * bx) * dz >= 0) I.push(i0, i1, i2); else I.push(i0, i2, i1);
      };
      const sg = (v) => (v > 0 ? '+' : '-');
      for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) { const k = sg(sx) + sg(sy) + sg(sz); tri(id[faceOf(0, sx) + k], id[faceOf(1, sy) + k], id[faceOf(2, sz) + k], sx, sy, sz); }
      for (let a = 0; a < 3; a++) {
        const b = (a + 1) % 3, e = (a + 2) % 3;
        for (const sb of [-1, 1]) for (const se of [-1, 1]) {
          const key = (sa) => { const q = [0, 0, 0]; q[a] = sa; q[b] = sb; q[e] = se; return sg(q[0]) + sg(q[1]) + sg(q[2]); };
          const fb = faceOf(b, sb), fe = faceOf(e, se), dir = [0, 0, 0]; dir[b] = sb; dir[e] = se;
          const v0 = id[fb + key(-1)], v1 = id[fb + key(1)], v2 = id[fe + key(1)], v3 = id[fe + key(-1)];
          tri(v0, v1, v2, dir[0], dir[1], dir[2]); tri(v0, v2, v3, dir[0], dir[1], dir[2]);
        }
      }
    }
    return this._add(P, N, U, I, o, 1, 1, true);
  }

  // Flat quad in the XY plane facing +Z (place it with o.p / o.r).
  quad(w, h, o = NO) { const x = w / 2, y = h / 2; return this._add([-x, -y, 0, x, -y, 0, x, y, 0, -x, y, 0], [0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1], [0, 0, 1, 0, 1, 1, 0, 1], [0, 1, 2, 0, 2, 3], o, w, h, true); }

  // Planar convex polygon [[x,y,z],...], counter-clockwise seen from its front. o.uvs: explicit UV per point.
  poly(pts, o = NO) {
    const P = [], N = [], U = [], I = [], n = pts.length, p0 = pts[0];
    _a.set(pts[1][0] - p0[0], pts[1][1] - p0[1], pts[1][2] - p0[2]); _b.set(pts[n - 1][0] - p0[0], pts[n - 1][1] - p0[1], pts[n - 1][2] - p0[2]);
    _t.crossVectors(_a, _b).normalize(); _a.normalize(); _b.crossVectors(_t, _a);
    let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity; const loc = [];
    for (const p of pts) { const x = p[0] - p0[0], y = p[1] - p0[1], z = p[2] - p0[2], u = x * _a.x + y * _a.y + z * _a.z, v = x * _b.x + y * _b.y + z * _b.z; loc.push(u, v); u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
    for (let i = 0; i < n; i++) {
      P.push(pts[i][0], pts[i][1], pts[i][2]); N.push(_t.x, _t.y, _t.z);
      if (o.uvs) U.push(o.uvs[i][0], o.uvs[i][1]); else U.push((loc[i * 2] - u0) / (u1 - u0 || 1), (loc[i * 2 + 1] - v0) / (v1 - v0 || 1));
    }
    for (let i = 1; i < n - 1; i++) I.push(0, i, i + 1);
    return this._add(P, N, U, I, o.uvs ? { ...o, abs: true } : o, u1 - u0, v1 - v0, true);
  }

  // Surface of revolution about Y. prof: [[r, y], ...] running so the outside is on the right
  // (bottom -> top for an outer wall, top -> bottom for an inner wall). Smooth along the profile;
  // repeat a point for a hard crease. o.arc / o.a0: partial sweep; o.vv: [v at first, v at last] absolute v (light shafts).
  lathe(prof, seg, o = NO) {
    const np = prof.length, arc = o.arc || TAU, a0 = o.a0 || 0, nr = [], ny = [], vv = [0], row = seg + 1; let len = 0, rmax = 0;
    for (let i = 0; i < np; i++) {
      let ax = 0, ay = 0;
      for (let j = i - 1; j <= i; j++) { if (j < 0 || j >= np - 1) continue; const dr = prof[j + 1][0] - prof[j][0], dy = prof[j + 1][1] - prof[j][1], l = Math.hypot(dr, dy); if (l < 1e-7) continue; ax += dy / l; ay -= dr / l; }
      const l = Math.hypot(ax, ay) || 1; nr.push(ax / l); ny.push(ay / l);
      if (i) { len += Math.hypot(prof[i][0] - prof[i - 1][0], prof[i][1] - prof[i - 1][1]); vv.push(len); }
      rmax = Math.max(rmax, prof[i][0]);
    }
    const P = [], N = [], U = [], I = [], vr = len > 0 ? 1 / len : 0, ov = o.vv;
    for (let i = 0; i < np; i++) for (let j = 0; j <= seg; j++) {
      const a = a0 + arc * j / seg, c = Math.cos(a), s = Math.sin(a), v = vv[i] * vr;
      P.push(prof[i][0] * c, prof[i][1], prof[i][0] * s); N.push(nr[i] * c, ny[i], nr[i] * s); U.push(j / seg, ov ? ov[0] + (ov[1] - ov[0]) * v : v);
    }
    for (let i = 0; i < np - 1; i++) {
      if (vv[i + 1] - vv[i] < 1e-7) continue;
      const r0 = prof[i][0] > 1e-6, r1 = prof[i + 1][0] > 1e-6;
      for (let j = 0; j < seg; j++) { const a = i * row + j, b = a + row; if (r0) I.push(a, b, a + 1); if (r1) I.push(b, b + 1, a + 1); }
    }
    return this._add(P, N, U, I, ov ? { ...o, abs: true } : o, arc * (o.ur || rmax), len);
  }
  // Capped (tapered) cylinder standing on y = 0. o.caps: bit 1 top, bit 2 bottom (default both).
  cyl(r0, r1, h, seg, o = NO) {
    const caps = o.caps === undefined ? 3 : o.caps, pr = [];
    if (caps & 2) pr.push([0, 0], [r0, 0]); pr.push([r0, 0], [r1, h]); if (caps & 1) pr.push([r1, h], [0, h]);
    return this.lathe(pr, seg, o);
  }
  ball(r, seg, rings, o = NO) { return this.lathe(arcP(r, -Math.PI / 2, Math.PI / 2, rings), seg, o); }
  torus(R, r, seg, tseg, o = NO) { return this.lathe(arcP(r, 0, TAU, tseg, R), seg, o); }

  // Round tube swept along a polyline. r: radius or one radius per point. o.caps: bit 1 start, bit 2 end.
  tube(pts, r, seg, o = NO) {
    const n = pts.length, P = [], N = [], U = [], I = [], row = seg + 1, T = [], L = [0];
    for (let i = 0; i < n; i++) {
      const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)]; T.push(new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize());
      if (i) L.push(L[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1], pts[i][2] - pts[i - 1][2]));
    }
    _a.set(0, 1, 0); if (Math.abs(T[0].y) > 0.9) _a.set(1, 0, 0);
    let rm = 0; const tl = L[n - 1] || 1;
    for (let i = 0; i < n; i++) {
      const t = T[i]; _a.addScaledVector(t, -_a.dot(t)).normalize(); _b.crossVectors(t, _a);
      const ri = typeof r === 'number' ? r : r[i]; rm = Math.max(rm, ri);
      for (let j = 0; j <= seg; j++) {
        const a = TAU * j / seg, c = Math.cos(a), s = Math.sin(a), dx = _a.x * c + _b.x * s, dy = _a.y * c + _b.y * s, dz = _a.z * c + _b.z * s;
        P.push(pts[i][0] + dx * ri, pts[i][1] + dy * ri, pts[i][2] + dz * ri); N.push(dx, dy, dz); U.push(j / seg, L[i] / tl);
      }
    }
    for (let i = 0; i < n - 1; i++) for (let j = 0; j < seg; j++) { const a = i * row + j, b = a + row; I.push(a, a + 1, b, a + 1, b + 1, b); }
    const cap = (i, sg) => {
      const c0 = P.length / 3, t = T[i]; P.push(pts[i][0], pts[i][1], pts[i][2]); N.push(t.x * sg, t.y * sg, t.z * sg); U.push(0.5, 0.5);
      for (let j = 0; j <= seg; j++) { const k = (i * row + j) * 3; P.push(P[k], P[k + 1], P[k + 2]); N.push(t.x * sg, t.y * sg, t.z * sg); U.push(0.5, 0.5); }
      for (let j = 0; j < seg; j++) { if (sg > 0) I.push(c0, c0 + 1 + j, c0 + 2 + j); else I.push(c0, c0 + 2 + j, c0 + 1 + j); }
    };
    if (o.caps & 1) cap(0, -1); if (o.caps & 2) cap(n - 1, 1);
    return this._add(P, N, U, I, o, TAU * rm, tl);
  }
  rod(a, b, r, seg, o = NO) { return this.tube([a, b], r, seg, o); }

  // Closed polygon [[x, y], ...] (counter-clockwise seen from +Z) extruded along Z, centred.
  // o.div: length segments (so vertex shading can vary along it); o.smooth: crease angle in radians;
  // o.caps: bit 1 +Z end, bit 2 -Z end (default both); o.skipEdge: [edgeIdx] side faces to leave out.
  ext(prof, len, o = NO) {
    const n = prof.length, div = o.div || 1, hl = len / 2, P = [], N = [], U = [], I = [], sm = o.smooth ? Math.cos(o.smooth) : 2, en = [];
    for (let k = 0; k < n; k++) { const a = prof[k], b = prof[(k + 1) % n], dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1; en.push([dy / l, -dx / l]); }
    const vn = (start, e) => { const m = en[e], q = en[start ? (e + n - 1) % n : (e + 1) % n]; if (m[0] * q[0] + m[1] * q[1] < sm) return m; const x = m[0] + q[0], y = m[1] + q[1], l = Math.hypot(x, y) || 1; return [x / l, y / l]; };
    for (let e = 0; e < n; e++) {
      if (o.skipEdge && o.skipEdge.includes(e)) continue;
      const a = prof[e], b = prof[(e + 1) % n], na = vn(true, e), nb = vn(false, e), base = P.length / 3;
      for (let d = 0; d <= div; d++) { const z = -hl + len * d / div; P.push(a[0], a[1], z, b[0], b[1], z); N.push(na[0], na[1], 0, nb[0], nb[1], 0); U.push(0, d / div, 1, d / div); }
      for (let d = 0; d < div; d++) { const i = base + d * 2; I.push(i, i + 1, i + 3, i, i + 3, i + 2); }
    }
    const caps = o.caps === undefined ? 3 : o.caps;
    if (caps) {
      const tris = THREE.ShapeUtils.triangulateShape(prof.map((p) => new THREE.Vector2(p[0], p[1])), []);
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity; for (const p of prof) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); }
      for (const sg of [1, -1]) {
        if (!(caps & (sg > 0 ? 1 : 2))) continue;
        const base = P.length / 3;
        for (const p of prof) { P.push(p[0], p[1], sg * hl); N.push(0, 0, sg); U.push((p[0] - x0) / (x1 - x0 || 1), (p[1] - y0) / (y1 - y0 || 1)); }
        for (const [i0, i1, i2] of tris) {
          const ar = (prof[i1][0] - prof[i0][0]) * (prof[i2][1] - prof[i0][1]) - (prof[i2][0] - prof[i0][0]) * (prof[i1][1] - prof[i0][1]);
          if ((ar > 0) === (sg > 0)) I.push(base + i0, base + i1, base + i2); else I.push(base + i0, base + i2, base + i1);
        }
      }
    }
    return this._add(P, N, U, I, o, 1, 1, true);
  }

  // Parametric surface: fn(u, v, out) writes [x, y, z] for u, v in 0..1; normals from finite differences
  // (facing dP/du x dP/dv, o.flip reverses). o.um / o.vm: metres spanned by u / v for tiled materials.
  surf(nu, nv, fn, o = NO) {
    const P = [], N = [], U = [], I = [], row = nu + 1, e = 1e-3, sg = o.flip ? -1 : 1, A = [0, 0, 0], B = [0, 0, 0], C = [0, 0, 0], D = [0, 0, 0], Q = [0, 0, 0];
    for (let iv = 0; iv <= nv; iv++) for (let iu = 0; iu <= nu; iu++) {
      const u = iu / nu, v = iv / nv, uc = Math.min(1 - e, Math.max(e, u)), vc = Math.min(1 - e, Math.max(e, v));
      fn(u, v, Q); fn(uc + e, vc, A); fn(uc - e, vc, B); fn(uc, vc + e, C); fn(uc, vc - e, D);
      const ax = A[0] - B[0], ay = A[1] - B[1], az = A[2] - B[2], bx = C[0] - D[0], by = C[1] - D[1], bz = C[2] - D[2];
      P.push(Q[0], Q[1], Q[2]); N.push((ay * bz - az * by) * sg, (az * bx - ax * bz) * sg, (ax * by - ay * bx) * sg); U.push(u, v);
    }
    const thin = (a, b, c) => {
      const ax = P[b * 3] - P[a * 3], ay = P[b * 3 + 1] - P[a * 3 + 1], az = P[b * 3 + 2] - P[a * 3 + 2], bx = P[c * 3] - P[a * 3], by = P[c * 3 + 1] - P[a * 3 + 1], bz = P[c * 3 + 2] - P[a * 3 + 2];
      const x = ay * bz - az * by, y = az * bx - ax * bz, z = ax * by - ay * bx; return x * x + y * y + z * z < 1e-14;
    };
    for (let iv = 0; iv < nv; iv++) for (let iu = 0; iu < nu; iu++) { const a = iv * row + iu, b = a + 1, c = a + row + 1, d = a + row; if (!thin(a, b, c)) I.push(a, b, c); if (!thin(a, c, d)) I.push(a, c, d); }
    return this._add(P, N, U, I, o, o.um || 1, o.vm || 1);
  }

  // Any BufferGeometry (position + normal, optional uv / index).
  geo(g, o = NO) {
    const pa = g.attributes.position, na = g.attributes.normal, ua = g.attributes.uv, P = [], N = [], U = [], I = [];
    for (let i = 0; i < pa.count; i++) { P.push(pa.getX(i), pa.getY(i), pa.getZ(i)); N.push(na.getX(i), na.getY(i), na.getZ(i)); if (ua) U.push(ua.getX(i), ua.getY(i)); else U.push(0, 0); }
    if (g.index) for (let i = 0; i < g.index.count; i++) I.push(g.index.getX(i)); else for (let i = 0; i < pa.count; i++) I.push(i);
    return this._add(P, N, U, I, o);
  }

  // Multiply the vertex colours of everything added since vertex `from` by fn(x, y, z) -> number or [r, g, b].
  shade(from, fn) {
    this.tinted = true;
    for (let i = from; i < this.count; i++) {
      const k = fn(this.pos[i * 3], this.pos[i * 3 + 1], this.pos[i * 3 + 2]);
      if (typeof k === 'number') { this.col[i * 3] *= k; this.col[i * 3 + 1] *= k; this.col[i * 3 + 2] *= k; } else { this.col[i * 3] *= k[0]; this.col[i * 3 + 1] *= k[1]; this.col[i * 3 + 2] *= k[2]; }
    }
    return this;
  }
  // Re-map UVs since vertex `from` by box projection: uv = coordinate * scale + off[axis] (one image wrapped over a whole object).
  boxUV(from, scale, off) {
    for (let i = from; i < this.count; i++) {
      const x = this.pos[i * 3] * scale + off[0], y = this.pos[i * 3 + 1] * scale + off[1], z = this.pos[i * 3 + 2] * scale + off[2];
      const ax = Math.abs(this.nor[i * 3]), ay = Math.abs(this.nor[i * 3 + 1]), az = Math.abs(this.nor[i * 3 + 2]);
      if (ay >= ax && ay >= az) { this.uv[i * 2] = x; this.uv[i * 2 + 1] = z; } else if (ax >= az) { this.uv[i * 2] = z; this.uv[i * 2 + 1] = y; } else { this.uv[i * 2] = x; this.uv[i * 2 + 1] = y; }
    }
    return this;
  }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    if (this.tinted) g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setIndex(this.idx); return g;
  }
}

// A prop model: one Part per material. m.m('metal_dark') returns that material's part.
export class Model {
  constructor(reg) { this.reg = reg; this.parts = new Map(); this.base = { on: false, m: new THREE.Matrix4() }; this.list = []; this.tris = 0; }
  m(mat) { let p = this.parts.get(mat); if (!p) { const d = this.reg && this.reg[mat]; p = new Part((d && d.tile) || 0, this.base); this.parts.set(mat, p); } return p; }
  // Sub-assembly frame: everything added afterwards is placed relative to it; at() with no arguments resets.
  at(x, y, z, rx = 0, ry = 0, rz = 0, s = 1) {
    if (x === undefined) { this.base.on = false; return this; }
    _e.set(rx, ry, rz, 'YXZ'); this.base.m.compose(_p.set(x, y, z), _q.setFromEuler(_e), _s.set(s, s, s)); this.base.on = true; return this;
  }
  done() {
    for (const [mat, p] of this.parts) { if (!p.idx.length) continue; this.list.push([mat, p.geometry(), UNLIT.test(mat)]); this.tris += p.tris; }
    this.parts = null; return this;
  }
}

const CACHE = new Map();
// Build once per key, reuse for every placement.
export function model(ctx, key, build) {
  let m = CACHE.get(key);
  if (!m) { m = new Model(ctx.B.reg); build(m); m.done(); CACHE.set(key, m); }
  return m;
}
// Emit a model into the static batch. tint multiplies the lit materials only (light sources keep their level).
export function put(ctx, m, x, y, z, ry = 0, tint = null, sx = 1, sy = 1, sz = 1, rx = 0, rz = 0) {
  const t = tintOf(tint);
  for (const [mat, g, unlit] of m.list) ctx.B.geom(mat, g, x, y, z, ry, sx, sy, sz, rx, rz, unlit ? null : t);
}
