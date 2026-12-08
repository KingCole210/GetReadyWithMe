// Underwear: a pair of briefs made as its own garment. The pattern is cut from the body's
// surface along a waistband and two leg openings, lifted off the skin, then relaxed under fabric
// tension so it spans hollows (between the buttocks, at the crotch) instead of following every
// curve. The edges get elastic bindings with real thickness, and the result tells the tights how
// far to sit off the skin where they pass over the briefs.
import { clamp, lerp, smoothstep } from './mathx.js';

export const BRIEFS_OFFSET = 0.0012;         // metres the fabric sits off the skin where it lies flat
const BINDING = { waist: [0.009, 0.0016], legs: [0.006, 0.0013] };   // width, thickness of the elastic
const RELAX = 80;                            // tension passes

// Heights of the waistband and the leg openings at a point round her (classic bikini briefs:
// the back covers most of the bottom, the front rises to the hip at the sides).
export function briefsLines(body) {
  const lift = body.crotchY - 0.79, crotch = body.crotchY;
  const side = 0.90 + lift, front = 0.918 + lift, back = 0.928 + lift;
  return {
    waist(x, z) {
      const s = Math.abs(z) / (Math.hypot(x, z) || 1);
      return side + ((z >= 0 ? front : back) - side) * Math.pow(s, 1.5);
    },
    leg(x, z) {
      const u = Math.abs(x), f = smoothstep(-0.04, 0.04, z);
      return crotch - 0.012 + lerp(0.07 * smoothstep(0.02, 0.17, u), 0.092 * smoothstep(0.016, 0.16, u), f);
    },
  };
}

