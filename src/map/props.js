// Street furniture, military props and rooftop details. Visuals go to the static batch,
// collision boxes to the world. Vehicles live in vehicles.js, shared helpers in propkit.js;
// both are re-exported here so callers can keep using `P.<name>`.
// Every prop is real geometry built once by propgeo.js (one cached BufferGeometry per material)
// and stamped into the batch; colliders, ctx.R() calls and fx calls are exactly the gameplay ones.
import * as THREE from 'three';
import { local, rotCollider, HP, METAL, CONC, WOOD } from './propkit.js';
import { model, put, rng, posRng, arcP, smooth, TAU } from './propgeo.js';

export * from './propkit.js';
export * from './vehicles.js';

// ---- look constants (tune by eye) ------------------------------------------------------------
const GRIME = 0.6;          // vertex tint where props meet the ground (1 = no contact darkening)
const CONC_VAR = 0.24;      // shade spread between individual barriers / T-walls
const BAG_VAR = 0.28;       // shade spread between individual sandbags
const CRATE_VAR = 0.22;     // shade spread between crates
const DRUM_VAR = 0.2;       // shade spread between steel drums
const BEAM_LAMP = 0.42;      // street-lamp light shaft strength (tint on beam_warm)
const BEAM_FLOOD = 1.0;     // floodlight light shaft strength (tint on beam_white)
const LENS_K = 1.0;         // street-lamp lens brightness (tint on l_warm)
const GLOBE_K = 0.85;       // plaza-lamp / subway globe brightness
const EMBER_K = 0.6;        // glow of the coals inside burning barrels (tint on l_amber)
const PED_K = 0.55;         // pedestrian "don't walk" panel brightness (tint on l_amber)
const TOPPLED = 0.2;        // share of traffic cones and cafe chairs lying knocked over
const SOOT = 0.75;          // how black the mouth of a burning barrel gets (0..1)
const BAG_TINT = [0.7, 0.74, 0.8];     // sandbag base tint: below 1 darkens, the falling red..blue order greys the orange tan
const TENT_TINT = [1.3, 1.36, 1.0];    // command-tent canvas (multiplies the dark olive 'tent' material; higher = lighter)
const TENT_SAG = 0.09;      // metres the tent roof canvas sags between rafters
const TENT_RIDGE = 3.45;    // tent ridge height (eaves are at 2.4): higher = steeper roof
const NET_TINT = [0.42, 0.7, 0.5];     // scaffold debris-netting colour (tint on chainlink)
const FLOOD_LEN = 5.2, FLOOD_R = 1.6;  // floodlight shaft length and end radius (m); longer or wider than this dips below the ground
const STATUE_LAMP = 0.9;   // glow of the lamp the statue holds up (tint on l_warm)
const MANHOLE_D = 1.1;     // diameter of the steaming manhole decal (m)
const STEP_K = 0.5;        // brightness of the first subway step; each lower one fades towards black
const SCREEN_K = 0.55;      // field-radio screen brightness in the tent (tint on l_green)
const MAG = [[0.6, 0.12, 0.1], [0.12, 0.28, 0.55], [0.7, 0.55, 0.12], [0.6, 0.6, 0.58], [0.1, 0.4, 0.22], [0.5, 0.2, 0.45], [0.75, 0.35, 0.1]];   // magazine covers on the kiosk racks

const PI = Math.PI;
// per-instance shade: a grey level with a slight warm/cool drift, from the prop's own generator
const vary = (r, spread) => { const k = 1 - spread * r(), w = (r() - 0.5) * 0.07; return [k * (1 + w), k, k * (1 - w)]; };
// Height of the walkable surface under a purely visual prop (kerbs raise sidewalks a little).
function groundY(ctx, x, z) { const t = ctx.W.raycast(x, 0.5, z, 0, -1, 0, 0.5, null); return t > 0.15 && t < 0.5 ? 0.5 - t : 0; }
// streaky weathering for concrete: darker at the foot, rain streaks along the length
const stain = (seed, h) => (x, y, z) => (GRIME + (1 - GRIME) * Math.min(1, y / 0.4)) * (0.84 + 0.16 * Math.sin(z * 4.7 + seed) * Math.sin(z * 1.9 + seed * 2.3 + x * 3)) * (y > h * 0.8 ? 0.9 + 0.1 * Math.sin(z * 9 + seed) : 1);

// ---- concrete ----------------------------------------------------------------------------------
const JERSEY = [[-0.31, 0], [0.31, 0], [0.31, 0.085], [0.215, 0.33], [0.178, 0.87], [0.15, 0.9], [-0.15, 0.9], [-0.178, 0.87], [-0.215, 0.33], [-0.31, 0.085]];
const liftLoop = (p, y, z, r) => p.tube([[0, y - 0.03, z - 0.075], [0, y + 0.035, z - 0.06], [0, y + 0.06, z], [0, y + 0.035, z + 0.06], [0, y - 0.03, z + 0.075]], r, 4);
export function barrier(ctx, x, z, yaw) {
  const L = local(ctx, x, z, yaw), r = posRng(x, z), v = (r() * 2) | 0;
  const m = model(ctx, 'barrier' + v, (m) => {
    const c = m.m('concrete'); c.ext(JERSEY, 2.36, { div: 4, skipEdge: [0] }); c.shade(0, stain(v * 2.9 + 0.6, 0.9));
    const d = m.m('interior'); for (const s of [-1, 1]) for (const lz of [-0.72, 0.72]) d.box(0.012, 0.065, 0.3, { p: [s * 0.3105, 0.036, lz] });   // drain slots
    const st = m.m('rust'); for (const lz of [-0.75, 0.75]) liftLoop(st, 0.9, lz, 0.011);
    m.m('galvanized').box(0.05, 0.3, 0.034, { p: [0, 0.5, 1.185], t: 0.65 }).box(0.05, 0.3, 0.034, { p: [0, 0.5, -1.185], t: 0.65 });           // coupling plates
  });
  put(ctx, m, x, 0, z, yaw + (r() < 0.5 ? PI : 0), vary(r, CONC_VAR));
  L.col(0, 0, 0.62, 2.4, 0, 0.9, CONC);
}
export function tWall(ctx, x, z, yaw, h = 3) {
  const L = local(ctx, x, z, yaw), r = posRng(x, z), v = (r() * 2) | 0;
  const m = model(ctx, 'twall' + h + '_' + v, (m) => {
    const c = m.m('concrete');
    c.ext([[-0.4, 0], [0.4, 0], [0.4, 0.1], [0.23, 0.32], [0.23, h - 0.035], [0.195, h], [-0.195, h], [-0.23, h - 0.035], [-0.23, 0.32], [-0.4, 0.1]], 2.46, { div: 3, skipEdge: [0] });
    c.shade(0, stain(v * 3.7 + 1.1, h));
    const d = m.m('interior');   // lifting holes through the slab
    for (const s of [-1, 1]) for (const lz of [-0.7, 0.7]) d.cyl(0.055, 0.055, 0.004, 8, { p: [s * 0.2305, h - 0.5, lz], r: [0, 0, -s * HP], caps: 1 });
    const st = m.m('rust'); for (const lz of [-0.8, 0.8]) liftLoop(st, h, lz, 0.012);
  });
  put(ctx, m, x, 0, z, yaw + (r() < 0.5 ? PI : 0), vary(r, CONC_VAR));
  L.col(0, 0, 0.5, 2.5, 0, h, CONC);
}

// ---- sandbags ----------------------------------------------------------------------------------
const spow = (x, e) => Math.sign(x) * Math.pow(Math.abs(x), e);
const bagModel = (ctx, v) => model(ctx, 'bag' + v, (m) => {
  const p = m.m('sandbag'), a = 0.27, b = 0.175, c = 0.375, s1 = v * 2.3 + 0.7;
  p.surf(8, 7, (u, w, out) => {
    const th = PI * w, ph = TAU * u, rr = Math.pow(Math.abs(Math.sin(th)), 0.5), zz = -c * spow(Math.cos(th), 0.6);
    const lump = 1 + 0.07 * Math.sin(zz * 9 + s1) * Math.cos(ph * 2 + s1);
    let yy = b * rr * spow(Math.sin(ph), 0.75); yy *= yy < 0 ? 0.86 : lump;      // flat underside, lumpy top
    out[0] = a * rr * spow(Math.cos(ph), 0.75) * lump; out[1] = yy - 0.035 * (zz / c) * (zz / c); out[2] = zz;   // ends droop over the row below
  }, { um: 1.4, vm: 0.75 });
  p.shade(0, (x, y) => 0.66 + 0.34 * smooth(-0.16, 0.1, y));                   // shadowed creases between rows
});
export function sandbags(ctx, x, z, yaw, len = 3) {
  const L = local(ctx, x, z, yaw); const n = Math.round(len / 0.72), pitch = len / n, r = posRng(x, z);
  const shade = () => { const t = vary(r, BAG_VAR); t[0] *= BAG_TINT[0]; t[1] *= BAG_TINT[1]; t[2] *= BAG_TINT[2]; return t; };
  const bag = (lx, ly, lz, sx, sz, ry) => put(ctx, bagModel(ctx, (r() * 3) | 0), L.wx(lx, lz), ly, L.wz(lx, lz), yaw + ry + (r() < 0.5 ? PI : 0), shade(), sx, 0.97 + r() * 0.07, sz, 0, (r() - 0.5) * 0.06);
  for (let row = 0; row < 3; row++) {
    const y = 0.15 + row * 0.31, wide = (0.57 - row * 0.03) / 0.54;
    for (let i = 0; i < n - (row % 2); i++) {
      const jx = (ctx.R() - 0.5) * 0.06, jyaw = (ctx.R() - 0.5) * 0.1;
      bag(jx, y, -len / 2 + (0.5 + i + (row % 2) * 0.5) * pitch, wide, pitch / 0.72, jyaw);
    }
    // the staggered row is closed at both ends with a bag laid crosswise, so the wall fills its collision box
    if (row % 2) for (const s of [-1, 1]) bag((r() - 0.5) * 0.03, y, s * (len / 2 - pitch * 0.25), 0.72, 0.84, HP + (r() - 0.5) * 0.1);
  }
  L.col(0, 0, 0.6, len, 0, 0.98, { mat: 'sand', cover: true });
}

