// Shoes: Heels (stiletto pumps), Sneakers and Ankle boots. Each pair is made like the other
// clothes, from the body: the upper is cut from the skin of the feet along its top line, lifted
// off and pulled taut (so it spans the gaps between the toes like a toe box), with a finished
// edge along the top. Under it goes a sole, and the heels and boots get a heel post. A heeled
// shoe also sets her stance: the foot tips down onto the ball, the toes stay flat on the floor,
// and the heel post reaches straight down to the floor (see heelStance in walk.js).
import { smoothstep } from './mathx.js';
import { cutFromSkin, topology, relax, vertexNormals, addBinding } from './cut.js';
import { heelStance } from './walk.js';

export const SHOE_STYLES = ['Heels', 'Sneakers', 'Ankle boots'];

// Per style: how far the upper sits off the skin, extra room at the toe, the heel's height
// (bottom of her heel above the ball of her foot), sole thickness under the foot and how high it
// comes up the side, how far the sole sticks out past the upper, the top edge (width, thickness)
// and the heel post's shape.
const STYLE = {
  Heels: { offset: 0.0019, box: { clear: 0.004, reach: 0.024, point: 1.8 }, heel: 0.082, sole: 0.003, soleUp: 0.003, rim: 0.0012, edge: [0.0045, 0.0014], post: 'stiletto' },
  Sneakers: { offset: 0.0038, box: { clear: 0.006, reach: 0.012, point: 3.2 }, heel: 0, sole: 0.02, soleUp: 0.016, rim: 0.0028, edge: [0.009, 0.0042], post: null, laces: true },
  'Ankle boots': { offset: 0.0032, box: { clear: 0.005, reach: 0.014, point: 2.4 }, heel: 0.045, sole: 0.006, soleUp: 0.005, rim: 0.0022, edge: [0.007, 0.0016], post: 'block' },
};

// The toe box: a smooth closed shape round the front of the foot (foot frame), `clear` wider
// and taller than the toes all along, running on `reach` past the big toe and closing to the
// front (a higher `point` is rounder, a lower one more pointed). Returns a function that is
// < 1 inside the box.
function toeBox(body, { clear, reach, point }) {
  const F = body.foot, z0 = 0.07, step = 0.002;
  const lastToe = Math.max(...F.toes.map(([, b, r]) => b[2] + r)), tip = lastToe + reach;
  const K = Math.ceil((tip - z0) / step) + 1, lo = new Float64Array(K), hi = new Float64Array(K), top = new Float64Array(K);
  for (let k = 0; k < K; k++) {
    const fz = Math.min(z0 + k * step, lastToe);
    let l = Infinity, h = -Infinity, t = 0;
    for (const [a, b, r] of F.toes) {                // each toe: where it is across and how high
      const u = Math.max(0, Math.min(1, (fz - a[2]) / (b[2] - a[2])));
      const cx = a[0] + (b[0] - a[0]) * u, cy = a[1] + (b[1] - a[1]) * u, dz = fz - (a[2] + (b[2] - a[2]) * u);
      if (Math.abs(dz) > r) continue;
      const rr = Math.sqrt(r * r - dz * dz);
      l = Math.min(l, cx - rr); h = Math.max(h, cx + rr); t = Math.max(t, cy + rr);
    }
    if (fz < 0.135) {                                // the forefoot behind the toes
      const m = F.mid, j = m.z.findIndex(z => z >= fz), q = j <= 0 ? 0 : j;
      l = Math.min(l, m.inner[q]); h = Math.max(h, m.outer[q]); t = Math.max(t, m.top[q]);
    }
    lo[k] = (Number.isFinite(l) ? l : -0.02) - clear; hi[k] = (Number.isFinite(h) ? h : 0.02) + clear; top[k] = t + clear;
  }
  // a toe box doesn't get wider or taller toward the front: keep each the most of what's ahead
  for (let k = K - 2; k >= 0; k--) { lo[k] = Math.min(lo[k], lo[k + 1]); hi[k] = Math.max(hi[k], hi[k + 1]); top[k] = Math.max(top[k], top[k + 1]); }
  for (let pass = 0; pass < 6; pass++) {
    for (const arr of [lo, hi, top]) { const c = Float64Array.from(arr); for (let k = 1; k < K - 1; k++) arr[k] = (c[k - 1] + 2 * c[k] + c[k + 1]) / 4; }
  }
  const zEnd = lastToe - 0.03;                        // where the box starts to close toward the tip
  return (fx, y, fz) => {
    if (fz < z0) return 2;
    const f = Math.min(K - 1, (fz - z0) / step), k = Math.min(K - 2, Math.floor(f)), w = f - k;
    let l = lo[k] + (lo[k + 1] - lo[k]) * w, h = hi[k] + (hi[k + 1] - hi[k]) * w, t = top[k] + (top[k + 1] - top[k]) * w;
    if (fz > zEnd) {                                  // close: narrow toward the big-toe side and come down
      const s = Math.min(1, (fz - zEnd) / (tip - zEnd)), c = Math.pow(Math.max(0, 1 - Math.pow(s, point)), 0.5);
      const mid = l + (h - l) * 0.38;
      l = mid + (l - mid) * c; h = mid + (h - mid) * c; t = 0.004 + (t - 0.004) * Math.sqrt(c);
    }
    const a = (h - l) / 2, cx = (h + l) / 2;
    if (a < 1e-4 || t < 0.0045) return 2;
    const dx = Math.abs(fx - cx) / a, dy = y > 0.004 ? (y - 0.004) / (t - 0.004) : 0;
    return Math.pow(Math.pow(dx, 2.6) + Math.pow(dy, 2.6), 1 / 2.6);
  };
}

