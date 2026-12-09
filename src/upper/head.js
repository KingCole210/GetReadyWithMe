// Her neck and head as a smooth shape (negative inside), world metres, y up, z forward. Built
// from the skull, the face's planes and its features: brow, eye sockets and lids, cheekbones,
// nose, lips, jaw and chin, ears; the neck with the muscles that run from behind the ears to the
// collarbones. The eyes themselves are separate (eyes.js) and sit in the sockets.

const clamp01 = v => Math.max(0, Math.min(1, v));
const smin = (a, b, k) => { if (a === Infinity) return b; const h = clamp01(0.5 + (0.5 * (b - a)) / k); return b + (a - b) * h - k * h * (1 - h); };
const smax = (a, b, k) => -smin(-a, -b, k);
function ellipsoid(x, y, z, c, r) {
  const px = (x - c[0]) / r[0], py = (y - c[1]) / r[1], pz = (z - c[2]) / r[2];
  const k0 = Math.hypot(px, py, pz), k1 = Math.hypot(px / r[0], py / r[1], pz / r[2]);
  return k1 < 1e-12 ? -Math.min(...r) : (k0 * (k0 - 1)) / k1;
}
function capsule(x, y, z, a, b, ra, rb = ra) {
  const bx = b[0] - a[0], by = b[1] - a[1], bz = b[2] - a[2], px = x - a[0], py = y - a[1], pz = z - a[2];
  const t = clamp01((px * bx + py * by + pz * bz) / (bx * bx + by * by + bz * bz));
  return Math.hypot(px - bx * t, py - by * t, pz - bz * t) - (ra + (rb - ra) * t);
}

// Measurements (metres) for a 1.68 m woman: crown 1.68, chin 1.455, eye line 1.568.
export const HEAD = {
  crown: 1.68, chin: 1.455, eyeY: 1.568,
  eye: { x: 0.0315, y: 1.568, z: 0.071, r: 0.0118 },          // eyeball centre and radius (left)
  // the neck is cut on this tilted plane (y = cut.y - z * cut.tilt): lower at the throat,
  // higher at the nape, so the whole chin is above it
  neckCut: { y: 1.455, tilt: 0.47 },
};

// Distance to the almond-shaped opening between the lids, in the plane facing forward.
function lidOpening(ax, y, z) {
  const E = HEAD.eye, u = (ax - E.x) / 0.0145, v = (y - E.y - 0.0008 + 0.0016 * (ax - E.x) / 0.0145) / 0.0058;
  // almond: narrower toward the corners, the outer corner a touch higher
  const w = 1 - 0.35 * u * u;
  return (Math.hypot(u, v / Math.max(0.15, w)) - 1) * 0.006;
}

export function headField(x, y, z) {
  const ax = Math.abs(x), E = HEAD.eye;
  // neck: a slightly forward-leaning column, fuller at the base
  let d = capsule(ax, y, z, [0, 1.37, -0.012], [0, 1.53, 0.004], 0.051, 0.046);
  d = smax(d, (Math.hypot(ax / 1.0, (z + 0.004) / 0.92) - 0.055) * 0.92, 0.04);                // a little flatter front to back
  d = smin(d, capsule(ax, y, z, [0.056, 1.535, -0.018], [0.014, 1.405, 0.038], 0.0095, 0.012), 0.016);   // the muscle from behind the ear to the collarbone
  if (y < 1.43) return d;                                     // nothing of the head reaches this low
  // skull and face
  d = smin(d, ellipsoid(ax, y, z, [0, 1.6, -0.012], [0.071, 0.087, 0.091]), 0.03);               // cranium
  d = smin(d, ellipsoid(ax, y, z, [0, 1.613, 0.03], [0.064, 0.052, 0.058]), 0.03);               // forehead
  d = smin(d, ellipsoid(ax, y, z, [0, 1.532, 0.028], [0.054, 0.07, 0.057]), 0.035);              // the face below the eyes
  d = smin(d, ellipsoid(ax, y, z, [0.043, 1.549, 0.05], [0.028, 0.02, 0.024]), 0.022);           // cheekbones, soft
  d = smin(d, capsule(ax, y, z, [0, 1.472, 0.064], [0.049, 1.5, -0.012], 0.016, 0.02), 0.03);    // jaw, chin to the angle below the ear
  d = smin(d, ellipsoid(ax, y, z, [0, 1.468, 0.072], [0.017, 0.013, 0.013]), 0.014);             // chin
  if (z < 0.04 || ax > 0.07 || y < 1.475 || y > 1.6) return withEars(d, ax, y, z);   // the features are all on the front of the face
  // brow ridge, then the eye sockets and the lids over the eyeballs
  d = smin(d, capsule(ax, y, z, [0.012, 1.583, 0.086], [0.05, 1.584, 0.068], 0.006, 0.004), 0.012);
  d = smax(d, -ellipsoid(ax, y, z, [E.x, E.y + 0.001, E.z + 0.012], [0.017, 0.0115, 0.011]), 0.008);   // socket
  const lids = smax(ellipsoid(ax, y, z, [E.x, E.y, E.z], [E.r + 0.0016, E.r + 0.0019, E.r + 0.0016]), -lidOpening(ax, y, z), 0.0012);
  d = smin(d, lids, 0.004);
  // nose: bridge, tip, the wings round the nostrils, and the nostrils
  d = smin(d, capsule(ax, y, z, [0, 1.572, 0.086], [0, 1.532, 0.099], 0.006, 0.008), 0.01);
  d = smin(d, ellipsoid(ax, y, z, [0, 1.528, 0.0995], [0.009, 0.0085, 0.0085]), 0.007);
  d = smin(d, ellipsoid(ax, y, z, [0.011, 1.5235, 0.092], [0.007, 0.006, 0.007]), 0.006);
  d = smax(d, -ellipsoid(ax, y, z, [0.006, 1.519, 0.0955], [0.003, 0.0018, 0.004]), 0.0015);
  // lips: the upper with its bow, the fuller lower, and the line between them
  d = smax(d, -capsule(x, y, z, [0, 1.519, 0.093], [0, 1.509, 0.093], 0.0016), 0.003);          // philtrum
  d = smin(d, ellipsoid(ax, y, z, [0.005, 1.5065, 0.0885], [0.019, 0.0052, 0.0075]), 0.007);     // upper lip
  d = smin(d, ellipsoid(ax, y, z, [0, 1.4958, 0.0862], [0.019, 0.0062, 0.0078]), 0.007);         // lower lip
  d = smax(d, -capsule(ax, y, z, [0, 1.5012, 0.097], [0.023, 1.5024, 0.084], 0.0006), 0.0012);  // mouth line
  return withEars(d, ax, y, z);
}

function withEars(d, ax, y, z) {
  if (ax < 0.055 || Math.abs(y - 1.562) > 0.045 || z > 0.02 || z < -0.045) return d;
  const ear = smin(ellipsoid(ax, y, z, [0.073, 1.561, -0.012], [0.0075, 0.029, 0.017]),
    capsule(ax, y, z, [0.07, 1.545, -0.006], [0.076, 1.586, -0.016], 0.004), 0.004);
  return smin(d, ear, 0.005);
}

// The plane the neck is cut on: points above it belong to the head's finer skin.
export function aboveNeckCut(x, y, z) {
  const C = HEAD.neckCut;
  return y - (C.y - z * C.tilt);
}
