// Static geometry batcher: thousands of boxes / props are merged into one mesh per material
// (split into a few zones along the map so frustum culling still helps).
//
// Optional per-vertex tint (multiplies the material colour, so one material can serve many shades):
//   box / boxMM : opts.tint, opts.tintBottom (vertical gradient: bottom vertices use tintBottom)
//   quad        : opts.tint
//   geom        : 12th argument `tint`; a geometry `color` attribute is honoured too (multiplied)
// A tint is a hex number (sRGB, e.g. 0x8a8a8a), a THREE.Color (linear) or [r, g, b] linear multipliers.
import * as THREE from 'three';

const _v = new THREE.Vector3(), _n = new THREE.Vector3(), _m3 = new THREE.Matrix3(), _m4 = new THREE.Matrix4();
const _q = new THREE.Quaternion(), _e = new THREE.Euler(), _s = new THREE.Vector3(1, 1, 1), _p = new THREE.Vector3();
const _c = new THREE.Color(), WHITE = [1, 1, 1];
function toTint(t) {
  if (t === undefined || t === null) return null;
  if (typeof t === 'number') { _c.set(t); return [_c.r, _c.g, _c.b]; }
  if (t.isColor) return [t.r, t.g, t.b];
  return t;
}
// local face definitions for a unit box: normal, tangent(u), bitangent(v)
const FACES = [
  { n: [1, 0, 0], u: [0, 0, -1], v: [0, 1, 0], side: true }, { n: [-1, 0, 0], u: [0, 0, 1], v: [0, 1, 0], side: true },
  { n: [0, 0, 1], u: [1, 0, 0], v: [0, 1, 0], side: true }, { n: [0, 0, -1], u: [-1, 0, 0], v: [0, 1, 0], side: true },
  { n: [0, 1, 0], u: [1, 0, 0], v: [0, 0, -1], top: true }, { n: [0, -1, 0], u: [1, 0, 0], v: [0, 0, 1], bottom: true },
];

export class Batch {
  constructor(registry, zoneSize = 52, zoneOrigin = -104) {
    this.reg = registry; this.groups = new Map(); this.zoneSize = zoneSize; this.zoneOrigin = zoneOrigin; this.tinted = new Set();
  }
  _group(mat, z) {
    if (!this.reg[mat]) throw new Error('Unknown material: ' + mat);
    const zone = Math.max(0, Math.min(3, Math.floor((z - this.zoneOrigin) / this.zoneSize)));
    const key = mat + '|' + zone; let g = this.groups.get(key);
    if (!g) { g = { mat, pos: [], nor: [], uv: [], col: [], idx: [] }; this.groups.set(key, g); }
    return g;
  }

