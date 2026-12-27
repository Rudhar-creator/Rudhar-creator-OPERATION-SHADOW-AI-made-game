// Procedural assets of the effects slice. Particle and decal atlases are generated from typed
// arrays (value noise), so they need no canvas and come out identical on every machine; the barrel
// maps are drawn on a canvas like the rest of the game's textures. Also holds the small modelling
// helpers and the two prop models the effects code hands to the game (explosive barrel, grenade).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { makeCanvas, toTexture, seeded } from './textures.js';

const CELL = 128;          // px per atlas cell
const NORMAL_K = 9;        // strength of the fake normals baked into smoke puffs
const DECAL_NORMAL_K = 7;  // depth of bullet craters in the decal normal map

// ---------- tileable value noise ----------
const NL = 64, LAT = new Float32Array(NL * NL);
{ const r = seeded(1337); for (let i = 0; i < NL * NL; i++) LAT[i] = r(); }
function vnoise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y); let fx = x - xi, fy = y - yi;
  fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
  const x0 = xi & 63, x1 = (xi + 1) & 63, y0 = (yi & 63) * NL, y1 = ((yi + 1) & 63) * NL;
  const a = LAT[y0 + x0], b = LAT[y0 + x1], c = LAT[y1 + x0], d = LAT[y1 + x1];
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}
function fbm(x, y, oct = 4) { let s = 0, a = 0.5, n = 0; for (let i = 0; i < oct; i++) { s += vnoise(x, y) * a; n += a; x = x * 2.03 + 17.1; y = y * 2.03 + 9.7; a *= 0.5; } return s / n; }
const sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const q8 = (v) => (v <= 0 ? 0 : v >= 1 ? 255 : (v * 255) | 0);
const angDiff = (a, b) => { const d = Math.abs(a - b) % 6.2832; return d > 3.1416 ? 6.2832 - d : d; };

function dataTexture(data, w, h, srgb = false) {
  const t = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true;
  return t;
}

// Fills an n x n block: fn(u, v, o) with u,v in -1..1 (v up) writes o.a density, o.h height / heat,
// o.d detail noise and o.c colour. mode 0: RG = normal from the height, 1: RG = heat, 2: decal
// (colour + alpha into `data`, crater normal into `nrm`).
const _A = new Float32Array(256 * 256), _H = new Float32Array(256 * 256), _D = new Float32Array(256 * 256), _C = new Float32Array(256 * 256);
function fillBlock(data, S, x0, y0, n, fn, mode, nrm) {
  const o = { a: 0, h: 0, d: 0, c: 0 };
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    o.a = o.h = o.c = 0; o.d = 1; fn((x + 0.5) / n * 2 - 1, (y + 0.5) / n * 2 - 1, o);
    const i = y * n + x; _A[i] = o.a; _H[i] = o.h; _D[i] = o.d; _C[i] = o.c;
  }
  const nk = (mode === 2 ? DECAL_NORMAL_K : NORMAL_K) * n / CELL;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const i = y * n + x, p = ((y0 + y) * S + x0 + x) * 4;
    let nx = 0, ny = 0, nz = 1;
    if (mode !== 1) {
      nx = (_H[y * n + Math.max(x - 1, 0)] - _H[y * n + Math.min(x + 1, n - 1)]) * nk; ny = (_H[Math.max(y - 1, 0) * n + x] - _H[Math.min(y + 1, n - 1) * n + x]) * nk;
      const l = 1 / Math.hypot(nx, ny, 1); nx *= l; ny *= l; nz = l;
    }
    if (mode === 0) { data[p] = q8(nx * 0.5 + 0.5); data[p + 1] = q8(ny * 0.5 + 0.5); data[p + 2] = q8(_D[i]); data[p + 3] = q8(_A[i]); }
    else if (mode === 1) { data[p] = data[p + 1] = q8(_H[i]); data[p + 2] = q8(_D[i]); data[p + 3] = q8(_A[i]); }
    else {
      const c = _C[i]; data[p] = q8(c); data[p + 1] = q8(c * 0.97); data[p + 2] = q8(c * 0.92); data[p + 3] = q8(_A[i]);
      nrm[p] = q8(nx * 0.5 + 0.5); nrm[p + 1] = q8(ny * 0.5 + 0.5); nrm[p + 2] = q8(nz * 0.5 + 0.5); nrm[p + 3] = 255;
    }
  }
}

