// First-person view models: ten procedural firearms with gloved hands, PBR materials with generated
// detail maps, a multi-plane muzzle flash and the per-part animation (reloads, bolts, pumps, cylinders).
// Model space: gun points down -Z, 1 unit = 0.26 m on screen (the view root is scaled), near plane = 0.19 units.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

// ---- look constants (nobody saw the picture while writing these: tune by eye)
const WEAR = 3.2;            // how much chamfered edges brighten (worn finish); 0 disables edge wear
const DETAIL_REPEAT = 16;    // detail-map repeats per model unit
const GRAIN = 0.11;          // normal strength of the fine metal / polymer grain
const WEAVE = 0.55;          // normal strength of the glove / sleeve cloth weave
const COL = { steel: 0x3c3e43, anod: 0x393b41, poly: 0x34363a, tan: 0x7f6c4e, wood: 0x8a5a34, rubber: 0x303032, bare: 0xa3a6ab, brass: 0xb9923f,
  black: 0x2e2e30, glove: 0x3a3b3e, armor: 0x323337, sleeve: 0x5d644c, lens: 0x3a4666, shell: 0x7c2f26 }; // base albedo per material (sRGB)
const ROUGH = { steel: 0.62, anod: 0.52, poly: 0.8, tan: 0.82, wood: 0.5, rubber: 0.95, bare: 0.36, brass: 0.34, glove: 0.92, armor: 0.48, sleeve: 0.96 }; // roughness before the detail map
const METAL = { steel: 0.85, anod: 0.7, bare: 1, brass: 1, armor: 0.1 };  // metalness (everything else 0)
const EDGE = { steel: 1, anod: 1.2, poly: 0.4, tan: 0.3, wood: 0.25, armor: 0.5, bare: 0.15 }; // per-material share of WEAR
const DOT_COL = [2.6, 0.22, 0.14];   // red-dot reticle (above 1 so bloom catches it)
const TRIT_COL = [0.45, 1.3, 0.6];   // night-sight dots on iron sights
const FLASH_COL = [2.4, 1.75, 0.95]; // muzzle flash tint
const GLASS_OPACITY = 0.12;          // red-dot window tint: keep low so the target stays clear

// ---- procedural detail maps (typed arrays: no canvas needed)
const TS = 128;
const fr = (x) => x - Math.floor(x);
const h3 = (x, y, s) => fr(Math.sin(x * 127.1 + y * 311.7 + s * 74.7) * 43758.5453);
function vn(x, y, px, py, s) { // tiling value noise
  const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi, u = fx * fx * (3 - 2 * fx), w = fy * fy * (3 - 2 * fy);
  const a = h3(xi % px, yi % py, s), b = h3((xi + 1) % px, yi % py, s), c = h3(xi % px, (yi + 1) % py, s), d = h3((xi + 1) % px, (yi + 1) % py, s);
  return a + (b - a) * u + (c - a) * w + (a - b - c + d) * u * w;
}
function field(fn) { const h = new Float32Array(TS * TS); for (let y = 0; y < TS; y++) for (let x = 0; x < TS; x++) h[y * TS + x] = fn(x / TS, y / TS, x, y); return h; }
function tex(d, srgb) {
  const t = new THREE.DataTexture(d, TS, TS, THREE.RGBAFormat); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 4; if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true; return t;
}
function normalTex(h, k) {
  const d = new Uint8Array(TS * TS * 4);
  for (let y = 0; y < TS; y++) for (let x = 0; x < TS; x++) {
    const i = (y * TS + x) * 4, nx = (h[y * TS + (x + TS - 1) % TS] - h[y * TS + (x + 1) % TS]) * k, ny = (h[((y + TS - 1) % TS) * TS + x] - h[((y + 1) % TS) * TS + x]) * k, il = 1 / Math.hypot(nx, ny, 1);
    d[i] = (nx * il * 0.5 + 0.5) * 255; d[i + 1] = (ny * il * 0.5 + 0.5) * 255; d[i + 2] = (il * 0.5 + 0.5) * 255; d[i + 3] = 255;
  }
  return tex(d, false);
}
function colorTex(fn, srgb) { // fn(u, v, x, y, out[3]) with 0..1 components
  const d = new Uint8Array(TS * TS * 4), o = [0, 0, 0];
  for (let y = 0; y < TS; y++) for (let x = 0; x < TS; x++) { const i = (y * TS + x) * 4; fn(x / TS, y / TS, x, y, o); d[i] = o[0] * 255; d[i + 1] = o[1] * 255; d[i + 2] = o[2] * 255; d[i + 3] = 255; }
  return tex(d, srgb);
}

let M = null;
function mats() {
  if (M) return M;
  const grainN = normalTex(field((u, v, x, y) => vn(u * 64, v * 64, 64, 64, 1) * 0.6 + h3(x, y, 2) * 0.4), 2.2);
  const stipN = normalTex(field((u, v) => { const a = vn(u * 40, v * 40, 40, 40, 3); return a * a; }), 4);
  const weaveN = normalTex(field((u, v) => 0.5 + 0.5 * Math.sin(u * Math.PI * 64) * Math.sin(v * Math.PI * 64) + 0.2 * vn(u * 32, v * 32, 32, 32, 4)), 2.4);
  // roughness (G) breakup: soft blotches, long handling scratches along the gun, a little dust
  const roughT = colorTex((u, v, x, y, o) => { const r = 0.74 + 0.2 * vn(u * 6, v * 6, 6, 6, 5) + 0.12 * (vn(u * 4, v * 80, 4, 80, 6) - 0.5) - (h3(x, y, 7) > 0.985 ? 0.2 : 0); o[0] = o[1] = o[2] = Math.min(1, Math.max(0.3, r)); }, false);
  const woodT = colorTex((u, v, x, y, o) => { const g = 0.62 + 0.3 * vn(u * 3, v * 46, 3, 46, 8) + 0.12 * vn(u * 12, v * 128, 12, 128, 9) - 0.2 * Math.pow(vn(u * 2, v * 9, 2, 9, 10), 3); o[0] = Math.min(1, g); o[1] = Math.min(1, g * 0.96); o[2] = Math.min(1, g * 0.9); }, true);
  const camoT = colorTex((u, v, x, y, o) => { const n = vn(u * 5, v * 5, 5, 5, 11) + 0.45 * vn(u * 13, v * 13, 13, 13, 12), t = 0.9 + 0.1 * h3(x, y, 13);
    if (n < 0.55) { o[0] = 0.62 * t; o[1] = 0.66 * t; o[2] = 0.5 * t; } else if (n < 0.8) { o[0] = 0.86 * t; o[1] = 0.82 * t; o[2] = 0.66 * t; } else { o[0] = 0.42 * t; o[1] = 0.42 * t; o[2] = 0.38 * t; } }, true);
  const ns = (s) => new THREE.Vector2(s, s);
  const std = (k, o) => new THREE.MeshStandardMaterial({ color: COL[k], roughness: ROUGH[k] ?? 1, metalness: METAL[k] || 0, vertexColors: true, ...o });
  M = {
    steel: std('steel', { normalMap: grainN, normalScale: ns(GRAIN * 0.7), roughnessMap: roughT }),
    anod: std('anod', { normalMap: grainN, normalScale: ns(GRAIN * 0.5), roughnessMap: roughT }),
    poly: std('poly', { normalMap: stipN, normalScale: ns(GRAIN), roughnessMap: roughT }),
    tan: std('tan', { normalMap: stipN, normalScale: ns(GRAIN), roughnessMap: roughT }),
    wood: std('wood', { map: woodT, normalMap: grainN, normalScale: ns(GRAIN * 0.5), roughnessMap: roughT }),
    rubber: std('rubber', { normalMap: stipN, normalScale: ns(GRAIN * 1.5) }),
    bare: std('bare', { normalMap: grainN, normalScale: ns(GRAIN * 0.3), roughnessMap: roughT }),
    brass: std('brass', { roughnessMap: roughT }),
    black: std('black', {}), shell: std('shell', { roughness: 0.55 }),
    glove: std('glove', { normalMap: weaveN, normalScale: ns(WEAVE) }),
    armor: std('armor', { normalMap: grainN, normalScale: ns(GRAIN) }),
    sleeve: std('sleeve', { map: camoT, normalMap: weaveN, normalScale: ns(WEAVE) }),
    lens: std('lens', { roughness: 0.06, metalness: 1 }),
    glass: new THREE.MeshStandardMaterial({ color: 0x86a6c8, roughness: 0.05, metalness: 0.6, transparent: true, opacity: GLASS_OPACITY, depthWrite: false }),
    dot: new THREE.MeshBasicMaterial({ color: new THREE.Color(DOT_COL[0], DOT_COL[1], DOT_COL[2]) }),
    trit: new THREE.MeshBasicMaterial({ color: new THREE.Color(TRIT_COL[0], TRIT_COL[1], TRIT_COL[2]) }),
  };
  return M;
}

