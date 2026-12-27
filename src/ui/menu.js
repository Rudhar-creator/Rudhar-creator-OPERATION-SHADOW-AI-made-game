// Menus (DOM): main menu, mode setup, weapon loadout, settings, player statistics,
// pause and the post-match results screen.
import { WEAPONS, CLASSES, CLASS_NAMES, DIFFICULTY, MAX_UPGRADE, UPGRADE, ACHIEVEMENTS, MAX_LEVEL, xpToNext, TEAM_NAMES, STREAKS } from '../config.js';
import { QUALITY } from '../gfx/renderer.js';
import { cleanCode, MAX_PLAYERS } from '../net/session.js';

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const fmtTime = (s) => { s = Math.max(0, Math.floor(s)); return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`; };
const fmtLong = (s) => { s = Math.floor(s); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60); return h ? `${h}h ${m}m` : `${m}m ${s % 60}s`; };
const num = (n) => Math.round(n).toLocaleString('en-US');
const CONTROLS = [['W A S D', 'Move'], ['MOUSE', 'Aim'], ['LEFT CLICK', 'Fire'], ['RIGHT CLICK', 'Aim down sights'], ['R', 'Reload'], ['SHIFT', 'Sprint'], ['C', 'Crouch'], ['SPACE', 'Jump'],
  ['1 – 5 / WHEEL', 'Switch weapon'], ['E', 'Open loot chest'], ['Q', 'Use med kit'], ['G', 'Throw grenade'], ['TAB', 'Scoreboard'], ['ESC', 'Pause']];
const IOS = typeof navigator !== 'undefined' && (/iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));
const SIDES = { A: 'SHADOW', B: 'CRIMSON' }; // online team names as the host sees them (TEAM_NAMES follows the local player's side)
const TOUCH_CONTROLS = [['LEFT THUMB', 'Drag to move'], ['RIGHT THUMB', 'Drag to look'], ['FIRE', 'Hold; drag to keep aiming'], ['AIM', 'Sights on / off'], ['STICK TO THE EDGE', 'Sprint'], ['JUMP · CROUCH', 'Buttons, right side'],
  ['RELOAD', 'Button (also automatic)'], ['WEAPON PANEL', 'Tap to switch weapon'], ['OPEN', 'Appears at a loot chest'], ['FRAG · MED', 'Grenade, med kit'], ['SCORE (TOP)', 'Tap for scoreboard'], ['II', 'Pause']];

export class Menu {
  constructor(game) {
    this.game = game; this.root = document.getElementById('menu'); this.screen = 'main'; this.cls = 'ar'; this.returnTo = 'main'; this.confirmReset = false; this.data = null; this.mpCode = ''; this.copied = false;
    this.root.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.id === 'mp-code') { e.preventDefault(); this.act('mpJoin'); } });
    this.root.addEventListener('click', (e) => {
      game.audio.init(); if (game.state !== 'playing') game.audio.music(0.3);
      const b = e.target.closest('[data-act]'); if (!b || b.disabled) return;
      game.audio.ui(b.dataset.act === 'back' ? 'back' : 'click'); this.act(b.dataset.act, b.dataset.arg, b);
    });
    this.root.addEventListener('input', (e) => { const k = e.target.dataset.set; if (k) this.setting(k, e.target); });
    this.root.addEventListener('mouseover', (e) => { const b = e.target.closest('button'); if (b && b !== this.hovered) { this.hovered = b; game.audio.ui('hover'); } });
    this.show('main');
  }

  hide() { this.root.classList.add('hidden'); this.root.innerHTML = ''; }
  show(screen, data) {
    this.screen = screen; if (data !== undefined) this.data = data; this.root.classList.remove('hidden');
    this.root.className = 'scr-' + screen; this.root.innerHTML = this[screen]();
  }
  refresh() { const sc = this.root.querySelector('.scroll'), top = sc ? sc.scrollTop : 0; this.root.innerHTML = this[this.screen](); const s2 = this.root.querySelector('.scroll'); if (s2) s2.scrollTop = top; }

  act(a, arg) {
    const g = this.game, prog = g.prog, set = prog.settings;
    switch (a) {
      case 'go': if (arg === 'settings') this.returnTo = this.screen === 'pause' ? 'pause' : 'main'; this.confirmReset = false; this.show(arg); break;
      case 'back': if (this.screen === 'lobby' || this.screen === 'mp') g.net.leave(); this.show(this.screen === 'settings' ? this.returnTo : 'main'); break;
      // ---- online rooms
      case 'mpHost': g.net.host(); break;
      case 'mpJoin': { const el = this.root.querySelector('#mp-code'); if (el) this.mpCode = cleanCode(el.value); g.net.join(this.mpCode); break; }
      case 'mpLeave': g.net.leave(); this.show('mp'); break;
      case 'mpStart': this.fullscreen(); g.net.startMatch(); break;
      case 'mpCfg': { const [k, v] = arg.split(':'); g.net.setCfg(k, isNaN(+v) ? v : +v); break; }
      case 'mpTeam': g.net.switchTeam(); break;
      case 'mpCopy': this.copy(g.net.inviteLink()); break;
      case 'mpShare': try { navigator.share({ title: 'Operation Shadow', text: `Join my room: ${g.net.code}`, url: g.net.inviteLink() }).catch(() => {}); } catch (e) { this.copy(g.net.inviteLink()); } break;
      case 'lobby': this.show(g.net.active ? 'lobby' : 'mp'); break;
      case 'deploy': prog.save(); this.fullscreen(); g.start(arg); break;
      case 'resume': this.fullscreen(); g.resume(); break;
      case 'restart': { const m = g.mode ? g.mode.name : 'survival'; this.fullscreen(); g.quitToMenu(); g.start(m); break; }
      case 'quit': g.quitToMenu(); break;
      case 'opt': { const [k, v] = arg.split(':'); set[k] = isNaN(+v) ? v : +v; prog.save(); g.applySettings(); this.refresh(); break; }
      case 'toggle': set[arg] = !set[arg]; prog.save(); g.applySettings(); this.refresh(); break;
      case 'cls': this.cls = arg; this.refresh(); break;
      case 'equip': prog.setLoadout(WEAPONS[arg].cls, arg); this.refresh(); break;
      case 'upgrade': if (prog.buyUpgrade(arg)) g.audio.levelUp(); this.refresh(); break;
      case 'reset': if (this.confirmReset) { prog.reset(); this.confirmReset = false; g.applySettings(); } else this.confirmReset = true; this.refresh(); break;
    }
  }
  fullscreen() { const t = this.game.touch; if (t) t.fullscreen(); } // phones: use the whole screen once play starts
  copy(text) {
    const done = () => { this.copied = true; if (this.screen === 'lobby') this.refresh(); setTimeout(() => { this.copied = false; if (this.screen === 'lobby' && !this.root.classList.contains('hidden')) this.refresh(); }, 1800); };
    const old = () => { const t = document.createElement('textarea'); t.value = text; t.style.position = 'fixed'; t.style.opacity = '0'; document.body.appendChild(t); t.select(); let ok = false; try { ok = document.execCommand('copy'); } catch (e) { /* nothing more to try */ } t.remove(); if (ok) done(); };
    try { navigator.clipboard.writeText(text).then(done, old); } catch (e) { old(); }
  }
  setting(k, el) {
    const g = this.game, set = g.prog.settings;
    if (k === 'mpcode') { this.mpCode = cleanCode(el.value); if (el.value !== this.mpCode) el.value = this.mpCode; return; }
    if (k === 'name') { g.prog.p.name = (el.value || '').replace(/[^\w \-]/g, '').slice(0, 14).toUpperCase() || 'OPERATOR'; g.prog.save(); return; }
    set[k] = +el.value; g.prog.save(); g.applySettings();
    const out = this.root.querySelector(`[data-out="${k}"]`); if (out) out.textContent = k === 'volume' ? Math.round(set[k] * 100) + '%' : k === 'sens' ? set[k].toFixed(2) : set[k] + '°';
  }

  // ---------------------------------------------------------------- shared bits
  opCard() {
    const p = this.game.prog.p, s = p.stats, kd = s.deaths ? (s.kills / s.deaths).toFixed(2) : s.kills.toFixed(2), prog = this.game.prog.levelProgress();
    return `<div class="card op"><div class="rank"><b>${p.level}</b><small>LEVEL</small></div><div class="opi"><h3>${esc(p.name)}</h3>
      <div class="bar xp"><i style="width:${(prog * 100).toFixed(1)}%"></i></div>
      <small>${p.level >= MAX_LEVEL ? 'MAX LEVEL' : `${num(p.xp)} / ${num(xpToNext(p.level))} XP`}</small></div>
      <div class="opst"><div><b>${num(s.kills)}</b><small>KILLS</small></div><div><b>${kd}</b><small>K/D</small></div><div><b>${s.bestWave}</b><small>BEST WAVE</small></div><div><b class="amber">${p.tokens}</b><small>TOKENS</small></div></div></div>`;
  }
  daily() {
    return `<div class="card"><h4>DAILY CHALLENGES <small>+1 token each</small></h4>${this.game.prog.dailyList().map((c) => `<div class="ch${c.done ? ' done' : ''}"><div><span>${esc(c.text)}</span><em>${c.done ? 'COMPLETE' : `${c.progress} / ${c.n}`} · ${c.xp} XP</em></div><div class="bar"><i style="width:${Math.min(100, c.progress / c.n * 100)}%"></i></div></div>`).join('')}</div>`;
  }
  controls() { return `<div class="card ctl"><h4>CONTROLS</h4><div class="keys">${(this.game.input.touch ? TOUCH_CONTROLS : CONTROLS).map(([k, v]) => `<div><kbd>${k}</kbd><span>${v}</span></div>`).join('')}</div></div>`; }
  seg(key, options, cur) { return `<div class="seg">${options.map(([v, label, sub]) => `<button data-act="opt" data-arg="${key}:${v}" class="${String(cur) === String(v) ? 'on' : ''}">${label}${sub ? `<small>${sub}</small>` : ''}</button>`).join('')}</div>`; }
  diffRow() { const d = this.game.prog.settings.difficulty; return `<div class="orow"><label>DIFFICULTY<small>${d === 'recruit' ? 'Forgiving enemies, full health regen' : d === 'regular' ? 'Balanced challenge, +25% XP' : 'Lethal enemies, +50% XP'}</small></label>${this.seg('difficulty', Object.entries(DIFFICULTY).map(([k, v]) => [k, v.label, v.sub]), d)}</div>`; }
  head(title, sub) { return `<header><button class="back" data-act="back">&#9664; BACK</button><div><h2>${title}</h2><small>${sub}</small></div></header>`; }

  // ---------------------------------------------------------------- screens
  main() {
    return `<div class="m-main"><div class="m-left">
      <div class="logo"><small>CLASSIFIED // TIMES SQUARE AO</small><h1>OPERATION<span>SHADOW</span></h1><p>The city that never sleeps has gone dark. Take it back.</p></div>
      <nav>
        <button data-act="go" data-arg="tdm"><b>TEAM DEATHMATCH</b><small>Squad versus squad. First to the kill limit wins.</small></button>
        <button data-act="go" data-arg="survival"><b>ENDLESS SURVIVAL</b><small>The waves never stop. How long can you hold?</small></button>
        <button data-act="go" data-arg="mp"><b>MULTIPLAYER</b><small>Host a room or join a friend's with a code.</small></button>
        <button data-act="go" data-arg="loadout"><b>WEAPON LOADOUT</b><small>Choose and upgrade your five weapons.</small></button>
        <button data-act="go" data-arg="settings"><b>SETTINGS</b><small>Difficulty, sensitivity, graphics and audio.</small></button>
        <button data-act="go" data-arg="stats"><b>PLAYER STATISTICS</b><small>Service record, achievements and leaderboards.</small></button>
      </nav></div>
      <div class="m-right">${this.opCard()}${this.daily()}${this.controls()}</div></div>`;
  }

  tdm() {
    const s = this.game.prog.settings;
    return `<div class="m-panel">${this.head('TEAM DEATHMATCH', `${TEAM_NAMES.ally} squad versus ${TEAM_NAMES.enemy} cell across Times Square`)}
      <div class="scroll"><div class="brief"><p>Fight alongside AI teammates. Every elimination scores a point for your team — reach the kill limit or lead when the clock runs out. You respawn after a few seconds.</p></div>
      <div class="orow"><label>KILL LIMIT<small>Team kills needed to win</small></label>${this.seg('tdmKills', [[15, '15'], [30, '30'], [50, '50'], [75, '75']], s.tdmKills)}</div>
      <div class="orow"><label>MATCH TIMER<small>Minutes before time is called</small></label>${this.seg('tdmTime', [[5, '5 MIN'], [10, '10 MIN'], [15, '15 MIN']], s.tdmTime)}</div>
      <div class="orow"><label>TEAM SIZE<small>Operators per side, including you</small></label>${this.seg('tdmSize', [[4, '4 v 4'], [6, '6 v 6'], [8, '8 v 8']], s.tdmSize)}</div>
      ${this.diffRow()}</div>
      <footer><button class="primary" data-act="deploy" data-arg="tdm">DEPLOY &#9654;</button></footer></div>`;
  }

  survival() {
    const st = this.game.prog.stats;
    return `<div class="m-panel">${this.head('ENDLESS SURVIVAL', 'One operator. No extraction. No final wave.')}
      <div class="scroll"><div class="brief"><p>Hostiles pour into the square in ever larger, tougher waves. A Juggernaut leads every fifth wave. Health does not fully regenerate here — loot chests are your lifeline, and several restock after each wave.</p>
      <div class="tiles"><div><small>BEST WAVE</small><b>${st.bestWave}</b></div><div><small>LONGEST RUN</small><b>${fmtTime(st.longestSurvival)}</b></div><div><small>RUNS</small><b>${st.survivalRuns}</b></div></div></div>
      ${this.diffRow()}
      <div class="orow"><label>KILL STREAKS<small>Earned in both modes</small></label><div class="streaks">${STREAKS.map((k) => `<span><b>${k.at}</b>${k.name}</span>`).join('')}</div></div></div>
      <footer><button class="primary" data-act="deploy" data-arg="survival">DEPLOY &#9654;</button></footer></div>`;
  }

  loadout() {
    const prog = this.game.prog, p = prog.p;
    const bar = (label, v) => `<div class="sb"><span>${label}</span><div class="bar"><i style="width:${Math.round(Math.max(0.04, Math.min(1, v)) * 100)}%"></i></div></div>`;
    const cards = Object.values(WEAPONS).filter((w) => w.cls === this.cls).map((w) => {
      const un = prog.isUnlocked(w.id), eq = p.loadout[w.cls] === w.id, lvl = prog.upgradeLevel(w.id), cost = prog.upgradeCost(w.id), maxed = lvl >= MAX_UPGRADE;
      return `<div class="wcard${eq ? ' eq' : ''}${un ? '' : ' locked'}"><div class="wh"><h3>${w.name}</h3><em>${eq ? 'EQUIPPED' : un ? '' : `UNLOCKS AT LEVEL ${w.unlock}`}</em></div><p>${w.desc}</p>
        ${bar('DAMAGE', (w.damage * w.pellets * (1 + UPGRADE.damage * lvl)) / 170)}${bar('FIRE RATE', w.rpm / 1150)}${bar('RANGE', Math.sqrt(w.falloff[0] / 200))}${bar('CONTROL', 1 - w.recoilV / 5)}${bar('MOBILITY', (w.move - 0.8) / 0.3)}
        <div class="wmeta"><span>MAG <b>${Math.round(w.mag * (1 + UPGRADE.mag * lvl))}</b></span><span>RELOAD <b>${(w.reload * (1 - UPGRADE.reload * lvl)).toFixed(1)}s</b></span><span>${w.auto ? 'FULL AUTO' : w.pellets > 1 ? 'PUMP / SEMI' : 'SEMI AUTO'}</span></div>
        <div class="up"><div class="pips">${Array.from({ length: MAX_UPGRADE }, (_, i) => `<i class="${i < lvl ? 'on' : ''}"></i>`).join('')}</div><small>UPGRADE LEVEL ${lvl} / ${MAX_UPGRADE} — each level: +6% damage, +8% magazine, −6% recoil, faster reload</small></div>
        <div class="wact"><button data-act="equip" data-arg="${w.id}" ${!un || eq ? 'disabled' : ''}>${eq ? 'EQUIPPED' : un ? 'EQUIP' : 'LOCKED'}</button>
        <button class="amberb" data-act="upgrade" data-arg="${w.id}" ${!un || maxed || p.tokens < cost ? 'disabled' : ''}>${maxed ? 'FULLY UPGRADED' : `UPGRADE — ${cost} TOKEN${cost > 1 ? 'S' : ''}`}</button></div></div>`;
    }).join('');
    return `<div class="m-panel wide">${this.head('WEAPON LOADOUT', 'You carry one weapon of each class. Tokens come from levels, achievements, daily challenges and legendary chests.')}
      <div class="tabs">${CLASSES.map((c, i) => `<button data-act="cls" data-arg="${c}" class="${c === this.cls ? 'on' : ''}"><kbd>${i + 1}</kbd>${CLASS_NAMES[c]}<small>${WEAPONS[p.loadout[c]].name}</small></button>`).join('')}<div class="tok"><b>${p.tokens}</b><small>UPGRADE TOKENS</small></div></div>
      <div class="scroll"><div class="wgrid">${cards}</div></div></div>`;
  }

  settings() {
    const s = this.game.prog.settings, p = this.game.prog.p, touch = this.game.input.touch, tog = (k, label, sub) => `<div class="orow"><label>${label}<small>${sub}</small></label><div class="seg"><button data-act="toggle" data-arg="${k}" class="${s[k] ? 'on' : ''}">${s[k] ? 'ON' : 'OFF'}</button></div></div>`;
    return `<div class="m-panel">${this.head('SETTINGS', 'Saved automatically on this device')}
      <div class="scroll">${this.diffRow()}
      <div class="orow"><label>${touch ? 'LOOK' : 'MOUSE'} SENSITIVITY<small>Scaled automatically when aiming down sights</small></label><div class="rng"><input type="range" min="0.2" max="3" step="0.05" value="${s.sens}" data-set="sens"><output data-out="sens">${s.sens.toFixed(2)}</output></div></div>
      <div class="orow"><label>FIELD OF VIEW<small>Vertical degrees</small></label><div class="rng"><input type="range" min="60" max="100" step="1" value="${s.fov}" data-set="fov"><output data-out="fov">${s.fov}°</output></div></div>
      <div class="orow"><label>MASTER VOLUME<small>${IOS ? 'No sound? Check the ring / silent switch on the side' : 'Weapons, ambience and interface'}</small></label><div class="rng"><input type="range" min="0" max="1" step="0.05" value="${s.volume}" data-set="volume"><output data-out="volume">${Math.round(s.volume * 100)}%</output></div></div>
      <div class="orow"><label>GRAPHICS QUALITY<small>Lower this if the frame rate drops</small></label>${this.seg('quality', Object.entries(QUALITY).map(([k, v]) => [k, v.label]), s.quality)}</div>
      ${tog('invertY', 'INVERT LOOK', 'Flip the vertical look axis')}${touch ? tog('aimAssist', 'AIM ASSIST', 'Touch screens: slows your aim over a target and leans towards it') : ''}${tog('showFps', 'FRAME RATE COUNTER', 'Show frames per second in the corner')}
      <div class="orow"><label>CALLSIGN<small>Shown on scoreboards and leaderboards</small></label><div class="rng"><input type="text" maxlength="14" value="${esc(p.name)}" data-set="name" spellcheck="false"></div></div>
      <div class="orow"><label>RESET PROGRESS<small>Erases level, unlocks, statistics and leaderboards</small></label><div class="seg"><button class="danger" data-act="reset">${this.confirmReset ? (touch ? 'TAP' : 'CLICK') + ' AGAIN TO CONFIRM' : 'RESET PROFILE'}</button></div></div>
      ${this.returnTo === 'pause' ? this.controls() : ''}</div></div>`;
  }

  // ---------------------------------------------------------------- online rooms
  mp() {
    const g = this.game, net = g.net, p = g.prog.p;
    const note = net.error ? `<div class="mp-note err">${esc(net.error)}</div>` : net.status ? `<div class="mp-note">${esc(net.status)}</div>` : '';
    return `<div class="m-panel">${this.head('MULTIPLAYER', 'One of you hosts a room, the others join it with a code')}
      <div class="scroll">${note}<div class="mp-two">
        <div class="card"><h4>HOST A ROOM</h4><p>You get a short code to share. Up to ${MAX_PLAYERS} players; bots fill the empty places.</p><button class="primary" data-act="mpHost" ${net.busy ? 'disabled' : ''}>HOST A ROOM</button></div>
        <div class="card"><h4>JOIN A ROOM</h4><p>Type the code the host gave you.</p><div class="mp-join"><input type="text" id="mp-code" maxlength="5" value="${esc(this.mpCode)}" data-set="mpcode" placeholder="CODE" autocomplete="off" autocorrect="off" autocapitalize="characters" spellcheck="false" enterkeyhint="go"><button class="primary" data-act="mpJoin" ${net.busy ? 'disabled' : ''}>JOIN</button></div></div></div>
      <div class="orow"><label>CALLSIGN<small>The name other players see</small></label><div class="rng"><input type="text" maxlength="14" value="${esc(p.name)}" data-set="name" spellcheck="false"></div></div>
      <div class="brief"><p>Computers, phones and tablets can all play in the same room. Players connect straight to the host's device, so the host should have the best connection of the group (a computer on Wi-Fi is ideal) and must keep the game open. Share a room code only with people you know.</p></div>
      </div></div>`;
  }

  lobby() {
    const g = this.game, net = g.net, c = net.cfg, host = net.isHost, tdm = c.mode === 'tdm', versus = tdm && c.teams === 'versus';
    if (!net.active) return this.mp();
    // the host picks from buttons; everyone else sees the choice
    const opt = (key, options) => (host ? `<div class="seg">${options.map(([v, label]) => `<button data-act="mpCfg" data-arg="${key}:${v}" class="${String(c[key]) === String(v) ? 'on' : ''}">${label}</button>`).join('')}</div>`
      : `<div class="mp-val">${(options.find(([v]) => String(v) === String(c[key])) || ['', ''])[1]}</div>`);
    const row = (label, sub, key, options) => `<div class="orow"><label>${label}<small>${sub}</small></label>${opt(key, options)}</div>`;
    const list = [...net.players.values()].map((pl) => `<div class="mp-pl ${!versus || pl.team === net.myTeam ? 'ally' : 'enemy'}"><b>${esc(pl.name)}</b>${pl.id === net.myId ? '<i>YOU</i>' : ''}${pl.id === 0 ? '<i>HOST</i>' : ''}<span>${versus ? SIDES[pl.team] : ''}</span></div>`).join('');
    return `<div class="m-panel wide">${this.head('ROOM ' + esc(net.code), host ? 'You are the host: start the match when everyone is in' : 'Waiting for the host to start the match')}
      <div class="scroll"><div class="two"><div>
        <div class="card"><h4>ROOM CODE <small>share it with your friends</small></h4><div class="bigcode">${esc(net.code)}</div>
          <div class="wact"><button data-act="mpCopy">${this.copied ? 'LINK COPIED' : 'COPY INVITE LINK'}</button>${typeof navigator.share === 'function' ? '<button class="amberb" data-act="mpShare">SHARE</button>' : ''}</div></div>
        <div class="card"><h4>PLAYERS <small>${net.players.size} / ${MAX_PLAYERS}</small></h4>${list}
          ${versus && !host ? '<div class="wact" style="margin-top:10px"><button data-act="mpTeam">SWITCH TEAM</button></div>' : ''}</div>
      </div><div>
        ${row('MODE', tdm ? 'Two teams, first to the kill limit' : 'Everyone against endless waves', 'mode', [['tdm', 'DEATHMATCH'], ['survival', 'SURVIVAL']])}
        ${tdm ? row('TEAMS', versus ? 'Players are split across both teams' : 'All players on one team, against bots', 'teams', [['versus', 'VERSUS'], ['coop', 'CO-OP']])
          + row('KILL LIMIT', 'Team kills needed to win', 'tdmKills', [[15, '15'], [30, '30'], [50, '50'], [75, '75']])
          + row('MATCH TIMER', 'Minutes before time is called', 'tdmTime', [[5, '5 MIN'], [10, '10 MIN'], [15, '15 MIN']])
          + row('TEAM SIZE', 'Per side; bots fill the empty places', 'tdmSize', [[4, '4 v 4'], [6, '6 v 6'], [8, '8 v 8']]) : ''}
        ${row('DIFFICULTY', 'How hard the bots fight, for everyone', 'difficulty', Object.entries(DIFFICULTY).map(([k, v]) => [k, v.label]))}
      </div></div></div>
      <footer class="mp-foot"><button data-act="mpLeave">${host ? 'CLOSE ROOM' : 'LEAVE ROOM'}</button>${host ? '<button class="primary" data-act="mpStart">START MATCH &#9654;</button>' : '<span class="mp-wait">Waiting for the host to start…</span>'}</footer></div>`;
  }

  stats() {
    const prog = this.game.prog, p = prog.p, s = p.stats, tile = (l, v) => `<div><small>${l}</small><b>${v}</b></div>`;
    const acc = s.shots ? Math.round(s.hits / s.shots * 100) + '%' : '—', done = ACHIEVEMENTS.filter((a) => p.achievements[a.id]).length;
    const lbS = p.boards.survival.map((r, i) => `<tr class="${r.you ? 'you' : ''}"><td>${i + 1}</td><td>${esc(r.name)}</td><td>${r.wave}</td><td>${r.kills}</td><td>${fmtTime(r.time)}</td></tr>`).join('');
    const lbT = p.boards.tdm.map((r, i) => `<tr class="${r.you ? 'you' : ''}"><td>${i + 1}</td><td>${esc(r.name)}</td><td>${num(r.score)}</td><td>${r.kills} / ${r.deaths}</td><td>${r.win ? 'WIN' : 'LOSS'}</td></tr>`).join('');
    return `<div class="m-panel wide">${this.head('PLAYER STATISTICS', 'Service record, achievements, daily challenges and local leaderboards')}
      <div class="scroll"><div class="two"><div>${this.opCard()}
      <div class="card"><h4>SERVICE RECORD</h4><div class="tiles six">${tile('KILLS', num(s.kills))}${tile('DEATHS', num(s.deaths))}${tile('K/D RATIO', s.deaths ? (s.kills / s.deaths).toFixed(2) : s.kills.toFixed(2))}${tile('HEADSHOTS', num(s.headshots))}${tile('ACCURACY', acc)}${tile('BEST STREAK', s.bestStreak)}
        ${tile('LONGEST KILL', s.longestKill + ' m')}${tile('EXPLOSIVE KILLS', s.explosiveKills)}${tile('CHESTS OPENED', s.chests)}${tile('LEGENDARY CHESTS', s.legendaryChests)}${tile('MED KITS USED', s.medkits)}${tile('TIME PLAYED', fmtLong(s.timePlayed))}
        ${tile('BEST WAVE', s.bestWave)}${tile('WAVES CLEARED', s.wavesCleared)}${tile('LONGEST RUN', fmtTime(s.longestSurvival))}${tile('TDM WINS', s.tdmWins)}${tile('TDM LOSSES', s.tdmLosses)}${tile('FLAWLESS WINS', s.flawlessWins)}</div></div>
      <div class="card"><h4>KILLS BY WEAPON CLASS</h4><div class="tiles five">${CLASSES.map((c) => tile(CLASS_NAMES[c], num(s['kills_' + c]))).join('')}</div></div>
      ${this.daily()}</div><div>
      <div class="card"><h4>LEADERBOARD — ENDLESS SURVIVAL</h4><table class="lb"><tr><th>#</th><th>OPERATOR</th><th>WAVE</th><th>KILLS</th><th>TIME</th></tr>${lbS}</table></div>
      <div class="card"><h4>LEADERBOARD — TEAM DEATHMATCH</h4><table class="lb"><tr><th>#</th><th>OPERATOR</th><th>SCORE</th><th>K / D</th><th>RESULT</th></tr>${lbT}</table></div>
      <div class="card"><h4>ACHIEVEMENTS <small>${done} / ${ACHIEVEMENTS.length} — +1 token each</small></h4><div class="ach">${ACHIEVEMENTS.map((a) => `<div class="${p.achievements[a.id] ? 'on' : ''}"><i>${p.achievements[a.id] ? '&#9733;' : '&#9734;'}</i><div><b>${a.name}</b><small>${a.desc}</small></div></div>`).join('')}</div></div>
      </div></div></div></div>`;
  }

  pause() {
    const g = this.game, m = g.mode, net = g.net;
    if (net.inMatch) { // online: this is a menu over a match that keeps running
      const first = net.waitingDeploy;
      return `<div class="m-pause"><small>ROOM ${esc(net.code)} — ${m && m.name === 'tdm' ? 'TEAM DEATHMATCH' : 'SURVIVAL CO-OP'}</small><h2>${first ? 'MATCH ON' : 'MENU'}</h2>
        <nav><button class="primary" data-act="resume">${first ? 'DEPLOY &#9654;' : 'RESUME'}</button><button data-act="go" data-arg="settings">SETTINGS &amp; CONTROLS</button><button data-act="quit">${net.isHost ? 'END MATCH &amp; CLOSE ROOM' : 'LEAVE ROOM'}</button></nav>
        <p>${first ? (g.input.touch ? 'Tap DEPLOY to enter the match.' : 'Click DEPLOY to enter the match.') : 'The match keeps running while this menu is open.'}</p></div>`;
    }
    return `<div class="m-pause"><small>${m && m.name === 'tdm' ? 'TEAM DEATHMATCH' : 'ENDLESS SURVIVAL'}</small><h2>PAUSED</h2>
      <nav><button class="primary" data-act="resume">RESUME</button><button data-act="go" data-arg="settings">SETTINGS &amp; CONTROLS</button><button data-act="restart">RESTART MATCH</button><button data-act="quit">QUIT TO MAIN MENU</button></nav>
      <p>${g.input.touch ? 'Tap RESUME to carry on.' : 'Click RESUME to recapture the mouse.'}</p></div>`;
  }

  results() {
    const r = this.data || {}, prog = this.game.prog, p = prog.p, tdm = r.mode === 'tdm', tile = (l, v, c = '') => `<div><small>${l}</small><b class="${c}">${v}</b></div>`;
    const title = tdm ? (r.win ? 'VICTORY' : r.draw ? 'DRAW' : 'DEFEAT') : `WAVE ${Math.max(1, r.wave)} REACHED`;
    const sub = tdm ? `${TEAM_NAMES.ally} ${r.allyScore} — ${r.enemyScore} ${TEAM_NAMES.enemy}` : `Survived ${fmtTime(r.time)} against ${r.kills} hostiles`;
    const extras = [];
    if (r.level > r.levelBefore) extras.push(`<div class="ex lvl"><b>LEVEL UP</b> ${r.levelBefore} &#9654; ${r.level}</div>`);
    for (const u of r.unlocks || []) extras.push(`<div class="ex"><b>WEAPON UNLOCKED</b> ${esc(u)}</div>`);
    for (const a of r.newAchievements || []) extras.push(`<div class="ex"><b>ACHIEVEMENT</b> ${esc(a.name)}</div>`);
    for (const c of r.doneChallenges || []) extras.push(`<div class="ex"><b>DAILY CHALLENGE</b> ${esc(c.text)}</div>`);
    const board = tdm ? p.boards.tdm.slice(0, 6).map((x, i) => `<tr class="${x.you ? 'you' : ''}"><td>${i + 1}</td><td>${esc(x.name)}</td><td>${num(x.score)}</td><td>${x.kills} / ${x.deaths}</td></tr>`).join('')
      : p.boards.survival.slice(0, 6).map((x, i) => `<tr class="${x.you ? 'you' : ''}"><td>${i + 1}</td><td>${esc(x.name)}</td><td>WAVE ${x.wave}</td><td>${x.kills} kills</td></tr>`).join('');
    return `<div class="m-results ${tdm ? (r.win ? 'win' : 'lose') : 'surv'}"><small>${tdm ? 'TEAM DEATHMATCH' : 'ENDLESS SURVIVAL'} — MISSION REPORT</small><h1>${title}</h1><p class="sub">${sub}</p>
      <div class="tiles seven">${tile('KILLS', r.kills || 0)}${tdm ? tile('DEATHS', r.deaths || 0) : tile('TIME', fmtTime(r.time || 0))}${tile('HEADSHOTS', r.headshots || 0)}${tile('ACCURACY', (r.accuracy || 0) + '%')}${tile('BEST STREAK', r.bestStreak || 0)}${tile('CHESTS', r.chests || 0)}${tile('XP EARNED', '+' + num(r.xp || 0), 'amber')}</div>
      <div class="two"><div class="card"><h4>OPERATOR PROGRESS</h4><div class="lvrow"><b>LV ${r.level}</b><div class="bar xp"><i style="width:${((r.progress || 0) * 100).toFixed(1)}%"></i></div><b>${r.level >= MAX_LEVEL ? 'MAX' : 'LV ' + (r.level + 1)}</b></div>
        <small>${p.tokens} upgrade token${p.tokens === 1 ? '' : 's'} available — spend them in Weapon Loadout</small>${extras.join('') || '<div class="ex dim">Keep fighting to unlock weapons and achievements.</div>'}</div>
      <div class="card"><h4>LOCAL LEADERBOARD</h4><table class="lb">${board}</table></div></div>
      <nav class="rownav">${this.game.net.active ? `<button class="primary" data-act="lobby">BACK TO THE ROOM &#9654;</button><button data-act="mpLeave">LEAVE ROOM</button>`
        : `<button class="primary" data-act="deploy" data-arg="${tdm ? 'tdm' : 'survival'}">PLAY AGAIN &#9654;</button><button data-act="go" data-arg="loadout">WEAPON LOADOUT</button><button data-act="back">MAIN MENU</button>`}</nav></div>`;
  }
}
