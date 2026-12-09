import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildBody } from '../src/body.js';
import { buildUpper } from '../src/upper/index.js';
import { buildTop, TOP } from '../src/top.js';
import { armShare } from '../src/upper/field.js';

const body = buildBody({}, { segments: 48, ringStep: 0.012 });
const up = buildUpper(body, { quality: 'low' });
const top = buildTop(up, armShare(body));

test('the tank top covers her chest and back, from the hem to the neckline', () => {
  const P = top.positions;
  const near = (x, y, zSign) => {
    let best = Infinity;
    for (let i = 0; i < P.length; i += 3) if (Math.sign(P[i + 2]) === zSign) best = Math.min(best, Math.hypot(P[i] - x, P[i + 1] - y));
    return best;
  };
  for (const [x, y] of [[0, 1.2], [0.075, 1.228], [-0.075, 1.228], [0.1, 1.16], [0, 1.3]]) {
    assert.ok(near(x, y, 1) < 0.012, `front gap at ${x}, ${y}`);
    assert.ok(near(x, y, -1) < 0.012, `back gap at ${x}, ${y}`);
  }
  let lo = Infinity;
  for (let i = 1; i < P.length; i += 3) lo = Math.min(lo, P[i]);
  assert.ok(Math.abs(lo - TOP.hem) < 0.004, `hem at ${lo.toFixed(3)}`);
});

test('her arms, shoulders tips and neck stay bare', () => {
  const P = top.positions;
  for (let i = 0; i < P.length; i += 3) {
    const ax = Math.abs(P[i]), y = P[i + 1];
    const A = TOP.armholeShape;
    assert.ok(Math.hypot((ax - A.c[0]) / A.r[0], (y - A.c[1]) / A.r[1]) > 0.95, `fabric on the arm at ${ax.toFixed(3)}, ${y.toFixed(3)}`);
    assert.ok(y < 1.45, 'fabric up the neck');
    assert.ok(armShare(body)(P[i], y, P[i + 2]) < 0.6, `fabric on the arm at ${P[i].toFixed(3)}, ${y.toFixed(3)}`);
  }
});

test('it sits on the skin, never inside it', () => {
  for (let i = 0; i < top.rest.length / 3; i++) {
    const off = [0, 1, 2].reduce((s, c) => s + (top.positions[i * 3 + c] - top.rest[i * 3 + c]) * top.restNormals[i * 3 + c], 0);
    assert.ok(off > -1e-6);
  }
  assert.ok(top.trim.positions.length > 0, 'finished edges');
});
