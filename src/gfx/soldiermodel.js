// Procedural soldier models: one merged, vertex-coloured geometry per body part and per skin, plus the single lit
// material every soldier shares. Nothing here knows about gameplay: src/game/soldier.js owns the rig and poses it.
// Vertex colour alpha carries the surface type so one material is enough for cloth, polymer, metal, glass and LEDs:
//   a < 0.5 dielectric, roughness = a / 0.49        0.5 <= a < 1 metal, roughness = (a - 0.5) / 0.49        a = 2 emissive
import * as THREE from 'three';

// ---- look constants: tune by eye ----
const NVG_LENS = 0.16;          // brightness of the night-vision lenses relative to the other team lights (1 = glowing robot eyes)
export const LOOK = {
  fill: 0.07,                 // self-illumination as a fraction of albedo: the guaranteed readability against dark streets
  rim: [0.05, 0.065, 0.09],   // cold city-glow rim light added at grazing angles (linear RGB)
  glow: 2.0,                  // multiplier of the team accent lights (above 1 so the bloom pass catches them)
  metal: 0.7,                 // metalness of the parts flagged as metal (weapons, buckles)
  camo: 1.0,                  // strength of the camouflage blotches on cloth, baked at load (0 = plain cloth)
  grime: 1.0,                 // strength of the dirt mottling, baked at load
  ao: 0.32,                   // how much down-facing surfaces are darkened, baked at load (cheap sky occlusion)
};
// joint layout in metres at scale 1 (root at the feet, facing -Z, +X is the soldier's right)
export const RIG = { hipY: 0.905, hipX: 0.095, thigh: 0.46, shin: 0.385, ankle: 0.075, spineY: 0.1, shoulderY: 0.4, neckY: 0.46, headY: 0.14 };

const PI = Math.PI, TAU = PI * 2, V3 = THREE.Vector3, M4 = THREE.Matrix4;
const _v = new V3(), _col = new THREE.Color();

// ---- value noise (camouflage, dirt) ----
const hash3 = (x, y, z) => { let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(z, 1440662683)) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const mixf = (a, b, t) => a + (b - a) * t;
function noise3(x, y, z) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z); let fx = x - xi, fy = y - yi, fz = z - zi;
  fx *= fx * (3 - 2 * fx); fy *= fy * (3 - 2 * fy); fz *= fz * (3 - 2 * fz);
  return mixf(mixf(mixf(hash3(xi, yi, zi), hash3(xi + 1, yi, zi), fx), mixf(hash3(xi, yi + 1, zi), hash3(xi + 1, yi + 1, zi), fx), fy),
    mixf(mixf(hash3(xi, yi, zi + 1), hash3(xi + 1, yi, zi + 1), fx), mixf(hash3(xi, yi + 1, zi + 1), hash3(xi + 1, yi + 1, zi + 1), fx), fy), fz);
}
function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

// ---- swatches: albedo (sRGB hex) + roughness, optionally metal / camouflage tones / emissive ----
function sw(hex, rough = 0.85, o = {}) {
  _col.set(hex); const s = { r: _col.r, g: _col.g, b: _col.b, v: o.v === undefined ? 0.08 : o.v, camo: null, glow: !!o.glow };
  s.a = o.glow ? 2 : (o.metal ? 0.5 : 0) + Math.min(0.97, Math.max(0.1, rough)) * 0.49;
  if (o.camo) s.camo = o.camo.map((h) => { _col.set(h); return [_col.r, _col.g, _col.b]; });
  return s;
}
const cam = (base, a, b) => sw(base, 0.92, { camo: [a, b], v: 0.1 });