// ---------- particle shapes ----------
// A lumpy cloud: a handful of soft balls, domain-warped and eroded by noise.
function puffFn(r, { balls, spread, rad, aniso = 1, erode = 0.9, warp = 0.35, thresh = 0.12 }) {
  const B = []; for (let i = 0; i < balls; i++) { const a = r() * 6.283, d = Math.sqrt(r()) * spread; B.push(Math.cos(a) * d, Math.sin(a) * d * aniso, rad * (0.7 + r() * 0.6)); }
  const sx = r() * 50, sy = r() * 50;
  return (u, v, o) => {
    const wu = u + (fbm(u * 2.2 + sx, v * 2.2 + sy, 3) - 0.5) * warp, wv = v + (fbm(u * 2.2 + sx + 31, v * 2.2 + sy + 17, 3) - 0.5) * warp;
    let d = 0;
    for (let i = 0; i < B.length; i += 3) { const dx = wu - B[i], dy = (wv - B[i + 1]) / aniso, q = 1 - (dx * dx + dy * dy) / (B[i + 2] * B[i + 2]); if (q > 0) d += q * q; }
    const det = fbm(u * 4.5 + sx, v * 4.5 + sy + 60, 4), win = sstep(0.98, 0.7, Math.hypot(u, v));
    const h = Math.min(1.6, d) * (1 - erode * 0.5 + erode * det);
    o.h = h * win; o.a = sstep(thresh, thresh + 0.75, h) * win; o.d = sstep(0.25, 0.75, det);
  };
}
function chipFn(r) { // angular shard
  const n = 5 + ((r() * 3) | 0), R = []; for (let i = 0; i < n; i++) R.push(0.35 + r() * 0.5);
  return (u, v, o) => {
    const d = Math.hypot(u, v), t = (Math.atan2(v, u) / 6.2832 + 0.5) * n, i = Math.floor(t) % n, f = t - Math.floor(t), lim = R[i] + (R[(i + 1) % n] - R[i]) * f;
    o.a = sstep(lim, lim - 0.1, d); o.h = o.a * (0.5 + 0.5 * vnoise(u * 3 + 5, v * 3));
  };
}
const dropFn = (u, v, o) => { const d = Math.hypot(u, v), R = 0.62; o.a = sstep(R, R - 0.15, d); o.h = Math.sqrt(Math.max(0, 1 - (d / R) * (d / R))) * 0.6; };
const softFn = (u, v, o) => { const d = Math.hypot(u, v); o.a = Math.exp(-d * d * 3.2) * sstep(1, 0.75, d); o.h = o.a; };
// same falloff as the old canvas glow sprite, so callers' sizes keep meaning the same thing
const glowFn = (u, v, o) => { const d = Math.hypot(u, v); o.a = d < 0.25 ? 1 - 1.6 * d : d < 0.6 ? 0.6 - (d - 0.25) * 1.2857 : d < 1 ? 0.15 * (1 - (d - 0.6) / 0.4) : 0; o.h = o.a; };
function flameFn(r) { // a tongue: round base, swaying tapered tip (tip at +v)
  const sx = r() * 40, sy = r() * 40, lean = (r() - 0.5) * 0.3;
  return (u, v, o) => {
    const t = (v + 0.86) / 1.74; if (t <= 0 || t >= 1) return;
    const sway = (fbm(v * 1.6 + sx, sy, 3) - 0.5) * 0.9 * t + lean * t * t;
    const w = 0.5 * Math.pow(Math.sin(Math.PI * Math.pow(t, 0.55)), 0.8) * (1 - 0.3 * t) * (0.7 + 0.6 * fbm(u * 2.5 + sx, v * 2.5 + sy, 3));
    const a = sstep(1, 0.2, Math.abs(u - sway) / Math.max(0.02, w)) * sstep(1, 0.8, Math.abs(u));
    o.a = a; o.h = a * a * (1 - 0.6 * t) * sstep(0, 0.12, t); o.d = sstep(0.25, 0.75, fbm(u * 5 + sx, v * 2.2 + sy + 9, 4));
  };
}
function fireballFn(r) {
  const sx = r() * 40, sy = r() * 40;
  return (u, v, o) => {
    const d = Math.hypot(u, v), h = (1 - d * d) * (0.35 + 1.3 * fbm(u * 2.6 + sx, v * 2.6 + sy, 4));
    o.a = sstep(0.18, 0.62, h) * sstep(0.98, 0.75, d); o.h = sstep(0.4, 1.0, h); o.d = sstep(0.25, 0.75, fbm(u * 5 + sx, v * 5 + sy + 30, 4));
  };
}
const streakFn = (u, v, o) => { const t = (v + 1) / 2; o.a = Math.exp(-u * u * 5.5) * Math.pow(t, 1.6) * sstep(1, 0.88, t) * sstep(1, 0.8, Math.abs(u)); o.h = o.a; };
const emberFn = (u, v, o) => { const d2 = u * u + v * v; o.a = Math.min(1, Math.exp(-d2 * 14) + 0.22 * Math.exp(-d2 * 3.5)) * sstep(1, 0.8, Math.sqrt(d2)); o.h = o.a; };
function starFn(r) { // muzzle flash: hot core with a few ragged jets
  const L = []; for (let i = 0; i < 6; i++) L.push(i / 6 * 6.283 + (r() - 0.5) * 0.6, 0.55 + r() * 0.4, 0.16 + r() * 0.12);
  return (u, v, o) => {
    const d = Math.hypot(u, v), ang = Math.atan2(v, u); let s = 0;
    for (let i = 0; i < L.length; i += 3) { const da = angDiff(ang, L[i]), q = Math.max(0, 1 - d / L[i + 1]); s += Math.exp(-(da * da) / (L[i + 2] * L[i + 2] * (0.25 + q))) * q; }
    o.a = Math.min(1, Math.exp(-d * d * 16) * 1.2 + s * (0.6 + 0.8 * fbm(u * 4 + 3, v * 4 + 8, 3))) * sstep(1, 0.85, d); o.h = o.a;
  };
}

