// AI soldiers (enemies and teammates) and the director that coordinates them.
// Layers: perceive (sense) -> decide (think) -> path (A* via the director's queue) -> steer -> animate.
import * as THREE from 'three';
import { ENEMY_TYPES, DIFFICULTY } from '../config.js';
import { chevronTexture } from '../gfx/textures.js';
import { RIG, getSkin, makeSoldierMaterial } from '../gfx/soldiermodel.js';

// ---- animation constants: tune by eye (metres and radians at scale 1; pairs are [walking, running]) ----
const GAIT = {
  stride: [1.6, 2.5],   // ground covered per full two-step cycle: longer = slower cadence
  stance: [0.6, 0.38],  // fraction of the cycle a foot stays planted
  reach: 0.8,           // foot travel relative to the ground covered: 1 = no foot sliding but over-stretched legs
  lift: [0.07, 0.15],   // foot lift during the swing
  bob: [0.02, 0.035],   // pelvis drop at each foot strike
  sway: 0.022,          // sideways hip shift over the planted foot
  lean: [0.05, 0.17],   // forward lean of the torso
  twist: 0.1,           // shoulders counter-rotating against the stride
};
const POSE = {
  lowReady: -0.38,      // rifle pitch while there is nothing to shoot at (negative = muzzle down)
  aimTorso: 0.35,       // share of the aim pitch taken by the spine; the arms take the rest
  blade: 0.14,          // torso turn that brings the support shoulder forward while aiming
  cheek: 0.1,           // head tilt onto the stock while aiming
  crouchDrop: 0.385,    // pelvis drop when crouched (with crouchLean this puts the head 0.42 lower: gameplay hit point)
  crouchLean: 0.22,     // extra forward lean when crouched
  kneel: [-0.3, 0.36],  // crouched foot placement: left foot forward, right knee down
  kneelToe: 1.1,        // toe-down pitch of the rear foot of the kneel
  hipBack: 0.25,        // hips shift back as the torso leans forward (keeps the head over the feet, where the hit sphere is)
  width: 0.02, stagger: 0.07,    // standing stance: extra foot spread, left foot ahead / right foot back
  breathe: 0.012, shift: 0.02, look: 0.22, // idle: breathing pitch, sideways weight shift, head scan
};
const DEATH = {
  fall: 0.62,           // seconds from the hit until the body is down
  knee: 0.55,           // how far the knees buckle on the way down
  bounce: 0.045,        // rebound after hitting the ground
  // lying poses. lift: body centre line above the ground; torso / arms: pitch; armZ: weapon pushed off the chest; legs: [swing, twist, spread, knee] left then right
  back: { lift: 0.17, torso: -0.1, twist: 0.12, arms: -1.38, armZ: -0.06, armRoll: 0.3, head: [0.3, 0.7], foot: -0.5, legs: [[0.5, 0, -0.1, -1.0], [-0.14, 0, 0.24, -0.08]] },
  front: { lift: 0.17, torso: 0.26, twist: -0.1, arms: 1.5, armZ: 0, armRoll: -0.15, head: [-0.3, 0.9], foot: -0.9, legs: [[-0.03, 0, -0.2, -0.1], [-0.02, 1.25, 0.4, -0.95]] },
};

const TAU = Math.PI * 2, HALF_PI = Math.PI / 2, L1 = RIG.thigh, L2 = RIG.shin, SOLE = 0.076, LEG_MAX = L1 + L2 - 0.004, LEG_MIN = 0.3;
const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x), smooth = (x) => { x = clamp01(x); return x * x * (3 - 2 * x); }, lerp = (a, b, t) => a + (b - a) * t;
// two-bone leg IK: puts the ankle at (tx, ty, tz) from the hip joint (ty negative = below) with the foot pitched by fp (positive = toes up)
function poseLeg(l, tx, ty, tz, fp) {
  const d = Math.min(LEG_MAX, Math.max(LEG_MIN, Math.hypot(tx, ty, tz))), ab = Math.atan2(tx, Math.hypot(ty, tz)); // spread first, then swing
  const hip = Math.atan2(-tz, -ty) + Math.acos(Math.min(1, (L1 * L1 + d * d - L2 * L2) / (2 * L1 * d)));
  const knee = Math.PI - Math.acos(Math.max(-1, Math.min(1, (L1 * L1 + L2 * L2 - d * d) / (2 * L1 * L2))));
  l.hip.rotation.set(hip, 0, ab); l.knee.rotation.x = -knee; l.ankle.rotation.set(fp - hip + knee, 0, -ab);
}

const LASER_GEO = new THREE.BoxGeometry(1, 1, 1);
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _d = new THREE.Vector3();
const rand = (a, b) => a + Math.random() * (b - a);
const angDiff = (a, b) => { let d = (b - a) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; return d; };
let markerTex = null;

