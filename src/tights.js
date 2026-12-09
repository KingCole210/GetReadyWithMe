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
const HAND_SPEED = 7;                  // m/s: the held point chases the finger no faster than this
const TENSION_PASSES = 60;             // fabric-tension passes when fitting the tights
const LEAN = 0.2;                      // how far a pinch leans toward the finger as it lifts
const GATHER = 0.35;                   // fingers gather the pinched patch to this fraction of its size
// Ripping (when switched on): knit stretched past TEAR beyond its length breaks, the fabric on
// both sides of it is gone, and the hole sets off a ladder that runs along the leg.
const TEAR = 1.4;                      // strain at which a knit edge breaks (stretchiness 1)
const TEAR_AT = 1.1;                   // ...once the pinch is pulled past this share of its usual limit
const RIP_PULL = 1.6;                  // a pinch may pull this much further when the tights can rip
const RUN_STEP = 0.07;                 // seconds for a ladder to run one ring (about 14 cm/s)
const RUN_RINGS = [6, 18];             // how many rings a ladder runs (about 6-18 cm)
const BREAKS_PER_STEP = 3;             // a rip opens a few stitches at a time, not all at once
const RUN_LOW = 0.12, RUN_TOP_GAP = 0.035;   // ladders stop above the ankle and below the waistband

