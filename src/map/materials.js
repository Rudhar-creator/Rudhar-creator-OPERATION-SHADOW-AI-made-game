// Material registry for the static world. Each entry: { mat, tile (metres per texture repeat, 0 = fit), cast, receive }.
import * as THREE from 'three';
import * as T from '../gfx/textures.js';
import { photoSet, photoMean } from '../gfx/photo.js';

const std = (o) => new THREE.MeshStandardMaterial(o);
const phys = (o) => new THREE.MeshPhysicalMaterial(o);
const basic = (o) => new THREE.MeshBasicMaterial(o);
const hdr = (hexColor, k) => new THREE.Color(hexColor).multiplyScalar(k);

// ---- look constants (tune by eye) ----
const WINDOW_GLOW = 1.4;                 // emissive strength of lit facade windows (above ~1.2 the bloom pass catches them)
const ASPHALT_WET = [0.61, 0.69, 0.3];   // world-scale puddles on the road: [level where water starts, level fully under water, how much the tile relief shapes the shoreline]. Lower the first two for more water.
const PAVING_WET = [0.64, 0.7, 0.25];    // the same for pavement and plaza (fewer, smaller puddles)
const WATER_ROUGH = 0.045;               // roughness of standing water
const SHOP_GLOW = 1.08;                  // brightness of the lit shop windows (store_*); the texture itself is tuned by SHOP_LEVEL in textures.js
const DETAIL = 1;                        // strength of the world-space dirt / scratch / mottling layer on all solids (0 = clean flat colours)
const BUMP = 1;                          // strength of the micro relief on cloth, rubber, felt, soil, foliage (0 = off)
const CLEARCOAT_ROUGH = 0.07;            // car lacquer: lower = sharper reflections of the neon
const CAR_GLASS = 0x5a6670;              // opaque car glass is a pure reflector: this is its mirror tint (brighter = more reflective)
const PAINT_WEAR = [0.36, 0.42];         // road markings: paint is worn through where the dirt field is below these levels (raise both for more wear, [0, 0] = intact)
const PUDDLE_ROUGH = 0.06;               // puddle decals: near-mirror
const POOL_GAIN = 1;                     // brightness of the additive light pools on the ground
const BEAM_GAIN = 1;                     // brightness of the light shafts
// metres covered by one repeat of each photo-scanned set (the real size of the scan, or a little more): smaller = finer detail but a more visible repeat
const SCAN_TILE = { asphalt: 2.6, sidewalk: 4, plaza: 3, concrete: 2.6, brick: 2.4, tread: 0.6, plywood: 1.2, corrugated: 2.7 };

// World-space surface detail for the solids. Most props are plain boxes and lathes whose UVs are 0..1 per face whatever their
// size, so tone mottling, grime, scratches and micro relief are projected from world position instead (dominant axis of the
// geometric normal): the texel density is the same on a bolt and on a container, and nothing depends on the UVs.
// Self-contained (own uniforms / varying, every standard chunk stays), so it can be wrapped again by a later onBeforeCompile.
//   s: fine repeats per metre, st: [u, v] stretch of the fine layer (brushed metal, wood grain), big: blotch repeats per metre,
//   tone / grain: albedo variation, rough / smudge: roughness variation, tint + tintAmt: colour the grime patches multiply in,
//   bump: micro relief strength from channel bumpCh (2 = grain, 3 = cloth weave) at bumpS repeats per metre,
//   wear: [lo, hi] alpha cut-out thresholds (needs material.alphaTest).
//   photo: { name, size, colour, rough, relief } projects a photo-scanned set (gfx/photo.js) the same way: size = metres per repeat,
//   colour 0 = keep the flat colour and take only the scan's light and dark, 1 = the scan's own colour; rough = how far its
//   roughness replaces the flat value; relief = bump strength from its height. Ignored when the scan is not in the pack.
const WD_VERT = `#include <begin_vertex>
  vec4 wdWorld = vec4( transformed, 1.0 );
  #ifdef USE_INSTANCING
    wdWorld = instanceMatrix * wdWorld;
  #endif
  vWdPos = ( modelMatrix * wdWorld ).xyz;`;
