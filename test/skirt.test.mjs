import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildBody, pushOutside } from '../src/body.js';
import { readConfig } from '../src/config.js';
import { buildSkirt, grabSkirt, moveSkirtGrab, releaseSkirt, stepSkirt, hemPerimeter, waistPerimeter, hemProfile } from '../src/skirt.js';

const DT = 1 / 60;
const body = buildBody({}, { segments: 64, ringStep: 0.01 });

function hung(opts = {}) {
  const s = buildSkirt(body, opts);
  for (let f = 0; f < 120; f++) stepSkirt(s, DT, { body, time: f * DT });
  return s;
}
// The deepest any particle sits inside the body, in metres.
function worstPenetration(s) {
  const x = new Float32Array(s.cloth.x);
  let worst = 0;
  for (let i = 0; i < s.cloth.n; i++) {
    const before = [x[i * 3], x[i * 3 + 2]];
    if (pushOutside(body, x, i, 0)) worst = Math.max(worst, Math.hypot(x[i * 3] - before[0], x[i * 3 + 2] - before[1]));
  }
  return worst;
}
function worstStructuralStrain(s) {
  const { x, rest } = s.cloth, e = s.structural;
  let worst = 0;
  for (let k = 0; k < e.length; k += 2) {
    const i = e[k] * 3, j = e[k + 1] * 3;
    const l = Math.hypot(x[i] - x[j], x[i + 1] - x[j + 1], x[i + 2] - x[j + 2]);
    const r = Math.hypot(rest[i] - rest[j], rest[i + 1] - rest[j + 1], rest[i + 2] - rest[j + 2]);
    if (r > 1e-6) worst = Math.max(worst, l / r - 1);
  }
  return worst;
}
// A hem particle at the front of the left side, and the outward direction there.
function frontHem(s) {
  const first = (s.rows - 1) * s.columns;
  let best = first;
  for (let j = 0; j < s.columns; j++) {
    const i = first + j;
    if (s.cloth.x[i * 3 + 2] + 0.3 * s.cloth.x[i * 3] > s.cloth.x[best * 3 + 2] + 0.3 * s.cloth.x[best * 3]) best = i;
  }
  return best;
}

test('the skirt has one particle per pleat column per row', () => {
  const s = buildSkirt(body, { pleats: 16, perPleat: 6 });
  assert.equal(s.columns, 96);
  assert.equal(s.cloth.n, 96 * s.rows);
  assert.ok(s.rows >= 20);
});

test('the hem is wider than the waistband', () => {
  const s = buildSkirt(body);
  assert.ok(hemPerimeter(s) > waistPerimeter(s));
});

test('a hanging skirt settles and stays outside the body', () => {
  const s = buildSkirt(body);
  let before = null, moved = 0;
  for (let f = 0; f < 120; f++) {
    if (f === 110) before = new Float32Array(s.cloth.x);
    stepSkirt(s, DT, { body, time: f * DT });
  }
  for (let i = 0; i < s.cloth.x.length; i += 3) {
    moved = Math.max(moved, Math.hypot(s.cloth.x[i] - before[i], s.cloth.x[i + 1] - before[i + 1], s.cloth.x[i + 2] - before[i + 2]));
  }
  assert.ok(moved < 0.0005, `still moving ${moved}`);
  assert.ok(worstPenetration(s) <= 0.001, `inside the body by ${worstPenetration(s)}`);
});

test('pulling the hem out opens the pleats, and they fold back after release', () => {
  const s = hung();
  const rest = hemPerimeter(s);
  const i = frontHem(s);
  const from = [...s.cloth.x.subarray(i * 3, i * 3 + 3)];
  const out = [from[0], 0, from[2]], len = Math.hypot(...out), dir = out.map(v => v / len);
  grabSkirt(s, from);
  for (let f = 1; f <= 40; f++) {
    const d = 0.1 * Math.min(1, f / 15);
    moveSkirtGrab(s, from.map((v, k) => v + dir[k] * d));
    stepSkirt(s, DT, { body, time: f * DT });
  }
  assert.ok(hemPerimeter(s) > rest * 1.03, `perimeter ${hemPerimeter(s)} vs ${rest}`);
  releaseSkirt(s);
  for (let f = 0; f < 120; f++) stepSkirt(s, DT, { body, time: f * DT });
  assert.ok(Math.abs(hemPerimeter(s) - rest) <= rest * 0.01, `perimeter ${hemPerimeter(s)} vs ${rest}`);
});

