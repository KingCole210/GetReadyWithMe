import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildBody } from '../src/body.js';

const SHAPE = { hips: 1, thighs: 1, calves: 1, legLength: 1 };
const body = buildBody(SHAPE, { segments: 64, ringStep: 0.01 });
const N = body.segments;

function leftRingAt(b, y) {
  const r = b.rings[0];
  let best = 0;
  for (let i = 0; i < r.y.length; i++) if (Math.abs(r.y[i] - y) < Math.abs(r.y[best] - y)) best = i;
  return r.poly.subarray(best * b.segments * 2, (best + 1) * b.segments * 2);
}
function legWidthAt(b, y) {
  const p = leftRingAt(b, y);
  let lo = Infinity, hi = -Infinity;
  for (let k = 0; k < p.length; k += 2) { lo = Math.min(lo, p[k]); hi = Math.max(hi, p[k]); }
  return hi - lo;
}
function hipWidthAt(b, y) {
  const p = leftRingAt(b, y);
  let hi = -Infinity;
  for (let k = 0; k < p.length; k += 2) hi = Math.max(hi, p[k]);
  return 2 * hi;
}

test('all positions are finite', () => {
  assert.ok(body.positions.every(Number.isFinite));
  assert.ok(body.render.positions.every(Number.isFinite));
});

test('vertex counts follow the rings', () => {
  assert.equal(body.positions.length / 3, body.ringCount * N);
  assert.equal(body.render.positions.length / 3, body.ringCount * (N + 1));
  assert.equal(body.legs.length, 2);
  assert.equal(body.legs[0].ringCount + body.legs[1].ringCount, body.ringCount);
});

test('the right leg mirrors the left leg', () => {
  const R = body.legs[0].ringCount;
  const p = body.positions;
  for (let r = 0; r < R; r++) {
    for (let k = 0; k < N; k++) {
      const a = (r * N + k) * 3, b = ((r + R) * N + k) * 3;
      assert.ok(Math.abs(p[a] + p[b]) < 1e-6 && Math.abs(p[a + 1] - p[b + 1]) < 1e-6 && Math.abs(p[a + 2] - p[b + 2]) < 1e-6,
        `ring ${r} vertex ${k} is not mirrored`);
    }
  }
});

test('the top of the body is the cut at 1.10 m', () => {
  let max = -Infinity;
  for (let i = 1; i < body.positions.length; i += 3) max = Math.max(max, body.positions[i]);
  assert.ok(Math.abs(max - 1.1) < 1e-6, `max y ${max}`);
  assert.equal(body.cutY, 1.1);
});

test('the soles rest on the floor', () => {
  let min = Infinity;
  for (let i = 1; i < body.positions.length; i += 3) min = Math.min(min, body.positions[i]);
  assert.ok(min >= 0 && min <= 0.012, `min y ${min}`);
});

test('the hips are 0.36 m wide at 0.87 m', () => {
  const w = hipWidthAt(body, 0.87);
  assert.ok(Math.abs(w - 0.36) <= 0.36 * 0.05, `hip width ${w}`);
});

test('the knee is narrower than the thigh and the calf is wider than the ankle', () => {
  assert.ok(legWidthAt(body, 0.48) < legWidthAt(body, 0.70));
  assert.ok(legWidthAt(body, 0.36) > legWidthAt(body, 0.09));
});

test('seam pairs coincide', () => {
  assert.ok(body.seamPairs.length > 0);
  const p = body.positions;
  for (let i = 0; i < body.seamPairs.length; i += 2) {
    const a = body.seamPairs[i] * 3, b = body.seamPairs[i + 1] * 3;
    const d = Math.hypot(p[a] - p[b], p[a + 1] - p[b + 1], p[a + 2] - p[b + 2]);
    assert.ok(d < 1e-6, `pair ${i / 2} apart by ${d}`);
  }
});

test('normals are unit length', () => {
  const n = body.normals;
  for (let i = 0; i < n.length; i += 3) {
    const len = Math.hypot(n[i], n[i + 1], n[i + 2]);
    assert.ok(Math.abs(len - 1) < 1e-3, `normal ${i / 3} has length ${len}`);
  }
});

test('normals point away from each leg ring centre below the crotch', () => {
  const p = body.positions, n = body.normals;
  let good = 0, total = 0;
  for (const leg of body.legs) {
    for (let r = leg.ringStart; r < leg.ringStart + leg.ringCount; r++) {
      const y = p[(r * N) * 3 + 1];
      if (!(y > 0.15 && y < body.crotchY - 0.08)) continue;
      let cx = 0, cz = 0;
      for (let k = 0; k < N; k++) { cx += p[(r * N + k) * 3]; cz += p[(r * N + k) * 3 + 2]; }
      cx /= N; cz /= N;
      for (let k = 0; k < N; k++) {
        const i = (r * N + k) * 3;
        total++;
        if ((p[i] - cx) * n[i] + (p[i + 2] - cz) * n[i + 2] > 0) good++;
      }
    }
  }
  assert.ok(total > 1000);
  assert.ok(good / total > 0.98, `${good} of ${total} outward`);
});

test('longer legs raise the knee by the same share', () => {
  const tall = buildBody({ ...SHAPE, legLength: 1.1 }, { segments: 32, ringStep: 0.02 });
  assert.ok(Math.abs(tall.landmarks.knee - body.landmarks.knee * 1.1) <= body.landmarks.knee * 1.1 * 0.01);
});

test('the hips setting widens the hips', () => {
  const wide = buildBody({ ...SHAPE, hips: 1.1 }, { segments: 64, ringStep: 0.01 });
  const w = hipWidthAt(wide, wide.landmarks.hip);
  assert.ok(Math.abs(w - 0.396) <= 0.396 * 0.05, `hip width ${w}`);
});

test('metric texture coordinates measure metres round each ring and meet without a jump at the seam', () => {
  const N1 = N + 1, m = body.render.metric, p = body.render.positions;
  const r = body.legs[0].ringStart + 40;            // a thigh ring
  const around = [0];
  for (let k = 0; k < N; k++) {
    const a = (r * N1 + k) * 3, b = (r * N1 + k + 1) * 3;
    around.push(around[k] + Math.hypot(p[b] - p[a], p[b + 1] - p[a + 1], p[b + 2] - p[a + 2]));
  }
  const perim = around[N];
  // distance to the seam either way round, so both sides of the seam read 0
  assert.equal(m[(r * N1) * 2], 0);
  assert.ok(Math.abs(m[(r * N1 + N) * 2]) < 1e-6);
  for (let k = 0; k <= N; k++) assert.ok(Math.abs(m[(r * N1 + k) * 2] - Math.min(around[k], perim - around[k])) < perim * 0.01);
  assert.equal(m[(r * N1 + 5) * 2 + 1], body.render.uvs[(r * N1 + 5) * 2 + 1]);
});
