// The two game modes: Team Deathmatch and Endless Survival.
// Online, the host runs these as they are (other players take bot places, see net/session.js) and every guest runs
// NetClientMode, which looks after the guest's own player and shows the score the host sends.
import { BOT_NAMES, XP, TEAM_NAMES } from '../config.js';

const rand = (a, b) => a + Math.random() * (b - a);
// bot line-up per team slot: [enemy type, role]
const LINEUP = [['grunt', 'assault'], ['gunner', 'flanker'], ['grunt', 'support'], ['grunt', 'flanker'], ['marksman', 'marksman'], ['rusher', 'rusher'], ['gunner', 'assault'], ['grunt', 'assault']];

// Bots with nothing to shoot head towards a (blurred, cached) enemy position so fights keep happening.
function seekFoe(game, s, hold = 9) {
  const t = game.ai.time;
  if (s.obj && t < s.objT && Math.hypot(s.obj.x - s.pos.x, s.obj.z - s.pos.z) > 4) return s.obj;
  let foe = null, n = 0;
  for (const c of game.combatants) if (c.alive && c.team !== s.team && Math.random() < 1 / ++n) foe = c;
  if (!foe) return null;
  s.obj = game.map.nav.randomNear(foe.pos.x, foe.pos.z, 3, 12) || { x: foe.pos.x, z: foe.pos.z }; s.objT = t + hold;
  return s.obj;
}

export class TeamDeathmatch {
  constructor(game) {
    this.game = game; this.name = 'tdm'; const s = game.net.inMatch ? game.net.cfg : game.prog.settings;
    this.limit = s.tdmKills; this.timeLeft = s.tdmTime * 60; this.size = s.tdmSize;
    this.score = { ally: 0, enemy: 0 }; this.roster = []; this.over = false; this.respawnT = 0; this.warned = false; this.lead = 0;
  }

  start() {
    const g = this.game, sp = g.map.spawns;
    g.player.spawn(sp.playerTdm.x, sp.playerTdm.z, sp.playerTdm.yaw, true);
    this.syncBots();
    if (g.net.inMatch) for (const pl of g.net.remotePlayers()) this.addHuman(pl);
    g.hud.announce('TEAM DEATHMATCH', `First to ${this.limit} kills wins`, '#3aa8ff', 3.5);
  }

  // Bots fill each team up to its size. A human player takes a bot's place, and gives it back on leaving.
  syncBots() {
    const g = this.game, sp = g.map.spawns;
    for (const team of ['ally', 'enemy']) {
      const humans = g.net.inMatch ? g.net.humansOn(team) : team === 'ally' ? 1 : 0, want = Math.max(0, this.size - humans);
      const bots = this.roster.filter((e) => e.team === team && !e.human);
      for (let i = bots.length; i < want; i++) {
        const [type, role] = LINEUP[i % LINEUP.length];
        const e = { team, type, role, name: BOT_NAMES[team][i % BOT_NAMES[team].length], kills: 0, deaths: 0, score: 0, soldier: null, respawnT: 0 };
        this.roster.push(e); const p = sp[team][(i + 1) % sp[team].length]; this.spawnBot(e, p.x, p.z);
      }
      for (let i = bots.length - 1; i >= want; i--) { const e = bots[i]; if (e.soldier) e.soldier.despawn(); this.roster.splice(this.roster.indexOf(e), 1); }
    }
  }
  // online: another player's line on the scoreboard (pl is their entry in net/session.js; their own machine respawns them)
  addHuman(pl) {
    if (pl.slot) return;
    const e = { team: this.game.net.local(pl.team), name: pl.name, kills: 0, deaths: 0, score: 0, soldier: null, human: true, pl };
    pl.slot = e; this.roster.push(e); if (pl.puppet) pl.puppet.slot = e;
  }
  removeHuman(pl) { const i = this.roster.indexOf(pl.slot); if (i >= 0) this.roster.splice(i, 1); pl.slot = null; }
  netState() { return [this.score.ally, this.score.enemy, Math.ceil(this.timeLeft)]; }

