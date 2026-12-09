// Turning a smooth shape (a signed distance field: negative inside) into skin, and joining
// pieces of skin together.

// Surface nets on a grid of cell size h, evaluated only near the surface: a coarse pass finds
// the blocks the surface passes through, then each of those is sampled finely. One vertex per
// cell that the surface crosses, moved onto the surface; one quad per grid edge it crosses.
export function surfaceNets(dist, { min, max, h, band = 1.6, block = 4 }) {
  const NX = Math.ceil((max[0] - min[0]) / h) + 1, NY = Math.ceil((max[1] - min[1]) / h) + 1, NZ = Math.ceil((max[2] - min[2]) / h) + 1;
  const key = (i, j, k) => i + NX * (j + NY * k);
  const at = (i, j, k) => [min[0] + i * h, min[1] + j * h, min[2] + k * h];
  const B = block, field = new Map();
  const sample = (i, j, k) => {
    const q = key(i, j, k);
    let v = field.get(q);
    if (v === undefined) { const p = at(i, j, k); v = dist(p[0], p[1], p[2]); field.set(q, v); }
    return v;
  };
  // coarse pass: blocks of B cells whose centre is near the surface
  const blocks = [];
  const reach = band * (B * h * Math.sqrt(3)) / 2;
  for (let bk = 0; bk < NZ - 1; bk += B) {
    for (let bj = 0; bj < NY - 1; bj += B) {
      for (let bi = 0; bi < NX - 1; bi += B) {
        const c = at(bi + B / 2, bj + B / 2, bk + B / 2);
        if (Math.abs(dist(c[0], c[1], c[2])) < reach) blocks.push([bi, bj, bk]);
      }
    }
  }
  // fine pass: a vertex in each crossed cell
  const cellVert = new Map(), pos = [];
  const corners = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1]];
  const edges = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
  const val = new Float64Array(8);
  for (const [bi, bj, bk] of blocks) {
    for (let k = bk; k < Math.min(bk + B, NZ - 1); k++) {
      for (let j = bj; j < Math.min(bj + B, NY - 1); j++) {
        for (let i = bi; i < Math.min(bi + B, NX - 1); i++) {
          let neg = 0;
          for (let c = 0; c < 8; c++) { val[c] = sample(i + corners[c][0], j + corners[c][1], k + corners[c][2]); if (val[c] < 0) neg++; }
          if (neg === 0 || neg === 8) continue;
          let sx = 0, sy = 0, sz = 0, cnt = 0;
          for (const [a, b] of edges) {
            if ((val[a] < 0) === (val[b] < 0)) continue;
            const t = val[a] / (val[a] - val[b]);
            sx += corners[a][0] + (corners[b][0] - corners[a][0]) * t;
            sy += corners[a][1] + (corners[b][1] - corners[a][1]) * t;
            sz += corners[a][2] + (corners[b][2] - corners[a][2]) * t;
            cnt++;
          }
          cellVert.set(key(i, j, k), pos.length / 3);
          pos.push(min[0] + (i + sx / cnt) * h, min[1] + (j + sy / cnt) * h, min[2] + (k + sz / cnt) * h);
        }
      }
    }
  }
  // quads across every crossed grid edge whose four cells all have vertices
  const idx = [];
  const quads = [];
  const quad = (a, b, c, d, flip) => quads.push(flip ? [a, d, c, b] : [a, b, c, d]);
  for (const [q] of cellVert) {
    const i = q % NX, j = Math.floor(q / NX) % NY, k = Math.floor(q / (NX * NY));
    const v0 = sample(i, j, k);
    // edge along x from corner (i, j, k): cells (i, j-1..j, k-1..k)
    const around = (axis) => {
      const o = [i, j, k]; o[axis]++;
      const v1 = sample(o[0], o[1], o[2]);
      if ((v0 < 0) === (v1 < 0)) return;
      const [u, w] = axis === 0 ? [1, 2] : axis === 1 ? [2, 0] : [0, 1];
      const cell = (du, dw) => { const c = [i, j, k]; c[u] -= du; c[w] -= dw; return cellVert.get(key(c[0], c[1], c[2])); };
      const a = cell(1, 1), b = cell(0, 1), c = cell(0, 0), d = cell(1, 0);
      if (a === undefined || b === undefined || c === undefined || d === undefined) return;
      quad(a, b, c, d, v0 >= 0);
    };
    around(0); around(1); around(2);
  }
  const positions = Float32Array.from(pos);
  // onto the surface: Newton steps along the gradient (four samples on a small tetrahedron give
  // both the value and the gradient)
  for (let it = 0; it < 2; it++) {
    for (let v = 0; v < positions.length; v += 3) {
      const x = positions[v], y = positions[v + 1], z = positions[v + 2], e = h * 0.05;
      const a = dist(x + e, y - e, z - e), b = dist(x - e, y - e, z + e), c = dist(x - e, y + e, z - e), dd = dist(x + e, y + e, z + e);
      const d = (a + b + c + dd) / 4;
      const gx = (a - b - c + dd) / (4 * e), gy = (-a - b + c + dd) / (4 * e), gz = (-a + b - c + dd) / (4 * e);
      const g2 = gx * gx + gy * gy + gz * gz || 1, st = Math.max(-h, Math.min(h, d / g2));
      positions[v] = x - gx * st; positions[v + 1] = y - gy * st; positions[v + 2] = z - gz * st;
    }
  }
  // weld vertices that landed on the same spot (the surface through a grid corner)
  const weld = new Int32Array(positions.length / 3), spot = new Map();
  for (let v = 0; v < weld.length; v++) {
    const k = `${Math.round(positions[v * 3] / 1e-7)},${Math.round(positions[v * 3 + 1] / 1e-7)},${Math.round(positions[v * 3 + 2] / 1e-7)}`;
    const w = spot.get(k);
    if (w === undefined) { spot.set(k, v); weld[v] = v; } else weld[v] = w;
  }
  for (const q of quads) for (let i = 0; i < 4; i++) q[i] = weld[q[i]];
  // each quad split along its shorter diagonal
  const d2 = (a, b) => (positions[a * 3] - positions[b * 3]) ** 2 + (positions[a * 3 + 1] - positions[b * 3 + 1]) ** 2 + (positions[a * 3 + 2] - positions[b * 3 + 2]) ** 2;
  for (const [a, b, c, d] of quads) {
    const tris = d2(a, c) <= d2(b, d) ? [[a, b, c], [a, c, d]] : [[a, b, d], [b, c, d]];
    for (const [x, y, z] of tris) if (x !== y && y !== z && x !== z) idx.push(x, y, z);
  }
  return { positions, indices: Uint32Array.from(idx) };
}

