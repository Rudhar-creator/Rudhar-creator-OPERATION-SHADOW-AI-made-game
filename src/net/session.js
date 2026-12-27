// Online rooms: the lobby, and everything that keeps the players' machines in step during a match.
//
// Who decides what
//   every machine   its own player: movement, weapons, health. It tells the others where it is 15 times a second.
//   the host        the bots, the score and the clock, the waves. It sends everyone a picture of that 15 times a second.
//   the shooter     whether a shot hit (what you see is what you hit). A guest reports its hits to the host, which
//                   applies them to a bot or passes them on to the player who was hit; that player's own machine
//                   takes the damage and says when it died. Kills are announced by the host only.
// Every other player, and for a guest every bot, is drawn through a "puppet": an ordinary Soldier that copies what its
// owner sends instead of thinking for itself (game/soldier.js). On the host the bots see and shoot puppets like anyone.
//
// Teams are 'A' / 'B' on the wire. Each machine maps its own team to 'ally' and the other to 'enemy', so the rest of
// the game (colours, radar, spawn sides) never needs to know which side the local player is on. The host is always A.
import * as THREE from 'three';
import { Link, ticker } from './link.js';
import { TEAM_NAMES, ENEMY_TYPES, DIFFICULTY, XP } from '../config.js';

const VERSION = 1;
const KINDS = Object.keys(ENEMY_TYPES), CLS = ['ar', 'smg', 'shotgun', 'sniper', 'pistol'];
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789', CODE_LEN = 5; // no 0/O or 1/I: codes get read out loud
export const MAX_PLAYERS = 8;
const RATE = 1 / 15;                      // state packets per second
const MATCH_TIMEOUT = 12, LOBBY_TIMEOUT = 45; // seconds of silence before a player (or the host) counts as gone
const NAMES = { A: 'SHADOW', B: 'CRIMSON' };
const GHOST = { name: 'UNKNOWN', team: 'enemy', alive: false, pos: null, kills: 0 };
const FAIL = {
  notfound: 'No room with that code. Check the code, and that the host still has the room open.',
  unreachable: 'Could not reach the matchmaking server. Check your internet connection and try again.',
  timeout: 'Could not connect to the host. Some networks block direct connections: try another Wi-Fi network or a mobile hotspot.',
  server: 'The matchmaking server refused the connection. Try again in a moment.',
  taken: 'Could not open a room. Try again.',
  full: 'That room is full.',
  version: 'That room is running a different version of the game. Reload the page on both devices.',
};
const _a = new THREE.Vector3(), _b = new THREE.Vector3();
const r2 = (v) => Math.round(v * 100) / 100, r3 = (v) => Math.round(v * 1000) / 1000;
const num = (v, lo, hi) => (typeof v === 'number' && v === v ? Math.max(lo, Math.min(hi, v)) : 0);
const pick = (v, list, d) => (list.includes(v) ? v : d);
const cleanName = (s) => String(s || '').replace(/[^\w \-]/g, '').slice(0, 14).toUpperCase() || 'OPERATOR';
const feedName = (s) => String(s || '').replace(/[^\w \-.]/g, '').slice(0, 16) || '?'; // bots keep their mixed-case names
export const cleanCode = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, CODE_LEN);
const makeCode = () => Array.from({ length: CODE_LEN }, () => ALPHABET[(Math.random() * ALPHABET.length) | 0]).join('');
const cleanCfg = (c) => { c = c || {}; return { mode: pick(c.mode, ['tdm', 'survival'], 'tdm'), teams: pick(c.teams, ['versus', 'coop'], 'versus'), tdmKills: pick(c.tdmKills, [15, 30, 50, 75], 30), tdmTime: pick(c.tdmTime, [5, 10, 15], 10), tdmSize: pick(c.tdmSize, [4, 6, 8], 6), difficulty: DIFFICULTY[c.difficulty] ? c.difficulty : 'recruit' }; };
// what a kill needs to know about the hit that caused it, small enough to send with every hit
const pack = (i) => { i = i || {}; const d = i.dir; return [i.head ? 1 : 0, i.explosive ? 1 : 0, Math.round(i.dist || 0), String(i.cls || ''), String(i.weapon || ''), d ? [r2(d.x), r2(d.y), r2(d.z)] : 0]; };
const unpack = (a) => { a = Array.isArray(a) ? a : []; const d = a[5]; return { head: !!a[0], explosive: !!a[1], dist: num(a[2], 0, 2000), cls: String(a[3] || '').slice(0, 12), weapon: String(a[4] || '').slice(0, 28), dir: Array.isArray(d) ? new THREE.Vector3(num(d[0], -1, 1), num(d[1], -1, 1), num(d[2], -1, 1)) : undefined }; };
const v3 = (a) => (Array.isArray(a) ? [num(a[0], -600, 600), num(a[1], -100, 300), num(a[2], -600, 600)] : [0, 0, 0]);

