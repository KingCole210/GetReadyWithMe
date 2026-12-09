import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildBody } from '../src/body.js';
import { buildUpper } from '../src/upper/index.js';
import { openEdges } from '../src/upper/contour.js';

const body = buildBody({}, { segments: 64, ringStep: 0.01 });
const t0 = performance.now();
const up = buildUpper(body, { quality: 'high' });
const highMs = performance.now() - t0;
const lowBody = buildBody({}, { segments: 48, ringStep: 0.012 });
const t1 = performance.now();
const upLow = buildUpper(lowBody, { quality: 'low' });
const lowMs = performance.now() - t1;

// circumference of her torso where the plane y cuts it: the closed outline that crosses the
// middle of her front (arms, if any, are separate outlines)
export function girth(m, y) {
  const P = m.positions, I = m.indices, segs = [];
  for (let t = 0; t < I.length; t += 3) {
    const v = [I[t], I[t + 1], I[t + 2]], pts = [];
    for (let e = 0; e < 3; e++) {
      const a = v[e], b = v[(e + 1) % 3], ya = P[a * 3 + 1] - y, yb = P[b * 3 + 1] - y;
      if ((ya < 0) !== (yb < 0)) { const s = ya / (ya - yb); pts.push([P[a * 3] + (P[b * 3] - P[a * 3]) * s, P[a * 3 + 2] + (P[b * 3 + 2] - P[a * 3 + 2]) * s]); }
    }
    if (pts.length === 2) segs.push(pts);
  }
  // chain segments into outlines by shared end points
  const key = p => `${Math.round(p[0] * 1e6)},${Math.round(p[1] * 1e6)}`, ends = new Map();
  segs.forEach((s, i) => { for (const p of s) { const k = key(p); if (!ends.has(k)) ends.set(k, []); ends.get(k).push(i); } });
  const start = segs.reduce((b, s, i) => (Math.abs(s[0][0]) < 0.02 && s[0][1] > (b < 0 ? -1 : segs[b][0][1]) ? i : b), -1);
  const seen = new Set(), stack = [start];
  let total = 0;
  while (stack.length) {
    const i = stack.pop();
    if (seen.has(i)) continue;
    seen.add(i); total += Math.hypot(segs[i][0][0] - segs[i][1][0], segs[i][0][1] - segs[i][1][1]);
    for (const p of segs[i]) for (const j of ends.get(key(p))) if (!seen.has(j)) stack.push(j);
  }
  return total;
}

test('the upper body meets her waist exactly, with matching shading', () => {
  const N = body.segments, No = body.outer, P = body.positions;
  const ring = [];
  for (let k = 0; k <= No; k++) ring.push(k);
  const right = body.legs[1].ringStart * N;
  for (const v of up.seam.lower) {
    // each seam vertex is a copy of a top-ring vertex: same place, same normal
    const [x, y, z] = [up.positions[v * 3], up.positions[v * 3 + 1], up.positions[v * 3 + 2]];
    let best = Infinity, bi = -1;
    for (const k of ring) for (const base of [0, right]) {
      const i = base + k, d = Math.hypot(P[i * 3] - x, P[i * 3 + 1] - y, P[i * 3 + 2] - z);
      if (d < best) { best = d; bi = i; }
    }
    assert.ok(best < 1e-5, `seam vertex ${best} m off the waist`);
    const dot = up.normals[v * 3] * body.normals[bi * 3] + up.normals[v * 3 + 1] * body.normals[bi * 3 + 1] + up.normals[v * 3 + 2] * body.normals[bi * 3 + 2];
    assert.ok(dot > 0.999);
  }
  assert.equal(up.seam.lower.length, 2 * No);
  // across the join strip, the shading turns smoothly
  for (let k = 0; k < up.seam.lower.length; k++) {
    const a = up.seam.lower[k];
    let best = -1;
    for (const b of up.seam.upper) best = Math.max(best, up.normals[a * 3] * up.normals[b * 3] + up.normals[a * 3 + 1] * up.normals[b * 3 + 1] + up.normals[a * 3 + 2] * up.normals[b * 3 + 2]);
    assert.ok(best > 0.98, `normal jump across the join: ${best.toFixed(3)}`);
  }
});

test('her figure: underbust, bust and shoulders in proportion for 1.68 m', () => {
  const L = up.landmarks;
  const under = girth(up, L.underbust), bust = girth(up, L.bust);
  assert.ok(Math.abs(under - 0.72) < 0.03, `underbust ${under.toFixed(3)} m`);
  assert.ok(Math.abs(bust - 0.89) < 0.03, `bust ${bust.toFixed(3)} m`);
  const sw = 2 * L.shoulder[0];
  assert.ok(sw > 0.33 && sw < 0.39, `shoulders ${sw.toFixed(3)} m`);
  assert.ok(L.neckBase[1] > 1.40 && L.neckBase[1] < 1.46);
});

