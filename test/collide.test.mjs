import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildBody, pushOutside } from '../src/body.js';

const body = buildBody({}, { segments: 64, ringStep: 0.01 });
const N = body.segments;
const MARGIN = 0.006;

// Ring r of the left leg as an array of [x, z] points, and its height.
function leftRing(r) {
  const p = body.rings[0].poly, pts = [];
  for (let k = 0; k < N; k++) pts.push([p[(r * N + k) * 2], p[(r * N + k) * 2 + 1]]);
  return { y: body.rings[0].y[r], pts };
}
function ringIndexAt(y) {
  const ys = body.rings[0].y;
  let best = 0;
  for (let i = 0; i < ys.length; i++) if (Math.abs(ys[i] - y) < Math.abs(ys[best] - y)) best = i;
  return best;
}
function distToPolygon(pts, x, z) {
  let best = Infinity;
  for (let k = 0; k < pts.length; k++) {
    const [ax, az] = pts[k], [bx, bz] = pts[(k + 1) % pts.length];
    const ex = bx - ax, ez = bz - az, len2 = ex * ex + ez * ez || 1e-12;
    const t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / len2));
    best = Math.min(best, Math.hypot(x - (ax + ex * t), z - (az + ez * t)));
  }
  return best;
}
function insidePolygon(pts, x, z) {
  let inside = false;
  for (let k = 0, j = pts.length - 1; k < pts.length; j = k++) {
    const [xi, zi] = pts[k], [xj, zj] = pts[j];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

test('a point on the knee axis ends on the surface plus the margin', () => {
  const r = ringIndexAt(0.48), ring = leftRing(r);
  let cx = 0, cz = 0;
  for (const [x, z] of ring.pts) { cx += x / N; cz += z / N; }
  const p = new Float32Array([cx, ring.y, cz]);
  assert.equal(pushOutside(body, p, 0, MARGIN), true);
  assert.ok(!insidePolygon(ring.pts, p[0], p[2]), 'still inside');
  const d = distToPolygon(ring.pts, p[0], p[2]);
  assert.ok(Math.abs(d - MARGIN) < 0.0005, `distance ${d}`);
});

test('a point far from the body is left alone', () => {
  const p = new Float32Array([0.6, 0.5, 0]);
  assert.equal(pushOutside(body, p, 0, MARGIN), false);
  assert.deepEqual([...p], [0.6, 0.5, 0].map(v => Math.fround(v)));
});

test('a point 5 mm inside the outer thigh moves out by 5 mm plus the margin', () => {
  const r = ringIndexAt(0.66), ring = leftRing(r);
  const [ox, oz] = ring.pts[Math.round(body.outer / 2)];
  const p = new Float32Array([ox - 0.005, ring.y, oz]);
  pushOutside(body, p, 0, MARGIN);
  const moved = Math.hypot(p[0] - (ox - 0.005), p[2] - oz);
  assert.ok(Math.abs(moved - (0.005 + MARGIN)) < 0.0005, `moved ${moved}`);
});

test('a point between the hips above the crotch is pushed out to the front or back', () => {
  const r = ringIndexAt(0.85), ring = leftRing(r);
  const p = new Float32Array([0, ring.y, 0]);
  assert.equal(pushOutside(body, p, 0, MARGIN), true);
  const mirrored = ring.pts.map(([x, z]) => [-x, z]);
  assert.ok(!insidePolygon(ring.pts, p[0] + 1e-6, p[2]) && !insidePolygon(mirrored, p[0] - 1e-6, p[2]), 'still inside the pelvis');
  const front = Math.max(...ring.pts.map(([, z]) => z)), back = Math.min(...ring.pts.map(([, z]) => z));
  assert.ok(p[2] >= front + MARGIN - 0.001 || p[2] <= back - MARGIN + 0.001, `z ${p[2]}`);
});

test('10 000 random queries finish in under 40 ms', () => {
  let seed = 3;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const pts = new Float32Array(30000);
  for (let i = 0; i < 10000; i++) {
    pts[i * 3] = (rand() - 0.5) * 0.6; pts[i * 3 + 1] = rand() * 1.2; pts[i * 3 + 2] = (rand() - 0.5) * 0.6;
  }
  pushOutside(body, new Float32Array([0.07, 0.5, 0]), 0, MARGIN);   // warm up
  const t0 = performance.now();
  for (let i = 0; i < 10000; i++) pushOutside(body, pts, i, MARGIN);
  const ms = performance.now() - t0;
  assert.ok(ms < 40, `${ms.toFixed(1)} ms`);
});
