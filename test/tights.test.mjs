import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildBody } from '../src/body.js';
import {
  tightsCoverage, stretchedCoverage, grazingCoverage, pantyCoverage, toeCoverage,
  buildTights, pinchTights, moveTightsPinch, releaseTights, stepTights, MAX_PULL,
  setTightsRips, mendTights, liveIndices, tornShade, ladderShade,
} from '../src/tights.js';

const DT = 1 / 60;
const body = buildBody({}, { segments: 64, ringStep: 0.01 });

// The tights particle nearest a point.
function nearest(t, p) {
  let best = 0, bd = Infinity;
  for (let i = 0; i < t.cloth.n; i++) {
    const d = Math.hypot(t.cloth.rest[i * 3] - p[0], t.cloth.rest[i * 3 + 1] - p[1], t.cloth.rest[i * 3 + 2] - p[2]);
    if (d < bd) { bd = d; best = i; }
  }
  return best;
}
const restOf = (t, i) => [...t.cloth.rest.subarray(i * 3, i * 3 + 3)];
const posOf = (t, i) => [...t.cloth.x.subarray(i * 3, i * 3 + 3)];
const maxDeviation = t => {
  let m = 0;
  for (let i = 0; i < t.cloth.n; i++) m = Math.max(m, Math.hypot(...posOf(t, i).map((v, k) => v - t.cloth.rest[i * 3 + k])));
  return m;
};
// Front centre of the hips at about 0.90 m, and the outside of the left thigh at about 0.66 m.
function frontCentre(t) { return restOf(t, nearest(t, [0, 0.9, 0.2])); }
function outerThigh(t) { return restOf(t, nearest(t, [0.3, 0.66, 0.01])); }

function pull(t, from, dir, dist, frames = 30) {
  pinchTights(t, from);
  for (let f = 1; f <= frames; f++) {
    const s = dist * Math.min(1, f / 10);
    moveTightsPinch(t, from.map((v, k) => v + dir[k] * s));
    stepTights(t, DT, body);
  }
}

test('coverage follows denier: 10D is sheer, 80D nearly opaque', () => {
  assert.ok(Math.abs(tightsCoverage(10) - 0.330) < 0.005);
  assert.ok(Math.abs(tightsCoverage(20) - 0.551) < 0.005);
  assert.ok(Math.abs(tightsCoverage(80) - 0.959) < 0.005);
  for (let d = 5; d < 120; d += 5) assert.ok(tightsCoverage(d + 5) > tightsCoverage(d));
});

test('stretching halves the coverage of a doubled area', () => {
  assert.ok(Math.abs(stretchedCoverage(0.38, 2) - 0.19) < 1e-9);
  assert.equal(stretchedCoverage(0.38, 0.8), 0.38);
});

test('looking across the leg at a grazing angle sees more fabric', () => {
  assert.ok(Math.abs(grazingCoverage(0.38, 0.25) - 0.852) < 0.005);
  assert.ok(Math.abs(grazingCoverage(0.38, 1) - 0.38) < 1e-9);
});

test('the tights sit 1.6 mm off the skin, plus whatever they span over a hollow', () => {
  const t = buildTights(body);
  let checked = 0;
  for (let i = 0; i < t.cloth.n; i += 37) {
    const v = t.bodyVertex[i];
    if (Math.abs(body.positions[v * 3]) < 1e-9) continue;          // hidden midline wall
    const d = Math.hypot(...restOf(t, i).map((c, k) => c - body.positions[v * 3 + k])) - t.spanned[i];
    assert.ok(Math.abs(d - 0.0016) < 0.0003, `particle ${i} is ${d} m off`);
    checked++;
  }
  assert.ok(checked > 100);
});

test('the tights stop at their waistband', () => {
  const t = buildTights(body, { topY: 0.99 });
  let max = -Infinity;
  for (let i = 1; i < t.cloth.rest.length; i += 3) max = Math.max(max, t.cloth.rest[i]);
  assert.ok(max <= 0.995, `top at ${max}`);
});

