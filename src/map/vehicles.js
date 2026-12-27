// Vehicles: civilian traffic, military hardware and wrecks. Visuals go to the static batch,
// collision boxes to the world (L.col). Local frame: -Z is the front of a vehicle, +Z its back.
// Each vehicle variant is modelled once (vehiclegeo.js kit) as one cached geometry per material and
// then stamped into the batch; the collision boxes are unchanged from the blockout.
import { local, HP, METAL } from './propkit.js';
import { seeded } from '../gfx/textures.js';
import { Geo, shellSec, stations, spanCodes, roundPoly, secX, grey, WHITE } from './vehiclegeo.js';

// ---- look constants (tune by eye) ----
const GRIME = 0.5;            // paint brightness right at the sills (1 = showroom clean)
const GRIME_H = 0.8;          // height (m) at which the road grime has faded out on cars
const PAINT_VAR = 0.18;       // spread of per-vehicle paint brightness (0 = all identical)
const CLAD = grey(0.6);       // tint of black plastic sills, valances and cladding
const LINER = grey(0.4);      // tint of the wheel-house liners
const LENS_OFF = grey(0.45);  // unlit tail lamp / indicator lenses
const PLATE = grey(0.7);      // number plates (blank)
const CHK = grey(0.03);       // taxi chequer squares (multiplies the taxi paint)
const SAG = 0.075;            // how far a burnt-out car has dropped onto its flat tyres
const RUST_A = grey(0.8), RUST_B = [1, 0.78, 0.6], CHAR = grey(0.75); // burnt shell patches

const RIM = 'p_silver';       // wheel rim material (painted silver reads lighter at night than bare metal)
const RIM_STEEL = grey(0.55); // tint of plain steel wheels (taxi, police, bus, trucks)
const GRIME_MIL = 0.55;       // paint brightness at the bottom of military and heavy vehicles
const MIL_VAR = 0.22;         // spread of per-vehicle olive paint brightness
const RIM_MIL = grey(0.8);    // olive wheel rims on military vehicles
const GRIME_BUS = 0.6;        // paint brightness at the skirts of the bus and the box truck
const BUS_BAND = grey(0.85), BUS_ROOF = grey(0.7); // white waist band and roof of the bus
const BOX_TINT = grey(0.88);  // cargo box of the delivery truck (multiplies p_white)
const CANVAS_SAG = 0.035;     // how far (m) the truck tilt sags between its hoops

const GL = 'glass_car', BLK = 'plastic_black', CLADM = [BLK, CLAD], OLV = 'p_olive', MD = 'metal_dark';
const CACHE = new Map();
function built(key, fn) { let p = CACHE.get(key); if (!p) { const g = new Geo(); fn(g); CACHE.set(key, p = g.build()); } return p; }
// stamp cached parts; `map` resolves placeholder buckets (PAINT, HEAD, ...) to materials, `tints` tints them
function emit(L, parts, map = {}, tints = {}, y = 0) { for (const p of parts) L.geom(map[p.mat] || p.mat, p.geo, 0, y, 0, 1, 1, 1, 0, 0, 0, tints[p.mat] || null); }
const hash = (x, z) => (Math.imul(Math.round(x * 16) + 7919, 73856093) ^ Math.imul(Math.round(z * 16) + 104729, 19349663)) >>> 0;
function paintTint(x, z, spread = PAINT_VAR) { const r = seeded(hash(x, z)), k = 1 - spread * r(); return [k, k * (0.98 + 0.04 * r()), k * (0.96 + 0.08 * r())]; }

const MILW = { style: 'mil', metal: OLV, mc: RIM_MIL, hub: MD, dish: 0.12, lugs: 14 };
const UNLIT = { HEAD: 'lens_clear', TAIL: 'plastic_red', IND: 'orange' }, UNLIT_T = { TAIL: LENS_OFF, IND: LENS_OFF };
// beam axle with its differential
function axle(g, z, y, hw, r = 0.06) { g.tube(MD, [[-hw, y, z], [hw, y, z]], r, 6, WHITE, 0); g.tube(MD, [[0.1, y, z - 0.17], [0.1, y, z + 0.17]], r * 2.6, 8); }

// ---------------------------------------------------------------- saloon car
// rows: z, floor, shoulder y/x, glass base y/x, roof edge y/x, top centre (see shellSec)
const SAL_T = [
  [-2.30, 0.27, 0.80, 0.880, 0.895, 0.800, 0.925, 0.55, 0.935],
  [-1.90, 0.19, 0.86, 0.920, 0.955, 0.845, 0.985, 0.58, 1.000],
  [-1.27, 0.19, 0.92, 0.925, 1.000, 0.860, 1.020, 0.68, 1.035],
  [-0.85, 0.19, 0.93, 0.925, 1.000, 0.865, 1.435, 0.70, 1.468],
  [0.08, 0.19, 0.93, 0.925, 1.000, 0.865, 1.445, 0.71, 1.480],
  [1.15, 0.19, 0.94, 0.925, 1.000, 0.865, 1.425, 0.68, 1.455],
  [1.60, 0.19, 0.94, 0.925, 1.005, 0.850, 1.030, 0.64, 1.045],
  [2.30, 0.29, 0.90, 0.885, 0.960, 0.810, 0.985, 0.56, 1.000],
];
const SAL_O = { sill: [0.035, 2, 0.06], k2: [2, 0.045], k3: [1, 0.028], k4: [3, 0.075], sub: [1, 6, 1, 2, 3], bow: [0.012, 0.008], ends: [[-2.3, 1, 0.2, 0.07, 0.07], [2.3, -1, 0.18, 0.06, 0.08]] };
const SAL_ARCH = [{ z: -1.45, y: 0.34, r: 0.41, y0: 0.19 }, { z: 1.5, y: 0.34, r: 0.41, y0: 0.19 }];