// Lit particles, 4 x 4 cells: 0-7 smoke puffs, 8-9 ragged dust, 10-11 wide mist wisps, 12-13 chips,
// 14 droplet, 15 soft blob. RG = normal, B = erosion noise, A = density.
export const SMOKE_GRID = [4, 4];
export function smokeAtlas() {
  const S = CELL * 4, data = new Uint8Array(S * S * 4), r = seeded(4021);
  for (let c = 0; c < 16; c++) {
    const fn = c < 8 ? puffFn(r, { balls: 7 + ((r() * 4) | 0), spread: 0.36, rad: 0.34 })
      : c < 10 ? puffFn(r, { balls: 5, spread: 0.4, rad: 0.3, erode: 1.5, warp: 0.6, thresh: 0.2 })
      : c < 12 ? puffFn(r, { balls: 6, spread: 0.55, rad: 0.42, aniso: 0.42, erode: 1.2, warp: 0.5, thresh: 0.1 })
      : c < 14 ? chipFn(r) : c === 14 ? dropFn : softFn;
    fillBlock(data, S, (c % 4) * CELL, ((c / 4) | 0) * CELL, CELL, fn, 0);
  }
  return dataTexture(data, S, S);
}
// Additive particles, 4 x 2 cells: 0 soft glow, 1-3 flame tongues, 4 fireball, 5 streak, 6 ember,
// 7 muzzle star. R = heat, B = erosion noise, A = density.
export const GLOW_GRID = [4, 2];
export function glowAtlas() {
  const W = CELL * 4, H = CELL * 2, data = new Uint8Array(W * H * 4), r = seeded(808);
  const fns = [glowFn, flameFn(r), flameFn(r), flameFn(r), fireballFn(r), streakFn, emberFn, starFn(r)];
  for (let c = 0; c < 8; c++) fillBlock(data, W, (c % 4) * CELL, ((c / 4) | 0) * CELL, CELL, fns[c], 1);
  return dataTexture(data, W, H);
}

