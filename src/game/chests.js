// Loot chests: rarity rolls, opening animation, glow beams, floating loot icons that fly to
// the player, and restocking.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RARITY, RARITY_ORDER, AMMO, AMMO_PACK, CLASSES, PLAYER } from '../config.js';
import { shaftTexture, lootIconTexture } from '../gfx/textures.js';
import { loft, roundRect, rib, paint, paletteMaterial, lightPoolTexture } from '../gfx/fxtextures.js';

// ---------------------------------------------------------------- look constants (tune by eye)
const SHELL = 0x6b6a4e;        // moulded polymer shell of the case (olive tan)
const SHELL_DARK = 0x2b2d29;   // latch mounts, lock housing, light bezels
const STEEL = 0x9c9e9a;        // latches, hinges, handle bails
const RUBBER = 0x17181a;       // gasket and handle grips
const FOAM = 0x222326, FOAM_HI = 0x303134; // interior foam and its dividers
const GRIME = 0.4;             // how much the shell darkens towards the ground
const LED_GAIN = 2.4;          // rarity strip / lock light brightness (above 1 feeds the bloom)
const BEAM_GAIN = 1.5;         // brightness of the light shaft above a closed chest
const BEAM_ALPHA = 0.6;        // its peak opacity (the pulse dips to 70 % of this)
const BEAM_W = 0.42;           // width of the shaft's core in metres; its halo is 2.6 times wider
const BEAM_H = [5, 2.2];       // shaft height in metres: common chest, plus this much per rarity tier
const BEAM_Y = 0.62;           // where the shaft starts on a closed chest (just inside the lid); an open one glows from the tub
const POOL_GAIN = 1.1, POOL_ALPHA = 0.55; // pool of light the chest spills on the ground
const POOL_SIZE = [2.8, 0.45]; // its diameter in metres: common chest, plus per tier
const INNER_GAIN = 1.8;        // glow inside the case while it opens (drains away in about 3 s)

const ROMAN = ['I', 'II', 'III', 'IV', 'V'];
// chance table per placement bias: [common, rare, epic, legendary]
const BIAS = { common: [58, 30, 10, 2], rare: [30, 50, 16, 4], epic: [0, 32, 56, 12], legendary: [0, 0, 42, 58] };

