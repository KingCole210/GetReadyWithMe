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

// ---- feet and ankles ----
// Left-foot vertices (x > 0) below `top`, relative to the ankle centre (x right = outer side).
function footPoints(b, top = 0.2) {
  const P = b.positions, out = [], ax = b.landmarks.ankleX, R = b.legs[0].ringCount, n = R * b.segments;
  for (let v = 0; v < n; v++) if (P[v * 3 + 1] < top) out.push([P[v * 3] - ax, P[v * 3 + 1], P[v * 3 + 2]]);
  return out;
}
const foot = footPoints(body);
const tipZ = Math.max(...foot.map(p => p[2]));
const heelZ = Math.min(...foot.filter(p => p[1] < 0.05).map(p => p[2]));
// Highest point of the foot within a slice across it at depth z.
const topAt = z => Math.max(...foot.filter(p => Math.abs(p[2] - z) < 0.006).map(p => p[1]));

test('the foot is a woman\'s foot length, 22-25 cm heel to toe, with the heel behind the ankle', () => {
  assert.ok(tipZ - heelZ > 0.22 && tipZ - heelZ < 0.25, `length ${(tipZ - heelZ).toFixed(3)}`);
  assert.ok(heelZ < -0.045, `heel ${heelZ.toFixed(3)} m behind the ankle`);
});

test('the instep is high and the toes are low, not a flat-topped block', () => {
  assert.ok(topAt(0.03) > 0.058, `instep ${topAt(0.03).toFixed(3)}`);
  assert.ok(topAt(tipZ - 0.02) < 0.03, `toes ${topAt(tipZ - 0.02).toFixed(3)}`);
  assert.ok(topAt(0.03) - topAt(tipZ - 0.02) > 0.03);
});

test('the big toe reaches furthest and the toe line slopes back to the little toe', () => {
  const tip = foot.find(p => p[2] === tipZ);
  assert.ok(tip[0] < -0.01, `furthest point at x ${tip[0].toFixed(3)} (inner side is negative)`);
  const outerFront = Math.max(...foot.filter(p => p[0] > 0.03).map(p => p[2]));
  assert.ok(tipZ - outerFront > 0.025, `little-toe side ends ${(tipZ - outerFront).toFixed(3)} m behind the big toe`);
});

test('the inner arch lifts off the floor while the outer edge stays down', () => {
  const mid = foot.filter(p => Math.abs(p[2] - 0.07) < 0.008);
  const innerLow = Math.min(...mid.filter(p => p[0] < -0.02).map(p => p[1]));
  const outerLow = Math.min(...mid.filter(p => p[0] > 0.02).map(p => p[1]));
  assert.ok(innerLow > 0.008, `inner edge ${innerLow.toFixed(3)} m up`);
  assert.ok(outerLow < 0.004, `outer edge ${outerLow.toFixed(3)} m up`);
});

test('the ankle bones stand out, the inner one higher than the outer', () => {
  // Widest point of the ankle on each side, between 6 and 13 cm up.
  const ankle = footPoints(body, 0.14).filter(p => p[1] > 0.06 && Math.abs(p[2]) < 0.025);
  const inner = ankle.reduce((m, p) => (p[0] < m[0] ? p : m)), outer = ankle.reduce((m, p) => (p[0] > m[0] ? p : m));
  assert.ok(inner[1] > outer[1] + 0.01, `inner bone at ${inner[1].toFixed(3)} m, outer at ${outer[1].toFixed(3)} m`);
  const above = footPoints(body, 0.2).filter(p => Math.abs(p[1] - 0.15) < 0.006);
  const innerAbove = Math.min(...above.map(p => p[0])), outerAbove = Math.max(...above.map(p => p[0]));
  assert.ok(innerAbove - inner[0] > 0.004 && outer[0] - outerAbove > 0.004, 'both bones stand out from the leg above');
});

test('her bottom is rounded, not flat: the cheeks stand well behind the thighs, with a hollow between them', () => {
  const ring = y => {
    const p = leftRingAt(body, y), pts = [];
    for (let k = 0; k < p.length; k += 2) pts.push([p[k], p[k + 1]]);
    return pts;
  };
  const cheek = Math.min(...ring(0.85).filter(([x]) => x > 0.05 && x < 0.14).map(([, z]) => z));
  const middle = Math.min(...ring(0.85).filter(([x]) => x < 0.004).map(([, z]) => z));
  const thigh = Math.min(...ring(0.74).map(([, z]) => z));
  assert.ok(thigh - cheek > 0.025, `cheek ${((thigh - cheek) * 100).toFixed(1)} cm behind the thigh`);
  assert.ok(middle - cheek > 0.018, `hollow ${((middle - cheek) * 100).toFixed(1)} cm deep`);
});

test('a crease runs under each cheek where her bottom meets the thigh', () => {
  // Deepest point of the back of the left leg, a hand's width out from the middle, ring by ring.
  const r = body.rings[0], depth = [];
  for (let i = 0; i < r.y.length; i++) {
    if (r.y[i] < 0.74 || r.y[i] > 0.83) continue;
    let z = 0;
    for (let k = 0; k < N; k++) { const x = r.poly[(i * N + k) * 2]; if (x > 0.05 && x < 0.09) z = Math.min(z, r.poly[(i * N + k) * 2 + 1]); }
    depth.push([r.y[i], z]);
  }
  depth.sort((a, b) => a[0] - b[0]);
  // the surface dips in at the crease: some ring sits at least 4 mm shallower than its neighbours' average
  let best = 0;
  for (let i = 1; i + 1 < depth.length; i++) best = Math.max(best, depth[i][1] - (depth[i - 1][1] + depth[i + 1][1]) / 2);
  assert.ok(best > 0.004, `crease ${(best * 1000).toFixed(1)} mm deep`);
});
