// Persistent profile (localStorage): XP, levels, unlocks, upgrades, stats, daily challenges,
// achievements, leaderboards and settings.
import { WEAPONS, DEFAULT_LOADOUT, CHALLENGES, ACHIEVEMENTS, MAX_LEVEL, xpToNext, MAX_UPGRADE, DIFFICULTY } from '../config.js';
import { touchDevice } from '../core/input.js';

const KEY = 'operation_shadow_profile_v1';

const DEFAULT_SETTINGS = { sens: 1.0, fov: 75, volume: 0.8, quality: 'medium', difficulty: 'recruit', invertY: false,
  tdmKills: 30, tdmTime: 10, tdmSize: 6, showFps: false, aimAssist: true };
// phones and tablets start on the light graphics preset (it can be raised in Settings)
const defaultSettings = () => ({ ...DEFAULT_SETTINGS, quality: touchDevice() ? 'low' : DEFAULT_SETTINGS.quality });

const STAT_KEYS = ['kills', 'deaths', 'headshots', 'shots', 'hits', 'chests', 'legendaryChests', 'rareChests', 'wavesCleared', 'tdmWins',
  'tdmLosses', 'tdmMatches', 'survivalRuns', 'flawlessWins', 'explosiveKills', 'medkits', 'timePlayed', 'kills_ar', 'kills_smg',
  'kills_shotgun', 'kills_sniper', 'kills_pistol', 'damageDealt', 'bestWave', 'longestSurvival', 'bestStreak', 'longestKill'];