function buildSaloon(g, kind, burnt) {
  const sec = shellSec(SAL_T, SAL_O), X = (z, y) => secX(roundPoly(sec(z)), y), J0 = spanCodes(sec(0)).indexOf(3), J9 = spanCodes(sec(0)).indexOf(9);
  const zs = stations([-2.3, -1.9, -1.27, -1.13, -0.85, -0.06, 0.08, 0.96, 1.15, 1.22, 1.53, 1.6, 2.3], { crease: [-1.27, -0.85, 1.15, 1.6], ends: [[-2.3, 1, 0.2], [2.3, -1, 0.18]], fine: SAL_ARCH.map((a) => [a.z - a.r - 0.03, a.z + a.r + 0.03, 0.085]), dz: 0.26 });
  const mat = (s, z, j, sg) => {
    let m = 'PAINT';
    if (s <= 2) m = CLADM;                                                                  // floor pan and sill roll
    else if (s === 3) { if (j < J0 + 2 && (z < -1.93 || z > 1.95)) m = CLADM; }             // bumper valances
    else if (s === 9) { if ((z > -1.27 && z < -0.85) || (z > 1.22 && z < 1.53 && j > J9)) m = GL; else if (burnt && z < -1.3 && z > -2.12) return null; } // screens (burnt: bonnet lies ajar)
    else if (s === 7) { if (z > -1.13 && z < 0.96) m = z > -0.06 && z < 0.08 ? BLK : GL; }  // side glass, B pillar (C pillar stays paint)
    else if (s === 6) { if (z > -1.13 && z < 0.96) m = BLK; }                               // belt moulding
    if (!burnt) return m;
    if (m === GL) return null;
    const n = Math.sin(z * 3.1 + sg * 1.7 + j * 0.37) * Math.sin(j * 0.9 - z * 1.3 + sg);
    return n > 0.3 ? ['rust', (j + Math.floor(z * 7)) & 1 ? RUST_A : RUST_B, s >= 5] : ['burnt', n < -0.4 ? CHAR : WHITE, s >= 5];
  };
  g.loft({ zs, sec, mat, arches: SAL_ARCH, caps: 3, grime: burnt ? null : [0.2, GRIME_H, GRIME] });
  for (const a of SAL_ARCH) g.liner(burnt ? 'burnt' : BLK, sec, a, 0.32, LINER);
  const ws = burnt ? { r: 0.34, w: 0.21, style: 'steel', tyre: 'burnt', metal: 'rust', hub: 'rust', sy: 0.78 }
    : kind === 'car' ? { r: 0.34, w: 0.21, style: 'alloy', metal: RIM } : { r: 0.34, w: 0.21, style: 'steel', metal: RIM, mc: RIM_STEEL };
  for (const a of SAL_ARCH) for (const sx of [1, -1]) g.wheel(sx * 0.79, a.y, a.z, sx, ws);
  if (burnt) {
    g.box('interior', 0, 0.6, 0.02, 1.62, 0.8, 2.1, 0); g.box('burnt', 0, 0.98, 1.3, 1.5, 0.04, 0.62, 0.01);            // cabin void, parcel shelf
    g.box('interior', 0, 0.74, -1.72, 1.3, 0.34, 0.9, 0); g.box('burnt', 0, 0.9, -1.75, 0.62, 0.14, 0.5, 0.03, CHAR);   // engine bay
    for (const sx of [-0.38, 0.38]) { g.at(sx, 1.0, -0.05, 0.18); g.box('burnt', 0, 0.2, 0, 0.46, 0.5, 0.1, 0.04, CHAR); }
    g.at(); g.box('burnt', 0, 1.0, 0.95, 1.3, 0.3, 0.12, 0.04, CHAR);
    g.at(0, 1.035, -1.3, 0.13); g.box('rust', 0, 0.012, -0.41, 1.3, 0.024, 0.84, 0.008, RUST_A); g.at();               // bonnet, popped
    return;
  }
  // nose: grille, intake, plate, lamps
  g.box('chrome', 0, 0.7, -2.292, 0.62, 0.15, 0.03, 0.01); g.box(BLK, 0, 0.7, -2.3, 0.57, 0.105, 0.03, 0.008);
  for (let k = -1; k <= 1; k++) g.box('chrome', 0, 0.7 + k * 0.032, -2.312, 0.55, 0.008, 0.012, 0);
  g.box(BLK, 0, 0.455, -2.298, 0.92, 0.09, 0.03, 0.01, CLAD); g.box('plastic_white', 0, 0.575, -2.303, 0.3, 0.15, 0.014, 0.004, PLATE);
  // tail: plate, trim, valance, exhaust
  g.box('plastic_white', 0, 0.68, 2.303, 0.3, 0.15, 0.014, 0.004, PLATE); g.box('chrome', 0, 0.785, 2.3, 0.36, 0.02, 0.024, 0.006);
  g.box(BLK, 0, 0.46, 2.298, 1.0, 0.08, 0.03, 0.01, CLAD); g.tube('chrome', [[0.45, 0.3, 2.12], [0.45, 0.3, 2.33]], 0.03, 8, WHITE, 2);
  for (const sx of [1, -1]) {
    g.box('HEAD', sx * 0.47, 0.715, -2.298, 0.25, 0.1, 0.04, 0.012); g.box('IND', sx * 0.625, 0.712, -2.292, 0.05, 0.085, 0.04, 0.01);
    g.box('TAIL', sx * 0.5, 0.802, 2.298, 0.3, 0.1, 0.04, 0.012); g.box('IND', sx * 0.5, 0.728, 2.296, 0.3, 0.032, 0.035, 0.008);
    g.box('PAINT', sx * 0.975, 1.075, -0.97, 0.15, 0.1, 0.07, 0.02); g.box(BLK, sx * 0.9, 1.04, -0.97, 0.08, 0.035, 0.04, 0.008); g.box('chrome', sx * 0.975, 1.075, -0.933, 0.125, 0.078, 0.004, 0); // mirror
    for (const z of [-0.16, 0.86]) g.box('chrome', sx * (X(z, 0.875) + 0.008), 0.875, z, 0.022, 0.024, 0.12, 0.006);    // door handles
  }
  for (const z of [-1.01, 0.01, 1.03]) g.sideStrip('interior', sec, z - 0.006, z + 0.006, 0.27, 0.97, 1, 5, 0.003);      // door shut lines
  g.box('TAIL', 0, 1.345, 1.262, 0.24, 0.018, 0.03, 0.004);                                                             // high brake light
  g.box(BLK, 0, 1.032, -1.3, 1.36, 0.02, 0.07, 0.006);                                                                  // scuttle
  for (const wx of [-0.34, 0.3]) { g.at(wx, 1.085, -1.215, -0.81, 0.12); g.box(BLK, 0, 0.012, 0, 0.5, 0.014, 0.022, 0); } // wipers
  g.at();
  if (kind === 'taxi') {
    g.box(BLK, 0, 1.492, 0.1, 0.4, 0.03, 0.2, 0.008); g.box('n_yellow', 0, 1.56, 0.1, 0.52, 0.12, 0.16, 0.025);          // roof light
    g.sideStrip('PAINT', sec, -0.95, 0.95, 0.6, 0.78, 20, 2, 0.004, (i, j) => ((i + j) & 1 ? CHK : null));              // chequer band
  } else if (kind === 'police') {
    g.box(BLK, 0, 1.495, 0.2, 1.16, 0.035, 0.3, 0.01);                                                                  // light bar
    g.box('blink_red', -0.31, 1.555, 0.2, 0.5, 0.085, 0.26, 0.02); g.box('blink_blue', 0.31, 1.555, 0.2, 0.5, 0.085, 0.26, 0.02); g.box('plastic_white', 0, 1.555, 0.2, 0.1, 0.08, 0.25, 0.01, PLATE);
    g.sideStrip('p_blue', sec, -2.0, 2.0, 0.77, 0.87, 26, 1, 0.004);                                                     // door stripe
    for (const sx of [1, -1]) g.tube('metal_dark', [[sx * 0.3, 0.3, -2.3], [sx * 0.3, 0.36, -2.38], [sx * 0.3, 0.9, -2.38], [sx * 0.3, 0.96, -2.3]], 0.025, 6); // push bar
    for (const y of [0.52, 0.84]) g.tube('metal_dark', [[-0.42, y, -2.385], [0.42, y, -2.385]], 0.022, 6);
  }
}

export function sedan(ctx, x, z, yaw, paint, kind = 'car', opts = {}) {
  const L = local(ctx, x, z, yaw), burnt = !!opts.burnt;
  const parts = built('saloon:' + kind + ':' + burnt, (g) => buildSaloon(g, kind, burnt));
  emit(L, parts, { PAINT: burnt ? 'burnt' : paint, HEAD: opts.lights ? 'l_white' : 'chrome', TAIL: opts.lights ? 'l_red' : 'plastic_red', IND: opts.hazard ? 'blink_amber' : 'orange' },
    { PAINT: paintTint(x, z), TAIL: opts.lights ? null : LENS_OFF, IND: opts.hazard ? null : LENS_OFF }, burnt ? -SAG : 0);
  if (!burnt && opts.lights) L.quad('pool_white', 0, 0.03, -6.5, 5, 9, 0, { rx: -HP });
  L.col(0, 0, 1.85, 4.6, 0, 1.04, METAL); L.col(0, 0.2, 1.66, 2.3, 1.04, 1.48, METAL);
}