// Small seeded random numbers, so a given pair of tights always tears the same way.
function random(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const tightsCoverage = denier => 1 - Math.exp(-0.04 * denier);   // how much of the skin the knit hides
export const stretchedCoverage = (c, areaRatio) => c / Math.max(1, areaRatio);
// Sheer tights are knit denser over the hips (the panty) and at the toe: about 2.5x and 3x the
// leg's denier, within the range real tights use.
export const pantyCoverage = d => Math.min(0.97, tightsCoverage(d) + 0.05);   // a shade denser over the hips
export const toeCoverage = d => tightsCoverage(Math.min(90, Math.max(d * 3, 45)));
export const grazingCoverage = (c, cosView) => 1 - Math.pow(1 - c, 1 / Math.max(cosView, 0.08));

const triArea = (p, a, b, c) => {
  const ux = p[b * 3] - p[a * 3], uy = p[b * 3 + 1] - p[a * 3 + 1], uz = p[b * 3 + 2] - p[a * 3 + 2];
  const vx = p[c * 3] - p[a * 3], vy = p[c * 3 + 1] - p[a * 3 + 1], vz = p[c * 3 + 2] - p[a * 3 + 2];
  return Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / 2;
};

export function buildTights(body, { thickness = 0.0016, topY = 0.99, stretchiness = 1, lift = null, seed = 1 } = {}) {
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

  // Fabric tension, as for the briefs: each particle may lift straight out from where it rests
  // toward its neighbours' height, never below it, so the knit spans hollows (between the toes,
  // beside the Achilles, behind the knee) and lies flat on curves. The waistband grips.
  const spanned = new Float32Array(n);
  {
    const nbr = Array.from({ length: n }, () => []);
    const link = (a, b) => { nbr[a].push(b); nbr[b].push(a); };
    for (let e = 0; e < edges.length; e += 2) link(edges[e], edges[e + 1]);
    for (let e = 0; e < seams.length; e += 2) link(seams[e], seams[e + 1]);
    const fixed = new Uint8Array(n), base = Float32Array.from(rest);
    for (let p = 0; p < n; p++) {
      const v = bodyVertex[p], r = Math.floor(v / N) - (v >= body.legs[1].ringStart * N ? body.legs[1].ringStart : 0);
      const L = v >= body.legs[1].ringStart * N ? 1 : 0;
      if (r <= firstRing[L] + 1 || (Math.abs(bp[v * 3]) < 1e-9 && v % N > No)) fixed[p] = 1;
    }
    const next = new Float32Array(n);
    for (let it = 0; it < TENSION_PASSES; it++) {
      for (let p = 0; p < n; p++) {
        if (fixed[p]) { next[p] = spanned[p]; continue; }
        let pull = 0;
        for (const q of nbr[p]) {
          for (let c = 0; c < 3; c++) pull += (base[q * 3 + c] + restNormals[q * 3 + c] * spanned[q] - base[p * 3 + c]) * restNormals[p * 3 + c];
        }
        next[p] = Math.max(0, spanned[p] + 0.5 * (pull / nbr[p].length - spanned[p]));
      }
      spanned.set(next);
    }
    for (let p = 0; p < n; p++) for (let c = 0; c < 3; c++) rest[p * 3 + c] = base[p * 3 + c] + restNormals[p * 3 + c] * spanned[p];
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
  const drawNormals = new Float32Array(n * 3);          // normals of the fitted surface, for drawing
  for (let f = 0; f < faces.length; f += 3) {
    const a = faces[f] * 3, b = faces[f + 1] * 3, c = faces[f + 2] * 3;
    const ux = rest[b] - rest[a], uy = rest[b + 1] - rest[a + 1], uz = rest[b + 2] - rest[a + 2];
    const vx = rest[c] - rest[a], vy = rest[c + 1] - rest[a + 1], vz = rest[c + 2] - rest[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    for (const q of [a, b, c]) { drawNormals[q] += nx; drawNormals[q + 1] += ny; drawNormals[q + 2] += nz; }
  }
  for (let p = 0; p < n; p++) {
    const l = Math.hypot(drawNormals[p * 3], drawNormals[p * 3 + 1], drawNormals[p * 3 + 2]);
    for (let c = 0; c < 3; c++) drawNormals[p * 3 + c] = l > 1e-12 ? drawNormals[p * 3 + c] / l : restNormals[p * 3 + c];
  }
  const R = toParticle.length;
  const positions = new Float32Array(R * 3), normals = new Float32Array(R * 3), uvs = new Float32Array(R * 2), metric = new Float32Array(R * 2);
  const renderStretch = new Float32Array(R).fill(1);
  for (let rv = 0; rv < R; rv++) {
    const p = toParticle[rv];
    positions.set(rest.subarray(p * 3, p * 3 + 3), rv * 3);
    normals.set(drawNormals.subarray(p * 3, p * 3 + 3), rv * 3);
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
    n, rest, x, active, restNormals, drawNormals, spanned, thickness, topY,
    edges: Uint32Array.from(edges), seamPairs: Uint32Array.from(seams),
    faces, restArea, facesOf, rendersOf,
    bodyVertex: Uint32Array.from(bodyVertex),
    stretch: new Float32Array(n).fill(1),
    positions, normals, uvs, metric, indices: Uint32Array.from(tris), renderStretch,
    toParticle: Uint32Array.from(toParticle),
    basePull: MAX_PULL * stretchiness, maxPull: MAX_PULL * stretchiness, maxStrain: 1.5 * stretchiness,
    tearStrain: TEAR * stretchiness, rips: false,
    sim: null, pinch: null, renderDirty: false,
  };
  Object.assign(t, tearMap(t, body, particleOf, firstRing), { rand: random(seed) });
  t.cloth = { n, rest, x, active };
  return t;
}

// What tearing needs: which faces lie on each knit edge, which knit edges each face has, each
// face's partner in its quad and the quad's diagonal edge, and where each quad sits (leg, ring,
// column) so a ladder can run from quad to quad along the leg.
function tearMap(t, body, particleOf, firstRing) {
  const N = body.segments, R = body.legs[0].ringCount, n = t.n, E = t.edges.length / 2, F = t.faces.length / 3;
  const key = (a, b) => (a < b ? a * n + b : b * n + a);
  const edgeOf = new Map();
  for (let e = 0; e < E; e++) edgeOf.set(key(t.edges[e * 2], t.edges[e * 2 + 1]), e);
  const faceEdges = new Int32Array(F * 3).fill(-1), edgeFaces = new Int32Array(E * 2).fill(-1);
  for (let f = 0; f < F; f++) {
    for (let c = 0; c < 3; c++) {
      const e = edgeOf.get(key(t.faces[f * 3 + c], t.faces[f * 3 + (c + 1) % 3]));
      if (e === undefined) continue;
      faceEdges[f * 3 + c] = e;
      edgeFaces[e * 2 + (edgeFaces[e * 2] < 0 ? 0 : 1)] = f;
    }
  }
  // Faces come in quad pairs (2q, 2q + 1); the corners they don't share are the quad's diagonal.
  const quadDiag = new Int32Array(F >> 1).fill(-1), quadAt = new Map(), quadRing = new Int32Array(F >> 1);
  const ringOf = v => Math.floor(v / N) - (v >= R * N ? R : 0), legOf = v => (v >= R * N ? 1 : 0);
  for (let q = 0; q < F >> 1; q++) {
    const A = [0, 1, 2].map(c => t.faces[q * 6 + c]), B = [0, 1, 2].map(c => t.faces[q * 6 + 3 + c]);
    const a = A.find(v => !B.includes(v)), d = B.find(v => !A.includes(v));
    if (a === undefined || d === undefined) continue;
    const e = edgeOf.get(key(a, d));
    if (e !== undefined) quadDiag[q] = e;
    const v = t.bodyVertex[a];                     // the quad's corner at (ring, column)
    quadRing[q] = ringOf(v);
    quadAt.set((legOf(v) * R + ringOf(v)) * N + (v % N), q);
  }
  return {
    faceEdges, edgeFaces, quadDiag, quadAt, quadRing, ringsPerLeg: R, segments: N,
    broken: new Uint8Array(E), torn: new Uint8Array(F), laddered: new Uint8Array(F >> 1), runs: [], tornDirty: false,
  };
}

// Let the tights rip (or not). Ripping also lets a pinch pull further before it holds.
export function setTightsRips(t, on) {
  t.rips = !!on;
  t.maxPull = t.basePull * (t.rips ? RIP_PULL : 1);
}

// A new pair: every hole and ladder gone.
export function mendTights(t) {
  if (t.sim) { releaseGrab(t.sim.cloth); sleep(t); }
  t.pinch = null;
  t.broken.fill(0);
  t.torn.fill(0);
  t.laddered.fill(0);
  t.runs = [];
  t.tornDirty = true;
}

// How torn the fabric is at each render vertex: the share of the faces round it that are gone,
// boosted so a ladder one stitch wide still opens. The shader cuts the knit away above 0.5 and
// thickens it just below, which rounds the edges of a hole and clears stray bits inside it.
export function tornShade(t, out) {
  const { start, list } = t.facesOf;
  for (let i = 0; i < t.n; i++) {
    let gone = 0;
    for (let q = start[i]; q < start[i + 1]; q++) gone += t.torn[list[q]];
    const v = start[i + 1] > start[i] ? Math.min(1, (1.6 * gone) / (start[i + 1] - start[i])) : 0;
    for (let q = t.rendersOf.start[i]; q < t.rendersOf.start[i + 1]; q++) out[t.rendersOf.list[q]] = v;
  }
  return out;
}

// Where the ladders are, per render vertex: (u * on, on), with u the distance round the leg (in
// the knit's metric coordinates) of the middle of the laddered column and `on` whether a laddered
// quad touches the vertex. Dividing by `on` gives the shader the column's centre even part-way
// across a neighbouring quad, so the ladder is drawn as a thin stripe, not a quad-wide band.
export function ladderShade(t, out) {
  out.fill(0);
  const { start, list } = t.facesOf, rv0 = i => t.rendersOf.list[t.rendersOf.start[i]];
  for (let i = 0; i < t.n; i++) {
    let u = 0, count = 0;
    for (let q = start[i]; q < start[i + 1]; q++) {
      const quad = list[q] >> 1;
      if (!t.laddered[quad]) continue;
      let c = 0;
      for (let k = 0; k < 6; k++) c += t.metric[rv0(t.faces[quad * 6 + k]) * 2] / 6;
      u += c; count++;
    }
    if (!count) continue;
    for (let q = t.rendersOf.start[i]; q < t.rendersOf.start[i + 1]; q++) {
      const rv = t.rendersOf.list[q];
      out[rv * 2] = u / count; out[rv * 2 + 1] = 1;
    }
  }
  return out;
}

// The render triangles still there (render triangle f is face f).
export function liveIndices(t) {
  const out = new Uint32Array(t.indices.length - t.torn.reduce((s, v) => s + v, 0) * 3);
  let w = 0;
  for (let f = 0; f < t.torn.length; f++) {
    if (t.torn[f]) continue;
    out[w++] = t.indices[f * 3]; out[w++] = t.indices[f * 3 + 1]; out[w++] = t.indices[f * 3 + 2];
  }
  return out;
}

function breakEdge(t, e) {
  if (e < 0 || t.broken[e]) return;
  t.broken[e] = 1;
  const c = t.sim ? t.sim.constraintOf[e] : -1;
  if (c >= 0) { t.sim.cloth.dist.comp[c] = Infinity; t.sim.cloth.dist.max[c] = Infinity; }
  tearFace(t, t.edgeFaces[e * 2]);
  tearFace(t, t.edgeFaces[e * 2 + 1]);
}

// A torn face is gone; any knit edge left with no fabric on either side goes with it.
function tearFace(t, f) {
  if (f < 0 || t.torn[f]) return;
  t.torn[f] = 1;
  t.tornDirty = true;
  for (let c = 0; c < 3; c++) {
    const e = t.faceEdges[f * 3 + c];
    if (e < 0 || t.broken[e]) continue;
    const f0 = t.edgeFaces[e * 2], f1 = t.edgeFaces[e * 2 + 1];
    if ((f0 < 0 || t.torn[f0]) && (f1 < 0 || t.torn[f1])) breakEdge(t, e);
  }
  if (t.torn[f ^ 1]) breakEdge(t, t.quadDiag[f >> 1]);
}

// Pulled past where the knit would normally stop, the most stretched knit breaks and the hole
// grows while the pull goes on. Letting go of a torn pinch sets off a ladder or two.
function tearOverstretched(t) {
  const p = t.pinch, lifted = Math.hypot(p.hand[0] - p.anchor[0], p.hand[1] - p.anchor[1], p.hand[2] - p.anchor[2]);
  if (lifted < t.basePull * TEAR_AT) return;
  const { cloth, knit } = t.sim, { a, b, len } = cloth.dist, x = cloth.x, limit = 1 + t.tearStrain;
  const worst = [];                                                 // the most stretched few, [strain, c]
  for (let c = 0; c < knit.length; c++) {
    if (t.broken[knit[c]]) continue;
    const i = a[c] * 3, j = b[c] * 3;
    const strain = Math.hypot(x[i] - x[j], x[i + 1] - x[j + 1], x[i + 2] - x[j + 2]) / len[c];
    if (strain <= limit) continue;
    if (worst.length < BREAKS_PER_STEP) worst.push([strain, c]);
    else {
      let m = 0;
      for (let q = 1; q < worst.length; q++) if (worst[q][0] < worst[m][0]) m = q;
      if (strain > worst[m][0]) worst[m] = [strain, c];
    }
  }
  for (const [, c] of worst) {
    const e = knit[c];
    breakEdge(t, e);
    const f = Math.max(t.edgeFaces[e * 2], t.edgeFaces[e * 2 + 1]);
    if (p.firstQuad === undefined && f >= 0) p.firstQuad = f >> 1;   // where the hole began
  }
}

function startLadders(t, q) {
  const v = t.bodyVertex[t.faces[q * 6]];
  const N = t.segments, R = t.ringsPerLeg, leg = v >= R * N ? 1 : 0, k = v % N;
  const length = () => RUN_RINGS[0] + Math.floor(t.rand() * (RUN_RINGS[1] - RUN_RINGS[0] + 1));
  const dir = t.rand() < 0.5 ? 1 : -1;
  t.runs.push({ leg, k, ring: t.quadRing[q], dir, left: length(), timer: 0 });
  if (t.rand() < 0.5) t.runs.push({ leg, k, ring: t.quadRing[q], dir: -dir, left: length(), timer: 0 });
}

// Ladders run one ring at a time along their column, dropping its loops so only the crossing
// threads are left, until they've run their length or reach the ankle or the waistband.
function advanceRuns(t, dt) {
  const N = t.segments, R = t.ringsPerLeg;
  for (const run of t.runs) {
    run.timer += dt;
    while (run.left > 0 && run.timer >= RUN_STEP) {
      run.ring += run.dir;
      const q = t.quadAt.get((run.leg * R + run.ring) * N + run.k);
      const y = q === undefined ? -1 : t.rest[t.faces[q * 6] * 3 + 1];
      if (q === undefined || y < RUN_LOW || y > t.topY - RUN_TOP_GAP) { run.left = 0; break; }
      if ((t.torn[q * 2] && t.torn[q * 2 + 1]) || t.laddered[q]) continue;   // crossing a hole: no time, no length
      run.timer -= RUN_STEP;
      t.laddered[q] = 1;                    // this column's loops drop; the crossing threads stay
      breakEdge(t, t.quadDiag[q]);
      t.tornDirty = true;
      run.left--;
    }
  }
  t.runs = t.runs.filter(r => r.left > 0);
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
  if (t.pinch && t.pinch.firstQuad !== undefined) {
    dropLoosePieces(t);
    startLadders(t, t.pinch.firstQuad);
  }
  t.pinch = null;
}

// A piece torn right out falls away: any awake fabric no longer joined, through unbroken knit,
// to the pinned rim of the awake region (and so to the rest of the tights) is removed.
function dropLoosePieces(t) {
  if (!t.sim) return;
  const { cloth, ids, local } = t.sim, nbr = new Map();
  const link = (a, b) => { if (!nbr.has(a)) nbr.set(a, []); nbr.get(a).push(b); };
  for (let e = 0; e < t.edges.length / 2; e++) {
    if (t.broken[e]) continue;
    const a = t.edges[e * 2], b = t.edges[e * 2 + 1];
    if (local[a] >= 0 || local[b] >= 0) { link(a, b); link(b, a); }
  }
  for (let s2 = 0; s2 < t.seamPairs.length; s2 += 2) { link(t.seamPairs[s2], t.seamPairs[s2 + 1]); link(t.seamPairs[s2 + 1], t.seamPairs[s2]); }
  const joined = new Set(), stack = [];
  for (let j = 0; j < ids.length; j++) if (cloth.w[j] === 0) { joined.add(ids[j]); stack.push(ids[j]); }
  while (stack.length) for (const k of nbr.get(stack.pop()) || []) if (!joined.has(k) && local[k] >= 0) { joined.add(k); stack.push(k); }
  for (const i of ids) {
    if (joined.has(i)) continue;
    for (let q = t.facesOf.start[i]; q < t.facesOf.start[i + 1]; q++) tearFace(t, t.facesOf.list[q]);
  }
}

// Build a small cloth from the awake particles; the ones on its rim stay pinned at rest.
function buildSim(t) {
  const ids = [], local = new Int32Array(t.n).fill(-1);
  for (let i = 0; i < t.n; i++) if (t.active[i]) { local[i] = ids.length; ids.push(i); }
  const m = ids.length, rest = new Float32Array(m * 3), w = new Float32Array(m).fill(1);
  ids.forEach((i, j) => rest.set(t.rest.subarray(i * 3, i * 3 + 3), j * 3));
  const pairs = [], knit = [], constraintOf = new Int32Array(t.edges.length / 2).fill(-1);
  const E = t.edges;
  for (let e = 0; e < E.length; e += 2) {
    if (t.broken[e / 2]) continue;                                  // torn knit holds nothing
    const a = local[E[e]], b = local[E[e + 1]];
    if (a >= 0 && b >= 0) { constraintOf[e / 2] = knit.length; knit.push(e / 2); pairs.push(a, b); }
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
  t.sim = { cloth, ids: Uint32Array.from(ids), local, faces: Uint32Array.from(faceIds), knit: Int32Array.from(knit), constraintOf };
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
    const f = faces[k];
    if (t.torn[f]) continue;
    const a = F[f * 3] * 3, b = F[f * 3 + 1] * 3, c = F[f * 3 + 2] * 3;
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
      t.normals.set(t.drawNormals.subarray(i * 3, i * 3 + 3), rv * 3);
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
  if (t.runs.length) advanceRuns(t, dt);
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
  if (t.rips && t.pinch) tearOverstretched(t);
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
