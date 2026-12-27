// On-screen controls for phones and tablets: a move stick that appears under the left thumb, drag-to-look everywhere
// else, and buttons for what the keyboard and mouse normally do. Everything is written into core/input.js, so the game
// itself cannot tell the two apart.
//   The controls show only while a match is running and the last press came from a finger or pen; a mouse press hides
//   them again. A phone held upright is asked to turn sideways (the layout needs the width).
const LOOK = 2.3;       // finger travel counts this many times a mouse's (in CSS pixels)
const LOOK_Y = 0.8;     // looking up and down is a little slower than turning
const STICK_R = 1.25;   // stick travel, in button units (--u)
const DEAD = 0.14;      // stick dead zone, as a fraction of its travel
const SPRINT = 0.93;    // stick pushed this far, and mostly forward, means sprint
const STICK_ZONE = [0.42, 0.26]; // the stick starts in the left 42 % of the screen, below the top 26 %
const TAP_MS = 350, TAP_PX = 12; // a touch this short and this still is a tap on the HUD under it, not a drag

const BUTTONS = [['fire', 'FIRE'], ['ads', 'AIM'], ['reload', 'RELOAD'], ['use', 'OPEN'], ['jump', 'JUMP'], ['crouch', 'CROUCH'],
  ['grenade', 'FRAG<b id="t-gren">0</b>'], ['medkit', 'MED<b id="t-med">0</b>'], ['pause', '<i></i><i></i>']];
const KEY = { jump: 'Space', crouch: 'KeyC', reload: 'KeyR', use: 'KeyE', grenade: 'KeyG', medkit: 'KeyQ' };
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const quiet = (promise) => { if (promise && promise.catch) promise.catch(() => {}); };

export class TouchControls {
  constructor(game) {
    this.game = game; this.input = game.input; this.root = document.getElementById('touch'); this.rotate = document.getElementById('rotate');
    this.ptr = new Map();        // pointerId -> { kind: 'btn' | 'stick' | 'look', ... }
    this.stickId = null; this.mag = 0; this.sprint = false; this.rim = false; this.shown = false; this.upright = false; this.u = 44; this.grace = 0; this.cache = {};
    this.canLock = typeof game.input.canvas.requestPointerLock === 'function';
    // (class "tbtn", not "tb": the HUD's team score bars already use that name)
    this.root.innerHTML = '<div class="t-stick" id="t-stick"><i></i></div><div class="t-tip move" id="t-tipm">DRAG TO MOVE</div><div class="t-tip look" id="t-tipl">DRAG TO LOOK</div>'
      + BUTTONS.map(([name, label]) => `<div class="tbtn ${name}" data-tb="${name}">${label}</div>`).join('');
    const $ = (id) => document.getElementById(id);
    this.stick = $('t-stick'); this.knob = this.stick.firstChild; this.tips = { move: $('t-tipm'), look: $('t-tipl') };
    this.el = { gren: $('t-gren'), med: $('t-med') };
    for (const [name] of BUTTONS) this.el[name] = this.root.querySelector(`[data-tb="${name}"]`);
    this.weaponEl = document.querySelector('.h-weapon');
    document.body.classList.toggle('touch', this.input.touch);

    // whichever the player used last decides: finger or pen -> touch controls, mouse -> pointer lock
    window.addEventListener('pointerdown', (e) => { if (e.pointerType === 'touch' || e.pointerType === 'pen') this.setMode(true); else if (e.pointerType === 'mouse') this.setMode(false); }, true);
    this.root.addEventListener('pointerdown', (e) => this.down(e));
    // (on window: a finger that slides off its button still reports here)
    window.addEventListener('pointermove', (e) => this.move(e));
    window.addEventListener('pointerup', (e) => this.up(e));
    window.addEventListener('pointercancel', (e) => this.up(e));
    // no scrolling, zooming, text selection or made-up mouse clicks from touches on the controls
    for (const type of ['touchstart', 'touchmove', 'touchend', 'touchcancel']) this.root.addEventListener(type, (e) => { if (e.cancelable) e.preventDefault(); }, { passive: false });
    document.addEventListener('gesturestart', (e) => e.preventDefault()); // pinch zoom on iOS
    // the turn-sideways screen is never a dead end: its button leaves the match, a tap anywhere else asks for landscape again
    this.rotate.addEventListener('click', (e) => { if (e.target.closest('button')) game.quitToMenu(); else this.fullscreen(); });
    document.addEventListener('visibilitychange', () => {
      const ctx = game.audio.ctx;
      if (document.hidden) {
        if (this.input.touch && game.state === 'playing') game.pause();
        // (not during an online match, nor on a computer with a room open: those carry on in the background, and a silent page is slowed to a crawl by the browser)
        if (ctx && ctx.state === 'running' && !(game.net.inMatch || (game.net.active && !this.input.touch))) quiet(ctx.suspend()); // or a phone keeps humming from the pocket
      } else if (ctx && ctx.state !== 'running') quiet(ctx.resume());
    });
    window.addEventListener('resize', () => this.layout());
    this.layout();
  }

