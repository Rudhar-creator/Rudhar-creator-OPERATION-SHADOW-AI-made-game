// Game orchestrator: match flow, hit scanning, explosions, grenades, kill streaks and scoring.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { DIFFICULTY, XP, STREAKS, CLASSES } from '../config.js';
import { Player } from './player.js';
import { WeaponSystem } from './weapons.js';
import { AIDirector } from './soldier.js';
import { ChestSystem } from './chests.js';
import { TeamDeathmatch, Survival, NetClientMode } from './modes.js';
import { NetSession } from '../net/session.js';
import { Hud } from '../ui/hud.js';
import { Menu } from '../ui/menu.js';

const _v = new THREE.Vector3(), _d = new THREE.Vector3(), _p = new THREE.Vector3(), _n = new THREE.Vector3();
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3();
const WORLD = { team: 'none', alive: false };

function raySphere(o, d, c, r) {
  const ox = o.x - c.x, oy = o.y - c.y, oz = o.z - c.z, b = ox * d.x + oy * d.y + oz * d.z, cc = ox * ox + oy * oy + oz * oz - r * r;
  if (cc > 0 && b > 0) return -1; const disc = b * b - cc; if (disc < 0) return -1; return Math.max(0, -b - Math.sqrt(disc));
}
function rayBox(o, d, x0, y0, z0, x1, y1, z1) {
  let t0 = 0, t1 = 1e9;
  for (let a = 0; a < 3; a++) {
    const oo = a === 0 ? o.x : a === 1 ? o.y : o.z, dd = a === 0 ? d.x : a === 1 ? d.y : d.z, lo = a === 0 ? x0 : a === 1 ? y0 : z0, hi = a === 0 ? x1 : a === 1 ? y1 : z1;
    if (Math.abs(dd) < 1e-9) { if (oo < lo || oo > hi) return -1; continue; }
    let a0 = (lo - oo) / dd, a1 = (hi - oo) / dd; if (a0 > a1) { const s = a0; a0 = a1; a1 = s; }
    if (a0 > t0) t0 = a0; if (a1 < t1) t1 = a1; if (t0 > t1) return -1;
  }
  return t0;
}

export class Game {
  constructor({ gfx, fx, map, audio, input, prog }) {
    Object.assign(this, { gfx, fx, map, audio, input, prog });
    this.state = 'menu'; this.mode = null; this.time = 0; this.menuT = Math.random() * 100; this.overdrive = 0; this.timers = [];
    this.endT = 0; this.pendingResult = null; this.unlockedT = 0; this.combatants = [];
    this._res = { soldier: null, zone: null, t: -1, point: new THREE.Vector3(), id: -1, nx: 0, ny: 0, nz: 0 }; this._hit = { t: 0, id: -1, nx: 0, ny: 0, nz: 0 };
    // explosions mark the street or pavement under them (nav floor), not a guess from the blast height
    fx.groundAt = (x, y, z) => { const f = map.nav.floorAt(x, z); return f === f && f !== undefined ? f : 0; };
    this.net = new NetSession(this); // online rooms; idle (and out of the way) when playing alone
    this.player = new Player(this); this.weapons = new WeaponSystem(this); this.ai = new AIDirector(this);
    this.chests = new ChestSystem(this); this.hud = new Hud(this); this.menu = new Menu(this);
    this._buildBarrels(); this._buildGrenades();
    prog.onXp = (amount, reason) => this.hud.xp(amount, reason);
    prog.xpScale = () => this.diff.xp; // XP follows the difficulty actually played (the room's, online)
    prog.onLevelUp = (level, unlocks) => { this.hud.announce(`LEVEL ${level}`, unlocks.length ? `UNLOCKED: ${unlocks.map((w) => w.name).join(', ')}` : '+1 UPGRADE TOKEN', '#ffb020', 3.2); this.audio.levelUp(); };
    prog.onAchievement = (a) => this.hud.toast('ACHIEVEMENT UNLOCKED', a.name);
    prog.onChallenge = (c) => this.hud.toast('DAILY CHALLENGE COMPLETE', c.text);
    input.onLockChange = (locked) => { if (!locked && this.state === 'playing' && !input.forceLocked) this.pause(); };
    this.applySettings(); this.chests.reset('menu');
  }

