// Street-level dressing for the map: purely visual detail layered on top of the gameplay geometry.
// Called once by buildTimesSquare() after every building, vehicle and prop (and every collider)
// has been placed, right before the static batch is built.
//
//   ctx  = { B: Batch, W: World, R: rng(), fx: Effects, M: materials, barrels: [] }
//   info = { gfx, dyn(key, material) -> key, AV0, AV1, SW, BD, AL, STREETS, BLOCKS, inStreet(z, pad), chestSpots }
//
// Never adds colliders and never draws from ctx.R (it has its own seeded generators), so gameplay and
// the rest of the map layout cannot shift. The world is only QUERIED (boxFree / raycast) to find
// parked vehicles, things litter can pile up against and facades that overhead wires can hang from.
// Everything on the ground is a flat quad a few millimetres up; everything else hangs above 5 m.
import * as THREE from 'three';
import { seeded } from '../gfx/textures.js';
import * as ST from './streettex.js';

// ---- look constants (tune by eye) ----
const DENSITY = 1;               // multiplies every random scatter count (cracks, stains, puddles, litter)
const MAX_DECALS = 2500;         // hard cap on ground quads added by this file
const PAINT_COLOR = 0xc9ccd0;    // road-paint albedo (same as paint_white); yellow markings are a vertex tint of it
const PAINT_OPACITY = 0.88;      // < 1 lets the asphalt grain show through the markings
const PAINT_ROUGH = 0.62;
const YELLOW_TINT = [1, 0.53, 0.04];   // linear multipliers turning the paint into traffic yellow
const TAR_COLOR = 0x070708;      // crack sealant / rubber laid on the road
const TAR_OPACITY = 0.8;
const TAR_ROUGH = 0.2;           // low = wet shine on tar joints, skids and the tyre-polished wheel tracks
const KERB_ROUGH = 0.8;
const KERB_YELLOW = [0.95, 0.66, 0.1], KERB_RED = [0.62, 0.1, 0.07]; // painted kerb runs (tint over white paint)
const KERB_CORNER = 5;           // metres of yellow kerb at every street corner
const HW_METAL = 0.6;            // metalness of cast-iron covers (1 goes black without an environment map)
const LITTER_METAL = 0.6;        // metalness of brass casings / cans
const LITTER_ALPHA_TEST = 0.4;
const LITTER_TINT = [0.42, 0.66]; // brightness range of all litter (wet paper under neon blows out to white above ~0.7)
const GLASS_TINT = 0.38;         // broken-glass crumbs beside the wrecks (keep dim: bright shards read as confetti)
const PATCHES = 1;               // multiplies the number of asphalt repair patches (about 18 at 1)
const PATCH_TINT = [1.05, 1.7];  // brightness range of a repair patch (the decal is near-black; higher = closer to the road)
const PUDDLES = 1;               // multiplies puddle counts
const PUDDLE_SIZE = 1;           // multiplies puddle sizes (kerb, corner and alley puddles are the big ones)
const SKID_LONG_V = true;        // decal_skid variants are assumed to run along v (flip if they come out sideways)
const CABLE_SAG = 0.055;         // sag of overhead wires as a fraction of their span
const CABLE_RADIUS = 0.016;
const FESTOON_LIT = 0;           // fraction of festoon bulbs still burning (0 = the strings are dead)
const STEAM_VENTS = 6;           // extra steam emitters on the subway gratings (max 6)

const HP = Math.PI / 2, PI = Math.PI, TAU = Math.PI * 2, SLAB = 0.14;
// stacking order of the ground layers (metres above the surface they lie on)
const Y_PAINT = 0.013, Y_TAR = 0.015, Y_DECAL = 0.017, Y_HW = 0.02, Y_PUDDLE = 0.023, Y_LITTER = 0.027;
const LANES = [6.75, 10.25, 13.75, 17.25];       // lane centres of each avenue (|x|), plaza side first
const ATLAS4 = [[0.004, 0.004, 0.496, 0.496], [0.504, 0.004, 0.996, 0.496], [0.004, 0.504, 0.496, 0.996], [0.504, 0.504, 0.996, 0.996]];
const STEAM_MANHOLES = [[-15, -52], [15.5, -8], [-9, 36], [16, 66], [-16, -84], [9.5, 90], [40, -21], [-40, 21], [-50, -70], [50, 30]]; // placed by the map
const MILITARY = [[9, 84], [-16, 82], [9.5, 86], [-9, -84], [16, -82], [-9.5, -86], [-4.3, 0], [4.3, 5], [0, 11], [2.6, -12.6], [12, 56], [-12, -52], [36, 21], [-36, -21], [-36, 65], [36, -65]]; // sandbag positions
const WRECKS = [[-9.5, 21, 2.6], [10.5, -22, 2.6], [0.5, 42, 3.4], [-13.5, -36, 3.6], [10.3, 38.5, 3.2], [17.1, 48, 3]]; // x, z, radius of the glass ring
const LITTER_SIZE = { news1: 0.75, news2: 0.7, flyer: 0.45, flyers: 0.9, cup: 0.36, wrap: 0.8, leavesA: 1, leavesB: 1, glassA: 1.1, glassB: 1.3, casingsA: 0.9, casingsB: 0.9, butts: 0.7, bag: 0.66, can: 0.5, scraps: 0.85 };
const FLYER_TINTS = [[1, 0.55, 0.6], [0.6, 0.8, 1], [1, 0.9, 0.5], [0.7, 1, 0.7], [1, 1, 1]];
const SPRAY_TINTS = [[1.35, 0.42, 0.06], [0.1, 0.35, 1.3], [1.3, 0.1, 0.08], [0.15, 0.9, 0.2], [1.35, 0.3, 0.7], [1.2, 1.2, 1.2]];

function rng(seed) {
  const r = seeded(seed);
  r.f = (a, b) => a + r() * (b - a); r.pick = (a) => a[(r() * a.length) | 0]; r.sign = () => (r() < 0.5 ? -1 : 1);
  r.n = (k) => Math.max(0, Math.round(k * DENSITY * (0.85 + r() * 0.3)));   // scatter count
  r.ends = () => { const t = r(); return t < 0.5 ? 2 * t * t : 1 - 2 * (1 - t) * (1 - t); }; // 0..1 biased towards both ends
  return r;
}
function mkGeo(pos, nor, uv, idx) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  if (uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); return g;
}
const BULB = new THREE.OctahedronGeometry(1, 0), LENS = new THREE.CircleGeometry(1, 12);
const heading = (dx, dz) => Math.atan2(-dx, -dz);   // quad yaw that points a marking's "up" along the travel direction