// ---- raw primitives: { p: flat positions, i: triangle indices }; shared vertices shade smooth, duplicated ones crease ----
// rings [y, rx, rz, cx, cz, exponent, hard] stacked along Y; rx = 0 is a single apex vertex; exponent > 2 squares the section
function loft(rings, S = 12) {
  const p = [], i = []; let prev = null;
  for (const [y, rx = 0, rz = rx, cx = 0, cz = 0, e = 2, hard = 0] of rings) {
    const mk = () => {
      const s = p.length / 3; if (rx <= 0) { p.push(cx, y, cz); return { s, n: 1 }; }
      for (let k = 0; k < S; k++) { const t = k / S * TAU, c = Math.cos(t), sn = Math.sin(t), q = 2 / e; p.push(cx + rx * Math.sign(c) * Math.abs(c) ** q, y, cz + rz * Math.sign(sn) * Math.abs(sn) ** q); }
      return { s, n: S };
    };
    let cur = mk();
    if (prev) for (let k = 0; k < S; k++) {
      const k1 = (k + 1) % S;
      if (prev.n > 1 && cur.n > 1) i.push(prev.s + k, cur.s + k1, prev.s + k1, prev.s + k, cur.s + k, cur.s + k1);
      else if (cur.n > 1) i.push(prev.s, cur.s + k, cur.s + k1);
      else if (prev.n > 1) i.push(prev.s + k, cur.s, prev.s + k1);
    }
    if (hard && rx > 0) cur = mk();
    prev = cur;
  }
  // rings may run up or down the axis: make the surface face away from its own centroid either way
  let gx = 0, gy = 0, gz = 0, vol = 0; const nv = p.length / 3;
  for (let v = 0; v < nv; v++) { gx += p[v * 3]; gy += p[v * 3 + 1]; gz += p[v * 3 + 2]; }
  gx /= nv; gy /= nv; gz /= nv;
  for (let t = 0; t < i.length; t += 3) {
    const a = i[t] * 3, b = i[t + 1] * 3, c = i[t + 2] * 3, ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2], wx = p[c] - p[a], wy = p[c + 1] - p[a + 1], wz = p[c + 2] - p[a + 2];
    vol += (uy * wz - uz * wy) * (p[a] - gx) + (uz * wx - ux * wz) * (p[a + 1] - gy) + (ux * wy - uy * wx) * (p[a + 2] - gz);
  }
  if (vol < 0) for (let t = 0; t < i.length; t += 3) { const k = i[t + 1]; i[t + 1] = i[t + 2]; i[t + 2] = k; }
  return { p, i };
}
const cyl = (r0, r1, h, S = 8) => loft([[0, 0], [0, r0, r0, 0, 0, 2, 1], [h, r1, r1, 0, 0, 2, 1], [h, 0]], S);
function ball(rx, ry, rz, S = 10, R = 6, la = -PI / 2, lb = PI / 2) {
  const rings = [];
  for (let j = 0; j <= R; j++) { const f = la + (lb - la) * j / R, c = Math.cos(f); rings.push(c < 1e-4 ? [ry * Math.sin(f), 0] : [ry * Math.sin(f), rx * c, rz * c]); }
  return loft(rings, S);
}
// make every triangle face away from a reference point (the origin, or ref(centroid))
function orient(raw, ref) {
  const { p, i } = raw;
  for (let t = 0; t < i.length; t += 3) {
    const a = i[t] * 3, b = i[t + 1] * 3, c = i[t + 2] * 3;
    const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2], wx = p[c] - p[a], wy = p[c + 1] - p[a + 1], wz = p[c + 2] - p[a + 2];
    let gx = (p[a] + p[b] + p[c]) / 3, gy = (p[a + 1] + p[b + 1] + p[c + 1]) / 3, gz = (p[a + 2] + p[b + 2] + p[c + 2]) / 3;
    if (ref) { const r = ref(gx, gy, gz); gx -= r[0]; gy -= r[1]; gz -= r[2]; }
    if ((uy * wz - uz * wy) * gx + (uz * wx - ux * wz) * gy + (ux * wy - uy * wx) * gz < 0) { const k = i[t + 1]; i[t + 1] = i[t + 2]; i[t + 2] = k; }
  }
  return raw;
}
// soft "pillow" box: 8 shared corners, 12 triangles; for pouches and small parts
function box(w, h, d) {
  const x = w / 2, y = h / 2, z = d / 2;
  return orient({ p: [-x, -y, -z, x, -y, -z, x, y, -z, -x, y, -z, -x, -y, z, x, -y, z, x, y, z, -x, y, z], i: [0, 1, 2, 0, 2, 3, 4, 6, 5, 4, 7, 6, 0, 4, 5, 0, 5, 1, 3, 2, 6, 3, 6, 7, 0, 3, 7, 0, 7, 4, 1, 5, 6, 1, 6, 2] });
}
// chamfered box: flat faces with bevelled edges and corners, 44 triangles; for hard parts
function cbox(w, h, d, b = 0.006) {
  const hx = w / 2, hy = h / 2, hz = d / 2, p = [], i = []; b = Math.min(b, hx * 0.7, hy * 0.7, hz * 0.7);
  for (let c = 0; c < 8; c++) { const sx = c & 1 ? 1 : -1, sy = c & 2 ? 1 : -1, sz = c & 4 ? 1 : -1; p.push(sx * hx, sy * (hy - b), sz * (hz - b), sx * (hx - b), sy * hy, sz * (hz - b), sx * (hx - b), sy * (hy - b), sz * hz); }
  for (let ax = 0; ax < 3; ax++) {
    const u = (ax + 1) % 3, v = (ax + 2) % 3;
    for (let s = 0; s < 2; s++) { const q = [0, 1, 3, 2].map((m) => ((s << ax) | ((m & 1) << u) | ((m >> 1) << v)) * 3 + ax); i.push(q[0], q[1], q[2], q[0], q[2], q[3]); }
    for (let m = 0; m < 4; m++) { const c0 = ((m & 1) << u) | ((m >> 1) << v), c1 = c0 | (1 << ax); i.push(c0 * 3 + u, c1 * 3 + u, c1 * 3 + v, c0 * 3 + u, c1 * 3 + v, c0 * 3 + v); }
  }
  for (let c = 0; c < 8; c++) i.push(c * 3, c * 3 + 1, c * 3 + 2);
  return orient({ p, i });
}
// plate bent around the Y axis (curvature centre on the origin, bulging towards -Z); for visors and armour plates
function bplate(w, h, t, R, S = 6) {
  const p = [], i = [];
  for (let s = 0; s <= S; s++) { const a = (s / S - 0.5) * w / R, sn = Math.sin(a), cs = -Math.cos(a); p.push(sn * (R + t), -h / 2, cs * (R + t), sn * (R + t), h / 2, cs * (R + t), sn * R, h / 2, cs * R, sn * R, -h / 2, cs * R); }
  for (let s = 0; s < S; s++) for (let e = 0; e < 4; e++) { const a = s * 4 + e, b = s * 4 + (e + 1) % 4; i.push(a, b, b + 4, a, b + 4, a + 4); }
  const q = S * 4; i.push(0, 1, 2, 0, 2, 3, q, q + 1, q + 2, q, q + 2, q + 3);
  return orient({ p, i }, (x, y, z) => { const a = Math.atan2(x, -z) * 0.97; return [Math.sin(a) * (R + t / 2), 0, -Math.cos(a) * (R + t / 2)]; });
}

// ---- transforms ----
const TR = (x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx) => new M4().compose(new V3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new V3(sx, sy, sz));
const P3 = (x, y, z) => new V3(x, y, z);
// frame whose +Y runs from a to b
function between(a, b, ref = new V3(0, 0, 1)) {
  const y = new V3().subVectors(b, a), L = y.length(); y.normalize();
  const x = new V3().crossVectors(y, ref); if (x.lengthSq() < 1e-6) x.set(1, 0, 0); x.normalize();
  return { m: new M4().makeBasis(x, y, new V3().crossVectors(x, y)).setPosition(a), L };
}

// ---- part builder: appends primitives into one geometry, computing smooth normals and baked vertex colour ----
class Part {
  constructor() { this.p = []; this.n = []; this.c = []; this.i = []; }
  add(raw, s, m, fn) {
    const src = raw.p, nv = src.length / 3, base = this.p.length / 3, P = new Float32Array(src.length), N = new Float32Array(src.length), ix = raw.i;
    for (let v = 0; v < nv; v++) { _v.set(src[v * 3], src[v * 3 + 1], src[v * 3 + 2]); if (m) _v.applyMatrix4(m); if (fn) fn(_v); P[v * 3] = _v.x; P[v * 3 + 1] = _v.y; P[v * 3 + 2] = _v.z; }
    const flip = m ? m.determinant() < 0 : false;
    for (let t = 0; t < ix.length; t += 3) {
      const ia = ix[t], ib = ix[t + (flip ? 2 : 1)], ic = ix[t + (flip ? 1 : 2)], a = ia * 3, b = ib * 3, c = ic * 3;
      const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], wx = P[c] - P[a], wy = P[c + 1] - P[a + 1], wz = P[c + 2] - P[a + 2];
      const nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx;
      if (nx * nx + ny * ny + nz * nz < 1e-18) continue; // degenerate sliver
      N[a] += nx; N[a + 1] += ny; N[a + 2] += nz; N[b] += nx; N[b + 1] += ny; N[b + 2] += nz; N[c] += nx; N[c + 1] += ny; N[c + 2] += nz;
      this.i.push(base + ia, base + ib, base + ic);
    }
    for (let v = 0; v < nv; v++) {
      let nx = N[v * 3], ny = N[v * 3 + 1], nz = N[v * 3 + 2]; const l = Math.hypot(nx, ny, nz);
      if (l > 0) { nx /= l; ny /= l; nz /= l; } else { nx = 0; ny = 1; nz = 0; }
      const x = P[v * 3], y = P[v * 3 + 1], z = P[v * 3 + 2]; let r = s.r, g = s.g, b = s.b;
      if (!s.glow) {
        if (s.camo && LOOK.camo > 0) {
          const t = noise3(x * 5.3 + 3.7, y * 5.3 + 1.3, z * 5.3 + 9.1) * 0.7 + noise3(x * 14 + 5, y * 14, z * 14 + 2) * 0.3, cc = s.camo[t < 0.5 ? 0 : 1];
          const w = Math.min(1, Math.max(0, (t < 0.5 ? 0.45 - t : t - 0.55) / 0.06)) * LOOK.camo;
          r += (cc[0] - r) * w; g += (cc[1] - g) * w; b += (cc[2] - b) * w;
        }
        const k = (1 + (noise3(x * 9.1 + 11, y * 9.1 + 4, z * 9.1 + 7) - 0.5) * 2 * s.v * LOOK.grime) * (1 - LOOK.ao * (0.5 - 0.5 * ny));
        r *= k; g *= k; b *= k;
      }
      this.p.push(x, y, z); this.n.push(nx, ny, nz); this.c.push(r, g, b, s.a);
    }
    return this;
  }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 4)); g.setIndex(this.i); g.computeBoundingBox(); g.computeBoundingSphere();
    return g;
  }
}
// tapered limb with rounded ends from a to b; rs = [[t, radius], ...] with t in 0..1 along the bone, ez flattens it in depth
function limb(P, a, b, rs, s, S = 8, ez = 1) {
  const { m, L } = between(a, b), r0 = rs[0][1], r1 = rs[rs.length - 1][1], rings = [[-r0 * 0.95, 0], [-r0 * 0.6, r0 * 0.78, r0 * 0.78 * ez]];
  for (const [t, r] of rs) rings.push([t * L, r, r * ez]);
  rings.push([L + r1 * 0.6, r1 * 0.78, r1 * 0.78 * ez], [L + r1 * 0.95, 0]);
  P.add(loft(rings, S), s, m); return m;
}
// two-bone IK: the elbow / knee position between a and b, bent towards pole
function joint(a, b, pole, L1, L2) {
  const d = new V3().subVectors(b, a), len = Math.min(d.length(), L1 + L2 - 0.004); d.normalize();
  const k = (L1 * L1 - L2 * L2 + len * len) / (2 * len), h = Math.sqrt(Math.max(0, L1 * L1 - k * k));
  const pp = pole.clone().addScaledVector(d, -pole.dot(d)).normalize();
  return a.clone().addScaledVector(d, k).addScaledVector(pp, h);
}

