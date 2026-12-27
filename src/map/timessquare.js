// TIMES SQUARE — the battlefield. A stylised, deserted "bowtie": two avenues flanking a pedestrian
// plaza, walled by towers plastered with (fictional) billboards, with cross streets, back alleys,
// enterable buildings and elevated positions. Builds visuals, colliders, nav grid and gameplay points.
import * as THREE from 'three';
import { Batch } from '../gfx/batch.js';
import { World } from '../core/world.js';
import { NavGrid } from '../core/nav.js';
import * as T from '../gfx/textures.js';
import { createMaterials } from './materials.js';
import * as P from './props.js';
import { addStreetDetail } from './streetdetail.js';
import { createArch } from './architecture.js';

const HP = Math.PI / 2, PI = Math.PI;
const AV0 = 5, AV1 = 19, SW = 25, BD = 46, AL = 54;
const STREETS = [[-70, -60], [-26, -16], [16, 26], [60, 70]];
const BLOCKS = [[-98, -70], [-60, -26], [-16, 16], [26, 60], [70, 98]];
const inStreet = (z, pad = 0) => STREETS.some(([a, b]) => z > a - pad && z < b + pad);
const streetEdge = (z) => STREETS.some(([a, b]) => Math.abs(z - a) < 0.1 || Math.abs(z - b) < 0.1);

// Original, fictional brands only.
const ADS = [
  { brand: 'NOVA-KOLA', tag: 'TASTE THE STARS', bg: ['#c00a1c', '#3a0308'], fg: '#ffffff', accent: '#ffd91a', graphic: 'bottle', shape: 'tall', glow: 'red' },
  { brand: 'KYRO 9', tag: 'THE PHONE THAT THINKS AHEAD', bg: ['#0a1e44', '#020611'], fg: '#eaf6ff', accent: '#18e0ff', graphic: 'phone', shape: 'tall', glow: 'cyan' },
  { brand: 'SKYLYNE AIR', tag: 'NEW YORK TO EVERYWHERE', bg: ['#0d58c4', '#06204a'], fg: '#ffffff', accent: '#dff1ff', graphic: 'plane', shape: 'wide', glow: 'blue', diag: true },
  { brand: 'MIDNIGHT', tag: 'THE MUSICAL  ·  NOW PLAYING', bg: ['#34105c', '#07020f'], fg: '#ffd9f4', accent: '#ff2d95', graphic: 'mask', font: 'serif', shape: 'square', glow: 'pink' },
  { brand: 'ZENIX CHRONO', tag: 'TIME, PERFECTED', bg: ['#101114', '#2a2c33'], fg: '#e9d9a8', accent: '#d9b45a', graphic: 'watch', font: 'serif', shape: 'square', glow: 'amber' },
  { brand: 'PIXEL PIZZA', tag: 'OPEN 24/7  ·  BY THE SLICE', bg: ['#ff7a1a', '#a02a05'], fg: '#fff7d6', accent: '#ffe14a', graphic: 'slice', shape: 'wide', glow: 'amber' },
  { brand: 'AURELIA', tag: 'BEAUTY IN BLOOM', bg: ['#ff8fc2', '#a0245c'], fg: '#ffffff', accent: '#fff0f6', graphic: 'drop', font: 'serif', shape: 'tall', glow: 'pink' },
  { brand: 'RYOT ENERGY', tag: 'UNLEASH THE VOLTAGE', bg: ['#123a09', '#020a01'], fg: '#b6ff3a', accent: '#39ff6a', graphic: 'bolt', shape: 'wide', glow: 'green' },
  { brand: 'ORBYT', tag: 'RUN PAST GRAVITY', bg: ['#f2f2f2', '#b9bcc4'], fg: '#101114', accent: '#ff3a1a', graphic: 'rings', shape: 'square', glow: 'white' },
  { brand: 'LUMEN HOTEL', tag: 'SLEEP ABOVE THE LIGHTS', bg: ['#24163f', '#05030c'], fg: '#ffe9b8', accent: '#ffb020', graphic: 'skyline', font: 'serif', shape: 'wide', glow: 'amber' },
  { brand: 'BROADLIGHT', tag: 'LIVE ON STAGE TONIGHT', bg: ['#5a0c0c', '#120202'], fg: '#ffe14a', accent: '#ffd91a', graphic: 'star', shape: 'square', glow: 'amber' },
  { brand: 'NEON NOODLE', tag: 'RAMEN  ·  BAO  ·  SAKE', bg: ['#07151c', '#020608'], fg: '#ff4fb0', accent: '#18e0ff', graphic: 'cup', shape: 'wide', glow: 'cyan' },
  { brand: 'VANTA EV', tag: 'SILENCE, ELECTRIFIED', bg: ['#050607', '#1b1d22'], fg: '#f2f4f8', accent: '#3a8cff', graphic: 'rings', shape: 'wide', glow: 'blue' },
  { brand: 'WORLD WIRE 24', tag: 'NEWS THAT NEVER SLEEPS', bg: ['#9a0f0f', '#2a0303'], fg: '#ffffff', accent: '#ffd91a', graphic: 'burst', font: 'mono', shape: 'wide', glow: 'red' },
  { brand: 'HALCYON BANK', tag: 'YOUR FUTURE, SECURED', bg: ['#0a443c', '#031311'], fg: '#d6fff4', accent: '#39ffca', graphic: 'skyline', shape: 'square', glow: 'green' },
  { brand: 'CRIMSON RECORDS', tag: 'TURN IT UP', bg: ['#200308', '#8a0c20'], fg: '#ffffff', accent: '#ff2d55', graphic: 'note', shape: 'square', glow: 'red', diag: true },
  { brand: 'LUNARA', tag: 'EAU DE NUIT', bg: ['#16102a', '#44307a'], fg: '#e8dcff', accent: '#b89cff', graphic: 'drop', font: 'serif', shape: 'tall', glow: 'purple' },
  { brand: 'STARLITE DINER', tag: 'BURGERS  ·  SHAKES  ·  PIE', bg: ['#0a305a', '#03101e'], fg: '#ffe14a', accent: '#ff4f6a', graphic: 'star', shape: 'wide', glow: 'blue' },
  { brand: 'EMBER COFFEE', tag: 'ROASTED AFTER DARK', bg: ['#34190a', '#0d0602'], fg: '#ffcf9a', accent: '#ff8a2a', graphic: 'cup', shape: 'square', glow: 'amber' },
  { brand: 'FROSTBYTE', tag: 'ICE CREAM, REBOOTED', bg: ['#9ae8ff', '#2a8ad0'], fg: '#ffffff', accent: '#ff6ad5', graphic: 'drop', shape: 'tall', glow: 'cyan' },
  { brand: 'NIMBUS+', tag: 'STREAM THE STORM', bg: ['#44108a', '#0d021e'], fg: '#ffffff', accent: '#c06dff', graphic: 'burst', shape: 'wide', glow: 'purple', diag: true },
  { brand: 'IRONWORKS GYM', tag: 'OPEN ALL NIGHT', bg: ['#1a1a1a', '#3a3a3a'], fg: '#ffd91a', accent: '#ff7a1a', graphic: 'bolt', shape: 'square', glow: 'amber' },
  { brand: 'GLITCH ARCADE', tag: 'INSERT COIN', bg: ['#16004a', '#000000'], fg: '#39ff6a', accent: '#ff2d95', graphic: 'star', font: 'mono', shape: 'square', glow: 'purple' },
  { brand: 'PHANTOM REVUE', tag: "THE BIGGEST SHOW IN TOWN", bg: ['#0a0a0a', '#3a2a05'], fg: '#ffd9a0', accent: '#ffb020', graphic: 'mask', font: 'serif', shape: 'tall', glow: 'amber' },
];
const SHOPS = [
  ['BIG APPLE GIFTS', '#ffe14a', '#7a0d12'], ['MIDTOWN DELI', '#eaffea', '#0d4a22'], ['LENS & LIGHT', '#18e0ff', '#06141c'], ['EMBER COFFEE', '#ffcf9a', '#2a1206', 'serif'],
  ['PIXEL PIZZA', '#fff7d6', '#b03a08'], ['NEON NOODLE', '#ff4fb0', '#07151c'], ['CITY SOUVENIRS', '#ffffff', '#0d3a8a'], ['42ND ST PHARMACY', '#39ff6a', '#04160a'],
  ['EMPIRE ELECTRONICS', '#ffd91a', '#101114'], ['BROADWAY BAGELS', '#fff0c8', '#5a3208', 'serif'], ['LUCKY 7 PAWN', '#ffd91a', '#5a0a0a'], ['STAGE DOOR BAR', '#ff2d95', '#12031c', 'script'],
  ['LIBERTY LUGGAGE', '#dff1ff', '#0a2a4a'], ['TICK-TOCK WATCHES', '#e9d9a8', '#151515', 'serif'], ['KARAOKE 88', '#18e0ff', '#2a0a4a'], ['SLICE HOUSE', '#ffe14a', '#8a1a0a'],
  ['MOONLIGHT BOOKS', '#e8dcff', '#16102a', 'serif'], ['HOTEL LUMEN', '#ffe9b8', '#1a1030', 'serif'], ['CRIMSON RECORDS', '#ffffff', '#7a0a1c'], ['FROSTBYTE', '#ffffff', '#2a8ad0'],
  ['ORBYT STORE', '#101114', '#e2e2e2'], ['KYRO STORE', '#18e0ff', '#020611'], ['CURTAIN CALL CAFE', '#ffd9a0', '#3a1206', 'script'], ['METRO NEWS', '#ffffff', '#8a0d0d'],
];
const STORE = ['store_warm', 'store_cool', 'store_pink'];
const NEON = ['n_pink', 'n_cyan', 'n_yellow', 'n_purple', 'n_orange', 'n_blue', 'n_green', 'n_red'];
const hdr = (hexColor, k) => new THREE.Color(hexColor).multiplyScalar(k);
const PROW_BULGE = 1.3;     // how far the bowed LED screens on the prow of the wedge towers swell out (m)
const ROOF_SIGNS = true;    // truss-mounted advertisements along the avenue edge of the flat roofs

