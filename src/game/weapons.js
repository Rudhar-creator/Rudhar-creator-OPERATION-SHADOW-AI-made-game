// Player weapons: data-driven stats, scheduled fire timing, spread/recoil, reloads, and
// procedurally built + animated first-person viewmodels.
import * as THREE from 'three';
import { WEAPONS, AMMO, CLASSES, UPGRADE, TIER } from '../config.js';
import { buildView, makeFlash, animateView, POSE } from '../gfx/viewmodels.js';

// View-model feel (tune by eye). lag: second-stage sway follow speed (lower = heavier gun); weight: how far the gun trails when the view turns;
// bobRoll: roll with each step; sprintDrop: how far the gun lowers while sprinting.
const VM = { lag: 5, weight: 1.6, bobRoll: 0.012, sprintDrop: 0.07 };

const _f = new THREE.Vector3(), _r = new THREE.Vector3(), _u = new THREE.Vector3(), _d = new THREE.Vector3(), _mz = new THREE.Vector3(), _hp = new THREE.Vector3();
const D2R = Math.PI / 180;

export class WeaponSystem {
  constructor(game) {
    this.game = game;
    this.root = new THREE.Group(); this.root.scale.setScalar(0.26); game.gfx.camera.add(this.root);
    this.pivot = new THREE.Group(); this.root.add(this.pivot);
    this.flash = makeFlash();
    this.flash.visible = false; this.flashT = 0;
    this.slots = []; this.reserve = {}; this.index = 0; this.views = {};
    this.time = 0; this.nextShot = 0; this.bloom = 0; this.ads = 0; this.adsHeld = false;
    this.reloadT = 0; this.reloadDur = 1; this.switchT = 0; this.switchTo = -1; this.cycle = 0;
    this.kickZ = 0; this.kickR = 0; this.swayX = 0; this.swayY = 0; this.sprintT = 0; this.semiBuffer = 0; this.dryT = 0;
    this.root.visible = false;
  }

  // Build the 5-slot loadout from the profile (one weapon per class).
  setLoadout(loadout, prog) {
    for (const s of this.slots) if (s.view) this.pivot.remove(s.view.group);
    this.slots = CLASSES.map((cls) => {
      const def = WEAPONS[loadout[cls]] || Object.values(WEAPONS).find((w) => w.cls === cls);
      // one view model per weapon, built once and reused: rebuilding them every match left the old meshes on the GPU
      const views = this.views || (this.views = {}), view = views[def.id] || (views[def.id] = buildView(def)); view.spin = 0; view.lastC = 0;
      const slot = { def, cls, tier: 0, level: prog.upgradeLevel(def.id), mag: 0, stats: null, view };
      slot.view.group.visible = false; this.pivot.add(slot.view.group);
      this._calc(slot); slot.mag = slot.stats.mag; return slot;
    });
    this.reserve = {}; for (const k of CLASSES) this.reserve[k] = AMMO[k].start;
    this.index = 0; this.reloadT = 0; this.switchT = 0; this.bloom = 0; this.ads = 0;
    this._show();
  }
  _calc(s) {
    const d = s.def, L = s.level, T_ = s.tier;
    s.stats = { damage: d.damage * (1 + UPGRADE.damage * L + TIER.damage * T_), mag: Math.round(d.mag * (1 + UPGRADE.mag * L + TIER.mag * T_)),
      recoil: Math.max(0.4, 1 - UPGRADE.recoil * L - TIER.recoil * T_), reload: d.reload * (1 - UPGRADE.reload * L) };
  }
  _show() { this.slots.forEach((s, i) => { s.view.group.visible = i === this.index; }); const v = this.cur.view; v.group.add(this.flash); this.flash.position.copy(v.muzzle.position); }
  get cur() { return this.slots[this.index]; }
  get reloading() { return this.reloadT > 0; }
  reserveOf(slot = this.cur) { return this.reserve[slot.cls]; }

  addAmmo(type, n) { const before = this.reserve[type]; this.reserve[type] = Math.min(AMMO[type].max, before + n); return this.reserve[type] - before; }
  refillAll() { for (const k of CLASSES) this.reserve[k] = AMMO[k].max; for (const s of this.slots) s.mag = s.stats.mag; }
  topUp() { for (const k of CLASSES) this.reserve[k] = Math.max(this.reserve[k], AMMO[k].start); for (const s of this.slots) s.mag = s.stats.mag; this.reloadT = 0; }
  upgradeCurrent() { const s = this.cur; if (s.tier >= TIER.max) { const o = this.slots.find((x) => x.tier < TIER.max); if (!o) return null; o.tier++; this._calc(o); return o; } s.tier++; this._calc(s); return s; }