// ---- shared swatches ----
const C_SKIN = sw(0xb08766, 0.62, { v: 0.05 }), C_GLOVE = sw(0x35373b, 0.82), C_BOOT = sw(0x39332e, 0.6), C_SOLE = sw(0x2d2d2f, 0.9);
const C_GUN = sw(0x3a3c41, 0.4, { metal: 1, v: 0.06 }), C_POLY = sw(0x323337, 0.56, { v: 0.05 }), C_LENS = sw(0x2e3542, 0.12, { v: 0 }), C_STEEL = sw(0x70737a, 0.34, { metal: 1 });
const C_SHELL = sw(0x7c2b24, 0.5), C_EYE = sw(0x30261f, 0.3, { v: 0 });

// ---- kits: SHADOW teammates wear blue-grey urban, CRIMSON hostiles earth tones with a crimson brassard ----
const RED_BAND = sw(0x8a2420, 0.85), kit = (o) => Object.assign({ bulk: 1, limb: 1, carrier: 1, pack: 'small', head: 'helmet', nvg: 'none', face: 'mask', pads: 1, band: RED_BAND, furn: C_POLY, hipX: RIG.hipX }, o);
const KITS = {
  ally: kit({ weapon: 'carbine', supp: 1, nvg: 'up', face: 'bare', goggles: 1,
    cloth: cam(0x424a52, 0x2a3036, 0x626b73), web: sw(0x2d3238, 0.9), plate: sw(0x25292e, 0.74), helm: sw(0x30363d, 0.58), mask: sw(0x3a4149, 0.9), furn: sw(0x2f3338, 0.5),
    band: sw(0x2c5a96, 0.85), glow: sw(0x3aa8ff, 1, { glow: 1 }) }),
  grunt: kit({ weapon: 'carbine', nvg: 'down',
    cloth: cam(0x50543b, 0x2f3222, 0x6f7150), web: sw(0x33321f, 0.9), plate: sw(0x2c2b20, 0.78), helm: sw(0x3f3d2b, 0.6), mask: sw(0x35342e, 0.92), glow: sw(0xff3322, 1, { glow: 1 }) }),
  gunner: kit({ weapon: 'lmg', pack: 'large', goggles: 1, ammo: 1,
    cloth: cam(0x4b4a48, 0x31302f, 0x686660), web: sw(0x2f2e2d, 0.9), plate: sw(0x272726, 0.76), helm: sw(0x2e2e2d, 0.56), mask: sw(0x303034, 0.92), glow: sw(0xff4a1a, 1, { glow: 1 }) }),
  rusher: kit({ weapon: 'shotgun', carrier: 0, pack: 'none', head: 'none', goggles: 1, pads: 2,
    cloth: cam(0x57463a, 0x382b22, 0x75614f), web: sw(0x30261f, 0.9), plate: sw(0x29211a, 0.78), helm: sw(0x33261d, 0.58), mask: sw(0x33302e, 0.92), furn: sw(0x4a3a2c, 0.5), glow: sw(0xff5a20, 1, { glow: 1 }) }),
  marksman: kit({ weapon: 'sniper', carrier: 0, head: 'boonie', ghillie: 1, pads: 0,
    cloth: cam(0x4c5c3f, 0x36452d, 0x6a7652), web: sw(0x38402c, 0.92), plate: sw(0x30382a, 0.85), helm: sw(0x4c5c3f, 0.9), mask: sw(0x3a4630, 0.95), furn: sw(0x47503a, 0.8), glow: sw(0xff2a24, 1, { glow: 1 }) }),
  heavy: kit({ weapon: 'lmg', shroud: 1, bulk: 1.12, limb: 1.15, carrier: 2, pack: 'plate', head: 'visor', pads: 2, plates: 1, ammo: 1, hipX: 0.1,
    cloth: cam(0x3d4046, 0x303238, 0x4c5057), web: sw(0x303236, 0.88), plate: sw(0x34363b, 0.5, { v: 0.12 }), helm: sw(0x34363b, 0.45), mask: sw(0x2f3033, 0.92), glow: sw(0xff2020, 1, { glow: 1 }) }),
  juggernaut: kit({ weapon: 'hmg', shroud: 1, bulk: 1.26, limb: 1.32, carrier: 3, pack: 'ammo', head: 'jugg', pads: 2, plates: 2, hipX: 0.112,
    cloth: cam(0x3b4038, 0x30342e, 0x484d44), web: sw(0x30332e, 0.9), plate: sw(0x33362f, 0.48, { v: 0.14 }), helm: sw(0x33362f, 0.42), mask: sw(0x2f302e, 0.92), glow: sw(0xff1a10, 1, { glow: 1 }) }),
};

// scattered leafy clumps (ghillie suit)
function clumps(P, k, rnd, pts, n, size) {
  const tones = [k.cloth, k.mask, k.web];
  for (let j = 0; j < n; j++) {
    const a = pts[j % pts.length], s = size * (0.6 + rnd() * 0.8);
    P.add(ball(1, 1, 1, 5, 2), tones[j % 3], TR(a[0] + (rnd() - 0.5) * 0.06, a[1] + (rnd() - 0.5) * 0.05, a[2] + (rnd() - 0.5) * 0.06, rnd() * 3, rnd() * 3, rnd() * 3, s * (0.5 + rnd()), s * (0.35 + rnd() * 0.5), s * (0.6 + rnd())));
  }
}

