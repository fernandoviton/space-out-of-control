import { ARENA_W, ARENA_H } from './config.js';

export const TAU = Math.PI * 2;
const HW = ARENA_W / 2;
const HH = ARENA_H / 2;

export function wrapX(x) {
  return x - ARENA_W * Math.floor((x + HW) / ARENA_W);
}
export function wrapY(y) {
  return y - ARENA_H * Math.floor((y + HH) / ARENA_H);
}
// Shortest signed distance on the torus.
export function wdx(dx) {
  return dx - ARENA_W * Math.round(dx / ARENA_W);
}
export function wdy(dy) {
  return dy - ARENA_H * Math.round(dy / ARENA_H);
}

export function angNorm(a) {
  a = (a + Math.PI) % TAU;
  if (a < 0) a += TAU;
  return a - Math.PI;
}

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const rand = (a, b) => a + Math.random() * (b - a);
export const randInt = (a, b) => Math.floor(rand(a, b + 1));
export const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

export function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// Smallest positive time t at which a projectile with speed s fired from the origin
// meets a target at relative position (px,py) moving with relative velocity (vx,vy).
export function interceptTime(px, py, vx, vy, s) {
  const a = vx * vx + vy * vy - s * s;
  const b = 2 * (px * vx + py * vy);
  const c = px * px + py * py;
  if (Math.abs(a) < 1e-6) {
    if (Math.abs(b) < 1e-6) return null;
    const t = -c / b;
    return t > 0 ? t : null;
  }
  const disc = b * b - 4 * a * c;
  if (disc < 0) return null;
  const sq = Math.sqrt(disc);
  const t1 = (-b - sq) / (2 * a);
  const t2 = (-b + sq) / (2 * a);
  let t = Math.min(t1, t2);
  if (t < 0) t = Math.max(t1, t2);
  return t > 0 ? t : null;
}
