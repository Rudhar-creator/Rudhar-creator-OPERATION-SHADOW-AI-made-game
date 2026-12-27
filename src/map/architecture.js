// ARCHITECTURE — geometry builders that turn the map's plain building boxes into real facades:
// shop fronts, cornices, parapets, billboard structures, rooftop plant, the skyline, the red steps,
// alley dressing and interior fit-out. Visual only: never adds a collider, never touches ctx.R().
// Everything goes through the static batch with shared registry materials + per-vertex tints.
import * as THREE from 'three';
import { seeded } from '../gfx/textures.js';
import { local, CYL, CYL6, SPH, CONE } from './propkit.js';

// ---------------------------------------------------------------- look constants (tune by eye)
const BAY_W = 5.2;          // target width of one shop bay between piers (m)
const PIER_W = 0.62;        // pier width (m)
const PIER_D = 0.2;         // how far piers stand proud of the wall; keep <= 0.25 (collision honesty)
const RISER_H = 0.5;        // stall riser under the shop glazing
const GLZ_TOP = 3.6;        // top of the shop glazing
const DOOR_H = 2.45;        // shop door height
const TRANSOM_Y = 2.95;     // height of the transom bar across the glazing
const FASCIA_Y0 = 3.9;      // underside of the signage fascia (top is 5.0)
const SHUTTER_P = 0.16;     // share of shop bays with the roller shutter pulled down
const AWNING_P = 0.42;      // share of open bays that get a cloth awning
const AWNING_OUT = 1.15;    // awning projection over the pavement (m)
const AWN_SLOPE = 0.6;      // awning pitch (rad below horizontal)
const LAMP_EVERY = 2;       // a wall lamp on every n-th shop pier
const SOOT = 0.6;           // tint multiplier at the foot of walls (street grime gradient)
const PARAPET_H = 1.0;      // roof parapet height
const AVIATION_H = 50;      // roofs at or above this height carry red obstruction lights
const LED_SHARE = 0.62;     // share of billboards built as LED cabinets (the rest are lamp-lit boards)
const LED_MODULE = 0.8;     // LED cabinet module size (m) = spacing of the seam grid
const LED_SEAM_ALPHA = 0.5; // darkness of the seams between LED modules
const LED_VARIANCE = 0.1;   // per-module brightness mismatch (0 = perfectly calibrated wall)
const BB_DETAIL_Y = 26;     // billboards whose bottom edge is above this get no catwalk / lamps
const SKY_FAR_N = 44;       // extra towers in the outer skyline ring
const SKY_FAR_TINT = 0.5;   // darkest haze tint applied to the farthest towers
const STEP_GLOW_TINT = 1;   // brightness of the LED line under each red-step nosing
const PIER_PITCH = 4.6;     // target spacing of masonry pilasters on the upper storeys (snapped to the window grid of the texture)
const FIN_PITCH = 4.0;      // target spacing of curtain-wall fins (snapped to the window grid)
const PIL_D = 0.34;         // depth of the upper-storey pilasters / fins (m): the main "relief" knob
const CORNICE_OUT = 0.95;   // projection of the masonry roof cornice (m)
const CROWN_FIN = 1.8;      // how far curtain-wall fins rise above the roof line as a crown screen (m)
const BB_GAP = 0.48;        // distance wall -> ad plane used by the map before the extra stand-off below
const BB_OUT = [0.25, 0.55, 0.95];   // extra stand-off classes (m): neighbouring billboards sit at different depths
const BB_CAB_LED = 0.42;    // thickness of an LED cabinet (m)
const BB_BEZEL = 0.17;      // LED bezel width (m)
const BB_FRAME = 0.22;      // frame width of a painted board (m)
const ROOF_SIGN_H = 5;      // tallest face of the roof-edge truss signs (m); the width follows the roof, the height keeps the ad's 2.2:1 shape
const SKY_BAND_TINT = 0.45; // brightness of the dark mechanical-floor bands / collars on skyline towers (lower = blacker)

const HP = Math.PI / 2, PI = Math.PI;
const g = (v) => [v, v, v];
const mul = (t, k) => t ? [t[0] * k, t[1] * k, t[2] * k] : [k, k, k];
const FLOOR_H = 4, COLS = { f_glass: 8, f_glass2: 8, f_dark: 10, f_dark2: 10, f_brick: 6, f_brick_red: 5, f_stone: 5, f_limestone: 6, f_concrete: 5, f_panel: 8 };   // window grid of the facade textures (tile 16 m)
const NOBACK = [3];                                  // box face that lies against the wall
const STEEL_DK = g(0.42), CREAM = [0.86, 0.8, 0.64];
const AWN = [[0.07, 0.2, 0.12], [0.36, 0.05, 0.07], [0.06, 0.09, 0.24], [0.07, 0.07, 0.08], [0.5, 0.2, 0.09], [0.1, 0.22, 0.26]];
// how each facade style is trimmed: pier / trim materials and tints
const FAM = {
  f_glass: { glass: true, pier: 'window_frame', pierTint: g(1.2), trim: 'window_frame', trimTint: g(1.5), base: 'stone_trim', baseTint: g(0.2) },
  f_glass2: { glass: true, pier: 'steel', pierTint: g(0.5), trim: 'window_frame', trimTint: g(1.6), base: 'stone_trim', baseTint: g(0.28) },
  f_dark: { glass: true, pier: 'metal_dark', pierTint: g(1), trim: 'metal_dark', trimTint: g(1.3), base: 'stone_trim', baseTint: g(0.16) },
  f_dark2: { glass: true, pier: 'metal_dark', pierTint: g(1.2), trim: 'window_frame', trimTint: g(1.3), base: 'stone_trim', baseTint: g(0.2) },
  f_panel: { glass: true, pier: 'metal_grey', pierTint: g(0.7), trim: 'metal_grey', trimTint: g(0.9), base: 'concrete', baseTint: g(0.5) },
  f_brick: { pier: 'brick', pierTint: g(0.92), trim: 'stone_trim', trimTint: [0.78, 0.75, 0.68], base: 'stone_trim', baseTint: g(0.5) },
  f_brick_red: { pier: 'brick', pierTint: [1, 0.82, 0.8], trim: 'stone_trim', trimTint: [0.8, 0.76, 0.7], base: 'stone_trim', baseTint: g(0.5) },
  f_concrete: { pier: 'concrete', pierTint: g(0.85), trim: 'concrete', trimTint: g(1.05), base: 'concrete', baseTint: g(0.55) },
  f_stone: { pier: 'stone_trim', pierTint: g(0.74), trim: 'stone_trim', trimTint: g(0.9), base: 'stone_trim', baseTint: g(0.45) },
  f_limestone: { pier: 'stone_trim', pierTint: [0.95, 0.92, 0.84], trim: 'stone_trim', trimTint: [1, 0.97, 0.9], base: 'stone_trim', baseTint: g(0.55) },
};

// ---------------------------------------------------------------- shared geometry / textures
const hash = (a, b, c = 0) => ((Math.round(a * 31.7) * 73856093) ^ (Math.round(b * 17.3) * 19349663) ^ (Math.round(c * 101.3) * 83492791)) >>> 0;
const rng = (a, b, c) => { const r = seeded(hash(a, b, c)); r(); r(); return r; };

// merges a thin shell with an inside-out copy, so single-sided materials show both faces
function doubleSided(src) {
  const a = src.index ? src.toNonIndexed() : src, p = a.attributes.position.array, n = a.attributes.normal.array, u = a.attributes.uv.array, nv = p.length / 3;
  const P2 = new Float32Array(nv * 6), N2 = new Float32Array(nv * 6), U2 = new Float32Array(nv * 4);
  P2.set(p); N2.set(n); U2.set(u);
  for (let t = 0; t < nv; t += 3) for (let k = 0; k < 3; k++) {
    const s = t + (k === 0 ? 0 : 3 - k), d = nv + t + k;
    for (let j = 0; j < 3; j++) { P2[d * 3 + j] = p[s * 3 + j]; N2[d * 3 + j] = -n[s * 3 + j]; }
    U2[d * 2] = u[s * 2]; U2[d * 2 + 1] = u[s * 2 + 1];
  }
  const o = new THREE.BufferGeometry();
  o.setAttribute('position', new THREE.BufferAttribute(P2, 3)); o.setAttribute('normal', new THREE.BufferAttribute(N2, 3)); o.setAttribute('uv', new THREE.BufferAttribute(U2, 2));
  return o;
}
// square pyramid, base 1 x 1 centred on the origin, flat shaded
const PYR = (() => { const c = new THREE.ConeGeometry(Math.SQRT1_2, 1, 4); c.rotateY(PI / 4); const f = c.toNonIndexed(); f.computeVertexNormals(); return f; })();
// tapered mast, 1 m tall
const MAST = new THREE.CylinderGeometry(0.42, 1, 1, 8);
// satellite dish bowl: rim radius 1, opening towards +Y, vertex of the bowl on the origin
const DISH = (() => { const c = new THREE.SphereGeometry(1, 12, 3, 0, PI * 2, 0, 0.62); c.translate(0, -1, 0); c.rotateX(PI); c.scale(1 / Math.sin(0.62), 1 / Math.sin(0.62), 1 / Math.sin(0.62)); return doubleSided(c); })();
// the ball: facets get slightly different brightness so the glowing sphere reads as crystal panels
const BALL = (() => {
  const s = new THREE.SphereGeometry(1, 20, 12).toNonIndexed(), n = s.attributes.position.count, col = new Float32Array(n * 3), r = seeded(77);
  for (let i = 0; i < n; i += 3) { const v = 0.55 + r() * 0.45; for (let k = 0; k < 9; k++) col[i * 3 + k] = v; }
  s.setAttribute('color', new THREE.BufferAttribute(col, 3)); return s;
})();
// screen bowed towards +Z: x and y span -0.5..0.5, z = 1 - 4x^2 (scale z by the bulge in metres); uv 0..1 times (us, vs)
function arcGeo(us = 1, vs = 1, n = 14) {
  const p = [], nr = [], uv = [], idx = [];
  for (let i = 0; i <= n; i++) {
    const x = i / n - 0.5, nx = 8 * x, il = 1 / Math.hypot(nx, 1);
    for (const y of [-0.5, 0.5]) { p.push(x, y, 1 - 4 * x * x); nr.push(nx * il, 0, il); uv.push((x + 0.5) * us, (y + 0.5) * vs); }
    if (i < n) { const a = i * 2; idx.push(a, a + 2, a + 3, a, a + 3, a + 1); }
  }
  const o = new THREE.BufferGeometry();
  o.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); o.setAttribute('normal', new THREE.Float32BufferAttribute(nr, 3)); o.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  o.setIndex(idx); return o;
}
const ARC = arcGeo();
// flat crescent between the chord and that arc (y = 0), visible from above and below: closes a bowed cabinet
const CRESCENT = (() => {
  const p = [], n = 14;
  for (let i = 0; i < n; i++) { const a = i / n - 0.5, b = (i + 1) / n - 0.5, za = 1 - 4 * a * a, zb = 1 - 4 * b * b; p.push(a, 0, 0, a, 0, za, b, 0, 0, a, 0, za, b, 0, zb, b, 0, 0); }
  const o = new THREE.BufferGeometry(), c = p.length / 3, nr = new Float32Array(c * 3); for (let i = 0; i < c; i++) nr[i * 3 + 1] = 1;
  o.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); o.setAttribute('normal', new THREE.BufferAttribute(nr, 3)); o.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(c * 2), 2));
  return doubleSided(o);
})();
// n-sided tower shaft (no caps: nobody ever sees a skyline roof), radius r, height h, facade UVs in 16 m tiles
function prismGeo(n, r, h, taper = 1) {
  const p = [], nr = [], uv = [], side = 2 * r * Math.sin(PI / n);
  for (let i = 0; i < n; i++) {
    const a0 = (i - 0.5) / n * PI * 2, a1 = (i + 0.5) / n * PI * 2, am = i / n * PI * 2, x0 = Math.sin(a0) * r, z0 = Math.cos(a0) * r, x1 = Math.sin(a1) * r, z1 = Math.cos(a1) * r, u0 = i * side / 16, u1 = (i + 1) * side / 16;
    p.push(x0, 0, z0, x1, 0, z1, x1 * taper, h, z1 * taper, x0, 0, z0, x1 * taper, h, z1 * taper, x0 * taper, h, z0 * taper);
    uv.push(u0, 0, u1, 0, u1, h / 16, u0, 0, u1, h / 16, u0, h / 16);
    for (let k = 0; k < 6; k++) nr.push(Math.sin(am), 0, Math.cos(am));
  }
  const o = new THREE.BufferGeometry();
  o.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); o.setAttribute('normal', new THREE.Float32BufferAttribute(nr, 3)); o.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  return o;
}
// lean-to roof wedge: 1 x 1 footprint centred on the origin, 0 high along -X rising to 1 along +X
const WEDGE = (() => {
  const q = Math.SQRT1_2, P = [], N = [], tri = (a, b, c, n) => { P.push(...a, ...b, ...c); N.push(...n, ...n, ...n); };
  const A = [-0.5, 0, -0.5], Bv = [-0.5, 0, 0.5], C = [0.5, 0, 0.5], D = [0.5, 0, -0.5], E = [0.5, 1, 0.5], F = [0.5, 1, -0.5];
  tri(A, Bv, E, [-q, q, 0]); tri(A, E, F, [-q, q, 0]); tri(D, F, E, [1, 0, 0]); tri(D, E, C, [1, 0, 0]); tri(Bv, C, E, [0, 0, 1]); tri(A, F, D, [0, 0, -1]);
  const o = new THREE.BufferGeometry();
  o.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); o.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); o.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(P.length / 3 * 2), 2));
  return o;
})();
// seam grid laid over LED screens: 4 x 4 modules per repeat, dark seams, slightly mismatched modules
function ledGridTexture() {
  const N = 128, M = 32, d = new Uint8Array(N * N * 4), r = seeded(4242), lv = [];
  for (let i = 0; i < 16; i++) lv.push(r() * LED_VARIANCE);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const mx = x % M, my = y % M, seam = mx === 0 || my === 0 || mx === M - 1 || my === M - 1;
    d[(y * N + x) * 4 + 3] = Math.round(255 * (seam ? LED_SEAM_ALPHA : lv[((y / M) | 0) * 4 + ((x / M) | 0)]));
  }
  const t = new THREE.DataTexture(d, N, N, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true;
  t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true; return t;
}