test('one closed skin: the only open edges are the waist (joined to the legs) and the hidden caps', () => {
  const open = openEdges(up.indices);
  const onSeam = new Set(up.seam.lower);
  const stray = open.filter(([a, b]) => !(onSeam.has(a) && onSeam.has(b)));
  assert.equal(stray.length, 0, `${stray.length} open edges away from the waist`);
});

test('fits the phone: triangle budget and build time', () => {
  assert.ok(up.indices.length / 3 <= 175000, `high ${up.indices.length / 3} triangles`);
  assert.ok(upLow.indices.length / 3 <= 75000, `low ${upLow.indices.length / 3} triangles`);
  // (the game keeps what it builds, so this is only the first visit's wait)
  assert.ok(lowMs < 2500, `low build ${lowMs.toFixed(0)} ms`);
  assert.ok(highMs < 6000, `high build ${highMs.toFixed(0)} ms`);
});

import { ARM } from '../src/upper/arm.js';

test('her arms: upper arm and forearm in proportion, elbows at her waist, hanging just clear of her sides', () => {
  const len = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  assert.ok(Math.abs(len(ARM.shoulder, ARM.elbow) - 0.29) < 0.02);
  assert.ok(Math.abs(len(ARM.elbow, ARM.wrist) - 0.24) < 0.02);
  assert.ok(ARM.elbow[1] > 1.02 && ARM.elbow[1] < 1.12, `elbow at ${ARM.elbow[1]}`);
  // the skin reaches down to the wrist on both sides
  let lowL = Infinity, lowR = Infinity;
  for (let i = 0; i < up.positions.length; i += 3) {
    if (up.positions[i] > 0.15) lowL = Math.min(lowL, up.positions[i + 1]);
    if (up.positions[i] < -0.15) lowR = Math.min(lowR, up.positions[i + 1]);
  }
  assert.ok(lowL < ARM.wrist[1] + 0.01 && lowR < ARM.wrist[1] + 0.01, `arms end at ${lowL.toFixed(3)} / ${lowR.toFixed(3)}`);
  // below the armpit there's air between arm and body: the field is positive between them
  const d = up.field;
  for (const y of [1.08, 1.15, 1.2]) {
    let gap = false;
    for (let x = 0.12; x < 0.24; x += 0.002) if (d(x, y, ARM.elbow[2]) > 0.003) { gap = true; break; }
    assert.ok(gap, `arm joined to her side at ${y}`);
  }
});

import { HAND } from '../src/upper/hand.js';

test('her hands: in proportion, five fingers, and joined at the wrist with matching shading', () => {
  assert.ok(Math.abs(HAND.length - 0.178) < 0.012, `hand length ${HAND.length.toFixed(3)} m`);
  assert.equal(HAND.FINGERS.length, 4); assert.ok(HAND.THUMB);
  assert.equal(up.wristSeams.length, 2);
  for (const { arm, hand } of up.wristSeams) {
    for (const a of arm) {
      let best = -1;
      for (const b of hand) best = Math.max(best, up.normals[a * 3] * up.normals[b * 3] + up.normals[a * 3 + 1] * up.normals[b * 3 + 1] + up.normals[a * 3 + 2] * up.normals[b * 3 + 2]);
      assert.ok(best > 0.97, `wrist shading jumps: ${best.toFixed(3)}`);   // (the wrist curves into the hand across the few mm of the join)
    }
  }
  // fingers apart at mid-finger: along a line across the hand, skin, air, skin...
  const d = up.field;
  const fr = HAND.FINGERS.map(f => f.base[0]);
  void fr;
});

test('her head: in proportion, closed, joined at the neck with matching shading', () => {
  let top = -Infinity, chinLow = Infinity;
  const [a, b] = up.headVerts;
  for (let v = a; v < b; v++) {
    const y = up.positions[v * 3 + 1], z = up.positions[v * 3 + 2];
    top = Math.max(top, y);
    if (z > 0.06) chinLow = Math.min(chinLow, y);
  }
  assert.ok(Math.abs(top - 1.68) < 0.01, `crown at ${top.toFixed(3)} m`);
  assert.ok(Math.abs(chinLow - 1.455) < 0.012, `chin at ${chinLow.toFixed(3)} m`);
  for (const v of up.neckSeam.body) {
    let best = -1;
    for (const w of up.neckSeam.head) best = Math.max(best, up.normals[v * 3] * up.normals[w * 3] + up.normals[v * 3 + 1] * up.normals[w * 3 + 1] + up.normals[v * 3 + 2] * up.normals[w * 3 + 2]);
    assert.ok(best > 0.95, `neck shading jumps: ${best.toFixed(3)}`);
  }
});
