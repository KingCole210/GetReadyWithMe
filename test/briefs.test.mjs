import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildBody } from '../src/body.js';
import { buildBriefs, BRIEFS_OFFSET } from '../src/briefs.js';

const body = buildBody({}, { segments: 64, ringStep: 0.01 });
const b = buildBriefs(body);
const n = b.positions.length / 3;
const at = (arr, i) => [arr[i * 3], arr[i * 3 + 1], arr[i * 3 + 2]];
const lifted = i => Math.hypot(...at(b.positions, i).map((v, c) => v - b.rest[i * 3 + c]));

test('the briefs are cut along a waistband and two leg openings, and stay inside those lines', () => {
  assert.deepEqual(b.loops.map(l => l.kind).sort(), ['leg', 'leg', 'waist']);
  for (let i = 0; i < n; i++) {
    const [x, y, z] = at(b.rest, i);
    assert.ok(y >= b.lines.leg(x, z) - 0.003 && y <= b.lines.waist(x, z) + 0.003, `vertex at ${[x, y, z].map(v => v.toFixed(3))}`);
  }
});

test('they are proper briefs, not a G-string: the back covers as much as the front', () => {
  let front = 0, back = 0;
  const p = b.positions, I = b.indices;
  for (let t = 0; t < I.length; t += 3) {
    const [a, c, d] = [I[t], I[t + 1], I[t + 2]].map(i => at(p, i));
    const u = a.map((v, k) => c[k] - v), w = a.map((v, k) => d[k] - v);
    const area = Math.hypot(u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]) / 2;
    if ((a[2] + c[2] + d[2]) / 3 < 0) back += area; else front += area;
  }
  assert.ok(back >= front * 0.9, `back ${back.toFixed(4)} m², front ${front.toFixed(4)} m²`);
  assert.ok(b.lines.leg(0.1, -0.08) < 0.82, 'the leg opening at the back sits low on her bottom');
});

test('the fabric spans the hollow between the buttocks instead of following it', () => {
  let cleft = 0, cheek = Infinity;
  for (let i = 0; i < n; i++) {
    const [x, y, z] = at(b.rest, i);
    if (z > 0 || y < 0.83 || y > 0.88) continue;
    if (Math.abs(x) < 0.004) cleft = Math.max(cleft, lifted(i));
    if (Math.abs(Math.abs(x) - 0.08) < 0.01) cheek = Math.min(cheek, lifted(i));
  }
  assert.ok(cleft > 0.003, `lifted ${(cleft * 1000).toFixed(1)} mm over the hollow`);
  assert.ok(cheek < 0.001, `lifted ${(cheek * 1000).toFixed(1)} mm on the cheek`);
});

test('the briefs never sink into the skin: nothing ends below where it rests, BRIEFS_OFFSET off the skin', () => {
  assert.ok(BRIEFS_OFFSET > 0.0005 && BRIEFS_OFFSET < 0.003);
  for (let i = 0; i < n; i++) {
    const p = at(b.positions, i), r = at(b.rest, i), nn = at(b.restNormals, i);
    const below = (r[0] - p[0]) * nn[0] + (r[1] - p[1]) * nn[1] + (r[2] - p[2]) * nn[2];
    assert.ok(below < 1e-6, `vertex ${i} is ${(below * 1000).toFixed(2)} mm below its resting place`);
  }
});

test('every edge has an elastic binding with real thickness', () => {
  const ringPoints = b.loops.reduce((s, l) => s + l.length, 0);
  assert.equal(b.edge.positions.length / 3, ringPoints * 8);
  assert.ok(b.edge.indices.length > 0);
});

test('the tights are told to sit higher over the briefs and nowhere else', () => {
  const P = body.positions;
  let overCleft = 0, atKnee = 0;
  for (let v = 0; v < b.lift.length; v++) {
    const x = P[v * 3], y = P[v * 3 + 1], z = P[v * 3 + 2];
    if (Math.abs(x) < 0.004 && z < 0 && y > 0.83 && y < 0.88) overCleft = Math.max(overCleft, b.lift[v]);
    if (y < 0.6) atKnee = Math.max(atKnee, b.lift[v]);
  }
  assert.ok(overCleft > 0.003, `lift over the hollow ${(overCleft * 1000).toFixed(1)} mm`);
  assert.equal(atKnee, 0);
});