const smax = (a, b, k) => { const h = Math.max(0, Math.min(1, 0.5 + (0.5 * (a - b)) / k)); return b + (a - b) * h + k * h * (1 - h); };

// Where each upper stops, as a field over the foot's own frame (fx out, y up, fz forward from
// the ankle): the fabric is kept where it is >= 0.
const TOPLINE = {
  // a low-cut pump: up the back of the heel, low along the sides, a rounded vamp over the toes
  Heels: (fx, y, fz) => {
    const collar = 0.05 + (0.029 - 0.05) * smoothstep(-0.045, 0.02, fz);
    const vamp = 0.074 - 9 * (fx - 0.003) * (fx - 0.003);
    return smax(collar - y, 2.5 * (fz - vamp), 0.006);
  },
  // a low-top: padded collar round the ankle, dipping under the ankle bones, closed over the instep
  Sneakers: (fx, y, fz) => 0.083 - 0.018 * smoothstep(-0.05, -0.005, fz) + 0.035 * smoothstep(0.0, 0.05, fz) - y,
  // just above the ankle, a touch higher at the back
  'Ankle boots': (fx, y, fz) => 0.146 + 0.01 * smoothstep(0.03, -0.045, fz) - y,
};

// Where a pair covers her (a resting point, either foot), with `margin` to spare below its top
// line: skin and tights there are hidden.
export function shoeCovers(sk, style, margin = 0.006) {
  const top = TOPLINE[style];
  return (x, y, z) => { if (y > 0.2) return false; const [fx, fz] = sk.toFoot(Math.abs(x), z); return top(fx, y, fz) > margin; };
}