// ---- geometry kit: bakes transformed primitives into one non-indexed buffer per material
const V3 = THREE.Vector3;
const _m = new THREE.Matrix4(), _lm = new THREE.Matrix4(), _n3 = new THREE.Matrix3(), _p = new V3(), _s = new V3(), _q = new THREE.Quaternion(), _e = new THREE.Euler();
const _a = new V3(), _b = new V3(), _d = new V3(), UP = new V3(0, 1, 0), ONE = new V3(1, 1, 1);
const BOXG = new THREE.BoxGeometry(1, 1, 1).toNonIndexed();
class Kit {
  constructor(m) { this.b = {}; this.m = m ? m.clone() : new THREE.Matrix4(); this.tris = 0; }
  add(mat, geo, lm, wear = 0) {
    const g = geo.index ? geo.toNonIndexed() : geo, P = g.attributes.position.array, N = g.attributes.normal.array;
    const o = this.b[mat] || (this.b[mat] = { p: [], n: [], c: [] }), p = o.p, n = o.n, c = o.c;
    _m.multiplyMatrices(this.m, lm); _n3.getNormalMatrix(_m); const flip = _m.determinant() < 0, e = _m.elements, f = _n3.elements, wk = wear * WEAR * (EDGE[mat] || 0);
    for (let i = 0; i < P.length; i += 9) for (let j = 0; j < 3; j++) {
      const k = i + (flip && j ? 3 - j : j) * 3, x = P[k], y = P[k + 1], z = P[k + 2], nx = N[k], ny = N[k + 1], nz = N[k + 2];
      const wx = e[0] * x + e[4] * y + e[8] * z + e[12], wy = e[1] * x + e[5] * y + e[9] * z + e[13], wz = e[2] * x + e[6] * y + e[10] * z + e[14];
      const ax = f[0] * nx + f[3] * ny + f[6] * nz, ay = f[1] * nx + f[4] * ny + f[7] * nz, az = f[2] * nx + f[5] * ny + f[8] * nz, il = 1 / (Math.hypot(ax, ay, az) || 1);
      p.push(wx, wy, wz); n.push(ax * il, ay * il, az * il);
      // edge wear: bevel vertices (normal off-axis in the part's own frame) get a brighter, patchy vertex colour
      const edge = wk ? 1 - Math.max(Math.abs(nx), Math.abs(ny), Math.abs(nz)) : 0;
      c.push(edge > 0.02 ? 1 + edge * wk * (0.35 + 0.65 * h3(Math.round(wx * 300), Math.round(wy * 300), Math.round(wz * 300))) : 1);
    }
    this.tris += P.length / 9;
  }
  at(m, fn) { const keep = this.m; this.m = keep.clone().multiply(m); fn(); this.m = keep; }
  // chamfered box (smooth bevel, 108 triangles)
  box(mat, w, h, d, x, y, z, rx = 0, ry = 0, rz = 0, r) {
    const rr = r === undefined ? Math.min(0.005, Math.min(w, h, d) * 0.28) : r;
    this.add(mat, new RoundedBoxGeometry(w, h, d, 1, rr), _lm.compose(_p.set(x, y, z), _q.setFromEuler(_e.set(rx, ry, rz)), ONE), 1);
  }
  // sharp box (12 triangles) for rail teeth, slots and insets
  slab(mat, w, h, d, x, y, z, rx = 0, ry = 0, rz = 0) { this.add(mat, BOXG, _lm.compose(_p.set(x, y, z), _q.setFromEuler(_e.set(rx, ry, rz)), _s.set(w, h, d)), 0); }
  _span(ax, ay, az, bx, by, bz) { _a.set(ax, ay, az); _b.set(bx, by, bz); _d.subVectors(_b, _a); const len = _d.length() || 1e-4; _q.setFromUnitVectors(UP, _d.divideScalar(len)); _p.addVectors(_a, _b).multiplyScalar(0.5); _lm.compose(_p, _q, ONE); return len; }
  // cylinder / cone from a (radius r1) to b (radius r2)
  tube(mat, r1, r2, ax, ay, az, bx, by, bz, seg = 14) { const len = this._span(ax, ay, az, bx, by, bz); this.add(mat, new THREE.CylinderGeometry(r2, r1, len, seg, 1, false), _lm, 0); }
  // barrel-like piece along the gun axis from z0 (front) to z1 (rear)
  zc(mat, r, z0, z1, x = 0, y = 0, seg = 14, r2 = r) { this.tube(mat, r, r2, x, y, z0, x, y, z1, seg); }
  cap(mat, r, ax, ay, az, bx, by, bz) { const len = this._span(ax, ay, az, bx, by, bz); this.add(mat, new THREE.CapsuleGeometry(r, len, 3, 8), _lm, 0); }
  ball(mat, r, x, y, z, sx = 1, sy = 1, sz = 1) { this.add(mat, new THREE.SphereGeometry(r, 10, 8), _lm.compose(_p.set(x, y, z), _q.identity(), _s.set(sx, sy, sz)), 0); }
  build(parent) {
    const MM = mats();
    for (const key in this.b) {
      const o = this.b[key], g = new THREE.BufferGeometry(), p = new Float32Array(o.p), nv = p.length / 3, col = new Float32Array(nv * 3), uv = new Float32Array(nv * 2);
      for (let i = 0; i < nv; i++) col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = o.c[i];
      for (let t = 0; t < nv; t += 3) { // box-projected UVs per triangle: even texel density on every part
        const i = t * 3, ux = p[i + 3] - p[i], uy = p[i + 4] - p[i + 1], uz = p[i + 5] - p[i + 2], vx = p[i + 6] - p[i], vy = p[i + 7] - p[i + 1], vz = p[i + 8] - p[i + 2];
        const nx = Math.abs(uy * vz - uz * vy), ny = Math.abs(uz * vx - ux * vz), nz = Math.abs(ux * vy - uy * vx), ax = nx >= ny && nx >= nz ? 0 : ny >= nz ? 1 : 2;
        for (let j = 0; j < 3; j++) { const q = i + j * 3, w = (t + j) * 2; uv[w] = (ax === 0 ? p[q + 2] : p[q]) * DETAIL_REPEAT; uv[w + 1] = (ax === 1 ? p[q + 2] : p[q + 1]) * DETAIL_REPEAT; }
      }
      g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(o.n), 3));
      g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      const mesh = new THREE.Mesh(g, MM[key]); mesh.castShadow = mesh.receiveShadow = false; mesh.frustumCulled = false; if (key === 'glass') mesh.renderOrder = 2; parent.add(mesh);
    }
    return parent;
  }
}

