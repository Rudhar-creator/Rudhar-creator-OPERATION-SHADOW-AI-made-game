// OPERATION SHADOW — bootstrap: build the world, then hand over to the game loop.
import * as THREE from 'three';
import { Gfx } from './gfx/renderer.js';
import { loadPhotos } from './gfx/photo.js';
import { Effects } from './gfx/effects.js';
import { buildTimesSquare } from './map/timessquare.js';
import { AudioSys } from './core/audio.js';
import { Input } from './core/input.js';
import { Progression } from './game/progression.js';
import { Game } from './game/game.js';
import { TouchControls } from './ui/touch.js';
import { cleanCode } from './net/session.js';
import { ticker } from './net/link.js';

const boot = document.getElementById('boot'), msg = document.getElementById('boot-msg'), fill = document.getElementById('boot-fill');
// let the loading bar paint between the heavy steps
// (a timer backs up requestAnimationFrame, which never fires while the tab is in the background)
const step = (text, pct) => new Promise((resolve) => { msg.textContent = text; fill.style.width = pct + '%'; requestAnimationFrame(() => setTimeout(resolve, 30)); setTimeout(resolve, 250); });

async function main() {
  await step('Initialising renderer', 8);
  const canvas = document.getElementById('game');
  const prog = new Progression();
  const gfx = new Gfx(canvas);
  gfx.setQuality(prog.settings.quality);
  const fx = new Effects(gfx);
  await step('Unpacking surface scans', 16);
  await loadPhotos();
  await step('Building Times Square', 28);
  const map = buildTimesSquare(gfx, fx);
  await step('Lighting the billboards', 62);
  gfx.buildEnvironment();
  await step('Arming operators', 84);
  const audio = new AudioSys(), input = new Input(canvas);
  const game = new Game({ gfx, fx, map, audio, input, prog });
  window.game = game; // handy for debugging from the console
  const touch = game.touch = new TouchControls(game);
  await step('Ready', 100);
  boot.classList.add('hidden');

  const timer = new THREE.Timer(); timer.connect(document);
  let frameAt = performance.now();
  gfx.renderer.setAnimationLoop(() => {
    frameAt = performance.now();
    timer.update();
    const dt = Math.min(Math.max(timer.getDelta(), 0), 0.1); // clamp stalls and negative deltas
    touch.update();
    game.update(dt);
    gfx.render();
    input.endFrame();
  });

  // A browser stops (or slows) the loop above for a tab that is hidden or covered. Alone that is fine: the game is
  // paused. Online the others are still playing, and the host's bots and everyone's own soldier must keep going, so
  // whenever frames stop arriving during an online match a timer steps the game, without drawing, until they return.
  // (The beat comes from a worker: a hidden page's own timers are slowed to one a second or less.)
  let stepped = performance.now();
  ticker(33, () => {
    if (!game.net.inMatch) return;
    const now = performance.now(); if (now - frameAt < 250) return; // frames are flowing
    let left = Math.min(1.5, (now - Math.max(stepped, frameAt)) / 1000); stepped = now;
    while (left > 1e-3) { const dt = Math.min(0.1, left); left -= dt; touch.update(); game.update(dt); input.endFrame(); } // catch up in game-sized steps
  });

  // an invite link carries the room code: go straight to that room
  const room = cleanCode(new URLSearchParams(location.search).get('room'));
  if (room) {
    const rest = new URLSearchParams(location.search); rest.delete('room');
    try { history.replaceState(null, '', location.pathname + (rest.toString() ? '?' + rest : '')); } catch (e) { /* file:// pages may not rewrite the address */ }
    game.menu.mpCode = room; game.menu.show('mp'); game.net.join(room);
  }
}

main().catch((err) => {
  console.error(err);
  msg.textContent = 'Could not start: ' + (err && err.message ? err.message : err) + ' — a browser with WebGL 2 is required.';
  fill.style.background = '#ff4a3a';
});
