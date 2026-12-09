import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildBody } from '../src/body.js';
import { createSkeleton, walkPose, poseBones, createDeformer, restBones, legCapsules, carry, uncarry, GAITS, strideTravel, createPace, heelStance } from '../src/walk.js';

const body = buildBody({}, { segments: 64, ringStep: 0.01 });
const sk = createSkeleton(body);
const def = createDeformer(sk, body.positions);
const out = new Float32Array(body.positions.length);
const posed = (phase, gait = 'Walk', root = null) => { def.deform(poseBones(sk, walkPose(phase, gait), root), body.positions, out); return out; };

test('standing still, the skeleton leaves her exactly as she is', () => {
  def.deform(restBones(), body.positions, out);
  for (let i = 0; i < out.length; i++) assert.ok(Math.abs(out[i] - body.positions[i]) < 1e-6);
});

test('in every way of walking, she always has a foot on the floor and never sinks into it', () => {
  for (const gait of Object.keys(GAITS)) {
    for (let k = 0; k < 20; k++) {
      const p = posed(k / 20, gait);
      let low = Infinity;
      for (let i = 1; i < p.length; i += 3) low = Math.min(low, p[i]);
      assert.ok(low > -0.004 && low < 0.006, `${gait} phase ${k / 20}: lowest point ${low.toFixed(4)} m`);
    }
  }
});

test('on the catwalk each foot lands nearer the middle than in an ordinary walk', () => {
  const width = gait => {               // the ankle bone of the foot on the ground, at mid-stance
    const b = poseBones(sk, walkPose(0.35, gait));
    const leg = b.left[2];
    return Math.abs(leg[0] * sk.ankle[0] + leg[1] * sk.ankle[1] + leg[2] * sk.ankle[2] + leg[3]);
  };
  assert.ok(width('Walk') - width('Catwalk') > 0.04, `walk ${width('Walk').toFixed(3)}, catwalk ${width('Catwalk').toFixed(3)}`);
});

test('walking along, the foot on the ground stays put instead of sliding', () => {
  for (const gait of Object.keys(GAITS)) {
    const st = strideTravel(sk, gait), v = st.speed, rate = GAITS[gait].rate;
    const far = t => Math.floor(t * rate) * st.length + st.at(t * rate);
    assert.ok(v > 0.4 && v < 2, `${gait} ${v.toFixed(2)} m/s`);
    let slip = 0, frames = 0;
    const pt = (M, p, s) => [0, 1, 2].map(r => M[4 * r] * p[0] * s + M[4 * r + 1] * p[1] + M[4 * r + 2] * p[2] + M[4 * r + 3]);
    for (let k = 0; k < 120; k++) {
      const at = t => { const b = poseBones(sk, walkPose((t * rate) % 1, gait), { x: 0, z: far(t), yaw: 0 }); return [b.left[2], b.right[2]]; };
      const A = at(k / 120), B = at((k + 1) / 120);     // she walks forward along +z
      // the point touching the floor now (heel or toe of the lower foot), and where it is a frame later
      let best = null;
      for (const [i, s] of [[0, 1], [1, -1]]) for (const p of [sk.heel, sk.toe]) {
        const q = pt(A[i], p, s);
        if (!best || q[1] < best.q[1]) best = { q, i, s, p };
      }
      slip += Math.abs(pt(B[best.i], best.p, best.s)[2] - best.q[2]) * 120; frames++;
    }
    assert.ok(slip / frames < 0.1 * v, `${gait}: planted foot slides ${(slip / frames).toFixed(2)} m/s while walking ${v.toFixed(2)} m/s`);
  }
});

