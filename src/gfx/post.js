// Post chain: MSAA scene buffer -> ambient occlusion -> bloom -> tone map + lens. Three full-resolution quads in total.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';

// ---- look constants: tune by eye ----
export const POST = {
  // ambient occlusion (GTAO)
  aoRadius: 0.65,        // metres: reach of the contact darkening
  aoThickness: 1.0,      // metres: how thick occluders are assumed to be (lower = fewer halos behind thin objects)
  aoPower: 1.1,          // >1 deepens the occlusion curve
  aoIntensity: 0.85,     // 0..1 blend of the AO over the image
  aoNear: 0.9,           // metres: AO fades out closer than this, so the first-person weapon stays clean
  aoFade: [45, 80],      // metres: AO fades out between these distances
  aoFar: 90,             // metres: far plane of the AO depth pre-pass (culls distant geometry from it)
  aoLuma: [0.9, 2.0],    // scene-linear brightness over which AO is removed: light sources are never occluded
  aoRescan: 90,          // frames between forced rebuilds of the list of objects hidden from the AO pre-pass
  // bloom (scene-linear, before tone mapping)
  bloomStrength: 0.22,   // overall glow; large emitters gain up to about 3x this, so keep it small
  bloomRadius: 0.8,      // 0 tight .. 1 wide
  bloomThreshold: 1.0,   // brightest channel must exceed this: lit surfaces stay below, emissive x1.25..3 sits above
  bloomKnee: 1.0,        // width of the soft threshold (billboards x1.3 glow a little, neon x2+ fully)
  bloomClamp: 14,        // caps fireflies and explosion cores before the blur
  // lens (display space)
  chroma: 0.0028,        // chromatic aberration: red/blue shift in the corners, in screen heights (0 = off)
  vignette: 0.26,        // corner darkening, 0..1
  grain: 0.028,          // film grain amplitude in the shadows (sRGB units); also dithers the night sky
  grainHighlights: 0.3,  // fraction of the grain left in bright areas
  // grade (display space, after tone mapping)
  contrast: 0.16,        // S-curve strength: AgX is flat on its own
  pivot: 0.36,           // perceptual grey the S-curve pivots on (lower = brighter shadows)
  saturation: 1.1,       // AgX desaturates; this restores some colour
  lift: 0.004,           // black lift, so the darkest shadows are never pure black
  shadowTint: [0.93, 1.0, 1.1],   // cool shadows
  highTint: [1.06, 1.0, 0.92],    // warm highlights
};

const QUAD_VERT = /* glsl */`
precision highp float;
uniform mat4 modelViewMatrix;
uniform mat4 projectionMatrix;
attribute vec3 position;
attribute vec2 uv;
varying vec2 vUv;
void main() {
	vUv = uv;
	gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
}`;

// Resolves the multisampled scene into the composer buffer and multiplies the AO in on the way.
const RESOLVE_FRAG = /* glsl */`
precision highp float;
uniform sampler2D tDiffuse;
#if USE_AO == 1
	uniform sampler2D tAO;
	uniform sampler2D tDepth;
	uniform vec2 uClip;       // near, far of the AO pre-pass
	uniform vec4 uAo;         // intensity, near fade, far fade start, far fade end
	uniform vec2 uAoLuma;
	uniform float uFogDensity;
#endif
varying vec2 vUv;
void main() {
	vec4 c = texture2D( tDiffuse, vUv );
	#if USE_AO == 1
		float z = texture2D( tDepth, vUv ).x;
		float dist = ( uClip.x * uClip.y ) / ( uClip.y - ( uClip.y - uClip.x ) * z );
		float fogged = uFogDensity * dist;
		// no AO on the weapon in hand, in the distance, behind fog, or on anything that emits light
		float k = uAo.x * smoothstep( uAo.y * 0.5, uAo.y, dist ) * ( 1.0 - smoothstep( uAo.z, uAo.w, dist ) ) * exp( - fogged * fogged );
		k *= 1.0 - smoothstep( uAoLuma.x, uAoLuma.y, max( c.r, max( c.g, c.b ) ) );
		c.rgb *= mix( 1.0, texture2D( tAO, vUv ).r, k );
	#endif
	gl_FragColor = c;
}`;