  get damageMult() { return this.overdrive > 0 ? 2 : 1; }
  /** The difficulty in force: the room's in an online match, the player's own setting otherwise. */
  get diff() { return DIFFICULTY[this.net.inMatch ? this.net.cfg.difficulty : this.prog.settings.difficulty] || DIFFICULTY.recruit; }
  /** An announcement every player in the match should get (plain hud.announce is for this machine only). */
  say(title, sub, color, dur, snd) { this.hud.announce(title, sub, color, dur); if (snd) this.audio.announce(snd); this.net.say(title, sub, color, dur, snd); }

  applySettings() {
    const s = this.prog.settings;
    if (this.gfx.qualityName !== s.quality) this.gfx.setQuality(s.quality);
    this.audio.setVolume(s.volume);
    if (this.state !== 'playing') { this.gfx.camera.fov = s.fov; this.gfx.camera.updateProjectionMatrix(); }
  }

  // ------------------------------------------------------------ match flow
  start(modeName) {
    const set = this.prog.settings; this.audio.init(); this.audio.setVolume(set.volume);
    this.ai.clear(); this.ai.maxTokens = this.diff.tokens;
    this.timers.length = 0; this.overdrive = 0; this.time = 0; this.endT = 0; this.pendingResult = null; this.unlockedT = 0;
    for (const g of this.grenades) { g.active = false; g.mesh.visible = false; }
    this.resetBarrels();
    this.prog.beginMatch(modeName);
    this.weapons.setLoadout(this.prog.p.loadout, this.prog);
    this.chests.reset(modeName);
    this.mode = this.net.inMatch && !this.net.isHost ? new NetClientMode(this, modeName) : modeName === 'tdm' ? new TeamDeathmatch(this) : new Survival(this);
    this.state = 'playing'; this.menu.hide(); this.hud.show(this.mode);
    this.mode.start(); this._refreshCombatants();
    this.input.lock();
    this.audio.ambience(true); this.audio.music(0.1); this.audio.announce('start');
  }
  pause() { if (this.state !== 'playing') return; this.state = 'paused'; this.input.unlock(); this.menu.show('pause'); this.audio.music(0.3); }
  resume() {
    if (this.state !== 'paused') return; this.state = 'playing'; this.unlockedT = 0; this.menu.hide(); this.input.lock(); this.audio.music(0.1);
    if (this.net.waitingDeploy) { this.net.waitingDeploy = false; this.player.invuln = 2.5; } // an online guest's first click into the match
  }
  // Slow-motion beat, then the results screen.
  finishSoon(result, title, color) {
    if (this.pendingResult) return; this.pendingResult = result; this.endT = 2.6; this.net.sendEnd(result);
    this.hud.announce(title, '', color, 3); this.audio.announce(result.mode === 'tdm' && result.win ? 'win' : 'lose');
  }
  finish() {
    const result = this.pendingResult; this.pendingResult = null;
    const summary = this.prog.endMatch(result); this.net.matchOver();
    this.state = 'results'; this.input.unlock(); this.hud.hide(); this.weapons.root.visible = false;
    this.ai.clear(); this.mode = null; this.audio.music(0.3); this.audio.ambience(false);
    this.menu.show('results', summary);
  }
  quitToMenu() {
    if (this.net.active) this.net.leave(); // online: quitting leaves the room (and closes it, for the host)
    this.prog.match = null; this.prog.save();
    this.state = 'menu'; this.mode = null; this.pendingResult = null; this.ai.clear(); this.hud.hide(); this.weapons.root.visible = false;
    this.input.unlock(); this.audio.music(0.3); this.audio.ambience(false); this.applySettings(); this.menu.show('main');
  }

  _refreshCombatants() {
    const c = this.combatants; c.length = 0; if (this.player.alive) c.push(this.player);
    for (const s of this.ai.soldiers) if (!s.free && s.alive) c.push(s);
  }