export function buildBriefs(body) {
  const lines = briefsLines(body);
  const P = body.render.positions, Nn = body.render.normals, M = body.render.metric, toClosed = body.render.toClosed;
  const I = body.render.indices;

  // One id per point on the skin: render copies of a vertex and the two sides of the midline
  // seam share it, so the garment has no splits.
  const nClosed = body.positions.length / 3, canon = new Int32Array(nClosed).map((_, i) => i);
  const find = i => { while (canon[i] !== i) i = canon[i] = canon[canon[i]]; return i; };
  for (let s = 0; s < body.seamPairs.length; s += 2) {
    const a = find(body.seamPairs[s]), b = find(body.seamPairs[s + 1]);
    if (a !== b) canon[Math.max(a, b)] = Math.min(a, b);
  }

  // Garment vertices, deduplicated by key: an original skin point, or a cut on an edge.
  const verts = [], keyOf = new Map();
  const vertex = (key, make) => {
    let id = keyOf.get(key);
    if (id === undefined) { id = verts.length; verts.push(make()); keyOf.set(key, id); }
    return id;
  };
  const skinVertex = rv => {
    const c = find(toClosed[rv]);
    return { key: `v${c}`, closed: c, p: [P[rv * 3], P[rv * 3 + 1], P[rv * 3 + 2]], n: [Nn[rv * 3], Nn[rv * 3 + 1], Nn[rv * 3 + 2]], uv: [M[rv * 2], M[rv * 2 + 1]] };
  };
  const mix = (a, b, t) => ({
    key: a.key < b.key ? `${a.key}|${b.key}` : `${b.key}|${a.key}`, closed: -1,
    p: a.p.map((v, c) => v + (b.p[c] - v) * t), n: a.n.map((v, c) => v + (b.n[c] - v) * t), uv: a.uv.map((v, c) => v + (b.uv[c] - v) * t),
  });
  const fields = [v => v.p[1] - lines.leg(v.p[0], v.p[2]), v => lines.waist(v.p[0], v.p[2]) - v.p[1]];
  // Keep the part of a polygon where f >= 0 (Sutherland-Hodgman), cutting edges where f = 0.
  function clip(poly, f, tag) {
    const out = [];
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i], b = poly[(i + 1) % poly.length], fa = f(a), fb = f(b);
      if (fa >= 0) out.push(a);
      if ((fa >= 0) !== (fb >= 0)) { const m = mix(a, b, fa / (fa - fb)); m.key = `${tag}:${m.key}`; out.push(m); }
    }
    return out;
  }
  const tris = [];
  for (let t = 0; t < I.length; t += 3) {
    let poly = [I[t], I[t + 1], I[t + 2]].map(skinVertex);
    const ys = poly.map(v => v.p[1]);
    if (Math.max(...ys) < body.crotchY - 0.04 || Math.min(...ys) > body.landmarks.briefsTop + 0.03) continue;
    poly = clip(poly, fields[0], 'leg');
    if (poly.length) poly = clip(poly, fields[1], 'waist');
    if (poly.length < 3) continue;
    const ids = poly.map(v => vertex(v.key, () => v));
    for (let i = 1; i + 1 < ids.length; i++) if (ids[0] !== ids[i] && ids[i] !== ids[i + 1] && ids[0] !== ids[i + 1]) tris.push(ids[0], ids[i], ids[i + 1]);
  }
  const n = verts.length;

  // Lift off the skin, find the edges (used by one triangle) and the neighbours of each vertex.
  const rest = new Float32Array(n * 3), restN = new Float32Array(n * 3), uvs = new Float32Array(n * 2);
  verts.forEach((v, i) => {
    const l = Math.hypot(...v.n) || 1;
    for (let c = 0; c < 3; c++) { restN[i * 3 + c] = v.n[c] / l; rest[i * 3 + c] = v.p[c] + (v.n[c] / l) * BRIEFS_OFFSET; }
    uvs[i * 2] = v.uv[0]; uvs[i * 2 + 1] = v.uv[1];
  });
  const edgeUse = new Map(), nbr = Array.from({ length: n }, () => new Set());
  for (let t = 0; t < tris.length; t += 3) {
    for (let e = 0; e < 3; e++) {
      const a = tris[t + e], b = tris[t + (e + 1) % 3], k = a < b ? `${a},${b}` : `${b},${a}`;
      edgeUse.set(k, (edgeUse.get(k) || 0) + 1);
      nbr[a].add(b); nbr[b].add(a);
    }
  }
  const onEdge = new Uint8Array(n), next = new Map();
  for (const [k, count] of edgeUse) if (count === 1) { const [a, b] = k.split(',').map(Number); onEdge[a] = onEdge[b] = 1; }
  for (let t = 0; t < tris.length; t += 3) {         // boundary edges in winding order, for the loops
    for (let e = 0; e < 3; e++) {
      const a = tris[t + e], b = tris[t + (e + 1) % 3], k = a < b ? `${a},${b}` : `${b},${a}`;
      if (edgeUse.get(k) === 1) next.set(a, b);
    }
  }

  // Fabric tension: each free vertex moves toward its neighbours' middle, but only straight out
  // from the skin (it never slides over it) and never below where it rests; the elastic edges hold
  // still. Over a hollow the fabric lifts and spans it; on a curve it lies flat.
  const x = Float32Array.from(rest), tmp = new Float32Array(n * 3);
  const nb = nbr.map(s => Uint32Array.from(s));
  for (let it = 0; it < RELAX; it++) {
    for (let i = 0; i < n; i++) {
      const p = i * 3;
      if (onEdge[i] || nb[i].length === 0) { tmp[p] = x[p]; tmp[p + 1] = x[p + 1]; tmp[p + 2] = x[p + 2]; continue; }
      let ax = 0, ay = 0, az = 0;
      for (const j of nb[i]) { ax += x[j * 3]; ay += x[j * 3 + 1]; az += x[j * 3 + 2]; }
      const k = 1 / nb[i].length;
      // height above the resting point, moved halfway toward the neighbours' height
      const h = (x[p] - rest[p]) * restN[p] + (x[p + 1] - rest[p + 1]) * restN[p + 1] + (x[p + 2] - rest[p + 2]) * restN[p + 2];
      const pull = (ax * k - x[p]) * restN[p] + (ay * k - x[p + 1]) * restN[p + 1] + (az * k - x[p + 2]) * restN[p + 2];
      const hNew = Math.max(0, h + 0.5 * pull);
      tmp[p] = rest[p] + restN[p] * hNew; tmp[p + 1] = rest[p + 1] + restN[p + 1] * hNew; tmp[p + 2] = rest[p + 2] + restN[p + 2] * hNew;
    }
    x.set(tmp);
  }
  const normals = vertexNormals(x, tris, n);

  // Elastic bindings: a flat, rounded band along each edge loop, lying on the fabric.
  const loops = [];
  const seen = new Uint8Array(n);
  for (const start of next.keys()) {
    if (seen[start]) continue;
    const loop = [];
    let v = start;
    while (v !== undefined && !seen[v]) { seen[v] = 1; loop.push(v); v = next.get(v); }
    if (loop.length > 8) loops.push(loop);
  }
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

