// Canvas textures for the street dressing (streetdetail.js): worn road paint, tar and tyre marks,
// street hardware, kerbstones, litter and overhead signage. Everything is drawn once at load with
// plain canvas calls (no per-pixel loops), so the whole file costs a few tens of milliseconds.
//
// Atlases return { tex, uv: { name: [u0, v0, u1, v1] } } ready for Batch.quad's opts.uv.
// Paint and tar are ALPHA maps (white = covered) so the material colour never fringes at the edges.
import { makeCanvas, toTexture, seeded } from '../gfx/textures.js';

// ---- look constants ----
const PAINT_WEAR = 1;        // how chipped / scuffed the road markings are (0 = fresh paint, 2 = nearly gone)
const TRACK_ALPHA = 0.5;     // strength of the tyre-polished wheel tracks (alpha inside the tar atlas)
const KERB_STONE = ['#7b7c80', '#8f9093', '#606165', '#9c9c9e', '#4c4d50']; // granite base + speckle tones
const TACTILE_YELLOW = '#96802a'; // dull, dirty safety yellow of the tactile paving

const TAU = Math.PI * 2;
// cell rect in pixels -> uv rect (canvas y runs down, texture v runs up); pad keeps mip bleeding out
const uvOf = (W, H, x, y, w, h, pad = 2) => [(x + pad) / W, 1 - (y + h - pad) / H, (x + w - pad) / W, 1 - (y + pad) / H];
const rgba = (v, a) => `rgba(${v},${v},${v},${a})`;

// irregular filled blob (bald patch, stain, torn hole)
function blob(g, r, x, y, rad, style, n = 11, rough = 0.45) {
  g.fillStyle = style; g.beginPath();
  for (let i = 0; i < n; i++) {
    const a = i / n * TAU, d = rad * (1 - rough + r() * rough * 2), px = x + Math.cos(a) * d, py = y + Math.sin(a) * d;
    if (i) g.lineTo(px, py); else g.moveTo(px, py);
  }
  g.closePath(); g.fill();
}
function speckle(g, r, x, y, w, h, n, colors, max = 2) {
  for (let i = 0; i < n; i++) { g.fillStyle = colors[(r() * colors.length) | 0]; const s = 1 + r() * max; g.fillRect(x + r() * (w - s), y + r() * (h - s), s, s); }
}
// runs draw(w, h) clipped to a cell with the origin at its top-left corner
function cellOf(g, cells, W, H) {
  return (name, x, y, w, h, draw, pad = 2) => {
    g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip(); g.translate(x, y); draw(w, h); g.restore();
    cells[name] = uvOf(W, H, x, y, w, h, pad);
  };
}