export function buildTimesSquare(gfx, fx) {
  const M = createMaterials(), world = new World(), B = new Batch(M), R = T.seeded(20261212);
  const ctx = { B, W: world, R, fx, M, barrels: [] };
  const anim = { tickers: [], screens: [], time: 0, acc: 0 };
  const chestSpots = [];
  const dyn = (key, mat) => { M[key] = { mat, tile: 0, cast: false, receive: false }; return key; };
  const S = (mat, x0, y0, z0, x1, y1, z1, meta, opts) => P.solid(ctx, mat, x0, y0, z0, x1, y1, z1, meta, opts);
  const C = (x0, y0, z0, x1, y1, z1, meta) => world.add(x0, y0, z0, x1, y1, z1, meta);   // collider only: architecture.js draws the look
  const A = createArch(ctx, dyn, (i) => adMat(i));
  let nI = 0, sI = 0, shopI = 0, roofI = 3, roomKind = null, runStyle = 'f_concrete';   // roomKind: interior fit-out applied by wallRun() / shellTop()
  const ALLEY_CRATES = [-78, -8, 30, 56, 92], ALLEY_BINS = [-88, -52, -34, 10, 48, 82], ALLEY_SIGNS = [-46, -4, 38, 78];   // things parked against the alley walls (z, mirrored per side)
  // runStyle: facade family used to trim wallRun() exteriors
   const nextNeon = () => NEON[nI++ % NEON.length];

  // ---------------------------------------------------------------- signage helpers
  const byShape = { wide: [], square: [], tall: [] }, shapeI = { wide: 0, square: 0, tall: 0 }, adKeys = [];
  ADS.forEach((a, i) => byShape[a.shape].push(i));
  const adMat = (i) => {
    if (!adKeys[i]) { const a = ADS[i]; adKeys[i] = dyn('ad_' + i, new THREE.MeshBasicMaterial({ map: T.billboardTexture(a, a.shape === 'wide' ? 2.1 : a.shape === 'tall' ? 0.56 : 1), color: hdr(0xffffff, 1.3) })); }
    return adKeys[i];
  };
  function ad(x, y, z, w, h, ry, o = {}) {
    const asp = w / h, shape = asp > 1.5 ? 'wide' : asp < 0.75 ? 'tall' : 'square';
    const list = byShape[shape], i = o.ad !== undefined ? o.ad : list[shapeI[shape]++ % list.length];
    const nx = Math.sin(ry), nz = Math.cos(ry);
    // the structure decides how far this face stands off the wall; a bowed face (o.curve) is an arc instead of a quad
    const bb = A.billboard(x, y, z, w, h, ry, { led: o.mat || o.curve ? true : o.dead ? false : undefined, dead: o.dead, screen: !!o.mat, curve: o.curve });
    const px = x + nx * bb.out, pz = z + nz * bb.out, m = o.dead ? 'wall_dark' : (o.mat || adMat(i));
    if (o.curve) B.geom(m, A.ARC, px, y, pz, ry, w, h, o.curve); else B.quad(m, px, y, pz, w, h, ry);
    if (!o.dead && o.pool !== false && y - h / 2 < 9) {
      const side = Math.abs(nx) > 0.5;
      B.quad('pool_' + (o.glow || ADS[i].glow), x + nx * 9.5, 0.165, z + nz * 9.5, side ? 17 : w * 1.25, side ? w * 1.25 : 17, 0, { rx: -HP });
    }
  }
  // fills a facade (plane at x,z with outward yaw ry, length len) with stacked billboards
  function adWall(x, z, len, y0, y1, ry) {
    let y = y0, first = true; const tx = Math.cos(ry), tz = -Math.sin(ry);
    while (y + 4 <= y1) {
      const rowH = Math.min(y1 - y, 4.6 + Math.floor(R() * 3) * 1.9);
      const cols = len > 26 ? 3 : len > 14 && R() > 0.3 ? 2 : 1; const usable = len - 1.2;
      const ws = cols === 1 ? [1] : cols === 2 ? (() => { const r = 0.36 + R() * 0.28; return [r, 1 - r]; })() : [0.3, 0.4, 0.3];
      let off = -usable / 2;
      for (const f of ws) { const w = usable * f; const c = off + w / 2; ad(x + tx * c, y + rowH / 2, z + tz * c, w - 0.7, rowH, ry, { pool: first, dead: R() < 0.07 }); off += w; }
      y += rowH + 0.75; first = false;
    }
  }
  function shopSign(x, y, z, w, h, ry) {
    const k = shopI % SHOPS.length, s = SHOPS[k], key = 'sign_' + k;
    if (!M[key]) dyn(key, new THREE.MeshBasicMaterial({ map: T.signTexture(s[0], s[1], s[2], { font: s[3] || 'impact' }), color: hdr(0xffffff, 1.25) }));
    shopI++; B.quad(key, x, y, z, w, h, ry);
  }
  function signBand(x, z, len, ry) {
    const nx = Math.sin(ry), nz = Math.cos(ry), tx = Math.cos(ry), tz = -Math.sin(ry);
    A.fascia(x, z, len, ry, nextNeon());
    const n = Math.max(1, Math.round(len / 9)), seg = len / n;
    for (let i = 0; i < n; i++) { const o = -len / 2 + seg * (i + 0.5), w = Math.min(seg - 1.2, 7); A.signBox(x + tx * o, 4.45, z + tz * o, w, 0.8, ry); shopSign(x + nx * 0.42 + tx * o, 4.45, z + nz * 0.42 + tz * o, w, 0.8, ry); }
  }
  function shopFront(x, z, len, ry, o) {
    const nx = Math.sin(ry), nz = Math.cos(ry);
    B.quad(STORE[sI++ % 3], x + nx * 0.03, 2.0, z + nz * 0.03, len - 0.6, 3.4, ry, { uv: [0, 0, (len - 0.6) / 8, 1] });
    A.shopfront(x, z, len, ry, o);
    signBand(x, z, len, ry);
  }
  // wall along an axis with door / window gaps. axis 'z': wall at x=fixed running along z. doors: [{at,w,h,sill}]
  function wallRun(axis, fixed, a0, a1, y0, y1, doors = [], outDir = 0, extMat = null, mat = 'wall_int', t = 0.5) {
    const segs = []; let cur = a0;
    for (const d of doors.slice().sort((p, q) => p.at - q.at)) {
      const s = d.at - d.w / 2, e = d.at + d.w / 2, top = y0 + (d.h || 3);
      if (s > cur) segs.push([cur, s, y0, y1]);
      if (top < y1) segs.push([s, e, top, y1]);
      if (d.sill) segs.push([s, e, y0, y0 + d.sill]);
      cur = e;
    }
    if (cur < a1) segs.push([cur, a1, y0, y1]);
    for (const [s, e, ya, yb] of segs) {
      if (axis === 'z') S(mat, fixed - t / 2, ya, s, fixed + t / 2, yb, e, { mat: 'concrete' }, { bottom: ya > 0 });
      else S(mat, s, ya, fixed - t / 2, e, yb, fixed + t / 2, { mat: 'concrete' }, { bottom: ya > 0 });
      if (roomKind && ya === 0) A.wallFinish(roomKind, axis, fixed, s, e, yb, t, outDir);
      if (extMat && ya === 0 && e - s > 1.2) {
        const h = Math.min(3.4, yb - 0.6), c = (s + e) / 2;
        if (axis === 'z') { B.quad(extMat, fixed + outDir * (t / 2 + 0.02), 0.3 + h / 2, c, e - s - 0.3, h, outDir > 0 ? HP : -HP, { uv: [0, 0, (e - s) / 8, 1] }); if (h > 3.3) A.glazedRun(fixed + outDir * t / 2, c, e - s, outDir > 0 ? HP : -HP, runStyle); }
        else { B.quad(extMat, c, 0.3 + h / 2, fixed + outDir * (t / 2 + 0.02), e - s - 0.3, h, outDir > 0 ? 0 : PI, { uv: [0, 0, (e - s) / 8, 1] }); if (h > 3.3) A.glazedRun(c, fixed + outDir * t / 2, e - s, outDir > 0 ? 0 : PI, runStyle); }
      }
    }
    for (const d of doors) A.portal(axis, fixed, d.at - d.w / 2, d.at + d.w / 2, y0 + (d.sill || 0), Math.min(y1, y0 + (d.h || 3)), t);
  }
  // upper mass, ceiling, floor and ceiling lights of an enterable building
  function shellTop(x0, z0, x1, z1, ih, h, style, o = {}) {
    C(x0, ih, z0, x1, h, z1, { mat: 'concrete' }); A.mass(x0, ih, z0, x1, h, z1, style);
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
    B.quad('ceiling', cx, ih - 0.01, cz, x1 - x0, z1 - z0, 0, { rx: HP });
    B.quad(o.floor || 'floor', cx, 0.02, cz, x1 - x0 - 0.9, z1 - z0 - 0.9, 0, { rx: -HP });
    for (let x = x0 + 4; x < x1 - 2; x += 6.5) for (let z = z0 + 4; z < z1 - 2; z += 6) {
      A.fixture(roomKind, x, ih, z, o.light || 'l_warm'); B.quad(o.pool || 'pool_warm', x, 0.05, z, 8, 8, 0, { rx: -HP });
    }
    if (roomKind) A.ceiling(x0, z0, x1, z1, ih, roomKind);
  }
  function building(side, z0, z1, h, style, o = {}) {
    const xa = side < 0 ? -BD : SW, xb = side < 0 ? -SW : BD, zc = (z0 + z1) / 2, len = z1 - z0, fxp = side * SW, ry = side < 0 ? HP : -HP, out = -side;
    if (!o.hollow) {
      C(xa, 0, z0, xb, h, z1, { mat: 'concrete' }); A.mass(xa, 0, z0, xb, h, z1, style);
      const shed = len === 16 && Math.abs(zc) === 34;   // the two fronts under the sidewalk sheds: nothing may poke through the deck
      shopFront(fxp, zc, len, ry, { style, ground: 0.14, noAwn: shed, noLamps: shed });
      if (streetEdge(z0)) shopFront(side * 35.5, z0, 21, PI, { style, ground: 0 });
      if (streetEdge(z1)) shopFront(side * 35.5, z1, 21, 0, { style, ground: 0 });
    } else if (!o.noBand) signBand(fxp, zc, len, ry);
    const base = o.base || 5;
    A.upper(fxp, zc, len, ry, base, h, style);
    if (streetEdge(z0)) A.upper(side * 35.5, z0, 21, PI, base, h, style);
    if (streetEdge(z1)) A.upper(side * 35.5, z1, 21, 0, base, h, style);
    A.roof(xa, z0, xb, z1, h, { style, crown: o.crown, side, sign: ROOF_SIGNS && !o.crown ? adMat(byShape.wide[roofI++ % byShape.wide.length]) : null });
    adWall(fxp + out * 0.48, zc, len, o.adFrom || 6.2, Math.min(h - 1.5, o.adTo || 38), ry);
    if (streetEdge(z0) && h > 16) adWall(side * 35.5, z0 - 0.48, 21, 6.2, Math.min(h - 2, 22), PI);
    if (streetEdge(z1) && h > 16) adWall(side * 35.5, z1 + 0.48, 21, 6.2, Math.min(h - 2, 22), 0);
    A.alleyFacade(side * BD, zc, len, side > 0 ? HP : -HP, h, style, { from: o.hollow ? base : 0, avoid: ALLEY_CRATES.map((v) => v * side) });   // service side on the back alley
    const top = h + (o.crown || 0);
    B.box(nextNeon(), fxp + out * 0.08, h + 0.6, zc, 0.1, 0.1, len - 0.8); // roofline neon on the parapet face
    if (o.tank) P.waterTank(ctx, side * 38, top, zc);
    if (o.antenna) P.antenna(ctx, side * 34, top, zc + 3, o.antenna);
  }

  // ---------------------------------------------------------------- ground
  B.quad('asphalt', 0, 0, 0, 260, 460, 0, { rx: -HP, uv: [0, 0, 32.5, 57.5] });
  for (const [za, zb] of BLOCKS) {
    for (const s of [-1, 1]) S('sidewalk', s < 0 ? -SW : AV1, 0, za, s < 0 ? -AV1 : SW, 0.14, zb, { mat: 'concrete', floor: true });
    const tower = za === -98 || za === 70;
    S('plaza', tower ? -7.5 : -AV0, 0, za, tower ? 7.5 : AV0, 0.14, zb, { mat: 'concrete', floor: true });
  }
  // lane dashes, crosswalks, stop lines
  for (const s of [-1, 1]) for (const lx of [8.5, 12, 15.5]) for (let z = -96; z < 96; z += 9) if (!inStreet(z, 4) && !inStreet(z + 3, 4)) B.quad('paint_white', s * lx, 0.012, z + 1.5, 0.16, 3, 0, { rx: -HP });
  for (const [za, zb] of STREETS) for (const s of [-1, 1]) for (const zz of [za - 2.2, zb + 2.2]) for (let x = AV0 + 0.9; x < AV1; x += 1.3) B.quad('paint_white', s * x, 0.012, zz, 0.6, 3, 0, { rx: -HP });
  for (const [za, zb] of STREETS) { const zc = (za + zb) / 2; for (const s of [-1, 1]) for (let x = 27; x < 45; x += 6) B.quad('paint_yellow', s * x, 0.012, zc, 3, 0.16, 0, { rx: -HP }); }

  // ---------------------------------------------------------------- buildings: west side
  building(-1, -98, -84, 46, 'f_dark', { crown: 8, antenna: 12 });
  building(-1, -84, -70, 30, 'f_brick', { tank: true });
  building(-1, -60, -42, 58, 'f_glass', { crown: 6 });
  building(-1, -42, -26, 36, 'f_concrete', { adFrom: 9 });
  building(-1, 44, 60, 66, 'f_dark2', { crown: 10, antenna: 16 });
  building(-1, 70, 84, 40, 'f_glass2');
  building(-1, 84, 98, 28, 'f_brick', { tank: true });
  // east side
  building(1, -98, -82, 52, 'f_glass', { crown: 8 });
  building(1, -82, -70, 26, 'f_stone', { tank: true });
  building(1, -44, -26, 72, 'f_dark', { crown: 12, antenna: 18 });
  building(1, 26, 42, 48, 'f_glass2', { adFrom: 9, crown: 5 });
  building(1, 42, 60, 34, 'f_stone', { tank: true });
  building(1, 70, 86, 60, 'f_dark2', { crown: 9, antenna: 14 });
  building(1, 86, 98, 24, 'f_concrete');

  // --- BROADLIGHT THEATRE (west, centre block): lobby links the avenue, both cross streets and the alley
  {
    const x0 = -BD, x1 = -SW, z0 = -16, z1 = 16, ih = 5; runStyle = 'f_stone'; roomKind = 'theatre';
    wallRun('z', x1 - 0.25, z0, z1, 0, ih, [{ at: 0, w: 7, h: 3.5 }], 1, 'store_warm');
    wallRun('z', x0 + 0.25, z0, z1, 0, ih, [{ at: -8, w: 3 }], -1);
    wallRun('x', z0 + 0.25, x0 + 0.5, x1 - 0.5, 0, ih, [{ at: -36, w: 3 }], -1, 'store_pink');
    wallRun('x', z1 - 0.25, x0 + 0.5, x1 - 0.5, 0, ih, [{ at: -32, w: 3 }], 1, 'store_warm');
    shellTop(x0, z0, x1, z1, ih, 34, 'f_stone', { floor: 'carpet' });
    building(-1, z0, z1, 34, 'f_stone', { hollow: true, adFrom: 9, crown: 5 });
    for (const cx of [-32, -39.5]) for (const cz of [-7, 7]) { C(cx - 0.45, 0, cz - 0.45, cx + 0.45, ih, cz + 0.45, { mat: 'concrete', cover: true }); A.lobbyPillar(cx, cz, ih); }
    C(-44.6, 0, -3, -43.2, 1.15, 7, { mat: 'wood', cover: true }); A.counter(-44.6, -3, -43.2, 7, 1.15, 'wood'); B.box('n_yellow', -43.15, 1.0, 2, 0.05, 0.08, 9.6);       // concession counter
    C(-30.5, 0, 9.5, -27.5, 2.5, 12.5, { mat: 'wood', cover: true }); A.boxOffice(-30.5, 9.5, -27.5, 12.5, 2.5); B.box('store_warm', -29, 1.5, 9.47, 2.4, 1.2, 0.04);   // box office
    for (const cz of [-12, 12]) { C(-37.5, 0, cz - 0.5, -33.5, 0.75, cz + 0.5, { mat: 'wood', cover: true }); A.sofa(-37.5, cz - 0.5, -33.5, cz + 0.5, 0.75, cz > 0 ? 1 : -1); }           // sofas
    // marquee over the pavement
    S('metal_dark', -SW, 4.3, -9, -19.4, 5.6, 9, { mat: 'metal' }, { bottom: true }); A.theatreMarquee(-SW, -19.4, -9, 9, 4.3, 5.6);
    const mk = dyn('sign_marquee', new THREE.MeshBasicMaterial({ map: T.signTexture('BROADLIGHT THEATRE', '#ffe14a', '#3a0606', { bulbs: true, w: 1024, h: 128 }), color: hdr(0xffffff, 1.4) }));
    B.quad(mk, -19.37, 4.95, 0, 17.6, 1.2, HP);
    const mk2 = dyn('sign_marquee2', new THREE.MeshBasicMaterial({ map: T.signTexture('NOW SHOWING', '#ffffff', '#3a0606', { bulbs: true, w: 512, h: 128 }), color: hdr(0xffffff, 1.3) }));
    B.quad(mk2, -22.2, 4.95, 9.03, 5.4, 1.2, 0); B.quad(mk2, -22.2, 4.95, -9.03, 5.4, 1.2, PI);
    for (let z = -7.5; z <= 7.5; z += 2.5) for (const x of [-23.6, -21]) B.quad('l_warm', x, 4.28, z, 0.5, 0.5, 0, { rx: HP });
    B.quad('pool_warm', -22, 0.165, 0, 9, 20, 0, { rx: -HP }); B.quad('pool_amber', -13, 0.165, 0, 14, 20, 0, { rx: -HP });
  }
  // --- STARLITE DINER + DELI (east, centre block)
  {
    const x0 = SW, x1 = BD, z0 = -16, z1 = 16, ih = 4.4; runStyle = 'f_concrete'; roomKind = 'diner';
    wallRun('z', x0 + 0.25, z0, z1, 0, ih, [{ at: -6, w: 4 }, { at: 9, w: 3 }], -1, 'store_cool');
    wallRun('z', x1 - 0.25, z0, z1, 0, ih, [{ at: 4, w: 3 }], 1);
    wallRun('x', z0 + 0.25, x0 + 0.5, x1 - 0.5, 0, ih, [{ at: 40, w: 3 }], -1, 'store_cool');
    wallRun('x', z1 - 0.25, x0 + 0.5, x1 - 0.5, 0, ih, [{ at: 36, w: 3 }], 1, 'store_warm');
    wallRun('x', 2, x0 + 0.5, 40.5, 0, ih, [{ at: 33.5, w: 2.8 }]);
    shellTop(x0, z0, x1, z1, ih, 30, 'f_concrete', { light: 'l_white', pool: 'pool_white' });
    building(1, z0, z1, 30, 'f_concrete', { hollow: true, adFrom: 9 });
    C(30, 0, -13, 31, 1.15, -4, { mat: 'metal', cover: true }); A.counter(30, -13, 31, -4, 1.15, 'diner'); B.box('n_pink', 30.5, 1.17, -8.5, 1.02, 0.05, 9.02);
    for (const bx of [34, 37.2, 40.4]) { C(bx - 0.3, 0, -15.4, bx + 0.3, 1.25, -13.2, { mat: 'wood', cover: true }); A.booth(bx - 0.3, -15.4, bx + 0.3, -13.2, 1.25); B.box('chrome', bx + 1.3, 0.76, -14.3, 1.2, 0.06, 1.6); }
    S('wall_int', 41.2, 0, -8.5, 45.5, ih, -2.5, { mat: 'concrete' });
    for (const sx of [29.5, 33.5]) { C(sx - 0.3, 0, 5.5, sx + 0.3, 2.1, 13, { mat: 'metal', cover: true }); A.shelving(sx - 0.3, 5.5, sx + 0.3, 13, 2.1); }
    C(38, 0, 11.5, 44, 1.1, 12.3, { mat: 'metal', cover: true }); A.deliCase(38, 11.5, 44, 12.3, 1.1);
    const dk = dyn('sign_diner', new THREE.MeshBasicMaterial({ map: T.signTexture('STARLITE DINER', '#ff4f8a', '#041226', { font: 'script', w: 1024, h: 160 }), color: hdr(0xffffff, 1.5) }));
    B.quad(dk, SW - 0.5, 6.6, -6, 11, 1.9, -HP); B.box('n_cyan', SW - 0.45, 5.5, -6, 0.08, 0.08, 11.4); B.box('n_cyan', SW - 0.45, 7.7, -6, 0.08, 0.08, 11.4);
    B.quad('pool_pink', 14, 0.165, -6, 17, 13, 0, { rx: -HP });
    A.dinerCanopy(SW, -6, -HP, 5);
  }
  // --- GLITCH ARCADE (east, block 2): double-height hall, mezzanine sniper window over the avenue
  {
    const x0 = SW, x1 = BD, z0 = -60, z1 = -44, ih = 7.6; runStyle = 'f_brick'; roomKind = 'arcade';
    wallRun('z', x0 + 0.25, z0, z1, 0, 3.4, [{ at: -52, w: 5, h: 3.0 }], -1, 'store_pink');
    wallRun('z', x0 + 0.25, z0, z1, 3.4, ih, [{ at: -52, w: 12, h: 3.2, sill: 1.1 }], -1);
    wallRun('z', x1 - 0.25, z0, z1, 0, ih, [{ at: -50, w: 3 }], 1);
    wallRun('x', z0 + 0.25, x0 + 0.5, x1 - 0.5, 0, ih, [{ at: 38, w: 3 }], -1, 'store_pink');
    wallRun('x', z1 - 0.25, x0 + 0.5, x1 - 0.5, 0, ih, []);
    shellTop(x0, z0, x1, z1, ih, 32, 'f_brick', { light: 'n_purple', pool: 'pool_purple' });
    building(1, z0, z1, 32, 'f_brick', { hollow: true, adFrom: 12, tank: true, noBand: true, base: ih });
    { const k = dyn('sign_arcade', new THREE.MeshBasicMaterial({ map: T.signTexture('GLITCH ARCADE', '#39ff6a', '#12003a', { w: 512, h: 96 }), color: hdr(0xffffff, 1.5) }));
      B.box('metal_dark', SW - 0.1, 3.9, -52, 0.2, 0.9, 9); B.quad(k, SW - 0.22, 3.9, -52, 8.4, 0.8, -HP); B.box('n_pink', SW - 0.22, 3.4, -52, 0.07, 0.07, 9); }
    S('wall_dark', 25.5, 3.2, -59.5, 31.1, 3.4, -44.5, { mat: 'concrete' }, { bottom: true });                               // mezzanine
    S('glass_rail', 31.0, 3.4, -59.5, 31.1, 4.45, -46.5, { mat: 'glass' });
    for (let i = 0; i < 11; i++) S('metal_grey', 41 - (i + 1) * 0.9, 0, -46.3, 41 - i * 0.9, (i + 1) * (3.4 / 11), -44.5, { mat: 'metal' });
    const [sc, sg] = T.screenCanvas(); const st = T.toTexture(sc); anim.screens.push({ g: sg, tex: st, kind: 'bars' });
    const sk = dyn('screen_bars', new THREE.MeshBasicMaterial({ map: st, color: hdr(0xffffff, 1.4) }));
    let cab = 0;
    for (const cx of [35, 39.5]) for (let z = -57.5; z <= -49; z += 2.1) {
      C(cx - 0.45, 0, z - 0.4, cx + 0.45, 1.85, z + 0.4, { mat: 'metal', cover: true });
      A.arcadeCab(cx, z, -1, nextNeon(), sk, cab++);          // every cabinet faces the entrance and plays the animated screen
    }
    A.arcadeCanopy(SW, -52, -HP, 6.5);
    ad(SW - 0.48, 9.6, -52, 13, 3.4, -HP, { mat: sk, glow: 'purple', ad: 22 });
    chestSpots.push({ x: 27.6, y: 3.4, z: -47.5, ry: HP, bias: 'epic' }, { x: 43.5, y: 0, z: -57, ry: -HP, bias: 'rare' });
  }
  // --- PARKING GARAGE (west, block 4): open ground level full of pillars and low walls
  {
    const x0 = -BD, x1 = -SW, z0 = 26, z1 = 44, ih = 3.6; roomKind = null;
    C(x0, ih, z0, x1, 22, z1, { mat: 'concrete' }); A.mass(x0, ih, z0, x1, 22, z1, 'f_concrete');
    A.upper(-SW, 35, 18, HP, ih, 22, 'f_concrete', { noBelt: true }); A.roof(x0, z0, x1, z1, 22, { style: 'f_concrete', side: -1 });
    B.quad('ceiling', -35.5, ih - 0.01, 35, 21, 18, 0, { rx: HP });
    for (const px of [-45.6, -38.7, -31.8, -25.4]) for (const pz of [26.4, 32.2, 38, 43.6]) S('concrete', px - 0.4, 0, pz - 0.4, px + 0.4, ih, pz + 0.4, { mat: 'concrete', cover: true });
    S('concrete', -25.6, 0, 26.8, -25.2, 1.0, 31.8, { mat: 'concrete', cover: true }); S('concrete', -25.6, 0, 38.4, -25.2, 1.0, 43.2, { mat: 'concrete', cover: true });
    S('concrete', -45.2, 0, 26.2, -41, 1.0, 26.6, { mat: 'concrete', cover: true }); S('concrete', -34, 0, 26.2, -25.8, 1.0, 26.6, { mat: 'concrete', cover: true });
    S('concrete', -45.8, 0, 26.8, -45.4, 1.0, 32.5, { mat: 'concrete', cover: true }); S('concrete', -45.8, 0, 37.6, -45.4, 1.0, 43.2, { mat: 'concrete', cover: true });
    S('wall_int', x0, 0, 43.9, x1, ih, 44, { mat: 'concrete' });
    for (const lx of [-42, -35.5, -29]) for (const lz of [29.5, 35, 40.5]) A.fixture('garage', lx, ih, lz, 'l_white');
    A.garageFit(x0, z0, x1, z1, ih, [-45.6, -38.7, -31.8, -25.4], [26.4, 32.2, 38, 43.6]); A.alleyFacade(-BD, 35, 18, -HP, 22, 'f_concrete', { from: ih });
    B.quad('pool_white', -35.5, 0.03, 35, 22, 18, 0, { rx: -HP });
    P.sedan(ctx, -42, 30, HP, 'p_silver'); P.sedan(ctx, -30, 40.6, HP, 'p_red'); P.boxTruck(ctx, -41.5, 40.2, HP + 0.02, 'p_blue');
    const gk = dyn('sign_garage', new THREE.MeshBasicMaterial({ map: T.signTexture('PARK  ·  24 HR', '#ffffff', '#0d3a8a'), color: hdr(0xffffff, 1.3) }));
    B.box('metal_dark', -SW + 0.2, 4.4, 35, 0.4, 1.3, 18); B.quad(gk, -SW + 0.42, 4.4, 35, 9, 1.0, HP); B.box('n_blue', -SW + 0.42, 3.7, 35, 0.07, 0.07, 17.6);
    adWall(-SW + 0.48, 35, 18, 6.2, 20.5, HP);
    chestSpots.push({ x: -37, y: 0, z: 35, ry: 0, bias: 'rare' }, { x: -28.5, y: 0, z: 29.5, ry: HP, bias: 'common' });
  }

  // ---------------------------------------------------------------- the two wedge towers
  function tower(z0, z1, h, style, frontZ, ry, tickerText, screenKind) {
    C(-6, 0, z0, 6, h, z1, { mat: 'concrete' }); A.mass(-6, 0, z0, 6, h, z1, style);
    const nz = Math.cos(ry), f = frontZ + nz * 0.48;
    shopFront(0, frontZ, 12, ry, { style, noAwn: true, noLamps: true });
    const roofY = A.wedgeTower(z0, z1, h, style, frontZ, ry, STORE[sI++ % 3]);
    // animated ticker band wrapping the base
    const tt = T.tickerTexture(tickerText); anim.tickers.push({ tex: tt, speed: 0.045 });
    const tk = dyn('ticker_' + anim.tickers.length, new THREE.MeshBasicMaterial({ map: tt, color: hdr(0xffffff, 1.5) }));
    B.quad(tk, 0, 5.75, f, 11.6, 1.0, ry, { uv: [0, 0, 0.5, 1] });
    B.quad(tk, -6.48, 5.75, (z0 + z1) / 2, 21.4, 1.0, -HP, { uv: [0.5, 0, 1.4, 1] }); B.quad(tk, 6.48, 5.75, (z0 + z1) / 2, 21.4, 1.0, HP, { uv: [0.1, 0, 1.0, 1] });
    // stacked screens on the prow
    const [sc, sg] = T.screenCanvas(); const st = T.toTexture(sc); anim.screens.push({ g: sg, tex: st, kind: screenKind });
    const sk = dyn('screen_' + screenKind, new THREE.MeshBasicMaterial({ map: st, color: hdr(0xffffff, 1.45) }));
    ad(0, 10.2, f, 11.2, 6.4, ry, { mat: sk, glow: screenKind === 'alert' ? 'red' : 'cyan', ad: 13, curve: PROW_BULGE });
    let y = 14.4; for (const rh of [8.5, 9.5, 8, 10]) { if (y + rh > h - 2) break; ad(0, y + rh / 2, f, 11.2, rh, ry, { pool: false, curve: PROW_BULGE }); y += rh + 0.8; }
    for (const sx of [-1, 1]) { let zz = z0 + 5.5; for (let i = 0; i < 2; i++) { ad(sx * 6.48, 17, zz, 8.4, 19, sx * HP); ad(sx * 6.48, 33, zz, 8.4, 10, sx * HP, { pool: false }); zz += 11; } }
    for (const sx of [-6.3, 6.3]) B.box(nextNeon(), sx, h / 2 + 3, frontZ + nz * 0.3, 0.12, h - 7, 0.12);   // neon up the outer corner of each prow pylon
    B.box('n_cyan', 0, h + 1.36, (z0 + z1) / 2, 12.3, 0.14, z1 - z0 + 0.3);   // glowing line on the parapet coping
    return roofY;
  }
  tower(-98, -76, 52, 'f_dark', -76, 0, 'SHADOW COMMAND: ALL CIVILIANS CLEAR OF MIDTOWN  ///  CURFEW IN EFFECT  ///  HOSTILE FORCES REPORTED AT 47TH AND BROADWAY', 'wave');
  const southRoof = tower(76, 98, 66, 'f_dark2', 76, PI, 'WORLD WIRE 24  ///  TIMES SQUARE SEALED  ///  OPERATION SHADOW UNDERWAY  ///  STAY INDOORS  ///  MARKETS HALTED', 'alert');
  // the famous pole + ball on the south tower
  A.mastBall(0, southRoof, 80);
  { const [bx, by, bz] = A.trussSign(0, -80.5, 0, 52 + 4.5, 7, 3.6); B.quad(adMat(9), bx, by, bz, 7, 3.6, 0); }   // roof sign on the north tower, facing the square

  // ---------------------------------------------------------------- the red steps (elevated position)
  for (let i = 0; i < 12; i++) C(-4.6, 0, -46 - (i + 1) * 0.8, 4.6, (i + 1) * 0.35, -46 - i * 0.8, { mat: 'glass' });
  C(-4.6, 0, -58.2, 4.6, 4.2, -55.6, { mat: 'glass' });
  A.redSteps();
  S('glass_rail', -4.6, 4.2, -58.2, 4.6, 5.25, -58.1, { mat: 'glass' }); S('glass_rail', -4.6, 4.2, -58.2, -4.5, 5.25, -53, { mat: 'glass' }); S('glass_rail', 4.5, 4.2, -58.2, 4.6, 5.25, -53, { mat: 'glass' });
  { const k = dyn('sign_tix', new THREE.MeshBasicMaterial({ map: T.signTexture('SHOWTIX', '#ffffff', '#b01220', { w: 512, h: 128 }), color: hdr(0xffffff, 1.5) })); B.quad(k, 0, 3.1, -58.24, 7, 1.5, PI); B.quad('store_warm', 0, 1.2, -58.23, 8.4, 1.9, PI, { uv: [0, 0, 1, 1] }); }
  B.quad('pool_red', 0, 0.165, -41, 16, 12, 0, { rx: -HP }); B.quad('pool_red', 0, 0.02, -64, 16, 10, 0, { rx: -HP });
  chestSpots.push({ x: 0, y: 4.2, z: -56.9, ry: 0, bias: 'epic' });

  // ---------------------------------------------------------------- alley walls (map boundary) and backdrop skyline
  for (const s of [-1, 1]) {
    let z = -104; const styles = ['f_brick', 'f_concrete', 'f_brick', 'f_stone'];
    while (z < 104) { const len = 22 + Math.floor(R() * 3) * 6, h = 16 + R() * 18, z1 = Math.min(104, z + len), st = styles[(R() * 4) | 0];
      C(s * AL, 0, z, s * (AL + 12), h, z1, { mat: 'concrete' }); A.mass(Math.min(s * AL, s * (AL + 12)), 0, z, Math.max(s * AL, s * (AL + 12)), h, z1, st);
      A.alleyFacade(s * AL, (z + z1) / 2, z1 - z, s > 0 ? -HP : HP, h, st, { avoid: [...ALLEY_BINS.flatMap((v) => [v * s - 1.3, v * s + 1.3]), ...ALLEY_SIGNS.map((v) => v * s)], avoidHi: ALLEY_SIGNS.map((v) => v * s) });
      z = z1; }
    for (const [zc, txt, c1, c2] of [[-46, 'LAUNDROMAT', '#18e0ff', '#04141c'], [-4, 'TATTOO', '#ff2d95', '#14030f'], [38, 'BAR  ·  POOL', '#ffb020', '#1a0d02'], [78, 'PAWN', '#39ff6a', '#03140a']]) {
      const k = dyn('sign_alley_' + s + zc, new THREE.MeshBasicMaterial({ map: T.signTexture(txt, c1, c2, { w: 256, h: 96 }), color: hdr(0xffffff, 1.4) }));
      B.box('metal_dark', s * (AL - 0.12), 4.2, zc * s, 0.2, 1.3, 3.6); B.quad(k, s * (AL - 0.24), 4.2, zc * s, 3.2, 1.0, s > 0 ? -HP : HP);
      B.quad('pool_' + (c1 === '#18e0ff' ? 'cyan' : c1 === '#ff2d95' ? 'pink' : c1 === '#ffb020' ? 'amber' : 'green'), s * (AL - 3.5), 0.03, zc * s, 9, 8, 0, { rx: -HP });
    }
    // dumpsters, crates and fire barrels along the alley
    for (const dz of [-88, -52, -34, 10, 48, 82]) { const x = s * (AL - 1.2), z = dz * s + (R() - 0.5) * 3; C(x - 0.7, 0, z - 1.15, x + 0.7, 1.25, z + 1.15, { mat: 'metal', cover: true }); A.dumpster(x, z); }
    for (const dz of [-78, -8, 30, 56, 92]) { const x = s * (BD + 1.1), z = dz * s; P.crate(ctx, x, z, 1.0); if (R() > 0.4) P.crate(ctx, x, z + 1.05, 0.9, 0.2); if (R() > 0.5) P.crate(ctx, x, z, 0.8, 0.4, 1.0); }
    P.fireBarrel(ctx, s * 50, -40 * s); P.fireBarrel(ctx, s * 49, 66 * s);
    S('concrete', s * BD, 0, 98, s * AL, 14, 104, { mat: 'concrete' }); S('concrete', s * BD, 0, -104, s * AL, 14, -98, { mat: 'concrete' });
  }
  for (let i = 0; i < 46; i++) { // distant skyline in the haze (no collision)
    const a = R() * 6.283, rad = 95 + R() * 150; let x = Math.cos(a) * rad * 0.75, z = Math.sin(a) * rad * 1.25;
    if (Math.abs(x) < 78 && Math.abs(z) < 122) { x = Math.sign(x || 1) * (80 + R() * 60); }
    const w = 16 + R() * 20, d = 16 + R() * 20, h = 50 + R() * 130;
    const style = ['f_dark', 'f_dark2', 'f_glass', 'f_concrete'][(R() * 4) | 0], blink = R() > 0.6, lit = R() > 0.5;
    A.skyTower(x, z, w, d, h, style, blink, lit ? nextNeon() : null);
  }
  A.farSkyline();
  for (const s of [-1, 1]) { A.skyTower(0, s * 128, 68, 28, 96, 'f_dark', true, 'n_cyan'); A.skyTower(-48, s * 150, 24, 20, 70, 'f_glass2', false, null); A.skyTower(48, s * 146, 24, 20, 118, 'f_dark2', true, 'n_orange'); }

  // ---------------------------------------------------------------- avenue ends: blast walls and military hardware
  for (const s of [-1, 1]) {
    for (let x = -24; x <= 24; x += 2.5) if (Math.abs(x) > 7) P.tWall(ctx, x, s * 99.4, HP, 3.2);
    world.add(-56, 0, s > 0 ? 100 : -104, 56, 40, s > 0 ? 104 : -100, { mat: 'concrete' });
    P.armyTruck(ctx, s * 13, s * 94.5, HP); P.apc(ctx, -s * 12.5, s * 88, s > 0 ? 0 : PI);
    P.floodlight(ctx, -s * 20, s * 96, s > 0 ? 0 : PI); P.floodlight(ctx, s * 20, s * 96, s > 0 ? 0 : PI);
    P.sandbags(ctx, s * 9, s * 84, HP, 4.3); P.sandbags(ctx, -s * 16, s * 82, HP, 3.6); P.ammoBox(ctx, s * 9.5, s * 86, 0.3);
    for (const x of [-17, -10, 10, 17]) P.barrier(ctx, x, s * 74, HP);
  }

  // ---------------------------------------------------------------- abandoned traffic
  const reserved = [];
  const reserve = (x, z, rx, rz) => reserved.push([x, z, rx, rz]);
  const isFree = (x, z, rx = 2.4, rz = 4) => !reserved.some(([ax, az, arx, arz]) => Math.abs(x - ax) < rx + arx && Math.abs(z - az) < rz + arz);
  // set pieces first
  P.bus(ctx, -13.5, -36, 0.32); reserve(-13.5, -36, 4.5, 7);
  P.bus(ctx, 10.3, 38.5, PI); reserve(10.3, 38.5, 2.6, 7);
  P.boxTruck(ctx, 17.1, 48, 0, 'p_red'); reserve(17.1, 49, 2.4, 7);
  P.crate(ctx, 17.1, 51.85, 0.9); P.crate(ctx, 17.1, 51.85, 0.9, 0, 0.9); P.crate(ctx, 17.1, 52.85, 0.9, 0.1);            // climb: crate -> stack -> truck roof
  chestSpots.push({ x: 17.1, y: 2.7, z: 48.6, ry: HP, bias: 'legendary' });
  // police roadblock on the north cross street
  P.sedan(ctx, -12, -64.5, 1.1, 'p_white', 'police'); P.sedan(ctx, -6.5, -66, 2.1, 'p_white', 'police'); P.sedan(ctx, 11, -65, -1.2, 'p_white', 'police');
  reserve(-9, -65, 6, 4); reserve(11, -65, 3, 3);
  for (const x of [-17, 5.5, 16.5]) P.roadblock(ctx, x, -61.5, HP);
  const policeLight = new THREE.PointLight(0xff2020, 0, 30, 1.8); policeLight.position.set(-8, 3, -64); gfx.scene.add(policeLight);
  P.burntCar(ctx, -9.5, 21, 0.7, true); reserve(-9.5, 21, 3.4, 3.4);
  P.burntCar(ctx, 10.5, -22, -0.5, false); reserve(10.5, -22, 3.4, 3.4);
  P.humvee(ctx, 7.6, 3.5, 0.06); reserve(7.6, 3.5, 2, 4); P.humvee(ctx, -8, -5, PI - 0.1); reserve(-8, -5, 2, 4);
  P.armyTruck(ctx, -15.5, 8, 0.03); reserve(-15.5, 8, 2.2, 5.4);
  for (const [x, z] of [[8, -44], [10.6, -44], [15.5, -40], [-8, 44], [-10.6, 44], [-15.5, 40], [9, 30], [-9, -30], [12, -48], [-12, -12], [13.5, 30], [-12.5, 52],
    [12, 56], [-12, -52], [14, -30], [15.1, -30.2], [-14, 26], [-15.1, 26.3], [11, -50], [-11, 50], [-14, -8], [-17, 34], [17, -34], [-15, -52], [15.5, -8], [-9, 36]]) reserve(x, z, 1.6, 1.6);
  const colors = ['p_black', 'p_white', 'p_red', 'p_blue', 'p_silver', 'p_green'];
  for (const s of [-1, 1]) for (let z = -57; z <= 57; z += 7.2) {
    if (inStreet(z, 2.5)) continue;
    const n = R() < 0.62 ? (R() < 0.22 ? 2 : 1) : 0; let lastLane = -9;
    for (let k = 0; k < n; k++) {
      let lane = (R() * 4) | 0; if (Math.abs(lane - lastLane) < 2) lane = (lane + 2) % 4; lastLane = lane;
      const x = s * (6.9 + lane * 3.45), zz = z + (R() - 0.5) * 2, yaw = (s < 0 ? PI : 0) + (R() - 0.5) * 0.22;
      if (!isFree(x, zz)) continue;
      const t = R();
      if (t < 0.46) P.sedan(ctx, x, zz, yaw, 'p_taxi', 'taxi', { hazard: R() < 0.12, lights: R() < 0.08 });
      else if (t < 0.56) P.boxTruck(ctx, x, zz, yaw, R() < 0.5 ? 'p_white' : 'p_blue');
      else P.sedan(ctx, x, zz, yaw, colors[(R() * colors.length) | 0], 'car', { hazard: R() < 0.1, lights: R() < 0.06 });
      reserve(x, zz, 1.2, 3.6);
    }
  }
  P.sedan(ctx, 17.3, 80, 0.08, 'p_taxi', 'taxi'); P.sedan(ctx, -17.3, 78, PI - 0.1, 'p_black'); P.sedan(ctx, -17.2, -80, PI + 0.06, 'p_taxi', 'taxi', { hazard: true }); P.sedan(ctx, 10.3, -80, -0.1, 'p_blue');
  // a few cars abandoned mid-turn in the cross streets
  P.sedan(ctx, 33, -63.5, HP + 0.3, 'p_taxi', 'taxi'); P.sedan(ctx, -36, -22.5, HP - 0.2, 'p_black'); P.sedan(ctx, 35, 19.5, -HP + 0.15, 'p_taxi', 'taxi', { hazard: true });
  P.sedan(ctx, -33, 66.5, HP, 'p_silver'); P.boxTruck(ctx, 37, 63.5, HP, 'p_white'); P.sedan(ctx, -38, 63, -HP + 0.4, 'p_taxi', 'taxi');

  // ---------------------------------------------------------------- the plaza: checkpoint, wreck, statue, furniture
  P.tent(ctx, 0, -7.5, 0); P.floodlight(ctx, -4, -13, PI); P.floodlight(ctx, -4, 14.5, 0);
  P.sandbags(ctx, -4.3, 0, 0, 5); P.sandbags(ctx, 4.3, 5, 0, 4.3); P.sandbags(ctx, 0, 11, HP, 4.3); P.sandbags(ctx, 2.6, -12.6, HP, 3.6);
  P.ammoBox(ctx, -2.6, 4, 0.2); P.ammoBox(ctx, 2.2, 8.5, 1.2); P.crate(ctx, -3, 8.6, 0.9, 0.3); P.crate(ctx, -3.1, -2.4, 1.0, 0.1); P.staticBarrel(ctx, 3.4, -3.2); P.staticBarrel(ctx, 3.9, -2.5, 'rust');
  chestSpots.push({ x: 1.6, y: 0.14, z: -9.2, ry: 0, bias: 'rare' }, { x: -2.4, y: 0.14, z: 12.6, ry: PI, bias: 'common' });
  P.heliWreck(ctx, 0.5, 42, 0.45); chestSpots.push({ x: 3.6, y: 0.14, z: 34.5, ry: 0.4, bias: 'rare' });
  P.statue(ctx, 0, -38); chestSpots.push({ x: 2.8, y: 0.14, z: -35, ry: HP, bias: 'common' });
  for (const [x, z, w, d] of [[-3.6, -29, 2, 4], [3.6, -29, 2, 4], [-3.6, 28.5, 2, 3], [3.6, 28.5, 2, 3], [-3.7, 56, 2, 4], [3.7, 56, 2, 4], [-3.6, -44, 2, 2], [3.6, -44, 2, 2], [0, 50, 3, 2], [0, 22.5, 4, 1.6], [0, -19.5, 4, 1.6]]) P.planter(ctx, x, z, w, d);
  for (const [x, z] of [[-2.5, -33], [2.6, -31.5], [-1.5, 31], [2.4, 33.5], [-2.8, 52.5], [2.2, 53.5]]) P.cafeSet(ctx, x, z);
  { const k1 = dyn('sign_info', new THREE.MeshBasicMaterial({ map: T.signTexture('VISITOR INFO', '#18e0ff', '#04141c'), color: hdr(0xffffff, 1.3) })), k2 = dyn('sign_pretzel', new THREE.MeshBasicMaterial({ map: T.signTexture('HOT PRETZELS', '#ffe14a', '#7a1206'), color: hdr(0xffffff, 1.3) }));
    P.kiosk(ctx, 2.6, 14, 0, k1, 'n_cyan'); P.kiosk(ctx, -22.2, -50, PI, k2, 'n_orange'); P.kiosk(ctx, 22.2, 80, 0, k1, 'n_pink'); P.kiosk(ctx, -22.2, -76, PI, k2, 'n_yellow'); }
  P.foodCart(ctx, 21.5, -30, 0); P.foodCart(ctx, -21.5, 64.5, HP); P.foodCart(ctx, 3, -14.5, -0.3);
  for (const z of [-52, -34, -22, 20, 36, 46, 58]) for (const sx of [-4.4, 4.4]) { if (z < -45 && z > -59) continue; P.plazaLamp(ctx, sx, z); }
  chestSpots.push({ x: 0, y: 0.14, z: -74.6, ry: 0, bias: 'rare' }, { x: 0, y: 0.14, z: 74.6, ry: PI, bias: 'rare' });

  // ---------------------------------------------------------------- sidewalks: lamps, signals, sheds, subway, clutter
  const stKeys = ['W 47 ST', 'W 45 ST', 'W 44 ST', 'W 42 ST'].map((n, i) => dyn('sign_st' + i, new THREE.MeshBasicMaterial({ map: T.signTexture(n, '#ffffff', '#0d5a2a', { w: 256, h: 64 }), color: hdr(0xffffff, 1.1) })));
  for (const [za, zb] of BLOCKS) for (let z = za + 5; z <= zb - 4; z += 12.5) { if (!(z > -47.5 && z < -26)) P.lamp(ctx, -19.7, z, 1); if (!(z + 3 > 26 && z + 3 < 47.5)) P.lamp(ctx, 19.7, z + 3, -1); }
  STREETS.forEach(([za, zb], i) => { P.trafficLight(ctx, 19.6, za - 0.8, HP, stKeys[i]); P.trafficLight(ctx, -19.6, zb + 0.8, -HP, stKeys[i]); });
  P.scaffold(ctx, SW - 0.3, AV1 + 0.4, 27, 41, 'max'); chestSpots.push({ x: 22, y: 3.0, z: 29.5, ry: -HP, bias: 'epic' });
  P.scaffold(ctx, -SW + 0.3, -AV1 - 0.4, -41, -27, 'min'); chestSpots.push({ x: -22, y: 3.0, z: -29.5, ry: HP, bias: 'epic' });
  { const k = dyn('sign_subway', new THREE.MeshBasicMaterial({ map: T.signTexture('SUBWAY', '#ffffff', '#0d4a22', { w: 256, h: 64 }), color: hdr(0xffffff, 1.2) }));
    P.subwayEntrance(ctx, 22, 56, 0, k); P.subwayEntrance(ctx, -22, -66.5, PI, k); P.subwayEntrance(ctx, -22, 12.5, 0, k); }
  for (const [x, z] of [[21, -90], [-21, -78], [21, -70.5], [-21, -45], [21, -28], [-21, -14], [21, 14.5], [-21, 30], [21, 44], [-21, 58], [21, 72], [-21, 88]]) P.trashCan(ctx, x + (R() - 0.5), z);
  for (const [x, z] of [[19.5, -80], [-19.5, -52], [19.5, -12], [-19.5, 12], [19.5, 30], [-19.5, 76]]) P.hydrant(ctx, x, z);
  for (const [x, z] of [[12, -48], [-12, -12], [13.5, 30], [-12.5, 52], [8, -84], [-9, 84]]) P.steamStack(ctx, x, z);
  for (const [x, z] of [[-15, -52], [15.5, -8], [-9, 36], [16, 66], [-16, -84], [9.5, 90], [40, -21], [-40, 21], [-50, -70], [50, 30]]) P.manholeSteam(ctx, x, z);
  // chicanes and cover across the avenues and cross streets
  for (const [x, z, yaw] of [[8, -44, HP], [10.6, -44, HP], [15.5, -40, HP], [-8, 44, HP], [-10.6, 44, HP], [-15.5, 40, HP], [-17, -18, HP], [17, 14, HP], [-6.5, 62, HP], [6.5, -60.5, HP], [9, 30, 0.4], [-9, -30, 0.4],
    [30, -62, 0], [30, -68, 0], [-30, -62, 0], [-30, -68, 0], [31, 18, 0], [31, 24, 0], [-31, 18, 0], [-31, 24, 0], [41, 62, 0], [41, 68, 0], [-41, -18, 0], [-41, -24, 0]]) P.barrier(ctx, x, z, yaw);
  for (const [x, z] of [[12, -58], [13.2, -57.4], [-13, 58], [-12, 57], [9, 16], [-9, -16], [16, 34], [-16, -70]]) P.cone(ctx, x, z);
  P.sandbags(ctx, 12, 56, HP, 4.3); P.sandbags(ctx, -12, -52, HP, 4.3); P.sandbags(ctx, 36, 21, 0, 3.6); P.sandbags(ctx, -36, -21, 0, 3.6); P.sandbags(ctx, -36, 65, 0, 3.6); P.sandbags(ctx, 36, -65, 0, 3.6);
  for (const [x, z, s, y] of [[14, -30, 1, 0], [15.1, -30.2, 0.9, 0], [14.3, -30, 0.8, 1], [-14, 26, 1, 0], [-15.1, 26.3, 0.9, 0], [22.5, 4, 1, 0], [-22.5, -4, 1, 0], [23, 5.1, 0.8, 0], [-17, 66, 1, 0], [17.5, -66, 1, 0], [6.4, 70, 0.9, 0], [-6.4, -70, 0.9, 0]]) P.crate(ctx, x, z, s, R() * 0.4, y);
  for (const [x, z] of [[11, -50], [-11, 50], [-14, -8], [14.5, 22], [-32, -63], [32, 67], [-50, 20], [50, -18], [8.6, -90], [-8.6, 90], [-17, 34], [17, -34], [-28, 2], [36, -8]]) P.explosiveBarrel(ctx, x, z);
  for (const [x, z] of [[-13, 70], [13, -72], [-50, -20], [50, 62]]) P.staticBarrel(ctx, x, z);
  chestSpots.push(
    { x: -40.5, y: 0, z: 9, ry: HP, bias: 'rare' }, { x: -28, y: 0, z: -13, ry: 0, bias: 'common' }, { x: 43.5, y: 0, z: -12.5, ry: -HP, bias: 'rare' }, { x: 42, y: 0, z: 8, ry: PI, bias: 'common' },
    { x: -50, y: 0, z: -46, ry: HP, bias: 'rare' }, { x: -50.5, y: 0, z: 46, ry: HP, bias: 'rare' }, { x: 50.5, y: 0, z: -30, ry: -HP, bias: 'rare' }, { x: 50, y: 0, z: 52, ry: -HP, bias: 'rare' },
    { x: -44, y: 0, z: -65, ry: HP, bias: 'common' }, { x: 44, y: 0, z: 65, ry: -HP, bias: 'common' }, { x: 44, y: 0, z: -21, ry: -HP, bias: 'common' }, { x: -44, y: 0, z: 21, ry: HP, bias: 'common' },
    { x: -15, y: 0, z: -95, ry: 0, bias: 'rare' }, { x: 15, y: 0, z: 95, ry: PI, bias: 'rare' }, { x: 22.5, y: 0.14, z: -8, ry: -HP, bias: 'common' }, { x: -22.5, y: 0.14, z: 50, ry: HP, bias: 'common' },
    { x: -50.5, y: 0, z: 90, ry: HP, bias: 'epic' }, { x: 50.5, y: 0, z: -90, ry: -HP, bias: 'epic' },
  );
  // chests and barrels are solid: add their colliders now so the nav grid knows about them
  for (const c of chestSpots) { const along = Math.abs(Math.sin(c.ry)) > 0.5; const hx = along ? 0.36 : 0.56, hz = along ? 0.56 : 0.36; c.col = world.add(c.x - hx, c.y, c.z - hz, c.x + hx, c.y + 0.72, c.z + hz, { mat: 'metal', chest: true }); }
  ctx.barrels.forEach((b, i) => { b.col = world.add(b.x - 0.3, 0, b.z - 0.3, b.x + 0.3, 0.95, b.z + 0.3, { mat: 'metal', barrel: i }); });

  // street-level dressing (decals, puddles, litter, signage...): visual only, never adds colliders
  const street = addStreetDetail(ctx, { gfx, dyn, AV0, AV1, SW, BD, AL, STREETS, BLOCKS, inStreet, chestSpots }) || {};

  // coloured city lights washing the square
  const L = [[0xff2d95, -13, 11, -46], [0x18d0ff, 13, 11, -34], [0xffa030, -13, 10, 2], [0x8a5cff, 13, 11, 8], [0x2a7cff, -13, 11, 46], [0xff4a3a, 13, 10, 50]];
  for (const [c, x, y, z] of L) gfx.addCityLight(c, 520, x, y, z, 50);

  // ---------------------------------------------------------------- finalise
  // light pools follow the stepped ground (road at 0, pavement slabs at 0.14) instead of hovering over the road
  const slabs = [];
  for (let k = 0, b = world.b; k < world.n; k++) { const i = k * 6; if (b[i + 1] <= 0.02 && b[i + 4] > 0.02 && b[i + 4] <= 0.3 && (b[i + 3] - b[i]) * (b[i + 5] - b[i + 2]) > 0.5) slabs.push(i); }
  B.conform('pool_', (x, z) => { let y = 0; const b = world.b; for (const i of slabs) if (x >= b[i] && x <= b[i + 3] && z >= b[i + 2] && z <= b[i + 5] && b[i + 4] > y) y = b[i + 4]; return y; });
  const built = B.build(gfx.scene);
  const nav = new NavGrid(world, 0.45); nav.keepConnected(0, 19.4);
  const cover = genCover(world, nav);

  const map = {
    world, nav, cover, chestSpots, barrels: ctx.barrels, tris: built.tris, materials: M,
    spawns: {
      ally: [[-12, 86], [12, 86], [-16, 92], [16, 91], [-8, 78], [8.5, 73], [-50, 90], [50, 88], [-21, 80], [21.5, 84]].map(([x, z]) => ({ x, z })),
      enemy: [[-12, -84], [13, -86], [-17, -92], [17, -92], [-8.5, -73], [8, -78], [-50, -88], [50, -90], [-21.5, -84], [21, -80]].map(([x, z]) => ({ x, z })),
      survival: [[-50, -65], [50, -65], [-50, -21], [50, -21], [-50, 21], [50, 21], [-50, 65], [50, 65], [-50, -94], [50, -94], [-50, 94], [50, 94], [-13, -93], [13, -93], [-13, 93], [13, 93], [-50, 0], [50, 0], [-36, -65], [36, 65], [36, -21], [-36, 21]].map(([x, z]) => ({ x, z })),
      playerSurvival: { x: -3, z: 22, yaw: 0 }, playerTdm: { x: 0, z: 72.5, yaw: 0 },
    },
    hotspots: [[0, 0], [12, 0], [-12, 0], [12, 40], [-12, 40], [12, -40], [-12, -40], [0, 30], [0, -30], [22, 20], [-22, -20], [-36, 0], [36, 0], [-50, 0], [50, 0], [0, 62], [0, -64], [-35, 35], [36, -52]].map(([x, z]) => ({ x, z })),
    update(dt) {
      anim.time += dt; const t = anim.time;
      if (street.update) street.update(dt, t);
      const on = (t * 1.4) % 1 < 0.5; M.blink_amber.mat.color.setRGB(on ? 2.4 : 0.25, on ? 1.4 : 0.14, on ? 0.2 : 0.02);
      const ph = Math.floor(t * 5) % 4; M.blink_red.mat.color.setRGB(ph < 2 ? 3 : 0.2, 0.05, 0.05); M.blink_blue.mat.color.setRGB(0.03, 0.08, ph >= 2 ? 3 : 0.2);
      policeLight.color.setHex(ph < 2 ? 0xff2020 : 0x2040ff); policeLight.intensity = ph % 2 === 0 ? 260 : 60;
      for (const k of anim.tickers) k.tex.offset.x = (k.tex.offset.x + dt * k.speed) % 1;
      anim.acc += dt;
      if (anim.acc > 0.1) { anim.acc = 0; for (const s of anim.screens) { T.drawScreenFrame(s.g, t, s.kind); s.tex.needsUpdate = true; } }
    },
  };
  map.minimap = drawMinimap(world);
  return map;
}