export class NetSession {
  constructor(game) {
    this.game = game; this.link = null; this.hostPeer = null; this.tick = 0;
    this.active = false;      // in a room (lobby or match)
    this.isHost = false; this.inMatch = false; this.code = ''; this.myId = 0;
    this.players = new Map(); // id -> { id, name, team, peer (host only), puppet, st, cls, shots, alive, slot, lastT, q }
    this.bots = new Map();    // guest: the host's bot id -> the puppet that shows it
    this.deadBots = new Set(); this.seen = new Set();
    this.cfg = cleanCfg(null); this.status = ''; this.error = ''; this.busy = false; this.waitingDeploy = false; this.lag = false;
    this.clock = 0; this.acc = 0; this.q = 0; this.lastQ = 0; this.snapT = 0; this.lastT = 0; this.boardT = 0; this.tries = 0;
    this.shots = []; this.botShots = []; this.firedT = -9;
  }

  // ------------------------------------------------------------ who is who
  get me() { return this.players.get(this.myId); }
  get myTeam() { const m = this.me; return m ? m.team : 'A'; }
  /** 'A' / 'B' -> this machine's 'ally' / 'enemy'. */
  local(team) { return team === this.myTeam ? 'ally' : 'enemy'; }
  abs(localTeam) { const mine = this.myTeam; return localTeam === 'ally' ? mine : mine === 'A' ? 'B' : 'A'; }
  humansOn(localTeam) { let n = 0; for (const pl of this.players.values()) if (this.local(pl.team) === localTeam) n++; return n; }
  remotePlayers() { const out = []; for (const pl of this.players.values()) if (pl.id !== this.myId) out.push(pl); return out; }
  /** Spawn points of the local player's own side. */
  spawnList() { const sp = this.game.map.spawns; return this.myTeam === 'A' ? sp.ally : sp.enemy; }
  inviteLink() { return location.origin + location.pathname + '?room=' + this.code; }
  _myName() { return cleanName(this.game.prog.p.name); }
  _player(id, name, team, peer) { return { id, name, team, peer, puppet: null, st: null, cls: 0, shots: [], alive: false, slot: null, lastT: performance.now() / 1000, q: 0, down: false, diedT: -9, rt: 0, rs: 0, rh: 0, rf: 0 }; }
  /** Versus: human players on both sides (so the bots must treat both sides alike). */
  get versus() { return this.inMatch && this.cfg.mode === 'tdm' && this.cfg.teams === 'versus'; }

  // ------------------------------------------------------------ lobby
  host() {
    if (this.busy || this.active) return;
    this._shutdown(); this.error = ''; this.isHost = true; this.busy = true; this.status = 'Opening a room…'; this.tries = 0; this._openRoom(); this._refresh();
  }
  _openRoom() { this.code = makeCode(); this.link = new Link(this._handlers()); this.link.host(this.code); }
  join(code) {
    if (this.busy || this.active) return;
    code = cleanCode(code);
    if (code.length !== CODE_LEN) { this.error = `Enter the ${CODE_LEN}-character room code.`; this._refresh(); return; }
    this._shutdown(); this.error = ''; this.isHost = false; this.busy = true; this.code = code; this.status = `Joining room ${code}…`;
    this.link = new Link(this._handlers()); this.link.join(code); this._refresh();
  }
  /** Leaves (or, for the host, closes) the room. The caller decides which screen comes next. */
  leave() { this._shutdown(); this.error = ''; }
  setCfg(key, value) {
    if (!this.isHost || this.inMatch) return;
    this.cfg = cleanCfg({ ...this.cfg, [key]: value });
    this._teams(); this._all({ t: 'cfg', cfg: this.cfg }); this._roster();
  }
  switchTeam() {
    if (this.inMatch || this.cfg.mode !== 'tdm' || this.cfg.teams !== 'versus') return;
    if (this.isHost) return; // the host's side is fixed: its machine runs the bots from that side's point of view
    this._send({ t: 'team' });
  }
  startMatch() {
    if (!this.isHost || !this.active || this.inMatch) return;
    this._teams(); this.inMatch = true;
    this._all({ t: 'start', cfg: this.cfg, players: this._list() });
    this._begin();
  }
  // co-op (and survival) puts everyone on the host's side; versus keeps the sides chosen in the lobby
  _teams() { if (this.cfg.mode === 'survival' || this.cfg.teams === 'coop') for (const pl of this.players.values()) pl.team = 'A'; else { let n = 0; for (const pl of this.players.values()) if (pl.id !== 0 && pl.team === 'B') n++; if (!n && this.players.size > 1) { let i = 0; for (const pl of this.players.values()) pl.team = pl.id === 0 || i++ % 2 ? 'A' : 'B'; } } }
  _pickTeam() {
    if (this.cfg.mode === 'survival' || this.cfg.teams === 'coop') return 'A';
    let a = 0, b = 0; for (const pl of this.players.values()) pl.team === 'A' ? a++ : b++;
    return b < a ? 'B' : 'A';
  }
  _list() { return [...this.players.values()].map((pl) => [pl.id, pl.name, pl.team]); }
  _roster() { if (this.isHost) this._all({ t: 'roster', players: this._list() }); this._refresh(); }
  _setPlayers(list) {
    if (!Array.isArray(list)) return;
    const keep = new Set();
    for (const e of list.slice(0, MAX_PLAYERS)) {
      const id = e[0] | 0, name = cleanName(e[1]), team = e[2] === 'B' ? 'B' : 'A'; keep.add(id);
      const pl = this.players.get(id); if (pl) { pl.name = name; pl.team = team; } else this.players.set(id, this._player(id, name, team, null));
    }
    for (const [id, pl] of this.players) if (!keep.has(id)) { this._unpuppet(pl); this.players.delete(id); }
  }
  _unpuppet(pl) { const s = pl.puppet; if (s && !s.free && s.pid === pl.id) s.despawn(); pl.puppet = null; }