// ---------- decals ----------
function pockFn(r) { // concrete: dark bore, chipped pale crater, a few hairline cracks
  const sx = r() * 60, sy = r() * 60, r0 = 0.13 + r() * 0.07, r1 = 0.42 + r() * 0.2, cracks = [];
  for (let i = 0, n = 3 + ((r() * 3) | 0); i < n; i++) cracks.push(r() * 6.283, 0.55 + r() * 0.4);
  return (u, v, o) => {
    const d = Math.hypot(u, v), ang = Math.atan2(v, u), n = fbm(u * 3 + sx, v * 3 + sy, 4), n2 = fbm(Math.cos(ang) * 1.5 + sx, Math.sin(ang) * 1.5 + sy, 3);
    const rh = r0 * (0.8 + 0.5 * n2), hole = sstep(rh, rh - 0.05, d), rs = r1 * (0.6 + 0.8 * n2), spall = sstep(rs, rs - 0.12, d);
    let ck = 0;
    for (let i = 0; i < cracks.length; i += 2) ck = Math.max(ck, sstep(0.035 / Math.max(d, 0.1), 0, angDiff(ang + (n - 0.5) * 0.5, cracks[i])) * sstep(cracks[i + 1], cracks[i + 1] * 0.6, d));
    const soot = sstep(0.95, 0.2, d) * 0.28 * (0.5 + n);
    o.a = Math.max(hole, spall * 0.85, ck * 0.7, soot);
    let c = 0.2; c += (0.42 + 0.25 * n - c) * spall; c += (0.2 - c) * ck * (1 - spall); c += (0.19 - c) * hole;
    o.c = c; o.h = -(spall * 0.45 + hole * 0.9 + ck * 0.2);
  };
}
function dentFn(r) { // sheet metal: small hole, bright bare lip, soot halo
  const sx = r() * 60, sy = r() * 60, r0 = 0.11 + r() * 0.05;
  return (u, v, o) => {
    const d = Math.hypot(u, v), ang = Math.atan2(v, u), n2 = fbm(Math.cos(ang) * 1.6 + sx, Math.sin(ang) * 1.6 + sy, 3);
    const hole = sstep(r0, r0 - 0.05, d), rr = 0.26 + 0.14 * n2, ring = sstep(rr, rr - 0.08, d), soot = sstep(0.8 * (0.7 + 0.6 * n2), 0.25, d) * 0.55;
    o.a = Math.max(hole, ring * 0.92, soot);
    let c = 0.2; c += (0.74 - c) * ring; c += (0.19 - c) * hole;
    o.c = c; o.h = -(sstep(0.5, 0, d) * 0.6 + hole * 0.8);
  };
}
function scorchFn(r) { // soot: ragged, streaky, thin towards the edge
  const sx = r() * 60, sy = r() * 60;
  return (u, v, o) => {
    const d = Math.hypot(u, v), ang = Math.atan2(v, u), rays = fbm(Math.cos(ang) * 4 + sx, Math.sin(ang) * 4 + sy, 3), n = fbm(u * 5 + sx, v * 5 + sy, 4);
    const edge = 0.55 + 0.75 * (rays - 0.3);
    o.a = Math.min(0.92, sstep(edge, edge * 0.25, d) * (0.55 + 0.7 * n)) * sstep(1, 0.86, d); o.c = 0.19 + 0.05 * n;
  };
}
// Cells are [x, y, span] in units of a 4 x 4 grid; the scorch marks take 2 x 2 cells each.
export const DECAL = { pock: [[0, 0, 1], [1, 0, 1], [2, 0, 1], [3, 0, 1], [2, 1, 1], [3, 1, 1]], dent: [[0, 1, 1], [1, 1, 1]], scorch: [[0, 2, 2], [2, 2, 2]] };
export function decalAtlas() {
  const S = CELL * 4, col = new Uint8Array(S * S * 4), nrm = new Uint8Array(S * S * 4), r = seeded(99);
  for (let i = 0; i < nrm.length; i += 4) { nrm[i] = nrm[i + 1] = 128; nrm[i + 2] = nrm[i + 3] = 255; }
  for (const c of DECAL.pock) fillBlock(col, S, c[0] * CELL, c[1] * CELL, CELL, pockFn(r), 2, nrm);
  for (const c of DECAL.dent) fillBlock(col, S, c[0] * CELL, c[1] * CELL, CELL, dentFn(r), 2, nrm);
  for (const c of DECAL.scorch) fillBlock(col, S, c[0] * CELL, c[1] * CELL, CELL * 2, scorchFn(r), 2, nrm);
  return { map: dataTexture(col, S, S, true), normalMap: dataTexture(nrm, S, S) };
}