const WD_PARS = `#include <common>
varying vec3 vWdPos;
uniform sampler2D uWdMap;
uniform vec4 uWdScale;
uniform vec4 uWdAmt;
uniform vec4 uWdTint;
uniform vec4 uWdBump;
uniform vec2 uWdWear;
#ifdef WD_PHOTO
  uniform sampler2D uWdPhC;
  uniform sampler2D uWdPhP;
  uniform vec4 uWdPh;
  uniform vec3 uWdPhMean;
#endif`;
const WD_MAP = `#include <map_fragment>
  vec3 wdN = abs( cross( dFdx( vWdPos ), dFdy( vWdPos ) ) );
  vec2 wdUv = wdN.y > max( wdN.x, wdN.z ) ? vWdPos.xz : ( wdN.x > wdN.z ? vWdPos.zy : vWdPos.xy );
  vec4 wdF = texture2D( uWdMap, wdUv * uWdScale.xy );
  vec4 wdB = texture2D( uWdMap, wdUv * uWdScale.z + 0.37 );
  #ifdef WD_PHOTO
    vec2 wdPuv = wdUv * uWdPh.x;
    vec3 wdPc = texture2D( uWdPhC, wdPuv ).rgb;
    vec4 wdPp = texture2D( uWdPhP, wdPuv );
    diffuseColor.rgb = mix( diffuseColor.rgb * min( wdPc / uWdPhMean, vec3( 2.5 ) ), wdPc, uWdPh.y );
  #endif
  diffuseColor.rgb *= 1.0 + ( wdB.g - 0.5 ) * uWdAmt.x + ( wdF.b - 0.5 ) * uWdAmt.y;
  diffuseColor.rgb *= mix( vec3( 1.0 ), uWdTint.rgb, smoothstep( 0.45, 0.7, wdB.r * 0.5 + wdF.g * 0.5 ) * uWdTint.a );
  #ifdef WD_WEAR
    diffuseColor.a *= smoothstep( uWdWear.x, uWdWear.y, wdB.g * 0.5 + wdF.g * 0.3 + wdF.b * 0.2 );
  #endif`;
const WD_ROUGH = `#include <roughnessmap_fragment>
  #ifdef WD_PHOTO
    roughnessFactor = mix( roughnessFactor, wdPp.g, uWdPh.z );
  #endif
  roughnessFactor = clamp( roughnessFactor + ( wdF.r - 0.5 ) * uWdAmt.z + ( wdB.r - 0.5 ) * uWdAmt.w, 0.04, 1.0 );`;
const WD_NORMAL = `#include <normal_fragment_maps>
  #ifdef WD_BUMP
    vec2 wdBuv = wdUv * uWdScale.w;
    float wdH0 = dot( texture2D( uWdMap, wdBuv ), uWdBump );
    float wdHx = dot( texture2D( uWdMap, wdBuv + dFdx( wdBuv ) ), uWdBump ) - wdH0;
    float wdHy = dot( texture2D( uWdMap, wdBuv + dFdy( wdBuv ) ), uWdBump ) - wdH0;
    vec3 wdSx = normalize( dFdx( - vViewPosition ) );
    vec3 wdSy = normalize( dFdy( - vViewPosition ) );
    vec3 wdR1 = cross( wdSy, normal );
    vec3 wdR2 = cross( normal, wdSx );
    float wdDet = dot( wdSx, wdR1 ) * faceDirection;
    normal = normalize( abs( wdDet ) * normal - sign( wdDet ) * ( wdHx * wdR1 + wdHy * wdR2 ) );
  #endif
  #ifdef WD_PHOTO
    float wdPx = ( texture2D( uWdPhP, wdPuv + dFdx( wdPuv ) ).r - wdPp.r ) * uWdPh.w;
    float wdPy = ( texture2D( uWdPhP, wdPuv + dFdy( wdPuv ) ).r - wdPp.r ) * uWdPh.w;
    vec3 wdPsx = normalize( dFdx( - vViewPosition ) );
    vec3 wdPsy = normalize( dFdy( - vViewPosition ) );
    vec3 wdP1 = cross( wdPsy, normal );
    vec3 wdP2 = cross( normal, wdPsx );
    float wdPdet = dot( wdPsx, wdP1 ) * faceDirection;
    normal = normalize( abs( wdPdet ) * normal - sign( wdPdet ) * ( wdPx * wdP1 + wdPy * wdP2 ) );
  #endif`;