export function fieldNormals(dist, positions, eps = 1e-4) {
  const n = new Float32Array(positions.length);
  for (let v = 0; v < positions.length; v += 3) {
    const x = positions[v], y = positions[v + 1], z = positions[v + 2];
    const a = dist(x + eps, y - eps, z - eps), b = dist(x - eps, y - eps, z + eps), c = dist(x - eps, y + eps, z - eps), d = dist(x + eps, y + eps, z + eps);
    const gx = a - b - c + d, gy = -a - b + c + d, gz = -a + b - c + d;
    const l = Math.hypot(gx, gy, gz) || 1;
    n[v] = gx / l; n[v + 1] = gy / l; n[v + 2] = gz / l;
  }
  return n;
}

// Edges used by only one triangle, as [a, b] in the triangle's winding order.
export function openEdges(indices) {
  const use = new Map();
  for (let t = 0; t < indices.length; t += 3) {
    for (let e = 0; e < 3; e++) {
      const a = indices[t + e], b = indices[t + (e + 1) % 3], k = a < b ? `${a},${b}` : `${b},${a}`;
      const u = use.get(k);
      if (u) u.n++; else use.set(k, { n: 1, a, b });
    }
  }
  const out = [];
  for (const u of use.values()) if (u.n === 1) out.push([u.a, u.b]);
  return out;
}