// Pool of light for additive ground glows (the loot chest's spill): gaussian core, a faint uneven
// caustic ring so a slow rotation shimmers, zero at the quad edge. Linear intensity in RGB.
export function lightPoolTexture() {
  const S = 128, data = new Uint8Array(S * S * 4);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const u = (x + 0.5) / S * 2 - 1, v = (y + 0.5) / S * 2 - 1, d = Math.hypot(u, v), ang = Math.atan2(v, u);
    const n = fbm(Math.cos(ang) * 2.2 + 7, Math.sin(ang) * 2.2 + 3, 3), dr = d - 0.7;
    const k = (Math.exp(-d * d * 4.2) * 0.85 + Math.exp(-dr * dr * 160) * 0.2 * (0.3 + 1.4 * n)) * sstep(1, 0.8, d);
    const p = (y * S + x) * 4; data[p] = data[p + 1] = data[p + 2] = q8(k); data[p + 3] = 255;
  }
  return dataTexture(data, S, S);
}

// ---------- PBR palette + modelling helpers (chest, grenade) ----------
// One 4-texel strip picks the surface type through the UVs, so a whole prop is a single draw call:
// 0 paint / polymer, 1 bare steel, 2 foam / rubber, 3 light (the only texel the emissive map lets through).
let _pal = null;
export function palette() {
  if (_pal) return _pal;
  const mk = (a) => { const t = new THREE.DataTexture(new Uint8Array(a), 4, 1, THREE.RGBAFormat); t.needsUpdate = true; return t; };
  const orm = mk([255, 158, 0, 255, 255, 92, 255, 255, 255, 240, 0, 255, 255, 90, 0, 255]); // G roughness, B metalness
  const emissive = mk([0, 0, 0, 255, 0, 0, 0, 255, 0, 0, 0, 255, 255, 255, 255, 255]);
  return (_pal = { orm, emissive });
}
// Vertex colour (optionally dirtier towards y = 0) and palette texel for a whole geometry.
export function paint(geo, hex, texel = 0, grime = 0) {
  const c = new THREE.Color(hex), p = geo.attributes.position, n = p.count, col = new Float32Array(n * 3), uv = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) {
    const k = 1 - grime * sstep(0.3, 0, p.getY(i));
    col[i * 3] = c.r * k; col[i * 3 + 1] = c.g * k; col[i * 3 + 2] = c.b * k; uv[i * 2] = (texel + 0.5) / 4; uv[i * 2 + 1] = 0.5;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3)); geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); return geo;
}
// Rounded rectangle outline in the XZ plane: front (+z) -> right (+x) -> back -> left.
export function roundRect(hx, hz, r, seg = 4) {
  const pts = [], C = [[1, 1], [1, -1], [-1, -1], [-1, 1]];
  for (let c = 0; c < 4; c++) for (let s = 0; s <= seg; s++) { const t = (c + s / seg) * Math.PI / 2; pts.push([C[c][0] * (hx - r) + Math.sin(t) * r, C[c][1] * (hz - r) + Math.cos(t) * r]); }
  return pts;
}
// Stacks closed outlines ({ pts, y }) into a skin. Vertices are shared, so the area-weighted
// normals turn every narrow bevel band into a rounded edge.
export function loft(rings, capTop = false, capBottom = false) {
  const n = rings[0].pts.length, pos = [], idx = [];
  for (const R of rings) for (const p of R.pts) pos.push(p[0], R.y, p[1]);
  for (let j = 0; j < rings.length - 1; j++) for (let i = 0; i < n; i++) { const a = j * n + i, b = j * n + (i + 1) % n, c = (j + 1) * n + (i + 1) % n, d = (j + 1) * n + i; idx.push(a, b, c, a, c, d); }
  if (capTop) { const j = (rings.length - 1) * n, ci = pos.length / 3; pos.push(0, rings[rings.length - 1].y, 0); for (let i = 0; i < n; i++) idx.push(ci, j + i, j + (i + 1) % n); }
  if (capBottom) { const ci = pos.length / 3; pos.push(0, rings[0].y, 0); for (let i = 0; i < n; i++) idx.push(ci, (i + 1) % n, i); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); return g;
}
// A moulded rib: a box whose +z face is drawn in by tx / ty, so its flanks slope.
export function rib(w, h, d, tx = 0.006, ty = tx) {
  const g = new THREE.BoxGeometry(w, h, d), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) if (p.getZ(i) > 0) { p.setX(i, p.getX(i) * (w - 2 * tx) / w); p.setY(i, p.getY(i) * (h - 2 * ty) / h); }
  g.computeVertexNormals(); return g;
}
export function paletteMaterial(extra = {}) {
  const pal = palette();
  return new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 1, roughnessMap: pal.orm, metalnessMap: pal.orm, ...extra });
}

