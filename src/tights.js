// Tights: a skin-tight layer offset from the body. They sleep at rest until pinched; a pinch
// wakes only the fabric near the finger and simulates it as a small cloth, then it sleeps again.
import { smoothstep } from './mathx.js';
import { createCloth, addDistances, setAttach, grab, setGrabTarget, releaseGrab, stepCloth } from './cloth.js';

export const MAX_PULL = 0.07;          // metres a pinch can lift the fabric (stretchiness 1)
const ACTIVE_RADIUS = 0.13;            // fabric woken around a pinch
const GRAB_RADIUS = 0.012;             // fabric held by the fingertips
const EDGE_COMPLIANCE = 1e-5;          // knit stretch (stiffer jitters on the curved tube)
const ATTACH_COMPLIANCE = 2e-4;        // how firmly the knit clings to skin
const DAMPING = 8;
const SLEEP = 0.0003;                  // metres from rest at which a released region sleeps
const HAND_SPEED = 3.6;                // m/s: the held point chases the finger no faster than this
const LEAN = 0.2;                      // how far a pinch leans toward the finger as it lifts
const GATHER = 0.35;                   // fingers gather the pinched patch to this fraction of its size

export const tightsCoverage = denier => 1 - Math.exp(-0.04 * denier);   // how much of the skin the knit hides
export const stretchedCoverage = (c, areaRatio) => c / Math.max(1, areaRatio);
export const grazingCoverage = (c, cosView) => 1 - Math.pow(1 - c, 1 / Math.max(cosView, 0.08));

const triArea = (p, a, b, c) => {
  const ux = p[b * 3] - p[a * 3], uy = p[b * 3 + 1] - p[a * 3 + 1], uz = p[b * 3 + 2] - p[a * 3 + 2];
  const vx = p[c * 3] - p[a * 3], vy = p[c * 3 + 1] - p[a * 3 + 1], vz = p[c * 3 + 2] - p[a * 3 + 2];
  return Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / 2;
};