// ---- planters ----------------------------------------------------------------------------------
const shrubModel = (ctx, v) => model(ctx, 'shrub' + v, (m) => {
  const f = m.m('foliage'), g = new THREE.IcosahedronGeometry(1, 1), pa = g.attributes.position, s = v * 1.7 + 0.3, r = rng(91 + v);
  for (let i = 0; i < pa.count; i++) {
    const x = pa.getX(i), y = pa.getY(i), z = pa.getZ(i), k = 0.8 + 0.16 * Math.sin(x * 4.1 + s) * Math.sin(z * 3.7 + s * 2) + 0.12 * Math.sin(y * 5.3 + s * 3 + x * 2);
    pa.setXYZ(i, x * k, y * k * 0.92, z * k);
  }
  f.geo(g, { p: [0, 0.8, 0] });
  for (let i = 0; i < 3; i++) { const a = i * 2.1 + r() * 0.8; f.geo(g, { p: [Math.cos(a) * 0.5, 0.42 + r() * 0.2, Math.sin(a) * 0.5], s: 0.5 + r() * 0.12, r: [r() * 3, r() * 6, 0] }); }
  f.shade(0, (x, y) => 0.5 + 0.5 * Math.min(1, y / 1.3));                      // dark inside, lighter crown
  const lv = m.m('leaves');                                                    // leaf cards breaking up the silhouette
  for (let i = 0; i < 9; i++) {
    const a = r() * TAU, e = -0.3 + r() * 1.5, d = 0.78 + r() * 0.14, sz = 0.42 + r() * 0.26;
    lv.quad(sz, sz, { p: [Math.cos(a) * Math.cos(e) * d, 0.8 + Math.sin(e) * d * 0.9, Math.sin(a) * Math.cos(e) * d], r: [r() * 1.2 - 0.8, HP - a + (r() - 0.5), r() * TAU], t: 0.7 + r() * 0.3 });
  }
});
export function planter(ctx, x, z, w = 2, d = 2) {
  ctx.W.add(x - w / 2, 0, z - d / 2, x + w / 2, 0.85, z + d / 2, CONC);
  const r = posRng(x, z), T = 0.1;
  const m = model(ctx, 'planter' + w + '_' + d, (m) => {
    const c = m.m('concrete');
    for (const s of [-1, 1]) {
      c.box(w, 0.85, T, { p: [0, 0.425, s * (d - T) / 2], c: 0.018, skip: [5], t2: GRIME });
      c.box(T, 0.85, d - 2 * T, { p: [s * (w - T) / 2, 0.425, 0], c: 0.018, skip: [5, 2, 3], t2: GRIME });
    }
    m.m('soil').box(w - 2 * T, 0.1, d - 2 * T, { p: [0, 0.73, 0], skip: [0, 1, 2, 3, 5] });
  });
  put(ctx, m, x, 0, z, 0, vary(r, CONC_VAR * 0.6));
  const n = Math.max(1, Math.round((w * d) / 2.5));
  for (let i = 0; i < n; i++) {
    const rr = 0.45 + ctx.R() * 0.35, sx = x + (ctx.R() - 0.5) * (w - 0.8), sz = z + (ctx.R() - 0.5) * (d - 0.8);
    put(ctx, shrubModel(ctx, (r() * 3) | 0), sx, 0.74, sz, r() * TAU, 0.75 + r() * 0.25, rr, rr * 0.9, rr);
  }
}

// ---- crates, ammunition, drums -----------------------------------------------------------------
const crateModel = (ctx) => model(ctx, 'crate', (m) => {
  const c = m.m('crate'), B = 0.085, e = 0.5 - B / 2;
  c.box(0.95, 0.95, 0.95, { p: [0, 0.5, 0], t: 0.84 });                                                   // recessed plank panels
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) c.box(B, 1, B, { p: [sx * e, 0.5, sz * e] });       // corner posts
  for (const y of [B / 2, 1 - B / 2]) for (const s of [-1, 1]) { c.box(1 - 2 * B, B, B, { p: [0, y, s * e] }); c.box(B, B, 1 - 2 * B, { p: [s * e, y, 0] }); }   // battens
  for (const s of [-1, 1]) c.box(1.1, B, 0.02, { p: [0, 0.5, s * 0.485], r: [0, 0, s * 0.72], t: 0.92 });  // diagonal braces
  c.boxUV(0, 1, [0.5, 0, 0.5]);                                                                           // wrap the one crate image over the whole box
  const g = m.m('metal_dark');                                                                            // pressed-steel corners
  for (const sx of [-1, 1]) for (const y of [0.063, 0.94]) for (const sz of [-1, 1]) g.box(0.13, 0.13, 0.13, { p: [sx * 0.44, y, sz * 0.44], t: 0.8 });
});
export function crate(ctx, x, z, size = 0.9, yaw = 0, y = 0) {
  const r = posRng(x + y * 3.1, z);
  put(ctx, crateModel(ctx), x, y, z, yaw + ((r() * 4) | 0) * HP, vary(r, CRATE_VAR), size, size, size);
  ctx.W.add(x - size / 2, y, z - size / 2, x + size / 2, y + size, z + size / 2, WOOD);
}
const ammoModel = (ctx) => model(ctx, 'ammo', (m) => {
  const o = m.m('olive'), g = m.m('galvanized'), y = m.m('plastic_yellow');
  o.box(1.08, 0.35, 0.58, { p: [0, 0.175, 0], c: 0.012, skip: [5], t2: GRIME + 0.1 });
  o.box(1.1, 0.14, 0.6, { p: [0, 0.43, 0], c: 0.014 });                                                   // lid with an overhanging lip
  for (const s of [-1, 1]) {
    o.box(0.05, 0.503, 0.612, { p: [s * 0.34, 0.2515, 0], t: 0.8, skip: [5] });                           // strap bands
    g.box(0.06, 0.1, 0.014, { p: [s * 0.2, 0.36, -0.297], t: 0.8 });                                      // toggle latches (front)
    g.box(0.07, 0.04, 0.012, { p: [s * 0.3, 0.355, 0.296], t: 0.7 });                                     // hinges (back)
    g.tube([[s * 0.545, 0.34, -0.12], [s * 0.588, 0.3, -0.1], [s * 0.588, 0.3, 0.1], [s * 0.545, 0.34, 0.12]], 0.011, 4, { t: 0.6 });   // carry handles
  }
  y.box(0.42, 0.07, 0.004, { p: [-0.22, 0.2, -0.2915], t: 0.5 }).box(0.42, 0.07, 0.004, { p: [0.22, 0.2, 0.2915], t: 0.5 });   // stencil band
});
export function ammoBox(ctx, x, z, yaw = 0) {
  const r = posRng(x, z);
  put(ctx, ammoModel(ctx), x, 0, z, yaw, vary(r, 0.15));
  rotCollider(ctx, x, z, 1.1, 0.6, 0, 0.5, yaw, WOOD);
}
const DR = 0.282;   // drum radius; the hoops and rims stand 1 cm proud
const drumWall = (top) => [[DR, 0], [DR, 0.275], [DR + 0.011, 0.29], [DR + 0.011, 0.305], [DR, 0.32], [DR, 0.585], [DR + 0.011, 0.6], [DR + 0.011, 0.615], [DR, 0.63], [DR, 0.878], [DR + 0.01, 0.89], ...top];
const drumModel = (ctx, mat) => model(ctx, 'drum_' + mat, (m) => {
  const b = m.m(mat);
  b.lathe(drumWall([[DR + 0.01, 0.91], [DR, 0.92], [DR - 0.012, 0.92], [DR - 0.016, 0.898], [DR - 0.016, 0.898], [0, 0.898]]), 12);
  b.shade(0, (x, y, z) => (GRIME + 0.1 + (0.9 - GRIME) * Math.min(1, y / 0.3)) * (0.9 + 0.1 * Math.sin(x * 23 + y * 7) * Math.sin(z * 19)) * (y > 0.89 && x * x + z * z < 0.07 ? 0.7 : 1));
  const g = m.m('galvanized'); g.cyl(0.032, 0.032, 0.014, 6, { p: [0.16, 0.898, 0.06], caps: 1, t: 0.8 }); g.cyl(0.018, 0.018, 0.012, 6, { p: [-0.15, 0.898, -0.1], caps: 1, t: 0.8 });   // bungs
});
export function staticBarrel(ctx, x, z, mat = 'barrel_blue') {
  const r = posRng(x, z);
  put(ctx, drumModel(ctx, mat), x, 0, z, r() * TAU, vary(r, DRUM_VAR));
  ctx.W.add(x - 0.28, 0, z - 0.28, x + 0.28, 0.92, z + 0.28, METAL);
}
const fireDrumModel = (ctx) => model(ctx, 'firedrum', (m) => {
  const b = m.m('rust');
  b.lathe(drumWall([[DR + 0.01, 0.908], [DR + 0.002, 0.92], [DR - 0.008, 0.918]]), 12);
  b.shade(0, (x, y) => (GRIME + (1 - GRIME) * Math.min(1, y / 0.3)) * (1 - SOOT * smooth(0.35, 0.92, y)));   // soot towards the mouth
  m.m('burnt').lathe([[DR - 0.008, 0.918], [DR - 0.014, 0.9], [DR - 0.014, 0.6]], 12);                      // charred inside wall
  const e = m.m('l_amber'); e.lathe([[DR - 0.014, 0.6], [0.12, 0.64], [0, 0.66]], 12, { t: EMBER_K });      // bed of coals
  for (let i = 0; i < 5; i++) { const a = i * 1.257 + 0.3; e.quad(0.05, 0.045, { p: [Math.cos(a) * (DR + 0.003), 0.17 + (i % 2) * 0.05, Math.sin(a) * (DR + 0.003)], r: [0, HP - a, 0], t: EMBER_K }); }   // punched vent holes
});
export function fireBarrel(ctx, x, z) {
  put(ctx, fireDrumModel(ctx), x, 0, z, posRng(x, z)() * TAU);
  ctx.W.add(x - 0.28, 0, z - 0.28, x + 0.28, 0.92, z + 0.28, METAL);
  ctx.fx.addFire(x, 0.9, z, 0.45, false);
  ctx.B.quad('pool_amber', x, 0.04, z, 7, 7, 0, { rx: -HP });
}
// Shootable red barrel: registered so the game can blow it up.
export function explosiveBarrel(ctx, x, z) { ctx.barrels.push({ x, z }); }

