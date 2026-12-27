// Keyboard + mouse state with pointer lock. Mouse deltas are distances, never scaled by dt.
// Touch play (ui/touch.js) writes into the same state: buttons, pressed keys, look deltas and an analog move stick.
// A phone or tablet: the main pointer is a finger, or there is a touch screen and no way to lock a mouse pointer
// (an iPad with a trackpad attached reports a fine pointer, but its browser has no pointer lock).
export const touchDevice = () => (typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches)
  || (typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0 && typeof Element !== 'undefined' && typeof Element.prototype.requestPointerLock !== 'function');

export class Input {
  constructor(canvas) {
    this.canvas = canvas;
    this.keys = new Set();
    this.pressedKeys = new Set();
    this.buttons = [false, false, false];
    this.pressedButtons = [false, false, false];
    this.dx = 0; this.dy = 0; this.wheel = 0;
    this.locked = false;
    this.forceLocked = false; // test hook: play without real pointer lock
    this.onLockChange = null;
    // touch play: no pointer lock exists there, so a flag stands in for it while a match runs
    this.touch = touchDevice(); this.virtualLock = false;
    this.moveX = 0; this.moveY = 0; // on-screen stick, -1..1 (+Y is forward), added to WASD

    window.addEventListener('keydown', (e) => {
      if (this.active() && ['Tab', 'Space', 'ArrowUp', 'ArrowDown', 'Slash', 'Quote'].includes(e.code)) e.preventDefault();
      if (e.code === 'Tab') e.preventDefault();
      if (!e.repeat) this.pressedKeys.add(e.code);
      this.keys.add(e.code);
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => { this.keys.clear(); this.buttons.fill(false); });
    canvas.addEventListener('mousedown', (e) => {
      if (!this.active() || this.touch) return;
      this.buttons[e.button] = true; this.pressedButtons[e.button] = true;
    });
    // (a tap also sends a made-up mouseup: it must not release a fire button another finger is holding)
    window.addEventListener('mouseup', (e) => { if (!this.touch) this.buttons[e.button] = false; });
    window.addEventListener('mousemove', (e) => {
      if (!this.locked) return;
      // Guard against the occasional huge spurious delta some browsers report.
      if (Math.abs(e.movementX) > 600 || Math.abs(e.movementY) > 600) return;
      this.dx += e.movementX; this.dy += e.movementY;
    });
    window.addEventListener('wheel', (e) => { if (this.active()) this.wheel += Math.sign(e.deltaY); }, { passive: true });
    window.addEventListener('contextmenu', (e) => e.preventDefault());
    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === canvas;
      if (!this.locked) { this.keys.clear(); this.buttons.fill(false); }
      if (this.onLockChange) this.onLockChange(this.locked);
    });
  }
  active() { return this.locked || this.forceLocked || (this.touch && this.virtualLock); }
  lock() {
    if (this.touch) { this.virtualLock = true; return; }
    try {
      const p = this.canvas.requestPointerLock();
      if (p && p.catch) p.catch(() => {});
    } catch (e) { /* ignored: needs a user gesture */ }
  }
  unlock() { this.virtualLock = false; if (document.pointerLockElement) document.exitPointerLock(); }
  /** Switches between touch and mouse play (ui/touch.js calls this on the first finger or mouse press). */
  setTouch(on) {
    if (on === this.touch) return;
    this.touch = on; this.moveX = this.moveY = 0; this.buttons.fill(false); this.keys.clear();
    if (on) { if (document.pointerLockElement) document.exitPointerLock(); } else this.virtualLock = false;
  }
  down(code) { return this.keys.has(code); }
  pressed(code) { return this.pressedKeys.has(code); }
  mouseDown(b) { return this.buttons[b]; }
  mousePressed(b) { return this.pressedButtons[b]; }
  endFrame() {
    this.pressedKeys.clear(); this.pressedButtons.fill(false);
    this.dx = 0; this.dy = 0; this.wheel = 0;
  }
}