function worldDetail(mat, tex, { s = 1, st = [1, 1], big = 0.23, tone = 0.14, grain = 0.06, rough = 0.2, smudge = 0.12, tint = null, tintAmt = 0, bump = 0, bumpCh = 2, bumpS = 1.5, wear = null, photo = null } = {}) {
  const mask = [0, 0, 0, 0]; mask[bumpCh] = bump * BUMP;
  const u = {
    uWdMap: { value: tex }, uWdScale: { value: new THREE.Vector4(s * st[0], s * st[1], big, bumpS) },
    uWdAmt: { value: new THREE.Vector4(tone * DETAIL, grain * DETAIL, rough * DETAIL, smudge * DETAIL) },
    uWdTint: { value: new THREE.Vector4(...(tint || [1, 1, 1]), tintAmt * DETAIL) },
    uWdBump: { value: new THREE.Vector4(...mask) }, uWdWear: { value: new THREE.Vector2(...(wear || [0, 0])) },
  };
  const scan = photo ? photoSet(photo.name) : null;
  if (scan) {
    u.uWdPhC = { value: scan.map }; u.uWdPhP = { value: scan.rough }; u.uWdPhMean = { value: new THREE.Vector3(...photoMean(photo.name)) };
    u.uWdPh = { value: new THREE.Vector4(1 / (photo.size || 1), photo.colour ?? 1, photo.rough ?? 1, (photo.relief ?? 1) * BUMP) };
    mat.defines = { ...mat.defines, WD_PHOTO: '' };
  }
  const hasBump = bump * BUMP > 0, key = 'worldDetail' + (hasBump ? 'B' : '') + (wear ? 'W' : '') + (scan ? 'P' : '');
  mat.userData.worldDetail = u; // live uniforms: tweak .value at runtime
  if (hasBump) mat.defines = { ...mat.defines, WD_BUMP: '' };
  if (wear) mat.defines = { ...mat.defines, WD_WEAR: '' };
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWdPos;').replace('#include <begin_vertex>', WD_VERT);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', WD_PARS).replace('#include <map_fragment>', WD_MAP)
      .replace('#include <roughnessmap_fragment>', WD_ROUGH).replace('#include <normal_fragment_maps>', WD_NORMAL);
  };
  mat.customProgramCacheKey = () => key;
  return mat;
}