// ---- lighting poles ----------------------------------------------------------------------------
// Cobra-head street lamp, built with its arm towards +X.
const lampModel = (ctx, h) => model(ctx, 'lamp' + h, (m) => {
  const d = m.m('metal_dark'), g = m.m('galvanized');
  d.lathe([[0.17, 0], [0.17, 0.035], [0.135, 0.07], [0.13, 0.52], [0.115, 0.6], [0.1, 0.62], [0.092, 0.95], [0.085, 1.0], [0.052, h - 0.06], [0.03, h], [0, h + 0.01]], 8, { t2: GRIME });
  d.tube([[0.04, h - 0.8, 0], [0.22, h - 0.45, 0], [0.62, h - 0.2, 0], [1.15, h - 0.11, 0], [1.6, h - 0.13, 0]], [0.04, 0.038, 0.035, 0.033, 0.032], 6);   // swept arm
  d.box(0.92, 0.13, 0.36, { p: [2.0, h - 0.2, 0], c: 0.05 });                  // luminaire head
  d.box(0.2, 0.09, 0.2, { p: [1.62, h - 0.19, 0] });                           // slip-fitter clamp
  d.cyl(0.035, 0.03, 0.06, 6, { p: [1.85, h - 0.137, 0], caps: 1 });           // photocell
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) g.cyl(0.013, 0.013, 0.05, 5, { p: [sx * 0.105, 0.03, sz * 0.105], caps: 1, t: 0.7 });   // anchor bolts
  m.m('l_warm').lathe(arcP(1, -HP, 0, 3), 8, { p: [2.0, h - 0.263, 0], s: [0.3, 0.05, 0.14], t: LENS_K });   // drop lens
  m.m('beam_warm').lathe([[2.7, 0.06], [0.22, h - 0.31]], 12, { p: [2.0, 0, 0], vv: [1, 0], t: BEAM_LAMP }); // light shaft
});
export function lamp(ctx, x, z, dirX, h = 7.6) {
  const B = ctx.B;
  put(ctx, lampModel(ctx, h), x, 0, z, dirX > 0 ? 0 : PI);
  B.quad('pool_warm', x + dirX * 2.0, 0.035, z, 13, 13, 0, { rx: -HP });
  ctx.W.add(x - 0.12, 0, z - 0.12, x + 0.12, h, z + 0.12, { mat: 'metal' });
}
const plazaLampModel = (ctx) => model(ctx, 'plazalamp', (m) => {
  const d = m.m('metal_dark'), l = m.m('l_warm');
  d.lathe([[0.13, 0], [0.13, 0.3], [0.1, 0.36], [0.085, 0.7], [0.06, 0.78], [0.05, 0.85], [0.042, 3.7], [0.06, 3.76], [0.06, 3.84], [0.035, 3.9], [0.03, 4.28], [0.045, 4.32], [0, 4.42]], 8, { t2: GRIME });
  for (const s of [-1, 1]) {
    d.tube([[s * 0.04, 3.8, 0], [s * 0.2, 3.72, 0], [s * 0.36, 3.78, 0], [s * 0.4, 3.93, 0]], 0.02, 5);   // swan-neck arm
    d.lathe([[0.03, 3.92], [0.09, 3.96], [0.1, 4.0]], 8, { p: [s * 0.4, 0, 0] });                         // globe cup
    d.lathe([[0.055, 4.365], [0.03, 4.395], [0, 4.41]], 6, { p: [s * 0.4, 0, 0] });                       // cap
    const v0 = l.count; l.lathe(arcP(0.2, -1.2, HP, 5, 0, 4.18), 10, { p: [s * 0.4, 0, 0], t: GLOBE_K });
    l.shade(v0, (x, y) => 0.75 + 0.5 * (1 - Math.abs(y - 4.18) / 0.2));                                   // frosted glass: hot centre, dimmer poles
  }
});
export function plazaLamp(ctx, x, z) {
  put(ctx, plazaLampModel(ctx), x, 0, z, posRng(x, z)() < 0.5 ? 0 : PI);
  ctx.B.quad('pool_warm', x, 0.17, z, 9, 9, 0, { rx: -HP });
  ctx.W.add(x - 0.1, 0, z - 0.1, x + 0.1, 4.2, z + 0.1, { mat: 'metal' });
}
// Mast-arm signal: pole at the origin, arm along local -Z, double-faced heads looking along +/-X.
const tlModel = (ctx) => model(ctx, 'trafficlight', (m) => {
  const d = m.m('metal_dark'), yel = m.m('p_taxi'), amb = m.m('blink_amber'), off = m.m('led_dark'), g = m.m('galvanized');
  d.lathe([[0.18, 0], [0.18, 0.03], [0.14, 0.06], [0.135, 0.5], [0.11, 0.58], [0.1, 1.0], [0.08, 6.36], [0.05, 6.4], [0, 6.41]], 8, { t2: GRIME });
  d.tube([[0, 5.75, -0.06], [0, 6.0, -0.35], [0, 6.14, -1.0], [0, 6.22, -2.4], [0, 6.26, -4.7]], [0.075, 0.07, 0.065, 0.055, 0.042], 6, { caps: 2 });   // tapered mast arm
  d.rod([0, 5.3, -0.07], [0, 6.07, -0.75], 0.022, 4);                                                    // arm brace
  const lens = [[0.1, 0], [0.07, 0.022], [0, 0.03]], visor = [[0.118, 0], [0.118, 0.17], [0.108, 0.17], [0.108, 0]];
  for (const lz of [-2.2, -4.2]) {
    d.rod([0, 6.24, lz], [0, 6.04, lz], 0.03, 5);                                                        // hanger
    d.box(0.03, 1.44, 0.6, { p: [0, 5.5, lz] });                                                         // back plate
    yel.box(0.3, 1.12, 0.34, { p: [0, 5.5, lz], c: 0.03, t: 0.7 });                                      // housing
    for (const s of [-1, 1]) for (let k = -1; k <= 1; k++) {
      const o = { p: [s * 0.15, 5.5 + k * 0.36, lz], r: [0, 0, -s * HP] };
      (k === 0 ? amb : off).lathe(lens, 8, o);
      d.lathe(visor, 6, { ...o, a0: (s > 0 ? PI : 0) - 2.2, arc: 4.4 });                                 // hood over each lens
    }
  }
  // pedestrian heads (steady "don't walk") and the push button
  const ped = m.m('l_amber');
  d.box(0.34, 0.34, 0.18, { p: [0, 2.75, -0.2], c: 0.02 }); ped.quad(0.22, 0.22, { p: [0, 2.75, -0.2915], r: [0, PI, 0], t: PED_K });
  d.box(0.18, 0.34, 0.34, { p: [-0.2, 2.75, 0], c: 0.02 }); ped.quad(0.22, 0.22, { p: [-0.2915, 2.75, 0], r: [0, -HP, 0], t: PED_K });
  g.box(0.1, 0.16, 0.06, { p: [0, 1.1, -0.125], t: 0.7 }); g.cyl(0.02, 0.02, 0.012, 6, { p: [0, 1.08, -0.155], r: [-HP, 0, 0], caps: 1 });
});
export function trafficLight(ctx, x, z, yaw, signMat) {
  const L = local(ctx, x, z, yaw);
  put(ctx, tlModel(ctx), x, 0, z, yaw);
  if (signMat) { L.box(signMat, 0, 4.4, -0.9, 0.05, 0.34, 1.5); L.box('metal_dark', 0, 4.4, -0.14, 0.03, 0.4, 0.06); }
  ctx.W.add(x - 0.13, 0, z - 0.13, x + 0.13, 6.4, z + 0.13, { mat: 'metal' });
}