function buildTorso(k) {
  const P = new Part(), b = k.bulk, S = 16, cz = 0.143 * b; // cz: distance of the carrier front / back from the spine
  P.add(loft([[-0.14, 0, 0, 0, 0.005], [-0.13, 0.15 * b, 0.1 * b, 0, 0.005, 2.3], [-0.04, 0.15 * b, 0.1 * b, 0, 0.005, 2.3], [0.08, 0.162 * b, 0.108 * b, 0, 0, 2.4], [0.2, 0.18 * b, 0.12 * b, 0, -0.005, 2.5],
    [0.3, 0.19 * b, 0.122 * b, 0, -0.005, 2.5], [0.37, 0.186 * b, 0.112 * b, 0, 0, 2.5], [0.415, 0.162 * b, 0.095 * b, 0, 0.005, 2.3], [0.445, 0.105, 0.075, 0, 0.01, 2.2], [0.47, 0.064, 0.064, 0, 0.012], [0.485, 0, 0, 0, 0.012]], S), k.cloth);
  if (k.carrier) { // plate carrier: shell, plates, shoulder straps
    P.add(loft([[0.025, 0.162 * b, 0.112 * b, 0, 0, 3, 1], [0.045, 0.177 * b, 0.131 * b, 0, 0, 3.2], [0.2, 0.193 * b, cz, 0, -0.006, 3.2], [0.33, 0.197 * b, 0.141 * b, 0, -0.006, 3.2], [0.385, 0.176 * b, 0.116 * b, 0, 0, 3], [0.405, 0.15 * b, 0.086 * b, 0, 0.004, 2.6], [0.405, 0, 0, 0, 0.004]], S), k.web);
    P.add(cbox(0.25 * b, 0.27, 0.03, 0.012), k.carrier > 1 ? k.plate : k.web, TR(0, 0.225, -cz + 0.002)).add(cbox(0.26 * b, 0.3, 0.03, 0.012), k.carrier > 1 ? k.plate : k.web, TR(0, 0.215, cz - 0.008));
    for (const sx of [-1, 1]) P.add(box(0.066, 0.03, 0.21), k.web, TR(sx * 0.108 * b, 0.43, 0.002, 0, 0, -sx * 0.22)).add(box(0.04, 0.11, 0.11), k.web, TR(sx * (0.197 * b + 0.012), 0.13, 0.005));
  } else { // light chest rig on an H harness
    P.add(bplate(0.34, 0.15, 0.03, 0.135, 6), k.web, TR(0, 0.13, 0.005));
    for (const sx of [-1, 1]) { limb(P, P3(sx * 0.09, 0.2, -0.125), P3(sx * 0.1, 0.435, 0.0), [[0, 0.02], [1, 0.02]], k.web, 5, 0.4); limb(P, P3(sx * 0.1, 0.435, 0.0), P3(sx * 0.07, 0.16, 0.125), [[0, 0.02], [1, 0.02]], k.web, 5, 0.4); }
    P.add(loft([[0.045, 0.158, 0.106, 0, 0.002, 2.4, 1], [0.085, 0.165, 0.112, 0, 0.002, 2.4, 1]], S), k.web);
  }
  // front pouches: magazines (or two belt boxes for machine gunners), admin pouch on the left chest (the stock sits on the right)
  const pz = -(k.carrier ? cz : 0.165) - 0.02;
  if (k.ammo) for (const x of [-0.07, 0.07]) P.add(box(0.115, 0.13, 0.06), k.web, TR(x * b, 0.105, pz - 0.008));
  else for (const x of [-0.08, 0, 0.08]) P.add(box(0.07, 0.125, 0.042), k.web, TR(x * b, 0.105, pz)).add(box(0.05, 0.034, 0.024), C_POLY, TR(x * b, 0.178, pz));
  if (k.carrier) P.add(box(0.1, 0.07, 0.028), k.web, TR(-0.078 * b, 0.3, -cz - 0.01));
  // radio with whip antenna behind the left shoulder
  P.add(cbox(0.062, 0.13, 0.042, 0.008), C_POLY, TR(-0.15 * b, 0.25, cz * 0.92 + 0.012, 0, -0.35, 0));
  limb(P, P3(-0.155 * b, 0.31, cz * 0.92 + 0.016), P3(-0.19 * b, 0.68, cz + 0.07), [[0, 0.006], [1, 0.0035]], C_POLY, 4);
  // back
  const bz = k.carrier ? cz : 0.125; let lz = bz + 0.004; // lz: where the rear marker light sits
  if (k.pack === 'small' || k.pack === 'large') {
    const L = k.pack === 'large' ? 1 : 0, zc = bz + 0.062 + L * 0.02, hw = 0.125 + L * 0.02, hd = 0.068 + L * 0.022, top = 0.36 + L * 0.06;
    P.add(loft([[0.05, 0, 0, 0, zc], [0.055, hw * 0.9, hd * 0.85, 0, zc, 3.4], [0.1, hw, hd, 0, zc, 3.4], [top - 0.07, hw * 0.97, hd * 0.95, 0, zc, 3.4], [top - 0.01, hw * 0.8, hd * 0.7, 0, zc, 3], [top, 0, 0, 0, zc]], 12), k.web);
    P.add(box(0.17, 0.12, 0.04), k.web, TR(0, 0.15, zc + hd + 0.008)); lz = zc + hd + 0.002;
    if (L) P.add(cyl(0.05, 0.05, 0.27, 8), k.cloth, TR(-0.135, top + 0.035, zc, 0, 0, -PI / 2)); // bedroll across the top
  } else if (k.pack === 'plate') {
    P.add(cbox(0.2, 0.2, 0.07, 0.012), k.plate, TR(0, 0.24, bz + 0.03)); lz = bz + 0.068;
  } else if (k.pack === 'ammo') {
    P.add(cbox(0.34, 0.4, 0.17, 0.02), k.plate, TR(0, 0.23, bz + 0.075)).add(cbox(0.24, 0.1, 0.12, 0.012), k.web, TR(0, 0.47, bz + 0.07)); lz = bz + 0.163;
  } else P.add(box(0.17, 0.26, 0.035), k.web, TR(0, 0.25, bz + 0.012)), lz = bz + 0.032;
  if (k.carrier > 1) { // heavy armour: collar, pauldrons, abdomen plate
    const hi = k.carrier > 2 ? 0.57 : 0.485, cr = k.carrier > 2 ? 0.16 : 0.118;
    P.add(loft([[0.4, cr * 0.92, cr * 0.92, 0, 0.012, 2.2, 1], [hi, cr, cr, 0, 0.012, 2.2], [hi + 0.008, cr - 0.014, cr - 0.014, 0, 0.012, 2.2], [0.43, cr - 0.04, cr - 0.035, 0, 0.012, 2.2]], 14), k.plate);
    for (const sx of [-1, 1]) P.add(ball(0.088 * Math.min(b, 1.14), 0.075 * b, 0.105 * b, 9, 3, -0.15, PI / 2), k.plate, TR(sx * Math.min(0.208 * b, 0.238), 0.4, 0.0, 0, 0, -sx * 0.6)); // capped: the hit box is 0.31 wide
    P.add(bplate(0.24 * b, 0.12, 0.02, 0.15 * b, 5), k.plate, TR(0, -0.03, 0.0));
  }
  if (k.ghillie) { const r = rng(7); clumps(P, k, r, [[-0.17, 0.43, 0.02], [0.17, 0.43, 0.02], [-0.1, 0.44, 0.08], [0.1, 0.44, 0.08], [0, 0.4, 0.13], [-0.14, 0.33, 0.12], [0.14, 0.33, 0.12], [0, 0.3, 0.15], [-0.19, 0.36, -0.02], [0.19, 0.36, -0.02]], 20, 0.075); }
  // team accent lights: one on each shoulder strap, a strip on the left chest and one high on the back
  for (const sx of [-1, 1]) P.add(box(0.028, 0.01, 0.028), k.glow, TR(sx * 0.108 * b, 0.452, -0.035));
  P.add(box(0.055, 0.016, 0.008), k.glow, TR(-0.078 * b, 0.352, -(k.carrier ? cz + 0.004 : 0.118)));
  P.add(box(0.075, 0.018, 0.008), k.glow, TR(0, 0.335, lz));
  return P.build();
}

