// The waist-down body, built from measurements as two lofted tubes of rings.
// Below the crotch each ring is a leg's cross-section; above it, each tube is its half of
// one smooth pelvis curve, closed along the midline (x = 0) by a hidden inner wall.
import { clamp, lerp, smoothstep, gauss, angDiff, monotone } from './mathx.js';

const PI = Math.PI;
const OUTER_SHARE = 250 / 360;              // share of ring vertices on the front-outer-back arc
const BETA = ((250 - 180) / 2) * PI / 180;  // how far that arc wraps past front and back
const CROTCH = 0.79, CUT = 1.10, ANKLE = 0.085, SOLE = 0.0, BLEND = 0.10;

// Leg cross-sections (metres, legLength 1): y, centre x, centre z, outer, inner, front, back.
const LEG = [
  [0.085, 0.095, -0.005, 0.033, 0.034, 0.036, 0.034],
  [0.10, 0.094, -0.006, 0.032, 0.032, 0.034, 0.032],
  [0.14, 0.090, -0.006, 0.030, 0.030, 0.032, 0.030],
  [0.20, 0.086, -0.004, 0.035, 0.036, 0.035, 0.038],
  [0.28, 0.081, -0.002, 0.043, 0.046, 0.040, 0.050],
  [0.36, 0.077, 0.000, 0.050, 0.056, 0.044, 0.064],
  [0.43, 0.074, 0.006, 0.047, 0.049, 0.046, 0.054],
  [0.48, 0.073, 0.010, 0.050, 0.052, 0.054, 0.050],
  [0.52, 0.075, 0.010, 0.054, 0.056, 0.058, 0.054],
  [0.58, 0.078, 0.010, 0.063, 0.064, 0.066, 0.064],
  [0.66, 0.082, 0.008, 0.072, 0.072, 0.074, 0.075],
  [0.74, 0.086, 0.004, 0.080, 0.080, 0.082, 0.084],
  [0.80, 0.090, 0.000, 0.090, 0.090, 0.084, 0.092],
];
// Pelvis cross-sections: y, half width, front depth, back depth, buttock fullness, cleft depth.
const PELVIS = [
  [0.68, 0.162, 0.084, 0.078, 0.000, 0.000],
  [0.72, 0.166, 0.084, 0.080, 0.000, 0.000],
  [0.76, 0.170, 0.083, 0.084, 0.004, 0.004],
  [0.79, 0.174, 0.082, 0.090, 0.012, 0.010],
  [0.82, 0.178, 0.082, 0.098, 0.028, 0.017],
  [0.85, 0.180, 0.083, 0.104, 0.034, 0.019],
  [0.87, 0.180, 0.084, 0.106, 0.031, 0.018],
  [0.91, 0.172, 0.086, 0.101, 0.018, 0.012],
  [0.95, 0.160, 0.088, 0.091, 0.006, 0.006],
  [0.99, 0.147, 0.091, 0.083, 0.000, 0.004],
  [1.03, 0.137, 0.093, 0.077, 0.000, 0.003],
  [1.07, 0.132, 0.091, 0.077, 0.000, 0.003],
  [1.10, 0.131, 0.089, 0.076, 0.000, 0.003],
];
// The foot, in its own frame: metres from the ankle centre, x toward the outer side (left foot),
// y up from the floor, z forward. Standing, it turns out from the leg by TOE_OUT.
const TOE_OUT = 0.07;
const MIDFOOT = {                       // z, outer edge x, inner edge x, top y
  z: [-0.03, 0.0, 0.03, 0.06, 0.09, 0.115, 0.135],
  outer: [0.026, 0.028, 0.031, 0.035, 0.040, 0.042, 0.042],
  inner: [-0.025, -0.0255, -0.027, -0.028, -0.035, -0.041, -0.040],
  top: [0.074, 0.072, 0.064, 0.054, 0.044, 0.036, 0.029],
};
const BALL_LINE = [0.135, 0.105];       // where the forefoot ends at its inner and outer edge
const HEEL = { c: [0, 0.035, -0.022], r: [0.027, 0.035, 0.031] };
const TOES = [                          // base, tip (axis end), radius: big toe to little toe
  [[-0.024, 0.017, 0.118], [-0.025, 0.0125, 0.166], 0.0135],
  [[-0.005, 0.0145, 0.116], [-0.0035, 0.0105, 0.160], 0.0095],
  [[0.0105, 0.0135, 0.110], [0.012, 0.0095, 0.150], 0.009],
  [[0.0245, 0.0125, 0.103], [0.0265, 0.009, 0.139], 0.0085],
  [[0.0365, 0.0115, 0.095], [0.0385, 0.0085, 0.125], 0.0078],
];
const ANKLE_BONES = [                   // inner bone sits higher and further forward than the outer
  { c: [-0.031, 0.098, 0.004], r: [0.0115, 0.015, 0.012] },
  { c: [0.028, 0.080, -0.010], r: [0.011, 0.014, 0.011] },
];
const ARCH = { c: [-0.034, -0.002, 0.055], r: [0.020, 0.016, 0.045] };   // hollow under the inner arch
const ACHILLES = { a: [0, 0.055, -0.037], b: [0, 0.14, -0.031], r: 0.0065 };
const TOE_TIP = TOES[0][1].map((v, i) => v + (i === 2 ? TOES[0][2] : 0));  // front of the big toe
const SDF_TOP = 0.17;                   // rings below this height are fitted to the foot and ankle model
const FOOT_BEND = 0.05;