// ------------------------------------------------------------------ road paint (alpha atlas)
// Cells are drawn "up = direction of travel" so one quad yaw orients a marking for its lane.
export function paintAtlas() {
  const W = 1024, H = 1024, [c, g] = makeCanvas(W, H), r = seeded(9107), uv = {};
  g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
  const raw = cellOf(g, uv, W, H);
  const wear = (w, h, k) => {
    k *= PAINT_WEAR; if (k <= 0) return;
    for (let i = 0; i < 5; i++) { g.fillStyle = rgba(0, (0.08 + r() * 0.2) * Math.min(1.6, k)); const sw = w * (0.08 + r() * 0.22); g.fillRect(r() * (w - sw), 0, sw, h); } // tyre scuff bands
    for (let i = 0, n = (w * h / 200 * k) | 0; i < n; i++) { g.fillStyle = rgba(0, 0.35 + r() * 0.65); const s = 1 + r() * r() * 7; g.fillRect(r() * w, r() * h, s, s * (0.5 + r())); } // flakes
    g.strokeStyle = rgba(0, 0.9); g.lineJoin = 'round';
    for (let i = 0; i < 3 * k; i++) { // cracks take the paint with them
      let x = r() * w, y = r() * h; g.lineWidth = 1 + r() * 2.2; g.beginPath(); g.moveTo(x, y);
      for (let j = 0; j < 7; j++) { x += (r() - 0.5) * w * 0.3; y += (r() - 0.5) * h * 0.2; g.lineTo(x, y); } g.stroke();
    }
    for (let i = 0; i < 2 * k; i++) blob(g, r, r() * w, r() * h, Math.min(w, h) * (0.06 + r() * 0.13), rgba(0, 0.5 + r() * 0.4)); // bald patches
  };
  const cell = (name, x, y, w, h, draw, k = 1) => raw(name, x, y, w, h, (cw, ch) => { g.fillStyle = g.strokeStyle = '#fff'; draw(cw, ch); wear(cw, ch, k); });

  // elongated lane arrows
  const arrowS = (bw, h, cx, y0 = 0) => {
    const sw = bw * 0.2; g.fillRect(cx - sw / 2, y0 + h * 0.42, sw, h * 0.55);
    g.beginPath(); g.moveTo(cx, y0 + h * 0.03); g.lineTo(cx + bw * 0.42, y0 + h * 0.46); g.lineTo(cx - bw * 0.42, y0 + h * 0.46); g.closePath(); g.fill();
  };
  const arrowL = (w, h) => {
    g.lineWidth = w * 0.17; g.lineCap = 'butt'; g.beginPath(); g.moveTo(w * 0.72, h * 0.97); g.lineTo(w * 0.72, h * 0.42); g.quadraticCurveTo(w * 0.72, h * 0.27, w * 0.44, h * 0.27); g.stroke();
    g.beginPath(); g.moveTo(w * 0.05, h * 0.27); g.lineTo(w * 0.47, h * 0.09); g.lineTo(w * 0.47, h * 0.45); g.closePath(); g.fill();
  };
  cell('arrowS', 0, 0, 160, 448, (w, h) => arrowS(w, h, w / 2));
  cell('arrowL', 160, 0, 192, 448, arrowL);
  cell('arrowR', 352, 0, 192, 448, (w, h) => { g.save(); g.translate(w, 0); g.scale(-1, 1); arrowL(w, h); g.restore(); });
  cell('arrowSR', 544, 0, 224, 448, (w, h) => {
    arrowS(w * 0.66, h, w * 0.33);
    g.lineWidth = w * 0.13; g.beginPath(); g.moveTo(w * 0.33, h * 0.8); g.quadraticCurveTo(w * 0.36, h * 0.55, w * 0.68, h * 0.55); g.stroke();
    g.beginPath(); g.moveTo(w * 0.97, h * 0.55); g.lineTo(w * 0.66, h * 0.42); g.lineTo(w * 0.66, h * 0.68); g.closePath(); g.fill();
  });
  cell('bike', 768, 0, 256, 448, (w, h) => { // cycle-lane symbol: chevron arrow above a bicycle seen side-on
    arrowS(w * 0.46, h * 0.4, w / 2, h * 0.02);
    const P = (x, y) => [w * x, h * y], R = P(0.25, 0.8), F = P(0.75, 0.8), Bk = P(0.47, 0.8), S = P(0.4, 0.64), Hd = P(0.68, 0.645);
    g.lineWidth = w * 0.04; g.lineCap = g.lineJoin = 'round';
    for (const hub of [R, F]) { g.beginPath(); g.arc(hub[0], hub[1], w * 0.16, 0, TAU); g.stroke(); }
    const line = (...pts) => { g.beginPath(); pts.forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]))); g.stroke(); };
    line(R, Bk, S, Hd, Bk); line(R, S, P(0.385, 0.605)); line(P(0.33, 0.603), P(0.45, 0.603)); line(F, Hd, P(0.7, 0.595), P(0.61, 0.585));
  });
  // lane legends: drawn to fill the cell, the quad stretches them lengthwise like real road lettering
  const word = (txt) => (w, h) => {
    g.font = '900 100px "Arial Narrow", Arial, Helvetica, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'alphabetic';
    const m = g.measureText(txt).width || 200;
    g.save(); g.translate(w / 2, h * 0.93); g.scale((w * 0.88) / m, (h * 0.86) / 72); g.fillText(txt, 0, 0); g.restore();
  };
  ['BUS', 'ONLY', 'STOP', 'KEEP'].forEach((t, i) => cell(t, i * 256, 448, 256, 192, word(t)));
  cell('CLEAR', 0, 640, 256, 192, word('CLEAR')); cell('SLOW', 256, 640, 256, 192, word('SLOW'));
  // soft spills (coolant, paint): no chipping, just uneven density
  for (const [name, x] of [['blobA', 512], ['blobB', 704]]) raw(name, x, 640, 192, 192, (w, h) => {
    for (let i = 0; i < 7; i++) blob(g, r, w * (0.34 + r() * 0.32), h * (0.34 + r() * 0.32), w * (0.1 + r() * 0.16), rgba(255, 0.3 + r() * 0.35), 13, 0.35);
    for (let i = 0; i < 12; i++) blob(g, r, w * (0.12 + r() * 0.76), h * (0.12 + r() * 0.76), w * (0.01 + r() * 0.035), rgba(255, 0.5 + r() * 0.4), 7, 0.3);
  });
  cell('stripe', 896, 640, 128, 384, (w, h) => g.fillRect(14, 0, w - 28, h), 1.5);   // worn solid line, long axis = v
  cell('hatch', 0, 832, 448, 192, (w, h) => { // yellow box / keep-clear hatching
    g.lineWidth = 7; g.strokeRect(9, 9, w - 18, h - 18);
    g.beginPath(); g.rect(9, 9, w - 18, h - 18); g.clip(); g.lineWidth = 5;
    for (let i = -h; i < w + h; i += 34) { g.beginPath(); g.moveTo(i, h); g.lineTo(i + h, 0); g.stroke(); g.beginPath(); g.moveTo(i, 0); g.lineTo(i + h, h); g.stroke(); }
  }, 1.3);
  // utility locator spray marks (tinted orange / blue / red / green by the quad)
  const spray = (draw) => (w, h) => {
    g.strokeStyle = g.fillStyle = rgba(255, 0.85); g.shadowColor = '#fff'; g.shadowBlur = 5; g.lineWidth = 5; g.lineCap = 'round'; g.lineJoin = 'round';
    draw(w, h); g.shadowBlur = 0; speckle(g, r, 0, 0, w, h, 260, [rgba(0, 0.7), rgba(0, 0.4)], 3);
  };
  raw('sprayA', 448, 832, 224, 192, spray((w, h) => {
    g.beginPath(); g.moveTo(w * 0.1, h * 0.7); g.lineTo(w * 0.78, h * 0.62); g.stroke();
    g.beginPath(); g.moveTo(w * 0.64, h * 0.5); g.lineTo(w * 0.8, h * 0.62); g.lineTo(w * 0.66, h * 0.76); g.stroke();
    g.font = 'italic 700 58px Arial, sans-serif'; g.textAlign = 'left'; g.fillText('W 2', w * 0.14, h * 0.42);
  }));
  raw('sprayB', 672, 832, 224, 192, spray((w, h) => {
    g.setLineDash([22, 16]); g.beginPath(); g.moveTo(w * 0.08, h * 0.3); g.lineTo(w * 0.92, h * 0.36); g.stroke(); g.setLineDash([]);
    g.beginPath(); g.arc(w * 0.3, h * 0.68, h * 0.14, 0, TAU); g.stroke();
    g.beginPath(); g.moveTo(w * 0.52, h * 0.56); g.lineTo(w * 0.52, h * 0.84); g.moveTo(w * 0.52, h * 0.7); g.lineTo(w * 0.8, h * 0.7); g.moveTo(w * 0.8, h * 0.56); g.lineTo(w * 0.8, h * 0.84); g.stroke();
  }));
  return { tex: toTexture(c, { srgb: false }), uv };
}

