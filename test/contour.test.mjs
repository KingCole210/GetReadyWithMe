import { test } from 'node:test';
import assert from 'node:assert/strict';
import { surfaceNets, fieldNormals, clipBelow, zipLoops, openEdges } from '../src/upper/contour.js';

const sphere = (cx, cy, cz, r) => (x, y, z) => Math.hypot(x - cx, y - cy, z - cz) - r;
const capsuleY = (y0, y1, r) => (x, y, z) => Math.hypot(x, z, Math.max(0, y0 - y, y - y1)) - r;
function outward(positions, indices, centre, axisOnly = null) {
  let bad = 0;
  for (let t = 0; t < indices.length; t += 3) {
    const [a, b, c] = [indices[t] * 3, indices[t + 1] * 3, indices[t + 2] * 3], p = positions;
    const u = [p[b] - p[a], p[b + 1] - p[a + 1], p[b + 2] - p[a + 2]], v = [p[c] - p[a], p[c + 1] - p[a + 1], p[c + 2] - p[a + 2]];
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const m = [(p[a] + p[b] + p[c]) / 3 - centre[0], (p[a + 1] + p[b + 1] + p[c + 1]) / 3 - centre[1], (p[a + 2] + p[b + 2] + p[c + 2]) / 3 - centre[2]];
    if (axisOnly === 'y') m[1] = 0;
    if (n[0] * m[0] + n[1] * m[1] + n[2] * m[2] <= 0) bad++;
  }
  return bad;
}

test('surface nets: a closed sphere, every vertex on the surface, faces outward', () => {
  const d = sphere(0, 1.2, 0, 0.1), h = 0.004;
  const m = surfaceNets(d, { min: [-0.12, 1.08, -0.12], max: [0.12, 1.32, 0.12], h });
  assert.ok(m.indices.length > 3000);
  for (let i = 0; i < m.positions.length; i += 3) assert.ok(Math.abs(d(m.positions[i], m.positions[i + 1], m.positions[i + 2])) < h / 4);
  assert.equal(openEdges(m.indices).length, 0);
  assert.equal(outward(m.positions, m.indices, [0, 1.2, 0]), 0);
  const n = fieldNormals(d, m.positions, 1e-4);
  for (let i = 0; i < n.length; i += 3) {
    const r = [m.positions[i], m.positions[i + 1] - 1.2, m.positions[i + 2]], l = Math.hypot(...r);
    assert.ok((n[i] * r[0] + n[i + 1] * r[1] + n[i + 2] * r[2]) / l > 0.999);
  }
});

test('clipping a capsule at its middle leaves one loop, all at the clip height', () => {
  const d = capsuleY(1.0, 1.3, 0.06);
  const m = surfaceNets(d, { min: [-0.08, 0.92, -0.08], max: [0.08, 1.38, 0.08], h: 0.004 });
  const { mesh, loops } = clipBelow(m, 1.15);
  assert.equal(loops.length, 1);
  for (const v of loops[0]) assert.ok(Math.abs(mesh.positions[v * 3 + 1] - 1.15) < 1e-6);
  for (let i = 1; i < mesh.positions.length; i += 3) assert.ok(mesh.positions[i] > 1.15 - 1e-6);
  assert.equal(openEdges(mesh.indices).length, loops[0].length);
});

test('zipping two loops gives a clean strip facing outward', () => {
  const pos = [], A = [], B = [];
  for (let k = 0; k < 64; k++) { const a = (k / 64) * 2 * Math.PI; A.push(pos.length / 3); pos.push(0.1 * Math.cos(a), 1.0, 0.1 * Math.sin(a)); }
  for (let k = 0; k < 41; k++) { const a = (k / 41) * 2 * Math.PI + 0.03; B.push(pos.length / 3); pos.push(0.1 * Math.cos(a), 1.02, 0.1 * Math.sin(a)); }
  const positions = Float32Array.from(pos);
  for (const [a, b] of [[A, B], [A.slice().reverse(), B], [A, B.slice().reverse()]]) {
    const idx = zipLoops(positions, a, b);
    assert.equal(idx.length / 3, 64 + 41);
    const open = openEdges(idx);
    assert.equal(open.length, 64 + 41, 'only the two loops are open');
    assert.equal(outward(positions, idx, [0, 1.01, 0], 'y'), 0);
  }
});
