// Collision world made of axis-aligned boxes: ray casts for bullets / line of sight,
// and swept movement with step-up for the player.
const EPS = 0.001;

export class World {
  constructor() {
    this.cap = 2048;
    this.b = new Float32Array(this.cap * 6); // minx,miny,minz,maxx,maxy,maxz
    this.meta = [];
    this.n = 0;
    this.bounds = { minX: -56, maxX: 56, minZ: -104, maxZ: 104 };
  }

  add(x0, y0, z0, x1, y1, z1, meta = null) {
    if (this.n >= this.cap) {
      this.cap *= 2; const nb = new Float32Array(this.cap * 6); nb.set(this.b); this.b = nb;
    }
    const i = this.n * 6, b = this.b;
    b[i] = Math.min(x0, x1); b[i + 1] = Math.min(y0, y1); b[i + 2] = Math.min(z0, z1);
    b[i + 3] = Math.max(x0, x1); b[i + 4] = Math.max(y0, y1); b[i + 5] = Math.max(z0, z1);
    this.meta.push(meta || {});
    return this.n++;
  }

  remove(id) { // collapse the box so nothing can hit it
    const i = id * 6, b = this.b;
    b[i] = b[i + 1] = b[i + 2] = 1e9; b[i + 3] = b[i + 4] = b[i + 5] = -1e9;
  }

  set(id, x0, y0, z0, x1, y1, z1) { // restore / move an existing box
    const i = id * 6, b = this.b;
    b[i] = x0; b[i + 1] = y0; b[i + 2] = z0; b[i + 3] = x1; b[i + 4] = y1; b[i + 5] = z1;
  }

  // Returns distance to the first hit (or -1). Fills `hit` {t,nx,ny,nz,id} when given.
  raycast(ox, oy, oz, dx, dy, dz, maxT, hit) {
    const b = this.b; let best = maxT, bestId = -1, bestAxis = 0;
    const ix = Math.abs(dx) > 1e-9 ? 1 / dx : 0, iy = Math.abs(dy) > 1e-9 ? 1 / dy : 0, iz = Math.abs(dz) > 1e-9 ? 1 / dz : 0;
    for (let k = 0, n = this.n; k < n; k++) {
      const i = k * 6; let t0 = 0, t1 = best, axis = -1, a, c;
      if (ix !== 0) { a = (b[i] - ox) * ix; c = (b[i + 3] - ox) * ix; if (a > c) { const s = a; a = c; c = s; } if (a > t0) { t0 = a; axis = 0; } if (c < t1) t1 = c; if (t0 > t1) continue; }
      else if (ox < b[i] || ox > b[i + 3]) continue;
      if (iy !== 0) { a = (b[i + 1] - oy) * iy; c = (b[i + 4] - oy) * iy; if (a > c) { const s = a; a = c; c = s; } if (a > t0) { t0 = a; axis = 1; } if (c < t1) t1 = c; if (t0 > t1) continue; }
      else if (oy < b[i + 1] || oy > b[i + 4]) continue;
      if (iz !== 0) { a = (b[i + 2] - oz) * iz; c = (b[i + 5] - oz) * iz; if (a > c) { const s = a; a = c; c = s; } if (a > t0) { t0 = a; axis = 2; } if (c < t1) t1 = c; if (t0 > t1) continue; }
      else if (oz < b[i + 2] || oz > b[i + 5]) continue;
      if (axis < 0) continue; // ray starts inside this box: ignore it
      if (t0 < best) { best = t0; bestId = k; bestAxis = axis; }
    }
    // implicit ground plane at y = 0
    if (dy < -1e-9) { const tg = -oy / dy; if (tg >= 0 && tg < best) { best = tg; bestId = -2; bestAxis = 1; } }
    if (bestId === -1) return -1;
    if (hit) {
      hit.t = best; hit.id = bestId; hit.nx = hit.ny = hit.nz = 0;
      if (bestAxis === 0) hit.nx = dx > 0 ? -1 : 1; else if (bestAxis === 1) hit.ny = dy > 0 ? -1 : 1; else hit.nz = dz > 0 ? -1 : 1;
    }
    return best;
  }