export class Soldier {
  constructor(ai) {
    this.ai = ai; this.free = true; this.isPlayer = false; this.alive = false;
    this.pos = new THREE.Vector3(); this.vel = new THREE.Vector3(); this.lastKnown = new THREE.Vector3(); this.checkPos = new THREE.Vector3();
    const mat = ai.mat, mk = (parent, shadow = true) => { const m = new THREE.Mesh(undefined, mat); m.castShadow = shadow; m.receiveShadow = false; parent.add(m); return m; };
    const grp = (parent, y = 0, order = 'YXZ') => { const g = new THREE.Group(); g.position.y = y; g.rotation.order = order; parent.add(g); return g; };
    const root = this.root = new THREE.Group(); root.rotation.order = 'YXZ'; root.visible = false;
    // rig: pelvis (hip joint height) -> torso (lumbar) -> head (neck) / arms + weapon (shoulder line); pelvis -> hip -> knee -> ankle per leg
    this.pelvis = grp(root, RIG.hipY); this.mPelvis = mk(this.pelvis);
    this.torsoG = grp(this.pelvis, RIG.spineY); this.mTorso = mk(this.torsoG);
    this.headG = grp(this.torsoG, RIG.neckY); this.mHead = mk(this.headG);
    this.armsG = grp(this.torsoG, RIG.shoulderY); this.mArms = mk(this.armsG);
    // hip order XZY: swing, then spread, then twist about the thigh's own axis (used by the lying poses)
    this.legs = [-1, 1].map((sx) => { const hip = grp(this.pelvis, 0, 'XZY'); hip.position.x = sx * RIG.hipX; const th = mk(hip), knee = grp(hip, -RIG.thigh, 'XYZ'), sh = mk(knee), ankle = grp(knee, -RIG.shin, 'XYZ'), ft = mk(ankle, false); return { hip, knee, ankle, th, sh, ft }; });
    this.seed = Math.random() * 100; this.mvF = 0; this.mvR = 0; this.aimW = 0; this.skin = null;
    if (!markerTex) markerTex = { ally: chevronTexture('#3aa8ff'), enemy: chevronTexture('#ff3a2a') };
    this.marker = new THREE.Sprite(new THREE.SpriteMaterial({ map: markerTex.ally, depthTest: false, depthWrite: false, transparent: true, fog: false })); this.marker.scale.set(0.34, 0.34, 1); this.marker.position.y = 2.2; this.marker.renderOrder = 20; root.add(this.marker);
    this.bar = new THREE.Sprite(new THREE.SpriteMaterial({ color: 0xff3a2a, depthWrite: false, transparent: true, fog: false })); this.bar.position.y = 2.0; this.bar.visible = false; this.bar.renderOrder = 19; root.add(this.bar);
    this.laser = null;
    ai.game.gfx.scene.add(root);
  }

  spawn(o) {
    const g = this.ai.game, diff = g.diff;
    this.free = false; this.alive = true; this.team = o.team; this.kind = o.type || 'grunt'; this.type = ENEMY_TYPES[this.kind]; this.name = o.name || this.type.label;
    this.role = o.role || 'assault'; this.scale = this.type.scale; this.squad = o.squad || 0;
    const enemy = this.team === 'enemy', foe = enemy || g.net.versus; // online versus has players on both sides: no side gets the friendlier bots
    this.maxHp = this.type.hp * (o.hpMul || 1) * (foe ? diff.enemyHp : 1.1); this.hp = this.maxHp;
    this.dmgMul = o.dmgMul || 1; this.accMul = (o.accMul || 1) * (foe ? 1 : 1.1);
    this.pos.set(o.x, g.map.nav.floorAt(o.x, o.z), o.z); this.vel.set(0, 0, 0); this.yaw = o.yaw || 0; this.aimPitch = 0; this.crouch = 0; this.wantCrouch = false;
    this.state = 'hunt'; this.target = null; this.canSee = false; this.lastSeenT = -99; this.hasKnown = false; this.react = 0;
    this.senseT = Math.random() * 0.3; this.thinkT = Math.random() * 0.3; this.path = null; this.pathI = 0; this.dest = null; this.pending = null; this.queued = false;
    this.cover = null; this.coverPhase = 'hide'; this.peekT = 0; this.burstLeft = 0; this.nextShotT = 0; this.pauseT = rand(0.2, 0.8); this.hasToken = false;
    this.firstBurst = true; this.aimT = 0; this.flanked = false; this.flankSide = o.flankSide || (Math.random() < 0.5 ? -1 : 1); this.strafeT = 0; this.retreated = false;
    this.stuckT = 0; this.stuckN = 0; this.checkPos.copy(this.pos); this.hotspot = null; this.hotT = 0; this.phase = Math.random() * 6; this.deadT = 0; this.barT = 0; this.stepD = 0; this.kickA = 0;
    this.kills = 0; this.deaths = o.deaths || 0; this.score = 0; this.fallDir = 1; this.spawnT = 0; this.shotT = -99; this.obj = null; this.objT = 0; this.slot = o.slot || null;
    // online play: a puppet copies what its owner's machine sends instead of thinking (net/session.js); human = a player, not a bot
    this.puppet = !!o.puppet; this.human = !!o.human; this.pid = o.pid === undefined ? -1 : o.pid; this.nid = o.nid === undefined ? ++this.ai.nidSeq : o.nid;
    this.tx = this.pos.x; this.ty = this.pos.y; this.tz = this.pos.z; this.tyaw = this.yaw; this.tpitch = 0; this.nvx = 0; this.nvz = 0; this.netT = -9; this.netAim = false; this.netLaser = false;
    const skin = this.skin = getSkin(enemy ? this.kind : 'ally');
    this.mTorso.geometry = skin.torso; this.mPelvis.geometry = skin.pelvis; this.mHead.geometry = skin.head; this.mArms.geometry = skin.arms;
    for (let i = 0; i < 2; i++) { const l = this.legs[i]; l.th.geometry = skin.thigh[i]; l.sh.geometry = skin.shin[i]; l.ft.geometry = skin.foot[i]; l.hip.position.x = (i ? 1 : -1) * skin.hipX; }
    this.mvF = 0; this.mvR = 0; this.aimW = 0;
    this.root.scale.setScalar(this.scale); this.root.rotation.set(0, this.yaw, 0); this.root.position.copy(this.pos); this.root.visible = true;
    this.marker.material.map = enemy ? markerTex.enemy : markerTex.ally; this.marker.visible = !enemy; this.bar.visible = false;
    if (this.laser) this.laser.visible = false;
  }
  despawn() { this.releaseCover(); this.ai.releaseToken(this); this.free = true; this.alive = false; this.root.visible = false; if (this.laser) this.laser.visible = false; }

  aimPoint(out) { return out.set(this.pos.x, this.pos.y + (1.2 - 0.35 * this.crouch) * this.scale, this.pos.z); }
  headPoint(out) { return out.set(this.pos.x, this.pos.y + (1.62 - 0.42 * this.crouch) * this.scale, this.pos.z); }
  eyeY() { return this.pos.y + (1.56 - 0.45 * this.crouch) * this.scale; }
  muzzle(out) { const f = 0.95 * this.scale; return out.set(this.pos.x - Math.sin(this.yaw) * f, this.pos.y + (1.36 - 0.4 * this.crouch) * this.scale, this.pos.z - Math.cos(this.yaw) * f); }
  get speed2d() { return Math.hypot(this.vel.x, this.vel.z); }
  get crouchT() { return this.crouch; }
  releaseCover() { if (this.cover) { if (this.cover.user === this) this.cover.user = null; this.cover = null; } }

