// Underwear: a pair of briefs made as its own garment. The pattern is cut from the body's
// surface along a waistband and two leg openings, lifted off the skin, then relaxed under fabric
// tension so it spans hollows (between the buttocks, at the crotch) instead of following every
// curve. The edges get elastic bindings with real thickness, and the result tells the tights how
// far to sit off the skin where they pass over the briefs.
import { lerp, smoothstep } from './mathx.js';
import { cutFromSkin, topology, relax, vertexNormals, addBinding } from './cut.js';

export const BRIEFS_OFFSET = 0.0012;         // metres the fabric sits off the skin where it lies flat
const BINDING = { waist: [0.009, 0.0016], legs: [0.006, 0.0013] };   // width, thickness of the elastic
const RELAX = 80;                            // tension passes

// Heights of the waistband and the leg openings at a point round her (classic bikini briefs:
// the back covers most of the bottom, the front rises to the hip at the sides).
export function briefsLines(body) {
  const lift = body.crotchY - 0.79, crotch = body.crotchY;
  // a low-rise panty: the waistband sits low on the hips, and the legs are cut high at the sides
  const side = 0.882 + lift, front = 0.9 + lift, back = 0.912 + lift;
  return {
    waist(x, z) {
      const s = Math.abs(z) / (Math.hypot(x, z) || 1);
      return side + ((z >= 0 ? front : back) - side) * Math.pow(s, 1.5);
    },
    leg(x, z) {
      const u = Math.abs(x), f = smoothstep(-0.04, 0.04, z);
      return crotch - 0.012 + lerp(0.07 * smoothstep(0.02, 0.17, u), 0.098 * smoothstep(0.014, 0.13, u), f);
    },
  };
}

export function buildBriefs(body) {
  const lines = briefsLines(body);
  const fields = [v => v.p[1] - lines.leg(v.p[0], v.p[2]), v => lines.waist(v.p[0], v.p[2]) - v.p[1]];
  const { verts, tris, find, nClosed } = cutFromSkin(body, fields, body.crotchY - 0.04, body.landmarks.briefsTop + 0.03);
  const n = verts.length;

  // Lift off the skin, find the edges (used by one triangle) and the neighbours of each vertex.
  const rest = new Float32Array(n * 3), restN = new Float32Array(n * 3), uvs = new Float32Array(n * 2);
  verts.forEach((v, i) => {
    const l = Math.hypot(...v.n) || 1;
    for (let c = 0; c < 3; c++) { restN[i * 3 + c] = v.n[c] / l; rest[i * 3 + c] = v.p[c] + (v.n[c] / l) * BRIEFS_OFFSET; }
    uvs[i * 2] = v.uv[0]; uvs[i * 2 + 1] = v.uv[1];
  });
  const { nb, onEdge, loops } = topology(tris, n);
  const x = relax(Float32Array.from(rest), rest, restN, nb, onEdge, RELAX);
  const normals = vertexNormals(x, tris, n);

  // Elastic bindings: a flat, rounded band along each edge loop, lying on the fabric.
  const lines2 = [];
  const band = { positions: [], indices: [] };
  for (const loop of loops) {
    const meanY = loop.reduce((s, v) => s + x[v * 3 + 1], 0) / loop.length;
    const [w, h] = meanY > body.landmarks.hip ? BINDING.waist : BINDING.legs;
    lines2.push({ kind: meanY > body.landmarks.hip ? 'waist' : 'leg', length: loop.length });
    addBinding(band, loop, x, normals, nb, w, h);
  }
  const bandPos = new Float32Array(band.positions), bandIdx = new Uint32Array(band.indices);

  // How far the tights must sit off the skin to pass over the briefs, per skin point: the
  // fabric's height, plus the elastic's thickness under the bindings (a vertex's neighbours too,
  // since a binding lies a centimetre in from the edge).
  const underBinding = Uint8Array.from(onEdge);
  for (let i = 0; i < n; i++) if (onEdge[i]) for (const j of nb[i]) underBinding[j] = 1;
  const lift = new Float32Array(nClosed);
  verts.forEach((v, i) => {
    if (v.closed < 0) return;
    const p = i * 3, s = (x[p] - v.p[0]) * restN[p] + (x[p + 1] - v.p[1]) * restN[p + 1] + (x[p + 2] - v.p[2]) * restN[p + 2];
    lift[v.closed] = Math.max(lift[v.closed], s + (underBinding[i] ? BINDING.waist[1] + 0.0008 : 0));
  });
  for (let c = 0; c < nClosed; c++) lift[c] = lift[find(c)];   // both sides of the midline seam

  return {
    positions: x, normals, uvs, indices: new Uint32Array(tris), rest, restNormals: restN,
    edge: { positions: bandPos, normals: vertexNormals(bandPos, bandIdx, bandPos.length / 3), indices: bandIdx },
    loops: lines2, lift, lines,
  };
}