  _handlers() {
    return {
      ready: () => { this.busy = false; this.active = true; this.myId = 0; this.status = ''; this.players.set(0, this._player(0, this._myName(), 'A', null)); this._timer(); this.game.menu.show('lobby'); },
      fail: (why) => {
        if (this.isHost && why === 'taken' && this.tries++ < 4) { this._openRoom(); return; } // someone else drew the same code: draw again
        this._shutdown(); this.error = FAIL[why] || FAIL.unreachable; this._ui('mp');
      },
      peer: (p) => { if (this.isHost) { setTimeout(() => { if (!p.data) p.close('silent'); }, 10000); return; } this.hostPeer = p; this.lastT = performance.now() / 1000; this._timer(); this._send({ t: 'hello', v: VERSION, name: this._myName() }); },
      left: (p) => { if (this.isHost) { if (p.data) this._drop(p.data); } else this._lost('The host closed the room, or the connection to it was lost.'); },
      message: (p, m) => { try { if (this.isHost) this._fromGuest(p, m); else this._fromHost(m); } catch (e) { console.error(e); } },
    };
  }
  // keeps the room alive while nobody is in a match (a page in the background still runs timers, not frames)
  _timer() {
    if (this.tick) this.tick();
    this.tick = ticker(3000, () => {
      if (!this.link) return;
      const now = performance.now() / 1000;
      if (this.isHost) { this._all({ t: 'ping' }); if (!this.inMatch) for (const pl of [...this.players.values()]) if (pl.peer && now - pl.lastT > LOBBY_TIMEOUT) pl.peer.close('timeout'); }
      else { this._send({ t: 'ping' }); if (!this.inMatch && this.active && now - this.lastT > LOBBY_TIMEOUT) this._lost('Lost the connection to the host.'); }
    });
  }
  _shutdown() {
    if (this.tick) this.tick(); this.tick = 0;
    if (this.link) this.link.close(); this.link = null; this.hostPeer = null;
    for (const pl of this.players.values()) this._unpuppet(pl);
    this.players.clear(); this.bots.clear(); this.deadBots.clear();
    this.active = false; this.inMatch = false; this.isHost = false; this.busy = false; this.waitingDeploy = false; this.lag = false; this.status = '';
    TEAM_NAMES.ally = NAMES.A; TEAM_NAMES.enemy = NAMES.B;
  }
  // the room is gone without the player asking for it
  _lost(message) {
    const g = this.game, playing = g.state === 'playing' || g.state === 'paused';
    this._shutdown(); this.error = message;
    if (playing) g.quitToMenu();
    if (g.state === 'menu' || g.state === 'results') g.menu.show('mp');
  }
  _ui(screen) { const g = this.game; if (g.state === 'menu' || g.state === 'results') g.menu.show(screen); }
  _refresh() { const g = this.game, m = g.menu; if ((g.state === 'menu' || g.state === 'results') && (m.screen === 'lobby' || m.screen === 'mp')) m.refresh(); }

  // ------------------------------------------------------------ sending
  _send(m, reliable = true) { if (this.hostPeer) this.hostPeer.send(JSON.stringify(m), reliable); }             // guest -> host
  _all(m, reliable = true, except = null) { if (this.link) this.link.broadcast(JSON.stringify(m), reliable, except); } // host -> guests
  _to(pl, m) { if (pl && pl.peer) pl.peer.send(JSON.stringify(m), true); }
  ref(o) { const g = this.game; if (!o) return null; if (o.netRef) return o.netRef; if (o === g.player) return { p: this.myId }; if (o.human && o.pid >= 0) return { p: o.pid }; return o.nid !== undefined ? { b: o.nid } : null; }
  resolve(r) {
    if (!r) return null; const g = this.game;
    if (r.p !== undefined) { if ((r.p | 0) === this.myId) return g.player; const pl = this.players.get(r.p | 0), s = pl && pl.puppet; return s && !s.free && s.pid === pl.id ? s : null; }
    if (r.b === undefined) return null;
    if (!this.isHost) return this.bots.get(r.b | 0) || null;
    for (const s of g.ai.soldiers) if (!s.free && !s.puppet && s.nid === (r.b | 0)) return s;
    return null;
  }