  spawnBot(e, x, z) {
    e.soldier = this.game.ai.spawn({ team: e.team, type: e.type, role: e.role, name: e.name, x, z, yaw: e.team === 'ally' ? 0 : Math.PI, slot: e });
  }

  // Spawn point furthest from the other team.
  pickSpawn(team) {
    const g = this.game, pts = g.map.spawns[team]; let best = pts[0], bestD = -1;
    for (const p of pts) {
      let d = 1e9;
      for (const c of g.combatants) { if (!c.alive) continue; const dd = Math.hypot(c.pos.x - p.x, c.pos.z - p.z); if (c.team !== team) d = Math.min(d, dd); else if (dd < 1.5) d = 0; }
      d += Math.random() * 12; if (d > bestD) { bestD = d; best = p; }
    }
    return best;
  }

  objective(s) { return seekFoe(this.game, s); }

  onKill(victim, killer) {
    if (this.over) return;
    const team = victim.team === 'ally' ? 'enemy' : 'ally'; this.score[team]++;
    const vs = victim.slot;
    if (vs) { vs.deaths++; if (!vs.human) { vs.soldier = null; vs.respawnT = rand(3.5, 5.5); } }
    if (victim.isPlayer) this.respawnT = 4;
    if (killer && killer.slot) { killer.slot.kills++; killer.slot.score += killer.slot.human && victim.type ? victim.type.score : 100; }
    const g = this.game, a = this.score.ally, b = this.score.enemy, lead = Math.sign(a - b);
    if (lead !== this.lead && lead !== 0 && a + b > 3) g.hud.announce(lead > 0 ? 'WE HAVE THE LEAD' : 'LEAD LOST', `${TEAM_NAMES.ally} ${a} — ${b} ${TEAM_NAMES.enemy}`, lead > 0 ? '#3aa8ff' : '#ff4a3a', 2.2);
    if (lead !== 0) this.lead = lead;
    if (this.score[team] >= this.limit) this.end();
  }

  end() {
    if (this.over) return; this.over = true;
    const g = this.game, p = g.player, a = this.score.ally, b = this.score.enemy, win = a > b, draw = a === b;
    g.prog.addXp(win ? XP.win : XP.matchDone, win ? 'VICTORY' : 'MATCH COMPLETE');
    g.finishSoon({ mode: 'tdm', win, draw, score: p.score, allyScore: a, enemyScore: b, limit: this.limit, board: this.scoreboard() },
      win ? 'VICTORY' : draw ? 'DRAW' : 'DEFEAT', win ? '#3aa8ff' : '#ff4a3a');
  }

  update(dt) {
    if (this.over) return;
    const g = this.game, p = g.player;
    this.timeLeft -= dt;
    if (!this.warned && this.timeLeft < 60) { this.warned = true; g.say('ONE MINUTE REMAINING', '', '#ffb020', 2.5, 'warn'); }
    if (this.timeLeft <= 0) { this.timeLeft = 0; this.end(); return; }
    for (const e of this.roster) {
      if (e.soldier || e.human) continue;
      e.respawnT -= dt; if (e.respawnT <= 0) { const s = this.pickSpawn(e.team); this.spawnBot(e, s.x + rand(-1, 1), s.z + rand(-1, 1)); }
    }
    if (!p.alive) {
      this.respawnT -= dt;
      if (this.respawnT <= 0) { const s = this.pickSpawn('ally'); p.spawn(s.x, s.z, 0, false); g.weapons.topUp(); g.hud.respawned(); }
    }
  }

  scoreboard() {
    const p = this.game.player, rows = { ally: [], enemy: [] };
    rows.ally.push({ name: this.game.prog.p.name, kills: p.kills, deaths: p.deaths, score: p.score, you: true, alive: p.alive, id: 0 });
    for (const e of this.roster) rows[e.team].push({ name: e.name, kills: e.kills, deaths: e.deaths, score: e.score, alive: e.human ? !!e.pl.alive : !!e.soldier, id: e.human ? e.pl.id : -1 });
    rows.ally.sort((x, y) => y.score - x.score); rows.enemy.sort((x, y) => y.score - x.score);
    return rows;
  }
}

