import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildBody } from '../src/body.js';
import {
  tightsCoverage, stretchedCoverage, grazingCoverage,
  buildTights, pinchTights, moveTightsPinch, releaseTights, stepTights, MAX_PULL,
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

test('the tights sit 1.6 mm off the skin', () => {
  const t = buildTights(body);
  let checked = 0;
  for (let i = 0; i < t.cloth.n; i += 37) {
    const v = t.bodyVertex[i];
    if (Math.abs(body.positions[v * 3]) < 1e-9) continue;          // hidden midline wall
    const d = Math.hypot(...restOf(t, i).map((c, k) => c - body.positions[v * 3 + k]));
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
  const i = nearest(t, from);
  assert.ok(t.stretch[i] > 1.2, `stretch at the pinch ${t.stretch[i]}`);
  for (let j = 0; j < t.cloth.n; j++) {
    const d = Math.hypot(...restOf(t, j).map((v, k) => v - from[k]));
    if (d > 0.2) assert.ok(Math.abs(t.stretch[j] - 1) <= 0.01, `stretch ${t.stretch[j]} at ${d.toFixed(2)} m`);
  }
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