  // ------------------------------------------------------------ frame
  update(rawDt) {
    const { gfx, fx, map, audio, input, net } = this, cam = gfx.camera;
    net.update(rawDt);
    let resumed = false;
    if (this.state === 'paused' && input.pressed('Escape')) { this.resume(); resumed = true; }
    // an online match cannot stand still for one player: behind the pause menu the world carries on, the player just stops acting
    const online = net.inMatch;
    if (this.state === 'playing' || (this.state === 'paused' && online)) {
      if (this.state === 'playing' && !resumed) {
        if (input.pressed('Escape') || input.pressed('KeyP')) { this.pause(); if (!online) return; }
        else if (!input.active()) { this.unlockedT += rawDt; if (this.unlockedT > 0.7) { this.pause(); if (!online) return; } } else this.unlockedT = 0;
      }
      if (net.waitingDeploy && this.state === 'playing' && input.active()) { net.waitingDeploy = false; this.player.invuln = 2.5; } // an online guest's pointer locked without the DEPLOY screen
      let dt = rawDt;
      if (this.pendingResult) { this.endT -= rawDt; dt *= 0.3; if (this.endT <= 0) { this.finish(); return; } }
      this.time += dt; this.overdrive = Math.max(0, this.overdrive - dt);
      const p = this.player, canAct = this.state === 'playing' && input.active() && p.alive && !this.pendingResult;
      this.hud.beginFrame();
      p.update(dt, input, canAct);
      this.weapons.update(dt, input, canAct);
      this.chests.update(dt, input, canAct);
      this._refreshCombatants();
      this.ai.update(dt);
      this._updateGrenades(dt);
      for (let i = this.timers.length - 1; i >= 0; i--) { const t = this.timers[i]; t.t -= dt; if (t.t <= 0) { this.timers.splice(i, 1); t.fn(); } }
      if (this.mode) this.mode.update(dt);
      if (this.state !== 'playing' && this.state !== 'paused') return;
      map.update(dt); fx.update(dt, cam); gfx.followShadow(p.pos.x, p.pos.z);
      cam.updateMatrixWorld(); audio.setListener(cam); audio.update(dt);
      this.hud.update(dt);
    } else if (this.state === 'paused') {
      // playing alone: everything waits
    } else { // menu / results: slow cinematic drift above the square
      this.menuT += rawDt; const t = this.menuT * 0.045;
      cam.position.set(Math.sin(t) * 13, 9 + Math.sin(t * 1.7) * 4, Math.cos(t * 0.6) * 62);
      _v.set(Math.sin(t + 1.3) * 6, 7, cam.position.z - 40 * Math.sign(Math.cos(t * 0.3) || 1)); cam.lookAt(_v);
      map.update(rawDt); fx.update(rawDt, cam); gfx.followShadow(cam.position.x, cam.position.z);
      cam.updateMatrixWorld(); audio.setListener(cam); audio.update(rawDt);
    }
  }

  // ------------------------------------------------------------ shooting
  // Ray against the world and every hostile soldier. Always fills res.point.
  hitscan(o, d, maxDist, shooter) {
    const res = this._res, hit = this._hit, t = this.map.world.raycast(o.x, o.y, o.z, d.x, d.y, d.z, maxDist, hit);
    res.soldier = null; res.zone = null; res.id = -1; res.nx = res.ny = res.nz = 0;
    let best = maxDist;
    if (t >= 0) { best = t; res.id = hit.id; res.nx = hit.nx; res.ny = hit.ny; res.nz = hit.nz; }
    for (const s of this.ai.soldiers) {
      if (s.free || !s.alive || s.team === shooter.team) continue;
      const sc = s.scale, hw = 0.31 * sc, cr = s.crouch;
      // cheap reject: distance from the ray to the soldier's axis
      const rx = s.pos.x - o.x, rz = s.pos.z - o.z, along = rx * d.x + rz * d.z; if (along < -1 || along > best + 1) continue;
      s.headPoint(_v); const th = raySphere(o, d, _v, 0.2 * sc);
      const tb = rayBox(o, d, s.pos.x - hw, s.pos.y, s.pos.z - hw, s.pos.x + hw, s.pos.y + (1.5 - 0.42 * cr) * sc, s.pos.z + hw);
      let ts = -1, zone = 'body';
      if (th >= 0 && (tb < 0 || th <= tb + 0.3)) { ts = th; zone = 'head'; }
      else if (tb >= 0) { ts = tb; if (o.y + d.y * tb < s.pos.y + 0.78 * sc * (1 - 0.35 * cr)) zone = 'legs'; }
      if (ts >= 0 && ts < best) { best = ts; res.soldier = s; res.zone = zone; }
    }
    res.t = t >= 0 || res.soldier ? best : -1;
    res.point.copy(o).addScaledVector(d, best);
    return res;
  }

