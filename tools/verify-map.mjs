// Headless map check. Builds Times Square in Node (no WebGL) and
//   1. compares the GAMEPLAY SIGNATURE (colliders, nav grid, cover, chests, barrels, spawns) with
//      tools/map-baseline.json: visual work must never change it;
//   2. prints render-cost statistics for the static world (triangles, draw calls, per material).
//
//   node tools/verify-map.mjs            verify against the baseline (exit code 1 on mismatch / crash)
//   node tools/verify-map.mjs --save     rewrite the baseline (only when gameplay geometry is MEANT to change)
//   node tools/verify-map.mjs --top 25   how many materials to list (default 18)
import './headless.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';

const here = path.dirname(fileURLToPath(import.meta.url));
const BASE = path.join(here, 'map-baseline.json');
const args = process.argv.slice(2);
const save = args.includes('--save');
const top = args.includes('--top') ? +args[args.indexOf('--top') + 1] : 18;

const r3 = (v) => Math.round(v * 1000) / 1000;
function hash(str) { let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(16); }

const counts = { steam: 0, fire: 0, cityLights: 0 };
const scene = new THREE.Scene();
const gfx = {
  scene, camera: new THREE.PerspectiveCamera(), quality: { lights: true }, qualityName: 'medium', cityLights: [],
  addCityLight(color, intensity, x, y, z, distance = 46) { const l = new THREE.PointLight(color, intensity, distance, 1.6); l.position.set(x, y, z); scene.add(l); this.cityLights.push(l); counts.cityLights++; return l; },
};
const fxBase = { addSteam() { counts.steam++; }, addFire() { counts.fire++; return {}; }, scene, gfx };
const fx = new Proxy(fxBase, { get: (t, k) => (k in t ? t[k] : () => ({})) });

let map;
const t0 = performance.now();
try {
  const { buildTimesSquare } = await import('../src/map/timessquare.js');
  map = buildTimesSquare(gfx, fx);
} catch (e) {
  console.error('MAP BUILD CRASHED:\n', e && e.stack || e);
  process.exit(1);
}
const buildMs = Math.round(performance.now() - t0);

// ---------------------------------------------------------------- gameplay signature
const w = map.world, nav = map.nav;
const boxes = []; for (let i = 0; i < w.n * 6; i++) boxes.push(r3(w.b[i]));
const metas = w.meta.slice(0, w.n).map((m) => JSON.stringify(m, (k, v) => (typeof v === 'number' ? r3(v) : v)));
let walkable = 0; for (let i = 0; i < nav.walk.length; i++) walkable += nav.walk[i];
const sig = {
  colliders: w.n, boxes, metas,
  navWalk: hash(Array.from(nav.walk).join('')), navFloor: hash(Array.from(nav.floor, r3).join(',')), walkable,
  cover: map.cover.length, coverHash: hash(map.cover.map((c) => [r3(c.x), r3(c.z), c.low ? 1 : 0].join(',')).join(';')),
  chests: map.chestSpots.map((c) => [r3(c.x), r3(c.y), r3(c.z), r3(c.ry), c.bias].join(',')),
  barrels: map.barrels.map((b) => [r3(b.x), r3(b.z)].join(',')),
  spawns: hash(JSON.stringify(map.spawns)), hotspots: hash(JSON.stringify(map.hotspots)),
};

// ---------------------------------------------------------------- render statistics
const per = new Map(); let draws = 0, tris = 0, verts = 0, casters = 0, lights = 0;
scene.traverse((o) => {
  if (o.isLight) lights++;
  if (!o.isMesh || !o.geometry) return;
  const g = o.geometry, n = g.index ? g.index.count / 3 : g.attributes.position.count / 3;
  const key = o.name && o.name.startsWith('static:') ? o.name.slice(7) : (o.name || o.type);
  const e = per.get(key) || { tris: 0, draws: 0 }; e.tris += n; e.draws++; per.set(key, e);
  draws++; tris += n; verts += g.attributes.position.count; if (o.castShadow) casters++;
});
const list = [...per.entries()].sort((a, b) => b[1].tris - a[1].tris);

console.log(`map built in ${buildMs} ms (headless: canvas drawing is skipped, so real load time is higher)`);
console.log(`STATIC WORLD: ${Math.round(tris).toLocaleString()} triangles, ${verts.toLocaleString()} vertices, ${draws} draw calls (${casters} cast shadows), ${per.size} materials in use, ${lights} lights`);
console.log(`emitters: ${counts.steam} steam, ${counts.fire} fire; city lights: ${counts.cityLights}`);
console.log(`top ${Math.min(top, list.length)} materials by triangles:`);
for (const [k, e] of list.slice(0, top)) console.log(`  ${k.padEnd(18)} ${String(Math.round(e.tris)).padStart(8)} tris  ${e.draws} draw(s)`);

if (save) {
  fs.writeFileSync(BASE, JSON.stringify(sig));
  console.log(`\nBaseline saved: ${sig.colliders} colliders, ${sig.walkable} walkable cells, ${sig.cover} cover points, ${sig.chests.length} chests, ${sig.barrels.length} barrels.`);
  process.exit(0);
}
if (!fs.existsSync(BASE)) { console.error('\nNo baseline (tools/map-baseline.json). Run with --save first.'); process.exit(1); }
const base = JSON.parse(fs.readFileSync(BASE, 'utf8'));
const problems = [];
if (base.colliders !== sig.colliders) problems.push(`collider count ${base.colliders} -> ${sig.colliders}`);
{
  const n = Math.min(base.colliders, sig.colliders); let shown = 0, diff = 0;
  for (let k = 0; k < n; k++) {
    let same = base.metas[k] === sig.metas[k];
    for (let j = 0; j < 6 && same; j++) if (base.boxes[k * 6 + j] !== sig.boxes[k * 6 + j]) same = false;
    if (!same) { diff++; if (shown++ < 4) problems.push(`collider #${k} changed:\n      was [${base.boxes.slice(k * 6, k * 6 + 6)}] ${base.metas[k]}\n      now [${sig.boxes.slice(k * 6, k * 6 + 6)}] ${sig.metas[k]}`); }
  }
  if (diff > 4) problems.push(`...and ${diff - 4} more changed colliders (an inserted or removed collider shifts every later one: fix the first difference first)`);
}
for (const k of ['navWalk', 'navFloor', 'walkable', 'cover', 'coverHash', 'spawns', 'hotspots']) if (base[k] !== sig[k]) problems.push(`${k}: ${base[k]} -> ${sig[k]}`);
for (const k of ['chests', 'barrels']) if (JSON.stringify(base[k]) !== JSON.stringify(sig[k])) problems.push(`${k} changed (${base[k].length} -> ${sig[k].length} entries)`);

if (problems.length) {
  console.error('\nGAMEPLAY SIGNATURE: MISMATCH (visual work must not change collision, navigation or gameplay points)');
  for (const p of problems) console.error('  - ' + p);
  process.exit(1);
}
console.log(`\nGAMEPLAY SIGNATURE: OK (${sig.colliders} colliders, ${sig.walkable} walkable cells, ${sig.cover} cover points, ${sig.chests.length} chests, ${sig.barrels.length} barrels)`);
