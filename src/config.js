// All tunable game data lives here: weapons, enemies, loot, difficulty and progression.

export const DIFFICULTY = {
  recruit: { label: 'RECRUIT', sub: 'Easy', enemyDmg: 0.33, enemyAcc: 0.55, enemyHp: 0.85, tokens: 2, reaction: 0.8, regenTo: 100, regenDelay: 3.2, survivalRegen: 0.8, xp: 1.0 },
  regular: { label: 'REGULAR', sub: 'Normal', enemyDmg: 0.75, enemyAcc: 0.85, enemyHp: 1.0, tokens: 3, reaction: 0.5, regenTo: 70, regenDelay: 6, survivalRegen: 0.6, xp: 1.25 },
  veteran: { label: 'VETERAN', sub: 'Hard', enemyDmg: 1.0, enemyAcc: 1.0, enemyHp: 1.15, tokens: 4, reaction: 0.35, regenTo: 40, regenDelay: 8, survivalRegen: 0.6, xp: 1.5 },
};

export const CLASSES = ['ar', 'smg', 'shotgun', 'sniper', 'pistol'];
export const CLASS_NAMES = { ar: 'ASSAULT RIFLE', smg: 'SUBMACHINE GUN', shotgun: 'SHOTGUN', sniper: 'SNIPER RIFLE', pistol: 'PISTOL' };

export const AMMO = {
  ar: { name: 'AR ROUNDS', start: 120, max: 270 },
  smg: { name: 'SMG ROUNDS', start: 128, max: 320 },
  shotgun: { name: 'SHOTGUN SHELLS', start: 18, max: 48 },
  sniper: { name: 'SNIPER ROUNDS', start: 15, max: 35 },
  pistol: { name: 'PISTOL ROUNDS', start: 60, max: 150 },
};