  // Axis-aligned box from min/max corners. opts: {top: matName, noBottom, skip:[faceIdx]}
  boxMM(mat, x0, y0, z0, x1, y1, z1, opts) {
    this.box(mat, (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, Math.abs(x1 - x0), Math.abs(y1 - y0), Math.abs(z1 - z0), 0, opts);
  }

  // Box by centre and size, rotated about Y (ry) and optionally X/Z (opts.rx, opts.rz).
  box(mat, cx, cy, cz, w, h, d, ry = 0, opts = null) {
    const rx = opts && opts.rx || 0, rz = opts && opts.rz || 0;
    const rotated = ry !== 0 || rx !== 0 || rz !== 0;
    if (rotated) { _e.set(rx, ry, rz, 'YXZ'); _q.setFromEuler(_e); }
    const hw = w / 2, hh = h / 2, hd = d / 2;
    const tTop = (opts && toTint(opts.tint)) || WHITE, tBot = (opts && toTint(opts.tintBottom)) || tTop, tinted = tTop !== WHITE || tBot !== WHITE;
    for (let f = 0; f < 6; f++) {
      const F = FACES[f];
      if (F.bottom && (!opts || !opts.bottom)) continue; // bottoms are never seen unless asked for
      if (opts && opts.skip && opts.skip.includes(f)) continue;
      const m = F.top && opts && opts.top ? opts.top : mat;
      const g = this._group(m, cz); const tile = this.reg[m].tile || 0;
      if (tinted) this.tinted.add(m);
      const base = g.pos.length / 3;
      const eu = Math.abs(F.u[0]) * hw + Math.abs(F.u[2]) * hd;                 // half extent along u
      const ev = Math.abs(F.v[1]) * hh + Math.abs(F.v[2]) * hd;                 // half extent along v
      for (let k = 0; k < 4; k++) {
        const su = k === 0 || k === 3 ? -1 : 1, sv = k < 2 ? -1 : 1;
        _v.set(F.n[0] * hw + F.u[0] * eu * su + F.v[0] * ev * sv, F.n[1] * hh + F.u[1] * eu * su + F.v[1] * ev * sv, F.n[2] * hd + F.u[2] * eu * su + F.v[2] * ev * sv);
        _n.set(F.n[0], F.n[1], F.n[2]);
        const tc = _v.y < 0 ? tBot : tTop; g.col.push(tc[0], tc[1], tc[2]);
        if (rotated) { _v.applyQuaternion(_q); _n.applyQuaternion(_q); }
        g.pos.push(_v.x + cx, _v.y + cy, _v.z + cz); g.nor.push(_n.x, _n.y, _n.z);
        if (tile > 0) {
          if (F.side) g.uv.push((eu * su + (F.u[0] !== 0 ? cx * F.u[0] : cz * F.u[2])) / tile, (ev * sv + cy) / tile);
          else g.uv.push((eu * su + cx) / tile, (ev * sv - cz) / tile);
        } else g.uv.push(su > 0 ? 1 : 0, sv > 0 ? 1 : 0);
      }
      g.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
  }

  // Flat quad facing along its normal: centre, width, height, yaw; opts.rx tilts it (use -PI/2 to lie on the ground).
  quad(mat, cx, cy, cz, w, h, ry = 0, opts = null) {
    const g = this._group(mat, cz); const base = g.pos.length / 3;
    _e.set(opts && opts.rx || 0, ry, 0, 'YXZ'); _q.setFromEuler(_e);
    const uv = opts && opts.uv || [0, 0, 1, 1];
    const tq = (opts && toTint(opts.tint)) || WHITE; if (tq !== WHITE) this.tinted.add(mat);
    const corners = [[-w / 2, -h / 2, uv[0], uv[1]], [w / 2, -h / 2, uv[2], uv[1]], [w / 2, h / 2, uv[2], uv[3]], [-w / 2, h / 2, uv[0], uv[3]]];
    for (const c of corners) {
      _v.set(c[0], c[1], 0).applyQuaternion(_q); _n.set(0, 0, 1).applyQuaternion(_q);
      g.pos.push(_v.x + cx, _v.y + cy, _v.z + cz); g.nor.push(_n.x, _n.y, _n.z); g.uv.push(c[2], c[3]); g.col.push(tq[0], tq[1], tq[2]);
    }
    g.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }

  // Any three.js geometry, placed with position / rotation / scale.
  geom(mat, geometry, x, y, z, ry = 0, sx = 1, sy = 1, sz = 1, rx = 0, rz = 0, tint = null) {
    const g = this._group(mat, z); const base = g.pos.length / 3;
    _e.set(rx, ry, rz, 'YXZ'); _q.setFromEuler(_e); _p.set(x, y, z); _s.set(sx, sy, sz);
    _m4.compose(_p, _q, _s); _m3.getNormalMatrix(_m4);
    const pa = geometry.attributes.position, na = geometry.attributes.normal, ua = geometry.attributes.uv, ca = geometry.attributes.color;
    const tg = toTint(tint) || WHITE; if (tg !== WHITE || ca) this.tinted.add(mat);
    for (let i = 0; i < pa.count; i++) {
      _v.fromBufferAttribute(pa, i).applyMatrix4(_m4); g.pos.push(_v.x, _v.y, _v.z);
      _n.fromBufferAttribute(na, i).applyMatrix3(_m3).normalize(); g.nor.push(_n.x, _n.y, _n.z);
      if (ua) g.uv.push(ua.getX(i), ua.getY(i)); else g.uv.push(0, 0);
      if (ca) g.col.push(ca.getX(i) * tg[0], ca.getY(i) * tg[1], ca.getZ(i) * tg[2]); else g.col.push(tg[0], tg[1], tg[2]);
    }
    if (geometry.index) { const ia = geometry.index; for (let i = 0; i < ia.count; i++) g.idx.push(base + ia.getX(i)); }
    else for (let i = 0; i < pa.count; i++) g.idx.push(base + i);
  }

  // Re-lays the flat, axis-aligned ground quads of every material whose name starts with `prefix` onto stepped ground
  // (road / pavement): each quad is cut into rows of strips that sit `lift` above floorAt(x, z), keeping its texture
  // mapping. Used for the additive light pools, which would otherwise hover at pavement height over the lower road and
  // paint over whatever stands under them (boots, wheels, kerbs). Rotated, sloped or raised quads are left alone.
  conform(prefix, floorAt, lift = 0.03, cell = 0.4, maxY = 0.3) {
    for (const g of this.groups.values()) {
      if (!g.mat.startsWith(prefix) || !g.idx.length || g.idx.length / 6 !== g.pos.length / 12) continue;
      const pos = g.pos, uv = g.uv, col = g.col, nor = g.nor, nq = pos.length / 12, P = [], N = [], U = [], C = [], I = [];
      const push = (o, x, y, z, u, v) => { P.push(x, y, z); N.push(nor[o], nor[o + 1], nor[o + 2]); U.push(u, v); C.push(col[o], col[o + 1], col[o + 2]); };
      for (let q = 0; q < nq; q++) {
        const o = q * 12, t = q * 8; let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity, y0 = Infinity, y1 = -Infinity;
        for (let k = 0; k < 4; k++) { const x = pos[o + k * 3], y = pos[o + k * 3 + 1], z = pos[o + k * 3 + 2]; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
        let ok = y1 - y0 < 1e-4 && y1 < maxY && x1 - x0 > 1e-3 && z1 - z0 > 1e-3 && nor[o + 1] > 0.99, c00 = -1, c10 = -1, c01 = -1;
        for (let k = 0; k < 4 && ok; k++) {
          const px = pos[o + k * 3], pz = pos[o + k * 3 + 2];
          const ax = Math.abs(px - x0) < 1e-4 ? 0 : Math.abs(px - x1) < 1e-4 ? 1 : -1, az = Math.abs(pz - z0) < 1e-4 ? 0 : Math.abs(pz - z1) < 1e-4 ? 1 : -1;
          if (ax < 0 || az < 0) ok = false; else if (!ax && !az) c00 = k; else if (ax && !az) c10 = k; else if (!ax && az) c01 = k;
        }
        if (!ok || c00 < 0 || c10 < 0 || c01 < 0) {
          const b = P.length / 3; for (let k = 0; k < 4; k++) push(o, pos[o + k * 3], pos[o + k * 3 + 1], pos[o + k * 3 + 2], uv[t + k * 2], uv[t + k * 2 + 1]);
          I.push(b, b + 1, b + 2, b, b + 2, b + 3); continue;
        }
        const u0 = uv[t + c00 * 2], v0 = uv[t + c00 * 2 + 1], ux = uv[t + c10 * 2] - u0, vx = uv[t + c10 * 2 + 1] - v0, uz = uv[t + c01 * 2] - u0, vz = uv[t + c01 * 2 + 1] - v0;
        const nx = Math.max(1, Math.ceil((x1 - x0) / cell)), nz = Math.max(1, Math.ceil((z1 - z0) / cell)), dx = (x1 - x0) / nx, dz = (z1 - z0) / nz;
        const vert = (x, y, z) => { const sx = (x - x0) / (x1 - x0), sz = (z - z0) / (z1 - z0); push(o, x, y, z, u0 + ux * sx + uz * sz, v0 + vx * sx + vz * sz); };
        for (let j = 0; j < nz; j++) {
          const za = z0 + j * dz, zb = za + dz, zc = za + dz / 2; let run = 0, h = floorAt(x0 + dx / 2, zc);
          for (let i = 1; i <= nx; i++) {
            const hn = i < nx ? floorAt(x0 + (i + 0.5) * dx, zc) : NaN;
            if (hn === h) continue;
            const xa = x0 + run * dx, xb = x0 + i * dx, y = h + lift, b = P.length / 3;
            vert(xa, y, zb); vert(xb, y, zb); vert(xb, y, za); vert(xa, y, za); I.push(b, b + 1, b + 2, b, b + 2, b + 3);
            run = i; h = hn;
          }
        }
      }
      g.pos = P; g.nor = N; g.uv = U; g.col = C; g.idx = I;
    }
  }

  build(parent) {
    const meshes = []; let tris = 0;
    for (const g of this.groups.values()) {
      if (!g.idx.length) continue;
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(g.pos, 3));
      geo.setAttribute('normal', new THREE.Float32BufferAttribute(g.nor, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(g.uv, 2));
      const def = this.reg[g.mat];
      if (this.tinted.has(g.mat)) { geo.setAttribute('color', new THREE.Float32BufferAttribute(g.col, 3)); if (!def.mat.vertexColors) { def.mat.vertexColors = true; def.mat.needsUpdate = true; } }
      geo.setIndex(g.idx); geo.computeBoundingSphere(); geo.computeBoundingBox();
      const mesh = new THREE.Mesh(geo, def.mat);
      mesh.castShadow = !!def.cast; mesh.receiveShadow = def.receive !== false;
      mesh.matrixAutoUpdate = false; mesh.name = 'static:' + g.mat;
      if (def.order) mesh.renderOrder = def.order;
      parent.add(mesh); meshes.push(mesh); tris += g.idx.length / 3;
    }
    const draws = meshes.length; this.groups.clear();
    return { meshes, tris, draws };
  }
}