export function addStreetDetail(ctx, info) {
  const { B, W, fx, M } = ctx, { dyn, AV0, AV1, SW, BD, AL, STREETS, BLOCKS } = info;
  const stats = { decals: 0 };
  const plazaHalf = (z) => (Math.abs(z) >= 70 ? 7.5 : AV0);
  const inBlock = (z) => BLOCKS.some(([a, b]) => z >= a && z <= b);
  // height of the surface a decal lies on: pavement / plaza slabs are 14 cm above the asphalt
  // (pad widens the pavement towards the facades: a decal may tuck under a wall but never overhang a kerb)
  const gy = (x, z, pad = 0) => { const ax = Math.abs(x); return inBlock(z) && ((ax >= AV1 && ax <= SW + pad) || ax <= plazaHalf(z)) ? SLAB : 0; };
  const open = (x, z, r = 0.45) => { const y = gy(x, z); return W.boxFree(x - r, y + 0.3, z - r, x + r, y + 1.6, z + r); };
  const solid = (x, z) => !W.boxFree(x - 0.12, 0.4, z - 0.12, x + 0.12, 1.3, z + 0.12);   // is there a wall / kerbside object here
  const nearAny = (list, x, z, d) => list.some((p) => Math.abs(p[0] - x) < d && Math.abs(p[1] - z) < d);

  // one flat quad on the ground; on a slab it must not overhang the slab edge (chk)
  const flat = (mat, x, z, w, h, ry = 0, uv = null, tint = null, lift = Y_DECAL, chk = true) => {
    if (stats.decals >= MAX_DECALS) return false;
    const y = gy(x, z);
    if (chk && y > 0) { const e = Math.max(w, h) * 0.5; if (!gy(x - e, z, 1) || !gy(x + e, z, 1) || !gy(x, z - e) || !gy(x, z + e)) return false; }
    B.quad(mat, x, y + lift, z, w, h, ry, { rx: -HP, uv, tint });
    stats.decals++; stats[mat] = (stats[mat] || 0) + 1; return true;
  };

  // ---------------------------------------------------------------- materials (6 extra, all share atlases)
  // The four ground layers are named decal_* so the planar mirror pass skips them like the other flat decals.
  const paintT = ST.paintAtlas(), tarT = ST.tarAtlas(), hwT = ST.hardwareAtlas(), kerbT = ST.kerbTexture(), litT = ST.litterAtlas(), signT = ST.signAtlas();
  const off = (f) => ({ polygonOffset: true, polygonOffsetFactor: f, polygonOffsetUnits: f });
  const reg = (key, mat, order = 0) => { dyn(key, mat); M[key].receive = true; if (order) M[key].order = order; return key; }; // ground layers take shadows
  const PAINT = reg('decal_sd_paint', new THREE.MeshStandardMaterial({ color: PAINT_COLOR, roughness: PAINT_ROUGH, alphaMap: paintT.tex, transparent: true, opacity: PAINT_OPACITY, depthWrite: false, ...off(-2) }));
  const TAR = reg('decal_sd_tar', new THREE.MeshStandardMaterial({ color: TAR_COLOR, roughness: TAR_ROUGH, alphaMap: tarT.tex, transparent: true, opacity: TAR_OPACITY, depthWrite: false, ...off(-3) }), 1);
  const HW = reg('decal_sd_hardware', new THREE.MeshStandardMaterial({ map: hwT.tex, roughnessMap: hwT.orm, metalnessMap: hwT.orm, roughness: 1, metalness: HW_METAL, ...off(-4) }));
  const KERB = reg('sd_kerb', new THREE.MeshStandardMaterial({ map: kerbT.tex, roughness: KERB_ROUGH, ...off(-1) }));
  const LITTER = reg('decal_sd_litter', new THREE.MeshStandardMaterial({ map: litT.tex, roughnessMap: litT.orm, metalnessMap: litT.orm, roughness: 1, metalness: LITTER_METAL, alphaTest: LITTER_ALPHA_TEST, ...off(-5) }));
  const SIGN = reg('sd_sign', new THREE.MeshStandardMaterial({ map: signT.tex, roughness: 0.85, alphaTest: 0.5, side: THREE.DoubleSide }));

  // ---------------------------------------------------------------- kerbstones
  // A thin granite shell over the sharp slab edges: 2.5 cm proud face, rounded nose, top strip that
  // feathers back into the paving. Profile rows: [inward offset, height, v, normal(in), normal(up)].
  const kr = rng(1777);
  const KP = [[-0.025, 0, 0, -1, 0], [-0.025, 0.1, 0.3, -0.92, 0.38], [-0.01, 0.14, 0.42, -0.6, 0.8], [0.016, 0.153, 0.5, -0.2, 0.98], [0.2, SLAB + 0.0005, 1, 0, 1]];
  const kerb = (x0, z0, x1, z1, nx, nz, rows, tint) => {       // edge from (x0,z0) to (x1,z1); (nx,nz) points into the slab
    if ((x1 - x0) * -nz + (z1 - z0) * nx < 0) { let t = x0; x0 = x1; x1 = t; t = z0; z0 = z1; z1 = t; }
    const mx = (x0 + x1) / 2, mz = (z0 + z1) / 2, u0 = kr(), u1 = u0 + Math.hypot(x1 - x0, z1 - z0) / 2.4, pos = [], nor = [], uvs = [], idx = [], n = KP.length;
    for (let e = 0; e < 2; e++) for (const [d, y, v, na, nb] of KP) {
      const k = 1 / Math.hypot(na, nb);
      pos.push((e ? x1 : x0) - mx + nx * d, y, (e ? z1 : z0) - mz + nz * d); nor.push(nx * na * k, nb * k, nz * na * k); uvs.push(e ? u1 : u0, rows[0] + (rows[1] - rows[0]) * v);
    }
    for (let i = 0; i < n - 1; i++) idx.push(i, n + i, n + i + 1, i, n + i + 1, i + 1);
    B.geom(KERB, mkGeo(pos, nor, uvs, idx), mx, 0, mz, 0, 1, 1, 1, 0, 0, tint);
  };
  const stone = () => { const v = kr.f(0.82, 1); return [v, v, v]; };
  for (const [za, zb] of BLOCKS) {
    const ph = plazaHalf((za + zb) / 2);
    for (const s of [-1, 1]) {
      // avenue side: yellow at the corners, sometimes a red fire zone mid-block
      const yA = Math.abs(za) < 98 ? KERB_CORNER : 0, yB = Math.abs(zb) < 98 ? KERB_CORNER : 0, segs = []; let z = za - 0.025;
      if (yA) { segs.push([z, za + yA, 1]); z = za + yA; }
      if (kr() < 0.6) { const r0 = za + yA + 4 + kr() * (zb - za - yA - yB - 18); segs.push([z, r0, 0], [r0, r0 + 9, 2]); z = r0 + 9; }
      segs.push([z, yB ? zb - yB : zb + 0.025, 0]); if (yB) segs.push([zb - yB, zb + 0.025, 1]);
      for (const [a, b, kind] of segs) kerb(s * AV1, a, s * AV1, b, s, 0, kind ? kerbT.painted : kerbT.plain, kind === 1 ? KERB_YELLOW : kind === 2 ? KERB_RED : stone());
      kerb(s * ph, za - 0.025, s * ph, zb + 0.025, -s, 0, kerbT.plain, stone());                                  // plaza side
      kerb(s * (AV1 - 0.025), za, s * SW, za, 0, 1, kerbT.plain, stone()); kerb(s * (AV1 - 0.025), zb, s * SW, zb, 0, -1, kerbT.plain, stone()); // pavement ends
    }
    kerb(-ph - 0.025, za, ph + 0.025, za, 0, 1, kerbT.plain, stone()); kerb(-ph - 0.025, zb, ph + 0.025, zb, 0, -1, kerbT.plain, stone());       // plaza ends
  }

  // ---------------------------------------------------------------- extra road paint (worn)
  const pr = rng(1201);
  const white = () => { const v = pr.f(0.7, 1); return [v, v, v]; };
  const yellow = () => { const v = pr.f(0.75, 1); return [YELLOW_TINT[0] * v, YELLOW_TINT[1] * v, YELLOW_TINT[2] * v]; };
  const paint = (cell, x, z, w, h, ry = 0, tint = null) => gy(x, z) === 0 && flat(PAINT, x, z, w, h, ry, paintT.uv[cell], tint || white(), Y_PAINT, false);
  STREETS.forEach(([za, zb], si) => {
    const zc = (za + zb) / 2;
    for (const s of [-1, 1]) {
      // avenue approach: the east avenue (x > 0) runs towards -z, the west avenue towards +z
      const dz = -s, zs = dz < 0 ? zb + 4.75 : za - 4.75, ph = plazaHalf(zs), ry = heading(0, dz), x0 = ph + 0.35, x1 = AV1 - 0.3;
      paint('stripe', s * (x0 + x1) / 2, zs, 0.45, x1 - x0, HP);                                                  // stop line
      LANES.forEach((lx, i) => {
        if (lx < ph + 1.3 || pr() < 0.12) return;
        const cell = i === 0 ? 'arrowL' : i === 3 ? 'arrowSR' : 'arrowS';
        paint(cell, s * lx, zs - dz * 7.5, 3.6 * (i === 0 ? 0.429 : i === 3 ? 0.5 : 0.357), 3.6, ry);
      });
      if ((s > 0 && si === 2) || (s < 0 && si === 1)) paint('hatch', s * 12, zc, 12.6, 8.6, 0, yellow());      // yellow box junction
      for (let z = za + 0.75; z < zb - 0.3; z += 1.3) paint('stripe', s * 22.2, z, 0.6, 3.2, HP);                 // zebra carrying the pavement across
      // side street: STOP bar + legend for the lane running towards the avenue
      const zl = zc - s * 1.65;
      paint('stripe', s * 25, zl, 0.45, 2.9, 0); paint('STOP', s * 28.3, zl, 2.3, 2.6, heading(-s, 0));
      // cycle lanes along both building lines
      for (const side of [-1, 1]) {
        const lz = side < 0 ? za + 1.75 : zb - 1.75, bz = side < 0 ? za + 0.95 : zb - 0.95;
        for (let k = 0; k < 3; k++) if (pr() < 0.9) paint('stripe', s * (29.5 + k * 6.2), lz, 0.14, 6, HP);
        for (const bx of [31.5, 41]) paint('bike', s * bx, bz, 1.05, 1.84, heading(side, 0));
      }
      if ((si + (s > 0 ? 0 : 1)) % 2 === 0) { const zk = zc + s * 1.65, rk = heading(s, 0); paint('KEEP', s * 39.6, zk, 2.2, 2.4, rk); paint('CLEAR', s * 42.6, zk, 2.2, 2.4, rk); } // alley mouth
    }
  });
  for (const [s, z] of [[1, 41], [1, 11], [-1, -55], [-1, -11]]) { const dz = -s, ry = heading(0, dz); paint('BUS', s * 17.25, z, 2.5, 2.6, ry); paint('ONLY', s * 17.25, z + dz * 3.5, 2.5, 2.6, ry); }
  for (const s of [-1, 1]) for (const lx of [10.25, 13.75]) paint('SLOW', s * lx, -s * 79, 2.5, 2.6, heading(0, -s));   // run-up to the checkpoints
  for (const [s, za, zb] of [[1, -60, -26], [1, 70, 98], [-1, 26, 60], [-1, -98, -70]]) for (let z = za + 7; z <= zb - 7; z += 5.8) { // parking bay ticks
    paint('stripe', s * 17.8, z, 0.12, 2.2, HP); paint('stripe', s * 16.7, z, 0.12, 1.1, 0);
  }
  for (const [s, z] of [[1, -44], [1, 40], [-1, -8], [-1, 48], [1, 84], [-1, -82]]) paint('hatch', s * 47.7, z, 6, 2.6, HP, yellow());  // loading bays in the alleys
  const spray = (x, z) => flat(PAINT, x, z, 1.1, 0.95, pr.f(0, TAU), paintT.uv[pr() < 0.5 ? 'sprayA' : 'sprayB'], pr.pick(SPRAY_TINTS), Y_PAINT + 0.001);

  // ---------------------------------------------------------------- street hardware
  const hr = rng(2903), HU = hwT.uv;
  const hw = (cell, x, z, w, h, ry = 0, chk = true) => flat(HW, x, z, w, h, ry, HU[cell], null, Y_HW, chk);
  const drains = [];
  for (const [za, zb] of BLOCKS) {
    const ph = plazaHalf((za + zb) / 2);
    for (const s of [-1, 1]) {
      for (let z = za + 3 + hr.f(0, 1.5); z < zb - 2; z += 6) hw('joint', s * 22.1, z, 5.7, 0.07, 0, false);              // pavement expansion joints
      for (const z of [za + 5.2, (za + zb) / 2 + hr.f(-3, 3), zb - 5.2]) {                                              // storm drains in the gutter
        flat('decal_grate', s * 18.7, z, 0.52, 0.95, 0, null, null, Y_HW, false); drains.push([s * 18.7, z]);
        B.quad('interior', s * (AV1 - 0.031), 0.055, z, 0.9, 0.07, -s * HP);                                             // inlet slot in the kerb face
      }
    }
    for (let z = za + 4 + hr.f(0, 2); z < zb - 2; z += 8) hw('joint', 0, z, ph * 2 - 0.5, 0.08, 0, false);                 // plaza expansion joints
  }
  for (const [za, zb] of STREETS) for (const s of [-1, 1]) {
    for (const zz of [za - 2.2, zb + 2.2]) { hw('tactile', s * 19.5, zz, 3, 0.6, HP, false); hw('tactile', s * (plazaHalf(zz) - 0.5), zz, 3, 0.6, HP, false); } // avenue crossings
    hw('tactile', s * 22.2, za - 0.5, 3, 0.6, 0, false); hw('tactile', s * 22.2, zb + 0.5, 3, 0.6, 0, false);          // side-street crossings
    for (const z of [za + 0.34, zb - 0.34]) { const x = s * hr.f(27, 30); flat('decal_grate', x, z, 0.95, 0.52, 0, null, null, Y_HW, false); drains.push([x, z]); }
  }
  for (const s of [-1, 1]) for (const z of [-80, -45, -5, 35, 78]) { const zz = z + hr.f(-3, 3); flat('decal_grate', s * 50, zz, 0.7, 0.7, 0, null, null, Y_HW, false); drains.push([s * 50, zz]); } // alley gullies
  // subway ventilation gratings set into the pavement beside the kerb, some breathing steam
  let steam = 0;
  for (const [s, z0, z1] of [[1, 3, 11], [-1, 36, 46], [1, -52, -44], [-1, -12, -4], [1, 74, 82], [-1, -86, -78]]) {
    for (let z = z0; z < z1; z += 1.3) flat('decal_grate', s * 20.4, z + 0.65, 1.5, 1.28, 0, null, null, Y_HW);
    for (let z = z0 + 1.3; z < z1 && steam < Math.min(6, STEAM_VENTS); z += 1.3) if (open(s * 20.4, z, 0.6)) { fx.addSteam(s * 20.4, z, SLAB + 0.06); steam++; break; }
  }
  // manholes: lanes, side streets, alleys (the map already has ten steaming ones)
  const manholes = [];
  for (const [lx, z] of [[10.25, -88], [13.75, -74], [10.25, -41], [13.75, -30], [6.75, -8], [13.75, 9], [10.25, 31], [13.75, 53], [10.25, 77], [13.75, 92]]) manholes.push([lx, z], [-lx, -z + 3]);
  for (const [za, zb] of STREETS) manholes.push([35 + hr.f(-4, 4), (za + zb) / 2 + 1.6], [-35 + hr.f(-4, 4), (za + zb) / 2 - 1.6]);
  manholes.push([50.4, -58], [-49.6, -22], [50.2, 8], [-50.3, 52]);
  for (const [x, z] of manholes) {
    if (nearAny(STEAM_MANHOLES, x, z, 4)) continue;
    flat('decal_manhole', x, z, 1.16, 1.16, hr.f(0, TAU), null, null, Y_HW, false);
    if (hr() < 0.4) spray(x + hr.f(-1.6, 1.6), z + hr.f(-1.6, 1.6));
  }
  // small utility covers: square to the kerb, clustered like real service runs
  const plate = (x, z) => { const c = hr.pick(['plateA', 'plateB', 'valve', 'valve', 'survey', 'hydrant', 'gas']); const w = c === 'plateA' ? 0.8 : c === 'plateB' ? 0.62 : 0.36; return hw(c, x, z, w, c === 'plateB' ? 0.93 : w, hr() < 0.5 ? 0 : HP); };
  for (let i = 0, n = hr.n(26); i < n; i++) { const s = hr.sign(), z = hr.f(-96, 96), x = s * hr.f(19.8, 24.2); if (gy(x, z) && plate(x, z) && hr() < 0.5) plate(x + hr.f(-0.3, 0.3), z + hr.f(0.9, 1.6)); }
  for (let i = 0, n = hr.n(20); i < n; i++) { const s = hr.sign(), z = hr.f(-95, 95), x = s * (hr.pick([8.5, 12, 15.5, 18.2]) + hr.f(-0.4, 0.4)); if (!gy(x, z)) { plate(x, z); if (hr() < 0.3) spray(x + hr.f(-1, 1), z + hr.f(-1, 1)); } }
  for (let i = 0, n = hr.n(10); i < n; i++) plate(hr.sign() * hr.f(47, 53), hr.f(-96, 96));

  // ---------------------------------------------------------------- tar, tyre polish, skid marks
  const tr = rng(3307), flip = () => (tr() < 0.5 ? 0 : PI);
  const tar = (cell, x, z, w, h, ry = 0, lift = Y_TAR) => flat(TAR, x, z, w, h, ry, tarT.uv[cell], null, lift, false);
  for (const [za, zb] of [...BLOCKS, ...STREETS]) for (const s of [-1, 1]) for (const lx of LANES) for (const o of [-0.82, 0.82]) { // two polished bands per lane
    const x = s * (lx + o + tr.f(-0.05, 0.05)), zc = (za + zb) / 2;
    if (Math.abs(x) < plazaHalf(zc) + 0.45 || tr() < 0.07) continue;
    tar('track', x, zc, 0.62, zb - za, flip());
  }
  for (const [za, zb] of STREETS) for (const s of [-1, 1]) for (const side of [-1, 1]) for (const o of [-0.8, 0.8]) tar('track', s * 32.5, (za + zb) / 2 + side * 1.65 + o, 0.6, 27, HP + flip());
  for (const [za, zb] of BLOCKS) for (const s of [-1, 1]) {
    let z = za + tr.f(0, 6);                                                                                           // paving seam beside the centre lane line
    while (z < zb - 6) { const len = Math.min(tr.f(6, 13), zb - z); if (tr() < 0.7) tar('joint', s * (12.33 + tr.f(-0.04, 0.04)), z + len / 2, 0.42, len, flip()); z += len + tr.f(1, 7); }
    if (tr() < 0.7) tar('joint', s * 12.3, tr.f(za + 6, zb - 6), 0.42, 13, HP + tr.f(-0.02, 0.02));                      // day joint right across the avenue
  }
  for (let i = 0, n = tr.n(20); i < n; i++) {                                                                           // tar-snake clusters
    const s = tr.sign(), z = tr.f(-94, 94), lx = tr.pick(LANES);
    for (let j = 0, k = 1 + ((tr() * 3) | 0); j < k; j++) { const x = s * (lx + tr.f(-1.2, 1.2)), zz = z + tr.f(-4, 4); if (!gy(x, zz)) tar(tr() < 0.5 ? 'snakeA' : 'snakeB', x, zz, tr.f(1.6, 2.6), tr.f(3.6, 6), tr.f(-0.25, 0.25) + flip()); }
  }
  for (let i = 0, n = tr.n(12); i < n; i++) { const alley = tr() < 0.5, x = tr.sign() * (alley ? tr.f(47.5, 52.5) : tr.f(27, 44)), z = alley ? tr.f(-95, 95) : tr.pick(STREETS)[0] + tr.f(2, 8); tar(tr() < 0.5 ? 'snakeA' : 'snakeB', x, z, tr.f(1.4, 2.2), tr.f(3, 5), (alley ? 0 : HP) + tr.f(-0.3, 0.3)); }
  // (x, z) is where the vehicle came to rest, (dx, dz) its direction of travel
  const skid = (x, z, len, dx, dz, single = false) => { const k = 1 / Math.hypot(dx, dz); tar(single ? 'skid1' : 'skid2', x - dx * k * len / 2, z - dz * k * len / 2, single ? 0.9 : 2.5, len, heading(dx, dz), Y_TAR + 0.001); };
  skid(-9.7, 19.4, 13, 0.1, 1); skid(10.7, -20.4, 12, -0.08, -1);                                                       // the two burnt cars
  for (const [za, zb] of STREETS) for (const s of [-1, 1]) if (tr() < 0.65) { const dz = -s, zs = dz < 0 ? zb + 4.75 : za - 4.75; skid(s * tr.pick(LANES.slice(1)), zs + dz * tr.f(-0.5, 4), tr.f(7, 15), tr.f(-0.05, 0.05), dz, tr() < 0.25); }
  for (let i = 0, n = tr.n(8); i < n; i++) { const s = tr.sign(), z = tr.f(-90, 90), x = s * tr.f(8, 17); if (!gy(x, z)) skid(x, z, tr.f(5, 12), tr.f(-0.2, 0.2), -s, tr() < 0.4); }
  for (let i = 0, n = tr.n(14); i < n; i++) { const s = tr.sign(), z = tr.f(-92, 92), x = s * tr.f(7.5, 17.5), len = tr.f(3, 5.5), wid = tr.f(0.5, 0.85); if (!gy(x, z)) flat('decal_skid', x, z, SKID_LONG_V ? wid : len, SKID_LONG_V ? len : wid, heading(tr.f(-0.15, 0.15), -s), tr.pick(ATLAS4), null, Y_TAR + 0.001, false); }

  // ---------------------------------------------------------------- water
  const pd = rng(7741);
  const puddle = (x, z, w, h, ry = 0) => flat('decal_puddle', x, z, w, h, ry, pd.pick(ATLAS4), null, Y_PUDDLE);
  const PS = PUDDLE_SIZE, pn = (k) => pd.n(k * PUDDLES);
  for (const [za, zb] of BLOCKS) for (const s of [-1, 1]) {                                                             // gutters, deepest towards the corners
    const ph = plazaHalf((za + zb) / 2);
    for (let i = 0, n = pn(4); i < n; i++) { const w = pd.f(0.7, 1.6) * PS; puddle(s * (AV1 - 0.1 - w / 2), za + 1 + pd.ends() * (zb - za - 2), w, pd.f(2, 6.5) * PS, pd() < 0.5 ? 0 : PI); }
    for (let i = 0, n = pn(1.8); i < n; i++) { const w = pd.f(0.6, 1.1) * PS; puddle(s * (ph + 0.1 + w / 2), za + 1 + pd.ends() * (zb - za - 2), w, pd.f(1.5, 4) * PS, pd() < 0.5 ? 0 : PI); }
  }
  for (const [za, zb] of STREETS) for (const s of [-1, 1]) {
    // corner low points: the pool sits in the kerb radius, half of the quad disappears under the pavement slab
    for (const [zz, o] of [[za, 1], [zb, -1]]) if (pd() < 0.8 * PUDDLES) { const sz = pd.f(2.2, 3.6) * PS; puddle(s * (AV1 - sz * 0.2), zz + o * sz * pd.f(0.2, 0.34), sz, sz * pd.f(0.65, 1), pd.f(0, TAU)); }
    for (let i = 0, n = pn(4); i < n; i++) { const wid = pd.f(0.7, 1.7) * PS, len = pd.f(2, 5.5) * PS, x = s * pd.f(27, 44); puddle(x, pd() < 0.5 ? za + 0.15 + wid / 2 : zb - 0.15 - wid / 2, len, wid, pd() < 0.5 ? 0 : PI); }
    if (pd() < 0.6 * PUDDLES) { const sz = pd.f(2.5, 4) * PS; puddle(s * pd.f(46.5, 53), pd.f(za + 2, zb - 2), sz, sz * pd.f(0.6, 1), pd.f(0, TAU)); }   // alley mouth
  }
  for (let i = 0, n = pn(28); i < n; i++) { const s = pd.sign(), sz = pd.f(1, 3.4) * PS, x = s * pd.pick([46 + sz * 0.4, 54 - sz * 0.4, 50 + pd.f(-1, 1), 50 + pd.f(-2, 2)]); puddle(x, pd.f(-96, 96), sz, sz * pd.f(0.5, 1.6), pd.f(0, TAU)); } // alleys
  for (const [x, z] of drains) if (pd() < 0.55 * PUDDLES) { const sz = pd.f(0.8, 1.5) * PS; puddle(x + pd.f(-0.2, 0.2), z + pd.f(-0.8, 0.8), sz, sz * pd.f(0.8, 1.5), pd.f(0, TAU)); }
  for (let i = 0, n = pn(5); i < n; i++) { const s = pd.sign(), z = pd.f(-94, 94), x = s * (pd.pick(LANES) + pd.sign() * 0.82); if (!gy(x, z)) puddle(x, z, pd.f(0.45, 0.7) * PS, pd.f(1.4, 3) * PS); }   // a little left standing in the wheel ruts
  for (let i = 0, n = pn(22); i < n; i++) { const z = pd.f(-96, 96), x = pd() < 0.7 ? pd.sign() * pd.f(20, 24) : pd.f(-3.6, 3.6), sz = pd.f(0.7, 1.8) * PS; if (gy(x, z)) puddle(x, z, sz, sz * pd.f(0.6, 1), pd.f(0, TAU)); } // slabs

  // ---------------------------------------------------------------- damage, repairs, dirt (shared decal atlases)
  const dr = rng(4409);
  const dec = (name, x, z, w, h, ry = 0, lift = Y_DECAL, tint = null) => flat('decal_' + name, x, z, w, h, ry, dr.pick(ATLAS4), tint, lift);
  const scorch = (x, z, size, extra = 0) => {
    dec('scorch', x, z, size, size, dr.f(0, TAU), Y_DECAL + 0.002);
    for (let i = 0; i < extra; i++) { const a = dr.f(0, TAU), d = size * dr.f(0.3, 0.6), sz = size * dr.f(0.22, 0.45); dec('scorch', x + Math.cos(a) * d, z + Math.sin(a) * d, sz, sz * dr.f(0.8, 1.2), dr.f(0, TAU), Y_DECAL + 0.002); }
  };
  scorch(-9.5, 21, 8.5, 5); scorch(10.5, -22, 8.5, 5); scorch(0.5, 42, 8.2, 4);                                         // burnt cars, helicopter wreck
  for (const b of ctx.barrels) { scorch(b.x, b.z, dr.f(1.6, 2.3)); dec('stain', b.x + dr.f(-0.4, 0.4), b.z + dr.f(-0.4, 0.4), 1.3, dr.f(1.3, 2), dr.f(0, TAU)); }
  for (const s of [-1, 1]) { scorch(s * 50, -40 * s, 2.3, 2); scorch(s * 49, 66 * s, 2.3, 2); }                           // fire barrels
  // repair patches: few and modest. The decal_patch variants are irregular and carry their own tar-sealed
  // edge (the patch fills roughly the middle 65% x 50% of its quad), so the quad is only turned and shaded.
  const patch = (x, z, w, h, ry = 0) => {
    if (gy(x, z)) return;
    const v = dr.f(PATCH_TINT[0], PATCH_TINT[1]);
    if (dec('patch', x, z, w, h, ry + dr.f(-0.07, 0.07) + (dr() < 0.5 ? 0 : PI), Y_DECAL - 0.001, [v, v, v * 1.02]) && dr() < 0.12) spray(x + dr.f(-1, 1), z + dr.f(-1, 1));
  };
  for (let i = 0, n = dr.n(9 * PATCHES); i < n; i++) patch(dr.sign() * (dr.pick(LANES) + dr.f(-0.5, 0.5)), dr.f(-94, 94), dr.f(1.9, 3.1), dr.f(2.1, 3.6), dr() < 0.5 ? 0 : HP);
  for (let i = 0, n = dr.n(2 * PATCHES); i < n; i++) { const [za, zb] = dr.pick(BLOCKS); patch(dr.sign() * dr.f(10, 15), dr.f(za + 7, zb - 7), dr.f(4.4, 6), dr.f(1.7, 2.3)); } // utility trench across a lane
  for (let i = 0, n = dr.n(3 * PATCHES); i < n; i++) { const [za, zb] = dr.pick(STREETS); patch(dr.sign() * dr.f(28, 43), (za + zb) / 2 + dr.f(-3, 3), dr.f(2, 3.4), dr.f(1.8, 3)); }
  for (let i = 0, n = dr.n(4 * PATCHES); i < n; i++) patch(dr.sign() * dr.f(48, 52), dr.f(-94, 94), dr.f(1.8, 3), dr.f(2, 3.4), dr() < 0.5 ? 0 : HP);
  // cracks: crossings take the most punishment, then the lane seams, then local clusters
  const crack = (x, z, lo, hi) => { const sz = dr.f(lo, hi); return dec('crack', x, z, sz, sz * dr.f(0.7, 1.3), dr.f(0, TAU)); };
  for (const [za, zb] of STREETS) for (const s of [-1, 1]) for (let i = 0, n = dr.n(6); i < n; i++) crack(s * dr.f(6.5, 18), dr.f(za - 3, zb + 3), 2, 5);
  for (let i = 0, n = dr.n(36); i < n; i++) { const s = dr.sign(), z = dr.f(-95, 95), x = s * (dr.pick([8.5, 12, 15.5, 18.4]) + dr.f(-0.5, 0.5)); if (!gy(x, z)) dec('crack', x, z, dr.f(0.9, 1.6), dr.f(3, 6.5), dr.f(-0.12, 0.12) + (dr() < 0.5 ? 0 : PI)); }
  for (let c = 0, n = dr.n(13); c < n; c++) { const s = dr.sign(), cz = dr.f(-92, 92), cx = dr.f(8, 16); for (let j = 0; j < 4; j++) { const x = s * (cx + dr.f(-2.5, 2.5)), z = cz + dr.f(-4, 4); if (!gy(x, z)) crack(x, z, 1.4, 3.6); } }
  for (const [x, z] of manholes) if (dr() < 0.6) crack(x + dr.f(-0.5, 0.5), z + dr.f(-0.5, 0.5), 1.8, 3);
  for (let i = 0, n = dr.n(50); i < n; i++) { const z = dr.f(-96, 96), x = dr() < 0.72 ? dr.sign() * dr.f(19.8, 24.2) : dr.f(-4, 4); crack(x, z, 0.7, 1.7); }   // slabs (and the side-street mouths)
  for (const [za, zb] of STREETS) for (let i = 0, n = dr.n(5); i < n; i++) crack(dr.sign() * dr.f(26, 45), dr.f(za + 1, zb - 1), 1.5, 4);
  for (let i = 0, n = dr.n(28); i < n; i++) crack(dr.sign() * dr.f(47, 53), dr.f(-96, 96), 1.2, 3.5);
  // stains: oil where engines idle at the stop lines and under everything left standing in the lanes
  const parked = [];
  for (const s of [-1, 1]) for (const lx of LANES) for (let z = -95; z <= 95; z += 2.5) { const x = s * lx; if (!gy(x, z) && !W.boxFree(x - 0.5, 0.45, z - 0.5, x + 0.5, 1.1, z + 0.5)) parked.push([x, z]); }
  const stain = (x, z, lo, hi, stretch = 1.4) => { const sz = dr.f(lo, hi); return dec('stain', x, z, sz, sz * dr.f(1, stretch), dr.f(-0.3, 0.3)); };
  for (const [za, zb] of STREETS) for (const s of [-1, 1]) for (const lx of LANES) { const dz = -s, zs = dz < 0 ? zb + 5.5 : za - 5.5; if (lx > plazaHalf(zs) + 1) for (let i = 0, n = dr.n(2.6); i < n; i++) stain(s * lx + dr.f(-0.3, 0.3), zs - dz * dr.f(0, 1) * dr.f(0, 16), 0.6, 1.6, 2.2); }
  for (const [x, z] of parked) {
    if (dr() < 0.5) stain(x + dr.f(-0.5, 0.5), z + dr.f(-1, 1), 0.8, 2);
    if (dr() < 0.1) flat(PAINT, x + dr.f(-0.8, 0.8), z + dr.f(-1.2, 1.2), 1.2, 1.2, dr.f(0, TAU), paintT.uv[dr() < 0.5 ? 'blobA' : 'blobB'], [0.2, 0.62, 0.26], Y_PAINT + 0.001, false); // coolant
  }
  for (let i = 0, n = dr.n(56); i < n; i++) { const z = dr.f(-96, 96), x = dr() < 0.75 ? dr.sign() * dr.f(19.6, 24.5) : dr.f(-4.4, 4.4); stain(x, z, 0.3, 0.95); }      // drips and gum on the slabs
  for (let i = 0, n = dr.n(34); i < n; i++) stain(dr.sign() * dr.f(46.8, 53.2), dr.f(-96, 96), 0.7, 2.4);
  for (const [za, zb] of STREETS) for (let i = 0, n = dr.n(5); i < n; i++) stain(dr.sign() * dr.f(26, 45), dr.f(za + 1, zb - 1), 0.7, 2);

  // ---------------------------------------------------------------- litter and aftermath
  // Small, dim and gathered: wind and rain leave rubbish in the gutters, at the foot of walls and behind
  // anything standing, never spread over the open lanes.
  const lr = rng(9929), LU = litT.uv, PAPER = ['news2', 'flyer', 'scraps', 'wrap', 'scraps', 'news1'], SMALL = ['cup', 'butts', 'can', 'scraps', 'bag', 'butts'], LEAVES = ['leavesA', 'leavesB'];
  const dim = () => lr.f(LITTER_TINT[0], LITTER_TINT[1]);
  const litter = (cell, x, z, k = 1) => {
    const sz = LITTER_SIZE[cell] * k * lr.f(0.8, 1.1), v = cell[0] === 'g' ? GLASS_TINT * lr.f(0.8, 1.2) : dim();
    const tint = cell === 'flyer' || cell === 'flyers' ? lr.pick(FLYER_TINTS).map((c) => c * v) : cell[0] === 'l' ? [v, v * lr.f(0.8, 1), v * 0.8] : [v, v, v];
    return flat(LITTER, x, z, sz, sz, lr.f(0, TAU), LU[cell], tint, Y_LITTER + lr.f(0, 0.002));
  };
  // strip of paper scraps (shared decal_litter atlas) lying along an edge: ry 0 runs along z, HP along x
  // (a narrow strip shows a matching slice of the atlas cell, so the scraps keep their shape)
  const scraps = (x, z, wid, len, ry = 0) => {
    const v = dim(), c = lr.pick(ATLAS4), f = Math.min(1, wid / len), o = lr.f(0, 1 - f), du = c[2] - c[0];
    return flat('decal_litter', x, z, wid, len, ry + (lr() < 0.5 ? 0 : PI), [c[0] + du * o, c[1], c[0] + du * (o + f), c[3]], [v, v, v * 0.96], Y_LITTER - 0.002);
  };
  const mixed = () => { const t = lr(); return t < 0.45 ? lr.pick(LEAVES) : t < 0.8 ? lr.pick(SMALL) : lr.pick(PAPER); };
  // wind-row tight against an edge running along z; away = x direction off the edge
  const drift = (x, z, away, n) => {
    const wid = lr.f(0.45, 0.7), len = lr.f(1.1, 1.9);
    scraps(x + away * wid / 2, z, wid, len);
    for (let i = 0; i < n; i++) litter(mixed(), x + away * lr.f(0.14, 0.4), z + lr.f(-len, len) * 0.6, 0.8);
  };
  for (const [za, zb] of BLOCKS) for (const s of [-1, 1]) {
    const ph = plazaHalf((za + zb) / 2);
    for (let c = 0, n = lr.n(3); c < n; c++) drift(s * (AV1 - 0.04), za + 1.5 + lr.ends() * (zb - za - 3), -s, 1 + ((lr() * 3) | 0));       // gutter against the pavement kerb
    if (lr() < 0.7) drift(s * (ph + 0.04), za + 1.5 + lr.ends() * (zb - za - 3), s, 1 + ((lr() * 2) | 0));                           // plaza-side gutter
    for (let c = 0, n = lr.n(2.4); c < n; c++) { const z = lr.f(za + 2.5, zb - 2.5); if (solid(s * (SW + 0.3), z)) drift(s * (SW - 0.06), z, -s, 1 + ((lr() * 3) | 0)); } // foot of the shopfronts (not across doorways)
  }
  for (const [x, z] of drains) if (lr() < 0.7) for (let i = 0; i < 2; i++) litter(lr.pick(LEAVES), x + lr.f(-0.3, 0.3), z + lr.f(-0.6, 0.6), 0.8);                                  // leaves choke the drains
  for (const s of [-1, 1]) for (const [wall, away] of [[BD + 0.06, 1], [AL - 0.06, -1]]) for (let c = 0, n = lr.n(7); c < n; c++) {           // alleys: along both walls
    const z = lr.f(-95, 95), x = s * wall, aw = s * away;
    if (!open(x + aw * 0.4, z, 0.3) || !solid(x - aw * 0.4, z)) continue;   // needs a wall behind and free ground in front
    drift(x, z, aw, 1 + ((lr() * 2) | 0)); if (lr() < 0.35) litter(lr() < 0.5 ? 'wrap' : 'news2', x + aw * lr.f(0.45, 0.8), z + lr.f(-1, 1));
  }
  // anything left standing collects rubbish on its lee side: free spot whose surroundings are not free
  for (let i = 0, n = lr.n(420), placed = 0; i < n && placed < 110 * DENSITY; i++) {
    const alley = lr() < 0.2, x = alley ? lr.sign() * lr.f(46.6, 53.4) : lr.f(-24.4, 24.4), z = lr.f(-97, 97);
    if (!open(x, z, 0.25) || open(x, z, 0.6)) continue;
    placed++; if (lr() < 0.55) litter(mixed(), x, z, 0.8); else { const sz = lr.f(0.6, 1); scraps(x, z, sz, sz, lr.f(0, TAU)); }
  }
  for (let i = 0, n = lr.n(9); i < n; i++) { const z = lr.f(-96, 96), x = lr() < 0.6 ? lr.sign() * lr.f(20, 24.3) : lr.f(-4, 4); if (gy(x, z)) litter(lr.pick(['news2', 'flyer', 'bag', 'cup']), x, z, 0.85); } // the odd sheet left in the open on the paving
  // broken glass: dim tempered crumbs tight against the wrecks and beside a few abandoned vehicles
  for (const [x, z, rad] of WRECKS) { const a0 = lr.f(0, TAU); for (let i = 0; i < 3; i++) { const a = a0 + (i === 2 ? PI : 0) + lr.f(-0.5, 0.5), d = rad * lr.f(0.45, 0.62); litter('glassA', x + Math.cos(a) * d, z + Math.sin(a) * d, 0.75); } }
  for (const [x, z] of parked) if (lr() < 0.1) litter('glassA', x + lr.sign() * lr.f(1, 1.2), z + lr.f(-1, 1), 0.6);
  // spent brass behind the firing positions (flat scatter, nothing to trip over)
  for (const [x, z] of MILITARY) { const a0 = lr.f(0, TAU); for (let i = 0, n = lr.n(3); i < n; i++) { const a = a0 + lr.f(-0.9, 0.9), d = lr.f(0.7, 1.7), cx = x + Math.cos(a) * d, cz = z + Math.sin(a) * d; if (open(cx, cz, 0.2)) litter(lr() < 0.45 ? 'casingsA' : 'casingsB', cx, cz, 0.85); } }

  // ---------------------------------------------------------------- overhead (everything here hangs above 5 m)
  const ov = rng(4243);
  // sagging wire between two points; returns p(t) so things can be hung from it
  const cable = (mat, a, b, sag, rad = CABLE_RADIUS, seg = 10, sides = 3) => {
    const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], hl = Math.hypot(dx, dz) || 1, mx = (a[0] + b[0]) / 2, mz = (a[2] + b[2]) / 2;
    const sx = -dz / hl, sz = dx / hl, at = (t) => [a[0] + dx * t, a[1] + dy * t - sag * 4 * t * (1 - t), a[2] + dz * t], pos = [], nor = [], idx = [];
    for (let i = 0; i <= seg; i++) {
      const t = i / seg, p = at(t), slope = (dy - sag * 4 * (1 - 2 * t)) / hl, k = 1 / Math.hypot(1, slope), ux = -slope * dx / hl * k, uy = k, uz = -slope * dz / hl * k;
      for (let j = 0; j < sides; j++) { const an = j / sides * TAU, c = Math.cos(an), sn = Math.sin(an), nx = sx * c + ux * sn, ny = uy * sn, nz = sz * c + uz * sn; pos.push(p[0] - mx + nx * rad, p[1] + ny * rad, p[2] - mz + nz * rad); nor.push(nx, ny, nz); }
    }
    for (let i = 0; i < seg; i++) for (let j = 0; j < sides; j++) { const a0 = i * sides + j, a1 = i * sides + (j + 1) % sides; idx.push(a0, a0 + sides, a1 + sides, a0, a1 + sides, a1); }
    B.geom(mat, mkGeo(pos, nor, null, idx), mx, 0, mz); stats.cables = (stats.cables || 0) + 1;
    return at;
  };
  const ray = (x, y, z, dx, dz, max) => W.raycast(x, y, z, dx, 0, dz, max, null);
  // facades either side of a side street / alley at the two anchor points, or null when there is nothing to tie to
  const acrossZ = (xa, ya, xb, yb, zc) => { const a = ray(xa, ya, zc, 0, -1, 9), b = ray(xb, yb, zc, 0, 1, 9); return a > 3.5 && b > 3.5 ? [[xa, ya, zc - a], [xb, yb, zc + b]] : null; };
  const acrossX = (za, ya, zb, yb, xc) => { const a = ray(xc, ya, za, -1, 0, 7), b = ray(xc, yb, zb, 1, 0, 7); return a > 2.5 && b > 2.5 ? [[xc - a, ya, za], [xc + b, yb, zb]] : null; };
  const wire = (ends, sagK = 1) => cable('rubber', ends[0], ends[1], Math.hypot(ends[1][0] - ends[0][0], ends[1][2] - ends[0][2]) * CABLE_SAG * sagK);
  // traffic signal head hanging from a span wire, lenses facing +x (face = 1) or -x
  const signalHead = (p, face, lit) => {
    const [x, y, z] = p, top = y - 0.3;
    B.box('metal_dark', x, y - 0.15, z, 0.03, 0.3, 0.03);
    B.box('metal_dark', x, top - 0.5, z, 0.26, 1, 0.34, 0, { bottom: true });
    for (let i = 0; i < 3; i++) {
      const ly = top - 0.19 - i * 0.31;
      B.geom(i === 0 && lit ? lit : 'led_dark', LENS, x + face * 0.134, ly, z, face * HP, 0.105, 0.105, 1);
      B.box('metal_dark', x + face * 0.22, ly + 0.118, z, 0.2, 0.02, 0.25, 0, { bottom: true });                      // visor
    }
  };
  // rigid plate hung under a wire in the plane x = const, readable from both sides
  const plate2 = (cell, p, w, h, drop) => {
    const [x, y, z] = p, cy = y - drop - h / 2;
    for (const o of [-w * 0.4, w * 0.4]) B.box('metal_dark', x, y - drop / 2, z + o, 0.02, drop, 0.02);
    B.quad(SIGN, x + 0.012, cy, z, w, h, HP, { uv: signT.uv[cell] }); B.quad(SIGN, x - 0.012, cy, z, w, h, -HP, { uv: signT.uv[cell] });
  };
  // cloth banner under a span wire between t0 and t1; u runs from the first anchor to the second
  const banner = (at, t0, t1, hgt, cell) => {
    const NU = 14, NV = 3, uv = signT.uv[cell], pos = [], uvs = [], idx = [], c = at(0.5), ph = ov.f(0, TAU), amp = ov.f(0.1, 0.22);
    for (let j = 0; j <= NV; j++) for (let i = 0; i <= NU; i++) {
      const u = i / NU, v = j / NV, p = at(t0 + (t1 - t0) * u), bil = amp * Math.sin(u * 7.3 + ph) * (0.25 + 0.75 * v) + 0.05 * Math.sin(u * 23 + ph * 2) * v;
      pos.push(p[0] - c[0] + bil, p[1] - 0.04 - hgt * v * (1 - 0.05 * Math.sin(u * 5 + ph)), p[2] - c[2]); uvs.push(uv[0] + (uv[2] - uv[0]) * u, uv[3] + (uv[1] - uv[3]) * v);
    }
    for (let j = 0; j < NV; j++) for (let i = 0; i < NU; i++) { const a = j * (NU + 1) + i, b = a + NU + 1; idx.push(a, b, a + 1, a + 1, b, b + 1); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2)); g.setIndex(idx); g.computeVertexNormals();
    B.geom(SIGN, g, c[0], 0, c[2]); stats.banners = (stats.banners || 0) + 1;
    for (const t of [t0, t1]) { const p = at(t), e = at(t === t0 ? 0 : 1); cable('rubber', [p[0], p[1] - hgt, p[2]], [e[0], e[1] - hgt - 0.5, e[2]], 0.12, 0.01, 4); }   // lower tie ropes
  };
  const BANNERS = ['bannerA', 'bannerC', 'bannerB', 'bannerC', 'bannerA', 'bannerB', 'bannerC', 'bannerA'];
  STREETS.forEach(([za, zb], si) => {
    const zc = (za + zb) / 2;
    for (const s of [-1, 1]) {
      // signal span at the avenue end of the side street: two heads, the street-name blade, sometimes a lockdown placard
      const sp = acrossZ(s * 25.6, 7.3, s * 25.6, 7.3, zc);
      if (sp) {
        const at = cable('rubber', sp[0], sp[1], 0.32, 0.014), tz = (z) => (z - sp[0][2]) / (sp[1][2] - sp[0][2]);
        signalHead(at(tz(zc - s * 1.65)), s, ov() < 0.6 ? 'blink_red' : null); signalHead(at(tz(zc + s * 1.65)), -s, ov() < 0.35 ? 'blink_amber' : null);
        plate2((s < 0 ? 'W' : 'E') + (12 + si), at(0.5), 1.2, 0.3, 0.22);
        if (ov() < 0.6) plate2(ov() < 0.6 ? 'closed' : 'oneway', at(0.2), 1.5, ov() < 0.6 ? 0.5 : 0.375, 0.2);
      }
      // utility wires strung facade to facade
      for (let i = 0, n = 3 + ((ov() * 3) | 0); i < n; i++) {
        const xa = s * ov.f(27, 45), xb = xa + ov.f(-2.5, 2.5), e = acrossZ(xa, ov.f(7, 12.5), Math.abs(xb) > 26.5 ? xb : xa, ov.f(7, 12.5), zc);
        if (!e) continue; wire(e, ov.f(0.6, 1.5)); if (ov() < 0.35) wire([[e[0][0], e[0][1] - 0.3, e[0][2]], [e[1][0], e[1][1] - 0.3, e[1][2]]], ov.f(0.9, 1.8));
      }
      // one torn banner per street end, most of the time
      if (ov() < 0.8) {
        const x = s * ov.f(29, 43), y = ov.f(7.2, 8.6), e = acrossZ(x, y, x, y, zc);
        if (e) { if (s < 0) e.reverse(); banner(wire(e, 0.5), 0.12, 0.88, 1.2, BANNERS[si * 2 + (s > 0 ? 1 : 0)]); }   // readable side faces the avenue
      }
      // dead festoon string zig-zagging across
      if (ov() < 0.7) {
        const xa = s * ov.f(28, 42), y = ov.f(6.3, 7.2), e = acrossZ(xa, y, xa + s * ov.f(1, 3.5), y, zc);
        if (e) {
          const at = wire(e, 1.3), len = Math.hypot(e[1][0] - e[0][0], e[1][2] - e[0][2]), nb = Math.floor(len / 0.6);
          for (let k = 1; k < nb; k++) { const p = at(k / nb); if (ov() < 0.08) continue; B.box('plastic_black', p[0], p[1] - 0.035, p[2], 0.03, 0.05, 0.03); B.geom(ov() < FESTOON_LIT ? 'l_warm' : 'lens_clear', BULB, p[0], p[1] - 0.11, p[2], 0, 0.042, 0.062, 0.042); }
          stats.festoons = (stats.festoons || 0) + 1;
        }
      }
    }
  });
  // service alleys: slack wires between the back walls
  for (const s of [-1, 1]) for (let z = -92; z < 94; z += ov.f(9, 17)) {
    if (STREETS.some(([a, b]) => z > a - 1 && z < b + 1)) continue;
    const e = acrossX(z, ov.f(6.3, 9.5), z + ov.f(-2, 2), ov.f(6.3, 9.5), s * (BD + AL) / 2);
    if (e) { wire(e, ov.f(0.8, 1.8)); if (ov() < 0.3) wire([[e[0][0], e[0][1] + 0.4, e[0][2]], [e[1][0], e[1][1] + 0.4, e[1][2]]], ov.f(0.6, 1.2)); }
  }

  stats.steam = steam;
  return { stats };
}
