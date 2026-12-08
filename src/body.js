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
  [0.79, 0.174, 0.082, 0.090, 0.010, 0.010],
  [0.82, 0.178, 0.082, 0.098, 0.015, 0.013],
  [0.85, 0.180, 0.083, 0.104, 0.017, 0.014],
  [0.87, 0.180, 0.084, 0.106, 0.016, 0.013],
  [0.91, 0.172, 0.086, 0.103, 0.010, 0.010],
  [0.95, 0.160, 0.088, 0.094, 0.004, 0.006],
  [0.99, 0.147, 0.091, 0.086, 0.000, 0.004],
  [1.03, 0.137, 0.093, 0.080, 0.000, 0.003],
  [1.07, 0.132, 0.091, 0.077, 0.000, 0.003],
  [1.10, 0.131, 0.089, 0.076, 0.000, 0.003],
];
// Foot sections along the path from the ankle (metres along it): outer, inner, top, bottom.
const FOOT = [
  [0.000, 0.033, 0.034, 0.036, 0.034],
  [0.030, 0.034, 0.035, 0.040, 0.046],
  [0.060, 0.036, 0.036, 0.042, 0.045],
  [0.085, 0.038, 0.038, 0.040, 0.033],
  [0.130, 0.040, 0.041, 0.032, 0.028],
  [0.165, 0.044, 0.047, 0.025, 0.024],
  [0.184, 0.041, 0.046, 0.021, 0.020],
];
const FOOT_BEND = 0.05, TOE_TIP = [0, -0.057, 0.185], TOE_OUT = 0.1, TIP_ROUND = 0.02;

const columns = (table, n) => Array.from({ length: n }, (_, c) => table.map(row => row[c]));

