// Wet-street reflections. The scene is drawn a second time from a camera mirrored in the ground plane, and the
// ground materials sample that image in screen space: sharp in puddles, smeared into long streaks on damp asphalt,
// absent where the surface is dry. Screen-space tricks cannot do this (the billboards are mostly off screen when you
// look along the street), an environment map cannot either (it has no parallax), so it is worth one extra pass.
import * as THREE from 'three';

// ---- look (tuned by eye in the running game)
export const REFLECT = {
  planeY: 0.02,       // height of the mirror; asphalt is y = 0, the raised slabs (0.14) share it with a small error
  scale: 0.5,         // size of the reflection image relative to the drawing buffer
  strength: 0.9,      // overall gain of the mirrored light
  distort: 0.05,      // how far the surface normal map bends the reflection (uv units, close to the eye)
  streak: 0.11,       // vertical smear on damp, rougher ground: the long light streaks of a wet road
  maxLod: 5.0,        // blur (mip level) reached where the roughness hits roughCut
  roughCut: 0.72,     // rougher than this = dry: no mirror image at all
  fresnelMin: 0.05,   // reflectance when looking straight down (water is about 0.02, wet tarmac film a little more)
};

// which static meshes receive the mirror image ('static:<name>'), and how strongly
export const REFLECTIVE = { asphalt: 1, decal_puddle: 1.25, sidewalk: 0.5, plaza: 0.5, curb: 0.4, paint_white: 0.8, paint_yellow: 0.8 };
// flat things lying on the ground: pointless (and wrong) in an image taken from below it
const FLAT = /^static:(decal_|pool_|paint_|manhole)/;

const HEAD = /* glsl */`
uniform sampler2D uReflMap;
uniform vec4 uReflParams; // strength, distort, streak, maxLod
uniform vec2 uReflCut;    // roughCut, fresnelMin
uniform float uReflGain;
varying vec4 vReflUv;
`;
const BODY = /* glsl */`
{
  float rRough = material.roughness;
  vec3 rN = inverseTransformDirection( normal, viewMatrix );
  float rK = ( 1.0 - smoothstep( 0.0, uReflCut.x, rRough ) ) * smoothstep( 0.55, 0.9, rN.y ) * step( 0.0005, uReflParams.x );
  if ( rK > 0.003 && vReflUv.w > 0.0 ) {
    float rDepth = vReflUv.w;
    vec2 rUv = vReflUv.xy / rDepth + rN.xz * ( uReflParams.y / ( 1.0 + rDepth * 0.12 ) );
    float rT = rRough / uReflCut.x;
    float rLod = 0.8 + rT * uReflParams.w; // never razor sharp: tarmac is not glass
    vec2 rS = vec2( 0.0, uReflParams.z * ( 0.15 + rT ) );
    vec3 rC = textureLod( uReflMap, rUv, rLod ).rgb * 0.34
      + ( textureLod( uReflMap, rUv + rS * 0.5, rLod + 0.5 ).rgb + textureLod( uReflMap, rUv - rS * 0.5, rLod + 0.5 ).rgb ) * 0.21
      + ( textureLod( uReflMap, rUv + rS, rLod + 1.0 ).rgb + textureLod( uReflMap, rUv - rS, rLod + 1.0 ).rgb ) * 0.12;
    float rNoV = saturate( dot( normal, geometryViewDir ) );
    float rF = uReflCut.y + ( 1.0 - uReflCut.y ) * pow( 1.0 - rNoV, 5.0 );
    // the mirror image replaces the environment-map guess wherever the surface is wet enough to show one
    reflectedLight.indirectSpecular = mix( reflectedLight.indirectSpecular, rC * ( rF * uReflParams.x ), saturate( rK * uReflGain ) );
  }
}
`;

const _pos = new THREE.Vector3(), _fwd = new THREE.Vector3(), _tgt = new THREE.Vector3(), _rot = new THREE.Matrix4();
const _plane = new THREE.Plane(), _clip = new THREE.Vector4(), _q = new THREE.Vector4(), _n = new THREE.Vector3(0, 1, 0);
// the first-person weapon hangs off the main camera: hide what it draws, but never its lights (a changing light count
// between the two passes would make three re-resolve every material's program twice a frame)
const _held = [];
const _hideDrawable = (o) => { if (o.visible && (o.isMesh || o.isSprite || o.isPoints || o.isLine)) { o.visible = false; _held.push(o); } };

