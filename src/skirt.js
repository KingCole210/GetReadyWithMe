// Pleated skirt: rings of knife pleats (a long visible face, a short return) hung from a
// stitched-down waistband. Woven fabric barely stretches; the pleats open when pulled and
// fold back because skip-one constraints remember their creases.
import { createCloth, addDistances, grab, setGrabTarget, releaseGrab, stepCloth } from './cloth.js';
import { clamp, lerp, smoothstep } from './mathx.js';

const ROW_STEP = 0.02;      // metres between rows
const STITCH = 0.05;        // stitched-down pleats below the waistband (pinned)
const MARGIN = 0.006;       // skirt sits this far off the skin (tights fit under)
const FLOOR = 0.002;
const FACE = 0.9;           // share of each pleat taken by the visible face
const DAMPING = 2.2;        // air and fabric damping: swings, then settles in a couple of seconds
const STEP = { substeps: 4, polish: 1, strainPasses: 3 };   // phone budget
const HELD = { substeps: 4, polish: 4, strainPasses: 8 };   // while a hand pulls, hold the weave harder
const HAND_SPEED = 5;       // m/s: the held point chases the finger no faster than this
const HOLD = 0.03;          // fingertip reach on the fabric
const MAX_TUG = 0.18;       // furthest a tug can take the fabric from where it was grabbed

// The body's cross-section at height y as a radial profile: radius per angle bin around (0, cz).
const BINS = 128;
function bodyProfile(body, y) {
  const ring = body.rings[0], N = body.segments, H = body.horizontalRings;
  const f = clamp((body.cutY - y) / body.ringStep, 0, H - 1.0001);
  const i = Math.floor(f), t = f - i;
  const pts = [];
  let front = -Infinity, back = Infinity;
  for (let k = 0; k < N; k++) {
    const a = (i * N + k) * 2, b = ((i + 1) * N + k) * 2;
    const x = lerp(ring.poly[a], ring.poly[b], t), z = lerp(ring.poly[a + 1], ring.poly[b + 1], t);
    pts.push([x, z], [-x, z]);
    front = Math.max(front, z); back = Math.min(back, z);
  }
  const cz = (front + back) / 2, R = new Float32Array(BINS);
  for (const [x, z] of pts) {
    const th = Math.atan2(z - cz, x), bin = ((Math.round((th / (2 * Math.PI)) * BINS) % BINS) + BINS) % BINS;
    R[bin] = Math.max(R[bin], Math.hypot(x, z - cz));
  }
  // fill gaps and widen by one bin either side so nothing slips between samples
  const out = new Float32Array(BINS);
  for (let b = 0; b < BINS; b++) {
    let m = 0;
    for (let d = -2; d <= 2; d++) m = Math.max(m, R[(b + d + BINS) % BINS]);
    out[b] = m;
  }
  return { cz, R: out };
}

// Depth of a pleat whose fabric is `width` wide when its sector of the ring is `sector` wide.
function pleatDepth(sector, width) {
  const len = d => Math.hypot(FACE * sector, d) + Math.hypot((1 - FACE) * sector, d);
  if (width <= len(0)) return 0;
  let lo = 0, hi = width;
  for (let it = 0; it < 40; it++) { const mid = (lo + hi) / 2; if (len(mid) < width) lo = mid; else hi = mid; }
  return (lo + hi) / 2;
}