// ---------- explosive barrel: 200-litre steel drum ----------
const BARREL_SEG = 14;
// [radius, height] from the bottom chime up to the recessed lid; hoops at 0.318 and 0.632
const BARREL_RINGS = [[0.286, 0], [0.3, 0.014], [0.289, 0.04], [0.289, 0.17], [0.289, 0.3], [0.301, 0.318], [0.289, 0.336], [0.289, 0.475], [0.289, 0.614], [0.301, 0.632], [0.289, 0.65], [0.289, 0.78], [0.289, 0.91], [0.3, 0.936], [0.29, 0.95], [0.276, 0.928]];
// dents: [angle, height, depth, angular half-width, vertical half-width]
const BARREL_DENTS = [[1.1, 0.475, 0.02, 0.5, 0.2], [3.9, 0.17, 0.015, 0.4, 0.14], [5.2, 0.78, 0.011, 0.6, 0.15]];

function barrelMaps() {
  const W = 512, H = 256, [c, g] = makeCanvas(W, H), [co, o] = makeCanvas(W, H), r = seeded(5150);
  const WY = (y) => H - (y / 0.95) * 192; // canvas row of a wall height in metres (the wall uses the lower 3/4)
  g.fillStyle = '#7a2a22'; g.fillRect(0, 0, W, H); o.fillStyle = 'rgb(255,125,0)'; o.fillRect(0, 0, W, H);
  for (let i = 0; i < 70; i++) { // uneven, sun-faded coat
    g.fillStyle = r() < 0.5 ? 'rgba(40,10,8,0.10)' : 'rgba(160,70,52,0.09)'; g.beginPath(); g.arc(r() * W, 64 + r() * 192, 16 + r() * 44, 0, 7); g.fill();
  }
  // hazard band between the hoops, with a stencilled plate on two sides
  const y0 = WY(0.6), y1 = WY(0.35), bh = y1 - y0;
  g.fillStyle = '#b08a22'; g.fillRect(0, y0, W, bh);
  g.save(); g.beginPath(); g.rect(0, y0, W, bh); g.clip(); g.fillStyle = '#17150f';
  for (let x = -64; x < W + 64; x += 32) { g.beginPath(); g.moveTo(x, y1); g.lineTo(x + 16, y1); g.lineTo(x + 16 + bh, y0); g.lineTo(x + bh, y0); g.closePath(); g.fill(); }
  g.restore();
  for (const x of [128, 384]) {
    g.fillStyle = '#1b1a17'; g.fillRect(x - 58, y0 + 5, 116, bh - 10); g.fillStyle = '#c9b25a'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = 'bold 17px Impact, "Arial Narrow", sans-serif'; g.fillText('FLAMMABLE', x, y0 + bh / 2 - 8);
    g.font = 'bold 10px Arial, sans-serif'; g.fillText('KORVEX FUEL  200 L', x, y0 + bh / 2 + 10);
  }
  // paint rubbed through to steel on the hoops and chimes
  for (const y of [0.014, 0.318, 0.632, 0.936]) for (let i = 0; i < 60; i++) {
    const x = r() * W, w = 4 + r() * 20, yy = WY(y) - 1.5 + r();
    g.fillStyle = 'rgba(150,150,144,0.6)'; g.fillRect(x, yy, w, 2); o.fillStyle = 'rgb(255,95,255)'; o.fillRect(x, yy, w, 2);
  }
  g.lineWidth = 1; o.lineWidth = 1;
  for (let i = 0; i < 46; i++) { // scratches
    const x = r() * W, y = 64 + r() * 190, a = r() * 6.28, l = 5 + r() * 26;
    g.strokeStyle = 'rgba(168,162,150,0.5)'; g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l * 0.5); g.stroke();
    o.strokeStyle = 'rgb(255,100,230)'; o.beginPath(); o.moveTo(x, y); o.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l * 0.5); o.stroke();
  }
  for (let i = 0; i < 34; i++) { // rust blooms under the hoops and at the chimes, each with a run
    const x = r() * W, y = WY([0.03, 0.3, 0.61, 0.9][(r() * 4) | 0]) + r() * 10, rad = 5 + r() * 14;
    const gr = g.createRadialGradient(x, y, 0, x, y, rad); gr.addColorStop(0, 'rgba(78,42,20,0.75)'); gr.addColorStop(1, 'rgba(78,42,20,0)'); g.fillStyle = gr; g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
    const go = o.createRadialGradient(x, y, 0, x, y, rad); go.addColorStop(0, 'rgba(255,235,0,0.9)'); go.addColorStop(1, 'rgba(255,235,0,0)'); o.fillStyle = go; o.fillRect(x - rad, y - rad, rad * 2, rad * 2);
    g.fillStyle = 'rgba(70,38,18,0.3)'; g.fillRect(x - 1, y, 2 + r() * 2, 10 + r() * 34);
  }
  // road dirt creeping up from the ground, soot under the top rim
  let gr = g.createLinearGradient(0, WY(0.28), 0, WY(0)); gr.addColorStop(0, 'rgba(34,30,26,0)'); gr.addColorStop(1, 'rgba(34,30,26,0.6)'); g.fillStyle = gr; g.fillRect(0, WY(0.28), W, WY(0) - WY(0.28));
  gr = o.createLinearGradient(0, WY(0.28), 0, WY(0)); gr.addColorStop(0, 'rgba(255,230,0,0)'); gr.addColorStop(1, 'rgba(255,230,0,0.8)'); o.fillStyle = gr; o.fillRect(0, WY(0.28), W, WY(0) - WY(0.28));
  gr = g.createLinearGradient(0, WY(0.95), 0, WY(0.84)); gr.addColorStop(0, 'rgba(20,16,14,0.45)'); gr.addColorStop(1, 'rgba(20,16,14,0)'); g.fillStyle = gr; g.fillRect(0, WY(0.95), W, WY(0.84) - WY(0.95));
  // lid (top-left 128 x 64): standing dirt in the recess; steel swatch for the bungs
  g.fillStyle = '#70261f'; g.fillRect(0, 0, 128, 64); o.fillStyle = 'rgb(255,140,0)'; o.fillRect(0, 0, 128, 64);
  for (let i = 0; i < 26; i++) { const x = r() * 128, y = r() * 64, rad = 4 + r() * 14; const gl = g.createRadialGradient(x, y, 0, x, y, rad); gl.addColorStop(0, 'rgba(30,24,20,0.4)'); gl.addColorStop(1, 'rgba(30,24,20,0)'); g.fillStyle = gl; g.fillRect(x - rad, y - rad, rad * 2, rad * 2); }
  g.fillStyle = '#a4a6a3'; g.fillRect(152, 8, 48, 48); o.fillStyle = 'rgb(255,95,255)'; o.fillRect(152, 8, 48, 48);
  return { map: toTexture(c, { aniso: 4 }), orm: toTexture(co, { srgb: false, aniso: 4 }) };
}

