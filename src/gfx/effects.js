// Visual effects: two pooled billboard particle systems (lit smoke / dust / debris and additive
// fire / sparks / glow), tracers, lit bullet-hole and scorch decals, staged explosions, steam and
// fire emitters, and the atmosphere (drizzle, motes, low mist). Particles are not lit by the scene:
// smoke takes an ambient term derived from the fog colour plus the fire, muzzle and blast lights.
import * as THREE from 'three';
import { ringTexture } from './textures.js';
import { smokeAtlas, glowAtlas, decalAtlas, SMOKE_GRID, GLOW_GRID, DECAL, barrelModel, grenadeModel } from './fxtextures.js';

// ---------------------------------------------------------------- look constants (tune by eye)
const SMOKE_AMBIENT = [0.17, 0.165, 0.185]; // light every smoke / dust / mist particle receives even in the dark (city glow)
const SMOKE_FOG_TINT = 5;      // how strongly the fog colour is added to that ambient light
const FIRE_LIGHT = 1.5;        // how brightly a fire lights the smoke around it
const BOOM_LIGHT = 7;          // same for an explosion (fades with the explosion light)
const MUZZLE_LIGHT = 1.2;      // same for muzzle flashes
const FIRE_GAIN = 1.0;         // flame brightness; above 1 feeds the bloom harder
const FLAME_RATE = 0.04;       // seconds between flame tongues of one fire
const STEAM_ALPHA = 0.2;       // opacity of steam columns
const STEAM_RATE = 0.15;       // seconds between steam puffs of one vent (doubled beyond 45 m)
const WIND = [0.55, 0.2];      // slow wind in m/s (x, z): bends steam, smoke, mist and the drizzle
const MAX_SCREEN = 0.62;       // no sprite may cover more than this fraction of the screen height (overdraw guard)
const SPARK_MIN_PX = 1.4;      // sparks never get thinner than this on screen
const SMOKE_MAX = 1100, GLOW_MAX = 1700; // particle pools
const TRACER_COLOR = [3.4, 2.4, 1.0];    // tracer core colour (above 1 for the bloom)
const TRACER_WIDTH = 0.1;      // metres across the whole streak including its glow; the core is about a fifth of it
const TRACER_MIN_PX = 3.5;     // minimum on-screen width, so tracers still read at 100 m
const DRIZZLE_COUNT = 1200;    // rain streaks in the box around the camera
const DRIZZLE_ALPHA = 0.2;     // streak opacity (keep low: it must never hide enemies)
const DRIZZLE_GAIN = 2.2;      // streak brightness relative to the smoke ambient
const DRIZZLE_LEN = 0.2, DRIZZLE_W = 0.005, DRIZZLE_SPEED = 7.5; // streak length / width in metres, fall speed in m/s
const DRIZZLE_BOX = [22, 14, 22];
const MOTE_COUNT = 360, MOTE_ALPHA = 0.5; // drifting dust and ash; they only show where light falls on them
const MIST_COUNT = 36;         // low mist sheets in a 90 m box around the camera
const MIST_ALPHA = 0.075;      // peak opacity of a sheet
const MIST_NEAR = 5;           // sheets fade out closer than about twice this, so none ever fills the view
const MIST_BOX = 90;

// ---------------------------------------------------------------- particle kinds
// f0 / fn: atlas cells, rot: random start angle, spin: rad/s, stretch: seconds of velocity smear
// (the sprite aligns to its motion), mode: erosion strength (lit) or 0 plain / 1 fire / 2 cooling
// (additive), fi: fade-in share of life, fo: fade-out exponent (-1 = legacy curve), grow: size
// ease-out exponent, wind: how much the wind carries it (needs drag > 0).
const K = (f0, fn, o) => ({ f0, fn, rot: 1, spin: 0, stretch: 0, mode: 0, fi: 0.1, fo: 1.5, grow: 1, wind: 0, ...o });
const PUFF = 0, DUST = 1, CHIP = 2, DROP = 3, STEAM = 4, BOOM = 5;
const SMOKE_KINDS = [
  K(0, 8, { spin: 0.35, mode: 0.8, fi: 0.12, fo: 1.4, grow: 2, wind: 1 }),
  K(8, 2, { spin: 0.7, mode: 1, fi: 0.05, fo: 1.2, grow: 2.6, wind: 0.6 }),
  K(12, 2, { spin: 11, fi: 0.02, fo: 0.3 }),
  K(14, 1, { rot: 0, stretch: 0.025, fi: 0.02, fo: 0.5 }),
  K(0, 8, { spin: 0.4, mode: 1, fi: 0.22, fo: 1.3, grow: 1.7, wind: 1 }),
  K(0, 8, { spin: 0.5, mode: 0.7, fi: 0.16, fo: 1.5, grow: 2.4, wind: 0.8 }),
];
const GLOW = 0, FLAME = 1, FIREBALL = 2, SPARK = 3, EMBER = 4, FLASH = 5, DOT = 6;
const GLOW_KINDS = [
  K(0, 1, { rot: 0, fi: 0.125, fo: -1 }),
  K(1, 3, { rot: 0, stretch: 0.32, mode: 1, fi: 0.18, fo: 0.9, wind: 0.35 }),
  K(4, 1, { spin: 1.4, mode: 1, fi: 0.04, fo: 0.8, grow: 2.6 }),
  K(5, 1, { rot: 0, stretch: 0.03, mode: 2, fi: 0.02, fo: 0.5 }),
  K(6, 1, { rot: 0, mode: 2, fi: 0.08, fo: 0.7, wind: 0.8 }),
  K(7, 1, { fi: 0.001, fo: 1 }),
  K(6, 1, { rot: 0, fi: 0.05, fo: 0.8 }),
];