// ---- hands. Builder frame of a RIGHT hand closed round a handle: handle axis = Y, palm behind it (+Z),
// fingers wrap round the +X side to the front (-Z), thumb on the -X side. hw / hd = handle half width / depth.
// The left hand is the same geometry baked through a mirror, then posed with a rotation.
const MIRROR = new THREE.Matrix4().makeScale(-1, 1, 1);
const basisQ = (a, b, c) => new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(a, b, c));
const Q_FORE = basisQ(new V3(-1, 0, 0), new V3(0, 0, -1), new V3(0, -1, 0)); // left hand cupping a fore-end from below, thumb forward
const Q_MAG = basisQ(new V3(0, 0, 1), new V3(0, 1, 0), new V3(-1, 0, 0));    // left hand round something vertical (magazine, pistol grip), palm on the left
function hand(k, hw, hd, o = {}) {
  const fr0 = 0.0105, cup = !!o.cup, wr = o.wr || [0.01, -0.025, hd + 0.04], arm = o.arm || [0.25, -0.77, 0.8], al = o.len || 0.6;
  k.box('glove', hw * 2 + 0.03, 0.1, 0.034, 0.006, 0, hd + 0.013, 0, 0, 0, 0.012);                                   // palm
  if (cup) { k.box('glove', 0.03, 0.1, 0.034, hw + 0.006, 0, hd + 0.004, 0, 0, 0, 0.012); k.box('armor', 0.016, 0.09, 0.018, hw + 0.019, 0, hd + 0.01, 0, 0, 0.5, 0.005); }
  else { k.box('glove', 0.032, 0.102, hd + 0.036, hw + 0.012, 0, hd * 0.5 + 0.002, 0, 0, 0, 0.012); k.box('armor', 0.012, 0.092, 0.03, hw + 0.027, 0, hd * 0.35, 0, 0, 0, 0.005); k.box('armor', 0.006, 0.056, 0.03, hw + 0.027, 0, hd + 0.006, 0, 0, 0, 0.002); }
  for (let i = 0; i < 4; i++) {
    const y = 0.037 - i * 0.0245, r = fr0 - (i === 3 ? 0.0012 : 0), kx = hw + r + 0.003;
    if (cup) { k.cap('glove', r, kx, y, hd * 0.6, kx - 0.002, y, -hd * 0.1); k.cap('glove', r * 0.95, kx - 0.002, y, -hd * 0.1, kx - 0.006, y + 0.002, -hd * 0.78); continue; }
    if (i === 0 && o.trigger) { k.cap('glove', r, kx, y, hd * 0.3, kx - 0.002, y + 0.01, -hd - 0.02); k.cap('glove', r * 0.95, kx - 0.002, y + 0.01, -hd - 0.02, kx - 0.012, y + 0.017, -hd - 0.058); continue; }
    const px = Math.max(-hw * 0.4, kx - 0.058);
    k.cap('glove', r, kx, y, hd * 0.3, kx - 0.001, y, -hd - r * 0.4);
    k.cap('glove', r * 0.96, kx - 0.001, y, -hd - r * 0.4, px, y, -hd - r * 0.9);
    k.cap('glove', r * 0.92, px, y, -hd - r * 0.9, px - 0.02, y, -hd - r * 0.5);
  }
  // thumb: along the handle side for a cupped fore-end, forward over the grip otherwise, or laid along the frame for a pistol support hand
  if (o.support) { k.cap('glove', 0.0125, -0.012, 0.03, hd + 0.022, 0.02, 0.042, hd + 0.018); k.cap('glove', 0.0115, 0.02, 0.042, hd + 0.018, 0.052, 0.048, hd + 0.01); }
  else if (cup) { k.cap('glove', 0.0125, -hw - 0.004, 0.006, hd * 0.7, -hw - 0.012, 0.04, hd * 0.1); k.cap('glove', 0.0115, -hw - 0.012, 0.04, hd * 0.1, -hw - 0.01, 0.074, -hd * 0.25); }
  else { k.cap('glove', 0.0125, -hw - 0.002, 0.03, hd + 0.004, -hw - 0.012, 0.042, hd * 0.1); k.cap('glove', 0.0115, -hw - 0.012, 0.042, hd * 0.1, -hw - 0.01, 0.05, -hd * 0.7); }
  k.ball('glove', 0.021, -hw * 0.6, 0.012, hd + 0.014, 1, 1.3, 0.8);                                                // thumb base
  // wrist cuff with strap, then the sleeve
  const l = Math.hypot(arm[0], arm[1], arm[2]), dx = arm[0] / l, dy = arm[1] / l, dz = arm[2] / l, at = (s, i) => wr[i] + (i === 0 ? dx : i === 1 ? dy : dz) * s;
  k.tube('glove', 0.031, 0.036, at(-0.02, 0), at(-0.02, 1), at(-0.02, 2), at(0.05, 0), at(0.05, 1), at(0.05, 2), 12);
  k.tube('armor', 0.0375, 0.0375, at(0.018, 0), at(0.018, 1), at(0.018, 2), at(0.04, 0), at(0.04, 1), at(0.04, 2), 12);
  k.tube('sleeve', 0.043, 0.045, at(0.045, 0), at(0.045, 1), at(0.045, 2), at(0.075, 0), at(0.075, 1), at(0.075, 2), 12);
  k.tube('sleeve', 0.04, 0.056, at(0.07, 0), at(0.07, 1), at(0.07, 2), at(al, 0), at(al, 1), at(al, 2), 12);
}
const XAX = new V3(1, 0, 0);
// trigger hand baked into the gun: grip centre (x, y, z), grip rake ang (negative = bottom to the rear)
function rightHand(k, x, y, z, ang, hw, hd, o = {}) {
  const a = _a.set(0.25, -0.5, 1).applyAxisAngle(XAX, -ang), m = new THREE.Matrix4().makeRotationX(ang).setPosition(x, y, z);
  k.at(m, () => hand(k, hw, hd, { trigger: true, arm: [a.x, a.y, a.z], ...o }));
}
// support hand: its own group so reloads can move it. pm / pc = where it grabs the magazine / works the action (gun space)
function leftHand(v, hw, hd, pos, quat, o, pm, pc) {
  const k = new Kit(MIRROR), g = new THREE.Group(); hand(k, hw, hd, o); k.build(g); g.position.copy(pos); g.quaternion.copy(quat); v.group.add(g); v.tris += k.tris;
  v.lh = { g, p0: pos.clone(), q0: quat.clone(), pm: pm || pos.clone(), qm: Q_MAG, pc: pc || pos.clone() };
}
function part(v, k, x, y, z) { const g = new THREE.Group(); k.build(g); g.position.set(x, y, z); v.group.add(g); v.tris += k.tris; g.userData.x = x; g.userData.y = y; g.userData.z = z; return g; }

// ---- shared gun parts
function rail(k, mat, z0, z1, y, w = 0.022) { // slotted accessory rail, top at y + 0.011
  k.slab(mat, w * 0.72, 0.007, z1 - z0, 0, y + 0.0035, (z0 + z1) / 2);
  for (let z = z0 + 0.006; z < z1 - 0.004; z += 0.0135) k.slab(mat, w, 0.0045, 0.0078, 0, y + 0.0088, z);
}
function bore(k, r, y, z, x = 0) { k.tube('black', r, r, x, y, z - 0.0012, x, y, z + 0.004, 10); }
function magazine(k, mat, w, d, len, bend, n = 4) { // hangs from the origin; bend > 0 curves the bottom forward
  let y = 0, z = 0; const sl = len / n;
  for (let i = 0; i < n; i++) { const a = bend * (i + 0.5) / n, cy = Math.cos(a) * sl, cz = Math.sin(a) * sl; k.box(mat, w, sl * 1.1, d, 0, y - cy / 2, z - cz / 2, a, 0, 0, 0.004); k.slab(mat, w + 0.0016, sl * 0.5, d * 0.22, 0, y - cy / 2, z - cz / 2, a); y -= cy; z -= cz; }
  k.box(mat, w + 0.005, 0.01, d + 0.008, 0, y, z, bend, 0, 0, 0.003);
}
function redDot(k, y, z, railTop) { // compact enclosed reflex sight; the dot sits on the sight line (x = 0, y)
  k.box('anod', 0.03, y - 0.026 - railTop + 0.004, 0.05, 0, (y - 0.026 + railTop) / 2, z); k.box('steel', 0.036, 0.012, 0.02, 0, railTop + 0.004, z);
  k.box('anod', 0.05, 0.008, 0.062, 0, y - 0.025, z); k.box('anod', 0.05, 0.007, 0.062, 0, y + 0.0245, z, 0, 0, 0, 0.003);
  k.box('anod', 0.006, 0.05, 0.062, -0.022, y, z, 0, 0, 0, 0.002); k.box('anod', 0.006, 0.05, 0.062, 0.022, y, z, 0, 0, 0, 0.002);
  k.tube('steel', 0.009, 0.009, 0.024, y - 0.008, z + 0.005, 0.036, y - 0.008, z + 0.005, 10); k.tube('steel', 0.007, 0.007, 0, y + 0.027, z - 0.012, 0, y + 0.033, z - 0.012, 10);
  k.slab('glass', 0.038, 0.042, 0.001, 0, y, z - 0.024, 0.08); k.ball('dot', 0.0026, 0, y, z - 0.02);
}
function ironSights(k, y, zr, zf, rBase, fBase, ears = true) { // rear notch + front post, both tops on the sight line
  k.box('steel', 0.03, Math.max(0.006, y - 0.008 - rBase), 0.022, 0, (y - 0.008 + rBase) / 2, zr, 0, 0, 0, 0.002);
  k.slab('steel', 0.009, 0.012, 0.006, -0.0095, y - 0.003, zr); k.slab('steel', 0.009, 0.012, 0.006, 0.0095, y - 0.003, zr);
  k.ball('trit', 0.0014, -0.0095, y - 0.003, zr + 0.0032); k.ball('trit', 0.0014, 0.0095, y - 0.003, zr + 0.0032);
  k.box('steel', 0.016, Math.max(0.006, y - 0.016 - fBase), 0.022, 0, (y - 0.016 + fBase) / 2, zf, 0, 0, 0, 0.003);
  k.slab('steel', 0.0034, 0.02, 0.004, 0, y - 0.01, zf); k.ball('trit', 0.0013, 0, y - 0.0035, zf + 0.0022);
  if (ears) { k.slab('steel', 0.003, 0.03, 0.02, -0.014, y - 0.006, zf, 0, 0, -0.18); k.slab('steel', 0.003, 0.03, 0.02, 0.014, y - 0.006, zf, 0, 0, 0.18); }
}
function scope(k, y, z0, z1, railTop) { // z0 = objective end, z1 = eyepiece end
  const zm = (z0 + z1) / 2;
  k.zc('anod', 0.017, z0 + 0.1, z1 - 0.075, 0, y, 16); k.zc('anod', 0.03, z0, z0 + 0.06, 0, y, 18); k.zc('anod', 0.03, z0 + 0.06, z0 + 0.1, 0, y, 18, 0.017);
  k.zc('anod', 0.017, z1 - 0.075, z1 - 0.05, 0, y, 16, 0.0235); k.zc('anod', 0.0235, z1 - 0.05, z1 - 0.012, 0, y, 16); k.zc('rubber', 0.0255, z1 - 0.012, z1, 0, y, 16);
  k.zc('lens', 0.027, z0 + 0.004, z0 + 0.006, 0, y, 16); k.zc('lens', 0.021, z1 - 0.006, z1 - 0.004, 0, y, 16);
  k.box('anod', 0.04, 0.04, 0.036, 0, y, zm, 0, 0, 0, 0.008);
  k.tube('steel', 0.013, 0.013, 0, y + 0.018, zm, 0, y + 0.042, zm, 14); k.tube('steel', 0.013, 0.013, 0.018, y, zm, 0.042, y, zm, 14); k.tube('steel', 0.011, 0.011, -0.018, y, zm, -0.036, y, zm, 14);
  for (const z of [zm - 0.07, zm + 0.065]) { k.box('steel', 0.044, 0.044, 0.016, 0, y, z, 0, 0, 0, 0.012); k.box('steel', 0.026, y - 0.017 - railTop + 0.004, 0.016, 0, (y - 0.017 + railTop) / 2, z); }
}