function barrelGeometry() {
  const N = BARREL_SEG, R = BARREL_RINGS, pos = [], uv = [], col = [], idx = [], rnd = seeded(61);
  const dent = (t, y) => { let s = 0; for (const d of BARREL_DENTS) { const da = angDiff(t, d[0]) / d[3], dy = (y - d[1]) / d[4]; s += d[2] * Math.exp(-da * da - dy * dy); } return s; };
  for (let j = 0; j < R.length; j++) for (let i = 0; i <= N; i++) {
    const t = (i % N) / N * 6.2832, y = R[j][1], rad = R[j][0] - dent(t, y);
    pos.push(Math.sin(t) * rad, y, Math.cos(t) * rad); uv.push(i / N, y / 0.95 * 0.75);
    const k = (j === 15 ? 0.6 : j < 2 ? 0.72 : 1) * (0.95 + ((i % N) * 7 + j * 3) % 5 * 0.0125); col.push(k, k, k);
  }
  const W = N + 1;
  for (let j = 0; j < R.length - 1; j++) for (let i = 0; i < N; i++) { const a = j * W + i, b = a + 1, c = a + W + 1, d = a + W; idx.push(a, b, c, a, c, d); }
  // recessed lid: its own ring so it shades flat and maps onto the lid part of the texture
  const l0 = pos.length / 3, lr = R[15][0], ly = R[15][1];
  for (let i = 0; i < N; i++) { const t = i / N * 6.2832, k = 0.78 + rnd() * 0.1, rr = lr - dent(t, ly); pos.push(Math.sin(t) * rr, ly, Math.cos(t) * rr); uv.push(0.125 + Math.sin(t) * 0.115, 0.875 + Math.cos(t) * 0.115); col.push(k, k, k); }
  pos.push(0, ly, 0); uv.push(0.125, 0.875); col.push(0.9, 0.9, 0.9);
  for (let i = 0; i < N; i++) idx.push(l0 + N, l0 + i, l0 + (i + 1) % N);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
  const nrm = g.attributes.normal; // weld the normals across the texture seam
  for (let j = 0; j < R.length; j++) {
    const a = j * W, b = a + N, x = nrm.getX(a) + nrm.getX(b), y = nrm.getY(a) + nrm.getY(b), z = nrm.getZ(a) + nrm.getZ(b), l = 1 / (Math.hypot(x, y, z) || 1);
    nrm.setXYZ(a, x * l, y * l, z * l); nrm.setXYZ(b, x * l, y * l, z * l);
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  const bung = (rad, h, x, z) => {
    const b = new THREE.CylinderGeometry(rad * 0.9, rad, h, 6).translate(x, ly + h / 2, z), n = b.attributes.position.count, u = new Float32Array(n * 2), c = new Float32Array(n * 3).fill(1);
    for (let i = 0; i < n; i++) { u[i * 2] = 0.344; u[i * 2 + 1] = 0.875; }
    b.setAttribute('uv', new THREE.BufferAttribute(u, 2)); b.setAttribute('color', new THREE.BufferAttribute(c, 3)); return b;
  };
  return mergeGeometries([g, bung(0.038, 0.02, 0.16, 0.05), bung(0.022, 0.016, -0.15, -0.09)]);
}
// Collider is 0.6 wide and 0.95 high; the origin is at the centre of the base.
export function barrelModel() {
  const maps = barrelMaps();
  return { geometry: barrelGeometry(), material: new THREE.MeshStandardMaterial({ map: maps.map, roughnessMap: maps.orm, metalnessMap: maps.orm, roughness: 1, metalness: 1, vertexColors: true }) };
}

// ---------- frag grenade (centred: the game spins it about its origin) ----------
export function grenadeModel() {
  const OLIVE = 0x3d4729, STEEL = 0xa3a5a2, parts = [];
  parts.push(paint(new THREE.SphereGeometry(0.043, 10, 7).scale(1, 1.12, 1).translate(0, -0.012, 0), OLIVE, 0));                      // body
  parts.push(paint(new THREE.CylinderGeometry(0.017, 0.021, 0.012, 8, 1, true).translate(0, 0.04, 0), OLIVE, 0));                     // neck
  parts.push(paint(new THREE.CylinderGeometry(0.012, 0.014, 0.027, 8).translate(0, 0.0585, 0), STEEL, 1));                            // fuze
  parts.push(paint(new THREE.BoxGeometry(0.017, 0.003, 0.03).translate(0, 0.0735, 0.007), OLIVE, 0));                                 // lever: top
  parts.push(paint(new THREE.BoxGeometry(0.017, 0.046, 0.003).rotateX(-0.31).translate(0, 0.0518, 0.029), OLIVE, 0));                 // lever: shoulder
  parts.push(paint(new THREE.BoxGeometry(0.017, 0.051, 0.003).rotateX(-0.197).translate(0, 0.005, 0.041), OLIVE, 0));                 // lever: down the body
  parts.push(paint(new THREE.TorusGeometry(0.015, 0.0022, 4, 8).rotateY(0.5).translate(0.027, 0.056, -0.006), STEEL, 1));             // pull ring
  return { geometry: mergeGeometries(parts), material: paletteMaterial() };
}