// spread/recoil in degrees. falloff: [fullDamageUntil, minDamageFrom, minDamageMultiplier]
export const WEAPONS = {
  raptor: { id: 'raptor', name: 'KR-7 RAPTOR', cls: 'ar', auto: true, damage: 26, head: 1.6, rpm: 700, mag: 30, reload: 2.0, pellets: 1,
    spread: 0.5, adsSpread: 0.05, bloom: 0.12, maxBloom: 2.0, recoilV: 0.5, recoilH: 0.2, falloff: [30, 70, 0.6], adsFov: 48, move: 0.95, unlock: 1,
    desc: 'Balanced assault rifle. Reliable at every range.' },
  havoc: { id: 'havoc', name: 'HVK-12 HAVOC', cls: 'ar', auto: true, damage: 35, head: 1.6, rpm: 540, mag: 25, reload: 2.4, pellets: 1,
    spread: 0.6, adsSpread: 0.05, bloom: 0.18, maxBloom: 2.6, recoilV: 0.85, recoilH: 0.32, falloff: [35, 80, 0.65], adsFov: 48, move: 0.92, unlock: 5,
    desc: 'Heavy-hitting rifle. Kicks hard, kills fast.' },
  viper: { id: 'viper', name: 'VIPER-9', cls: 'smg', auto: true, damage: 19, head: 1.5, rpm: 900, mag: 32, reload: 1.7, pellets: 1,
    spread: 0.9, adsSpread: 0.2, bloom: 0.1, maxBloom: 2.4, recoilV: 0.34, recoilH: 0.24, falloff: [14, 40, 0.5], adsFov: 56, move: 1.05, unlock: 1,
    desc: 'Fast, light SMG. Dominates close quarters.' },
  wasp: { id: 'wasp', name: 'WASP-X', cls: 'smg', auto: true, damage: 16, head: 1.5, rpm: 1150, mag: 40, reload: 1.9, pellets: 1,
    spread: 1.0, adsSpread: 0.25, bloom: 0.08, maxBloom: 2.6, recoilV: 0.3, recoilH: 0.3, falloff: [12, 36, 0.5], adsFov: 56, move: 1.08, unlock: 7,
    desc: 'Extreme fire rate bullet hose.' },
  breacher: { id: 'breacher', name: 'M12 BREACHER', cls: 'shotgun', auto: false, damage: 15, head: 1.2, rpm: 78, mag: 6, reload: 2.5, pellets: 8,
    spread: 3.0, adsSpread: 2.4, bloom: 0, maxBloom: 0, recoilV: 3.2, recoilH: 0.8, falloff: [8, 24, 0.25], adsFov: 60, move: 0.97, unlock: 1,
    desc: 'Pump-action. One blast ends a close fight.' },
  riot: { id: 'riot', name: 'AUTO-12 RIOT', cls: 'shotgun', auto: true, damage: 12, head: 1.2, rpm: 210, mag: 8, reload: 2.8, pellets: 7,
    spread: 3.4, adsSpread: 2.8, bloom: 0, maxBloom: 0, recoilV: 2.2, recoilH: 0.9, falloff: [7, 20, 0.25], adsFov: 60, move: 0.95, unlock: 9,
    desc: 'Semi-auto shotgun for clearing rooms.' },
  longbow: { id: 'longbow', name: 'LONGBOW .338', cls: 'sniper', auto: false, damage: 160, head: 2.0, rpm: 46, mag: 5, reload: 3.0, pellets: 1,
    spread: 3.5, adsSpread: 0, bloom: 0, maxBloom: 0, recoilV: 4.5, recoilH: 0.6, falloff: [200, 300, 1], adsFov: 14, move: 0.88, unlock: 1, scope: true,
    desc: 'Bolt-action. One shot, one kill.' },
  specter: { id: 'specter', name: 'SPECTER DMR', cls: 'sniper', auto: false, damage: 85, head: 2.0, rpm: 190, mag: 10, reload: 2.6, pellets: 1,
    spread: 2.5, adsSpread: 0, bloom: 0.4, maxBloom: 1.2, recoilV: 2.4, recoilH: 0.5, falloff: [120, 200, 0.8], adsFov: 20, move: 0.9, unlock: 11, scope: true,
    desc: 'Semi-auto marksman rifle. Two taps to drop.' },
  p9: { id: 'p9', name: 'P9 SIDEARM', cls: 'pistol', auto: false, damage: 30, head: 1.8, rpm: 420, mag: 15, reload: 1.3, pellets: 1,
    spread: 0.6, adsSpread: 0.1, bloom: 0.35, maxBloom: 2.2, recoilV: 0.9, recoilH: 0.25, falloff: [18, 45, 0.55], adsFov: 58, move: 1.1, unlock: 1,
    desc: 'Dependable sidearm. Fast draw, fast reload.' },
  judge: { id: 'judge', name: 'R8 JUDGE', cls: 'pistol', auto: false, damage: 70, head: 2.0, rpm: 150, mag: 6, reload: 2.2, pellets: 1,
    spread: 0.5, adsSpread: 0.05, bloom: 0.9, maxBloom: 2.5, recoilV: 3.0, recoilH: 0.5, falloff: [25, 60, 0.6], adsFov: 56, move: 1.08, unlock: 3,
    desc: 'Hand cannon revolver. Six heavy verdicts.' },
};

export const DEFAULT_LOADOUT = { ar: 'raptor', smg: 'viper', shotgun: 'breacher', sniper: 'longbow', pistol: 'p9' };
export const MAX_UPGRADE = 5;
// Persistent upgrade (per level) and in-match MK tier (per tier) bonuses.
export const UPGRADE = { damage: 0.06, mag: 0.08, recoil: 0.06, reload: 0.04 };
export const TIER = { damage: 0.12, mag: 0.1, recoil: 0.08, max: 3 };

export const PLAYER = { hp: 100, armor: 100, armorAbsorb: 0.6, walk: 5.0, sprint: 7.6, crouch: 2.6, ads: 3.2, jump: 6.0, gravity: 20,
  radius: 0.38, height: 1.8, crouchHeight: 1.15, eye: 1.65, crouchEye: 1.0, maxMedkits: 5, medkitHeal: 60, medkitTime: 1.1, maxGrenades: 4 };