// ---- small street furniture --------------------------------------------------------------------
const hydrantModel = (ctx) => model(ctx, 'hydrant', (m) => {
  const b = m.m('plastic_red'), noz = (r) => [[r, 0], [r + 0.01, 0.05], [r + 0.01, 0.08], [0.02, 0.085], [0, 0.105]];
  b.lathe([[0.15, 0], [0.15, 0.025], [0.105, 0.04], [0.1, 0.42], [0.125, 0.44], [0.125, 0.47], [0.105, 0.49], [0.105, 0.6], [0.12, 0.62], [0.12, 0.645], [0.09, 0.7], [0.045, 0.76], [0.03, 0.765], [0.03, 0.81], [0, 0.815]], 10, { t: 0.8, t2: 0.45 });
  b.lathe(noz(0.045), 5, { p: [0.09, 0.55, 0], r: [0, 0, -HP], t: 0.95 }); b.lathe(noz(0.045), 5, { p: [-0.09, 0.55, 0], r: [0, 0, HP], t: 0.95 });   // hose caps
  b.lathe(noz(0.06), 5, { p: [0, 0.52, -0.09], r: [-HP, 0, 0], t: 0.95 });                                                                        // pumper cap
});
export function hydrant(ctx, x, z) { const r = posRng(x, z); put(ctx, hydrantModel(ctx), x, groundY(ctx, x, z), z, r() * TAU, 0.7 + r() * 0.3); }
// Wire-mesh litter basket with a bag of rubbish.
const binModel = (ctx) => model(ctx, 'bin', (m) => {
  const g = m.m('subway_green'), bag = m.m('plastic_black');
  m.m('chainlink').lathe([[0.25, 0.06], [0.3, 1.02]], 12, { t: [0.4, 0.55, 0.45] });                     // expanded-metal basket
  g.lathe(arcP(0.022, 0, TAU, 4, 0.3, 1.035), 12);                                                       // rolled top rim
  g.lathe([[0, 0.02], [0.262, 0.02], [0.262, 0.02], [0.262, 0.09], [0.25, 0.1]], 12, { t2: GRIME });     // base pan
  for (let i = 0; i < 8; i++) { const a = i * TAU / 8; g.box(0.008, 0.965, 0.03, { p: [Math.cos(a) * 0.279, 0.54, Math.sin(a) * 0.279], r: [0, -a, -0.052], t: 0.85 }); }   // ribs
  bag.lathe([[0.24, 0.1], [0.29, 1.0]], 12, { t: 0.7 });                                                 // liner seen through the mesh
  bag.lathe([[0.29, 1.0], [0.21, 1.075], [0, 1.11]], 12);                                                // heaped, tied bag
});
export function trashCan(ctx, x, z) {
  put(ctx, binModel(ctx), x, 0, z, posRng(x, z)() * TAU);
  ctx.W.add(x - 0.3, 0, z - 0.3, x + 0.3, 1.15, z + 0.3, METAL);
}
const coneModel = (ctx) => model(ctx, 'cone', (m) => {
  const o = m.m('orange');
  m.m('rubber').box(0.38, 0.035, 0.38, { p: [0, 0.0175, 0], c: 0.012 });                                 // weighted square base
  o.lathe([[0.165, 0.035], [0.15, 0.045], [0.097, 0.36]], 8, { t2: 0.55 });
  m.m('plastic_white').lathe([[0.099, 0.36], [0.077, 0.5]], 8, { t: 0.9 });                              // reflective collar
  o.lathe([[0.074, 0.5], [0.032, 0.7], [0.022, 0.715], [0, 0.72]], 8);
});
export function cone(ctx, x, z) {
  const r = posRng(x, z), k = 0.75 + r() * 0.25, gy = groundY(ctx, x, z);
  if (r() < TOPPLED) put(ctx, coneModel(ctx), x, gy + 0.19, z, r() * TAU, k, 1, 1, 1, 0, HP + 0.2);     // knocked over
  else put(ctx, coneModel(ctx), x, gy, z, r() * TAU, k);
}
// A-frame barricade: striped rails on splayed steel legs, a flashing lamp at each end.
const roadblockModel = (ctx) => model(ctx, 'roadblock', (m) => {
  const g = m.m('galvanized'), s = m.m('barricade_stripe'), y = m.m('plastic_yellow'), a = m.m('blink_amber');
  for (const lz of [-0.98, 0.98]) {
    for (const sx of [-1, 1]) g.box(0.045, 1.09, 0.045, { p: [sx * 0.132, 0.53, lz], r: [0, 0, sx * 0.2], t: 0.7, t2: 0.45 });   // legs
    g.box(0.3, 0.035, 0.03, { p: [0, 0.32, lz], t: 0.65 });                                               // spreader
    y.box(0.1, 0.1, 0.13, { p: [0, 1.12, lz], c: 0.012, t: 0.6 });                                        // battery case
    y.cyl(0.086, 0.086, 0.05, 8, { p: [-0.025, 1.245, lz], r: [0, 0, -HP], caps: 0, t: 0.6 });            // lamp body
    for (const sx of [-1, 1]) a.lathe([[0.078, 0], [0.055, 0.02], [0, 0.028]], 8, { p: [sx * 0.025, 1.245, lz], r: [0, 0, -sx * HP] });
  }
  s.box(0.025, 0.2, 2.2, { p: [0, 0.97, 0] });
  for (const sx of [-1, 1]) s.box(0.025, 0.2, 2.2, { p: [sx * 0.155, 0.6, 0], r: [0, 0, sx * 0.2] });
});
export function roadblock(ctx, x, z, yaw) {
  const L = local(ctx, x, z, yaw);
  put(ctx, roadblockModel(ctx), x, 0, z, yaw);
  L.col(0, 0, 0.5, 2.2, 0, 1.1, { mat: 'metal' });
}
const tableModel = (ctx) => model(ctx, 'cafetable', (m) => {
  const d = m.m('metal_dark');
  m.m('steel').lathe([[0, 0.725], [0.39, 0.725], [0.42, 0.74], [0.42, 0.755], [0.41, 0.765], [0.41, 0.765], [0, 0.765]], 16);   // rimmed top
  d.lathe([[0.25, 0], [0.25, 0.02], [0.08, 0.05], [0.035, 0.1], [0.032, 0.66], [0.07, 0.725]], 8, { t2: GRIME });               // weighted foot + column
});
// Bistro chair facing -X (its back is on the +X side).
const chairModel = (ctx) => model(ctx, 'cafechair', (m) => {
  const d = m.m('metal_dark'), s = m.m('plastic_red');
  s.lathe([[0, 0.43], [0.17, 0.43], [0.19, 0.44], [0.19, 0.452], [0.19, 0.452], [0, 0.452]], 10, { t: 0.55 });                  // seat
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) d.rod([sx * 0.19, 0, sz * 0.18], [sx * 0.13, 0.435, sz * 0.13], 0.011, 4);
  d.tube([[0.15, 0.44, -0.13], [0.2, 0.66, -0.15], [0.215, 0.84, -0.09], [0.22, 0.87, 0], [0.215, 0.84, 0.09], [0.2, 0.66, 0.15], [0.15, 0.44, 0.13]], 0.011, 4);   // bent back hoop
  s.box(0.012, 0.1, 0.25, { p: [0.207, 0.74, 0], r: [0, 0, -0.07], t: 0.55 });                                                 // back slat
});
export function cafeSet(ctx, x, z) {
  const r = posRng(x, z), gy = groundY(ctx, x + 0.9, z + 0.9);
  put(ctx, tableModel(ctx), x, 0, z, 0);
  for (let i = 0; i < 3; i++) {
    const a = i * 2.1 + ctx.R() * 0.6, cx = x + Math.cos(a) * 0.85, cz = z + Math.sin(a) * 0.85;
    if (r() < TOPPLED) put(ctx, chairModel(ctx), cx, gy + 0.2, cz, r() * TAU, null, 1, 1, 1, 0, -HP);   // tipped onto its back
    else put(ctx, chairModel(ctx), cx, gy, cz, -a + (r() - 0.5) * 0.8);
  }
  ctx.W.add(x - 0.4, 0, z - 0.4, x + 0.4, 0.78, z + 0.4, { mat: 'metal' });
}