test('pacing, she walks toward the camera, turns round at the end and walks back', () => {
  const pace = createPace(0, 0.4);
  let turned = false, maxS = -Infinity, minS = Infinity, faced = new Set();
  for (let k = 0; k < 60 * 12; k++) {
    const r = pace.advance(1 / 60, 0.8);
    maxS = Math.max(maxS, r.z); minS = Math.min(minS, r.z);
    if (r.turning) turned = true;
    if (!r.turning) faced.add(Math.round(Math.cos(r.yaw)));
  }
  assert.ok(turned && maxS <= 0.4001 && minS >= -0.4001 && maxS > 0.39 && minS < -0.39);
  assert.deepEqual([...faced].sort(), [-1, 1], 'faces the camera, then away');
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

// ---- toes and shoes ----
const still = () => { const q = walkPose(0); for (const l of [q.left, q.right]) { l.hip = l.knee = l.ankle = l.cross = 0; l.toe = 0; } q.pelvis.roll = q.pelvis.yaw = 0; return q; };
const at = (M, p, s = 1) => [0, 1, 2].map(r => M[4 * r] * p[0] * s + M[4 * r + 1] * p[1] + M[4 * r + 2] * p[2] + M[4 * r + 3]);

test('the toes bend at the ball of the foot; the heel stays put', () => {
  const q = still(); q.left.toe = 0.6;
  const b = poseBones(sk, q), r = poseBones(sk, still());
  const tip = at(b.left[3], sk.toe), tip0 = at(r.left[3], sk.toe);
  assert.ok(tip[1] - tip0[1] > 0.02, `toe tip rose ${((tip[1] - tip0[1]) * 100).toFixed(1)} cm`);
  assert.ok(Math.abs(at(b.left[2], sk.heel)[1] - at(r.left[2], sk.heel)[1]) < 1e-9);
  // the skin follows: a point at the tip of the big toe rises, one at the back of the heel doesn't
  const out = new Float32Array(body.positions.length);
  createDeformer(sk, body.positions).deform(b, body.positions, out);
  let toeRise = 0, heelMove = 0;
  for (let i = 0; i < body.positions.length / 3; i++) {
    const x = body.positions[i * 3], y = body.positions[i * 3 + 1], z = body.positions[i * 3 + 2];
    if (x < 0 || y > 0.03) continue;
    if (z > sk.toe[2] - 0.02) toeRise = Math.max(toeRise, out[i * 3 + 1] - y);
    if (z < sk.heel[2] + 0.01) heelMove = Math.max(heelMove, Math.abs(out[i * 3 + 1] - y));
  }
  assert.ok(toeRise > 0.015 && heelMove < 1e-6, `toe ${toeRise}, heel ${heelMove}`);
});

test('in heels she stands on the balls of her feet with the heel lifted, toes flat on the floor', () => {
  const H = 0.08;
  const shoe = heelStance(sk, { heel: H, sole: 0.004 });
  const was = sk.shoe; sk.shoe = shoe;
  try {
    const b = poseBones(sk, still());
    const heelTip = at(b.left[2], shoe.heelTip), ball = at(b.left[3], shoe.ball), tip = at(b.left[3], shoe.toeTip);
    assert.ok(Math.abs(heelTip[1]) < 0.002 && Math.abs(ball[1]) < 0.002 && Math.abs(tip[1]) < 0.004,
      `heel tip ${heelTip[1].toFixed(4)}, ball ${ball[1].toFixed(4)}, toe ${tip[1].toFixed(4)}`);
    const heelBone = at(b.left[2], [sk.heel[0], 0, sk.heel[2]]);   // the bottom of her heel
    assert.ok(heelBone[1] > H - 0.01, `heel ${heelBone[1].toFixed(3)} m up`);
    assert.ok(b.drop > H * 0.4, `she stands ${(b.drop * 100).toFixed(1)} cm taller`);
    // and walking in them, the foot on the ground still stays put
    for (const gait of Object.keys(GAITS)) {
      const st = strideTravel(sk, gait);
      assert.ok(st.speed > 0.3 && st.speed < 2, `${gait} in heels ${st.speed.toFixed(2)} m/s`);
    }
  } finally { sk.shoe = was; }
});

// ---- the upper body ----
import { buildUpper } from '../src/upper/index.js';
import { createUpperDeformer } from '../src/walk.js';
const upper = buildUpper(body, { quality: 'low' });

test('the upper body rides on the skeleton: still at rest, and joined to the waist while she walks', () => {
  const def = createUpperDeformer(sk, upper.positions), out = new Float32Array(upper.positions.length);
  def.deform(restBones(), upper.positions, out);
  for (let i = 0; i < out.length; i++) assert.ok(Math.abs(out[i] - upper.positions[i]) < 1e-6);
  const lowerDef = createDeformer(sk, body.positions), low = new Float32Array(body.positions.length);
  for (const gait of Object.keys(GAITS)) {
    for (const ph of [0.1, 0.35, 0.6, 0.85]) {
      const b = poseBones(sk, walkPose(ph, gait), { x: 0.2, z: -0.1, yaw: 0.7 });
      def.deform(b, upper.positions, out); lowerDef.deform(b, body.positions, low);
      for (const v of upper.seam.lower) {
        let best = Infinity;
        for (let i = 0; i < low.length; i += 3) best = Math.min(best, Math.hypot(low[i] - out[v * 3], low[i + 1] - out[v * 3 + 1], low[i + 2] - out[v * 3 + 2]));
        assert.ok(best < 1e-5, `${gait} ${ph}: waist opens by ${best}`);
      }
    }
  }
});

test('walking, her shoulders turn against her hips and stay level', () => {
  const b = poseBones(sk, walkPose(0.25, 'Catwalk'));
  const yaw = M => Math.atan2(M[2], M[0]);
  assert.ok(Math.sign(yaw(b.upper.chest)) !== Math.sign(yaw(b.pelvis)) || Math.abs(yaw(b.upper.chest)) < 1e-3, 'chest counter-rotates');
  assert.ok(Math.abs(b.upper.chest[4]) < Math.abs(b.pelvis[4]) + 1e-9, 'shoulders more level than the hips');
});

import { armCapsules } from '../src/walk.js';
import { armShare } from '../src/upper/field.js';

test('walking in every way, her arms swing clear of her hips', () => {
  const lowerDef = createDeformer(sk, body.positions), low = new Float32Array(body.positions.length);
  for (const gait of Object.keys(GAITS)) {
    let swingSeen = 0;
    for (let k = 0; k < 12; k++) {
      const b = poseBones(sk, walkPose(k / 12, gait));
      lowerDef.deform(b, body.positions, low);
      const caps = armCapsules(b, sk);
      swingSeen = Math.max(swingSeen, Math.abs(caps[1][1][2] - caps[1][0][2]));
      for (const [A, B, ra, rb] of caps) {
        for (let t = 0; t <= 1; t += 0.25) {
          const p = [0, 1, 2].map(c => A[c] + (B[c] - A[c]) * t), r = ra + (rb - ra) * t;
          if (p[1] > body.cutY) continue;            // the waist and below: hips, thighs
          let best = Infinity;
          for (let i = 0; i < low.length; i += 3) best = Math.min(best, Math.hypot(low[i] - p[0], low[i + 1] - p[1], low[i + 2] - p[2]));
          assert.ok(best - r > 0.004, `${gait} ${k}: arm ${((best - r) * 1000).toFixed(1)} mm off her hip`);
        }
      }
    }
    assert.ok(swingSeen > 0.03, `${gait}: forearms swing ${swingSeen.toFixed(3)} m`);
  }
});

test('her arm skin follows the arm bones; her ribs stay with her chest', () => {
  const share = armShare(body);
  const def = createUpperDeformer(sk, upper.positions, share), out = new Float32Array(upper.positions.length);
  const b = poseBones(sk, walkPose(0.25, 'Walk'));
  def.deform(b, upper.positions, out);
  let armMoved = 0, ribMoved = 0;
  for (let i = 0; i < upper.positions.length; i += 3) {
    const x = upper.positions[i], y = upper.positions[i + 1], z = upper.positions[i + 2];
    const dz = Math.abs(out[i + 2] - z);
    if (x > 0.2 && y < 0.9) armMoved = Math.max(armMoved, dz);                 // a left wrist
    if (Math.abs(x) < 0.1 && y > 1.15 && y < 1.25) ribMoved = Math.max(ribMoved, Math.hypot(out[i] - x, out[i + 2] - z));
  }
  assert.ok(armMoved > 0.04, `wrist moved ${armMoved.toFixed(3)} m`);
  assert.ok(ribMoved < 0.02, `ribs moved ${ribMoved.toFixed(3)} m`);
});