// Enemy archetypes. dmg is per hit before difficulty scaling.
export const ENEMY_TYPES = {
  grunt: { label: 'Rifleman', hp: 100, speed: 3.9, dmg: 13, rpm: 600, burst: [3, 5], pause: [0.8, 1.5], range: [10, 34], acc: 1.0, snd: 'ar', score: 100, scale: 1 },
  gunner: { label: 'SMG Gunner', hp: 85, speed: 4.5, dmg: 9, rpm: 850, burst: [5, 8], pause: [0.7, 1.2], range: [6, 22], acc: 0.9, snd: 'smg', score: 110, scale: 1 },
  rusher: { label: 'Breacher', hp: 80, speed: 5.6, dmg: 24, rpm: 70, burst: [1, 1], pause: [0.6, 0.9], range: [0, 9], acc: 1.25, snd: 'shotgun', score: 125, scale: 0.97 },
  marksman: { label: 'Marksman', hp: 70, speed: 3.4, dmg: 48, rpm: 30, burst: [1, 1], pause: [1.6, 2.4], range: [30, 70], acc: 1.5, snd: 'sniper', score: 150, scale: 1, aimTime: 1.5 },
  heavy: { label: 'Heavy', hp: 280, speed: 2.7, dmg: 11, rpm: 750, burst: [8, 14], pause: [1.0, 1.7], range: [6, 30], acc: 0.85, snd: 'ar', score: 250, scale: 1.16 },
  juggernaut: { label: 'JUGGERNAUT', hp: 950, speed: 2.5, dmg: 13, rpm: 820, burst: [12, 20], pause: [1.0, 1.5], range: [4, 28], acc: 0.9, snd: 'ar', score: 1000, scale: 1.34 },
};

export const BOT_NAMES = {
  ally: ['Viper', 'Ghost', 'Raven', 'Hawk', 'Wolf', 'Cobra', 'Falcon', 'Ranger', 'Onyx'],
  enemy: ['Krait', 'Mamba', 'Jackal', 'Reaper', 'Vandal', 'Scythe', 'Talon', 'Wraith', 'Dusk', 'Havoc'],
};

export const RARITY = {
  common: { name: 'COMMON', color: 0xb8c4cc, css: '#b8c4cc', weight: 54, xp: 20 },
  rare: { name: 'RARE', color: 0x3aa0ff, css: '#3aa0ff', weight: 29, xp: 40 },
  epic: { name: 'EPIC', color: 0xb04dff, css: '#b04dff', weight: 13, xp: 80 },
  legendary: { name: 'LEGENDARY', color: 0xffb020, css: '#ffb020', weight: 4, xp: 160 },
};
export const RARITY_ORDER = ['common', 'rare', 'epic', 'legendary'];

// Ammo amounts handed out per pickup size.
export const AMMO_PACK = {
  ar: [30, 60, 90], smg: [32, 64, 96], shotgun: [6, 12, 18], sniper: [5, 10, 15], pistol: [15, 30, 45],
};

export const XP = { kill: 100, headshot: 50, longshot: 25, explosive: 25, waveBase: 150, wavePer: 25, win: 600, matchDone: 200, streak: 40 };
export const MAX_LEVEL = 40;
export const xpToNext = (level) => 600 + (level - 1) * 220;

export const STREAKS = [
  { at: 3, id: 'uav', name: 'UAV RECON', desc: 'Enemies revealed on radar' },
  { at: 5, id: 'resupply', name: 'RESUPPLY', desc: 'Ammo and armor restored' },
  { at: 7, id: 'airstrike', name: 'AIRSTRIKE', desc: 'Precision strike inbound' },
  { at: 10, id: 'overdrive', name: 'OVERDRIVE', desc: 'Double damage for 15s' },
];