  damage(amount, attacker, info = {}) {
    if (!this.alive) return false;
    const ai = this.ai, routed = ai.game.net.routeDamage(this, amount, attacker, info);
    if (routed !== undefined) return routed; // online: this soldier's health is kept on another machine
    this.hp -= amount; this.barT = 2.6;
    if (attacker && attacker.alive && attacker.team !== this.team) {
      if (!this.target || !this.canSee) { this.target = attacker; this.lastKnown.copy(attacker.pos); this.hasKnown = true; this.lastSeenT = ai.time; this.thinkT = 0; this.react = Math.max(this.react, 0.2); }
      ai.share(this.team, attacker);
    }
    if (this.state === 'cover' && this.coverPhase === 'peek') { this.coverPhase = 'hide'; this.peekT = rand(0.9, 1.8); if (this.cover && !this.cover.low) this.setPath([{ x: this.cover.x, z: this.cover.z }]); }
    if (this.hp <= 0) {
      this.alive = false; this.deadT = 0; this.deaths++; this.releaseCover(); ai.releaseToken(this); this.path = null; this.vel.set(0, 0, 0);
      this.bar.visible = false; this.marker.visible = false; if (this.laser) this.laser.visible = false;
      this.fallDir = info.dir ? (Math.sin(this.yaw) * info.dir.x + Math.cos(this.yaw) * info.dir.z > 0 ? 1 : -1) : 1; // bullet travelling along our forward = shot from the front
      ai.game.onKill(this, attacker, info);
      return true;
    }
    return false;
  }

  // ---------------------------------------------------------------- online puppets
  /** The owner's latest word on where this soldier is and what it is doing. hp is a fraction (0..1). */
  setNet(x, y, z, yaw, pitch, crouch, aim, hp) {
    const t = this.ai.time, dt = t - this.netT;
    if (dt > 0.02 && dt < 0.5) { this.nvx = (x - this.tx) / dt; this.nvz = (z - this.tz) / dt; } else { this.nvx = 0; this.nvz = 0; }
    this.netT = t; this.tx = x; this.ty = y; this.tz = z; this.tyaw = yaw; this.tpitch = pitch; this.wantCrouch = crouch; this.netAim = aim; this.hp = hp * this.maxHp;
    if (Math.hypot(x - this.pos.x, z - this.pos.z) > 7) { this.pos.set(x, y, z); this.yaw = yaw; this.nvx = 0; this.nvz = 0; } // a respawn, not a walk
  }
  // Glide to where the owner says the soldier is, carrying on along its last heading between packets.
  netStep(dt) {
    const lead = Math.min(0.15, Math.max(0, this.ai.time - this.netT)), gx = this.tx + this.nvx * lead, gz = this.tz + this.nvz * lead;
    const k = Math.min(1, dt * 12), px = this.pos.x, pz = this.pos.z;
    this.pos.x += (gx - px) * k; this.pos.z += (gz - pz) * k; this.pos.y += (this.ty - this.pos.y) * Math.min(1, dt * 14);
    if (dt > 1e-4) this.vel.set((this.pos.x - px) / dt, 0, (this.pos.z - pz) / dt);
    this.yaw += angDiff(this.yaw, this.tyaw) * Math.min(1, dt * 14); this.aimPitch += (this.tpitch - this.aimPitch) * Math.min(1, dt * 12);
  }
  /** Dead, on the say-so of the machine that keeps this soldier's health. dir: the way the killing shot travelled. */
  netKill(dir) {
    if (!this.alive) return; this.alive = false; this.deadT = 0; this.vel.set(0, 0, 0); this.releaseCover(); this.ai.releaseToken(this);
    this.bar.visible = false; this.marker.visible = false; if (this.laser) this.laser.visible = false;
    this.fallDir = dir ? (Math.sin(this.yaw) * dir.x + Math.cos(this.yaw) * dir.z > 0 ? 1 : -1) : 1;
  }

  // ---------------------------------------------------------------- perceive
  sense() {
    const ai = this.ai, world = ai.game.map.world, now = ai.time;
    const ey = this.eyeY(), fx = -Math.sin(this.yaw), fz = -Math.cos(this.yaw), far = this.role === 'marksman' ? 110 : 85;
    let best = null, bestScore = 1e9;
    for (const c of ai.game.combatants) {
      if (!c.alive || c.team === this.team) continue;
      const dx = c.pos.x - this.pos.x, dz = c.pos.z - this.pos.z, d = Math.hypot(dx, dz);
      if (d > far) continue;
      const alert = this.target === c || now - this.lastSeenT < 6;
      if (d > 9 && !alert && (dx * fx + dz * fz) / d < -0.25) continue; // behind us and we are not on alert
      c.headPoint(_a); let vis = world.clear(this.pos.x, ey, this.pos.z, _a.x, _a.y, _a.z);
      if (!vis) { c.aimPoint(_a); vis = world.clear(this.pos.x, ey, this.pos.z, _a.x, _a.y, _a.z); }
      if (!vis) continue;
      const score = d * (c === this.target ? 0.7 : 1) * (c.human ? 0.9 : 1);
      if (score < bestScore) { bestScore = score; best = c; }
    }
    if (best) {
      if ((best !== this.target || !this.canSee) && now - this.lastSeenT > 2) {
        const diff = ai.game.diff;
        this.react = best.human ? diff.reaction * rand(0.8, 1.3) : rand(0.25, 0.5); this.firstBurst = !!best.human;
      }
      this.target = best; this.canSee = true; this.lastSeenT = now; this.lastKnown.copy(best.pos); this.hasKnown = true;
      ai.share(this.team, best);
    } else {
      this.canSee = false;
      if (this.target && (!this.target.alive || now - this.lastSeenT > 9)) { this.target = null; }
    }
  }