export class GroundReflection {
  constructor(renderer) {
    this.renderer = renderer; this.enabled = false; this.scale = REFLECT.scale;
    this.rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: true, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter });
    this.rt.texture.name = 'ground-reflection';
    this.cam = new THREE.PerspectiveCamera(); this.cam.matrixAutoUpdate = true;
    this.uniforms = {
      uReflMap: { value: this.rt.texture }, uReflMatrix: { value: new THREE.Matrix4() },
      uReflParams: { value: new THREE.Vector4(0, REFLECT.distort, REFLECT.streak, REFLECT.maxLod) },
      uReflCut: { value: new THREE.Vector2(REFLECT.roughCut, REFLECT.fresnelMin) },
    };
    this.hidden = [];   // objects left out of the mirrored pass: the reflective ground itself (it would sample the image it is being drawn into), flat decals, the view model
    this.count = 0;     // materials patched
  }

  // Patch a lit (Standard / Physical) material so it shows the mirror image. Chains any onBeforeCompile already there.
  attach(mat, gain = 1) {
    if (!mat || !mat.isMeshStandardMaterial || mat.userData.reflects) return false;
    mat.userData.reflects = true;
    // the default cache key is the hook's source text; every patched material would share one program, so key it explicitly
    const prev = mat.onBeforeCompile, key = mat.customProgramCacheKey() + '|refl' + (this.count++), U = this.uniforms;
    mat.onBeforeCompile = (shader, renderer) => {
      prev.call(mat, shader, renderer);
      shader.uniforms.uReflMap = U.uReflMap; shader.uniforms.uReflMatrix = U.uReflMatrix; shader.uniforms.uReflParams = U.uReflParams;
      shader.uniforms.uReflCut = U.uReflCut; shader.uniforms.uReflGain = { value: gain };
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nuniform mat4 uReflMatrix;\nvarying vec4 vReflUv;')
        .replace('#include <project_vertex>', '#include <project_vertex>\n  vReflUv = uReflMatrix * ( modelMatrix * vec4( transformed, 1.0 ) );');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\n' + HEAD)
        .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n' + BODY);
    };
    mat.customProgramCacheKey = () => key;
    mat.needsUpdate = true;
    return true;
  }

  // Find the ground meshes of the static world, patch their materials and remember what to hide in the mirrored pass.
  // "extraHidden" are further objects to leave out.
  bind(scene, extraHidden = []) {
    this.hidden.length = 0;
    scene.traverse((o) => {
      if (!o.isMesh || !o.name.startsWith('static:')) return;
      const gain = REFLECTIVE[o.name.slice(7)];
      if (gain !== undefined) this.attach(o.material, gain);
      if (o.material.userData.reflects || FLAT.test(o.name)) this.hidden.push(o);
    });
    for (const o of extraHidden) if (o) this.hidden.push(o);
    return this.hidden.length;
  }

  setEnabled(on) { this.enabled = !!on; this.uniforms.uReflParams.value.x = on ? REFLECT.strength : 0; }

  setSize(w, h) {
    const rw = Math.max(4, Math.round(w * this.scale)), rh = Math.max(4, Math.round(h * this.scale));
    if (rw !== this.rt.width || rh !== this.rt.height) this.rt.setSize(rw, rh);
  }

  // Draw the mirrored view. Call once per frame before the main render, with the camera already in its final pose.
  render(scene, camera) {
    if (!this.enabled) return;
    const r = this.renderer, cam = this.cam, y = REFLECT.planeY;
    camera.updateMatrixWorld();
    _pos.setFromMatrixPosition(camera.matrixWorld);
    if (_pos.y < y + 0.05) return;                       // eye in (or under) the plane: nothing sensible to draw
    _rot.extractRotation(camera.matrixWorld);
    _fwd.set(0, 0, -1).applyMatrix4(_rot);
    cam.position.set(_pos.x, 2 * y - _pos.y, _pos.z);    // eye, look target and up vector, all mirrored in the plane
    _tgt.set(_pos.x + _fwd.x, 2 * y - (_pos.y + _fwd.y), _pos.z + _fwd.z);
    cam.up.set(0, 1, 0).applyMatrix4(_rot); cam.up.y = -cam.up.y;
    cam.lookAt(_tgt);
    cam.near = camera.near; cam.far = camera.far;
    cam.updateMatrixWorld();
    const pm = cam.projectionMatrix.copy(camera.projectionMatrix), e = pm.elements;
    e[8] *= -1; e[12] *= -1;                             // the mirrored view is flipped left-right, so is any view offset
    this.uniforms.uReflMatrix.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(pm).multiply(cam.matrixWorldInverse);
    // oblique near plane (Lengyel): clip everything below the street so nothing underground leaks into the image
    _plane.set(_n, -y).applyMatrix4(cam.matrixWorldInverse);
    _clip.set(_plane.normal.x, _plane.normal.y, _plane.normal.z, _plane.constant);
    _q.set((Math.sign(_clip.x) + e[8]) / e[0], (Math.sign(_clip.y) + e[9]) / e[5], -1, (1 + e[10]) / e[14]);
    _clip.multiplyScalar(2 / _clip.dot(_q));
    e[2] = _clip.x; e[6] = _clip.y; e[10] = _clip.z + 1; e[14] = _clip.w;
    cam.projectionMatrixInverse.copy(pm).invert();

    const hid = this.hidden, vis = this._vis || (this._vis = []);
    for (let i = 0; i < hid.length; i++) { vis[i] = hid[i].visible; hid[i].visible = false; }
    _held.length = 0; camera.traverse(_hideDrawable);
    const target = r.getRenderTarget(), shadows = r.shadowMap.autoUpdate, xr = r.xr.enabled;
    r.xr.enabled = false; r.shadowMap.autoUpdate = false; // last frame's shadow map is good enough for a reflection
    r.setRenderTarget(this.rt);
    r.state.buffers.depth.setMask(true);
    if (r.autoClear === false) r.clear();
    r.render(scene, cam);
    r.setRenderTarget(target);
    r.shadowMap.autoUpdate = shadows; r.xr.enabled = xr;
    for (let i = 0; i < hid.length; i++) hid[i].visible = vis[i];
    for (let i = 0; i < _held.length; i++) _held[i].visible = true;
    _held.length = 0;
  }

  dispose() { this.rt.dispose(); }
}