  explode(pos, radius, maxDmg, owner, label, opts = {}) {
    const world = this.map.world, cam = this.gfx.camera, scale = opts.scale || 1, at = pos.clone();
    this.fx.explosion(at, scale, cam.position); this.audio.explosion(at, scale);
    this.net.fx({ t: 'boom', p: [at.x, at.y, at.z], s: scale }); // online: the others see and hear it; the damage below is worked out here only
    for (const c of this.combatants.slice()) {
      if (!c.alive) continue;
      if (owner && c !== owner && c.team === owner.team) continue; // no friendly fire
      if (opts.safe && c === owner) continue;
      c.aimPoint(_v); const d = _v.distanceTo(at); if (d > radius) continue;
      if (!world.clear(at.x, at.y + 0.7, at.z, _v.x, _v.y, _v.z)) continue;
      let dmg = maxDmg * Math.max(0.25, 1 - d / radius);
      if (c.human) dmg = Math.min(dmg * 0.4, 65);
      _d.copy(_v).sub(at).normalize();
      c.damage(dmg, owner, { explosive: true, dir: _d.clone(), dist: owner && owner.pos ? owner.pos.distanceTo(c.pos) : 0, cls: 'explosive', weapon: label });
    }
    this.barrels.forEach((b, i) => { if (b.alive && Math.hypot(b.x - at.x, b.z - at.z) < radius * 0.9) this.after(0.12 + Math.random() * 0.25, () => this.explodeBarrel(i, owner)); });
    this.ai.noise(at, owner || WORLD, 70);
  }
  after(t, fn) { this.timers.push({ t, fn }); }
  /** An explosion that happened on another player's machine: the sight and sound of it, nothing else. */
  boom(at, scale) { this.fx.explosion(at.clone(), scale, this.gfx.camera.position); this.audio.explosion(at, scale); }

  // ------------------------------------------------------------ explosive barrels
  _buildBarrels() {
    // 200-litre steel drum with rolled chimes, hoops, bungs and a hazard band (modelled in gfx/fxtextures.js)
    const { geometry, material } = this.fx.barrelModel();
    this.barrelMesh = new THREE.InstancedMesh(geometry, material, this.map.barrels.length);
    this.barrelMesh.castShadow = true; this.barrelMesh.receiveShadow = true; this.barrelMesh.frustumCulled = false; this.gfx.scene.add(this.barrelMesh);
    this.barrels = this.map.barrels.map((b) => ({ x: b.x, z: b.z, col: b.col, alive: true, rot: Math.random() * 6.28 }));
    this.resetBarrels();
  }
  resetBarrels(share = false) {
    if (share) this.net.fx({ t: 'barrels' });
    this.barrels.forEach((b, i) => {
      if (!b.alive && Math.hypot(b.x - this.player.pos.x, b.z - this.player.pos.z) < 1.2) return; // never trap the player inside one
      b.alive = true; this.map.world.set(b.col, b.x - 0.3, 0, b.z - 0.3, b.x + 0.3, 0.95, b.z + 0.3);
      _q.setFromAxisAngle(_n.set(0, 1, 0), b.rot); _m.compose(_p.set(b.x, 0, b.z), _q, _s.set(1, 1, 1)); this.barrelMesh.setMatrixAt(i, _m);
    });
    this.barrelMesh.instanceMatrix.needsUpdate = true;
  }
  explodeBarrel(i, owner) {
    if (!this.killBarrel(i)) return;
    const b = this.barrels[i]; this.net.fx({ t: 'barrel', i });
    this.explode(_p.set(b.x, 0.5, b.z), 7.5, 220, owner, 'Explosive Barrel', { scale: 1 });
  }
  /** Takes a barrel out of the world without the blast (online: it went up on another player's machine). */
  killBarrel(i) {
    const b = this.barrels[i]; if (!b || !b.alive) return false;
    b.alive = false; this.map.world.remove(b.col);
    _m.compose(_p.set(b.x, -5, b.z), _q.identity(), _s.set(0.001, 0.001, 0.001)); this.barrelMesh.setMatrixAt(i, _m); this.barrelMesh.instanceMatrix.needsUpdate = true;
    return true;
  }