export function buildShoes(body, sk, style) {
  const S = STYLE[style];
  if (!S) throw new Error(`no shoe style ${style}`);
  const foot = (x, z) => sk.toFoot(Math.abs(x), z);
  const keep = v => { const [fx, fz] = foot(v.p[0], v.p[2]); return TOPLINE[style](fx, v.p[1], fz); };
  // the skin recast onto a shoe-shaped foot: toes inside a smooth toe box, the arch filled
  const box = toeBox(body, S.box);
  const last = body.castShoe({ toes: (fx, y, fz) => (box(fx, y, fz) - 1) * 0.018, arch: false }, S.box.reach * 0.8);
  const { verts, tris } = cutFromSkin(body, [keep], -1, 0.2, last);
  const n = verts.length;

  // Lift off the skin (more toward the toe, for a toe box), then pull taut; underneath, the
  // upper stays inside the sole.
  const floor = S.soleUp - 0.005;
  let rest = new Float32Array(n * 3), restN = new Float32Array(n * 3);
  const restExtra = [];
  verts.forEach((v, i) => {
    const l = Math.hypot(...v.n) || 1;
    for (let c = 0; c < 3; c++) { restN[i * 3 + c] = v.n[c] / l; rest[i * 3 + c] = v.p[c] + (v.n[c] / l) * S.offset; }
    rest[i * 3 + 1] = Math.max(rest[i * 3 + 1], floor);
  });
  // small holes the cut leaves (at the tip of a toe) are closed; only the top line is an edge
  let { nb, onEdge, loops } = topology(tris, n);
  const perimeter = l => l.reduce((t, v, i) => { const w = l[(i + 1) % l.length]; return t + Math.hypot(rest[v * 3] - rest[w * 3], rest[v * 3 + 1] - rest[w * 3 + 1], rest[v * 3 + 2] - rest[w * 3 + 2]); }, 0);
  const holes = loops.filter(l => perimeter(l) < 0.06);
  if (holes.length) {
    for (const loop of holes) {
      const c = verts.length;
      const mean = [0, 1, 2].map(k => loop.reduce((t, v) => t + rest[v * 3 + k], 0) / loop.length);
      const meanN = [0, 1, 2].map(k => loop.reduce((t, v) => t + restN[v * 3 + k], 0) / loop.length);
      verts.push(null); restExtra.push([...mean, ...meanN]);
      for (let i = 0; i < loop.length; i++) tris.push(loop[(i + 1) % loop.length], loop[i], c);
    }
    ({ rest, restN } = grow(rest, restN, restExtra));
    ({ nb, onEdge, loops } = topology(tris, rest.length / 3));
  }
  const x = relax(Float32Array.from(rest), rest, restN, nb, onEdge, 60);
  smoothUpper(x, rest, restN, nb, onEdge, S.offset);
  for (let i = 1; i < x.length; i += 3) x[i] = Math.max(x[i], floor);
  const normals = vertexNormals(x, tris, rest.length / 3);
  const upper = { positions: x, normals, indices: new Uint32Array(tris), rest, restNormals: restN };

  // The finished top edge, and laces for the sneakers.
  const trim = { positions: [], indices: [] };
  for (const loop of loops) addBinding(trim, smoothLoop(loop, x), x, normals, nb, S.edge[0], S.edge[1]);
  if (S.laces) addLaces(trim, x, normals, foot);

  const stance = heelStance(sk, { heel: S.heel, sole: S.sole });
  const sole = buildSole(x, foot, sk, S);
  const heel = S.post ? buildHeel(stance, sk, S.post) : null;
  const pack = g => {
    const positions = Float32Array.from(g.positions), indices = Uint32Array.from(g.indices);
    return { positions, indices, normals: vertexNormals(positions, indices, positions.length / 3) };
  };
  return { style, offset: S.offset, stance, upper, sole: pack(sole), heel: heel && pack(heel), trim: pack(trim) };
}

