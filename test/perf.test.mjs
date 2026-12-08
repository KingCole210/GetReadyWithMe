import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildBody } from '../src/body.js';
import { buildTights, pinchTights, moveTightsPinch, stepTights } from '../src/tights.js';
import { buildSkirt, stepSkirt } from '../src/skirt.js';

const DT = 1 / 60;

// Typical cost of a frame: the median of five 30-frame batches, so a moment when the machine
// is busy with something else (other test files run alongside) doesn't count as slow code.
function msPerFrame(frame) {
  const batches = [];
  for (let b = 0; b < 5; b++) {
    const t0 = performance.now();
    for (let f = 0; f < 30; f++) frame(b * 30 + f);
    batches.push((performance.now() - t0) / 30);
  }
  return batches.sort((p, q) => p - q)[2];
}

test('a frame of skirt physics plus an active tights pinch typically takes under 4 ms', () => {
  const body = buildBody({}, { segments: 64, ringStep: 0.01 });
  const skirt = buildSkirt(body), tights = buildTights(body);
  let best = Infinity, from = null;
  for (let i = 0; i < tights.n; i++) {
    const d = Math.hypot(tights.rest[i * 3] - 0.2, tights.rest[i * 3 + 1] - 0.5, tights.rest[i * 3 + 2] - 0.05);
    if (d < best) { best = d; from = [...tights.rest.subarray(i * 3, i * 3 + 3)]; }
  }
  pinchTights(tights, from);
  for (let f = 0; f < 20; f++) { moveTightsPinch(tights, [from[0] + 0.04, from[1], from[2]]); stepSkirt(skirt, DT, { body, time: f * DT }); stepTights(tights, DT, body); }
  const ms = msPerFrame(f => {
    moveTightsPinch(tights, [from[0] + 0.05, from[1] + 0.01 * Math.sin(f / 9), from[2]]);
    stepSkirt(skirt, DT, { body, time: f * DT });
    stepTights(tights, DT, body);
  });
  assert.ok(ms < 4, `${ms.toFixed(2)} ms per frame`);
});

test('the phone dress with air from below typically takes under 4 ms a frame', () => {
  const body = buildBody({}, { segments: 48, ringStep: 0.012 });
  const dress = buildSkirt(body, { pleats: 26, length: 0.62, waistY: 1.05, perPleat: 4, fullness: 1.7, rowStep: 0.028, pleatMemory: 3e-4, drape: 3e-4 });
  for (let f = 0; f < 20; f++) stepSkirt(dress, DT, { body, windOn: true, time: f * DT });
  const ms = msPerFrame(f => stepSkirt(dress, DT, { body, windOn: true, time: (20 + f) * DT }));
  assert.ok(ms < 4, `${ms.toFixed(2)} ms per frame`);
});