export function buildTights(body, { thickness = 0.0016, topY = 0.99, stretchiness = 1, lift = null } = {}) {
  const N = body.segments, N1 = N + 1, No = body.outer, bp = body.positions, bn = body.normals;
  const particleOf = new Int32Array(body.positions.length / 3).fill(-1);
  const bodyVertex = [];
  const firstRing = body.legs.map(leg => {
    let r = 0;
    while (r < leg.ringCount && bp[((leg.ringStart + r) * N) * 3 + 1] > topY + 1e-9) r++;
    return r;
  });
  body.legs.forEach((leg, L) => {
    for (let r = firstRing[L]; r < leg.ringCount; r++) {
      for (let k = 0; k < N; k++) {
        const v = (leg.ringStart + r) * N + k;
        particleOf[v] = bodyVertex.length;
        bodyVertex.push(v);
      }
    }
  });
  const n = bodyVertex.length;
  const rest = new Float32Array(n * 3), restNormals = new Float32Array(n * 3);
  for (let p = 0; p < n; p++) {
    const v = bodyVertex[p], k = v % N;
    const wall = Math.abs(bp[v * 3]) < 1e-9 && k > No;           // hidden midline wall: stays put
    const off = wall ? 0 : thickness + (lift ? lift[v] : 0);      // `lift`: pass over the briefs
    for (let c = 0; c < 3; c++) {
      rest[p * 3 + c] = bp[v * 3 + c] + bn[v * 3 + c] * off;
      restNormals[p * 3 + c] = bn[v * 3 + c];
    }
  }

  // Knit edges: around each ring, down each column, and one diagonal per quad.
  const edges = [];
  body.legs.forEach((leg, L) => {
    for (let r = firstRing[L]; r < leg.ringCount; r++) {
      for (let k = 0; k < N; k++) {
        const v = (leg.ringStart + r) * N + k, k1 = (k + 1) % N;
        const a = particleOf[v], b = particleOf[(leg.ringStart + r) * N + k1];
        edges.push(a, b);
        if (r + 1 < leg.ringCount) {
          edges.push(a, particleOf[v + N], a, particleOf[(leg.ringStart + r + 1) * N + k1]);
        }
      }
    }
  });
  const seams = [];
  for (let i = 0; i < body.seamPairs.length; i += 2) {
    const a = particleOf[body.seamPairs[i]], b = particleOf[body.seamPairs[i + 1]];
    if (a >= 0 && b >= 0) seams.push(a, b);
  }

  // Faces (closed topology) for stretch and normals.
  const faceList = [];
  for (let i = 0; i < body.indices.length; i += 3) {
    const a = particleOf[body.indices[i]], b = particleOf[body.indices[i + 1]], c = particleOf[body.indices[i + 2]];
    if (a >= 0 && b >= 0 && c >= 0) faceList.push(a, b, c);
  }
  const faces = Uint32Array.from(faceList);
  const restArea = new Float32Array(faces.length / 3);
  for (let f = 0; f < restArea.length; f++) restArea[f] = triArea(rest, faces[f * 3], faces[f * 3 + 1], faces[f * 3 + 2]);
  const facesOf = buildIncidence(n, faces);

  // Render arrays: the body's render layout, limited to the tights' rings.
  const renderOf = new Int32Array(body.render.positions.length / 3).fill(-1);
  const toParticle = [];
  body.legs.forEach((leg, L) => {
    for (let r = firstRing[L]; r < leg.ringCount; r++) {
      for (let k = 0; k <= N; k++) {
        const bri = (leg.ringStart + r) * N1 + k;
        renderOf[bri] = toParticle.length;
        toParticle.push(particleOf[body.render.toClosed[bri]]);
      }
    }
  });
  const R = toParticle.length;
  const positions = new Float32Array(R * 3), normals = new Float32Array(R * 3), uvs = new Float32Array(R * 2), metric = new Float32Array(R * 2);
  const renderStretch = new Float32Array(R).fill(1);
  for (let rv = 0; rv < R; rv++) {
    const p = toParticle[rv];
    positions.set(rest.subarray(p * 3, p * 3 + 3), rv * 3);
    normals.set(restNormals.subarray(p * 3, p * 3 + 3), rv * 3);
  }
  for (let bri = 0; bri < renderOf.length; bri++) {
    if (renderOf[bri] < 0) continue;
    uvs.set(body.render.uvs.subarray(bri * 2, bri * 2 + 2), renderOf[bri] * 2);
    metric.set(body.render.metric.subarray(bri * 2, bri * 2 + 2), renderOf[bri] * 2);
  }
  const tris = [];
  for (let i = 0; i < body.render.indices.length; i += 3) {
    const a = renderOf[body.render.indices[i]], b = renderOf[body.render.indices[i + 1]], c = renderOf[body.render.indices[i + 2]];
    if (a >= 0 && b >= 0 && c >= 0) tris.push(a, b, c);
  }
  const rendersOf = buildIncidence(n, Uint32Array.from(toParticle), 1);

  const x = new Float32Array(rest), active = new Uint8Array(n);
  const t = {
    n, rest, x, active, restNormals, thickness,
    edges: Uint32Array.from(edges), seamPairs: Uint32Array.from(seams),
    faces, restArea, facesOf, rendersOf,
    bodyVertex: Uint32Array.from(bodyVertex),
    stretch: new Float32Array(n).fill(1),
    positions, normals, uvs, metric, indices: Uint32Array.from(tris), renderStretch,
    toParticle: Uint32Array.from(toParticle),
    maxPull: MAX_PULL * stretchiness, maxStrain: 1.5 * stretchiness,
    sim: null, pinch: null, renderDirty: false,
  };
  t.cloth = { n, rest, x, active };
  return t;
}

