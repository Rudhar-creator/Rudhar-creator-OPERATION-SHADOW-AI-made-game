// Every texture in the game is generated procedurally: no image files, no downloads.
// Surfaces are typed-array albedo / normal / roughness sets (texgen.js); signage and sprites are drawn on canvases.
import * as THREE from 'three';
import * as G from './texgen.js';

const { clamp01, sstep, mix } = G;

// ---- look constants (nobody saw the picture while writing these: tune by eye) ----
const ASPHALT_TONE = [50, 51, 54];  // asphalt base colour, sRGB bytes (wet tarmac is very dark)
const ASPHALT_RELIEF = 5;           // depth of the large undulations in px (128 px = 1 m): shapes where water films sit
const ASPHALT_BUMP = 0.5;           // normal strength of the aggregate: higher = more sparkle under lamps
const ASPHALT_FILM = 0.08;          // share of every 8 m tile lying under a mirror-smooth water film
const GROUND_DAMP = 0.9;            // how far damp low spots of pavement / plaza drop towards glossy (0 = dry)
const PAVE_TONE = [82, 81, 79];     // pavement flag colour, sRGB bytes (damp concrete; raise for paler, drier slabs)
const PAVE_DAMP = [0.64, 0.36];     // pavement / plaza: relief level where damp starts and where it is fully damp (raise both for more damp area)
const SHOP_LEVEL = 1;               // brightness of the lit shop interiors (store_* textures)
const FACADE_SIZE = 1024;           // facade albedo resolution for one 16 m x 16 m tile
const FACADE_BUMP = 1;              // facade relief strength (1 = geometrically exact reveals and joints)
const GLASS_ROUGH = 0.08;           // facade glazing roughness
const GLASS_METAL = 0.9;            // facade glazing metalness (glass albedo acts as its mirror tint)
const PANE_TILT = 0.05;             // random tilt of each glass pane: breaks reflections up pane by pane
const BLIND_PITCH = 8;              // px between venetian-blind slats in lit windows (survives the half-size emissive map)
const LIT = { cool: [196, 222, 255], white: [255, 244, 224], warm: [255, 208, 142], amber: [255, 178, 96], tv: [110, 150, 255], tube: [255, 255, 255], screen: [190, 220, 255], lamp: [255, 226, 170] };
// Per facade style (sRGB bytes): lit = chance that a window (or a run of office windows) is lit.
const FACADE = {
  glass: { office: true, lit: 0.1, cols: 8, sp: 0.3, mull: 4, fin: 1.5, glass: [96, 118, 132], frame: [92, 96, 100], spandrel: [72, 96, 112], spR: 0.16, spM: 0.9, spG: 0.02 },
  glass_b: { office: true, lit: 0.1, cols: 6, sp: 0.36, mull: 6, fin: 2, glass: [124, 112, 94], frame: [70, 66, 62], spandrel: [112, 114, 116], spR: 0.42, spM: 0.85, spG: 0.05 },
  dark: { office: true, lit: 0.075, cols: 10, sp: 0.27, mull: 6, fin: 4, glass: [70, 76, 86], frame: [58, 50, 42], spandrel: [58, 62, 70], spR: 0.14, spM: 0.9, spG: 0.02 },
  dark_b: { office: true, lit: 0.085, cols: 5, sp: 0.4, mull: 4, fin: 1, glass: [78, 84, 92], frame: [46, 46, 48], spandrel: [62, 58, 56], spR: 0.28, spM: 0, spG: 0.3 },
  panel: { office: true, lit: 0.09, glass: [80, 92, 104], frame: [44, 46, 50], wall: [120, 126, 132], joint: [36, 38, 42] },
  concrete: { office: true, lit: 0.1, glass: [84, 96, 108], frame: [48, 50, 54], wall: [128, 127, 122], joint: [72, 72, 70] },
  brick: { lit: 0.26, glass: [84, 94, 104], frame: [186, 180, 168], wall: [128, 84, 62], joint: [124, 118, 108], trim: [166, 158, 142] },
  brick_red: { lit: 0.24, glass: [82, 92, 102], frame: [46, 44, 44], wall: [130, 58, 46], joint: [98, 94, 90], trim: [150, 144, 132] },
  stone: { lit: 0.25, glass: [84, 94, 104], frame: [56, 50, 42], wall: [150, 138, 118], joint: [92, 86, 76], trim: [176, 166, 146] },
  limestone: { lit: 0.22, glass: [86, 96, 106], frame: [44, 50, 46], wall: [178, 170, 152], joint: [120, 114, 102], trim: [196, 188, 170] },
};

export function makeCanvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')]; }
export function toTexture(c, { repeat = false, srgb = true, aniso = 8 } = {}) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; }
  t.anisotropy = aniso;
  return t;
}
export function seeded(seed) { let s = seed >>> 0 || 1; return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; }; }
const hex = (n) => '#' + n.toString(16).padStart(6, '0');
const rgb = (c) => { const v = new THREE.Color(c).getHex(); return [v >> 16, (v >> 8) & 255, v & 255]; }; // any CSS / hex colour -> sRGB bytes
const memo = (fn) => { const m = new Map(); return (k = '') => { let v = m.get(k); if (v === undefined) m.set(k, v = fn(k)); return v; }; };
const table = (r, n = 1024) => { const t = new Float32Array(n); for (let i = 0; i < n; i++) t[i] = r(); return t; };
// albedo + normal + roughness set. rough is packed R = height / AO, G = roughness, B = metalness (the layout three.js samples).
const pack = (a, h, o, S, bump, aniso = 8) => ({ map: G.tex(a, S, S, { srgb: true, aniso }), normal: G.tex(G.normalMap(h, S, S, bump), S, S, { aniso }), rough: G.tex(o, S, S, { aniso }) });
/** Drops the shared noise fields once every texture has been generated (frees ~50 MB of floats). */
export function releaseScratch() { G.freeFields(); }

// Running-bond block layout shared by bricks, ashlar and pavers.
// q.at(x, y) fills: q.d px to the block edge, q.m joint mask 0..1, q.id block hash, q.u / q.v position inside the block.
function bond(S, nx, ny, joint, shift = 0.5) {
  const cw = S / nx, ch = S / ny, q = { d: 0, m: 0, id: 0, u: 0, v: 0, at: null };
  q.at = (x, y) => {
    const row = (y / ch) | 0, fy = y - row * ch, cx = x / cw + (row & 1) * shift, col = cx | 0, fx = (cx - col) * cw;
    const d = Math.min(fx, cw - fx, fy, ch - fy);
    q.d = d; q.m = clamp01(joint * 0.5 + 0.5 - d); q.id = (row * 57 + (col % nx) * 13) & 1023; q.u = fx / cw; q.v = fy / ch;
  };
  return q;
}

// ---------- ground ----------
// Wet asphalt, 8 m tile at 128 px/m: aggregate, tar-sealed cracks, one repair patch, water films in the low spots.
const asphaltSet = memo(() => {
  const S = 1024, n = S * S, M = S - 1, r = seeded(11);
  const und = G.fbm(S, 3, 5, 101), agg = G.fbm(S, 256, 2, 102), wn = G.white(S, 103), tone = G.fbm(S, 8, 4, 104);
  const ck = new Float32Array(n), tar = new Float32Array(n), pat = new Float32Array(n);
  for (let i = 0; i < 7; i++) G.walk(ck, S, r, r() * S, r() * S, r() * 6.28, 220 + r() * 500, 1.3, 1, 0.3, 0.006);
  for (let i = 0; i < 2; i++) G.walk(tar, S, r, r() * S, r() * S, r() * 6.28, S * (0.7 + r() * 0.6), 4.5, 1, 0.06);
  { // utility-cut repair patch with a tar-sealed edge
    const x0 = (r() * S) | 0, y0 = (r() * S) | 0, w = 130 + r() * 60, hh = 80 + r() * 50;
    for (let y = -6; y < hh + 6; y++) for (let x = -6; x < w + 6; x++) {
      const i = ((y0 + y) & M) * S + ((x0 + x) & M), d = Math.min(x, w - x, y, hh - y) + (tone[i] - 0.5) * 5;
      pat[i] = clamp01(d * 0.5 + 0.5); const t = clamp01(2.2 - Math.abs(d)); if (t > tar[i]) tar[i] = t;
    }
  }
  const film = G.quantile(und, ASPHALT_FILM) * ASPHALT_RELIEF + 0.45;
  const a = new Uint8ClampedArray(n * 4), o = new Uint8ClampedArray(n * 4), h = new Float32Array(n);
  for (let i = 0, j = 0; i < n; i++, j += 4) {
    const u = und[i], g = agg[i] * 0.65 + wn[i] * 0.35, c = ck[i], t = tar[i], p = pat[i];
    let H = u * ASPHALT_RELIEF + g * (1 - 0.5 * p) * (1 - 0.8 * t) * 0.9 + t * 0.6 - c * 2.2;
    const wet = sstep(film + 0.25, film - 0.35, H); // standing film: the height is clamped so the normal goes flat
    if (H < film) H = film;
    h[i] = H;
    let k = 0.78 + 0.5 * g + (tone[i] - 0.5) * 0.3; if (wn[i] > 0.965) k += 0.45; // pale stones in the aggregate
    k *= (1 - 0.14 * p) * (1 - 0.6 * t) * (1 - 0.65 * c) * (1 - 0.3 * wet);
    a[j] = ASPHALT_TONE[0] * k; a[j + 1] = ASPHALT_TONE[1] * k; a[j + 2] = ASPHALT_TONE[2] * k; a[j + 3] = 255;
    const rough = mix(0.42 + 0.3 * g + 0.25 * sstep(0.5, 0.85, u) - 0.25 * t, 0.04, wet);
    o[j] = (u * 0.85 + g * 0.15) * 255; o[j + 1] = rough * 255; o[j + 2] = 0; o[j + 3] = 255;
  }
  return pack(a, h, o, S, ASPHALT_BUMP, 16);
});

// Pavement flags, 4 m tile: 1.33 m slabs with tooled joints, broom finish, gum, stains, damp low spots.
const sidewalkSet = memo(() => {
  const S = 512, n = S * S, r = seeded(5), SL = S / 3;
  const und = G.fbm(S, 3, 5, 201), fine = G.fbm(S, 128, 2, 202), wn = G.white(S, 203), tone = G.fbm(S, 6, 4, 204);
  const gum = new Float32Array(n), stain = new Float32Array(n), ck = new Float32Array(n), slab = table(r, 16);
  for (let i = 0; i < 46; i++) { const q = 2.2 + r() * 2.6; G.blob(gum, S, r() * S, r() * S, q, q * (0.8 + r() * 0.4), 0.6 + r() * 0.4, fine, 0.5); }
  for (let i = 0; i < 9; i++) G.blob(stain, S, r() * S, r() * S, 14 + r() * 40, 10 + r() * 30, 0.3 + r() * 0.5, tone, 1.2);
  for (let i = 0; i < 2; i++) G.walk(ck, S, r, r() * S, r() * S, r() * 6.28, 150 + r() * 250, 1.1, 1, 0.35, 0.004);
  const a = new Uint8ClampedArray(n * 4), o = new Uint8ClampedArray(n * 4), h = new Float32Array(n);
  for (let y = 0, i = 0, j = 0; y < S; y++) {
    const sy = y / SL, iy = sy | 0, fy = (sy - iy) * SL;
    for (let x = 0; x < S; x++, i++, j += 4) {
      const sx = x / SL, ix = sx | 0, fx = (sx - ix) * SL, d = Math.min(fx, SL - fx, fy, SL - fy);
      const jt = clamp01(2.8 - d), lip = sstep(9, 1.5, d), g = fine[i], u = und[i], broom = wn[(y << 9) | (x >> 4)];
      const damp = Math.max(sstep(PAVE_DAMP[0], PAVE_DAMP[1], u), jt) * GROUND_DAMP, gm = gum[i], c = ck[i];
      h[i] = u * 3 + g * 0.6 + broom * 0.5 - lip * 2.4 - jt * 2 - c * 2 + gm * 0.5;
      const k = (0.84 + 0.32 * slab[(iy % 3) * 3 + (ix % 3)]) * (0.86 + 0.28 * tone[i]) * (0.93 + 0.14 * g) * (1 - 0.66 * jt) * (1 - 0.1 * lip) * (1 - 0.6 * gm) * (1 - 0.4 * stain[i]) * (1 - 0.7 * c) * (1 - 0.26 * damp);
      a[j] = PAVE_TONE[0] * k; a[j + 1] = PAVE_TONE[1] * k; a[j + 2] = PAVE_TONE[2] * k; a[j + 3] = 255;
      o[j] = u * 255; o[j + 1] = mix(mix(0.86, 0.26, damp), 0.45, gm) * 255; o[j + 2] = 0; o[j + 3] = 255;
    }
  }
  return pack(a, h, o, S, 0.5, 16);
});

