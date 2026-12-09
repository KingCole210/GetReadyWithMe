// Her upper body as a smooth shape: anatomical pieces blended together, in world metres (y up,
// z forward, x to her left). Negative inside. The left side is modelled; the right mirrors it.
// Near the waist it becomes exactly the cross-section of the top ring of her lower body, so the
// two pieces of skin meet without a step.

export const smin = (a, b, k) => { const h = Math.max(0, Math.min(1, 0.5 + (0.5 * (b - a)) / k)); return b + (a - b) * h - k * h * (1 - h); };
export const smax = (a, b, k) => -smin(-a, -b, k);
const clamp01 = v => Math.max(0, Math.min(1, v));
const sstep = (a, b, v) => { const t = clamp01((v - a) / (b - a)); return t * t * (3 - 2 * t); };

export function ellipsoid(x, y, z, c, r) {
  const px = (x - c[0]) / r[0], py = (y - c[1]) / r[1], pz = (z - c[2]) / r[2];
  const k0 = Math.hypot(px, py, pz), k1 = Math.hypot(px / r[0], py / r[1], pz / r[2]);
  return k1 < 1e-12 ? -Math.min(...r) : (k0 * (k0 - 1)) / k1;
}
export function capsule(x, y, z, a, b, r) {
  const bx = b[0] - a[0], by = b[1] - a[1], bz = b[2] - a[2], px = x - a[0], py = y - a[1], pz = z - a[2];
  const t = clamp01((px * bx + py * by + pz * bz) / (bx * bx + by * by + bz * bz));
  const rr = Array.isArray(r) ? r[0] + (r[1] - r[0]) * t : r;
  return Math.hypot(px - bx * t, py - by * t, pz - bz * t) - rr;
}

// Signed distance (2D) to a closed polygon given as [x0, z0, x1, z1, ...].
export function polygonDistance(poly) {
  const n = poly.length / 2;
  return (x, z) => {
    let d = Infinity, inside = false;
    for (let i = 0, j = n - 1; i < n; j = i++) {
      const xi = poly[i * 2], zi = poly[i * 2 + 1], xj = poly[j * 2], zj = poly[j * 2 + 1];
      const ex = xi - xj, ez = zi - zj, wx = x - xj, wz = z - zj;
      const t = clamp01((wx * ex + wz * ez) / (ex * ex + ez * ez));
      d = Math.min(d, Math.hypot(wx - ex * t, wz - ez * t));
      if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
    }
    return inside ? -d : d;
  };
}

// The measurements the torso is built from (her own frame, metres).
export const TORSO = {
  waistTop: 0.035,                  // how far above the cut the waist shape takes over
  rib: { c: [0, 1.236, -0.01], r: [0.104, 0.13, 0.084] },
  abdomen: { a: 0.126, b: 0.08, cz: 0.006, top: 1.2, bottom: 1.06 },
  breast: { c: [0.075, 1.222, 0.063], r: [0.07, 0.066, 0.056], sagBelow: 1.2, lift: 0.006 },
  pec: { c: [0.068, 1.3, 0.03], r: [0.085, 0.05, 0.058] },
  trap: { a: [0.03, 1.385, -0.014], b: [0.155, 1.362, -0.012], r: [0.042, 0.03] },
  shoulder: [0.178, 1.372, -0.006],
  deltoid: { c: [0.176, 1.33, -0.004], r: [0.05, 0.062, 0.052] },
  armStub: { a: [0.18, 1.34, -0.004], b: [0.186, 1.3, -0.004], r: 0.044 },
  scapula: { c: [0.074, 1.3, -0.074], r: [0.058, 0.072, 0.028] },
  clavicle: { a: [0.018, 1.405, 0.048], b: [0.148, 1.392, 0.008], r: 0.0075 },
  neck: { a: 0.052, b: 0.048, cz: -0.004, from: 1.37, top: 1.47 },
  latsLow: { c: [0.092, 1.2, -0.022], r: [0.03, 0.08, 0.06] },
};

export function torsoField(body) {
  const T = TORSO, cut = body.cutY;
  // the waist: the full outline of the lower body's top ring (outer arcs of both halves)
  const N = body.segments, No = body.outer, P = body.positions, right = body.legs[1].ringStart * N;
  const poly = [];
  for (let k = 0; k <= No; k++) poly.push(P[k * 3], P[k * 3 + 2]);
  for (let k = No - 1; k >= 1; k--) poly.push(P[(right + k) * 3], P[(right + k) * 3 + 2]);
  const waist = polygonDistance(poly);

  function torso(x, y, z) {
    const ax = Math.abs(x);
    // abdomen: an elliptic column, narrowest at the waist, rounding into the ribs
    const A = T.abdomen, flare = 1 - 0.07 * sstep(1.1, 1.19, y);
    let d = (Math.hypot(ax / (A.a * flare), (z - A.cz) / A.b) - 1) * A.b;
    d = smax(smax(d, A.bottom - y, 0.02), y - A.top, 0.04);
    d = smin(d, ellipsoid(ax, y, z, T.rib.c, T.rib.r), 0.05);
    d = smin(d, ellipsoid(ax, y, z, T.latsLow.c, T.latsLow.r), 0.04);
    // chest
    const B = T.breast, by = y < B.c[1] + B.lift ? B.r[1] : B.r[1] * 0.88;
    d = smin(d, ellipsoid(ax, y, z, [B.c[0], B.c[1] + B.lift, B.c[2]], [B.r[0], by, B.r[2]]), 0.028);
    d = smin(d, ellipsoid(ax, y, z, T.pec.c, T.pec.r), 0.035);
    // shoulders, back
    d = smin(d, capsule(ax, y, z, T.trap.a, T.trap.b, T.trap.r), 0.04);
    d = smin(d, ellipsoid(ax, y, z, T.deltoid.c, T.deltoid.r), 0.03);
    d = smin(d, capsule(ax, y, z, T.armStub.a, T.armStub.b, T.armStub.r), 0.02);
    d = smin(d, ellipsoid(ax, y, z, T.scapula.c, T.scapula.r), 0.03);
    d = smin(d, capsule(ax, y, z, T.clavicle.a, T.clavicle.b, T.clavicle.r), 0.012);
    // the hollow down the spine
    d = smax(d, -capsule(x, y, z, [0, 1.12, -0.1], [0, 1.36, -0.095], 0.01), 0.012);
    // neck stub (the head comes later)
    const Nk = T.neck;
    const neck = smax((Math.hypot(ax / Nk.a, (z - Nk.cz) / Nk.b) - 1) * Nk.b, Nk.from - y, 0.02);
    d = smin(d, neck, 0.02);
    return d;
  }

  return (x, y, z) => {
    const w = sstep(cut + 0.004, cut + T.waistTop, y);
    let d = w >= 1 ? torso(x, y, z) : w <= 0 ? waist(x, z) : waist(x, z) * (1 - w) + torso(x, y, z) * w;
    d = smax(d, cut - 0.015 - y, 0.004);                 // closed below the join
    d = smax(d, y - T.neck.top, 0.006);                 // and at the top of the neck stub
    return d;
  };
}