export class Survival {
  constructor(game) {
    this.game = game; this.name = 'survival';
    this.wave = 0; this.state = 'intermission'; this.timer = 7; this.toSpawn = []; this.spawnT = 0; this.elapsed = 0; this.kills = 0; this.over = false;
    this.maxAlive = 6; this.quietT = 0;
  }

  start() {
    const g = this.game, sp = g.map.spawns.playerSurvival;
    g.player.spawn(sp.x, sp.z, sp.yaw, true);
    g.hud.announce('ENDLESS SURVIVAL', 'Hold the square — loot chests to stay alive', '#ffb020', 4.5);
  }

  // online co-op: everyone still standing (the bots pick on them, and the run ends when nobody is left), and how many are in the room
  humans() {
    const g = this.game, list = []; if (g.player.alive) list.push(g.player);
    if (g.net.inMatch) for (const pl of g.net.remotePlayers()) { const s = pl.puppet; if (s && !s.free && s.alive && s.pid === pl.id) list.push(s); }
    return list;
  }
  crew() { return this.game.net.inMatch ? Math.max(1, this.game.net.players.size) : 1; }
  netState() { return [this.wave, this.state === 'fight' ? 1 : 0, Math.round(this.timer * 10) / 10, Math.round(this.elapsed), this.kills, this.remaining()]; }

  compose(n) {
    const crew = this.crew(), total = Math.min(Math.round((6 + n * 2.2) * (1 + 0.5 * (crew - 1))), 36 + 8 * (crew - 1)), list = [];
    if (n % 5 === 0) for (let i = 0; i < Math.min(3, n / 5); i++) list.push('juggernaut');
    while (list.length < total) {
      const r = Math.random();
      list.push(n >= 5 && r < 0.1 ? 'heavy' : n >= 4 && r < 0.2 ? 'marksman' : n >= 3 && r < 0.38 ? 'rusher' : n >= 2 && r < 0.62 ? 'gunner' : 'grunt');
    }
    for (let i = list.length - 1; i > 0; i--) { const j = (Math.random() * (i + 1)) | 0; [list[i], list[j]] = [list[j], list[i]]; }
    return list;
  }

  beginWave() {
    const g = this.game; this.wave++; const n = this.wave;
    this.toSpawn = this.compose(n); this.maxAlive = Math.min(5 + n, 14) + 2 * (this.crew() - 1); this.state = 'fight'; this.spawnT = 0.5; this.quietT = 0;
    const boss = n % 5 === 0;
    g.say(`WAVE ${n}`, boss ? 'JUGGERNAUT INBOUND' : `${this.toSpawn.length} hostiles inbound`, boss ? '#ff4a3a' : '#ffb020', 3, boss ? 'warn' : 'start');
  }

  spawnOne() {
    const g = this.game, world = g.map.world, nav = g.map.nav, n = this.wave, crew = this.humans(), p = crew.length ? crew[(Math.random() * crew.length) | 0] : g.player;
    // nearest spawn points that are out of sight and not on top of the player
    const cands = g.map.spawns.survival.map((s) => ({ s, d: Math.hypot(s.x - p.pos.x, s.z - p.pos.z) })).filter((c) => c.d > 26).sort((a, b) => a.d - b.d);
    const hidden = cands.filter((c) => !world.clear(c.s.x, 1.5, c.s.z, p.pos.x, p.pos.y + 1.5, p.pos.z));
    const pool = (hidden.length >= 3 ? hidden : cands).slice(0, 6); if (!pool.length) return false;
    const s = pool[(Math.random() * pool.length) | 0].s, pt = nav.randomNear(s.x, s.z, 0, 2.5) || nav.nearest(s.x, s.z, 4); if (!pt) return false;
    const type = this.toSpawn.pop();
    const role = type === 'rusher' ? 'rusher' : type === 'heavy' || type === 'juggernaut' ? 'heavy' : type === 'marksman' ? 'marksman' : Math.random() < 0.34 ? 'flanker' : Math.random() < 0.3 ? 'support' : 'assault';
    g.ai.spawn({ team: 'enemy', type, role, x: pt.x, z: pt.z, yaw: Math.atan2(-(p.pos.x - pt.x), -(p.pos.z - pt.z)),
      hpMul: 1 + (n - 1) * 0.06, dmgMul: Math.min(2.2, 1 + (n - 1) * 0.04), accMul: Math.min(1.6, 1 + (n - 1) * 0.025) });
    return true;
  }