export function buildSkirt(body, {
  pleats = 16, length = 0.40, waistY = 1.04, perPleat = 5, fullness = 1.12, rowStep = ROW_STEP,
  pleatMemory = 5e-5, drape = 2e-4,     // compliance of the pleat creases and of vertical bending (higher = softer)
} = {}) {
  const M = pleats * perPleat;
  const rows = Math.max(8, Math.round(length / rowStep) + 1);

  // Ring outline per row: the body's own cross-section pushed outward, never shrinking on the
  // way down, far enough out that even the inner fold of a pleat clears the skin.
  const radiusAt = (R, th) => {
    const f = (((th / (2 * Math.PI)) * BINS) % BINS + BINS) % BINS, i = Math.floor(f), t = f - i;
    return lerp(R[i], R[(i + 1) % BINS], t);
  };
  const mid = (o, th) => {
    const r = radiusAt(o.R, th) + o.clear;
    return [r * Math.cos(th), o.cz + r * Math.sin(th)];
  };
  const perimeterOf = o => {
    let p = 0, prev = mid(o, 0);
    for (let k = 1; k <= 256; k++) { const q = mid(o, (k / 256) * 2 * Math.PI); p += Math.hypot(q[0] - prev[0], q[1] - prev[1]); prev = q; }
    return p;
  };
  const sections = [];
  let envR = new Float32Array(BINS), envCz = 0;
  for (let r = 0; r < rows; r++) {
    const t = r / (rows - 1), y = waistY - length * t;
    const prof = bodyProfile(body, y);
    if (r === 0) envCz = prof.cz;
    // re-centre this profile on the waist centre and keep the larger radius per bin
    const next = new Float32Array(BINS);
    for (let b = 0; b < BINS; b++) {
      const th = (b / BINS) * 2 * Math.PI, rr = radiusAt(prof.R, th);
      const x = rr * Math.cos(th), z = prof.cz + rr * Math.sin(th);
      const th2 = Math.atan2(z - envCz, x), b2 = ((Math.round((th2 / (2 * Math.PI)) * BINS) % BINS) + BINS) % BINS;
      next[b2] = Math.max(next[b2], Math.hypot(x, z - envCz));
    }
    for (let b = 0; b < BINS; b++) {
      let m = envR[b];
      for (let d = -2; d <= 2; d++) m = Math.max(m, next[(b + d + BINS) % BINS]);
      envR[b] = m;
    }
    sections.push({ t, y, stitched: waistY - y < STITCH - 1e-9, R: new Float32Array(envR) });
  }
  // a gentle angular blur keeps the outline smooth
  for (const sec of sections) {
    const src = sec.R, out = new Float32Array(BINS);
    for (let b = 0; b < BINS; b++) {
      let sum = 0, wsum = 0;
      for (let d = -4; d <= 4; d++) { const wt = 5 - Math.abs(d); sum += src[(b + d + BINS) % BINS] * wt; wsum += wt; }
      out[b] = Math.max(src[b], sum / wsum);
    }
    sec.R = out;
  }
  const shape = (sec, clear) => ({ y: sec.y, cz: envCz, R: sec.R, clear });
  const base = sec => 0.006 + 0.035 * smoothstep(0, 1, sec.t);
  const hemSector = perimeterOf(shape(sections[rows - 1], base(sections[rows - 1]))) / pleats;
  const width = hemSector * fullness; // fabric per pleat below the stitching: still folded at the hem
  const outline = [], depths = [];
  for (const sec of sections) {
    let clear = base(sec), depth = 0.004;
    for (let it = 0; it < 4; it++) {
      depth = sec.stitched ? 0.004 : pleatDepth(perimeterOf(shape(sec, clear)) / pleats, width);
      clear = Math.max(base(sec), depth / 2 + MARGIN + 0.004);
    }
    outline.push(shape(sec, clear));
    depths.push(depth);
  }

  const rest = new Float32Array(rows * M * 3), w = new Float32Array(rows * M).fill(1);
  let lastPinned = 0;
  for (let r = 0; r < rows; r++) {
    const o = outline[r], stitched = sections[r].stitched, depth = depths[r];
    if (stitched) lastPinned = r;
    for (let p = 0; p < pleats; p++) {
      for (let j = 0; j < perPleat; j++) {
        const frac = (j / (perPleat - 1)) * FACE;
        const th = ((p + frac) / pleats) * 2 * Math.PI;
        const [mx, mz] = mid(o, th);
        const nx = Math.cos(th), nz = Math.sin(th);
        const off = -depth / 2 + (depth * frac) / FACE;
        const i = r * M + p * perPleat + j;
        rest[i * 3] = mx + nx * off; rest[i * 3 + 1] = o.y; rest[i * 3 + 2] = mz + nz * off;
        if (stitched) w[i] = 0;
      }
    }
  }

  // Collision tables: the body's radial profile every centimetre down the skirt's reach.
  const colTop = waistY + 0.01, colBottom = Math.max(body.landmarks.ankle + 0.01, waistY - length - 0.12);
  const colRows = Math.max(2, Math.ceil((colTop - colBottom) / 0.01) + 1);
  const colR = new Float32Array(colRows * BINS);
  for (let q = 0; q < colRows; q++) {
    const y = colTop - ((colTop - colBottom) * q) / (colRows - 1);
    const prof = bodyProfile(body, y);
    for (let b = 0; b < BINS; b++) {
      // re-centre on the waist centre so every row shares one axis
      const th = (b / BINS) * 2 * Math.PI;
      let best = 0;
      for (let b2 = 0; b2 < BINS; b2++) {
        const t2 = (b2 / BINS) * 2 * Math.PI, rr = prof.R[b2];
        const x = rr * Math.cos(t2), z = prof.cz + rr * Math.sin(t2) - envCz;
        const d = Math.abs(((Math.atan2(z, x) - th + 3 * Math.PI) % (2 * Math.PI)) - Math.PI);
        if (d <= (1.5 * 2 * Math.PI) / BINS) best = Math.max(best, Math.hypot(x, z));
      }
      colR[q * BINS + b] = best;
    }
  }

  const cloth = createCloth(rest, w);
  const at = (r, j) => r * M + ((j + M) % M);
  const structural = [], shear = [], bendRing = [], bendDown = [];
  for (let r = 0; r < rows; r++) {
    for (let j = 0; j < M; j++) {
      structural.push(at(r, j), at(r, j + 1));
      bendRing.push(at(r, j), at(r, j + 2));
      if (r + 1 < rows) {
        structural.push(at(r, j), at(r + 1, j));
        shear.push(at(r, j), at(r + 1, j + 1), at(r, j + 1), at(r + 1, j));
      }
      if (r + 2 < rows) bendDown.push(at(r, j), at(r + 2, j));
    }
  }
  addDistances(cloth, Uint32Array.from(structural), 1e-8, 0.015);   // woven: barely stretches
  addDistances(cloth, Uint32Array.from(shear), 1e-6);
  addDistances(cloth, Uint32Array.from(bendRing), pleatMemory);
  addDistances(cloth, Uint32Array.from(bendDown), drape);

  // How far each particle hangs from the stitching along its column (bounds a tug).
  const tetherTo = new Int32Array(rows * M).fill(-1), tetherLen = new Float32Array(rows * M);
  for (let j = 0; j < M; j++) {
    let len = 0;
    for (let r = lastPinned + 1; r < rows; r++) {
      const a = at(r - 1, j) * 3, b = at(r, j) * 3;
      len += Math.hypot(rest[a] - rest[b], rest[a + 1] - rest[b + 1], rest[a + 2] - rest[b + 2]);
      tetherTo[at(r, j)] = at(lastPinned, j);
      tetherLen[at(r, j)] = len * 1.01;
    }
  }

  // Render layout: the first column is repeated so the plaid wraps cleanly.
  const M1 = M + 1, RV = rows * M1;
  const toParticle = new Uint32Array(RV), uvs = new Float32Array(RV * 2);
  for (let r = 0; r < rows; r++) {
    for (let j = 0; j <= M; j++) {
      const rv = r * M1 + j, p = at(r, j);
      toParticle[rv] = p;
      let v = 0;
      for (let q = 1; q <= r; q++) {
        const a = at(q - 1, j) * 3, b = at(q, j) * 3;
        v += Math.hypot(rest[a] - rest[b], rest[a + 1] - rest[b + 1], rest[a + 2] - rest[b + 2]);
      }
      uvs[rv * 2] = (j / M) * width * pleats;
      uvs[rv * 2 + 1] = v;
    }
  }
  const tris = [], faces = [];
  for (let r = 0; r < rows - 1; r++) {
    for (let j = 0; j < M; j++) {
      const a = r * M1 + j, b = a + 1, c = a + M1, d = c + 1;
      tris.push(a, b, c, b, d, c);
      const pa = at(r, j), pb = at(r, j + 1), pc = at(r + 1, j), pd = at(r + 1, j + 1);
      faces.push(pa, pb, pc, pb, pd, pc);
    }
  }

  const s = {
    cloth, rows, columns: M, pleats, perPleat, waistY, length, lastPinned,
    structural: Uint32Array.from(structural),
    tetherTo, tetherLen, outline,
    collider: {
      top: colTop, step: (colTop - colBottom) / (colRows - 1), rows: colRows, R: colR, cz: envCz,
      // widest body radius between each row and the next, for a quick "well clear" test
      clear: Float32Array.from({ length: colRows - 1 }, (_, q) => {
        let most = 0;
        for (let b = 0; b < BINS; b++) most = Math.max(most, colR[q * BINS + b], colR[(q + 1) * BINS + b]);
        return most + MARGIN;
      }),
    },
    faces: Uint32Array.from(faces),
    toParticle, uvs, indices: Uint32Array.from(tris),
    positions: new Float32Array(RV * 3), normals: new Float32Array(RV * 3), ao: new Float32Array(RV).fill(1),
    pnormals: new Float32Array(rows * M * 3), pao: new Float32Array(rows * M),
    pinch: null,
    body,
  };
  // Let it drop and settle before anyone sees it.
  for (let f = 0; f < 90; f++) stepCloth(cloth, 1 / 60, { ...STEP, damping: 6, collide: () => collideAll(s) });
  cloth.v.fill(0);
  // where the stitched waistband sits at rest, so it can follow her hips when she walks
  s.pinned = Uint32Array.from({ length: cloth.n }, (_, i) => i).filter(i => cloth.w[i] === 0);
  s.pinRest = Float32Array.from([...s.pinned].flatMap(i => [cloth.x[i * 3], cloth.x[i * 3 + 1], cloth.x[i * 3 + 2]]));
  refresh(s);
  return s;
}