// ---------------------------------------------------------------- shaders
const LIGHTS = 'uniform vec3 uAmb; uniform vec4 uL[5]; uniform vec3 uLC[5];';
const VERT = `
attribute vec4 iPos; attribute vec4 iCol; attribute vec4 iMisc; attribute vec3 iStreak;
uniform float uScale; uniform float uMaxTan; uniform float uMinPx; uniform float uFogDensity; uniform vec2 uGrid;
varying vec4 vColor; varying vec2 vUv; varying vec3 vMisc;
#ifdef LIT
${LIGHTS}
varying vec3 vLit; varying vec2 vUp;
#endif
void main() {
  vec4 mv = viewMatrix * vec4(iPos.xyz, 1.0);
  float dist = max(0.05, -mv.z);
  float size = min(iPos.w, dist * uMaxTan);
  float fade = smoothstep(0.15, 0.3 + size * 0.6, dist);
  vec2 sv = (viewMatrix * vec4(iStreak, 0.0)).xy;
  float sl = length(sv);
  float cr = cos(iMisc.x), sr = sin(iMisc.x);
  vec2 ax = vec2(cr, sr), ay = vec2(-sr, cr);
  float wide = size, len = size;
  if (sl > 0.0001) { ay = sv / sl; ax = vec2(ay.y, -ay.x); len = size + sl; wide = max(size, uMinPx * dist / uScale); fade *= clamp(size / wide, 0.3, 1.0); }
  vec2 off = ax * (position.x * wide) + ay * (position.y * len);
  mv.xy += off;
  vColor = vec4(iCol.rgb, iCol.a * fade);
  vUv = (vec2(mod(iMisc.y, uGrid.x), floor(iMisc.y / uGrid.x)) + uv * 0.96 + 0.02) / uGrid;
  float fd = uFogDensity * dist;
  vMisc = vec3(iMisc.z, iMisc.w, 1.0 - exp(-fd * fd));
#ifdef LIT
  vec3 wp = iPos.xyz + vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]) * off.x + vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]) * off.y;
  vec3 lit = uAmb;
  for (int i = 0; i < 5; i++) { vec3 dl = uL[i].xyz - wp; lit += uLC[i] / (1.0 + dot(dl, dl) * uL[i].w); }
  vLit = lit;
  vUp = vec2(ax.y, ay.y);
#endif
  gl_Position = (vColor.a > 0.002 && iPos.w > 0.0) ? projectionMatrix * mv : vec4(2.0, 2.0, 2.0, 1.0);
}`;
// lit: RG of the atlas is a fake normal (shaded from above), B erodes the puff as it ages
const FRAG_LIT = `
uniform sampler2D map; uniform vec3 uFogColor;
varying vec4 vColor; varying vec2 vUv; varying vec3 vMisc; varying vec3 vLit; varying vec2 vUp;
void main() {
  vec4 t = texture2D(map, vUv);
  float e = vMisc.x * vMisc.y * 1.15 - 0.4;
  float a = vColor.a * t.a * smoothstep(e, e + 0.4, t.b + t.a * 0.5);
  if (a < 0.004) discard;
  vec3 c = vColor.rgb * vLit * (0.74 + 0.4 * dot(t.rg * 2.0 - 1.0, vUp));
  gl_FragColor = vec4(mix(c, uFogColor, vMisc.z), a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;
// additive: mode 1 maps the atlas heat through a black-body ramp, mode 2 cools to red with age
const FRAG_ADD = `
uniform sampler2D map;
varying vec4 vColor; varying vec2 vUv; varying vec3 vMisc;
vec3 fireRamp(float h) {
  vec3 c = mix(vec3(0.5, 0.05, 0.01), vec3(1.0, 0.3, 0.04), smoothstep(0.0, 0.45, h));
  c = mix(c, vec3(1.0, 0.7, 0.26), smoothstep(0.4, 0.8, h));
  return mix(c, vec3(1.0, 0.92, 0.72), smoothstep(0.8, 1.0, h)) * (0.3 + 1.9 * h);
}
void main() {
  vec4 t = texture2D(map, vUv);
  float k = vMisc.x;
  float a = t.a;
  vec3 c = vColor.rgb;
  if (vMisc.y > 0.5 && vMisc.y < 1.5) {
    float e = k * 0.95 - 0.3;
    a = t.a * smoothstep(e, e + 0.35, t.b + t.a * 0.45);
    c *= fireRamp(clamp(a * mix(t.r * 1.6, t.r * 0.7, k), 0.0, 1.0));
  } else if (vMisc.y > 1.5) {
    c *= mix(vec3(1.0), vec3(1.0, 0.3, 0.05), k * k);
  }
  a *= vColor.a * (1.0 - vMisc.z);
  if (a < 0.003) discard;
  gl_FragColor = vec4(c, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;
const TAIL = `
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;
const f3 = (v) => v.toFixed(4);

const QUAD = new Float32Array([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0]), QUAD_UV = new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]), QUAD_IDX = [0, 1, 2, 0, 2, 3];
const inst = (arr, n) => new THREE.InstancedBufferAttribute(arr, n).setUsage(THREE.DynamicDrawUsage);

// A pool of camera-facing quads drawn in one call. Slots are reused in a ring, so the draw order
// stays stable (no popping between overlapping puffs) and a full pool recycles its oldest particle.
class Particles {
  constructor(scene, max, texture, grid, kinds, lit, U) {
    this.max = max; this.head = 0; this.hi = 0; this.live = 0; this.kinds = kinds;
    this.pos = new Float32Array(max * 4); this.col = new Float32Array(max * 4); this.misc = new Float32Array(max * 4); this.streak = new Float32Array(max * 3);
    this.vel = new Float32Array(max * 3); this.life = new Float32Array(max); this.maxLife = new Float32Array(max);
    this.s0 = new Float32Array(max); this.s1 = new Float32Array(max); this.a0 = new Float32Array(max);
    this.drag = new Float32Array(max); this.grav = new Float32Array(max); this.spin = new Float32Array(max); this.kind = new Uint8Array(max);
    const geo = this.geo = new THREE.InstancedBufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(QUAD, 3)); geo.setAttribute('uv', new THREE.BufferAttribute(QUAD_UV, 2)); geo.setIndex(QUAD_IDX);
    this.attrs = [inst(this.pos, 4), inst(this.col, 4), inst(this.misc, 4), inst(this.streak, 3)];
    geo.setAttribute('iPos', this.attrs[0]); geo.setAttribute('iCol', this.attrs[1]); geo.setAttribute('iMisc', this.attrs[2]); geo.setAttribute('iStreak', this.attrs[3]);
    geo.instanceCount = 0;
    this.mat = new THREE.ShaderMaterial({
      uniforms: { map: { value: texture }, uGrid: { value: new THREE.Vector2(grid[0], grid[1]) }, uScale: U.uScale, uMaxTan: U.uMaxTan, uMinPx: U.uMinPx, uFogColor: U.uFogColor, uFogDensity: U.uFogDensity, uAmb: U.uAmb, uL: U.uL, uLC: U.uLC },
      defines: lit ? { LIT: 1 } : {}, vertexShader: VERT, fragmentShader: lit ? FRAG_LIT : FRAG_ADD,
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: lit ? THREE.NormalBlending : THREE.AdditiveBlending,
    });
    this.mesh = new THREE.Mesh(geo, this.mat); this.mesh.frustumCulled = false; this.mesh.renderOrder = lit ? 5 : 6; scene.add(this.mesh);
  }
  // size0 / size1 are diameters in metres; drag pulls the velocity towards the wind; positive gravity falls and bounces
  emit(x, y, z, vx, vy, vz, life, s0, s1, r, g, b, a, drag = 0, grav = 0, kind = 0) {
    const i = this.head, i3 = i * 3, i4 = i * 4, k = this.kinds[kind] || this.kinds[0];
    this.head = (i + 1) % this.max; if (i >= this.hi) this.hi = i + 1;
    this.pos[i4] = x; this.pos[i4 + 1] = y; this.pos[i4 + 2] = z; this.pos[i4 + 3] = s0;
    this.vel[i3] = vx; this.vel[i3 + 1] = vy; this.vel[i3 + 2] = vz;
    this.streak[i3] = vx * k.stretch; this.streak[i3 + 1] = vy * k.stretch; this.streak[i3 + 2] = vz * k.stretch;
    this.life[i] = life; this.maxLife[i] = life; this.s0[i] = s0; this.s1[i] = s1; this.a0[i] = a;
    this.col[i4] = r; this.col[i4 + 1] = g; this.col[i4 + 2] = b; this.col[i4 + 3] = 0;
    this.misc[i4] = k.rot ? Math.random() * 6.283 : 0; this.misc[i4 + 1] = k.f0 + ((Math.random() * k.fn) | 0); this.misc[i4 + 2] = 0; this.misc[i4 + 3] = k.mode;
    this.spin[i] = k.spin ? (Math.random() * 2 - 1) * k.spin : 0;
    this.drag[i] = drag; this.grav[i] = grav; this.kind[i] = kind < this.kinds.length ? kind : 0;
  }
  update(dt, wx, wz) {
    const { pos, vel, life, maxLife, col, misc, streak, kinds } = this; let live = 0;
    for (let i = 0; i < this.hi; i++) {
      if (life[i] <= 0) continue;
      const i3 = i * 3, i4 = i * 4;
      life[i] -= dt;
      if (life[i] <= 0) { pos[i4 + 3] = 0; col[i4 + 3] = 0; continue; }
      live++;
      const kd = kinds[this.kind[i]], k = 1 - life[i] / maxLife[i], dr = this.drag[i], gr = this.grav[i];
      let vx = vel[i3], vy = vel[i3 + 1], vz = vel[i3 + 2];
      if (dr > 0) { const d = Math.exp(-dr * dt), ax = wx * kd.wind, az = wz * kd.wind; vx = ax + (vx - ax) * d; vy *= d; vz = az + (vz - az) * d; }
      vy -= gr * dt;
      let y = pos[i4 + 1] + vy * dt;
      if (gr > 0 && y < 0.02) { y = 0.02; vy *= -0.3; vx *= 0.6; vz *= 0.6; }
      pos[i4] += vx * dt; pos[i4 + 1] = y; pos[i4 + 2] += vz * dt;
      vel[i3] = vx; vel[i3 + 1] = vy; vel[i3 + 2] = vz;
      pos[i4 + 3] = this.s0[i] + (this.s1[i] - this.s0[i]) * (kd.grow === 1 ? k : 1 - Math.pow(1 - k, kd.grow));
      col[i4 + 3] = this.a0[i] * Math.min(1, k / kd.fi) * (kd.fo < 0 ? 1 - k * k : Math.pow(1 - k, kd.fo));
      misc[i4] += this.spin[i] * dt; misc[i4 + 2] = k;
      if (kd.stretch > 0) { streak[i3] = vx * kd.stretch; streak[i3 + 1] = vy * kd.stretch; streak[i3 + 2] = vz * kd.stretch; }
    }
    while (this.hi > 0 && life[this.hi - 1] <= 0) this.hi--;
    this.live = live; this.geo.instanceCount = this.hi;
    if (this.hi > 0) for (const a of this.attrs) { a.clearUpdateRanges(); a.addUpdateRange(0, this.hi * a.itemSize); a.needsUpdate = true; }
  }
}

// n quads that wrap around the camera: every vertex carries the quad's seed position, its corner
// (x -0.5..0.5, y 0..1) and two random numbers; the vertex shader does the rest.
function quadCloud(n, bx, by, bz) {
  const pos = new Float32Array(n * 12), c = new Float32Array(n * 16), idx = new Uint16Array(n * 6);
  for (let i = 0; i < n; i++) {
    const x = Math.random() * bx, y = Math.random() * by, z = Math.random() * bz, r1 = Math.random(), r2 = Math.random(), v = i * 4;
    for (let k = 0; k < 4; k++) { const p = (v + k) * 3, q = (v + k) * 4; pos[p] = x; pos[p + 1] = y; pos[p + 2] = z; c[q] = k === 1 || k === 2 ? 0.5 : -0.5; c[q + 1] = k > 1 ? 1 : 0; c[q + 2] = r1; c[q + 3] = r2; }
    idx[i * 6] = v; idx[i * 6 + 1] = v + 1; idx[i * 6 + 2] = v + 2; idx[i * 6 + 3] = v; idx[i * 6 + 4] = v + 2; idx[i * 6 + 5] = v + 3;
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('aC', new THREE.BufferAttribute(c, 4)); g.setIndex(new THREE.BufferAttribute(idx, 1));
  return g;
}

const _m = new THREE.Matrix4(), _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _s = new THREE.Vector3(), _d = new THREE.Vector3(), _c = new THREE.Color();
const Z = new THREE.Vector3(0, 0, 1);
const rnd = (a, b) => a + Math.random() * (b - a);
const pick = (a) => a[(Math.random() * a.length) | 0];

export class Effects {
  constructor(gfx) {
    this.gfx = gfx; const scene = this.scene = gfx.scene;
    this.trauma = 0; this.time = 0;
    this.wet = 1; // drizzle strength 0..1: lower it wherever the camera is under cover
    const U = this.U = {
      uScale: { value: 500 }, uMaxTan: { value: 0.7 }, uMinPx: { value: SPARK_MIN_PX }, uFogColor: { value: new THREE.Color() }, uFogDensity: { value: 0.01 },
      uAmb: { value: new THREE.Vector3(SMOKE_AMBIENT[0], SMOKE_AMBIENT[1], SMOKE_AMBIENT[2]) }, uL: { value: new Float32Array(20) }, uLC: { value: new Float32Array(15) },
      uTime: { value: 0 }, uCam: { value: new THREE.Vector3() }, uWind: { value: new THREE.Vector2(WIND[0], WIND[1]) },
    };
    const smokeTex = smokeAtlas();
    this.smoke = new Particles(scene, SMOKE_MAX, smokeTex, SMOKE_GRID, SMOKE_KINDS, true, U);
    this.glow = new Particles(scene, GLOW_MAX, glowAtlas(), GLOW_GRID, GLOW_KINDS, false, U);

    // tracers: instanced view-aligned ribbons with a hot core and a soft glow
    this.tracers = [];
    for (let i = 0; i < 64; i++) this.tracers.push({ on: false, from: new THREE.Vector3(), dir: new THREE.Vector3(), dist: 0, skip: 0, head: 0, speed: 0, len: 0 });
    const tg = this.tracerGeo = new THREE.InstancedBufferGeometry();
    tg.setAttribute('position', new THREE.BufferAttribute(QUAD, 3)); tg.setAttribute('uv', new THREE.BufferAttribute(QUAD_UV, 2)); tg.setIndex(QUAD_IDX);
    tg.setAttribute('iA', this.trA = inst(new Float32Array(64 * 3), 3)); tg.setAttribute('iB', this.trB = inst(new Float32Array(64 * 3), 3)); tg.instanceCount = 0;
    this.tracerMesh = new THREE.Mesh(tg, new THREE.ShaderMaterial({
      uniforms: { uScale: U.uScale, uColor: { value: new THREE.Vector3(TRACER_COLOR[0], TRACER_COLOR[1], TRACER_COLOR[2]) } },
      vertexShader: `attribute vec3 iA; attribute vec3 iB; uniform float uScale; varying vec2 vUv;
        void main() {
          vec3 a = (viewMatrix * vec4(iA, 1.0)).xyz;
          vec3 b = (viewMatrix * vec4(iB, 1.0)).xyz;
          vec3 p = mix(a, b, uv.y);
          vec3 side = cross(b - a, p);
          float sl = length(side);
          side = sl > 0.00001 ? side / sl : vec3(1.0, 0.0, 0.0);
          float w = max(${f3(TRACER_WIDTH)}, ${f3(TRACER_MIN_PX)} * max(0.1, -p.z) / uScale);
          p += side * (position.x * w);
          vUv = uv;
          gl_Position = projectionMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: `uniform vec3 uColor; varying vec2 vUv;
        void main() {
          float x = abs(vUv.x - 0.5) * 2.0;
          float core = smoothstep(0.24, 0.06, x);
          float halo = (1.0 - x) * (1.0 - x) * 0.28;
          float along = smoothstep(0.0, 0.6, vUv.y) * (0.3 + 0.7 * vUv.y) * smoothstep(1.0, 0.96, vUv.y);
          gl_FragColor = vec4(uColor, (core + halo) * along);${TAIL}`,
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    }));
    this.tracerMesh.frustumCulled = false; this.tracerMesh.renderOrder = 7; scene.add(this.tracerMesh);

    // decals: lit, normal-mapped quads in two ring buffers (bullet marks, scorch marks). A per-instance
    // attribute picks the atlas cell, so every mark differs from its neighbours.
    const da = decalAtlas();
    const dm = new THREE.MeshStandardMaterial({ map: da.map, normalMap: da.normalMap, roughness: 0.86, metalness: 0, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
    dm.onBeforeCompile = (sh) => {
      sh.vertexShader = 'attribute vec3 aCell;\n' + sh.vertexShader.replace('#include <uv_vertex>', `#include <uv_vertex>
        #ifdef USE_MAP
          vMapUv = (aCell.xy + vMapUv * aCell.z) * 0.25;
        #endif
        #ifdef USE_NORMALMAP
          vNormalMapUv = (aCell.xy + vNormalMapUv * aCell.z) * 0.25;
        #endif`);
    };
    const layer = (max, order) => {
      const geo = new THREE.PlaneGeometry(1, 1), attr = inst(new Float32Array(max * 3), 3); geo.setAttribute('aCell', attr);
      const mesh = new THREE.InstancedMesh(geo, dm, max); mesh.frustumCulled = false; mesh.count = 0; mesh.renderOrder = order; mesh.receiveShadow = true; scene.add(mesh);
      return { mesh, attr, max, next: 0, count: 0 };
    };
    this.scorches = layer(16, 2); this.decals = layer(120, 3);
    this.decalMesh = this.decals.mesh; this.scorchMesh = this.scorches.mesh;

    // shock rings
    const ringMat = new THREE.MeshBasicMaterial({ map: ringTexture(), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, color: 0xffb060, side: THREE.DoubleSide });
    const ringGeo = new THREE.PlaneGeometry(1, 1); this.rings = [];
    for (let i = 0; i < 5; i++) { const m = new THREE.Mesh(ringGeo, ringMat.clone()); m.rotation.x = -Math.PI / 2; m.visible = false; m.renderOrder = 4; scene.add(m); this.rings.push({ m, t: 0, life: 0, size: 1 }); }

    // dynamic lights stay in the scene at zero intensity so shaders never recompile mid-fight
    this.muzzleLight = new THREE.PointLight(0xffc880, 0, 16, 1.8); scene.add(this.muzzleLight);
    this.boomLight = new THREE.PointLight(0xff8a3a, 0, 60, 1.6); scene.add(this.boomLight);

    this.emitters = []; this.fireLights = [];
    this.smoulders = []; this.smoulderNext = 0; // smoke that keeps rising from a fresh crater
    for (let i = 0; i < 6; i++) this.smoulders.push({ x: 0, y: 0, z: 0, t: 0, s: 1, acc: 0 });

    // ---- atmosphere: three draw calls, all animated in the vertex shader and wrapped around the camera
    const B = DRIZZLE_BOX;
    this.rainMat = new THREE.ShaderMaterial({
      uniforms: { uTime: U.uTime, uCam: U.uCam, uScale: U.uScale, uAlpha: { value: DRIZZLE_ALPHA }, uColor: { value: new THREE.Vector3(0.4, 0.42, 0.5) },
        uBox: { value: new THREE.Vector3(B[0], B[1], B[2]) }, uFall: { value: new THREE.Vector3(WIND[0] * 1.6, -DRIZZLE_SPEED, WIND[1] * 1.6) } },
      vertexShader: `attribute vec4 aC; uniform float uTime; uniform float uScale; uniform float uAlpha; uniform vec3 uCam; uniform vec3 uBox; uniform vec3 uFall;
        varying float vA; varying float vX;
        void main() {
          float sp = 0.75 + aC.z * 0.5;
          vec3 p = position + uFall * (uTime * sp);
          p = mod(p - uCam + uBox * 0.5, uBox) - uBox * 0.5 + uCam;
          vec3 a = (viewMatrix * vec4(p, 1.0)).xyz;
          vec3 d = (viewMatrix * vec4(normalize(uFall) * (${f3(DRIZZLE_LEN)} * sp), 0.0)).xyz;
          vec3 q = a + d * aC.y;
          vec3 side = cross(d, q);
          float sl = length(side);
          side = sl > 0.00001 ? side / sl : vec3(1.0, 0.0, 0.0);
          float dist = max(0.1, -q.z);
          float w = max(${f3(DRIZZLE_W)}, 1.2 * dist / uScale);
          q += side * (aC.x * w);
          vA = uAlpha * smoothstep(0.5, 1.8, dist) * smoothstep(uBox.x * 0.5, uBox.x * 0.28, dist) * clamp(${f3(DRIZZLE_W)} / w * 3.0, 0.3, 1.0) * (0.45 + 0.55 * aC.w);
          vX = aC.x * 2.0;
          gl_Position = projectionMatrix * vec4(q, 1.0);
        }`,
      fragmentShader: `uniform vec3 uColor; varying float vA; varying float vX;
        void main() {
          gl_FragColor = vec4(uColor, vA * (1.0 - abs(vX)));${TAIL}`,
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    });
    this.rain = new THREE.Mesh(quadCloud(DRIZZLE_COUNT, B[0], B[1], B[2]), this.rainMat); this.rain.frustumCulled = false; this.rain.renderOrder = 6; scene.add(this.rain);

    const N = MOTE_COUNT, mp = new Float32Array(N * 3), ms = new Float32Array(N * 3);
    for (let i = 0; i < N * 3; i++) { mp[i] = Math.random() * 30; ms[i] = Math.random(); }
    const mgeo = new THREE.BufferGeometry(); mgeo.setAttribute('position', new THREE.BufferAttribute(mp, 3)); mgeo.setAttribute('aSeed', new THREE.BufferAttribute(ms, 3));
    this.moteMat = new THREE.ShaderMaterial({
      uniforms: { uTime: U.uTime, uCam: U.uCam, uScale: U.uScale, uWind: U.uWind, uAmb: U.uAmb, uL: U.uL, uLC: U.uLC },
      vertexShader: `attribute vec3 aSeed; uniform float uTime; uniform float uScale; uniform vec3 uCam; uniform vec2 uWind; ${LIGHTS}
        varying vec4 vCol;
        void main() {
          vec3 p = position;
          p.y += uTime * (aSeed.x - 0.62) * 0.16;
          p.x += sin(uTime * 0.4 + aSeed.y * 6.28) * 0.5 + uTime * uWind.x;
          p.z += cos(uTime * 0.31 + aSeed.z * 6.28) * 0.5 + uTime * uWind.y;
          p = mod(p - uCam + 15.0, 30.0) - 15.0 + uCam;
          float ember = step(0.95, aSeed.z);
          vec4 mv = viewMatrix * vec4(p, 1.0);
          float d = max(0.1, -mv.z);
          vec3 lit = uAmb * 0.9;
          for (int i = 0; i < 5; i++) { vec3 dl = uL[i].xyz - p; lit += uLC[i] / (1.0 + dot(dl, dl) * uL[i].w); }
          float tw = 0.55 + 0.45 * sin(uTime * (1.5 + aSeed.x * 4.0) + aSeed.y * 40.0);
          float fade = smoothstep(15.0, 9.0, d) * smoothstep(0.5, 2.0, d);
          vCol = vec4(mix(lit * 0.75, vec3(2.4, 0.95, 0.25) * (0.6 + 0.4 * tw), ember), fade * mix(${f3(MOTE_ALPHA)} * tw, 0.9, ember));
          gl_PointSize = max(1.5, (0.012 + aSeed.x * 0.02 + ember * 0.012) * uScale / d);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `varying vec4 vCol;
        void main() {
          vec2 q = gl_PointCoord - 0.5;
          float a = max(0.0, 1.0 - dot(q, q) * 4.0);
          gl_FragColor = vec4(vCol.rgb, vCol.a * a * a);${TAIL}`,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    this.motes = new THREE.Points(mgeo, this.moteMat); this.motes.frustumCulled = false; this.motes.renderOrder = 4; scene.add(this.motes);

    this.mistMat = new THREE.ShaderMaterial({
      uniforms: { map: { value: smokeTex }, uTime: U.uTime, uCam: U.uCam, uWind: U.uWind, uAmb: U.uAmb, uL: U.uL, uLC: U.uLC, uFogColor: U.uFogColor, uFogDensity: U.uFogDensity, uAlpha: { value: MIST_ALPHA } },
      vertexShader: `attribute vec4 aC; uniform float uTime; uniform float uAlpha; uniform float uFogDensity; uniform vec3 uCam; uniform vec2 uWind; ${LIGHTS}
        varying vec2 vUv; varying vec4 vCol; varying float vFog;
        void main() {
          const float BOX = ${f3(MIST_BOX)};
          vec2 c = position.xz + uWind * (uTime * (0.5 + aC.w * 0.5));
          c = mod(c - uCam.xz + BOX * 0.5, BOX) - BOX * 0.5 + uCam.xz;
          float w = 9.0 + aC.z * 7.0;
          float h = 1.6 + fract(aC.z * 7.31) * 1.4;
          vec2 toCam = uCam.xz - c;
          float dl = max(0.001, length(toCam));
          vec2 r = vec2(toCam.y, -toCam.x) / dl;
          vec3 wp = vec3(c.x + r.x * aC.x * w, (aC.y - 0.3) * h, c.y + r.y * aC.x * w);
          float fade = smoothstep(${f3(MIST_NEAR)}, ${f3(MIST_NEAR * 2.2)}, dl) * smoothstep(BOX * 0.48, BOX * 0.3, dl) * (0.65 + 0.35 * sin(uTime * 0.21 + aC.w * 40.0));
          vec3 lit = uAmb;
          for (int i = 0; i < 5; i++) { vec3 d = uL[i].xyz - wp; lit += uLC[i] / (1.0 + dot(d, d) * uL[i].w); }
          vCol = vec4(lit * 0.8, uAlpha * fade);
          float f = 10.0 + step(0.5, aC.w);
          vUv = (vec2(mod(f, 4.0), floor(f / 4.0)) + vec2(aC.x + 0.5, aC.y) * 0.96 + 0.02) / 4.0;
          vec4 mv = viewMatrix * vec4(wp, 1.0);
          float fd = uFogDensity * max(0.0, -mv.z);
          vFog = 1.0 - exp(-fd * fd);
          gl_Position = fade > 0.002 ? projectionMatrix * mv : vec4(2.0, 2.0, 2.0, 1.0);
        }`,
      fragmentShader: `uniform sampler2D map; uniform vec3 uFogColor; varying vec2 vUv; varying vec4 vCol; varying float vFog;
        void main() {
          float a = texture2D(map, vUv).a * vCol.a;
          if (a < 0.003) discard;
          gl_FragColor = vec4(mix(vCol.rgb, uFogColor, vFog), a);${TAIL}`,
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
    });
    this.mist = new THREE.Mesh(quadCloud(MIST_COUNT, MIST_BOX, 1, MIST_BOX), this.mistMat); this.mist.frustumCulled = false; this.mist.renderOrder = 4; scene.add(this.mist);
  }

  // Prop models that live with the effect textures; the game builds its instances from these.
  barrelModel() { return barrelModel(); }
  grenadeModel() { return grenadeModel(); }

  // ----- persistent emitters -----
  addSteam(x, z, y = 0.05) { this.emitters.push({ type: 'steam', x, y, z, acc: Math.random(), n: 0, fl: 1 }); }
  addFire(x, y, z, size = 1, withLight = true) {
    const e = { type: 'fire', x, y, z, size, acc: 0, n: 0, fl: 1, light: null };
    if (withLight && this.fireLights.length < 3) { e.light = new THREE.PointLight(0xff7a2a, 120 * size, 26, 1.7); e.light.position.set(x, y + 1.4, z); this.scene.add(e.light); this.fireLights.push(e.light); }
    this.emitters.push(e);
  }

  shake(amount) { this.trauma = Math.min(1, this.trauma + amount); }

  flash(pos, scale = 1) {
    const sc = scale * rnd(0.7, 1.1);
    this.glow.emit(pos.x, pos.y, pos.z, 0, 0, 0, 0.055, sc, sc * 1.3, 2.6, 2.0, 1.2, 1, 0, 0, FLASH);
  }
  lightAt(pos, intensity = 90) { this.muzzleLight.position.copy(pos); this.muzzleLight.intensity = intensity; }

  // `skip` hides the first metres of the streak: the player's own tracer would otherwise fill the
  // screen when it is seen end-on while aiming down sights.
  tracer(from, to, speed = 240, skip = 0) {
    const dist = from.distanceTo(to); if (dist < skip + 2) return;
    let t = null; for (const c of this.tracers) if (!c.on) { t = c; break; }
    if (!t) return;
    t.on = true; t.from.copy(from); t.dir.copy(to).sub(from).divideScalar(dist); t.dist = dist; t.skip = skip; t.head = Math.min(dist, skip + 2.5); t.speed = speed; t.len = Math.min(7, dist * 0.5);
  }

  _stamp(L, x, y, z, nx, ny, nz, size, cell) {
    _d.set(nx, ny, nz); _q.setFromUnitVectors(Z, _d).multiply(_q2.setFromAxisAngle(Z, Math.random() * 6.283)); _p.set(x, y, z); _s.set(size, size, 1);
    _m.compose(_p, _q, _s); L.mesh.setMatrixAt(L.next, _m); L.attr.array.set(cell, L.next * 3);
    L.next = (L.next + 1) % L.max; L.count = Math.min(L.max, L.count + 1);
    L.mesh.count = L.count; L.mesh.instanceMatrix.needsUpdate = true; L.attr.needsUpdate = true;
  }
  decal(pos, nx, ny, nz, size = 0.16, cell = null) {
    this._stamp(this.decals, pos.x + nx * 0.012, pos.y + ny * 0.012, pos.z + nz * 0.012, nx, ny, nz, size, cell || pick(DECAL.pock));
  }

  impact(pos, nx, ny, nz, kind = 'concrete') {
    const g = this.glow, s = this.smoke, x = pos.x + nx * 0.04, y = pos.y + ny * 0.04, z = pos.z + nz * 0.04;
    if (kind === 'metal') { // bright ricochet sparks, a wisp of smoke, a small dent with a bare lip
      g.emit(x, y, z, 0, 0, 0, 0.07, 0.34, 0.12, 2.6, 2.0, 1.2, 1, 0, 0, GLOW);
      for (let i = 0; i < 9; i++) { const sp = rnd(2, 8); g.emit(x, y, z, nx * sp + rnd(-3.5, 3.5), ny * sp + rnd(-2, 4), nz * sp + rnd(-3.5, 3.5), rnd(0.15, 0.45), rnd(0.018, 0.03), 0.01, 2.8, 2.0, 1.0, 1, 0.8, 9.8, SPARK); }
      s.emit(x, y, z, nx * 0.5 + rnd(-0.2, 0.2), ny * 0.5 + 0.3, nz * 0.5 + rnd(-0.2, 0.2), rnd(0.4, 0.7), 0.08, rnd(0.35, 0.5), 0.5, 0.5, 0.52, 0.22, 3, 0, DUST);
      this.decal(pos, nx, ny, nz, rnd(0.07, 0.11), pick(DECAL.dent));
    } else { // dust jet along the normal, falling chips, a chipped crater
      for (let i = 0; i < 3; i++) { const sp = rnd(0.6, 2.6); s.emit(x, y, z, nx * sp + rnd(-0.5, 0.5), ny * sp + rnd(-0.1, 0.6), nz * sp + rnd(-0.5, 0.5), rnd(0.5, 1.1), 0.12, rnd(0.55, 1.0), 0.5, 0.48, 0.44, 0.38, 3.2, 0, DUST); }
      for (let i = 0; i < 4; i++) { const sp = rnd(1, 4), sz = rnd(0.018, 0.045); s.emit(x, y, z, nx * sp + rnd(-1.8, 1.8), ny * sp + rnd(-0.5, 2.8), nz * sp + rnd(-1.8, 1.8), rnd(0.35, 0.8), sz, sz, 0.42, 0.4, 0.37, 1, 0.3, 9.8, CHIP); }
      if (Math.random() < 0.3) for (let i = 0; i < 2; i++) { const sp = rnd(2, 6); g.emit(x, y, z, nx * sp + rnd(-2, 2), ny * sp + rnd(-1, 3), nz * sp + rnd(-2, 2), rnd(0.1, 0.25), 0.02, 0.01, 2.4, 1.7, 0.8, 1, 0.8, 9.8, SPARK); }
      this.decal(pos, nx, ny, nz, rnd(0.13, 0.22));
    }
  }

  // brief and restrained: a faint mist and a few dark droplets
  blood(pos, dir) {
    const s = this.smoke;
    s.emit(pos.x, pos.y, pos.z, -dir.x * 0.6, 0.3, -dir.z * 0.6, 0.28, 0.1, 0.42, 0.3, 0.02, 0.02, 0.4, 3, 0, DUST);
    for (let i = 0; i < 5; i++) s.emit(pos.x, pos.y, pos.z, -dir.x * rnd(0.5, 2.5) + rnd(-1.1, 1.1), rnd(-0.2, 1.7), -dir.z * rnd(0.5, 2.5) + rnd(-1.1, 1.1), rnd(0.22, 0.42), rnd(0.025, 0.05), 0.02, 0.28, 0.012, 0.012, 0.9, 1.5, 9, DROP);
  }

  lootBurst(pos, color) {
    const c = _c.set(color), g = this.glow;
    for (let i = 0; i < 22; i++) { const a = Math.random() * 6.283, sp = rnd(0.5, 2.2); g.emit(pos.x, pos.y + 0.3, pos.z, Math.cos(a) * sp, rnd(1.5, 4.5), Math.sin(a) * sp, rnd(0.5, 1.1), rnd(0.05, 0.09), 0.02, c.r * 2.2 + 0.3, c.g * 2.2 + 0.3, c.b * 2.2 + 0.3, 1, 1.2, 2.5, DOT); }
    g.emit(pos.x, pos.y + 0.4, pos.z, 0, 0.5, 0, 0.4, 0.6, 3.0, c.r, c.g, c.b, 0.8, 0, 0, GLOW);
  }

  ring(pos, size, life, color = 0xffb060) {
    let r = this.rings[0]; for (const c of this.rings) if (!c.m.visible) { r = c; break; }
    r.m.position.set(pos.x, pos.y + 0.06, pos.z); r.m.material.color.setHex(color); r.m.visible = true; r.t = 0; r.life = life; r.size = size;
  }

  // Stages: white flash -> fireball that erodes into rolling black smoke (lit from inside while the
  // blast light lasts) -> dust skirt along the ground, sparks and debris -> smoke rising off the crater.
  explosion(pos, scale = 1, camPos = null) {
    const g = this.glow, s = this.smoke, S = scale, x = pos.x, y = pos.y, z = pos.z, F = 1.5 * FIRE_GAIN;
    // the street or pavement under the blast (the game supplies groundAt); without it, guess from the height:
    // barrels blow up half a metre above the street they stand on, anything else marks the surface under it
    const floor = this.groundAt ? this.groundAt(x, y, z) : NaN;
    const ground = floor === floor ? floor : (y > 0.3 && y < 0.7 ? 0 : Math.max(0, y - 0.08));
    const marks = y - ground < 2.2; // a burst high in the air leaves no scorch on the ground
    g.emit(x, y + 0.6, z, 0, 0, 0, 0.13, 5 * S, 12 * S, 2.6, 2.3, 1.9, 1, 0, 0, GLOW);
    g.emit(x, y + 0.5, z, 0, 0, 0, 0.09, 6 * S, 9 * S, 3, 2.6, 2, 1, 0, 0, FLASH);
    for (let i = 0; i < 12; i++) {
      const a = Math.random() * 6.283, e = rnd(0.1, 1.4), ce = Math.cos(e), sp = rnd(2.5, 8) * S;
      g.emit(x + Math.cos(a) * ce * 0.3 * S, y + 0.4 + Math.sin(e) * 0.3 * S, z + Math.sin(a) * ce * 0.3 * S, Math.cos(a) * ce * sp, Math.sin(e) * sp + 1.5, Math.sin(a) * ce * sp, rnd(0.45, 0.85), rnd(1.3, 2.0) * S, rnd(2.8, 3.8) * S, F, F, F, 1, 3.2, -1.5, FIREBALL);
    }
    for (let i = 0; i < 13; i++) {
      const a = Math.random() * 6.283, sp = rnd(0.6, 4.5) * S;
      s.emit(x + rnd(-0.6, 0.6) * S, y + rnd(0.3, 1.4) * S, z + rnd(-0.6, 0.6) * S, Math.cos(a) * sp, rnd(1.2, 4.2), Math.sin(a) * sp, rnd(2.4, 4.2), 1.3 * S, rnd(4, 6.2) * S, 0.07, 0.065, 0.06, 0.8, 1.6, -0.35, BOOM);
    }
    if (y - ground < 1.5) for (let i = 0; i < 16; i++) {
      const a = (i + rnd(-0.4, 0.4)) / 16 * 6.283, sp = rnd(6, 11) * S;
      s.emit(x + Math.cos(a) * 0.6 * S, ground + 0.25, z + Math.sin(a) * 0.6 * S, Math.cos(a) * sp, rnd(0.2, 1.0), Math.sin(a) * sp, rnd(1.3, 2.2), 0.7 * S, rnd(2.2, 3.2) * S, 0.34, 0.31, 0.27, 0.32, 3, 0, DUST);
    }
    for (let i = 0; i < 34; i++) {
      const a = Math.random() * 6.283, e = rnd(0.05, 1.3), ce = Math.cos(e), sp = rnd(7, 20) * S;
      g.emit(x, y + 0.4, z, Math.cos(a) * ce * sp, Math.sin(e) * sp, Math.sin(a) * ce * sp, rnd(0.5, 1.2), rnd(0.035, 0.06), 0.02, 2.6, 1.7, 0.7, 1, 0.5, 13, SPARK);
    }
    for (let i = 0; i < 8; i++) g.emit(x + rnd(-0.8, 0.8) * S, y + rnd(0.3, 1.5), z + rnd(-0.8, 0.8) * S, rnd(-1.5, 1.5), rnd(1.5, 4.5), rnd(-1.5, 1.5), rnd(1.4, 2.8), 0.05, 0.02, 2.4, 1.3, 0.45, 1, 0.5, -0.5, EMBER);
    for (let i = 0; i < 12; i++) {
      const a = Math.random() * 6.283, sp = rnd(2, 9) * S, sz = rnd(0.07, 0.16);
      s.emit(x, y + 0.4, z, Math.cos(a) * sp, rnd(4, 11), Math.sin(a) * sp, rnd(1.0, 1.8), sz, sz, 0.09, 0.085, 0.08, 1, 0.2, 14, CHIP);
    }
    this.ring(y - ground < 1.5 ? _p.set(x, ground, z) : pos, 15 * S, 0.4, 0xffd9b0); // the shock ring hugs the ground when the blast is near it
    this.boomLight.position.set(x, y + 1.5, z); this.boomLight.intensity = 5000 * S;
    if (marks) this._stamp(this.scorches, x, ground + 0.02, z, 0, 1, 0, 7 * S, pick(DECAL.scorch));
    const sm = this.smoulders[this.smoulderNext]; this.smoulderNext = (this.smoulderNext + 1) % this.smoulders.length;
    sm.x = x; sm.y = (marks ? ground : y) + 0.3; sm.z = z; sm.t = 3.2; sm.s = S; sm.acc = 0;
    if (camPos) { const d = camPos.distanceTo(pos); this.shake(Math.max(0, 1 - d / 30) * 0.9 * S); }
  }

  // one of the five lights the smoke shader knows: colour premultiplied by strength, `fall` = 1 / radius^2
  _light(i, x, y, z, fall, r, g, b) {
    const L = this.U.uL.value, C = this.U.uLC.value;
    L[i * 4] = x; L[i * 4 + 1] = y; L[i * 4 + 2] = z; L[i * 4 + 3] = fall; C[i * 3] = r; C[i * 3 + 1] = g; C[i * 3 + 2] = b;
  }

  update(dt, camera) {
    this.time += dt; this.trauma = Math.max(0, this.trauma - dt * 1.4);
    const cam = camera.position, g = this.glow, s = this.smoke, t = this.time, U = this.U;
    const gust = 1 + 0.35 * Math.sin(t * 0.37) + 0.2 * Math.sin(t * 0.83 + 1.3), wx = WIND[0] * gust, wz = WIND[1] * gust;
    // emitters (skipped when far away); the three fires nearest the camera also light the smoke
    let n0 = null, n1 = null, n2 = null, d0 = 1e9, d1 = 1e9, d2 = 1e9;
    for (const e of this.emitters) {
      const dx = e.x - cam.x, dz = e.z - cam.z, dd = dx * dx + dz * dz;
      if (e.type === 'steam') {
        if (dd > 80 * 80) continue;
        e.acc = Math.min(e.acc + dt, 0.6); const step = dd > 45 * 45 ? STEAM_RATE * 2 : STEAM_RATE, puff = 0.75 + 0.25 * Math.sin(t * 0.7 + e.x);
        while (e.acc > step) {
          e.acc -= step;
          s.emit(e.x + rnd(-0.15, 0.15), e.y + 0.1, e.z + rnd(-0.15, 0.15), rnd(-0.25, 0.25), rnd(1.5, 2.6) * puff, rnd(-0.25, 0.25), rnd(3.2, 4.8), rnd(0.35, 0.55), rnd(2.6, 3.8), 0.8, 0.81, 0.84, STEAM_ALPHA * puff, 0.45, -0.12, STEAM);
        }
      } else {
        const z = e.size;
        e.fl = (95 + Math.sin(t * 17 + e.x) * 22 + Math.sin(t * 31) * 14) / 95;
        if (e.light) e.light.intensity = 95 * e.fl * z;
        if (dd > 110 * 110) continue;
        if (dd < d0) { n2 = n1; d2 = d1; n1 = n0; d1 = d0; n0 = e; d0 = dd; } else if (dd < d1) { n2 = n1; d2 = d1; n1 = e; d1 = dd; } else if (dd < d2) { n2 = e; d2 = dd; }
        e.acc = Math.min(e.acc + dt, 0.25); const F = 1.5 * FIRE_GAIN;
        while (e.acc > FLAME_RATE) {
          e.acc -= FLAME_RATE; e.n++;
          g.emit(e.x + rnd(-0.38, 0.38) * z, e.y + rnd(0.05, 0.3) * z, e.z + rnd(-0.38, 0.38) * z, rnd(-0.25, 0.25), rnd(1.5, 3.0) * z, rnd(-0.25, 0.25), rnd(0.45, 0.8), rnd(0.75, 1.15) * z, rnd(0.25, 0.45) * z, F, F, F, 1, 0.6, 0, FLAME);
          if (e.n % 5 === 0) s.emit(e.x + rnd(-0.3, 0.3) * z, e.y + rnd(0.9, 1.5) * z, e.z + rnd(-0.3, 0.3) * z, rnd(-0.2, 0.2), rnd(1.4, 2.4), rnd(-0.2, 0.2), rnd(3.5, 5.5), 0.8 * z, rnd(3.2, 4.6) * z, 0.085, 0.08, 0.078, 0.55, 0.14, -0.04, PUFF);
          if (e.n % 5 === 2) g.emit(e.x, e.y + 0.5 * z, e.z, 0, 0.3, 0, 0.5, 2.6 * z, 3.2 * z, 0.9, 0.38, 0.1, 0.2, 0, 0, GLOW);
          if (Math.random() < 0.14) g.emit(e.x + rnd(-0.3, 0.3) * z, e.y + 0.5 * z, e.z + rnd(-0.3, 0.3) * z, rnd(-0.8, 0.8), rnd(1.8, 4.5), rnd(-0.8, 0.8), rnd(1.2, 2.6), 0.045, 0.02, 2.4, 1.3, 0.45, 1, 0.5, -0.6, EMBER);
        }
      }
    }
    for (const m of this.smoulders) {
      if (m.t <= 0) continue;
      m.t -= dt; m.acc += dt;
      while (m.acc > 0.22) { m.acc -= 0.22; s.emit(m.x + rnd(-0.8, 0.8) * m.s, m.y, m.z + rnd(-0.8, 0.8) * m.s, rnd(-0.2, 0.2), rnd(0.7, 1.5), rnd(-0.2, 0.2), rnd(3.5, 5.5), 0.7 * m.s, rnd(2.5, 3.6) * m.s, 0.1, 0.095, 0.09, 0.3 * Math.min(1, Math.max(0, m.t) / 1.5), 0.25, -0.05, PUFF); }
    }
    g.update(dt, wx, wz); s.update(dt, wx, wz);

    // lights for the smoke: blast, muzzle flash, nearest fires
    const bl = this.boomLight, ml = this.muzzleLight, bi = bl.intensity / 5000 * BOOM_LIGHT, mi = ml.intensity / 90 * MUZZLE_LIGHT;
    this._light(0, bl.position.x, bl.position.y, bl.position.z, 0.04, bi, bi * 0.55, bi * 0.2);
    this._light(1, ml.position.x, ml.position.y, ml.position.z, 0.6, mi, mi * 0.75, mi * 0.45);
    for (let i = 0; i < 3; i++) {
      const e = i === 0 ? n0 : i === 1 ? n1 : n2;
      if (e) { const k = FIRE_LIGHT * e.fl * e.size, rr = 1.8 * e.size; this._light(2 + i, e.x, e.y + 0.6 * e.size, e.z, 1 / (rr * rr), k, k * 0.42, k * 0.1); } else this._light(2 + i, 0, 0, 0, 1, 0, 0, 0);
    }

    // tracers
    let ti = 0; const A = this.trA.array, B = this.trB.array;
    for (const tr of this.tracers) {
      if (!tr.on) continue;
      tr.head += tr.speed * dt; const tail = tr.head - tr.len;
      if (tail >= tr.dist) { tr.on = false; continue; }
      const h = Math.min(tr.head, tr.dist), tl = Math.min(h - 0.05, Math.max(tr.skip, tail)), j = ti * 3;
      A[j] = tr.from.x + tr.dir.x * tl; A[j + 1] = tr.from.y + tr.dir.y * tl; A[j + 2] = tr.from.z + tr.dir.z * tl;
      B[j] = tr.from.x + tr.dir.x * h; B[j + 1] = tr.from.y + tr.dir.y * h; B[j + 2] = tr.from.z + tr.dir.z * h; ti++;
    }
    this.tracerGeo.instanceCount = ti; if (ti) { this.trA.needsUpdate = true; this.trB.needsUpdate = true; }

    for (const r of this.rings) if (r.m.visible) { r.t += dt; const k = r.t / r.life; if (k >= 1) { r.m.visible = false; continue; } const sc = r.size * (0.15 + k * 0.85); r.m.scale.set(sc, sc, 1); r.m.material.opacity = (1 - k) * (1 - k) * 0.7; }
    this.muzzleLight.intensity *= Math.exp(-dt * 38); if (this.muzzleLight.intensity < 0.5) this.muzzleLight.intensity = 0;
    this.boomLight.intensity *= Math.exp(-dt * 7); if (this.boomLight.intensity < 1) this.boomLight.intensity = 0;

    // shared uniforms: metres -> pixels at distance 1, sprite size cap, fog, ambient, clock
    const tan = Math.tan(THREE.MathUtils.degToRad(camera.fov) * 0.5), fog = this.scene.fog, amb = U.uAmb.value;
    U.uScale.value = this.gfx.renderer.domElement.height * 0.5 / tan; U.uMaxTan.value = 2 * MAX_SCREEN * tan;
    if (fog && fog.color) { U.uFogColor.value.copy(fog.color); U.uFogDensity.value = fog.density || 0; }
    const fc = U.uFogColor.value;
    amb.set(SMOKE_AMBIENT[0] + fc.r * SMOKE_FOG_TINT, SMOKE_AMBIENT[1] + fc.g * SMOKE_FOG_TINT, SMOKE_AMBIENT[2] + fc.b * SMOKE_FOG_TINT);
    U.uTime.value = t; U.uCam.value.copy(cam);
    this.rain.visible = this.wet > 0.01; this.rainMat.uniforms.uAlpha.value = DRIZZLE_ALPHA * this.wet;
    this.rainMat.uniforms.uColor.value.set(amb.x * DRIZZLE_GAIN, amb.y * DRIZZLE_GAIN, amb.z * DRIZZLE_GAIN * 1.08);
  }
}