function buildPelvis(k) {
  const P = new Part(), b = k.bulk, S = 14;
  P.add(loft([[0.17, 0, 0, 0, 0.005], [0.165, 0.148 * b, 0.098 * b, 0, 0.005, 2.3], [0.09, 0.156 * b, 0.106 * b, 0, 0.005, 2.3], [0.02, 0.166 * b, 0.116 * b, 0, 0.008, 2.4], [-0.06, 0.156 * b, 0.112 * b, 0, 0.01, 2.3], [-0.115, 0.095 * b, 0.09 * b, 0, 0.008], [-0.14, 0, 0, 0, 0.008]], S), k.cloth);
  P.add(loft([[0.04, 0.172 * b, 0.123 * b, 0, 0.006, 2.5, 1], [0.092, 0.17 * b, 0.121 * b, 0, 0.006, 2.5, 1]], S), k.web); // battle belt
  P.add(cbox(0.05, 0.04, 0.014, 0.004), C_STEEL, TR(0, 0.066, -0.117 * b - 0.004));
  for (const x of [-0.07, -0.118]) P.add(box(0.038, 0.09, 0.036), k.web, TR(x * b, 0.045, -0.112 * b - 0.016)); // pistol magazines
  P.add(cbox(0.042, 0.15, 0.09, 0.01), C_POLY, TR(0.182 * b, -0.045, -0.005, 0, 0, -0.07)).add(cbox(0.03, 0.07, 0.046, 0.008), C_GUN, TR(0.188 * b, 0.052, 0.026, -0.3)); // holster and pistol grip
  P.add(box(0.1, 0.12, 0.06), k.web, TR(-0.135 * b, -0.005, 0.1 * b, 0, 0.5, 0)); // dump pouch
  if (k.pack !== 'ammo') P.add(box(0.15, 0.085, 0.06), k.web, TR(0, 0.05, 0.135 * b)); // medical pouch
  if (k.plates) P.add(bplate(0.2 * b, 0.17, 0.02, 0.12 * b, 5), k.plate, TR(0, -0.045, 0.012)); // groin protector
  return P.build();
}