// Walking: the waistband rides on her hips, and the thighs and shins push the fabric out of
// their way (capsules from the skeleton); her body's resting profile only holds the fabric off
// the hips above the legs, since the legs below have moved.
function followHips(s, P) {
  const x = s.cloth.x, r = s.pinRest;
  for (let k = 0; k < s.pinned.length; k++) {
    const i = s.pinned[k] * 3, a = r[k * 3], b = r[k * 3 + 1], c = r[k * 3 + 2];
    x[i] = P[0] * a + P[1] * b + P[2] * c + P[3];
    x[i + 1] = P[4] * a + P[5] * b + P[6] * c + P[7];
    x[i + 2] = P[8] * a + P[9] * b + P[10] * c + P[11];
  }
}
function pushOffLegs(s, capsules) {
  const { x, w, n } = s.cloth;
  for (const [A, B, ra, rb] of capsules) {
    const bx = B[0] - A[0], by = B[1] - A[1], bz = B[2] - A[2], bb = bx * bx + by * by + bz * bz;
    for (let i = 0; i < n; i++) {
      if (w[i] === 0) continue;
      const p = i * 3, px = x[p] - A[0], py = x[p + 1] - A[1], pz = x[p + 2] - A[2];
      const h = Math.max(0, Math.min(1, (px * bx + py * by + pz * bz) / bb));
      const dx = px - bx * h, dy = py - by * h, dz = pz - bz * h, d = Math.hypot(dx, dy, dz);
      const r = ra + (rb - ra) * h + MARGIN;
      if (d >= r || d < 1e-9) continue;
      const k = (r - d) / d;
      x[p] += dx * k; x[p + 1] += dy * k; x[p + 2] += dz * k;
    }
  }
}