// ---------------------------------------------------------------- forward-control cab shared by the trucks
// c: { z0, z1, hw, yb (floor), belt, roof, rake (depth of the windscreen slope), door (window length), arch }
function buildCab(g, c) {
  const zr = c.z0 + c.rake, d0 = zr + 0.14, d1 = d0 + c.door;
  const sec = shellSec([
    [c.z0, c.yb + 0.03, c.belt - 0.03, c.hw - 0.02, c.belt + 0.04, c.hw - 0.04, c.belt + 0.06, c.hw - 0.14, c.belt + 0.07],
    [zr, c.yb, c.belt, c.hw, c.belt + 0.07, c.hw - 0.02, c.roof - 0.07, c.hw - 0.11, c.roof],
    [c.z1, c.yb, c.belt, c.hw, c.belt + 0.07, c.hw - 0.02, c.roof - 0.07, c.hw - 0.11, c.roof],
  ], { sill: [0.03, 1, 0.04], k2: [1, 0.03], k3: [1, 0.02], k4: [3, 0.09], sub: [1, 5, 1, 2, 2], ends: [[c.z0, 1, 0.09, 0.02, 0.05]] });
  const zs = stations([c.z0, zr, d0, d1, c.z1], { crease: [zr], ends: [[c.z0, 1, 0.09]], fine: [[c.arch.z - c.arch.r - 0.03, c.arch.z + c.arch.r + 0.03, 0.1]], dz: 0.35 });
  g.loft({ zs, sec, arches: [c.arch], caps: 3, mat: (s, z) => (s === 1 ? MD : (s === 9 && z < zr) || (s === 7 && z > d0 && z < d1) ? GL : 'PAINT') });
  g.liner(BLK, sec, c.arch, 0.34, LINER);
  for (const z of [d0 - 0.06, d1 + 0.06]) g.sideStrip('interior', sec, z - 0.006, z + 0.006, c.yb + 0.08, c.roof - 0.14, 1, 6, 0.003);   // door shut lines
  const a = Math.atan2(c.rake, c.roof - c.belt - 0.07), ym = (c.roof + c.belt + 0.07) / 2, zm = c.z0 + c.rake / 2;
  g.at(0, ym, zm - 0.012, a); g.box('PAINT', 0, 0, 0, 0.06, c.roof - c.belt - 0.1, 0.04, 0.01);                                          // windscreen centre post
  for (const wx of [-0.5, 0.42]) { g.at(wx, c.belt + 0.13, c.z0 - 0.005, a, 0, 0.45); g.box(BLK, 0.16, 0, 0, 0.42, 0.014, 0.02, 0); }      // wipers
  g.at();
  for (const sx of [1, -1]) {
    g.box(MD, sx * (c.hw + 0.012), c.belt - 0.1, d1 - 0.1, 0.025, 0.03, 0.14, 0.008);                                                    // door handle
    g.tube(MD, [[sx * c.hw, c.belt + 0.1, zr + 0.05], [sx * (c.hw + 0.09), c.belt + 0.2, zr], [sx * (c.hw + 0.09), c.roof - 0.25, zr], [sx * (c.hw - 0.03), c.roof - 0.16, zr + 0.05]], 0.012, 5);
    g.box(BLK, sx * (c.hw + 0.09), c.belt + 0.36, zr - 0.01, 0.03, 0.34, 0.17, 0.012);                                                   // mirror on its hoop
  }
}

// ---------------------------------------------------------------- delivery truck
function buildBoxTruck(g) {
  g.gr = [0.35, 1.3, GRIME_BUS];
  buildCab(g, { z0: -3.3, z1: -1.62, hw: 1.09, yb: 0.5, belt: 1.22, roof: 2.08, rake: 0.3, door: 0.8, arch: { z: -2.3, y: 0.4, r: 0.5, y0: 0.5 } });
  g.box(BLK, 0, 0.96, -3.3, 1.3, 0.2, 0.03, 0.01); for (let k = -1; k <= 1; k++) g.box('chrome', 0, 0.96 + k * 0.055, -3.318, 1.24, 0.012, 0.012, 0);
  g.box(BLK, 0, 0.6, -3.32, 2.12, 0.22, 0.1, 0.03, CLAD); g.box('plastic_white', 0, 0.62, -3.375, 0.3, 0.15, 0.012, 0.004, PLATE);
  g.box('BOX', 0, 1.82, 0.9, 2.37, 1.74, 4.78, 0.02); g.box(MD, 0, 0.88, 0.9, 2.3, 0.14, 4.7, 0.01);                                   // cargo body on its subframe
  g.box('galvanized', 0, 2.665, -1.487, 2.4, 0.06, 0.035, 0.008); g.box('galvanized', 0, 2.665, 3.287, 2.4, 0.06, 0.035, 0.008);
  for (let k = 0; k < 9; k++) g.box('galvanized', 0, 1.1 + k * 0.17, 3.292, 2.12, 0.158, 0.016, 0.006, k & 1 ? grey(0.9) : WHITE);       // roller shutter
  g.box('galvanized', 0, 0.99, 3.292, 2.3, 0.07, 0.02, 0.006); g.box(MD, 0, 1.06, 3.305, 0.3, 0.03, 0.03, 0.008);
  g.box(MD, 0, 0.58, 3.3, 2.2, 0.08, 0.16, 0.02); for (const sx of [0.6, -0.6]) g.box(MD, sx, 0.72, 3.28, 0.06, 0.22, 0.06, 0.01);     // step bumper
  g.tube('galvanized', [[-0.85, 0.6, -1.1], [-0.85, 0.6, 0.1]], 0.22, 12); g.box(BLK, 0.86, 0.62, -0.5, 0.42, 0.36, 0.7, 0.03, CLAD);   // fuel tank, battery box
  for (const sx of [1, -1]) {
    g.box('HEAD', sx * 0.8, 0.96, -3.3, 0.24, 0.16, 0.05, 0.04); g.box('IND', sx * 0.8, 0.82, -3.3, 0.2, 0.06, 0.04, 0.01);
    g.box(MD, sx * 0.4, 0.7, 0.5, 0.08, 0.18, 5.5, 0.01);
    for (const y of [0.985, 2.655]) g.box('galvanized', sx * 1.188, y, 0.9, 0.035, 0.07, 4.8, 0.008);                                  // body rails
    for (const z of [-1.487, 3.287]) g.box('galvanized', sx * 1.186, 1.82, z, 0.04, 1.74, 0.04, 0.008);
    g.box('PAINT', sx * 1.187, 1.76, 0.9, 0.006, 0.42, 4.5, 0); g.box('PAINT', sx * 1.187, 1.44, 0.9, 0.006, 0.06, 4.5, 0);             // livery band
    g.box('TAIL', sx * 0.95, 0.76, 3.3, 0.22, 0.1, 0.04, 0.012); g.box('IND', sx * 0.72, 0.76, 3.3, 0.1, 0.1, 0.04, 0.012);
    g.box('rubber', sx * 0.9, 0.42, 2.45, 0.5, 0.46, 0.02, 0);
    g.wheel(sx * 0.93, 0.4, -2.3, sx, { r: 0.4, w: 0.25, style: 'steel', metal: RIM, mc: RIM_STEEL });
    for (const wx of [0.77, 1.02]) g.wheel(sx * wx, 0.4, 1.9, sx, { r: 0.4, w: 0.23, style: 'steel', metal: RIM, mc: RIM_STEEL, dish: 0.12 }); // twin rear wheels
  }
  axle(g, -2.3, 0.4, 0.8, 0.05); axle(g, 1.9, 0.4, 0.8, 0.06);
}