// World-space breakup for the big tiled ground materials: puddles, damp sheen and tone drift that never repeat with the tile.
// Self-contained on purpose (own uniforms and varying, every standard chunk stays in place, lighting model untouched), so a later
// pass can wrap onBeforeCompile again. After <map_fragment> the fragment shader has  float gvWet  (0 dry .. 1 standing water);
// roughnessFactor is lowered right after <roughnessmap_fragment> and the normal flattened after <normal_fragment_maps>.
// All three ground materials share one GLSL text (they differ in uniforms only), so they can share a program cache key.
function groundVariation(mat, noiseTex, wet, tone) {
  const u = { uGvMap: { value: noiseTex }, uGvWet: { value: new THREE.Vector4(wet[0], wet[1], wet[2], WATER_ROUGH) }, uGvTone: { value: tone }, uGvScale: { value: new THREE.Vector2(1 / 47, 1 / 13) } };
  mat.userData.groundVariation = u; // live uniforms: tweak .value at runtime
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vGvPos;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vec4 gvWorld = vec4( transformed, 1.0 );
        #ifdef USE_INSTANCING
          gvWorld = instanceMatrix * gvWorld;
        #endif
        vGvPos = ( modelMatrix * gvWorld ).xyz;`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vGvPos;\nuniform sampler2D uGvMap;\nuniform vec4 uGvWet;\nuniform float uGvTone;\nuniform vec2 uGvScale;')
      .replace('#include <map_fragment>', `#include <map_fragment>
        vec4 gvA = texture2D( uGvMap, vGvPos.xz * uGvScale.x );
        vec4 gvB = texture2D( uGvMap, vGvPos.zx * uGvScale.y + 0.37 );
        float gvH = 0.5;
        #ifdef USE_ROUGHNESSMAP
          gvH = texture2D( roughnessMap, vRoughnessMapUv ).r;
        #endif
        float gvWet = smoothstep( uGvWet.x, uGvWet.y, gvA.r * 0.65 + gvB.g * 0.35 - ( gvH - 0.5 ) * uGvWet.z );
        diffuseColor.rgb *= ( 1.0 + ( gvB.b - 0.5 ) * uGvTone ) * ( 1.0 - 0.3 * gvWet );`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = mix( roughnessFactor * ( 0.8 + 0.45 * gvA.b ), uGvWet.w, gvWet );`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        normal = normalize( mix( normal, nonPerturbedNormal, gvWet * 0.94 ) );`);
  };
  mat.customProgramCacheKey = () => 'groundVariation';
}

export function createMaterials() {
  const M = {};
  const add = (name, mat, tile = 0, cast = true, receive = true, order = 0) => { M[name] = { mat, tile, cast, receive, order }; return M[name]; };
  const OFFSET = { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 };

  // ground: albedo + normal + roughness sets; the three big tiled surfaces also get world-space breakup (see groundVariation)
  const surf = (name, t, tile, o = {}, cast = true) => add(name, std({ map: t.map, normalMap: t.normal, roughnessMap: t.rough, roughness: 1, metalness: 0, ...o }), tile, cast);
  const metalSurf = (name, t, tile, o = {}) => surf(name, t, tile, { metalnessMap: t.rough, metalness: 1, ...o });
  const gv = T.groundNoiseTexture();
  // photo-scanned sets (dist/assets.js, see gfx/photo.js) replace the procedural ones when the pack is loaded.
  // scan(name, procedural fallback, its tile in metres, the tile that suits the scan) -> [texture set, tile, true if scanned]
  const scan = (name, fallback, tile, scanTile, aniso = 8) => { const p = photoSet(name, aniso); return p ? [p, scanTile, true] : [fallback(), tile, false]; };
  { const [t, tile] = scan('asphalt', T.asphaltMaps, 8, SCAN_TILE.asphalt, 16); groundVariation(surf('asphalt', t, tile, {}, false).mat, gv, ASPHALT_WET, 0.24); }
  { const [t, tile] = scan('sidewalk', T.sidewalkMaps, 4, SCAN_TILE.sidewalk, 16); groundVariation(surf('sidewalk', t, tile, {}, false).mat, gv, PAVING_WET, 0.2); }
  { const [t, tile] = scan('plaza', T.plazaMaps, 4, SCAN_TILE.plaza, 16); groundVariation(surf('plaza', t, tile, {}, false).mat, gv, PAVING_WET, 0.2); }
  { const [t, tile] = scan('concrete', () => T.concreteMaps('#8a8a85'), 3, SCAN_TILE.concrete); surf('concrete', t, tile); }

  // solids: flat PBR base + world-space detail (worldDetail). Presets by kind of surface:
  const det = T.detailTexture(), GRIME = [0.5, 0.44, 0.38], RUSTY = [0.62, 0.36, 0.2];
  const BARE = { rough: 0.3, smudge: 0.18, tone: 0.1, grain: 0.04 };                                          // bare metal: scratches and smears live in the reflection
  const PAINTED = { rough: 0.22, smudge: 0.14, tone: 0.16, grain: 0.05, tint: GRIME, tintAmt: 0.35 };          // painted steel with grime
  const PLASTIC = { rough: 0.2, smudge: 0.14, tone: 0.08, grain: 0.03, tint: GRIME, tintAmt: 0.25 };
  const MATTE = { rough: 0.1, smudge: 0.08, tone: 0.2, grain: 0.1 };                                           // plaster, board, paint on masonry
  const CLOTH = { rough: 0.06, smudge: 0.04, tone: 0.26, grain: 0.14, tint: [0.62, 0.57, 0.52], tintAmt: 0.45, bump: 1, bumpCh: 3, bumpS: 2.6 };   // 6 mm weave
  const GRAINY = { rough: 0.12, smudge: 0.1, tone: 0.3, grain: 0.16, bump: 1, bumpCh: 2, bumpS: 1.5 };          // rubber, felt, soil: fine pitted relief
  const sol = (name, color, roughness, metalness, d = BARE, extra = {}, tile = 0, cast = true) => add(name, worldDetail(std({ color, roughness, metalness, ...extra }), det, d), tile, cast);

  sol('floor', 0x2a2c31, 0.38, 0.1, { ...PLASTIC, smudge: 0.24 }, {}, 0, false);
  sol('carpet', 0x6a1220, 1, 0, CLOTH, {}, 0, false);
  const roadPaint = { s: 0.9, rough: 0.2, smudge: 0.2, tone: 0.3, grain: 0.18, tint: [0.42, 0.42, 0.43], tintAmt: 0.6, wear: PAINT_WEAR };
  sol('paint_white', 0xc2c5c9, 0.6, 0, roadPaint, { alphaTest: 0.5, ...OFFSET }, 0, false);
  sol('paint_yellow', 0xc99a1c, 0.6, 0, roadPaint, { alphaTest: 0.5, ...OFFSET }, 0, false);
  { const t = T.manholeMaps(); add('manhole', std({ map: t.map, normalMap: t.normal, roughnessMap: t.rough, metalnessMap: t.rough, roughness: 1, metalness: 1, ...OFFSET }), 0, false); }

  // buildings
  const fac = (name, style, seed) => {
    const t = T.facadeTextures(style, seed);
    add(name, std({ map: t.map, normalMap: t.normal, roughnessMap: t.rough, metalnessMap: t.rough, roughness: 1, metalness: 1, emissiveMap: t.emissive, emissive: 0xffffff, emissiveIntensity: WINDOW_GLOW }), 16);
  };
  fac('f_glass', 'glass', 101); fac('f_glass2', 'glass', 202); fac('f_dark', 'dark', 303); fac('f_dark2', 'dark', 404);
  fac('f_brick', 'brick', 505); fac('f_concrete', 'concrete', 606); fac('f_stone', 'stone', 707);
  sol('roof', 0x1c1d21, 0.92, 0, { ...GRAINY, bumpS: 2.2, tone: 0.4, smudge: 0.3 });                           // mineral roofing felt, damp in patches
  const PLASTER = { name: 'concrete', size: 2.6, colour: 0, rough: 0.5, relief: 0.8 };   // painted masonry: the concrete scan's blotches and form marks under the paint
  sol('wall_int', 0x4c4a52, 0.9, 0, { ...MATTE, photo: PLASTER });
  sol('wall_dark', 0x1f2025, 0.85, 0, { ...MATTE, photo: PLASTER });
  sol('ceiling', 0x2c2d33, 0.9, 0, MATTE, {}, 0, false);
  const sf = (name, seed, tint) => add(name, basic({ map: T.storefrontTexture(seed, tint), color: hdr(0xffffff, SHOP_GLOW) }), 0, false, false);
  sf('store_warm', 11, '#ffd9a0'); sf('store_cool', 22, '#a8d8ff'); sf('store_pink', 33, '#ffa8d8');

  // generic solids
  sol('metal_dark', 0x24262b, 0.48, 0.6, { ...BARE, tint: GRIME, tintAmt: 0.3 });
  sol('metal_grey', 0x6b7078, 0.42, 0.8, { ...BARE, tint: GRIME, tintAmt: 0.3 });
  sol('chrome', 0xc4c8ce, 0.1, 1, { rough: 0.12, smudge: 0.1, tone: 0.04, grain: 0.02 });
  sol('rust', 0x6e4630, 0.88, 0.15, { rough: 0.2, smudge: 0.1, tone: 0.5, grain: 0.3, tint: [0.42, 0.3, 0.26], tintAmt: 0.9, bump: 0.8, bumpS: 1.2, photo: { name: 'rust', size: 1.8, colour: 0.55, rough: 0.8, relief: 1.2 } });
  sol('burnt', 0x151312, 0.9, 0.1, { rough: 0.3, smudge: 0.2, tone: 0.5, grain: 0.3, tint: [2.6, 2.4, 2.2], tintAmt: 0.6, bump: 0.6, bumpS: 1.2 });   // soot with paler ash patches
  { const [t] = scan('planks', T.plankMaps, 0, 0); add('crate', std({ map: t.map, normalMap: t.normal, roughnessMap: t.rough, metalnessMap: t.rough, roughness: 1, metalness: 1 })); }
  sol('wood', 0x6b5233, 0.82, 0, { s: 1, st: [0.12, 1.6], rough: 0.14, smudge: 0.08, tone: 0.3, grain: 0.34, tint: [0.6, 0.52, 0.45], tintAmt: 0.4 });   // grain streaks run along u
  sol('shed_green', 0x1f4630, 0.6, 0.25, { ...PAINTED, tint: RUSTY, tintAmt: 0.45 });
  sol('sandbag', 0x8a7a55, 0.96, 0, { ...CLOTH, bump: 1.3, tone: 0.34, tintAmt: 0.6, photo: { name: 'hessian', size: 0.34, colour: 0.7, rough: 1, relief: 2.2 } });                        // coarse burlap, dirty in patches
  add('camo', worldDetail(std({ map: T.camoTexture(), roughness: 0.93 }), det, { ...CLOTH, tone: 0.16, tintAmt: 0.3 }), 2);
  sol('olive', 0x3b4630, 0.66, 0.2, PAINTED);
  sol('foliage', 0x1f4a26, 0.82, 0, { rough: 0.2, smudge: 0.1, tone: 0.55, grain: 0.4, tint: [1.5, 1.25, 0.55], tintAmt: 0.45, bump: 1.6, bumpS: 0.8 });
  add('red_steps', std({ color: 0xb01220, emissive: 0xff1428, emissiveIntensity: 0.55, roughness: 0.25, metalness: 0.2 }));
  add('glass_rail', std({ color: 0x86c8e8, roughness: 0.06, metalness: 0.6, transparent: true, opacity: 0.32 }), 0, false, false, 3);
  sol('bronze', 0x6a5230, 0.42, 0.9, { ...BARE, tone: 0.2, tint: [0.5, 0.95, 0.8], tintAmt: 0.6 });            // verdigris in the patches
  sol('barrel_blue', 0x1f3d66, 0.5, 0.3, { ...PAINTED, tint: RUSTY, tintAmt: 0.4 });
  sol('subway_green', 0x14432a, 0.5, 0.3, PAINTED);
  sol('tent', 0x4a5238, 0.95, 0, { ...CLOTH, photo: { name: 'hessian', size: 0.22, colour: 0, rough: 0.6, relief: 1.4 } }, { side: THREE.DoubleSide });
  sol('plastic_red', 0xb82020, 0.45, 0, PLASTIC);
  sol('plastic_white', 0xd2d2d0, 0.45, 0, PLASTIC);
  sol('orange', 0xe06810, 0.55, 0, PLASTIC);

  // vehicles: lacquered paint (flat or metallic base under a clearcoat), mirror glass, rubber
  const DUST = { rough: 0.16, smudge: 0.12, tone: 0.1, grain: 0.03, tint: GRIME, tintAmt: 0.22 };
  const paint = (name, color, metal = 0) => add(name, worldDetail(phys({ color, roughness: metal ? 0.42 : 0.55, metalness: metal, clearcoat: 1, clearcoatRoughness: CLEARCOAT_ROUGH }), det, DUST));
  paint('p_taxi', 0xe6aa0a); paint('p_black', 0x242528, 0.5); paint('p_white', 0xd4d6d9); paint('p_red', 0x8e1616); paint('p_blue', 0x16397a, 0.5);
  paint('p_silver', 0x8a9098, 0.85); paint('p_green', 0x1d4a34, 0.5); paint('p_bus', 0x1c4f9e);
  sol('p_olive', 0x3a4430, 0.78, 0.1, { ...PAINTED, tone: 0.2 });
  add('glass_car', std({ color: CAR_GLASS, roughness: 0.05, metalness: 1 }));
  sol('tire', 0x151516, 0.88, 0, { ...GRAINY, tone: 0.34, tint: [1.9, 1.8, 1.65], tintAmt: 0.35, bump: 0.6 });   // dusty in patches

  // emissive (HDR so bloom picks them up)
  const glow = (name, color, k = 2.2) => add(name, basic({ color: hdr(color, k) }), 0, false, false);
  glow('l_warm', 0xffd9a0, 2.6); glow('l_white', 0xeaf2ff, 2.6); glow('l_red', 0xff2020, 2.4); glow('l_green', 0x30ff70, 2.0);
  glow('l_amber', 0xffa020, 2.4); glow('l_blue', 0x3060ff, 2.6);
  glow('n_pink', 0xff2d95, 2.3); glow('n_cyan', 0x18e0ff, 2.1); glow('n_yellow', 0xffd91a, 2.1); glow('n_green', 0x39ff6a, 1.9);
  glow('n_purple', 0xa040ff, 2.5); glow('n_orange', 0xff7a1a, 2.3); glow('n_red', 0xff2030, 2.4); glow('n_blue', 0x2a6cff, 2.6);
  // blinking emissives (colour animated each frame by the map)
  M.blink_amber = { mat: basic({ color: hdr(0xffa020, 2.4) }), tile: 0, cast: false, receive: false };
  M.blink_red = { mat: basic({ color: hdr(0xff1010, 3) }), tile: 0, cast: false, receive: false };
  M.blink_blue = { mat: basic({ color: hdr(0x1040ff, 3) }), tile: 0, cast: false, receive: false };

  // additive light pools / fake neon reflections on the wet ground
  const poolTex = T.poolTexture();
  const pool = (name, color, k) => add(name, basic({ map: poolTex, color: hdr(color, k * POOL_GAIN), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }), 0, false, false, 1);
  pool('pool_warm', 0xffc27a, 0.24); pool('pool_pink', 0xff2d95, 0.24); pool('pool_cyan', 0x18d0ff, 0.2); pool('pool_amber', 0xffa020, 0.24);
  pool('pool_blue', 0x3a6cff, 0.28); pool('pool_red', 0xff2020, 0.24); pool('pool_green', 0x39ff6a, 0.17); pool('pool_purple', 0xa040ff, 0.28);
  pool('pool_white', 0xdfe8ff, 0.2);

  // ---- shared material contract for the detail pass (names are relied on by props / vehicles / map / street detail)
  // solids
  sol('rubber', 0x171718, 0.9, 0, { ...GRAINY, tone: 0.2, bump: 0.5 });
  sol('steel', 0x9aa0a8, 0.3, 0.95, { ...BARE, st: [1, 0.1], rough: 0.34 });                                   // brushed: scratches drawn out along u
  sol('galvanized', 0x8a9096, 0.48, 0.85, { s: 2.2, big: 0.9, rough: 0.2, smudge: 0.22, tone: 0.3, grain: 0.08 });   // zinc spangle
  sol('window_frame', 0x1c1d21, 0.45, 0.6, BARE);
  sol('plastic_black', 0x202124, 0.55, 0, PLASTIC);
  sol('plastic_yellow', 0xd0a014, 0.5, 0, PLASTIC);
  sol('fabric_dark', 0x1c1d20, 1, 0, CLOTH);
  sol('awning', 0xd8d2c4, 0.94, 0, { ...CLOTH, tone: 0.2, tintAmt: 0.5 }, { side: THREE.DoubleSide });
  add('interior', std({ color: 0x08080a, roughness: 1 }), 0, false);
  add('lens_clear', std({ color: 0xcfd6dd, roughness: 0.1, metalness: 0.6 }));
  sol('cardboard', 0x8a6a45, 0.92, 0, { s: 1, st: [1, 0.08], rough: 0.08, smudge: 0.06, tone: 0.24, grain: 0.12, tint: [0.6, 0.55, 0.5], tintAmt: 0.5 });   // faint flute lines, damp patches
  sol('soil', 0x2a2018, 1, 0, { ...GRAINY, tone: 0.5, grain: 0.4, bump: 1.6 });
  add('led_dark', std({ color: 0x07080a, roughness: 0.35, metalness: 0.2 }));
  // tiling surfaces (tile = metres per texture repeat)
  { const [t, tile] = scan('brick', T.brickMaps, 2.4, SCAN_TILE.brick); surf('brick', t, tile); }
  surf('stone_trim', T.graniteMaps(), 3, { color: 0xcfc7ba });
  surf('curb', T.graniteMaps(), 2, { color: 0xa2a3a8 });
  { const [t, tile, ph] = scan('tread', T.treadPlateMaps, 1, SCAN_TILE.tread); metalSurf('tread_plate', t, tile, ph ? {} : { color: 0x9a9ea6 }); }
  { const [t, tile] = scan('plywood', T.plywoodMaps, 2.4, SCAN_TILE.plywood); surf('plywood', t, tile); }
  { const [t, tile, ph] = scan('corrugated', T.corrugatedMaps, 1.2, SCAN_TILE.corrugated); metalSurf('corrugated', t, tile, ph ? {} : { color: 0x858a90 }); }
  metalSurf('hazard_stripe', T.stripeMaps('hazard'), 1);
  metalSurf('barricade_stripe', T.stripeMaps('barricade'), 1);
  // extra facade styles (same conventions as f_glass / f_brick: tile 16, lit-window emissive map)
  fac('f_panel', 'panel', 808); fac('f_limestone', 'limestone', 909); fac('f_brick_red', 'brick_red', 1010);
  // see-through / cut-out
  add('glass_clear', std({ color: 0xb4c6d0, roughness: 0.05, metalness: 0.9, transparent: true, opacity: 0.3 }), 0, false, false, 3);
  add('chainlink', std({ map: T.chainlinkTexture(), roughness: 0.45, metalness: 0.85, transparent: true, alphaTest: 0.06, depthWrite: false, side: THREE.DoubleSide }), 1, false, false, 2);
  add('leaves', std({ map: T.leafTexture(), roughness: 0.8, alphaTest: 0.5, side: THREE.DoubleSide }), 0);
  // ground decals: flat quads laid a few mm above the surface. Atlases are 2 x 2 variants (colour + alpha), grate / manhole single images.
  const decal = (name, o) => add(name, std({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3, metalness: 0, ...o }), 0, false, true, 1);
  const atlas = (kind, roughness) => decal('decal_' + kind, { map: T.decalTexture(kind), roughness });
  atlas('crack', 0.95); atlas('stain', 0.3); atlas('patch', 0.82); atlas('skid', 0.7); atlas('scorch', 0.95); atlas('litter', 0.9); atlas('puddle', PUDDLE_ROUGH);
  { const t = T.grateMaps(); decal('decal_grate', { map: t.map, normalMap: t.normal, roughnessMap: t.rough, metalnessMap: t.rough, roughness: 1, metalness: 1 }); }
  { const t = T.manholeMaps(); decal('decal_manhole', { map: t.map, normalMap: t.normal, roughnessMap: t.rough, metalnessMap: t.rough, roughness: 1, metalness: 1 }); }
  // volumetric light shafts: additive, uv.y = 0 at the lamp (bright) fading to 1 at the far end
  const shaftTex = T.shaftTexture();
  const beam = (name, color, k) => add(name, basic({ map: shaftTex, color: hdr(color, k * BEAM_GAIN), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }), 0, false, false, 2);
  beam('beam_warm', 0xffc27a, 0.12); beam('beam_white', 0xdfe8ff, 0.1); beam('beam_cool', 0x9fc4ff, 0.1);
  T.releaseScratch();
  return M;
}