// Keep every free particle outside the body's radial profile at its height (fast: no polygons).
// Walking, the profile is in her own frame (`s.frame`, the pelvis bone), wherever she has gone.
function collideAll(s, profileBelow = -Infinity) {
  const { x, w, n } = s.cloth, C = s.collider, R = C.R, F = s.frame;
  for (let i = 0; i < n; i++) {
    if (w[i] === 0) continue;
    const p = i * 3;
    if (x[p + 1] < FLOOR) x[p + 1] = FLOOR;
    let px = x[p], py = x[p + 1], pz = x[p + 2];
    if (F) {                                      // world -> her frame (the bone is a rotation and a shift)
      const ax = px - F[3], ay = py - F[7], az = pz - F[11];
      px = F[0] * ax + F[4] * ay + F[8] * az; py = F[1] * ax + F[5] * ay + F[9] * az; pz = F[2] * ax + F[6] * ay + F[10] * az;
    }
    if (py < profileBelow) continue;
    const f = (C.top - py) / C.step;
    if (f < 0 || f > C.rows - 1) continue;
    const q = Math.min(Math.floor(f), C.rows - 2), t = f - q;
    const dx = px, dz = pz - C.cz, r2 = dx * dx + dz * dz, clear = C.clear[q];
    if (r2 >= clear * clear) continue;              // well outside the body at this height
    const r = Math.sqrt(r2);
    const bf = (((Math.atan2(dz, dx) / (2 * Math.PI)) * BINS) % BINS + BINS) % BINS;
    const b = Math.floor(bf), u = bf - b, b1 = (b + 1) % BINS;
    const ra = R[q * BINS + b] + (R[q * BINS + b1] - R[q * BINS + b]) * u;
    const rb = R[(q + 1) * BINS + b] + (R[(q + 1) * BINS + b1] - R[(q + 1) * BINS + b]) * u;
    const limit = ra + (rb - ra) * t + MARGIN;
    if (r >= limit) continue;
    const lx = r < 1e-9 ? limit : (dx / r) * limit, lz = r < 1e-9 ? C.cz : C.cz + (dz / r) * limit;
    if (!F) { x[p] = lx; x[p + 2] = lz; continue; }
    x[p] = F[0] * lx + F[1] * py + F[2] * lz + F[3];    // back to the world
    x[p + 1] = F[4] * lx + F[5] * py + F[6] * lz + F[7];
    x[p + 2] = F[8] * lx + F[9] * py + F[10] * lz + F[11];
  }
}