function buildHead(k) {
  const P = new Part(), hy = RIG.headY, face = k.face === 'bare' ? C_SKIN : k.mask;
  P.add(loft([[-0.07, 0.058, 0.06, 0, 0.01], [0, 0.054, 0.058, 0, 0.006], [0.08, 0.052, 0.056, 0, 0]], 10), k.face === 'bare' ? k.mask : face); // neck (gaiter)
  P.add(ball(0.079, 0.116, 0.099, 12, 7), face, TR(0, hy, 0), (v) => { const t = (hy - v.y) / 0.116; if (t > 0) { v.x *= 1 - 0.3 * t * t; v.z = v.z * (1 - 0.12 * t) - 0.012 * t; } });
  P.add(box(0.024, 0.04, 0.03), face, TR(0, hy - 0.005, -0.098, 0.25));
  if (!k.goggles && k.nvg !== 'down' && k.head !== 'visor' && k.head !== 'jugg') for (const sx of [-1, 1]) P.add(box(0.024, 0.009, 0.008), C_EYE, TR(sx * 0.03, hy + 0.022, -0.091));
  const headset = () => { for (const sx of [-1, 1]) P.add(ball(0.022, 0.042, 0.036, 8, 4), C_POLY, TR(sx * 0.086, hy - 0.012, 0.012)).add(box(0.006, 0.014, 0.014), k.glow, TR(sx * 0.108, hy - 0.012, 0.012)); limb(P, P3(-0.09, hy - 0.03, -0.01), P3(-0.035, hy - 0.062, -0.095), [[0, 0.0045], [1, 0.006]], C_POLY, 4); };
  if (k.head === 'helmet') {
    P.add(loft([[0.15, 0.113, 0.13, 0, 0.008, 2.15, 1], [0.185, 0.117, 0.134, 0, 0.008, 2.15], [0.228, 0.108, 0.125, 0, 0.008, 2.1], [0.258, 0.085, 0.1, 0, 0.008], [0.276, 0.048, 0.058, 0, 0.008], [0.283, 0, 0, 0, 0.008]], 16), k.helm, null,
      (v) => { v.y -= (v.z - 0.008) * 0.17 * Math.max(0, 1 - (v.y - 0.15) / 0.06); }); // high brow, low nape
    P.add(loft([[0.203, 0.1168, 0.1338, 0, 0.008, 2.15, 1], [0.221, 0.1125, 0.1295, 0, 0.008, 2.15, 1]], 16), k.band); // faction helmet band
    for (const sx of [-1, 1]) { P.add(cbox(0.012, 0.024, 0.09, 0.004), C_POLY, TR(sx * 0.1185, 0.18, 0.012)); limb(P, P3(sx * 0.104, 0.155, -0.012), P3(sx * 0.05, 0.036, -0.052), [[0, 0.007], [1, 0.007]], k.web, 4, 0.4); }
    P.add(cbox(0.046, 0.04, 0.014, 0.004), C_POLY, TR(0, 0.214, -0.119)).add(box(0.07, 0.045, 0.03), k.web, TR(0, 0.183, 0.14)).add(box(0.07, 0.02, 0.042), k.web, TR(0, 0.028, -0.06)); // shroud, counterweight, chin cup
    headset();
    P.add(box(0.03, 0.012, 0.022), k.glow, TR(0, 0.212, 0.139)); // rear marker light
  } else if (k.head === 'none') { // balaclava, strap and headset only
    P.add(loft([[hy + 0.004, 0.083, 0.103, 0, 0, 2, 1], [hy + 0.034, 0.083, 0.103, 0, 0, 2, 1]], 12), k.web); headset();
    P.add(box(0.03, 0.012, 0.01), k.glow, TR(0, hy + 0.02, 0.104));
  } else if (k.head === 'boonie') {
    P.add(loft([[0.2, 0.094, 0.106, 0, 0.004, 2, 1], [0.262, 0.09, 0.1, 0, 0.004], [0.278, 0.06, 0.07, 0, 0.004], [0.283, 0, 0, 0, 0.004]], 12), k.cloth);
    P.add(loft([[0.212, 0.094, 0.106, 0, 0.004], [0.204, 0.186, 0.196, 0, 0.004, 2, 1], [0.197, 0.186, 0.196, 0, 0.004, 2, 1], [0.203, 0.094, 0.106, 0, 0.004]], 14), k.cloth, null,
      (v) => { if (Math.hypot(v.x, v.z) > 0.13) v.y += Math.sin(Math.atan2(v.z, v.x) * 3 + 1) * 0.012 - 0.014; }); // floppy brim
    P.add(bplate(0.26, 0.17, 0.012, 0.11, 5), k.mask, TR(0, 0.12, 0.0, 0.12, PI, 0)); // neck veil
    clumps(P, k, rng(3), [[0, 0.285, 0], [-0.08, 0.275, 0.03], [0.08, 0.275, 0.03], [0, 0.215, 0.16], [-0.14, 0.212, 0.08], [0.14, 0.212, 0.08], [-0.1, 0.212, -0.12], [0.1, 0.212, -0.12]], 9, 0.055);
    P.add(box(0.03, 0.012, 0.008), k.glow, TR(0, 0.232, 0.108)).add(box(0.008, 0.012, 0.03), k.glow, TR(-0.097, 0.232, 0.004)).add(box(0.008, 0.012, 0.03), k.glow, TR(0.097, 0.232, 0.004));
  } else if (k.head === 'visor') { // heavy helmet with a ballistic face shield
    P.add(loft([[0.12, 0.122, 0.138, 0, 0.012, 2.2, 1], [0.18, 0.127, 0.144, 0, 0.012, 2.2], [0.235, 0.117, 0.134, 0, 0.012, 2.1], [0.268, 0.09, 0.105, 0, 0.012], [0.288, 0.05, 0.06, 0, 0.012], [0.296, 0, 0, 0, 0.012]], 16), k.helm, null,
      (v) => { v.y -= (v.z - 0.15) * 0.2 * Math.max(0, 1 - (v.y - 0.12) / 0.07); });
    P.add(bplate(0.25, 0.15, 0.008, 0.134, 7), C_LENS, TR(0, 0.105, 0.004)).add(bplate(0.27, 0.022, 0.014, 0.133, 7), k.helm, TR(0, 0.187, 0.004));
    P.add(loft([[0.2, 0.1245, 0.1415, 0, 0.012, 2.2, 1], [0.218, 0.121, 0.138, 0, 0.012, 2.2, 1]], 16), k.band);
    P.add(bplate(0.09, 0.008, 0.004, 0.144, 3), k.glow, TR(0, 0.19, 0.004)).add(box(0.034, 0.014, 0.022), k.glow, TR(0, 0.21, 0.153));
    for (const sx of [-1, 1]) P.add(box(0.008, 0.016, 0.03), k.glow, TR(sx * 0.129, 0.17, 0.02));
  } else if (k.head === 'jugg') { // bomb-suit helmet: big dome, full face plate with a lit vision slit
    P.add(loft([[0.05, 0.128, 0.143, 0, 0.01, 2.3, 1], [0.15, 0.14, 0.155, 0, 0.01, 2.3], [0.22, 0.132, 0.148, 0, 0.01, 2.2], [0.265, 0.1, 0.115, 0, 0.01], [0.29, 0.055, 0.065, 0, 0.01], [0.299, 0, 0, 0, 0.01]], 16), k.helm);
    P.add(bplate(0.2, 0.16, 0.016, 0.148, 6), C_LENS, TR(0, 0.125, 0.008)).add(bplate(0.24, 0.03, 0.022, 0.147, 6), k.helm, TR(0, 0.215, 0.008)).add(bplate(0.24, 0.035, 0.024, 0.147, 6), k.helm, TR(0, 0.04, 0.008));
    P.add(bplate(0.15, 0.012, 0.004, 0.165, 4), k.glow, TR(0, 0.158, 0.008)).add(box(0.04, 0.016, 0.02), k.glow, TR(0, 0.2, 0.158));
    for (const sx of [-1, 1]) P.add(cbox(0.03, 0.07, 0.06, 0.008), k.plate, TR(sx * 0.145, 0.12, 0.02)).add(box(0.008, 0.02, 0.03), k.glow, TR(sx * 0.162, 0.13, 0.02));
  }
  if (k.nvg === 'down') { // night-vision binocular over the eyes; the lenses carry the team glow
    P.add(cbox(0.022, 0.02, 0.055, 0.004), C_POLY, TR(0, 0.194, -0.148, 0.55)).add(cbox(0.078, 0.024, 0.03, 0.006), C_POLY, TR(0, 0.166, -0.15));
    for (const sx of [-1, 1]) P.add(cyl(0.0185, 0.021, 0.09, 8), C_POLY, TR(sx * 0.033, 0.158, -0.105, -PI / 2)).add(cyl(0.0155, 0.0155, 0.005, 8), { ...k.glow, r: k.glow.r * NVG_LENS, g: k.glow.g * NVG_LENS, b: k.glow.b * NVG_LENS }, TR(sx * 0.033, 0.158, -0.192, -PI / 2));
  } else if (k.nvg === 'up') { // flipped up on the helmet
    P.add(cbox(0.022, 0.02, 0.05, 0.004), C_POLY, TR(0, 0.236, -0.136, -0.6)).add(cbox(0.078, 0.024, 0.03, 0.006), C_POLY, TR(0, 0.252, -0.152, -0.57));
    for (const sx of [-1, 1]) P.add(cyl(0.0185, 0.021, 0.09, 8), C_POLY, TR(sx * 0.033, 0.212, -0.128, -0.57));
    P.add(box(0.03, 0.008, 0.006), k.glow, TR(0, 0.186, -0.124)); // brow light
  }
  if (k.goggles) P.add(cbox(0.13, 0.046, 0.03, 0.012), C_LENS, TR(0, hy + 0.02, -0.087));
  return P.build();
}