  equip(i) {
    if (i === this.index || i < 0 || i >= this.slots.length || this.switchT > 0) return;
    this.switchTo = i; this.switchT = 0.4; this.reloadT = 0; this.adsHeld = false; this.game.audio.swap();
  }
  startReload() {
    const s = this.cur; if (this.reloadT > 0 || this.switchT > 0 || s.mag >= s.stats.mag || this.reserve[s.cls] <= 0) return;
    this.reloadDur = s.stats.reload; this.reloadT = this.reloadDur; this.game.audio.reload(s.cls, this.reloadDur);
  }
  spreadNow() {
    const d = this.cur.def, p = this.game.player; let s = d.spread + (d.adsSpread - d.spread) * this.ads + this.bloom * (1 - this.ads * 0.5);
    if (d.pellets === 1) { s += Math.min(1, p.speed2d / 5) * 1.3 * (1 - this.ads * 0.6); if (!p.body.grounded) s += 2.2; }
    if (p.crouchT > 0.5) s *= 0.75;
    return s;
  }

  update(dt, input, canAct) {
    const g = this.game, p = g.player, s = this.cur, d = s.def; this.time += dt;
    // --- switching
    if (canAct) {
      for (let i = 0; i < 5; i++) if (input.pressed('Digit' + (i + 1))) this.equip(i);
      if (input.wheel !== 0 && this.switchT <= 0) this.equip((this.index + (input.wheel > 0 ? 1 : -1) + 5) % 5);
      if (input.pressed('KeyR')) this.startReload();
    }
    if (this.switchT > 0) {
      const before = this.switchT; this.switchT -= dt;
      if (before > 0.2 && this.switchT <= 0.2 && this.switchTo >= 0) { this.index = this.switchTo; this.switchTo = -1; this.bloom = 0; this._show(); this.nextShot = this.time + 0.15; }
    }
    // --- reload
    if (this.reloadT > 0) {
      this.reloadT -= dt;
      if (this.reloadT <= 0) { const c = this.cur, need = c.stats.mag - c.mag, take = Math.min(need, this.reserve[c.cls]); c.mag += take; this.reserve[c.cls] -= take; }
    }
    // --- aim down sights
    const busy = this.switchT > 0 || this.reloadT > 0 || p.usingMedkit > 0;
    this.adsHeld = canAct && input.mouseDown(2) && !busy && !p.sprinting;
    const adsSpeed = d.cls === 'sniper' ? 5 : d.cls === 'pistol' ? 11 : 8;
    this.ads += ((this.adsHeld ? 1 : 0) - this.ads) * Math.min(1, dt * adsSpeed * 1.6);
    if (Math.abs((this.adsHeld ? 1 : 0) - this.ads) < 0.01) this.ads = this.adsHeld ? 1 : 0;
    // --- fire (scheduled clock: frame-rate independent rate of fire)
    this.semiBuffer = Math.max(0, this.semiBuffer - dt);
    if (canAct && input.mousePressed(0)) this.semiBuffer = 0.14;
    const wants = canAct && !busy && !p.sprintLock && (d.auto ? input.mouseDown(0) : this.semiBuffer > 0);
    const interval = 60 / d.rpm;
    if (wants) {
      if (s.mag > 0) {
        if (this.nextShot < this.time - interval) this.nextShot = this.time;
        let guard = 0;
        while (this.nextShot <= this.time && s.mag > 0 && guard++ < 4) { this._fire(); this.nextShot += interval; if (!d.auto) { this.semiBuffer = 0; break; } }
      } else if (this.reserve[s.cls] > 0) this.startReload();
      else if (this.time > this.dryT) { this.dryT = this.time + 0.3; g.audio.dry(); this.semiBuffer = 0; g.hud.hint(input.touch ? 'NO AMMO — TAP WEAPON TO SWITCH' : 'NO AMMO — SWITCH WEAPON [1-5] OR FIND A CHEST'); }
    }
    if (s.mag === 0 && this.reserve[s.cls] > 0 && this.reloadT <= 0 && this.switchT <= 0 && this.time > this.nextShot - interval + 0.25) this.startReload();
    // --- recover
    this.bloom = Math.max(0, this.bloom - dt * (d.maxBloom * 2.2 + 0.6));
    this.kickZ += (0 - this.kickZ) * Math.min(1, dt * 14); this.kickR += (0 - this.kickR) * Math.min(1, dt * 12);
    this.cycle = Math.max(0, this.cycle - dt);
    if (this.flashT > 0) { this.flashT -= dt; if (this.flashT <= 0) this.flash.visible = false; }
    this._animate(dt, input);
  }