  objective(s) { return seekFoe(this.game, s, 5); }
  remaining() { return this.game.ai.count('enemy') + this.toSpawn.length; }

  onKill(victim) {
    if (this.over) return;
    if (victim.human) this.checkWipe(); // alone that is the end; in co-op a fallen player is back for the next wave
    else if (victim.team === 'enemy') { this.kills++; this.quietT = 0; }
  }
  checkWipe() {
    if (this.over || this.humans().length) return;
    this.over = true; const g = this.game;
    g.prog.addXp(XP.matchDone + this.wave * 20, 'RUN COMPLETE');
    g.finishSoon({ mode: 'survival', wave: this.wave, time: this.elapsed, kills: this.kills }, 'K.I.A.', '#ff4a3a');
  }

  update(dt) {
    if (this.over) return;
    const g = this.game; this.elapsed += dt;
    if (this.state === 'intermission') {
      this.timer -= dt; if (this.timer <= 0) this.beginWave();
      return;
    }
    const alive = g.ai.count('enemy');
    if (this.toSpawn.length && alive < this.maxAlive) { this.spawnT -= dt; if (this.spawnT <= 0) { this.spawnT = this.spawnOne() ? rand(0.5, 1.3) : 1; } }
    // stragglers are revealed on the radar so a wave never drags on
    this.quietT += dt; if (!this.toSpawn.length && alive > 0 && (alive <= 3 || this.quietT > 25)) g.ai.uav = Math.max(g.ai.uav, 0.5);
    if (!this.toSpawn.length && alive === 0) {
      const n = this.wave; this.state = 'intermission'; this.timer = 10;
      g.prog.bump('wavesCleared'); g.prog.max('bestWave', n); g.prog.addXp(XP.waveBase + XP.wavePer * n, `WAVE ${n} CLEARED`);
      const stock = 3 + Math.min(4, Math.floor(n / 2)), stocked = g.chests.restock(stock);
      if (n % 3 === 0) g.resetBarrels(true);
      g.hud.announce(`WAVE ${n} CLEARED`, stocked ? `${stocked} supply chests restocked — gear up` : 'Gear up — next wave incoming', '#58e06a', 3.5);
      g.audio.announce('win'); g.prog.checkAchievements(); g.prog.save();
      g.net.wave(n, stock); reviveSurvivor(g);
    }
  }

  scoreboard() { return null; }
}

// online co-op: a player who went down during the wave is put back at the start of the next one
function reviveSurvivor(g) {
  const p = g.player; if (p.alive || !g.net.inMatch) return;
  const sp = g.map.spawns.playerSurvival, at = g.map.nav.randomNear(sp.x, sp.z, 0.5, 3.5) || sp;
  p.spawn(at.x, at.z, sp.yaw, false); g.weapons.topUp(); g.hud.respawned();
}