  // ---------------------------------------------------------------- decide
  moveTo(x, z, force = false) {
    if (!force && this.dest && Math.hypot(this.dest.x - x, this.dest.z - z) < 1.6 && (this.path || this.queued)) return;
    this.dest = { x, z }; this.pending = this.dest; this.ai.requestPath(this);
  }
  setPath(pts) { this.path = pts; this.pathI = 0; this.dest = pts[pts.length - 1]; this.pending = null; }
  arrived() { return !this.queued && (!this.path || this.pathI >= this.path.length); }

  think() {
    const ai = this.ai, g = ai.game, nav = g.map.nav, now = ai.time, T = this.target;
    if (!T) { // nothing to shoot: hunt towards the last known position or the mode objective
      this.releaseCover(); this.wantCrouch = false; this.state = 'hunt';
      if (this.hasKnown && now - this.lastSeenT < 10) { this.moveTo(this.lastKnown.x, this.lastKnown.z); if (this.arrived() && Math.hypot(this.pos.x - this.lastKnown.x, this.pos.z - this.lastKnown.z) < 3) this.hasKnown = false; return; }
      const k = ai.knownEnemy(this.team, this.pos);
      if (k) { this.moveTo(k.x, k.z); return; }
      const o = g.mode ? g.mode.objective(this) : null;
      if (o) { this.moveTo(o.x, o.z); return; }
      this.hotT -= 0.3;
      if (!this.hotspot || this.hotT <= 0 || (this.arrived() && Math.hypot(this.pos.x - this.hotspot.x, this.pos.z - this.hotspot.z) < 4)) { const hs = g.map.hotspots; this.hotspot = hs[(Math.random() * hs.length) | 0]; this.hotT = rand(12, 22); }
      this.moveTo(this.hotspot.x, this.hotspot.z); return;
    }
    const d = Math.hypot(T.pos.x - this.pos.x, T.pos.z - this.pos.z), [rMin, rMax] = this.type.range, lk = this.lastKnown;
    const lost = !this.canSee && now - this.lastSeenT > 3.2;
    if (this.role === 'rusher') { this.state = 'rush'; this.releaseCover(); this.moveTo(this.canSee ? T.pos.x : lk.x, this.canSee ? T.pos.z : lk.z); return; }
    if (this.role === 'heavy') { this.state = 'advance'; if (d > rMax * 0.6 || !this.canSee) this.moveTo(lk.x, lk.z); else if (d < rMin + 3) { this.path = null; } return; }
    if (this.role === 'marksman') {
      if (this.state !== 'snipe' || lost) {
        const v = ai.findVantage(this, T, rMin, rMax);
        if (v) { this.moveTo(v.x, v.z, true); this.state = 'snipe'; this.lastSeenT = Math.max(this.lastSeenT, now - 1); return; }
      } else return;
    }
    // retreat once when badly hurt
    if (!this.retreated && this.hp < this.maxHp * 0.35 && this.role !== 'heavy') {
      this.retreated = true; this.releaseCover();
      const c = ai.findCover(this, lk.x, lk.z, Math.max(10, d), d + 30, 22);
      if (c) { this.cover = c; c.user = this; this.moveTo(c.x, c.z, true); this.state = 'toCover'; return; }
    }
    if (this.state === 'flank') { if (!this.arrived() && d > 9) return; this.state = 'hunt'; }
    if (this.cover) {
      const c = this.cover, tx = lk.x - c.x, tz = lk.z - c.z, tl = Math.hypot(tx, tz) || 1;
      const valid = tl > 5 && (tx * -c.nx + tz * -c.nz) / tl > 0.15 && tl < rMax + 16;
      if (valid && !lost) { if (this.state === 'toCover' && this.arrived()) { this.state = 'cover'; this.coverPhase = 'hide'; this.peekT = rand(0.3, 1.0); } return; }
      this.releaseCover();
    }
    if (lost) { this.state = 'push'; this.moveTo(lk.x, lk.z); if (this.arrived() && Math.hypot(this.pos.x - lk.x, this.pos.z - lk.z) < 3) { this.target = null; this.hasKnown = false; } return; }
    if (this.role === 'flanker' && !this.flanked && d > 12) { // swing wide around the target
      this.flanked = true; const ux = (T.pos.x - this.pos.x) / d, uz = (T.pos.z - this.pos.z) / d, r = rand(12, 17);
      const p = nav.nearest(T.pos.x + -uz * this.flankSide * r + ux * 3, T.pos.z + ux * this.flankSide * r + uz * 3, 6) || nav.nearest(T.pos.x + uz * this.flankSide * r, T.pos.z - ux * this.flankSide * r, 6);
      if (p) { this.moveTo(p.x, p.z, true); this.state = 'flank'; return; }
    }
    const far = this.role === 'support' ? 10 : 0;
    const c = ai.findCover(this, lk.x, lk.z, Math.max(6, rMin), rMax + far, 17);
    if (c) { this.cover = c; c.user = this; this.moveTo(c.x, c.z, true); this.state = 'toCover'; return; }
    // no cover nearby: close to effective range, then strafe
    if (d > rMax || !this.canSee) { this.state = 'advance'; this.moveTo(lk.x, lk.z); return; }
    this.state = 'strafe'; this.strafeT -= 0.3;
    if (this.strafeT <= 0 || this.arrived()) {
      this.strafeT = rand(1.2, 2.4); const ux = (T.pos.x - this.pos.x) / (d || 1), uz = (T.pos.z - this.pos.z) / (d || 1), side = Math.random() < 0.5 ? -1 : 1, r = rand(2, 4.5), back = d < rMin ? -2.5 : 0;
      const px = this.pos.x - uz * side * r + ux * back, pz = this.pos.z + ux * side * r + uz * back;
      if (nav.isWalkable(px, pz) && nav.lineWalkable(this.pos.x, this.pos.z, px, pz)) this.setPath([{ x: px, z: pz }]);
    }
  }