test('a pinch at the front centre wakes particles on both legs', () => {
  const t = buildTights(body);
  pinchTights(t, frontCentre(t));
  let left = 0, right = 0;
  for (let i = 0; i < t.cloth.n; i++) {
    if (!t.cloth.active[i]) continue;
    if (t.cloth.rest[i * 3] > 0.001) left++;
    if (t.cloth.rest[i * 3] < -0.001) right++;
  }
  assert.ok(left > 50 && right > 50, `left ${left}, right ${right}`);
});

test('pulling the front centre 6 cm keeps the two halves joined', () => {
  const t = buildTights(body);
  pull(t, frontCentre(t), [0, 0, 1], 0.06);
  const p = t.seamPairs;
  for (let k = 0; k < p.length; k += 2) {
    const d = Math.hypot(...posOf(t, p[k]).map((v, c) => v - t.cloth.x[p[k + 1] * 3 + c]));
    assert.ok(d < 0.001, `seam pair ${k / 2} apart by ${d}`);
  }
});

test('a far target is held to the pull limit and never breaks the maths', () => {
  const t = buildTights(body);
  const from = outerThigh(t);
  pull(t, from, [1, 0, 0], 2);
  assert.ok(t.cloth.x.every(Number.isFinite));
  const i = nearest(t, from);
  const moved = Math.hypot(...posOf(t, i).map((v, k) => v - from[k]));
  assert.ok(moved <= MAX_PULL * 1.05, `moved ${moved}`);
});

test('a target flicking 2 m every frame stays calm', () => {
  const t = buildTights(body);
  const from = outerThigh(t);
  pinchTights(t, from);
  for (let f = 0; f < 60; f++) {
    const s = f % 2 ? 2 : -2;
    moveTightsPinch(t, [from[0] + s, from[1] + s, from[2] - s]);
    stepTights(t, DT, body);
  }
  assert.ok(t.cloth.x.every(Number.isFinite));
  assert.ok(maxDeviation(t) <= MAX_PULL * 1.1, `deviation ${maxDeviation(t)}`);
});

test('a 6 cm pull stretches the fabric near the pinch and nowhere far away', () => {
  const t = buildTights(body);
  const from = outerThigh(t);
  pull(t, from, [1, 0, 0], 0.06);
  // the fingers gather the fabric they hold, so the stretch is in the tent round them
  let near = 0;
  for (let j = 0; j < t.cloth.n; j++) {
    const d = Math.hypot(...restOf(t, j).map((v, k) => v - from[k]));
    if (d < 0.03) near = Math.max(near, t.stretch[j]);
    if (d > 0.2) assert.ok(Math.abs(t.stretch[j] - 1) <= 0.01, `stretch ${t.stretch[j]} at ${d.toFixed(2)} m`);
  }
  assert.ok(near > 1.2, `stretch round the pinch ${near}`);
});

test('after release the tights spring back and go to sleep', () => {
  const t = buildTights(body);
  const from = outerThigh(t);
  pull(t, from, [1, 0, 0], 0.06);
  releaseTights(t);
  for (let f = 0; f < 30; f++) stepTights(t, DT, body);
  assert.ok(maxDeviation(t) < 0.002, `deviation ${maxDeviation(t)}`);
  let asleep = false;
  for (let f = 30; f < 90 && !asleep; f++) asleep = !stepTights(t, DT, body);
  assert.ok(asleep, 'still moving after 1.5 s');
  assert.equal(t.stretch.every(s => Math.abs(s - 1) < 1e-6), true);
});

test('render positions follow the simulation', () => {
  const t = buildTights(body);
  const from = outerThigh(t);
  pull(t, from, [1, 0, 0], 0.06);
  const i = nearest(t, from);
  let found = false;
  for (let r = 0; r < t.toParticle.length; r++) {
    if (t.toParticle[r] !== i) continue;
    found = true;
    for (let k = 0; k < 3; k++) assert.equal(t.positions[r * 3 + k], t.cloth.x[i * 3 + k]);
  }
  assert.ok(found);
});