// ---- stalls, subway, steam, military kit, monuments, rooftops ------------------------------------
// Newsstand: serving window on the -X side under a canopy, roller shutters on the ends, door at the back.
const kioskModel = (ctx, neon) => model(ctx, 'kiosk_' + neon, (m) => {
  const d = m.m('metal_dark'), g = m.m('galvanized'), sh = m.m('corrugated'), mag = m.m('plastic_white'), r = rng(404);
  d.box(2.6, 0.12, 3.4, { p: [0, 0.06, 0], t: 0.6 });                                                   // plinth
  d.box(2.54, 2.38, 3.34, { p: [0, 1.31, 0], c: 0.03, skip: [5], t2: GRIME });                          // body
  d.box(2.68, 0.1, 3.48, { p: [0, 2.55, 0], c: 0.02 });                                                 // roof slab
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) g.box(0.05, 2.38, 0.05, { p: [sx * 1.262, 1.31, sz * 1.662], t: 0.55, t2: 0.35 });   // corner angles
  // serving window: lit interior, frame, sill, half-lowered shutter and its housing (the sign hangs on the housing)
  m.m('store_warm').quad(2.8, 1.3, { p: [-1.276, 1.45, 0], r: [0, -HP, 0], abs: true });
  for (const y of [0.79, 2.11]) g.box(0.05, 0.05, 2.92, { p: [-1.285, y, 0], t: 0.6 });
  for (const s of [-1, 1]) g.box(0.05, 1.37, 0.06, { p: [-1.285, 1.45, s * 1.43], t: 0.6 });
  g.box(0.13, 0.035, 2.96, { p: [-1.3, 0.782, 0], c: 0.008, t: 0.75 });
  sh.box(0.02, 0.34, 2.8, { p: [-1.288, 1.93, 0], t: 0.6 }); g.box(0.035, 0.04, 2.8, { p: [-1.29, 1.75, 0], t: 0.5 });
  d.box(0.1, 0.44, 2.96, { p: [-1.3, 2.3, 0], c: 0.015 });
  // magazine racks under the sill
  for (let row = 0; row < 3; row++) {
    const y = 0.2 + row * 0.19;
    g.box(0.06, 0.015, 2.8, { p: [-1.298, y - 0.012, 0], t: 0.5 });
    for (let i = 0; i < 12; i++) { const c = MAG[(r() * MAG.length) | 0], k = 0.6 + r() * 0.4; mag.box(0.015, 0.16, 0.2, { p: [-1.292, y + 0.08, -1.27 + i * 0.231 + (r() - 0.5) * 0.02], r: [0, 0, -0.12], skip: [0, 5], t: [c[0] * k, c[1] * k, c[2] * k] }); }
  }
  // closed roller shutters on both ends, padlocked
  for (const s of [-1, 1]) {
    sh.box(2.0, 1.5, 0.02, { p: [0, 1.4, s * 1.674], t: 0.55, t2: 0.4 });
    g.box(2.1, 0.06, 0.035, { p: [0, 2.18, s * 1.678], t: 0.55 }); g.box(2.1, 0.05, 0.035, { p: [0, 0.63, s * 1.678], t: 0.5 });
    for (const e of [-1, 1]) g.box(0.05, 1.5, 0.035, { p: [e * 1.025, 1.4, s * 1.678], t: 0.55 });
    g.box(0.05, 0.07, 0.03, { p: [0, 0.69, s * 1.7], t: 0.9 });
  }
  // back: service door with louvres and a handle
  d.box(0.02, 2.0, 0.86, { p: [1.276, 1.15, 0.6], t: 1.3 }); g.box(0.03, 0.12, 0.03, { p: [1.295, 1.1, 0.28], t: 0.8 });
  for (let i = 0; i < 4; i++) d.box(0.025, 0.03, 0.6, { p: [1.285, 1.75 + i * 0.07, 0.6], r: [0, 0, 0.5], t: 0.7 });
  d.box(0.02, 0.9, 1.3, { p: [1.276, 1.6, -0.85], t: 0.8 });                                            // poster board
  // canopy on brackets, its work light and the neon edge
  d.box(0.92, 0.05, 3.6, { p: [-1.6, 2.69, 0], r: [0, 0, 0.1], c: 0.015 });
  for (const s of [-1, 1]) d.rod([-1.27, 2.25, s * 1.6], [-1.98, 2.62, s * 1.6], 0.018, 4);
  m.m('l_warm').box(0.07, 0.02, 2.6, { p: [-1.5, 2.668, 0], r: [0, 0, 0.1], t: 0.75 });
  m.m(neon).rod([-2.04, 2.61, -1.76], [-2.04, 2.61, 1.76], 0.022, 5, { caps: 3 });
  // roof clutter: mushroom vent and a condenser box
  d.lathe([[0.1, 0], [0.1, 0.12], [0.17, 0.12], [0.17, 0.16], [0.06, 0.22], [0, 0.22]], 8, { p: [0.5, 2.6, -0.9] });
  g.box(0.62, 0.3, 0.46, { p: [0.35, 2.75, 0.75], c: 0.02, t: 0.55 });
});
export function kiosk(ctx, x, z, yaw, signMat, neon = 'n_cyan') {
  const L = local(ctx, x, z, yaw);
  put(ctx, kioskModel(ctx, neon), x, 0, z, yaw);
  if (signMat) L.box(signMat, -1.34, 2.3, 0, 0.04, 0.42, 2.9);
  L.col(0, 0, 2.6, 3.4, 0, 2.6, METAL);
}
// Street-food cart: stainless body on two wheels and a jockey leg, steamer lids, striped umbrella.
const cartModel = (ctx) => model(ctx, 'foodcart', (m) => {
  const ch = m.m('chrome'), d = m.m('metal_dark'), g = m.m('galvanized'), aw = m.m('awning'), tire = m.m('rubber');
  ch.box(0.92, 0.86, 1.86, { p: [0, 0.75, 0], c: 0.03, t2: 0.6 });                                       // body
  d.box(0.84, 0.1, 1.7, { p: [0, 0.27, 0], t: 0.7 });                                                    // chassis
  g.box(0.98, 0.03, 1.9, { p: [0, 1.185, 0], c: 0.01, t: 0.8 });                                         // worktop
  for (const s of [-1, 1]) {
    for (const z of [-0.5, 0.42]) { ch.box(0.012, 0.52, 0.6, { p: [s * 0.462, 0.72, z], t: 0.75 }); g.box(0.02, 0.03, 0.16, { p: [s * 0.475, 0.9, z], t: 0.6 }); }   // hatches
    tire.cyl(0.26, 0.26, 0.09, 10, { p: [s * 0.44 - 0.045, 0.26, 0.35], r: [0, 0, -HP] });
    g.cyl(0.12, 0.1, 0.1, 8, { p: [s * 0.44 - 0.05, 0.26, 0.35], r: [0, 0, -HP], t: 0.6 });
  }
  d.rod([0, 0.3, -0.78], [0, 0.07, -0.78], 0.025, 5); tire.cyl(0.07, 0.07, 0.05, 8, { p: [-0.025, 0.07, -0.78], r: [0, 0, -HP] });   // jockey wheel
  g.tube([[-0.36, 0.98, 0.92], [-0.36, 1.06, 0.995], [0.36, 1.06, 0.995], [0.36, 0.98, 0.92]], 0.016, 5, { t: 0.8 });                // push bar
  const lid = [[0.17, 0], [0.17, 0.015], [0.12, 0.05], [0.03, 0.065], [0.03, 0.085], [0.042, 0.1], [0, 0.106]];
  g.lathe(lid, 8, { p: [0.1, 1.2, -0.6] }); g.lathe(lid, 8, { p: [-0.12, 1.2, -0.2] });                 // steamer lids
  d.box(0.5, 0.025, 0.36, { p: [0.18, 1.212, 0.16], c: 0.008 });                                         // griddle
  for (let i = 0; i < 3; i++) m.m(i === 1 ? 'plastic_yellow' : 'plastic_red').lathe([[0.03, 0], [0.03, 0.12], [0.012, 0.15], [0.008, 0.19], [0, 0.19]], 6, { p: [-0.36, 1.2, 0.02 + i * 0.09], t: 0.7 });   // sauce bottles
  // umbrella: eight gores in two colours with a hanging valance, ribs, light rope round the rim
  const R = 1.15, UY = 2.2, AY = 2.62, UZ = 0.5, rim = (i) => [Math.cos(i * TAU / 8) * R, UY, UZ + Math.sin(i * TAU / 8) * R], col = [[0.5, 0.07, 0.06], [0.8, 0.74, 0.6]];
  g.rod([0, 1.2, UZ], [0, AY + 0.05, UZ], 0.02, 5, { t: 0.7 });
  for (let i = 0; i < 8; i++) {
    const a = rim(i), b = rim(i + 1), c = col[i % 2];
    aw.poly([[0, AY, UZ], b, a], { t: c });
    aw.poly([a, b, [b[0], UY - 0.14, b[2]], [a[0], UY - 0.14, a[2]]], { t: col[(i + 1) % 2] });
    d.rod([0, AY - 0.015, UZ], [a[0], UY - 0.01, a[2]], 0.008, 3);
  }
  m.m('n_yellow').lathe(arcP(0.012, 0, TAU, 3, R, UY - 0.15), 8, { p: [0, 0, UZ] });
});
export function foodCart(ctx, x, z, yaw) {
  const L = local(ctx, x, z, yaw);
  put(ctx, cartModel(ctx), x, 0, z, yaw);
  L.col(0, 0, 1.0, 1.9, 0, 1.2, METAL);
}
// Subway stair: panelled steel parapets on a granite kerb with a round handrail, two globe posts at the
// mouth (-Z) and treads painted over the dark opening, each one dimmer, so the flight reads as going down.
const subwayModel = (ctx) => model(ctx, 'subway', (m) => {
  const g = m.m('subway_green'), st = m.m('stone_trim'), d = m.m('metal_dark'), c = m.m('concrete'), y = m.m('plastic_yellow');
  const wall = (len) => {                                              // parapet along local Z, centred
    st.box(0.16, 0.3, len, { p: [0, 0.15, 0], c: 0.012, skip: [5] });
    g.box(0.07, 0.7, len, { p: [0, 0.65, 0], t: 0.8, skip: [4, 5] });
    g.box(0.13, 0.06, len, { p: [0, 0.33, 0] }); g.box(0.13, 0.06, len, { p: [0, 1.0, 0], c: 0.01 });
    const n = Math.max(2, Math.round(len / 1.2));
    for (let i = 0; i <= n; i++) g.box(0.13, 0.64, 0.09, { p: [0, 0.665, -len / 2 + 0.045 + (len - 0.09) * i / n], skip: [4, 5] });
    for (let i = 0; i <= n; i++) d.rod([0, 1.03, -len / 2 + 0.1 + (len - 0.2) * i / n], [0, 1.075, -len / 2 + 0.1 + (len - 0.2) * i / n], 0.012, 4);
    d.rod([0, 1.08, -len / 2 + 0.02], [0, 1.08, len / 2 - 0.02], 0.027, 6, { caps: 3 });
  };
  for (const lx of [-1.2, 1.2]) { m.at(lx, 0, 0); wall(4.8); }
  m.at(0, 0, 2.4, 0, HP, 0); wall(2.26); m.at();
  for (const lx of [-1.2, 1.2]) {
    g.box(0.18, 1.06, 0.18, { p: [lx, 0.53, 2.4], c: 0.015, skip: [5] }); g.ball(0.07, 8, 4, { p: [lx, 1.1, 2.4], s: [1, 0.6, 1] });   // back corner posts
    // globe post at the mouth
    g.lathe([[0.12, 0], [0.12, 0.42], [0.1, 0.5], [0.085, 0.56], [0.07, 1.15], [0.082, 1.18], [0.062, 1.22], [0.052, 3.14], [0.075, 3.18], [0.075, 3.22], [0.11, 3.29], [0.12, 3.32]], 8, { p: [lx, 0, -2.4], t2: GRIME });
    const gl = m.m('l_green'), v0 = gl.count; gl.lathe(arcP(0.2, -1.2, HP, 5, 0, 3.5), 10, { p: [lx, 0, -2.4], t: GLOBE_K });
    gl.shade(v0, (x, yy) => 0.75 + 0.5 * (1 - Math.abs(yy - 3.5) / 0.2));
    g.lathe([[0.05, 3.69], [0.025, 3.73], [0, 3.76]], 6, { p: [lx, 0, -2.4] });
  }
  for (const yy of [2.45, 2.95]) d.rod([-1.2, yy, -2.4], [1.2, yy, -2.4], 0.022, 5);                     // sign carrier
  for (let i = 0; i < 9; i++) {
    const k = STEP_K * Math.pow(1 - i / 9.5, 1.7), z = -2.12 + i * 0.47;
    c.quad(2.16, 0.3, { p: [0, 0.166, z + 0.15], r: [-HP, 0, 0], t: k });
    y.quad(2.16, 0.045, { p: [0, 0.167, z - 0.02], r: [-HP, 0, 0], t: k * 1.2 });
  }
});
export function subwayEntrance(ctx, x, z, yaw, signMat) {
  const L = local(ctx, x, z, yaw); // opening faces local -Z
  L.quad('wall_dark', 0, 0.155, 0, 2.2, 4.6, 0, { rx: -HP });
  put(ctx, subwayModel(ctx), x, 0, z, yaw);
  for (const lx of [-1.2, 1.2]) L.col(lx, 0, 0.14, 4.8, 0, 1.1, { mat: 'metal', cover: true });
  L.col(0, 2.4, 2.5, 0.14, 0, 1.1, { mat: 'metal', cover: true });
  if (signMat) L.box(signMat, 0, 2.7, -2.4, 2.3, 0.42, 0.06);
  L.quad('pool_green', 0, 0.04, -3.5, 7, 7, 0, { rx: -HP });
}
// Striped steam vent stack standing over a manhole.
const stackModel = (ctx) => model(ctx, 'steamstack', (m) => {
  const o = m.m('orange'), w = m.m('plastic_white'), R = 0.27, Y = [0.16, 0.7, 1.15, 1.6, 2.05, 2.47];
  m.m('rubber').lathe([[0.43, 0], [0.43, 0.04], [0.31, 0.09], [R + 0.005, 0.16]], 12);                   // moulded base collar
  for (let i = 0; i < 5; i++) (i % 2 ? w : o).lathe([[R, Y[i]], [R, (Y[i] + Y[i + 1]) / 2], [R, Y[i + 1]]], 12, { t: i % 2 ? 0.8 : 1 });
  o.lathe([[R, 2.47], [R + 0.012, 2.478], [R + 0.012, 2.5], [R - 0.02, 2.5]], 12);                       // rolled lip
  m.m('interior').lathe([[R - 0.02, 2.5], [R - 0.02, 1.8]], 12);
  const dirt = (x, y, z) => (0.5 + 0.5 * Math.min(1, y / 0.6)) * (0.86 + 0.14 * Math.sin(x * 21 + y * 5) * Math.sin(z * 17 + y * 3)) * (1 - 0.3 * smooth(2.1, 2.5, y));
  o.shade(0, dirt); w.shade(0, dirt);
});
export function steamStack(ctx, x, z) {
  const gy = groundY(ctx, x, z);
  ctx.B.quad('decal_manhole', x, gy + 0.014, z, 1.3, 1.3, 0, { rx: -HP });
  put(ctx, stackModel(ctx), x, 0, z, posRng(x, z)() * TAU);
  ctx.W.add(x - 0.28, 0, z - 0.28, x + 0.28, 2.5, z + 0.28, { mat: 'metal' });
  ctx.fx.addSteam(x, z, 2.5);
}
export function manholeSteam(ctx, x, z) {
  ctx.B.quad('decal_manhole', x, groundY(ctx, x, z) + 0.014, z, MANHOLE_D, MANHOLE_D, posRng(x, z)() * TAU, { rx: -HP });
  ctx.fx.addSteam(x, z, 0.05);
}
// Mobile floodlight: generator skid, telescoping mast on tripod legs, four tilted LED heads, light shaft.
const floodModel = (ctx) => model(ctx, 'floodlight', (m) => {
  const d = m.m('metal_dark'), g = m.m('galvanized'), o = m.m('olive'), l = m.m('l_white');
  d.box(0.66, 0.06, 0.5, { p: [0, 0.03, 0.1] });                                                        // skid
  o.box(0.6, 0.42, 0.44, { p: [0, 0.27, 0.1], c: 0.02, t2: GRIME });                                    // generator
  for (let i = 0; i < 4; i++) d.box(0.36, 0.018, 0.012, { p: [0, 0.2 + i * 0.05, 0.324] });             // louvres
  g.cyl(0.03, 0.03, 0.03, 6, { p: [0.2, 0.48, 0.2], t: 0.7 }); d.tube([[-0.22, 0.48, 0.22], [-0.22, 0.62, 0.22], [-0.22, 0.66, 0.3]], 0.02, 5);   // filler cap, exhaust
  g.lathe([[0.06, 0.48], [0.06, 1.9], [0.068, 1.9], [0.068, 1.96], [0.05, 1.96], [0.05, 3.3], [0.058, 3.3], [0.058, 3.36], [0.04, 3.36], [0.04, 4.72], [0, 4.73]], 8, { t: 0.7 });
  for (let i = 0; i < 3; i++) {
    const a = -HP + i * TAU / 3, cx = Math.cos(a), cz = Math.sin(a);
    g.rod([cx * 0.07, 1.3, cz * 0.07], [cx * 0.68, 0.02, cz * 0.68], 0.02, 5, { t: 0.65, t2: 0.4 });     // tripod leg
    g.rod([cx * 0.06, 0.62, cz * 0.06], [cx * 0.41, 0.58, cz * 0.41], 0.012, 4, { t: 0.6 });             // its stay
    d.box(0.14, 0.02, 0.14, { p: [cx * 0.68, 0.01, cz * 0.68] });
  }
  d.tube([[0.05, 4.2, 0.04], [0.085, 2.6, 0.06], [0.075, 1.1, 0.08], [0.12, 0.5, 0.2]], 0.011, 4);       // power cable
  for (const hy of [4.2, 4.56]) {
    d.rod([-0.62, hy, 0], [0.62, hy, 0], 0.024, 5, { caps: 3 });
    for (const hx of [-0.33, 0.33]) {
      m.at(hx, hy, -0.07, -0.36);
      d.box(0.56, 0.3, 0.13, { c: 0.02 }); l.quad(0.5, 0.24, { p: [0, 0, -0.067], r: [0, PI, 0] });
      d.box(0.58, 0.014, 0.13, { p: [0, 0.157, -0.1] });                                                 // visor
      for (let i = 0; i < 5; i++) d.box(0.012, 0.26, 0.04, { p: [-0.2 + i * 0.1, 0, 0.08], t: 0.8 });    // cooling fins
      m.at();
    }
  }
  m.m('beam_white').lathe([[0.45, 0], [FLOOD_R, FLOOD_LEN]], 12, { p: [0, 4.38, -0.12], r: [-2.2, 0, 0], vv: [0, 1], t: BEAM_FLOOD });   // aimed 36 deg below level
});
export function floodlight(ctx, x, z, yaw) {
  const L = local(ctx, x, z, yaw);
  put(ctx, floodModel(ctx), x, 0, z, yaw);
  L.quad('pool_white', 0, 0.04, -7, 12, 16, 0, { rx: -HP });
  ctx.W.add(x - 0.1, 0, z - 0.1, x + 0.1, 4.4, z + 0.1, { mat: 'metal' });
}
// Frame tent, ridge along Z, open at the front (-Z) and along both sides (walls rolled up under the
// eaves), canvas back wall with its gable. Only the corner poles, back wall and table collide.
const tentModel = (ctx) => model(ctx, 'tent', (m) => {
  const c = m.m('tent'), f = m.m('galvanized'), d = m.m('metal_dark'), o = m.m('olive'), dk = m.m('fabric_dark');
  const EV = 2.4, RG = TENT_RIDGE, HW = 2.5, HD = 2.0, OV = 0.16, FT = { t: 0.6 }, slope = (RG - EV) / HW, eY = EV - slope * OV;
  // roof slopes: sagging between the three rafters, taut along ridge and eaves
  for (const s of [-1, 1]) c.surf(6, 8, (u, v, out) => {
    const z = -HD - 0.08 + (2 * HD + 0.16) * v, xx = (HW + OV) * (1 - u), bay = Math.abs(Math.sin(PI * z / HD));
    out[0] = s * xx; out[1] = RG - slope * xx - TENT_SAG * Math.sin(PI * u) * (0.3 + 0.7 * bay); out[2] = z;
  }, { flip: s < 0, um: 2.9, vm: 4.2 });
  for (const s of [-1, 1]) {
    c.surf(8, 1, (u, v, out) => { const z = -HD - 0.08 + (2 * HD + 0.16) * u; out[0] = s * (HW + OV + 0.01 * v); out[1] = eY - v * (0.2 + 0.05 * Math.abs(Math.sin(PI * z / HD * 2))); out[2] = z; }, { flip: s < 0, t: 0.85 });   // eave valance
    c.tube([[s * 2.44, 2.2, -1.75], [s * 2.44, 2.15, -0.9], [s * 2.44, 2.2, 0], [s * 2.44, 2.15, 0.9], [s * 2.44, 2.2, 1.75]], [0.07, 0.085, 0.07, 0.085, 0.07], 6, { caps: 3, t: 0.8 });   // rolled-up side wall
    for (const z of [-1.75, 0, 1.75]) dk.box(0.18, 0.2, 0.04, { p: [s * 2.44, 2.22, z] });                                       // its ties
    c.tube([[s * 2.4, 2.32, -1.92], [s * 2.4, 1.6, -1.92], [s * 2.4, 1.25, -1.92], [s * 2.4, 0.7, -1.92], [s * 2.4, 0.06, -1.92]], [0.06, 0.095, 0.05, 0.09, 0.1], 6, { t: 0.82 });   // door flap tied back to the pole
    dk.box(0.13, 0.05, 0.13, { p: [s * 2.4, 1.25, -1.92] });
  }
  // back wall (slightly billowing) and its gable
  c.surf(10, 3, (u, v, out) => { out[0] = -HW + 2 * HW * u; out[1] = EV * v; out[2] = HD + 0.03 * Math.sin(u * PI * 6) * Math.sin(PI * v); }, { um: 5, vm: 2.4, t2: 0.7 });
  c.poly([[-HW, EV, HD], [HW, EV, HD], [0, RG, HD]], { t: 0.92 });
  c.shade(0, () => TENT_TINT);
  // steel frame: corner poles on foot plates, eave beams, three rafter pairs, ridge, back tie beam
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) { f.rod([sx * 2.4, 0, sz * 1.9], [sx * 2.4, EV, sz * 1.9], 0.032, 6, FT); f.box(0.15, 0.012, 0.15, { p: [sx * 2.4, 0.006, sz * 1.9], t: 0.5 }); }
    f.rod([sx * 2.4, EV - 0.02, -1.95], [sx * 2.4, EV - 0.02, 1.95], 0.026, 5, FT);
    for (const z of [-1.9, 0, 1.9]) f.rod([sx * 2.4, EV - 0.02, z], [0, RG - 0.07, z], 0.024, 5, FT);
    // guy lines to pegs
    for (const z of [-1, 0, 1]) {
      const gx = sx * (z ? 3.75 : 3.95), gz = z * 2.55;
      dk.rod([sx * (HW + OV), eY, z * HD], [gx, 0.1, gz], 0.007, 3, { t: 1.6 });
      f.rod([gx - sx * 0.05, 0.22, gz], [gx + sx * 0.03, -0.05, gz], 0.012, 4, { t: 0.5 });
    }
  }
  f.rod([0, RG - 0.07, -1.98], [0, RG - 0.07, 1.98], 0.028, 5, FT); f.rod([-2.4, EV - 0.02, 1.9], [2.4, EV - 0.02, 1.9], 0.024, 5, FT);
  // folding table with a cloth over its front, kit cases stowed underneath
  m.m('wood').box(2.4, 0.04, 0.9, { p: [0, 0.78, 1.2], c: 0.008 });
  for (const sx of [-1, 1]) { for (const sz of [-1, 1]) d.rod([sx * 1.08, 0, 1.2 + sz * 0.4], [sx * 1.08, 0.76, 1.2 + sz * 0.36], 0.016, 4); d.rod([sx * 1.08, 0.3, 0.81], [sx * 1.08, 0.3, 1.59], 0.012, 4); }
  m.m('camo').box(2.3, 0.56, 0.012, { p: [0, 0.5, 0.748], t2: 0.6 });
  o.box(0.95, 0.42, 0.6, { p: [-0.55, 0.21, 1.22], c: 0.015, skip: [5], t2: GRIME }); o.box(0.8, 0.5, 0.52, { p: [0.6, 0.25, 1.25], r: [0, 0.12, 0], c: 0.015, skip: [5], t2: GRIME });
  // on the table: field radio with a lit screen, handset, map sheet, ammunition can
  d.box(0.6, 0.4, 0.3, { p: [0.5, 1.0, 1.38], c: 0.02 }); m.m('l_green').quad(0.44, 0.26, { p: [0.5, 1.02, 1.228], r: [0, PI, 0], t: SCREEN_K });
  d.rod([0.86, 1.2, 1.4], [0.9, 1.75, 1.42], 0.006, 3); d.box(0.07, 0.05, 0.2, { p: [0.05, 0.825, 1.05], r: [0, 0.5, 0], c: 0.012 });
  m.m('plastic_white').quad(0.85, 0.6, { p: [-0.5, 0.803, 1.15], r: [-HP, 0.15, 0], t: [0.62, 0.6, 0.5] });
  o.box(0.3, 0.19, 0.16, { p: [-1.0, 0.895, 1.45], c: 0.01 });
  // lantern hung from the ridge
  d.rod([0, RG - 0.09, 0.4], [0, RG - 0.52, 0.4], 0.004, 3); d.lathe([[0.02, 0.15], [0.075, 0.13], [0.08, 0.115]], 6, { p: [0, RG - 0.67, 0.4] });
  m.m('l_warm').lathe([[0.03, 0], [0.06, 0.03], [0.06, 0.09], [0.035, 0.115]], 6, { p: [0, RG - 0.67, 0.4], t: 0.8 });
});
export function tent(ctx, x, z, yaw) {
  const L = local(ctx, x, z, yaw);
  put(ctx, tentModel(ctx), x, 0, z, yaw);
  for (const lx of [-2.4, 2.4]) for (const lz of [-1.9, 1.9]) L.col(lx, lz, 0.16, 0.16, 0, 2.4, { mat: 'metal' });
  L.col(0, 2.0, 5.0, 0.12, 0, 2.5, { mat: 'cloth' });
  L.col(0, 1.2, 2.4, 0.9, 0, 0.8, WOOD);
}
// Bronze figure in a long coat holding a lamp aloft (facing +Z), on a moulded granite plinth.
const statueModel = (ctx) => model(ctx, 'statue', (m) => {
  const s = m.m('stone_trim'), b = m.m('bronze'), Y0 = 2.28;
  s.box(2.2, 0.34, 2.2, { p: [0, 0.17, 0], c: 0.02, skip: [5] });                                        // base course
  s.box(2.06, 0.1, 2.06, { p: [0, 0.39, 0], c: 0.035 });
  s.box(1.98, 1.4, 1.98, { p: [0, 1.14, 0], skip: [4, 5] });                                             // die
  s.box(2.08, 0.1, 2.08, { p: [0, 1.89, 0], c: 0.035 });
  s.box(2.2, 0.26, 2.2, { p: [0, 2.07, 0], c: 0.025 });                                                  // cornice
  s.shade(0, (x, y, z) => (0.62 + 0.38 * Math.min(1, y / 0.5)) * (y < 1.84 && y > 0.44 ? 0.82 + 0.18 * Math.sin(x * 5.3 + z * 4.1) : 1));   // rain streaks under the cornice
  for (const sg of [-1, 1]) b.box(0.95, 0.5, 0.02, { p: [0, 1.2, sg * 0.995], c: 0.006, t: 0.8 });       // plaques
  b.box(0.95, 0.08, 0.75, { p: [0, 2.24, 0], c: 0.02 });
  const v0 = b.count;
  for (const sx of [-1, 1]) { b.ball(0.1, 8, 4, { p: [sx * 0.11, Y0 + 0.055, 0.07], s: [0.95, 0.6, 1.7] }); b.rod([sx * 0.11, Y0 + 0.04, 0], [sx * 0.1, Y0 + 0.34, 0], 0.075, 6); }   // boots
  b.lathe([[0.2, 0.14], [0.305, 0.14], [0.305, 0.14], [0.29, 0.34], [0.25, 0.78], [0.212, 1.02], [0.2, 1.1], [0.215, 1.2], [0.24, 1.38], [0.245, 1.5], [0.2, 1.6], [0.09, 1.645], [0.065, 1.7], [0.06, 1.77]], 12, { p: [0, Y0, 0], s: [1, 1, 0.68] });   // coat, torso, neck
  b.torus(0.21, 0.022, 12, 4, { p: [0, Y0 + 1.08, 0], s: [1, 1.4, 0.7] });                               // belt
  b.ball(0.115, 10, 6, { p: [0, Y0 + 1.87, 0.012], s: [0.9, 1.12, 1] });                                 // head
  b.lathe([[0.08, 0], [0.19, 0], [0.19, 0], [0.19, 0.012], [0.105, 0.03], [0.1, 0.11], [0.06, 0.13], [0, 0.132]], 10, { p: [0, Y0 + 1.93, 0], r: [0.08, 0, 0] });   // brimmed hat
  b.tube([[0.245, Y0 + 1.52, 0], [0.4, Y0 + 1.63, 0.1], [0.45, Y0 + 1.9, 0.18], [0.45, Y0 + 2.04, 0.2]], [0.078, 0.066, 0.055, 0.045], 6);     // raised arm
  b.ball(0.055, 6, 4, { p: [0.45, Y0 + 2.07, 0.2] }); b.rod([0.45, Y0 + 2.0, 0.2], [0.45, Y0 + 2.22, 0.2], 0.018, 5);
  b.lathe([[0.03, 0], [0.075, 0.03], [0.08, 0.05]], 6, { p: [0.45, Y0 + 2.2, 0.2] }); b.lathe([[0.08, 0.2], [0.03, 0.24], [0, 0.27]], 6, { p: [0.45, Y0 + 2.2, 0.2] });   // lamp cage
  for (let i = 0; i < 4; i++) b.rod([0.45 + Math.cos(i * HP) * 0.075, Y0 + 2.25, 0.2 + Math.sin(i * HP) * 0.075], [0.45 + Math.cos(i * HP) * 0.075, Y0 + 2.4, 0.2 + Math.sin(i * HP) * 0.075], 0.006, 3);
  m.m('l_warm').ball(0.055, 6, 4, { p: [0.45, Y0 + 2.325, 0.2], s: [1, 1.25, 1], t: STATUE_LAMP });
  b.tube([[-0.245, Y0 + 1.52, 0], [-0.31, Y0 + 1.25, 0.02], [-0.3, Y0 + 1.02, 0.12], [-0.27, Y0 + 0.94, 0.19]], [0.078, 0.066, 0.055, 0.045], 6); // lowered arm
  b.ball(0.05, 6, 4, { p: [-0.265, Y0 + 0.92, 0.2] }); b.box(0.05, 0.27, 0.2, { p: [-0.25, Y0 + 0.99, 0.23], r: [0.25, 0, 0.1], c: 0.008 });        // book
  for (const flip of [false, true]) b.surf(6, 6, (u, v, out) => {                                        // cloak off the shoulders (both faces)
    const a = PI * (u - 0.5) * 1.2, w = 0.29 + 0.15 * v;
    out[0] = Math.sin(a) * w; out[1] = Y0 + 1.61 - 1.3 * v; out[2] = -Math.cos(a) * (0.19 + 0.1 * v) - 0.025 * Math.sin(u * PI * 5) * v;
  }, { flip });
  b.shade(v0, (x, y) => 0.72 + 0.28 * smooth(Y0, Y0 + 1.9, y));                                          // weathering gathers low
});
export function statue(ctx, x, z) {
  put(ctx, statueModel(ctx), x, 0, z);
  ctx.W.add(x - 1.1, 0, z - 1.1, x + 1.1, 2.2, z + 1.1, CONC);
  ctx.B.quad('pool_warm', x, 0.17, z + 2.5, 8, 8, 0, { rx: -HP });
}
// Rooftop water tank: timber staves in steel hoops under a conical roof, on a braced steel stand.
const tankModel = (ctx) => model(ctx, 'watertank', (m) => {
  const st = m.m('metal_dark'), w = m.m('wood'), hp = m.m('galvanized'), R = 1.7, Y0 = 2.4, Y1 = 5.6;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) st.box(0.14, 2.3, 0.14, { p: [sx, 1.15, sz], skip: [4, 5], t2: GRIME });
  for (const s of [-1, 1]) {
    for (const yy of [0.9, 2.2]) { st.box(2.14, 0.12, 0.08, { p: [0, yy, s] }); st.box(0.08, 0.12, 2.14, { p: [s, yy, 0] }); }
    st.rod([-1, 0.96, s], [1, 2.14, s], 0.018, 4); st.rod([1, 0.96, s], [-1, 2.14, s], 0.018, 4);
    st.rod([s, 0.96, -1], [s, 2.14, 1], 0.018, 4); st.rod([s, 0.96, 1], [s, 2.14, -1], 0.018, 4);
  }
  for (const zz of [-1.2, -0.4, 0.4, 1.2]) w.box(3.3, 0.14, 0.14, { p: [0, 2.33, zz], t: 0.5 });          // timber bearers
  const v0 = w.count; w.lathe([[0, Y0], [R - 0.02, Y0], [R - 0.02, Y0], [R, Y0 + 0.02], [R, Y0 + 1.1], [R, Y0 + 2.2], [R, Y1]], 24);
  w.shade(v0, (x, yy, z) => { const a = Math.round((Math.atan2(z, x) / TAU + 0.5) * 24) % 24; return (0.6 + 0.4 * (((a * 7) % 11) / 10)) * (0.68 + 0.32 * smooth(Y0, Y0 + 1.8, yy)); });   // stave-to-stave shade, damp low down
  for (const yy of [2.55, 2.86, 3.22, 3.65, 4.15, 4.7, 5.3]) hp.lathe([[R + 0.012, yy - 0.03], [R + 0.012, yy + 0.03]], 24, { t: 0.42 });   // hoops, closer where the pressure is
  m.m('rust').lathe([[R - 0.06, Y1 - 0.02], [R + 0.16, Y1 - 0.02], [R + 0.16, Y1 - 0.02], [R + 0.16, Y1 + 0.03], [0.14, Y1 + 0.95], [0.14, Y1 + 0.95], [0.1, Y1 + 1.05], [0, Y1 + 1.08]], 24, { t: [0.5, 0.52, 0.58] });
  // ladder up the side, fill pipe down through the stand
  for (const zz of [-0.2, 0.2]) hp.rod([R + 0.13, 0.15, zz], [R + 0.13, Y1 + 0.35, zz], 0.016, 4, { t: 0.5 });
  for (let yy = 0.4; yy < Y1 + 0.3; yy += 0.36) hp.rod([R + 0.13, yy, -0.2], [R + 0.13, yy, 0.2], 0.011, 3, { t: 0.5 });
  for (const yy of [2.6, 5.4]) for (const zz of [-0.2, 0.2]) hp.rod([R, yy, zz], [R + 0.13, yy, zz], 0.011, 3, { t: 0.5 });
  st.rod([0.3, 0, 0.25], [0.3, Y0, 0.25], 0.06, 6); st.tube([[-R - 0.07, Y1 - 0.3, 0], [-R - 0.07, 2.3, 0], [-1.1, 2.0, 0], [-1.1, 0, 0]], 0.035, 5);
});
export function waterTank(ctx, x, y, z) {
  const r = posRng(x, z);
  put(ctx, tankModel(ctx), x, y, z, ((r() * 4) | 0) * HP, vary(r, 0.2));
}
// Lattice mast: three legs tapering upwards, ring and diagonal bracing, panel antennas, dish, aviation lights.
const antennaModel = (ctx, h) => model(ctx, 'antenna' + h, (m) => {
  const st = m.m('galvanized'), wh = m.m('plastic_white'), n = Math.max(2, Math.round(h / 1.1)), T = { t: 0.6 };
  const leg = (i, t) => { const a = i * TAU / 3 + 0.5, rr = 0.26 - 0.16 * t; return [Math.cos(a) * rr, h * t, Math.sin(a) * rr]; };
  m.m('concrete').box(0.9, 0.16, 0.9, { p: [0, 0.08, 0], c: 0.02, skip: [5] });                          // ballast pad
  for (let i = 0; i < 3; i++) st.rod(leg(i, 0), leg(i, 1), 0.02, 4, T);
  for (let k = 0; k < n; k++) for (let i = 0; i < 3; i++) {
    const j = (i + 1) % 3; st.rod(leg(i, (k + 1) / n), leg(j, (k + 1) / n), 0.01, 3, T); st.rod(leg(i, k / n), leg(j, (k + 1) / n), 0.009, 3, T);
  }
  st.rod([0, h, 0], [0, h + 1.1, 0], 0.011, 4, T);                                                       // whip
  st.cyl(0.13, 0.13, 0.03, 8, { p: [0, h, 0], t: 0.5 });
  m.m('blink_red').lathe([[0.1, 0], [0.13, 0.05], [0.13, 0.2], [0.07, 0.27], [0, 0.28]], 8, { p: [0, h + 0.03, 0] });   // beacon
  const mid = leg(0, 0.5); m.m('l_red').ball(0.055, 6, 4, { p: [mid[0] * 1.3, mid[1], mid[2] * 1.3], t: 0.8 });       // steady obstruction light
  for (let i = 0; i < 3; i++) {                                                                          // sector panels on stand-offs
    const a = i * TAU / 3 + 0.5, p = leg(i, 0.82), c = Math.cos(a), s = Math.sin(a);
    wh.box(0.07, 0.95, 0.16, { p: [p[0] + c * 0.2, p[1], p[2] + s * 0.2], r: [0, -a, 0], c: 0.015, t: 0.6 });
    st.rod([p[0], p[1] + 0.3, p[2]], [p[0] + c * 0.2, p[1] + 0.3, p[2] + s * 0.2], 0.01, 3, T); st.rod([p[0], p[1] - 0.3, p[2]], [p[0] + c * 0.2, p[1] - 0.3, p[2] + s * 0.2], 0.01, 3, T);
  }
  const q = leg(1, 0.6), qa = TAU / 3 + 0.5;                                                             // microwave drum dish
  wh.lathe([[0, 0], [0.26, 0], [0.26, 0], [0.26, 0.1], [0.26, 0.1], [0.2, 0.12], [0, 0.14]], 10, { p: [q[0] + Math.cos(qa) * 0.12, q[1], q[2] + Math.sin(qa) * 0.12], r: [0, -qa, -HP], t: 0.6 });
});
export function antenna(ctx, x, y, z, h) { put(ctx, antennaModel(ctx, h), x, y, z, posRng(x, z)() * TAU); }