// Plaza pavers, 4 m tile: 0.5 x 0.25 m running bond in mixed warm grey / red-brown / charcoal, chamfered, sand joints.
const PAVERS = [[90, 85, 80], [94, 66, 56], [56, 55, 57]]; // plaza paver colours, sRGB bytes: warm grey, red-brown, charcoal
const plazaSet = memo(() => {
  const S = 512, n = S * S, r = seeded(31), q = bond(S, 8, 16, 3.2);
  const und = G.fbm(S, 3, 5, 301), fine = G.fbm(S, 128, 2, 302), tone = G.fbm(S, 8, 4, 303), tb = table(r), kind = table(r);
  const a = new Uint8ClampedArray(n * 4), o = new Uint8ClampedArray(n * 4), h = new Float32Array(n);
  for (let y = 0, i = 0, j = 0; y < S; y++) for (let x = 0; x < S; x++, i++, j += 4) {
    q.at(x, y);
    const t = tb[q.id], kd = kind[q.id], c = PAVERS[kd < 0.56 ? 0 : kd < 0.86 ? 1 : 2], g = fine[i], u = und[i], m = q.m;
    const damp = sstep(PAVE_DAMP[0] - 0.04, PAVE_DAMP[1] - 0.06, u) * GROUND_DAMP;
    h[i] = sstep(0, 5, q.d) * 3 + g * 0.6 + u * 2.4 + t * 0.9 - m * 2;
    const k = (0.8 + 0.4 * t) * (0.9 + 0.2 * g) * (0.88 + 0.24 * tone[i]) * (1 - 0.24 * damp) * (1 - m);
    a[j] = c[0] * k + 26 * m; a[j + 1] = c[1] * k + 25 * m; a[j + 2] = c[2] * k + 24 * m; a[j + 3] = 255;
    o[j] = u * 255; o[j + 1] = mix(mix(0.8, 0.24, damp), 0.4, m) * 255; o[j + 2] = 0; o[j + 3] = 255;
  }
  return pack(a, h, o, S, 0.5, 16);
});

// Cast concrete, 3 m tile: board-form bands, pour joints, tie holes, drips, chips and bug holes.
const concreteSet = memo((base) => {
  const S = 512, n = S * S, r = seeded(21), col = rgb(base || '#6a6c70'), BH = S / 20;
  const und = G.fbm(S, 3, 5, 401), fine = G.fbm(S, 128, 2, 402), tone = G.fbm(S, 5, 4, 403), wn = G.white(S, 404);
  const drip = new Float32Array(n), chip = new Float32Array(n), board = table(r, 32);
  for (let i = 0; i < 12; i++) G.blob(drip, S, r() * S, r() * S, 3 + r() * 7, 40 + r() * 90, 0.35 + r() * 0.5, tone, 1.4);
  for (let i = 0; i < 16; i++) { const q = 2.5 + r() * 6; G.blob(chip, S, r() * S, r() * S, q, q * (0.6 + r() * 0.6), 1, fine, 0.9); }
  const a = new Uint8ClampedArray(n * 4), o = new Uint8ClampedArray(n * 4), h = new Float32Array(n);
  for (let y = 0, i = 0, j = 0; y < S; y++) {
    const bi = (y / BH) | 0, fb = y - bi * BH, seam = clamp01(1.2 - Math.min(fb, BH - fb)), bt = board[bi], ty = (y & 127) - 64;
    for (let x = 0; x < S; x++, i++, j += 4) {
      const g = fine[i], u = und[i], cp = chip[i], grooveD = Math.min(x, S - x, y, S - y), groove = clamp01(2.5 - grooveD), tx = (x & 127) - 64;
      const hole = tx > -6 && tx < 6 && ty > -6 && ty < 6 ? clamp01(4.5 - Math.sqrt(tx * tx + ty * ty)) : 0;
      const pit = wn[i] > 0.9965 ? 1 : 0, grain = wn[(y << 9) | (x >> 5)];
      h[i] = u * 2 + g * 0.6 + bt * 0.6 + grain * 0.3 - seam * 0.5 - groove * 2.5 - hole * 3 - cp * 2 - pit * 1.5;
      const k = (0.86 + 0.28 * tone[i]) * (0.93 + 0.14 * g) * (0.95 + 0.1 * bt) * (1 - 0.3 * drip[i]) * (1 - 0.12 * seam) * (1 - 0.45 * groove) * (1 - 0.6 * hole) * (1 + 0.16 * cp) * (1 - 0.4 * pit);
      a[j] = col[0] * k; a[j + 1] = col[1] * k; a[j + 2] = col[2] * k; a[j + 3] = 255;
      o[j] = u * 255; o[j + 1] = (0.88 - 0.22 * sstep(0.5, 0.2, u) * GROUND_DAMP + 0.08 * cp) * 255; o[j + 2] = 0; o[j + 3] = 255;
    }
  }
  return pack(a, h, o, S, 0.5);
});

// Flamed granite (kerbs, stone trim): neutral speckle, tinted by the material colour.
const graniteSet = memo(() => {
  const S = 256, n = S * S, fine = G.fbm(S, 64, 2, 501), tone = G.fbm(S, 4, 4, 502), wn = G.white(S, 503);
  const a = new Uint8ClampedArray(n * 4), o = new Uint8ClampedArray(n * 4), h = new Float32Array(n);
  for (let i = 0, j = 0; i < n; i++, j += 4) {
    const g = fine[i], w = wn[i], k = (0.8 + 0.4 * g) * (0.92 + 0.16 * tone[i]) * (w < 0.07 ? 0.55 : w > 0.93 ? 1.22 : 1);
    h[i] = g * 0.9 + w * 0.5;
    a[j] = 190 * k; a[j + 1] = 188 * k; a[j + 2] = 186 * k; a[j + 3] = 255;
    o[j] = 255; o[j + 1] = (0.55 + 0.25 * g + (w > 0.93 ? -0.2 : 0)) * 255; o[j + 2] = 0; o[j + 3] = 255;
  }
  return pack(a, h, o, S, 0.5);
});

// Close-up brickwork, 2.4 m tile: 10 x 32 bricks, raked mortar joints, tone variation, a few clinkers.
const brickSet = memo(() => {
  const S = 512, n = S * S, r = seeded(61), q = bond(S, 10, 32, 3.2);
  const fine = G.fbm(S, 128, 2, 601), tone = G.fbm(S, 4, 4, 602), wn = G.white(S, 603), tb = table(r), hue = table(r);
  const a = new Uint8ClampedArray(n * 4), o = new Uint8ClampedArray(n * 4), h = new Float32Array(n);
  for (let y = 0, i = 0, j = 0; y < S; y++) for (let x = 0; x < S; x++, i++, j += 4) {
    q.at(x, y);
    const t = tb[q.id], s = hue[q.id] - 0.5, g = fine[i], m = q.m, face = (t < 0.07 ? 0.6 : 0.78 + 0.4 * t) * (0.9 + 0.2 * g) * (0.9 + 0.2 * tone[i]) * (1 - m);
    h[i] = sstep(1.4, 4, q.d) * 2.4 + g * 0.7 * (1 - m) + wn[i] * 0.8 * m + (q.u - 0.5) * (t - 0.5) * 1.2;
    const mk = (0.85 + 0.3 * wn[i]) * m;
    a[j] = 128 * (1 + s * 0.16) * face + 126 * mk; a[j + 1] = 72 * face + 122 * mk; a[j + 2] = 56 * (1 - s * 0.2) * face + 114 * mk; a[j + 3] = 255;
    o[j] = 255; o[j + 1] = (0.86 + 0.1 * m - 0.1 * g) * 255; o[j + 2] = 0; o[j + 3] = 255;
  }
  return pack(a, h, o, S, 0.5);
});

/** albedo / normal / roughness sets: { map, normal, rough } (rough: G = roughness, B = metalness, R = height). */
export const asphaltMaps = () => asphaltSet(), sidewalkMaps = () => sidewalkSet(), plazaMaps = () => plazaSet(), graniteMaps = () => graniteSet(), brickMaps = () => brickSet();
export const concreteMaps = (base = '#6a6c70') => concreteSet(base);
export function asphaltTexture() { return asphaltSet().map; }
export function sidewalkTexture() { return sidewalkSet().map; }
export function concreteTexture(base = '#6a6c70') { return concreteSet(base).map; }
export function plazaTexture() { return plazaSet().map; }

// World-scale variation sampled by the ground shaders (see materials.js): three independent tileable fbm fields in R, G, B.
export const groundNoiseTexture = memo(() => {
  const S = 256, n = S * S, f = [G.fbm(S, 4, 5, 701), G.fbm(S, 6, 4, 702), G.fbm(S, 3, 4, 703)], d = new Uint8Array(n * 4);
  for (let i = 0, j = 0; i < n; i++, j += 4) { d[j] = f[0][i] * 255; d[j + 1] = f[1][i] * 255; d[j + 2] = f[2][i] * 255; d[j + 3] = 255; }
  return G.tex(d, S, S, { aniso: 4 });
});

/** Crate boards (see plankMaps) and camouflage cloth; kept as plain colour maps for the modules that import them. */
export function crateTexture() { return plankMaps().map; }
export function camoTexture(a = '#3d4630', b = '#2c3323', d = '#4c553c') { return camoSet(`${a}|${b}|${d}`); }