// Cover points: spots beside solid objects where a soldier can hide from a threat on the other side.
function genCover(world, nav) {
  const pts = [], b = world.b, OFF = 0.85;
  const add = (x, z, nx, nz, low, px, pz) => {
    const p = nav.nearest(x, z, 1); if (!p || Math.hypot(p.x - x, p.z - z) > 0.95) return;
    let peek = p;
    if (px !== undefined) { peek = nav.nearest(px, pz, 1); if (!peek || Math.hypot(peek.x - px, peek.z - pz) > 0.95) return; }
    pts.push({ x: p.x, z: p.z, nx, nz, low, px: peek.x, pz: peek.z, user: null });
  };
  for (let k = 0; k < world.n; k++) {
    const i = k * 6, x0 = b[i], y0 = b[i + 1], z0 = b[i + 2], x1 = b[i + 3], y1 = b[i + 4], z1 = b[i + 5];
    if (y0 > 0.4 || y1 < 0.85 || x0 > 1e8) continue;
    const w = x1 - x0, d = z1 - z0; if (Math.max(w, d) < 0.7) continue;
    if (y1 < 1.6) {
      if (Math.max(w, d) > 14) continue;
      const ix = Math.min(0.5, w / 2), iz = Math.min(0.5, d / 2);
      for (let x = x0 + ix; x <= x1 - ix + 1e-3; x += 1.6) { add(x, z0 - OFF, 0, -1, true); add(x, z1 + OFF, 0, 1, true); }
      for (let z = z0 + iz; z <= z1 - iz + 1e-3; z += 1.6) { add(x0 - OFF, z, -1, 0, true); add(x1 + OFF, z, 1, 0, true); }
    } else if (Math.max(w, d) < 60) { // tall cover: stand behind a corner, step out to peek
      const ix = Math.min(0.6, w / 2), iz = Math.min(0.6, d / 2);
      add(x0 + ix, z0 - OFF, 0, -1, false, x0 - 0.95, z0 - OFF); add(x1 - ix, z0 - OFF, 0, -1, false, x1 + 0.95, z0 - OFF);
      add(x0 + ix, z1 + OFF, 0, 1, false, x0 - 0.95, z1 + OFF); add(x1 - ix, z1 + OFF, 0, 1, false, x1 + 0.95, z1 + OFF);
      add(x0 - OFF, z0 + iz, -1, 0, false, x0 - OFF, z0 - 0.95); add(x0 - OFF, z1 - iz, -1, 0, false, x0 - OFF, z1 + 0.95);
      add(x1 + OFF, z0 + iz, 1, 0, false, x1 + OFF, z0 - 0.95); add(x1 + OFF, z1 - iz, 1, 0, false, x1 + OFF, z1 + 0.95);
    }
  }
  return pts;
}

// Top-down map image for the radar: 2 px per metre.
function drawMinimap(world) {
  const bd = world.bounds, sc = 2, [c, g] = T.makeCanvas((bd.maxX - bd.minX) * sc, (bd.maxZ - bd.minZ) * sc);
  g.fillStyle = '#1a2026'; g.fillRect(0, 0, c.width, c.height);
  const b = world.b;
  for (let pass = 0; pass < 2; pass++) for (let k = 0; k < world.n; k++) {
    const i = k * 6, h = b[i + 4]; if (b[i] > 1e8) continue;
    const big = h > 3.2 && (b[i + 3] - b[i]) * (b[i + 5] - b[i + 2]) > 6;
    if (pass === 0 && h <= 0.5) { g.fillStyle = '#262e36'; } else if (pass === 1 && big && b[i + 1] < 3) { g.fillStyle = '#566270'; } else if (pass === 1 && h > 0.8 && h <= 3.2 && b[i + 1] < 0.5) { g.fillStyle = '#3a444e'; } else continue;
    g.fillRect((b[i] - bd.minX) * sc, (b[i + 2] - bd.minZ) * sc, (b[i + 3] - b[i]) * sc, (b[i + 5] - b[i + 2]) * sc);
  }
  return c;
}