export function boxTruck(ctx, x, z, yaw, paint = 'p_white') {
  const L = local(ctx, x, z, yaw);
  emit(L, built('boxtruck', buildBoxTruck), { PAINT: paint, BOX: 'p_white', ...UNLIT }, { PAINT: paintTint(x, z), BOX: BOX_TINT, ...UNLIT_T });
  L.col(0, -2.45, 2.2, 1.7, 0, 2.1, METAL); L.col(0, 0.9, 2.4, 4.8, 0, 2.7, METAL);
}

// ---------------------------------------------------------------- city bus
const BUS_T = [[-5.5, 0.34, 1.2, 1.29, 2.38, 1.27, 2.98, 1.1, 3.05], [5.5, 0.34, 1.2, 1.29, 2.38, 1.27, 2.98, 1.1, 3.05]];
const BUS_O = { sill: [0.03, 1, 0.04], k2: [1, 0.02], k3: [1, 0.03], k4: [4, 0.28], sub: [1, 6, 1, 1, 2], ends: [[-5.5, 1, 0.26, 0.3, 0.1], [5.5, -1, 0.16, 0.14, 0.1]] };
const BUS_ARCH = [{ z: -3.6, y: 0.5, r: 0.6, y0: 0.34 }, { z: 3.2, y: 0.5, r: 0.6, y0: 0.34 }];
const BUS_PIL = [-4.25, -2.9, -1.55, -0.6, 0.8, 2.1, 3.4, 4.7];                       // window pillars; the doors sit between two of them
const busDoor = (z) => (z > -5.1 && z < -4.29) || (z > -0.56 && z < 0.76);

function buildBus(g) {
  const sec = shellSec(BUS_T, BUS_O), J0 = spanCodes(sec(0)).indexOf(3), hard = [-5.5, 5.5, -5.1];
  for (const p of BUS_PIL) hard.push(p - 0.04, p + 0.04);
  const zs = stations(hard, { ends: [[-5.5, 1, 0.26], [5.5, -1, 0.16]], fine: BUS_ARCH.map((a) => [a.z - a.r - 0.03, a.z + a.r + 0.03, 0.1]), dz: 0.5 });
  g.gr = [0.3, 1.3, GRIME_BUS];
  g.loft({ zs, sec, arches: BUS_ARCH, caps: 3, mat: (s, z, j, sg) => {
    if (s <= 2) return CLADM;
    const door = sg > 0 && busDoor(z);
    if (s === 3) return door ? (j === J0 ? BLK : GL) : j - J0 < 2 ? CLADM : j - J0 === 5 ? ['p_white', BUS_BAND] : 'PAINT';   // skirt, body, waist band
    if (s === 4) return door ? GL : 'PAINT';
    if (s === 5) return z > 4.66 ? 'PAINT' : BUS_PIL.some((p) => Math.abs(z - p) < 0.04) ? BLK : GL;                           // bonded glazing
    return s >= 8 ? ['p_white', BUS_ROOF] : 'PAINT';
  } });
  for (const a of BUS_ARCH) { g.liner(BLK, sec, a, 0.36, LINER); for (const sx of [1, -1]) g.wheel(sx * 1.11, 0.5, a.z, sx, { r: 0.5, w: 0.3, style: 'steel', metal: RIM, mc: RIM_STEEL, dish: 0.11 }); }
  for (const z of [-5.1, -4.7, -4.29, -0.56, 0.1, 0.76]) g.sideStrip(BLK, sec, z - 0.022, z + 0.022, 0.42, 2.37, 1, 6, 0.004, null, 1); // door frames (kerb side)
  g.box('n_orange', 1.279, 2.22, -3.55, 0.008, 0.11, 0.8, 0);                                                                         // side route display
  // front: destination display, wipers, lamps, bumper, mirrors
  g.box('led_dark', 0, 2.47, -5.492, 1.7, 0.3, 0.03, 0.008); g.box('n_orange', -0.66, 2.47, -5.51, 0.2, 0.17, 0.008, 0);
  for (const [bx, bw] of [[-0.3, 0.26], [0.02, 0.3], [0.33, 0.2], [0.6, 0.22]]) g.box('n_orange', bx, 2.47, -5.51, bw, 0.12, 0.008, 0);
  g.box(BLK, 0, 0.52, -5.5, 2.0, 0.28, 0.08, 0.03, CLAD); g.box('plastic_white', 0, 0.52, -5.545, 0.3, 0.15, 0.012, 0.004, PLATE);
  for (const wx of [-0.75, 0.15]) { g.at(wx, 1.24, -5.51, 0, 0, 0.9); g.box(BLK, 0.3, 0, 0, 0.6, 0.016, 0.02, 0); }
  g.at();
  // back: engine cover, window, lamps, bumper
  g.box(BLK, 0, 0.98, 5.5, 1.6, 0.66, 0.03, 0.01, CLAD); for (let k = 0; k < 5; k++) g.box('interior', 0, 0.76 + k * 0.11, 5.517, 1.4, 0.04, 0.004, 0);
  g.box(GL, 0, 1.86, 5.495, 1.7, 0.7, 0.03, 0.02); g.box('led_dark', 0.5, 2.52, 5.49, 0.5, 0.26, 0.03, 0.008); g.box('n_orange', 0.5, 2.52, 5.507, 0.26, 0.16, 0.008, 0);
  g.box(BLK, 0, 0.5, 5.5, 2.1, 0.24, 0.07, 0.03, CLAD); g.box('plastic_white', 0, 0.5, 5.54, 0.3, 0.15, 0.012, 0.004, PLATE);
  for (const sx of [1, -1]) {
    g.box('HEAD', sx * 0.78, 0.84, -5.5, 0.26, 0.13, 0.05, 0.03); g.box('IND', sx * 0.78, 0.7, -5.5, 0.2, 0.06, 0.04, 0.01);
    g.tube(BLK, [[sx * 0.98, 2.56, -5.42], [sx * 1.3, 2.46, -5.52], [sx * 1.34, 2.12, -5.52]], 0.02, 6); g.box(BLK, sx * 1.34, 1.93, -5.52, 0.06, 0.4, 0.2, 0.02); // mirrors
    g.box('TAIL', sx * 1.0, 1.24, 5.5, 0.13, 0.36, 0.04, 0.02); g.box('IND', sx * 1.0, 1.56, 5.5, 0.13, 0.14, 0.04, 0.02);
  }
  g.gr = null;                                                                                                                       // roof: air-conditioning pod, hatches
  g.box('p_white', 0, 3.09, 1.6, 1.9, 0.13, 2.6, 0.05, BUS_ROOF); for (let k = -2; k <= 2; k++) g.box('interior', 0.955, 3.1, 1.6 + k * 0.45, 0.004, 0.06, 0.32, 0);
  for (const z of [-2.7, -0.4]) g.box('p_white', 0, 3.07, z, 0.85, 0.05, 0.85, 0.02, grey(0.6));
}

export function bus(ctx, x, z, yaw) {
  const L = local(ctx, x, z, yaw);
  emit(L, built('bus', buildBus), { PAINT: 'p_bus', ...UNLIT }, { PAINT: paintTint(x, z, 0.1), ...UNLIT_T });
  L.col(0, 0, 2.6, 11, 0, 3.15, METAL);
}

