// Her upper body: the smooth shape (field.js) turned into skin and joined to the top ring of her
// lower body. The join is a strip between copies of the top-ring vertices (same place, same
// normal as the lower body's) and the bottom edge of the new skin a few millimetres above.
import { surfaceNets, fieldNormals, clipBelow, zipLoops } from './contour.js';
import { torsoField, TORSO } from './field.js';
import { ARM } from './arm.js';
import { handBox, nailLocal, toHand } from './hand.js';
import { HEAD } from './head.js';

const QUALITY = { high: { h: 0.0052, hand: 0.0028, head: 0.0021 }, low: { h: 0.008, hand: 0.004, head: 0.0034 } };

export function buildUpper(body, { quality = 'high' } = {}) {
  const Q = QUALITY[quality] || QUALITY.high, cut = body.cutY;
  const dist = torsoField(body);
  const C = HEAD.neckCut, tiltLen = Math.hypot(1, C.tilt);
  let mesh = surfaceNets(dist, { min: [-0.32, ARM.wrist[1] - 0.04, -0.14], max: [0.32, C.y + 0.14 * C.tilt + 0.03, 0.16], h: Q.h });
  // the head gets its own finer skin, zipped on round the neck
  const neckGap = Math.max(Q.h, Q.head) * 0.55;
  const neckCut = clipBelow(mesh, -C.y + neckGap * tiltLen, [0, -1, -C.tilt], (x, y) => Math.abs(x) < 0.12 && y > 1.36);
  if (neckCut.loops.length !== 1) throw new Error(`upper body: expected one edge round the neck, found ${neckCut.loops.length}`);
  mesh = neckCut.mesh;
  const neckLoop = neckCut.loops[0];

  // the hands get their own finer skin, zipped on at each wrist
  const gap = Math.max(Q.h, Q.hand) * 0.55;
  const wrists = [1, -1].map(s => {
    const W = [ARM.wrist[0] * s, ARM.wrist[1], ARM.wrist[2]], d = [ARM.foreDir[0] * s, ARM.foreDir[1], ARM.foreDir[2]];
    return { s, W, d, at: W[0] * d[0] + W[1] * d[1] + W[2] * d[2] };
  });
  const armLoops = [];
  for (const w of wrists) {
    const near = (x, y, z) => Math.hypot(x - w.W[0], y - w.W[1], z - w.W[2]) < 0.25;
    const r = clipBelow(mesh, -w.at + gap, [-w.d[0], -w.d[1], -w.d[2]], near);
    if (r.loops.length !== 1) throw new Error(`upper body: expected one edge at the wrist, found ${r.loops.length}`);
    for (const l of [...armLoops, neckLoop]) for (let i = 0; i < l.length; i++) l[i] = r.mesh.remap[l[i]];
    armLoops.push(r.loops[0]);
    mesh = r.mesh;
  }
  const join = cut + Math.max(0.006, Q.h * 1.3);
  const waistCut = clipBelow(mesh, join, [0, 1, 0], (x, y) => Math.abs(x) < 0.15 || y > cut + 0.05);
  if (waistCut.loops.length !== 1) throw new Error(`upper body: expected one edge at the waist, found ${waistCut.loops.length}`);
  for (const l of [...armLoops, neckLoop]) for (let i = 0; i < l.length; i++) l[i] = waistCut.mesh.remap[l[i]];
  mesh = waistCut.mesh;
  const waistLoop = waistCut.loops[0];

  const pos = [Array.from(mesh.positions)], idx = [Array.from(mesh.indices)];
  let count = mesh.positions.length / 3;
  const zips = [];
  const handVerts = [];
  for (const [k, w] of wrists.entries()) {
    const b = handBox(), box = w.s > 0 ? b : { min: [-b.max[0], b.min[1], b.min[2]], max: [-b.min[0], b.max[1], b.max[2]] };
    const hm = surfaceNets(dist, { ...box, h: Q.hand });
    const r = clipBelow(hm, w.at + gap, w.d);
    if (r.loops.length !== 1) throw new Error(`upper body: expected one edge at the hand, found ${r.loops.length}`);
    pos.push(Array.from(r.mesh.positions));
    idx.push(Array.from(r.mesh.indices, v => v + count));
    zips.push([armLoops[k], r.loops[0].map(v => v + count)]);
    handVerts.push([count, count + r.mesh.positions.length / 3]);
    count += r.mesh.positions.length / 3;
  }
  // the head
  const hm = surfaceNets(dist, { min: [-0.088, 1.39, -0.112], max: [0.088, HEAD.crown + 0.01, 0.128], h: Q.head });
  const headCut = clipBelow(hm, C.y + neckGap * tiltLen, [0, 1, C.tilt]);
  if (headCut.loops.length !== 1) throw new Error(`upper body: expected one edge at the base of the head, found ${headCut.loops.length}`);
  pos.push(Array.from(headCut.mesh.positions));
  idx.push(Array.from(headCut.mesh.indices, v => v + count));
  zips.push([neckLoop, headCut.loops[0].map(v => v + count)]);
  const headVerts = [count, count + headCut.mesh.positions.length / 3];
  count += headCut.mesh.positions.length / 3;
  const skin = Float32Array.from(pos.flat());
  const normals = fieldNormals(dist, skin, 1e-4);

  // copies of the waist ring (left outer arc, then the right one back round)
  const N = body.segments, No = body.outer, P = body.positions, NB = body.normals, right = body.legs[1].ringStart * N;
  const ring = [];
  for (let k = 0; k <= No; k++) ring.push(k);
  for (let k = No - 1; k >= 1; k--) ring.push(right + k);
  const n0 = skin.length / 3;
  const positions = new Float32Array((n0 + ring.length) * 3), nrm = new Float32Array((n0 + ring.length) * 3);
  positions.set(skin); nrm.set(normals);
  ring.forEach((i, j) => {
    for (let c = 0; c < 3; c++) { positions[(n0 + j) * 3 + c] = P[i * 3 + c]; nrm[(n0 + j) * 3 + c] = NB[i * 3 + c]; }
  });
  const lower = Int32Array.from(ring.map((_, j) => n0 + j));
  const strips = [zipLoops(positions, Array.from(lower), waistLoop), ...zips.map(([a, b]) => zipLoops(positions, a, b))];
  const all = idx.flat();
  for (const st of strips) for (const v of st) all.push(v);

  // which vertices are fingernails (for their own shine)
  const nail = new Float32Array(positions.length / 3);
  for (const [a, b] of handVerts) for (let v = a; v < b; v++) nail[v] = nailLocal(toHand(Math.abs(positions[v * 3]), positions[v * 3 + 1], positions[v * 3 + 2]));
  return {
    positions, normals: nrm, indices: Uint32Array.from(all), nail,
    seam: { lower, upper: Int32Array.from(waistLoop) },
    wristSeams: zips.slice(0, 2).map(([a, b]) => ({ arm: Int32Array.from(a), hand: Int32Array.from(b) })),
    neckSeam: { body: Int32Array.from(zips[2][0]), head: Int32Array.from(zips[2][1]) },
    handVerts, headVerts,
    field: dist,
    landmarks: {
      shoulder: TORSO.shoulder.slice(), elbow: ARM.elbow.slice(), wrist: ARM.wrist.slice(),
      neckBase: [0, 1.43, -0.004], eye: [HEAD.eye.x, HEAD.eye.y, HEAD.eye.z], crown: HEAD.crown, chin: HEAD.chin,
      underbust: TORSO.breast.c[1] + TORSO.breast.lift - TORSO.breast.r[1] - 0.006, bust: TORSO.breast.c[1] + TORSO.breast.lift, waist: cut,
    },
  };
}