// Bloom bright pass: brightest channel instead of luma, so saturated red and blue neon glow as much as white.
const BRIGHT_FRAG = /* glsl */`
uniform sampler2D tDiffuse;
uniform float luminosityThreshold;
uniform float smoothWidth;
varying vec2 vUv;
void main() {
	vec3 c = clamp( texture2D( tDiffuse, vUv ).rgb, 0.0, ${POST.bloomClamp.toFixed(2)} );
	float v = max( c.r, max( c.g, c.b ) );
	gl_FragColor = vec4( c * smoothstep( luminosityThreshold, luminosityThreshold + smoothWidth, v ), 1.0 );
}`;

// Tone mapping + output transform (as OutputPass) with the lens and grade folded into the same quad.
const FINAL_FRAG = /* glsl */`
precision highp float;
uniform sampler2D tDiffuse;
uniform vec2 uTexel;
uniform float uSeed;
uniform vec4 uLens;   // x chromatic aberration, y vignette, z grain, w sharpen
uniform vec4 uGrade;  // x contrast, y pivot, z saturation, w black lift
uniform vec3 uShadowTint;
uniform vec3 uHighTint;
uniform float uGrainHi;
#include <tonemapping_pars_fragment>
#include <colorspace_pars_fragment>
varying vec2 vUv;

const vec3 LUMA = vec3( 0.2126, 0.7152, 0.0722 );

float hash12( vec2 p ) {
	vec3 p3 = fract( vec3( p.xyx ) * 0.1031 );
	p3 += dot( p3, p3.yzx + 33.33 );
	return fract( ( p3.x + p3.y ) * p3.z );
}

void main() {
	vec2 c = vUv - 0.5;
	float r2 = dot( c, c ) * 2.0; // 0 in the centre, 1 in the corners
	vec3 mid = texture2D( tDiffuse, vUv ).rgb;
	vec3 col = mid;

	#ifdef LENS_CHROMA
		// lateral chromatic aberration: red and blue slide apart towards the corners
		vec2 off = c * r2 * uLens.x;
		col.r = texture2D( tDiffuse, vUv + off ).r;
		col.b = texture2D( tDiffuse, vUv - off ).b;
	#endif

	#ifdef LENS_SHARPEN
		// unsharp mask on Reinhard-compressed luma, so HDR edges do not ring
		vec3 nb = texture2D( tDiffuse, vUv + vec2( uTexel.x, 0.0 ) ).rgb + texture2D( tDiffuse, vUv - vec2( uTexel.x, 0.0 ) ).rgb
			+ texture2D( tDiffuse, vUv + vec2( 0.0, uTexel.y ) ).rgb + texture2D( tDiffuse, vUv - vec2( 0.0, uTexel.y ) ).rgb;
		float lm = max( dot( mid, LUMA ), 0.0 );
		float ln = max( dot( nb, LUMA ) * 0.25, 0.0 );
		float cm = lm / ( 1.0 + lm );
		float cs = clamp( cm + ( cm - ln / ( 1.0 + ln ) ) * uLens.w, 0.0, 0.98 );
		col *= clamp( ( cs / ( 1.0 - cs ) + 0.0001 ) / ( lm + 0.0001 ), 0.5, 2.0 );
	#endif

	col = max( col, vec3( 0.0 ) );

	// scene-linear -> display-linear, with the same operator the renderer applies inline on low quality
	#ifdef LINEAR_TONE_MAPPING
		col = LinearToneMapping( col );
	#elif defined( REINHARD_TONE_MAPPING )
		col = ReinhardToneMapping( col );
	#elif defined( CINEON_TONE_MAPPING )
		col = CineonToneMapping( col );
	#elif defined( ACES_FILMIC_TONE_MAPPING )
		col = ACESFilmicToneMapping( col );
	#elif defined( AGX_TONE_MAPPING )
		col = AgXToneMapping( col );
	#elif defined( NEUTRAL_TONE_MAPPING )
		col = NeutralToneMapping( col );
	#elif defined( CUSTOM_TONE_MAPPING )
		col = CustomToneMapping( col );
	#endif

	// grade in a perceptual (gamma 2.2) space: soft S-curve around the pivot, split tone, saturation, lift
	vec3 p = pow( clamp( col, 0.0, 1.0 ), vec3( 1.0 / 2.2 ) );
	float pv = uGrade.y;
	vec3 k = vec3( 1.0 + uGrade.x );
	vec3 lo = pv * pow( p / pv, k );
	vec3 hi = 1.0 - ( 1.0 - pv ) * pow( ( 1.0 - p ) / ( 1.0 - pv ), k );
	p = mix( lo, hi, step( pv, p ) );
	float l = dot( p, LUMA );
	p *= mix( uShadowTint, vec3( 1.0 ), smoothstep( 0.0, 0.5, l ) ) * mix( vec3( 1.0 ), uHighTint, smoothstep( 0.5, 1.0, l ) );
	p = mix( vec3( dot( p, LUMA ) ), p, uGrade.z );
	p = p * ( 1.0 - uGrade.w ) + uGrade.w;
	col = pow( clamp( p, 0.0, 1.0 ), vec3( 2.2 ) );

	// vignette
	col *= 1.0 - uLens.y * r2 * r2;

	gl_FragColor = vec4( col, 1.0 );
	#ifdef SRGB_TRANSFER
		gl_FragColor = sRGBTransferOETF( gl_FragColor );
	#endif

	// film grain, strongest in the shadows; it also dithers the dark sky gradient against banding
	vec2 gp = gl_FragCoord.xy + vec2( uSeed, uSeed * 1.618 );
	float grain = hash12( gp ) + hash12( gp + 71.13 ) - 1.0;
	float lum = dot( gl_FragColor.rgb, LUMA );
	gl_FragColor.rgb += grain * uLens.z * mix( 1.0, uGrainHi, smoothstep( 0.0, 0.6, lum ) );
}`;