// The sole: the footprint of the upper near the floor (the left foot's outline, slice by slice
// along its length), pushed out a little and given thickness from under the foot up the side.
function buildSole(x, foot, sk, S) {
  const K = 44, lo = new Float64Array(K).fill(Infinity), hi = new Float64Array(K).fill(-Infinity);
  const pts = [];
  for (let i = 0; i < x.length / 3; i++) {
    if (x[i * 3] <= 0 || Math.abs(x[i * 3 + 1] - (S.soleUp - 0.002)) > 0.0045) continue;
    pts.push(foot(x[i * 3], x[i * 3 + 2]));
  }
  let zMin = Infinity, zMax = -Infinity;
  for (const [, fz] of pts) { zMin = Math.min(zMin, fz); zMax = Math.max(zMax, fz); }
  for (const [fx, fz] of pts) {
    const k = Math.min(K - 1, Math.floor(((fz - zMin) / (zMax - zMin)) * K));
    lo[k] = Math.min(lo[k], fx); hi[k] = Math.max(hi[k], fx);
  }
  for (let k = 0; k < K; k++) {                    // fill empty slices from their neighbours
    if (Number.isFinite(lo[k])) continue;
    let a = k - 1, b = k + 1;
    while (a >= 0 && !Number.isFinite(lo[a])) a--;
    while (b < K && !Number.isFinite(lo[b])) b++;
    const A = a >= 0 ? a : b, B = b < K ? b : a;
    lo[k] = (lo[A] + lo[B]) / 2; hi[k] = (hi[A] + hi[B]) / 2;
  }
  // outline: up the outer side, round the toe, back down the inner side, round the heel
  const ring = [];
  const zAt = k => zMin + ((k + 0.5) / K) * (zMax - zMin);
  for (let k = 0; k < K; k++) ring.push([hi[k], zAt(k)]);
  ring.push([(hi[K - 1] * 2 + lo[K - 1]) / 3, zMax], [(hi[K - 1] + lo[K - 1] * 2) / 3, zMax]);
  for (let k = K - 1; k >= 0; k--) ring.push([lo[k], zAt(k)]);
  ring.push([(lo[0] * 2 + hi[0]) / 3, zMin], [(lo[0] + hi[0] * 2) / 3, zMin]);
  for (let pass = 0; pass < 14; pass++) {          // smooth it
    const c = ring.map(p => p.slice());
    for (let i = 0; i < ring.length; i++) {
      const a = c[(i + ring.length - 1) % ring.length], b = c[(i + 1) % ring.length];
      ring[i] = [(a[0] + 2 * c[i][0] + b[0]) / 4, (a[1] + 2 * c[i][1] + b[1]) / 4];
    }
  }
  const m = ring.length, out = ring.map((p, i) => {   // outward normals, for the overhang
    const a = ring[(i + m - 1) % m], b = ring[(i + 1) % m], tx = b[0] - a[0], tz = b[1] - a[1], l = Math.hypot(tx, tz) || 1;
    return [tz / l, -tx / l];
  });
  // cross-section from the bottom edge up the side: [outward, height]
  const r = Math.min(0.003, S.sole * 0.4);
  const prof = [[S.rim - r, -S.sole], [S.rim - r * 0.3, -S.sole + r * 0.3], [S.rim, -S.sole + r], [S.rim + 0.0005, (S.soleUp - S.sole) / 2],
    [S.rim, S.soleUp - 0.0015], [S.rim - 0.0008, S.soleUp - 0.0003], [-0.0015, S.soleUp]];
  const g = { positions: [], indices: [] };
  for (let i = 0; i < m; i++) {
    for (const [o, y] of prof) g.positions.push(...sk.fromFoot(ring[i][0] + out[i][0] * o, y, ring[i][1] + out[i][1] * o));
  }
  const P = prof.length;
  for (let i = 0; i < m; i++) {
    for (let j = 0; j + 1 < P; j++) {
      const a = i * P + j, b = ((i + 1) % m) * P + j;
      g.indices.push(a, a + 1, b, b, a + 1, b + 1);
    }
  }
  // bottom (fan from the middle) and a top inside the shoe
  const cx = ring.reduce((s, p) => s + p[0], 0) / m, cz = ring.reduce((s, p) => s + p[1], 0) / m;
  const bottomC = g.positions.length / 3; g.positions.push(...sk.fromFoot(cx, -S.sole, cz));
  const topC = bottomC + 1; g.positions.push(...sk.fromFoot(cx, S.soleUp - 0.001, cz));
  for (let i = 0; i < m; i++) {
    const j = (i + 1) % m;
    g.indices.push(bottomC, j * P, i * P);
    g.indices.push(topC, i * P + P - 1, j * P + P - 1);
  }
  orientOutward(g);
  return mirrorPair(g);
}