function vertexNormals(x, tris, n) {
  const out = new Float32Array(n * 3);
  for (let t = 0; t < tris.length; t += 3) {
    const a = tris[t] * 3, b = tris[t + 1] * 3, c = tris[t + 2] * 3;
    const ux = x[b] - x[a], uy = x[b + 1] - x[a + 1], uz = x[b + 2] - x[a + 2];
    const vx = x[c] - x[a], vy = x[c + 1] - x[a + 1], vz = x[c + 2] - x[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    for (const v of [a, b, c]) { out[v] += nx; out[v + 1] += ny; out[v + 2] += nz; }
  }
  for (let i = 0; i < n; i++) {
    const l = Math.hypot(out[i * 3], out[i * 3 + 1], out[i * 3 + 2]) || 1;
    out[i * 3] /= l; out[i * 3 + 1] /= l; out[i * 3 + 2] /= l;
  }
  return out;
}

// A closed band along one edge loop: an elliptical cross-section `w` wide and `h` thick, its outer
// edge on the fabric's cut edge and its body lying on the fabric toward the inside.
function addBinding(band, loop, x, normals, nb, w, h) {
  const S = 8, m = loop.length, base = band.positions.length / 3;
  for (let i = 0; i < m; i++) {
    const v = loop[i], a = loop[(i + m - 1) % m], b = loop[(i + 1) % m];
    const p = [x[v * 3], x[v * 3 + 1], x[v * 3 + 2]], nrm = [normals[v * 3], normals[v * 3 + 1], normals[v * 3 + 2]];
    const t = [0, 1, 2].map(c => x[b * 3 + c] - x[a * 3 + c]), tl = Math.hypot(...t) || 1;
    let inward = [nrm[1] * t[2] - nrm[2] * t[1], nrm[2] * t[0] - nrm[0] * t[2], nrm[0] * t[1] - nrm[1] * t[0]].map(c => c / tl);
    // make sure `inward` points into the garment: toward the middle of the vertex's neighbours
    let cx = 0, cy = 0, cz = 0;
    for (const j of nb[v]) { cx += x[j * 3]; cy += x[j * 3 + 1]; cz += x[j * 3 + 2]; }
    const k = 1 / Math.max(1, nb[v].length);
    if ((cx * k - p[0]) * inward[0] + (cy * k - p[1]) * inward[1] + (cz * k - p[2]) * inward[2] < 0) inward = inward.map(c => -c);
    for (let s = 0; s < S; s++) {
      const ang = (s / S) * 2 * Math.PI, ca = Math.cos(ang), sa = Math.sin(ang);
      const along = (w / 2) * (1 - ca), up = (h / 2) * (1 + sa) - 0.0003;
      band.positions.push(...[0, 1, 2].map(c => p[c] + inward[c] * along + nrm[c] * up));
    }
  }
  for (let i = 0; i < m; i++) {
    for (let s = 0; s < S; s++) {
      const a = base + i * S + s, b = base + i * S + ((s + 1) % S), c = base + ((i + 1) % m) * S + s, d = base + ((i + 1) % m) * S + ((s + 1) % S);
      band.indices.push(a, c, b, b, c, d);
    }
  }
}