const TONE_DEFINES = {
  [THREE.LinearToneMapping]: 'LINEAR_TONE_MAPPING', [THREE.ReinhardToneMapping]: 'REINHARD_TONE_MAPPING', [THREE.CineonToneMapping]: 'CINEON_TONE_MAPPING',
  [THREE.ACESFilmicToneMapping]: 'ACES_FILMIC_TONE_MAPPING', [THREE.AgXToneMapping]: 'AGX_TONE_MAPPING', [THREE.NeutralToneMapping]: 'NEUTRAL_TONE_MAPPING',
  [THREE.CustomToneMapping]: 'CUSTOM_TONE_MAPPING',
};

// Objects the AO depth/normal pre-pass must not draw: it renders everything with one opaque override material,
// so anything see-through, cut out, additive or not depth-writing would print a dark silhouette.
const noAO = (m) => !m || m.transparent || !m.depthWrite || !m.depthTest || m.alphaTest > 0 || m.alphaHash || m.blending !== THREE.NormalBlending;
function hiddenFromAO(o) {
  if (o.isPoints || o.isLine || o.isSprite) return true;
  if (!o.isMesh) return false;
  const m = o.material;
  return Array.isArray(m) ? m.some(noAO) : noAO(m);
}

// Renders the scene into its own multisampled HDR buffer, optionally computes GTAO from a depth/normal pre-pass,
// and resolves both into the composer's (single-sampled) read buffer. Keeping MSAA out of the composer buffers
// saves a multisample resolve after every later pass.
export class ScenePass extends Pass {
  constructor(scene, camera, q) {
    super();
    this.scene = scene; this.camera = camera; this.needsSwap = false;
    this.aoScale = q.ao || 0; // resolution of the AO buffers relative to the frame (0 = no AO)
    this.target = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: q.msaa || 0, resolveDepthBuffer: false });
    this.target.texture.name = 'ScenePass.hdr';
    this.uniforms = {
      tDiffuse: { value: this.target.texture }, tAO: { value: null }, tDepth: { value: null },
      uClip: { value: new THREE.Vector2(0.05, POST.aoFar) },
      uAo: { value: new THREE.Vector4(POST.aoIntensity, POST.aoNear, POST.aoFade[0], POST.aoFade[1]) },
      uAoLuma: { value: new THREE.Vector2(POST.aoLuma[0], POST.aoLuma[1]) }, uFogDensity: { value: 0 },
    };
    this.material = new THREE.RawShaderMaterial({
      name: 'SceneResolve', uniforms: this.uniforms, defines: { USE_AO: this.aoScale > 0 ? 1 : 0 },
      vertexShader: QUAD_VERT, fragmentShader: RESOLVE_FRAG, depthTest: false, depthWrite: false, blending: THREE.NoBlending,
    });
    this._quad = new FullScreenQuad(this.material);
    this._exclude = []; this._hidden = []; this._count = -1; this._age = 0; this._background = null;
    this._collect = (o) => { if (hiddenFromAO(o)) this._exclude.push(o); };
    this.ao = null;
    if (this.aoScale > 0) {
      const samples = q.aoSamples || 8;
      const ao = this.ao = new GTAOPass(scene, camera, 4, 4, undefined,
        { radius: POST.aoRadius, thickness: POST.aoThickness, scale: POST.aoPower, distanceExponent: 1, distanceFallOff: 1, samples, screenSpaceRadius: false },
        { samples, rings: 2, radius: this.aoScale < 1 ? 5 : 8, lumaPhi: 10, depthPhi: 2, normalPhi: 3 });
      ao.output = GTAOPass.OUTPUT.Off; // it only computes the AO map; the resolve quad applies it
      // replace its per-frame scene traversal with our cached exclusion list
      ao._overrideVisibility = () => this._hide();
      ao._restoreVisibility = () => this._show();
      this.uniforms.tAO.value = ao.gtaoMap; this.uniforms.tDepth.value = ao.depthTexture;
    }
  }

  setSize(w, h) {
    this.target.setSize(Math.max(1, w), Math.max(1, h));
    if (this.ao) this.ao.setSize(Math.max(1, Math.round(w * this.aoScale)), Math.max(1, Math.round(h * this.aoScale)));
  }

  _hide() {
    const scene = this.scene, n = scene.children.length;
    // rebuilt when something is added to or removed from the scene, and now and then for nested changes
    if (n !== this._count || ++this._age > POST.aoRescan) { this._count = n; this._age = 0; this._exclude.length = 0; scene.traverse(this._collect); }
    const ex = this._exclude, hid = this._hidden;
    for (let i = 0; i < ex.length; i++) { const o = ex[i]; if (o.visible) { o.visible = false; hid.push(o); } }
    this._background = scene.background; scene.background = null; // a colour background would overwrite the normal buffer's clear value
  }

  _show() {
    const hid = this._hidden;
    for (let i = 0; i < hid.length; i++) hid[i].visible = true;
    hid.length = 0;
    this.scene.background = this._background;
  }

  render(renderer, writeBuffer, readBuffer) {
    const { scene, camera, ao } = this, u = this.uniforms;
    renderer.setRenderTarget(this.target);
    renderer.render(scene, camera);
    if (ao) {
      // depth + normal pre-pass with a short far plane (culls the distant city) and without re-rendering the shadow map
      const far = camera.far, aoFar = Math.min(far, POST.aoFar), sm = renderer.shadowMap, auto = sm.autoUpdate;
      camera.far = aoFar; camera.updateProjectionMatrix(); sm.autoUpdate = false;
      ao.render(renderer, null, null);
      sm.autoUpdate = auto; camera.far = far; camera.updateProjectionMatrix();
      u.uClip.value.set(camera.near, aoFar);
      u.uFogDensity.value = (scene.fog && scene.fog.density) || 0;
    }
    renderer.setRenderTarget(this.renderToScreen ? null : readBuffer);
    this._quad.render(renderer);
  }

  dispose() {
    this.target.dispose(); this.material.dispose(); this._quad.dispose();
    if (this.ao) { this.ao.dispose(); this.ao.gtaoMaterial.dispose(); this.ao.blendMaterial.dispose(); }
    this._exclude.length = 0;
  }
}

