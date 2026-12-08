import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildBody } from '../src/body.js';
import { createSkeleton, walkPose, poseBones, createDeformer, restBones, legCapsules, carry, uncarry } from '../src/walk.js';

const body = buildBody({}, { segments: 64, ringStep: 0.01 });
const sk = createSkeleton(body);
const def = createDeformer(sk, body.positions);
const out = new Float32Array(body.positions.length);
const posed = phase => { def.deform(poseBones(sk, walkPose(phase)), body.positions, out); return out; };

test('standing still, the skeleton leaves her exactly as she is', () => {
  def.deform(restBones(), body.positions, out);
  for (let i = 0; i < out.length; i++) assert.ok(Math.abs(out[i] - body.positions[i]) < 1e-6);
});

test('walking, she always has a foot on the floor and never sinks into it', () => {
  for (let k = 0; k < 20; k++) {
    const p = posed(k / 20);
    let low = Infinity;
    for (let i = 1; i < p.length; i += 3) low = Math.min(low, p[i]);
    assert.ok(low > -0.004 && low < 0.006, `phase ${k / 20}: lowest point ${low.toFixed(4)} m`);
  }
});

test('the feet take turns going forward', () => {
  // the tip of each big toe at rest
  const tip = side => { let best = -1; for (let i = 0; i < body.positions.length / 3; i++) if (Math.sign(body.positions[i * 3]) === side && (best < 0 || body.positions[i * 3 + 2] > body.positions[best * 3 + 2])) best = i; return best; };
  const L = tip(1), R = tip(-1);
  const a = posed(0.25), la = a[L * 3 + 2], ra = a[R * 3 + 2];
  const b = posed(0.75), lb = b[L * 3 + 2], rb = b[R * 3 + 2];
  assert.ok(la - ra > 0.15 && rb - lb > 0.15, `left ${la.toFixed(2)}/${lb.toFixed(2)}, right ${ra.toFixed(2)}/${rb.toFixed(2)}`);
});

test('the middle seam never opens and the skin never stretches to breaking', () => {
  for (const ph of [0, 0.2, 0.45, 0.7]) {
    const p = posed(ph);
    for (let s = 0; s < body.seamPairs.length; s += 2) {
      const a = body.seamPairs[s] * 3, b = body.seamPairs[s + 1] * 3;
      assert.ok(Math.hypot(p[a] - p[b], p[a + 1] - p[b + 1], p[a + 2] - p[b + 2]) < 1e-5);
    }
    let worst = 0;
    const I = body.indices, P = body.positions;
    for (let t = 0; t < I.length; t += 3) {
      for (let e = 0; e < 3; e++) {
        const u = I[t + e] * 3, v = I[t + (e + 1) % 3] * 3;
        const r = Math.hypot(P[u] - P[v], P[u + 1] - P[v + 1], P[u + 2] - P[v + 2]);
        if (r > 1e-6) worst = Math.max(worst, Math.hypot(p[u] - p[v], p[u + 1] - p[v + 1], p[u + 2] - p[v + 2]) / r);
      }
    }
    assert.ok(worst < 1.8, `phase ${ph}: an edge stretched ${worst.toFixed(2)}x`);
  }
});

test('a point carried into the pose comes back out again', () => {
  const bones = poseBones(sk, walkPose(0.3)), p = [0.1, 0.45, 0.05];
  const q = uncarry(bones, sk, p, carry(bones, sk, p));
  assert.ok(Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]) < 1e-9);
});

test('there is a thigh and a shin capsule for each leg, and they follow the stride', () => {
  const a = legCapsules(poseBones(sk, walkPose(0.25)), sk), b = legCapsules(poseBones(sk, walkPose(0.75)), sk);
  assert.equal(a.length, 4);
  assert.ok(a[0][1][2] - b[0][1][2] > 0.08, 'the left knee moves forward and back');
});