// The open edges joined into loops (vertex indices, in winding order).
export function boundaryLoops(indices) {
  const next = new Map();
  for (const [a, b] of openEdges(indices)) next.set(a, b);
  const loops = [], seen = new Set();
  for (const start of next.keys()) {
    if (seen.has(start)) continue;
    const loop = [];
    let v = start;
    while (v !== undefined && !seen.has(v)) { seen.add(v); loop.push(v); v = next.get(v); }
    loops.push(loop);
  }
  return loops;
}

// Keep the part of a mesh at or above height y, cutting triangles along the plane. With
// `where`, only triangles whose middle passes where(x, y, z) are cut or dropped; the rest stay.
export function clipBelow({ positions, indices }, y, axis = [0, 1, 0], where = null) {
  const P = Array.from(positions), out = [], made = new Map();
  const h = v => (P[v * 3] * axis[0] + P[v * 3 + 1] * axis[1] + P[v * 3 + 2] * axis[2]) - y;
  const cut = (a, b) => {
    const k = a < b ? `${a},${b}` : `${b},${a}`;
    let v = made.get(k);
    if (v === undefined) {
      const ha = h(a), hb = h(b), t = ha / (ha - hb);
      v = P.length / 3;
      for (let c = 0; c < 3; c++) P.push(P[a * 3 + c] + (P[b * 3 + c] - P[a * 3 + c]) * t);
      made.set(k, v);
    }
    return v;
  };
  for (let t = 0; t < indices.length; t += 3) {
    const tri = [indices[t], indices[t + 1], indices[t + 2]], above = tri.map(v => h(v) >= 0);
    if (where && !where(...[0, 1, 2].map(c => (P[tri[0] * 3 + c] + P[tri[1] * 3 + c] + P[tri[2] * 3 + c]) / 3))) { out.push(...tri); continue; }
    const n = above.filter(Boolean).length;
    if (n === 3) { out.push(...tri); continue; }
    if (n === 0) continue;
    const poly = [];
    for (let e = 0; e < 3; e++) {
      const a = tri[e], b = tri[(e + 1) % 3];
      if (above[e]) poly.push(a);
      if (above[e] !== above[(e + 1) % 3]) poly.push(cut(a, b));
    }
    for (let i = 1; i + 1 < poly.length; i++) out.push(poly[0], poly[i], poly[i + 1]);
  }
  // snap the new vertices exactly onto the plane, then drop unused vertices
  for (const v of made.values()) { const d = h(v); for (let c = 0; c < 3; c++) P[v * 3 + c] -= axis[c] * d; }
  const used = new Int32Array(P.length / 3).fill(-1), keep = [];
  const idx = out.map(v => { if (used[v] < 0) { used[v] = keep.length; keep.push(v); } return used[v]; });
  const pos = new Float32Array(keep.length * 3);
  keep.forEach((v, i) => { for (let c = 0; c < 3; c++) pos[i * 3 + c] = P[v * 3 + c]; });
  const remap = new Int32Array(positions.length / 3).fill(-1);
  for (let i = 0; i < remap.length; i++) remap[i] = used[i];
  const mesh = { positions: pos, indices: Uint32Array.from(idx), kept: Int32Array.from(keep), remap };
  const onPlane = new Set([...made.values()].map(v => used[v]).filter(v => v >= 0));
  const loops = boundaryLoops(mesh.indices).filter(l => l.every(v => onPlane.has(v)));
  return { mesh, loops };
}

