// Renderer, camera, light rig, sky, fog, shadows, environment lighting and quality presets (the post chain lives in post.js).
import { touchDevice } from '../core/input.js';
import * as THREE from 'three';
import { buildPost } from './post.js';
import { createSky, installHeightFog, FOG_HEIGHT } from './sky.js';
import { GroundReflection } from './reflect.js';

// ---- look constants: tune by eye (colours are linear scene-referred RGB) ----
// AgX rather than ACES or Neutral: saturated LED and neon colours roll off towards white without the hue skew and
// crushed shadows of ACES, and without the hard, over-saturated clip of Neutral. Its flat contrast is restored by the grade in post.js.
const TONE_MAPPING = THREE.AgXToneMapping;
const EXPOSURE = 1.0;                      // overall brightness: emissive x1.3 lands near 70% display white, x3 near 85%
const FOG_COLOR = [0.046, 0.031, 0.042];   // lit city haze, warm magenta-grey; the sky horizon uses the same colour
const FOG_DENSITY = 0.008;                 // FogExp2 density at street level: 40 m is ~10% fogged, 100 m ~47%, 200 m ~92%
const HEMI_SKY = [0.27, 0.31, 0.47];       // ambient from the overcast sky glow (cool)
const HEMI_GROUND = [0.24, 0.17, 0.19];    // ambient bounced off the wet street (warm)
const HEMI_INTENSITY = 0.9;                // flat ambient level: raise if the street is unreadable, lower for deeper shadows
const KEY_COLOR = [0.46, 0.56, 0.86];      // the shadow-casting "sky glow" key light, cool but not pure blue
const KEY_INTENSITY = 1.0;
const KEY_DIR = [0.42, 0.82, 0.3];         // towards the key light
const FILL_COLOR = [0.95, 0.44, 0.52];     // shadowless warm fill from the billboard side: models faces the key does not reach
const FILL_INTENSITY = 0.28;
const FILL_DIR = [-0.55, 0.36, -0.62];     // towards the fill light (roughly opposite the key, low)
const CITY_LIGHT_SCALE = 0.1;              // multiplies the intensity the map passes to addCityLight (520 -> 52 cd)
const CITY_LIGHT_DECAY = 1.4;              // below the physical 2: the sources are huge LED walls, so the wash falls off slowly
const ENV_INTENSITY = 0.75;                // strength of the baked reflections / image-based ambient
const ENV_BLUR = 0;                        // extra blur of the baked environment (0 = sharpest neon reflections)
const ENV_POS = [0, 6, 0];                 // where the environment probe is baked
const SHADOW_SOFTNESS = 0.12;              // metres: penumbra radius, the same on every quality level
const SHADOW_BIAS = -0.00015;              // depth bias (fraction of the 300 m shadow depth range)
const SHADOW_NORMAL_BIAS = 1.6;            // normal offset in shadow texels: raise if acne appears, lower if shadows detach
const SHADOW_LEAD = 0.35;                  // shifts the shadow box ahead of the camera by this fraction of its half-size
const SHADOW_DIST = 200;                   // metres from the shadow box centre to the light (must clear the tallest tower)

// label: shown in the settings menu. ratio: pixel-ratio cap. bloom/ao: post effects (ao = resolution scale of the AO
// buffers, 0 = off). shadows: map size, shadowExt: half-size of the shadowed box in metres. env: environment cube size.
// reflect: size of the mirrored street image relative to the frame (0 = off; needs the post chain).
export const QUALITY = {
  low: { label: 'LOW', ratio: 0.85, post: false, bloom: false, bloomScale: 1, ao: 0, aoSamples: 0, sharpen: 0, shadows: 0, shadowExt: 0, msaa: 0, lights: false, env: 128, reflect: 0 },
  medium: { label: 'MEDIUM', ratio: 1.25, post: true, bloom: true, bloomScale: 0.75, ao: 0.5, aoSamples: 8, sharpen: 0, shadows: 2048, shadowExt: 40, msaa: 2, lights: true, env: 256, reflect: 0.4 },
  high: { label: 'HIGH', ratio: 1.75, post: true, bloom: true, bloomScale: 1, ao: 1, aoSamples: 16, sharpen: 0.12, shadows: 4096, shadowExt: 56, msaa: 4, lights: true, env: 256, reflect: 0.6 },
};

const UP = new THREE.Vector3(0, 1, 0), _v = new THREE.Vector3();
const COARSE = touchDevice(); // phone or tablet
const MIN_PIXELS = 520000;