// The middle of her, round which the skirt is measured: where her waist is now.
function middle(s) {
  const F = s.frame, cz = s.collider.cz;
  return F ? [F[1] * s.waistY + F[2] * cz + F[3], F[9] * s.waistY + F[10] * cz + F[11]] : [0, cz];
}

// Air from below, like a subway grate under her feet. Each puff fills the skirt: fabric is
// lifted and pushed outward, most at the hem and least at the stitching, with an uneven,
// travelling flutter round the skirt. Lift fades as fabric rises toward the waist and as it
// approaches the speed of the air, so the skirt billows rather than flipping over.
const AIR_SPEED = 3.2;      // m/s: fabric moving faster than this gets no more push
// Puffs, like trains passing underneath: a strong gust from the moment it starts, a breather,
// again. `time` counts from when the air was switched on.
export function puff(time) {
  const phase = ((time % 4.5) + 4.5) % 4.5;
  const g = smoothstep(0, 0.35, phase) * (1 - smoothstep(2.2, 2.9, phase));
  return 0.15 + 0.85 * g + 0.08 * Math.sin(time * 9.0) * g;
}
function applyWind(s, dt, strength, time) {
  const { x, v, w, n } = s.cloth, M = s.columns, [cx, cz] = middle(s);
  const p = strength * puff(time), lift = 15.5 * p, push = 11 * p;
  const top = s.waistY, free = s.rows - 1 - s.lastPinned;
  for (let i = 0; i < n; i++) {
    if (w[i] === 0) continue;
    const r = Math.floor(i / M), t = (r - s.lastPinned) / free, weight = t * Math.sqrt(t);
    const k = i * 3, dx = x[k] - cx, dz = x[k + 2] - cz, rad = Math.hypot(dx, dz) || 1;
    const th = Math.atan2(dz, dx);
    const flutter = 1 + 0.3 * Math.sin(th * 2 + time * 1.7) + 0.2 * Math.sin(th * 5 - time * 2.3);
    const fade = 1 - smoothstep(top - 0.22, top + 0.02, x[k + 1]);
    const ux = dx / rad, uz = dz / rad;
    const up = v[k + 1], out = v[k] * ux + v[k + 2] * uz;
    const a = weight * flutter * fade * dt;
    v[k + 1] += lift * a * Math.max(0, 1 - up / AIR_SPEED);
    const o = push * a * Math.max(0, 1 - out / AIR_SPEED);
    v[k] += ux * o; v[k + 2] += uz * o;
  }
}