function tables() {
  const leg = columns(LEG, 7), pel = columns(PELVIS, 6), foot = columns(FOOT, 5);
  return {
    leg: leg.slice(1).map(col => monotone(leg[0], col)),
    pel: pel.slice(1).map(col => monotone(pel[0], col)),
    foot: foot.slice(1).map(col => monotone(foot[0], col)),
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
    + 0.003 * at(0.62, 0.08, 0.4, 0.5)                      // outer thigh
    + 0.006 * at(0.095, 0.013, PI, 0.45)                    // inner ankle bone
    + 0.005 * at(0.080, 0.013, 0, 0.45)                     // outer ankle bone
    - 0.004 * (at(0.13, 0.04, -PI / 2 + 0.55, 0.25) + at(0.13, 0.04, -PI / 2 - 0.55, 0.25)); // beside the Achilles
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
    const back = th => bb + g * gauss((th + 1.0) / 0.45) - cl * gauss((th + PI / 2) / 0.12);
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
      ring[k * 2] = w <= 0 ? tmpA[0] : w >= 1 ? tmpB[0] : lerp(tmpA[0], tmpB[0], w);
      ring[k * 2 + 1] = w <= 0 ? tmpA[1] : w >= 1 ? tmpB[1] : lerp(tmpA[1], tmpB[1], w);
    }
    return { ring, pelvis: w >= 1 };
  }

  // Ring heights from the cut down to the ankle.
  const H = Math.max(2, Math.round((cutY - ANKLE) / ringStep) + 1);
  const ys = Array.from({ length: H }, (_, i) => (i === 0 ? cutY : cutY - ((cutY - ANKLE) * i) / (H - 1)));

  // Foot path, relative to the ankle centre: a quarter bend then a straight run to the toes.
  const arcLen = (FOOT_BEND * PI) / 2;
  const arcEnd = [0, -FOOT_BEND, FOOT_BEND];
  const straight = TOE_TIP.map((v, i) => v - arcEnd[i]);
  const straightLen = Math.hypot(...straight);
  const footLen = arcLen + straightLen;
  const Mf = Math.max(4, Math.round(footLen / ringStep));
  function footFrame(d) {
    if (d <= arcLen) {
      const al = d / FOOT_BEND;
      return { p: [0, -FOOT_BEND * Math.sin(al), FOOT_BEND - FOOT_BEND * Math.cos(al)], t: [0, -Math.cos(al), Math.sin(al)] };
    }
    const u = (d - arcLen) / straightLen;
    return { p: arcEnd.map((v, i) => v + straight[i] * u), t: straight.map(v => v / straightLen) };
  }

  const R = H + Mf;            // rings per leg
  const ringCount = 2 * R;
  const pos = new Float32Array(ringCount * N * 3);
  const pelvisRing = new Uint8Array(R);
  const ankle = legSection(ANKLE);  // [cx, cz, ...]
  const ax = ankle[0], az = ankle[1];

  // Left leg rings.
  for (let r = 0; r < H; r++) {
    const { ring, pelvis } = horizontalRing(ys[r]);
    pelvisRing[r] = pelvis ? 1 : 0;
    for (let k = 0; k < N; k++) {
      const i = (r * N + k) * 3;
      pos[i] = ring[k * 2]; pos[i + 1] = ys[r]; pos[i + 2] = ring[k * 2 + 1];
    }
  }
  for (let j = 1; j <= Mf; j++) {
    const r = H + j - 1, d = (footLen * j) / Mf;
    const { p, t } = footFrame(d);
    const turn = TOE_OUT * smoothstep(0, 0.06, d), cosO = Math.cos(turn), sinO = Math.sin(turn);
    const up = [0, t[2], -t[1]];               // t x (1, 0, 0)
    const dd = Math.min(d, FOOT[FOOT.length - 1][0]);
    let [rO, rI, rU, rD] = T.foot.map(f => f(dd));
    const tipStart = footLen - TIP_ROUND;
    if (d > tipStart) {
      const q = clamp((d - tipStart) / TIP_ROUND, 0, 1), sc = Math.sqrt(Math.max(0, 1 - q * q));
      rO *= sc; rI *= sc; rU *= sc; rD *= sc;
    }
    const ty = ANKLE + p[1];
    for (let k = 0; k < N; k++) {
      const phi = legAngle(k, N, No), c = Math.cos(phi), s = Math.sin(phi);
      const bump = j === Mf ? 0 : bumps(ty, phi) * (1 - smoothstep(0.02, 0.06, d));
      const lat = spow(c, 2 / 2.15) * (c >= 0 ? rO : rI) + c * bump;
      const vert = spow(s, 2 / 2.15) * (s >= 0 ? rU : rD) + s * bump;
      let x = p[0] + lat, y = p[1] + up[1] * vert, z = p[2] + up[2] * vert;
      const rx = x * cosO + z * sinO, rz = -x * sinO + z * cosO;  // toes turn slightly out
      x = ax + rx; z = az + rz; y = ANKLE + y;
      const kk = 0.004;
      y = SOLE + kk * Math.log1p(Math.exp((y - SOLE) / kk));        // flat sole
      const i = (r * N + k) * 3;
      pos[i] = x; pos[i + 1] = y; pos[i + 2] = z;
    }
  }
  // Right leg mirrors the left.
  const half = R * N * 3;
  for (let i = 0; i < half; i += 3) {
    pos[half + i] = -pos[i]; pos[half + i + 1] = pos[i + 1]; pos[half + i + 2] = pos[i + 2];
  }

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
  const rUv = new Float32Array(ringCount * N1 * 2);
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
      for (let k = 0; k <= N; k++) {
        const src = g * N + (k % N), dst = g * N1 + k;
        toRender[dst] = src;
        rPos.set(pos.subarray(src * 3, src * 3 + 3), dst * 3);
        rNrm.set(nrm.subarray(src * 3, src * 3 + 3), dst * 3);
        rUv[dst * 2] = leg === 0 ? k / N : 1 - k / N;
        rUv[dst * 2 + 1] = dist;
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
    render: { positions: rPos, normals: rNrm, uvs: rUv, indices: new Uint32Array(rTris), toClosed: toRender },
    rings,
    seamPairs,
    cutY,
    crotchY,
    ringStep: (cutY - ANKLE) / (H - 1),
    landmarks: {
      cut: cutY, navel: toWorld(1.02), briefsTop: toWorld(0.93), hip: toWorld(0.87), crotch: crotchY,
      knee: toWorld(0.48), calf: toWorld(0.36), ankle: ANKLE, sole: SOLE, ankleX: ax,
    },
  };
}