// ------------------------------------------------------------------ tar, tyre polish and skids (alpha atlas)
export function tarAtlas() {
  const W = 512, H = 1024, [c, g] = makeCanvas(W, H), r = seeded(5521), uv = {};
  g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
  const cell = cellOf(g, uv, W, H);
  cell('track', 0, 0, 64, 1024, (w, h) => { // wheel track: soft-edged band, patchy along its length
    const gr = g.createLinearGradient(6, 0, w - 6, 0);
    gr.addColorStop(0, rgba(255, 0)); gr.addColorStop(0.3, rgba(255, TRACK_ALPHA)); gr.addColorStop(0.7, rgba(255, TRACK_ALPHA)); gr.addColorStop(1, rgba(255, 0));
    g.fillStyle = gr; g.fillRect(6, 0, w - 12, h);
    for (let i = 0; i < 60; i++) { g.fillStyle = rgba(0, 0.1 + r() * 0.3); g.fillRect(6, r() * h, w - 12, 6 + r() * 50); }
    for (let i = 0; i < 30; i++) { g.fillStyle = rgba(255, 0.05 + r() * 0.1); g.fillRect(14 + r() * 28, r() * h, 4 + r() * 8, 20 + r() * 120); }
  }, 0);
  const streak = (x0, lw, h, bend) => { // one locked-wheel mark: faint where braking starts (bottom), heavy where it ends (top)
    const gr = g.createLinearGradient(0, h, 0, 0);
    gr.addColorStop(0, rgba(255, 0)); gr.addColorStop(0.35, rgba(255, 0.35)); gr.addColorStop(0.9, rgba(255, 0.95)); gr.addColorStop(0.955, rgba(255, 0.9)); gr.addColorStop(0.975, rgba(255, 0));
    g.strokeStyle = gr; g.lineWidth = lw; g.lineCap = 'butt';
    g.beginPath(); g.moveTo(x0, h); g.bezierCurveTo(x0, h * 0.6, x0 + bend, h * 0.4, x0 + bend, 0); g.stroke();
    g.strokeStyle = rgba(0, 0.45); g.lineWidth = 1.5;   // tread grooves
    for (const o of [-lw * 0.22, lw * 0.2]) { g.beginPath(); g.moveTo(x0 + o, h); g.bezierCurveTo(x0 + o, h * 0.6, x0 + bend + o, h * 0.4, x0 + bend + o, 0); g.stroke(); }
  };
  cell('skid2', 64, 0, 128, 1024, (w, h) => { streak(22, 13, h, 6); streak(100, 13, h, 6); });
  cell('skid1', 192, 0, 64, 1024, (w, h) => streak(24, 12, h, 14));
  cell('joint', 256, 0, 32, 1024, (w, h) => { // tar-sealed straight joint with a hand-poured wobble
    g.strokeStyle = rgba(255, 0.95); g.lineCap = 'round';
    let x = w / 2;
    for (let y = 0; y < h; y += 16) { const nx = Math.max(11, Math.min(w - 11, x + (r() - 0.5) * 3)); g.lineWidth = 6 + r() * 5; g.beginPath(); g.moveTo(x, y); g.lineTo(nx, y + 17); g.stroke(); x = nx; }
    for (let i = 0; i < 10; i++) blob(g, r, w / 2 + (r() - 0.5) * 6, r() * h, 5 + r() * 4, rgba(255, 0.9), 8, 0.3); // drips
  }, 0);
  for (const [name, y] of [['snakeA', 0], ['snakeB', 512]]) cell(name, 288, y, 224, 512, (w, h) => { // crack-sealing "tar snakes"
    g.strokeStyle = rgba(255, 0.95); g.lineCap = g.lineJoin = 'round';
    for (let k = 0; k < 4; k++) {
      let x = w * (0.2 + r() * 0.6), yy = 14, a = Math.PI / 2 + (r() - 0.5) * 0.5; const end = h * (0.55 + r() * 0.42);
      g.lineWidth = 5 + r() * 4; g.beginPath(); g.moveTo(x, yy);
      while (yy < end) {
        a += (r() - 0.5) * 0.7; a = Math.max(0.5, Math.min(2.6, a)); x = Math.max(14, Math.min(w - 14, x + Math.cos(a) * 18)); yy += Math.sin(a) * 18; g.lineTo(x, yy);
        if (r() < 0.07) { g.stroke(); g.beginPath(); g.moveTo(x, yy); g.lineTo(Math.max(14, Math.min(w - 14, x + (r() - 0.5) * 80)), yy + 20 + r() * 30); g.stroke(); g.beginPath(); g.moveTo(x, yy); } // side branch
      }
      g.stroke();
    }
  });
  return { tex: toTexture(c, { srgb: false }), uv };
}