// arms and weapon are one rigid piece that pitches about the shoulder line (the origin of this part)
function buildArms(k) {
  const P = new Part(), b = k.bulk, l = k.limb, GX = 0.1, GY = -0.045, gz = -(b - 1) * 0.13, W = k.weapon;
  const gb = (w, h, z0, z1, yo = 0, xo = 0, s = C_GUN, bev = 0.006) => P.add(cbox(w, h, Math.abs(z1 - z0), bev), s, TR(GX + xo, GY + yo, (z0 + z1) / 2 + gz));
  const gc = (r0, r1, z0, z1, yo = 0, xo = 0, s = C_GUN, S = 8) => P.add(cyl(r0, r1, Math.abs(z1 - z0), S), s, TR(GX + xo, GY + yo, z0 + gz, -PI / 2));
  const grip = (z) => P.add(cbox(0.028, 0.09, 0.042, 0.007), C_POLY, TR(GX, GY - 0.09, z + gz, -0.3));
  let gripZ = -0.37, handZ = -0.6, handY = -0.052;
  if (W === 'carbine') {
    gb(0.034, 0.105, -0.15, -0.2, -0.032, 0, C_POLY); gb(0.03, 0.06, -0.19, -0.31, -0.028, 0, C_POLY); gc(0.014, 0.014, -0.18, -0.34);
    gb(0.038, 0.078, -0.33, -0.535, -0.012); gb(0.022, 0.012, -0.335, -0.79, 0.034); grip(gripZ);
    P.add(cbox(0.026, 0.1, 0.056, 0.006), C_POLY, TR(GX, GY - 0.098, -0.468 + gz, 0.14)).add(cbox(0.026, 0.075, 0.054, 0.006), C_POLY, TR(GX, GY - 0.172, -0.487 + gz, 0.36));
    gb(0.044, 0.052, -0.535, -0.8, -0.004, 0, k.furn, 0.01); P.add(cbox(0.024, 0.07, 0.028, 0.006), C_POLY, TR(GX, GY - 0.06, -0.632 + gz, 0.1));
    gc(0.008, 0.008, -0.8, -0.905);
    if (k.supp) gc(0.019, 0.019, -0.8, -0.95); else gc(0.0115, 0.0125, -0.905, -0.95, 0, 0, C_GUN, 6);
    if (k.supp) { gb(0.03, 0.014, -0.4, -0.5, 0.047); gc(0.0175, 0.0175, -0.39, -0.5, 0.075); P.add(cyl(0.013, 0.013, 0.003, 8), C_LENS, TR(GX, GY + 0.075, -0.5 + gz, -PI / 2)); }
    else { gb(0.03, 0.016, -0.42, -0.48, 0.048); gb(0.034, 0.042, -0.425, -0.475, 0.076, 0, C_GUN, 0.008); }
    gc(0.011, 0.0135, -0.69, -0.765, 0.002, -0.034, C_POLY, 6); gb(0.008, 0.02, -0.765, -0.78, 0.05);
  } else if (W === 'lmg' || W === 'hmg') {
    const H = W === 'hmg' ? 1 : 0, w = 1 + H * 0.22;
    gb(0.036 * w, 0.1 * w, -0.15, -0.21, -0.03, 0, C_POLY); gb(0.032 * w, 0.07 * w, -0.2, -0.33, -0.022, 0, C_POLY);
    gb(0.05 * w, 0.095 * w, -0.33, -0.6, -0.012); gb(0.046 * w, 0.022, -0.4, -0.59, 0.046 * w); grip(gripZ);
    P.add(cbox(0.085 * w, 0.115 * w, 0.125 * w, 0.01), k.plate, TR(GX - 0.014, GY - 0.118 * w, -0.5 + gz)); // belt box
    gb(0.05 * w, 0.056 * w, -0.6, -0.8, -0.006, 0, k.furn, 0.01);
    if (k.shroud) gc(0.022 * w, 0.022 * w, -0.78, -0.9 - H * 0.03, 0.004, 0, C_GUN, 8);
    gc(0.011 * w, 0.011 * w, -0.8, -0.925 - H * 0.03); gc(0.011 * w, 0.017 * w, -0.925 - H * 0.03, -0.965 - H * 0.03, 0, 0, C_GUN, 6);
    gb(0.012, 0.012, -0.56, -0.68, 0.085 * w); gb(0.012, 0.034, -0.56, -0.572, 0.066 * w); gb(0.012, 0.034, -0.668, -0.68, 0.066 * w); // carry handle
    for (const sx of [-1, 1]) gc(0.005, 0.005, -0.64, -0.86, -0.045 * w, sx * 0.015, C_GUN, 4); // folded bipod
    gb(0.03, 0.034, -0.43, -0.49, 0.074 * w, 0, C_GUN, 0.008); handY = -0.056 * w;
  } else if (W === 'shotgun') {
    gb(0.034, 0.1, -0.15, -0.2, -0.04, 0, C_POLY); gb(0.03, 0.07, -0.19, -0.37, -0.03, 0, k.furn, 0.01);
    gb(0.04, 0.07, -0.36, -0.53, -0.008); gripZ = -0.395; grip(gripZ);
    gc(0.0115, 0.0115, -0.53, -0.93, 0.012); gc(0.016, 0.016, -0.92, -0.955, 0.012, 0, C_STEEL, 8); gc(0.012, 0.012, -0.53, -0.9, -0.02);
    gb(0.046, 0.044, -0.545, -0.69, -0.02, 0, k.furn, 0.01); P.add(box(0.012, 0.03, 0.11), C_SHELL, TR(GX - 0.027, GY - 0.004, -0.45 + gz));
    gb(0.01, 0.018, -0.5, -0.515, 0.036); gb(0.008, 0.016, -0.9, -0.91, 0.03); handY = -0.05;
  } else { // sniper: long scoped rifle with a camouflage-wrapped stock
    gb(0.036, 0.115, -0.13, -0.19, -0.03, 0, C_POLY); gb(0.034, 0.085, -0.18, -0.37, -0.03, 0, k.furn, 0.012); gb(0.03, 0.02, -0.22, -0.34, 0.022, 0, C_POLY);
    gb(0.04, 0.062, -0.37, -0.59, -0.006); gripZ = -0.405; grip(gripZ); P.add(cbox(0.028, 0.07, 0.075, 0.006), C_POLY, TR(GX, GY - 0.07, -0.5 + gz));
    gb(0.046, 0.046, -0.59, -0.82, -0.012, 0, k.furn, 0.012); gc(0.0115, 0.009, -0.59, -0.93); gc(0.018, 0.018, -0.9, -1.03);
    gc(0.015, 0.015, -0.42, -0.66, 0.07); gc(0.02, 0.02, -0.385, -0.43, 0.07); gc(0.016, 0.025, -0.65, -0.7, 0.07); gc(0.025, 0.025, -0.7, -0.75, 0.07);
    P.add(cyl(0.02, 0.02, 0.003, 8), C_LENS, TR(GX, GY + 0.07, -0.75 + gz, -PI / 2));
    gb(0.016, 0.03, -0.47, -0.485, 0.05); gb(0.016, 0.03, -0.6, -0.615, 0.05); P.add(cyl(0.009, 0.009, 0.02, 6), C_GUN, TR(GX, GY + 0.083, -0.54 + gz));
    P.add(cyl(0.005, 0.007, 0.04, 5), C_STEEL, TR(GX + 0.02, GY, -0.4 + gz, 0, 0, -1.2));
    for (const sx of [-1, 1]) gc(0.005, 0.005, -0.66, -0.84, -0.04, sx * 0.015, C_GUN, 4);
    handY = -0.058;
  }
  // arms: right hand on the pistol grip, left hand under the fore-end
  const shX = 0.195 * (1 + (b - 1) * 0.7), L1 = 0.32, L2 = 0.33, sides = [
    { sx: 1, S: P3(shX, 0, 0), H: P3(GX + 0.004, GY - 0.092, gripZ + gz - 0.004), pole: P3(0.42, -1, 0.35) },
    { sx: -1, S: P3(-shX + 0.01, -0.005, -0.03), H: P3(GX - 0.012, GY + handY, handZ + gz), pole: P3(-0.4, -1, 0.05) }];
  for (const { sx, S, H, pole } of sides) {
    const E = joint(S, H, pole, L1, L2), Wr = E.clone().lerp(H, 1 - 0.085 / Math.max(0.1, E.distanceTo(H)));
    const m = limb(P, S, E, [[0, 0.066 * l], [0.35, 0.057 * l], [0.75, 0.048 * l], [1, 0.047 * l]], k.cloth, 9);
    const L = S.distanceTo(E), out = new V3(sx, 0.15, 0).normalize();
    P.add(loft([[L * 0.28, 0.062 * l, 0.062 * l, 0, 0, 2, 1], [L * 0.52, 0.056 * l, 0.056 * l, 0, 0, 2, 1]], 9), k.band, m); // faction brassard
    P.add(box(0.012, 0.03, 0.034), k.glow, TR(...S.clone().lerp(E, 0.4).addScaledVector(out, 0.058 * l).toArray())); // brassard light
    limb(P, E, Wr, [[0, 0.047 * l], [0.3, 0.045 * l], [0.85, 0.034 * l], [1, 0.032 * l]], k.cloth, 8);
    limb(P, Wr, H, [[0, 0.034], [1, 0.037]], C_GLOVE, 6);
    P.add(ball(0.038, 0.044, 0.05, 7, 4), C_GLOVE, TR(H.x, H.y, H.z));
    if (k.pads > 1) P.add(ball(0.055 * l, 0.05 * l, 0.055 * l, 7, 3), k.plate, TR(E.x, E.y, E.z)); // elbow pad
    if (k.ghillie) clumps(P, k, rng(11 + sx), [S.clone().lerp(E, 0.15).toArray(), S.clone().lerp(E, 0.5).toArray(), S.clone().lerp(E, 0.8).toArray()].map((a) => [a[0] + sx * 0.03, a[1] + 0.03, a[2]]), 5, 0.06);
  }
  return P.build();
}