// ---------- building facades ----------
// One 16 m x 16 m tile = four 4 m storeys, drawn y-up (row 0 is the bottom of the tile, v runs up the wall).
// Returns { map, emissive, normal, rough }: rough packs roughness (G) and metalness (B); emissive holds the lit windows only.
// Styles: glass, dark, panel, concrete, brick, brick_red, stone, limestone. Even seeds of glass / dark give a second layout.
let shared = null;
const fields = () => shared || (shared = { big: G.fbm(512, 4, 6, 31), mid: G.fbm(512, 16, 4, 57), grain: G.white(512, 7) });
export function facadeTextures(style, seed) {
  const S = FACADE_SIZE, n = S * S, M = S - 1, r = seeded(seed), fh = S / 4;
  const P = FACADE[style + ((seed & 1) === 0 ? '_b' : '')] || FACADE[style] || FACADE.concrete, office = !!P.office;
  const a = new Uint8ClampedArray(n * 4), e = new Uint8ClampedArray(n * 4), o = new Uint8ClampedArray(n * 4), h = new Float32Array(n);
  for (let j = 0; j < n * 4; j += 4) { a[j + 3] = 255; e[j + 3] = 255; o[j] = 255; o[j + 3] = 255; }
  const { big, mid, grain } = fields(), ox = (seed * 37) & 511, oy = (seed * 91) & 511;
  const vary = (c, amt) => { const k = 1 + (r() - 0.5) * amt; return [c[0] * k, c[1] * k, c[2] * k]; };
  const tilt = () => (r() - 0.5) * PANE_TILT;

  // Flat element: colour c, roughness, metalness, height hv in px (64 px = 1 m). g = grain amount, arc = round-headed top,
  // tx / ty tilt the surface (glass panes). Clears the emissive underneath, so frames drawn late mask the lit interiors.
  const rect = (x0, y0, x1, y1, c, rough, metal, hv, g = 0.05, arc = false, tx = 0, ty = 0) => {
    x0 = Math.max(0, Math.round(x0)); y0 = Math.max(0, Math.round(y0)); x1 = Math.min(S, Math.round(x1)); y1 = Math.min(S, Math.round(y1));
    const R = (x1 - x0) / 2, cx = x0 + R, ya = y1 - R, cy = (y0 + y1) / 2, rb = rough * 255, mb = metal * 255;
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      if (arc && y >= ya) { const dx = x + 0.5 - cx, dy = y + 0.5 - ya; if (dx * dx + dy * dy > R * R) continue; }
      const i = y * S + x, j = i * 4, k = 1 + (grain[((y & 511) << 9) | (x & 511)] - 0.5) * g;
      a[j] = c[0] * k; a[j + 1] = c[1] * k; a[j + 2] = c[2] * k; o[j + 1] = rb; o[j + 2] = mb;
      h[i] = hv + tx * (x - cx) + ty * (y - cy); e[j] = e[j + 1] = e[j + 2] = 0;
    }
  };

  // Masonry wall over the whole tile. pat(x, y) sets the five outputs below for every pixel.
  let pT = 1, pS = 0, pJ = 0, pH = 0, pR = 0; // tone, hue shift, joint mix, height, roughness offset
  const wall = (c, jc, rough, metal, pat, nb = 0.2, ng = 0.1) => {
    for (let y = 0, i = 0, j = 0; y < S; y++) for (let x = 0; x < S; x++, i++, j += 4) {
      pat(x, y);
      const k = pT * (1 + (big[((((y >> 1) + oy) & 511) << 9) | (((x >> 1) + ox) & 511)] - 0.5) * nb + (grain[((y & 511) << 9) | (x & 511)] - 0.5) * ng), q = (1 - pJ) * k, m = pJ * k;
      a[j] = c[0] * (1 + pS * 0.08) * q + jc[0] * m; a[j + 1] = c[1] * q + jc[1] * m; a[j + 2] = c[2] * (1 - pS * 0.1) * q + jc[2] * m;
      o[j + 1] = (rough + pR) * 255; o[j + 2] = metal * 255; h[i] = pH;
    }
  };

  // Rain streak below a ledge: darkens the wall in ragged vertical runs (wraps into the tile below).
  const streak = (x0, x1, yTop, len, amt) => {
    x0 = Math.round(x0); x1 = Math.round(x1); yTop = Math.round(yTop);
    for (let x = x0; x < x1; x++) {
      const l = len * (0.2 + 0.8 * mid[(((yTop + oy) & 511) << 9) | ((x * 5 + ox) & 511)]);
      for (let d = 0; d < l; d++) { const j = (((yTop - 1 - d) & M) * S + (x & M)) * 4, k = 1 - amt * (1 - d / l); a[j] *= k; a[j + 1] *= k; a[j + 2] *= k; }
    }
  };

  // Lit interior seen through a window: wall glow fading towards the floor, shadowed side walls, blinds with slats,
  // furniture silhouettes, a lamp or screen, office ceiling tubes. Written to the emissive map only.
  const room = (x0, y0, x1, y1, L, arc = false) => {
    x0 = Math.max(0, Math.round(x0)); y0 = Math.max(0, Math.round(y0)); x1 = Math.min(S, Math.round(x1)); y1 = Math.min(S, Math.round(y1));
    const w = x1 - x0, hh = y1 - y0, R = w / 2, cx = x0 + R, ya = y1 - R, yb = y1 - Math.round(hh * L.blind), side = w * L.side, [cr, cg, cb] = L.col;
    const put = (ax0, ay0, ax1, ay1, k, c = null) => { // c: bright object of that colour; otherwise a silhouette that multiplies by k
      ax0 = Math.max(x0, Math.round(ax0)); ax1 = Math.min(x1, Math.round(ax1)); ay0 = Math.max(y0, Math.round(ay0)); ay1 = Math.min(yb, y1, Math.round(ay1));
      for (let y = ay0; y < ay1; y++) for (let x = ax0; x < ax1; x++) {
        const j = (y * S + x) * 4;
        if (c) { e[j] = c[0] * k; e[j + 1] = c[1] * k; e[j + 2] = c[2] * k; } else { e[j] *= k; e[j + 1] *= k; e[j + 2] *= k; }
      }
    };
    for (let y = y0; y < y1; y++) {
      const v = (y - y0) / hh, blind = y >= yb;
      const row = L.a * (blind ? ((y - yb) % BLIND_PITCH < BLIND_PITCH / 2 ? 0.3 : 0.55) * (0.7 + 0.3 * v) : 0.4 + 0.6 * v);
      for (let x = x0; x < x1; x++) {
        if (arc && y >= ya) { const dx = x + 0.5 - cx, dy = y + 0.5 - ya; if (dx * dx + dy * dy > R * R) continue; }
        const u = x - x0, k = !blind && (u < side || u >= w - side) ? row * 0.68 : row, j = (y * S + x) * 4;
        e[j] = cr * k; e[j + 1] = cg * k; e[j + 2] = cb * k;
      }
    }
    if (L.office && L.blind < 0.2) for (let t = 0; t < 2; t++) put(x0 + w * (0.1 + t * 0.46), y0 + hh * 0.86, x0 + w * (0.44 + t * 0.46), y0 + hh * 0.86 + 3, 1, LIT.tube);
    for (let t = 0, nob = 1 + ((r() * 3) | 0); t < nob; t++) {
      const fw = w * (0.16 + r() * 0.3), fx = x0 + r() * (w - fw), ft = y0 + hh * (0.1 + r() * 0.3);
      put(fx, y0, fx + fw, ft, 0.15 + r() * 0.2);
      if (r() < 0.3) put(fx + fw * 0.25, ft, fx + fw * 0.75, ft + hh * 0.1, 0.95, L.office ? LIT.screen : LIT.lamp);
    }
    if (L.tv) { const sx = x0 + w * (0.2 + r() * 0.4); put(sx, y0 + hh * 0.25, sx + w * 0.3, y0 + hh * 0.42, 0.9, LIT.screen); }
    else if (!office && r() < 0.15) { const px = x0 + w * (0.25 + r() * 0.5), ph = hh * (0.34 + r() * 0.1); put(px - 13, y0, px + 13, y0 + ph - 13, 0.12); put(px - 6, y0 + ph - 13, px + 6, y0 + ph, 0.12); }
  };
  const light = () => {
    const t = r(), dim = r() < 0.2, b = r(), tv = !office && t > 0.9;
    const col = office ? (t < 0.55 ? LIT.cool : t < 0.85 ? LIT.white : LIT.warm) : tv ? LIT.tv : t < 0.55 ? LIT.warm : t < 0.78 ? LIT.amber : LIT.white;
    return { col, office, tv, a: tv ? 0.22 : dim ? 0.1 + r() * 0.12 : 0.5 + r() * 0.5, blind: b < 0.3 ? 0 : b > 0.85 ? 0.9 + r() * 0.1 : r() * 0.6, side: 0.07 + r() * 0.1 };
  };
  // Which windows of one storey are lit. Offices light up in runs (one open-plan floor section), flats one by one.
  const lights = (cols) => {
    const out = []; let run = 0, L = null;
    for (let x = 0; x < cols; x++) {
      if (run > 0) { run--; out.push({ ...L, blind: r() < 0.5 ? L.blind : r() * 0.5 }); }
      else if (r() < P.lit) { L = light(); run = office ? (r() * 3.6) | 0 : 0; out.push(L); }
      else out.push(null);
    }
    return out;
  };
  // One window: frame, recessed glass, optional lit interior, glazing bars (fractions across) and rails (fractions up).
  const win = (x0, y0, x1, y1, L, { fw = 4, depth = 4, bars = [], rails = [], arc = false, fr = 0.5, fm = 0.3 } = {}) => {
    rect(x0, y0, x1, y1, P.frame, fr, fm, 1.5 - depth, 0.05, arc);
    const gx0 = x0 + fw, gy0 = y0 + fw, gx1 = x1 - fw, gy1 = y1 - fw;
    rect(gx0, gy0, gx1, gy1, vary(P.glass, 0.25), GLASS_ROUGH, GLASS_METAL, -depth, 0.02, arc, tilt(), tilt());
    if (L) room(gx0, gy0, gx1, gy1, L, arc);
    for (const b of bars) { const bx = mix(gx0, gx1, b); rect(bx - fw / 2, gy0, bx + fw / 2, gy1, P.frame, fr, fm, 1.5 - depth, 0.05); }
    for (const b of rails) { const by = mix(gy0, gy1, b); rect(gx0, by - fw / 2, gx1, by + fw / 2, P.frame, fr, fm, 1.5 - depth, 0.05); }
  };

  if (style === 'glass' || style === 'dark') {
    // Curtain wall: spandrel band at the foot of every storey, vision glass above, mullion grid on top.
    const cols = P.cols, cw = S / cols, mw = P.mull, sp = fh * P.sp;
    rect(0, 0, S, S, P.frame, 0.42, 0.7, 0, 0.05);
    for (let f = 0; f < 4; f++) {
      const y0 = f * fh, plan = lights(cols);
      for (let x = 0; x < cols; x++) {
        const x0 = x * cw + mw / 2, x1 = (x + 1) * cw - mw / 2;
        rect(x0, y0 + mw / 2, x1, y0 + sp, vary(P.spandrel, 0.12), P.spR, P.spM, -1.5, P.spG, false, tilt() * 0.5, tilt() * 0.5);
        rect(x0, y0 + sp + mw, x1, y0 + fh - mw / 2, vary(P.glass, 0.2), GLASS_ROUGH, GLASS_METAL, -2, 0.02, false, tilt(), tilt());
        if (plan[x]) room(x0, y0 + sp + mw, x1, y0 + fh - mw / 2, plan[x]);
      }
    }
    for (let f = 0; f <= 4; f++) { rect(0, f * fh - mw / 2, S, f * fh + mw / 2, P.frame, 0.42, 0.7, 0.8, 0.05); rect(0, f * fh + sp, S, f * fh + sp + mw, P.frame, 0.42, 0.7, 0.8, 0.05); }
    for (let x = 0; x <= cols; x++) rect(x * cw - mw / 2, 0, x * cw + mw / 2, S, P.frame, 0.4, 0.75, P.fin, 0.05);
  } else if (style === 'panel') {
    // Metal cassette panels (2 m x 1 m, slightly pillowed) with a ribbon window in every storey.
    const cw = S / 8, ph = fh / 4, tb = table(r);
    wall(P.wall, P.joint, 0.42, 0.85, (x, y) => {
      const cx = x / cw, ix = cx | 0, u = cx - ix, cy = y / ph, iy = cy | 0, v = cy - iy, id = (iy * 8 + ix) & 1023;
      pJ = clamp01(1.6 - Math.min(u * cw, (1 - u) * cw, v * ph, (1 - v) * ph)); pT = 0.94 + tb[id] * 0.12; pS = 0; pR = (tb[(id + 7) & 1023] - 0.5) * 0.14;
      pH = 16 * u * (1 - u) * v * (1 - v) * (0.4 + tb[(id + 3) & 1023]) - pJ * 3;
    }, 0.08, 0.04);
    for (let f = 0; f < 4; f++) {
      const y0 = f * fh + ph, y1 = f * fh + ph * 3, plan = lights(8);
      streak(0, S, y0, 26, 0.16);
      rect(0, y0, S, y1, P.frame, 0.45, 0.6, -2, 0.05);
      for (let x = 0; x < 8; x++) {
        rect(x * cw + 3, y0 + 4, (x + 1) * cw - 3, y1 - 4, vary(P.glass, 0.2), GLASS_ROUGH, GLASS_METAL, -3.5, 0.02, false, tilt(), tilt());
        if (plan[x]) room(x * cw + 3, y0 + 4, (x + 1) * cw - 3, y1 - 4, plan[x]);
      }
    }
  } else if (style === 'brick' || style === 'brick_red') {
    const q = bond(S, 52, 160, 1.5), tb = table(r), hue = table(r), red = style === 'brick_red', cols = red ? 5 : 6, cw = S / cols, W = [];
    wall(P.wall, P.joint, 0.9, 0, (x, y) => { q.at(x, y); const t = tb[q.id]; pJ = q.m; pT = t < 0.06 ? 0.62 : 0.8 + t * 0.36; pS = hue[q.id] * 2 - 1; pH = (1 - q.m) * 1.4; pR = q.m * 0.05; });
    if (!red) rect(0, 0, S, 14, P.trim, 0.8, 0, 3, 0.14); // stone belt course every fourth storey
    for (let f = 0; f < 4; f++) { const plan = lights(cols); for (let x = 0; x < cols; x++) W.push([(x + 0.5) * cw, f * fh, plan[x]]); }
    for (const [cx, y] of W) streak(cx - (red ? 75 : 52), cx + (red ? 75 : 52), y + (red ? 44 : 48), 60 + r() * 60, 0.3);
    for (const [cx, y, L] of W) {
      if (red) { // paired sashes under one steel lintel
        const y0 = y + 52, y1 = y0 + 140;
        rect(cx - 75, y1, cx + 75, y1 + 14, [58, 56, 54], 0.5, 0.6, 1.5, 0.08);
        rect(cx - 75, y0 - 8, cx + 75, y0, P.trim, 0.8, 0, 4, 0.14);
        win(cx - 67, y0, cx - 9, y1, L, { fw: 4, rails: [0.5] }); win(cx + 9, y0, cx + 67, y1, L && { ...L, blind: r() * 0.7 }, { fw: 4, rails: [0.5] });
      } else { // single sash window, stone lintel and sill
        const y0 = y + 58, y1 = y0 + 134;
        rect(cx - 50, y1, cx + 50, y1 + 18, P.trim, 0.8, 0, 2.5, 0.14);
        rect(cx - 52, y0 - 10, cx + 52, y0, P.trim, 0.75, 0, 4, 0.14);
        win(cx - 40, y0, cx + 40, y1, L, { fw: 5, rails: [0.5], fr: 0.6, fm: 0 });
      }
    }
  } else if (style === 'stone' || style === 'limestone') {
    const lime = style === 'limestone', q = lime ? bond(S, 8, 16, 1.2) : bond(S, 16, 40, 1.6), tb = table(r), hue = table(r), cols = lime ? 6 : 5, cw = S / cols, W = [];
    wall(P.wall, P.joint, lime ? 0.7 : 0.82, 0, (x, y) => { q.at(x, y); pJ = q.m * 0.8; pT = (lime ? 0.93 : 0.86) + tb[q.id] * (lime ? 0.12 : 0.26); pS = hue[q.id] - 0.5; pH = Math.min(q.d, lime ? 1.5 : 3); pR = 0; }, lime ? 0.14 : 0.22, lime ? 0.06 : 0.12);
    for (let f = 0; f < 4; f++) { const plan = lights(cols); for (let x = 0; x < cols; x++) W.push([(x + 0.5) * cw, f * fh, plan[x]]); }
    for (let f = 0; f < 4; f++) streak(0, S, f * fh, 34, 0.2);
    for (const [cx, y] of W) streak(cx - 62, cx + 62, y + (lime ? 41 : 33), 50 + r() * 60, 0.26);
    for (let f = 0; f < 4; f++) { rect(0, f * fh, S, f * fh + 3, vary(P.joint, 0.1), 0.85, 0, 0.5, 0.1); rect(0, f * fh + 3, S, f * fh + 13, P.trim, 0.75, 0, 4, 0.12); } // string course with its shadow line
    for (const [cx, y, L] of W) {
      if (lime) { // tall rectangular window in a moulded surround
        const y0 = y + 51, y1 = y0 + 147;
        rect(cx - 51, y0 - 4, cx + 51, y1 + 10, P.trim, 0.7, 0, 2.5, 0.1);
        rect(cx - 56, y0 - 12, cx + 56, y0 - 2, P.trim, 0.7, 0, 4.5, 0.1);
        win(cx - 41, y0, cx + 41, y1, L, { fw: 4, depth: 5, bars: [0.5], rails: [0.62], fm: 0.5 });
      } else { // round-headed window with keystone
        const y0 = y + 45, y1 = y0 + 172;
        rect(cx - 59, y0 - 4, cx + 59, y1 + 11, P.trim, 0.78, 0, 2.5, 0.12, true);
        rect(cx - 62, y0 - 12, cx + 62, y0 - 2, P.trim, 0.78, 0, 4.5, 0.12);
        win(cx - 48, y0, cx + 48, y1, L, { fw: 5, depth: 5, bars: [0.5], rails: [0.7], arc: true, fm: 0.6 });
        rect(cx - 7, y1 - 2, cx + 7, y1 + 20, vary(P.trim, 0.1), 0.78, 0, 5, 0.12);
      }
    }
  } else {
    // Precast concrete: pour joints at every storey and every second bay, tie holes, deep punched windows, sill stains.
    const cw = S / 8, tb = table(r, 64), W = [];
    wall(P.wall, P.joint, 0.86, 0, (x, y) => {
      const jx = Math.abs(((x + 128) & 255) - 128), jy = Math.abs(((y + 128) & 255) - 128), tx = (x & 63) - 32, ty = (y & 63) - 32;
      const hole = tx > -4 && tx < 4 && ty > -4 && ty < 4 ? clamp01(3 - Math.sqrt(tx * tx + ty * ty)) : 0;
      pJ = Math.max(clamp01(2 - Math.min(jx, jy)), hole * 0.8); pT = 0.95 + tb[(y >> 4) & 63] * 0.1; pS = 0; pR = 0; pH = -pJ * 2.5;
    }, 0.3, 0.12);
    for (let f = 0; f < 4; f++) { const plan = lights(8); for (let x = 0; x < 8; x++) W.push([(x + 0.5) * cw, f * fh, plan[x]]); }
    for (const [cx, y] of W) streak(cx - 47, cx + 47, y + 62, 70 + r() * 70, 0.34);
    for (const [cx, y, L] of W) { rect(cx - 47, y + 62, cx + 47, y + 175, vary(P.wall, 0.06), 0.86, 0, -3, 0.1); win(cx - 44, y + 65, cx + 44, y + 172, L, { fw: 4, depth: 7, bars: [0.34], fm: 0.7 }); }
  }

  const full = !office, nS = full ? S : S / 2; // masonry keeps a full-size normal map for its joints; flat glassy styles halve it
  const nrm = full ? G.normalMap(h, S, S, FACADE_BUMP * 0.5) : G.normalMap(G.halfF(h, S, S), nS, nS, FACADE_BUMP * 0.25);
  return { map: G.tex(a, S, S, { srgb: true }), emissive: G.tex(G.half(e, S, S), S / 2, S / 2, { srgb: true }), normal: G.tex(nrm, nS, nS), rough: G.tex(G.half(o, S, S), S / 2, S / 2) };
}