// Last pass: tone mapping, grade, lens and sRGB encoding in one quad, straight to the canvas.
export class FinalPass extends Pass {
  constructor(q) {
    super();
    this.uniforms = {
      tDiffuse: { value: null }, toneMappingExposure: { value: 1 }, uTexel: { value: new THREE.Vector2(1 / 1920, 1 / 1080) }, uSeed: { value: 0 },
      uLens: { value: new THREE.Vector4(POST.chroma, POST.vignette, POST.grain, q.sharpen || 0) },
      uGrade: { value: new THREE.Vector4(POST.contrast, POST.pivot, POST.saturation, POST.lift) },
      uShadowTint: { value: new THREE.Vector3(...POST.shadowTint) }, uHighTint: { value: new THREE.Vector3(...POST.highTint) },
      uGrainHi: { value: POST.grainHighlights },
    };
    this.material = new THREE.RawShaderMaterial({
      name: 'FinalLens', uniforms: this.uniforms, vertexShader: QUAD_VERT, fragmentShader: FINAL_FRAG,
      depthTest: false, depthWrite: false, blending: THREE.NoBlending,
    });
    this._quad = new FullScreenQuad(this.material);
    this._sharpen = (q.sharpen || 0) > 0; this._chroma = POST.chroma > 0;
    this._tone = null; this._space = null; this._frame = 0;
  }