  // ---------------------------------------------------------------- steer
  steer(dt) {
    const ai = this.ai, nav = ai.game.map.nav;
    let sp = this.type.speed * (this.state === 'flank' || this.state === 'rush' || this.state === 'toCover' ? 1.15 : this.state === 'hunt' ? 0.9 : 1);
    if (this.burstLeft > 0) sp *= 0.55; if (this.crouch > 0.5) sp *= 0.5;
    let vx = 0, vz = 0;
    if (this.path && this.pathI < this.path.length) {
      const wp = this.path[this.pathI], dx = wp.x - this.pos.x, dz = wp.z - this.pos.z, d = Math.hypot(dx, dz);
      if (d < Math.max(0.35, sp * dt)) { this.pathI++; } else { vx = dx / d * sp; vz = dz / d * sp; }
    }
    // separation from squadmates (priority: applied on top, then validated against the nav grid)
    for (const o of ai.soldiers) {
      if (o === this || !o.alive) continue;
      const dx = this.pos.x - o.pos.x, dz = this.pos.z - o.pos.z, d2 = dx * dx + dz * dz;
      if (d2 < 1.0 && d2 > 1e-4) { const d = Math.sqrt(d2), f = (1 - d) * 3.2; vx += dx / d * f; vz += dz / d * f; }
    }
    const k = Math.min(1, dt * 9); this.vel.x += (vx - this.vel.x) * k; this.vel.z += (vz - this.vel.z) * k;
    const nx = this.pos.x + this.vel.x * dt, nz = this.pos.z + this.vel.z * dt;
    if (nav.isWalkable(nx, nz)) { this.pos.x = nx; this.pos.z = nz; }
    else if (nav.isWalkable(nx, this.pos.z)) { this.pos.x = nx; this.vel.z = 0; }
    else if (nav.isWalkable(this.pos.x, nz)) { this.pos.z = nz; this.vel.x = 0; }
    else { this.vel.x = 0; this.vel.z = 0; }
    this.pos.y += (nav.floorAt(this.pos.x, this.pos.z) - this.pos.y) * Math.min(1, dt * 12);
    // stuck guard: no progress along a path for a while -> repath, then give up and pick a new goal
    this.stuckT += dt;
    if (this.stuckT > 1.6) {
      const moved = Math.hypot(this.pos.x - this.checkPos.x, this.pos.z - this.checkPos.z); this.checkPos.copy(this.pos); this.stuckT = 0;
      if (moved < 0.45 && this.path && this.pathI < this.path.length) {
        if (++this.stuckN >= 2) { this.stuckN = 0; this.releaseCover(); this.path = null; this.dest = null; this.hotspot = null; this.state = 'hunt'; const p = nav.randomNear(this.pos.x, this.pos.z, 2, 6); if (p && nav.lineWalkable(this.pos.x, this.pos.z, p.x, p.z)) this.setPath([p]); }
        else if (this.dest) { const dd = this.dest; this.dest = null; this.moveTo(dd.x, dd.z, true); }
      } else this.stuckN = 0;
    }
  }

  // ---------------------------------------------------------------- fight
  combat(dt) {
    const ai = this.ai, g = ai.game, T = this.target, now = ai.time;
    this.react = Math.max(0, this.react - dt);
    let fireOK = false; this.wantCrouch = false;
    const d = T ? Math.hypot(T.pos.x - this.pos.x, T.pos.z - this.pos.z) : 0;
    if (this.state === 'cover' && this.cover) {
      this.peekT -= dt; const c = this.cover;
      if (this.coverPhase === 'hide') {
        this.wantCrouch = c.low;
        if (this.peekT <= 0 && T) { this.coverPhase = 'peek'; this.peekT = rand(1.5, 2.8); if (!c.low) this.setPath([{ x: c.px, z: c.pz }]); }
      } else {
        fireOK = true;
        if (this.peekT <= 0 && this.burstLeft <= 0) { this.coverPhase = 'hide'; this.peekT = rand(0.8, 1.9) * (this.retreated ? 1.8 : 1); if (!c.low) this.setPath([{ x: c.x, z: c.z }]); }
      }
    } else fireOK = this.state !== 'flank' || d < 16;
    if (this.role === 'rusher') fireOK = d < this.type.range[1] + 2;
    const maxRange = this.role === 'marksman' ? 110 : this.type.range[1] + 26;
    const shooting = T && T.alive && this.canSee && fireOK && this.react <= 0 && d <= maxRange;
    // face the target while engaging, otherwise face where we walk
    let wantYaw = this.yaw;
    if (T && this.canSee && (shooting || this.state === 'cover' || this.state === 'strafe' || d < 14)) wantYaw = Math.atan2(-(T.pos.x - this.pos.x), -(T.pos.z - this.pos.z));
    else if (this.speed2d > 0.4) wantYaw = Math.atan2(-this.vel.x, -this.vel.z);
    this.yaw += angDiff(this.yaw, wantYaw) * Math.min(1, dt * 9);
    let wantPitch = 0;
    if (T && this.canSee) { T.aimPoint(_a); wantPitch = Math.atan2(_a.y - (this.pos.y + 1.36 * this.scale), Math.max(1, d)); }
    this.aimPitch += (wantPitch - this.aimPitch) * Math.min(1, dt * 8);

    if (shooting) {
      if (this.burstLeft <= 0) {
        this.pauseT -= dt;
        if (this.pauseT <= 0 && ai.takeToken(this, T)) { const [b0, b1] = this.type.burst; this.burstLeft = Math.round(rand(b0, b1)); this.nextShotT = 0; if (this.type.aimTime) this.aimT = this.type.aimTime; }
      } else if (this.aimT > 0) { // marksman telegraph: a visible laser before the shot
        this.aimT -= dt; this._laser(true, T);
        if (this.aimT <= 0) { this._laser(false); this.shoot(T, d); this.burstLeft = 0; this.pauseT = rand(this.type.pause[0], this.type.pause[1]); ai.releaseToken(this); this.firstBurst = false; }
      } else {
        this.nextShotT -= dt; const iv = 60 / this.type.rpm; let guard = 0;
        while (this.nextShotT <= 0 && this.burstLeft > 0 && guard++ < 3) { this.shoot(T, d); this.burstLeft--; this.nextShotT += iv; }
        if (this.burstLeft <= 0) { this.pauseT = rand(this.type.pause[0], this.type.pause[1]); ai.releaseToken(this); this.firstBurst = false; }
      }
    } else {
      if (this.burstLeft > 0 || this.hasToken) { this.burstLeft = 0; ai.releaseToken(this); this.pauseT = Math.max(this.pauseT, 0.35); }
      if (this.aimT > 0) { this.aimT = 0; this._laser(false); }
    }
  }