// ---------------------------------------------------------------- utility vehicle (slab sided 4x4)
const HV_T = [
  [-2.40, 0.66, 1.20, 1.06, 1.31, 1.03, 1.34, 0.80, 1.35],
  [-2.15, 0.48, 1.22, 1.09, 1.34, 1.06, 1.37, 0.82, 1.38],
  [-0.98, 0.48, 1.22, 1.09, 1.35, 1.06, 1.375, 0.84, 1.385],
  [-0.86, 0.48, 1.22, 1.09, 1.36, 1.065, 1.955, 0.96, 1.99],
  [1.50, 0.48, 1.22, 1.09, 1.36, 1.065, 1.955, 0.96, 1.99],
  [1.62, 0.48, 1.22, 1.09, 1.35, 1.06, 1.375, 0.84, 1.385],
  [2.40, 0.62, 1.22, 1.07, 1.34, 1.04, 1.37, 0.82, 1.38],
];
const HV_O = { sill: [0.04, 1, 0.04], k2: [1, 0.03], k3: [1, 0.02], k4: [2, 0.05], sub: [1, 6, 1, 2, 2], ends: [[-2.4, 1, 0.06, 0.03, 0.04], [2.4, -1, 0.05, 0.03, 0.04]] };
const HV_ARCH = [{ z: -1.5, y: 0.47, r: 0.57, y0: 0.48 }, { z: 1.5, y: 0.47, r: 0.57, y0: 0.48 }];

function buildHumvee(g) {
  const sec = shellSec(HV_T, HV_O), X = (z, y) => secX(roundPoly(sec(z)), y);
  const zs = stations([-2.4, -2.15, -0.98, -0.86, -0.72, 0.1, 0.26, 1.08, 1.5, 1.62, 2.4], { crease: [-0.98, -0.86, 1.5, 1.62], ends: [[-2.4, 1, 0.06], [2.4, -1, 0.05]], fine: HV_ARCH.map((a) => [a.z - a.r - 0.03, a.z + a.r + 0.03, 0.1]), dz: 0.4 });
  g.gr = [0.45, 1.25, GRIME_MIL];
  g.loft({ zs, sec, arches: HV_ARCH, caps: 3, mat: (s, z) => (s === 1 ? MD : (s === 9 && z > -0.98 && z < -0.86) || (s === 7 && ((z > -0.72 && z < 0.1) || (z > 0.26 && z < 1.08))) ? GL : 'PAINT') });
  for (const a of HV_ARCH) { g.liner(MD, sec, a, 0.34, LINER); axle(g, a.z, 0.47, 0.8); for (const sx of [1, -1]) g.wheel(sx * 0.93, 0.47, a.z, sx, { r: 0.47, w: 0.3, ...MILW }); }
  // nose: grille slots, lamps, bumper with shackles; louvres on the bonnet
  for (let k = -3; k <= 3; k++) g.box('interior', k * 0.1, 1.06, -2.402, 0.055, 0.34, 0.012, 0);
  g.box(MD, 0, 0.7, -2.44, 2.04, 0.17, 0.1, 0.02); g.box(MD, 0, 0.68, 2.43, 2.0, 0.14, 0.1, 0.02);
  g.box(MD, 0, 1.386, -1.62, 0.8, 0.014, 0.62, 0.004); for (let k = 0; k < 5; k++) g.box('interior', 0, 1.395, -1.86 + k * 0.12, 0.7, 0.004, 0.05, 0);
  for (const sx of [1, -1]) {
    g.box('HEAD', sx * 0.74, 1.06, -2.4, 0.2, 0.2, 0.05, 0.06); g.box('IND', sx * 0.74, 0.87, -2.4, 0.12, 0.07, 0.04, 0.01);
    g.box(MD, sx * 0.55, 0.64, -2.47, 0.07, 0.12, 0.08, 0.02); g.box('TAIL', sx * 0.9, 1.12, 2.4, 0.1, 0.16, 0.04, 0.02);
    g.tube(MD, [[sx * 1.06, 1.5, -0.84], [sx * 1.16, 1.62, -0.88]], 0.012, 5); g.box(MD, sx * 1.17, 1.7, -0.88, 0.03, 0.22, 0.14, 0.01);   // mirror
    for (const z of [-0.2, 0.75]) g.box(MD, sx * (X(z, 1.26) + 0.01), 1.26, z, 0.025, 0.03, 0.14, 0.008);                                  // door handles
    g.box(MD, sx * 1.01, 0.47, 0, 0.14, 0.05, 1.7, 0.015);                                                                               // rocker step
  }
  for (const z of [-0.8, 0.18, 1.16]) g.sideStrip('interior', sec, z - 0.007, z + 0.007, 0.56, 1.95, 1, 6, 0.003);                        // door shut lines
  g.at(0, 1.67, -0.922, 0.204); g.box('PAINT', 0, 0, 0, 0.07, 0.6, 0.05, 0.01);                                                          // windscreen centre post
  for (const wx of [-0.47, 0.47]) { g.at(wx, 1.44, -0.985, 0.204, 0, 0.5); g.box(BLK, 0.14, 0, 0, 0.36, 0.014, 0.02, 0); }
  g.at();
  g.tube('PAINT', [[1.0, 1.3, -1.3], [1.045, 1.43, -1.22], [1.045, 1.5, -1.02], [1.03, 2.0, -0.88]], 0.05, 8); g.tube(MD, [[1.03, 1.99, -0.88], [1.03, 2.09, -0.88]], 0.075, 8); // snorkel
  g.tube(MD, [[0, 1.98, 0.45], [0, 2.02, 0.45]], 0.42, 14, WHITE, 2); g.tube('PAINT', [[0, 2.02, 0.45], [0, 2.045, 0.45]], 0.36, 14, WHITE, 2);                        // roof hatch
  g.push(0, 0, 0, 0, -HP, 0); g.wheel(2.34, 1.0, -0.32, 1, { r: 0.47, w: 0.3, ...MILW }); g.pop();                                        // spare wheel on the tail
  g.box('PAINT', -0.62, 1.0, 2.44, 0.34, 0.46, 0.13, 0.03, grey(0.8)); g.box(MD, -0.62, 1.25, 2.44, 0.1, 0.05, 0.08, 0.01);              // jerry can
  g.tube(MD, [[-0.95, 1.37, 2.2], [-0.95, 1.6, 2.2]], 0.03, 6); g.tube(MD, [[-0.95, 1.6, 2.2], [-0.94, 2.4, 2.15], [-0.9, 3.1, 2.02]], 0.007, 4); // whip antenna
}

export function humvee(ctx, x, z, yaw) {
  const L = local(ctx, x, z, yaw);
  emit(L, built('humvee', buildHumvee), { PAINT: OLV, ...UNLIT }, { PAINT: paintTint(x, z, MIL_VAR), ...UNLIT_T });
  L.col(0, 0, 2.2, 4.8, 0, 1.38, METAL); L.col(0, 0.35, 2.1, 2.5, 1.38, 2.0, METAL);
}

