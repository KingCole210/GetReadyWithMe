import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCloth, addDistances, setAttach, grab, setGrabTarget, releaseGrab, stepCloth } from '../src/cloth.js';

const DT = 1 / 60;

// A square grid in the XY plane at z = 0, with structural edges.
function grid(n, spacing) {
  const rest = new Float32Array(n * n * 3), pairs = [];
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const v = j * n + i;
    rest[v * 3] = (i - (n - 1) / 2) * spacing; rest[v * 3 + 1] = (j - (n - 1) / 2) * spacing;
    if (i < n - 1) pairs.push(v, v + 1);
    if (j < n - 1) pairs.push(v, v + n);
  }
  return { rest, pairs: new Uint32Array(pairs) };
}
const all = n => Uint32Array.from({ length: n }, (_, i) => i);
const maxDeviation = c => {
  let m = 0;
  for (let i = 0; i < c.n; i++) m = Math.max(m, Math.hypot(c.x[i * 3] - c.rest[i * 3], c.x[i * 3 + 1] - c.rest[i * 3 + 1], c.x[i * 3 + 2] - c.rest[i * 3 + 2]));
  return m;
};
function attachedGrid(n = 21, maxStrain = Infinity) {
  const g = grid(n, 0.01), c = createCloth(g.rest);
  addDistances(c, g.pairs, 1e-6, maxStrain);
  setAttach(c, all(c.n), 1e-4);
  return { c, pairs: g.pairs, centre: ((n - 1) / 2) * n + (n - 1) / 2 };
}
const ZERO_G = { gravity: [0, 0, 0] };

test('an attached grid without gravity stays still', () => {
  const { c } = attachedGrid(10);
  for (let f = 0; f < 120; f++) stepCloth(c, DT, ZERO_G);
  assert.ok(maxDeviation(c) < 1e-6);
});

test('zero-mass particles never move', () => {
  const g = grid(5, 0.02), w = new Float32Array(25).fill(1);
  w[24] = 0;
  const c = createCloth(g.rest, w);
  addDistances(c, g.pairs, 0);
  for (let f = 0; f < 60; f++) stepCloth(c, DT);
  assert.deepEqual([...c.x.subarray(72, 75)], [...g.rest.subarray(72, 75)]);
});

test('a hanging chain keeps its length', () => {
  const n = 21, rest = new Float32Array(n * 3), pairs = [];
  for (let i = 0; i < n; i++) { rest[i * 3] = i * 0.02; if (i) pairs.push(i - 1, i); }
  const w = new Float32Array(n).fill(1);
  w[0] = 0;
  const c = createCloth(rest, w);
  addDistances(c, new Uint32Array(pairs), 0);
  for (let f = 0; f < 300; f++) stepCloth(c, DT);
  let len = 0;
  for (let i = 1; i < n; i++) len += Math.hypot(c.x[i * 3] - c.x[i * 3 - 3], c.x[i * 3 + 1] - c.x[i * 3 - 2], c.x[i * 3 + 2] - c.x[i * 3 - 1]);
  assert.ok(Math.abs(len - 0.4) < 0.004, `length ${len}`);
  assert.ok(c.x[(n - 1) * 3 + 1] < -0.38, 'the chain should hang down');
});

test('a grabbed grid stretches toward the target and springs back after release', () => {
  const { c, centre } = attachedGrid();
  const a = [...c.rest.subarray(centre * 3, centre * 3 + 3)];
  grab(c, new Uint32Array([centre]), new Float32Array([1]), a);
  for (let f = 1; f <= 40; f++) {
    setGrabTarget(c, [a[0], a[1], a[2] + 0.05 * Math.min(1, f / 10)]);
    stepCloth(c, DT, ZERO_G);
  }
  assert.ok(c.x[centre * 3 + 2] - a[2] >= 0.04, `pulled ${c.x[centre * 3 + 2] - a[2]}`);
  releaseGrab(c);
  for (let f = 0; f < 30; f++) stepCloth(c, DT, ZERO_G);
  assert.ok(maxDeviation(c) < 0.002, `deviation ${maxDeviation(c)}`);
});

test('a far target cannot stretch any edge past its limit', () => {
  const { c, pairs, centre } = attachedGrid(21, 0.5);
  const a = [...c.rest.subarray(centre * 3, centre * 3 + 3)];
  grab(c, new Uint32Array([centre]), new Float32Array([1]), a);
  setGrabTarget(c, [a[0], a[1], a[2] + 1]);
  for (let f = 0; f < 60; f++) stepCloth(c, DT, ZERO_G);
  for (let e = 0; e < pairs.length; e += 2) {
    const i = pairs[e] * 3, j = pairs[e + 1] * 3;
    const len = Math.hypot(c.x[i] - c.x[j], c.x[i + 1] - c.x[j + 1], c.x[i + 2] - c.x[j + 2]);
    const rest = Math.hypot(c.rest[i] - c.rest[j], c.rest[i + 1] - c.rest[j + 1], c.rest[i + 2] - c.rest[j + 2]);
    assert.ok(len <= rest * 1.5 * 1.001, `edge ${e / 2} at ${(len / rest).toFixed(3)}x`);
  }
});

test('a target jumping 10 m every frame never blows the cloth up', () => {
  const { c, centre } = attachedGrid(21, 0.5);
  const a = [...c.rest.subarray(centre * 3, centre * 3 + 3)];
  grab(c, new Uint32Array([centre]), new Float32Array([1]), a);
  for (let f = 0; f < 120; f++) {
    const s = f % 2 ? 10 : -10;
    setGrabTarget(c, [a[0] + s, a[1] - s, a[2] + s]);
    stepCloth(c, DT, ZERO_G);
  }
  assert.ok(c.x.every(Number.isFinite));
  assert.ok(maxDeviation(c) < 2, `deviation ${maxDeviation(c)}`);
});

test('a collide callback keeps every particle outside a sphere', () => {
  const g = grid(15, 0.02), c = createCloth(g.rest);
  for (let i = 0; i < c.n; i++) {               // lay the grid flat above the sphere
    const x = g.rest[i * 3], y = g.rest[i * 3 + 1];
    c.x[i * 3] = c.rest[i * 3] = x; c.x[i * 3 + 1] = c.rest[i * 3 + 1] = 0.2; c.x[i * 3 + 2] = c.rest[i * 3 + 2] = y;
  }
  addDistances(c, g.pairs, 1e-7);
  const R = 0.1;
  const collide = cl => {
    for (let i = 0; i < cl.n; i++) {
      const x = cl.x[i * 3], y = cl.x[i * 3 + 1], z = cl.x[i * 3 + 2], d = Math.hypot(x, y, z);
      if (d < R) { cl.x[i * 3] = (x / d) * R; cl.x[i * 3 + 1] = (y / d) * R; cl.x[i * 3 + 2] = (z / d) * R; }
    }
  };
  for (let f = 0; f < 120; f++) stepCloth(c, DT, { collide });
  for (let i = 0; i < c.n; i++) assert.ok(Math.hypot(c.x[i * 3], c.x[i * 3 + 1], c.x[i * 3 + 2]) >= R - 1e-6);
});

test('a long frame is clamped to 1/30 s', () => {
  const c = createCloth(new Float32Array([0, 0, 0]));
  stepCloth(c, 1);
  assert.ok(Math.abs(c.v[1] + 9.81 / 30) < 0.05, `velocity ${c.v[1]}`);
});