  // ------------------------------------------------------------ host: messages from a guest
  _fromGuest(p, m) {
    const pl = p.data;
    if (!pl) { if (m.t === 'hello') this._hello(p, m); return; }
    const now = pl.lastT = performance.now() / 1000;
    // nobody plays faster than this: more in one second is a broken or hostile client, and is dropped rather than obeyed
    if (now - pl.rt >= 1) { pl.rt = now; pl.rs = 0; pl.rh = 0; pl.rf = 0; }
    switch (m.t) {
      case 's': if (++pl.rs <= 40) this._guestState(pl, m); break;
      case 'hit': if (++pl.rh <= 240) this._guestHit(pl, m); break;
      case 'death': this._guestDeath(pl, m); break;
      case 'nade': case 'boom': case 'barrel': if (this.inMatch && ++pl.rf <= 16) { const c = this._cleanFx(m); if (c) { this._fx(c); this._all(c, true, p); } } break;
      case 'team': if (!this.inMatch && this.cfg.mode === 'tdm' && this.cfg.teams === 'versus') { pl.team = pl.team === 'A' ? 'B' : 'A'; this._teams(); this._roster(); } break;
      default: break;
    }
  }
  _hello(p, m) {
    const no = (why) => { p.send(JSON.stringify({ t: 'no', why }), true); setTimeout(() => p.close(why), 800); };
    if (m.v !== VERSION) { no('version'); return; }
    if (this.players.size >= MAX_PLAYERS) { no('full'); return; }
    let id = 1; while (this.players.has(id)) id++;
    const pl = this._player(id, cleanName(m.name), this._pickTeam(), p); p.data = pl; this.players.set(id, pl);
    const g = this.game, live = this.inMatch && !g.pendingResult; // (a match in its last seconds is not worth joining: they wait in the room)
    p.send(JSON.stringify({ t: 'welcome', id, code: this.code, cfg: this.cfg, players: this._list(), live }), true);
    if (live) g.barrels.forEach((b, i) => { if (!b.alive) p.send(JSON.stringify({ t: 'barrel', i }), true); }); // what already blew up before they came
    if (live && g.mode) { if (g.mode.addHuman) g.mode.addHuman(pl); if (g.mode.syncBots) g.mode.syncBots(); g.hud.hint(pl.name + ' JOINED'); }
    this._roster();
  }
  _drop(pl) {
    const g = this.game;
    if (this.players.get(pl.id) !== pl) return;
    this.players.delete(pl.id); this._unpuppet(pl);
    if (this.inMatch && g.mode) { if (g.mode.removeHuman) g.mode.removeHuman(pl); if (g.mode.syncBots) g.mode.syncBots(); if (g.mode.checkWipe) g.mode.checkWipe(); g.hud.hint(pl.name + ' LEFT'); }
    this._roster();
  }
  _guestState(pl, m) {
    const a = m.s; if (!this.inMatch || !Array.isArray(a) || a.length < 7) return;
    const q = m.q | 0; if (q <= pl.q && pl.q - q < 1000) return; pl.q = q; // the state channel may deliver out of order
    let flags = a[5] | 0;
    if (performance.now() / 1000 - pl.diedT < 1) flags &= ~1; // just died: a packet sent a moment before the death must not stand them up again (a real respawn takes seconds)
    if (flags & 1) pl.down = false;
    pl.st = [num(a[0], -600, 600), num(a[1], -100, 300), num(a[2], -600, 600), num(a[3], -1e4, 1e4), num(a[4], -2, 2), flags, num(a[6], 0, 100)];
    pl.cls = num(m.w, 0, CLS.length - 1) | 0;
    const shots = Array.isArray(m.sh) ? m.sh.slice(0, 16).map(v3) : null;
    if (shots && pl.shots.length < 48) pl.shots.push(...shots);
    this._applyPlayer(pl, pl.st, pl.cls, shots);
  }
  _guestHit(pl, m) {
    const g = this.game, att = pl.puppet, a = num(m.a, 0, 5000), v = m.v || {};
    if (!this.inMatch || !att || att.free || att.pid !== pl.id || !(a > 0)) return;
    const info = unpack(m.i);
    if (v.b !== undefined) { const s = this.resolve({ b: v.b }); if (s && s.alive && s.team !== att.team) s.damage(a, att, info); }
    else if (v.p === undefined) return;
    else if ((v.p | 0) === 0) { if (g.player.team !== att.team) g.player.damage(a, att, info); }
    else { const t = this.players.get(v.p | 0); if (t && t.team !== pl.team) this._to(t, { t: 'dmg', a, by: { p: pl.id }, i: pack(info) }); }
  }
  _guestDeath(pl, m) {
    if (!this.inMatch || pl.down) return; // one death per life
    pl.down = true; pl.diedT = performance.now() / 1000; if (pl.st) pl.st[5] &= ~1; // (the state relayed to the others says so at once)
    const g = this.game, info = unpack(m.i), killer = this.resolve(m.k);
    let v = pl.puppet;
    if (!v || v.free || v.pid !== pl.id) { // no soldier stands in for them here (they never showed up alive): count the death all the same
      if (!pl.st) return; v = { name: pl.name, team: this.local(pl.team), human: true, pid: pl.id, slot: pl.slot, alive: false, kills: 0 };
    } else v.netKill(info.dir);
    pl.alive = false;
    g.onKill(v, killer, info);
  }