  setSize(w, h) { this.uniforms.uTexel.value.set(1 / Math.max(1, w), 1 / Math.max(1, h)); }

  render(renderer, writeBuffer, readBuffer) {
    const u = this.uniforms;
    u.tDiffuse.value = readBuffer.texture;
    u.toneMappingExposure.value = renderer.toneMappingExposure;
    this._frame = (this._frame + 1) % 4096; u.uSeed.value = (this._frame * 37.719) % 509; // new grain every frame
    if (this._tone !== renderer.toneMapping || this._space !== renderer.outputColorSpace) {
      this._tone = renderer.toneMapping; this._space = renderer.outputColorSpace;
      const d = this.material.defines = {};
      if (THREE.ColorManagement.getTransfer(this._space) === THREE.SRGBTransfer) d.SRGB_TRANSFER = '';
      if (TONE_DEFINES[this._tone]) d[TONE_DEFINES[this._tone]] = '';
      if (this._chroma) d.LENS_CHROMA = '';
      if (this._sharpen) d.LENS_SHARPEN = '';
      this.material.needsUpdate = true;
    }
    if (this.renderToScreen) renderer.setRenderTarget(null);
    else { renderer.setRenderTarget(writeBuffer); if (this.clear) renderer.clear(); }
    this._quad.render(renderer);
  }

  dispose() { this.material.dispose(); this._quad.dispose(); }
}

function makeBloom(size, q) {
  const bloom = new UnrealBloomPass(new THREE.Vector2(size.x, size.y), POST.bloomStrength, POST.bloomRadius, POST.bloomThreshold);
  bloom.highPassUniforms.smoothWidth.value = POST.bloomKnee;
  bloom.materialHighPassFilter.fragmentShader = BRIGHT_FRAG; bloom.materialHighPassFilter.needsUpdate = true;
  const s = q.bloomScale || 1;
  if (s !== 1) { // run the whole blur pyramid at a lower resolution
    const setSize = bloom.setSize.bind(bloom);
    bloom.setSize = (w, h) => setSize(Math.max(2, Math.round(w * s)), Math.max(2, Math.round(h * s)));
  }
  return bloom;
}

// Builds the chain for one quality entry. dispose() frees every render target and material it created.
export function buildPost(renderer, scene, camera, q) {
  const size = renderer.getDrawingBufferSize(new THREE.Vector2());
  const rt = new THREE.WebGLRenderTarget(Math.max(1, size.x), Math.max(1, size.y), { type: THREE.HalfFloatType, depthBuffer: false });
  const composer = new EffectComposer(renderer, rt);
  const scenePass = new ScenePass(scene, camera, q);
  const bloom = q.bloom ? makeBloom(size, q) : null;
  const final = new FinalPass(q);
  composer.addPass(scenePass);
  if (bloom) composer.addPass(bloom);
  composer.addPass(final);
  return {
    composer, scenePass, bloom, final,
    dispose() { for (const p of composer.passes) if (p.dispose) p.dispose(); composer.dispose(); },
  };
}