function today() { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }
function hash(str) { let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
function rng(seed) { let s = seed || 1; return () => { s ^= s << 13; s >>>= 0; s ^= s >> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; }

function freshProfile() {
  const stats = {}; for (const k of STAT_KEYS) stats[k] = 0;
  return {
    name: 'OPERATOR', xp: 0, level: 1, tokens: 1, upgrades: {}, loadout: { ...DEFAULT_LOADOUT }, stats, achievements: {},
    daily: { date: '', list: [] },
    boards: {
      survival: [
        { name: 'Wraith', wave: 9, kills: 96, time: 612, cpu: true }, { name: 'Reaper', wave: 6, kills: 58, time: 388, cpu: true },
        { name: 'Jackal', wave: 4, kills: 33, time: 231, cpu: true }, { name: 'Dusk', wave: 2, kills: 14, time: 104, cpu: true },
      ],
      tdm: [
        { name: 'Ghost', score: 2650, kills: 24, deaths: 9, win: true, cpu: true }, { name: 'Raven', score: 1700, kills: 15, deaths: 11, win: true, cpu: true },
        { name: 'Cobra', score: 900, kills: 8, deaths: 12, win: false, cpu: true },
      ],
    },
    settings: defaultSettings(),
  };
}

export class Progression {
  constructor() {
    this.p = this._load();
    this.match = null;
    this.onXp = null; this.onLevelUp = null; this.onAchievement = null; this.onChallenge = null;
    this._ensureDaily();
  }

  _load() {
    const base = freshProfile();
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) {
        const d = JSON.parse(raw);
        Object.assign(base, d);
        base.stats = { ...freshProfile().stats, ...(d.stats || {}) };
        base.settings = { ...defaultSettings(), ...(d.settings || {}) };
        base.loadout = { ...DEFAULT_LOADOUT, ...(d.loadout || {}) };
        base.boards = { survival: (d.boards && d.boards.survival) || base.boards.survival, tdm: (d.boards && d.boards.tdm) || base.boards.tdm };
        if (!DIFFICULTY[base.settings.difficulty]) base.settings.difficulty = 'recruit';
        for (const cls of Object.keys(base.loadout)) if (!WEAPONS[base.loadout[cls]]) base.loadout[cls] = DEFAULT_LOADOUT[cls];
      }
    } catch (e) { /* corrupt or unavailable storage: start fresh */ }
    return base;
  }

  save() { try { localStorage.setItem(KEY, JSON.stringify(this.p)); } catch (e) { /* storage full or blocked */ } }
  reset() { this.p = freshProfile(); this._ensureDaily(); this.save(); }
  get settings() { return this.p.settings; }
  get stats() { return this.p.stats; }

  _ensureDaily() {
    const t = today();
    if (this.p.daily.date === t && this.p.daily.list.length) return;
    const r = rng(hash('shadow-' + t)); const pool = CHALLENGES.slice(); const list = [];
    for (let i = 0; i < 3; i++) { const c = pool.splice(Math.floor(r() * pool.length), 1)[0]; list.push({ id: c.id, progress: 0, done: false }); }
    this.p.daily = { date: t, list }; this.save();
  }
  dailyList() {
    this._ensureDaily();
    return this.p.daily.list.map((d) => { const c = CHALLENGES.find((x) => x.id === d.id); return { ...c, text: c.text.replace('{n}', c.n), progress: Math.min(d.progress, c.n), done: d.done }; });
  }

  isUnlocked(weaponId) { return this.p.level >= WEAPONS[weaponId].unlock; }
  upgradeLevel(weaponId) { return this.p.upgrades[weaponId] || 0; }
  upgradeCost(weaponId) { return this.upgradeLevel(weaponId) + 1; }
  buyUpgrade(weaponId) {
    const lvl = this.upgradeLevel(weaponId), cost = lvl + 1;
    if (lvl >= MAX_UPGRADE || this.p.tokens < cost || !this.isUnlocked(weaponId)) return false;
    this.p.tokens -= cost; this.p.upgrades[weaponId] = lvl + 1; this._checkAchievements(); this.save(); return true;
  }
  setLoadout(cls, weaponId) { if (WEAPONS[weaponId] && WEAPONS[weaponId].cls === cls && this.isUnlocked(weaponId)) { this.p.loadout[cls] = weaponId; this.save(); } }

  beginMatch(mode) {
    this.match = { mode, kills: 0, deaths: 0, headshots: 0, shots: 0, hits: 0, chests: 0, bestStreak: 0, xp: 0, damageDealt: 0,
      levelBefore: this.p.level, newAchievements: [], doneChallenges: [], unlocks: [], start: performance.now() };
    this._ensureDaily();
  }

  // Add to a counter: lifetime stat, match stat and any matching daily challenge.
  bump(key, n = 1) {
    if (key in this.p.stats) this.p.stats[key] += n;
    if (this.match && key in this.match) this.match[key] += n;
    for (const d of this.p.daily.list) {
      if (d.id !== key || d.done) continue;
      const c = CHALLENGES.find((x) => x.id === d.id);
      d.progress += n;
      if (d.progress >= c.n) {
        d.done = true; this.p.tokens += 1;
        const info = { ...c, text: c.text.replace('{n}', c.n) };
        if (this.match) this.match.doneChallenges.push(info);
        if (this.onChallenge) this.onChallenge(info);
        this.addXp(c.xp, 'DAILY CHALLENGE');
      }
    }
  }
  max(key, value) {
    if (value > this.p.stats[key]) this.p.stats[key] = value;
    if (this.match && key === 'bestStreak' && value > this.match.bestStreak) this.match.bestStreak = value;
  }

  addXp(amount, reason) {
    amount = Math.round(amount * (this.xpScale ? this.xpScale() : (DIFFICULTY[this.p.settings.difficulty] || DIFFICULTY.recruit).xp));
    if (amount <= 0) return;
    this.p.xp += amount; if (this.match) this.match.xp += amount;
    if (this.onXp) this.onXp(amount, reason);
    while (this.p.level < MAX_LEVEL && this.p.xp >= xpToNext(this.p.level)) {
      this.p.xp -= xpToNext(this.p.level); this.p.level++; this.p.tokens += 1;
      const unlocks = Object.values(WEAPONS).filter((w) => w.unlock === this.p.level);
      if (this.match) this.match.unlocks.push(...unlocks.map((w) => w.name));
      if (this.onLevelUp) this.onLevelUp(this.p.level, unlocks);
    }
  }
  levelProgress() { return this.p.level >= MAX_LEVEL ? 1 : this.p.xp / xpToNext(this.p.level); }

  _checkAchievements() {
    for (const a of ACHIEVEMENTS) {
      if (this.p.achievements[a.id]) continue;
      let ok = false; try { ok = a.test(this.p.stats, this.p); } catch (e) { ok = false; }
      if (ok) {
        this.p.achievements[a.id] = Date.now(); this.p.tokens += 1;
        if (this.match) this.match.newAchievements.push(a);
        if (this.onAchievement) this.onAchievement(a);
      }
    }
  }
  checkAchievements() { this._checkAchievements(); }

  // Records the finished match and returns a summary for the results screen.
  endMatch(result) {
    const m = this.match; if (!m) return null;
    const secs = (performance.now() - m.start) / 1000;
    this.p.stats.timePlayed += secs;
    const b = this.p.boards;
    if (m.mode === 'survival') {
      this.p.stats.survivalRuns++;
      this.max('bestWave', result.wave); this.max('longestSurvival', result.time);
      b.survival.push({ name: this.p.name, wave: result.wave, kills: m.kills, time: Math.round(result.time), date: today(), you: true });
      b.survival.sort((x, y) => y.wave - x.wave || y.kills - x.kills); b.survival.length = Math.min(10, b.survival.length);
    } else {
      this.p.stats.tdmMatches++;
      if (result.win) { this.bump('tdmWins'); if (m.deaths === 0) this.p.stats.flawlessWins++; } else this.p.stats.tdmLosses++;
      b.tdm.push({ name: this.p.name, score: result.score, kills: m.kills, deaths: m.deaths, win: result.win, date: today(), you: true });
      b.tdm.sort((x, y) => y.score - x.score); b.tdm.length = Math.min(10, b.tdm.length);
    }
    this._checkAchievements();
    this.save();
    const summary = { ...m, ...result, level: this.p.level, progress: this.levelProgress(), tokens: this.p.tokens,
      accuracy: m.shots > 0 ? Math.round((m.hits / m.shots) * 100) : 0 };
    this.match = null;
    return summary;
  }
}