  _laser(on, T) {
    if (!this.laser) { if (!on) return; this.laser = new THREE.Mesh(LASER_GEO, new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 0.2, 0.1), transparent: true, opacity: 0.75, blending: THREE.AdditiveBlending, depthWrite: false, fog: false })); this.laser.frustumCulled = false; this.ai.game.gfx.scene.add(this.laser); }
    this.laser.visible = on; if (!on) return;
    this.muzzle(_a); if (T) T.aimPoint(_b); else { // a puppet has no target to point at: along its barrel, to the first wall
      const cp = Math.cos(this.aimPitch), dx = -Math.sin(this.yaw) * cp, dy = Math.sin(this.aimPitch), dz = -Math.cos(this.yaw) * cp, t = this.ai.game.map.world.raycast(_a.x, _a.y, _a.z, dx, dy, dz, 110, null);
      _b.set(dx, dy, dz).multiplyScalar(t < 0 ? 110 : t).add(_a);
    }
    const len = _a.distanceTo(_b);
    this.laser.position.copy(_a).add(_b).multiplyScalar(0.5); this.laser.scale.set(0.014, 0.014, len); this.laser.lookAt(_b);
  }

  shoot(T, d) {
    const ai = this.ai, g = ai.game, world = g.map.world, diff = g.diff, enemy = this.team === 'enemy';
    let chance = (this.type.aimTime ? 0.7 : 0.5) * this.type.acc * this.accMul;
    chance *= d < 8 ? 1.25 : d < 20 ? 1 : d < 40 ? 0.7 : 0.45;
    if (T.human) { chance *= diff.enemyAcc; if (T.speed2d > 5.5) chance *= 0.7; if (T.crouchT > 0.5) chance *= 0.8; if (this.firstBurst) chance *= 0.25; }
    else chance *= 0.85;
    if (this.speed2d > 1) chance *= 0.65;
    let hit = Math.random() < Math.max(0.03, Math.min(0.92, chance));
    this.muzzle(_a); T.aimPoint(_b);
    if (!hit) { const off = rand(0.5, 1.7); const ang = Math.random() * 6.28; _b.x += Math.cos(ang) * off; _b.y += Math.sin(ang) * off * 0.7 + 0.2; _b.z += Math.sin(ang * 1.7) * off; }
    _d.copy(_b).sub(_a); const len = _d.length(); _d.divideScalar(len);
    const hitInfo = ai.hit; const t = world.raycast(_a.x, _a.y, _a.z, _d.x, _d.y, _d.z, hit ? len - 0.1 : 160, hitInfo);
    if (t >= 0) { // something solid is in the way
      hit = false; _c.copy(_a).addScaledVector(_d, t); const meta = hitInfo.id >= 0 ? world.meta[hitInfo.id] : null;
      g.fx.impact(_c, hitInfo.nx, hitInfo.ny, hitInfo.nz, meta && meta.mat === 'metal' ? 'metal' : 'concrete');
      if (meta && meta.barrel !== undefined && Math.random() < 0.3) g.explodeBarrel(meta.barrel, this);
    } else _c.copy(_a).addScaledVector(_d, hit ? len : 160);
    g.fx.tracer(_a, _c, 200); g.fx.flash(_a, 0.55 * this.scale);
    g.audio.gun(this.type.snd, _a, 0.9); g.net.botShot(this, _c);
    this.kickA = 0.14; this.shotT = ai.time;
    if (hit) {
      const dmg = this.type.dmg * this.dmgMul * (T.human ? diff.enemyDmg : 1.7);
      T.damage(dmg, this, { dir: _d, dist: d, cls: this.type.snd, weapon: this.type.label });
    } else if (T.isPlayer && Math.random() < 0.5) g.audio.whiz();
    ai.noise(this.pos, this, 45);
  }

  // ---------------------------------------------------------------- animate
  animate(dt) {
    const sp = this.speed2d, s = this.scale, cam = this.ai.game.gfx.camera, G = GAIT, Q = POSE;
    this.crouch += ((this.wantCrouch ? 1 : 0) - this.crouch) * Math.min(1, dt * 8);
    // local velocity (forward / right) picks the stride direction, so strafing and backing up step the right way
    const c = this.crouch, spl = sp / s, run = clamp01((spl - 2.2) / 2.4), sy = Math.sin(this.yaw), cy = Math.cos(this.yaw), kd = Math.min(1, dt * 9), inv = 1 / (Math.max(spl, 0.7) * s);
    this.mvF += ((-this.vel.x * sy - this.vel.z * cy) * inv - this.mvF) * kd; this.mvR += ((this.vel.x * cy - this.vel.z * sy) * inv - this.mvR) * kd;
    const mvF = this.mvF, mvR = this.mvR, mv = Math.min(1, Math.hypot(mvF, mvR)), idle = 1 - mv;
    const stride = lerp(G.stride[0] * 0.6, G.stride[0], clamp01(spl / 1.8)) + (G.stride[1] - G.stride[0]) * run, st = lerp(G.stance[0], G.stance[1], run);
    this.phase += spl * dt * TAU / stride; const ph = this.phase, t = this.ai.time + this.seed, breath = Math.sin(t * 1.9) * Q.breathe;
    const ready = this.puppet ? this.netAim : this.target && this.canSee; this.aimW += ((ready ? 1 : 0) - this.aimW) * Math.min(1, dt * 7); const aw = this.aimW;
    this.root.position.copy(this.pos); this.root.rotation.set(0, this.yaw, 0);
    // pelvis: drops at every foot strike, shifts over the planted foot, idles with a slow weight shift
    const swayX = (-Math.sin(ph) * G.sway * mv + Math.sin(t * 0.55) * Q.shift * idle) * (1 - 0.5 * c);
    const py = RIG.hipY - Q.crouchDrop * c - ((0.5 + 0.5 * Math.cos(ph * 2)) * lerp(G.bob[0], G.bob[1], run) + 0.01 * (1 - c)) * mv;
    const lean = lerp(G.lean[0], G.lean[1], run) * (mvF > 0 ? mvF : mvF * 0.3) + Q.crouchLean * c, pz = lean * Q.hipBack;
    this.pelvis.position.set(swayX, py, pz);
    // legs: feet follow a planted / swinging path on the ground and the knees are solved from it
    const amp = G.reach * st * stride * 0.5 * (1 - 0.35 * c), liftA = lerp(G.lift[0], G.lift[1], run) * mv * (1 - 0.4 * c), hold = idle * c;
    for (let i = 0; i < 2; i++) {
      const sx = i ? 1 : -1; let u = ph / TAU + i * 0.5, off, lift, fp; u -= Math.floor(u);
      if (u < st) { const q = u / st; off = 1 - 2 * q; lift = 0; fp = 0.3 * Math.max(0, 1 - q * 4) - 0.5 * Math.max(0, q * 3 - 2); } // heel strike, flat, heel off
      else { const q = (u - st) / (1 - st), e = q * q * (3 - 2 * q); off = 2 * e - 1; lift = Math.sin(q * Math.PI) * (1 + 0.7 * run * (1 - q)); fp = -0.5 + 0.8 * e; }
      fp = fp * mv - (i ? hold * Q.kneelToe : 0); // the rear foot of the kneel rests on its toes
      const up = lift * liftA + (fp < 0 ? -0.22 : 0.075) * Math.sin(fp); // a pitched foot raises its ankle so the toe / heel stays on the ground
      poseLeg(this.legs[i], sx * Q.width + amp * off * mvR - swayX, -(py - SOLE - up), Q.kneel[i] * hold + sx * Q.stagger * idle * (1 - c) - amp * off * mvF - pz, fp);
    }
    // upper body: lean into the run, counter-rotate the shoulders, follow the aim; the rifle stays on its own line whatever the spine does
    this.kickA = Math.max(0, this.kickA - dt * 1.6); const kick = this.kickA;
    const tX = -lean + this.aimPitch * Q.aimTorso * aw + breath * idle + kick * 0.2;
    const tY = Math.cos(ph) * G.twist * mv * (1 - 0.5 * aw) - Q.blade * aw, tZ = Math.sin(ph) * 0.03 * mv - mvR * 0.05;
    this.torsoG.rotation.set(tX, tY, tZ);
    const gun = lerp(Q.lowReady - 0.12 * run + Math.sin(ph * 2) * 0.05 * mv, this.aimPitch + Math.sin(ph * 2 + 0.6) * 0.012 * mv, aw);
    this.armsG.rotation.set(gun - tX + kick * 0.6, -tY * (0.4 + 0.6 * aw), -tZ);
    this.armsG.position.set(0, RIG.shoulderY + breath * 0.3 * idle - Math.abs(Math.sin(ph)) * 0.012 * mv, kick * 0.3);
    this.headG.rotation.set(this.aimPitch * 0.7 * aw - tX * 0.8 - 0.06 * aw, -tY * 0.9 + Math.sin(t * 0.43) * Q.look * idle * (1 - aw), -tZ - Q.cheek * aw);
    // overhead markers
    if (this.barT > 0 && this.team === 'enemy') { this.barT -= dt; this.bar.visible = true; const f = Math.max(0.04, this.hp / this.maxHp); this.bar.scale.set(0.75 * f, 0.07, 1); } else this.bar.visible = false;
    if (this.team === 'enemy') this.marker.visible = this.ai.uav > 0;
    if (sp > 1.5) { this.stepD += sp * dt; if (this.stepD > 2.3) { this.stepD = 0; const dx = cam.position.x - this.pos.x, dz = cam.position.z - this.pos.z; if (dx * dx + dz * dz < 18 * 18) this.ai.game.audio.footstep(true, this.pos); } }
  }
  // knees buckle, the body tips over about the feet (backwards when shot from the front) and settles into a lying pose
  animateDeath(dt) {
    // remember the pose the soldier died in (kneeling behind cover, mid-stride) and ease out of it, instead of snapping upright
    const d0 = this.d0 || (this.d0 = new Float32Array(7));
    if (this.deadT === 0) { d0[0] = this.pelvis.position.y; for (let i = 0; i < 2; i++) { const l = this.legs[i]; d0[1 + i * 3] = l.hip.rotation.x; d0[2 + i * 3] = l.knee.rotation.x; d0[3 + i * 3] = l.ankle.rotation.x; } }
    this.deadT += dt; const D = DEATH, t = this.deadT, back = this.fallDir > 0, P = back ? D.back : D.front, k = Math.min(1, t / D.fall);
    const keep = 1 - smooth(t / (D.fall * 0.45));
    const f = k * k - (t > D.fall ? Math.sin(Math.min(1, (t - D.fall) / 0.24) * Math.PI) * D.bounce : 0); // accelerating fall, then one small rebound
    const e = smooth(t / D.fall), e2 = smooth((t / D.fall - 0.4) / 0.6), a = D.knee * smooth(t / (D.fall * 0.5)), eA = smooth(t / (D.fall * 0.6)); // the arms get there first
    const lift = back ? Math.max(P.lift, (this.skin ? this.skin.back : 0) - 0.1) : P.lift; // lie on the pack, not inside it
    this.root.rotation.set(this.fallDir * HALF_PI * f, this.yaw, (this.seed % 1 - 0.5) * 0.5 * e);
    this.root.position.set(this.pos.x, this.pos.y + lift * this.scale * Math.max(0, f) - (t > 6 ? (t - 6) * 0.5 : 0), this.pos.z);
    this.pelvis.position.set(0, lerp(SOLE + (L1 + L2) * Math.cos(a), d0[0], keep), 0);
    for (let i = 0; i < 2; i++) {
      const l = this.legs[i], L = P.legs[i], hx = lerp(a, L[0], e2), kx = lerp(-2 * a, L[3], e2);
      l.hip.rotation.set(lerp(hx, d0[1 + i * 3], keep), L[1] * e2, L[2] * e2); l.knee.rotation.x = lerp(kx, d0[2 + i * 3], keep); l.ankle.rotation.set(lerp(lerp(-hx - kx, P.foot, e2 * e2), d0[3 + i * 3], keep), 0, 0);
    }
    this.torsoG.rotation.set(P.torso * e, P.twist * e, 0);
    this.armsG.rotation.set(lerp(this.aimPitch, P.arms, eA), 0, P.armRoll * e); this.armsG.position.set(0, RIG.shoulderY, P.armZ * e);
    this.headG.rotation.set(P.head[0] * e, P.head[1] * e, 0);
    if (this.deadT > 8) { this.root.visible = false; this.free = true; }
  }

  update(dt) {
    if (this.free) return;
    if (!this.alive) { this.animateDeath(dt); return; }
    this.spawnT += dt;
    if (this.puppet) { this.netStep(dt); this.animate(dt); if (this.netLaser || this.laser) this._laser(this.netLaser, null); return; }
    this.senseT -= dt; if (this.senseT <= 0) { this.senseT = rand(0.16, 0.26); this.sense(); }
    this.thinkT -= dt; if (this.thinkT <= 0) { this.thinkT = rand(0.26, 0.4); this.think(); }
    this.steer(dt); this.combat(dt); this.animate(dt);
  }
}