// Sidewalk shed (scaffold): a platform over the pavement with stairs at one end. Runs along Z.
// xIn = building side, xOut = street side. stairsEnd: 'min' or 'max' (which Z end the stairs rise to).
export function scaffold(ctx, xIn, xOut, z0, z1, stairsEnd = 'max') {
  const W = ctx.W, top = 3.0, dir = Math.sign(xOut - xIn);
  const xa = Math.min(xIn, xOut), xb = Math.max(xIn, xOut), ox = (xa + xb) / 2, oz = (z0 + z1) / 2, len = z1 - z0, wid = xb - xa;
  const px = xOut - dir * 0.08, farZ = stairsEnd === 'max' ? z0 : z1, nz = stairsEnd === 'max' ? 1 : -1;
  const sw = 1.5, sx0 = xIn + dir * 0.45, sx1 = sx0 + dir * sw, steps = 10, rise = top / steps, run = 0.55;
  const postZ = []; for (let z = z0 + 0.2; z <= z1 - 0.1; z += 3.2) postZ.push(z);
  const stepZ = (i) => { const zEdge = stairsEnd === 'max' ? z1 + (steps - i) * run : z0 - (steps - i) * run; return [zEdge, stairsEnd === 'max' ? zEdge - run : zEdge + run]; };
  // the model is built around the deck centre so it lands in the right map zone
  const mdl = model(ctx, ['scaffold', xIn, xOut, z0, z1, stairsEnd].join('_'), (m) => {
    const st = m.m('galvanized'), wd = m.m('wood'), gr = m.m('shed_green'), cp = m.m('metal_dark'), r = rng((Math.round(xIn * 31 + z0 * 17) | 0) + 77), ST = { t: 0.7 };
    const xo = xOut - dir * 0.2 - ox, xi = xIn + dir * 0.25 - ox, hx = wid / 2, hz = len / 2, yL = top - 0.115;
    // timber deck: boards laid across on tube ledgers and transoms, fascia boards closing the edges
    const nb = Math.round(len / 0.28), bw = len / nb;
    for (let i = 0; i < nb; i++) wd.box(wid, 0.05, bw, { p: [0, top - 0.025, -hz + (i + 0.5) * bw], skip: i === 0 ? [2] : i === nb - 1 ? [3] : [2, 3], t: 0.62 + r() * 0.38 });
    for (const s of [-1, 1]) { wd.box(0.03, 0.13, len, { p: [s * (hx - 0.015), top - 0.115, 0], t: 0.6 }); wd.box(wid - 0.06, 0.13, 0.03, { p: [0, top - 0.115, s * (hz - 0.015)], t: 0.6 }); }
    for (const x of [xo, xi]) st.rod([x, yL, -hz + 0.04], [x, yL, hz - 0.04], 0.03, 6, ST);
    for (let z = -hz + 0.2; z < hz; z += 1.6) st.rod([-hx + 0.04, yL + 0.055, z], [hx - 0.04, yL + 0.055, z], 0.026, 5, ST);
    // standards with base plates, couplers and knee braces (kept above head height: you walk between the posts)
    for (const pz of postZ) for (const x of [xo, xi]) {
      const z = pz - oz, outer = x === xo, toIn = outer ? -dir : dir;
      st.rod([x, 0.012, z], [x, outer ? top + 2.16 : top - 0.05, z], 0.03, 6, { t: 0.72, t2: 0.4 });
      st.box(0.16, 0.012, 0.16, { p: [x, 0.006, z], t: 0.5 }); wd.box(0.24, 0.035, 0.5, { p: [x, -0.006, z], t: 0.5 });
      cp.box(0.085, 0.085, 0.085, { p: [x, yL, z], t: 1.4 }); cp.box(0.075, 0.07, 0.075, { p: [x, 2.2, z], t: 1.4 });
      for (const s of [-1, 1]) if (Math.abs(z + s * 0.62) < hz) st.rod([x, 2.2, z], [x, yL - 0.02, z + s * 0.62], 0.02, 4, ST);
      st.rod([x, 2.2, z], [x + toIn * 0.62, yL + 0.04, z], 0.02, 4, ST);
    }
    // plywood hoarding on the street side and the far end: sheets on a timber frame
    const hxo = px - ox, np = Math.max(1, Math.round(len / 2.44)), pl = len / np;
    for (let i = 0; i < np; i++) gr.box(0.03, 1.08, pl - 0.008, { p: [hxo + dir * 0.06, top + 0.54, -hz + (i + 0.5) * pl], t: 0.78 + r() * 0.22, t2: 0.6 });
    for (const y of [top + 0.04, top + 1.065]) wd.box(0.075, 0.07, len, { p: [hxo + dir * 0.005, y, 0], t: 0.7 });
    for (let i = 0; i <= np * 2; i++) wd.box(0.07, 0.96, 0.045, { p: [hxo + dir * 0.005, top + 0.55, -hz + 0.03 + (len - 0.06) * i / (np * 2)], skip: [4, 5], t: 0.7 });
    const fz = farZ - oz, nq = Math.max(1, Math.round(wid / 2.44)), ql = wid / nq;
    for (let i = 0; i < nq; i++) gr.box(ql - 0.008, 1.08, 0.03, { p: [-hx + (i + 0.5) * ql, top + 0.54, fz - nz * 0.06], t: 0.78 + r() * 0.22, t2: 0.6 });
    for (const y of [top + 0.04, top + 1.065]) wd.box(wid - 0.2, 0.07, 0.075, { p: [0, y, fz - nz * 0.005], t: 0.7 });
    m.m('n_orange').box(0.02, 0.035, len, { p: [hxo + dir * 0.086, top + 0.2, 0] });                    // warning light rope
    // debris netting above the hoarding, laced to the standards and a top tube
    const net = m.m('chainlink');
    net.quad(len, 1.06, { p: [hxo, top + 1.63, 0], r: [0, dir * HP, 0], t: NET_TINT }); net.quad(wid, 1.06, { p: [0, top + 1.63, fz], r: [0, nz > 0 ? PI : 0, 0], t: NET_TINT });
    st.rod([xo, top + 2.14, -hz + 0.04], [xo, top + 2.14, hz - 0.04], 0.024, 5, ST);
    st.rod([xo, top + 2.14, fz], [xi, top + 2.14, fz], 0.024, 5, ST); st.rod([xi, top, fz], [xi, top + 2.16, fz], 0.026, 5, ST);
    // stair: closed steel steps with tread-plate tops, a yellow nosing and a handrail on the building side
    const sb = m.m('metal_grey'), tp = m.m('tread_plate'), ye = m.m('plastic_yellow'), scx = (sx0 + sx1) / 2 - ox, xr = sx0 + dir * 0.03 - ox, rail = [];
    for (let i = 0; i < steps; i++) {
      const [ze, zn] = stepZ(i), zc = (ze + zn) / 2 - oz, h = (i + 1) * rise;
      sb.box(sw, h - 0.03, run, { p: [scx, (h - 0.03) / 2, zc], skip: [4, 5] });
      tp.box(sw, 0.03, run + 0.02, { p: [scx, h - 0.015, zc + nz * 0.01] });
      ye.box(sw, 0.034, 0.045, { p: [scx, h - 0.016, zc + nz * (run / 2 - 0.01)], t: 0.6 });
      if (i % 3 === 0) { st.rod([xr, h, zc], [xr, h + 1.0, zc], 0.02, 5, ST); rail.push([xr, h + 1.0, zc]); }
    }
    sb.shade(0, (x, y) => GRIME + (1 - GRIME) * Math.min(1, y / 0.6));
    st.tube(rail, 0.022, 5, { t: 0.7, caps: 3 }); st.tube(rail.map((p) => [p[0], p[1] - 0.45, p[2]]), 0.016, 4, ST);
  });
  put(ctx, mdl, ox, 0, oz);
  // collision: deck, standards, hoarding (street side, far end), ten solid steps along Z arriving at the stairsEnd edge
  W.add(xa, top - 0.18, z0, xb, top, z1, { mat: 'wood' });
  for (const z of postZ) for (const x of [xOut - dir * 0.2, xIn + dir * 0.25]) W.add(x - 0.09, 0, z - 0.09, x + 0.09, top, z + 0.09, { mat: 'metal' });
  W.add(px - 0.08, top, z0, px + 0.08, top + 1.1, z1, WOOD);
  W.add(xa, top, farZ - 0.08, xb, top + 1.1, farZ + 0.08, WOOD);
  for (let i = 0; i < steps; i++) {
    const [zEdge, zNext] = stepZ(i);
    W.add(Math.min(sx0, sx1), 0, Math.min(zEdge, zNext), Math.max(sx0, sx1), (i + 1) * rise, Math.max(zEdge, zNext), { mat: 'metal' });
  }
}