// A strip of triangles joining two closed loops round a shared middle, matched by angle.
export function zipLoops(positions, loopA, loopB) {
  const P = positions, all = [...loopA, ...loopB];
  const c = [0, 1, 2].map(k => all.reduce((s, v) => s + P[v * 3 + k], 0) / all.length);
  // the loops' axis: from the middle of A to the middle of B
  const mid = l => [0, 1, 2].map(k => l.reduce((s, v) => s + P[v * 3 + k], 0) / l.length);
  const ma = mid(loopA), mb = mid(loopB);
  let ax = [mb[0] - ma[0], mb[1] - ma[1], mb[2] - ma[2]];
  let al = Math.hypot(...ax);
  if (al < 1e-9) { ax = [0, 1, 0]; al = 1; }
  ax = ax.map(v => v / al);
  const ref = Math.abs(ax[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  let e1 = [ax[1] * ref[2] - ax[2] * ref[1], ax[2] * ref[0] - ax[0] * ref[2], ax[0] * ref[1] - ax[1] * ref[0]];
  const l1 = Math.hypot(...e1); e1 = e1.map(v => v / l1);
  const e2 = [ax[1] * e1[2] - ax[2] * e1[1], ax[2] * e1[0] - ax[0] * e1[2], ax[0] * e1[1] - ax[1] * e1[0]];
  const ang = v => { const d = [P[v * 3] - c[0], P[v * 3 + 1] - c[1], P[v * 3 + 2] - c[2]]; return Math.atan2(d[0] * e2[0] + d[1] * e2[1] + d[2] * e2[2], d[0] * e1[0] + d[1] * e1[1] + d[2] * e1[2]); };
  // both loops going the same way round (increasing angle), starting nearest angle 0
  const order = l => {
    let s = 0;
    for (let i = 0; i < l.length; i++) { let d = ang(l[(i + 1) % l.length]) - ang(l[i]); if (d > Math.PI) d -= 2 * Math.PI; if (d < -Math.PI) d += 2 * Math.PI; s += d; }
    const L = s >= 0 ? l.slice() : l.slice().reverse();
    let best = 0;
    for (let i = 1; i < L.length; i++) if (Math.abs(ang(L[i])) < Math.abs(ang(L[best]))) best = i;
    return L.slice(best).concat(L.slice(0, best));
  };
  const A = order(loopA), B = order(loopB);
  const unwrap = L => { const out = []; let prev = ang(L[0]), acc = prev; out.push(acc); for (let i = 1; i < L.length; i++) { let d = ang(L[i]) - prev; if (d > Math.PI) d -= 2 * Math.PI; if (d < -Math.PI) d += 2 * Math.PI; acc += d; prev = ang(L[i]); out.push(acc); } return out; };
  const ta = unwrap(A), tb = unwrap(B);
  const base = Math.min(ta[0], tb[0]);
  const idx = [];
  let i = 0, j = 0;
  while (i < A.length || j < B.length) {
    const nextA = i < A.length ? (i + 1 < A.length ? ta[i + 1] : ta[0] + 2 * Math.PI) : Infinity;
    const nextB = j < B.length ? (j + 1 < B.length ? tb[j + 1] : tb[0] + 2 * Math.PI) : Infinity;
    if (nextA <= nextB) { idx.push(A[i], A[(i + 1) % A.length], B[j % B.length]); i++; }
    else { idx.push(A[i % A.length], B[(j + 1) % B.length], B[j]); j++; }
  }
  void base;
  // face outward: the first triangle's normal against the direction from the axis
  let score = 0;
  for (let t = 0; t < idx.length; t += 3) {
    const [a, b, d] = [idx[t] * 3, idx[t + 1] * 3, idx[t + 2] * 3];
    const u = [P[b] - P[a], P[b + 1] - P[a + 1], P[b + 2] - P[a + 2]], v = [P[d] - P[a], P[d + 1] - P[a + 1], P[d + 2] - P[a + 2]];
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const r = [P[a] - c[0], P[a + 1] - c[1], P[a + 2] - c[2]], along = r[0] * ax[0] + r[1] * ax[1] + r[2] * ax[2];
    const out = [r[0] - ax[0] * along, r[1] - ax[1] * along, r[2] - ax[2] * along];
    score += n[0] * out[0] + n[1] * out[1] + n[2] * out[2];
  }
  if (score < 0) for (let t = 0; t < idx.length; t += 3) { const s = idx[t + 1]; idx[t + 1] = idx[t + 2]; idx[t + 2] = s; }
  return Uint32Array.from(idx);
}