  // ------------------------------------------------------------ grenades
  _buildGrenades() {
    // frag grenade with fuze, lever and pull ring (gfx/fxtextures.js). Drawn 1.35 x life size: the
    // physics rests it 8 cm above the street, and it has to read in flight.
    const { geometry: geo, material: mat } = this.fx.grenadeModel();
    this.grenades = [];
    for (let i = 0; i < 6; i++) { const mesh = new THREE.Mesh(geo, mat); mesh.scale.setScalar(1.35); mesh.visible = false; mesh.castShadow = true; this.gfx.scene.add(mesh); this.grenades.push({ mesh, active: false, pos: new THREE.Vector3(), vel: new THREE.Vector3(), fuse: 0, owner: null, smokeT: 0 }); }
  }
  throwGrenade(owner) {
    const g = this.grenades.find((x) => !x.active) || this.grenades[0], cam = this.gfx.camera;
    cam.getWorldDirection(_d);
    g.active = true; g.owner = owner; g.remote = false; g.fuse = 2.1; g.pos.copy(cam.position).addScaledVector(_d, 0.4); g.pos.y -= 0.15;
    g.vel.copy(_d).multiplyScalar(15); g.vel.y += 4.5; g.vel.x += owner.vel.x * 0.6; g.vel.z += owner.vel.z * 0.6;
    g.mesh.visible = true; g.mesh.position.copy(g.pos); this.audio.swap();
    this.net.fx({ t: 'nade', o: [g.pos.x, g.pos.y, g.pos.z], v: [g.vel.x, g.vel.y, g.vel.z] });
  }
  /** Another player's grenade: it flies and bounces here too, but its blast is theirs to report. */
  remoteGrenade(o, v) {
    const g = this.grenades.find((x) => !x.active); if (!g) return;
    g.active = true; g.owner = null; g.remote = true; g.fuse = 2.1; g.pos.set(o[0], o[1], o[2]); g.vel.set(v[0], v[1], v[2]); g.mesh.visible = true; g.mesh.position.copy(g.pos);
  }
  _updateGrenades(dt) {
    const world = this.map.world, hit = this._hit;
    for (const g of this.grenades) {
      if (!g.active) continue;
      g.fuse -= dt; g.vel.y -= 19 * dt;
      let remain = dt, guard = 0;
      while (remain > 1e-5 && guard++ < 3) {
        const sp = g.vel.length(); if (sp < 0.05) break;
        const dist = sp * remain, dx = g.vel.x / sp, dy = g.vel.y / sp, dz = g.vel.z / sp;
        const t = world.raycast(g.pos.x, g.pos.y, g.pos.z, dx, dy, dz, dist + 0.08, hit);
        if (t < 0) { g.pos.addScaledVector(g.vel, remain); break; }
        const travel = Math.max(0, t - 0.08); g.pos.x += dx * travel; g.pos.y += dy * travel; g.pos.z += dz * travel; remain -= travel / sp;
        const vn = g.vel.x * hit.nx + g.vel.y * hit.ny + g.vel.z * hit.nz;
        g.vel.x -= 1.4 * vn * hit.nx; g.vel.y -= 1.4 * vn * hit.ny; g.vel.z -= 1.4 * vn * hit.nz;
        if (hit.ny > 0.5) { g.vel.x *= 0.45; g.vel.z *= 0.45; g.vel.y *= 0.8; } else g.vel.multiplyScalar(0.6); // the ground kills most of the roll
        if (Math.abs(vn) > 2) this.audio.grenadeBounce(g.pos);
        if (hit.ny > 0.5 && Math.abs(g.vel.y) < 1.2) { g.vel.y = 0; g.vel.x *= 0.8; g.vel.z *= 0.8; }
      }
      if (g.pos.y <= 0.085) { // resting on the street: rolling friction
        g.pos.y = 0.08; if (g.vel.y < 0) g.vel.y = 0;
        const f = Math.max(0, 1 - 5 * dt); g.vel.x *= f; g.vel.z *= f;
      }
      g.mesh.position.copy(g.pos); g.mesh.rotation.x += dt * 9; g.mesh.rotation.z += dt * 6;
      g.smokeT -= dt; if (g.smokeT <= 0) { g.smokeT = 0.04; this.fx.smoke.emit(g.pos.x, g.pos.y, g.pos.z, 0, 0.3, 0, 0.5, 0.06, 0.3, 0.75, 0.75, 0.78, 0.25, 1, 0); }
      if (g.fuse <= 0) { g.active = false; g.mesh.visible = false; if (!g.remote) this.explode(g.pos, 8, 190, g.owner, 'Frag Grenade', { scale: 0.95 }); }
    }
  }