  // True when nothing blocks the segment a -> b.
  clear(ax, ay, az, bx, by, bz) {
    let dx = bx - ax, dy = by - ay, dz = bz - az;
    const len = Math.hypot(dx, dy, dz);
    if (len < 1e-4) return true;
    dx /= len; dy /= len; dz /= len;
    return this.raycast(ax, ay, az, dx, dy, dz, len - 0.05, null) < 0;
  }

  boxFree(x0, y0, z0, x1, y1, z1) {
    const b = this.b;
    for (let k = 0, n = this.n; k < n; k++) {
      const i = k * 6;
      if (b[i] < x1 && b[i + 3] > x0 && b[i + 1] < y1 && b[i + 4] > y0 && b[i + 2] < z1 && b[i + 5] > z0) return false;
    }
    return true;
  }

  // Moves an actor {x,y,z (feet), r, h, vy, grounded} by a delta with wall sliding and step-up.
  move(p, dx, dy, dz, stepH = 0.5) {
    const b = this.b, r = p.r;
    let stepped = 0;
    for (let axis = 0; axis < 2; axis++) {
      const d = axis === 0 ? dx : dz;
      if (d === 0) continue;
      if (axis === 0) p.x += d; else p.z += d;
      let stepTo = -1;
      for (let pass = 0; pass < 2; pass++) {
        for (let k = 0, n = this.n; k < n; k++) {
          const i = k * 6;
          if (!(b[i] < p.x + r && b[i + 3] > p.x - r && b[i + 2] < p.z + r && b[i + 5] > p.z - r)) continue;
          if (!(b[i + 4] > p.y + EPS && b[i + 1] < p.y + p.h)) continue;
          const rise = b[i + 4] - p.y;
          if (pass === 0 && rise <= stepH && (p.grounded || p.vy <= 0.5)) { if (b[i + 4] > stepTo) stepTo = b[i + 4]; continue; }
          if (axis === 0) p.x = d > 0 ? b[i] - r - EPS : b[i + 3] + r + EPS;
          else p.z = d > 0 ? b[i + 2] - r - EPS : b[i + 5] + r + EPS;
        }
        if (pass === 0) {
          if (stepTo < 0) break;
          if (this.boxFree(p.x - r, stepTo + EPS, p.z - r, p.x + r, stepTo + p.h, p.z + r)) {
            stepped += stepTo - p.y; p.y = stepTo; p.grounded = true; if (p.vy < 0) p.vy = 0; break;
          }
          // no headroom on top of the step: second pass treats it as a wall
        }
      }
    }
    // vertical
    const oldY = p.y;
    p.y += dy; p.grounded = false;
    for (let k = 0, n = this.n; k < n; k++) {
      const i = k * 6;
      if (!(b[i] < p.x + r && b[i + 3] > p.x - r && b[i + 2] < p.z + r && b[i + 5] > p.z - r)) continue;
      if (!(b[i + 4] > p.y && b[i + 1] < p.y + p.h)) continue;
      if (dy <= 0 && oldY >= b[i + 4] - 0.05) { p.y = b[i + 4]; p.grounded = true; if (p.vy < 0) p.vy = 0; }
      else if (dy > 0 && oldY + p.h <= b[i + 1] + 0.05) { p.y = b[i + 1] - p.h - EPS; if (p.vy > 0) p.vy = 0; }
    }
    if (p.y <= 0) { p.y = 0; p.grounded = true; if (p.vy < 0) p.vy = 0; }
    const bd = this.bounds;
    p.x = Math.min(bd.maxX - r, Math.max(bd.minX + r, p.x));
    p.z = Math.min(bd.maxZ - r, Math.max(bd.minZ + r, p.z));
    return stepped;
  }
}