// ---------------------------------------------------------------- army cargo truck (6x6, canvas tilt)
function buildArmyTruck(g) {
  g.gr = [0.5, 1.7, GRIME_MIL];
  buildCab(g, { z0: -3.6, z1: -1.82, hw: 1.19, yb: 0.8, belt: 1.55, roof: 2.28, rake: 0.2, door: 0.85, arch: { z: -2.6, y: 0.55, r: 0.68, y0: 0.8 } });
  // cab face: grille, lamps, bumper, steps, roof hatch
  g.box('interior', 0, 1.2, -3.6, 1.1, 0.42, 0.02, 0); for (let k = 0; k < 5; k++) g.box('PAINT', 0, 1.04 + k * 0.08, -3.612, 1.12, 0.03, 0.02, 0.004);
  g.box(MD, 0, 0.72, -3.63, 2.36, 0.22, 0.12, 0.03);
  for (const sx of [1, -1]) {
    g.box('HEAD', sx * 0.86, 1.2, -3.6, 0.2, 0.2, 0.05, 0.06); g.box('IND', sx * 0.86, 1.0, -3.6, 0.14, 0.07, 0.04, 0.01); g.box(MD, sx * 0.6, 0.72, -3.68, 0.08, 0.12, 0.04, 0.015);
    g.box(MD, sx * 1.1, 0.5, -3.42, 0.16, 0.04, 0.26, 0.01); g.tube(MD, [[sx * 1.12, 0.5, -3.5], [sx * 1.12, 0.8, -3.5]], 0.015, 5, WHITE, 0);   // step
    g.box(MD, sx * 0.42, 0.88, 0.1, 0.09, 0.2, 6.9, 0.01);                                                                               // chassis rails
    g.box('PAINT', sx * 1.215, 1.47, 0.9, 0.05, 0.6, 5.14, 0.012);                                                                       // dropside
    for (let k = 0; k < 7; k++) g.box('PAINT', sx * 1.243, 1.47, -1.52 + k * 0.806, 0.03, 0.62, 0.07, 0.008, grey(0.82));                  // its stakes
    for (let k = 0; k < 7; k++) g.box('fabric_dark', sx * 1.238, 1.85, -1.52 + k * 0.806, 0.014, 0.2, 0.035, 0);                           // tilt straps
    g.box('TAIL', sx * 1.0, 0.95, 3.47, 0.22, 0.1, 0.04, 0.012); g.box('rubber', sx * 1.0, 0.56, 3.36, 0.4, 0.6, 0.02, 0);                 // lamps, mud flaps
    g.box('PAINT', sx * 1.0, 1.0, 2.05, 0.42, 0.05, 2.5, 0.015, grey(0.8));                                                              // tandem mudguard
    for (const z of [-2.6, 1.45, 2.65]) g.wheel(sx * 1.0, 0.55, z, sx, { r: 0.55, w: 0.34, ...MILW, lugs: 16 });
  }
  for (const z of [-2.6, 1.45, 2.65]) axle(g, z, 0.55, 0.85, 0.07);
  g.tube(MD, [[0, 2.27, -2.6], [0, 2.31, -2.6]], 0.36, 14, WHITE, 2);
  g.box('PAINT', 0, 1.1, 0.9, 2.46, 0.14, 5.16, 0.02); g.box('PAINT', 0, 1.47, 3.455, 2.4, 0.6, 0.05, 0.012); g.box('PAINT', 0, 1.5, -1.655, 2.4, 0.66, 0.05, 0.012); // bed, tailgate, headboard
  for (let k = -2; k <= 2; k++) g.box('PAINT', k * 0.5, 1.47, 3.483, 0.07, 0.62, 0.03, 0.008, grey(0.82));
  g.tube('galvanized', [[-0.95, 0.78, -1.5], [-0.95, 0.78, 0.3]], 0.27, 12); g.box('PAINT', 0.95, 0.78, -0.6, 0.5, 0.44, 1.3, 0.03, grey(0.85)); // fuel tank, stowage box
  g.tube(MD, [[0.9, 0.9, -1.74], [0.9, 2.5, -1.74], [0.96, 2.62, -1.74]], 0.045, 8);                                                     // exhaust stack
  // canvas tilt over six hoops, sagging in between
  g.gr = null;
  const PITCH = 0.86, tilt = (z) => { const s = Math.abs(Math.sin((z + 1.68) * Math.PI / PITCH)), xs = 1.235 - CANVAS_SAG * 0.6 * s, yt = 2.93 - CANVAS_SAG * s; return [[0, 1.75, 0, 0, 1], [xs, 1.75, 0, 0, 3], [xs, 2.4, 3, 0.26, 2], [0.7, yt - 0.04, 3, 0.3, 2], [0, yt]]; };
  g.loft({ zs: Array.from({ length: 25 }, (_, i) => -1.68 + i * PITCH / 4), sec: tilt, caps: 3, mat: (s) => (s === 1 ? null : 'camo') });
}

export function armyTruck(ctx, x, z, yaw) {
  const L = local(ctx, x, z, yaw);
  emit(L, built('armytruck', buildArmyTruck), { PAINT: OLV, ...UNLIT }, { PAINT: paintTint(x, z, MIL_VAR), ...UNLIT_T });
  L.col(0, -2.7, 2.4, 1.8, 0, 2.3, METAL); L.col(0, 0.9, 2.5, 5.2, 0, 2.95, METAL);
}

// ---------------------------------------------------------------- eight-wheeled armoured carrier
const APC_T = [
  [-3.30, 1.05, 1.10, 1.25, 1.16, 1.25, 1.19, 1.23, 1.21],
  [-2.75, 0.50, 1.00, 1.43, 1.38, 1.44, 1.72, 1.256, 1.746],
  [-2.50, 0.50, 1.00, 1.43, 1.38, 1.44, 1.97, 1.12, 1.99],
  [3.05, 0.50, 1.00, 1.43, 1.38, 1.44, 1.97, 1.12, 1.99],
  [3.30, 0.62, 1.02, 1.41, 1.38, 1.42, 1.95, 1.10, 1.97],
];
const APC_O = { sill: [0.45, 1, 0.04], k2: [1, 0.03], k3: [1, 0.03], k4: [1, 0.04], sub: [1, 6, 2, 2, 2] };
const APC_ARCH = [-2.3, -0.8, 0.8, 2.3].map((z) => ({ z, y: 0.56, r: 0.64, y0: 0.5 }));
const APC_SLOPE = 0.497;      // lean of the upper hull sides (rad from vertical)