  _fire() {
    const g = this.game, p = g.player, s = this.cur, d = s.def, cam = g.gfx.camera;
    s.mag--;
    const spread = Math.tan(this.spreadNow() * D2R);
    cam.getWorldDirection(_f); _r.setFromMatrixColumn(cam.matrixWorld, 0); _u.setFromMatrixColumn(cam.matrixWorld, 1);
    s.view.muzzle.getWorldPosition(_mz);
    let hit = false, head = false, killed = false;
    for (let i = 0; i < d.pellets; i++) {
      const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * spread;
      _d.copy(_f).addScaledVector(_r, Math.cos(a) * r).addScaledVector(_u, Math.sin(a) * r).normalize();
      const res = g.hitscan(cam.position, _d, 320, p);
      if (res.soldier) {
        const dist = res.t; let dmg = s.stats.damage * g.damageMult;
        const [f0, f1, fm] = d.falloff; if (dist > f0) dmg *= dist >= f1 ? fm : 1 - (1 - fm) * ((dist - f0) / (f1 - f0));
        const isHead = res.zone === 'head'; dmg *= isHead ? d.head : res.zone === 'legs' ? 0.8 : 1;
        hit = true; head = head || isHead;
        g.fx.blood(res.point, _d);
        const dead = res.soldier.damage(dmg, p, { head: isHead, dir: _d, dist, cls: d.cls, weapon: d.name });
        g.prog.bump('damageDealt', Math.round(dmg));
        if (dead) killed = true;
      } else if (res.t > 0) {
        const meta = res.id >= 0 ? g.map.world.meta[res.id] : null, metal = meta && meta.mat === 'metal';
        g.fx.impact(res.point, res.nx, res.ny, res.nz, metal ? 'metal' : 'concrete');
        if (i === 0) g.audio.impact(res.point, metal);
        if (meta && meta.barrel !== undefined) g.explodeBarrel(meta.barrel, p);
      }
      if (i < 3) { _hp.copy(res.point); g.fx.tracer(_mz, _hp, 240, 1.5 + this.ads * 6.5); }
      if (i === 0) g.net.shot(res.point); // online: the others see this tracer and hear the shot
    }
    g.prog.bump('shots'); if (hit) g.prog.bump('hits');
    if (hit) { g.hud.hitmarker(head, killed); g.audio.hitmarker(head); }
    // recoil: view kick is an offset that recovers; weapon model kicks back
    const k = s.stats.recoil * (1 - this.ads * 0.25) * (p.crouchT > 0.5 ? 0.85 : 1);
    p.kick(d.recoilV * k, (Math.random() - 0.5) * 2 * d.recoilH * k);
    this.bloom = Math.min(d.maxBloom, this.bloom + d.bloom);
    this.kickZ = Math.min(0.12, this.kickZ + 0.03 + d.recoilV * 0.012); this.kickR = Math.min(0.3, this.kickR + 0.025 + d.recoilV * 0.02);
    this.cycle = d.cls === 'shotgun' && !d.auto ? 0.55 : d.id === 'longbow' ? 0.95 : 0.09;
    if (d.cls === 'shotgun' && !d.auto) g.audio.pump(0.22); if (d.id === 'longbow') g.audio.pump(0.35);
    this.flash.visible = true; this.flashT = 0.045; this.flash.material.opacity = 1 - this.ads * 0.55; // smaller, fainter flash on the sights so it never hides the target
    const fs = (d.cls === 'shotgun' || d.cls === 'sniper' ? 0.5 : 0.34) * (0.8 + Math.random() * 0.4) * (1 - this.ads * 0.5); this.flash.scale.set(fs, fs, fs); this.flash.rotation.z = Math.random() * 6.28;
    // The flash light sits ahead of the barrel so it lights the street, not the sights in your face.
    _hp.copy(_mz).addScaledVector(_f, 1.4); _hp.y -= 0.06;
    g.fx.lightAt(_hp, (d.cls === 'shotgun' || d.cls === 'sniper' ? 160 : 90) * (1 - this.ads * 0.5));
    g.fx.smoke.emit(_mz.x, _mz.y, _mz.z, _f.x * 1.5, 0.5, _f.z * 1.5, 0.5, 0.08, 0.5, 0.7, 0.7, 0.72, 0.18, 2, 0);
    g.fx.shake(d.cls === 'sniper' ? 0.22 : d.cls === 'shotgun' ? 0.2 : 0.035);
    g.audio.gun(d.cls);
    g.ai.noise(p.pos, p, 55);
    p.noSprint = Math.max(p.noSprint, 0.25);
  }