// ---- assault rifles: raptor (modern carbine, reflex sight) and havoc (stamped battle rifle, wood, iron sights)
function rifle(v, def, alt) {
  const k = new Kit(), fur = alt ? 'wood' : 'poly', rc = alt ? 'steel' : 'anod', sy = alt ? 0.095 : 0.115;
  if (!alt) {
    k.box(rc, 0.058, 0.066, 0.3, 0, 0.012, -0.05); k.box(rc, 0.054, 0.05, 0.22, 0, -0.043, -0.01); k.box(rc, 0.057, 0.08, 0.088, 0, -0.062, -0.088, 0.06);
    k.box(rc, 0.046, 0.058, 0.03, 0, 0.0, 0.108); k.zc(rc, 0.0165, 0.1, 0.345, 0, 0, 14);                                 // buffer tower + tube
    k.box(fur, 0.048, 0.05, 0.16, 0, -0.002, 0.27, 0, 0, 0, 0.01); k.box(fur, 0.04, 0.07, 0.09, 0, -0.056, 0.3, 0.3); k.box('rubber', 0.05, 0.135, 0.02, 0, -0.035, 0.36, 0.04);
    k.box(rc, 0.055, 0.062, 0.33, 0, 0.014, -0.365);                                                                  // free-float handguard
    for (let i = 0; i < 5; i++) { k.slab('black', 0.0562, 0.011, 0.036, 0, 0.016, -0.245 - i * 0.058); k.slab('black', 0.02, 0.0632, 0.03, 0, 0.0135, -0.245 - i * 0.058, 0, 0, 0.9); k.slab('black', 0.02, 0.0632, 0.03, 0, 0.0135, -0.245 - i * 0.058, 0, 0, -0.9); }
    rail(k, rc, -0.528, 0.092, 0.045);
    k.zc('steel', 0.0115, -0.705, -0.52); k.zc('steel', 0.0165, -0.79, -0.705, 0, 0, 14); k.zc('steel', 0.014, -0.71, -0.7, 0, 0, 14);
    for (let i = 0; i < 3; i++) k.slab('black', 0.0035, 0.0334, 0.036, 0, 0, -0.752, 0, 0, i * Math.PI / 3);
    bore(k, 0.0075, 0, -0.79);
    k.box('steel', 0.07, 0.011, 0.02, 0, 0.037, 0.112, 0, 0, 0, 0.003); k.box('steel', 0.018, 0.011, 0.05, 0, 0.037, 0.095, 0, 0, 0, 0.003);  // charging handle
    k.box(rc, 0.012, 0.022, 0.03, 0.031, 0.018, -0.005, 0, 0.3, 0); k.tube('steel', 0.008, 0.008, 0.029, 0.01, 0.045, 0.04, 0.006, 0.058, 10); // deflector, forward assist
    k.slab('black', 0.002, 0.024, 0.078, 0.0292, 0.016, -0.085);
    redDot(k, sy, -0.03, 0.056);
    k.box(fur, 0.044, 0.125, 0.058, 0, -0.123, 0.086, -0.3, 0, 0, 0.012);
  } else {
    k.box(rc, 0.056, 0.064, 0.32, 0, 0.004, -0.04); k.box(rc, 0.05, 0.034, 0.25, 0, 0.044, -0.005, 0, 0, 0, 0.013);        // stamped receiver + ribbed top cover
    for (let i = 0; i < 4; i++) k.slab(rc, 0.051, 0.012, 0.01, 0, 0.05, -0.08 + i * 0.05);
    k.box(rc, 0.052, 0.05, 0.07, 0, -0.045, -0.1, 0.1);
    k.box(fur, 0.05, 0.05, 0.21, 0, -0.008, -0.31, 0, 0, 0, 0.012); k.box(fur, 0.044, 0.034, 0.17, 0, 0.04, -0.3, 0, 0, 0, 0.012);  // lower + upper handguard
    for (let i = 0; i < 3; i++) k.slab('black', 0.0508, 0.008, 0.03, 0, 0.0, -0.25 - i * 0.05);
    k.zc('steel', 0.011, -0.5, -0.2, 0, 0.04, 12); k.box('steel', 0.03, 0.06, 0.03, 0, 0.02, -0.5, 0, 0, 0, 0.006);      // gas tube + block
    k.zc('steel', 0.012, -0.74, -0.2); k.box('steel', 0.024, 0.03, 0.03, 0, 0.012, -0.665, 0, 0, 0, 0.004);
    k.zc('steel', 0.016, -0.8, -0.74, 0, 0, 14); k.slab('black', 0.0326, 0.007, 0.03, 0, 0.004, -0.772, 0, 0, 0.5); k.slab('black', 0.0326, 0.007, 0.03, 0, 0.004, -0.772, 0, 0, -0.5); bore(k, 0.008, 0, -0.8);
    k.box(fur, 0.046, 0.078, 0.29, 0, -0.04, 0.262, 0.09, 0, 0, 0.012); k.box('steel', 0.048, 0.1, 0.012, 0, -0.054, 0.408, 0.09);  // dropped wooden stock + butt plate
    k.box(rc, 0.05, 0.05, 0.03, 0, -0.012, 0.125);
    ironSights(k, sy, -0.125, -0.665, 0.058, 0.026);
    k.box(fur, 0.042, 0.12, 0.054, 0, -0.118, 0.082, -0.3, 0, 0, 0.012);
    k.slab('black', 0.002, 0.02, 0.1, 0.0285, 0.018, -0.07);
  }
  // trigger group, controls and pins (the left side faces the player)
  k.box('steel', 0.014, 0.005, 0.09, 0, -0.097, 0.0, 0, 0, 0, 0.002); k.box('steel', 0.014, 0.03, 0.005, 0, -0.084, -0.043, 0.3, 0, 0, 0.002); k.box('steel', 0.007, 0.03, 0.009, 0, -0.08, 0.012, -0.35, 0, 0, 0.003);
  k.tube('steel', 0.007, 0.007, -0.0275, -0.03, 0.05, -0.031, -0.03, 0.05, 10); k.box('steel', 0.004, 0.008, 0.03, -0.0315, -0.03, 0.037, 0.5);   // selector
  k.box('steel', 0.004, 0.03, 0.013, -0.0295, -0.012, -0.046, 0, 0, 0, 0.0015);                                                              // bolt catch
  for (const [py, pz] of [[-0.03, 0.085], [-0.03, -0.12], [-0.05, -0.01], [-0.046, 0.022]]) k.tube('bare', 0.0045, 0.0045, -0.0285, py, pz, 0.0285, py, pz, 8);
  rightHand(k, 0, -0.118, 0.085, -0.3, 0.022, 0.029);
  k.build(v.group); v.tris += k.tris;
  // magazine
  const mk = new Kit(); magazine(mk, alt ? 'steel' : 'poly', alt ? 0.034 : 0.036, 0.074, alt ? 0.25 : 0.2, alt ? 0.55 : 0.22); v.mag = part(v, mk, 0, alt ? -0.06 : -0.09, alt ? -0.105 : -0.092); v.mag.rotation.x = alt ? 0.1 : 0.06;
  // bolt carrier seen through the ejection port (reciprocates with every shot)
  const bk = new Kit(); bk.box('bare', 0.004, 0.02, alt ? 0.1 : 0.075, 0, 0, 0, 0, 0, 0, 0.0015); if (alt) { bk.tube('steel', 0.006, 0.006, 0, 0, -0.03, 0.03, 0, -0.03, 8); }
  v.bolt = part(v, bk, alt ? 0.0275 : 0.0282, alt ? 0.018 : 0.016, alt ? -0.07 : -0.085); v.bolt.userData.travel = 0.05;
  v.sightY = sy; v.muzzle.position.set(0, 0, alt ? -0.82 : -0.81);
  leftHand(v, 0.027, 0.031, new V3(0, alt ? -0.006 : 0.014, alt ? -0.3 : -0.36), Q_FORE, { cup: true, wr: [0, -0.05, 0.066], arm: [-0.42, -1, 0.4] },
    new V3(-0.012, alt ? -0.2 : -0.2, alt ? -0.15 : -0.105), new V3(-0.075, -0.02, -0.06));
}

