// Shared prop-building kit: unit geometries, the local-frame helper and collider helpers.
// Everything is pushed into the static batch + collision world via a shared ctx:
//   ctx = { B: Batch, W: World, R: rng(), fx: Effects, M: materials, barrels: [] }
import * as THREE from 'three';

const CYL = new THREE.CylinderGeometry(1, 1, 1, 12);
const CYL6 = new THREE.CylinderGeometry(1, 1, 1, 6);
const SPH = new THREE.SphereGeometry(1, 10, 8);
const CONE = new THREE.ConeGeometry(1, 1, 10);
const HP = Math.PI / 2;

// Local frame helper: +Z is the back of a vehicle, -Z its front; yaw rotates about Y.
export function local(ctx, x, z, yaw = 0, baseY = 0) {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const wx = (lx, lz) => x + lx * c + lz * s, wz = (lx, lz) => z - lx * s + lz * c;
  return {
    wx, wz,
    box(mat, lx, ly, lz, w, h, d, opts) { ctx.B.box(mat, wx(lx, lz), baseY + ly, wz(lx, lz), w, h, d, yaw + (opts && opts.yaw || 0), opts); },
    geom(mat, g, lx, ly, lz, sx = 1, sy = 1, sz = 1, rx = 0, rz = 0, ry = 0, tint = null) { ctx.B.geom(mat, g, wx(lx, lz), baseY + ly, wz(lx, lz), yaw + ry, sx, sy, sz, rx, rz, tint); },
    quad(mat, lx, ly, lz, w, h, ry = 0, opts) { ctx.B.quad(mat, wx(lx, lz), baseY + ly, wz(lx, lz), w, h, yaw + ry, opts); },
    // collider for a box given in local space (length along local Z)
    col(lx, lz, wid, len, y0, y1, meta) { rotCollider(ctx, wx(lx, lz), wz(lx, lz), wid, len, baseY + y0, baseY + y1, yaw, meta); },
  };
}

// Collider for a yaw-rotated box. Axis-aligned yaws give one AABB, anything else is sliced.
export function rotCollider(ctx, cx, cz, wid, len, y0, y1, yaw, meta) {
  const q = ((yaw % Math.PI) + Math.PI) % Math.PI; // 0..PI
  const near = (a) => Math.abs(q - a) < 0.14;
  if (near(0) || near(Math.PI)) return [ctx.W.add(cx - wid / 2, y0, cz - len / 2, cx + wid / 2, y1, cz + len / 2, meta)];
  if (near(HP)) return [ctx.W.add(cx - len / 2, y0, cz - wid / 2, cx + len / 2, y1, cz + wid / 2, meta)];
  const ids = [], n = Math.max(3, Math.ceil(len / 0.9)), c = Math.cos(yaw), s = Math.sin(yaw);
  const ex = Math.abs(c) * wid / 2 + Math.abs(s) * (len / n) / 2, ez = Math.abs(s) * wid / 2 + Math.abs(c) * (len / n) / 2;
  for (let i = 0; i < n; i++) {
    const lz = -len / 2 + (i + 0.5) * (len / n); const px = cx + lz * s, pz = cz + lz * c;
    ids.push(ctx.W.add(px - ex * 0.8, y0, pz - ez * 0.8, px + ex * 0.8, y1, pz + ez * 0.8, meta));
  }
  return ids;
}

export function solid(ctx, mat, x0, y0, z0, x1, y1, z1, meta, opts) {
  ctx.B.boxMM(mat, x0, y0, z0, x1, y1, z1, opts);
  return ctx.W.add(x0, y0, z0, x1, y1, z1, meta || { mat: 'concrete' });
}

export const METAL = { mat: 'metal', cover: true };
export const CONC = { mat: 'concrete', cover: true };
export const WOOD = { mat: 'wood', cover: true };

export { CYL, CYL6, SPH, CONE, HP };