// adMat(i) -> registry key of advertisement i (used for indoor posters); optional
export function createArch(ctx, dyn, adMat = null) {
  const B = ctx.B;
  const ledGrid = dyn('led_grid', new THREE.MeshBasicMaterial({ map: ledGridTexture(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }));
  // box whose back lies on the wall plane (that face is never seen, so it is not emitted)
  const bx = (L, mat, lx, y, lz, w, h, d, tint, tintBottom) => L.box(mat, lx, y, lz, w, h, d, { skip: NOBACK, tint, tintBottom });
  // horizontal tube along the wall
  const tubeX = (L, mat, lx, y, lz, len, r, tint) => L.geom(mat, CYL6, lx, y, lz, r, len, r, 0, HP, 0, tint);

  // ------------------------------------------------------------ building mass
  function mass(x0, y0, z0, x1, y1, z1, style) {
    const r = rng(x0, z0, y1), v = 0.8 + r() * 0.2, w = (r() - 0.5) * 0.08, t = [v + w, v, v - w];
    B.boxMM(style, x0, y0, z0, x1, y1, z1, { top: 'roof', tint: t, tintBottom: y0 < 1 ? mul(t, 0.78) : t });
  }

  // ------------------------------------------------------------ ground floor: shop fronts
  function wallLamp(L, lx, y, lz, ground) {
    bx(L, 'metal_dark', lx, y, lz + 0.02, 0.09, 0.26, 0.04);
    L.box('metal_dark', lx, y + 0.1, lz + 0.17, 0.035, 0.035, 0.3);
    L.geom('metal_dark', CONE, lx, y + 0.06, lz + 0.32, 0.17, 0.13, 0.17);
    L.box('l_warm', lx, y - 0.015, lz + 0.32, 0.12, 0.03, 0.12, { bottom: true });
    if (ground !== undefined) L.quad('pool_warm', lx, ground + 0.025, lz + 1.5, 3.6, 3.6, 0, { rx: -HP });
  }
  function riser(L, a, b, F) {
    const c = (a + b) / 2, w = b - a;
    bx(L, F.base, c, RISER_H / 2, 0.05, w, RISER_H, 0.1, F.baseTint, mul(F.baseTint, SOOT));
    bx(L, 'window_frame', c, RISER_H + 0.03, 0.07, w, 0.06, 0.14);
  }
  function glassBay(L, a, b, F) {
    const cw = b - a, c = (a + b) / 2, n = Math.max(2, Math.round(cw / 1.45)), pane = cw / n;
    riser(L, a, b, F);
    for (let k = 1; k < n; k++) bx(L, 'window_frame', a + k * pane, (RISER_H + GLZ_TOP) / 2, 0.045, 0.055, GLZ_TOP - RISER_H, 0.09);
    bx(L, 'window_frame', c, TRANSOM_Y, 0.045, cw, 0.06, 0.09);
  }
  function doorLeaves(L, c, dw, h, lz = 0.04) {
    bx(L, 'window_frame', c, h / 2, lz, 0.09, h, 0.08);                         // meeting stiles
    bx(L, 'metal_dark', c, 0.14, lz, dw - 0.1, 0.28, 0.08, g(1.3), g(0.7));      // kick plates
    bx(L, 'window_frame', c, h - 0.06, lz, dw - 0.1, 0.1, 0.08);
    for (const s of [-1, 1]) {
      tubeX(L, 'chrome', c + s * dw * 0.26, 1.05, lz + 0.1, dw * 0.34, 0.018);
      for (const e of [-1, 1]) L.box('chrome', c + s * dw * 0.26 + e * dw * 0.14, 1.05, lz + 0.07, 0.025, 0.025, 0.07);
    }
  }
  function doorBay(L, a, b, F) {
    const cw = b - a, c = (a + b) / 2, dw = Math.min(1.9, cw - 0.5), d0 = c - dw / 2, d1 = c + dw / 2;
    if (d0 - a > 0.35) { riser(L, a, d0 - 0.05, F); riser(L, d1 + 0.05, b, F); }
    for (const lx of [d0, d1]) bx(L, 'window_frame', lx, DOOR_H / 2, 0.06, 0.1, DOOR_H, 0.12);
    bx(L, 'window_frame', c, DOOR_H + 0.05, 0.06, dw + 0.1, 0.1, 0.12);
    bx(L, 'window_frame', c, TRANSOM_Y, 0.045, cw, 0.06, 0.09);
    doorLeaves(L, c, dw, DOOR_H);
  }
  // roller shutter pulled down over an opening (slats alternate depth + shade so they read as ribs)
  function shutter(L, c, cw, top, r, lz = 0) {
    const n = Math.round(top / 0.19), sh = (top - 0.34) / n, v = 0.5 + r() * 0.35, rust = r() < 0.4 ? [1, 0.86, 0.72] : [1, 1, 1];
    for (let k = 0; k < n; k++) { const t = mul(rust, v * (k % 2 ? 0.8 : 1) * (0.72 + 0.28 * k / n)); bx(L, 'galvanized', c, (k + 0.5) * sh, lz + 0.03 + (k % 2) * 0.012, cw - 0.1, sh * 0.94, 0.06, t); }
    bx(L, 'galvanized', c, top - 0.17, lz + 0.11, cw, 0.34, 0.22, g(v * 0.9));     // coil housing
    for (const s of [-1, 1]) bx(L, 'metal_dark', c + s * (cw / 2 - 0.04), (top - 0.34) / 2, lz + 0.05, 0.08, top - 0.34, 0.1);
    bx(L, 'metal_dark', c, 0.05, lz + 0.05, cw - 0.1, 0.1, 0.1);
    bx(L, 'steel', c + (r() - 0.5) * cw * 0.5, 0.2, lz + 0.09, 0.07, 0.1, 0.05, g(0.8));   // padlock hasp
  }
  function awning(L, c, w, r) {
    const col = AWN[(r() * AWN.length) | 0], stripe = r() < 0.38, len = AWNING_OUT / Math.cos(AWN_SLOPE), y0 = 3.82, z0 = 0.1;
    const yo = y0 - Math.sin(AWN_SLOPE) * len, zo = z0 + AWNING_OUT, n = stripe ? Math.max(4, Math.round(w / 0.46)) : 1, sw = w / n, ym = (y0 + yo) / 2, zm = (z0 + zo) / 2;
    for (let k = 0; k < n; k++) {
      const t = stripe && k % 2 ? CREAM : col, lx = c - w / 2 + (k + 0.5) * sw;
      L.quad('awning', lx, ym, zm, sw, len, 0, { rx: AWN_SLOPE - HP, tint: t });
      L.quad('awning', lx, yo - 0.11, zo, sw, 0.22, 0, { tint: mul(t, 0.82) });       // valance
    }
    for (const s of [-1, 1]) { L.box('metal_dark', c + s * w / 2, ym - 0.02, zm, 0.03, 0.03, len, { rx: AWN_SLOPE }); L.box('metal_dark', c + s * w / 2, yo - 0.02, zm, 0.03, 0.03, AWNING_OUT); }
    L.box('metal_dark', c, yo - 0.02, zo - 0.015, w, 0.03, 0.03);
  }
  // Relief for a ground-floor shop frontage on a facade plane (x, z = centre of the facade, ry = outward yaw).
  // The lit glazing itself is one long quad drawn by the caller; this adds piers, risers, mullions, doors,
  // shutters, awnings and lamps. o: { style, noAwn, noShut, noLamps, ground }
  function shopfront(x, z, len, ry, o = {}) {
    const L = local(ctx, x, z, ry), r = rng(x, z, ry), hl = len / 2, F = FAM[o.style] || FAM.f_concrete;
    const nb = Math.max(1, Math.round(len / BAY_W)), bay = len / nb, ew = PIER_W + 0.2;
    for (let i = 0; i <= nb; i++) {
      const w = i === 0 || i === nb ? ew : PIER_W, lx = i === 0 ? -hl + w / 2 : i === nb ? hl - w / 2 : -hl + i * bay;
      bx(L, F.base, lx, 0.3, (PIER_D + 0.04) / 2, w + 0.08, 0.6, PIER_D + 0.04, F.baseTint, mul(F.baseTint, SOOT));
      bx(L, F.pier, lx, (0.6 + FASCIA_Y0) / 2, PIER_D / 2, w, FASCIA_Y0 - 0.6, PIER_D, F.pierTint, mul(F.pierTint, 0.75));
      if (!o.noLamps && i % LAMP_EVERY === (nb > 2 ? 1 : 0)) wallLamp(L, lx, 3.2, PIER_D, o.ground);
    }
    for (let i = 0; i < nb; i++) {
      const a = -hl + i * bay + (i === 0 ? ew : PIER_W / 2), b = -hl + (i + 1) * bay - (i === nb - 1 ? ew : PIER_W / 2), cw = b - a, c = (a + b) / 2;
      const shut = !o.noShut && r() < SHUTTER_P;
      if (shut) shutter(L, c, cw, GLZ_TOP, r, 0.02);
      else if (nb === 1 || i % 2 === 1) doorBay(L, a, b, F);
      else glassBay(L, a, b, F);
      if (!shut && !o.noAwn && r() < AWNING_P) awning(L, c, cw + PIER_W * 0.5, r);
    }
    bx(L, 'window_frame', 0, (GLZ_TOP + FASCIA_Y0) / 2, 0.06, len, FASCIA_Y0 - GLZ_TOP, 0.12);   // lintel
  }
  // signage fascia over the shops (above head height, so it may project)
  function fascia(x, z, len, ry, neon) {
    const L = local(ctx, x, z, ry);
    bx(L, 'metal_dark', 0, 4.45, 0.15, len, 1.1, 0.3, g(1.15), g(0.8));
    bx(L, 'window_frame', 0, 3.93, 0.19, len, 0.06, 0.38);
    bx(L, 'window_frame', 0, 4.98, 0.18, len, 0.05, 0.36);
    if (neon) L.box(neon, 0, 3.86, 0.42, len - 0.4, 0.06, 0.06);
  }
  // shallow cabinet behind a shop sign quad (the quad itself sits 0.42 m out)
  function signBox(x, y, z, w, h, ry) {
    const L = local(ctx, x, z, ry);
    L.box('window_frame', 0, y, 0.35, w + 0.18, h + 0.18, 0.11, { skip: NOBACK, bottom: true });
  }
  // glazed stretch of an enterable building's outer wall (frames the lit shop-window quad the caller draws)
  function glazedRun(x, z, len, ry, style) {
    const L = local(ctx, x, z, ry), F = FAM[style] || FAM.f_concrete, hl = len / 2, top = 3.75;
    for (const s of [-1, 1]) bx(L, F.pier, s * (hl - 0.2), top / 2, 0.08, 0.4, top, 0.16, F.pierTint, mul(F.pierTint, 0.75));
    if (len > 1.6) { riser(L, -hl + 0.4, hl - 0.4, F); const n = Math.max(1, Math.round((len - 0.8) / 1.5)); for (let k = 1; k < n; k++) bx(L, 'window_frame', -hl + 0.4 + k * (len - 0.8) / n, (RISER_H + top) / 2, 0.045, 0.055, top - RISER_H, 0.09); }
    bx(L, 'window_frame', 0, top + 0.06, 0.06, len, 0.12, 0.12);
  }
  // steel frame lining a walk-through opening in a wall of thickness t (posts stay inside the wall's footprint)
  function portal(axis, fixed, s, e, y0, y1, t) {
    const d = t + 0.1, put = (a0, a1, ya, yb) => axis === 'z' ? B.boxMM('window_frame', fixed - d / 2, ya, a0, fixed + d / 2, yb, a1, { bottom: true }) : B.boxMM('window_frame', a0, ya, fixed - d / 2, a1, yb, fixed + d / 2, { bottom: true });
    put(s - 0.1, s + 0.02, y0, y1); put(e - 0.02, e + 0.1, y0, y1); put(s - 0.1, e + 0.1, y1 - 0.02, y1 + 0.12);
  }

  // ------------------------------------------------------------ upper storeys: relief over the window texture
  // o: { noBelt, plain (alley / service side: shallow relief, no cornice projection) }
  // Pilasters / fins stand on world multiples of the texture's window pitch and bands on the 4 m floor lines,
  // so the modelled relief frames the painted windows instead of cutting through them.
  function upper(x, z, len, ry, y0, h, style, o = {}) {
    const L = local(ctx, x, z, ry), F = FAM[style] || FAM.f_concrete, hl = len / 2, H = h - y0, ym = y0 + H / 2, soot = mul(F.pierTint, 0.8);
    const sn = Math.sin(ry), alongZ = Math.abs(sn) > 0.5, c = alongZ ? z : x, k = alongZ ? -Math.sign(sn) : Math.sign(Math.cos(ry));
    const cw = 16 / (COLS[style] || 5), pitch = cw * Math.max(1, Math.round((F.glass ? FIN_PITCH : PIER_PITCH) / cw)), pd = o.plain ? 0.16 : PIL_D, st = [];
    for (let wc = Math.ceil((c - hl + 0.9) / pitch) * pitch; wc <= c + hl - 0.9; wc += pitch) st.push((wc - c) / k);
    if (!o.noBelt) { bx(L, F.trim, 0, y0 + 0.15, 0.27, len + 0.1, 0.3, 0.54, F.trimTint); bx(L, F.trim, 0, y0 + 0.38, 0.2, len, 0.16, 0.4, mul(F.trimTint, 0.85)); }
    const cwid = F.glass ? 0.5 : 0.95;
    for (const s of [-1, 1]) bx(L, F.pier, s * (hl - cwid / 2), ym, (pd + 0.06) / 2, cwid, H, pd + 0.06, F.pierTint, soot);                    // corner piers
    for (const lx of st) bx(L, F.pier, lx, ym, pd / 2, F.glass ? 0.13 : 0.66, H, pd, F.glass ? mul(F.pierTint, 1.15) : F.pierTint, soot);          // pilasters / fins
    for (let y = Math.ceil((y0 + 1.5) / FLOOR_H) * FLOOR_H; y < h - 2.6; y += FLOOR_H) {
      const big = y % 16 === 0 && !o.plain;
      if (F.glass) bx(L, F.trim, 0, y, big ? 0.11 : 0.07, len, big ? 0.7 : 0.16, big ? 0.22 : 0.14, mul(F.trimTint, big ? 0.7 : 0.95));         // spandrel rails, mechanical floors
      else bx(L, F.trim, 0, y, big ? (pd + 0.08) / 2 : 0.06, len, big ? 0.42 : 0.2, big ? pd + 0.08 : 0.12, mul(F.trimTint, big ? 1 : 0.88));    // sill courses, belt courses
    }
    if (o.plain) { bx(L, F.trim, 0, h - 0.2, 0.06, len, 0.4, 0.12, F.trimTint); return; }
    if (F.glass) {
      bx(L, F.trim, 0, h - 0.6, pd / 2 + 0.03, len + 0.1, 1.2, pd + 0.06, F.trimTint);
      // the fins run on past the roof line and carry a rail: a crown screen that shows against the sky
      for (const lx of [-hl + 0.07, ...st, hl - 0.07]) L.box(F.pier, lx, h + CROWN_FIN / 2, pd / 2 - 0.1, 0.13, CROWN_FIN, pd + 0.2, { tint: mul(F.pierTint, 1.15) });
      L.box('steel', 0, h + CROWN_FIN, pd / 2 - 0.1, len + 0.16, 0.14, pd + 0.26, { tint: g(0.6), bottom: true });
      L.box('steel', 0, h + CROWN_FIN * 0.5, pd - 0.04, len, 0.08, 0.08, { tint: g(0.5), bottom: true });
    } else {
      const co = CORNICE_OUT;
      for (const lx of st) bx(L, F.trim, lx, h - 1.75, (pd + 0.1) / 2, 0.86, 0.3, pd + 0.1, F.trimTint);                                        // pilaster capitals
      bx(L, F.trim, 0, h - 1.3, 0.09, len, 0.7, 0.18, mul(F.trimTint, 0.9));                                                                   // frieze
      for (let lx = -hl + 0.35; lx < hl - 0.2; lx += 0.95) L.box(F.trim, lx, h - 0.82, co * 0.36, 0.3, 0.28, co * 0.72, { tint: mul(F.trimTint, 0.95), skip: NOBACK, bottom: true });   // modillions
      L.box(F.trim, 0, h - 0.5, co * 0.45, len + co * 0.9, 0.36, co * 0.9, { tint: F.trimTint, skip: NOBACK, bottom: true });                    // corona
      L.box(F.trim, 0, h - 0.17, co / 2, len + co, 0.3, co, { tint: mul(F.trimTint, 1.08), skip: NOBACK, bottom: true });                        // crown moulding
      for (const lx of [-hl + 0.45, ...st, hl - 0.45]) { L.box(F.trim, lx, h + PARAPET_H + 0.33, -0.15, 0.8, 0.5, 0.46, { tint: F.trimTint }); L.box(F.trim, lx, h + PARAPET_H + 0.63, -0.15, 0.95, 0.1, 0.6, { tint: mul(F.trimTint, 1.05), bottom: true }); }   // parapet piers
    }
  }

  // ------------------------------------------------------------ rooftops
  function parapet(x0, z0, x1, z1, y, ph, F) {
    const t = 0.3, m = F.glass ? 'metal_dark' : F.pier, tint = F.pierTint, c = F.glass ? 'steel' : 'stone_trim', ct = F.glass ? g(0.55) : g(0.8), e = 0.05, o = { tint };
    B.boxMM(m, x0, y, z0, x1, y + ph, z0 + t, o); B.boxMM(m, x0, y, z1 - t, x1, y + ph, z1, o); B.boxMM(m, x0, y, z0 + t, x0 + t, y + ph, z1 - t, o); B.boxMM(m, x1 - t, y, z0 + t, x1, y + ph, z1 - t, o);
    const y0 = y + ph, y1 = y0 + 0.08, k = { tint: ct, bottom: true };
    B.boxMM(c, x0 - e, y0, z0 - e, x1 + e, y1, z0 + t + e, k); B.boxMM(c, x0 - e, y0, z1 - t - e, x1 + e, y1, z1 + e, k); B.boxMM(c, x0 - e, y0, z0 + t + e, x0 + t + e, y1, z1 - t - e, k); B.boxMM(c, x1 - t - e, y0, z0 + t + e, x1 + e, y1, z1 - t - e, k);
  }
  // projecting cap ring just under the top of a tier
  function capRing(x0, z0, x1, z1, y, mat, tint, out = 0.2, hgt = 0.45) {
    const o = { tint, bottom: true }, a = y - hgt, b = y + 0.06;
    B.boxMM(mat, x0 - out, a, z0 - out, x1 + out, b, z0 + 0.04, o); B.boxMM(mat, x0 - out, a, z1 - 0.04, x1 + out, b, z1 + out, o);
    B.boxMM(mat, x0 - out, a, z0 + 0.04, x0 + 0.04, b, z1 - 0.04, o); B.boxMM(mat, x1 - 0.04, a, z0 + 0.04, x1 + out, b, z1 - 0.04, o);
  }
  // thin emissive line around a tier
  function glowRing(x0, z0, x1, z1, y, mat, th = 0.14) {
    const e = 0.06;
    B.boxMM(mat, x0 - e, y, z0 - e, x1 + e, y + th, z0); B.boxMM(mat, x0 - e, y, z1, x1 + e, y + th, z1 + e); B.boxMM(mat, x0 - e, y, z0, x0, y + th, z1); B.boxMM(mat, x1, y, z0, x1 + e, y + th, z1);
  }
  function hvac(x, z, y, r, yaw = 0) {
    const L = local(ctx, x, z, yaw, y), v = 0.75 + r() * 0.3;
    L.box('concrete', 0, 0.1, 0, 2.7, 0.2, 1.8, { tint: g(0.7) });
    L.box('galvanized', 0, 0.95, 0, 2.5, 1.5, 1.6, { tint: g(v), tintBottom: g(v * 0.6) });
    for (const dx of [-0.62, 0.62]) { L.geom('metal_dark', CYL, dx, 1.76, 0, 0.5, 0.12, 0.5); L.geom('interior', CYL, dx, 1.78, 0, 0.42, 0.1, 0.42); }
    for (const s of [-1, 1]) { L.box('metal_dark', 0, 1.0, s * 0.81, 1.9, 0.9, 0.03); for (let k = 0; k < 4; k++) L.box('galvanized', 0, 0.68 + k * 0.21, s * 0.83, 1.8, 0.04, 0.03, { tint: g(0.6) }); }
    L.box('metal_dark', 1.3, 0.6, 0.3, 0.12, 0.7, 0.4);
  }
  function roofVent(x, z, y, s = 1) {
    B.geom('galvanized', CYL, x, y + 0.35 * s, z, 0, 0.16 * s, 0.7 * s, 0.16 * s, 0, 0, g(0.8)); B.geom('galvanized', CONE, x, y + 0.8 * s, z, 0, 0.32 * s, 0.22 * s, 0.32 * s, 0, 0, g(0.65));
  }
  function dish(x, z, y, yaw, s = 0.6) {
    B.geom('metal_dark', CYL6, x, y + 0.45, z, 0, 0.035, 0.9, 0.035);
    B.geom('plastic_white', DISH, x, y + 0.95, z, yaw, s, s, s, 0.95, 0, g(0.7));
    B.box('metal_dark', x + Math.sin(yaw) * s * 0.55, y + 0.95 + s * 0.36, z + Math.cos(yaw) * s * 0.55, 0.03, 0.03, s * 0.9, yaw, { rx: -0.6 });
  }
  function bulkhead(x, z, y, dir, r) {
    const t = mul([1, 0.95, 0.9], 0.7 + r() * 0.25);
    B.box('brick', x, y + 1.4, z, 3.6, 2.8, 4.2, 0, { top: 'roof', tint: t, tintBottom: mul(t, 0.7) });
    B.box('stone_trim', x, y + 2.86, z, 3.8, 0.12, 4.4, 0, { tint: g(0.7), bottom: true });
    B.box('metal_grey', x - dir * 1.82, y + 1.05, z, 0.05, 2.1, 0.95, 0, { tint: g(0.6) });
    B.box('metal_dark', x - dir * 1.9, y + 2.38, z, 0.14, 0.1, 0.3); B.box('l_warm', x - dir * 1.9, y + 2.31, z, 0.1, 0.05, 0.22, 0, { bottom: true });
  }
  function redLights(x0, z0, x1, z1, y) { for (const x of [x0 + 0.2, x1 - 0.2]) for (const z of [z0 + 0.2, z1 - 0.2]) { B.box('metal_dark', x, y + 0.2, z, 0.08, 0.4, 0.08); B.box('l_red', x, y + 0.5, z, 0.22, 0.22, 0.22); } }
  // stepped, lit crown on a tower roof; returns the height of its top
  function crown(x0, z0, x1, z1, h, ch, style, r) {
    const F = FAM[style] || FAM.f_concrete, h1 = h + ch * 0.62, h2 = h + ch, xi = 2.2, zi = Math.max(0, Math.min(2.2, (z1 - z0) / 2 - 3.7));
    const X0 = x0 + xi, X1 = x1 - xi, Z0 = z0 + zi, Z1 = z1 - zi, lit = ['l_warm', 'l_white', 'n_cyan', 'n_blue', 'n_orange', 'l_warm'][(r() * 6) | 0];
    B.boxMM(style, x0, h, z0, x1, h1, z1, { top: 'roof' }); capRing(x0, z0, x1, z1, h1, F.trim, F.trimTint);
    B.boxMM(style, X0, h1, Z0, X1, h2, Z1, { top: 'roof' }); capRing(X0, Z0, X1, Z1, h2, F.trim, F.trimTint, 0.25, 0.6);
    glowRing(x0 - 0.2, z0 - 0.2, x1 + 0.2, z1 + 0.2, h1 - 0.62, lit); glowRing(X0 - 0.25, Z0 - 0.25, X1 + 0.25, Z1 + 0.25, h2 - 0.8, lit);
    // fins on the upper tier
    const n = Math.max(2, Math.round((Z1 - Z0) / 2.2));
    for (let i = 0; i <= n; i++) for (const x of [X0 - 0.12, X1 + 0.12]) B.box(F.pier, x, (h1 + h2) / 2 - 0.3, Z0 + (Z1 - Z0) * i / n, 0.24, h2 - h1 - 0.6, 0.12, 0, { tint: F.pierTint });
    return h2;
  }
  // thin radio whip with a red lamp, standing on the parapet
  function whip(x, z, y, hgt) {
    B.geom('metal_dark', CYL6, x, y + hgt / 2, z, 0, 0.035, hgt, 0.035); B.geom('metal_dark', CYL6, x, y + 0.5, z, 0, 0.07, 1, 0.07);
    B.box('l_red', x, y + hgt + 0.06, z, 0.12, 0.12, 0.12);
  }
  // parapet + plant for one building roof. o: { style, crown, side (+1 east / -1 west: which way the avenue lies), kit,
  // sign: material of an advertisement carried on a truss along the avenue edge }
  function roof(x0, z0, x1, z1, h, o = {}) {
    const F = FAM[o.style] || FAM.f_concrete, d = z1 - z0, r = rng(x0, z0, h), sd = o.side || 1;
    const front = sd > 0 ? x0 : x1, back = sd > 0 ? x1 : x0, dir = sd > 0 ? 1 : -1;         // dir: from the avenue edge towards the alley
    parapet(x0, z0, x1, z1, h, PARAPET_H, F);
    let top = h, tx0 = x0, tx1 = x1, tz0 = z0, tz1 = z1;
    if (o.crown) {
      top = crown(x0 + 3, z0 + 3, x1 - 3, z1 - 3, h, o.crown, o.style, r); tx0 = x0 + 5.2; tx1 = x1 - 5.2; tz0 = z0 + 3 + Math.max(0, Math.min(2.2, (d - 6) / 2 - 3.7)); tz1 = z0 + z1 - tz0;
      roofVent(front + dir * 1.5, z0 + 1.6, h); dish(front + dir * 1.2, z1 - 1.5, h, sd * HP + (r() - 0.5));
    } else if (o.kit !== false) {
      bulkhead(back - dir * 2.6, z0 + 2.8, h, dir, r);
      const n = d > 15 ? 2 : 1, z0u = z0 + d * (n === 1 ? 0.5 : 0.28);
      for (let i = 0; i < n; i++) hvac(front + dir * (o.sign ? 6.6 : 3.4), z0u + i * d * 0.44, h, r, r() < 0.5 ? 0 : HP);
      if (!o.sign) {
        B.box('galvanized', front + dir * 7.4, h + 0.75, z0u, 5.4, 0.45, 0.55, 0, { tint: g(0.85), tintBottom: g(0.6) });      // duct run
        B.box('galvanized', front + dir * 10.1, h + 0.5, z0u, 0.55, 1.0, 0.55, 0, { tint: g(0.8) });
      }
      roofVent(back - dir * 5.5, z1 - 2.4, h); roofVent(back - dir * 6.6, z1 - 2.1, h, 0.8); roofVent(front + dir * 1.4, z1 - 1.4, h, 1.2);
      dish(front + dir * 0.9, z0 + 1.6 + r() * 2, h + PARAPET_H - 0.5, sd * HP + (r() - 0.5) * 1.6); if (r() < 0.6) dish(front + dir * 1.1, z1 - 2.6, h + PARAPET_H - 0.5, sd * HP + (r() - 0.5) * 1.6, 0.45);
    }
    if (o.sign) {
      const sw = Math.min(11.5, d - 3.5), sh = Math.min(ROOF_SIGN_H, sw / 2.2), ry = sd > 0 ? -HP : HP, [cx, cy, cz] = trussSign(front + dir * 0.95, (z0 + z1) / 2, ry, h, sw, sh, 2.3);
      B.quad(o.sign, cx, cy, cz, sw, sh, ry);
    }
    whip(front + dir * 0.15, z0 + 0.4 + r() * 0.8, h + PARAPET_H, 4 + r() * 4); if (r() < 0.6) whip(front + dir * 0.15, z1 - 0.4 - r() * 0.8, h + PARAPET_H, 3 + r() * 3);
    if (top >= AVIATION_H) redLights(tx0, tz0, tx1, tz1, top);
  }

  // ------------------------------------------------------------ billboards
  // Structure behind / around one advertising face. (x, y, z) is the centre of the image as the map places it,
  // BB_GAP off the wall; the face is pushed a further `out` metres off the wall and the caller must draw the image
  // there: returns { led, out }. o: { led, dead, screen, catwalk, mounts, out, curve (bulge in m of a bowed screen) }
  function billboard(x, y, z, w, h, ry, o = {}) {
    const r = rng(x + y * 3.1, z, ry), led = o.led !== undefined ? o.led : r() < LED_SHARE, pick = r();
    const out = o.out !== undefined ? o.out : o.screen || o.curve ? BB_OUT[1] : BB_OUT[(pick * BB_OUT.length) | 0];
    const L = local(ctx, x + Math.sin(ry) * out, z + Math.cos(ry) * out, ry), hw = w / 2, hh = h / 2, top = y + hh, bot = y - hh;
    const fine = bot < BB_DETAIL_Y, wd = BB_GAP + out, cab = led ? BB_CAB_LED : 0.14, cb = -0.05 - cab;      // cb: back of the cabinet
    if (o.mounts !== false) {                       // steel that carries the face off the wall: posts, stand-offs, kickers, walers
      const sd = wd + cb, nm = Math.max(2, Math.round(w / 3.3));
      for (let i = 0; i < nm; i++) {
        const lx = -hw + (i + 0.5) * (w / nm);
        L.box('galvanized', lx, y, cb - 0.09, 0.14, h + 0.5, 0.18, { tint: STEEL_DK, bottom: true });
        if (sd > 0.2) for (const yy of [top - 0.25, bot + 0.25]) L.box('galvanized', lx, yy, cb - sd / 2, 0.1, 0.1, sd, { tint: STEEL_DK, bottom: true, skip: [2, 3] });
        if (sd > 0.5 && fine && h > 3) L.box('galvanized', lx, top - 0.8, cb - sd / 2, 0.07, 0.07, Math.hypot(sd, 1.1), { rx: -Math.atan2(1.1, sd), tint: STEEL_DK, bottom: true });
      }
      if (sd > 0.3) for (const yy of [y + hh * 0.5, y - hh * 0.5]) L.box('galvanized', 0, yy, cb - 0.23, w, 0.09, 0.09, { tint: STEEL_DK, bottom: true });
    }
    if (led) {
      const bz = o.screen || o.curve ? BB_BEZEL * 1.3 : BB_BEZEL, b = o.curve || 0, ur = w / (LED_MODULE * 4), vr = h / (LED_MODULE * 4);
      L.box('metal_dark', 0, y, -0.05 - cab / 2, w + bz * 2, h + bz * 2, cab, { skip: [2], bottom: true, tint: g(0.9) });
      for (const s of [-1, 1]) L.box('window_frame', s * (hw + bz / 2), y, 0, bz, h + bz * 2, 0.14, { bottom: true });
      if (b) {
        for (const yy of [top + bz, bot - bz]) L.geom('metal_dark', CRESCENT, 0, yy, 0, w + bz * 2, 1, b + 0.06);
        for (const yy of [top + bz / 2, bot - bz / 2]) L.geom('window_frame', ARC, 0, yy, 0, w + bz * 2, bz, b + 0.06);
        if (!o.dead) L.geom(ledGrid, arcGeo(ur, vr), 0, y, 0.02, w, h, b);
      } else {
        for (const yy of [top + bz / 2, bot - bz / 2]) L.box('window_frame', 0, yy, 0, w, bz, 0.14, { bottom: true });
        if (!o.dead) L.quad(ledGrid, 0, y, 0.015, w, h, 0, { uv: [0, 0, ur, vr] });
      }
    } else {
      const fw = BB_FRAME, lamp = o.dead ? 'led_dark' : 'l_warm';
      L.box('galvanized', 0, y, -0.05 - cab / 2, w + fw * 2, h + fw * 2, cab, { tint: STEEL_DK, skip: [2], bottom: true });
      for (const yy of [top + fw / 2, bot - fw / 2]) L.box('metal_dark', 0, yy, -0.02, w + fw * 2, fw, 0.16, { bottom: true, tint: g(1.2) });
      for (const s of [-1, 1]) L.box('metal_dark', s * (hw + fw / 2), y, -0.02, fw, h, 0.16, { tint: g(1.2) });
      if (fine) {                                                                    // lamp arms washing the board from above
        const nl = Math.min(6, Math.max(2, Math.round(w / 2.3)));
        for (let i = 0; i < nl; i++) {
          const lx = -hw + (i + 0.5) * (w / nl);
          L.box('metal_dark', lx, top + 0.42, 0.62, 0.05, 0.05, 1.45, { rx: -0.3, bottom: true });
          L.box('metal_dark', lx, top + 0.6, 1.33, 0.5, 0.1, 0.24, { rx: 0.6 });
          L.box(lamp, lx, top + 0.535, 1.3, 0.42, 0.03, 0.16, { rx: 0.6, bottom: true, skip: [4] });
        }
      } else {                                                                       // high boards: one continuous light trough
        for (const s of [-1, 1]) L.box('metal_dark', s * hw * 0.6, top + 0.37, 0.52, 0.06, 0.06, 1.2, { rx: -0.3, bottom: true });
        L.box('metal_dark', 0, top + 0.56, 1.08, w * 0.9, 0.12, 0.26, { bottom: true });
        L.box(lamp, 0, top + 0.49, 1.06, w * 0.86, 0.03, 0.16, { bottom: true, skip: [4] });
      }
    }
    if (fine && bot > 3.4 && o.catwalk !== false) {                                  // service catwalk under the face, bracketed off the wall
      const fr = led ? 0.5 : 0.8, cy = bot - (led ? 0.32 : 0.42), dep = wd + fr, zm = (fr - wd) / 2, nbk = Math.max(2, Math.round(w / 3)), cl = w + 0.5;
      L.box('tread_plate', 0, cy, zm, cl, 0.05, dep, { bottom: true, tint: g(0.75) });
      for (const lz of [fr - 0.04, -wd + 0.3]) L.box('metal_dark', 0, cy - 0.09, lz, cl, 0.14, 0.07, { bottom: true });
      for (let i = 0; i < nbk; i++) L.box('metal_dark', -hw + (i + 0.5) * (w / nbk), cy - 0.42, zm, 0.06, 0.06, Math.hypot(dep, 0.7), { rx: -Math.atan2(0.7, dep), bottom: true });
      if (!led) {
        const y0 = cy + 0.025, np = Math.max(2, Math.round(w / 2.4)), rh = 0.9;
        for (let i = 0; i <= np; i++) L.box('metal_grey', -cl / 2 + 0.02 + i * ((cl - 0.04) / np), y0 + rh / 2, fr - 0.04, 0.04, rh, 0.04);
        for (const yy of [rh * 0.5, rh]) L.box('metal_grey', 0, y0 + yy, fr - 0.04, cl, 0.04, 0.04, { bottom: true });
        for (const s of [-1, 1]) for (const yy of [rh * 0.5, rh]) L.box('metal_grey', s * (cl / 2 - 0.02), y0 + yy, fr / 2, 0.04, 0.04, fr, { bottom: true });
        L.box('metal_dark', 0, y0 + 0.06, fr - 0.01, cl, 0.12, 0.012);                // kick plate
      }
    }
    return { led, out };
  }
  // Roof-mounted truss carrying a sign face of w x h whose bottom edge is `leg` above the roof.
  // Returns the world position of the image centre: [x, y, z].
  function trussSign(x, z, ry, y0, w, h, leg = 2.2) {
    const L = local(ctx, x, z, ry), hw = w / 2, H = leg + h, n = Math.max(2, Math.round(w / 2.8)), sp = w / n, D = H * 0.42, sl = Math.hypot(D, H * 0.9), sa = Math.atan2(D, H * 0.9);
    for (let i = 0; i <= n; i++) {
      const lx = -hw + i * sp;
      L.box('metal_dark', lx, y0 + H / 2, -0.3, 0.16, H, 0.16);
      L.box('metal_dark', lx, y0 + H * 0.45, -0.3 - D / 2, 0.12, sl, 0.12, { rx: sa });
      L.box('concrete', lx, y0 + 0.15, -0.3 - D, 0.5, 0.3, 0.5); L.box('concrete', lx, y0 + 0.15, -0.3, 0.5, 0.3, 0.5);
      if (i < n) for (const s of [-1, 1]) L.box('metal_dark', lx + sp / 2, y0 + leg / 2, -0.3, Math.hypot(sp, leg), 0.08, 0.08, { rz: s * Math.atan2(leg, sp), bottom: true });
    }
    for (const yy of [leg, leg + h / 2, H]) L.box('metal_dark', 0, y0 + yy, -0.3, w + 0.16, 0.12, 0.12, { bottom: true });
    L.box('metal_dark', 0, y0 + H * 0.45, -0.3 - D / 2, w, 0.1, 0.1, { bottom: true });
    const cx = L.wx(0, 0.2), cz = L.wz(0, 0.2), cy = y0 + leg + h / 2;
    billboard(cx, cy, cz, w, h, ry, { led: true, catwalk: false, mounts: false, screen: true, out: 0 });
    if (y0 >= AVIATION_H - 12) for (const s of [-1, 1]) L.box('l_red', s * hw, y0 + H + 0.2, -0.3, 0.2, 0.2, 0.2);
    return [cx, cy, cz];
  }

  // ------------------------------------------------------------ the two wedge towers
  // relief for a tower whose box is x -6..6, z0..z1; prow at frontZ facing ry. storeMat lights the flank shop windows.
  function wedgeTower(z0, z1, h, style, frontZ, ry, storeMat) {
    const zc = (z0 + z1) / 2, len = z1 - z0, F = FAM[style] || FAM.f_dark;
    for (const s of [-1, 1]) {
      const fr = s * HP, L = local(ctx, s * 6, zc, fr);
      L.quad(storeMat, 0, 2.0, 0.03, len - 0.6, 3.4, 0, { uv: [0, 0, (len - 0.6) / 8, 1] });
      shopfront(s * 6, zc, len, fr, { style, noAwn: true, noLamps: true }); fascia(s * 6, zc, len, fr, null);
      bx(L, 'led_dark', 0, 5.75, 0.21, len + 0.9, 1.16, 0.42); bx(L, 'window_frame', 0, 6.36, 0.26, len + 1, 0.07, 0.52); bx(L, 'window_frame', 0, 5.14, 0.26, len + 1, 0.07, 0.52);   // ticker housing
      upper(s * 6, zc, len, fr, 6.45, h, style);
    }
    const P = local(ctx, 0, frontZ, ry);
    bx(P, 'led_dark', 0, 5.75, 0.21, 12.9, 1.16, 0.42); bx(P, 'window_frame', 0, 6.36, 0.26, 13, 0.07, 0.52); bx(P, 'window_frame', 0, 5.14, 0.26, 13, 0.07, 0.52);
    upper(0, frontZ, 12, ry, 6.45, h, style);
    parapet(-6, z0, 6, z1, h, 1.2, F);
    // steel pylons up both prow corners (they frame the bowed screens and carry the map's neon strips), tied back at each screen break
    const pnz = Math.cos(ry);
    for (const s of [-1, 1]) {
      B.box('metal_dark', s * 6.05, (6.5 + h + 3) / 2, frontZ + pnz * 0.05, 0.5, h + 3 - 6.5, 0.5, 0, { tint: g(1.25), tintBottom: g(0.8) });
      B.box('steel', s * 6.05, h + 3.1, frontZ + pnz * 0.05, 0.7, 0.2, 0.7, 0, { tint: g(0.6), bottom: true }); B.box('l_red', s * 6.05, h + 3.4, frontZ + pnz * 0.05, 0.25, 0.4, 0.25);
    }
    for (let y = 14; y < h; y += 9.3) B.box('metal_dark', 0, y, frontZ + pnz * 0.35, 12.6, 0.3, 0.5, 0, { bottom: true, tint: g(1.2) });
    // set-back penthouse and cap
    B.boxMM(style, -4, h, z0 + 2.5, 4, h + 4.5, z1 - 2.5, { top: 'roof' }); capRing(-4, z0 + 2.5, 4, z1 - 2.5, h + 4.5, F.trim, F.trimTint, 0.25, 0.5);
    redLights(-6, z0, 6, z1, h + 1.2);
    return h + 4.5;
  }
  // tapered mast carrying the illuminated ball; (x, z) on a roof at height y. The ball centre is 15.2 m up.
  function mastBall(x, y, z) {
    B.box('metal_dark', x, y + 0.6, z, 2.6, 1.2, 2.6, 0, { tint: g(1.3) });
    B.geom('metal_dark', MAST, x, y + 1.2 + 6.1, z, 0, 0.3, 12.2, 0.3);
    for (const yy of [3.5, 6.5, 9.5]) B.geom('steel', CYL, x, y + yy, z, 0, 0.3, 0.12, 0.3, 0, 0, g(0.5));
    for (const [dx, dz] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {                    // guy rods down to the pedestal corners
      const yaw = Math.atan2(dx, dz); B.box('steel', x + dx * 0.62, y + 3.6, z + dz * 0.62, 0.03, 5.1, 0.03, yaw, { rx: -0.35, tint: g(0.5) });
    }
    B.geom('l_white', BALL, x, y + 15.2, z, 0, 1.8, 1.8, 1.8);
    for (const [lat, mat] of [[0, 'n_cyan'], [0.62, 'n_cyan'], [-0.62, 'n_cyan']]) { const rr = 1.8 * Math.cos(lat) + 0.05; B.geom(mat, CYL, x, y + 15.2 + 1.8 * Math.sin(lat), z, 0, rr, 0.09, rr); }
    B.geom('metal_dark', CYL6, x, y + 17.5, z, 0, 0.05, 1.0, 0.05); B.box('blink_red', x, y + 18.1, z, 0.25, 0.25, 0.25);
  }

  // ------------------------------------------------------------ distant skyline
  function skyTower(x, z, w, d, h, style, blink, neon) {
    const r = rng(x, z, h), dist = Math.hypot(x, z), k = Math.max(SKY_FAR_TINT, 1 - Math.max(0, dist - 110) / 420), tint = [0.82 * k, 0.9 * k, k];
    const F = FAM[style] || FAM.f_concrete, dk = mul(tint, SKY_BAND_TINT * 2), lit = neon || (r() < 0.45 ? (r() < 0.6 ? 'l_warm' : 'l_white') : null);
    const box = (x0, y0, z0, x1, y1, z1) => B.boxMM(style, x0, y0, z0, x1, y1, z1, { top: 'roof', tint });
    const band = (cx, cz, bw, bd, y, bh = 2.4) => B.box('metal_dark', cx, y, cz, bw + 0.6, bh, bd + 0.6, 0, { tint: dk, bottom: true });      // louvred mechanical floor
    const glow = (cx, cz, bw, bd, y) => { if (lit) glowRing(cx - bw / 2 - 0.3, cz - bd / 2 - 0.3, cx + bw / 2 + 0.3, cz + bd / 2 + 0.3, y, lit, 0.45); };
    // corner buttresses: vertical shadow lines that still read at 200 m
    const ribs = (cx, cz, bw, bd, y0, y1) => { for (const sx of [-1, 1]) for (const sz of [-1, 1]) B.box(F.pier, cx + sx * (bw / 2 - 0.7), (y0 + y1) / 2, cz + sz * (bd / 2 - 0.7), 2.4, y1 - y0, 2.4, 0, { tint: mul(F.pierTint, k * 0.9) }); };
    const t = r(); let tw = w, td = d, tx = x, tz = z, spire = r() < 0.4, edge = 0;
    if (t < 0.2) {                  // wedding cake: two setbacks
      const h1 = h * (0.48 + r() * 0.14), h2 = h * (0.76 + r() * 0.1);
      box(x - w / 2, 0, z - d / 2, x + w / 2, h1, z + d / 2); box(x - w * 0.4, h1, z - d * 0.4, x + w * 0.4, h2, z + d * 0.4);
      tw = w * 0.56; td = d * 0.56; box(x - tw / 2, h2, z - td / 2, x + tw / 2, h, z + td / 2);
      ribs(x, z, w, d, 0, h1 + 2.5); band(x, z, w * 0.8, d * 0.8, h1 + 1.2); band(x, z, tw, td, h2 + 1.2); glow(x, z, tw, td, h - 1.2);
    } else if (t < 0.36) {          // art-deco ziggurat: five shrinking tiers under a needle
      let cw = w, cd = d, y = 0; const fr = [0.54, 0.16, 0.12, 0.1, 0.08];
      for (let i = 0; i < 5; i++) { const y1 = y + h * fr[i]; box(x - cw / 2, y, z - cd / 2, x + cw / 2, y1, z + cd / 2); if (i) band(x, z, cw, cd, y + 0.7, 1.4); if (i >= 2) glow(x, z, cw, cd, y1 - 0.7); y = y1; if (i < 4) { cw *= 0.78; cd *= 0.78; } }
      ribs(x, z, w, d, 0, h * 0.54 + 2); tw = cw; td = cd; spire = true;
    } else if (t < 0.5) {           // octagonal shaft with a drum and a cone
      const rad = Math.min(w, d) * 0.58, h1 = h * (0.78 + r() * 0.1), r2 = rad * 0.7, ch = h * 0.07;
      B.geom(style, prismGeo(8, rad, h1), x, 0, z, 0, 1, 1, 1, 0, 0, tint); B.geom(style, prismGeo(8, r2, h - h1), x, h1, z, 0, 1, 1, 1, 0, 0, tint);
      B.geom('metal_dark', prismGeo(8, rad + 0.5, 2.2), x, h1 - 1.6, z, 0, 1, 1, 1, 0, 0, dk); B.geom('metal_dark', prismGeo(8, rad + 0.4, 2), x, h1 * 0.5, z, 0, 1, 1, 1, 0, 0, dk);
      if (lit) B.geom(lit, prismGeo(8, r2 + 0.25, 0.5), x, h - 1, z);
      B.geom('roof', CONE, x, h + ch / 2, z, 0, r2, ch, r2, 0, 0, mul(tint, 1.5)); tw = td = 0.6; spire = true;
    } else if (t < 0.62) {          // slab with a taller offset core
      const hs = h * (0.8 + r() * 0.08); tx = x + (r() - 0.5) * w * 0.3; tw = w * 0.5; td = d * 0.62;
      box(x - w / 2, 0, z - d / 2, x + w / 2, hs, z + d / 2); box(tx - tw / 2, hs, z - td / 2, tx + tw / 2, h, z + td / 2);
      band(x, z, w, d, hs * 0.5); band(x, z, w, d, hs - 1.3); glow(tx, z, tw, td, h - 1.2);
    } else if (t < 0.74) {          // twin shafts on a podium
      const hp = h * 0.2, h2 = h * (0.66 + r() * 0.2);
      box(x - w / 2, 0, z - d / 2, x + w / 2, hp, z + d / 2);
      if (w >= d) { box(x - w / 2, hp, z - d * 0.42, x - w * 0.05, h, z + d * 0.42); box(x + w * 0.05, hp, z - d * 0.42, x + w / 2, h2, z + d * 0.42); tw = w * 0.45; td = d * 0.84; tx = x - w * 0.275; glow(x + w * 0.275, z, tw, td, h2 - 1.2); }
      else { box(x - w * 0.42, hp, z - d / 2, x + w * 0.42, h, z - d * 0.05); box(x - w * 0.42, hp, z + d * 0.05, x + w * 0.42, h2, z + d / 2); tw = w * 0.84; td = d * 0.45; tz = z - d * 0.275; glow(x, z + d * 0.275, tw, td, h2 - 1.2); }
      band(x, z, w, d, hp + 1.2); glow(tx, tz, tw, td, h - 1.2);
    } else if (t < 0.84) {          // shaft under a pyramid crown
      const hs = h * 0.88; box(x - w / 2, 0, z - d / 2, x + w / 2, hs, z + d / 2); ribs(x, z, w, d, 0, hs); band(x, z, w, d, hs - 1.3); glow(x, z, w, d, hs + 0.1);
      B.geom('roof', PYR, x, hs + (h - hs) / 2, z, 0, w * 0.96, h - hs, d * 0.96, 0, 0, mul(tint, 1.6)); tw = td = 0.6; spire = true;
    } else if (t < 0.93) {          // lean-to top: one sloping roof plane with a lit ridge
      const hs = h * (0.76 + r() * 0.08), fl = r() < 0.5 ? 0 : PI; box(x - w / 2, 0, z - d / 2, x + w / 2, hs, z + d / 2); band(x, z, w, d, hs * 0.55); band(x, z, w, d, hs - 1.3);
      B.geom('metal_dark', WEDGE, x, hs, z, fl, w, h - hs, d, 0, 0, mul(tint, 1.4)); edge = fl ? -1 : 1; tx = x + edge * (w / 2 - 0.6); tw = 1.2; td = d; spire = false;
      if (lit) B.box(lit, tx, h + 0.2, z, 0.5, 0.4, d);
    } else {                        // plain shaft with a mechanical cap
      const hs = h * 0.95; box(x - w / 2, 0, z - d / 2, x + w / 2, hs, z + d / 2); tw = w * 0.6; td = d * 0.6; box(x - tw / 2, hs, z - td / 2, x + tw / 2, h, z + td / 2);
      ribs(x, z, w, d, 0, hs); band(x, z, w, d, hs * 0.66); glow(x, z, w, d, hs - 1.4);
    }
    if (neon && tw > 1.5) B.box(neon, tx, h + 0.3, tz, tw + 0.3, 0.5, td + 0.3);
    let top = h + (neon ? 0.55 : 0);
    if (spire) { const sh = 8 + r() * 22; B.geom('metal_dark', MAST, tx, top + sh / 2, tz, 0, 0.9, sh, 0.9, 0, 0, tint); top += sh; }
    if (blink) B.box('blink_red', tx, top + 0.6, tz, 1, 1, 1);
    else if (r() < 0.5 && tw > 1) for (const s of [-1, 1]) B.box('l_red', tx + s * tw * 0.45, h + 0.6, tz + s * td * 0.45, 0.7, 0.7, 0.7);
  }
  // outer ring of towers so the horizon reads as a dense city sinking into the haze
  function farSkyline() {
    const r = seeded(0x5eed51), styles = ['f_dark', 'f_dark2', 'f_glass', 'f_glass2', 'f_concrete', 'f_stone'];
    for (let i = 0; i < SKY_FAR_N; i++) {
      const a = (i + r() * 0.8) / SKY_FAR_N * 6.2832, rad = 250 + r() * 90, x = Math.cos(a) * rad * 0.8, z = Math.sin(a) * rad * 1.12;
      const w = 22 + r() * 26, d = 22 + r() * 26, h = 70 + r() * r() * 190;
      skyTower(x, z, w, d, h, styles[(r() * styles.length) | 0], r() < 0.35, null);
    }
  }

  // ------------------------------------------------------------ the red steps
  // Visuals only; the 12 step colliders, the landing and the glass rails are added by the map.
  function redSteps() {
    const X = 4.6, Z0 = -46, RUN = 0.8, RISE = 0.35, N = 12, zb = -55.6, zt = -58.2, top = 4.2;
    for (let i = 0; i < N; i++) {
      const y = (i + 1) * RISE, za = Z0 - i * RUN, zc = za - RUN / 2;
      B.boxMM('red_steps', -X, 0, za - RUN, X, y, za, { tintBottom: g(0.55) });
      B.box('n_red', 0, y - 0.05, za + 0.006, X * 2 - 0.3, 0.03, 0.012, 0, { tint: g(STEP_GLOW_TINT) });        // LED line under the nosing
      B.box('steel', 0, y + 0.004, za - 0.03, X * 2, 0.008, 0.06, 0, { tint: g(0.7) });                        // nosing strip
      for (let x = -3.06; x < 3.1; x += 1.53) B.quad('window_frame', x, y + 0.003, zc - 0.03, 0.014, RUN - 0.06, 0, { rx: -HP });   // joints between glass panels
      for (const s of [-1, 1]) B.box('steel', s * (X + 0.012), y / 2, za - 0.05, 0.024, y, 0.07, 0, { tint: g(0.6) });  // fin clamps on the glass side walls
    }
    B.boxMM('red_steps', -X, 0, zt, X, top, zb, { tintBottom: g(0.5) });
    B.box('n_red', 0, top - 0.05, zb + 0.006, X * 2 - 0.3, 0.03, 0.012); B.box('steel', 0, top + 0.004, zb - 0.03, X * 2, 0.008, 0.06, 0, { tint: g(0.7) });
    for (let x = -3.06; x < 3.1; x += 1.53) B.quad('window_frame', x, top + 0.003, (zb + zt) / 2 - 0.03, 0.014, zb - zt - 0.1, 0, { rx: -HP });
    for (const s of [-1, 1]) for (const z of [zb - 0.9, zb - 1.8]) B.box('steel', s * (X + 0.012), top / 2, z, 0.024, top, 0.07, 0, { tint: g(0.6) });
    // stainless handrails riding on the glass balustrades (inside the rail colliders)
    const rail = (x0, z0, x1, z1) => { const len = Math.hypot(x1 - x0, z1 - z0), alongX = Math.abs(x1 - x0) > 0.1; B.geom('steel', CYL, (x0 + x1) / 2, top + 1.07, (z0 + z1) / 2, alongX ? 0 : HP, 0.028, len, 0.028, 0, HP); B.box('steel', (x0 + x1) / 2, top + 0.03, (z0 + z1) / 2, alongX ? len : 0.08, 0.06, alongX ? 0.08 : len, 0, { tint: g(0.7) }); };
    rail(-X, zt + 0.05, X, zt + 0.05); rail(-X + 0.05, zt, -X + 0.05, -53); rail(X - 0.05, zt, X - 0.05, -53);
    for (let x = -X + 0.05; x <= X; x += 1.5) B.box('steel', x, top + 0.53, zt + 0.05, 0.045, 1.06, 0.045, 0, { tint: g(0.75) });
    for (const s of [-1, 1]) for (let z = zt + 1.6; z < -53; z += 1.7) B.box('steel', s * (X - 0.05), top + 0.53, z, 0.045, 1.06, 0.045, 0, { tint: g(0.75) });
    // ticket booth front under the landing (faces north)
    const L = local(ctx, 0, zt, PI);
    bx(L, 'metal_dark', 0, 0.5, 0.03, 8.8, 1.0, 0.06, g(1.3), g(0.7));                       // base panel under the windows
    bx(L, 'steel', 0, 1.04, 0.11, 8.9, 0.05, 0.22, g(0.8));                                   // counter ledge
    for (let k = 0; k <= 6; k++) bx(L, 'window_frame', -4.2 + k * 1.4, 1.62, 0.05, 0.08, 1.12, 0.1);
    bx(L, 'window_frame', 0, 2.24, 0.06, 8.6, 0.12, 0.12);
    for (let k = 0; k < 6; k++) bx(L, 'steel', -3.5 + k * 1.4, 1.3, 0.035, 0.3, 0.16, 0.03, g(0.5));   // pay slots
    for (const s of [-1, 1]) bx(L, 'steel', s * 4.45, 2.0, 0.06, 0.3, 4.0, 0.12, g(0.55), g(0.35));
    L.box('window_frame', 0, 3.1, 0.02, 7.3, 1.7, 0.035, { skip: NOBACK });                    // sign cabinet
    L.box('metal_dark', 0, 4.06, 0.7, 9.2, 0.16, 1.4, { bottom: true });                       // canopy
    L.box('n_red', 0, 4.06, 1.41, 9.2, 0.06, 0.03);
    for (let k = 0; k < 6; k++) L.quad('l_warm', -3.5 + k * 1.4, 3.975, 0.75, 0.3, 0.3, 0, { rx: HP });
  }

  // ------------------------------------------------------------ alleys
  function ladder(L, lx, ya, yb, lz, mat = 'metal_dark') {
    for (const s of [-1, 1]) L.box(mat, lx + s * 0.2, (ya + yb) / 2, lz, 0.03, yb - ya, 0.03, { bottom: true });
    for (let y = ya + 0.15; y < yb; y += 0.3) L.box(mat, lx, y, lz, 0.4, 0.022, 0.022, { bottom: true });
  }
  // steel fire escape: landings every storey from y0, stairs between them, drop ladder that stops above head height
  function fireEscape(L, c, y0, n, fh, r, roofY) {
    const W = 3.2, D = 0.95, m = r() < 0.35 ? 'rust' : 'metal_dark', run = W - 1.1, sl = Math.hypot(run, fh), sa = Math.atan2(fh, run), ba = Math.atan2(0.6, D), bl = Math.hypot(D, 0.6);
    for (let k = 0; k < n; k++) {
      const y = y0 + k * fh;
      L.box('tread_plate', c, y, D / 2 + 0.02, W, 0.04, D, { bottom: true, tint: g(0.5) });
      for (const s of [-1, 1]) L.box(m, c + s * (W / 2 - 0.03), y - 0.32, D / 2, 0.05, 0.05, bl, { rx: -ba, bottom: true });
      for (const lx of [c - W / 2, c, c + W / 2]) L.box(m, lx, y + 0.52, D, 0.035, 1.0, 0.035);
      for (const yy of [0.52, 1.02]) { L.box(m, c, y + yy, D, W, 0.035, 0.035, { bottom: true }); for (const s of [-1, 1]) L.box(m, c + s * W / 2, y + yy, D / 2, 0.035, 0.035, D, { bottom: true }); }
      if (k < n - 1) {
        const dir = k % 2 ? 1 : -1;
        for (const lz of [0.14, 0.62]) L.box(m, c, y + fh / 2, lz, sl, 0.14, 0.03, { rz: dir * sa, bottom: true });
        for (let j = 0; j < 9; j++) { const t = (j + 0.5) / 9; L.box(m, c + dir * (t - 0.5) * run, y + t * fh, 0.38, 0.22, 0.025, 0.46, { bottom: true }); }
      }
    }
    ladder(L, c + W / 2 - 0.35, 2.7, y0, D - 0.12, m);
    const topY = y0 + (n - 1) * fh; if (roofY - topY < 6.5) ladder(L, c - W / 2 + 0.35, topY, roofY + 1.3, 0.12, m);
  }
  function serviceDoor(L, lx, r) {
    const col = [[0.5, 0.3, 0.22], [0.28, 0.4, 0.34], [0.45, 0.45, 0.48], [0.25, 0.3, 0.42]][(r() * 4) | 0];
    bx(L, 'metal_grey', lx, 1.04, 0.02, 0.94, 2.08, 0.04, col, mul(col, 0.55));
    for (const s of [-1, 1]) bx(L, 'window_frame', lx + s * 0.51, 1.07, 0.035, 0.08, 2.14, 0.07);
    bx(L, 'window_frame', lx, 2.18, 0.035, 1.1, 0.08, 0.07);
    bx(L, 'steel', lx + 0.36, 1.02, 0.06, 0.05, 0.16, 0.04, g(0.7));
    bx(L, 'metal_dark', lx, 2.48, 0.05, 0.26, 0.12, 0.1); L.box('l_warm', lx, 2.39, 0.09, 0.18, 0.07, 0.1, { bottom: true });   // bulkhead lamp
    L.quad('pool_warm', lx, 0.03, 1.7, 4.4, 4.4, 0, { rx: -HP });
  }
  function downpipe(L, lx, from, h, r) {
    const y0 = from + 0.22, t = g(0.55 + r() * 0.3);
    L.geom('galvanized', CYL6, lx, (y0 + h) / 2, 0.085, 0.055, h - y0, 0.055, 0, 0, 0, t);
    for (let y = y0 + 1.2; y < h; y += 3.2) bx(L, 'metal_dark', lx, y, 0.075, 0.18, 0.05, 0.15);
    if (!from) L.box('galvanized', lx, 0.16, 0.13, 0.11, 0.11, 0.2, { tint: t, rx: 0.5 });
    bx(L, 'galvanized', lx, h - 0.5, 0.11, 0.3, 0.3, 0.22, t);
  }
  function exhaust(L, lx, y0, h, r) {
    const t = g(0.6 + r() * 0.3), top = h + 1.6;
    L.box('galvanized', lx, (y0 + top) / 2, 0.22, 0.46, top - y0, 0.4, { skip: NOBACK, bottom: true, tint: t, tintBottom: mul(t, 0.6) });
    for (let y = y0 + 1.2; y < top; y += 2.4) bx(L, 'galvanized', lx, y, 0.225, 0.52, 0.05, 0.45, mul(t, 0.8));
    L.box('galvanized', lx, top + 0.14, 0.22, 0.64, 0.1, 0.58, { tint: mul(t, 0.7), bottom: true });
  }
  function acBox(L, lx, y, r) {
    const t = g(0.6 + r() * 0.35);
    L.box('galvanized', lx, y, 0.26, 0.78, 0.46, 0.52, { skip: NOBACK, bottom: true, tint: t, tintBottom: mul(t, 0.7) });
    L.box('interior', lx, y, 0.525, 0.58, 0.32, 0.012);
    for (const s of [-1, 1]) L.box('metal_dark', lx + s * 0.3, y - 0.36, 0.22, 0.03, 0.03, 0.52, { rx: -0.6, bottom: true });
  }
  // Service side of a building: plinth, back doors, roller doors, pipes, cable runs, AC boxes, ducts, a fire escape.
  // Below head height everything stays within 0.25 m of the wall.
  // o: { from: first usable height (open ground floor), avoid: [coordinates along the wall to keep clear at ground level], avoidHi: same for AC boxes }
  function alleyFacade(x, z, len, ry, h, style, o = {}) {
    const L = local(ctx, x, z, ry), r = rng(x * 1.3, z, h), hl = len / 2, from = o.from || 0, alongZ = Math.abs(Math.sin(ry)) > 0.5;
    const wpos = (lx) => alongZ ? L.wz(lx, 0) : L.wx(lx, 0), near = (list, lx, d) => !!list && list.some((a) => Math.abs(wpos(lx) - a) < d);
    upper(x, z, len, ry, from, h, style, { noBelt: true, plain: true });
    if (!from) bx(L, 'concrete', 0, 0.45, 0.02, len - 1.8, 0.9, 0.04, g(0.5), g(0.26));
    const slots = Math.max(1, Math.floor((len - 2.4) / 3.5)), sw = (len - 2.4) / slots, esc = h >= 13 && len >= 12 && r() < 0.8 ? Math.min(slots - 1, 1 + ((r() * Math.max(1, slots - 2)) | 0)) : -1;
    for (let i = 0; i < slots; i++) {
      const lx = -hl + 1.2 + (i + 0.5) * sw, t = r(), clear = !from && !near(o.avoid, lx, 2.6);
      if (i === esc) { const fh = 3.2; fireEscape(L, lx, Math.max(3.7, from + 0.6), Math.max(1, Math.min(6, Math.floor((h - 4.2) / fh))), fh, r, h); continue; }
      if (t < 0.2 && clear) serviceDoor(L, lx, r);
      else if (t < 0.32 && clear && sw > 3.3) { shutter(L, lx, 3.0, 3.0, r, 0.02); bx(L, 'window_frame', lx, 3.06, 0.04, 3.2, 0.12, 0.08); }
      else if (t < 0.52) downpipe(L, lx, from, h, r);
      else if (t < 0.62) exhaust(L, lx, Math.max(3.0, from + 0.4), h, r);
      for (let y = Math.max(4.3, from + 1.2); y < Math.min(h - 3, 21); y += 3.2) if (r() < 0.24 && !near(o.avoidHi, lx, 2.6)) acBox(L, lx + (r() - 0.5) * 1.2, y, r);
    }
    const cy = Math.max(3.3, from + 0.3);
    bx(L, 'rubber', 0, cy, 0.02, len - 2.2, 0.03, 0.04); bx(L, 'galvanized', 0, cy + 0.22, 0.025, len - 2.2, 0.045, 0.05, g(0.7));
    for (let lx = -hl + 3; lx < hl - 2; lx += 7.3) bx(L, 'metal_grey', lx, cy + 0.22, 0.05, 0.3, 0.36, 0.1, g(0.6));
  }
  // lidded dumpster, entirely inside its collider (x +-0.7, y 0..1.25, z +-1.15)
  function dumpster(x, z) {
    const L = local(ctx, x, z, 0), r = rng(x, z, 3), v = 0.55 + r() * 0.45, t = g(v), ajar = r() < 0.45 ? 0.28 : 0.06;
    L.box('p_green', 0, 0.62, 0, 1.3, 0.92, 2.2, { tint: t, tintBottom: mul(t, 0.45), bottom: true });
    L.box('p_green', 0, 1.1, 0, 1.4, 0.06, 2.3, { tint: mul(t, 1.1), bottom: true });
    for (const s of [-1, 1]) {
      for (const lz of [-0.72, 0, 0.72]) L.box('p_green', s * 0.665, 0.62, lz, 0.05, 0.86, 0.09, { tint: mul(t, 0.85) });
      L.box('metal_dark', s * 0.675, 0.78, 0.45, 0.04, 0.16, 0.5); L.box('metal_dark', s * 0.675, 0.78, -0.45, 0.04, 0.16, 0.5);       // fork pockets
      for (const lz of [-0.9, 0.9]) { L.geom('tire', CYL, s * 0.5, 0.08, lz, 0.08, 0.06, 0.08, 0, HP); L.box('metal_dark', s * 0.5, 0.15, lz, 0.1, 0.04, 0.12); }
    }
    L.box('plastic_black', 0, 1.17, -0.57, 1.36, 0.05, 1.12, { rz: 0.06, bottom: true }); L.box('plastic_black', 0, 1.17 + Math.sin(ajar) * 0.3, 0.57, 1.36, 0.05, 1.12, { rz: ajar, bottom: true });
    L.box('metal_dark', -0.68, 1.16, 0, 0.04, 0.05, 2.2);                                                                              // lid hinge bar
  }

  // ------------------------------------------------------------ entrances
  // bulb-studded theatre marquee: dresses the existing canopy box x0..x1, z0..z1, y0..y1 (front face at x1)
  function theatreMarquee(x0, x1, z0, z1, y0, y1) {
    let k = 0; const bulb = (x, y, z) => B.box(k++ % 3 === 0 ? 'blink_amber' : 'l_warm', x, y, z, 0.08, 0.08, 0.08, 0, { bottom: true });
    for (const y of [y0 + 0.07, y1 - 0.07]) {
      for (let z = z0 + 0.15; z < z1; z += 0.3) bulb(x1 + 0.04, y, z);
      for (let x = x0 + 0.3; x < x1; x += 0.3) { bulb(x, y, z0 - 0.04); bulb(x, y, z1 + 0.04); }
    }
    for (let x = x0 + 0.5; x < x1 - 0.2; x += 0.7) for (let z = z0 + 0.45; z < z1 - 0.2; z += 0.62) B.quad('l_warm', x, y0 - 0.012, z, 0.14, 0.14, 0, { rx: HP });   // soffit bulbs
    B.box('bronze', (x0 + x1) / 2, y0 - 0.005, (z0 + z1) / 2, x1 - x0 - 0.1, 0.01, z1 - z0 - 0.1, 0, { bottom: true, skip: [0, 1, 2, 3, 4], tint: g(0.5) });
    // stepped crest over the front edge
    B.boxMM('metal_dark', x1 - 0.6, y1, -3.4, x1, y1 + 0.55, 3.4, { tint: g(1.3) }); B.boxMM('metal_dark', x1 - 0.5, y1 + 0.55, -1.9, x1 - 0.1, y1 + 1.0, 1.9, { tint: g(1.3) });
    B.box('n_yellow', x1 + 0.02, y1 + 0.5, 0, 0.04, 0.05, 6.8); B.box('n_yellow', x1 - 0.08, y1 + 0.95, 0, 0.04, 0.05, 3.8);
    for (const z of [-3.4, 3.4]) B.box('n_yellow', x1 + 0.02, y1 + 0.27, z, 0.04, 0.5, 0.05);
    // tie rods back up to the facade
    const len = Math.hypot(x1 - x0 - 0.4, 2), a = -Math.atan2(2, x1 - x0 - 0.4);
    for (const z of [z0 + 0.6, z1 - 0.6]) B.box('steel', (x0 + x1 - 0.4) / 2, y1 + 1.0, z, len, 0.05, 0.05, 0, { rz: a, tint: g(0.5), bottom: true });
  }
  // streamlined chrome canopy over the diner door (door centre at x, z on a facade facing ry)
  function dinerCanopy(x, z, ry, w) {
    const L = local(ctx, x, z, ry);
    L.box('chrome', 0, 3.28, 0.75, w, 0.3, 1.5, { bottom: true, skip: NOBACK });
    L.geom('chrome', CYL, 0, 3.28, 1.5, 0.15, w, 0.15, 0, HP);
    for (const [yy, m] of [[3.38, 'n_pink'], [3.28, 'n_cyan'], [3.18, 'n_pink']]) { L.box(m, 0, yy, 1.655, w, 0.035, 0.035); for (const s of [-1, 1]) L.box(m, s * (w / 2 + 0.015), yy, 0.78, 0.035, 0.035, 1.5); }
    for (let lx = -w / 2 + 0.4; lx < w / 2; lx += 0.6) for (const lz of [0.45, 1.1]) L.quad('l_white', lx, 3.122, lz, 0.14, 0.14, 0, { rx: HP });
    L.quad('pool_white', 0, 0.165, 1.2, w + 2, 4.5, 0, { rx: -HP });
  }
  // blocky, pixel-edged canopy over the arcade door
  function arcadeCanopy(x, z, ry, w) {
    const L = local(ctx, x, z, ry), cols = ['n_green', 'n_pink', 'n_cyan', 'n_yellow', 'n_purple'], n = Math.round(w / 0.32), sw = w / n;
    L.box('metal_dark', 0, 3.18, 0.65, w, 0.22, 1.3, { bottom: true, skip: NOBACK });
    for (let i = 0; i < n; i++) L.box(cols[(i * 7) % cols.length], -w / 2 + (i + 0.5) * sw, 3.18 + ((i * 5) % 3 - 1) * 0.07, 1.32, sw * 0.8, 0.09, 0.04);
    for (let lx = -w / 2 + 0.5; lx < w / 2; lx += 1.0) L.quad('n_purple', lx, 3.065, 0.65, 0.5, 0.08, 0, { rx: HP });
  }

  // ------------------------------------------------------------ interiors
  // one ceiling light fitting; `lit` is the emissive material the room uses
  function fixture(kind, x, ih, z, lit) {
    if (kind === 'theatre') {                       // brass pendant with a glowing bowl
      B.geom('bronze', CYL6, x, ih - 0.42, z, 0, 0.02, 0.84, 0.02); B.geom('bronze', CYL, x, ih - 0.04, z, 0, 0.22, 0.08, 0.22);
      B.geom('bronze', CYL, x, ih - 0.86, z, 0, 0.6, 0.1, 0.6); B.geom(lit, CYL, x, ih - 0.92, z, 0, 0.52, 0.04, 0.52);
      for (let k = 0; k < 6; k++) { const a = k * 1.047; B.box(lit, x + Math.cos(a) * 0.6, ih - 0.76, z + Math.sin(a) * 0.6, 0.07, 0.12, 0.07); }
    } else if (kind === 'arcade') {                 // hanging twin neon tubes
      for (const dz of [-0.14, 0.14]) B.box(lit, x, ih - 0.6, z + dz, 1.8, 0.05, 0.05, 0, { bottom: true });
      B.box('metal_dark', x, ih - 0.52, z, 1.9, 0.06, 0.4); for (const dx of [-0.8, 0.8]) B.box('metal_dark', x + dx, ih - 0.26, z, 0.02, 0.5, 0.02);
    } else {                                        // surface troffer (diner) / tube batten (garage)
      const gar = kind === 'garage';
      B.box('metal_grey', x, ih - 0.05, z, gar ? 2.3 : 1.95, 0.1, gar ? 0.3 : 0.56, 0, { bottom: true, tint: g(0.7) });
      B.quad(lit, x, ih - 0.105, z, gar ? 2.2 : 1.8, gar ? 0.2 : 0.44, 0, { rx: HP });
    }
  }
  // beams, ducts and pipes under the slab of a room x0..x1, z0..z1 with clear height ih
  function ceiling(x0, z0, x1, z1, ih, kind) {
    const w = x1 - x0, d = z1 - z0, n = Math.max(2, Math.round(d / 5.4)), th = kind === 'theatre';
    const bm = th ? 'wood' : 'ceiling', bt = th ? [0.34, 0.21, 0.15] : kind === 'garage' ? g(1.5) : g(0.75), bh = 0.32;
    for (let i = 1; i < n; i++) { const z = z0 + d * i / n; B.boxMM(bm, x0 + 0.5, ih - bh, z - 0.16, x1 - 0.5, ih, z + 0.16, { bottom: true, tint: bt, skip: [4] }); }
    if (th) { const m = Math.max(2, Math.round(w / 5.4)); for (let i = 1; i < m; i++) { const x = x0 + w * i / m; B.boxMM(bm, x - 0.13, ih - bh + 0.06, z0 + 0.5, x + 0.13, ih, z1 - 0.5, { bottom: true, tint: mul(bt, 0.9), skip: [4] }); } }
    if (kind === 'diner' || kind === 'arcade') {
      const dx = x0 + w * 0.6, y = ih - 0.95;
      B.boxMM('galvanized', dx - 0.3, y, z0 + 0.6, dx + 0.3, y + 0.4, z1 - 0.6, { bottom: true, tint: g(0.85) });
      for (let z = z0 + 2; z < z1 - 1; z += 2.4) { B.boxMM('galvanized', dx - 0.33, y - 0.02, z - 0.03, dx + 0.33, y + 0.42, z + 0.03, { bottom: true, tint: g(0.65) }); for (const s of [-1, 1]) B.box('metal_dark', dx + s * 0.32, y + 0.48, z, 0.015, 0.95 - 0.02, 0.015); }
      for (let z = z0 + 3; z < z1 - 2; z += 4.8) B.box('metal_grey', dx, y - 0.03, z, 0.5, 0.06, 0.5, 0, { bottom: true, tint: g(0.6) });
    }
    if (kind === 'garage') {
      for (const f of [0.3, 0.62]) { const z = z0 + d * f; B.geom('plastic_red', CYL6, (x0 + x1) / 2, ih - 0.45, z, 0, 0.045, w - 0.6, 0.045, 0, HP, [0.55, 0.1, 0.1]); B.geom('galvanized', CYL6, (x0 + x1) / 2, ih - 0.4, z + 0.5, 0, 0.02, w - 0.6, 0.02, 0, HP, g(0.7)); }
    }
  }
  function posters(L, len, r, list, pw, ph, yc, top) {
    if (!adMat || len < pw + 1.4 || top < yc + ph / 2 + 0.3) return;
    const n = Math.max(1, Math.floor(len / (pw + 2.6)));
    for (let i = 0; i < n; i++) {
      const lx = -len / 2 + (i + 0.5) * len / n;
      bx(L, 'bronze', lx, yc, 0.015, pw + 0.12, ph + 0.12, 0.03, g(0.7));
      L.quad(adMat(list[(r() * list.length) | 0]), lx, yc, 0.036, pw, ph, 0, { tint: g(0.6) });
    }
  }
  // finishes on the room side(s) of one ground-level wall segment s..e along `axis` (see wallRun in the map)
  function wallFinish(kind, axis, fixed, s, e, top, t, outDir) {
    const len = e - s, c = (s + e) / 2; if (len < 0.6 || !kind) return;
    for (const d of outDir ? [-outDir] : [-1, 1]) {
      const fx = axis === 'z' ? fixed + d * t / 2 : c, fz = axis === 'z' ? c : fixed + d * t / 2, L = local(ctx, fx, fz, axis === 'z' ? (d > 0 ? HP : -HP) : (d > 0 ? 0 : PI)), r = rng(fx, fz, len);
      bx(L, 'metal_dark', 0, 0.05, 0.016, len, 0.1, 0.032);                                           // skirting
      if (kind === 'theatre') {
        bx(L, 'wood', 0, 0.6, 0.012, len, 1.0, 0.024, [0.42, 0.26, 0.18], [0.28, 0.17, 0.12]); bx(L, 'bronze', 0, 1.13, 0.022, len, 0.06, 0.044);
        if (top > 4) bx(L, 'bronze', 0, top - 0.1, 0.06, len, 0.2, 0.12, g(0.6));
        posters(L, len, r, [23, 16, 6, 0], 1.15, 2.05, 2.4, top);
      } else if (kind === 'diner') {
        bx(L, 'plastic_white', 0, 0.67, 0.01, len, 1.14, 0.02, g(0.75), g(0.55)); bx(L, 'chrome', 0, 1.27, 0.018, len, 0.05, 0.036);
        if (top > 3.2 && len > 2) L.box('n_pink', 0, top - 0.5, 0.035, len - 0.3, 0.035, 0.035);
        posters(L, len, r, [17, 5, 11], 1.9, 0.9, 2.35, top);
      } else if (kind === 'arcade') {
        bx(L, 'wall_dark', 0, 0.75, 0.01, len, 1.3, 0.02, g(1.3), g(0.7)); if (len > 1.2) L.box('n_cyan', 0, 1.44, 0.028, len - 0.2, 0.03, 0.03);
        posters(L, len, r, [22, 15, 21, 8], 1.5, 1.5, 2.6, top);
      }
    }
  }
  // shop counter inside its collider x0..x1, z0..z1, 0..h. kind: 'wood' | 'diner' | 'steel'
  function counter(x0, z0, x1, z1, h, kind) {
    const wood = kind === 'wood', din = kind === 'diner', bt = wood ? [0.45, 0.28, 0.2] : din ? g(0.9) : g(1.4), alongZ = z1 - z0 > x1 - x0, len = alongZ ? z1 - z0 : x1 - x0;
    B.boxMM('metal_dark', x0 + 0.07, 0, z0 + 0.07, x1 - 0.07, 0.1, z1 - 0.07, { skip: [4] });
    B.boxMM(wood ? 'wood' : din ? 'chrome' : 'metal_dark', x0 + 0.03, 0.1, z0 + 0.03, x1 - 0.03, h - 0.06, z1 - 0.03, { tint: bt, tintBottom: mul(bt, 0.7), skip: [4] });
    B.boxMM(wood ? 'stone_trim' : din ? 'plastic_white' : 'steel', x0, h - 0.06, z0, x1, h, z1, { bottom: true, tint: wood ? g(0.22) : g(0.82) });
    for (let a = 0.9; a < len - 0.3; a += 0.9) { if (alongZ) B.boxMM('metal_dark', x0 + 0.018, 0.12, z0 + a - 0.01, x1 - 0.018, h - 0.08, z0 + a + 0.01, { skip: [4] }); else B.boxMM('metal_dark', x0 + a - 0.01, 0.12, z0 + 0.018, x0 + a + 0.01, h - 0.08, z1 - 0.018, { skip: [4] }); }
    if (din) for (const y of [0.45, 0.6, 0.75]) B.boxMM('plastic_red', x0 + 0.012, y, z0 + 0.012, x1 - 0.012, y + 0.05, z1 - 0.012, { skip: [4], tint: [0.7, 0.12, 0.14] });
    if (wood) for (const [x, z, bw, bd] of alongZ ? [[x0 + 0.015, (z0 + z1) / 2, 0.03, len], [x1 - 0.015, (z0 + z1) / 2, 0.03, len]] : [[(x0 + x1) / 2, z0 + 0.015, len, 0.03], [(x0 + x1) / 2, z1 - 0.015, len, 0.03]]) B.box('bronze', x, 0.2, z, bw, 0.03, bd, 0, { bottom: true });
  }
  // lobby sofa inside its collider (long axis X); back = +1 puts the backrest on the +Z side
  function sofa(x0, z0, x1, z1, h, back) {
    const col = [0.42, 0.06, 0.08], zb = back > 0 ? z1 - 0.24 : z0, n = 3, cw = (x1 - x0 - 0.5) / n;
    B.boxMM('metal_dark', x0 + 0.06, 0, z0 + 0.06, x1 - 0.06, 0.1, z1 - 0.06, { skip: [4] });
    B.boxMM('plastic_red', x0, 0.1, z0, x1, 0.3, z1, { tint: mul(col, 0.75) });
    for (let i = 0; i < n; i++) B.boxMM('plastic_red', x0 + 0.26 + i * cw, 0.3, back > 0 ? z0 + 0.02 : z0 + 0.24, x0 + 0.24 + (i + 1) * cw, 0.44, back > 0 ? z1 - 0.24 : z1 - 0.02, { tint: col });
    B.boxMM('plastic_red', x0 + 0.25, 0.3, zb, x1 - 0.25, h, zb + 0.24, { tint: col, tintBottom: mul(col, 0.7) });
    for (const xa of [x0, x1 - 0.25]) B.boxMM('plastic_red', xa, 0.3, z0, xa + 0.25, 0.6, z1, { tint: mul(col, 0.9) });
  }
  // back-to-back diner bench inside its collider (long axis Z)
  function booth(x0, z0, x1, z1, h) {
    const xm = (x0 + x1) / 2, col = [0.6, 0.08, 0.1];
    B.boxMM('metal_dark', x0 + 0.04, 0, z0 + 0.04, x1 - 0.04, 0.12, z1 - 0.04, { skip: [4] });
    B.boxMM('plastic_red', x0, 0.12, z0, x1, 0.46, z1, { tint: mul(col, 0.8) });
    B.boxMM('plastic_red', xm - 0.09, 0.46, z0, xm + 0.09, h - 0.04, z1, { tint: col, tintBottom: mul(col, 0.75) });
    B.boxMM('chrome', xm - 0.11, h - 0.04, z0, xm + 0.11, h, z1, { bottom: true });
    for (let z = z0 + 0.55; z < z1 - 0.3; z += 0.55) B.boxMM('metal_dark', xm - 0.095, 0.48, z - 0.008, xm + 0.095, h - 0.05, z + 0.008, { skip: [4] });   // tufting seams
  }
  // stocked shop gondola inside its collider (long axis Z)
  function shelving(x0, z0, x1, z1, h) {
    const xm = (x0 + x1) / 2, r = rng(x0, z0, h), PAL = [[0.8, 0.2, 0.15], [0.9, 0.75, 0.2], [0.2, 0.45, 0.75], [0.25, 0.6, 0.3], [0.85, 0.85, 0.8], [0.8, 0.45, 0.15], [0.5, 0.25, 0.55]];
    B.boxMM('metal_dark', x0 + 0.02, 0, z0, x1 - 0.02, 0.14, z1);
    B.boxMM('metal_grey', xm - 0.02, 0.14, z0, xm + 0.02, h - 0.04, z1, { tint: g(0.6), skip: [4] });
    for (let k = 0; k <= 6; k++) { const z = z0 + 0.02 + (z1 - z0 - 0.04) * k / 6; B.boxMM('metal_dark', xm - 0.04, 0.14, z - 0.02, xm + 0.04, h - 0.04, z + 0.02, { skip: [4] }); }
    for (const y of [0.5, 0.92, 1.34, 1.76]) B.boxMM('plastic_white', x0, y, z0, x1, y + 0.03, z1, { bottom: true, tint: g(0.65) });
    B.boxMM('metal_dark', x0, h - 0.04, z0, x1, h, z1, { bottom: true });
    for (const y of [0.14, 0.53, 0.95, 1.37, 1.79]) for (const s of [-1, 1]) for (let z = z0 + 0.04; z < z1 - 0.3;) {
      const zb = Math.min(z1 - 0.04, z + 0.35 + r() * 0.75), ph = Math.min(0.16 + r() * 0.2, h - 0.06 - y), c = PAL[(r() * PAL.length) | 0], card = r() < 0.3;
      if (r() < 0.86) B.boxMM(card ? 'cardboard' : 'plastic_white', s < 0 ? x0 + 0.03 : xm + 0.03, y, z, s < 0 ? xm - 0.03 : x1 - 0.03, y + ph, zb - 0.03, { tint: mul(c, card ? 1.3 : 0.8) });
      z = zb;
    }
  }
  // refrigerated deli display case inside its collider (long axis X, customers on the -Z side)
  function deliCase(x0, z0, x1, z1, h) {
    B.boxMM('plastic_white', x0, 0, z0, x1, 0.5, z1, { tint: g(0.8), tintBottom: g(0.5), skip: [4] });
    B.boxMM('metal_dark', x0, 0.5, z0 + 0.04, x1, h - 0.05, z1, { skip: [4] });
    B.quad('store_cool', (x0 + x1) / 2, (0.45 + h) / 2, z0 + 0.015, x1 - x0 - 0.08, h - 0.6, PI, { uv: [0, 0.12, (x1 - x0) / 8, 0.42] });
    B.boxMM('steel', x0, h - 0.05, z0, x1, h, z1, { bottom: true, tint: g(0.8) });
    for (let x = x0; x <= x1 + 0.01; x += (x1 - x0) / 4) B.boxMM('steel', Math.max(x0, x - 0.02), 0.5, z0, Math.min(x1, x + 0.02), h - 0.05, z0 + 0.05, { tint: g(0.7), skip: [4] });
  }
  // arcade cabinet inside its collider (0.9 deep along the facing axis, 0.8 wide, 1.85 tall); dir = +1 faces +X
  function arcadeCab(cx, cz, dir, neon, screen, k) {
    const L = local(ctx, cx, cz, dir > 0 ? HP : -HP), art = [[0.7, 0.15, 0.5], [0.15, 0.5, 0.75], [0.8, 0.55, 0.1], [0.25, 0.65, 0.3], [0.55, 0.2, 0.75]][k % 5];
    L.box('metal_dark', 0, 0.46, -0.03, 0.74, 0.92, 0.84, { tint: g(1.2), tintBottom: g(0.7) });
    L.box('metal_dark', 0, 1.385, -0.15, 0.74, 0.93, 0.6, { tint: g(1.2) });
    L.box('plastic_black', 0, 0.975, 0.27, 0.74, 0.06, 0.36, { rx: 0.22 });
    L.geom('metal_grey', CYL6, -0.18, 1.04, 0.26, 0.012, 0.1, 0.012); L.geom('plastic_red', SPH, -0.18, 1.1, 0.26, 0.03, 0.03, 0.03);
    for (let b = 0; b < 3; b++) L.geom(['plastic_yellow', 'plastic_red', 'plastic_white'][b], CYL, 0.06 + b * 0.09, 0.985 - b * 0.004, 0.3 - (b % 2) * 0.05, 0.022, 0.03, 0.022);
    L.box('interior', 0, 1.36, 0.152, 0.66, 0.56, 0.01);
    L.quad(screen, 0, 1.36, 0.16, 0.58, 0.46, 0, { uv: [(k % 3) * 0.3, (k % 2) * 0.4, (k % 3) * 0.3 + 0.4, (k % 2) * 0.4 + 0.6] });
    L.box(neon, 0, 1.75, 0.155, 0.68, 0.14, 0.03);
    for (const s of [-1, 1]) L.box('plastic_white', s * 0.374, 0.95, -0.03, 0.008, 1.6, 0.7, { tint: art });
    L.box('steel', 0, 0.42, 0.392, 0.26, 0.3, 0.008, { tint: g(0.45) }); L.box('n_orange', 0, 0.5, 0.398, 0.05, 0.07, 0.004);
  }
  // box-office style booth inside its collider, service window on the -Z face
  function boxOffice(x0, z0, x1, z1, h) {
    const xm = (x0 + x1) / 2, col = [0.4, 0.25, 0.18];
    B.boxMM('wood', x0, 0, z0, x1, h, z1, { tint: col, tintBottom: mul(col, 0.7) });
    B.box('bronze', xm, h - 0.08, (z0 + z1) / 2, x1 - x0 + 0.04, 0.16, z1 - z0 + 0.04, 0, { bottom: true, tint: g(0.7) });
    B.box('bronze', xm, 0.9, z0 - 0.04, 2.6, 0.05, 0.1, 0, { bottom: true });                               // ticket ledge
    for (const s of [-1, 1]) B.box('bronze', xm + s * 1.24, 1.5, z0 - 0.045, 0.07, 1.3, 0.03);
    for (const y of [0.87, 2.13]) B.box('bronze', xm, y + (y > 1 ? 0 : 0.03), z0 - 0.045, 2.55, 0.07, 0.03);
    B.box('bronze', xm, 1.5, z0 - 0.05, 0.05, 1.2, 0.02);
  }
  function lobbyPillar(cx, cz, ih) {
    B.boxMM('stone_trim', cx - 0.45, 0, cz - 0.45, cx + 0.45, ih, cz + 0.45, { tint: [0.8, 0.74, 0.66], tintBottom: [0.58, 0.53, 0.48], skip: [4] });
    B.box('bronze', cx, 0.12, cz, 0.95, 0.24, 0.95, 0, { tint: g(0.7) }); B.box('bronze', cx, ih - 0.16, cz, 0.97, 0.32, 0.97, 0, { bottom: true, skip: [4], tint: g(0.7) });
  }
  // parking level dressing: beams, pipes, hazard bands on the columns, painted bays. px / pz = column centres.
  function garageFit(x0, z0, x1, z1, ih, px, pz) {
    ceiling(x0, z0, x1, z1, ih, 'garage');
    for (const x of px) for (const z of pz) { B.box('hazard_stripe', x, 0.65, z, 0.82, 1.1, 0.82, 0, { skip: [4] }); B.box('paint_yellow', x, 1.24, z, 0.815, 0.08, 0.815, 0, { skip: [4] }); }
    for (const xc of [-42, -29]) for (let z = z0 + 2.7; z < z1 - 1; z += 2.6) B.quad('paint_white', xc, 0.012, z, 5, 0.12, 0, { rx: -HP });
    for (const z of [z0 + 6, z1 - 6]) B.quad('paint_yellow', (x0 + x1) / 2, 0.012, z, x1 - x0 - 12, 0.12, 0, { rx: -HP });
  }

  return { ARC, mass, shopfront, fascia, signBox, glazedRun, portal, upper, parapet, roof, billboard, trussSign, wedgeTower, mastBall, skyTower, farSkyline, redSteps, shutter, doorLeaves, wallLamp,
    alleyFacade, fireEscape, dumpster, theatreMarquee, dinerCanopy, arcadeCanopy, fixture, ceiling, wallFinish, counter, sofa, booth, shelving, deliCase, arcadeCab, boxOffice, lobbyPillar, garageFit, FAM };
}
