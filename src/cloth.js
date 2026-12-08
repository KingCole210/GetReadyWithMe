// Cloth solver: small-steps XPBD (one constraint pass per substep), with strain limiting
// so fabric can stretch only so far, and a clamped grab so no pull can tear or fling it.

export function createCloth(rest, invMass) {
  const n = rest.length / 3;
  return {
    n,
    rest: new Float32Array(rest),
    x: new Float64Array(rest),
    prev: new Float64Array(rest),
    v: new Float64Array(rest.length),
    w: invMass ? new Float32Array(invMass) : new Float32Array(n).fill(1),
    active: new Uint8Array(n).fill(1),
    build: { a: [], b: [], len: [], comp: [], max: [] },
    dist: null,
    attachIdx: new Uint32Array(0),
    attachComp: new Float32Array(0),
    grabbed: null,
    vmax: 10,
  };
}

export function addDistances(cloth, pairs, compliance, maxStrain = Infinity) {
  const B = cloth.build, r = cloth.rest;
  for (let e = 0; e < pairs.length; e += 2) {
    const i = pairs[e], j = pairs[e + 1];
    const len = Math.hypot(r[i * 3] - r[j * 3], r[i * 3 + 1] - r[j * 3 + 1], r[i * 3 + 2] - r[j * 3 + 2]);
    B.a.push(i); B.b.push(j); B.len.push(len); B.comp.push(compliance);
    const limit = Number.isFinite(maxStrain) ? maxStrain : compliance === 0 ? 0.005 : Infinity;
    B.max.push(Number.isFinite(limit) ? len * (1 + limit) : Infinity);
  }
  cloth.dist = null;
}

export function setAttach(cloth, indices, compliance) {
  const idx = [...cloth.attachIdx], comp = [...cloth.attachComp];
  for (const i of indices) { idx.push(i); comp.push(compliance); }
  cloth.attachIdx = Uint32Array.from(idx);
  cloth.attachComp = Float32Array.from(comp);
}

// Grabbed particles keep their offset from the anchor and follow the target.
// The target never strays more than maxDist from the anchor. With `reach`, fabric too far
// from the target along its own path is dragged along; turn it off for cloth pinned elsewhere.
export function grab(cloth, indices, weights, anchor, { compliance = 0, maxDist = 0.5, reach = true } = {}) {
  const off = new Float32Array(indices.length * 3);
  for (let k = 0; k < indices.length; k++) {
    const i = indices[k];
    off[k * 3] = cloth.x[i * 3] - anchor[0];
    off[k * 3 + 1] = cloth.x[i * 3 + 1] - anchor[1];
    off[k * 3 + 2] = cloth.x[i * 3 + 2] - anchor[2];
  }
  pack(cloth);
  cloth.grabbed = {
    idx: Uint32Array.from(indices), wt: Float32Array.from(weights), off,
    anchor: [...anchor], target: [...anchor], compliance, maxDist,
    reach: reach ? pathLengths(cloth, indices, anchor) : null,
  };
  const r = cloth.grabbed.reach;
  if (r) {
    const { a, b } = cloth.dist;
    const order = Array.from({ length: a.length }, (_, c) => c);
    const key = c => Math.min(r[a[c]], r[b[c]]);
    order.sort((p, q) => key(p) - key(q));
    cloth.grabbed.order = Uint32Array.from(order);
  }
}

// Rest path length along edges from the anchor to every particle (Infinity if unreachable),
// stretched by the tightest strain limit. A grab drags far fabric along instead of tearing it.
function pathLengths(cloth, indices, anchor) {
  const { n, rest, dist } = cloth;
  if (!dist.limited) return null;
  const adjStart = new Uint32Array(n + 1), cnt = new Uint32Array(n);
  const limitedEdge = c => dist.max[c] !== Infinity;   // only edges that cannot stretch freely bound the reach
  for (let c = 0; c < dist.a.length; c++) if (limitedEdge(c)) { cnt[dist.a[c]]++; cnt[dist.b[c]]++; }
  for (let i = 0; i < n; i++) adjStart[i + 1] = adjStart[i] + cnt[i];
  const adj = new Uint32Array(adjStart[n]), adjLen = new Float32Array(adjStart[n]), fill = adjStart.slice(0, n);
  let ratio = Infinity;
  for (let c = 0; c < dist.a.length; c++) {
    if (!limitedEdge(c)) continue;
    const i = dist.a[c], j = dist.b[c];
    adj[fill[i]] = j; adjLen[fill[i]++] = dist.len[c];
    adj[fill[j]] = i; adjLen[fill[j]++] = dist.len[c];
    if (dist.max[c] !== Infinity && dist.len[c] > 0) ratio = Math.min(ratio, dist.max[c] / dist.len[c]);
  }
  const reach = new Float64Array(n).fill(Infinity), heap = [];   // float64: float32 rounding would mark fresh entries stale
  const push = (d, i) => { heap.push([d, i]); let k = heap.length - 1; while (k > 0) { const p = (k - 1) >> 1; if (heap[p][0] <= heap[k][0]) break; [heap[p], heap[k]] = [heap[k], heap[p]]; k = p; } };
  const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let k = 0; for (;;) { const l = 2 * k + 1, r = l + 1; let m = k; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === k) break; [heap[m], heap[k]] = [heap[k], heap[m]]; k = m; } } return top; };
  for (const i of indices) {
    const d = Math.hypot(rest[i * 3] - anchor[0], rest[i * 3 + 1] - anchor[1], rest[i * 3 + 2] - anchor[2]);
    if (d < reach[i]) { reach[i] = d; push(d, i); }
  }
  while (heap.length) {
    const [d, i] = pop();
    if (d > reach[i]) continue;
    for (let e = adjStart[i]; e < adjStart[i + 1]; e++) {
      const j = adj[e], nd = d + adjLen[e];
      if (nd < reach[j]) { reach[j] = nd; push(nd, j); }
    }
  }
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = reach[i] * ratio;
  return out;
}

