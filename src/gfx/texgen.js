// Typed-array texture toolkit: tileable noise, stamps, height -> normal, DataTexture packing. Deterministic (seeded).
// Everything works on square power-of-two tiles and wraps at the edges, so results tile seamlessly.
import * as THREE from 'three';

export const rng = (seed) => { let s = seed >>> 0 || 1; return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; }; };
export const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
export const sstep = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
export const mix = (a, b, t) => a + (b - a) * t;

// One octave of tileable value noise (cells x cells lattice per tile) added into out.
function octave(out, size, cells, amp, r) {
  const g = new Float32Array(cells * cells); for (let i = 0; i < g.length; i++) g[i] = r();
  const i0 = new Int32Array(size), i1 = new Int32Array(size), w = new Float32Array(size), k = cells / size;
  for (let x = 0; x < size; x++) { const f = x * k, i = f | 0, t = f - i; i0[x] = i % cells; i1[x] = (i + 1) % cells; w[x] = t * t * (3 - 2 * t); }
  for (let y = 0, o = 0; y < size; y++) {
    const r0 = i0[y] * cells, r1 = i1[y] * cells, wy = w[y];
    for (let x = 0; x < size; x++, o++) {
      const a = i0[x], b = i1[x], wx = w[x], p = g[r0 + a], q = g[r1 + a];
      const top = p + (g[r0 + b] - p) * wx, bot = q + (g[r1 + b] - q) * wx;
      out[o] += (top + (bot - top) * wy) * amp;
    }
  }
}

// Fields are cached and shared read-only between generators; freeFields() drops them once all textures exist.
const cache = new Map();
export function freeFields() { cache.clear(); }

// Tileable fbm stretched to the full 0..1 range. cells = lattice cells per tile of the first octave.
export function fbm(size, cells, oct, seed, gain = 0.5) {
  const key = `f${size}_${cells}_${oct}_${seed}_${gain}`; let f = cache.get(key); if (f) return f;
  f = new Float32Array(size * size); const r = rng(seed * 7919 + 13);
  for (let o = 0, a = 1; o < oct && cells <= size; o++, cells *= 2, a *= gain) octave(f, size, cells, a, r);
  let lo = Infinity, hi = -Infinity; for (let i = 0; i < f.length; i++) { const v = f[i]; if (v < lo) lo = v; if (v > hi) hi = v; }
  const k = 1 / (hi - lo || 1); for (let i = 0; i < f.length; i++) f[i] = (f[i] - lo) * k;
  cache.set(key, f); return f;
}

// Per-pixel white noise 0..1.
export function white(size, seed) {
  const key = `w${size}_${seed}`; let f = cache.get(key); if (f) return f;
  f = new Float32Array(size * size); const r = rng(seed * 104729 + 7); for (let i = 0; i < f.length; i++) f[i] = r();
  cache.set(key, f); return f;
}

// Value below which a share q of a 0..1 field lies (used to place water levels by area).
export function quantile(f, q) {
  const hst = new Uint32Array(1024); for (let i = 0; i < f.length; i++) hst[(clamp01(f[i]) * 1023) | 0]++;
  for (let b = 0, acc = 0, target = q * f.length; b < 1024; b++) { acc += hst[b]; if (acc >= target) return b / 1023; }
  return 1;
}

// Soft irregular blob, max-blended into a float mask; nz (same size) roughens the outline.
export function blob(m, size, cx, cy, rx, ry, val, nz = null, rough = 0.5) {
  const M = size - 1, x0 = Math.floor(cx - rx * 1.5), x1 = Math.ceil(cx + rx * 1.5), y0 = Math.floor(cy - ry * 1.5), y1 = Math.ceil(cy + ry * 1.5);
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const i = (y & M) * size + (x & M), dx = (x - cx) / rx, dy = (y - cy) / ry;
    const d = Math.sqrt(dx * dx + dy * dy) + (nz ? (nz[i] - 0.5) * rough : 0);
    if (d < 1) { const v = val * sstep(1, 0.45, d); if (v > m[i]) m[i] = v; }
  }
}