  _animate(dt, input) {
    const g = this.game, p = g.player, v = this.cur.view, d = this.cur.def, t = this.time;
    const w = this._vm || (this._vm = { lagX: 0, lagY: 0 }); // extra view-model state, allocated once
    // sway follows the mouse with a little lag; a second, slower stage makes the gun trail the view and settle (weight)
    this.swayX += (-input.dx * 0.00035 - this.swayX) * Math.min(1, dt * 9); this.swayY += (input.dy * 0.00035 - this.swayY) * Math.min(1, dt * 9);
    w.lagX += (this.swayX - w.lagX) * Math.min(1, dt * VM.lag); w.lagY += (this.swayY - w.lagY) * Math.min(1, dt * VM.lag);
    this.sprintT += ((p.sprinting ? 1 : 0) - this.sprintT) * Math.min(1, dt * 9);
    const a = this.ads, hipK = 1 - a, soft = 0.3 + 0.7 * hipK;
    const bobAmt = Math.min(1, p.speed2d / 5) * (p.body.grounded ? 1 : 0.2) * (0.25 + 0.75 * hipK) * (1 + this.sprintT * 0.9);
    const bx = Math.cos(p.bob) * 0.012 * bobAmt, by = -Math.abs(Math.sin(p.bob)) * 0.014 * bobAmt + Math.sin(t * 1.6) * 0.0025 * hipK;
    const pv = this.pivot.position;
    pv.set(v.hip.x * hipK, v.hip.y * hipK - v.sightY * a, v.hip.z * hipK + v.adsZ * a);
    pv.x += bx + this.swayX * soft; pv.y += by + this.swayY * soft - p.landDip * 0.05; pv.z += this.kickZ * (1 - a * 0.4);
    let rx = this.kickR * (1 - a * 0.55), ry = -this.swayX * 2 * hipK + 0.015 * hipK, rz = -this.swayX * 3 - (p.strafe || 0) * 0.03 * hipK;
    // weight: the muzzle lags behind a turn and the gun rolls into it, then both settle; each step rocks the gun a little
    ry += (w.lagX - this.swayX) * VM.weight * soft; rx += (this.swayY - w.lagY) * VM.weight * soft; rz += (w.lagX - this.swayX) * VM.weight * 1.5 * hipK;
    rz += Math.cos(p.bob) * VM.bobRoll * bobAmt; rx += Math.sin(p.bob * 2) * VM.bobRoll * 0.5 * bobAmt;
    // sprint: gun lowers and tucks across the body
    rx -= this.sprintT * 0.25; ry += this.sprintT * 0.75; rz += this.sprintT * 0.1; pv.x -= this.sprintT * 0.08; pv.y -= this.sprintT * (0.03 + VM.sprintDrop);
    // weapon switch: lower, swap, raise
    if (this.switchT > 0) { const k = this.switchT > 0.2 ? 1 - (this.switchT - 0.2) / 0.2 : this.switchT / 0.2; pv.y -= k * 0.34; rx -= k * 0.7; }
    // medkit: gun drops out of the way
    if (p.usingMedkit > 0) { pv.y -= 0.3; rx -= 0.6; }
    // reload sequence, bolt / pump / slide cycle and the support hand live with the models (gfx/viewmodels.js)
    animateView(v, d, this.reloadT > 0 ? 1 - this.reloadT / this.reloadDur : -1, this.cycle);
    pv.x += POSE.x; pv.y += POSE.y; pv.z += POSE.z; rx += POSE.rx; ry += POSE.ry; rz += POSE.rz * (0.3 + 0.7 * hipK);
    this.pivot.rotation.set(rx, ry, rz);
    // sniper scope overlay hides the model
    const scoped = !!d.scope && a > 0.82 && this.reloadT <= 0;
    this.root.visible = p.alive && !scoped && g.state !== 'menu';
    g.hud.setScope(scoped);
  }
}
