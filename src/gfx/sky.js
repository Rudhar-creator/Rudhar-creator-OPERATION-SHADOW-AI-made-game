// Procedural night sky (shader dome) and the height-attenuated fog shared by every built-in material.
import * as THREE from 'three';

// ---- look constants: tune by eye (colours are linear scene-referred RGB, so they are small numbers at night) ----
export const SKY = {
  zenith: [0.0035, 0.0055, 0.013],  // clear gaps overhead: deep blue-black
  cloud: [0.034, 0.024, 0.031],     // cloud underside lit by the city: dull warm magenta-grey
  cloudCore: [0.011, 0.011, 0.017], // cloud that the city glow does not reach
  glowWarm: [0.034, 0.017, 0.006],  // sodium glow added just above the haze, one side of the sky
  glowCool: [0.024, 0.006, 0.026],  // magenta LED spill, the other side
  glowFalloff: 2.6,                 // higher = the glow hugs the horizon more tightly
  glowDir: [0.8, 0.6],              // xz direction of the magenta side
  cloudScale: 1.25,                 // higher = smaller cloud features
  cover: [0.36, 0.7],               // fbm thresholds for cloud cover: lower both for a more overcast sky
  wind: [0.0045, 0.002],            // cloud drift, noise units per second
  stars: 0.12,                      // brightness of the brightest stars seen through gaps (0 = none)
};
export const FOG_HEIGHT = 55; // metres: fog density falls to 37% at this height (street haze, clear air above the roofs)

const VERT = /* glsl */`
varying vec3 vDir;
void main() {
	vDir = position;
	// rotation only: the dome is centred on whichever camera draws it (player, environment probe, mirror)
	vec4 p = projectionMatrix * vec4( mat3( viewMatrix ) * position, 1.0 );
	gl_Position = p.xyww; // pinned to the far plane, so it is only shaded where nothing else was drawn
}`;

const FRAG = /* glsl */`
uniform vec3 uZenith;
uniform vec3 uCloud;
uniform vec3 uCloudCore;
uniform vec3 uGlowWarm;
uniform vec3 uGlowCool;
uniform vec3 uHaze;
uniform vec2 uGlowDir;
uniform vec2 uCover;
uniform vec2 uWind;
uniform float uTime;
uniform float uHazeK;
uniform float uGlowFalloff;
uniform float uCloudScale;
uniform float uStars;
varying vec3 vDir;

const mat2 OCTAVE = mat2( 1.6, 1.2, - 1.2, 1.6 );

float hash12( vec2 p ) {
	vec3 p3 = fract( vec3( p.xyx ) * 0.1031 );
	p3 += dot( p3, p3.yzx + 33.33 );
	return fract( ( p3.x + p3.y ) * p3.z );
}

float vnoise( vec2 p ) {
	vec2 i = floor( p );
	vec2 f = fract( p );
	f = f * f * ( 3.0 - 2.0 * f );
	float a = hash12( i );
	float b = hash12( i + vec2( 1.0, 0.0 ) );
	float c = hash12( i + vec2( 0.0, 1.0 ) );
	float d = hash12( i + vec2( 1.0, 1.0 ) );
	return mix( mix( a, b, f.x ), mix( c, d, f.x ), f.y );
}

float fbm5( vec2 p ) {
	float s = 0.0;
	float a = 0.5;
	for ( int i = 0; i < 5; i ++ ) {
		s += a * vnoise( p );
		p = OCTAVE * p + 19.7;
		a *= 0.5;
	}
	return s / 0.96875;
}

float fbm3( vec2 p ) {
	float s = 0.0;
	float a = 0.5;
	for ( int i = 0; i < 3; i ++ ) {
		s += a * vnoise( p );
		p = OCTAVE * p + 19.7;
		a *= 0.5;
	}
	return s / 0.875;
}

void main() {
	vec3 d = normalize( vDir );
	float up = max( d.y, 0.0 );

	// cloud deck: view directions projected onto a plane overhead (the offset stops the horizon stretching to infinity)
	vec2 drift = uTime * uWind;
	vec2 cp = d.xz / ( up + 0.14 ) * uCloudScale + drift;
	float warp = fbm3( cp * 0.6 + vec2( 7.3, 1.9 ) - drift * 0.5 );
	float n = fbm5( cp + ( warp - 0.5 ) * 1.6 );
	float cover = smoothstep( uCover.x, uCover.y, n );

	// the city lights the deck from below: thicker cloud returns more of it, and it is strongest low in the sky
	float lit = mix( 0.5, 1.0, exp( - up * 2.0 ) ) * ( 0.45 + 0.55 * smoothstep( uCover.x, uCover.y + 0.2, n ) );
	vec3 col = mix( uZenith, mix( uCloudCore, uCloud, lit ), cover );

	// a few faint stars through the gaps (about a pixel wide whatever the zoom)
	vec2 sp = d.xz / ( 1.0 + up ) * 260.0;
	vec2 cell = floor( sp );
	float sh = hash12( cell );
	vec2 so = vec2( hash12( cell + 11.7 ), hash12( cell + 43.1 ) ) - 0.5;
	float sr = max( 0.05, 0.8 * max( fwidth( sp.x ), fwidth( sp.y ) ) );
	float sb = clamp( ( sh - 0.98 ) * 50.0, 0.0, 1.0 );
	float star = sb * sb * ( 1.0 - smoothstep( 0.0, sr, length( fract( sp ) - 0.5 - so * 0.6 ) ) );
	float gap = 1.0 - cover;
	col += uStars * star * gap * gap * smoothstep( 0.12, 0.45, up );

	// ground haze: the curve the scene fog reaches at infinite distance, so far towers dissolve into the sky
	float hz = uHazeK / max( up, 0.015 );
	float haze = 1.0 - exp( - hz * hz );
	col = mix( col, uHaze, haze );

	// city glow just above the haze: sodium on one side of the sky, magenta LED spill on the other
	float az = 0.5 + 0.5 * dot( d.xz / max( length( d.xz ), 0.0001 ), uGlowDir );
	float glow = exp( - up * uGlowFalloff ) * smoothstep( - 0.2, 0.0, d.y );
	col += mix( uGlowWarm, uGlowCool, smoothstep( 0.15, 0.85, az ) ) * glow * ( 0.6 + 0.4 * n );

	// break up 8-bit banding in the dark gradient (matters on low quality, where no film grain runs)
	col *= 0.97 + 0.06 * hash12( gl_FragCoord.xy );

	gl_FragColor = vec4( col, 1.0 );
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
}`;