  // Sizes follow the screen: --u is one button unit, --hs scales the HUD panels (style.css, body.touch).
  layout() {
    const w = window.innerWidth, h = window.innerHeight, root = document.documentElement.style;
    this.u = clamp(Math.min(h * 0.117, w * 0.07), 36, 64);
    root.setProperty('--u', this.u.toFixed(1) + 'px'); root.setProperty('--hs', clamp(Math.min(h / 600, w / 1150), 0.6, 1).toFixed(3));
    if (this.stickId === null) this.restStick();
  }
  restStick() { this.stick.style.left = (this.u * 2.5).toFixed(0) + 'px'; this.stick.style.top = (window.innerHeight - this.u * 2.3).toFixed(0) + 'px'; this.knob.style.transform = ''; }

  setMode(touch) {
    const inp = this.input;
    if (touch === inp.touch || (!touch && !this.canLock)) return; // (no pointer lock here: a mouse could not play anyway)
    this.release(); inp.setTouch(touch); document.body.classList.toggle('touch', touch);
    if (this.game.state === 'playing') this.game.pause(); // the pause menu re-enters play the right way for the new device
  }

  /** Full screen and landscape where the browser allows it. Call from a tap (DEPLOY, RESUME). */
  fullscreen() {
    // not on iPhone or iPad: there is no full screen on iPhone, and on iPad a downward drag leaves it, which drag-to-look would do all the time
    const ios = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const el = document.documentElement;
    if (!this.input.touch || ios || document.fullscreenElement || !el.requestFullscreen) return;
    this.grace = performance.now() + 1500; // the screen needs a moment to turn: do not ask for landscape meanwhile
    try {
      quiet(el.requestFullscreen({ navigationUI: 'hide' }).then(() => { const o = screen.orientation; if (o && o.lock) quiet(o.lock('landscape')); }));
    } catch (e) { /* not allowed: play in the page */ }
  }

  // ------------------------------------------------------------ pointers
  down(e) {
    if (e.pointerType === 'mouse' || !this.shown || this.ptr.has(e.pointerId)) return;
    if (e.cancelable) e.preventDefault();
    const inp = this.input, x = e.clientX, y = e.clientY;
    const el = e.target && e.target.closest ? e.target.closest('[data-tb]') : null;
    if (!el) { this.adopt(e.pointerId, x, y, true); return; }
    const name = el.dataset.tb; el.classList.add('down');
    // the fire thumb can keep aiming: it also drags the view
    this.ptr.set(e.pointerId, { kind: 'btn', name, el, x, y, look: name === 'fire' });
    if (name === 'fire') { inp.buttons[0] = true; inp.pressedButtons[0] = true; }
    else if (name === 'ads') inp.buttons[2] = !inp.buttons[2];
    else if (name === 'pause') this.game.pause();
    else inp.pressedKeys.add(KEY[name]);
  }