// trigger guard + trigger shared by the long guns (z = trigger position, y = underside of the receiver)
function triggerGroup(k, y, z, mat = 'steel') {
  k.box(mat, 0.014, 0.005, 0.085, 0, y - 0.034, z - 0.005, 0, 0, 0, 0.002); k.box(mat, 0.014, 0.034, 0.005, 0, y - 0.018, z - 0.046, 0.3, 0, 0, 0.002); k.box('steel', 0.007, 0.028, 0.009, 0, y - 0.016, z + 0.006, -0.35, 0, 0, 0.003);
}
function carrier(v, x, y, z, len, travel) { const bk = new Kit(); bk.box('bare', 0.004, 0.02, len, 0, 0, 0, 0, 0, 0, 0.0015); bk.tube('steel', 0.0055, 0.0055, 0, 0, -len * 0.3, 0.022, 0, -len * 0.3, 8); v.bolt = part(v, bk, x, y, z); v.bolt.userData.travel = travel; }

// ---- submachine guns: viper (tube receiver, wire stock, iron sights) and wasp (suppressed, reflex sight, long magazine)
function smg(v, def, alt) {
  const k = new Kit(), sy = alt ? 0.108 : 0.09;
  k.box('steel', 0.05, 0.056, 0.34, 0, 0.012, -0.06, 0, 0, 0, 0.014); k.box('poly', 0.048, 0.046, 0.2, 0, -0.03, 0.0); k.box('poly', 0.046, 0.075, 0.062, 0, -0.05, -0.12, 0, 0, 0, 0.008);
  k.box('poly', 0.052, 0.054, 0.14, 0, 0.004, -0.225, 0, 0, 0, 0.012);
  for (let i = 0; i < 3; i++) k.slab('black', 0.0528, 0.01, 0.022, 0, 0.008, -0.185 - i * 0.036);
  k.zc('steel', 0.011, -0.36, -0.29);
  if (alt) { k.zc('anod', 0.0225, -0.54, -0.335, 0, 0, 18); k.zc('anod', 0.019, -0.548, -0.54, 0, 0, 18); k.zc('steel', 0.024, -0.36, -0.335, 0, 0, 18); bore(k, 0.007, 0, -0.548); }
  else { k.zc('steel', 0.0145, -0.385, -0.352, 0, 0, 12); k.zc('steel', 0.0125, -0.4, -0.385, 0, 0, 12); bore(k, 0.0075, 0, -0.4); }
  rail(k, 'steel', -0.2, 0.1, 0.04);
  if (alt) redDot(k, sy, -0.03, 0.051); else ironSights(k, sy, 0.075, -0.27, 0.051, 0.03);
  k.tube('steel', 0.0055, 0.0055, -0.024, 0.022, -0.19, -0.048, 0.022, -0.19, 8); k.ball('poly', 0.009, -0.05, 0.022, -0.19, 1, 1, 1.2);                     // cocking handle (left side)
  k.slab('black', 0.0008, 0.008, 0.1, -0.0252, 0.022, -0.15); k.slab('black', 0.002, 0.022, 0.06, 0.0252, 0.014, -0.05);
  for (const x of [-0.0275, 0.0275]) k.zc('steel', 0.0045, -0.06, 0.19, x, -0.002, 8);                                                                         // collapsed wire stock
  k.box('steel', 0.066, 0.07, 0.01, 0, -0.008, 0.192, 0, 0, 0, 0.004); k.box('rubber', 0.06, 0.066, 0.006, 0, -0.008, 0.199, 0, 0, 0, 0.002);
  k.box('poly', 0.04, 0.115, 0.052, 0, -0.106, 0.078, -0.25, 0, 0, 0.012); triggerGroup(k, -0.05, 0.01, 'poly');
  k.tube('steel', 0.007, 0.007, -0.0245, -0.022, 0.045, -0.028, -0.022, 0.045, 10); k.box('steel', 0.004, 0.008, 0.028, -0.0285, -0.022, 0.033, 0.5);
  for (const [py, pz] of [[-0.03, 0.085], [-0.02, -0.085]]) k.tube('bare', 0.004, 0.004, -0.0255, py, pz, 0.0255, py, pz, 8);
  rightHand(k, 0, -0.102, 0.078, -0.25, 0.02, 0.026);
  k.build(v.group); v.tris += k.tris;
  const mk = new Kit(); magazine(mk, 'steel', 0.026, 0.046, alt ? 0.26 : 0.21, alt ? 0.16 : 0.03); v.mag = part(v, mk, 0, -0.07, -0.12);
  carrier(v, 0.0245, 0.014, -0.05, 0.055, 0.04);
  v.sightY = sy; v.muzzle.position.set(0, 0, alt ? -0.565 : -0.415); v.hip.set(0.26, -0.25, -0.56); v.adsZ = -0.4;
  leftHand(v, 0.026, 0.027, new V3(0, 0.004, -0.225), Q_FORE, { cup: true, wr: [0, -0.05, 0.062], arm: [-0.42, -1, 0.4] }, new V3(-0.01, -0.17, -0.125), new V3(-0.085, 0.01, -0.16));
}

// ---- shotguns: breacher (pump, wood, bead sight) and riot (gas-operated, box magazine, ghost-ring sights)
function shotgun(v, def, alt) {
  const k = new Kit(), fur = alt ? 'poly' : 'wood', sy = alt ? 0.072 : 0.044;
  k.box('steel', 0.05, 0.075, 0.27, 0, 0, 0, 0, 0, 0, 0.009); k.zc('steel', 0.015, -0.78, -0.13, 0, 0.018, 16); bore(k, 0.0115, 0.018, -0.78);
  k.zc('steel', 0.0135, -0.68, -0.13, 0, -0.02, 14); k.zc('steel', 0.015, -0.69, -0.676, 0, -0.02, 14); k.box('steel', 0.02, 0.064, 0.018, 0, 0, -0.655, 0, 0, 0, 0.005);
  k.slab('black', 0.002, 0.026, 0.078, 0.0252, 0.012, -0.03); k.slab('black', 0.03, 0.002, 0.09, 0, -0.0376, -0.045);                                         // ejection + loading ports
  k.box(fur, 0.044, 0.072, 0.2, 0, -0.03, 0.215, 0.14, 0, 0, 0.014); k.box('rubber', 0.046, 0.1, 0.016, 0, -0.046, 0.318, 0.14, 0, 0, 0.005);                   // short stock: stays in front of the near plane when aimed
  k.box(fur, 0.04, 0.1, 0.05, 0, -0.085, 0.14, -0.5, 0, 0, 0.014); triggerGroup(k, -0.037, 0.06);
  k.tube('steel', 0.006, 0.006, -0.0245, -0.01, 0.08, -0.028, -0.01, 0.08, 10);                                                                              // cross-bolt safety
  if (alt) {
    k.box(fur, 0.056, 0.056, 0.3, 0, -0.004, -0.3, 0, 0, 0, 0.014); for (let i = 0; i < 5; i++) k.slab('black', 0.0568, 0.009, 0.028, 0, -0.004, -0.2 - i * 0.048);
    rail(k, 'steel', -0.12, 0.12, 0.0375, 0.02); ironSights(k, sy, 0.1, -0.7, 0.0485, 0.033);
    k.box('steel', 0.046, 0.05, 0.1, 0, -0.05, -0.065, 0.05, 0, 0, 0.006);
  } else {
    k.ball('trit', 0.003, 0, 0.0398, -0.768); k.box('steel', 0.006, 0.006, 0.014, 0, 0.0345, -0.768, 0, 0, 0, 0.002); k.slab('steel', 0.012, 0.002, 0.24, 0, 0.0378, 0);
  }
  rightHand(k, 0, -0.088, 0.142, -0.5, 0.02, 0.025);
  k.build(v.group); v.tris += k.tris;
  if (alt) {
    const mk = new Kit(); magazine(mk, 'poly', 0.04, 0.086, 0.17, 0.12, 3); v.mag = part(v, mk, 0, -0.07, -0.07);
    carrier(v, 0.0255, 0.012, -0.03, 0.07, 0.06);
    leftHand(v, 0.028, 0.028, new V3(0, -0.004, -0.3), Q_FORE, { cup: true, wr: [0, -0.05, 0.064], arm: [-0.42, -1, 0.4] }, new V3(-0.012, -0.17, -0.09), new V3(-0.08, 0, -0.05));
  } else {
    const pk = new Kit(); pk.box(fur, 0.056, 0.052, 0.17, 0, 0, 0, 0, 0, 0, 0.016); for (let i = 0; i < 6; i++) pk.slab('black', 0.0568, 0.03, 0.006, 0, 0.002, -0.065 + i * 0.026);
    for (const x of [-0.02, 0.02]) pk.zc('steel', 0.004, 0.08, 0.2, x, 0.014, 6);
    v.bolt = part(v, pk, 0, -0.02, -0.37); v.bolt.userData.pump = true; v.bolt.userData.travel = 0.09;
    const sk = new Kit(); sk.zc('shell', 0.0105, -0.03, 0.012, 0, 0, 12); sk.zc('brass', 0.0112, 0.012, 0.024, 0, 0, 12); v.mag = part(v, sk, 0, -0.058, -0.02); v.mag.visible = false; v.mag.userData.shell = true;
    leftHand(v, 0.028, 0.026, new V3(0, -0.02, -0.37), Q_FORE, { cup: true, wr: [0, -0.05, 0.062], arm: [-0.42, -1, 0.4] }, new V3(0.004, -0.188, 0.04));
    v.lh.qm = Q_FORE; v.kind = 'shell';
  }
  v.sightY = sy; v.muzzle.position.set(0, 0.018, -0.8); v.hip.set(0.27, -0.25, -0.6); v.adsZ = -0.55;
}