test('tights carry the body metric texture coordinates for the knit', () => {
  const t = buildTights(body);
  assert.equal(t.metric.length, t.uvs.length);
  assert.ok(t.metric.some(v => v > 0.3), 'ring arc lengths in metres');
});

// Directions along the skin at a particle: round the leg, and up it.
function tangents(t, i) {
  const n = [...t.restNormals.subarray(i * 3, i * 3 + 3)];
  const u = [n[2], 0, -n[0]], ul = Math.hypot(...u);
  const uu = u.map(v => v / ul);
  const vv = [n[1] * uu[2] - n[2] * uu[1], n[2] * uu[0] - n[0] * uu[2], n[0] * uu[1] - n[1] * uu[0]];
  return { n, u: uu, v: vv };
}
// Faces of the awake region whose normal has turned more than 90° from where it rests.
function foldedFaces(t) {
  let folded = 0;
  const cross = (p, a, b, c) => {
    const ux = p[b * 3] - p[a * 3], uy = p[b * 3 + 1] - p[a * 3 + 1], uz = p[b * 3 + 2] - p[a * 3 + 2];
    const vx = p[c * 3] - p[a * 3], vy = p[c * 3 + 1] - p[a * 3 + 1], vz = p[c * 3 + 2] - p[a * 3 + 2];
    return [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
  };
  for (const f of t.sim.faces) {
    const a = t.faces[f * 3], b = t.faces[f * 3 + 1], c = t.faces[f * 3 + 2];
    const now = cross(t.x, a, b, c), rest = cross(t.rest, a, b, c);
    if (now[0] * rest[0] + now[1] * rest[1] + now[2] * rest[2] <= 0) folded++;
  }
  return folded;
}
const thighFront = t => restOf(t, nearest(t, [0.09, 0.5, 0.3]));

test('a sideways pull lifts the fabric away from the leg instead of sliding it over the skin', () => {
  const t = buildTights(body);
  const from = thighFront(t), i = nearest(t, from), { n, u } = tangents(t, i);
  pull(t, from, u, 0.06, 40);
  const p = posOf(t, i), lift = (p[0] - from[0]) * n[0] + (p[1] - from[1]) * n[1] + (p[2] - from[2]) * n[2];
  assert.ok(lift > 0.03, `lifted ${lift.toFixed(3)} m off the leg`);
});

test('pulling in any direction never folds the fabric over on itself', () => {
  for (const at of ['thigh', 'outer']) {
    for (let k = 0; k < 8; k++) {
      const t = buildTights(body);
      const from = at === 'thigh' ? thighFront(t) : outerThigh(t), { u, v } = tangents(t, nearest(t, from));
      const a = (k / 8) * 2 * Math.PI, dir = u.map((x, c) => x * Math.cos(a) + v[c] * Math.sin(a));
      pull(t, from, dir, 0.08, 40);
      assert.equal(foldedFaces(t), 0, `${at}, pulling at ${k * 45}°`);
    }
  }
});


// ---- ripping ----
const tornCount = t => t.torn.reduce((s, v) => s + v, 0);
// Height range covered by torn faces.
function tornSpan(t) {
  let lo = Infinity, hi = -Infinity;
  for (let f = 0; f < t.torn.length; f++) {
    if (!t.torn[f]) continue;
    const y = (t.rest[t.faces[f * 3] * 3 + 1] + t.rest[t.faces[f * 3 + 1] * 3 + 1] + t.rest[t.faces[f * 3 + 2] * 3 + 1]) / 3;
    lo = Math.min(lo, y); hi = Math.max(hi, y);
  }
  return [lo, hi];
}

test('render triangle f is drawn from the corners of face f', () => {
  const t = buildTights(body);
  for (let f = 0; f < t.faces.length / 3; f++) {
    for (let c = 0; c < 3; c++) assert.equal(t.toParticle[t.indices[f * 3 + c]], t.faces[f * 3 + c]);
  }
});

test('with ripping off, even a hard pull never tears', () => {
  const t = buildTights(body);
  pull(t, outerThigh(t), [1, 0, 0], 0.3, 40);
  assert.equal(tornCount(t), 0);
});

test('with ripping on, a gentle 3 cm pull stretches without tearing', () => {
  const t = buildTights(body);
  setTightsRips(t, true);
  pull(t, outerThigh(t), [1, 0, 0], 0.03, 40);
  assert.equal(tornCount(t), 0);
});

test('with ripping on, a hard pull tears a hole that stays after letting go', () => {
  const t = buildTights(body, { seed: 1 });
  setTightsRips(t, true);
  pull(t, outerThigh(t), [1, 0, 0], 0.3, 40);
  assert.ok(tornCount(t) > 0, 'nothing tore');
  assert.ok(t.x.every(Number.isFinite));
  releaseTights(t);
  for (let f = 0; f < 150; f++) stepTights(t, DT, body);
  assert.ok(tornCount(t) > 0, 'the hole closed up');
  assert.equal(liveIndices(t).length, t.indices.length - tornCount(t) * 3);
});

// Height range covered by laddered quads.
function ladderSpan(t) {
  let lo = Infinity, hi = -Infinity;
  for (let q = 0; q < t.laddered.length; q++) {
    if (!t.laddered[q]) continue;
    const y = t.rest[t.faces[q * 6] * 3 + 1];
    lo = Math.min(lo, y); hi = Math.max(hi, y);
  }
  return [lo, hi];
}

test('letting go of a torn pinch sets off a ladder that runs along the leg, then stops', () => {
  const t = buildTights(body, { seed: 3 });
  setTightsRips(t, true);
  const from = outerThigh(t);
  pinchTights(t, from);
  for (let f = 1; f <= 60 && tornCount(t) === 0; f++) {
    moveTightsPinch(t, [from[0] + 0.3 * Math.min(1, f / 10), from[1], from[2]]);
    stepTights(t, DT, body);
  }
  releaseTights(t);
  for (let f = 0; f < 240; f++) stepTights(t, DT, body);
  const [lo, hi] = ladderSpan(t);
  assert.ok(hi - lo >= 0.05, `ladder from ${lo.toFixed(3)} to ${hi.toFixed(3)} m`);
  assert.equal(t.runs.length, 0, 'the ladder is still running after 4 s');
  assert.ok(hi < t.topY - 0.025, 'it ran into the waistband');
  // drawn as a thin stripe down the middle of its column
  const shade = ladderShade(t, new Float32Array(t.toParticle.length * 2));
  assert.ok(shade.some((v, i) => i % 2 === 1 && v === 1));
});

test('a new pair mends every tear', () => {
  const t = buildTights(body, { seed: 1 });
  setTightsRips(t, true);
  pull(t, outerThigh(t), [1, 0, 0], 0.3, 40);
  releaseTights(t);
  mendTights(t);
  assert.equal(tornCount(t), 0);
  assert.equal(t.broken.reduce((s, v) => s + v, 0), 0);
  assert.equal(t.runs.length, 0);
  assert.equal(t.laddered.reduce((s, v) => s + v, 0), 0);
  assert.equal(liveIndices(t).length, t.indices.length);
});

test('round a hole the knit fades to its edge, so holes have soft, rounded edges and no stray bits', () => {
  const t = buildTights(body, { seed: 1 });
  setTightsRips(t, true);
  const from = outerThigh(t);
  pull(t, from, [1, 0, 0], 0.3, 40);
  const shade = tornShade(t, new Float32Array(t.toParticle.length));
  let edge = 0, inside = 0, far = 0;
  for (let rv = 0; rv < shade.length; rv++) {
    const p = t.toParticle[rv], d = Math.hypot(...[0, 1, 2].map(c => t.rest[p * 3 + c] - from[c]));
    if (shade[rv] > 0 && shade[rv] < 1) edge++;
    if (shade[rv] === 1) inside++;
    if (d > 0.2) far = Math.max(far, shade[rv]);
  }
  assert.ok(edge > 0 && inside > 0, `${edge} edge and ${inside} inside vertices`);
  assert.equal(far, 0);
  mendTights(t);
  assert.ok(tornShade(t, shade).every(v => v === 0));
});

test('a piece torn right out does not hang in the hole after letting go', () => {
  const t = buildTights(body, { seed: 1 });
  setTightsRips(t, true);
  pull(t, outerThigh(t), [1, 0, 0], 0.3, 60);
  releaseTights(t);
  for (let f = 0; f < 120; f++) stepTights(t, DT, body);
  // everything still drawn must hang together with the rest of the tights through unbroken knit
  const nbr = Array.from({ length: t.n }, () => []);
  for (let e = 0; e < t.edges.length / 2; e++) {
    if (t.broken[e]) continue;
    nbr[t.edges[e * 2]].push(t.edges[e * 2 + 1]); nbr[t.edges[e * 2 + 1]].push(t.edges[e * 2]);
  }
  for (let s2 = 0; s2 < t.seamPairs.length; s2 += 2) { nbr[t.seamPairs[s2]].push(t.seamPairs[s2 + 1]); nbr[t.seamPairs[s2 + 1]].push(t.seamPairs[s2]); }
  const seen = new Uint8Array(t.n), stack = [0];
  seen[0] = 1;
  while (stack.length) for (const j of nbr[stack.pop()]) if (!seen[j]) { seen[j] = 1; stack.push(j); }
  let loose = 0;
  for (let f = 0; f < t.torn.length; f++) {
    if (!t.torn[f] && !seen[t.faces[f * 3]] && !seen[t.faces[f * 3 + 1]] && !seen[t.faces[f * 3 + 2]]) loose++;
  }
  assert.equal(loose, 0, `${loose} loose faces left in the hole`);
});

test('one even pair of tights: the top over the hips only a shade denser than the leg; a denser toe', () => {
  for (const d of [10, 20, 40]) {
    const extra = pantyCoverage(d) - tightsCoverage(d);
    assert.ok(extra > 0.015 && extra < 0.09, `${d}D panty ${pantyCoverage(d).toFixed(2)} vs leg ${tightsCoverage(d).toFixed(2)}`);
    assert.ok(toeCoverage(d) > tightsCoverage(d) + 0.08, `${d}D toe ${toeCoverage(d).toFixed(2)}`);
  }
  for (const d of [10, 20, 40, 80]) assert.ok(pantyCoverage(d) <= 0.97 && toeCoverage(d) < 0.98);
  assert.ok(pantyCoverage(10) < pantyCoverage(40), 'thicker tights, thicker top');
});

test('the tights stretch across hollows (between the toes, beside the Achilles) but lie flat on curves', () => {
  const t = buildTights(body);
  let toes = 0, ankle = 0, shin = 0;
  for (let i = 0; i < t.n; i++) {
    const [x, y, z] = restOf(t, i), h = t.spanned[i];
    if (x > 0 && y < 0.03 && z > 0.12) toes = Math.max(toes, h);
    if (x > 0 && y > 0.07 && y < 0.12 && z < -0.03) ankle = Math.max(ankle, h);
    if (x > 0 && y > 0.3 && y < 0.4 && z > 0.03) shin = Math.max(shin, h);
  }
  assert.ok(toes > 0.0015, `between the toes ${(toes * 1000).toFixed(1)} mm`);
  assert.ok(ankle > 0.001, `beside the Achilles ${(ankle * 1000).toFixed(1)} mm`);
  assert.ok(shin < 0.0005, `on the shin ${(shin * 1000).toFixed(1)} mm`);
});