const smin = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; };
const smax = (a, b, k) => -smin(-a, -b, k);
function ellipsoid(x, y, z, { c, r }) {
  const px = (x - c[0]) / r[0], py = (y - c[1]) / r[1], pz = (z - c[2]) / r[2];
  const k0 = Math.hypot(px, py, pz), k1 = Math.hypot(px / r[0], py / r[1], pz / r[2]);
  return k1 > 1e-12 ? (k0 * (k0 - 1)) / k1 : -Math.min(...r);
}
function capsule(x, y, z, a, b, r) {
  const bx = b[0] - a[0], by = b[1] - a[1], bz = b[2] - a[2], px = x - a[0], py = y - a[1], pz = z - a[2];
  const h = clamp((px * bx + py * by + pz * bz) / (bx * bx + by * by + bz * bz), 0, 1);
  return Math.hypot(px - bx * h, py - by * h, pz - bz * h) - r;
}
// Radial distance outside a superellipse |x/a|^n + |y/b|^n = 1 (exact on the curve itself).
function superDist(dx, dy, a, b, n) {
  const rho = Math.hypot(dx, dy);
  if (rho < 1e-12) return -Math.min(a, b);
  const f = Math.pow(Math.abs(dx / a), n) + Math.pow(Math.abs(dy / b), n);
  return rho * (1 - Math.pow(f, -1 / n));
}

const columns = (table, n) => Array.from({ length: n }, (_, c) => table.map(row => row[c]));

function tables() {
  const leg = columns(LEG, 7), pel = columns(PELVIS, 6);
  const mid = { outer: monotone(MIDFOOT.z, MIDFOOT.outer), inner: monotone(MIDFOOT.z, MIDFOOT.inner), top: monotone(MIDFOOT.z, MIDFOOT.top) };
  return {
    leg: leg.slice(1).map(col => monotone(leg[0], col)),
    pel: pel.slice(1).map(col => monotone(pel[0], col)),
    mid,
  };
}

// Leg-local angle of ring vertex k: front-inner, round the outside to back-inner, then the inner side.
function legAngle(k, N, No) {
  if (k <= No) return PI / 2 + BETA - (k / No) * (PI + 2 * BETA);
  return -PI / 2 - BETA - ((k - No) / (N - No)) * (PI - 2 * BETA);
}

function bumps(ty, phi) {
  const at = (y, sy, a, sa) => gauss((ty - y) / sy) * gauss(angDiff(phi, a) / sa);
  return 0.010 * at(0.49, 0.022, PI / 2 + 0.15, 0.5)       // kneecap
    + 0.004 * at(0.505, 0.03, PI - 0.5, 0.5)                // inner knee
    + 0.007 * at(0.37, 0.05, -PI / 2 - 0.5, 0.6)            // inner calf
    + 0.004 * at(0.40, 0.05, -PI / 2 + 0.6, 0.5)            // outer calf
    + 0.002 * at(0.30, 0.12, PI / 2 + 0.25, 0.25)           // shin
    + 0.003 * at(0.62, 0.08, 0.4, 0.5);                     // outer thigh
}

const spow = (v, p) => Math.sign(v) * Math.pow(Math.abs(v), p);