export class AIDirector {
  constructor(game) {
    this.game = game; this.soldiers = []; this.queue = []; this.tokens = new Set(); this.maxTokens = 2;
    this.known = { ally: new Map(), enemy: new Map() }; this.uav = 0; this.time = 0; this.hit = { t: 0, id: -1, nx: 0, ny: 0, nz: 0 }; this.nidSeq = 0;
    // one lit material for every soldier: surface type per vertex, a faint albedo-proportional fill and a rim keep them readable against the dark streets
    this.mat = makeSoldierMaterial();
  }
  spawn(o) { let s = this.soldiers.find((x) => x.free); if (!s) { s = new Soldier(this); this.soldiers.push(s); } s.spawn(o); return s; }
  clear() { for (const s of this.soldiers) s.despawn(); this.tokens.clear(); this.queue.length = 0; this.known.ally.clear(); this.known.enemy.clear(); this.uav = 0; }
  count(team) { let n = 0; for (const s of this.soldiers) if (!s.free && s.alive && s.team === team) n++; return n; }

  // Only a few bots may fire at the same human at once (bots never queue for each other).
  takeToken(s, T) {
    if (!T.human) return true;
    if (s.hasToken && s.tokenFor === T) return true;
    this.releaseToken(s);
    let n = 0; for (const o of this.tokens) if (o.tokenFor === T) n++;
    if (n >= this.maxTokens) return false;
    this.tokens.add(s); s.hasToken = true; s.tokenFor = T; return true;
  }
  releaseToken(s) { if (s.hasToken) { this.tokens.delete(s); s.hasToken = false; s.tokenFor = null; } }