export class Gfx {
  constructor(canvas) {
    this.canvas = canvas;
    installHeightFog(FOG_HEIGHT); // patches the shared fog shader chunks: must happen before any material compiles
    const renderer = this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    renderer.toneMapping = TONE_MAPPING; renderer.toneMappingExposure = EXPOSURE;
    renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;

    const scene = this.scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(0x000000, FOG_DENSITY); scene.fog.color.setRGB(...FOG_COLOR);
    scene.background = scene.fog.color.clone(); // only a fallback: the sky dome covers every pixel

    this.camera = new THREE.PerspectiveCamera(75, 1, 0.05, 450);
    this.camera.rotation.order = 'YXZ';
    scene.add(this.camera);

    // procedural sky dome: centres itself on whichever camera draws it
    this.sky = createSky(scene.fog);
    scene.add(this.sky);

    const hemi = this.hemi = new THREE.HemisphereLight(0xffffff, 0xffffff, HEMI_INTENSITY);
    hemi.color.setRGB(...HEMI_SKY); hemi.groundColor.setRGB(...HEMI_GROUND); scene.add(hemi);
    // cool key light from the overcast sky glow: the only shadow caster
    const sun = this.sun = new THREE.DirectionalLight(0xffffff, KEY_INTENSITY); sun.color.setRGB(...KEY_COLOR);
    this.sunDir = new THREE.Vector3(...KEY_DIR).normalize();
    // axes of the shadow camera (it looks down sunDir with +Y up): used to snap it to whole shadow texels
    this._shR = new THREE.Vector3().crossVectors(UP, this.sunDir).normalize();
    this._shU = new THREE.Vector3().crossVectors(this.sunDir, this._shR);
    this._shTexel = 1;
    scene.add(sun); scene.add(sun.target);
    const fill = this.fill = new THREE.DirectionalLight(0xffffff, FILL_INTENSITY); fill.color.setRGB(...FILL_COLOR);
    fill.position.set(...FILL_DIR); scene.add(fill);
    this.cityLights = []; // coloured point lights registered by the map

    this.preRender = []; // callbacks (gfx, time) run at the start of render(): off-screen passes such as a planar reflection go here
    // wet-street mirror image, sampled by the ground materials (bound to them in buildEnvironment, once the map exists)
    this.reflection = new GroundReflection(renderer);
    this.preRender.push((g) => g.reflection.render(g.scene, g.camera));
    this.post = null; this.composer = null; this.bloom = null; this.quality = null; this.qualityName = '';
    this._env = null; this._t0 = performance.now();
    this.setQuality('medium');
    window.addEventListener('resize', () => this.resize());
  }

  // Safe to call at any time: the previous post chain and shadow map are disposed first.
  setQuality(name) {
    const q = QUALITY[name] || QUALITY.medium; this.quality = q; this.qualityName = name;
    const r = this.renderer;
    r.setPixelRatio(this.pixelRatio());
    const sun = this.sun, sh = sun.shadow;
    sun.castShadow = q.shadows > 0;
    if (sh.map) { sh.map.dispose(); sh.map = null; }
    if (q.shadows > 0) {
      sh.mapSize.set(q.shadows, q.shadows);
      const c = sh.camera, ext = q.shadowExt, texel = this._shTexel = 2 * ext / q.shadows;
      c.left = -ext; c.right = ext; c.top = ext; c.bottom = -ext; c.near = 20; c.far = SHADOW_DIST + 120; c.updateProjectionMatrix();
      sh.radius = SHADOW_SOFTNESS / texel; sh.bias = SHADOW_BIAS; sh.normalBias = SHADOW_NORMAL_BIAS * texel;
    }
    this.followShadow(this.camera.position.x, this.camera.position.z);
    for (const l of this.cityLights) l.visible = q.lights;
    this.reflection.scale = q.reflect || 0.5; this.reflection.setEnabled(q.post && q.reflect > 0);
    if (this.post) { this.post.dispose(); this.post = null; }
    this.composer = null; this.bloom = null;
    if (q.post) {
      const post = this.post = buildPost(r, this.scene, this.camera, q);
      this.composer = post.composer; this.bloom = post.bloom;
    }
    this.resize();
  }