test('a far target keeps the maths finite and the weave within 3%', () => {
  const s = hung();
  const i = frontHem(s);
  const from = [...s.cloth.x.subarray(i * 3, i * 3 + 3)];
  grabSkirt(s, from);
  for (let f = 0; f < 60; f++) {
    moveSkirtGrab(s, [from[0] + 2, from[1] - 2, from[2] + 2]);
    stepSkirt(s, DT, { body, time: f * DT });
  }
  assert.ok(s.cloth.x.every(Number.isFinite));
  assert.ok(worstStructuralStrain(s) <= 0.03 + 1e-3, `strain ${worstStructuralStrain(s)}`);
});

test('a target flicking 2 m every frame keeps the weave within 3%', () => {
  const s = hung();
  const i = frontHem(s);
  const from = [...s.cloth.x.subarray(i * 3, i * 3 + 3)];
  grabSkirt(s, from);
  for (let f = 0; f < 60; f++) {
    const k = f % 2 ? 2 : -2;
    moveSkirtGrab(s, [from[0] + k, from[1] + k, from[2] - k]);
    stepSkirt(s, DT, { body, time: f * DT });
  }
  assert.ok(s.cloth.x.every(Number.isFinite));
  assert.ok(worstStructuralStrain(s) <= 0.03 + 1e-3, `strain ${worstStructuralStrain(s)}`);
});

test('wind moves the skirt without pushing it into the body', () => {
  const s = hung();
  const start = new Float32Array(s.cloth.x);
  let moved = 0;
  for (let f = 0; f < 60; f++) {
    stepSkirt(s, DT, { body, windOn: true, windStrength: 1, time: 2 + f * DT });
    for (let i = 0; i < start.length; i += 3) {
      moved = Math.max(moved, Math.hypot(s.cloth.x[i] - start[i], s.cloth.x[i + 1] - start[i + 1], s.cloth.x[i + 2] - start[i + 2]));
    }
  }
  assert.ok(moved > 0.005, `moved ${moved}`);
  assert.ok(worstPenetration(s) <= 0.001, `inside the body by ${worstPenetration(s)}`);
});

const hemHeight = s => {
  const first = (s.rows - 1) * s.columns;
  let y = 0;
  for (let j = 0; j < s.columns; j++) y += s.cloth.x[(first + j) * 3 + 1];
  return y / s.columns;
};

const DRESS = { pleats: 26, length: 0.62, waistY: 1.05, perPleat: 4, fullness: 1.7, rowStep: 0.028, pleatMemory: 3e-4, drape: 3e-4 };

test('a full pleated dress has much more fabric at the hem than the mini skirt', () => {
  const mini = buildSkirt(body), dress = buildSkirt(body, DRESS);
  const fabric = s => s.uvs[(s.rows * (s.columns + 1) - 1) * 2];       // developed width at the hem
  assert.ok(fabric(dress) > fabric(mini) * 1.4, `${fabric(dress).toFixed(2)} m vs ${fabric(mini).toFixed(2)} m`);
  assert.equal(dress.columns, 104);
});

