// Photo-scanned texture sets (CC0, polyhaven.com), packed into dist/assets.js as data URLs by tools/assets.mjs.
// The pack is optional: when it is missing (or an image fails to decode) every lookup here returns null and the
// callers keep their procedural textures, so the game always starts.
//   <name>_c  colour (sRGB)      <name>_n  normal map (OpenGL)      <name>_p  R height, G roughness, B metalness
import * as THREE from 'three';
import { touchDevice } from '../core/input.js';

const images = {}, sets = {};
// phones and tablets get the scans at half size: a quarter of the texture memory, and no visible loss on a small screen
const MAX_SIZE = touchDevice() ? 512 : 4096;

function fit(im) {
  const w = im.naturalWidth, h = im.naturalHeight, k = MAX_SIZE / Math.max(w, h);
  if (k >= 1) return im;
  const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k));
  c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
  return c;
}

/** Decodes the packed images. Call once, before the materials are built. Resolves to the number of images ready. */
export async function loadPhotos() {
  const pack = typeof window !== 'undefined' && window.OS_ASSETS;
  if (!pack || !pack.img) return 0;
  const all = Promise.all(Object.entries(pack.img).map(async ([key, url]) => {
    try { const im = new Image(); im.src = url; await im.decode(); if (im.naturalWidth > 0) images[key] = fit(im); } catch (e) { /* keep the procedural fallback */ }
  }));
  // never hold up the start: whatever has not decoded after 20 s keeps its procedural texture
  await Promise.race([all, new Promise((resolve) => setTimeout(resolve, 20000))]);
  window.OS_ASSETS = null; // the decoded images are all that is needed: let the base64 text go
  return Object.keys(images).length;
}

/** The decoded image for a packed key (for example 'brick_c'), or null. Usable with canvas drawImage. */
export const photoImage = (key) => images[key] || null;
export const hasPhoto = (name) => !!(images[name + '_c'] && images[name + '_n'] && images[name + '_p']);

function texture(img, srgb, aniso) {
  const t = new THREE.Texture(img);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = aniso; t.needsUpdate = true;
  return t;
}

/** Average colour of a scan in linear RGB ([r, g, b], 0..1), or null. Lets a material keep its own colour and take only the scan's structure. */
export function photoMean(name) {
  const im = images[name + '_c']; if (!im) return null;
  if (!im._mean) {
    const c = document.createElement('canvas'); c.width = c.height = 8;
    const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(im, 0, 0, 8, 8);
    const d = g.getImageData(0, 0, 8, 8).data, m = [0, 0, 0];
    for (let i = 0; i < d.length; i += 4) for (let k = 0; k < 3; k++) { const v = d[i + k] / 255; m[k] += (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)) / 64; }
    im._mean = m.map((v) => Math.max(v, 0.004));
  }
  return im._mean;
}

/** { map, normal, rough } for a packed set, the same shape the procedural generators return, or null when it is not in the pack. */
export function photoSet(name, aniso = 8) {
  if (!hasPhoto(name)) return null;
  return sets[name] || (sets[name] = { map: texture(images[name + '_c'], true, aniso), normal: texture(images[name + '_n'], false, aniso), rough: texture(images[name + '_p'], false, aniso) });
}