  // squad blackboard: where each team last saw its enemies
  share(team, target) { this.known[team].set(target, { x: target.pos.x, z: target.pos.z, t: this.time }); }
  knownEnemy(team, pos) {
    let best = null, bd = 1e9;
    for (const [c, k] of this.known[team]) {
      if (!c.alive || this.time - k.t > 14) { this.known[team].delete(c); continue; }
      const d = Math.hypot(k.x - pos.x, k.z - pos.z); if (d < bd) { bd = d; best = k; }
    }
    return best;
  }
  // gunfire and sprinting alert nearby hostiles
  noise(pos, source, radius) {
    for (const s of this.soldiers) {
      if (s.free || !s.alive || s.team === source.team || s.canSee) continue;
      const d = Math.hypot(s.pos.x - pos.x, s.pos.z - pos.z); if (d > radius) continue;
      s.lastKnown.set(pos.x + (Math.random() - 0.5) * 4, pos.y, pos.z + (Math.random() - 0.5) * 4); s.hasKnown = true; s.lastSeenT = Math.max(s.lastSeenT, this.time - 5);
    }
  }
  requestPath(s) { if (!s.queued) { s.queued = true; this.queue.push(s); } }

  findCover(s, tx, tz, minD, maxD, maxSelf = 16) {
    const pts = this.game.map.cover, world = this.game.map.world, cands = [], pref = (minD + maxD) / 2;
    for (const c of pts) {
      if (c.user && c.user !== s) continue;
      const ds = Math.hypot(c.x - s.pos.x, c.z - s.pos.z); if (ds > maxSelf) continue;
      const dx = tx - c.x, dz = tz - c.z, dt_ = Math.hypot(dx, dz); if (dt_ < minD || dt_ > maxD) continue;
      if ((dx * -c.nx + dz * -c.nz) / dt_ < 0.35) continue; // cover must sit between the spot and the threat
      cands.push([ds + Math.abs(dt_ - pref) * 0.35 + Math.random() * 3, c]);
    }
    cands.sort((a, b) => a[0] - b[0]);
    for (let i = 0; i < Math.min(4, cands.length); i++) { const c = cands[i][1]; if (!world.clear(c.x, 0.9, c.z, tx, 1.2, tz)) return c; }
    return null;
  }
  findVantage(s, T, rMin, rMax) {
    const nav = this.game.map.nav, world = this.game.map.world;
    for (let i = 0; i < 14; i++) {
      const p = nav.randomNear(T.pos.x, T.pos.z, rMin, rMax, 4); if (!p) continue;
      if (world.clear(p.x, 1.5, p.z, T.pos.x, T.pos.y + 1.2, T.pos.z)) return p;
    }
    return null;
  }

  update(dt) {
    this.time += dt; this.uav = Math.max(0, this.uav - dt);
    const nav = this.game.map.nav;
    for (let n = 0; n < 3 && this.queue.length; n++) { // path budget per frame
      const s = this.queue.shift(); s.queued = false;
      if (s.free || !s.alive || !s.pending) continue;
      const p = nav.findPath(s.pos.x, s.pos.z, s.pending.x, s.pending.z); s.pending = null;
      if (p && p.length) { s.path = p; s.pathI = 0; } else { s.path = null; s.dest = null; }
    }
    for (const s of this.soldiers) s.update(dt);
  }
}