test('air from below balloons a full dress up and out, then it floats back down', () => {
  const s = hung(DRESS);
  const rest = hemHeight(s), restPerim = hemPerimeter(s);
  let highest = rest, widest = restPerim;
  for (let f = 0; f < 120; f++) {
    stepSkirt(s, DT, { body, windOn: true, windStrength: 1, time: 1.5 + f * DT });
    highest = Math.max(highest, hemHeight(s));
    widest = Math.max(widest, hemPerimeter(s));
  }
  assert.ok(highest - rest > 0.15, `hem rose ${(highest - rest).toFixed(3)} m`);
  assert.ok(widest > restPerim * 1.4, `hem widened to ${(widest / restPerim).toFixed(2)}x`);
  assert.ok(worstPenetration(s) <= 0.001, `inside the body by ${worstPenetration(s)}`);
  for (let f = 0; f < 240; f++) stepSkirt(s, DT, { body, time: 4 + f * DT });
  assert.ok(Math.abs(hemHeight(s) - rest) < 0.02, `hem ${(hemHeight(s) - rest).toFixed(3)} m from where it hung`);
});

test('render arrays follow the simulation and fold shading darkens inner folds', () => {
  const s = hung();
  for (let rv = 0; rv < s.toParticle.length; rv += 17) {
    const p = s.toParticle[rv];
    for (let k = 0; k < 3; k++) assert.equal(s.positions[rv * 3 + k], Math.fround(s.cloth.x[p * 3 + k]));   // GPU copy is single precision
  }
  const min = Math.min(...s.ao), max = Math.max(...s.ao);
  assert.ok(min < 0.9 && max <= 1 && min >= 0.4, `ao ${min}..${max}`);
});

test('the hem profile gives the hem height all the way round, and follows a lifted side', () => {
  const s = hung();
  const out = hemProfile(s, new Float32Array(16));
  const last = (s.rows - 1) * s.columns;
  let mean = 0;
  for (let j = 0; j < s.columns; j++) mean += s.cloth.x[(last + j) * 3 + 1] / s.columns;
  for (const h of out) assert.ok(Math.abs(h - mean) < 0.03, `hem ${h} vs ${mean}`);
  // lift the hem on her right side (+x) by 10 cm
  for (let j = 0; j < s.columns; j++) {
    const p = (last + j) * 3;
    if (s.cloth.x[p] > 0.05) s.cloth.x[p + 1] += 0.1;
  }
  const lifted = hemProfile(s, new Float32Array(16));
  assert.ok(lifted[0] > out[0] + 0.08, `right side ${out[0]} -> ${lifted[0]}`);
  assert.ok(Math.abs(lifted[8] - out[8]) < 0.01, `left side ${out[8]} -> ${lifted[8]}`);
});

test('the short skirt hangs cleanly, never inside her', () => {
  const s = hung({ length: readConfig().skirt.lengths.Short });
  assert.ok(worstPenetration(s) < 0.002, `inside the body by ${worstPenetration(s)}`);
});

// ---- walking ----
import { createSkeleton, walkPose, poseBones, legCapsules } from '../src/walk.js';
const sk = createSkeleton(body);
const poseAt = ph => { const bones = poseBones(sk, walkPose(ph)); return { pelvis: bones.pelvis, capsules: legCapsules(bones, sk), profileBelow: body.crotchY + 0.02 }; };
function insideCapsules(s, caps) {
  let worst = 0;
  const x = s.cloth.x;
  for (let i = 0; i < s.cloth.n; i++) {
    for (const [a, b, ra, rb] of caps) {
      const ab = [0, 1, 2].map(k => b[k] - a[k]), ap = [0, 1, 2].map(k => x[i * 3 + k] - a[k]);
      const h = Math.max(0, Math.min(1, (ap[0] * ab[0] + ap[1] * ab[1] + ap[2] * ab[2]) / (ab[0] ** 2 + ab[1] ** 2 + ab[2] ** 2)));
      const d = Math.hypot(...ap.map((v, k) => v - ab[k] * h));
      worst = Math.max(worst, ra + (rb - ra) * h - d);
    }
  }
  return worst;
}