// For each particle, the items (faces of `per` corners, or render vertices) that use it.
function buildIncidence(n, items, per = 3) {
  const count = new Uint32Array(n + 1);
  for (let i = 0; i < items.length; i++) count[items[i] + 1]++;
  for (let i = 0; i < n; i++) count[i + 1] += count[i];
  const list = new Uint32Array(items.length), fill = count.slice(0, n);
  for (let i = 0; i < items.length; i++) list[fill[items[i]]++] = Math.floor(i / per);
  return { start: count, list };
}

function nearestParticle(t, p, among) {
  let best = -1, bd = Infinity;
  const consider = i => {
    const d = (t.x[i * 3] - p[0]) ** 2 + (t.x[i * 3 + 1] - p[1]) ** 2 + (t.x[i * 3 + 2] - p[2]) ** 2;
    if (d < bd) { bd = d; best = i; }
  };
  if (among) among.forEach(consider); else for (let i = 0; i < t.n; i++) consider(i);
  return best;
}

export function pinchTights(t, point) {
  if (t.sim) syncBack(t);
  const core = nearestParticle(t, point);
  if (core < 0) return;
  const cx = t.x[core * 3], cy = t.x[core * 3 + 1], cz = t.x[core * 3 + 2];
  const r2 = ACTIVE_RADIUS * ACTIVE_RADIUS;
  for (let i = 0; i < t.n; i++) {
    const d2 = (t.rest[i * 3] - cx) ** 2 + (t.rest[i * 3 + 1] - cy) ** 2 + (t.rest[i * 3 + 2] - cz) ** 2;
    if (d2 <= r2) t.active[i] = 1;
  }
  buildSim(t);
  const s = t.sim;
  const held = [], weights = [];
  for (let j = 0; j < s.ids.length; j++) {
    const i = s.ids[j];
    const d = Math.hypot(t.x[i * 3] - cx, t.x[i * 3 + 1] - cy, t.x[i * 3 + 2] - cz);
    if (d <= GRAB_RADIUS && s.cloth.w[j] > 0) {
      held.push(j);
      weights.push(d < GRAB_RADIUS / 2 ? 1 : Math.max(0.2, 1 - (d - GRAB_RADIUS / 2) / (GRAB_RADIUS / 2)));
    }
  }
  const anchor = [cx, cy, cz], normal = [...t.restNormals.subarray(core * 3, core * 3 + 3)];
  grab(s.cloth, Uint32Array.from(held), Float32Array.from(weights), anchor, { maxDist: t.maxPull * 1.02 });
  t.pinch = { anchor, normal, hand: [...anchor], wanted: [...anchor], off: Float32Array.from(s.cloth.grabbed.off) };
}

// Pinched tights come away from the leg: whichever way the finger moves, the fabric lifts
// off the skin, leaning toward the finger, and the pull gets stiffer toward its limit.
export function moveTightsPinch(t, target) {
  if (!t.pinch || !t.sim) return;
  const a = t.pinch.anchor, n = t.pinch.normal, d = [target[0] - a[0], target[1] - a[1], target[2] - a[2]];
  const len = Math.hypot(...d);
  if (!Number.isFinite(len)) return;
  if (len < 1e-9) { t.pinch.wanted = [...a]; return; }
  const dn = d[0] * n[0] + d[1] * n[1] + d[2] * n[2];
  const dir = [0, 1, 2].map(k => n[k] * len + (d[k] - n[k] * dn) * LEAN), dl = Math.hypot(...dir);
  const pull = t.maxPull * Math.tanh(len / t.maxPull);
  t.pinch.wanted = [0, 1, 2].map(k => a[k] + (dir[k] / dl) * pull);
}

export function releaseTights(t) {
  if (t.sim) releaseGrab(t.sim.cloth);
  t.pinch = null;
}