/** What a guest runs during an online match: its own player's spawns, and the host's score, clock and waves for the HUD. */
export class NetClientMode {
  constructor(game, name) {
    this.game = game; this.name = name; const c = game.net.cfg;
    this.limit = c.tdmKills; this.timeLeft = c.tdmTime * 60; this.size = c.tdmSize; this.score = { ally: 0, enemy: 0 }; this.respawnT = 0; this.over = false; this.board = null;
    this.wave = 0; this.state = 'intermission'; this.timer = 7; this.elapsed = 0; this.kills = 0; this.left = 0;
  }
  get yaw() { return this.game.net.myTeam === 'A' ? 0 : Math.PI; } // each side starts facing the other
  start() {
    const g = this.game;
    if (this.name === 'tdm') { const s = this.pickSpawn(); g.player.spawn(s.x, s.z, this.yaw, true); g.hud.announce('TEAM DEATHMATCH', `First to ${this.limit} kills wins`, '#3aa8ff', 3.5); }
    else { const sp = g.map.spawns.playerSurvival, at = g.map.nav.randomNear(sp.x, sp.z, 0.8, 3.5) || sp; g.player.spawn(at.x, at.z, sp.yaw, true); g.hud.announce('ENDLESS SURVIVAL', 'Hold the square together — loot chests to stay alive', '#ffb020', 4.5); }
  }
  // Own-side spawn point furthest from the other team.
  pickSpawn() {
    const g = this.game, pts = g.net.spawnList(); let best = pts[0], bestD = -1;
    for (const p of pts) {
      let d = 1e9;
      for (const c of g.combatants) { if (!c.alive) continue; const dd = Math.hypot(c.pos.x - p.x, c.pos.z - p.z); if (c.team !== 'ally') d = Math.min(d, dd); else if (dd < 1.5) d = 0; }
      d += Math.random() * 12; if (d > bestD) { bestD = d; best = p; }
    }
    return best;
  }
  objective() { return null; }
  remaining() { return this.left; }
  scoreboard() { return this.name === 'tdm' ? this.board || { ally: [], enemy: [] } : null; }
  onKill(victim) { if (victim.isPlayer && this.name === 'tdm') this.respawnT = 4; }
  update(dt) {
    if (this.over) return;
    const g = this.game, p = g.player;
    if (this.name === 'tdm') {
      this.timeLeft = Math.max(0, this.timeLeft - dt);
      if (!p.alive) { this.respawnT -= dt; if (this.respawnT <= 0) { const s = this.pickSpawn(); p.spawn(s.x + rand(-1, 1), s.z + rand(-1, 1), this.yaw, false); g.weapons.topUp(); g.hud.respawned(); } }
    } else { this.elapsed += dt; if (this.state === 'intermission') this.timer = Math.max(0, this.timer - dt); }
  }
  // the host's numbers (net/session.js): m is its mode state, bd its scoreboard when it sent one
  apply(m, bd) {
    const net = this.game.net, n = (v) => (typeof v === 'number' && v === v ? v : 0);
    if (Array.isArray(m)) {
      if (this.name === 'tdm') { const mine = net.myTeam === 'A'; this.score.ally = n(mine ? m[0] : m[1]) | 0; this.score.enemy = n(mine ? m[1] : m[0]) | 0; if (Math.abs(this.timeLeft - n(m[2])) > 1.5) this.timeLeft = n(m[2]); }
      else { this.wave = n(m[0]) | 0; this.state = m[1] ? 'fight' : 'intermission'; if (Math.abs(this.timer - n(m[2])) > 0.6) this.timer = n(m[2]); if (Math.abs(this.elapsed - n(m[3])) > 1.5) this.elapsed = n(m[3]); this.kills = n(m[4]) | 0; this.left = n(m[5]) | 0; }
    }
    if (bd && this.name === 'tdm') {
      const side = (rows) => (Array.isArray(rows) ? rows.slice(0, 16).map((r) => ({ name: String(r[0] || '').slice(0, 14), kills: r[1] | 0, deaths: r[2] | 0, score: r[3] | 0, you: (r[4] | 0) === net.myId && r[4] !== -1, alive: !!r[5] })) : []);
      const mine = net.myTeam === 'A'; this.board = { ally: side(mine ? bd.A : bd.B), enemy: side(mine ? bd.B : bd.A) };
    }
  }
  // the host says a wave is over: the same rewards and restock as playing alone, on this machine's own chests
  waveCleared(n, stock) {
    const g = this.game; if (this.name !== 'survival' || this.over) return;
    this.state = 'intermission'; this.timer = 10;
    g.prog.bump('wavesCleared'); g.prog.max('bestWave', n); g.prog.addXp(XP.waveBase + XP.wavePer * n, `WAVE ${n} CLEARED`);
    const stocked = g.chests.restock(Math.max(0, Math.min(12, stock)));
    g.hud.announce(`WAVE ${n} CLEARED`, stocked ? `${stocked} supply chests restocked — gear up` : 'Gear up — next wave incoming', '#58e06a', 3.5);
    g.audio.announce('win'); g.prog.checkAchievements(); g.prog.save(); reviveSurvivor(g);
  }
}
