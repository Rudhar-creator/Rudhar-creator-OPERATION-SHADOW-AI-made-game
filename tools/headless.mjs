// Minimal DOM stand-in so the game's procedural modules can be imported and exercised in Node
// (no WebGL, no real canvas). Import this FIRST:   import './headless.mjs';
// Canvas drawing calls are no-ops; getImageData returns zeroed pixels of the right size.

function makeContext(canvas) {
  const store = { canvas };
  const gradient = () => new Proxy({}, { get: () => () => {} });
  const special = {
    getImageData: (x, y, w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(Math.max(1, w * h * 4)) }),
    createImageData: (w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(Math.max(1, w * h * 4)) }),
    measureText: (t) => ({ width: String(t).length * 10, actualBoundingBoxAscent: 10, actualBoundingBoxDescent: 3 }),
    createLinearGradient: gradient, createRadialGradient: gradient, createConicGradient: gradient, createPattern: gradient,
    getLineDash: () => [], isPointInPath: () => false, getTransform: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }),
  };
  return new Proxy(store, {
    get(t, k) { if (k in t) return t[k]; if (k in special) return special[k]; return () => {}; },
    set(t, k, v) { t[k] = v; return true; },
  });
}

function makeCanvas() {
  const c = { width: 300, height: 150, style: {}, _ctx: null,
    getContext(type) { if (type !== '2d') return null; return this._ctx || (this._ctx = makeContext(this)); },
    toDataURL: () => 'data:,', addEventListener() {}, removeEventListener() {}, getBoundingClientRect: () => ({ left: 0, top: 0, width: 300, height: 150 }) };
  return c;
}

const element = () => ({ style: {}, classList: { add() {}, remove() {}, toggle() {}, contains: () => false }, appendChild() {}, addEventListener() {}, removeEventListener() {}, setAttribute() {}, querySelector: () => null, querySelectorAll: () => [], children: [], textContent: '', innerHTML: '' });

if (typeof globalThis.document === 'undefined') {
  globalThis.document = {
    createElement: (tag) => (String(tag).toLowerCase() === 'canvas' ? makeCanvas() : element()),
    createElementNS: (ns, tag) => (String(tag).toLowerCase() === 'canvas' ? makeCanvas() : element()),
    getElementById: () => element(), querySelector: () => null, querySelectorAll: () => [],
    addEventListener() {}, removeEventListener() {}, body: element(), documentElement: element(), visibilityState: 'visible',
  };
}
if (typeof globalThis.window === 'undefined') {
  globalThis.window = { innerWidth: 1920, innerHeight: 1080, devicePixelRatio: 1, addEventListener() {}, removeEventListener() {}, document: globalThis.document, localStorage: { getItem: () => null, setItem() {}, removeItem() {} } };
}
if (typeof globalThis.localStorage === 'undefined') globalThis.localStorage = globalThis.window.localStorage;
if (typeof globalThis.requestAnimationFrame === 'undefined') globalThis.requestAnimationFrame = (f) => setTimeout(() => f(Date.now()), 16);
if (typeof globalThis.OffscreenCanvas === 'undefined') globalThis.OffscreenCanvas = function OffscreenCanvas(w, h) { const c = makeCanvas(); c.width = w; c.height = h; return c; };

export { makeCanvas };