// ---- sniper rifles: longbow (bolt action, tan chassis, bipod) and specter (semi-automatic marksman rifle)
function sniper(v, def, alt) {
  const k = new Kit(), fur = alt ? 'poly' : 'tan', sy = 0.1;
  if (alt) { k.box('anod', 0.056, 0.064, 0.34, 0, 0.002, -0.04); k.slab('black', 0.002, 0.024, 0.085, 0.0282, 0.012, -0.07); }
  else { k.zc('steel', 0.0245, -0.2, 0.13, 0, 0.01, 18); k.slab('black', 0.02, 0.012, 0.1, 0.012, 0.024, -0.03, 0, 0, -0.7); }
  k.box(fur, 0.054, 0.05, 0.42, 0, -0.022, -0.3, 0, 0, 0, 0.014); k.box(fur, 0.054, 0.06, 0.27, 0, -0.027, 0.02, 0, 0, 0, 0.01);
  for (let i = 0; i < 5; i++) k.slab('black', 0.0548, 0.01, 0.034, 0, -0.016, -0.24 - i * 0.052);
  k.zc('steel', alt ? 0.0155 : 0.0185, -0.87, -0.2, 0, 0.01, 16, alt ? 0.021 : 0.0185);
  if (!alt) for (let i = 0; i < 6; i++) k.slab('black', 0.003, 0.0374, 0.3, 0, 0.01, -0.56, 0, 0, i * Math.PI / 6);                                             // barrel flutes
  k.box('steel', 0.042, 0.03, 0.075, 0, 0.01, -0.905, 0, 0, 0, 0.007); for (let i = 0; i < 3; i++) k.slab('black', 0.0428, 0.014, 0.012, 0, 0.012, -0.882 - i * 0.022); bore(k, 0.008, 0.01, -0.9425);
  rail(k, 'steel', -0.2, 0.125, alt ? 0.034 : 0.0335); scope(k, sy, -0.3, 0.135, 0.045);
  k.box(fur, 0.048, 0.092, 0.26, 0, -0.035, 0.275, 0.04, 0, 0, 0.014); k.box(fur, 0.04, 0.03, 0.15, 0, 0.02, 0.328, 0, 0, 0, 0.012); k.box('rubber', 0.05, 0.12, 0.02, 0, -0.045, 0.412, 0.04, 0, 0, 0.006);
  k.box(fur, 0.042, 0.11, 0.054, 0, -0.108, 0.112, -0.35, 0, 0, 0.012); triggerGroup(k, -0.057, 0.04);
  if (!alt) { k.box('steel', 0.03, 0.016, 0.03, 0, -0.054, -0.49); for (const x of [-0.019, 0.019]) { k.zc('steel', 0.006, -0.49, -0.3, x, -0.062, 8); k.zc('rubber', 0.008, -0.3, -0.275, x, -0.062, 8); } }  // folded bipod
  for (const [py, pz] of [[-0.03, 0.1], [-0.03, -0.09]]) k.tube('bare', 0.0045, 0.0045, -0.0285, py, pz, 0.0285, py, pz, 8);
  rightHand(k, 0, -0.104, 0.112, -0.35, 0.021, 0.027);
  k.build(v.group); v.tris += k.tris;
  const mk = new Kit(); magazine(mk, 'steel', 0.036, 0.09, alt ? 0.13 : 0.075, alt ? 0.1 : 0.02, 2); v.mag = part(v, mk, 0, -0.057, -0.05);
  if (alt) carrier(v, 0.0282, 0.012, -0.07, 0.08, 0.05);
  else {
    const bk = new Kit(); bk.zc('bare', 0.0095, -0.07, 0.06, 0, 0, 12); bk.tube('bare', 0.005, 0.005, 0.012, -0.004, 0.045, 0.05, -0.03, 0.052, 8); bk.ball('poly', 0.0115, 0.054, -0.034, 0.053);
    bk.zc('steel', 0.0115, 0.06, 0.085, 0, 0, 12); v.bolt = part(v, bk, 0, 0.01, 0.085); v.bolt.userData.travel = 0.07; v.kind = 'bolt';
  }
  v.sightY = sy; v.muzzle.position.set(0, 0.01, -0.96); v.hip.set(0.27, -0.27, -0.58); v.adsZ = -0.3;
  leftHand(v, 0.027, 0.025, new V3(0, -0.022, -0.34), Q_FORE, { cup: true, wr: [0, -0.05, 0.06], arm: [-0.42, -1, 0.4] }, new V3(-0.012, alt ? -0.15 : -0.12, -0.06), new V3(-0.08, 0, -0.03));
}