// The heel post, made standing straight up at her stance and carried back into the foot's
// resting frame so it rides with the foot. A stiletto flares at the top into the heel seat and
// narrows to a small tip; a block heel barely tapers.
function buildHeel(stance, sk, kind) {
  const top = stance.atStance(stance.heelTop), tip = stance.atStance(stance.heelTip);
  top[1] += 0.003;                                  // tucked up into the sole
  const a = stance.atStance(sk.fromFoot(0, stance.heelTop[1], 0.05)), b = stance.atStance(sk.fromFoot(0, stance.heelTop[1], -0.02));
  let fx = a[0] - b[0], fz = a[2] - b[2];
  const fl = Math.hypot(fx, fz); fx /= fl; fz /= fl;
  const sx = fz, sz = -fx;                          // across the foot
  const R = 14, T = 16, g = { positions: [], indices: [] };
  for (let t = 0; t <= T; t++) {
    const u = t / T;
    let rx, rz, back;
    if (kind === 'stiletto') {
      const k = Math.pow(1 - u, 2.4);
      rx = 0.0043 + (0.0155 - 0.0043) * k; rz = 0.005 + (0.024 - 0.005) * k; back = 0.006 * k;
    } else {
      rx = 0.021 - 0.002 * u; rz = 0.026 - 0.004 * u; back = 0.002 * u;
    }
    const c = [top[0] + (tip[0] - top[0]) * u - fx * back, top[1] + (tip[1] - top[1]) * u, top[2] + (tip[2] - top[2]) * u - fz * back];
    for (let k = 0; k < R; k++) {
      const ang = (k / R) * 2 * Math.PI, ca = Math.cos(ang), sa = Math.sin(ang);
      // flatter at the front of a stiletto's seat, where it meets the arch
      const f = kind === 'stiletto' && ca > 0 ? 1 - 0.35 * ca * (1 - u) : 1;
      const p = [c[0] + sx * rx * sa + fx * rz * ca * f, c[1], c[2] + sz * rx * sa + fz * rz * ca * f];
      g.positions.push(...stance.toRest(p));
    }
  }
  for (let t = 0; t < T; t++) {
    for (let k = 0; k < R; k++) {
      const a0 = t * R + k, a1 = t * R + ((k + 1) % R), b0 = a0 + R, b1 = a1 + R;
      g.indices.push(a0, a1, b0, a1, b1, b0);
    }
  }
  const capTop = g.positions.length / 3; g.positions.push(...stance.toRest(top));
  const capTip = capTop + 1; g.positions.push(...stance.toRest(tip));
  for (let k = 0; k < R; k++) {
    const k1 = (k + 1) % R;
    g.indices.push(capTop, k1, k);
    g.indices.push(capTip, T * R + k, T * R + k1);
  }
  // face winding outward
  orientOutward(g);
  return mirrorPair(g);
}

// Laces across the instep of each sneaker: thin round cords lying on the upper.
function addLaces(trim, x, normals, foot) {
  const top = [];
  for (let i = 0; i < x.length / 3; i++) if (x[i * 3] > 0 && x[i * 3 + 1] > 0.03) top.push(i);
  const onUpper = (fx0, fz0) => {
    let best = -1, bd = Infinity;
    for (const i of top) {
      const [fx, fz] = foot(x[i * 3], x[i * 3 + 2]), d = (fx - fx0) ** 2 + (fz - fz0) ** 2;
      if (d < bd) { bd = d; best = i; }
    }
    return [0, 1, 2].map(c => x[best * 3 + c] + normals[best * 3 + c] * 0.0028);
  };
  const g = { positions: [], indices: [] };
  for (const fz of [0.035, 0.052, 0.069, 0.086]) {
    const pts = [];
    for (let s = 0; s <= 8; s++) pts.push(onUpper(-0.016 + (0.032 * s) / 8, fz));
    tube(g, pts, 0.0021);
  }
  const both = mirrorPair(g), base = trim.positions.length / 3;
  trim.positions.push(...both.positions);
  for (const i of both.indices) trim.indices.push(i + base);
}

function tube(g, pts, r) {
  const R = 6, base = g.positions.length / 3;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
    const t = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], tl = Math.hypot(...t) || 1;
    t[0] /= tl; t[1] /= tl; t[2] /= tl;
    let u = [t[1] * 0 - t[2] * 1, t[2] * 0 - t[0] * 0, t[0] * 1 - t[1] * 0];   // t x up
    const ul = Math.hypot(...u) || 1; u = u.map(c => c / ul);
    const w = [t[1] * u[2] - t[2] * u[1], t[2] * u[0] - t[0] * u[2], t[0] * u[1] - t[1] * u[0]];
    for (let k = 0; k < R; k++) {
      const ang = (k / R) * 2 * Math.PI, ca = Math.cos(ang) * r, sa = Math.sin(ang) * r;
      g.positions.push(pts[i][0] + u[0] * ca + w[0] * sa, pts[i][1] + u[1] * ca + w[1] * sa, pts[i][2] + u[2] * ca + w[2] * sa);
    }
  }
  for (let i = 0; i + 1 < pts.length; i++) {
    for (let k = 0; k < R; k++) {
      const a0 = base + i * R + k, a1 = base + i * R + ((k + 1) % R), b0 = a0 + R, b1 = a1 + R;
      g.indices.push(a0, b0, a1, a1, b0, b1);
    }
  }
}