// Anti-aliased disc, max-blended.
export function dot(m, size, x, y, rad, val) {
  const M = size - 1, q = Math.ceil(rad + 1), ix = Math.round(x), iy = Math.round(y);
  for (let j = -q; j <= q; j++) for (let i = -q; i <= q; i++) {
    const px = ix + i, py = iy + j, dx = px - x, dy = py - y, v = val * clamp01(rad + 0.5 - Math.sqrt(dx * dx + dy * dy));
    if (v > 0) { const k = (py & M) * size + (px & M); if (v > m[k]) m[k] = v; }
  }
}

// Meandering thin line (crack, seam, scratch): discs stamped along a random walk, with optional branching.
export function walk(m, size, r, x, y, ang, len, width, val, wander = 0.35, branch = 0, kink = 0.03) {
  for (let s = 0; s < len; s++) {
    ang += (r() - 0.5) * wander; if (r() < kink) ang += (r() - 0.5) * 1.6;
    x += Math.cos(ang); y += Math.sin(ang);
    dot(m, size, x, y, width * 0.5 * (0.65 + 0.35 * Math.sin(s * 0.09 + width)), val);
    if (branch > 0 && r() < branch) walk(m, size, r, x, y, ang + (r() < 0.5 ? 1 : -1) * (0.5 + r() * 0.7), len * (0.2 + r() * 0.3), width * 0.75, val * 0.85, wander, branch * 0.5, kink);
  }
}

// Height field (in pixels) -> tangent-space normal map bytes. OpenGL convention: rows run with +v, so use with DataTexture (flipY off).
// strength 0.5 is physically exact for heights measured in pixels (central difference spans two pixels).
export function normalMap(h, w, hh, strength = 0.5, wrap = true) {
  const out = new Uint8Array(w * hh * 4);
  for (let y = 0, o = 0; y < hh; y++) {
    const ym = (y > 0 ? y - 1 : wrap ? hh - 1 : 0) * w, yp = (y < hh - 1 ? y + 1 : wrap ? 0 : y) * w, y0 = y * w;
    for (let x = 0; x < w; x++, o += 4) {
      const xm = x > 0 ? x - 1 : wrap ? w - 1 : 0, xp = x < w - 1 ? x + 1 : wrap ? 0 : x;
      const dx = (h[y0 + xp] - h[y0 + xm]) * strength, dy = (h[yp + x] - h[ym + x]) * strength;
      const k = 127.5 / Math.sqrt(dx * dx + dy * dy + 1);
      out[o] = 128 - dx * k; out[o + 1] = 128 - dy * k; out[o + 2] = 128 + k; out[o + 3] = 255;
    }
  }
  return out;
}

// 2x2 box downsample of an RGBA byte image / of a float field.
export function half(src, w, h) {
  const W = w >> 1, H = h >> 1, out = new Uint8Array(W * H * 4);
  for (let y = 0, o = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = (y * 2 * w + x * 2) * 4, j = i + w * 4;
    for (let c = 0; c < 4; c++, o++) out[o] = (src[i + c] + src[i + 4 + c] + src[j + c] + src[j + 4 + c] + 2) >> 2;
  }
  return out;
}
export function halfF(src, w, h) {
  const W = w >> 1, H = h >> 1, out = new Float32Array(W * H);
  for (let y = 0, o = 0; y < H; y++) for (let x = 0; x < W; x++, o++) { const i = y * 2 * w + x * 2; out[o] = (src[i] + src[i + 1] + src[i + w] + src[i + w + 1]) * 0.25; }
  return out;
}

// RGBA bytes -> mip-mapped texture. Row 0 is v = 0 (no flip).
export function tex(data, w, h, { srgb = false, repeat = true, aniso = 8, mips = true } = {}) {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  const t = new THREE.DataTexture(bytes, w, h, THREE.RGBAFormat, THREE.UnsignedByteType);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter; t.minFilter = mips ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter; t.generateMipmaps = mips;
  t.anisotropy = aniso; t.needsUpdate = true;
  return t;
}