// ---------------------------------------------------------------- model: military hard case
// Fills the 1.12 x 0.72 x 0.72 m collider (latches, hinges and handles stand a centimetre proud).
// Base parts are in chest space; lid parts are centred on the lid with y measured from the seam
// (0.44) and get shifted so the lid group's origin is the rear hinge line.
const ring = (hx, hz, r, y) => ({ y, pts: roundRect(hx, hz, r, 3) });
const box = (w, h, d, x, y, z) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
function chestGeometry() {
  const b = [], l = [], WX = 0.535, WZ = 0.34, RIB = 0.018; // WX / WZ: shell walls; the rim flange reaches the collider
  // side: 0 front, 1 back, 2 right, 3 left; `at` runs along the wall
  const wallRib = (side, at, y, w, h) => {
    const g = rib(w, h, RIB, 0.007, 0.012), o = (side < 2 ? WZ : WX) + RIB / 2 - 0.002;
    return side === 0 ? g.translate(at, y, o) : side === 1 ? g.rotateY(Math.PI).translate(at, y, -o) : side === 2 ? g.rotateY(Math.PI / 2).translate(o, y, at) : g.rotateY(-Math.PI / 2).translate(-o, y, at);
  };
  const RIBS = [[0, -0.45], [0, -0.17], [0, 0.17], [0, 0.45], [1, -0.45], [1, -0.15], [1, 0], [1, 0.15], [1, 0.45], [2, -0.23], [2, 0.23], [3, -0.23], [3, 0.23]];

  // base: shell with rim flange, gasket, foam-lined tub with empty compartments
  b.push(paint(loft([ring(0.515, 0.32, 0.04, 0), ring(WX, WZ, 0.05, 0.02), ring(WX, WZ, 0.05, 0.375), ring(0.56, 0.36, 0.06, 0.39), ring(0.56, 0.36, 0.06, 0.426), ring(0.553, 0.353, 0.055, 0.432), ring(0.522, 0.322, 0.035, 0.432)], false, true), SHELL, 0, GRIME));
  b.push(paint(loft([ring(0.548, 0.348, 0.052, 0.43), ring(0.548, 0.348, 0.052, 0.447), ring(0.53, 0.33, 0.04, 0.447), ring(0.53, 0.33, 0.04, 0.43)]), RUBBER, 2));
  b.push(paint(loft([ring(0.522, 0.322, 0.035, 0.432), ring(0.516, 0.316, 0.03, 0.42), ring(0.516, 0.316, 0.03, 0.24), ring(0.516, 0.316, 0.03, 0.24)], true), FOAM, 2));
  for (const g of [box(0.03, 0.13, 0.63, -0.15, 0.305, 0), box(0.03, 0.13, 0.63, 0.2, 0.305, 0), box(0.32, 0.13, 0.03, 0.025, 0.305, 0.07)]) b.push(paint(g, FOAM_HI, 2));
  for (const [s, at] of RIBS) b.push(paint(wallRib(s, at, 0.2, s < 2 ? 0.05 : 0.045, 0.33), SHELL, 0, GRIME));
  // lid: foam-backed underside, flange, shell with a chamfered crown, two stacking pads
  l.push(paint(loft([ring(0.516, 0.316, 0.03, 0.05), ring(0.516, 0.316, 0.03, 0.012), ring(0.522, 0.322, 0.035, 0.008), ring(0.553, 0.353, 0.055, 0.008), ring(0.56, 0.36, 0.06, 0.014), ring(0.56, 0.36, 0.06, 0.05),
    ring(WX, WZ, 0.05, 0.064), ring(WX, WZ, 0.05, 0.21), ring(0.508, 0.313, 0.05, 0.25), ring(0.49, 0.295, 0.045, 0.268), ring(0.49, 0.295, 0.045, 0.268)], true), SHELL, 0));
  l.push(paint(loft([ring(0.516, 0.316, 0.03, 0.05)], false, true), FOAM, 2));
  for (const [s, at] of RIBS) l.push(paint(wallRib(s, at, 0.138, s < 2 ? 0.05 : 0.045, 0.135), SHELL, 0));
  for (const s of [2, 3]) l.push(paint(wallRib(s, 0, 0.138, 0.045, 0.135), SHELL, 0));
  for (const z of [-0.15, 0.15]) l.push(paint(rib(0.78, 0.085, 0.012, 0.01, 0.01).rotateX(-Math.PI / 2).translate(0, 0.272, z), SHELL, 0));
  l.push(paint(box(0.34, 0.006, 0.05, 0, 0.269, 0), SHELL_DARK, 2));                                   // bezel of the lid light bar
  l.push(paint(rib(0.3, 0.04, 0.008, 0.004, 0.004).translate(0, 0.138, WZ + 0.002), SHELL_DARK, 2));   // bezel of the front strip
  // hardware: two draw latches (lever on the base, keeper on the lid), lock, rear hinges, folding side handles
  for (const x of [-0.3, 0.3]) {
    b.push(paint(box(0.09, 0.045, 0.024, x, 0.3, WZ + 0.011), SHELL_DARK, 0));
    b.push(paint(rib(0.066, 0.145, 0.014, 0.006, 0.006).translate(x, 0.368, 0.366), STEEL, 1));
    l.push(paint(rib(0.066, 0.04, 0.014, 0.006, 0.006).translate(x, 0.025, 0.366), STEEL, 1));
    b.push(paint(new THREE.CylinderGeometry(0.011, 0.011, 0.11, 8).rotateZ(Math.PI / 2).translate(x, 0.438, -0.371), STEEL, 1));
    b.push(paint(box(0.1, 0.04, 0.005, x, 0.412, -0.3625), STEEL, 1));
    l.push(paint(box(0.1, 0.04, 0.005, x, 0.03, -0.3625), STEEL, 1));
  }
  b.push(paint(rib(0.13, 0.1, 0.018, 0.012, 0.012).translate(0, 0.325, WZ + 0.007), SHELL_DARK, 0));
  b.push(paint(new THREE.CylinderGeometry(0.011, 0.011, 0.004, 8).rotateX(Math.PI / 2).translate(0, 0.3, 0.357), STEEL, 1));
  for (const s of [-1, 1]) {
    for (const z of [-0.11, 0.11]) {
      b.push(paint(box(0.02, 0.04, 0.036, s * (WX + 0.008), 0.3, z), SHELL_DARK, 0));
      b.push(paint(box(0.008, 0.12, 0.012, s * (WX + 0.016), 0.24, z), STEEL, 1));
    }
    b.push(paint(new THREE.CylinderGeometry(0.013, 0.013, 0.24, 8).rotateX(Math.PI / 2).translate(s * (WX + 0.017), 0.18, 0), RUBBER, 2));
  }
  // rarity lights (unlit, swapped per rarity): lock light and side strips on the base, front strip and top bar on the lid
  const trim = mergeGeometries([box(0.06, 0.016, 0.004, 0, 0.345, 0.357), box(0.004, 0.012, 0.3, WX + 0.001, 0.35, 0), box(0.004, 0.012, 0.3, -WX - 0.001, 0.35, 0)]);
  const lidTrim = mergeGeometries([box(0.26, 0.014, 0.004, 0, 0.138, WZ + 0.007), box(0.3, 0.004, 0.02, 0, 0.273, 0)]).translate(0, 0, 0.35);
  return { base: mergeGeometries(b), lid: mergeGeometries(l).translate(0, 0, 0.35), trim, lidTrim };
}
// Light shaft: a narrow core and a wide faint halo on one camera-facing quad pair. Both use the
// shaft texture (brightest at v = 0, fading upwards and towards the edges); the halo also fades in
// from below so it has no hard bottom edge. Height is 1: the mesh is scaled to the beam height.
function beamGeometry() {
  const tint = (g, k) => g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 3).fill(k), 3));
  const core = new THREE.PlaneGeometry(BEAM_W, 1).translate(0, 0.5, 0), halo = new THREE.PlaneGeometry(BEAM_W * 2.6, 1, 1, 2);
  const p = halo.attributes.position, uv = halo.attributes.uv, Y = [0.62, 0.03, -0.07], V = [1, 0.02, 1]; // rows: top, middle, bottom
  for (let i = 0; i < 6; i++) { p.setY(i, Y[i >> 1]); uv.setY(i, V[i >> 1]); }
  tint(core, 1); tint(halo, 0.45);
  return mergeGeometries([core, halo]);
}
const pick = (weights) => { let t = 0; for (const w of weights) t += w; let r = Math.random() * t; for (let i = 0; i < weights.length; i++) { r -= weights[i]; if (r <= 0) return i; } return weights.length - 1; };
const _v = new THREE.Vector3(), _f = new THREE.Vector3();

