// The tank top: cut from the skin of her upper body along the hem, the scoop neckline and the
// armholes (leaving straps over the shoulders), lifted off the skin and pulled taut, with
// finished edges. It's carried by the skeleton like the skin under it.
import { cutFromSkin, topology, relax, vertexNormals, addBinding, smoothLoop } from './cut.js';

export const TOP = {
  hem: 1.135,               // a fitted crop, just above the navel
  armhole: 0.118,           // how far out the side seams go (the armholes are outside this)
  armholeBottom: 1.25,
  armholeShape: { c: [0.174, 1.365], r: [0.064, 0.115] },   // each armhole: an oval round the shoulder
  frontScoop: 1.33, backScoop: 1.37,
  offset: 0.0015,
  edge: [0.006, 0.0012],
};

// `armShare(x, y, z)` (0..1): how much a point of skin belongs to an arm; the top leaves those bare.
export function buildTop(upper, armShare = null) {
  const T = TOP;
  // the upper skin in the layout cutFromSkin expects
  const n = upper.positions.length / 3;
  const skin = {
    render: { positions: upper.positions, normals: upper.normals, metric: new Float32Array(n * 2), toClosed: Uint32Array.from({ length: n }, (_, i) => i), indices: upper.indices },
    positions: upper.positions, seamPairs: [],
  };
  const fields = [
    v => v.p[1] - T.hem,
    v => { const ax = Math.abs(v.p[0]); return (v.p[2] >= 0 ? T.frontScoop + 10 * ax * ax : T.backScoop + 8 * ax * ax) - v.p[1]; },
    ...(armShare ? [v => 0.5 - armShare(v.p[0], v.p[1], v.p[2])] : []),
    v => { const A = T.armholeShape, u = (Math.abs(v.p[0]) - A.c[0]) / A.r[0], w = (v.p[1] - A.c[1]) / A.r[1]; return (Math.hypot(u, w) - 1) * A.r[0]; },
  ];
  const { verts, tris } = cutFromSkin(skin, fields, T.hem - 0.01, 1.46);
  const m = verts.length, rest = new Float32Array(m * 3), restN = new Float32Array(m * 3);
  verts.forEach((v, i) => {
    const l = Math.hypot(...v.n) || 1;
    for (let c = 0; c < 3; c++) { restN[i * 3 + c] = v.n[c] / l; rest[i * 3 + c] = v.p[c] + (v.n[c] / l) * T.offset; }
  });
  const { nb, onEdge, loops } = topology(tris, m);
  const x = relax(Float32Array.from(rest), rest, restN, nb, onEdge, 40);
  const normals = vertexNormals(x, tris, m);
  const trim = { positions: [], indices: [] };
  for (const loop of loops) addBinding(trim, smoothLoop(loop, x), x, normals, nb, T.edge[0], T.edge[1]);
  const tp = Float32Array.from(trim.positions), ti = Uint32Array.from(trim.indices);
  return {
    positions: x, normals, indices: new Uint32Array(tris), rest, restNormals: restN,
    trim: { positions: tp, indices: ti, normals: vertexNormals(tp, ti, tp.length / 3) },
  };
}
