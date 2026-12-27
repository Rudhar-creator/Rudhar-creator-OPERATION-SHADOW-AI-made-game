// In-game HUD (DOM): vitals, weapon + ammo, crosshair, hit markers, damage direction, radar,
// kill feed, loot + XP notifications, mode status and the scoreboard.
import { CLASSES, CLASS_NAMES, TEAM_NAMES, STREAKS, RARITY, PLAYER, AMMO } from '../config.js';

const ROMAN = ['I', 'II', 'III', 'IV'];
const SHORT = { ar: 'AR', smg: 'SMG', shotgun: 'SG', sniper: 'SR', pistol: 'PST' };
const fmtTime = (s) => { s = Math.max(0, Math.floor(s)); return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`; };
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export class Hud {
  constructor(game) {
    this.game = game; const root = this.root = document.getElementById('hud');
    root.innerHTML = `
      <div class="h-vig" id="h-vig"></div><div class="h-flash" id="h-flash"></div><div class="h-over" id="h-over"></div>
      <div class="h-scope hidden" id="h-scope"><div class="hole"></div><i class="sx"></i><i class="sy"></i></div>
      <div class="h-radar"><canvas id="h-radar" width="180" height="180"></canvas><span class="rl">RADAR</span><span class="ru hidden" id="h-uav">UAV ONLINE</span></div>
      <div class="h-top" id="h-top"></div>
      <div class="h-feed" id="h-feed"></div>
      <div class="h-cross" id="h-cross"><i></i><i></i><i></i><i></i><b></b></div>
      <div class="h-hit" id="h-hit"><i></i><i></i><i></i><i></i></div>
      <div class="h-dmg" id="h-dmg"></div>
      <div class="h-prompt hidden" id="h-prompt"><kbd>E</kbd><span></span></div>
      <div class="h-hint" id="h-hint"></div>
      <div class="h-ann" id="h-ann"><div class="t"></div><div class="s"></div></div>
      <div class="h-loot" id="h-loot"></div>
      <div class="h-xp" id="h-xp"></div>
      <div class="h-toasts" id="h-toasts"></div>
      <div class="h-medbar hidden" id="h-medbar"><span>APPLYING MED KIT</span><div><i></i></div></div>
      <div class="h-vitals">
        <div class="row"><span class="ico hpi">+</span><div class="bar hp"><i id="h-hp"></i></div><b id="h-hpn">100</b></div>
        <div class="row"><span class="ico ari">&#9670;</span><div class="bar ar"><i id="h-ar"></i></div><b id="h-arn">0</b></div>
        <div class="equip"><span><kbd>Q</kbd> MED KIT <b id="h-med">1</b></span><span><kbd>G</kbd> FRAG <b id="h-gren">2</b></span></div>
      </div>
      <div class="h-weapon">
        <div class="wstate" id="h-wstate"></div>
        <div class="ammo"><b id="h-mag">30</b><span>/</span><i id="h-res">120</i></div>
        <div class="wname"><span id="h-wname"></span><em id="h-wtier"></em></div>
        <div class="slots" id="h-slots"></div>
      </div>
      <div class="h-bottom"><div class="streak" id="h-streak"></div><div class="lvl"><span id="h-lvl"></span><div class="bar xp"><i id="h-xpbar"></i></div></div></div>
      <div class="h-board hidden" id="h-board"></div>
      <div class="h-dead hidden" id="h-dead"><div class="t">YOU DIED</div><div class="s" id="h-deads"></div></div>
      <div class="h-fps hidden" id="h-fps"></div>`;
    const $ = (id) => document.getElementById(id);
    this.el = {}; for (const id of ['vig', 'flash', 'over', 'scope', 'uav', 'top', 'feed', 'cross', 'hit', 'dmg', 'prompt', 'hint', 'ann', 'loot', 'xp', 'toasts', 'medbar', 'hp', 'hpn', 'ar', 'arn', 'med', 'gren', 'wstate', 'mag', 'res', 'wname', 'wtier', 'slots', 'streak', 'lvl', 'xpbar', 'board', 'dead', 'deads', 'fps']) this.el[id] = $('h-' + id);
    this.radar = $('h-radar').getContext('2d'); this.cache = {};
    this.crossLines = this.el.cross.querySelectorAll('i');
    this.hintT = 0; this.annT = 0; this.flashA = 0; this.radarT = 0; this.boardT = 0; this.promptText = null; this.promptColor = '';
    this.dmg = []; this.fpsT = 0; this.fpsN = 0; this.scope = false; this.topKey = '';
  }

  set(id, value, prop = 'textContent') { const k = id + prop; if (this.cache[k] === value) return; this.cache[k] = value; this.el[id][prop] = value; }
  style(id, prop, value) { const k = id + '$' + prop; if (this.cache[k] === value) return; this.cache[k] = value; this.el[id].style[prop] = value; }
  toggle(id, cls, on) { const k = id + '.' + cls; if (this.cache[k] === on) return; this.cache[k] = on; this.el[id].classList.toggle(cls, on); }

  show(mode) {
    this.root.classList.remove('hidden'); this.mode = mode; this.cache = {}; this.topKey = '';
    for (const id of ['feed', 'loot', 'xp', 'toasts', 'dmg']) this.el[id].innerHTML = '';
    this.dmg.length = 0; this.el.dead.classList.add('hidden'); this.el.board.classList.add('hidden'); this.annT = 0; this.el.ann.classList.remove('on'); this.hintT = 0; this.el.hint.classList.remove('on');
    this.el.top.className = 'h-top ' + mode.name; this.flashA = 0; this.setScope(false);
    this.el.fps.classList.toggle('hidden', !this.game.prog.settings.showFps);
  }
  hide() { this.root.classList.add('hidden'); this.setScope(false); }

  // ---- event style notifications ----
  beginFrame() { this.promptText = null; }
  prompt(text, color) { this.promptText = text; this.promptColor = color; }
  hint(text) { this.el.hint.textContent = text; this.el.hint.classList.add('on'); this.hintT = 2.4; }
  setScope(on) { if (this.scope === on) return; this.scope = on; this.el.scope.classList.toggle('hidden', !on); }
  hitmarker(head, killed) { const e = this.el.hit; e.className = 'h-hit'; void e.offsetWidth; e.className = 'h-hit on' + (head ? ' head' : '') + (killed ? ' kill' : ''); }
  damageFrom(pos, amount) {
    this.flashA = Math.min(0.75, this.flashA + 0.18 + amount / 90);
    if (!pos) return;
    let d = this.dmg.find((x) => Math.hypot(x.x - pos.x, x.z - pos.z) < 3);
    if (!d) { if (this.dmg.length >= 5) { const old = this.dmg.shift(); old.el.remove(); } const el = document.createElement('i'); this.el.dmg.appendChild(el); d = { el }; this.dmg.push(d); }
    d.x = pos.x; d.z = pos.z; d.t = 1.3;
  }
  _push(listId, html, cls, life, max) {
    const list = this.el[listId], el = document.createElement('div'); el.className = cls; el.innerHTML = html; list.appendChild(el);
    while (list.children.length > max) list.firstChild.remove();
    setTimeout(() => el.classList.add('out'), life * 1000); setTimeout(() => el.remove(), life * 1000 + 450);
    return el;
  }
  loot(text, color = '#d8e2ea') { const el = this._push('loot', `<i style="background:${color}"></i><span>${esc(text)}</span>`, 'li', 3.2, 7); el.style.color = color; }
  xp(amount, reason) { this._push('xp', `<b>+${amount}</b> ${esc(reason || '')}`, 'xi', 1.9, 5); }
  toast(title, sub) { this._push('toasts', `<small>${esc(title)}</small><b>${esc(sub)}</b>`, 'ti', 4.5, 3); this.game.audio.levelUp(); }
  announce(title, sub = '', color = '#ffb020', dur = 3) {
    const a = this.el.ann; a.querySelector('.t').textContent = title; a.querySelector('.s').textContent = sub; a.style.setProperty('--c', color);
    a.classList.remove('on'); void a.offsetWidth; a.classList.add('on'); this.annT = dur;
  }
  feed(killer, victim, info) {
    const nm = (c) => (c.isPlayer ? 'YOU' : esc(c.name)), cl = (c) => (c.team === 'ally' ? 'ally' : 'enemy') + (c.isPlayer ? ' you' : '');
    const w = info && info.weapon ? esc(info.weapon) : 'KILLED';
    const html = killer ? `<span class="${cl(killer)}">${nm(killer)}</span><em>${info.head ? '&#9678; ' : ''}${w}</em><span class="${cl(victim)}">${nm(victim)}</span>`
      : `<span class="${cl(victim)}">${nm(victim)}</span><em>${w}</em>`;
    this._push('feed', html, 'kf' + ((killer && killer.isPlayer) || victim.isPlayer ? ' mine' : ''), 5.5, 6);
  }
  died(killer) {
    this.el.dead.classList.remove('hidden'); this.killerName = killer ? killer.name : null;
    this.el.dead.querySelector('.t').textContent = this.mode && this.mode.name === 'survival' ? 'K.I.A.' : 'YOU DIED';
  }
  respawned() { this.el.dead.classList.add('hidden'); this.flashA = 0; }

  // ---- per-frame ----
  update(dt) {
    const g = this.game, p = g.player, w = g.weapons, s = w.cur, mode = g.mode, set = g.prog.settings;
    // vitals
    const hp = Math.max(0, Math.ceil(p.hp)), ar = Math.round(p.armor);
    this.set('hpn', hp); this.style('hp', 'width', (hp / p.maxHp * 100).toFixed(0) + '%'); this.toggle('hp', 'low', hp <= 35);
    this.set('arn', ar); this.style('ar', 'width', (ar / PLAYER.armor * 100).toFixed(0) + '%');
    this.set('med', p.medkits); this.set('gren', p.grenades);
    this.toggle('medbar', 'hidden', !(p.usingMedkit > 0));
    if (p.usingMedkit > 0) this.el.medbar.querySelector('i').style.width = ((1 - p.usingMedkit / PLAYER.medkitTime) * 100).toFixed(0) + '%';
    // weapon
    const res = w.reserve[s.cls];
    this.set('mag', s.mag); this.set('res', res); this.set('wname', s.def.name); this.set('wtier', 'MK ' + ROMAN[s.tier]);
    this.toggle('mag', 'low', s.mag <= Math.ceil(s.stats.mag * 0.25));
    this.set('wstate', w.reloading ? 'RELOADING' : s.mag === 0 && res === 0 ? 'NO AMMO — FIND A CHEST' : s.mag <= Math.ceil(s.stats.mag * 0.25) && res > 0 ? (g.input.touch ? 'LOW AMMO — RELOAD' : 'LOW AMMO — [R] RELOAD') : g.overdrive > 0 ? 'OVERDRIVE ×2 DAMAGE' : '');
    let key = '' + w.index; for (const sl of w.slots) key += '|' + sl.mag + ',' + w.reserve[sl.cls] + ',' + sl.tier;
    if (key !== this.slotKey) {
      this.slotKey = key;
      this.el.slots.innerHTML = w.slots.map((sl, i) => `<div class="sl${i === w.index ? ' on' : ''}${sl.mag + w.reserve[sl.cls] === 0 ? ' empty' : ''}"><kbd>${i + 1}</kbd><span>${SHORT[sl.cls]}</span><b>${sl.mag + w.reserve[sl.cls]}</b></div>`).join('');
    }
    // crosshair
    const pxDeg = (window.innerHeight / 2) / Math.tan(g.gfx.camera.fov * Math.PI / 360) * 0.01746;
    const gap = Math.round(4 + w.spreadNow() * pxDeg), hide = w.ads > 0.55 || !p.alive || p.sprinting && w.sprintT > 0.6;
    this.toggle('cross', 'off', hide);
    if (!hide && gap !== this.gap) { this.gap = gap; const L = this.crossLines; L[0].style.transform = `translate(-50%, ${-gap - 9}px)`; L[1].style.transform = `translate(-50%, ${gap}px)`; L[2].style.transform = `translate(${-gap - 9}px, -50%)`; L[3].style.transform = `translate(${gap}px, -50%)`; }
    // prompt / hint / announcements
    this.toggle('prompt', 'hidden', !this.promptText);
    if (this.promptText) { const k = this.promptText + this.promptColor; if (k !== this.promptKey) { this.promptKey = k; this.el.prompt.lastChild.textContent = this.promptText; this.el.prompt.style.setProperty('--c', this.promptColor); } }
    if (this.hintT > 0) { this.hintT -= dt; if (this.hintT <= 0) this.el.hint.classList.remove('on'); }
    if (this.annT > 0) { this.annT -= dt; if (this.annT <= 0) this.el.ann.classList.remove('on'); }
    // damage feedback
    this.flashA = Math.max(0, this.flashA - dt * 1.6); this.style('flash', 'opacity', this.flashA.toFixed(2));
    this.style('vig', 'opacity', (hp < 50 && p.alive ? (1 - hp / 50) * 0.9 : p.alive ? 0 : 1).toFixed(2));
    this.style('over', 'opacity', g.overdrive > 0 ? '1' : '0');
    for (let i = this.dmg.length - 1; i >= 0; i--) {
      const d = this.dmg[i]; d.t -= dt; if (d.t <= 0) { d.el.remove(); this.dmg.splice(i, 1); continue; }
      const dx = d.x - p.pos.x, dz = d.z - p.pos.z, sy = Math.sin(p.yaw), cy = Math.cos(p.yaw);
      const ang = Math.atan2(dx * cy - dz * sy, -dx * sy - dz * cy);
      d.el.style.transform = `rotate(${ang.toFixed(3)}rad)`; d.el.style.opacity = Math.min(1, d.t * 1.5).toFixed(2);
    }
    // streak + level
    const next = STREAKS.find((x) => x.at > p.streak);
    this.set('streak', `<b>${p.kills}</b> KILLS<span class="sep"></span><b>${p.streak}</b> STREAK${next ? `<span class="sep"></span><em>${next.name} AT ${next.at}</em>` : ''}`, 'innerHTML');
    this.set('lvl', 'LV ' + g.prog.p.level); this.style('xpbar', 'width', (g.prog.levelProgress() * 100).toFixed(1) + '%');
    this.toggle('uav', 'hidden', !(g.ai.uav > 1));
    // mode status
    if (mode) this._top(mode);
    if (!p.alive && mode && mode.name === 'tdm') this.set('deads', `${this.killerName ? 'KILLED BY ' + this.killerName.toUpperCase() + ' — ' : ''}RESPAWNING IN ${Math.max(1, Math.ceil(mode.respawnT))}`);
    else if (!p.alive) this.set('deads', g.net.inMatch ? 'BACK IN THE FIGHT WHEN THE WAVE IS CLEARED' : 'MISSION OVER');
    if (g.net.lag && this.hintT < 0.4) this.hint('NO SIGNAL FROM THE HOST…');
    // scoreboard (hold Tab)
    const board = g.input.down('Tab');
    this.toggle('board', 'hidden', !board);
    if (board) { this.boardT -= dt; if (this.boardT <= 0) { this.boardT = 0.4; this.el.board.innerHTML = this._board(mode); } } else this.boardT = 0;
    // radar at 20 Hz
    this.radarT -= dt; if (this.radarT <= 0) { this.radarT = 0.05; this._radar(); }
    if (set.showFps) { this.fpsT += dt; this.fpsN++; if (this.fpsT >= 0.5) { this.set('fps', Math.round(this.fpsN / this.fpsT) + ' FPS'); this.fpsT = 0; this.fpsN = 0; } }
  }

  _top(mode) {
    let key, html;
    if (mode.name === 'tdm') {
      const a = mode.score.ally, b = mode.score.enemy, t = fmtTime(mode.timeLeft); key = a + '|' + b + '|' + t;
      if (key === this.topKey) return;
      html = `<div class="team ally"><span>${TEAM_NAMES.ally}</span><b>${a}</b><div class="tb"><i style="width:${Math.min(100, a / mode.limit * 100)}%"></i></div></div>
        <div class="clock">${t}<small>FIRST TO ${mode.limit}</small></div>
        <div class="team enemy"><b>${b}</b><span>${TEAM_NAMES.enemy}</span><div class="tb"><i style="width:${Math.min(100, b / mode.limit * 100)}%"></i></div></div>`;
    } else {
      const inter = mode.state === 'intermission', left = mode.remaining(), t = fmtTime(mode.elapsed);
      key = mode.wave + '|' + (inter ? 'i' + Math.ceil(mode.timer) : left) + '|' + t + '|' + mode.kills;
      if (key === this.topKey) return;
      html = `<div class="cell"><small>WAVE</small><b>${Math.max(1, mode.wave)}</b></div>
        <div class="cell wide"><small>${inter ? 'NEXT WAVE IN' : 'HOSTILES LEFT'}</small><b class="${inter ? 'amber' : 'red'}">${inter ? Math.ceil(mode.timer) : left}</b></div>
        <div class="cell"><small>KILLS</small><b>${mode.kills}</b></div><div class="cell"><small>TIME</small><b>${t}</b></div>`;
    }
    this.topKey = key; this.el.top.innerHTML = html;
  }

  _board(mode) {
    const g = this.game, p = g.player, m = g.prog.match || {};
    if (mode && mode.name === 'tdm') {
      const rows = mode.scoreboard(), tbl = (team) => `<div class="tm ${team}"><h3>${TEAM_NAMES[team]} <b>${mode.score[team]}</b></h3><table><tr><th>OPERATOR</th><th>K</th><th>D</th><th>SCORE</th></tr>${rows[team].map((r) => `<tr class="${r.you ? 'you' : ''}${r.alive ? '' : ' dead'}"><td>${esc(r.name)}</td><td>${r.kills}</td><td>${r.deaths}</td><td>${r.score}</td></tr>`).join('')}</table></div>`;
      return `<h2>TEAM DEATHMATCH <small>FIRST TO ${mode.limit} — ${fmtTime(mode.timeLeft)} LEFT</small></h2><div class="cols">${tbl('ally')}${tbl('enemy')}</div>`;
    }
    const acc = m.shots ? Math.round(m.hits / m.shots * 100) : 0;
    return `<h2>ENDLESS SURVIVAL <small>WAVE ${Math.max(1, mode ? mode.wave : 1)}</small></h2><div class="grid">
      <div><small>KILLS</small><b>${p.kills}</b></div><div><small>HEADSHOTS</small><b>${p.headshots}</b></div><div><small>ACCURACY</small><b>${acc}%</b></div>
      <div><small>SCORE</small><b>${p.score}</b></div><div><small>CHESTS</small><b>${m.chests || 0}</b></div><div><small>TIME</small><b>${fmtTime(mode ? mode.elapsed : 0)}</b></div></div>`;
  }

  _radar() {
    const g = this.game, p = g.player, c = this.radar, S = 180, R = S / 2, ppm = 1.9, map = g.map, bd = map.world.bounds, uav = g.ai.uav > 0, now = g.ai.time;
    c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, S, S);
    c.save(); c.beginPath(); c.arc(R, R, R - 2, 0, 7); c.clip();
    c.fillStyle = 'rgba(8,12,16,0.78)'; c.fillRect(0, 0, S, S);
    c.translate(R, R); c.rotate(p.yaw); c.scale(ppm, ppm); c.translate(-p.pos.x, -p.pos.z);
    c.globalAlpha = 0.85; c.drawImage(map.minimap, bd.minX, bd.minZ, bd.maxX - bd.minX, bd.maxZ - bd.minZ); c.globalAlpha = 1;
    for (const ch of g.chests.list) { if (ch.opened) continue; c.fillStyle = RARITY[ch.rarity].css; c.fillRect(ch.spot.x - 0.9, ch.spot.z - 0.9, 1.8, 1.8); }
    for (const s of g.ai.soldiers) {
      if (s.free || !s.alive) continue;
      if (s.team === 'enemy' && !(uav || now - s.shotT < 2.5)) continue;
      c.fillStyle = s.team === 'ally' ? '#3aa8ff' : '#ff3a2a'; c.beginPath(); c.arc(s.pos.x, s.pos.z, s.team === 'ally' ? 1.5 : 1.8, 0, 7); c.fill();
    }
    c.restore();
    c.fillStyle = '#fff'; c.beginPath(); c.moveTo(R, R - 7); c.lineTo(R + 5, R + 5); c.lineTo(R, R + 2); c.lineTo(R - 5, R + 5); c.closePath(); c.fill();
    c.strokeStyle = 'rgba(255,176,32,0.55)'; c.lineWidth = 2; c.beginPath(); c.arc(R, R, R - 2, 0, 7); c.stroke();
  }
}