test('walking, her thighs push the skirt along and never poke through it', () => {
  const s = hung({ length: 0.4 });
  let t = 0, worst = 0;
  const frontLeftHem = () => {
    const last = (s.rows - 1) * s.columns;
    let z = -Infinity;
    for (let j = 0; j < s.columns; j++) { const p = (last + j) * 3; if (s.cloth.x[p] > 0.03) z = Math.max(z, s.cloth.x[p + 2]); }
    return z;
  };
  const still = frontLeftHem();
  let reach = still;
  for (let f = 0; f < 150; f++) {
    const ph = (f * DT * 0.9) % 1, pose = poseAt(ph);
    stepSkirt(s, DT, { body, time: t += DT, pose });
    if (f > 30) worst = Math.max(worst, insideCapsules(s, pose.capsules));
    reach = Math.max(reach, frontLeftHem());
  }
  assert.ok(reach - still > 0.02, `hem swung ${((reach - still) * 100).toFixed(1)} cm forward`);
  assert.ok(worst < 0.004, `a leg pokes ${(worst * 1000).toFixed(1)} mm through`);
  assert.ok(s.cloth.x.every(Number.isFinite));
});

test('walking across the room and turning round, the skirt goes with her and stays on her hips', () => {
  const s = hung({ length: 0.3 });
  let t = 0;
  // she walks 0.4 m toward +x while turning to face +x, then stands there
  const at = f => {
    const u = Math.min(1, f / 120), root = { x: 0.4 * u, z: 0, yaw: (Math.PI / 2) * u };
    const bones = poseBones(sk, walkPose((f * DT * 0.9) % 1), root);
    return { pelvis: bones.pelvis, capsules: legCapsules(bones, sk), profileBelow: body.crotchY + 0.02 };
  };
  for (let f = 0; f < 240; f++) stepSkirt(s, DT, { body, time: t += DT, pose: at(f) });
  // back in her own frame, the fabric sits around her hips, not left behind or inside her
  const P = at(239).pelvis, x = s.cloth.x, local = new Float32Array(x.length);
  for (let i = 0; i < s.cloth.n; i++) {
    const ax = x[i * 3] - P[3], ay = x[i * 3 + 1] - P[7], az = x[i * 3 + 2] - P[11];
    local[i * 3] = P[0] * ax + P[4] * ay + P[8] * az;
    local[i * 3 + 1] = P[1] * ax + P[5] * ay + P[9] * az;
    local[i * 3 + 2] = P[2] * ax + P[6] * ay + P[10] * az;
  }
  let worst = 0, far = 0;
  for (let i = 0; i < s.cloth.n; i++) {
    const y = local[i * 3 + 1];
    if (y < body.crotchY + 0.03) continue;                   // only the part over her hips
    const before = [local[i * 3], local[i * 3 + 2]];
    if (pushOutside(body, local, i, 0)) worst = Math.max(worst, Math.hypot(local[i * 3] - before[0], local[i * 3 + 2] - before[1]));
    far = Math.max(far, Math.hypot(local[i * 3], local[i * 3 + 2]));
  }
  assert.ok(worst < 0.004, `inside her hips by ${(worst * 1000).toFixed(1)} mm`);
  assert.ok(far < 0.3, `fabric ${far.toFixed(2)} m from her middle`);
  const hem = hemProfile(s, new Float32Array(16));
  assert.ok(hem.every(y => y > body.crotchY - 0.1 && y < s.waistY), 'hem measured round where she is now');
});

test('from the front, even the short skirt covers her panties and the top of her tights', () => {
  const cfg = readConfig({});
  const panty = body.crotchY - 0.025;             // where the denser top of the tights ends, at the front (see the tights shader)
  for (const [name, length] of Object.entries(cfg.skirt.lengths)) {
    const s = hung({ length });
    const hem = hemProfile(s, new Float32Array(16));
    const front = hem[4];                            // the bin facing her front (angle +90°)
    assert.ok(front < panty - 0.015, `${name}: front hem at ${front.toFixed(3)} m, tights' top ends at ${panty.toFixed(3)} m`);
  }
});
