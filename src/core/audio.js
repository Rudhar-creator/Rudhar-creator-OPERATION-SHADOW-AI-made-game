// Fully procedural audio (Web Audio): gunfire, reloads, footsteps, UI, loot, explosions and city ambience.
// No sound files. Positional sounds use distance attenuation, stereo panning and distance low-pass.
const GUN = {
  ar: { nf: 1700, nd: 0.17, f0: 150, f1: 52, td: 0.13, g: 0.85, send: 0.3 },
  smg: { nf: 2600, nd: 0.11, f0: 200, f1: 70, td: 0.08, g: 0.65, send: 0.22 },
  shotgun: { nf: 850, nd: 0.38, f0: 115, f1: 36, td: 0.26, g: 1.15, send: 0.45 },
  sniper: { nf: 1250, nd: 0.55, f0: 98, f1: 28, td: 0.38, g: 1.3, send: 0.6 },
  pistol: { nf: 2300, nd: 0.12, f0: 215, f1: 80, td: 0.09, g: 0.7, send: 0.25 },
};

export class AudioSys {
  constructor() {
    this.ctx = null; this.vol = 0.8; this.ready = false;
    this.lx = 0; this.ly = 0; this.lz = 0; this.rx = 1; this.rz = 0;
    this.ambOn = false; this.nextSiren = 12; this.nextPops = 5; this.nextRumble = 20; this.musicGain = null; this.ambGain = null;
  }