function buildApc(g) {
  const sec = shellSec(APC_T, APC_O);
  const zs = stations([-3.3, -2.75, -2.5, 3.05, 3.3], { crease: [-2.75, -2.5, 3.05], fine: [[-2.97, 2.97, 0.1]], dz: 0.3 });
  g.gr = [0.5, 1.5, GRIME_MIL];
  g.loft({ zs, sec, arches: APC_ARCH, caps: 3, mat: (s) => (s === 1 ? MD : 'PAINT') });
  g.box(MD, 0, 0.57, 0, 1.5, 0.14, 5.6, 0.02);                                                                                         // belly between the wheel houses
  for (const a of APC_ARCH) { g.liner(MD, sec, a, 0.3, LINER, 10); for (const sx of [1, -1]) g.wheel(sx * 1.24, 0.56, a.z, sx, { r: 0.56, w: 0.38, ...MILW, seg: 16 }); }
  // glacis: folded trim vane, rolled tarpaulin, lamps behind brush guards
  g.at(0, 1.6, -2.9, -0.773); g.box('PAINT', 0, 0.022, 0, 1.9, 0.03, 0.78, 0.008, grey(0.85)); for (const sx of [0.6, -0.6]) g.box(MD, sx, 0.045, 0.3, 0.08, 0.03, 0.1, 0.008);
  g.at(); g.tube('camo', [[-0.85, 1.92, -2.7], [0.85, 1.92, -2.7]], 0.13, 8); for (const sx of [0.5, -0.5]) g.tube('fabric_dark', [[sx - 0.02, 1.92, -2.7], [sx + 0.02, 1.92, -2.7]], 0.136, 8, WHITE, 0);
  for (const sx of [1, -1]) {
    g.box(MD, sx * 0.95, 1.33, -3.2, 0.3, 0.16, 0.2, 0.03); g.box('HEAD', sx * 0.95, 1.335, -3.3, 0.2, 0.11, 0.02, 0.02);
    g.tube(MD, [[sx * 0.77, 1.22, -3.3], [sx * 0.77, 1.5, -3.32], [sx * 1.13, 1.5, -3.32], [sx * 1.13, 1.22, -3.3]], 0.012, 5);
    g.box(MD, sx * 0.5, 1.0, -3.33, 0.08, 0.12, 0.06, 0.02);                                                                           // tow eyes
    for (const z of [0.6, 1.4, 2.2]) { g.at(sx * 1.245, 1.75, z, 0, 0, sx * APC_SLOPE); g.box(MD, 0, 0, 0, 0.03, 0.15, 0.27, 0.008); g.box(GL, sx * 0.012, 0.01, 0, 0.03, 0.08, 0.19, 0.006); } // vision blocks
    g.at(); g.box('PAINT', sx * 1.45, 1.2, -1.55, 0.05, 0.3, 0.7, 0.012, grey(0.85));                                                    // side stowage bin
    g.tube(MD, [[sx * 1.445, 1.3, 0.3], [sx * 1.475, 1.3, 0.38], [sx * 1.475, 1.3, 0.92], [sx * 1.445, 1.3, 1.0]], 0.012, 5);            // grab rail
    g.box('PAINT', sx * 0.45, 1.995, 1.95, 0.72, 0.03, 1.05, 0.01, grey(0.85)); g.box(MD, sx * 0.45, 2.015, 1.5, 0.12, 0.025, 0.05, 0.006); // troop hatches
    for (let k = 0; k < 3; k++) g.tube(MD, [[sx * 0.72, 2.3, -0.75 + k * 0.14], [sx * 0.86, 2.43, -0.9 + k * 0.14]], 0.04, 6);           // smoke dischargers
  }
  g.tube(MD, [[1.37, 1.62, -1.2], [1.37, 1.62, 0]], 0.085, 8); g.tube(MD, [[1.37, 1.62, 0], [1.42, 1.62, 0.18]], 0.035, 6);              // exhaust silencer
  g.tube(MD, [[-0.62, 1.98, -1.95], [-0.62, 2.03, -1.95]], 0.3, 12, WHITE, 2);                                                         // driver's hatch and periscopes
  for (let k = -1; k <= 1; k++) g.box(GL, -0.62 + k * 0.2, 2.025, -2.36, 0.16, 0.07, 0.08, 0.012);
  for (let k = 0; k < 6; k++) g.box('interior', 0.6, 1.995, -2.1 + k * 0.11, 0.7, 0.004, 0.05, 0);                                       // engine louvres
  // stern: troop door, lamps, jerry cans
  g.box('PAINT', 0, 1.3, 3.3, 0.9, 1.1, 0.03, 0.012, grey(0.85)); g.box(GL, 0, 1.62, 3.318, 0.16, 0.07, 0.01, 0.003); g.box(MD, 0.34, 1.25, 3.325, 0.05, 0.16, 0.03, 0.008);
  g.box('l_red', 0.95, 1.62, 3.31, 0.16, 0.08, 0.04, 0.012); g.box('TAIL', -0.95, 1.62, 3.31, 0.16, 0.08, 0.04, 0.012);
  for (const sx of [0.85, -0.85]) g.box('PAINT', sx, 1.1, 3.36, 0.34, 0.46, 0.13, 0.03, grey(0.78));
  g.tube(MD, [[-1.0, 1.97, 2.8], [-1.0, 2.2, 2.8]], 0.03, 6); g.tube(MD, [[-1.0, 2.2, 2.8], [-0.99, 3.0, 2.76], [-0.95, 3.7, 2.64]], 0.007, 4);
  // turret: faceted, tapered; mantlet, cannon with muzzle brake, coaxial gun, sight, hatch
  g.gr = null;
  g.prism('PAINT', [[-1.42, 1.99, 0.82], [0.42, 1.99, 0.82], [0.28, 2.58, 0.6], [-1.0, 2.58, 0.6]], 0.8);
  g.box(MD, 0, 2.28, -1.28, 0.4, 0.3, 0.3, 0.05); g.tube(MD, [[0, 2.3, -1.3], [0, 2.3, -2.5], [0, 2.3, -2.5], [0, 2.3, -3.3]], [0.06, 0.06, 0.045, 0.045], 8);
  g.tube(MD, [[0, 2.3, -3.3], [0, 2.3, -3.45]], 0.062, 8); g.tube(MD, [[0.26, 2.3, -1.3], [0.26, 2.3, -1.9]], 0.022, 6);
  g.box(MD, -0.34, 2.65, -0.7, 0.2, 0.14, 0.24, 0.02); g.box(GL, -0.34, 2.655, -0.825, 0.14, 0.08, 0.01, 0.003);
  g.tube(MD, [[0.12, 2.57, -0.15], [0.12, 2.62, -0.15]], 0.27, 12, WHITE, 2); g.box(MD, 0.12, 2.635, 0.1, 0.1, 0.025, 0.05, 0.006);
}

export function apc(ctx, x, z, yaw) {
  const L = local(ctx, x, z, yaw);
  emit(L, built('apc', buildApc), { PAINT: OLV, ...UNLIT }, { PAINT: paintTint(x, z, MIL_VAR), ...UNLIT_T });
  L.col(0, 0, 2.9, 6.6, 0, 2.0, METAL); L.col(0, -0.5, 1.7, 1.9, 2.0, 2.6, METAL);
}

// ---------------------------------------------------------------- crashed helicopter
const HELI_T = [
  [-3.10, 0.75, 1.00, 0.45, 1.20, 0.45, 1.45, 0.30, 1.50],
  [-2.60, 0.40, 0.95, 0.95, 1.35, 0.95, 1.90, 0.60, 2.00],
  [-1.90, 0.28, 1.00, 1.15, 1.50, 1.12, 2.15, 0.75, 2.30],
  [1.60, 0.28, 1.00, 1.15, 1.50, 1.12, 2.15, 0.75, 2.30],
  [2.60, 0.75, 1.20, 0.70, 1.60, 0.65, 2.10, 0.45, 2.25],
  [3.10, 1.25, 1.45, 0.40, 1.75, 0.38, 2.05, 0.28, 2.15],
];
const HELI_O = { sill: [0.3, 3, 0.22], k2: [2, 0.2], k3: [1, 0.05], k4: [3, 0.3], sub: [1, 2, 2, 2, 2], ends: [[-3.1, 1, 0.3, 0.2, 0.15]] };
const HELI_ROLL = 0.16;       // how far the wreck has rolled onto its crushed left skid (rad)
const HELI_DENT = 0.06;       // depth of the crumpling of the fuselage skin (m)

// rotor blade from the hub outwards; segs [[length, bend]], every piece bends further (negative droops)
function blade(g, mat, x, y, z, yaw, segs, chord = 0.3, thick = 0.035) {
  g.push(x, y, z, 0, yaw, 0); let px = 0.15, py = 0, a = 0;
  for (const [len, bend] of segs) { a += bend; g.at(px + Math.cos(a) * len / 2, py + Math.sin(a) * len / 2, 0, 0, 0, a); g.box(mat, 0, 0, 0, len + 0.03, thick, chord, 0.012); px += Math.cos(a) * len; py += Math.sin(a) * len; }
  g.pop();
}