// Build a small cloth from the awake particles; the ones on its rim stay pinned at rest.
function buildSim(t) {
  const ids = [], local = new Int32Array(t.n).fill(-1);
  for (let i = 0; i < t.n; i++) if (t.active[i]) { local[i] = ids.length; ids.push(i); }
  const m = ids.length, rest = new Float32Array(m * 3), w = new Float32Array(m).fill(1);
  ids.forEach((i, j) => rest.set(t.rest.subarray(i * 3, i * 3 + 3), j * 3));
  const pairs = [];
  const E = t.edges;
  for (let e = 0; e < E.length; e += 2) {
    const a = local[E[e]], b = local[E[e + 1]];
    if (a >= 0 && b >= 0) pairs.push(a, b);
    else if (a >= 0) w[a] = 0;
    else if (b >= 0) w[b] = 0;
  }
  const seams = [];
  for (let e = 0; e < t.seamPairs.length; e += 2) {
    const a = local[t.seamPairs[e]], b = local[t.seamPairs[e + 1]];
    if (a >= 0 && b >= 0) seams.push(a, b);
  }
  const cloth = createCloth(rest, w);
  ids.forEach((i, j) => cloth.x.set(t.x.subarray(i * 3, i * 3 + 3), j * 3));
  addDistances(cloth, Uint32Array.from(pairs), EDGE_COMPLIANCE, t.maxStrain);
  addDistances(cloth, Uint32Array.from(seams), 0);
  setAttach(cloth, Uint32Array.from({ length: m }, (_, j) => j), ATTACH_COMPLIANCE);
  // Faces touching any awake particle, for stretch and normals.
  const touched = new Uint8Array(t.faces.length / 3);
  const faceIds = [];
  for (const i of ids) {
    for (let q = t.facesOf.start[i]; q < t.facesOf.start[i + 1]; q++) {
      const f = t.facesOf.list[q];
      if (!touched[f]) { touched[f] = 1; faceIds.push(f); }
    }
  }
  t.sim = { cloth, ids: Uint32Array.from(ids), local, faces: Uint32Array.from(faceIds) };
}

// Copy the small cloth back into the full tights.
function syncBack(t) {
  const { cloth, ids } = t.sim, cx = cloth.x, x = t.x;
  for (let j = 0; j < ids.length; j++) {
    const i = ids[j] * 3, p = j * 3;
    x[i] = cx[p]; x[i + 1] = cx[p + 1]; x[i + 2] = cx[p + 2];
  }
}