// ---- handguns: p9 (striker pistol, three-dot sights) and judge (six-shot revolver)
const Q_SUP = new THREE.Quaternion().setFromAxisAngle(XAX, -0.2).multiply(Q_MAG);   // support hand wrapped over the firing hand
function supportHand(v, y, z, pm) {
  leftHand(v, 0.04, 0.03, new V3(-0.004, y, z), Q_SUP, { support: true, wr: [-0.055, -0.02, 0.05], arm: [-1, -0.4, 0.45] }, pm);
  v.lh.qm = Q_SUP;
}
function pistol(v, def, alt) {
  const k = new Kit();
  if (alt) return revolver(v, k);
  const sy = 0.05;
  k.box('poly', 0.03, 0.026, 0.17, 0, -0.008, -0.005, 0, 0, 0, 0.005); for (let i = 0; i < 3; i++) k.slab('poly', 0.022, 0.004, 0.006, 0, -0.0225, -0.075 + i * 0.012);
  k.box('poly', 0.032, 0.115, 0.052, 0, -0.07, 0.06, -0.2, 0, 0, 0.012); k.box('poly', 0.026, 0.014, 0.034, 0, -0.006, 0.09, -0.35, 0, 0, 0.005);
  k.box('poly', 0.012, 0.005, 0.05, 0, -0.052, 0.0, 0, 0, 0, 0.002); k.box('poly', 0.012, 0.036, 0.005, 0, -0.036, -0.026, 0.2, 0, 0, 0.002); k.box('steel', 0.006, 0.024, 0.008, 0, -0.034, 0.012, -0.3, 0, 0, 0.002);
  k.box('steel', 0.003, 0.006, 0.022, -0.016, -0.004, 0.03, 0, 0, 0, 0.001); k.tube('steel', 0.0035, 0.0035, -0.016, -0.012, 0.0, 0.016, -0.012, 0.0, 8);  // slide stop + takedown pin
  rightHand(k, 0, -0.07, 0.06, -0.2, 0.016, 0.026);
  k.build(v.group); v.tris += k.tris;
  // slide: carries the sights, so they recoil with it
  const s = new Kit(); s.box('steel', 0.032, 0.034, 0.2, 0, 0, 0, 0, 0, 0, 0.006);
  for (let i = 0; i < 6; i++) s.slab('black', 0.0326, 0.024, 0.003, 0, -0.002, 0.045 + i * 0.008, 0.25); for (let i = 0; i < 3; i++) s.slab('black', 0.0326, 0.024, 0.003, 0, -0.002, -0.085 + i * 0.008, 0.25);
  s.slab('black', 0.018, 0.002, 0.042, 0.006, 0.0164, -0.015); s.slab('bare', 0.014, 0.002, 0.036, 0.006, 0.0168, -0.015);
  s.zc('bare', 0.0078, -0.106, -0.095, 0, -0.002, 12); bore(s, 0.0052, -0.002, -0.106); s.zc('steel', 0.004, -0.104, -0.095, 0, -0.0125, 8);
  for (const x of [-0.0085, 0.0085]) { s.slab('steel', 0.008, 0.011, 0.007, x, 0.0225, 0.085); s.ball('trit', 0.0014, x, 0.0235, 0.0888); }
  s.slab('steel', 0.0042, 0.011, 0.009, 0, 0.0225, -0.092); s.ball('trit', 0.0014, 0, 0.0238, -0.0872);
  v.bolt = part(v, s, 0, 0.022, -0.005); v.bolt.userData.travel = 0.05;
  const mk = new Kit(); mk.box('steel', 0.021, 0.11, 0.034, 0, 0, 0, 0, 0, 0, 0.003); mk.box('poly', 0.031, 0.012, 0.05, 0, -0.058, 0.002, 0, 0, 0, 0.004);
  v.mag = part(v, mk, 0, -0.072, 0.0605); v.mag.rotation.x = -0.2; v.mag.userData.drop = 0.3;
  v.sightY = sy; v.muzzle.position.set(0, 0.02, -0.125); v.hip.set(0.2, -0.22, -0.6); v.adsZ = -0.42; v.kind = 'pistol';
  supportHand(v, -0.08, 0.05, new V3(-0.004, -0.2, 0.08));
}
function revolver(v, k) {
  const sy = 0.064, by = 0.024, cy = 0.004;   // sight line, bore, cylinder axis
  k.box('bare', 0.026, 0.074, 0.05, 0, 0.004, 0.056, 0, 0, 0, 0.006); k.box('bare', 0.02, 0.01, 0.12, 0, 0.045, -0.005, 0, 0, 0, 0.003); k.box('bare', 0.024, 0.066, 0.03, 0, 0.012, -0.068, 0, 0, 0, 0.005);
  k.box('bare', 0.018, 0.012, 0.1, 0, -0.034, -0.01, 0, 0, 0, 0.003);
  k.zc('bare', 0.0118, -0.255, -0.08, 0, by, 14); k.box('bare', 0.018, 0.024, 0.165, 0, by - 0.02, -0.168, 0, 0, 0, 0.007); k.box('bare', 0.01, 0.008, 0.175, 0, by + 0.014, -0.166, 0, 0, 0, 0.002); bore(k, 0.0075, by, -0.255);
  for (let i = 0; i < 4; i++) k.slab('black', 0.0104, 0.003, 0.016, 0, by + 0.0165, -0.11 - i * 0.03);
  k.box('bare', 0.008, 0.03, 0.012, 0, 0.038, 0.088, -0.55, 0, 0, 0.003);                                                                                      // hammer spur
  k.box('wood', 0.034, 0.12, 0.05, 0, -0.088, 0.08, -0.3, 0, 0, 0.014); k.tube('brass', 0.006, 0.006, -0.0175, -0.075, 0.075, 0.0175, -0.075, 0.075, 10);
  k.box('bare', 0.012, 0.005, 0.05, 0, -0.07, 0.015, 0, 0, 0, 0.002); k.box('bare', 0.012, 0.034, 0.005, 0, -0.055, -0.01, 0.25, 0, 0, 0.002); k.box('bare', 0.006, 0.024, 0.008, 0, -0.052, 0.028, -0.3, 0, 0, 0.002);
  k.slab('steel', 0.006, 0.01, 0.006, -0.0075, sy - 0.003, 0.058); k.slab('steel', 0.006, 0.01, 0.006, 0.0075, sy - 0.003, 0.058); k.slab('steel', 0.021, 0.008, 0.012, 0, sy - 0.01, 0.056);
  k.slab('steel', 0.004, sy - by - 0.016, 0.03, 0, (sy + by + 0.016) / 2, -0.235); k.ball('trit', 0.0014, 0, sy - 0.004, -0.2215);
  rightHand(k, 0, -0.086, 0.08, -0.3, 0.017, 0.025);
  k.build(v.group); v.tris += k.tris;
  // cylinder on a crane that swings out to the left for the reload
  const crane = new THREE.Group(); crane.position.set(-0.012, -0.034, -0.012); v.group.add(crane);
  const c = new Kit(); c.zc('bare', 0.03, -0.042, 0.036, 0, 0, 18);
  for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3, sx = Math.sin(a), cx = Math.cos(a); c.slab('steel', 0.011, 0.0035, 0.045, sx * 0.029, cx * 0.029, -0.018, 0, 0, -a); c.zc('black', 0.0078, 0.0362, 0.0368, Math.sin(a + 0.52) * 0.019, Math.cos(a + 0.52) * 0.019, 8); c.zc('brass', 0.0062, 0.0366, 0.0376, Math.sin(a + 0.52) * 0.019, Math.cos(a + 0.52) * 0.019, 8); }
  v.cyl = new THREE.Group(); c.build(v.cyl); v.cyl.position.set(0.012, cy + 0.034, 0); crane.add(v.cyl); v.crane = crane; v.tris += c.tris;
  // speed loader: six rounds in a ring, shown only during the reload
  const l = new Kit(); for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3 + 0.52, x = Math.sin(a) * 0.019, y = Math.cos(a) * 0.019; l.zc('brass', 0.0068, -0.045, 0, x, y, 8); l.zc('bare', 0.006, -0.062, -0.045, x, y, 8, 0.0068); }
  l.zc('poly', 0.027, 0, 0.012, 0, 0, 14); l.zc('poly', 0.01, 0.012, 0.032, 0, 0, 10);
  v.mag = part(v, l, -0.044, -0.0106, 0.026); v.mag.visible = false;
  v.sightY = sy; v.muzzle.position.set(0, by, -0.275); v.hip.set(0.2, -0.22, -0.6); v.adsZ = -0.42; v.kind = 'rev';
  supportHand(v, -0.09, 0.07, new V3(-0.075, -0.035, 0.1));
}

const BUILD = { ar: rifle, smg, shotgun, sniper, pistol };
const ALT = ['havoc', 'wasp', 'riot', 'specter', 'judge'];

// Builds a view model. Returns the handles the weapon system animates (see CONTRACTS in weapons.js).
export function buildView(def) {
  const v = { group: new THREE.Group(), mag: null, bolt: null, sightY: 0.1, hip: new THREE.Vector3(0.27, -0.26, -0.6), adsZ: -0.34, muzzle: new THREE.Object3D(),
    lh: null, kind: 'mag', tris: 0, spin: 0, lastC: 0 };
  (BUILD[def.cls] || BUILD.ar)(v, def, ALT.includes(def.id));
  if (v.mag) { v.mag.userData.y = v.mag.position.y; v.mag.userData.z = v.mag.position.z; v.mag.userData.rx = v.mag.rotation.x; }
  if (v.bolt) v.bolt.userData.z = v.bolt.position.z;
  v.group.add(v.muzzle);
  return v;
}