function buildHeli(g) {
  const sec = shellSec(HELI_T, HELI_O);
  const zs = stations([-3.1, -2.6, -1.9, -1.5, -0.9, -0.7, -0.2, 0.3, 0.5, 1.0, 1.6, 2.6, 3.1], { ends: [[-3.1, 1, 0.3]], dz: 0.3 });
  g.push(0.12, 0.02, 0, 0, 0, HELI_ROLL);
  g.loft({ zs, sec, caps: 3,
    mat: (s, z, j, sg) => {
      if (s >= 7 && z < -1.9) return s === 8 ? ['burnt', WHITE, 1] : (sg > 0) === (s === 9) ? [GL, WHITE, 1] : null;                     // cockpit glazing, half of it gone
      if (s === 7 && ((z > -0.9 && z < -0.2) || (z > 0.3 && z < 1.0))) return null;                                                    // cabin windows blown out
      if (sg > 0 && s >= 3 && s <= 7 && z > -0.9 && z < 0.5) return null;                                                              // open cabin door
      if (s === 9 && z > -1.5 && z < -0.7) return null;                                                                                // roof torn open over the fire
      const n = Math.sin(z * 2.3 + sg * 1.3 + j * 0.41) * Math.sin(j * 0.8 - z * 1.1 + sg);
      if (z > -2.0 && z < 1.9) return n > 0.35 ? ['rust', (j & 1) ? RUST_A : RUST_B, 1] : ['burnt', n < -0.4 ? CHAR : WHITE, 1];
      return n > 0.45 ? ['burnt', WHITE, 1] : ['PAINT', n < -0.3 ? grey(0.7) : WHITE, 1];
    },
    warp: (p, sg) => {
      const ax = Math.min(1, Math.abs(p[0]) * 3), n = Math.sin(p[2] * 4.1 + sg * 1.9) * Math.sin(p[1] * 5.3 + p[2] * 1.7);
      p[0] += sg * HELI_DENT * n * ax; p[1] += HELI_DENT * 0.7 * Math.sin(p[2] * 3.3 + Math.abs(p[0]) * 2.1);
      if (p[2] < -2.3) { const k = (-2.3 - p[2]) / 0.8; p[2] += k * 0.22; p[1] -= k * 0.12 * ax; }                                     // crushed nose
    } });
  g.box('interior', 0, 1.25, -0.3, 1.84, 1.5, 3.6, 0);                                                                                 // cabin void behind the holes
  for (const sx of [0.4, -0.4]) { g.at(sx, 0.75, -1.75, 0.2, 0, sx * 0.3); g.box('burnt', 0, 0.3, 0, 0.46, 0.7, 0.1, 0.03, CHAR); }      // seat frames
  g.at();
  g.prism('burnt', [[-0.7, 2.2, 0.5], [2.0, 2.2, 0.42], [1.6, 2.56, 0.3], [-0.3, 2.6, 0.4]], 0.5);                                       // engine cowling
  for (const sx of [1, -1]) g.tube('rust', [[sx * 0.3, 2.42, 1.5], [sx * 0.5, 2.46, 2.0]], 0.1, 8, RUST_A);
  g.tube(MD, [[0, 2.5, 0.5], [0, 2.92, 0.5]], 0.07, 8); g.tube(MD, [[0, 2.88, 0.5], [0, 3.0, 0.5]], 0.2, 10);                           // mast and rotor head
  blade(g, MD, 0, 2.95, 0.5, 0.5, [[2.2, -0.06], [1.6, -0.3], [1.3, -0.45]]);
  blade(g, MD, 0, 2.95, 0.5, 0.5 + HP, [[2.0, -0.04], [1.4, 0.3]]);
  blade(g, MD, 0, 2.95, 0.5, 0.5 + 2 * HP, [[2.4, -0.1], [2.1, -0.4], [0.8, -0.3]]);
  blade(g, MD, 0, 2.95, 0.5, 0.5 + 3 * HP, [[1.1, -0.22]]);
  // tail boom with a broken back, fin, stabiliser, tail rotor
  g.tube('burnt', [[0, 1.72, 2.95], [-0.03, 1.62, 4.4], [-0.06, 1.45, 5.3]], [0.4, 0.33, 0.28], 10, WHITE, 0);
  g.tube('PAINT', [[-0.06, 1.45, 5.3], [-0.09, 1.3, 5.6], [-0.15, 0.8, 6.6], [-0.2, 0.36, 7.6]], [0.28, 0.27, 0.22, 0.17], 10, grey(0.8), 2);
  g.at(-0.15, 0.8, 6.6, -0.4, 0, 0.2); g.box('PAINT', 0, 0.05, 0, 1.0, 0.05, 0.42, 0.015, grey(0.8));
  g.at(-0.2, 0.5, 7.5, -0.3, 0, 0.22); g.box('PAINT', 0, 0.6, 0, 0.09, 1.4, 0.7, 0.03); g.tube(MD, [[0.04, 1.1, 0], [0.16, 1.1, 0]], 0.06, 6);
  g.box(MD, 0.14, 1.1, 0.3, 0.02, 0.1, 0.75, 0.006); g.box(MD, 0.14, 1.32, -0.05, 0.02, 0.5, 0.1, 0.006);                                // tail rotor, one blade bent
  g.at();
  // skids: the right one intact, the left one folded up under the belly
  g.tube(MD, [[1.0, 0.12, -2.15], [1.0, -0.14, -1.8], [1.0, -0.14, 1.5]], 0.045, 6); g.tube(MD, [[-1.0, 0.42, -2.1], [-1.0, 0.19, -1.8], [-1.03, 0.17, 1.5]], 0.045, 6);
  for (const z of [-1.2, 0.9]) { g.tube(MD, [[0.5, 0.32, z], [1.0, -0.14, z]], 0.04, 6); g.tube(MD, [[-0.5, 0.32, z], [-0.86, 0.3, z], [-1.01, 0.17, z]], 0.04, 6); }
  g.pop();
  // torn panels on the ground around it
  g.at(1.75, 0.03, 0.2, 0, 0.3); g.box('PAINT', 0, 0, 0, 0.9, 0.04, 1.25, 0.012, grey(0.75));
  g.at(-1.7, 0.02, 1.9, 0, -0.7); g.box('burnt', 0, 0, 0, 0.7, 0.03, 0.5, 0.01);
  g.at(1.5, 0.02, -2.4, 0, 1.1); g.box('rust', 0, 0, 0, 0.6, 0.03, 0.4, 0.01, RUST_A); g.at();
}

export function heliWreck(ctx, x, z, yaw) {
  const L = local(ctx, x, z, yaw, 0.14);
  emit(L, built('heli', buildHeli), { PAINT: OLV }, { PAINT: paintTint(x, z, MIL_VAR) });
  L.col(0, 0, 2.5, 6.2, 0, 2.5, METAL); L.col(-0.3, 5.4, 0.8, 5.0, 0, 2.3, METAL);
  ctx.fx.addFire(L.wx(0.2, -1.2), 1.7, L.wz(0.2, -1.2), 1.25, true);
  L.quad('pool_amber', 0, 0.05, 0, 20, 20, 0, { rx: -HP });
}
export function burntCar(ctx, x, z, yaw, light = false) {
  sedan(ctx, x, z, yaw, 'burnt', 'car', { burnt: true });
  ctx.fx.addFire(x, 1.2, z, 0.9, light); ctx.B.quad('pool_amber', x, 0.04, z, 12, 12, 0, { rx: -HP });
}