function refresh(s) {
  const { x, n } = s.cloth, M = s.columns, F = s.faces, pn = s.pnormals, pao = s.pao, [mx, mz] = middle(s);
  pn.fill(0);
  for (let f = 0; f < F.length; f += 3) {
    const a = F[f], b = F[f + 1], c = F[f + 2];
    const ux = x[b * 3] - x[a * 3], uy = x[b * 3 + 1] - x[a * 3 + 1], uz = x[b * 3 + 2] - x[a * 3 + 2];
    const qx = x[c * 3] - x[a * 3], qy = x[c * 3 + 1] - x[a * 3 + 1], qz = x[c * 3 + 2] - x[a * 3 + 2];
    const nx = uy * qz - uz * qy, ny = uz * qx - ux * qz, nz = ux * qy - uy * qx;
    for (const p of [a, b, c]) { pn[p * 3] += nx; pn[p * 3 + 1] += ny; pn[p * 3 + 2] += nz; }
  }
  for (let i = 0; i < n; i++) {
    const l = Math.hypot(pn[i * 3], pn[i * 3 + 1], pn[i * 3 + 2]) || 1;
    pn[i * 3] /= l; pn[i * 3 + 1] /= l; pn[i * 3 + 2] /= l;
    // Fold shading: a vertex sitting inward of its ring neighbours is in a crease.
    const r = Math.floor(i / M), j = i % M;
    const a = r * M + ((j + M - 1) % M), b = r * M + ((j + 1) % M);
    const ox = x[i * 3] - (x[a * 3] + x[b * 3]) / 2, oz = x[i * 3 + 2] - (x[a * 3 + 2] + x[b * 3 + 2]) / 2;
    const rx = x[i * 3] - mx, rz = x[i * 3 + 2] - mz - (s.outline[r].cz - s.collider.cz), rl = Math.hypot(rx, rz) || 1;
    pao[i] = clamp(1 + ((ox * rx + oz * rz) / rl) * 45, 0.45, 1);
  }
  const tp = s.toParticle;
  for (let rv = 0; rv < tp.length; rv++) {
    const p = tp[rv];
    s.positions[rv * 3] = x[p * 3]; s.positions[rv * 3 + 1] = x[p * 3 + 1]; s.positions[rv * 3 + 2] = x[p * 3 + 2];
    s.normals[rv * 3] = pn[p * 3]; s.normals[rv * 3 + 1] = pn[p * 3 + 1]; s.normals[rv * 3 + 2] = pn[p * 3 + 2];
    s.ao[rv] = pao[p];
  }
}

export function stepSkirt(s, dt, { body, windOn = false, windStrength = 1, time = 0, pose = null } = {}) {
  s.frame = pose ? pose.pelvis : null;
  if (pose) followHips(s, pose.pelvis);
  if (windOn && windStrength > 0) applyWind(s, Math.min(dt, 1 / 30), windStrength, time);
  const p = s.pinch;
  if (p) {
    const d = [0, 1, 2].map(k => p.wanted[k] - p.hand[k]), len = Math.hypot(...d), most = HAND_SPEED * Math.min(dt, 1 / 30);
    const k = len > most ? most / len : 1;
    for (let c = 0; c < 3; c++) p.hand[c] += d[c] * k;
    setGrabTarget(s.cloth, p.hand);
  }
  const collide = pose ? () => { collideAll(s, pose.profileBelow); pushOffLegs(s, pose.capsules); } : () => collideAll(s);
  stepCloth(s.cloth, dt, { ...(p ? HELD : STEP), damping: DAMPING, collide });
  refresh(s);
}

