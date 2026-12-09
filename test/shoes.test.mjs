import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildBody } from '../src/body.js';
import { createSkeleton, poseBones, createDeformer } from '../src/walk.js';
import { buildShoes, SHOE_STYLES } from '../src/shoes.js';

const body = buildBody({}, { segments: 64, ringStep: 0.01 });
const sk = createSkeleton(body);
const still = { left: { hip: 0, knee: 0, ankle: 0, toe: 0, cross: 0 }, right: { hip: 0, knee: 0, ankle: 0, toe: 0, cross: 0 }, pelvis: { roll: 0, yaw: 0, bob: 0 } };
const shoes = Object.fromEntries(SHOE_STYLES.map(s => [s, buildShoes(body, sk, s)]));
const parts = sh => ['upper', 'sole', 'heel', 'trim'].map(k => sh[k]).filter(Boolean);
function worn(style) {                    // every part of the pair, carried into her standing pose
  const sh = shoes[style];
  sk.shoe = sh.stance;
  const bones = poseBones(sk, still);
  const out = parts(sh).map(g => { const o = new Float32Array(g.positions.length); createDeformer(sk, g.positions).deform(bones, g.positions, o); return o; });
  const skin = new Float32Array(body.positions.length);
  createDeformer(sk, body.positions).deform(bones, body.positions, skin);
  sk.shoe = null;
  return { out, skin, bones };
}
const minY = arrs => Math.min(...arrs.map(a => { let m = Infinity; for (let i = 1; i < a.length; i += 3) m = Math.min(m, a[i]); return m; }));

test('there are heels, sneakers and ankle boots, all built cleanly', () => {
  assert.deepEqual(SHOE_STYLES, ['Heels', 'Sneakers', 'Ankle boots']);
  for (const s of SHOE_STYLES) {
    for (const g of parts(shoes[s])) {
      assert.ok(g.positions.length > 30 && g.positions.every(Number.isFinite) && g.normals.every(Number.isFinite), s);
      assert.ok(g.indices.every(i => i < g.positions.length / 3), s);
    }
  }
  assert.ok(shoes.Heels.heel && shoes['Ankle boots'].heel && !shoes.Sneakers.heel);
});

test('each pair stands on the floor: nothing sinks into it, nothing floats', () => {
  for (const s of SHOE_STYLES) {
    const low = minY(worn(s).out);
    assert.ok(low > -0.002 && low < 0.003, `${s}: lowest point ${low.toFixed(4)} m`);
  }
});

test('heels lift her heel well off the floor; sneakers just add their sole', () => {
  const heelUp = style => {
    const { skin } = worn(style);
    let low = Infinity;     // the bottom of her heel: skin at the back of the foot
    for (let i = 0; i < skin.length / 3; i++) {
      const x = body.positions[i * 3], y = body.positions[i * 3 + 1], z = body.positions[i * 3 + 2];
      if (x > 0 && y < 0.02 && z < sk.heel[2] + 0.02) low = Math.min(low, skin[i * 3 + 1]);
    }
    return low;
  };
  assert.ok(heelUp('Heels') > 0.07, `heels: ${heelUp('Heels').toFixed(3)} m`);
  assert.ok(heelUp('Ankle boots') > 0.035 && heelUp('Ankle boots') < 0.07, `boots: ${heelUp('Ankle boots').toFixed(3)} m`);
  assert.ok(heelUp('Sneakers') > 0.012 && heelUp('Sneakers') < 0.035, `sneakers: ${heelUp('Sneakers').toFixed(3)} m`);
});

test('the shoes cover her toes, and each stops where it should up the ankle', () => {
  const top = {};
  for (const s of SHOE_STYLES) {
    const u = shoes[s].upper.positions;
    // every skin point on the toes has the shoe close outside it
    for (let i = 0; i < body.positions.length / 3; i++) {
      const x = body.positions[i * 3], y = body.positions[i * 3 + 1], z = body.positions[i * 3 + 2];
      if (x < 0 || y > 0.03 || z < sk.toe[2] - 0.035) continue;
      let best = Infinity;
      for (let k = 0; k < u.length; k += 3) best = Math.min(best, Math.hypot(u[k] - x, u[k + 1] - y, u[k + 2] - z));
      assert.ok(best < 0.022, `${s}: toe point uncovered by ${best.toFixed(3)} m`);
    }
    let hi = 0;
    for (let k = 1; k < u.length; k += 3) hi = Math.max(hi, u[k]);
    top[s] = hi;
  }
  assert.ok(top.Heels < 0.075, `heels reach ${top.Heels.toFixed(3)} m`);
  assert.ok(top.Sneakers > 0.075 && top.Sneakers < 0.12, `sneakers reach ${top.Sneakers.toFixed(3)} m`);
  assert.ok(top['Ankle boots'] > 0.13, `boots reach ${top['Ankle boots'].toFixed(3)} m`);
});

test('the shoe sits outside the skin, never in it', () => {
  for (const s of SHOE_STYLES) {
    const g = shoes[s].upper;
    for (let i = 0; i < g.rest.length / 3; i++) {
      if (g.rest[i * 3 + 1] < 0.015) continue;          // down inside the sole
      const off = (g.positions[i * 3] - g.rest[i * 3]) * g.restNormals[i * 3] + (g.positions[i * 3 + 1] - g.rest[i * 3 + 1]) * g.restNormals[i * 3 + 1] + (g.positions[i * 3 + 2] - g.rest[i * 3 + 2]) * g.restNormals[i * 3 + 2];
      assert.ok(off > -shoes[s].offset * 0.6, `${s}: vertex ${i} sinks ${off}`);
    }
    assert.ok(shoes[s].offset >= 0.0018, s);
  }
});
