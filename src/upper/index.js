// Her upper body: the smooth shape (field.js) turned into skin and joined to the top ring of her
// lower body. The join is a strip between copies of the top-ring vertices (same place, same
// normal as the lower body's) and the bottom edge of the new skin a few millimetres above.
import { surfaceNets, fieldNormals, clipBelow, zipLoops } from './contour.js';
import { torsoField, TORSO } from './field.js';
import { ARM } from './arm.js';

const QUALITY = { high: { h: 0.0042 }, low: { h: 0.0065 } };

export function buildUpper(body, { quality = 'high' } = {}) {
  const Q = QUALITY[quality] || QUALITY.high, cut = body.cutY;
  const dist = torsoField(body);
  const raw = surfaceNets(dist, { min: [-0.32, ARM.wrist[1] - 0.06, -0.14], max: [0.32, TORSO.neck.top + 0.02, 0.16], h: Q.h });
  const join = cut + Math.max(0.006, Q.h * 1.3);
  const { mesh, loops } = clipBelow(raw, join, [0, 1, 0], (x, y) => Math.abs(x) < 0.15 || y > cut + 0.05);
  if (loops.length !== 1) throw new Error(`upper body: expected one edge at the waist, found ${loops.length}`);
  const normals = fieldNormals(dist, mesh.positions, 1e-4);

  // copies of the waist ring (left outer arc, then the right one back round)
  const N = body.segments, No = body.outer, P = body.positions, NB = body.normals, right = body.legs[1].ringStart * N;
  const ring = [];
  for (let k = 0; k <= No; k++) ring.push(k);
  for (let k = No - 1; k >= 1; k--) ring.push(right + k);
  const n0 = mesh.positions.length / 3;
  const positions = new Float32Array((n0 + ring.length) * 3), nrm = new Float32Array((n0 + ring.length) * 3);
  positions.set(mesh.positions); nrm.set(normals);
  ring.forEach((i, j) => {
    for (let c = 0; c < 3; c++) { positions[(n0 + j) * 3 + c] = P[i * 3 + c]; nrm[(n0 + j) * 3 + c] = NB[i * 3 + c]; }
  });
  const lower = Int32Array.from(ring.map((_, j) => n0 + j));
  const strip = zipLoops(positions, Array.from(lower), loops[0]);
  const indices = new Uint32Array(mesh.indices.length + strip.length);
  indices.set(mesh.indices); indices.set(strip, mesh.indices.length);

  return {
    positions, normals: nrm, indices,
    seam: { lower, upper: Int32Array.from(loops[0]) },
    field: dist,
    landmarks: {
      shoulder: TORSO.shoulder.slice(), elbow: ARM.elbow.slice(), wrist: ARM.wrist.slice(),
      neckBase: [0, TORSO.neck.from + 0.06, TORSO.neck.cz],
      underbust: TORSO.breast.c[1] + TORSO.breast.lift - TORSO.breast.r[1] - 0.006, bust: TORSO.breast.c[1] + TORSO.breast.lift, waist: cut,
    },
  };
}