  // ------------------------------------------------------------ kills, streaks
  onKill(victim, killer, info = {}) {
    const p = this.player, prog = this.prog, net = this.net, suicide = !killer || killer === victim || killer.team === victim.team;
    if (net.inMatch && !net.isHost) { // an online guest reports its own death and nothing else: every kill is announced by the host
      if (victim !== p) return;
      prog.bump('deaths'); this.hud.died(suicide ? null : killer); if (this.mode) this.mode.onKill(victim, suicide ? null : killer, info);
      net.sendDeath(suicide ? null : killer, info); return;
    }
    if (!suicide) killer.kills++;
    this.hud.feed(suicide ? null : killer, victim, info);
    if (this.mode) this.mode.onKill(victim, suicide ? null : killer, info);
    net.sendKill(victim, suicide ? null : killer, info);
    if (victim === p) { prog.bump('deaths'); this.hud.died(suicide ? null : killer); return; }
    if (killer !== p || suicide) return;
    this.rewardKill(victim, info);
  }
  // XP, score and streak for a kill by the local player (online guests are told about theirs by the host)
  rewardKill(victim, info = {}) {
    const p = this.player, prog = this.prog;
    const base = victim.type ? victim.type.score : XP.kill; let xp = XP.kill + (base - 100) * 0.6, label = 'ELIMINATION';
    if (info.head) { xp += XP.headshot; label = 'HEADSHOT'; p.headshots++; prog.bump('headshots'); }
    if (info.explosive) { xp += XP.explosive; label = 'EXPLOSIVE KILL'; prog.bump('explosiveKills'); }
    else if (info.dist > 45) { xp += XP.longshot; label = info.head ? 'LONGSHOT HEADSHOT' : 'LONGSHOT'; }
    prog.bump('kills'); if (CLASSES.includes(info.cls)) prog.bump('kills_' + info.cls);
    if (info.dist) prog.max('longestKill', Math.round(info.dist));
    p.score += base + (info.head ? 25 : 0); p.streak++; prog.max('bestStreak', p.streak);
    prog.addXp(xp, label); this.audio.kill();
    const s = STREAKS.find((x) => x.at === p.streak) || (p.streak > 10 && (p.streak - 10) % 5 === 0 ? STREAKS[2] : null);
    if (s) this.grantStreak(s);
    prog.checkAchievements();
  }

  grantStreak(s) {
    const p = this.player;
    this.hud.announce(s.name, `${p.streak} KILL STREAK — ${s.desc}`, '#ffb020', 3); this.audio.streak(); this.prog.addXp(XP.streak, 'KILL STREAK');
    if (s.id === 'uav') this.ai.uav = 28;
    else if (s.id === 'resupply') { this.weapons.refillAll(); p.addArmor(50); p.medkits = Math.min(5, p.medkits + 1); p.grenades = Math.min(4, p.grenades + 1); }
    else if (s.id === 'overdrive') this.overdrive = 15;
    else if (s.id === 'airstrike') this.airstrike(p);
  }

  airstrike(owner) {
    // aim at the densest group of hostiles; fall back to the street ahead of the caller
    const foes = this.ai.soldiers.filter((s) => !s.free && s.alive && s.team !== owner.team); let tx, tz;
    if (foes.length) {
      let best = foes[0], bn = -1;
      for (const a of foes) { let n = 0; for (const b of foes) if (Math.hypot(a.pos.x - b.pos.x, a.pos.z - b.pos.z) < 12) n++; n -= Math.hypot(a.pos.x - owner.pos.x, a.pos.z - owner.pos.z) * 0.01; if (n > bn) { bn = n; best = a; } }
      tx = best.pos.x; tz = best.pos.z;
    } else { tx = owner.pos.x - Math.sin(owner.yaw) * 25; tz = owner.pos.z - Math.cos(owner.yaw) * 25; }
    const ang = Math.random() * Math.PI, dx = Math.cos(ang), dz = Math.sin(ang);
    this.audio.jet();
    for (let i = -2; i <= 2; i++) this.after(1.7 + (i + 2) * 0.16, () => this.explode(_p.set(tx + dx * i * 5.5, 0.3, tz + dz * i * 5.5), 10, 420, owner, 'Airstrike', { scale: 1.25, safe: true }));
  }
}