export function grabSkirt(s, point) {
  const { x, w, n } = s.cloth;
  let core = -1, bd = Infinity;
  for (let i = 0; i < n; i++) {
    if (w[i] === 0) continue;
    const d = (x[i * 3] - point[0]) ** 2 + (x[i * 3 + 1] - point[1]) ** 2 + (x[i * 3 + 2] - point[2]) ** 2;
    if (d < bd) { bd = d; core = i; }
  }
  if (core < 0) return;
  const c = [x[core * 3], x[core * 3 + 1], x[core * 3 + 2]];
  const held = [], weights = [];
  for (let i = 0; i < n; i++) {
    if (w[i] === 0) continue;
    const d = Math.hypot(x[i * 3] - c[0], x[i * 3 + 1] - c[1], x[i * 3 + 2] - c[2]);
    if (d <= HOLD) { held.push(i); weights.push(d < 0.01 ? 1 : 1 - (0.7 * (d - 0.01)) / (HOLD - 0.01)); }
  }
  grab(s.cloth, Uint32Array.from(held), Float32Array.from(weights), c, { maxDist: MAX_TUG, reach: false, compliance: 2e-5 });
  s.pinch = { anchor: c, pin: s.tetherTo[core], reach: s.tetherLen[core] / 1.01 * 1.03, hand: [...c], wanted: [...c] };
}

export function moveSkirtGrab(s, target) {
  if (!s.pinch) return;
  const { pin, reach } = s.pinch, x = s.cloth.x;
  if (!target.every(Number.isFinite)) return;
  let t = target;
  if (pin >= 0) {
    const dx = target[0] - x[pin * 3], dy = target[1] - x[pin * 3 + 1], dz = target[2] - x[pin * 3 + 2];
    const d = Math.hypot(dx, dy, dz);
    if (d > reach) t = [x[pin * 3] + (dx * reach) / d, x[pin * 3 + 1] + (dy * reach) / d, x[pin * 3 + 2] + (dz * reach) / d];
  }
  // keep the wanted point within a tug's reach of where the fabric was grabbed
  const a = s.pinch.anchor, ex = t[0] - a[0], ey = t[1] - a[1], ez = t[2] - a[2], e = Math.hypot(ex, ey, ez);
  const k = e > MAX_TUG ? MAX_TUG / e : 1;
  s.pinch.wanted = [a[0] + ex * k, a[1] + ey * k, a[2] + ez * k];
}

export function releaseSkirt(s) {
  releaseGrab(s.cloth);
  s.pinch = null;
}

function crestPerimeter(s, r) {
  const { x } = s.cloth, M = s.columns, P = s.perPleat;
  let total = 0;
  for (let p = 0; p < s.pleats; p++) {
    const a = (r * M + p * P + P - 1) * 3, b = (r * M + (((p + 1) % s.pleats) * P + P - 1)) * 3;
    total += Math.hypot(x[a] - x[b], x[a + 1] - x[b + 1], x[a + 2] - x[b + 2]);
  }
  return total;
}

// Hem height at evenly spaced angles round her (bin 0 points along +x), for shading the legs
// underneath: each bin averages the hem particles within half a bin of its angle. Angles are
// measured round where she is now (`skirtMiddle`).
export function hemProfile(s, out) {
  const bins = out.length, x = s.cloth.x, [cx, cz] = middle(s), last = (s.rows - 1) * s.columns;
  const sum = new Float64Array(bins), count = new Uint16Array(bins);
  let mean = 0;
  for (let j = 0; j < s.columns; j++) {
    const p = (last + j) * 3, y = x[p + 1];
    const k = ((Math.round((Math.atan2(x[p + 2] - cz, x[p] - cx) / (2 * Math.PI)) * bins) % bins) + bins) % bins;
    sum[k] += y; count[k]++; mean += y / s.columns;
  }
  for (let k = 0; k < bins; k++) out[k] = count[k] ? sum[k] / count[k] : mean;
  return out;
}

export const skirtMiddle = middle;
export const hemPerimeter = s => crestPerimeter(s, s.rows - 1);
export const waistPerimeter = s => crestPerimeter(s, 0);
