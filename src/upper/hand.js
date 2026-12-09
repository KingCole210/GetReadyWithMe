// Her hands, relaxed: palm toward her thigh, thumb forward, fingers gently curled. The shape is
// built in the hand's own frame (X across the palm toward the thumb, Y from the wrist toward
// the fingertips, Z out of the back of the hand) and placed at the end of each forearm.
import { ARM } from './arm.js';

const clamp01 = v => Math.max(0, Math.min(1, v));
const smin = (a, b, k) => { if (a === Infinity) return b; const h = clamp01(0.5 + (0.5 * (b - a)) / k); return b + (a - b) * h - k * h * (1 - h); };
const deg = d => (d * Math.PI) / 180;
const unit = v => { const l = Math.hypot(...v); return v.map(c => c / l); };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

// the left hand's frame in the world (the right hand mirrors in x)
const eY = unit([ARM.foreDir[0] - 0.05, ARM.foreDir[1], ARM.foreDir[2] - 0.02]);
const zf = [0, 0, 1], dz = zf[0] * eY[0] + zf[1] * eY[1] + zf[2] * eY[2];
const eX = unit([zf[0] - eY[0] * dz, zf[1] - eY[1] * dz, zf[2] - eY[2] * dz]);
const eZ = cross(eX, eY);
export const HAND_FRAME = { origin: ARM.wrist, x: eX, y: eY, z: eZ };

// Fingers: where each starts on the palm (X across, Y down), segment lengths, radius at base
// and tip, and how much each joint is bent toward the palm (degrees).
const FINGERS = [
  { name: 'index', base: [0.024, 0.086], len: [0.04, 0.024, 0.019], r: [0.0083, 0.0065], bend: [10, 18, 10], splay: 4 },
  { name: 'middle', base: [0.008, 0.089], len: [0.044, 0.027, 0.02], r: [0.0085, 0.0066], bend: [12, 20, 12], splay: 0 },
  { name: 'ring', base: [-0.009, 0.086], len: [0.041, 0.025, 0.019], r: [0.008, 0.0063], bend: [15, 24, 13], splay: -3 },
  { name: 'little', base: [-0.025, 0.08], len: [0.032, 0.02, 0.017], r: [0.007, 0.0057], bend: [19, 28, 15], splay: -7 },
];
const THUMB = { base: [0.022, 0.026, -0.004], dir: unit([0.55, 0.78, -0.3]), len: [0.042, 0.031, 0.025], r: [0.0115, 0.0083], bend: [8, 14, 12] };

export const HAND = { length: FINGERS[1].base[1] + FINGERS[1].len.reduce((a, b) => a + b, 0), FINGERS, THUMB };

function capsule(p, a, b, ra, rb) {
  const bx = b[0] - a[0], by = b[1] - a[1], bz = b[2] - a[2], px = p[0] - a[0], py = p[1] - a[1], pz = p[2] - a[2];
  const t = clamp01((px * bx + py * by + pz * bz) / (bx * bx + by * by + bz * bz));
  return Math.hypot(px - bx * t, py - by * t, pz - bz * t) - (ra + (rb - ra) * t);
}
function roundBox(p, c, h, r) {
  const qx = Math.abs(p[0] - c[0]) - h[0] + r, qy = Math.abs(p[1] - c[1]) - h[1] + r, qz = Math.abs(p[2] - c[2]) - h[2] + r;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qy, qz), 0) - r;
}
function ellipsoid(p, c, r) {
  const px = (p[0] - c[0]) / r[0], py = (p[1] - c[1]) / r[1], pz = (p[2] - c[2]) / r[2];
  const k0 = Math.hypot(px, py, pz), k1 = Math.hypot(px / r[0], py / r[1], pz / r[2]);
  return k1 < 1e-12 ? -Math.min(...r) : (k0 * (k0 - 1)) / k1;
}

// Each finger as a chain of joints (in the hand frame), worked out once.
function chain(start, dir0, len, bend, splay = 0, bendAxis = [1, 0, 0]) {
  const pts = [start.slice()];
  let d = dir0.slice();
  // splay: turn about Z
  const s = deg(splay), cs = Math.cos(s), sn = Math.sin(s);
  d = [d[0] * cs + d[1] * sn, -d[0] * sn + d[1] * cs, d[2]];
  for (let i = 0; i < len.length; i++) {
    // bend toward the palm: rotate about the bend axis
    const a = deg(bend[i]), c = Math.cos(a), sa = Math.sin(a), [x, y, z] = bendAxis;
    const t = 1 - c;
    const R = [t * x * x + c, t * x * y - sa * z, t * x * z + sa * y, t * x * y + sa * z, t * y * y + c, t * y * z - sa * x, t * x * z - sa * y, t * y * z + sa * x, t * z * z + c];
    d = [R[0] * d[0] + R[1] * d[1] + R[2] * d[2], R[3] * d[0] + R[4] * d[1] + R[5] * d[2], R[6] * d[0] + R[7] * d[1] + R[8] * d[2]];
    const p = pts[pts.length - 1];
    pts.push([p[0] + d[0] * len[i], p[1] + d[1] * len[i], p[2] + d[2] * len[i]]);
  }
  return pts;
}
export const fingerChains = FINGERS.map(f => ({ f, pts: chain([f.base[0], f.base[1], 0.001], [0, 1, 0], f.len, f.bend, f.splay, [-1, 0, 0]) }));
// a ball round each finger, to skip fingers that are far from the point
for (const c of fingerChains) {
  const m = [0, 1, 2].map(k => c.pts.reduce((s, p) => s + p[k], 0) / c.pts.length);
  c.centre = m; c.reach = Math.max(...c.pts.map(p => Math.hypot(p[0] - m[0], p[1] - m[1], p[2] - m[2]))) + c.f.r[0] + 0.012;
}
export const thumbPts = chain(THUMB.base, THUMB.dir, THUMB.len, THUMB.bend, 0, unit([-0.5, 0.2, 0.84]));