export const CHALLENGES = [
  { id: 'kills', text: 'Eliminate {n} hostiles', n: 30, xp: 600 },
  { id: 'headshots', text: 'Score {n} headshots', n: 10, xp: 700 },
  { id: 'chests', text: 'Open {n} loot chests', n: 8, xp: 500 },
  { id: 'wavesCleared', text: 'Clear {n} survival waves', n: 5, xp: 700 },
  { id: 'tdmWins', text: 'Win a Team Deathmatch', n: 1, xp: 800 },
  { id: 'kills_smg', text: 'Get {n} SMG kills', n: 12, xp: 550 },
  { id: 'kills_shotgun', text: 'Get {n} shotgun kills', n: 8, xp: 550 },
  { id: 'kills_sniper', text: 'Get {n} sniper kills', n: 6, xp: 600 },
  { id: 'kills_pistol', text: 'Get {n} pistol kills', n: 6, xp: 600 },
  { id: 'medkits', text: 'Use {n} med kits', n: 3, xp: 400 },
  { id: 'rareChests', text: 'Open {n} epic or legendary chests', n: 2, xp: 650 },
  { id: 'explosiveKills', text: 'Get {n} explosive kills', n: 3, xp: 600 },
];

// test(stats, profile) decides when an achievement unlocks. stats = lifetime stats.
export const ACHIEVEMENTS = [
  { id: 'first_blood', name: 'First Blood', desc: 'Get your first kill', test: (s) => s.kills >= 1 },
  { id: 'centurion', name: 'Centurion', desc: 'Reach 100 total kills', test: (s) => s.kills >= 100 },
  { id: 'warlord', name: 'Warlord', desc: 'Reach 1,000 total kills', test: (s) => s.kills >= 1000 },
  { id: 'sharpshooter', name: 'Sharpshooter', desc: 'Score 50 headshots', test: (s) => s.headshots >= 50 },
  { id: 'longshot', name: 'Reach Out', desc: 'Get a kill from over 60 m', test: (s) => s.longestKill >= 60 },
  { id: 'demolition', name: 'Demolition', desc: 'Get 10 explosive kills', test: (s) => s.explosiveKills >= 10 },
  { id: 'treasure', name: 'Treasure Hunter', desc: 'Open 25 loot chests', test: (s) => s.chests >= 25 },
  { id: 'legendary', name: 'Jackpot', desc: 'Open a legendary chest', test: (s) => s.legendaryChests >= 1 },
  { id: 'wave5', name: 'Holding The Line', desc: 'Reach wave 5 in Survival', test: (s) => s.bestWave >= 5 },
  { id: 'wave10', name: 'Last Stand', desc: 'Reach wave 10 in Survival', test: (s) => s.bestWave >= 10 },
  { id: 'wave20', name: 'Shadow Legend', desc: 'Reach wave 20 in Survival', test: (s) => s.bestWave >= 20 },
  { id: 'survive10', name: 'Ten Long Minutes', desc: 'Survive 10 minutes in one run', test: (s) => s.longestSurvival >= 600 },
  { id: 'tdm_win', name: 'Mission Accomplished', desc: 'Win a Team Deathmatch', test: (s) => s.tdmWins >= 1 },
  { id: 'tdm_10', name: 'Veteran Operator', desc: 'Win 10 Team Deathmatches', test: (s) => s.tdmWins >= 10 },
  { id: 'flawless', name: 'Untouchable', desc: 'Win a Team Deathmatch without dying', test: (s) => s.flawlessWins >= 1 },
  { id: 'streak5', name: 'On A Roll', desc: 'Earn a 5-kill streak', test: (s) => s.bestStreak >= 5 },
  { id: 'streak10', name: 'Unstoppable', desc: 'Earn a 10-kill streak', test: (s) => s.bestStreak >= 10 },
  { id: 'level10', name: 'Rising Star', desc: 'Reach level 10', test: (s, p) => p.level >= 10 },
  { id: 'level25', name: 'Elite Operator', desc: 'Reach level 25', test: (s, p) => p.level >= 25 },
  { id: 'maxed', name: 'Fully Loaded', desc: 'Fully upgrade any weapon', test: (s, p) => Object.values(p.upgrades).some((v) => v >= MAX_UPGRADE) },
];

export const TEAM_NAMES = { ally: 'SHADOW', enemy: 'CRIMSON' };