// ------------------------------------------------------------------ street hardware (colour + roughness/metalness)
// Opaque rectangular cells: cast-iron covers in their concrete collars, tactile paving, expansion joint.
export function hardwareAtlas() {
  const W = 512, H = 512, [c, g] = makeCanvas(W, H), [co, o] = makeCanvas(W, H), r = seeded(733), uv = {};
  g.fillStyle = '#5d5e60'; g.fillRect(0, 0, W, H); o.fillStyle = 'rgb(0,230,0)'; o.fillRect(0, 0, W, H); // G = roughness, B = metalness
  const cell = cellOf(g, uv, W, H);
  const IRON = 'rgb(0,125,255)', WORN = 'rgb(0,80,255)';
  const collar = (w, h) => { g.fillStyle = '#5f6062'; g.fillRect(0, 0, w, h); speckle(g, r, 0, 0, w, h, w * h / 14, ['#6c6d6f', '#505153', '#77787a', '#454648'], 2); g.strokeStyle = 'rgba(15,15,16,0.7)'; g.lineWidth = 2; g.strokeRect(1, 1, w - 2, h - 2); };
  const orm = (x, y, w, h, style) => { o.fillStyle = style; o.fillRect(x, y, w, h); };
  const grime = (w, h) => { for (let i = 0; i < 4; i++) blob(g, r, r() * w, r() * h, w * (0.1 + r() * 0.2), `rgba(${r() < 0.5 ? '70,42,22' : '8,8,9'},${0.12 + r() * 0.16})`); };
  const tread = (x, y, w, h, step = 12) => { // raised diamond pattern of a cast cover
    g.fillStyle = '#3b3a38';
    for (let j = 0; j * step < h - 4; j++) for (let i = 0; i * step < w - 4; i++) { const px = x + i * step + (j & 1 ? step / 2 : 0) + 3, py = y + j * step + 3; if (px > x + w - 7) continue; g.save(); g.translate(px + 2, py + 2); g.rotate(Math.PI / 4); g.fillRect(-3, -1.5, 6, 3); g.restore(); }
  };
  const label = (txt, x, y, px = 20) => { g.font = `700 ${px}px Arial, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#1d1c1b'; g.fillRect(x - txt.length * px * 0.36, y - px * 0.7, txt.length * px * 0.72, px * 1.4); g.fillStyle = '#4b4946'; g.fillText(txt, x, y + 1); };
  cell('plateA', 0, 0, 192, 192, (w, h) => { // square water-main cover
    collar(w, h); g.fillStyle = '#2a2928'; g.fillRect(16, 16, w - 32, h - 32); orm(16, 16, w - 32, h - 32, IRON);
    tread(20, 20, w - 40, h - 40); label('WATER', w / 2, h / 2);
    g.fillStyle = '#0c0c0c'; g.fillRect(30, h / 2 - 4, 14, 8); g.fillRect(w - 44, h / 2 - 4, 14, 8); grime(w, h);
  });
  cell('plateB', 192, 0, 128, 192, (w, h) => { // two-leaf telecom vault
    collar(w, h); g.fillStyle = '#2d2c2b'; g.fillRect(12, 12, w - 24, h - 24); orm(192 + 12, 12, w - 24, h - 24, IRON);
    tread(16, 16, w - 32, h - 32, 10); g.fillStyle = '#0e0e0e'; g.fillRect(12, h / 2 - 1.5, w - 24, 3);
    label('COMMS', w / 2, h * 0.28, 16); g.fillStyle = '#0c0c0c'; g.fillRect(w / 2 - 8, h * 0.72, 16, 6); grime(w, h);
  });
  const round = (name, x, y, lid, rim, style, mark) => cell(name, x, y, 96, 96, (w, h) => {
    collar(w, h); g.fillStyle = rim; g.beginPath(); g.arc(w / 2, h / 2, 36, 0, TAU); g.fill();
    g.fillStyle = lid; g.beginPath(); g.arc(w / 2, h / 2, 31, 0, TAU); g.fill();
    o.fillStyle = style; o.beginPath(); o.arc(x + w / 2, y + h / 2, 36, 0, TAU); o.fill(); mark(w, h); grime(w, h);
  });
  round('valve', 320, 0, '#2b2a29', '#1b1b1b', IRON, (w, h) => { g.strokeStyle = '#3d3b39'; g.lineWidth = 3; for (const q of [12, 22]) { g.beginPath(); g.arc(w / 2, h / 2, q, 0, TAU); g.stroke(); } g.fillStyle = '#0c0c0c'; g.fillRect(w / 2 - 3, h / 2 - 3, 6, 6); });
  round('survey', 320, 96, '#6f6034', '#2a2a2a', WORN, (w, h) => { g.strokeStyle = '#3a3220'; g.lineWidth = 2; g.beginPath(); g.moveTo(w / 2 - 14, h / 2); g.lineTo(w / 2 + 14, h / 2); g.moveTo(w / 2, h / 2 - 14); g.lineTo(w / 2, h / 2 + 14); g.stroke(); g.beginPath(); g.arc(w / 2, h / 2, 22, 0, TAU); g.stroke(); });
  cell('hydrant', 416, 0, 96, 96, (w, h) => { // small painted fire-main lid
    collar(w, h); g.fillStyle = '#6f5f1f'; g.fillRect(14, 14, w - 28, h - 28); orm(416 + 14, 14, w - 28, h - 28, 'rgb(0,150,120)');
    speckle(g, r, 14, 14, w - 28, h - 28, 160, ['#2b2a29', '#3a3836', '#857326'], 3); label('FIRE', w / 2, h / 2, 16); grime(w, h);
  });
  cell('gas', 416, 96, 96, 96, (w, h) => { collar(w, h); g.fillStyle = '#2c2b2a'; g.fillRect(20, 28, w - 40, h - 56); orm(416 + 20, 96 + 28, w - 40, h - 56, IRON); tread(22, 30, w - 44, h - 60, 9); label('GAS', w / 2, h / 2, 15); grime(w, h); });
  cell('tactile', 0, 192, 512, 128, (w, h) => { // truncated-dome warning tiles, four across
    g.fillStyle = TACTILE_YELLOW; g.fillRect(0, 0, w, h); orm(0, 192, w, h, 'rgb(0,185,0)');
    for (let i = 0; i < 10; i++) blob(g, r, r() * w, r() * h, 20 + r() * 50, `rgba(20,18,12,${0.1 + r() * 0.18})`);
    for (let y = 8; y < h; y += 16) for (let x = 8; x < w; x += 16) {
      g.fillStyle = 'rgba(0,0,0,0.38)'; g.beginPath(); g.arc(x + 1.5, y + 2, 5.2, 0, TAU); g.fill();
      g.fillStyle = r() < 0.2 ? '#8b7a3c' : '#ad9534'; g.beginPath(); g.arc(x, y, 4.6, 0, TAU); g.fill();
      g.fillStyle = 'rgba(255,240,180,0.25)'; g.beginPath(); g.arc(x - 1.2, y - 1.4, 2, 0, TAU); g.fill();
    }
    g.fillStyle = 'rgba(12,12,12,0.75)'; for (let x = 0; x <= w; x += 128) g.fillRect(x - 1.5, 0, 3, h); g.fillRect(0, 0, w, 2); g.fillRect(0, h - 2, w, 2);
  });
  cell('joint', 0, 320, 512, 32, (w, h) => { // expansion joint: dark sealant between two saw-cut edges
    collar(w, h); g.fillStyle = '#121214'; g.fillRect(0, 9, w, 14); orm(0, 320 + 9, w, 14, 'rgb(0,95,0)');
    g.fillStyle = 'rgba(150,150,150,0.25)'; g.fillRect(0, 7, w, 2); g.fillRect(0, 23, w, 2);
    for (let i = 0; i < 26; i++) { g.fillStyle = r() < 0.5 ? '#2a2a2d' : '#050506'; g.fillRect(r() * w, 9 + r() * 10, 6 + r() * 30, 2 + r() * 3); }
  });
  return { tex: toTexture(c), orm: toTexture(co, { srgb: false }), uv };
}

// ------------------------------------------------------------------ kerbstones (repeats along u every two stones)
// v runs across the kerb profile: 0 at the gutter, 1 at the inner edge of the top. Lower half of the
// texture is bare granite, upper half is painted (white: tint it yellow / red per run).
export function kerbTexture() {
  const W = 512, H = 256, [c, g] = makeCanvas(W, H), r = seeded(4099);
  for (const oy of [0, 128]) {
    g.fillStyle = KERB_STONE[0]; g.fillRect(0, oy, W, 128);
    speckle(g, r, 0, oy, W, 128, 5200, KERB_STONE.slice(1), 1.6);
    for (let i = 0; i < 14; i++) blob(g, r, r() * W, oy + r() * 128, 14 + r() * 40, `rgba(${r() < 0.5 ? '30,30,32' : '150,150,150'},${0.05 + r() * 0.1})`);
    if (oy === 0) { // painted row: thick traffic paint over face + nose, chipped back to the stone
      g.fillStyle = '#cfcfc8'; g.fillRect(0, oy + 40, W, 84);
      const gr = g.createLinearGradient(0, oy + 28, 0, oy + 44); gr.addColorStop(0, 'rgba(207,207,200,0)'); gr.addColorStop(1, 'rgba(207,207,200,1)'); g.fillStyle = gr; g.fillRect(0, oy + 28, W, 16);
      speckle(g, r, 0, oy + 30, W, 96, 900, KERB_STONE, 5);
      for (let i = 0; i < 26; i++) blob(g, r, r() * W, oy + 34 + r() * 90, 3 + r() * r() * 16, KERB_STONE[(r() * 3) | 0], 9, 0.5);
      for (let i = 0; i < 40; i++) { g.fillStyle = KERB_STONE[2]; g.fillRect(r() * W, oy + 62 + r() * 12, 4 + r() * 26, 1 + r() * 3); } // nose takes the knocks
    }
    for (let i = 0; i < 30; i++) { g.fillStyle = `rgba(190,190,190,${0.08 + r() * 0.12})`; g.fillRect(r() * W, oy + 60 + r() * 12, 6 + r() * 40, 1 + r() * 2); }   // scuffed nose
    for (let i = 0; i < 9; i++) { g.fillStyle = `rgba(8,8,9,${0.25 + r() * 0.3})`; g.fillRect(r() * W, oy + 80 + r() * 26, 20 + r() * 70, 2 + r() * 5); }      // tyre rubber on the face
    const gr = g.createLinearGradient(0, oy + 84, 0, oy + 128); gr.addColorStop(0, 'rgba(9,9,10,0)'); gr.addColorStop(1, 'rgba(9,9,10,0.72)'); g.fillStyle = gr; g.fillRect(0, oy + 84, W, 44); // wet gutter grime
    for (const x of [0, 256, 509]) { g.fillStyle = 'rgba(14,14,15,0.85)'; g.fillRect(x, oy, 3, 128); g.fillStyle = 'rgba(170,170,170,0.18)'; g.fillRect(x + 3, oy, 1, 128); } // mortar joints
  }
  const tex = toTexture(c, { repeat: true });
  return { tex, plain: [3 / H, 0.5 - 3 / H], painted: [0.5 + 3 / H, 1 - 3 / H] };
}

// ------------------------------------------------------------------ litter (colour + alpha, alpha-tested) + roughness/metalness
export function litterAtlas() {
  const W = 1024, H = 1024, S = 256, [c, g] = makeCanvas(W, H), [co, o] = makeCanvas(512, 512), r = seeded(86243), uv = {};
  o.fillStyle = 'rgb(0,217,0)'; o.fillRect(0, 0, 512, 512);
  const cell = (name, cx, cy, draw, ormStyle) => {
    g.save(); g.beginPath(); g.rect(cx * S, cy * S, S, S); g.clip(); g.translate(cx * S, cy * S); draw(); g.restore();
    if (ormStyle) { o.fillStyle = ormStyle; o.fillRect(cx * 128, cy * 128, 128, 128); }
    uv[name] = uvOf(W, H, cx * S, cy * S, S, S, 3);
  };
  const at = (x, y, rot, draw) => { g.save(); g.translate(x, y); g.rotate(rot); draw(); g.restore(); };
  const lines = (x, y, w, n, gap, col = 'rgba(40,38,34,0.55)') => { g.fillStyle = col; for (let i = 0; i < n; i++) g.fillRect(x, y + i * gap, w * (0.75 + r() * 0.25), 1.6); };
  const crumple = (w, h) => { for (let i = 0; i < 7; i++) { g.strokeStyle = r() < 0.5 ? 'rgba(0,0,0,0.16)' : 'rgba(255,255,255,0.14)'; g.lineWidth = 1 + r() * 2; g.beginPath(); g.moveTo(-w / 2 + r() * w, -h / 2); g.lineTo(-w / 2 + r() * w, h / 2); g.stroke(); } };
  const wet = (w, h) => { for (let i = 0; i < 3; i++) blob(g, r, (r() - 0.5) * w, (r() - 0.5) * h, w * (0.12 + r() * 0.2), 'rgba(40,36,28,0.22)'); };
  const paper = (w, h, base, print) => { g.fillStyle = base; g.fillRect(-w / 2, -h / 2, w, h); g.save(); g.beginPath(); g.rect(-w / 2, -h / 2, w, h); g.clip(); print(); crumple(w, h); wet(w, h); g.restore(); };
  const flyer = (w, h) => paper(w, h, '#c6c3ba', () => { g.fillStyle = '#34343a'; g.fillRect(-w / 2, -h / 2, w, h * 0.3); g.fillStyle = '#7b776d'; g.beginPath(); g.arc(0, h * 0.02, w * 0.22, 0, TAU); g.fill(); lines(-w * 0.38, h * 0.26, w * 0.76, 4, h * 0.05); });
  cell('news1', 0, 0, () => at(128, 128, 0.12, () => paper(206, 150, '#b7b2a2', () => { // open broadsheet
    g.fillStyle = 'rgba(30,28,25,0.8)'; g.fillRect(-92, -64, 150, 14); g.fillStyle = 'rgba(70,68,62,0.7)'; g.fillRect(-92, -40, 64, 48);
    lines(-20, -40, 50, 9, 6); lines(40, -40, 52, 9, 6); lines(-92, 18, 58, 8, 6); lines(-26, 18, 56, 8, 6); lines(40, 18, 52, 8, 6);
    g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(-1, -75, 2, 150);
  })), 'rgb(0,200,0)');
  cell('news2', 1, 0, () => at(128, 128, -0.5, () => { // folded, trodden section
    g.beginPath(); [[-70, -52], [58, -60], [74, -8], [66, 50], [-10, 58], [-72, 40], [-80, -6]].forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]))); g.closePath(); g.clip();
    g.fillStyle = '#aaa595'; g.fillRect(-90, -70, 180, 140); g.fillStyle = 'rgba(30,28,25,0.75)'; g.fillRect(-62, -44, 110, 10);
    lines(-62, -24, 52, 10, 6); lines(2, -24, 54, 10, 6); crumple(170, 130); wet(160, 120);
    g.fillStyle = 'rgba(20,18,15,0.3)'; for (let i = 0; i < 5; i++) g.fillRect(-80, -50 + i * 26 + r() * 6, 170, 4); // tyre print
  }), 'rgb(0,200,0)');
  cell('flyer', 2, 0, () => at(128, 128, -0.22, () => flyer(124, 172)));
  cell('flyers', 3, 0, () => { at(74, 80, 0.5, () => flyer(70, 98)); at(178, 104, -0.9, () => flyer(66, 92)); at(118, 190, 1.9, () => flyer(72, 100)); });
  cell('cup', 0, 1, () => { // flattened paper cup, its lid and straw
    at(108, 132, 0.7, () => { g.fillStyle = '#c2bcae'; g.beginPath(); g.moveTo(-34, -56); g.lineTo(34, -56); g.lineTo(24, 56); g.lineTo(-24, 56); g.closePath(); g.fill(); g.fillStyle = '#7a2e24'; g.fillRect(-31, -22, 62, 26); g.fillStyle = 'rgba(0,0,0,0.2)'; g.fillRect(-4, -56, 3, 112); });
    g.fillStyle = '#cfcfca'; g.beginPath(); g.arc(186, 78, 30, 0, TAU); g.fill(); g.fillStyle = '#b4b4ae'; g.beginPath(); g.arc(186, 78, 22, 0, TAU); g.fill(); g.fillStyle = '#20201e'; g.fillRect(183, 75, 6, 6);
    at(176, 186, -0.4, () => { g.fillStyle = '#a03a30'; g.fillRect(-46, -2.5, 92, 5); });
  }, 'rgb(0,150,0)');
  cell('wrap', 1, 1, () => { // corrugated card and a food wrapper
    at(98, 110, 0.25, () => { g.fillStyle = '#78614a'; g.beginPath(); g.moveTo(-70, -48); g.lineTo(62, -56); g.lineTo(74, 30); g.lineTo(-20, 52); g.lineTo(-76, 34); g.closePath(); g.fill(); g.save(); g.clip(); g.strokeStyle = 'rgba(40,30,20,0.3)'; g.lineWidth = 1; for (let x = -80; x < 80; x += 5) { g.beginPath(); g.moveTo(x, -60); g.lineTo(x, 60); g.stroke(); } wet(150, 110); g.restore(); });
    at(184, 190, -0.6, () => { g.fillStyle = '#b3ab9b'; g.beginPath(); g.moveTo(-40, -30); g.lineTo(-4, -44); g.lineTo(38, -22); g.lineTo(46, 22); g.lineTo(6, 40); g.lineTo(-44, 26); g.closePath(); g.fill(); g.save(); g.clip(); for (let i = 0; i < 9; i++) { g.fillStyle = r() < 0.5 ? 'rgba(0,0,0,0.14)' : 'rgba(255,255,255,0.16)'; g.beginPath(); g.moveTo((r() - 0.5) * 90, (r() - 0.5) * 80); g.lineTo((r() - 0.5) * 90, (r() - 0.5) * 80); g.lineTo((r() - 0.5) * 90, (r() - 0.5) * 80); g.fill(); } g.restore(); });
  });
  const LEAF = ['#6b4a1e', '#7d5a24', '#5a3c18', '#8a6a2a', '#4e4a22', '#6f3d1a', '#3f3a1c'];
  const leaf = (x, y, s, rot) => at(x, y, rot, () => { g.fillStyle = LEAF[(r() * LEAF.length) | 0]; g.beginPath(); g.moveTo(0, -s); g.quadraticCurveTo(s * 0.75, -s * 0.2, 0, s); g.quadraticCurveTo(-s * 0.75, -s * 0.2, 0, -s); g.fill(); g.strokeStyle = 'rgba(25,16,6,0.6)'; g.lineWidth = 1; g.beginPath(); g.moveTo(0, -s); g.lineTo(0, s * 1.25); g.stroke(); });
  cell('leavesA', 2, 1, () => { for (let i = 0; i < 26; i++) leaf(28 + r() * 200, 28 + r() * 200, 10 + r() * 9, r() * TAU); });
  cell('leavesB', 3, 1, () => { for (let i = 0; i < 9; i++) leaf(30 + r() * 196, 30 + r() * 196, 11 + r() * 9, r() * TAU); });
  const GLASS = ['#b9cfca', '#9dbab3', '#d3e0dd', '#86a69f'];
  const shard = (x, y, s) => { g.fillStyle = GLASS[(r() * GLASS.length) | 0]; const a = r() * TAU; g.beginPath(); for (let i = 0; i < 3 + ((r() * 2) | 0); i++) { const b = a + i * 1.7 + r(), d = s * (0.5 + r() * 0.6); if (i) g.lineTo(x + Math.cos(b) * d, y + Math.sin(b) * d); else g.moveTo(x + Math.cos(b) * d, y + Math.sin(b) * d); } g.closePath(); g.fill(); };
  const gauss = () => 128 + (r() + r() + r() - 1.5) * 150;
  cell('glassA', 0, 2, () => { for (let i = 0; i < 230; i++) { const x = gauss(), y = gauss(); if (x > 8 && x < 248 && y > 8 && y < 248) { g.fillStyle = GLASS[(r() * 4) | 0]; const s = 2 + r() * 3.5; g.fillRect(x, y, s, s); } } }, 'rgb(0,70,0)'); // tempered crumbs
  cell('glassB', 1, 2, () => { for (let i = 0; i < 26; i++) shard(30 + r() * 196, 30 + r() * 196, 6 + r() * 16); for (let i = 0; i < 60; i++) shard(16 + r() * 224, 16 + r() * 224, 2 + r() * 3); }, 'rgb(0,26,0)'); // plate glass
  const casing = (x, y) => at(x, y, r() * TAU, () => { g.fillStyle = '#a07d2c'; g.fillRect(-6.5, -1.7, 13, 3.4); g.fillStyle = '#d2b25e'; g.fillRect(-6.5, -0.9, 11, 1); g.fillStyle = '#2f240e'; g.fillRect(5.2, -1.7, 1.3, 3.4); });
  cell('casingsA', 2, 2, () => { for (let i = 0; i < 46; i++) casing(gauss() * 0.8 + 26, gauss() * 0.8 + 26); }, 'rgb(0,80,255)');
  cell('casingsB', 3, 2, () => { for (let i = 0; i < 14; i++) casing(24 + r() * 208, 24 + r() * 208); for (let i = 0; i < 6; i++) { g.fillStyle = '#3c3d3a'; g.fillRect(40 + r() * 170, 40 + r() * 170, 5, 3); } }, 'rgb(0,80,255)');
  cell('butts', 0, 3, () => { // the small stuff that collects in every gutter
    for (let i = 0; i < 12; i++) at(24 + r() * 208, 24 + r() * 208, r() * TAU, () => { g.fillStyle = '#c9c4b8'; g.fillRect(-5, -1.6, 7, 3.2); g.fillStyle = '#a9742c'; g.fillRect(2, -1.6, 4, 3.2); });
    for (let i = 0; i < 5; i++) { const x = 30 + r() * 196, y = 30 + r() * 196; g.fillStyle = '#6d7072'; g.beginPath(); g.arc(x, y, 5.5, 0, TAU); g.fill(); g.fillStyle = '#8f9396'; g.beginPath(); g.arc(x, y, 3.6, 0, TAU); g.fill(); }
    for (let i = 0; i < 7; i++) at(24 + r() * 208, 24 + r() * 208, r() * TAU, () => { g.fillStyle = r() < 0.5 ? '#b5b0a2' : '#8d8a80'; g.fillRect(-8, -4, 16, 8); });
  });
  cell('bag', 1, 3, () => at(128, 132, 0.4, () => { // flattened carrier bag
    blob(g, r, 0, 0, 78, '#bfc3c5', 16, 0.22); g.strokeStyle = '#bfc3c5'; g.lineWidth = 7; g.beginPath(); g.arc(-22, -78, 20, Math.PI * 0.9, Math.PI * 2.1); g.stroke(); g.beginPath(); g.arc(26, -76, 20, Math.PI * 0.9, Math.PI * 2.1); g.stroke();
    for (let i = 0; i < 12; i++) { g.strokeStyle = r() < 0.5 ? 'rgba(0,0,0,0.13)' : 'rgba(255,255,255,0.3)'; g.lineWidth = 1 + r() * 2; g.beginPath(); g.moveTo((r() - 0.5) * 110, (r() - 0.5) * 110); g.lineTo((r() - 0.5) * 110, (r() - 0.5) * 110); g.stroke(); }
  }), 'rgb(0,100,0)');
  cell('can', 2, 3, () => { // crushed drink can and foil
    at(104, 116, 0.6, () => { g.fillStyle = '#979b9f'; g.fillRect(-30, -17, 60, 34); g.fillStyle = '#28506a'; g.fillRect(-20, -17, 34, 34); g.fillStyle = 'rgba(255,255,255,0.35)'; g.fillRect(-30, -9, 60, 3); g.fillStyle = 'rgba(0,0,0,0.3)'; g.fillRect(-4, -17, 3, 34); g.fillRect(12, -17, 2, 34); });
    for (let i = 0; i < 4; i++) blob(g, r, 150 + r() * 70, 150 + r() * 70, 8 + r() * 10, '#a9adb0', 7, 0.5);
  }, 'rgb(0,85,200)');
  cell('scraps', 3, 3, () => { // torn paper and ticker tape
    const P = ['#b9b5a8', '#a8a498', '#9a9488', '#b5a98a', '#8f9aa0'];
    for (let i = 0; i < 34; i++) at(22 + r() * 212, 22 + r() * 212, r() * TAU, () => { g.fillStyle = P[(r() * P.length) | 0]; const w = 5 + r() * 14, h = 3 + r() * 9; g.beginPath(); g.moveTo(-w, -h); g.lineTo(w * (0.6 + r() * 0.4), -h * r()); g.lineTo(w, h); g.lineTo(-w * r(), h * (0.6 + r() * 0.4)); g.closePath(); g.fill(); });
    for (let i = 0; i < 5; i++) at(40 + r() * 176, 40 + r() * 176, r() * TAU, () => { g.fillStyle = '#b9b5a8'; g.fillRect(-44, -2, 88, 4); });
  });
  return { tex: toTexture(c), orm: toTexture(co, { srgb: false }), uv };
}

// ------------------------------------------------------------------ overhead signage: street-name blades and torn banners
export function signAtlas() {
  const W = 1024, H = 1024, [c, g] = makeCanvas(W, H), r = seeded(60013), uv = {};
  const cell = cellOf(g, uv, W, H);
  const rr = (x, y, w, h, rad) => { g.beginPath(); g.moveTo(x + rad, y); g.arcTo(x + w, y, x + w, y + h, rad); g.arcTo(x + w, y + h, x, y + h, rad); g.arcTo(x, y + h, x, y, rad); g.arcTo(x, y, x + w, y, rad); g.closePath(); };
  const grimeDown = (w, h, n, a = 0.16) => { for (let i = 0; i < n; i++) { const x = r() * w, len = h * (0.2 + r() * 0.8), gr = g.createLinearGradient(0, 0, 0, len); gr.addColorStop(0, `rgba(12,12,10,${a * (0.5 + r())})`); gr.addColorStop(1, 'rgba(12,12,10,0)'); g.fillStyle = gr; g.fillRect(x, 0, 2 + r() * 7, len); } };
  // street-name blades, 4:1. Generic numbered streets; W on the west side of the plaza, E on the east.
  [12, 13, 14, 15].forEach((n, i) => ['W', 'E'].forEach((side, j) => cell(side + n, j * 320, i * 80, 320, 80, (w, h) => {
    rr(3, 3, w - 6, h - 6, 9); g.fillStyle = '#b9bdb8'; g.fill(); rr(7, 7, w - 14, h - 14, 6); g.fillStyle = '#0f4a30'; g.fill();
    g.fillStyle = '#c4c8c3'; g.textBaseline = 'alphabetic'; g.textAlign = 'left';
    g.font = '700 30px Arial, Helvetica, sans-serif'; g.fillText(side, 22, 56);
    g.font = '700 54px Arial, Helvetica, sans-serif'; g.fillText(String(n), 62, 60);
    g.font = '700 30px Arial, Helvetica, sans-serif'; g.fillText('St', 62 + 66, 44);
    g.save(); g.beginPath(); g.rect(7, 7, w - 14, h - 14); g.clip(); grimeDown(w, h, 14); g.restore();
  })));
  cell('oneway', 640, 0, 384, 96, (w, h) => { // generic one-way plate
    rr(3, 3, w - 6, h - 6, 8); g.fillStyle = '#0e0e0f'; g.fill();
    g.fillStyle = '#c2c5c2'; g.beginPath(); g.moveTo(22, h / 2); g.lineTo(84, 14); g.lineTo(84, 32); g.lineTo(w - 22, 32); g.lineTo(w - 22, h - 32); g.lineTo(84, h - 32); g.lineTo(84, h - 14); g.closePath(); g.fill();
    g.fillStyle = '#0e0e0f'; g.font = '700 30px Arial, Helvetica, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('ONE WAY', w / 2 + 34, h / 2 + 1);
    grimeDown(w, h, 12);
  });
  cell('closed', 640, 96, 384, 128, (w, h) => { // temporary lockdown placard
    rr(3, 3, w - 6, h - 6, 8); g.fillStyle = '#a3581a'; g.fill(); g.lineWidth = 4; g.strokeStyle = '#141414'; rr(10, 10, w - 20, h - 20, 5); g.stroke();
    g.fillStyle = '#141414'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = '900 40px Arial, Helvetica, sans-serif'; g.fillText('ZONE CLOSED', w / 2, h * 0.38);
    g.font = '700 24px Arial, Helvetica, sans-serif'; g.fillText('CURFEW 20:00 - 06:00', w / 2, h * 0.72); grimeDown(w, h, 16);
  });
  // cloth banners 1024 x 160 (about 7.7 m x 1.2 m): folds, rain streaks, torn hems and holes
  const banner = (name, y, base, ink, text, sub, torn) => cell(name, 0, y, 1024, 160, (w, h) => {
    g.fillStyle = base; g.fillRect(0, 0, w, h);
    for (let x = 0; x < w; x += 22 + r() * 40) { g.fillStyle = `rgba(${r() < 0.5 ? '0,0,0' : '255,255,255'},${0.04 + r() * 0.07})`; g.fillRect(x, 0, 8 + r() * 18, h); } // hanging folds
    g.fillStyle = ink; g.fillRect(0, 10, w, 5); g.fillRect(0, h - 15, w, 5);
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = '900 66px Arial, Helvetica, sans-serif'; g.fillText(text, w / 2, h * 0.43, w - 90);
    g.font = '700 26px Arial, Helvetica, sans-serif'; g.fillText(sub, w / 2, h * 0.76, w - 120);
    grimeDown(w, h, 60, 0.2);
    for (const x of [14, w - 14]) for (const yy of [14, h - 14]) { g.fillStyle = '#8c8f92'; g.beginPath(); g.arc(x, yy, 6, 0, TAU); g.fill(); g.fillStyle = '#101010'; g.beginPath(); g.arc(x, yy, 2.5, 0, TAU); g.fill(); }
    g.globalCompositeOperation = 'destination-out'; g.fillStyle = '#000';
    g.beginPath(); g.moveTo(0, h); let x = 0; while (x < w) { x += 6 + r() * 16; g.lineTo(x, h - 3 - r() * r() * 26); } g.lineTo(w, h); g.closePath(); g.fill();   // frayed lower hem
    for (let i = 0; i < 5; i++) blob(g, r, 60 + r() * (w - 120), 30 + r() * (h - 50), 4 + r() * r() * 22, '#000', 9, 0.6);                                   // holes
    for (let i = 0; i < 4; i++) { const sx = 40 + r() * (w - 80); g.beginPath(); g.moveTo(sx, h); g.lineTo(sx + 5 + r() * 12, h * (0.25 + r() * 0.5)); g.lineTo(sx + 14 + r() * 16, h); g.closePath(); g.fill(); } // slits
    if (torn) { g.beginPath(); g.moveTo(w, 0); let yy = 0, tx = w * 0.8; g.lineTo(tx, 0); while (yy < h) { yy += 8 + r() * 14; tx += (r() - 0.35) * 26; g.lineTo(Math.min(w, tx), yy); } g.lineTo(w, h); g.closePath(); g.fill(); } // one end ripped away
    g.globalCompositeOperation = 'source-over';
  }, 3);
  banner('bannerA', 512, '#22375a', '#b9b6aa', 'MIDTOWN NIGHT MARKET', 'EVERY FRIDAY ON THE PLAZA  •  FOOD  •  MUSIC  •  LIGHTS', false);
  banner('bannerB', 672, '#aeaa9c', '#7a1f1c', 'HARBOR CITY HALF MARATHON', 'FINISH  •  21.1 KM  •  THANK YOU RUNNERS', true);
  banner('bannerC', 832, '#a08420', '#161616', 'CURFEW IN EFFECT', 'STAY INDOORS  •  ZONE 4 CHECKPOINTS CLOSED 20:00 - 06:00', false);
  return { tex: toTexture(c), uv };
}
