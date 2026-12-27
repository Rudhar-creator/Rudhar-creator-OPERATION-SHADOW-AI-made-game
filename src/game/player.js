// First-person player: mouse look, WASD movement with sprint / crouch / jump, step-up collision,
// recoil offsets, health + armor, med kits and grenades.
import * as THREE from 'three';
import { PLAYER, DIFFICULTY } from '../config.js';
import { aimAssist } from './aimassist.js';

const D2R = Math.PI / 180;

export class Player {
  constructor(game) {
    this.game = game; this.isPlayer = true; this.human = true; this.team = 'ally'; this.name = 'YOU'; // isPlayer: the one at this keyboard; human: any player (online, the others are soldiers with human set)
    this.pos = new THREE.Vector3(); this.vel = new THREE.Vector3();
    this.body = { x: 0, y: 0, z: 0, r: PLAYER.radius, h: PLAYER.height, vy: 0, grounded: true };
    this.yaw = 0; this.pitch = 0; this.recoilP = 0; this.recoilY = 0; this.recoilHold = 0;
    this.hp = PLAYER.hp; this.maxHp = PLAYER.hp; this.armor = 0; this.alive = true; this.invuln = 0;
    this.medkits = 1; this.grenades = 2; this.usingMedkit = 0;
    this.crouching = false; this.crouchT = 0; this.sprinting = false; this.noSprint = 0;
    this.eye = PLAYER.eye; this.bob = 0; this.landDip = 0; this.stepSmooth = 0; this.speed2d = 0; this.strafe = 0;
    this.lastDamage = 99; this.kills = 0; this.deaths = 0; this.score = 0; this.streak = 0; this.headshots = 0;
    this.stepDist = 0; this.deadT = 0; this.killer = null; this.scale = 1; this.crouch = 0;
  }
  get sprintLock() { return this.game.weapons.sprintT > 0.45; }
  get height() { return this.crouchT > 0.5 ? PLAYER.crouchHeight : PLAYER.height; }

  spawn(x, z, yaw = 0, fresh = true) {
    const b = this.body; b.x = x; b.z = z; b.y = this.game.map.nav.floorAt(x, z) + 0.02; b.vy = 0; b.grounded = true; b.h = PLAYER.height;
    this.pos.set(b.x, b.y, b.z); this.vel.set(0, 0, 0); this.yaw = yaw; this.pitch = 0; this.recoilP = this.recoilY = 0;
    this.hp = this.maxHp; this.alive = true; this.invuln = 2.5; this.crouching = false; this.crouchT = 0; this.usingMedkit = 0;
    this.lastDamage = 99; this.deadT = 0; this.killer = null; this.streak = 0; this.eye = PLAYER.eye; this.stepSmooth = 0;
    if (fresh) { this.armor = 0; this.medkits = 1; this.grenades = 2; this.kills = 0; this.deaths = 0; this.score = 0; this.headshots = 0; }
    else { this.medkits = Math.max(this.medkits, 1); this.grenades = Math.max(this.grenades, 1); }
  }

  aimPoint(out) { return out.set(this.pos.x, this.pos.y + this.eye - 0.4, this.pos.z); }
  headPoint(out) { return out.set(this.pos.x, this.pos.y + this.eye - 0.05, this.pos.z); }
  kick(vDeg, hDeg) { this.recoilP += vDeg * D2R; this.recoilY += hDeg * D2R; this.recoilHold = 0.1; }

  addArmor(n) { const before = this.armor; this.armor = Math.min(PLAYER.armor, this.armor + n); return this.armor - before; }
  heal(n) { const before = this.hp; this.hp = Math.min(this.maxHp, this.hp + n); return this.hp - before; }

  damage(amount, attacker, info = {}) {
    if (!this.alive || this.invuln > 0) return false;
    const g = this.game;
    if (this.armor > 0) { const absorbed = Math.min(this.armor, amount * PLAYER.armorAbsorb); this.armor -= absorbed; amount -= absorbed; g.audio.armorHit(); }
    else g.audio.hurt();
    this.hp -= amount; this.lastDamage = 0; this.usingMedkit = 0;
    g.fx.shake(Math.min(0.5, 0.12 + amount / 80));
    g.hud.damageFrom(attacker && attacker.pos ? attacker.pos : null, amount);
    if (this.hp <= 0) {
      this.hp = 0; this.alive = false; this.deaths++; this.streak = 0; this.killer = attacker; this.deadT = 0; this.sprinting = false;
      g.onKill(this, attacker, info);
    }
    return !this.alive;
  }