// Shop window: a lit interior seen through the glass. 8 m x 3.4 m tile = four 2 m bays, each a small one-point-perspective
// room (ceiling, floor, side walls, back wall) dressed as shelving, fashion or counter, with pendant lamps, posters with
// fictional names, a vignette towards the frame and faint reflections on the glass. tint = colour of the shop's light.
const SHOP_WORDS = ['NOVA', 'LUMEN', 'VELLA', 'NEW IN', 'SALE', 'OPEN LATE', 'MODA 26', 'HALO', 'KITE & CO', 'ARLO', '-40%', 'TODAY'];
export function storefrontTexture(seed, tint = '#ffd9a0') {
  const W = 1024, H = 512, BW = W / 4, CY = 76, FY = 404, [c, g] = makeCanvas(W, H), r = seeded(seed * 131 + 7), tb = rgb(tint);
  const col = (k, w = 0, al = 1) => `rgba(${tb.map((v) => Math.round(Math.min(255, mix(v * k * SHOP_LEVEL, 255, w)))).join(',')},${al})`;
  const poly = (p, fill) => { g.fillStyle = fill; g.beginPath(); g.moveTo(p[0], p[1]); for (let i = 2; i < p.length; i += 2) g.lineTo(p[i], p[i + 1]); g.closePath(); g.fill(); };
  const grad = (x0, y0, x1, y1, a, b) => { const q = g.createLinearGradient(x0, y0, x1, y1); q.addColorStop(0, a); q.addColorStop(1, b); return q; };
  const glow = (x, y, rad, al) => { const q = g.createRadialGradient(x, y, 0, x, y, rad); q.addColorStop(0, col(1, 0.6, al)); q.addColorStop(0.35, col(1, 0.2, al * 0.35)); q.addColorStop(1, col(1, 0, 0)); g.fillStyle = q; g.fillRect(x - rad, y - rad, rad * 2, rad * 2); };
  const goods = (l0 = 30, l1 = 40) => `hsl(${(r() * 360) | 0},${(22 + r() * 48) | 0}%,${(l0 + r() * l1) | 0}%)`;
  const word = () => SHOP_WORDS[(r() * SHOP_WORDS.length) | 0];
  const text = (t, x, y, size, fill, maxW) => { g.font = `700 ${size}px "Bahnschrift", "Arial Narrow", Arial, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = fill; g.fillText(t, x, y, maxW); };
  // Rows of goods on wall shelves between xa and xb: boxes with labels, bottles, folded stacks; LED strip under every board.
  const shelves = (n, xa, xb, y0, y1) => {
    const step = (y1 - y0) / n;
    for (let i = 0; i < n; i++) {
      const y = y0 + (i + 1) * step - 4;
      g.fillStyle = grad(0, y - step + 6, 0, y - step + 24, 'rgba(0,0,0,0.32)', 'rgba(0,0,0,0)'); g.fillRect(xa, y - step + 6, xb - xa, 18);
      for (let x = xa + 3; x < xb - 10;) {
        const t = r(), w = t < 0.3 ? 5 + r() * 4 : t < 0.8 ? 9 + r() * 11 : 18 + r() * 12, hh = step * (t < 0.3 ? 0.45 + r() * 0.3 : t < 0.8 ? 0.28 + r() * 0.42 : 0.14 + r() * 0.16);
        if (r() < 0.1) { x += w + 5; continue; }
        g.fillStyle = goods(); g.fillRect(x, y - hh, w, hh);
        if (t < 0.3) g.fillRect(x + w * 0.3, y - hh - 5, w * 0.4, 5);
        else if (t < 0.8) { if (r() < 0.55) { g.fillStyle = 'rgba(255,255,255,0.38)'; g.fillRect(x + 2, y - hh * 0.72, w - 4, hh * 0.26); } }
        else { g.fillStyle = 'rgba(0,0,0,0.28)'; g.fillRect(x, y - hh * 0.66, w, 1); g.fillRect(x, y - hh * 0.33, w, 1); }
        g.fillStyle = 'rgba(0,0,0,0.22)'; g.fillRect(x + w - 1.5, y - hh, 1.5, hh);
        x += w + 1 + r() * 3;
      }
      g.fillStyle = col(0.16); g.fillRect(xa, y, xb - xa, 4);
      g.fillStyle = col(1, 0.8, 0.55); g.fillRect(xa, y + 4, xb - xa, 1.5);
    }
  };
  // Back-lit dressed mannequin standing on the shop floor (s px = 1 m).
  const mannequin = (mx, fy, s) => {
    const body = goods(10, 14), skin = col(0.2, 0.1);
    g.fillStyle = 'rgba(0,0,0,0.4)'; g.beginPath(); g.ellipse(mx, fy, s * 0.3, s * 0.05, 0, 0, 7); g.fill();
    g.fillStyle = skin; g.beginPath(); g.ellipse(mx, fy - s * 1.68, s * 0.095, s * 0.12, 0, 0, 7); g.fill(); g.fillRect(mx - s * 0.035, fy - s * 1.58, s * 0.07, s * 0.1);
    g.fillRect(mx - s * 0.13, fy - s * 0.55, s * 0.1, s * 0.55); g.fillRect(mx + s * 0.03, fy - s * 0.55, s * 0.1, s * 0.55);
    poly([mx - s * 0.23, fy - s * 1.49, mx + s * 0.23, fy - s * 1.49, mx + s * 0.27, fy - s * 0.95, mx + s * 0.17, fy - s * 0.95, mx + s * 0.21, fy - s * 0.48, mx - s * 0.21, fy - s * 0.48, mx - s * 0.17, fy - s * 0.95, mx - s * 0.27, fy - s * 0.95], body);
    g.fillStyle = col(1, 0.3, 0.22); g.fillRect(mx - s * 0.23, fy - s * 1.49, s * 0.46, 2); g.fillRect(mx - s * 0.095, fy - s * 1.8, s * 0.19, 2); // rim light from the ceiling
  };
  g.fillStyle = '#0a0b0d'; g.fillRect(0, 0, W, H);
  for (let b = 0; b < 4; b++) {
    const x0 = b * BW, x1 = x0 + BW, bx0 = x0 + 40, bx1 = x1 - 40, bw = bx1 - bx0, kind = (b + seed) & 3, lvl = 0.82 + r() * 0.26;
    g.save(); g.beginPath(); g.rect(x0, 0, BW, H); g.clip();
    // room shell
    poly([x0, 0, x1, 0, bx1, CY, bx0, CY], grad(0, 0, 0, CY, col(0.14), col(0.4 * lvl)));
    poly([x0, H, x1, H, bx1, FY, bx0, FY], grad(0, FY, 0, H, col(0.46 * lvl, 0.08), col(0.12)));
    poly([x0, 0, bx0, CY, bx0, FY, x0, H], grad(x0, 0, bx0, 0, col(0.16), col(0.56 * lvl)));
    poly([x1, 0, bx1, CY, bx1, FY, x1, H], grad(x1, 0, bx1, 0, col(0.16), col(0.56 * lvl)));
    g.fillStyle = grad(0, CY, 0, FY, col(0.98 * lvl, 0.14), col(0.46 * lvl)); g.fillRect(bx0, CY, bw, FY - CY);
    poly([x0 + 74, 20, x1 - 74, 20, x1 - 82, 40, x0 + 82, 40], col(1, 0.78));                                  // recessed ceiling light
    for (const t of [0.3, 0.52, 0.74]) for (const s of [0, 1]) {                                               // side-wall shelves in perspective
      const xa = s ? x1 : x0, xb = s ? bx1 : bx0; g.strokeStyle = col(0.12); g.lineWidth = 3;
      g.beginPath(); g.moveTo(xa, H * t); g.lineTo(xb, mix(CY, FY, t)); g.stroke();
      for (let k = 0; k < 4; k++) { const u = 0.12 + k * 0.22 + r() * 0.06, px = mix(xa, xb, u), py = mix(H * t, mix(CY, FY, t), u), hh = (26 + r() * 22) * (1 - u * 0.4); g.fillStyle = goods(18, 30); g.fillRect(px - 4, py - hh, 8, hh - 1); }
    }
    // back wall dressing
    if (kind === 0 || kind === 3) {
      shelves(kind ? 5 : 4, bx0 + 4, bx1 - 4, CY + 40, FY - 8);
      g.fillStyle = col(0.2, 0.05); g.fillRect(bx0 + 30, CY + 8, bw - 60, 26); text(word(), x0 + BW / 2, CY + 22, 20, col(1, 0.85), bw - 70);
    } else if (kind === 1) {
      const pw = bw * 0.44, px = bx0 + 10, ph = 150; g.fillStyle = goods(28, 22); g.fillRect(px, CY + 26, pw, ph);  // poster
      g.fillStyle = 'rgba(255,255,255,0.16)'; g.beginPath(); g.arc(px + pw / 2, CY + 26 + ph * 0.42, pw * 0.3, 0, 7); g.fill();
      text(word(), px + pw / 2, CY + 26 + ph - 22, 19, 'rgba(255,255,255,0.92)', pw - 10);
      const ry = CY + 120, rx0 = bx0 + bw * 0.54, rx1 = bx1 - 8; g.fillStyle = col(0.14); g.fillRect(rx0, ry, rx1 - rx0, 3);   // clothes rail
      for (let x = rx0 + 4; x < rx1 - 12;) { const w = 9 + r() * 7, hh = 70 + r() * 80; g.fillStyle = goods(22, 38); poly([x + w * 0.3, ry + 3, x + w * 0.7, ry + 3, x + w, ry + 16, x + w, ry + hh, x, ry + hh, x, ry + 16], g.fillStyle); x += w + 1.5; }
      shelves(1, bx0 + bw * 0.54, bx1 - 6, FY - 96, FY - 40);
    } else {
      for (let k = 0; k < 3; k++) {                                                                            // menu / price boards
        const px = bx0 + 8 + k * (bw - 16) / 3, pw = (bw - 16) / 3 - 6; g.fillStyle = k === 1 ? goods(26, 20) : col(0.14, 0.02); g.fillRect(px, CY + 22, pw, 84);
        text(k === 1 ? word() : word().slice(0, 5), px + pw / 2, CY + 38, 13, col(1, 0.8), pw - 6);
        g.fillStyle = col(1, 0.5, 0.6); for (let l = 0; l < 5; l++) g.fillRect(px + 6, CY + 54 + l * 9, (pw - 12) * (0.5 + r() * 0.5), 2.5);
      }
      shelves(2, bx0 + 6, bx1 - 6, CY + 124, CY + 236);
    }
    g.fillStyle = col(0.18); g.fillRect(bx0, FY - 7, bw, 7);                                                   // skirting
    g.fillStyle = grad(0, FY, 0, FY + 60, col(0.9 * lvl, 0.2, 0.3), col(0.9, 0.2, 0)); g.fillRect(bx0 + 20, FY, bw - 40, 60);   // wall light on the polished floor
    // things standing on the floor in front
    if (kind === 1) { mannequin(x0 + BW * (0.3 + r() * 0.08), FY + 50, 150); mannequin(x0 + BW * (0.66 + r() * 0.08), FY + 62, 156); }
    else if (kind === 2) {
      const cx0 = x0 + 34, cx1 = x1 - 34, cy = FY - 96; poly([cx0, cy, cx1, cy, cx1 + 10, cy + 12, cx0 - 10, cy + 12], col(0.9, 0.35));   // counter top catching the light
      g.fillStyle = grad(0, cy + 12, 0, H, col(0.3), col(0.1)); g.fillRect(cx0 - 10, cy + 12, cx1 - cx0 + 20, H);
      g.fillStyle = col(0.14); g.fillRect(cx0 + 22, cy - 34, 34, 34); g.fillStyle = 'rgba(190,225,255,0.85)'; g.fillRect(cx0 + 26, cy - 30, 26, 16);   // till with a lit screen
      for (let k = 0; k < 3; k++) { g.fillStyle = goods(24, 30); g.fillRect(cx1 - 30 - k * 22, cy - 18 - r() * 14, 14, 40); }
    } else {
      const tx0 = x0 + 58 + r() * 20, tw = 96 + r() * 30, ty = FY + 6; poly([tx0, ty, tx0 + tw, ty, tx0 + tw + 8, ty + 12, tx0 - 8, ty + 12], col(0.8, 0.3));   // display table
      g.fillStyle = grad(0, ty + 12, 0, H, col(0.26), col(0.1)); g.fillRect(tx0 - 8, ty + 12, tw + 16, H);
      for (let x = tx0 + 4; x < tx0 + tw - 14;) { const w = 10 + r() * 12, hh = 10 + r() * 30; g.fillStyle = goods(); g.fillRect(x, ty - hh, w, hh); x += w + 2 + r() * 5; }
      if (kind === 3) mannequin(x1 - 52, FY + 58, 150);
    }
    // pendant lamps
    g.globalCompositeOperation = 'lighter'; glow(x0 + BW / 2, 30, 150, 0.3);
    const lamps = [0.3, 0.7].map((u) => [x0 + BW * (u + (r() - 0.5) * 0.08), 104 + r() * 36]);
    for (const [lx, ly] of lamps) { glow(lx, ly + 8, 58, 0.85); glow(lx, ly + 90, 110, 0.16); }
    g.globalCompositeOperation = 'source-over';
    for (const [lx, ly] of lamps) { g.fillStyle = '#0b0c0e'; g.fillRect(lx - 0.75, 0, 1.5, ly); poly([lx - 5, ly - 8, lx + 5, ly - 8, lx + 12, ly + 2, lx - 12, ly + 2], col(0.1)); g.fillStyle = col(1, 0.9); g.fillRect(lx - 9, ly + 2, 18, 2.5); }
    // darker towards the frame, glass reflections
    const vg = g.createRadialGradient(x0 + BW / 2, H * 0.44, 90, x0 + BW / 2, H * 0.44, 300); vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,0.62)'); g.fillStyle = vg; g.fillRect(x0, 0, BW, H);
    g.globalAlpha = 0.05; poly([x0 + 30, 0, x0 + 86, 0, x0 - 40, H, x0 - 96, H], '#dfe8ff'); poly([x0 + 150, 0, x0 + 172, 0, x0 + 46, H, x0 + 24, H], '#dfe8ff'); g.globalAlpha = 1;
    g.restore();
    g.fillStyle = '#0b0c0e'; g.fillRect(x0 - 4, 0, 8, H); g.fillStyle = 'rgba(255,255,255,0.07)'; g.fillRect(x0 + 3, 0, 1, H);   // mullion
  }
  g.fillStyle = '#0b0c0e'; g.fillRect(W - 4, 0, 4, H); g.fillRect(0, 0, W, 7); g.fillRect(0, H - 16, W, 16);
  g.fillStyle = 'rgba(255,255,255,0.06)'; g.fillRect(0, H - 16, W, 1.5);
  return toTexture(c, { repeat: true });
}

// ---------- signage ----------
function fitText(g, text, maxW, size, font) {
  let s = size; do { g.font = font.replace('$', s); if (g.measureText(text).width <= maxW) break; s -= 2; } while (s > 8);
  return s;
}

function drawGraphic(g, kind, x, y, s, col, col2, r) {
  g.save(); g.translate(x, y);
  g.fillStyle = col; g.strokeStyle = col; g.lineWidth = Math.max(2, s * 0.06);
  switch (kind) {
    case 'burst': for (let i = 0; i < 18; i++) { g.rotate(Math.PI / 9); g.beginPath(); g.moveTo(0, 0); g.lineTo(-s * 0.09, -s); g.lineTo(s * 0.09, -s); g.fill(); } g.fillStyle = col2; g.beginPath(); g.arc(0, 0, s * 0.42, 0, 7); g.fill(); break;
    case 'rings': for (let i = 4; i > 0; i--) { g.globalAlpha = 0.25 + 0.18 * (5 - i); g.beginPath(); g.arc(0, 0, s * i / 4, 0, 7); g.stroke(); } break;
    case 'bottle': g.beginPath(); g.roundRect(-s * 0.22, -s * 0.3, s * 0.44, s * 1.2, s * 0.12); g.fill(); g.fillRect(-s * 0.1, -s * 0.75, s * 0.2, s * 0.5); g.fillStyle = col2; g.fillRect(-s * 0.22, s * 0.05, s * 0.44, s * 0.36); break;
    case 'phone': g.beginPath(); g.roundRect(-s * 0.32, -s * 0.7, s * 0.64, s * 1.4, s * 0.09); g.fill(); g.fillStyle = col2; g.fillRect(-s * 0.26, -s * 0.58, s * 0.52, s * 1.1); break;
    case 'plane': g.rotate(-0.5); g.beginPath(); g.moveTo(s, 0); g.lineTo(-s * 0.7, -s * 0.16); g.lineTo(-s * 0.95, -s * 0.55); g.lineTo(-s * 0.75, -s * 0.55); g.lineTo(-s * 0.3, -s * 0.1); g.lineTo(-s * 0.3, s * 0.1); g.lineTo(-s * 0.2, s * 0.75); g.lineTo(s * 0.05, s * 0.75); g.lineTo(s * 0.25, s * 0.12); g.closePath(); g.fill(); break;
    case 'watch': g.beginPath(); g.arc(0, 0, s * 0.62, 0, 7); g.stroke(); g.fillRect(-s * 0.2, -s, s * 0.4, s * 0.35); g.fillRect(-s * 0.2, s * 0.65, s * 0.4, s * 0.35); g.beginPath(); g.moveTo(0, 0); g.lineTo(0, -s * 0.42); g.moveTo(0, 0); g.lineTo(s * 0.3, s * 0.12); g.stroke(); break;
    case 'bolt': g.beginPath(); g.moveTo(s * 0.2, -s); g.lineTo(-s * 0.5, s * 0.12); g.lineTo(-s * 0.05, s * 0.12); g.lineTo(-s * 0.25, s); g.lineTo(s * 0.5, -s * 0.2); g.lineTo(s * 0.05, -s * 0.2); g.closePath(); g.fill(); break;
    case 'slice': g.beginPath(); g.moveTo(0, s); g.lineTo(-s * 0.7, -s * 0.7); g.quadraticCurveTo(0, -s * 1.05, s * 0.7, -s * 0.7); g.closePath(); g.fill(); g.fillStyle = col2; for (const [px, py] of [[-0.2, -0.4], [0.25, -0.3], [0, 0.1], [-0.05, -0.65]]) { g.beginPath(); g.arc(px * s, py * s, s * 0.13, 0, 7); g.fill(); } break;
    case 'drop': g.beginPath(); g.moveTo(0, -s); g.bezierCurveTo(s * 0.9, s * 0.1, s * 0.6, s, 0, s); g.bezierCurveTo(-s * 0.6, s, -s * 0.9, s * 0.1, 0, -s); g.fill(); break;
    case 'star': g.beginPath(); for (let i = 0; i < 10; i++) { const a = i * Math.PI / 5 - Math.PI / 2, rr = i % 2 ? s * 0.42 : s; g.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); } g.closePath(); g.fill(); break;
    case 'skyline': for (let i = -4; i < 4; i++) { const h = s * (0.5 + r() * 1.1); g.fillRect(i * s * 0.28, s - h, s * 0.24, h); } break;
    case 'note': g.beginPath(); g.ellipse(-s * 0.3, s * 0.6, s * 0.3, s * 0.22, -0.3, 0, 7); g.fill(); g.fillRect(-s * 0.06, -s * 0.8, s * 0.1, s * 1.4); g.beginPath(); g.moveTo(-s * 0.06, -s * 0.8); g.quadraticCurveTo(s * 0.6, -s * 0.6, s * 0.5, 0); g.quadraticCurveTo(s * 0.4, -s * 0.4, -s * 0.06, -s * 0.5); g.fill(); break;
    case 'mask': g.beginPath(); g.ellipse(0, 0, s * 0.7, s * 0.9, 0, 0, 7); g.fill(); g.fillStyle = col2; g.beginPath(); g.ellipse(-s * 0.28, -s * 0.2, s * 0.17, s * 0.1, 0.3, 0, 7); g.ellipse(s * 0.28, -s * 0.2, s * 0.17, s * 0.1, -0.3, 0, 7); g.fill(); g.beginPath(); g.arc(0, s * 0.25, s * 0.35, 0.15, Math.PI - 0.15); g.lineWidth = s * 0.08; g.strokeStyle = col2; g.stroke(); break;
    case 'cup': g.beginPath(); g.moveTo(-s * 0.5, -s * 0.5); g.lineTo(s * 0.5, -s * 0.5); g.lineTo(s * 0.36, s * 0.8); g.lineTo(-s * 0.36, s * 0.8); g.closePath(); g.fill(); g.beginPath(); g.arc(s * 0.55, 0, s * 0.3, -1.3, 1.3); g.stroke(); g.globalAlpha = 0.6; for (let i = -1; i <= 1; i++) { g.beginPath(); g.moveTo(i * s * 0.25, -s * 0.65); g.quadraticCurveTo(i * s * 0.25 + s * 0.15, -s * 0.9, i * s * 0.25, -s * 1.15); g.stroke(); } break;
    default: break;
  }
  g.restore();
}

// Fictional advertisement. spec: {brand, tag, bg:[c1,c2], fg, accent, graphic, font}
export function billboardTexture(spec, aspect) {
  const W = aspect >= 1 ? 512 : Math.max(128, Math.round(512 * aspect)), H = aspect >= 1 ? Math.max(128, Math.round(512 / aspect)) : 512;
  const [c, g] = makeCanvas(W, H); const r = seeded(spec.brand.length * 97 + spec.brand.charCodeAt(0) * 13);
  const grad = g.createLinearGradient(0, 0, W * (spec.diag ? 1 : 0), H); grad.addColorStop(0, spec.bg[0]); grad.addColorStop(1, spec.bg[1]);
  g.fillStyle = grad; g.fillRect(0, 0, W, H);
  // texture bands
  g.globalAlpha = 0.08; g.fillStyle = '#fff'; for (let i = 0; i < 6; i++) g.fillRect(0, r() * H, W, 2 + r() * (H / 12)); g.globalAlpha = 1;
  const tall = H > W * 1.25, wide = W > H * 1.7;
  const fontHead = (spec.font || 'impact') === 'serif' ? 'italic 700 $px Georgia, "Times New Roman", serif' : spec.font === 'mono' ? '700 $px "Consolas", "Courier New", monospace' : '$px Impact, "Arial Black", "Bahnschrift", sans-serif';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  if (tall) {
    drawGraphic(g, spec.graphic, W / 2, H * 0.3, W * 0.3, spec.accent, spec.bg[1], r);
    const s = fitText(g, spec.brand, W * 0.88, W * 0.3, fontHead); g.fillStyle = spec.fg;
    g.shadowColor = spec.accent; g.shadowBlur = 14; g.fillText(spec.brand, W / 2, H * 0.62); g.shadowBlur = 0;
    g.fillStyle = spec.accent; fitText(g, spec.tag, W * 0.84, s * 0.34, '600 $px "Bahnschrift", "Segoe UI", Arial, sans-serif'); g.fillText(spec.tag, W / 2, H * 0.62 + s * 0.8);
  } else if (wide) {
    drawGraphic(g, spec.graphic, H * 0.55, H / 2, H * 0.32, spec.accent, spec.bg[1], r);
    const s = fitText(g, spec.brand, W - H * 1.3, H * 0.5, fontHead); g.fillStyle = spec.fg;
    g.shadowColor = spec.accent; g.shadowBlur = 14; g.fillText(spec.brand, H * 0.55 + (W - H * 0.55) / 2, H * 0.42); g.shadowBlur = 0;
    g.fillStyle = spec.accent; fitText(g, spec.tag, W - H * 1.4, s * 0.36, '600 $px "Bahnschrift", "Segoe UI", Arial, sans-serif'); g.fillText(spec.tag, H * 0.55 + (W - H * 0.55) / 2, H * 0.78);
  } else {
    drawGraphic(g, spec.graphic, W / 2, H * 0.34, Math.min(W, H) * 0.24, spec.accent, spec.bg[1], r);
    const s = fitText(g, spec.brand, W * 0.9, H * 0.24, fontHead); g.fillStyle = spec.fg;
    g.shadowColor = spec.accent; g.shadowBlur = 14; g.fillText(spec.brand, W / 2, H * 0.7); g.shadowBlur = 0;
    g.fillStyle = spec.accent; fitText(g, spec.tag, W * 0.86, s * 0.36, '600 $px "Bahnschrift", "Segoe UI", Arial, sans-serif'); g.fillText(spec.tag, W / 2, H * 0.88);
  }
  // LED pixel grid + frame
  g.globalAlpha = 0.16; g.fillStyle = '#000'; for (let y = 0; y < H; y += 4) g.fillRect(0, y, W, 1); for (let x = 0; x < W; x += 4) g.fillRect(x, 0, 1, H); g.globalAlpha = 1;
  if (spec.dead) { g.fillStyle = '#000'; for (let i = 0; i < spec.dead; i++) { const bw = W / 6, bh = H / 5; g.fillRect(((r() * 6) | 0) * bw, ((r() * 5) | 0) * bh, bw, bh); } }
  g.strokeStyle = '#05060a'; g.lineWidth = 8; g.strokeRect(0, 0, W, H);
  return toTexture(c);
}

// Seamless scrolling ticker strip.
export function tickerTexture(text, fg = '#ffb020', bg = '#0a0605') {
  const [c, g] = makeCanvas(2048, 64);
  g.fillStyle = bg; g.fillRect(0, 0, 2048, 64);
  g.font = '700 40px "Consolas", "Courier New", monospace'; g.fillStyle = fg; g.textBaseline = 'middle';
  let msg = text + '   +++   '; while (g.measureText(msg).width < 2048) msg += text + '   +++   ';
  g.fillText(msg, 0, 34);
  g.globalAlpha = 0.25; g.fillStyle = '#000'; for (let y = 0; y < 64; y += 4) g.fillRect(0, y, 2048, 1); for (let x = 0; x < 2048; x += 4) g.fillRect(x, 0, 1, 64); g.globalAlpha = 1;
  return toTexture(c, { repeat: true });
}

// Theatre marquee / shop sign band with bulb border.
export function signTexture(text, fg, bg, { bulbs = false, font = 'impact', w = 512, h = 96 } = {}) {
  const [c, g] = makeCanvas(w, h);
  g.fillStyle = bg; g.fillRect(0, 0, w, h);
  const f = font === 'serif' ? 'italic 700 $px Georgia, serif' : font === 'script' ? 'italic 700 $px "Segoe Script", "Brush Script MT", Georgia, cursive' : '$px Impact, "Arial Black", sans-serif';
  g.textAlign = 'center'; g.textBaseline = 'middle'; fitText(g, text, w * 0.86, h * 0.62, f);
  g.shadowColor = fg; g.shadowBlur = 12; g.fillStyle = fg; g.fillText(text, w / 2, h / 2 + 2); g.shadowBlur = 0;
  if (bulbs) { g.fillStyle = '#fff3c0'; for (let x = 8; x < w; x += 16) { g.beginPath(); g.arc(x, 6, 3, 0, 7); g.arc(x, h - 6, 3, 0, 7); g.fill(); } for (let y = 8; y < h; y += 16) { g.beginPath(); g.arc(6, y, 3, 0, 7); g.arc(w - 6, y, 3, 0, 7); g.fill(); } }
  return toTexture(c);
}

// Animated equaliser / waveform style screen: redraw with drawScreenFrame.
export function screenCanvas() { return makeCanvas(256, 128); }
export function drawScreenFrame(g, t, kind) {
  const W = 256, H = 128;
  if (kind === 'alert') {
    const on = Math.floor(t * 2) % 2 === 0;
    g.fillStyle = on ? '#5a0707' : '#1c0303'; g.fillRect(0, 0, W, H);
    g.fillStyle = on ? '#ffdf5a' : '#b34a1a'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = '36px Impact, "Arial Black", sans-serif'; g.fillText('EVACUATION ORDER', W / 2, 38);
    g.font = '700 17px Consolas, monospace'; g.fillStyle = '#fff'; g.fillText('ZONE 4  ·  MIDTOWN SEALED', W / 2, 76); g.fillText('PROCEED TO NEAREST CHECKPOINT', W / 2, 100);
    g.fillStyle = '#ffdf5a'; for (let x = -32 + ((t * 40) % 32); x < W; x += 32) { g.beginPath(); g.moveTo(x, H); g.lineTo(x + 16, H); g.lineTo(x + 26, H - 12); g.lineTo(x + 10, H - 12); g.fill(); }
  } else if (kind === 'bars') {
    g.fillStyle = '#07030f'; g.fillRect(0, 0, W, H);
    for (let i = 0; i < 24; i++) {
      const v = 0.5 + 0.5 * Math.sin(t * (2 + (i % 5)) + i * 1.7) * Math.cos(t * 1.3 + i); const h = 14 + Math.abs(v) * 92;
      g.fillStyle = `hsl(${(i * 12 + t * 40) % 360},95%,58%)`; g.fillRect(6 + i * 10.3, H - 8 - h, 7, h);
    }
  } else { // 'wave'
    g.fillStyle = '#020d18'; g.fillRect(0, 0, W, H);
    for (let k = 0; k < 4; k++) {
      g.strokeStyle = `hsla(${180 + k * 35},100%,60%,0.9)`; g.lineWidth = 3; g.beginPath();
      for (let x = 0; x <= W; x += 6) { const y = H / 2 + Math.sin(x * 0.03 + t * (1.4 + k * 0.5) + k) * (18 + k * 8) * Math.sin(t * 0.7 + k); if (x === 0) g.moveTo(x, y); else g.lineTo(x, y); }
      g.stroke();
    }
  }
  g.globalAlpha = 0.2; g.fillStyle = '#000'; for (let y = 0; y < H; y += 3) g.fillRect(0, y, W, 1); g.globalAlpha = 1;
}

// ---------- effect sprites ----------
export function glowTexture() {
  const [c, g] = makeCanvas(64, 64); const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.25, 'rgba(255,255,255,0.6)'); gr.addColorStop(0.6, 'rgba(255,255,255,0.15)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64); return toTexture(c);
}
export function smokeTexture() {
  const [c, g] = makeCanvas(64, 64); const r = seeded(77);
  for (let i = 0; i < 26; i++) {
    const x = 32 + (r() - 0.5) * 26, y = 32 + (r() - 0.5) * 26, rad = 8 + r() * 14;
    const gr = g.createRadialGradient(x, y, 0, x, y, rad); gr.addColorStop(0, 'rgba(255,255,255,0.22)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  }
  return toTexture(c);
}
export function bulletHoleTexture() {
  const [c, g] = makeCanvas(64, 64); const r = seeded(3);
  const gr = g.createRadialGradient(32, 32, 2, 32, 32, 26); gr.addColorStop(0, 'rgba(0,0,0,0.95)'); gr.addColorStop(0.3, 'rgba(10,10,10,0.8)'); gr.addColorStop(1, 'rgba(20,20,20,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  g.strokeStyle = 'rgba(0,0,0,0.7)'; g.lineWidth = 1.5; for (let i = 0; i < 7; i++) { const a = r() * 7, l = 10 + r() * 16; g.beginPath(); g.moveTo(32, 32); g.lineTo(32 + Math.cos(a) * l, 32 + Math.sin(a) * l); g.stroke(); }
  return toTexture(c);
}
export function scorchTexture() {
  const [c, g] = makeCanvas(128, 128); const r = seeded(9);
  for (let i = 0; i < 30; i++) { const x = 64 + (r() - 0.5) * 60, y = 64 + (r() - 0.5) * 60, rad = 14 + r() * 30; const gr = g.createRadialGradient(x, y, 0, x, y, rad); gr.addColorStop(0, 'rgba(0,0,0,0.35)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(0, 0, 128, 128); }
  return toTexture(c);
}
export function beamTexture() {
  const [c, g] = makeCanvas(32, 128); const gr = g.createLinearGradient(0, 128, 0, 0);
  gr.addColorStop(0, 'rgba(255,255,255,0.9)'); gr.addColorStop(0.3, 'rgba(255,255,255,0.35)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 32, 128); return toTexture(c);
}
export function ringTexture() {
  const [c, g] = makeCanvas(128, 128); const gr = g.createRadialGradient(64, 64, 30, 64, 64, 64);
  gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.72, 'rgba(255,255,255,0.9)'); gr.addColorStop(0.86, 'rgba(255,255,255,0.3)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128); return toTexture(c);
}
export function flashTexture() {
  const [c, g] = makeCanvas(128, 128); g.translate(64, 64);
  const gr = g.createRadialGradient(0, 0, 0, 0, 0, 60); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.2, 'rgba(255,230,150,0.9)'); gr.addColorStop(0.55, 'rgba(255,140,30,0.35)'); gr.addColorStop(1, 'rgba(255,90,0,0)');
  g.fillStyle = gr;
  for (let i = 0; i < 6; i++) { g.rotate(Math.PI / 3); g.beginPath(); g.moveTo(0, 0); g.quadraticCurveTo(-16, -30, 0, i % 2 ? -62 : -44); g.quadraticCurveTo(16, -30, 0, 0); g.fill(); }
  g.beginPath(); g.arc(0, 0, 20, 0, 7); g.fill();
  return toTexture(c);
}

// Night sky dome (equirect): deep navy, city glow on the horizon, clouds and smoke haze.
export function skyTexture() {
  const [c, g] = makeCanvas(1024, 512); const r = seeded(123);
  const gr = g.createLinearGradient(0, 0, 0, 512);
  gr.addColorStop(0, '#04050c'); gr.addColorStop(0.3, '#0a0c1c'); gr.addColorStop(0.43, '#241633'); gr.addColorStop(0.5, '#5a2a44'); gr.addColorStop(0.53, '#3a1c30'); gr.addColorStop(1, '#0a0810');
  g.fillStyle = gr; g.fillRect(0, 0, 1024, 512);
  for (let i = 0; i < 220; i++) { g.globalAlpha = 0.2 + r() * 0.6; g.fillStyle = '#cfd8ff'; g.fillRect(r() * 1024, r() * 200, 1 + r(), 1 + r()); }
  for (let i = 0; i < 120; i++) { // cloud banks lit from below
    const x = r() * 1024, y = 120 + r() * 150, rad = 30 + r() * 80; const cg = g.createRadialGradient(x, y, 0, x, y, rad);
    const warm = r() > 0.5; cg.addColorStop(0, warm ? 'rgba(120,60,90,0.10)' : 'rgba(40,50,90,0.12)'); cg.addColorStop(1, 'rgba(0,0,0,0)');
    g.globalAlpha = 1; g.fillStyle = cg; g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }
  const t = toTexture(c); t.mapping = THREE.EquirectangularReflectionMapping; return t;
}

// Loot icon sprites for floating item indicators.
export function lootIconTexture(type, color) {
  const [c, g] = makeCanvas(96, 96);
  g.fillStyle = 'rgba(8,12,16,0.82)'; g.beginPath(); g.roundRect(6, 6, 84, 84, 14); g.fill();
  g.strokeStyle = color; g.lineWidth = 5; g.stroke(); g.fillStyle = color; g.strokeStyle = color;
  g.translate(48, 48);
  if (type === 'medkit' || type === 'health' || type === 'stim') {
    g.fillRect(-9, -26, 18, 52); g.fillRect(-26, -9, 52, 18);
    if (type === 'stim') { g.fillStyle = '#0b0f13'; g.beginPath(); g.moveTo(4, -18); g.lineTo(-8, 3); g.lineTo(0, 3); g.lineTo(-4, 18); g.lineTo(8, -3); g.lineTo(0, -3); g.fill(); }
  } else if (type === 'armor') { g.beginPath(); g.moveTo(0, -28); g.lineTo(24, -18); g.lineTo(22, 6); g.quadraticCurveTo(14, 24, 0, 30); g.quadraticCurveTo(-14, 24, -22, 6); g.lineTo(-24, -18); g.closePath(); g.fill(); }
  else if (type === 'upgrade') { g.beginPath(); g.moveTo(0, -28); g.lineTo(24, 0); g.lineTo(10, 0); g.lineTo(10, 26); g.lineTo(-10, 26); g.lineTo(-10, 0); g.lineTo(-24, 0); g.closePath(); g.fill(); }
  else if (type === 'token') { g.beginPath(); for (let i = 0; i < 10; i++) { const a = i * Math.PI / 5 - Math.PI / 2, rr = i % 2 ? 12 : 28; g.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); } g.closePath(); g.fill(); }
  else if (type === 'grenade') { g.beginPath(); g.ellipse(0, 6, 17, 21, 0, 0, 7); g.fill(); g.fillRect(-7, -26, 14, 12); g.lineWidth = 4; g.beginPath(); g.arc(12, -18, 8, 0, 7); g.stroke(); }
  else { // ammo: three rounds
    for (let i = -1; i <= 1; i++) { g.beginPath(); g.moveTo(i * 17 - 6, 26); g.lineTo(i * 17 - 6, -8); g.quadraticCurveTo(i * 17, -30, i * 17 + 6, -8); g.lineTo(i * 17 + 6, 26); g.closePath(); g.fill(); }
    if (type === 'ammoPack') { g.fillStyle = '#0b0f13'; g.fillRect(-28, 4, 56, 7); }
  }
  return toTexture(c);
}

export function chevronTexture(color) {
  const [c, g] = makeCanvas(64, 64); g.fillStyle = color; g.strokeStyle = 'rgba(0,0,0,0.7)'; g.lineWidth = 4;
  g.beginPath(); g.moveTo(32, 54); g.lineTo(10, 16); g.lineTo(32, 26); g.lineTo(54, 16); g.closePath(); g.stroke(); g.fill();
  return toTexture(c);
}
// ---------- solids: world-space detail and tiled sets (typed arrays) ----------
const bytes = (n) => new Uint8ClampedArray(n * 4);

/** World-space detail sampled by the solid materials (materials.js worldDetail). R scratches and smears (roughness),
 *  G blotchy mottling, B fine grain, A plain-weave cloth height (64 threads per tile). Tileable, linear. */
export const detailTexture = memo(() => {
  const S = 512, n = S * S, r = seeded(801), sm = G.fbm(S, 6, 5, 811), mot = G.fbm(S, 5, 6, 812, 0.6), fine = G.fbm(S, 128, 2, 813), wn = G.white(S, 814), sc = new Float32Array(n), d = bytes(n);
  for (let i = 0; i < 240; i++) G.walk(sc, S, r, r() * S, r() * S, r() * 6.28, 24 + r() * 200, 0.8 + r() * 0.9, 0.3 + r() * 0.7, 0.05, 0, 0.008);
  for (let y = 0, i = 0, j = 0; y < S; y++) for (let x = 0; x < S; x++, i++, j += 4) {
    const u = x / 8, v = y / 8, su = Math.sin((u - (u | 0)) * Math.PI), sv = Math.sin((v - (v | 0)) * Math.PI);
    d[j] = clamp01(0.5 + (sm[i] - 0.5) * 0.8 + sc[i] * 0.45) * 255; d[j + 1] = mot[i] * 255; d[j + 2] = (fine[i] * 0.6 + wn[i] * 0.4) * 255;
    d[j + 3] = ((((u | 0) + (v | 0)) & 1) ? su * (0.55 + 0.45 * sv) : sv * (0.55 + 0.45 * su)) * 255;
  }
  return G.tex(d, S, S);
});

/** Corrugated steel sheet, 1.2 m tile: 16 vertical ribs, uneven paint, rust blooms. Neutral albedo: colour it with material.color / tints. */
export const corrugatedMaps = memo(() => {
  const S = 256, n = S * S, tone = G.fbm(S, 4, 4, 901), fine = G.fbm(S, 64, 2, 902), rs = G.fbm(S, 10, 4, 903), a = bytes(n), o = bytes(n), h = new Float32Array(n);
  for (let y = 0, i = 0, j = 0; y < S; y++) for (let x = 0; x < S; x++, i++, j += 4) {
    const rib = Math.sin(x * Math.PI / 8), rust = sstep(0.64, 0.82, rs[i] + fine[i] * 0.15), k = (0.8 + 0.22 * tone[i]) * (0.94 + 0.08 * rib) * 205;
    h[i] = rib * 2.2 + fine[i] * 0.4 * rust;
    a[j] = mix(k, 112, rust); a[j + 1] = mix(k, 66, rust); a[j + 2] = mix(k, 40, rust); a[j + 3] = 255;
    o[j] = 255; o[j + 1] = mix(0.4 + 0.22 * tone[i], 0.9, rust) * 255; o[j + 2] = mix(0.55, 0.1, rust) * 255; o[j + 3] = 255;
  }
  return pack(a, h, o, S, 0.5);
});

/** Steel tread plate, 1 m tile: alternating diagonal lugs polished on top, dirt in between. Neutral albedo. */
export const treadPlateMaps = memo(() => {
  const S = 256, n = S * S, P = 16, tone = G.fbm(S, 4, 4, 911), fine = G.fbm(S, 64, 2, 912), a = bytes(n), o = bytes(n), h = new Float32Array(n);
  for (let y = 0, i = 0, j = 0; y < S; y++) for (let x = 0; x < S; x++, i++, j += 4) {
    const cx = (x / P) | 0, cy = (y / P) | 0, lx = x - cx * P - P / 2 + 0.5, ly = y - cy * P - P / 2 + 0.5, s = (cx + cy) & 1 ? 1 : -1;
    const p = (lx + s * ly) * 0.7071, q = (lx - s * ly) * 0.7071, d = Math.sqrt(p * p / 36 + q * q / 3.3), lug = sstep(1, 0.55, d);
    const k = (0.78 + 0.26 * tone[i]) * (0.9 + 0.14 * fine[i]) * (1 + 0.3 * lug) * (1 - 0.28 * sstep(1.7, 1, d) * (1 - lug)) * 160;
    h[i] = lug * 1.6 + fine[i] * 0.25;
    a[j] = k; a[j + 1] = k; a[j + 2] = k * 1.02; a[j + 3] = 255;
    o[j] = 255; o[j + 1] = mix(0.52 + 0.2 * tone[i], 0.26, lug) * 255; o[j + 2] = 255; o[j + 3] = 255;
  }
  return pack(a, h, o, S, 0.5);
});

/** Plywood hoarding, 2.4 m tile = two 1.2 m sheets side by side: vertical face grain, sheet joints, tone per sheet. */
export const plywoodMaps = memo(() => {
  const S = 512, n = S * S, big = G.fbm(S, 4, 4, 921), tone = G.fbm(S, 3, 4, 923), wn = G.white(S, 924), a = bytes(n), o = bytes(n), h = new Float32Array(n);
  for (let y = 0, i = 0, j = 0; y < S; y++) for (let x = 0; x < S; x++, i++, j += 4) {
    const ring = 0.5 + 0.5 * Math.sin((big[((y >> 3) << 9) | x] * 14 + x * 0.012) * 6.283), streak = wn[((y >> 4) << 9) | x];
    const seam = clamp01(1.8 - Math.min(x & 255, 255 - (x & 255), y, 511 - y)), k = (0.76 + 0.2 * ring + 0.1 * streak) * (0.88 + 0.24 * tone[i]) * (x < 256 ? 1.04 : 0.92) * (1 - 0.65 * seam);
    h[i] = ring * 0.5 + streak * 0.4 - seam * 2.5;
    a[j] = 166 * k; a[j + 1] = 130 * k; a[j + 2] = 84 * k; a[j + 3] = 255;
    o[j] = 255; o[j + 1] = (0.78 + 0.14 * (1 - ring)) * 255; o[j + 2] = 0; o[j + 3] = 255;
  }
  return pack(a, h, o, S, 0.5);
});

/** Warning stripes, 1 m tile, 45 degrees, 12.5 cm wide, chipped: kind 'hazard' (yellow / black) or 'barricade' (orange / white). */
export const stripeMaps = memo((kind) => {
  const S = 256, n = S * S, haz = kind !== 'barricade', c0 = haz ? [198, 150, 24] : [192, 72, 30], c1 = haz ? [27, 27, 28] : [204, 202, 196];
  const chipF = G.fbm(S, 12, 4, haz ? 931 : 941), tone = G.fbm(S, 4, 4, 932), fine = G.fbm(S, 64, 2, 933), a = bytes(n), o = bytes(n), h = new Float32Array(n);
  for (let y = 0, i = 0, j = 0; y < S; y++) for (let x = 0; x < S; x++, i++, j += 4) {
    const c = ((x + y) & 63) < 32 ? c0 : c1, chip = sstep(0.7, 0.76, chipF[i] + fine[i] * 0.12), k = (0.8 + 0.28 * tone[i]) * (0.95 + 0.1 * fine[i]);
    h[i] = fine[i] * 0.2 - chip * 1.2;
    a[j] = mix(c[0] * k, 72, chip); a[j + 1] = mix(c[1] * k, 68, chip); a[j + 2] = mix(c[2] * k, 64, chip); a[j + 3] = 255;
    o[j] = 255; o[j + 1] = mix(haz ? 0.55 : 0.4, 0.8, chip) * 255; o[j + 2] = chip * 150; o[j + 3] = 255;
  }
  return pack(a, h, o, S, 0.5);
});

/** Chain-link mesh, 1 m tile: 6 cm diamonds of galvanized wire, alpha = wire coverage. */
export const chainlinkTexture = memo(() => {
  const S = 512, n = S * S, P = 32, tone = G.fbm(S, 8, 3, 951), d = bytes(n);
  for (let y = 0, i = 0, j = 0; y < S; y++) for (let x = 0; x < S; x++, i++, j += 4) {
    const dm = Math.min(Math.abs((x + y) % P - P / 2), Math.abs((((x - y) % P) + P) % P - P / 2)) * 0.7071, k = (0.7 + 0.4 * tone[i]) * (0.72 + 0.28 * clamp01(1.3 - dm));
    d[j] = 150 * k; d[j + 1] = 154 * k; d[j + 2] = 160 * k; d[j + 3] = clamp01(1.7 - dm) * 255;
  }
  return G.tex(d, S, S, { srgb: true });
});

/** Leaf card: a loose cluster of pointed leaves with midribs on a cut-out background (alpha 0 / 1). */
export const leafTexture = memo(() => {
  const S = 256, n = S * S, r = seeded(961), d = bytes(n);
  for (let j = 0; j < n * 4; j += 4) { d[j] = 32; d[j + 1] = 64; d[j + 2] = 32; }
  for (let l = 0; l < 130; l++) {
    const ang = r() * 6.283, rad = Math.sqrt(r()) * 94, cx = Math.round(128 + Math.cos(ang) * rad), cy = Math.round(128 + Math.sin(ang) * rad * 0.92);
    const L = 17 + r() * 14, Wd = L * (0.36 + r() * 0.14), dir = ang + (r() - 0.5) * 1.6, ca = Math.cos(dir), sa = Math.sin(dir), k = 0.5 + r() * 0.8, yl = r() * 0.35, q = Math.ceil(L) + 1;
    for (let y = -q; y <= q; y++) for (let x = -q; x <= q; x++) {
      const px = cx + x, py = cy + y; if (px < 2 || py < 2 || px >= S - 2 || py >= S - 2) continue;
      const u = (x * ca + y * sa) / L, v = (y * ca - x * sa) / Wd; if (u < -1 || u > 1) continue;
      const w = (1 - u * u) * (0.75 + 0.25 * u), e = w - Math.abs(v); if (e <= 0) continue;
      const j = (py * S + px) * 4, sh = k * (Math.abs(v) < 0.09 ? 1.3 : v > 0 ? 1.08 : 0.84) * (e < 0.12 ? 0.7 : 1);
      d[j] = (28 + 44 * yl) * sh; d[j + 1] = 70 * sh; d[j + 2] = 32 * sh; d[j + 3] = 255;
    }
  }
  return G.tex(d, S, S, { srgb: true, repeat: false });
});

/** Rough-sawn boards (crates, timber), one face = four boards along u: grain, gaps, nail heads (metal in the B channel). */
export const plankMaps = memo(() => {
  const S = 256, n = S * S, BH = S / 4, r = seeded(41), big = G.fbm(S, 4, 4, 971), fine = G.fbm(S, 64, 2, 972), wn = G.white(S, 973), bt = table(r, 8), a = bytes(n), o = bytes(n), h = new Float32Array(n);
  for (let y = 0, i = 0, j = 0; y < S; y++) {
    const b = (y / BH) | 0, fy = y - b * BH, gap = clamp01(1.8 - Math.min(fy, BH - fy)), ny = Math.min(Math.abs(fy - 16), Math.abs(fy - 48));
    for (let x = 0; x < S; x++, i++, j += 4) {
      const ring = 0.5 + 0.5 * Math.sin((big[(y << 8) | (((x >> 3) + b * 37) & 255)] * 9 + fy * 0.03) * 6.283), nx = Math.min(Math.abs(x - 12), Math.abs(x - S + 12));
      const nail = clamp01(3 - Math.sqrt(nx * nx + ny * ny)), k = (0.74 + 0.34 * bt[b]) * (0.8 + 0.24 * ring) * (0.93 + 0.14 * fine[i]) * (1 - 0.78 * gap) * (1 - 0.45 * nail);
      h[i] = ring * 0.6 + wn[(y << 8) | (x >> 3)] * 0.35 + (bt[b] - 0.5) * 1.2 - gap * 3 - nail * 0.8;
      a[j] = 132 * k; a[j + 1] = 103 * k; a[j + 2] = 66 * k; a[j + 3] = 255;
      o[j] = 255; o[j + 1] = (0.84 - 0.34 * nail) * 255; o[j + 2] = nail * 255; o[j + 3] = 255;
    }
  }
  return pack(a, h, o, S, 0.5);
});

/** Woodland camouflage cloth, 2 m tile: three colours plus near-black twigs, thresholded noise blobs, slight cloth mottle. */
const camoSet = memo((key) => {
  const [ca, cb, cd] = key.split('|').map((v) => rgb(isNaN(v) ? v : +v)), dk = ca.map((v) => v * 0.45), S = 256, n = S * S;
  const f1 = G.fbm(S, 5, 4, 981), f2 = G.fbm(S, 6, 4, 982), f3 = G.fbm(S, 9, 3, 983), fine = G.fbm(S, 64, 2, 984), wn = G.white(S, 985), a = bytes(n);
  for (let i = 0, j = 0; i < n; i++, j += 4) {
    const c = f3[i] > 0.7 ? dk : f1[i] > 0.58 ? cb : f2[i] > 0.6 ? cd : ca, k = 0.84 + 0.18 * fine[i] + 0.1 * wn[i];
    a[j] = c[0] * k; a[j + 1] = c[1] * k; a[j + 2] = c[2] * k; a[j + 3] = 255;
  }
  return G.tex(a, S, S, { srgb: true });
});

// ---------- ground decals and light helpers ----------
// 2 x 2 atlas of four variants (512 px, 256 px cells, alpha fades out before the cell border so mips never bleed).
// build(v, m, c, r, nz) fills the alpha mask m of variant v and may recolour c (RGB bytes, prefilled with base).
function atlas(seed, base, build) {
  const C = 256, S = 512, d = bytes(S * S), r = seeded(seed);
  for (let v = 0; v < 4; v++) {
    const m = new Float32Array(C * C), c = new Uint8ClampedArray(C * C * 3), ox = (v & 1) * C, oy = (v >> 1) * C;
    for (let i = 0; i < c.length; i += 3) { c[i] = base[0]; c[i + 1] = base[1]; c[i + 2] = base[2]; }
    build(v, m, c, r, G.fbm(C, 6, 4, seed + 1 + v));
    for (let y = 0, i = 0; y < C; y++) for (let x = 0; x < C; x++, i++) {
      const j = ((oy + y) * S + ox + x) * 4;
      d[j] = c[i * 3]; d[j + 1] = c[i * 3 + 1]; d[j + 2] = c[i * 3 + 2]; d[j + 3] = clamp01(m[i]) * sstep(3, 14, Math.min(x, y, C - 1 - x, C - 1 - y)) * 255;
    }
  }
  return G.tex(d, S, S, { srgb: true, repeat: false });
}
const DECAL = {
  crack: () => atlas(1101, [14, 14, 15], (v, m, c, r) => {
    for (let k = 0; k < 1 + (v & 1); k++) { const x = 128 + (r() - 0.5) * 50, y = 128 + (r() - 0.5) * 50, an = r() * 6.28; for (const s of [0, Math.PI]) G.walk(m, 256, r, x, y, an + s, 50 + r() * 40, 1.7 + r(), 0.95, 0.4, 0.035, 0.05); }
  }),
  stain: () => atlas(1111, [10, 10, 12], (v, m, c, r, nz) => {
    G.blob(m, 256, 128 + (r() - 0.5) * 20, 128 + (r() - 0.5) * 20, 60 + r() * 22, 46 + r() * 22, 0.85, nz, 0.8);
    for (let k = 0; k < 8; k++) { const q = 3 + r() * 9; G.blob(m, 256, 128 + (r() - 0.5) * 170, 128 + (r() - 0.5) * 170, q, q, 0.7, nz, 0.6); }
    for (let i = 0; i < m.length; i++) m[i] *= 0.6 + 0.55 * nz[i];
  }),
  patch: () => atlas(1121, [40, 41, 44], (v, m, c, r, nz) => {
    const w = 66 + r() * 34, hh = 44 + r() * 36, fine = G.white(256, 1130 + v);
    for (let y = 0, i = 0; y < 256; y++) for (let x = 0; x < 256; x++, i++) {
      const d = Math.min(w - Math.abs(x - 128), hh - Math.abs(y - 128)) + (nz[i] - 0.5) * 10; if (d <= 0) continue;
      const k = (0.75 + 0.5 * fine[i]) * (1 - 0.55 * clamp01(1 - d / 5)); m[i] = clamp01(d * 0.6) * 0.94; c[i * 3] = 44 * k; c[i * 3 + 1] = 45 * k; c[i * 3 + 2] = 48 * k;
    }
  }),
  skid: () => atlas(1141, [8, 8, 9], (v, m, c, r, nz) => {
    const y0 = 100 + r() * 16, gap = 44 + r() * 14, wn = G.white(256, 1150 + v), curve = (r() - 0.5) * 30;
    for (let y = 0, i = 0; y < 256; y++) for (let x = 0; x < 256; x++, i++) {
      const t = x / 255, yy = y - curve * Math.sin(t * Math.PI), s = Math.max(clamp01(1 - Math.abs(yy - y0) / 9), clamp01(1 - Math.abs(yy - y0 - gap) / 9));
      if (s > 0) m[i] = sstep(0, 0.7, s) * sstep(0, 0.25, t) * sstep(1, 0.6, t) * (0.35 + 0.5 * wn[(y << 8) | (x >> 3)]) * (0.6 + 0.6 * nz[i]);
    }
  }),
  scorch: () => atlas(1161, [10, 9, 9], (v, m, c, r, nz) => {
    const R = 94 + r() * 18, rays = 9 + ((r() * 6) | 0), ph = r() * 6.28;
    for (let y = 0, i = 0; y < 256; y++) for (let x = 0; x < 256; x++, i++) {
      const dx = x - 128, dy = y - 128, d = Math.sqrt(dx * dx + dy * dy) / R, e = clamp01((0.82 + 0.18 * Math.sin(Math.atan2(dy, dx) * rays + ph) + (nz[i] - 0.5) * 0.5 - d) * 2.2); if (e <= 0) continue;
      const ash = sstep(0.3, 0.05, d) * (0.4 + nz[i]); m[i] = Math.pow(e, 0.8) * 0.92; c[i * 3] = 10 + 46 * ash; c[i * 3 + 1] = 9 + 43 * ash; c[i * 3 + 2] = 9 + 40 * ash;
    }
  }),
  litter: () => atlas(1171, [150, 146, 136], (v, m, c, r) => {
    const paper = [[188, 184, 172], [168, 148, 110], [150, 160, 170], [172, 60, 48], [60, 90, 140]];
    for (let k = 0; k < 9 + v * 2; k++) {
      const cx = Math.round(40 + r() * 176), cy = Math.round(40 + r() * 176), w = 4 + r() * 12, hh = 3 + r() * 8, an = r() * 3.14, ca = Math.cos(an), sa = Math.sin(an), p = paper[(r() * (r() < 0.6 ? 2 : 5)) | 0], sh = 0.7 + r() * 0.4, q = Math.ceil(w + hh);
      for (let y = -q; y <= q; y++) for (let x = -q; x <= q; x++) {
        const u = x * ca + y * sa, t = y * ca - x * sa; if (Math.abs(u) > w || Math.abs(t) > hh) continue;
        const i = (cy + y) * 256 + cx + x, f = sh * (0.9 + 0.1 * Math.sin(u * 1.3)); m[i] = 1; c[i * 3] = p[0] * f; c[i * 3 + 1] = p[1] * f; c[i * 3 + 2] = p[2] * f;
      }
    }
  }),
  puddle: () => atlas(1181, [8, 10, 13], (v, m, c, r, nz) => {
    for (let k = 0; k < 1 + (v & 1) + (v >> 1); k++) G.blob(m, 256, 128 + (r() - 0.5) * (k ? 90 : 14), 128 + (r() - 0.5) * (k ? 70 : 14), (k ? 26 : 70) + r() * 16, (k ? 20 : 54) + r() * 18, 1, nz, 0.7);
    for (let i = 0; i < m.length; i++) m[i] = sstep(0, 0.6, m[i]) * 0.92;
  }),
};
/** Ground decal atlas (sRGB + alpha, 2 x 2 variants). kind: crack, stain, patch, skid, scorch, litter, puddle. */
export const decalTexture = memo((kind) => (DECAL[kind] || DECAL.stain)());

/** Storm-drain grate, single image: cast frame, ten bars across u with dark slots. { map, normal, rough } (B = metalness). */
export const grateMaps = memo(() => {
  const S = 256, n = S * S, fine = G.fbm(S, 64, 2, 1201), a = bytes(n), o = bytes(n), h = new Float32Array(n);
  for (let y = 0, i = 0, j = 0; y < S; y++) for (let x = 0; x < S; x++, i++, j += 4) {
    const frame = Math.min(x, y, S - 1 - x, S - 1 - y) < 18, sx = (x - 18) % 22, slot = !frame && sx >= 6 && sx < 18 && y > 28 && y < S - 28 && Math.abs(y - 127.5) > 6;
    const v = slot ? 7 : (frame ? 54 : 46) * (0.8 + 0.4 * fine[i]);
    h[i] = slot ? -6 : frame ? 0.6 : 0;
    a[j] = v; a[j + 1] = v; a[j + 2] = v + 1; a[j + 3] = 255;
    o[j] = 255; o[j + 1] = (slot ? 1 : 0.5 + 0.2 * fine[i]) * 255; o[j + 2] = slot ? 0 : 200; o[j + 3] = 255;
  }
  return pack(a, h, o, S, 0.5);
});

/** Cast-iron manhole cover, single image: rim, groove, waffle lugs, plain boss; alpha 0 outside the disc (radius 0.48 of the image). */
export const manholeMaps = memo(() => {
  const S = 256, n = S * S, fine = G.fbm(S, 64, 2, 1211), a = bytes(n), o = bytes(n), h = new Float32Array(n);
  for (let y = 0, i = 0, j = 0; y < S; y++) for (let x = 0; x < S; x++, i++, j += 4) {
    const dx = x - 127.5, dy = y - 127.5, d = Math.sqrt(dx * dx + dy * dy), lug = (x & 15) > 3 && (y & 15) > 3 ? 1 : 0;
    const hv = d > 112 ? 1 : d > 105 ? -1.5 : d < 22 ? 0.9 : d < 27 ? -1 : lug * 1.4, top = hv > 0.5 ? 1 : 0, k = (0.8 + 0.4 * fine[i]) * (top ? 1.2 : 0.72) * 50;
    h[i] = hv;
    a[j] = k; a[j + 1] = k * 0.98; a[j + 2] = k * 0.96; a[j + 3] = clamp01(123 - d) * 255;
    o[j] = 255; o[j + 1] = (top ? 0.42 : 0.78) * 255; o[j + 2] = 215; o[j + 3] = 255;
  }
  return pack(a, h, o, S, 0.5);
});

/** Light shaft for the additive beam_* materials: brightest at v = 0 (the lamp), gone at v = 1, soft towards both u edges. Linear intensity in RGB. */
export const shaftTexture = memo(() => {
  const W = 32, H = 128, d = bytes(W * H);
  for (let y = 0, j = 0; y < H; y++) for (let x = 0; x < W; x++, j += 4) { const k = Math.pow(1 - (y + 0.5) / H, 1.8) * Math.pow(Math.sin((x + 0.5) / W * Math.PI), 1.5) * 255; d[j] = d[j + 1] = d[j + 2] = k; d[j + 3] = 255; }
  return G.tex(d, W, H, { repeat: false, aniso: 1 });
});

/** Soft, slightly irregular light pool for the additive pool_* ground quads. Linear intensity in RGB, zero at the quad edge. */
export const poolTexture = memo(() => {
  const S = 128, nz = G.fbm(S, 5, 3, 1301), d = bytes(S * S);
  for (let y = 0, i = 0, j = 0; y < S; y++) for (let x = 0; x < S; x++, i++, j += 4) {
    const dx = (x + 0.5) / S * 2 - 1, dy = (y + 0.5) / S * 2 - 1, q = Math.sqrt(dx * dx + dy * dy), e = q * (0.9 + 0.2 * nz[i]), k = Math.exp(-e * e * 5.5) * sstep(1, 0.62, q) * 255;
    d[j] = d[j + 1] = d[j + 2] = k; d[j + 3] = 255;
  }
  return G.tex(d, S, S, { repeat: false, aniso: 1 });
});

export { hex };
