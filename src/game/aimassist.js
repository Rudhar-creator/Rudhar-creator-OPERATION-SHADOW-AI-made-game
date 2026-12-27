// Aim assist for touch play. A thumb on glass is far less exact than a mouse, so while the crosshair is close to a
// hostile the player can actually see, the look speed drops ("friction") and, as long as the player is doing
// something (looking, moving or firing), the view leans gently towards that hostile ("pull"). Never used with a mouse.
const D2R = Math.PI / 180, TAU = Math.PI * 2;
const CONE = 7 * D2R;   // at the hip the assist starts inside this angle, measured from the crosshair to the edge of the body
const RANGE = 80;       // metres
const SLOW = 0.5;       // look speed multiplier when dead on target
const PULL = 3.2;       // 1/s: share of the remaining error closed per second when dead on (fades to nothing at the cone edge)
const out = { slow: 1, yaw: 0, pitch: 0 };

/**
 * Returns { slow, yaw, pitch }: multiply the look input by slow, add yaw and pitch (radians) to the player's aim. The object is reused.
 * zoom is the sights' magnification as a factor on the hip field of view (1 at the hip, about 0.16 in a sniper scope): the
 * cone shrinks with it, so the assist covers the same share of the screen, and stays as gentle, at every zoom.
 */
export function aimAssist(g, p, dt, zoom, ads, engaged) {
  out.slow = 1; out.yaw = 0; out.pitch = 0;
  const cam = g.gfx.camera.position, world = g.map.world;
  // where the crosshair really points: the player's aim plus the recoil offset (the bullets go there too)
  const yaw = p.yaw + p.recoilY, pitch = p.pitch + p.recoilP, cp = Math.cos(pitch), cone = CONE * zoom;
  let bestA = cone, bYaw = 0, bPitch = 0, found = false;
  for (const s of g.ai.soldiers) {
    if (s.free || !s.alive || s.team === p.team) continue;
    const dx = s.pos.x - cam.x, dz = s.pos.z - cam.z, flat = Math.hypot(dx, dz);
    if (flat > RANGE || flat < 1.2) continue;
    let dYaw = Math.atan2(-dx, -dz) - yaw; dYaw -= Math.round(dYaw / TAU) * TAU;
    if (Math.abs(dYaw) > 0.6) continue;
    let ty = s.pos.y + (1.2 - 0.34 * s.crouch) * s.scale, dPitch = Math.atan2(ty - cam.y, flat) - pitch;
    // a body fills more of the view up close: measure to its edge, not its centre
    const a = Math.max(0, Math.hypot(dYaw * cp, dPitch) - Math.atan2(0.3 * s.scale, flat));
    if (a >= bestA) continue;
    // only someone in plain sight counts: the upper chest, or the head for someone behind low cover
    if (!world.clear(cam.x, cam.y, cam.z, s.pos.x, ty, s.pos.z)) {
      ty = s.pos.y + (1.6 - 0.42 * s.crouch) * s.scale;
      if (!world.clear(cam.x, cam.y, cam.z, s.pos.x, ty, s.pos.z)) continue;
      dPitch = Math.atan2(ty - cam.y, flat) - pitch;
    }
    bestA = a; bYaw = dYaw; bPitch = dPitch; found = true;
  }
  if (!found) return out;
  const t = 1 - bestA / cone, e = t * t * (3 - 2 * t);
  out.slow = 1 - (1 - SLOW) * e;
  if (engaged) { const k = Math.min(1, PULL * e * dt * (1 + 0.5 * ads)); out.yaw = bYaw * k; out.pitch = bPitch * k; }
  return out;
}