export function buildBody(shape = {}, { segments = 64, ringStep = 0.01 } = {}) {
  const N = segments, No = Math.round(N * OUTER_SHARE);
  const hips = shape.hips ?? 1, thighs = shape.thighs ?? 1, calves = shape.calves ?? 1, L = shape.legLength ?? 1;
  const T = tables();

  // Heights: the leg stretches between the ankle and the crotch; the pelvis rides on top unchanged.
  const crotchY = CROTCH * L;
  const legScale = (crotchY - ANKLE) / (CROTCH - ANKLE);
  const lift = crotchY - CROTCH;
  const toWorld = ty => (ty <= CROTCH ? ANKLE + (ty - ANKLE) * legScale : ty + lift);
  const toTable = y => (y <= crotchY ? ANKLE + (y - ANKLE) / legScale : y - lift);
  const cutY = L === 1 ? CUT : CUT + lift;

  function legSection(ty) {
    let [cx, cz, rO, rI, rF, rB] = T.leg.map(f => f(ty));
    const th = lerp(1, thighs, smoothstep(0.5, 0.6, ty));
    const ca = lerp(1, calves, smoothstep(0.18, 0.26, ty) * (1 - smoothstep(0.42, 0.47, ty)));
    const k = th * ca;
    rO *= k; rI *= k; rF *= k; rB *= k;
    if (ty < CROTCH - 0.06) cx = Math.max(cx, rI + 0.002);  // keep a gap between the legs
    return [cx, cz, rO, rI, rF, rB];
  }

  function legPoint(ty, k, out) {
    const [cx, cz, rO, rI, rF, rB] = legSection(ty);
    const phi = legAngle(k, N, No), c = Math.cos(phi), s = Math.sin(phi);
    const d = bumps(ty, phi);
    out[0] = cx + spow(c, 2 / 2.15) * (c >= 0 ? rO : rI) + c * d;
    out[1] = cz + spow(s, 2 / 2.15) * (s >= 0 ? rF : rB) + s * d;
  }

  function pelvisPoint(ty, k, out) {
    const [a0, f, b, g0, cl] = T.pel.map(fn => fn(ty));
    const a = a0 * hips, g = g0 * hips, bb = b * (1 + (hips - 1) * 0.5);
    const front = th => f - 0.004 * gauss((ty - 1.02) / 0.007) * gauss((th - PI / 2) / 0.06);
    const back = th => bb + g * gauss((th + 1.22) / 0.42) - cl * gauss((th + PI / 2) / 0.12);   // fullness centred on each cheek
    if (k <= No) {
      const th = PI / 2 - PI * (k / No), ct = Math.cos(th), st = Math.sin(th);
      out[0] = k === 0 || k === No ? 0 : Math.pow(Math.abs(ct), 2 / 2.4) * a;
      out[1] = st >= 0 ? Math.pow(st, 2 / 2.4) * front(th) : -Math.pow(-st, 2 / 2.4) * back(th);
    } else {
      const v = (k - No) / (N - No);
      out[0] = 0;
      out[1] = lerp(-back(-PI / 2), front(PI / 2), v);
    }
  }

  // One horizontal ring for the left leg (x > 0), as x, z pairs.
  const tmpA = [0, 0], tmpB = [0, 0];
  function horizontalRing(y) {
    const ty = toTable(y), w = smoothstep(crotchY - BLEND, crotchY, y);
    const ring = new Float64Array(N * 2);
    for (let k = 0; k < N; k++) {
      if (w < 1) legPoint(ty, k, tmpA);
      if (w > 0) pelvisPoint(ty, k, tmpB);
      const x = w <= 0 ? tmpA[0] : w >= 1 ? tmpB[0] : lerp(tmpA[0], tmpB[0], w);
      let z = w <= 0 ? tmpA[1] : w >= 1 ? tmpB[1] : lerp(tmpA[1], tmpB[1], w);
      // The crease under each cheek, curving up toward the hip, with the fuller underside above it.
      const dy = y - (crotchY - 0.016 + 0.035 * smoothstep(0.02, 0.13, x));
      const where = smoothstep(-0.02, -0.06, z) * smoothstep(0.012, 0.035, x) * (1 - smoothstep(0.10, 0.145, x));
      if (where > 0) z += where * (0.011 * gauss(dy / 0.015) - 0.008 * smoothstep(0, 0.025, dy) * (1 - smoothstep(0.035, 0.08, dy)));
      ring[k * 2] = x;
      ring[k * 2 + 1] = z;
    }
    return { ring, pelvis: w >= 1 };
  }

  // Ring heights from the cut down to the ankle.
  const H = Math.max(2, Math.round((cutY - ANKLE) / ringStep) + 1);
  const ys = Array.from({ length: H }, (_, i) => (i === 0 ? cutY : cutY - ((cutY - ANKLE) * i) / (H - 1)));

  const ankle = legSection(ANKLE);  // [cx, cz, ...]
  const ax = ankle[0], az = ankle[1];

  // The foot and ankle as a signed-distance field (negative inside), for the left leg in world
  // coordinates: heel, midfoot with a raised inner arch, five toes, ankle bones and Achilles
  // tendon, smoothly joined to the leg's own cross-sections above the ankle.
  const cosT = Math.cos(TOE_OUT), sinT = Math.sin(TOE_OUT), zLast = MIDFOOT.z[MIDFOOT.z.length - 1];
  // `shape` (for shoes) can replace the toes with another shape (`toes(fx, y, fz)`, a distance)
  // and leave the arch filled (`arch: false`).
  function footField(x, y, z, shape = null) {
    const qx = x - ax, qz = z - az;
    const fx = qx * cosT - qz * sinT, fz = qx * sinT + qz * cosT;     // the foot's own frame
    const zc = clamp(fz, MIDFOOT.z[0], zLast);
    const xo = T.mid.outer(zc), xi = T.mid.inner(zc), top = T.mid.top(zc);
    // Domed across the top, highest over the big-toe side and lower toward the outer edge.
    const halfW = (xo - xi) / 2, dx = fx - (xo + xi) / 2, dy = y - 0.004;
    const up = (top - 0.004) * (1 - 0.24 * smoothstep(xi + 0.3 * halfW, xo, fx));
    let d = superDist(dx, dy, halfW, dy >= 0 ? up : 0.012, 2.15);
    const ballEnd = lerp(BALL_LINE[0], BALL_LINE[1], clamp((fx - xi) / (xo - xi), 0, 1));   // slopes back to the little toe
    d = smax(smax(d, MIDFOOT.z[0] - fz, 0.02), fz - ballEnd, 0.015);
    d = smin(d, ellipsoid(fx, y, fz, HEEL), 0.012);
    let toes = Infinity;
    if (shape && shape.toes) toes = shape.toes(fx, y, fz);
    else for (const [a, b, r] of TOES) toes = smin(toes, capsule(fx, y, fz, a, b, r), 0.009);
    d = smin(d, toes, shape && shape.toes ? 0.012 : 0.008);
    if (!shape || shape.arch !== false) d = smax(d, -ellipsoid(fx, y, fz, ARCH), 0.008);
    if (y > 0.035) {                                                   // the leg above
      const [cx, cz, rO, rI, rF, rB] = legSection(toTable(Math.max(y, ANKLE)));
      const dx = x - cx, dz = z - cz;
      const col = smax(superDist(dx, dz, dx >= 0 ? rO : rI, dz >= 0 ? rF : rB, 2.15), 0.05 - y, 0.02);
      d = smin(d, col, 0.03);
    }
    for (const bone of ANKLE_BONES) d = smin(d, ellipsoid(qx, y, qz, bone), 0.009);
    d = smin(d, capsule(qx, y, qz, ACHILLES.a, ACHILLES.b, ACHILLES.r), 0.014);
    for (const side of [-1, 1]) d = smax(d, -capsule(qx, y, qz, [0.019 * side, 0.07, -0.043], [0.017 * side, 0.12, -0.040], 0.004), 0.012);
    return smax(d, -y, 0.007);                                         // the floor
  }
  // Furthest point along a ray from inside the foot that is still inside it.
  function castOut(ox, oy, oz, dx, dy, dz, rmax = 0.085, shape = null) {
    const f = r => footField(ox + dx * r, oy + dy * r, oz + dz * r, shape);
    let r = rmax;
    while (r > 0 && f(r) > 0) r -= 0.002;
    if (r <= 0) return 0;
    let lo = r, hi = Math.min(rmax, r + 0.002);
    for (let it = 0; it < 14; it++) { const m = (lo + hi) / 2; if (f(m) > 0) hi = m; else lo = m; }
    return lo;
  }

  // Foot path, relative to the ankle centre: a quarter bend down round the heel, then a smooth
  // run along the middle of the foot that drifts toward the big toe as the smaller toes end.
  const arcLen = (FOOT_BEND * PI) / 2;
  const run = [                                          // x, y above the ankle centre, z
    [0, -FOOT_BEND, FOOT_BEND], [0, 0.022 - ANKLE, 0.10], [-0.003, 0.016 - ANKLE, 0.13],
    [-0.009, 0.013 - ANKLE, 0.155], [-0.016, 0.0128 - ANKLE, 0.168], [TOE_TIP[0], TOE_TIP[1] - ANKLE, TOE_TIP[2]],
  ];
  const runPts = [];                                     // Catmull-Rom through `run`, finely sampled
  for (let i = 0; i < run.length - 1; i++) {
    const p0 = run[Math.max(0, i - 1)], p1 = run[i], p2 = run[i + 1], p3 = run[Math.min(run.length - 1, i + 2)];
    for (let k = 0; k < 40; k++) {
      const u = k / 40, u2 = u * u, u3 = u2 * u;
      runPts.push([0, 1, 2].map(c => 0.5 * (2 * p1[c] + (-p0[c] + p2[c]) * u + (2 * p0[c] - 5 * p1[c] + 4 * p2[c] - p3[c]) * u2 + (-p0[c] + 3 * p1[c] - 3 * p2[c] + p3[c]) * u3)));
    }
  }
  runPts.push(run[run.length - 1]);
  const runLen = [0];
  for (let i = 1; i < runPts.length; i++) runLen.push(runLen[i - 1] + Math.hypot(...runPts[i].map((v, c) => v - runPts[i - 1][c])));
  const footLen = arcLen + runLen[runLen.length - 1];
  function footFrame(d) {
    if (d > footLen) {                                   // past the toe tip (a shoe's toe): straight on
      const e = footFrame(footLen), back = footFrame(footLen - 0.004);
      const t = e.p.map((v, c) => (c === 1 ? 0 : v - back.p[c])), tl = Math.hypot(...t);   // level
      return { p: e.p.map((v, c) => v + (t[c] / tl) * (d - footLen)), t: t.map(v => v / tl) };
    }
    if (d <= arcLen) {
      const al = d / FOOT_BEND;
      return { p: [0, -FOOT_BEND * Math.sin(al), FOOT_BEND - FOOT_BEND * Math.cos(al)], t: [0, -Math.cos(al), Math.sin(al)] };
    }
    const s = Math.min(d - arcLen, runLen[runLen.length - 1]);
    let i = 1;
    while (i < runLen.length - 1 && runLen[i] < s) i++;
    const u = (s - runLen[i - 1]) / (runLen[i] - runLen[i - 1] || 1);
    const p = runPts[i - 1].map((v, c) => v + (runPts[i][c] - v) * u);
    const t = runPts[i].map((v, c) => v - runPts[i - 1][c]), tl = Math.hypot(...t);
    return { p, t: t.map(v => v / tl) };
  }
  // Rings along the foot: every 6 mm round the heel, the usual spacing along the arch, then every
  // 5 mm over the toes.
  const ds = [], fineFrom = footLen - 0.065;
  for (let d = 0.006; d < arcLen - 1e-9; d += 0.006) ds.push(d);
  for (let d = arcLen; d < fineFrom - 1e-9; d += ringStep) ds.push(d);
  const tipR = TOES[0][2];                              // round the big toe's tip like a dome
  for (let d = ds[ds.length - 1] + 0.005; d < footLen - tipR - 1e-9; d += 0.005) ds.push(d);
  for (const a of [90, 67.5, 45, 22.5]) ds.push(footLen - tipR * (1 - Math.cos((a * PI) / 180)));
  ds.push(footLen);
  const Mf = ds.length;

  const R = H + Mf;            // rings per leg
  const ringCount = 2 * R;
  const pelvisRing = new Uint8Array(R);

  // The ring positions, cast onto the foot field (or a shoe's version of it, `shape`, whose toe
  // can run `reach` past hers). Left leg rings; below SDF_TOP each point is cast out from the
  // ring's centre onto the
  // foot-and-ankle field, through where the table would put it.
  function castRings(shape = null, reach = 0) {
  const pos = new Float32Array(ringCount * N * 3);
  for (let r = 0; r < H; r++) {
    const y = ys[r], { ring, pelvis } = horizontalRing(y);
    if (!shape) pelvisRing[r] = pelvis ? 1 : 0;
    const fit = !pelvis && y < SDF_TOP, [cx, cz] = fit ? legSection(toTable(y)) : [0, 0];
    for (let k = 0; k < N; k++) {
      const i = (r * N + k) * 3;
      let px = ring[k * 2], pz = ring[k * 2 + 1];
      if (fit) {                                         // eases into the table rings just below SDF_TOP
        const dx = px - cx, dz = pz - cz, l = Math.hypot(dx, dz) || 1;
        const rr = lerp(castOut(cx, y, cz, dx / l, 0, dz / l, 0.085, shape), l, smoothstep(SDF_TOP - 0.035, SDF_TOP, y));
        px = cx + (dx / l) * rr; pz = cz + (dz / l) * rr;
      }
      pos[i] = px; pos[i + 1] = y; pos[i + 2] = pz;
    }
  }
  for (let j = 1; j <= Mf; j++) {
    const r = H + j - 1, d0 = ds[j - 1];
    // a longer toe stretches the rings over the toes out to its tip
    const d = reach > 0 && d0 > fineFrom ? fineFrom + ((d0 - fineFrom) * (footLen + reach - fineFrom)) / (footLen - fineFrom) : d0;
    const { p, t } = footFrame(d);
    const turn = TOE_OUT * smoothstep(0, 0.06, d), cosO = Math.cos(turn), sinO = Math.sin(turn);
    // a shoe's toe is cast from a point inside the toe box instead, so its front is one smooth dome
    const dEnd = footLen + reach, nearTip = shape && d > dEnd - 0.035;
    let C = null;
    if (nearTip) {
      const c = footFrame(dEnd - 0.035), tc = TOE_OUT;
      C = [ax + c.p[0] * Math.cos(tc) + c.p[2] * Math.sin(tc), ANKLE + c.p[1] + 0.004, az - c.p[0] * Math.sin(tc) + c.p[2] * Math.cos(tc)];
    }
    // Ring frame: `side` is the outward x axis made square to the path, `up` = t x side.
    const sx0 = 1 - t[0] * t[0], sl = Math.hypot(sx0, -t[0] * t[1], -t[0] * t[2]);
    const side = [sx0 / sl, (-t[0] * t[1]) / sl, (-t[0] * t[2]) / sl];
    const up = [t[1] * side[2] - t[2] * side[1], t[2] * side[0] - t[0] * side[2], t[0] * side[1] - t[1] * side[0]];
    const ox = ax + p[0] * cosO + p[2] * sinO, oy = ANKLE + p[1], oz = az - p[0] * sinO + p[2] * cosO;
    for (let k = 0; k < N; k++) {
      const i = (r * N + k) * 3;
      if (j === Mf) {                                   // the tip closes to a point
        if (shape) {
          const tx = t[0] * cosO + t[2] * sinO, tz = -t[0] * sinO + t[2] * cosO, tl = Math.hypot(tx, tz) || 1;
          const rr = castOut(C[0], C[1], C[2], tx / tl, 0, tz / tl, 0.085, shape);
          pos[i] = C[0] + (tx / tl) * rr; pos[i + 1] = C[1]; pos[i + 2] = C[2] + (tz / tl) * rr;
        } else { pos[i] = ox; pos[i + 1] = oy; pos[i + 2] = oz; }
        continue;
      }
      const phi = legAngle(k, N, No), c = Math.cos(phi), s = Math.sin(phi);
      const lx = c * side[0] + s * up[0], ly = c * side[1] + s * up[1], lz = c * side[2] + s * up[2];
      const dx = lx * cosO + lz * sinO, dz = -lx * sinO + lz * cosO;
      const rr = castOut(ox, oy, oz, dx, ly, dz, 0.085, shape);
      pos[i] = ox + dx * rr; pos[i + 1] = oy + ly * rr; pos[i + 2] = oz + dz * rr;
      if (nearTip) {                                     // rays fanning from straight out to straight ahead
        const th = (Math.PI / 2) * Math.min(1, (dEnd - d) / 0.035), ct = Math.cos(th), st = Math.sin(th);
        const tx = t[0] * cosO + t[2] * sinO, tz = -t[0] * sinO + t[2] * cosO;
        let vx = tx * ct + dx * st, vy = t[1] * ct + ly * st, vz = tz * ct + dz * st;
        const vl = Math.hypot(vx, vy, vz) || 1; vx /= vl; vy /= vl; vz /= vl;
        const r2 = castOut(C[0], C[1], C[2], vx, vy, vz, 0.085, shape);
        pos[i] = C[0] + vx * r2; pos[i + 1] = C[1] + vy * r2; pos[i + 2] = C[2] + vz * r2;
      }
    }
  }
  // Right leg mirrors the left.
  const half = R * N * 3;
  for (let i = 0; i < half; i += 3) {
    pos[half + i] = -pos[i]; pos[half + i + 1] = pos[i + 1]; pos[half + i + 2] = pos[i + 2];
  }
  return pos;
  }
  const pos = castRings();

  // Triangles (closed topology). Faces lying wholly on the midline are hidden inner walls.
  const isMid = v => Math.abs(pos[v * 3]) < 1e-9;
  const tris = [], hidden = [];
  for (let leg = 0; leg < 2; leg++) {
    for (let r = 0; r < R - 1; r++) {
      for (let k = 0; k < N; k++) {
        const base = (leg * R + r) * N, next = base + N, k1 = (k + 1) % N;
        const a = base + k, b = base + k1, c = next + k, d = next + k1;
        const quad = leg === 0 ? [a, c, b, b, c, d] : [a, b, c, b, d, c];
        const wall = isMid(a) && isMid(b) && isMid(c) && isMid(d);
        (wall ? hidden : tris).push(...quad);
      }
    }
  }
  const indices = new Uint32Array(tris);

  // Normals from visible faces only, then made identical across the midline seam.
  const nrm = new Float32Array(pos.length);
  for (let t = 0; t < indices.length; t += 3) {
    const a = indices[t] * 3, b = indices[t + 1] * 3, c = indices[t + 2] * 3;
    const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2];
    const vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    for (const v of [a, b, c]) { nrm[v] += nx; nrm[v + 1] += ny; nrm[v + 2] += nz; }
  }
  const seam = [];
  for (let r = 0; r < H; r++) {
    if (!pelvisRing[r]) continue;
    for (let k = 0; k < N; k++) {
      if (k !== 0 && k < No) continue;
      seam.push(r * N + k, (R + r) * N + k);
    }
  }
  const seamPairs = new Uint32Array(seam);
  for (let i = 0; i < seamPairs.length; i += 2) {
    const a = seamPairs[i] * 3, b = seamPairs[i + 1] * 3;
    for (let c = 0; c < 3; c++) { const m = (nrm[a + c] + nrm[b + c]) / 2; nrm[a + c] = m; nrm[b + c] = m; }
  }
  for (let v = 0; v < nrm.length; v += 3) {
    const len = Math.hypot(nrm[v], nrm[v + 1], nrm[v + 2]);
    if (len > 1e-12) { nrm[v] /= len; nrm[v + 1] /= len; nrm[v + 2] /= len; }
    else { nrm[v] = pos[v] >= 0 ? -1 : 1; nrm[v + 1] = 0; nrm[v + 2] = 0; }   // hidden inner wall
  }

  // Render arrays: the seam column is duplicated so texture coordinates wrap cleanly.
  const N1 = N + 1;
  const rPos = new Float32Array(ringCount * N1 * 3), rNrm = new Float32Array(rPos.length);
  const rUv = new Float32Array(ringCount * N1 * 2), rMetric = new Float32Array(ringCount * N1 * 2);
  const toRender = new Uint32Array(ringCount * N1);   // render vertex -> closed-topology vertex
  for (let leg = 0; leg < 2; leg++) {
    let dist = 0, pcx = 0, pcy = 0, pcz = 0;
    for (let r = 0; r < R; r++) {
      const g = leg * R + r;
      let cx = 0, cy = 0, cz = 0;
      for (let k = 0; k < N; k++) { const i = (g * N + k) * 3; cx += pos[i]; cy += pos[i + 1]; cz += pos[i + 2]; }
      cx /= N; cy /= N; cz /= N;
      if (r > 0) dist += Math.hypot(cx - pcx, cy - pcy, cz - pcz);
      pcx = cx; pcy = cy; pcz = cz;
      const around = new Float64Array(N + 1);
      for (let k = 1; k <= N; k++) {
        const src = g * N + (k % N), q = (g * N + k - 1) * 3;
        around[k] = around[k - 1] + Math.hypot(pos[src * 3] - pos[q], pos[src * 3 + 1] - pos[q + 1], pos[src * 3 + 2] - pos[q + 2]);
      }
      for (let k = 0; k <= N; k++) {
        const src = g * N + (k % N), dst = g * N1 + k;
        toRender[dst] = src;
        rPos.set(pos.subarray(src * 3, src * 3 + 3), dst * 3);
        rNrm.set(nrm.subarray(src * 3, src * 3 + 3), dst * 3);
        rUv[dst * 2] = leg === 0 ? k / N : 1 - k / N;
        rUv[dst * 2 + 1] = dist;
        // Metres round the ring for fine skin and knit detail, counted to the seam whichever way
        // is shorter: both sides of the seam read 0, so the detail meets without a visible line.
        rMetric[dst * 2] = Math.min(around[k], around[N] - around[k]);
        rMetric[dst * 2 + 1] = dist;
      }
    }
  }
  const rTris = [];
  for (let leg = 0; leg < 2; leg++) {
    for (let r = 0; r < R - 1; r++) {
      for (let k = 0; k < N; k++) {
        const base = (leg * R + r) * N1, next = base + N1;
        const a = base + k, b = base + k + 1, c = next + k, d = next + k + 1;
        const ca = toRender[a], cb = toRender[b], cc = toRender[c], cd = toRender[d];
        if (isMid(ca) && isMid(cb) && isMid(cc) && isMid(cd)) continue;
        rTris.push(...(leg === 0 ? [a, c, b, b, c, d] : [a, b, c, b, d, c]));
      }
    }
  }

  // Horizontal rings per leg, for collision.
  const rings = [0, 1].map(leg => {
    const y = new Float32Array(H), poly = new Float32Array(H * N * 2);
    for (let r = 0; r < H; r++) {
      y[r] = ys[r];
      for (let k = 0; k < N; k++) {
        const i = ((leg * R + r) * N + k) * 3;
        poly[(r * N + k) * 2] = pos[i];
        poly[(r * N + k) * 2 + 1] = pos[i + 2];
      }
    }
    return { y, poly, pelvis: pelvisRing.slice(0, H) };
  });

  return {
    segments: N,
    outer: No,
    ringCount,
    legs: [{ side: 1, ringStart: 0, ringCount: R }, { side: -1, ringStart: R, ringCount: R }],
    horizontalRings: H,
    positions: pos,
    normals: nrm,
    indices,
    hiddenIndices: new Uint32Array(hidden),
    render: { positions: rPos, normals: rNrm, uvs: rUv, metric: rMetric, indices: new Uint32Array(rTris), toClosed: toRender },
    rings,
    seamPairs,
    cutY,
    crotchY,
    ringStep: (cutY - ANKLE) / (H - 1),
    // The same skin with the feet recast onto a shoe's version of the foot (`shape`: see
    // footField; `reach`: how far its toe runs past hers): render-layout positions and normals,
    // for cutting shoes from.
    castShoe(shape, reach = 0) {
      const p = castRings(shape, reach), n = new Float32Array(p.length);
      for (let t = 0; t < indices.length; t += 3) {
        const a = indices[t] * 3, b = indices[t + 1] * 3, c = indices[t + 2] * 3;
        const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2];
        const vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
        const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
        for (const v of [a, b, c]) { n[v] += nx; n[v + 1] += ny; n[v + 2] += nz; }
      }
      const positions = new Float32Array(rPos.length), normals = new Float32Array(rPos.length);
      for (let rv = 0; rv < toRender.length; rv++) {
        const c = toRender[rv], l = Math.hypot(n[c * 3], n[c * 3 + 1], n[c * 3 + 2]) || 1;
        for (let k = 0; k < 3; k++) { positions[rv * 3 + k] = p[c * 3 + k]; normals[rv * 3 + k] = n[c * 3 + k] / l; }
      }
      return { positions, normals };
    },
    // the foot model, for the skeleton's toe joint and for shoes (left foot; the right mirrors in x)
    foot: { ax, az, turn: TOE_OUT, toes: TOES, ballLine: BALL_LINE, heel: HEEL, toeTip: TOE_TIP, mid: MIDFOOT },
    landmarks: {
      cut: cutY, navel: toWorld(1.02), briefsTop: toWorld(0.93), hip: toWorld(0.87), crotch: crotchY,
      knee: toWorld(0.48), calf: toWorld(0.36), ankle: ANKLE, sole: SOLE, ankleX: ax,
    },
  };
}