export class ChestSystem {
  constructor(game) {
    this.game = game; const scene = game.gfx.scene;
    const geo = chestGeometry(), beamGeo = beamGeometry();
    const ringGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    const innerGeo = new THREE.PlaneGeometry(1.0, 0.6).rotateX(-Math.PI / 2).translate(0, 0.41, 0);
    const bodyMat = paletteMaterial();
    const shaftTex = shaftTexture(), poolTex = lightPoolTexture();
    // The light meshes get a material each (they share one program), so every chest pulses on its
    // own and its light can drain away when it is opened; the colours come from this table.
    const light = (map, vertexColors = false) => new THREE.MeshBasicMaterial({ map, vertexColors, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false });
    this.mats = {};
    for (const key of RARITY_ORDER) {
      const c = new THREE.Color(RARITY[key].color);
      this.mats[key] = { trim: new THREE.MeshBasicMaterial({ color: c.clone().multiplyScalar(LED_GAIN) }), beam: c.clone().multiplyScalar(BEAM_GAIN), ring: c.clone().multiplyScalar(POOL_GAIN), inner: c.clone().multiplyScalar(INNER_GAIN) };
    }
    this.spentMat = new THREE.MeshBasicMaterial({ color: 0x15171a }); // lights of an emptied chest are off
    this.list = game.map.chestSpots.map((spot, i) => {
      const group = new THREE.Group(); group.position.set(spot.x, spot.y, spot.z); group.rotation.y = spot.ry;
      const base = new THREE.Mesh(geo.base, bodyMat); base.castShadow = true; base.receiveShadow = true; group.add(base);
      const lid = new THREE.Group(); lid.position.set(0, 0.44, -0.35); group.add(lid);
      const lidMesh = new THREE.Mesh(geo.lid, bodyMat); lidMesh.castShadow = true; lidMesh.receiveShadow = true; lid.add(lidMesh);
      const trim = new THREE.Mesh(geo.trim, this.spentMat); group.add(trim);
      const lidTrim = new THREE.Mesh(geo.lidTrim, this.spentMat); lid.add(lidTrim);
      const beam = new THREE.Mesh(beamGeo, light(shaftTex, true)); beam.position.y = BEAM_Y; beam.renderOrder = 6; group.add(beam);
      const ring = new THREE.Mesh(ringGeo, light(poolTex)); ring.position.y = 0.04; ring.renderOrder = 5; group.add(ring);
      const inner = new THREE.Mesh(innerGeo, light(poolTex)); inner.visible = false; inner.renderOrder = 5; group.add(inner);
      scene.add(group);
      return { spot, group, lid, trim, lidTrim, beam, ring, inner, rarity: 'common', opened: false, lidT: 0, restockT: 0, glowT: 0, beamH: BEAM_H[0], phase: i * 2.4 };
    });
    // floating loot icons
    this.icons = []; this.iconTex = {};
    for (let i = 0; i < 12; i++) { const s = new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, depthWrite: false, fog: false })); s.visible = false; s.renderOrder = 15; scene.add(s); this.icons.push({ s, active: false }); }
    this.queue = []; this.lootN = 0; this.time = 0; this.near = null; this.autoRestock = 0;
  }

  texFor(type, css) { const k = type + css; return this.iconTex[k] || (this.iconTex[k] = lootIconTexture(type, css)); }

  setRarity(c, rarity) {
    c.rarity = rarity; const m = this.mats[rarity], tier = RARITY_ORDER.indexOf(rarity);
    c.trim.material = m.trim; c.lidTrim.material = m.trim; c.beam.material.color.copy(m.beam); c.ring.material.color.copy(m.ring); c.inner.material.color.copy(m.inner);
    c.beamH = BEAM_H[0] + tier * BEAM_H[1]; c.beam.scale.set(1 + tier * 0.12, c.beamH, 1); c.ring.scale.setScalar(POOL_SIZE[0] + tier * POOL_SIZE[1]);
  }
  close(c, rarity) {
    c.opened = false; c.lidT = 0; c.glowT = 0; c.lid.rotation.x = 0; c.restockT = 0;
    c.inner.visible = false; c.beam.visible = true; c.ring.visible = true; c.beam.position.y = BEAM_Y;
    c.beam.material.opacity = BEAM_ALPHA; c.ring.material.opacity = POOL_ALPHA;
    this.setRarity(c, rarity);
  }
  rollRarity(bias) { return RARITY_ORDER[pick(BIAS[bias] || BIAS.common)]; }

  reset(mode) {
    this.mode = mode; this.queue.length = 0; this.lootN = 0; this.near = null; this.autoRestock = 55;
    for (const i of this.icons) { i.active = false; i.s.visible = false; }
    for (const c of this.list) this.close(c, this.rollRarity(c.spot.bias));
  }
  closedCount() { let n = 0; for (const c of this.list) if (!c.opened) n++; return n; }

  // Refill up to n opened chests (those furthest from the player first, so it never pops in view).
  restock(n) {
    const p = this.game.player.pos;
    const open = this.list.filter((c) => c.opened && c.lidT >= 1).sort((a, b) => Math.hypot(b.spot.x - p.x, b.spot.z - p.z) - Math.hypot(a.spot.x - p.x, a.spot.z - p.z));
    let done = 0;
    for (const c of open) { if (done >= n) break; if (Math.hypot(c.spot.x - p.x, c.spot.z - p.z) < 9) continue; this.close(c, this.rollRarity(c.spot.bias)); done++; }
    return done;
  }

  // ---- loot tables ----
  ammoItem(size) {
    const w = this.game.weapons;
    const weights = CLASSES.map((c) => 0.15 + (1 - w.reserve[c] / AMMO[c].max) + (c === w.cur.cls ? 0.7 : 0));
    const cls = CLASSES[pick(weights)];
    return { type: 'ammo', cls, n: AMMO_PACK[cls][size] };
  }
  roll(rarity) {
    const p = this.game.player, hurt = p.hp < 55, items = [], r = Math.random;
    if (rarity === 'common') {
      items.push(this.ammoItem(r() < 0.6 ? 0 : 1));
      const k = r(); items.push(hurt || k < 0.5 ? { type: 'health' } : k < 0.75 ? this.ammoItem(0) : k < 0.9 ? { type: 'grenade', n: 1 } : { type: 'armor', n: 25 });
    } else if (rarity === 'rare') {
      items.push(this.ammoItem(1), this.ammoItem(r() < 0.5 ? 0 : 1));
      items.push(hurt || r() < 0.55 ? { type: 'medkit' } : { type: 'armor', n: 50 });
      if (r() < 0.4) items.push({ type: 'grenade', n: 1 });
    } else if (rarity === 'epic') {
      items.push(this.ammoItem(2), this.ammoItem(1), { type: 'medkit' }, { type: 'armor', n: 50 });
      items.push(r() < 0.55 ? { type: 'upgrade' } : { type: 'ammoPack' });
      if (r() < 0.5) items.push({ type: 'grenade', n: 2 });
    } else {
      items.push({ type: 'ammoPack' }, { type: 'upgrade' }, { type: 'armor', n: 100 }, { type: 'stim' }, { type: 'medkit' }, { type: 'grenade', n: 2 }, { type: 'token' });
    }
    return items;
  }
  colorOf(it) { return it.type === 'ammo' ? '#ffd24a' : it.type === 'ammoPack' ? '#ff8a3a' : it.type === 'armor' ? '#4ab8ff' : it.type === 'upgrade' ? '#c77dff' : it.type === 'token' ? '#ffb020' : it.type === 'grenade' ? '#9fd356' : '#58e06a'; }

  apply(it) {
    const g = this.game, p = g.player, w = g.weapons; let text = '';
    switch (it.type) {
      case 'ammo': { const n = w.addAmmo(it.cls, it.n); text = n > 0 ? `+${n} ${AMMO[it.cls].name}` : `${AMMO[it.cls].name} FULL`; break; }
      case 'ammoPack': for (const c of CLASSES) w.addAmmo(c, AMMO_PACK[c][2]); text = 'RARE AMMO PACK — ALL WEAPONS'; break;
      case 'health': { const h = Math.round(p.heal(30)); text = h > 0 ? `+${h} HEALTH` : 'HEALTH FULL'; break; }
      case 'medkit': if (p.medkits < PLAYER.maxMedkits) { p.medkits++; text = '+1 MED KIT  [Q]'; } else { p.heal(40); text = 'MED KIT → +40 HEALTH'; } break;
      case 'stim': p.hp = p.maxHp; p.invuln = Math.max(p.invuln, 2); text = 'EMERGENCY STIM — FULL HEALTH'; g.audio.heal(); break;
      case 'armor': { const a = Math.round(p.addArmor(it.n)); text = a > 0 ? `+${a} ARMOR PLATING` : 'ARMOR FULL'; break; }
      case 'upgrade': { const s = w.upgradeCurrent(); if (s) text = `${s.def.name} → MK ${ROMAN[s.tier]}`; else { text = 'WEAPONS MAXED'; g.prog.addXp(300, 'SALVAGE'); } break; }
      case 'grenade': { const n = Math.min(it.n, PLAYER.maxGrenades - p.grenades); p.grenades += n; text = n > 0 ? `+${n} FRAG GRENADE  [G]` : 'GRENADES FULL'; break; }
      case 'token': g.prog.p.tokens++; g.prog.save(); text = '+1 UPGRADE TOKEN'; break;
    }
    g.hud.loot(text, this.colorOf(it)); g.audio.loot(this.lootN++);
  }

  open(c) {
    const g = this.game, rar = RARITY[c.rarity], tier = RARITY_ORDER.indexOf(c.rarity);
    c.opened = true; c.lidT = 0.0001; c.inner.visible = true; c.inner.material.opacity = 1; c.beam.position.y = 0.3; c.glowT = 1; c.restockT = this.mode === 'survival' ? 0 : 80;
    _v.set(c.spot.x, c.spot.y + 0.5, c.spot.z);
    g.audio.chestOpen(tier); g.fx.lootBurst(_v, rar.color); if (tier >= 2) g.fx.ring(_v, 5 + tier * 2, 0.5, rar.color);
    g.hud.loot(`${rar.name} CHEST OPENED`, rar.css);
    const items = this.roll(c.rarity); this.lootN = 0;
    items.forEach((it, i) => this.queue.push({ it, delay: 0.3 + i * 0.24, c, i, n: items.length }));
    g.prog.bump('chests'); if (tier >= 2) g.prog.bump('rareChests'); if (tier === 3) g.prog.bump('legendaryChests');
    g.prog.addXp(rar.xp, 'CHEST OPENED'); g.prog.checkAchievements();
  }

  update(dt, input, canAct) {
    const g = this.game, p = g.player, cam = g.gfx.camera; this.time += dt; const t = this.time;
    let near = null, nearD = 2.7;
    cam.getWorldDirection(_f);
    for (const c of this.list) {
      // the light shaft is a flat sheet: keep it turned towards the camera
      if (c.beam.visible) c.beam.rotation.y = Math.atan2(cam.position.x - c.spot.x, cam.position.z - c.spot.z) - c.spot.ry;
      if (c.opened) {
        if (c.lidT < 1) { c.lidT = Math.min(1, c.lidT + dt * 2.4); const e = 1 - Math.pow(1 - c.lidT, 3); c.lid.rotation.x = -1.95 * e + Math.sin(c.lidT * Math.PI) * 0.12; }
        if (c.glowT > 0) { // the light drains out of the open case, then its lamps go dark
          c.glowT -= dt * 0.35; const k = Math.max(0, c.glowT), k3 = k * k * k;
          c.inner.material.opacity = k; c.ring.material.opacity = POOL_ALPHA * k * k; c.beam.material.opacity = BEAM_ALPHA * k3; c.beam.scale.y = c.beamH * (0.3 + 0.7 * k3);
          if (c.glowT <= 0) { c.inner.visible = false; c.beam.visible = false; c.ring.visible = false; c.trim.material = this.spentMat; c.lidTrim.material = this.spentMat; }
        }
        if (c.restockT > 0) { c.restockT -= dt; if (c.restockT <= 0 && Math.hypot(c.spot.x - p.pos.x, c.spot.z - p.pos.z) > 12) this.close(c, this.rollRarity(c.spot.bias)); else if (c.restockT <= 0) c.restockT = 5; }
        continue;
      }
      const pulse = 0.5 + 0.5 * Math.sin(t * 2.6 + c.phase);
      c.beam.material.opacity = BEAM_ALPHA * (0.7 + 0.3 * pulse); c.ring.material.opacity = POOL_ALPHA * (0.65 + 0.35 * pulse);
      c.ring.rotation.y += dt * 0.25;
      const dx = c.spot.x - p.pos.x, dz = c.spot.z - p.pos.z, dy = c.spot.y - p.pos.y;
      if (Math.abs(dy) > 1.9) continue;
      const d = Math.hypot(dx, dz); if (d > nearD) continue;
      // must be roughly looking at it
      const ex = c.spot.x - cam.position.x, ey = c.spot.y + 0.4 - cam.position.y, ez = c.spot.z - cam.position.z, el = Math.hypot(ex, ey, ez) || 1;
      if (d > 1.1 && (ex * _f.x + ey * _f.y + ez * _f.z) / el < 0.45) continue;
      near = c; nearD = d;
    }
    this.near = near;
    if (near && p.alive) {
      const rar = RARITY[near.rarity]; g.hud.prompt(`OPEN ${rar.name} CHEST`, rar.css);
      if (canAct && (input.pressed('KeyE') || input.pressed('KeyF'))) this.open(near);
    }
    // queued loot pops out of the chest
    for (let i = this.queue.length - 1; i >= 0; i--) {
      const q = this.queue[i]; q.delay -= dt; if (q.delay > 0) continue;
      this.queue.splice(i, 1);
      const ic = this.icons.find((x) => !x.active); if (!ic) { this.apply(q.it); continue; }
      const css = this.colorOf(q.it); ic.s.material.map = this.texFor(q.it.type, css); ic.s.material.opacity = 1; ic.s.material.needsUpdate = true;
      const spread = (q.i - (q.n - 1) / 2) * 0.34, ry = q.c.spot.ry;
      ic.active = true; ic.it = q.it; ic.t = 0; ic.s.visible = true; ic.phase = 0;
      ic.x = q.c.spot.x + Math.cos(ry) * spread; ic.z = q.c.spot.z - Math.sin(ry) * spread; ic.y = q.c.spot.y + 0.5;
      ic.s.position.set(ic.x, ic.y, ic.z); ic.s.scale.setScalar(0.01);
    }
    for (const ic of this.icons) {
      if (!ic.active) continue; ic.t += dt;
      if (ic.phase === 0) { // rise and hover
        const k = Math.min(1, ic.t / 0.45), e = 1 - (1 - k) * (1 - k);
        ic.s.position.set(ic.x, ic.y + e * 0.95 + Math.sin(ic.t * 5) * 0.03, ic.z); ic.s.scale.setScalar(0.34 * (k < 1 ? e * 1.15 : 1));
        if (ic.t > 0.95) { ic.phase = 1; ic.t = 0; }
      } else { // fly to the player
        _v.set(cam.position.x, cam.position.y - 0.35, cam.position.z).sub(ic.s.position); const d = _v.length();
        const step = (9 + ic.t * 40) * dt;
        if (d <= step + 0.45 || ic.t > 1.2) { ic.active = false; ic.s.visible = false; this.apply(ic.it); continue; }
        ic.s.position.addScaledVector(_v, step / d); ic.s.scale.setScalar(Math.max(0.12, 0.34 - ic.t * 0.3));
      }
    }
    // survival: a chest refills periodically on top of the per-wave restock
    if (this.mode === 'survival') { this.autoRestock -= dt; if (this.autoRestock <= 0) { this.autoRestock = 50; if (this.restock(1)) g.hud.loot('A SUPPLY CHEST HAS BEEN RESTOCKED', '#b8c4cc'); } }
  }
}