// Make every triangle face away from the shape's middle (for closed, roughly convex pieces).
function orientOutward(g) {
  const p = g.positions, n = p.length / 3;
  let cx = 0, cy = 0, cz = 0;
  for (let i = 0; i < n; i++) { cx += p[i * 3]; cy += p[i * 3 + 1]; cz += p[i * 3 + 2]; }
  cx /= n; cy /= n; cz /= n;
  let score = 0;
  for (let t = 0; t < g.indices.length; t += 3) {
    const [a, b, c] = [g.indices[t] * 3, g.indices[t + 1] * 3, g.indices[t + 2] * 3];
    const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2];
    const vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    score += nx * (p[a] - cx) + ny * (p[a + 1] - cy) + nz * (p[a + 2] - cz);
  }
  if (score < 0) for (let t = 0; t < g.indices.length; t += 3) { const s = g.indices[t + 1]; g.indices[t + 1] = g.indices[t + 2]; g.indices[t + 2] = s; }
}

// The left shoe's piece plus its mirror image for the right foot.
function mirrorPair(g) {
  const n = g.positions.length / 3, positions = g.positions.slice(), indices = g.indices.slice();
  for (let i = 0; i < n; i++) positions.push(-g.positions[i * 3], g.positions[i * 3 + 1], g.positions[i * 3 + 2]);
  for (let t = 0; t < g.indices.length; t += 3) indices.push(g.indices[t] + n, g.indices[t + 2] + n, g.indices[t + 1] + n);
  return { positions, indices };
}

// Add the vertices that close the holes (position and normal) to the rest arrays.
function grow(rest, restN, extra) {
  const n = rest.length / 3, r = new Float32Array((n + extra.length) * 3), rn = new Float32Array((n + extra.length) * 3);
  r.set(rest); rn.set(restN);
  extra.forEach((e, k) => {
    const l = Math.hypot(e[3], e[4], e[5]) || 1;
    for (let c = 0; c < 3; c++) { r[(n + k) * 3 + c] = e[c]; rn[(n + k) * 3 + c] = e[3 + c] / l; }
  });
  return { rest: r, restN: rn };
}

// An edge loop with its zig-zags taken out: the cut follows mesh triangles, so the vertices
// along it wander; those that stick out from the line of their neighbours are dropped.
function smoothLoop(loop, x) {
  let out = loop.slice();
  for (let pass = 0; pass < 2; pass++) {
    const keep = [];
    for (let i = 0; i < out.length; i++) {
      const a = out[(i + out.length - 1) % out.length], v = out[i], b = out[(i + 1) % out.length];
      const ab = [0, 1, 2].map(c => x[b * 3 + c] - x[a * 3 + c]), av = [0, 1, 2].map(c => x[v * 3 + c] - x[a * 3 + c]);
      const L = Math.hypot(...ab) || 1, t = (av[0] * ab[0] + av[1] * ab[1] + av[2] * ab[2]) / (L * L);
      const off = Math.hypot(...av.map((d, c) => d - ab[c] * t));
      if (off < 0.35 * L || i % 2 === 1 || out.length < 24) keep.push(v);
    }
    out = keep;
  }
  return out;
}

// A stiff upper doesn't show every little bump of the foot: a few rounds of smoothing, never
// letting the leather sink more than half its offset toward the skin.
function smoothUpper(x, rest, restN, nb, onEdge, offset) {
  const n = x.length / 3, tmp = new Float32Array(x.length);
  for (let it = 0; it < 12; it++) {
    for (let i = 0; i < n; i++) {
      const p = i * 3;
      if (onEdge[i] || nb[i].length === 0) { tmp[p] = x[p]; tmp[p + 1] = x[p + 1]; tmp[p + 2] = x[p + 2]; continue; }
      let ax = 0, ay = 0, az = 0;
      for (const j of nb[i]) { ax += x[j * 3]; ay += x[j * 3 + 1]; az += x[j * 3 + 2]; }
      const k = 1 / nb[i].length;
      for (let c = 0; c < 3; c++) tmp[p + c] = x[p + c] * 0.5 + [ax, ay, az][c] * k * 0.5;
      const h = (tmp[p] - rest[p]) * restN[p] + (tmp[p + 1] - rest[p + 1]) * restN[p + 1] + (tmp[p + 2] - rest[p + 2]) * restN[p + 2];
      if (h < -offset * 0.5) for (let c = 0; c < 3; c++) tmp[p + c] += restN[p + c] * (-offset * 0.5 - h);
    }
    x.set(tmp);
  }
}