  addCityLight(color, intensity, x, y, z, distance = 46) {
    const l = new THREE.PointLight(color, intensity * CITY_LIGHT_SCALE, distance, CITY_LIGHT_DECAY); l.position.set(x, y, z);
    l.visible = this.quality.lights; this.scene.add(l); this.cityLights.push(l); return l;
  }

  // The preset's cap on the device pixel ratio. A phone has so few CSS pixels that the cap alone would leave a blurry
  // image, so a touch-first device may go higher, up to about MIN_PIXELS drawn (still far below its native resolution).
  pixelRatio() {
    const dpr = window.devicePixelRatio || 1, cap = this.quality ? this.quality.ratio : 1;
    if (!COARSE) return Math.min(dpr, cap);
    return Math.min(dpr, Math.max(cap, Math.sqrt(MIN_PIXELS / Math.max(1, window.innerWidth * window.innerHeight))));
  }

  resize() {
    const w = Math.max(1, window.innerWidth), h = Math.max(1, window.innerHeight);
    if (COARSE) this.renderer.setPixelRatio(this.pixelRatio());
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
    // the composer resizes its own buffers and calls setSize on every pass
    if (this.composer) { this.composer.setPixelRatio(this.renderer.getPixelRatio()); this.composer.setSize(w, h); }
    const pr = this.renderer.getPixelRatio(); this.reflection.setSize(w * pr, h * pr);
  }

  // Bakes the lit scene into an environment map so wet asphalt, cars and glass pick up neon reflections.
  // Call after the map is built; calling it again re-bakes (the old bake is removed first so it does not light itself).
  buildEnvironment() {
    const { renderer, scene, camera } = this, old = this._env;
    const hidden = camera.children.filter((c) => c.visible); // the first-person weapon must not appear in reflections
    for (const c of hidden) c.visible = false;
    scene.environment = null;
    this.followShadow(ENV_POS[0], ENV_POS[2]);
    // patch the ground materials before anything compiles them; the mirror image itself stays out of the bake
    const refl = this.reflection, reflOn = refl.enabled;
    refl.bind(scene); refl.setEnabled(false);
    try {
      const pmrem = new THREE.PMREMGenerator(renderer);
      const rt = pmrem.fromScene(scene, ENV_BLUR, 0.3, 500, { size: this.quality.env || 256, position: new THREE.Vector3(...ENV_POS) });
      pmrem.dispose();
      if (old) old.dispose();
      this._env = rt; scene.environment = rt.texture; scene.environmentIntensity = ENV_INTENSITY;
    } catch (e) {
      console.warn('Environment bake skipped:', e);
      if (old) scene.environment = old.texture;
    }
    for (const c of hidden) c.visible = true;
    refl.setEnabled(reflOn);
  }

  // Keeps the shadow box around the action: centred a little ahead of the camera and moved only in whole shadow
  // texels along the light's own axes, so shadow edges do not crawl while walking or turning.
  followShadow(x, z) {
    const d = this.sunDir, r = this._shR, u = this._shU, t = this._shTexel, lead = this.quality.shadowExt * SHADOW_LEAD;
    this.camera.getWorldDirection(_v); _v.y = 0;
    const len = _v.length();
    if (len > 1e-4) { x += _v.x / len * lead; z += _v.z / len * lead; }
    const a = Math.round((x * r.x + z * r.z) / t) * t, b = Math.round((x * u.x + z * u.z) / t) * t, c = x * d.x + z * d.z;
    const tx = r.x * a + u.x * b + d.x * c, ty = r.y * a + u.y * b + d.y * c, tz = r.z * a + u.z * b + d.z * c;
    this.sun.target.position.set(tx, ty, tz);
    this.sun.position.set(tx + d.x * SHADOW_DIST, ty + d.y * SHADOW_DIST, tz + d.z * SHADOW_DIST);
  }

  // Called once per frame (or by hand from tests): keeps its own clock, never relies on requestAnimationFrame.
  render() {
    const time = (performance.now() - this._t0) * 0.001;
    const su = this.sky.material.uniforms; su.uTime.value = time; su.uHazeK.value = this.scene.fog.density * FOG_HEIGHT;
    // 1. off-screen passes that the main view samples (planar reflection, ...)
    for (let i = 0; i < this.preRender.length; i++) this.preRender[i](this, time);
    // 2. main view: through the post chain, or straight to the canvas on low quality
    if (this.composer) this.composer.render();
    else { this.renderer.setRenderTarget(null); this.renderer.render(this.scene, this.camera); }
  }
}