// ---- muzzle flash: a star facing the shooter plus two crossed blades along the barrel, one draw call
export function makeFlash() {
  const S = 64, d = new Uint8Array(S * S * 4);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const u = (x + 0.5) / S * 2 - 1, w = (y + 0.5) / S * 2 - 1, r = Math.hypot(u, w), a = Math.atan2(w, u), i = (y * S + x) * 4;
    const spikes = Math.pow(Math.abs(Math.cos(a * 2.5 + 0.4)), 10) * Math.exp(-r * 3.2) * 1.1 + Math.pow(Math.abs(Math.sin(a * 3.5)), 6) * Math.exp(-r * 6) * 0.6;
    const core = Math.exp(-r * r * 14), e = Math.max(0, 1 - r * r), t = Math.min(1, (core + spikes) * e);
    d[i] = Math.min(255, t * 255); d[i + 1] = Math.min(255, (core * 0.95 + spikes * 0.7) * e * 255); d[i + 2] = Math.min(255, (core * 0.8 + spikes * 0.35) * e * 255); d[i + 3] = 255;
  }
  const t = new THREE.DataTexture(d, S, S, THREE.RGBAFormat); t.magFilter = t.minFilter = THREE.LinearFilter; t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true;
  const p = [], uv = [], quad = (a, b, c, e) => { p.push(...a, ...b, ...c, ...a, ...c, ...e); uv.push(0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1); };
  quad([-0.5, -0.5, 0], [0.5, -0.5, 0], [0.5, 0.5, 0], [-0.5, 0.5, 0]);
  quad([0, -0.3, 0.25], [0, -0.3, -1.35], [0, 0.3, -1.35], [0, 0.3, 0.25]); quad([-0.3, 0, 0.25], [-0.3, 0, -1.35], [0.3, 0, -1.35], [0.3, 0, 0.25]);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map: t, color: new THREE.Color(FLASH_COL[0], FLASH_COL[1], FLASH_COL[2]), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, side: THREE.DoubleSide, fog: false }));
  m.frustumCulled = false; m.castShadow = m.receiveShadow = false; m.renderOrder = 3;
  return m;
}

// ---- per-frame animation of the moving parts. q = reload progress 0..1 (negative when not reloading),
// c = seconds left of the per-shot action cycle. Extra pose of the whole gun comes back in POSE.
export const POSE = { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 };
const sm = (x, a, b) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const hump = (x, a, b) => (x <= a || x >= b ? 0 : Math.sin((x - a) / (b - a) * Math.PI));
const _lhd = new THREE.Vector3();
// pump-action fore-end travel `c` seconds before the action is ready again: rest during the recoil, then back and forward once
const pumpZ = (c, tr) => (c > 0 ? Math.sin(Math.max(0, Math.min(1, (0.55 - c) / 0.4)) * Math.PI) * tr : 0);
export function animateView(v, d, q, c) {
  const P = POSE, mag = v.mag, bolt = v.bolt, lh = v.lh, kind = v.kind, tr = bolt ? bolt.userData.travel || 0.04 : 0; P.x = P.y = P.z = P.rx = P.ry = P.rz = 0;
  // bz bolt offset, lift bolt-handle turn, lm / lc left hand -> magazine pose / -> action pose, md magazine drop 0..1,
  // lz left hand rides the pump, hy / hz extra hand offset, sv / sy / sz loose shell or speed loader, cr crane swing
  let bz = 0, lift = 0, lm = 0, lc = 0, md = 0, lz = 0, hy = 0, hz = 0, sv = false, sy = 0, sz = 0, cr = 0;
  if (v.cyl) { if (c > v.lastC + 1e-4) v.spin += Math.PI / 3; v.lastC = c; v.cyl.rotation.z = v.spin - Math.min(1, c / 0.09) * Math.PI / 3; }   // cylinder indexes with every shot
  if (q < 0) {
    if (bolt) {
      if (bolt.userData.pump) { bz = pumpZ(c, tr); lz = bz; }
      else if (kind === 'bolt') { const f = c > 0 ? Math.min(1, Math.max(0, 0.95 - c - 0.2) / 0.65) : 0; bz = (sm(f, 0.15, 0.45) - sm(f, 0.55, 0.85)) * tr; lift = sm(f, 0, 0.15) - sm(f, 0.85, 1); P.rz = hump(f, 0, 1) * 0.2; P.rx = hump(f, 0, 1) * 0.05; }
      else bz = c > 0 ? Math.min(1, c / 0.09) * tr : 0;
    }
  } else {
    const tilt = sm(q, 0, 0.14) * (1 - sm(q, 0.86, 1));
    if (kind === 'shell') { // roll the loading port into view, thumb four shells into the tube, back to the pump, rack
      P.rx = tilt * 0.28; P.rz = -tilt * 0.6; P.y = tilt * 0.07; P.x = -tilt * 0.06;
      lm = sm(q, 0.03, 0.12) * (1 - sm(q, 0.8, 0.88));
      const f = (q - 0.12) / 0.17, ph = f - Math.floor(f);
      if (q > 0.12 && q < 0.8) { const down = 1 - sm(ph, 0, 0.4) + sm(ph, 0.82, 1), push = sm(ph, 0.4, 0.78) * (1 - sm(ph, 0.84, 1)); sv = ph > 0.03 && ph < 0.78; sy = -0.09 * down; sz = 0.07 * down - 0.055 * push; hy = 0.09 * (1 - down); hz = -0.07 * (1 - down) - 0.03 * push; P.y += hump(ph, 0.4, 0.8) * 0.006; }
      bz = hump(q, 0.88, 0.99) * tr; P.z = bz * 0.2; bz += pumpZ(c, tr); lz = bz;
    } else if (kind === 'pistol') { // slide locks back, magazine drops free, the support hand brings a fresh one, slide snaps home
      P.rx = tilt * 0.42; P.rz = -tilt * 0.3; P.y = tilt * 0.05; P.x = -tilt * 0.05;
      bz = (sm(q, 0.02, 0.06) - sm(q, 0.86, 0.9)) * tr * 0.9;
      md = sm(q, 0.1, 0.26) * (1 - sm(q, 0.42, 0.58)); lm = sm(q, 0.06, 0.2) * (1 - sm(q, 0.62, 0.76)); hy = (1 - md) * 0.11;
      const seat = hump(q, 0.56, 0.64); P.y += seat * 0.014; P.rx += seat * 0.03; P.rx += hump(q, 0.86, 0.94) * -0.05;
    } else if (kind === 'rev') { // muzzle up, cylinder out to the left, dump, speed loader in, flick it shut
      P.rx = tilt * 0.45 + hump(q, 0.2, 0.32) * 0.25; P.rz = -tilt * 0.3; P.y = tilt * 0.06; P.x = -tilt * 0.06;
      cr = (sm(q, 0.08, 0.18) - sm(q, 0.74, 0.84)) * 1.25;
      lm = sm(q, 0.2, 0.36) * (1 - sm(q, 0.66, 0.78)); sv = q > 0.34 && q < 0.6; sz = 0.14 * (1 - sm(q, 0.36, 0.52)); hz = sz;
      P.rz += hump(q, 0.74, 0.86) * 0.12;
    } else { // magazine-fed: support hand strips the magazine, seats a new one, then works the bolt release / charging handle
      P.rx = tilt * 0.3; P.rz = -tilt * 0.38; P.y = tilt * 0.05; P.x = -tilt * 0.05;
      lm = sm(q, 0.03, 0.15) * (1 - sm(q, 0.64, 0.74)); md = sm(q, 0.16, 0.3) * (1 - sm(q, 0.46, 0.62)); hy = -md * (mag ? mag.userData.drop || 0.36 : 0.3); hz = -md * 0.03;
      const seat = hump(q, 0.6, 0.68); P.y += seat * 0.012; P.rx += seat * 0.02;
      if (kind === 'bolt') { lift = sm(q, 0.03, 0.09) - sm(q, 0.9, 0.97); bz = (sm(q, 0.08, 0.16) - sm(q, 0.8, 0.9)) * tr; }
      else { lc = sm(q, 0.66, 0.76) * (1 - sm(q, 0.9, 1)); const rack = hump(q, 0.78, 0.9); bz = rack * tr; P.z = rack * 0.02; P.rz += rack * 0.06; }
    }
  }
  if (bolt) { bolt.position.z = bolt.userData.z + bz; if (kind === 'bolt') bolt.rotation.z = lift; }
  if (mag) {
    if (kind === 'shell' || kind === 'rev') { mag.visible = sv; mag.position.y = mag.userData.y + sy; mag.position.z = mag.userData.z + sz; }
    else { const drop = mag.userData.drop || 0.36; mag.position.y = mag.userData.y - md * drop; mag.position.z = mag.userData.z - md * 0.03; mag.rotation.x = mag.userData.rx + md * 0.25; mag.visible = !(q > 0.33 && q < 0.44); }
  }
  if (v.crane) v.crane.rotation.z = cr;
  if (lh) {
    const g = lh.g;
    // the two reload poses are offsets from the grip pose, so the hand travels from the magazine to the charging handle
    // in one move (they overlap in time) instead of jumping when one hands over to the other
    g.position.copy(lh.p0); g.quaternion.copy(lh.q0);
    if (lm > 0) { g.position.addScaledVector(_lhd.subVectors(lh.pm, lh.p0), lm); g.quaternion.slerpQuaternions(lh.q0, lh.qm, lm); g.position.y += hy * lm; g.position.z += hz * lm; }
    if (lc > 0 && lh.pc) { g.position.addScaledVector(_lhd.subVectors(lh.pc, lh.p0), lc); g.position.z += bz * 0.6 * lc; }
    if (!(lm > 0) && !(lc > 0)) g.position.z += lz;
  }
}