// Sky dome. `fog` is the scene's FogExp2: its colour object is shared, so the horizon always matches the fog.
export function createSky(fog) {
  const v3 = (a) => ({ value: new THREE.Vector3(a[0], a[1], a[2]) }), v2 = (a) => ({ value: new THREE.Vector2(a[0], a[1]) });
  const dir = new THREE.Vector2(SKY.glowDir[0], SKY.glowDir[1]).normalize();
  const material = new THREE.ShaderMaterial({
    name: 'NightSky',
    uniforms: {
      uZenith: v3(SKY.zenith), uCloud: v3(SKY.cloud), uCloudCore: v3(SKY.cloudCore), uGlowWarm: v3(SKY.glowWarm), uGlowCool: v3(SKY.glowCool),
      uHaze: { value: fog.color }, uGlowDir: { value: dir }, uCover: v2(SKY.cover), uWind: v2(SKY.wind),
      uTime: { value: 0 }, uHazeK: { value: fog.density * FOG_HEIGHT }, uGlowFalloff: { value: SKY.glowFalloff },
      uCloudScale: { value: SKY.cloudScale }, uStars: { value: SKY.stars },
    },
    vertexShader: VERT, fragmentShader: FRAG, side: THREE.DoubleSide, depthWrite: false, fog: false,
  });
  // direction-only shader: a box is as good as a sphere
  const sky = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2), material);
  sky.name = 'sky'; sky.frustumCulled = false; sky.matrixAutoUpdate = false;
  sky.renderOrder = 1e4; // last of the opaque objects: costs fragments only where the sky is actually visible
  return sky;
}

// Replaces the stock fog chunks so FogExp2 thins out with height for every material that uses them
// (basic, lambert, phong, standard, physical, toon, points, sprites, lines and ShaderMaterials with fog: true).
// At street level it equals plain FogExp2, so particle shaders that apply the fog themselves still match.
// Must run before the first material compiles.
export function installHeightFog(scaleHeight = FOG_HEIGHT) {
  const C = THREE.ShaderChunk, k = (1 / scaleHeight).toFixed(6);
  C.fog_pars_vertex = /* glsl */`
#ifdef USE_FOG
	varying float vFogDepth;
	varying float vFogY;
#endif
`;
  // world height from the view-space position (the view matrix is a pure rotation + translation)
  C.fog_vertex = /* glsl */`
#ifdef USE_FOG
	vFogDepth = - mvPosition.z;
	vFogY = dot( viewMatrix[ 1 ].xyz, mvPosition.xyz ) + cameraPosition.y;
#endif
`;
  C.fog_pars_fragment = /* glsl */`
#ifdef USE_FOG
	uniform vec3 fogColor;
	varying float vFogDepth;
	varying float vFogY;
	#ifdef FOG_EXP2
		uniform float fogDensity;
	#else
		uniform float fogNear;
		uniform float fogFar;
	#endif
#endif
`;
  // density ~ exp( -height / scaleHeight ), averaged analytically along the view ray
  C.fog_fragment = /* glsl */`
#ifdef USE_FOG
	#ifdef FOG_EXP2
		float fogRise = clamp( ( vFogY - cameraPosition.y ) * ${k}, - 8.0, 8.0 );
		float fogMean = exp( - max( cameraPosition.y, 0.0 ) * ${k} ) * ( abs( fogRise ) > 0.001 ? ( 1.0 - exp( - fogRise ) ) / fogRise : 1.0 );
		float fogDist = fogDensity * vFogDepth * min( fogMean, 1.5 );
		float fogFactor = 1.0 - exp( - fogDist * fogDist );
	#else
		float fogFactor = smoothstep( fogNear, fogFar, vFogDepth );
	#endif
	gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor );
#endif
`;
}