  // A finger that is not on a button: the first one in the lower left drives the stick, any other looks around.
  // The stick's centre is wherever the thumb lands (never moved away from it, or the player would walk at once).
  adopt(id, x, y, fresh) {
    const p = { kind: 'look', look: true, x, y, x0: x, y0: y, t0: fresh ? performance.now() : -1e9 };
    if (this.stickId === null && x < window.innerWidth * STICK_ZONE[0] && y > window.innerHeight * STICK_ZONE[1]) {
      p.kind = 'stick'; p.look = false; p.cx = x; p.cy = y; this.stickId = id; this.stick.classList.add('on'); this.tip('move');
    }
    this.ptr.set(id, p);
    if (p.kind === 'stick') this.moveStick(p, x, y);
  }

  move(e) {
    const p = this.ptr.get(e.pointerId);
    if (!p) { // a finger that stayed on the glass through a pause: pick it up again
      if (this.shown && (e.pointerType === 'touch' || e.pointerType === 'pen') && (e.buttons & 1)) this.adopt(e.pointerId, e.clientX, e.clientY, false);
      return;
    }
    if (p.kind === 'stick') { this.moveStick(p, e.clientX, e.clientY); return; }
    if (!p.look) return;
    const dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY;
    this.input.dx += dx * LOOK; this.input.dy += dy * LOOK * LOOK_Y;
    if (p.kind === 'look' && (dx || dy)) this.tip('look');
  }

  up(e) {
    // phones suspend sound when the page loses focus; lifting a finger is the event browsers accept for waking it
    const audio = this.game.audio; if (this.shown && audio.ctx && audio.ctx.state !== 'running') { try { quiet(audio.ctx.resume()); } catch (err) { /* stays silent */ } }
    const p = this.ptr.get(e.pointerId); if (!p) return;
    this.ptr.delete(e.pointerId);
    if (p.kind === 'btn') { p.el.classList.remove('down'); if (p.name === 'fire') this.input.buttons[0] = false; return; }
    if (p.kind === 'stick') this.endStick();
    // a short, still touch is a tap on whatever part of the HUD is under it
    if (e.type === 'pointerup' && performance.now() - p.t0 < TAP_MS && Math.hypot(e.clientX - p.x0, e.clientY - p.y0) < TAP_PX) this.hudTap(p.x0, p.y0);
  }

  moveStick(p, x, y) {
    const r = this.u * STICK_R; let vx = (x - p.cx) / r, vy = (y - p.cy) / r; const m = Math.hypot(vx, vy);
    if (m > 1) { vx /= m; vy /= m; p.cx = x - vx * r; p.cy = y - vy * r; } // past the rim the base follows the thumb, so turning back responds at once
    const mm = Math.min(1, m), k = mm < DEAD ? 0 : (mm - DEAD) / (1 - DEAD) / mm; // dead zone, then rescaled to reach full speed
    this.input.moveX = vx * k; this.input.moveY = -vy * k; this.mag = mm;
    this.stick.style.left = p.cx.toFixed(0) + 'px'; this.stick.style.top = p.cy.toFixed(0) + 'px';
    this.knob.style.transform = `translate(${(vx * r).toFixed(1)}px, ${(vy * r).toFixed(1)}px)`;
  }
  endStick() { this.stickId = null; this.mag = 0; this.input.moveX = this.input.moveY = 0; this.stick.classList.remove('on'); this.restStick(); }