export function setGrabTarget(cloth, target) {
  const g = cloth.grabbed;
  if (!g) return;
  const dx = target[0] - g.anchor[0], dy = target[1] - g.anchor[1], dz = target[2] - g.anchor[2];
  const d = Math.hypot(dx, dy, dz);
  if (!Number.isFinite(d)) return;
  const s = d > g.maxDist ? g.maxDist / d : 1;
  g.target[0] = g.anchor[0] + dx * s; g.target[1] = g.anchor[1] + dy * s; g.target[2] = g.anchor[2] + dz * s;
}

export function releaseGrab(cloth) {
  cloth.grabbed = null;
}

function pack(cloth) {
  if (cloth.dist) return;
  const B = cloth.build;
  cloth.dist = {
    a: Uint32Array.from(B.a), b: Uint32Array.from(B.b), len: Float32Array.from(B.len),
    comp: Float32Array.from(B.comp), max: Float32Array.from(B.max),
    limited: B.max.some(Number.isFinite),
    limitedIdx: Uint32Array.from(B.max.map((m, c) => (Number.isFinite(m) ? c : -1)).filter(c => c >= 0)),
  };
  cloth.slW = new Float32Array(cloth.n);
}

export function stepCloth(cloth, dt, opts = {}) {
  const { substeps = 8, gravity = [0, -9.81, 0], damping = 2, collide, force, polish = 1, strainPasses = 8 } = opts;
  dt = Math.min(dt, 1 / 30);
  if (!(dt > 0)) return;
  pack(cloth);
  const { n, x, prev, v, w, active, rest, dist, attachIdx, attachComp, grabbed: g, vmax } = cloth;
  const h = dt / substeps, h2 = h * h, keep = Math.max(0, 1 - damping * h);
  const gx = gravity[0] * h, gy = gravity[1] * h, gz = gravity[2] * h;

  // Inverse masses for strain limiting: the core of a grab holds firm.
  const slW = cloth.slW, we = cloth.we || (cloth.we = new Float32Array(n));
  for (let i = 0; i < n; i++) we[i] = slW[i] = active[i] ? w[i] : 0;
  if (g && g.compliance === 0) for (let k = 0; k < g.idx.length; k++) if (g.wt[k] >= 0.99) slW[g.idx[k]] = 0;

  // Masses and compliances don't change within a frame, so each constraint's XPBD
  // denominator is worked out once here instead of once per substep.
  const { a, b, len, comp, max } = dist;
  const m = a.length;
  const den = cloth.den && cloth.den.length === m ? cloth.den : (cloth.den = new Float32Array(m));
  for (let c = 0; c < m; c++) {
    const ws = we[a[c]] + we[b[c]];
    den[c] = ws === 0 ? 0 : 1 / (ws + comp[c] / h2);
  }
  const af = cloth.af && cloth.af.length === attachIdx.length ? cloth.af : (cloth.af = new Float32Array(attachIdx.length));
  for (let k = 0; k < attachIdx.length; k++) {
    const wi = we[attachIdx[k]];
    af[k] = wi === 0 ? 0 : wi / (wi + attachComp[k] / h2);
  }

  for (let s = 0; s < substeps; s++) {
    if (force) force(cloth, h);
    for (let i = 0; i < n; i++) {
      const p = i * 3;
      if (we[i] === 0) { v[p] = v[p + 1] = v[p + 2] = 0; continue; }
      let vx = v[p] + gx, vy = v[p + 1] + gy, vz = v[p + 2] + gz;
      const sp2 = vx * vx + vy * vy + vz * vz;
      if (sp2 > vmax * vmax) { const k = vmax / Math.sqrt(sp2); vx *= k; vy *= k; vz *= k; }
      prev[p] = x[p]; prev[p + 1] = x[p + 1]; prev[p + 2] = x[p + 2];
      x[p] += vx * h; x[p + 1] += vy * h; x[p + 2] += vz * h;
    }

    // Distance constraints, always in the same order: alternating sweeps ping-pong between
    // two unconverged states and turn the difference into jitter.
    for (let c = 0; c < m; c++) {
      const d = den[c];
      if (d === 0) continue;
      const i = a[c], j = b[c], wi = we[i], wj = we[j];
      const pi = i * 3, pj = j * 3;
      const dx = x[pj] - x[pi], dy = x[pj + 1] - x[pi + 1], dz = x[pj + 2] - x[pi + 2];
      const l = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (l < 1e-12) continue;
      const dl = -(l - len[c]) * d / l;
      x[pi] -= wi * dl * dx; x[pi + 1] -= wi * dl * dy; x[pi + 2] -= wi * dl * dz;
      x[pj] += wj * dl * dx; x[pj + 1] += wj * dl * dy; x[pj + 2] += wj * dl * dz;
    }

    // Zero-length springs back to the rest pose.
    for (let k = 0; k < attachIdx.length; k++) {
      const f = af[k];
      if (f === 0) continue;
      const p = attachIdx[k] * 3;
      x[p] -= (x[p] - rest[p]) * f; x[p + 1] -= (x[p + 1] - rest[p + 1]) * f; x[p + 2] -= (x[p + 2] - rest[p + 2]) * f;
    }

    // The grab.
    if (g) {
      for (let k = 0; k < g.idx.length; k++) {
        const i = g.idx[k];
        if (!active[i] || w[i] === 0 || g.wt[k] <= 0) continue;
        const p = i * 3;
        const tx = g.target[0] + g.off[k * 3], ty = g.target[1] + g.off[k * 3 + 1], tz = g.target[2] + g.off[k * 3 + 2];
        const f = w[i] / (w[i] + g.compliance / (g.wt[k] * h2));
        x[p] += (tx - x[p]) * f; x[p + 1] += (ty - x[p + 1]) * f; x[p + 2] += (tz - x[p + 2]) * f;
      }
    }

    // Strain limiting then collisions; `polish` repeats the pair so both hold at once.
    for (let it = 0; it < polish; it++) {
      // Strain limiting: no edge may pass its maximum length.
      if (dist.limited) {
        const lidx = dist.limitedIdx, order = g && g.order, count = order ? m : lidx.length;
        for (let pass = 0; pass < strainPasses; pass++) {
          if (g && g.reach) pullWithinReach(cloth, g);
          let worst = 0;
          for (let q = 0; q < count; q++) {
            const c = order ? order[q] : lidx[q];   // fixed order: alternating passes ping-pong
            const lim = max[c];
            if (lim === Infinity) continue;
            const i = a[c], j = b[c];
            let wi = slW[i], wj = slW[j];
            if (order) { const ri = g.reach[i], rj = g.reach[j]; if (ri < rj && wj > 0) wi = 0; else if (rj < ri && wi > 0) wj = 0; }
            const pi = i * 3, pj = j * 3;
            const dx = x[pj] - x[pi], dy = x[pj + 1] - x[pi + 1], dz = x[pj + 2] - x[pi + 2];
            const l = Math.sqrt(dx * dx + dy * dy + dz * dz);
            if (l <= lim || wi + wj === 0) continue;
            worst = Math.max(worst, l / lim - 1);
            const k = (l - lim) / l / (wi + wj);
            x[pi] += wi * k * dx; x[pi + 1] += wi * k * dy; x[pi + 2] += wi * k * dz;
            x[pj] -= wj * k * dx; x[pj + 1] -= wj * k * dy; x[pj + 2] -= wj * k * dz;
          }
          if (worst < 1e-3) break;
        }
      } else if (g && g.reach) {
        pullWithinReach(cloth, g);
      }

      if (collide) collide(cloth);
    }

    const inv = 1 / h;
    for (let i = 0; i < n; i++) {
      const p = i * 3;
      if (we[i] === 0) continue;
      v[p] = (x[p] - prev[p]) * inv * keep; v[p + 1] = (x[p + 1] - prev[p + 1]) * inv * keep; v[p + 2] = (x[p + 2] - prev[p + 2]) * inv * keep;
    }
  }
}

// Nothing may sit farther from the grab target than its stretched path length along the fabric.
function pullWithinReach(cloth, g) {
  const { n, x, w, active } = cloth, [tx, ty, tz] = g.target, reach = g.reach;
  for (let i = 0; i < n; i++) {
    const r = reach[i];
    if (r === Infinity || !active[i] || w[i] === 0) continue;
    const p = i * 3, dx = x[p] - tx, dy = x[p + 1] - ty, dz = x[p + 2] - tz;
    const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (d <= r) continue;
    const k = r / d;
    x[p] = tx + dx * k; x[p + 1] = ty + dy * k; x[p + 2] = tz + dz * k;
  }
}
