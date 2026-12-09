// Garments cut from the body's surface: keep the part of the skin where some fields are all
// >= 0 (cutting triangles along the zero lines), lift it off the skin, and let fabric tension
// span the hollows. Used by the briefs and the shoes.

// The skin (or `surface`: the skin's layout with other positions and normals) cut along
// `fields` (each a function of a vertex {p, n}) between heights yMin..yMax.
// Returns vertices ({key, closed, p, n, uv}), triangles, and a lookup that merges the copies of
// a skin point (render copies and the midline seam).
export function cutFromSkin(body, fields, yMin, yMax, surface = body.render) {
  const P = surface.positions, Nn = surface.normals, M = body.render.metric, toClosed = body.render.toClosed;
  const I = body.render.indices;
  const nClosed = body.positions.length / 3, canon = new Int32Array(nClosed).map((_, i) => i);
  const find = i => { while (canon[i] !== i) i = canon[i] = canon[canon[i]]; return i; };
  for (let s = 0; s < body.seamPairs.length; s += 2) {
    const a = find(body.seamPairs[s]), b = find(body.seamPairs[s + 1]);
    if (a !== b) canon[Math.max(a, b)] = Math.min(a, b);
  }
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
    if (Math.max(...ys) < yMin || Math.min(...ys) > yMax) continue;
    fields.forEach((f, k) => { if (poly.length) poly = clip(poly, f, `f${k}`); });
    if (poly.length < 3) continue;
    const ids = poly.map(v => vertex(v.key, () => v));
    for (let i = 1; i + 1 < ids.length; i++) if (ids[0] !== ids[i] && ids[i] !== ids[i + 1] && ids[0] !== ids[i + 1]) tris.push(ids[0], ids[i], ids[i + 1]);
  }
  return { verts, tris, find, nClosed };
}

// Neighbours of each vertex, which vertices are on a cut edge, and the edge loops (in winding
// order, at least `minLoop` long).
export function topology(tris, n, minLoop = 8) {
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
  for (let t = 0; t < tris.length; t += 3) {
    for (let e = 0; e < 3; e++) {
      const a = tris[t + e], b = tris[t + (e + 1) % 3], k = a < b ? `${a},${b}` : `${b},${a}`;
      if (edgeUse.get(k) === 1) next.set(a, b);
    }
  }
  const loops = [], seen = new Uint8Array(n);
  for (const start of next.keys()) {
    if (seen[start]) continue;
    const loop = [];
    let v = start;
    while (v !== undefined && !seen[v]) { seen[v] = 1; loop.push(v); v = next.get(v); }
    if (loop.length > minLoop) loops.push(loop);
  }
  return { nb: nbr.map(s => Uint32Array.from(s)), onEdge, loops };
}

// Fabric tension: each free vertex moves toward its neighbours' middle, but only straight out
// from the skin (it never slides over it) and never below where it rests; edges hold still.
// Over a hollow the fabric lifts and spans it; on a curve it lies flat.
export function relax(x, rest, restN, nb, onEdge, passes) {
  const n = rest.length / 3, tmp = new Float32Array(n * 3);
  for (let it = 0; it < passes; it++) {
    for (let i = 0; i < n; i++) {
      const p = i * 3;
      if (onEdge[i] || nb[i].length === 0) { tmp[p] = x[p]; tmp[p + 1] = x[p + 1]; tmp[p + 2] = x[p + 2]; continue; }
      let ax = 0, ay = 0, az = 0;
      for (const j of nb[i]) { ax += x[j * 3]; ay += x[j * 3 + 1]; az += x[j * 3 + 2]; }
      const k = 1 / nb[i].length;
      const h = (x[p] - rest[p]) * restN[p] + (x[p + 1] - rest[p + 1]) * restN[p + 1] + (x[p + 2] - rest[p + 2]) * restN[p + 2];
      const pull = (ax * k - x[p]) * restN[p] + (ay * k - x[p + 1]) * restN[p + 1] + (az * k - x[p + 2]) * restN[p + 2];
      const hNew = Math.max(0, h + 0.5 * pull);
      tmp[p] = rest[p] + restN[p] * hNew; tmp[p + 1] = rest[p + 1] + restN[p + 1] * hNew; tmp[p + 2] = rest[p + 2] + restN[p + 2] * hNew;
    }
    x.set(tmp);
  }
  return x;
}

export function vertexNormals(x, tris, n) {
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
export function addBinding(band, loop, x, normals, nb, w, h) {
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

// An edge loop with its zig-zags taken out: the cut follows mesh triangles, so the vertices
// along it wander; those that stick out from the line of their neighbours are dropped.
export function smoothLoop(loop, x) {
  let out = loop.slice();
  for (let pass = 0; pass < 2; pass++) {
    const keep = [];
    for (let i = 0; i < out.length; i++) {
      const a = out[(i + out.length - 1) % out.length], v = out[i], b = out[(i + 1) % out.length];
      const ab = [0, 1, 2].map(c => x[b * 3 + c] - x[a * 3 + c]), av = [0, 1, 2].map(c => x[v * 3 + c] - x[a * 3 + c]);
      const L = Math.hypot(...ab) || 1, t = (av[0] * ab[0] + av[1] * ab[1] + av[2] * ab[2]) / (L * L);
      const off = Math.hypot(...av.map((d, c) => d - ab[c] * t));
      if (off < 0.35 * L || i % 2 === 1 || out.length < 24) keep.push(v);
    }
    out = keep;
  }
  return out;
}