// ---- Collision: keep a point outside the legs and hips (between the ankles and the cut) ----

const collisionCache = new WeakMap();

function collisionData(body) {
  let data = collisionCache.get(body);
  if (data) return data;
  const N = body.segments, H = body.horizontalRings;
  data = body.rings.map(ring => {
    const cx = new Float64Array(H), cz = new Float64Array(H), rad = new Float64Array(H);
    for (let r = 0; r < H; r++) {
      let sx = 0, sz = 0;
      for (let k = 0; k < N; k++) { sx += ring.poly[(r * N + k) * 2]; sz += ring.poly[(r * N + k) * 2 + 1]; }
      cx[r] = sx / N; cz[r] = sz / N;
      let m = 0;
      for (let k = 0; k < N; k++) {
        m = Math.max(m, Math.hypot(ring.poly[(r * N + k) * 2] - cx[r], ring.poly[(r * N + k) * 2 + 1] - cz[r]));
      }
      rad[r] = m;
    }
    // Winding of a leg ring well below the crotch decides which side is outward.
    const r0 = H - 5;
    let area = 0;
    for (let k = 0; k < N; k++) {
      const a = (r0 * N + k) * 2, b = (r0 * N + ((k + 1) % N)) * 2;
      area += ring.poly[a] * ring.poly[b + 1] - ring.poly[b] * ring.poly[a + 1];
    }
    return { ring, cx, cz, rad, cw: area < 0 };
  });
  data.scratch = new Float64Array(N * 2);
  collisionCache.set(body, data);
  return data;
}