  // Parts of the HUD double as buttons: the chest prompt, the weapon panel and the score at the top.
  hudTap(x, y) {
    const inp = this.input, hud = this.game.hud.el;
    const hit = (el, pad = 8) => { if (!el || el.classList.contains('hidden')) return false; const r = el.getBoundingClientRect(); return r.width > 0 && x >= r.left - pad && x <= r.right + pad && y >= r.top - pad && y <= r.bottom + pad; };
    if (inp.keys.has('Tab')) { inp.keys.delete('Tab'); return true; }                      // any tap closes the scoreboard
    if (hit(hud.prompt)) { inp.pressedKeys.add('KeyE'); return true; }
    if (hit(this.weaponEl, 6)) {
      const slots = hud.slots.children;
      if (slots.length && y > hud.slots.getBoundingClientRect().top - 10) {                // on or just above the slot row: the slot under the finger
        let best = 0, bd = 1e9; // (the slots are small on a phone: go by the nearest one sideways)
        for (let i = 0; i < slots.length; i++) { const r = slots[i].getBoundingClientRect(), d = Math.abs(x - (r.left + r.right) / 2); if (d < bd) { bd = d; best = i; } }
        inp.pressedKeys.add('Digit' + (best + 1));
      } else inp.wheel = 1;                                                                 // the ammo count and name: next weapon
      return true;
    }
    if (hit(hud.top, 4)) { inp.keys.add('Tab'); return true; }
    return false;
  }

  tip(kind) { const el = this.tips[kind]; if (el) { el.classList.add('gone'); this.tips[kind] = null; } }

  /** Lets go of everything (controls hidden, device switched). */
  release() {
    const inp = this.input;
    for (const p of this.ptr.values()) if (p.kind === 'btn') p.el.classList.remove('down');
    this.ptr.clear(); this.endStick(); this.sprint = false; this.stick.classList.remove('run');
    inp.buttons[0] = false; inp.buttons[2] = false; inp.keys.delete('ShiftLeft'); inp.keys.delete('Tab');
  }

  toggle(name, cls, on) { const k = name + '.' + cls; if (this.cache[k] === on) return; this.cache[k] = on; this.el[name].classList.toggle(cls, on); }
  text(name, value) { if (this.cache[name] === value) return; this.cache[name] = value; this.el[name].textContent = value; }

  /** Once per frame, before the game reads the input. */
  update() {
    const g = this.game, inp = this.input, st = g.state, show = inp.touch && st === 'playing';
    if (show !== this.shown) { this.shown = show; this.root.classList.toggle('hidden', !show); this.release(); }
    // a phone held upright is too narrow for the controls (a tablet is not): hold the match and ask for landscape
    const upright = inp.touch && (st === 'playing' || st === 'paused') && window.innerWidth < 600 && window.innerHeight > window.innerWidth * 1.1 && performance.now() > this.grace;
    if (upright && st === 'playing') g.pause();
    if (upright !== this.upright) { this.upright = upright; this.rotate.classList.toggle('hidden', !upright); }
    if (!show) return;
    const p = g.player;
    // AIM is a toggle here, so the newer of the two wins: pushing the stick to the rim drops the sights and runs,
    // tapping AIM while already running raises them (and the game stops the sprint, as it does for a mouse)
    const rim = this.stickId !== null && this.mag >= SPRINT && inp.moveY > 0.7;
    if ((rim && !this.rim) || !p.alive) inp.buttons[2] = false;
    this.rim = rim;
    const sprint = rim && !inp.buttons[2];
    if (sprint) inp.keys.add('ShiftLeft'); else if (this.sprint) inp.keys.delete('ShiftLeft');
    if (sprint !== this.sprint) { this.sprint = sprint; this.stick.classList.toggle('run', sprint); }
    this.text('gren', p.grenades); this.text('med', p.medkits);
    this.toggle('grenade', 'empty', p.grenades <= 0); this.toggle('medkit', 'empty', p.medkits <= 0);
    this.toggle('use', 'hidden', !g.hud.promptText);
    this.toggle('ads', 'on', !!inp.buttons[2]); this.toggle('crouch', 'on', p.crouching);
  }
}