function buildThigh(k, sx) {
  const P = new Part(), l = k.limb;
  P.add(loft([[0.092, 0], [0.06, 0.07 * l, 0.075 * l, 0, 0.004], [0, 0.09 * l, 0.097 * l, sx * 0.004, 0.006], [-0.1, 0.089 * l, 0.096 * l, sx * 0.004, 0.006], [-0.24, 0.076 * l, 0.082 * l, 0, 0.004], [-0.38, 0.061 * l, 0.066 * l],
    [-0.46, 0.056 * l, 0.058 * l], [-0.505, 0.04 * l, 0.042 * l], [-0.52, 0]], 12), k.cloth);
  P.add(box(0.032, 0.15, 0.11), k.cloth, TR(sx * 0.083 * l, -0.21, 0.002, 0, 0, sx * 0.06)); // cargo pocket
  if (k.plates) P.add(bplate(0.15 * l, 0.25, 0.018, 0.088 * l, 5), k.plate, TR(0, -0.2, 0.004)); // thigh guard
  return P.build();
}
function buildShin(k, sx) {
  const P = new Part(), l = k.limb;
  P.add(loft([[0.058, 0], [0.035, 0.045 * l, 0.047 * l], [0, 0.057 * l, 0.06 * l], [-0.08, 0.055 * l, 0.062 * l, 0, 0.008], [-0.17, 0.053 * l, 0.064 * l, 0, 0.014], [-0.27, 0.043 * l, 0.049 * l, 0, 0.008], [-0.3, 0.046 * l, 0.051 * l, 0, 0.006, 2, 1]], 12), k.cloth);
  P.add(loft([[-0.285, 0.046 * l, 0.051 * l, 0, 0.006, 2.2, 1], [-0.33, 0.044 * l, 0.049 * l, 0, 0.006, 2.2], [-0.385, 0.041 * l, 0.046 * l, 0, 0.006, 2.2], [-0.42, 0.03, 0.035, 0, 0.006], [-0.428, 0, 0, 0, 0.006]], 10), C_BOOT); // boot shaft
  if (k.pads) P.add(ball(0.052 * l, 0.036, 0.064, 8, 3, 0, PI / 2), k.plate, TR(0, -0.008, -0.04 * l, -PI / 2)); // knee pad
  if (k.plates) P.add(bplate(0.12 * l, 0.25, 0.016, 0.057 * l, 5), k.plate, TR(0, -0.17, 0.008)); // shin guard
  return P.build();
}
// boot, origin at the ankle (0.075 above the sole); lofted from heel to toe
function buildFoot(k, sx) {
  const P = new Part(), w = 1 + (k.limb - 1) * 0.6;
  P.add(loft([[-0.08, 0, 0, 0, -0.036], [-0.066, 0.036 * w, 0.033, 0, -0.036, 2.6], [-0.03, 0.044 * w, 0.048, 0, -0.023, 2.6], [0.02, 0.046 * w, 0.046, 0, -0.026, 2.6], [0.08, 0.049 * w, 0.034, 0, -0.037, 2.6],
    [0.15, 0.049 * w, 0.027, 0, -0.043, 2.6], [0.195, 0.04 * w, 0.023, 0, -0.046, 2.6], [0.215, 0.022 * w, 0.014, 0, -0.05], [0.223, 0, 0, 0, -0.052]], 10), C_BOOT, TR(0, 0, 0, -PI / 2));
  P.add(cbox(0.1 * w, 0.022, 0.295, 0.007), C_SOLE, TR(0, -0.065, -0.072));
  return P.build();
}

const skinCache = {};
// geometry set for one skin (enemy kind or 'ally'); built once, shared by every soldier wearing it
export function getSkin(name) {
  if (skinCache[name]) return skinCache[name];
  const k = KITS[name] || KITS.grunt;
  const torso = buildTorso(k);
  return (skinCache[name] = { name, bulk: k.bulk, hipX: k.hipX, back: torso.boundingBox.max.z, front: -torso.boundingBox.min.z, torso, pelvis: buildPelvis(k), head: buildHead(k), arms: buildArms(k),
    thigh: [buildThigh(k, -1), buildThigh(k, 1)], shin: [buildShin(k, -1), buildShin(k, 1)], foot: [buildFoot(k, -1), buildFoot(k, 1)] });
}
export const SKIN_NAMES = Object.keys(KITS);

// the one lit material of all soldiers: per-vertex roughness / metalness / emissive from colour alpha, an albedo-proportional
// fill and a thin rim so silhouettes never sink into the dark. mat.userData.look holds the live uniforms.
export function makeSoldierMaterial() {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0 });
  const u = mat.userData.look = { uSolFill: { value: LOOK.fill }, uSolRim: { value: new THREE.Color(LOOK.rim[0], LOOK.rim[1], LOOK.rim[2]) }, uSolGlow: { value: LOOK.glow }, uSolMetal: { value: LOOK.metal } };
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uSolFill;\nuniform vec3 uSolRim;\nuniform float uSolGlow;\nuniform float uSolMetal;')
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
	#ifdef USE_COLOR_ALPHA
		if ( vColor.a < 1.5 ) {
			metalnessFactor = step( 0.5, vColor.a ) * uSolMetal;
			roughnessFactor = clamp( fract( vColor.a * 2.0 ) / 0.98, 0.06, 1.0 );
		}
	#endif`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
	float solRim = 1.0 - saturate( dot( normalize( vViewPosition ), normal ) );
	totalEmissiveRadiance += diffuseColor.rgb * uSolFill + uSolRim * ( solRim * solRim * solRim );
	#ifdef USE_COLOR_ALPHA
		if ( vColor.a > 1.5 ) totalEmissiveRadiance += vColor.rgb * uSolGlow;
	#endif`);
  };
  return mat;
}