  update(dt, input, canAct) {
    const g = this.game, b = this.body, cam = g.gfx.camera, set = g.prog.settings, w = g.weapons;
    this.invuln = Math.max(0, this.invuln - dt); this.noSprint = Math.max(0, this.noSprint - dt); this.lastDamage += dt;
    if (!this.alive) { // death camera: slump to the ground
      this.deadT += dt; const k = Math.min(1, this.deadT / 0.6);
      b.vy -= PLAYER.gravity * dt; g.map.world.move(b, 0, b.vy * dt, 0);
      cam.position.set(b.x, b.y + PLAYER.eye - (PLAYER.eye - 0.35) * k, b.z); cam.rotation.set(this.pitch * (1 - k) + 0.25 * k, this.yaw, 0.9 * k);
      this.pos.set(b.x, b.y, b.z); return;
    }
    // ---- look (mouse delta is a distance: never scaled by dt)
    if (canAct) {
      const def = w.cur.def, base = Math.tan(set.fov * D2R / 2), zoom = Math.tan(Math.min(def.adsFov, set.fov) * D2R / 2) / base;
      const zf = 1 + (zoom - 1) * w.ads, k = 0.0022 * set.sens * zf;
      let dx = input.dx, dy = input.dy;
      if (input.touch && set.aimAssist !== false) { // thumbs are less exact than a mouse: slow down over a target and lean towards it
        const a = aimAssist(g, this, dt, zf, w.ads, dx !== 0 || dy !== 0 || input.moveX !== 0 || input.moveY !== 0 || input.mouseDown(0)); dx *= a.slow; dy *= a.slow; this.yaw += a.yaw; this.pitch += a.pitch;
      }
      this.yaw -= dx * k; this.pitch -= dy * k * (set.invertY ? -1 : 1);
      this.pitch = Math.max(-89 * D2R, Math.min(89 * D2R, this.pitch));
    }
    // recoil is an offset that recovers to zero, so it never fights the player's own aim
    this.recoilHold -= dt;
    if (this.recoilHold <= 0) { const r = Math.min(1, dt * 7); this.recoilP -= this.recoilP * r; this.recoilY -= this.recoilY * r; }
    this.recoilP = Math.min(this.recoilP, 16 * D2R);

    // ---- movement input
    let ix = 0, iz = 0;
    if (canAct) { ix = (input.down('KeyD') ? 1 : 0) - (input.down('KeyA') ? 1 : 0) + input.moveX; iz = (input.down('KeyW') ? 1 : 0) - (input.down('KeyS') ? 1 : 0) + input.moveY; }
    const il = Math.hypot(ix, iz); if (il > 1) { ix /= il; iz /= il; }
    this.strafe += (ix - this.strafe) * Math.min(1, dt * 8);
    if (canAct && input.pressed('KeyC')) {
      if (!this.crouching) this.crouching = true;
      else if (g.map.world.boxFree(b.x - b.r, b.y + PLAYER.crouchHeight, b.z - b.r, b.x + b.r, b.y + PLAYER.height, b.z + b.r)) this.crouching = false;
    }
    if (canAct && (input.mouseDown(0) || input.mouseDown(2))) this.noSprint = Math.max(this.noSprint, 0.18);
    this.sprinting = canAct && (input.down('ShiftLeft') || input.down('ShiftRight')) && iz > 0 && b.grounded && this.noSprint <= 0 && this.usingMedkit <= 0 && !w.reloading;
    if (this.sprinting && this.crouching && g.map.world.boxFree(b.x - b.r, b.y + PLAYER.crouchHeight, b.z - b.r, b.x + b.r, b.y + PLAYER.height, b.z + b.r)) this.crouching = false;
    if (this.crouching) this.sprinting = false;
    const mv = w.cur.def.move;
    const max = (this.sprinting ? PLAYER.sprint : this.crouching ? PLAYER.crouch : w.ads > 0.5 ? PLAYER.ads : PLAYER.walk) * mv * (this.usingMedkit > 0 ? 0.6 : 1);
    const sy = Math.sin(this.yaw), cy = Math.cos(this.yaw);
    const wx = (-sy * iz + cy * ix) * max, wz = (-cy * iz - sy * ix) * max;
    const acc = Math.min(1, dt * (b.grounded ? 11 : 2.2));
    this.vel.x += (wx - this.vel.x) * acc; this.vel.z += (wz - this.vel.z) * acc;
    if (canAct && input.pressed('Space') && b.grounded) {
      if (this.crouching) { if (g.map.world.boxFree(b.x - b.r, b.y + PLAYER.crouchHeight, b.z - b.r, b.x + b.r, b.y + PLAYER.height, b.z + b.r)) this.crouching = false; }
      else { b.vy = PLAYER.jump; b.grounded = false; }
    }
    b.h = this.crouching ? PLAYER.crouchHeight : PLAYER.height;
    b.vy -= PLAYER.gravity * dt;
    const ox = b.x, oz = b.z, wasGround = b.grounded, fallV = b.vy;
    const stepped = g.map.world.move(b, this.vel.x * dt, b.vy * dt, this.vel.z * dt);
    if (dt > 0) { this.vel.x = (b.x - ox) / dt; this.vel.z = (b.z - oz) / dt; }
    if (stepped > 0) this.stepSmooth += stepped;
    this.stepSmooth -= this.stepSmooth * Math.min(1, dt * 12);
    if (b.grounded && !wasGround && fallV < -5) { this.landDip = Math.min(1, -fallV / 12); g.audio.land(); }
    this.landDip -= this.landDip * Math.min(1, dt * 7);
    this.pos.set(b.x, b.y, b.z);
    this.speed2d = Math.hypot(this.vel.x, this.vel.z);
    this.crouchT += ((this.crouching ? 1 : 0) - this.crouchT) * Math.min(1, dt * 10); this.crouch = this.crouchT;
    // footsteps + view bob
    if (b.grounded && this.speed2d > 0.8) {
      this.bob += this.speed2d * dt * 1.55; this.stepDist += this.speed2d * dt;
      if (this.stepDist > (this.sprinting ? 2.5 : 2.0)) { this.stepDist = 0; g.audio.footstep(this.sprinting); if (this.sprinting) g.ai.noise(this.pos, this, 16); }
    }
    // ---- health regen, med kits, grenades
    const diff = g.diff, cap = g.mode && g.mode.name === 'survival' ? diff.regenTo * diff.survivalRegen : diff.regenTo;
    if (this.lastDamage > diff.regenDelay && this.hp < cap) this.hp = Math.min(cap, this.hp + 12 * dt);
    if (this.usingMedkit > 0) {
      this.usingMedkit -= dt;
      if (this.usingMedkit <= 0) { this.medkits--; const h = this.heal(PLAYER.medkitHeal); g.audio.heal(); g.hud.loot('+' + Math.round(h) + ' HEALTH', '#58e06a'); g.prog.bump('medkits'); }
    } else if (canAct && input.pressed('KeyQ')) {
      if (this.medkits <= 0) g.hud.hint('NO MED KITS — SEARCH LOOT CHESTS');
      else if (this.hp >= this.maxHp - 1) g.hud.hint('HEALTH ALREADY FULL');
      else { this.usingMedkit = PLAYER.medkitTime; g.audio.click(0, 0.6, 0.5); g.audio.click(0.3, 0.9, 0.4); }
    }
    if (canAct && input.pressed('KeyG')) {
      if (this.grenades > 0) { this.grenades--; g.throwGrenade(this); } else g.hud.hint('NO GRENADES');
    }

    // ---- camera
    this.eye += ((this.crouching ? PLAYER.crouchEye : PLAYER.eye) - this.eye) * Math.min(1, dt * 12);
    const tr = g.fx.trauma * g.fx.trauma, t = g.time;
    const bobY = b.grounded ? Math.sin(this.bob * 2) * 0.022 * Math.min(1, this.speed2d / 5) : 0;
    cam.position.set(b.x, b.y + this.eye - this.stepSmooth - this.landDip * 0.14 + bobY, b.z);
    cam.rotation.set(this.pitch + this.recoilP + Math.sin(t * 47) * 0.03 * tr, this.yaw + this.recoilY + Math.sin(t * 39 + 2) * 0.03 * tr, Math.sin(t * 53 + 1) * 0.04 * tr - this.strafe * 0.012);
    const def = w.cur.def, fov = set.fov + (Math.min(def.adsFov, set.fov) - set.fov) * w.ads + (this.sprinting ? 4 : 0);
    if (Math.abs(cam.fov - fov) > 0.01) { cam.fov += (fov - cam.fov) * Math.min(1, dt * 14); cam.updateProjectionMatrix(); }
  }
}