  init() {
    if (this.ctx) { if (this.ctx.state !== 'running') { const r = this.ctx.resume(); if (r && r.catch) r.catch(() => {}); } return; }
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    const ctx = this.ctx = new AC();
    this.master = ctx.createGain(); this.master.gain.value = this.vol;
    const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 6; comp.attack.value = 0.003; comp.release.value = 0.2;
    this.master.connect(comp); comp.connect(ctx.destination);
    // shared white noise
    const len = ctx.sampleRate * 2; this.noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noiseBuf.getChannelData(0); for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    // city reverb impulse
    const rl = Math.floor(ctx.sampleRate * 1.9), ir = ctx.createBuffer(2, rl, ctx.sampleRate);
    for (let c = 0; c < 2; c++) { const ch = ir.getChannelData(c); let prev = 0; for (let i = 0; i < rl; i++) { const t = i / rl; const n = (Math.random() * 2 - 1) * Math.pow(1 - t, 2.6); prev = prev * 0.55 + n * 0.45; ch[i] = prev * (i < 400 ? i / 400 : 1); } }
    this.reverb = ctx.createConvolver(); this.reverb.buffer = ir;
    const rg = ctx.createGain(); rg.gain.value = 0.55; this.reverb.connect(rg); rg.connect(this.master);
    this.ready = true;
    this._startBeds();
  }
  setVolume(v) { this.vol = v; if (this.master) this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.05); }
  setListener(cam) {
    this.lx = cam.position.x; this.ly = cam.position.y; this.lz = cam.position.z;
    const e = cam.matrixWorld.elements; this.rx = e[0]; this.rz = e[2];
  }

  // ---- building blocks ----
  _out(pos, vol, send = 0) {
    // returns {node, t} where node is a gain to connect sources into; null when inaudible
    const ctx = this.ctx, t = ctx.currentTime; let pan = 0, g = vol, cutoff = 20000;
    if (pos) {
      const dx = pos.x - this.lx, dy = pos.y - this.ly, dz = pos.z - this.lz, d = Math.hypot(dx, dy, dz);
      if (d > 140) return null;
      g *= 1 / (1 + (d / 9) * (d / 9) * 0.55); if (g < 0.004) return null;
      pan = d > 0.5 ? Math.max(-1, Math.min(1, (dx * this.rx + dz * this.rz) / d)) * 0.85 : 0;
      cutoff = Math.max(700, 16000 * Math.exp(-d / 38));
      send *= 1 + Math.min(1.5, d / 30);
    }
    const gain = ctx.createGain(); gain.gain.value = g; let last = gain;
    if (cutoff < 15000) { const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = cutoff; last.connect(lp); last = lp; }
    if (pan !== 0 && ctx.createStereoPanner) { const p = ctx.createStereoPanner(); p.pan.value = pan; last.connect(p); last = p; }
    last.connect(this.master);
    if (send > 0) { const s = ctx.createGain(); s.gain.value = send; last.connect(s); s.connect(this.reverb); }
    return { node: gain, t };
  }
  _noise(out, t, dur, type, freq, q, vol, attack = 0.001) {
    const ctx = this.ctx, src = ctx.createBufferSource(); src.buffer = this.noiseBuf; src.loop = true;
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f); f.connect(g); g.connect(out); src.start(t, Math.random() * 1.5); src.stop(t + dur + 0.02);
    return f;
  }
  _tone(out, t, dur, type, f0, f1, vol, attack = 0.002) {
    const ctx = this.ctx, o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(f0, t);
    if (f1 && f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + dur);
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(out); o.start(t); o.stop(t + dur + 0.02);
  }

  // ---- weapons ----
  gun(kind, pos = null, vol = 1) {
    if (!this.ready) return; const p = GUN[kind] || GUN.ar; const o = this._out(pos, p.g * vol * (pos ? 0.9 : 0.6), p.send); if (!o) return;
    const t = o.t, k = 0.94 + Math.random() * 0.12;
    this._noise(o.node, t, p.nd, 'bandpass', p.nf * k, 0.7, 1.0);
    this._noise(o.node, t, 0.03, 'highpass', 4200, 0.5, 0.7);
    this._tone(o.node, t, p.td, 'triangle', p.f0 * k, p.f1, 1.1);
    if (!pos) this._noise(o.node, t + 0.02, p.nd * 1.6, 'lowpass', 500, 0.5, 0.35, 0.01);
  }
  dry() { if (!this.ready) return; const o = this._out(null, 0.35); this._noise(o.node, o.t, 0.03, 'highpass', 3000, 1, 0.8); this._tone(o.node, o.t, 0.03, 'square', 900, 600, 0.15); }
  click(delay = 0, bright = 1, vol = 0.4) { if (!this.ready) return; const o = this._out(null, vol); this._noise(o.node, o.t + delay, 0.035, 'bandpass', 2400 * bright, 3, 1); this._tone(o.node, o.t + delay, 0.03, 'square', 320 * bright, 180, 0.2); }
  reload(cls, dur) {
    if (!this.ready) return;
    this.click(dur * 0.16, 0.8); this.click(dur * 0.2, 1.3, 0.25);          // mag out
    this.click(dur * 0.58, 0.7, 0.5); this.click(dur * 0.62, 1.1, 0.3);      // mag in
    if (cls === 'shotgun') { for (let i = 1; i < 4; i++) this.click(dur * (0.2 + i * 0.13), 0.9, 0.35); }
    this.click(dur * 0.86, 1.6, 0.45); this.click(dur * 0.92, 1.0, 0.5);     // bolt / charge
  }
  pump(delay = 0.25) { this.click(delay, 0.7, 0.5); this.click(delay + 0.16, 1.0, 0.5); }
  swap() { if (!this.ready) return; const o = this._out(null, 0.25); this._noise(o.node, o.t, 0.12, 'bandpass', 1500, 1.2, 0.7, 0.03); this.click(0.12, 1.2, 0.2); }
  whiz(pos) { if (!this.ready) return; const o = this._out(null, 0.22); const f = this._noise(o.node, o.t, 0.14, 'bandpass', 3200, 6, 1, 0.02); f.frequency.exponentialRampToValueAtTime(900, o.t + 0.14); }
  impact(pos, metal) { if (!this.ready) return; const o = this._out(pos, 0.5, 0.1); if (!o) return; this._noise(o.node, o.t, 0.06, 'bandpass', metal ? 3600 : 1400, metal ? 8 : 1.5, 0.9); if (metal) this._tone(o.node, o.t, 0.09, 'sine', 2600 + Math.random() * 1500, 1800, 0.25); }
  explosion(pos, scale = 1) {
    if (!this.ready) return; const o = this._out(pos, 1.6 * scale, 0.7); if (!o) return; const t = o.t;
    this._tone(o.node, t, 0.7, 'sine', 110, 26, 1.6); this._noise(o.node, t, 0.9, 'lowpass', 700, 0.6, 1.3); this._noise(o.node, t, 0.12, 'highpass', 2500, 0.5, 0.8);
    this._noise(o.node, t + 0.1, 1.6, 'lowpass', 220, 0.5, 0.7, 0.2);
  }
  grenadeBounce(pos) { if (!this.ready) return; const o = this._out(pos, 0.5); if (!o) return; this._tone(o.node, o.t, 0.05, 'square', 1400, 900, 0.3); this._noise(o.node, o.t, 0.04, 'bandpass', 2500, 4, 0.6); }

  // ---- player feedback ----
  footstep(run, pos = null) { if (!this.ready) return; const o = this._out(pos, pos ? 0.5 : (run ? 0.26 : 0.17)); if (!o) return; const k = 0.85 + Math.random() * 0.3; this._noise(o.node, o.t, 0.07, 'lowpass', 520 * k, 0.8, 1, 0.004); this._noise(o.node, o.t + 0.012, 0.035, 'bandpass', 1900 * k, 1.5, 0.28); }
  land() { if (!this.ready) return; const o = this._out(null, 0.4); this._noise(o.node, o.t, 0.14, 'lowpass', 330, 0.7, 1); this._tone(o.node, o.t, 0.1, 'sine', 90, 45, 0.6); }
  hitmarker(head) { if (!this.ready) return; const o = this._out(null, 0.3); this._tone(o.node, o.t, 0.05, 'square', head ? 2100 : 1500, head ? 1700 : 1150, 0.5); this._noise(o.node, o.t, 0.025, 'highpass', 5000, 1, 0.5); if (head) this._tone(o.node, o.t + 0.04, 0.09, 'sine', 2700, 2600, 0.45); }
  kill() { if (!this.ready) return; const o = this._out(null, 0.33); this._tone(o.node, o.t, 0.09, 'triangle', 660, 660, 0.7); this._tone(o.node, o.t + 0.07, 0.16, 'triangle', 990, 990, 0.7); }
  hurt() { if (!this.ready) return; const o = this._out(null, 0.5); this._noise(o.node, o.t, 0.12, 'lowpass', 600, 1, 1); this._tone(o.node, o.t, 0.14, 'sine', 140, 60, 0.9); }
  armorHit() { if (!this.ready) return; const o = this._out(null, 0.35); this._noise(o.node, o.t, 0.08, 'bandpass', 2800, 5, 1); this._tone(o.node, o.t, 0.1, 'sine', 1800, 1200, 0.3); }
  heal() { if (!this.ready) return; const o = this._out(null, 0.3); [523, 659, 784].forEach((f, i) => this._tone(o.node, o.t + i * 0.09, 0.22, 'sine', f, f, 0.5, 0.02)); }
  ui(kind = 'click') { if (!this.ready) return; const o = this._out(null, 0.22); if (kind === 'hover') this._tone(o.node, o.t, 0.04, 'square', 880, 880, 0.2); else if (kind === 'back') this._tone(o.node, o.t, 0.1, 'square', 520, 330, 0.4); else { this._tone(o.node, o.t, 0.06, 'square', 660, 990, 0.4); this._noise(o.node, o.t, 0.03, 'highpass', 4000, 1, 0.3); } }
  chestOpen(tier = 0) {
    if (!this.ready) return; const o = this._out(null, 0.42, 0.4); const t = o.t;
    this._noise(o.node, t, 0.25, 'bandpass', 500, 1.2, 0.8, 0.03); this._tone(o.node, t, 0.2, 'sawtooth', 90, 140, 0.3);                 // lid creak
    const base = [392, 440, 494, 523][tier]; const steps = [1, 1.25, 1.5, 2, 2.5].slice(0, 3 + Math.min(2, tier));
    steps.forEach((m, i) => { this._tone(o.node, t + 0.22 + i * 0.075, 0.5, 'triangle', base * m, base * m, 0.5, 0.01); this._tone(o.node, t + 0.22 + i * 0.075, 0.5, 'sine', base * m * 2, base * m * 2, 0.2, 0.01); });
    if (tier >= 2) this._noise(o.node, t + 0.3, 1.2, 'highpass', 6000, 0.5, 0.25, 0.3);
  }
  loot(i = 0) { if (!this.ready) return; const o = this._out(null, 0.3); const f = 880 * Math.pow(1.122, i % 6); this._tone(o.node, o.t, 0.1, 'triangle', f, f * 1.5, 0.6); this._tone(o.node, o.t + 0.05, 0.14, 'sine', f * 2, f * 2, 0.3); }
  levelUp() { if (!this.ready) return; const o = this._out(null, 0.42, 0.3); [523, 659, 784, 1047, 1319].forEach((f, i) => { this._tone(o.node, o.t + i * 0.1, 0.4, 'triangle', f, f, 0.55, 0.01); this._tone(o.node, o.t + i * 0.1, 0.4, 'square', f / 2, f / 2, 0.12, 0.01); }); }
  streak() { if (!this.ready) return; const o = this._out(null, 0.4, 0.2); [440, 554, 659, 880].forEach((f, i) => this._tone(o.node, o.t + i * 0.07, 0.22, 'sawtooth', f, f, 0.3, 0.01)); }
  announce(kind = 'start') {
    if (!this.ready) return; const o = this._out(null, 0.4, 0.4); const t = o.t;
    if (kind === 'start') { this._tone(o.node, t, 0.5, 'sawtooth', 110, 110, 0.5, 0.05); this._tone(o.node, t + 0.18, 0.5, 'sawtooth', 165, 165, 0.45, 0.05); this._tone(o.node, t + 0.36, 0.9, 'sawtooth', 220, 220, 0.5, 0.05); }
    else if (kind === 'win') [392, 523, 659, 784, 1047].forEach((f, i) => this._tone(o.node, t + i * 0.13, 0.7, 'triangle', f, f, 0.5, 0.02));
    else if (kind === 'lose') [392, 349, 311, 233].forEach((f, i) => this._tone(o.node, t + i * 0.22, 0.8, 'sawtooth', f / 2, f / 2, 0.4, 0.04));
    else if (kind === 'warn') { this._tone(o.node, t, 0.16, 'square', 880, 880, 0.3); this._tone(o.node, t + 0.22, 0.16, 'square', 880, 880, 0.3); }
  }
  jet() { if (!this.ready) return; const o = this._out(null, 0.5, 0.5); const f = this._noise(o.node, o.t, 2.6, 'bandpass', 500, 1.2, 1, 1.0); f.frequency.exponentialRampToValueAtTime(2600, o.t + 1.4); f.frequency.exponentialRampToValueAtTime(300, o.t + 2.6); }

  // ---- ambience + music beds ----
  _startBeds() {
    const ctx = this.ctx, t = ctx.currentTime;
    this.ambGain = ctx.createGain(); this.ambGain.gain.value = 0; this.ambGain.connect(this.master);
    const wind = ctx.createBufferSource(); wind.buffer = this.noiseBuf; wind.loop = true;
    const wf = ctx.createBiquadFilter(); wf.type = 'lowpass'; wf.frequency.value = 380; const wg = ctx.createGain(); wg.gain.value = 0.11;
    const lfo = ctx.createOscillator(); lfo.frequency.value = 0.11; const lg = ctx.createGain(); lg.gain.value = 170; lfo.connect(lg); lg.connect(wf.frequency); lfo.start(t);
    wind.connect(wf); wf.connect(wg); wg.connect(this.ambGain); wind.start(t);
    for (const f of [55, 55.6, 110.3]) { const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f; const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 130; const g = ctx.createGain(); g.gain.value = 0.02; o.connect(lp); lp.connect(g); g.connect(this.ambGain); o.start(t); }
    // dark menu / tension pad
    this.musicGain = ctx.createGain(); this.musicGain.gain.value = 0; this.musicGain.connect(this.master);
    const mf = ctx.createBiquadFilter(); mf.type = 'lowpass'; mf.frequency.value = 420; mf.Q.value = 3; mf.connect(this.musicGain);
    const ml = ctx.createOscillator(); ml.frequency.value = 0.07; const mlg = ctx.createGain(); mlg.gain.value = 240; ml.connect(mlg); mlg.connect(mf.frequency); ml.start(t);
    for (const f of [73.42, 110, 146.83, 174.61, 220.5]) { const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f; o.detune.value = (Math.random() - 0.5) * 14; const g = ctx.createGain(); g.gain.value = 0.05; o.connect(g); g.connect(mf); o.start(t); }
    const send = ctx.createGain(); send.gain.value = 0.5; mf.connect(send); send.connect(this.reverb);
  }
  ambience(on) { this.ambOn = on; if (this.ambGain) this.ambGain.gain.setTargetAtTime(on ? 1 : 0.35, this.ctx.currentTime, 0.8); }
  music(level) { if (this.musicGain) this.musicGain.gain.setTargetAtTime(level, this.ctx.currentTime, 1.2); }

  update(dt) {
    if (!this.ready) return;
    this.nextSiren -= dt; this.nextPops -= dt; this.nextRumble -= dt;
    if (this.nextSiren <= 0) { // far-off siren
      this.nextSiren = 22 + Math.random() * 30; const ctx = this.ctx, t = ctx.currentTime;
      const o = ctx.createOscillator(); o.type = 'sawtooth'; const g = ctx.createGain(); const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 900;
      for (let i = 0; i < 5; i++) { o.frequency.setValueAtTime(620, t + i * 1.2); o.frequency.linearRampToValueAtTime(960, t + i * 1.2 + 0.6); o.frequency.linearRampToValueAtTime(620, t + i * 1.2 + 1.2); }
      g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.02, t + 1.5); g.gain.linearRampToValueAtTime(0.0001, t + 6);
      o.connect(lp); lp.connect(g); g.connect(this.master); const s = ctx.createGain(); s.gain.value = 1.2; g.connect(s); s.connect(this.reverb); o.start(t); o.stop(t + 6.1);
    }
    if (this.nextPops <= 0) { // distant firefight
      this.nextPops = 5 + Math.random() * 10; const o = this._out(null, 0.05, 1.5); const n = 2 + ((Math.random() * 6) | 0);
      for (let i = 0; i < n; i++) this._noise(o.node, o.t + i * (0.09 + Math.random() * 0.05), 0.12, 'lowpass', 420, 0.8, 1);
    }
    if (this.nextRumble <= 0) { // distant detonation
      this.nextRumble = 25 + Math.random() * 40; const o = this._out(null, 0.09, 1.2);
      this._noise(o.node, o.t, 1.8, 'lowpass', 130, 0.6, 1, 0.15); this._tone(o.node, o.t, 1.2, 'sine', 60, 28, 0.8, 0.1);
    }
  }
}