// Stretch (face area over rest area, averaged at each particle) and normals for the awake
// region, in one pass over its faces. Every face around an awake particle is in sim.faces.
function refresh(t) {
  const { ids, faces, local } = t.sim, m = ids.length, X = t.x, F = t.faces;
  const acc = t.sim.acc || (t.sim.acc = new Float64Array(m * 5));   // ratio sum, count, normal xyz
  acc.fill(0);
  for (let k = 0; k < faces.length; k++) {
    const f = faces[k], a = F[f * 3] * 3, b = F[f * 3 + 1] * 3, c = F[f * 3 + 2] * 3;
    const ux = X[b] - X[a], uy = X[b + 1] - X[a + 1], uz = X[b + 2] - X[a + 2];
    const vx = X[c] - X[a], vy = X[c + 1] - X[a + 1], vz = X[c + 2] - X[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const ratio = Math.sqrt(nx * nx + ny * ny + nz * nz) / 2 / (t.restArea[f] || 1e-12);
    for (let q = 0; q < 3; q++) {
      const j = local[F[f * 3 + q]];
      if (j < 0) continue;
      const o = j * 5;
      acc[o] += ratio; acc[o + 1]++; acc[o + 2] += nx; acc[o + 3] += ny; acc[o + 4] += nz;
    }
  }
  for (let j = 0; j < m; j++) {
    const i = ids[j], o = j * 5;
    const stretch = acc[o + 1] > 0 ? acc[o] / acc[o + 1] : 1;
    t.stretch[i] = stretch;
    const nx = acc[o + 2], ny = acc[o + 3], nz = acc[o + 4], len = Math.sqrt(nx * nx + ny * ny + nz * nz);
    for (let q = t.rendersOf.start[i]; q < t.rendersOf.start[i + 1]; q++) {
      const rv = t.rendersOf.list[q];
      t.positions[rv * 3] = X[i * 3]; t.positions[rv * 3 + 1] = X[i * 3 + 1]; t.positions[rv * 3 + 2] = X[i * 3 + 2];
      if (len > 1e-12) {
        t.normals[rv * 3] = nx / len; t.normals[rv * 3 + 1] = ny / len; t.normals[rv * 3 + 2] = nz / len;
      }
      t.renderStretch[rv] = stretch;
    }
  }
  t.renderDirty = true;
}

function sleep(t) {
  for (const i of t.sim.ids) {
    t.x.set(t.rest.subarray(i * 3, i * 3 + 3), i * 3);
    t.stretch[i] = 1;
    t.active[i] = 0;
    for (let q = t.rendersOf.start[i]; q < t.rendersOf.start[i + 1]; q++) {
      const rv = t.rendersOf.list[q];
      t.positions.set(t.rest.subarray(i * 3, i * 3 + 3), rv * 3);
      t.normals.set(t.restNormals.subarray(i * 3, i * 3 + 3), rv * 3);
      t.renderStretch[rv] = 1;
    }
  }
  t.sim = null;
  t.renderDirty = true;
}

// Skin-tight cloth can't sink below the skin where it rests: keep each particle on the outer
// side of its own resting tangent plane (cheap, and exact for the small lifts a pinch makes).
function keepOffSkin(t, c) {
  const ids = t.sim.ids, n = t.restNormals, r = t.rest;
  for (let j = 0; j < c.n; j++) {
    if (c.w[j] === 0) continue;
    const i = ids[j] * 3, p = j * 3;
    const d = (c.x[p] - r[i]) * n[i] + (c.x[p + 1] - r[i + 1]) * n[i + 1] + (c.x[p + 2] - r[i + 2]) * n[i + 2];
    if (d < 0) { c.x[p] -= d * n[i]; c.x[p + 1] -= d * n[i + 1]; c.x[p + 2] -= d * n[i + 2]; }
  }
}

export function stepTights(t, dt, body) {
  if (!t.sim) return false;
  const { cloth } = t.sim, p = t.pinch;
  if (p) {
    const dx = p.wanted[0] - p.hand[0], dy = p.wanted[1] - p.hand[1], dz = p.wanted[2] - p.hand[2];
    const len = Math.sqrt(dx * dx + dy * dy + dz * dz), most = HAND_SPEED * Math.min(dt, 1 / 30);
    const k = len > most ? most / len : 1;
    p.hand[0] += dx * k; p.hand[1] += dy * k; p.hand[2] += dz * k;
    setGrabTarget(cloth, p.hand);
    // As the fabric comes up between the fingers it gathers, so the tent rises to a point
    // instead of a flat disc that the fabric around it would fold under.
    const a = p.anchor, up = Math.hypot(p.hand[0] - a[0], p.hand[1] - a[1], p.hand[2] - a[2]);
    const shrink = 1 - (1 - GATHER) * smoothstep(0, 0.015, up), off = cloth.grabbed.off;
    for (let q = 0; q < off.length; q++) off[q] = p.off[q] * shrink;
  }
  t.sim.opts ||= { substeps: 4, strainPasses: 4, gravity: [0, 0, 0], damping: DAMPING, collide: c => keepOffSkin(t, c) };
  stepCloth(cloth, dt, t.sim.opts);
  syncBack(t);
  refresh(t);
  if (!t.pinch) {
    let worst = 0;
    for (let j = 0; j < cloth.n; j++) {
      worst = Math.max(worst, Math.hypot(cloth.x[j * 3] - cloth.rest[j * 3], cloth.x[j * 3 + 1] - cloth.rest[j * 3 + 1], cloth.x[j * 3 + 2] - cloth.rest[j * 3 + 2]));
    }
    if (worst < SLEEP) { sleep(t); return false; }
  }
  return true;
}