  // ------------------------------------------------------------ guest: messages from the host
  _fromHost(m) {
    const g = this.game; this.lastT = performance.now() / 1000;
    switch (m.t) {
      case 'welcome':
        this.busy = false; this.active = true; this.status = ''; this.myId = m.id | 0; this.code = cleanCode(m.code); this.cfg = cleanCfg(m.cfg); this._setPlayers(m.players);
        if (m.live) { this.inMatch = true; this._begin(); } else this._ui('lobby');
        break;
      case 'no': { const why = FAIL[m.why] ? m.why : 'server'; this._shutdown(); this.error = FAIL[why]; this._ui('mp'); break; }
      case 'roster': this._setPlayers(m.players); this._refresh(); break;
      case 'cfg': if (!this.inMatch) { this.cfg = cleanCfg(m.cfg); this._refresh(); } break;
      case 'start': this.cfg = cleanCfg(m.cfg); this._setPlayers(m.players); this.inMatch = true; this._begin(); break;
      case 'n': if (this.inMatch) this._snapshot(m); break;
      case 'kill': if (this.inMatch) this._kill(m); break;
      case 'dmg': if (this.inMatch && (g.state === 'playing' || g.state === 'paused')) g.player.damage(num(m.a, 0, 5000), this._attacker(m.by), unpack(m.i)); break;
      case 'nade': case 'boom': case 'barrel': case 'barrels': if (this.inMatch) { const c = this._cleanFx(m); if (c) this._fx(c); } break;
      case 'say': if (this.inMatch && Array.isArray(m.a)) { g.hud.announce(String(m.a[0] || '').slice(0, 40), String(m.a[1] || '').slice(0, 80), /^#[0-9a-f]{6}$/i.test(m.a[2]) ? m.a[2] : '#ffb020', num(m.a[3], 1, 8)); if (m.a[4]) g.audio.announce(pick(m.a[4], ['start', 'warn', 'win', 'lose'], 'start')); } break;
      case 'wave': if (this.inMatch && g.mode && g.mode.waveCleared) g.mode.waveCleared(m.n | 0, m.stock | 0); break;
      case 'end': if (this.inMatch) this._end(m); break;
      default: break;
    }
  }

  // Whoever the host says hurt the local player. Normally their puppet; if this machine has none for them (out of
  // date by a moment), a stand-in that still carries their name for the death screen and their id for the kill credit.
  _attacker(r) {
    const s = this.resolve(r); if (s) return s;
    if (!r || typeof r !== 'object') return GHOST;
    if (r.p !== undefined) { const pl = this.players.get(r.p | 0); if (pl) return { name: pl.name, team: this.local(pl.team), alive: false, pos: null, kills: 0, netRef: { p: pl.id } }; }
    return r.b !== undefined ? { ...GHOST, netRef: { b: r.b | 0 } } : GHOST;
  }

  // ------------------------------------------------------------ match
  _begin() {
    const g = this.game, now = performance.now() / 1000;
    this.bots.clear(); this.deadBots.clear(); this.shots = []; this.botShots = []; this.acc = 0; this.q = 0; this.lastQ = 0; this.boardT = 0; this.snapT = now; this.lag = false; this.firedT = -9;
    for (const pl of this.players.values()) { pl.puppet = null; pl.st = null; pl.shots = []; pl.alive = false; pl.slot = null; pl.lastT = now; pl.q = 0; pl.down = false; pl.diedT = -9; }
    const flip = this.myTeam === 'B'; TEAM_NAMES.ally = flip ? NAMES.B : NAMES.A; TEAM_NAMES.enemy = flip ? NAMES.A : NAMES.B;
    // A guest did not press anything to start (the host did). They may be looking away, holding a phone upright, or on
    // a mouse whose pointer the browser will only lock on a click. So a guest is held back until they deploy: not yet
    // in the fight for the others (see _myState), not hurt, and for a touch player behind a DEPLOY button straight away
    // (a mouse player goes in at once if the pointer locks, see Game.update, and gets the button if it does not).
    this.waitingDeploy = !this.isHost;
    g.start(this.cfg.mode);
    if (this.waitingDeploy) { g.player.invuln = 1e9; if (g.input.touch) g.pause(); }
  }
  /** The match is over (results are on screen); the room stays open for the next one. */
  matchOver() { if (!this.active) return; this.inMatch = false; this.waitingDeploy = false; this.bots.clear(); for (const pl of this.players.values()) { pl.puppet = null; pl.slot = null; pl.st = null; } }

  /** Once per frame, in every game state. */
  update(dt) {
    if (!this.active) return;
    const g = this.game, now = this.clock = performance.now() / 1000;
    if (!this.inMatch || (g.state !== 'playing' && g.state !== 'paused')) return;
    this.acc += dt;
    if (this.acc >= RATE) { this.acc = Math.min(this.acc - RATE, RATE); if (this.isHost) this._sendSnapshot(); else this._sendState(); }
    if (this.isHost) { for (const pl of [...this.players.values()]) if (pl.peer && now - pl.lastT > MATCH_TIMEOUT) pl.peer.close('timeout'); }
    else if (g.pendingResult) this.snapT = now; // the match is over and the host has stopped sending: that silence is expected
    else { const quiet = now - this.snapT; this.lag = quiet > 3; if (quiet > MATCH_TIMEOUT) this._lost('Lost the connection to the host.'); }
  }
  // where the local player is and what they are doing: [x, y, z, yaw, pitch, flags, health %]. flags: 1 alive, 2 crouching, 4 weapon up
  _myState() {
    const g = this.game, p = g.player, w = g.weapons;
    return [r2(p.pos.x), r2(p.pos.y), r2(p.pos.z), r3(p.yaw), r3(p.pitch + p.recoilP), (p.alive && !this.waitingDeploy ? 1 : 0) | (p.crouching ? 2 : 0) | (w.ads > 0.3 || g.time - this.firedT < 1.2 ? 4 : 0), Math.round(100 * Math.max(0, p.hp) / p.maxHp)];
  }
  _sendState() {
    const m = { t: 's', q: ++this.q, s: this._myState(), w: Math.max(0, CLS.indexOf(this.game.weapons.cur.cls)) };
    if (this.shots.length) { m.sh = this.shots; this.shots = []; }
    this._send(m, false);
  }
  _sendSnapshot() {
    const g = this.game, b = [], p = [];
    for (const s of g.ai.soldiers) {
      if (s.free || !s.alive || s.puppet) continue;
      b.push([s.nid, Math.max(0, KINDS.indexOf(s.kind)), s.team === 'ally' ? 0 : 1, r2(s.pos.x), r2(s.pos.y), r2(s.pos.z), r3(s.yaw), r3(s.aimPitch),
        (s.wantCrouch ? 1 : 0) | (s.target && s.canSee ? 2 : 0) | (s.aimT > 0 ? 4 : 0), Math.round(100 * Math.max(0, s.hp) / s.maxHp)]);
    }
    for (const pl of this.players.values()) {
      const mine = pl.id === 0, st = mine ? this._myState() : pl.st; if (!st) continue;
      const e = [pl.id, ...st, mine ? Math.max(0, CLS.indexOf(g.weapons.cur.cls)) : pl.cls], shots = mine ? this.shots : pl.shots;
      if (shots.length) { e.push(shots); if (mine) this.shots = []; else pl.shots = []; }
      p.push(e);
    }
    const m = { t: 'n', q: ++this.q, m: g.mode && g.mode.netState ? g.mode.netState() : null, b, p };
    if (this.botShots.length) { m.bs = this.botShots; this.botShots = []; }
    this.boardT -= RATE;
    if (this.boardT <= 0) { // the scoreboard changes slowly: once a second is plenty
      this.boardT = 1; const rows = g.mode && g.mode.scoreboard ? g.mode.scoreboard() : null;
      if (rows) { const row = (r) => [r.name, r.kills | 0, r.deaths | 0, r.score | 0, r.id === undefined ? -1 : r.id, r.alive ? 1 : 0]; m.bd = { A: rows.ally.map(row), B: rows.enemy.map(row) }; }
    }
    this._all(m, false);
  }

  // guest: the host's picture of the match
  _snapshot(m) {
    const g = this.game; this.snapT = performance.now() / 1000;
    const q = m.q | 0; if (q <= this.lastQ && this.lastQ - q < 1000) return; this.lastQ = q;
    if (g.state !== 'playing' && g.state !== 'paused') return;
    const seen = this.seen; seen.clear();
    if (Array.isArray(m.b)) for (const b of m.b.slice(0, 64)) {
      if (!Array.isArray(b)) continue;
      const nid = b[0] | 0; if (this.deadBots.has(nid)) continue; // an older picture of someone we already saw die
      const x = num(b[3], -600, 600), y = num(b[4], -100, 300), z = num(b[5], -600, 600), yaw = num(b[6], -1e4, 1e4);
      let s = this.bots.get(nid);
      if (!s || s.free || !s.alive || s.nid !== nid) { s = g.ai.spawn({ puppet: true, nid, team: this.local(b[2] ? 'B' : 'A'), type: KINDS[b[1] | 0] || 'grunt', x, z, yaw }); s.pos.y = y; this.bots.set(nid, s); }
      s.setNet(x, y, z, yaw, num(b[7], -2, 2), !!(b[8] & 1), !!(b[8] & 2), num(b[9], 0, 100) / 100); s.netLaser = !!(b[8] & 4);
      seen.add(nid);
    }
    for (const [nid, s] of this.bots) if (!seen.has(nid)) { if (!s.free && s.alive && s.nid === nid) s.netKill(null); this.bots.delete(nid); }
    if (Array.isArray(m.p)) for (const e of m.p.slice(0, MAX_PLAYERS)) {
      if (!Array.isArray(e) || e.length < 9) continue;
      const id = e[0] | 0, pl = this.players.get(id); if (!pl || id === this.myId) continue;
      const st = [num(e[1], -600, 600), num(e[2], -100, 300), num(e[3], -600, 600), num(e[4], -1e4, 1e4), num(e[5], -2, 2), e[6] | 0, num(e[7], 0, 100)];
      this._applyPlayer(pl, st, num(e[8], 0, CLS.length - 1) | 0, Array.isArray(e[9]) ? e[9].slice(0, 32).map(v3) : null);
    }
    if (Array.isArray(m.bs)) for (const e of m.bs.slice(0, 64)) { const s = Array.isArray(e) ? this.bots.get(e[0] | 0) : null; if (s && s.alive && !s.free) this._shotFx(s, v3(e.slice(1)), s.type.snd); }
    if (g.mode && g.mode.apply) g.mode.apply(m.m, m.bd);
  }
  // Another player, as their own machine describes them: move their puppet, and show and sound their shots.
  _applyPlayer(pl, st, cls, shots) {
    const alive = !!(st[5] & 1); let s = pl.puppet;
    if (s && (s.free || s.pid !== pl.id)) s = pl.puppet = null; // (that soldier has since been reused for someone else)
    if (alive && (!s || !s.alive) && this.isHost && performance.now() / 1000 - pl.diedT < 1) return;
    if (alive) {
      if (!s || !s.alive) { s = pl.puppet = this.game.ai.spawn({ puppet: true, human: true, pid: pl.id, team: this.local(pl.team), type: 'grunt', name: pl.name, x: st[0], z: st[2], yaw: st[3], slot: pl.slot }); s.pos.y = st[1]; }
      s.setNet(st[0], st[1], st[2], st[3], st[4], !!(st[5] & 2), !!(st[5] & 4), st[6] / 100);
      if (shots) for (const e of shots) { this._shotFx(s, e, CLS[cls] || 'ar'); if (this.isHost) this.game.ai.noise(s.pos, s, 55); }
    } else if (s && s.alive) { s.netKill(null); pl.diedT = performance.now() / 1000; } // died, and the message about it has not come (or never will)
    pl.alive = alive; pl.cls = cls;
  }
  _shotFx(s, end, snd) {
    const g = this.game; s.muzzle(_a); _b.set(end[0], end[1], end[2]);
    g.fx.tracer(_a, _b, 220); g.fx.flash(_a, 0.55 * s.scale); g.audio.gun(snd, _a, 0.9);
    s.kickA = 0.14; s.shotT = g.ai.time;
  }
  _kill(m) {
    const g = this.game, info = unpack(m.i), vr = m.v || {}, kr = m.k, mineV = (vr.p | 0) === this.myId && vr.p !== undefined, mineK = !!kr && kr.p !== undefined && (kr.p | 0) === this.myId;
    const side = (t) => this.local(t === 'B' ? 'B' : 'A');
    g.hud.feed(kr ? { name: feedName(m.kn), team: side(m.kt), isPlayer: mineK } : null, { name: feedName(m.vn), team: side(m.vt), isPlayer: mineV }, info);
    const v = this.resolve(vr);
    if (vr.b !== undefined) { this.deadBots.add(vr.b | 0); this.bots.delete(vr.b | 0); }
    if (vr.p !== undefined) { const pl = this.players.get(vr.p | 0); if (pl) pl.alive = false; }
    if (v && v !== g.player && v.alive && v.netKill) v.netKill(info.dir);
    if (mineK && !mineV) { g.player.kills++; g.rewardKill(v && v !== g.player ? v : { type: null }, info); }
  }
  _end(m) {
    const g = this.game, p = g.player, mode = g.mode; if (!mode || mode.over) return; mode.over = true;
    if (m.mode === 'tdm') {
      const a = m.A | 0, b = m.B | 0, mine = this.myTeam === 'A' ? a : b, theirs = this.myTeam === 'A' ? b : a, win = mine > theirs, draw = mine === theirs;
      if (mode.score) { mode.score.ally = mine; mode.score.enemy = theirs; }
      g.prog.addXp(win ? XP.win : XP.matchDone, win ? 'VICTORY' : 'MATCH COMPLETE');
      g.finishSoon({ mode: 'tdm', win, draw, score: p.score, allyScore: mine, enemyScore: theirs, limit: this.cfg.tdmKills, board: mode.scoreboard ? mode.scoreboard() : null }, win ? 'VICTORY' : draw ? 'DRAW' : 'DEFEAT', win ? '#3aa8ff' : '#ff4a3a');
    } else {
      const wave = m.wave | 0; g.prog.addXp(XP.matchDone + wave * 20, 'RUN COMPLETE');
      g.finishSoon({ mode: 'survival', wave, time: num(m.time, 0, 1e6), kills: m.kills | 0 }, 'K.I.A.', '#ff4a3a');
    }
  }

  // ------------------------------------------------------------ hooks the game calls
  /**
   * A soldier is about to take damage. Returns undefined when this machine should apply it (the host, for one of its
   * bots); otherwise the hit has been passed to whoever owns that soldier's health, and false is returned.
   */
  routeDamage(s, amount, attacker, info) {
    if (!this.inMatch) return undefined;
    const g = this.game;
    if (this.isHost) {
      if (!s.human) return undefined;
      const pl = this.players.get(s.pid); if (pl && pl.alive) this._to(pl, { t: 'dmg', a: Math.round(amount), by: this.ref(attacker), i: pack(info) });
      return false;
    }
    // a guest reports only what it did itself; nothing else it sees is its call
    if (attacker === g.player) { const v = this.ref(s); if (v) this._send({ t: 'hit', v, a: Math.round(amount), i: pack(info) }); if (!s.human) s.barT = 2.6; }
    return false;
  }
  /** The local player fired: tell the others where the shot ended (for the tracer and the sound). */
  shot(end) { if (!this.inMatch) return; this.firedT = this.game.time; if (this.shots.length < 12) this.shots.push([r2(end.x), r2(end.y), r2(end.z)]); }
  botShot(s, end) { if (this.isHost && this.inMatch && this.botShots.length < 48) this.botShots.push([s.nid, r2(end.x), r2(end.y), r2(end.z)]); }
  /** Something everyone should see or hear: { t: 'boom' | 'barrel' | 'barrels' | 'nade', ... }. */
  fx(m) { if (!this.inMatch) return; if (this.isHost) this._all(m); else if (m.t !== 'barrels') this._send(m); }
  _cleanFx(m) {
    if (m.t === 'boom') return { t: 'boom', p: v3(m.p), s: num(m.s, 0.3, 2) };
    if (m.t === 'barrel') return { t: 'barrel', i: num(m.i, 0, 255) | 0 };
    if (m.t === 'nade') return { t: 'nade', o: v3(m.o), v: Array.isArray(m.v) ? [num(m.v[0], -40, 40), num(m.v[1], -40, 40), num(m.v[2], -40, 40)] : [0, 0, 0] };
    if (m.t === 'barrels') return { t: 'barrels' };
    return null;
  }
  _fx(m) {
    const g = this.game; if (g.state !== 'playing' && g.state !== 'paused') return;
    if (m.t === 'boom') g.boom(_a.set(m.p[0], m.p[1], m.p[2]), m.s);
    else if (m.t === 'barrel') g.killBarrel(m.i);
    else if (m.t === 'barrels') g.resetBarrels();
    else if (m.t === 'nade') g.remoteGrenade(m.o, m.v);
  }
  say(title, sub, color, dur, snd) { if (this.isHost && this.inMatch) this._all({ t: 'say', a: [title, sub, color, dur, snd || 0] }); }
  wave(n, stock) { if (this.isHost && this.inMatch) this._all({ t: 'wave', n, stock }); }
  sendKill(victim, killer, info) {
    if (!this.isHost || !this.inMatch) return;
    const g = this.game, nm = (c) => (c === g.player ? this._myName() : c.name), v = this.ref(victim); if (!v) return;
    this._all({ t: 'kill', v, vn: nm(victim), vt: this.abs(victim.team), k: killer ? this.ref(killer) : null, kn: killer ? nm(killer) : '', kt: killer ? this.abs(killer.team) : 'A', i: pack(info), sc: victim.type ? victim.type.score : XP.kill });
  }
  sendDeath(killer, info) { if (this.inMatch && !this.isHost) this._send({ t: 'death', k: this.ref(killer), i: pack(info) }); }
  sendEnd(r) { if (!this.isHost || !this.inMatch) return; this._all(r.mode === 'tdm' ? { t: 'end', mode: 'tdm', A: r.allyScore, B: r.enemyScore } : { t: 'end', mode: 'survival', wave: r.wave, time: Math.round(r.time), kills: r.kills }); }
}