// The hand's shape in its own frame.
export function handLocal(p) {
  let d = roundBox(p, [0.0, 0.046, -0.001], [0.035, 0.046, 0.011], 0.0102);              // palm
  d = smin(d, ellipsoid(p, [0.014, 0.038, -0.01], [0.02, 0.03, 0.011]), 0.012);           // the pad under the thumb
  d = smin(d, ellipsoid(p, [-0.02, 0.055, -0.009], [0.016, 0.035, 0.009]), 0.01);         // the pad under the little finger
  d = smin(d, roundBox(p, [0.0, 0.006, 0.0], [0.026, 0.012, 0.0145], 0.012), 0.012);     // the wrist, into the palm
  for (const { f, pts, centre, reach } of fingerChains) {
    if (Math.hypot(p[0] - centre[0], p[1] - centre[1], p[2] - centre[2]) > reach + Math.max(0, d)) continue;   // too far to change anything
    const r0 = f.r[0], r1 = f.r[1], n = pts.length - 1;
    let fd = Infinity;
    for (let i = 0; i < n; i++) {
      const ra = r0 + ((r1 - r0) * i) / n, rb = r0 + ((r1 - r0) * (i + 1)) / n;
      fd = smin(fd, capsule(p, pts[i], pts[i + 1], ra, rb), 0.002);
    }
    // knuckles on the back of the hand
    fd = smin(fd, ellipsoid(p, [pts[0][0], pts[0][1], 0.007], [r0 * 0.9, r0 * 0.8, r0 * 0.6]), 0.004);
    d = smin(d, fd, i0k(pts[0], p));
    // nail: a thin plate on the back of the last segment
    const a = pts[n - 1], b = pts[n];
    const mid = [a[0] + (b[0] - a[0]) * 0.62, a[1] + (b[1] - a[1]) * 0.62, a[2] + (b[2] - a[2]) * 0.62];
    d = smin(d, ellipsoid(p, [mid[0], mid[1], mid[2] + r1 * 0.72], [r1 * 0.78, f.len[2] * 0.42, 0.0016]), 0.0015);
  }
  let td = Infinity;
  for (let i = 0; i < thumbPts.length - 1; i++) {
    const n = thumbPts.length - 1, ra = THUMB.r[0] + ((THUMB.r[1] - THUMB.r[0]) * i) / n, rb = THUMB.r[0] + ((THUMB.r[1] - THUMB.r[0]) * (i + 1)) / n;
    td = smin(td, capsule(p, thumbPts[i], thumbPts[i + 1], ra, rb), 0.003);
  }
  d = smin(d, td, 0.012);
  return d;
}
// fingers blend into the palm near their base, and only there (so they don't web together)
function i0k(base, p) { return 0.004 + 0.006 * clamp01(1 - Math.abs(p[1] - base[1]) / 0.02); }

// Is this point (hand frame) on a nail? For shading.
export function nailLocal(p) {
  for (const { f, pts } of fingerChains) {
    const n = pts.length - 1, a = pts[n - 1], b = pts[n];
    const bx = b[0] - a[0], by = b[1] - a[1], bz = b[2] - a[2], px = p[0] - a[0], py = p[1] - a[1], pz = p[2] - a[2];
    const t = (px * bx + py * by + pz * bz) / (bx * bx + by * by + bz * bz);
    if (t < 0.3 || t > 1.02) continue;
    const q = [px - bx * t, py - by * t, pz - bz * t];
    if (q[2] > f.r[1] * 0.45 && Math.abs(q[0]) < f.r[1] * 0.8) return 1;
  }
  return 0;
}

// World <-> hand frame for the left hand (pass |x|; the right hand mirrors).
export function toHand(x, y, z) {
  const o = HAND_FRAME.origin, px = x - o[0], py = y - o[1], pz = z - o[2];
  return [px * eX[0] + py * eX[1] + pz * eX[2], px * eY[0] + py * eY[1] + pz * eY[2], px * eZ[0] + py * eZ[1] + pz * eZ[2]];
}
export function fromHand(p) {
  const o = HAND_FRAME.origin;
  return [0, 1, 2].map(c => o[c] + eX[c] * p[0] + eY[c] * p[1] + eZ[c] * p[2]);
}

export function handField(ax, y, z) {
  const o = HAND_FRAME.origin;
  if (Math.abs(ax - o[0]) > 0.17 || Math.abs(y - o[1]) > 0.22 || Math.abs(z - o[2]) > 0.17) return 0.05;   // far away
  return handLocal(toHand(ax, y, z));
}

// The hand's box in the world (left hand), for meshing it.
export function handBox() {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const X of [-0.055, 0.085]) for (const Y of [-0.03, 0.2]) for (const Z of [-0.072, 0.038]) {
    const w = fromHand([X, Y, Z]);
    for (let c = 0; c < 3; c++) { lo[c] = Math.min(lo[c], w[c]); hi[c] = Math.max(hi[c], w[c]); }
  }
  return { min: lo, max: hi };
}