function pushOutOfLeg(body, leg, side, scratch, p, margin) {
  const N = body.segments, H = body.horizontalRings;
  const f = (body.cutY - p[1]) / body.ringStep;
  const i = clamp(Math.floor(f), 0, H - 2), t = clamp(f - i, 0, 1);
  const cx = lerp(leg.cx[i], leg.cx[i + 1], t), cz = lerp(leg.cz[i], leg.cz[i + 1], t);
  const reach = Math.max(leg.rad[i], leg.rad[i + 1]) + margin;
  const dx0 = p[0] - cx, dz0 = p[2] - cz;
  if (dx0 * dx0 + dz0 * dz0 > reach * reach) return false;

  const A = leg.ring.poly, X = scratch;
  for (let k = 0; k < N; k++) {
    const a = (i * N + k) * 2, b = ((i + 1) * N + k) * 2;
    X[k * 2] = A[a] + (A[b] - A[a]) * t;
    X[k * 2 + 1] = A[a + 1] + (A[b + 1] - A[a + 1]) * t;
  }
  const px = Math.abs(p[0]) < 1e-6 ? side * 1e-6 : p[0], pz = p[2];
  const walls = leg.ring.pelvis[i] && leg.ring.pelvis[i + 1];

  let inside = false, best = Infinity, bx = 0, bz = 0, enx = 0, enz = 0;
  for (let k = 0, j = N - 1; k < N; j = k++) {
    const xi = X[k * 2], zi = X[k * 2 + 1], xj = X[j * 2], zj = X[j * 2 + 1];
    if ((zi > pz) !== (zj > pz) && px < ((xj - xi) * (pz - zi)) / (zj - zi) + xi) inside = !inside;
    if (walls && Math.abs(xi) < 1e-7 && Math.abs(xj) < 1e-7) continue;   // hidden midline wall
    const ex = xi - xj, ez = zi - zj, len2 = ex * ex + ez * ez || 1e-12;
    const u = clamp(((px - xj) * ex + (pz - zj) * ez) / len2, 0, 1);
    const qx = xj + ex * u, qz = zj + ez * u, d2 = (px - qx) ** 2 + (pz - qz) ** 2;
    if (d2 < best) {
      best = d2; bx = qx; bz = qz;
      const len = Math.sqrt(len2);
      // edge j -> k runs along the ring order; outward normal depends on winding
      if (leg.cw) { enx = -ez / len; enz = ex / len; } else { enx = ez / len; enz = -ex / len; }
    }
  }
  const d = Math.sqrt(best);
  if (!inside && d >= margin) return false;
  let nx, nz;
  if (d > 1e-9) {
    nx = (inside ? bx - px : px - bx) / d;
    nz = (inside ? bz - pz : pz - bz) / d;
  } else { nx = enx; nz = enz; }
  p[0] = bx + nx * margin;
  p[2] = bz + nz * margin;
  return true;
}

const tmpP = new Float64Array(3);

export function pushOutside(body, x, i, margin) {
  const y = x[i * 3 + 1];
  if (y < body.landmarks.ankle || y > body.cutY) return false;
  const data = collisionData(body);
  tmpP[0] = x[i * 3]; tmpP[1] = y; tmpP[2] = x[i * 3 + 2];
  let moved = false;
  for (let pass = 0; pass < 2; pass++) {
    const a = pushOutOfLeg(body, data[0], 1, data.scratch, tmpP, margin);
    const b = pushOutOfLeg(body, data[1], -1, data.scratch, tmpP, margin);
    if (!a && !b) break;
    moved = true;
  }
  if (moved) { x[i * 3] = tmpP[0]; x[i * 3 + 2] = tmpP[2]; }
  return moved;
}
