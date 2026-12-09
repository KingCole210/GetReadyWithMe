// Walking on the spot. A small skeleton (pelvis; per leg a thigh, shin and foot) is placed in
// the body from its landmarks, and every point of the body and of the clothes is carried by it
// with smooth weights that depend only on where the point sits at rest. So the skin, the briefs
// and the tights all move together, and the cloth keeps simulating in the resting frame.
import { smoothstep, clamp } from './mathx.js';
import { ARM } from './upper/arm.js';


// Ring centre of the left leg nearest height y.
function legCentre(body, y) {
  const r = body.rings[0], N = body.segments;
  let best = 0;
  for (let i = 0; i < r.y.length; i++) if (!r.pelvis[i] && Math.abs(r.y[i] - y) < Math.abs(r.y[best] - y)) best = i;
  let x = 0, z = 0;
  for (let k = 0; k < N; k++) { x += r.poly[(best * N + k) * 2]; z += r.poly[(best * N + k) * 2 + 1]; }
  return [x / N, z / N];
}

export function createSkeleton(body) {
  const L = body.landmarks, crotch = body.crotchY;
  const [kx, kz] = legCentre(body, L.knee), [ax, az] = legCentre(body, L.ankle + 0.01);
  const hipY = crotch + 0.075;
  // The foot's own frame (turned out by `turn`): fx toward the outer side, fz forward.
  const F = body.foot || { ax, az, turn: 0.07 }, c = Math.cos(F.turn), sn = Math.sin(F.turn);
  const fromFoot = (fx, y, fz) => [F.ax + fx * c + fz * sn, y, F.az - fx * sn + fz * c];
  const toFoot = (x, z) => { const qx = x - F.ax, qz = z - F.az; return [qx * c - qz * sn, qx * sn + qz * c]; };
  const sk = {
    crotch, hipY, kneeY: L.knee, ankleY: L.ankle,
    // joints of the left leg; the right mirrors in x
    hip: [0.085, hipY, 0.01], knee: [kx, L.knee, kz + 0.004], ankle: [ax, L.ankle, az],
    toe: [ax - 0.01, 0.0, az + 0.17], heel: [ax, 0.0, az - 0.05],
    // the toes hinge at the ball of the foot, across the foot
    ball: fromFoot(0.006, 0.02, 0.106), toeAxis: [c, 0, -sn],
    fromFoot, toFoot,
    shoe: null,                          // a shoe's stance and floor contacts (see heelStance)
    // the upper body: the spine bends at the waist and below the chest; the neck at its base
    cutY: body.cutY, spine: [0, body.cutY + 0.03, -0.01], chest: [0, 1.27, -0.012], neck: [0, 1.43, -0.006],
    shoulder: ARM.shoulder, elbow: ARM.elbow, wrist: ARM.wrist,
  };
  sk.contacts = [
    { p: sk.heel, bone: 2 }, { p: fromFoot(0.004, 0, 0.1), bone: 2 }, { p: sk.toe, bone: 3 },
  ];
  return sk;
}

// Ways of walking. rate: strides per second; hip/knee: swing sizes; push/strike: toe-off and
// heel-strike strength; roll/yaw: hip sway; cross: how far each foot is placed toward the middle
// (a catwalk puts one foot in front of the other).
export const GAITS = {
  Walk: { rate: 0.9, hip: 0.36, knee: 1.0, push: 0.32, strike: 0.2, roll: 0.035, yaw: 0.06, cross: 0.0, arms: 0.3 },
  Stroll: { rate: 0.72, hip: 0.27, knee: 0.85, push: 0.22, strike: 0.14, roll: 0.03, yaw: 0.05, cross: 0.0, arms: 0.2 },
  Catwalk: { rate: 0.95, hip: 0.34, knee: 0.9, push: 0.42, strike: 0.08, roll: 0.075, yaw: 0.11, cross: 0.07, arms: 0.17 },
};

// The pose at a point in the cycle (0..1): joint angles in radians, pitch about x (positive
// swings the leg forward / bends the knee / lifts the toes), cross (toward the middle), and a
// little pelvis motion.
export function walkPose(phase, gait = 'Walk') {
  const g = GAITS[gait] || GAITS.Walk;
  const leg = p => {
    const a = 2 * Math.PI * p;
    const wrap = q => ((q % 1) + 1.5) % 1 - 0.5;
    const swing = Math.exp(-Math.pow(wrap(p - 0.02) / 0.15, 2));       // knee folds as the leg swings through
    const strike = Math.exp(-Math.pow(wrap(p - 0.3) / 0.08, 2));       // and softens as the heel takes weight
    const push = Math.exp(-Math.pow(wrap(p + 0.18) / 0.08, 2));        // toes push off
    return {
      hip: g.hip * Math.sin(a) + 0.04,
      knee: 0.06 + g.knee * swing + g.strike * strike,
      ankle: 0.18 * swing - g.push * push + 0.12 * strike,
      toe: 1.1 * g.push * push,                                         // toes bend as she pushes off
      cross: g.cross,
    };
  };
  const a = 2 * Math.PI * phase;
  // each arm swings with the opposite leg; the elbow bends a little more as it comes forward
  const arm = p => { const sw = Math.sin(2 * Math.PI * p); return { swing: (g.arms || 0) * sw, bend: (g.arms || 0) * (0.25 + 0.35 * Math.max(0, sw)) }; };
  return {
    left: leg(phase), right: leg(phase + 0.5),
    leftArm: arm(phase + 0.5), rightArm: arm(phase),
    pelvis: { roll: g.roll * Math.sin(a), yaw: g.yaw * Math.sin(a), bob: 0 },
  };
}

// 3x4 matrices as flat arrays [r00 r01 r02 tx, r10 r11 r12 ty, r20 r21 r22 tz].
const IDENT = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0];
function mul(A, B) {
  const C = new Array(12);
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 4; c++) {
      C[r * 4 + c] = A[r * 4] * B[c] + A[r * 4 + 1] * B[4 + c] + A[r * 4 + 2] * B[8 + c] + (c === 3 ? A[r * 4 + 3] : 0);
    }
  }
  return C;
}
// rotation by `ang` about a unit axis through point p
function rotAxis(u, ang, p) {
  const c = Math.cos(ang), s = Math.sin(ang), t = 1 - c, [x, y, z] = u;
  const R = [t * x * x + c, t * x * y - s * z, t * x * z + s * y, 0, t * x * y + s * z, t * y * y + c, t * y * z - s * x, 0, t * x * z - s * y, t * y * z + s * x, t * z * z + c, 0];
  const T = [1, 0, 0, p[0], 0, 1, 0, p[1], 0, 0, 1, p[2]], Ti = [1, 0, 0, -p[0], 0, 1, 0, -p[1], 0, 0, 1, -p[2]];
  return mul(T, mul(R, Ti));
}
// rotation by `ang` about axis x (axis 0), y (1) or z (2), about point p
function rotAbout(axis, ang, p) {
  const c = Math.cos(ang), s = Math.sin(ang);
  let R;
  if (axis === 0) R = [1, 0, 0, 0, 0, c, -s, 0, 0, s, c, 0];
  else if (axis === 1) R = [c, 0, s, 0, 0, 1, 0, 0, -s, 0, c, 0];
  else R = [c, -s, 0, 0, s, c, 0, 0, 0, 0, 1, 0];
  const T = [1, 0, 0, p[0], 0, 1, 0, p[1], 0, 0, 1, p[2]], Ti = [1, 0, 0, -p[0], 0, 1, 0, -p[1], 0, 0, 1, -p[2]];
  return mul(T, mul(R, Ti));
}
const apply = (M, x, y, z) => [M[0] * x + M[1] * y + M[2] * z + M[3], M[4] * x + M[5] * y + M[6] * z + M[7], M[8] * x + M[9] * y + M[10] * z + M[11]];

// Bone matrices for a pose: per side [thigh, shin, foot, toes], plus the pelvis. A leg swinging
// forward is a rotation by -angle about x (z forward, y up). A shoe (`sk.shoe`) adds its stance
// (heels: the foot tipped down, the toes bent back flat) and decides what touches the floor.
// `root` ({ x, z, yaw }) places her in the room: where she stands and which way she faces.
export function poseBones(sk, pose, root = null) {
  const pelvisC = [0, sk.hipY, 0];
  let P = mul(rotAbout(1, pose.pelvis.yaw, pelvisC), rotAbout(2, pose.pelvis.roll, pelvisC));
  const side = (s, q) => {
    const m = p => [p[0] * s, p[1], p[2]];
    // The legs undo the hip sway so the feet stay under her, then angle in for a catwalk.
    const thigh = mul(P, mul(rotAbout(2, -pose.pelvis.roll - s * (q.cross || 0), m(sk.hip)), rotAbout(0, -q.hip, m(sk.hip))));
    const shin = mul(thigh, rotAbout(0, q.knee, m(sk.knee)));
    const st = sk.shoe ? sk.shoe.stance : null;
    const foot = mul(shin, rotAbout(0, -(q.ankle + (st ? st.ankle : 0)), m(sk.ankle)));
    const axis = [sk.toeAxis[0], 0, sk.toeAxis[2] * s];
    const toes = mul(foot, rotAxis(axis, -((q.toe || 0) + (st ? st.toe : 0)), m(sk.ball)));
    return [thigh, shin, foot, toes];
  };
  const bones = { pelvis: P, left: side(1, pose.left), right: side(-1, pose.right) };
  // her shoulders turn against her hips and stay level as the hips sway
  const twist = -pose.pelvis.yaw * 1.25, level = -pose.pelvis.roll * 0.85;
  const spine = mul(P, mul(rotAbout(1, twist * 0.5, sk.spine || [0, 1.13, 0]), rotAbout(2, level * 0.6, sk.spine || [0, 1.13, 0])));
  const chest = mul(spine, mul(rotAbout(1, twist * 0.5, sk.chest || [0, 1.27, 0]), rotAbout(2, level * 0.4, sk.chest || [0, 1.27, 0])));
  // arms: swing at the shoulder, bend at the elbow
  const arm = (s, q) => {
    const m = p => [p[0] * s, p[1], p[2]];
    const upperArm = mul(chest, rotAbout(0, -(q ? q.swing : 0), m(sk.shoulder || ARM.shoulder)));
    const forearm = mul(upperArm, rotAbout(0, -(q ? q.bend : 0), m(sk.elbow || ARM.elbow)));
    return [upperArm, forearm, forearm];
  };
  bones.upper = { spine, chest, neck: chest, left: arm(1, pose.leftArm), right: arm(-1, pose.rightArm) };
  // Keep her standing on the floor: lift or lower everything so the lowest heel or toe touches it.
  let low = Infinity;
  const contacts = sk.shoe ? sk.shoe.contacts : sk.contacts;
  for (const [s, b] of [[1, bones.left], [-1, bones.right]]) {
    for (const { p, bone } of contacts) low = Math.min(low, apply(b[bone], p[0] * s, p[1], p[2])[1]);
  }
  let lift = [1, 0, 0, 0, 0, 1, 0, -low, 0, 0, 1, 0];
  if (root) lift = mul(mul([1, 0, 0, root.x, 0, 1, 0, 0, 0, 0, 1, root.z], rotAbout(1, root.yaw, [0, 0, 0])), lift);
  bones.pelvis = mul(lift, P);
  for (const k of ['left', 'right']) bones[k] = bones[k].map(M => mul(lift, M));
  for (const k of ['spine', 'chest', 'neck']) bones.upper[k] = mul(lift, bones.upper[k]);
  for (const k of ['left', 'right']) bones.upper[k] = bones.upper[k].map(M => mul(lift, M));
  bones.drop = -low;
  return bones;
}

// Skin weights for a resting point: [pelvis, thigh, shin, foot, toes] and which side's leg.
export const WEIGHTS = 6;
export function weightsAt(sk, x, y, z, out) {
  const ax = Math.abs(x);
  let thigh = smoothstep(sk.hipY + 0.07, sk.hipY - 0.06, y);
  // where the legs join the body the two sides meet at the middle, which must stay with the
  // pelvis: fade the thigh out toward the middle over the whole joining zone
  thigh *= 1 - smoothstep(sk.crotch - 0.13, sk.crotch - 0.01, y) * (1 - smoothstep(0.004, 0.08, ax));
  const shin = smoothstep(sk.kneeY + 0.045, sk.kneeY - 0.045, y);
  const foot = smoothstep(sk.ankleY + 0.03, sk.ankleY - 0.015, y);
  // the toes: in front of a line across the ball (slanting back to the little toe), low down
  let toes = 0;
  if (sk.toFoot && y < 0.06) {
    const [fx, fz] = sk.toFoot(ax, z), hinge = 0.114 + (0.092 - 0.114) * clamp((fx + 0.024) / 0.06, 0, 1);
    toes = smoothstep(-0.022, 0.022, fz - hinge) * smoothstep(0.065, 0.045, y);
  }
  const f = thigh * shin * foot;
  out[0] = 1 - thigh; out[1] = thigh * (1 - shin); out[2] = thigh * shin * (1 - foot); out[3] = f * (1 - toes); out[4] = f * toes;
  out[5] = x >= 0 ? 1 : -1;
  return out;
}

// Blended matrix for weights w (from weightsAt).
export function blend(bones, w) {
  const leg = w[5] > 0 ? bones.left : bones.right, M = new Array(12);
  for (let i = 0; i < 12; i++) M[i] = w[0] * bones.pelvis[i] + w[1] * leg[0][i] + w[2] * leg[1][i] + w[3] * leg[2][i] + w[4] * leg[3][i];
  return M;
}

// A deformer for one set of resting points: weights are worked out once, then each call carries
// positions (and normals) into the current pose.
export function createDeformer(sk, rest) {
  const K = WEIGHTS, n = rest.length / 3, W = new Float32Array(n * K), w = new Array(K);
  for (let i = 0; i < n; i++) {
    weightsAt(sk, rest[i * 3], rest[i * 3 + 1], rest[i * 3 + 2], w);
    for (let k = 0; k < K; k++) W[i * K + k] = w[k];
  }
  return {
    weights: W,
    deform(bones, src, dst, nSrc = null, nDst = null) {
      const P = bones.pelvis, Lb = bones.left, Rb = bones.right;
      for (let i = 0; i < n; i++) {
        const o = i * K, leg = W[o + 5] > 0 ? Lb : Rb, a = W[o], b = W[o + 1], c = W[o + 2], d = W[o + 3], e = W[o + 4];
        const T = leg[0], S = leg[1], F = leg[2], G = leg[3];
        const x = src[i * 3], y = src[i * 3 + 1], z = src[i * 3 + 2];
        for (let r = 0; r < 3; r++) {
          const q = r * 4;
          const m0 = a * P[q] + b * T[q] + c * S[q] + d * F[q] + e * G[q];
          const m1 = a * P[q + 1] + b * T[q + 1] + c * S[q + 1] + d * F[q + 1] + e * G[q + 1];
          const m2 = a * P[q + 2] + b * T[q + 2] + c * S[q + 2] + d * F[q + 2] + e * G[q + 2];
          const m3 = a * P[q + 3] + b * T[q + 3] + c * S[q + 3] + d * F[q + 3] + e * G[q + 3];
          dst[i * 3 + r] = m0 * x + m1 * y + m2 * z + m3;
          if (nSrc) nDst[i * 3 + r] = m0 * nSrc[i * 3] + m1 * nSrc[i * 3 + 1] + m2 * nSrc[i * 3 + 2];
        }
        if (nSrc) {
          const l = Math.hypot(nDst[i * 3], nDst[i * 3 + 1], nDst[i * 3 + 2]) || 1;
          nDst[i * 3] /= l; nDst[i * 3 + 1] /= l; nDst[i * 3 + 2] /= l;
        }
      }
    },
  };
}

// Point and inverse helpers for single points (pinching while she walks).
export function carry(bones, sk, p) { return apply(blend(bones, weightsAt(sk, p[0], p[1], p[2], new Array(WEIGHTS))), p[0], p[1], p[2]); }
export function uncarry(bones, sk, restRef, p) {
  const M = blend(bones, weightsAt(sk, restRef[0], restRef[1], restRef[2], new Array(WEIGHTS)));
  // invert the 3x3 part (close to a rotation; solve exactly) and the translation
  const a = M[0], b = M[1], c = M[2], d = M[4], e = M[5], f = M[6], g = M[8], h = M[9], k = M[10];
  const det = a * (e * k - f * h) - b * (d * k - f * g) + c * (d * h - e * g);
  const x = p[0] - M[3], y = p[1] - M[7], z = p[2] - M[11];
  return [
    ((e * k - f * h) * x - (b * k - c * h) * y + (b * f - c * e) * z) / det,
    (-(d * k - f * g) * x + (a * k - c * g) * y - (a * f - c * d) * z) / det,
    ((d * h - e * g) * x - (a * h - b * g) * y + (a * e - b * d) * z) / det,
  ];
}

// Capsules along each thigh and shin in the current pose, for clothes that hang around the
// legs (the skirt and dress): [a, b, ra, rb].
export function legCapsules(bones, sk) {
  const out = [];
  for (const [s, b] of [[1, bones.left], [-1, bones.right]]) {
    const m = p => [p[0] * s, p[1], p[2]];
    const hip = apply(b[0], ...m([sk.hip[0], sk.crotch - 0.02, sk.hip[2] - 0.01]));
    const knee = apply(b[0], ...m(sk.knee)), kneeS = apply(b[1], ...m(sk.knee)), ankle = apply(b[1], ...m(sk.ankle));
    out.push([hip, knee, 0.078, 0.052], [kneeS, ankle, 0.05, 0.034]);
  }
  return out;
}

export const restBones = () => ({ pelvis: IDENT, left: [IDENT, IDENT, IDENT, IDENT], right: [IDENT, IDENT, IDENT, IDENT], upper: { spine: IDENT, chest: IDENT, neck: IDENT, left: [IDENT, IDENT, IDENT], right: [IDENT, IDENT, IDENT] }, drop: 0 });

// The arms as capsules (upper arm and forearm, each side), for the skirt to keep out of.
export function armCapsules(bones, sk) {
  const out = [];
  for (const [s, b] of [[1, bones.upper.left], [-1, bones.upper.right]]) {
    const m = p => [p[0] * s, p[1], p[2]];
    const sh = apply(b[0], ...m(sk.shoulder)), el = apply(b[0], ...m(sk.elbow)), elF = apply(b[1], ...m(sk.elbow)), wr = apply(b[1], ...m(sk.wrist));
    out.push([sh, el, ARM.upper.r[0], ARM.upper.r[1]], [elF, wr, ARM.fore.r[0], ARM.fore.r[1]]);
  }
  return out;
}

// Skin weights for a resting point of the upper body: [pelvis, spine, chest, upper arm, forearm,
// hand] and which side. At the waist join it's all pelvis, exactly as the lower body is there,
// so the two move together. `arm` (0..1) says how much the point belongs to an arm.
export const UPPER_WEIGHTS = 7;
export function upperWeightsAt(sk, x, y, z, out, arm = 0) {
  const s = smoothstep(sk.cutY + 0.004, sk.cutY + 0.09, y), c = smoothstep(1.2, 1.31, y);
  const S = sk.shoulder || ARM.shoulder, E = sk.elbow || ARM.elbow, d = ARM.upperDir;
  // near the top of the shoulder the skin goes with the chest; further down, with the arm
  const a = arm * smoothstep(S[1] + 0.03, S[1] - 0.07, y);
  const past = (Math.abs(x) - E[0]) * d[0] + (y - E[1]) * d[1] + (z - E[2]) * d[2];   // beyond the elbow
  const fore = smoothstep(-0.025, 0.025, past);
  const Wr = sk.wrist || ARM.wrist, fd = ARM.foreDir;
  const hand = smoothstep(-0.01, 0.015, (Math.abs(x) - Wr[0]) * fd[0] + (y - Wr[1]) * fd[1] + (z - Wr[2]) * fd[2]);
  out[0] = (1 - a) * (1 - s); out[1] = (1 - a) * s * (1 - c); out[2] = (1 - a) * s * c;
  out[3] = a * (1 - fore); out[4] = a * fore * (1 - hand); out[5] = a * fore * hand;
  out[6] = x >= 0 ? 1 : -1;
  return out;
}

export function createUpperDeformer(sk, rest, armShare = null) {
  const K = UPPER_WEIGHTS, n = rest.length / 3, W = new Float32Array(n * K), w = new Array(K);
  for (let i = 0; i < n; i++) {
    const x = rest[i * 3], y = rest[i * 3 + 1], z = rest[i * 3 + 2];
    upperWeightsAt(sk, x, y, z, w, armShare ? armShare(x, y, z) : 0);
    for (let k = 0; k < K; k++) W[i * K + k] = w[k];
  }
  return {
    weights: W,
    deform(bones, src, dst, nSrc = null, nDst = null) {
      const P = bones.pelvis, S = bones.upper.spine, C = bones.upper.chest, L = bones.upper.left, R = bones.upper.right;
      for (let i = 0; i < n; i++) {
        const o = i * K, a = W[o], b = W[o + 1], c = W[o + 2], e = W[o + 3], f = W[o + 4], g = W[o + 5], side = W[o + 6] > 0 ? L : R;
        const U = side[0], F = side[1], H = side[2], x = src[i * 3], y = src[i * 3 + 1], z = src[i * 3 + 2];
        for (let r = 0; r < 3; r++) {
          const q = r * 4;
          const m0 = a * P[q] + b * S[q] + c * C[q] + e * U[q] + f * F[q] + g * H[q];
          const m1 = a * P[q + 1] + b * S[q + 1] + c * C[q + 1] + e * U[q + 1] + f * F[q + 1] + g * H[q + 1];
          const m2 = a * P[q + 2] + b * S[q + 2] + c * C[q + 2] + e * U[q + 2] + f * F[q + 2] + g * H[q + 2];
          const m3 = a * P[q + 3] + b * S[q + 3] + c * C[q + 3] + e * U[q + 3] + f * F[q + 3] + g * H[q + 3];
          dst[i * 3 + r] = m0 * x + m1 * y + m2 * z + m3;
          if (nSrc) nDst[i * 3 + r] = m0 * nSrc[i * 3] + m1 * nSrc[i * 3 + 1] + m2 * nSrc[i * 3 + 2];
        }
        if (nSrc) {
          const l = Math.hypot(nDst[i * 3], nDst[i * 3 + 1], nDst[i * 3 + 2]) || 1;
          nDst[i * 3] /= l; nDst[i * 3 + 1] /= l; nDst[i * 3 + 2] /= l;
        }
      }
    },
  };
}

// A heeled shoe's stance: how far the foot tips down (and the toes bend back flat) so the bottom
// of her heel sits `heel` metres above the ball of the foot, and the points of the shoe that
// touch the floor, in the resting frame of the left foot (sole `sole` thick under the foot).
// For a flat shoe pass heel: 0.
export function heelStance(sk, { heel, sole = 0.004, heelAt = -0.022, tipForward = 0.006 }) {
  const ballBottom = [sk.ball[0], -sole, sk.ball[2]];
  const heelBottom = sk.fromFoot(0.0, -sole, heelAt);
  const pose = a => {
    const q = { left: { hip: 0, knee: 0, ankle: 0, toe: 0, cross: 0 }, right: { hip: 0, knee: 0, ankle: 0, toe: 0, cross: 0 }, pelvis: { roll: 0, yaw: 0, bob: 0 } };
    const keep = sk.shoe;
    sk.shoe = { stance: { ankle: -a, toe: a }, contacts: [{ p: ballBottom, bone: 3 }] };
    const b = poseBones(sk, q);
    sk.shoe = keep;
    return b;
  };
  let lo = 0, hi = 1.0;
  if (heel > 0) {
    for (let it = 0; it < 40; it++) {
      const mid = (lo + hi) / 2, b = pose(mid);
      const h = apply(b.left[2], ...heelBottom)[1] - apply(b.left[3], ...ballBottom)[1];
      if (h < heel) lo = mid; else hi = mid;
    }
  }
  const a = heel > 0 ? (lo + hi) / 2 : 0, b = pose(a), F = b.left[2];
  // the tip of the heel: straight down from the bottom of her heel to the floor (a touch
  // forward), carried back into the foot's resting frame
  const top = apply(F, ...heelBottom), floorY = apply(b.left[3], ...ballBottom)[1];
  const tipWorld = [top[0], floorY, top[2] + tipForward];
  const heelTip = heel > 0 ? unapply(F, tipWorld) : heelBottom;
  const toeTip = [sk.toe[0], -sole, sk.toe[2]];
  return {
    angle: a, stance: { ankle: -a, toe: a }, heel, sole,
    heelTop: heelBottom, heelTip, ball: ballBottom, toeTip,
    contacts: [{ p: heelTip, bone: 2 }, { p: ballBottom, bone: 3 }, { p: toeTip, bone: 3 }, { p: sk.fromFoot(0.004, -sole, 0.07), bone: 2 }],
    // a world point at the stance carried back to the foot's rest frame, for building heels
    toRest: p => unapply(F, p), atStance: p => apply(F, ...p),
  };
}
function unapply(M, p) {
  const a = M[0], b = M[1], c = M[2], d = M[4], e = M[5], f = M[6], g = M[8], h = M[9], k = M[10];
  const det = a * (e * k - f * h) - b * (d * k - f * g) + c * (d * h - e * g);
  const x = p[0] - M[3], y = p[1] - M[7], z = p[2] - M[11];
  return [
    ((e * k - f * h) * x - (b * k - c * h) * y + (b * f - c * e) * z) / det,
    (-(d * k - f * g) * x + (a * k - c * g) * y - (a * f - c * d) * z) / det,
    ((d * h - e * g) * x - (a * h - b * g) * y + (a * e - b * d) * z) / det,
  ];
}
export { apply as applyMatrix, clamp };

// How far she has moved forward at each point of a stride, so the foot on the ground stays put:
// her body travels exactly as far as the planted heel or toe slides back under her.
// Returns { length (metres per stride), speed (metres per second), at(phase) (metres into the stride) }.
export function strideTravel(sk, gait = 'Walk') {
  const g = GAITS[gait] || GAITS.Walk, K = 240, table = new Float64Array(K + 1);
  const points = sk.shoe ? sk.shoe.contacts : sk.contacts;
  const contact = (b, pick) => {
    let best = null;
    for (const [leg, s] of [[b.left, 1], [b.right, -1]]) points.forEach(({ p, bone }, k) => {
      const q = apply(leg[bone], p[0] * s, p[1], p[2]), key = `${s}:${k}`;
      if (pick ? pick === key : (!best || q[1] < best.q[1])) best = { q, key };
    });
    return best;
  };
  for (let k = 1; k <= K; k++) {
    const a = poseBones(sk, walkPose((k - 1) / K, gait)), b = poseBones(sk, walkPose(k / K, gait));
    const was = contact(a), now = contact(b, was.key);
    table[k] = table[k - 1] + Math.max(0, was.q[2] - now.q[2]);
  }
  const length = table[K];
  return {
    length, speed: length * g.rate,
    at(phase) {
      const f = (((phase % 1) + 1) % 1) * K, i = Math.min(K - 1, Math.floor(f)), t = f - i;
      return table[i] + (table[i + 1] - table[i]) * t;
    },
  };
}

// Pacing toward the camera and back: she walks along a line pointing at `angle` (the camera's
// direction round her) through where she stands now (`from`), no further than `half` from the
// middle of the room, turns round at each end and walks back.
export function createPace(angle, half = 0.42, turnTime = 1.3, from = { x: 0, z: 0 }) {
  const dx = Math.sin(angle), dz = Math.cos(angle), along = from.x * dx + from.z * dz;
  const ox = from.x - dx * along, oz = from.z - dz * along;          // the line's nearest point to the middle
  const st = { s: Math.max(-half, Math.min(half, along)), dir: 1, turn: 0, yaw: angle };
  const facing = d => (d > 0 ? angle : angle + Math.PI);
  return {
    state: st,
    advance(dt, speed) {
      if (st.turn > 0) {                          // turning round, a few small steps
        st.turn = Math.max(0, st.turn - dt / turnTime);
        const done = 1 - st.turn;
        st.yaw = facing(-st.dir) + Math.PI * (done * done * (3 - 2 * done));
        st.s = Math.max(-half, Math.min(half, st.s + st.dir * speed * 0.15 * dt));
      } else {
        st.s += st.dir * speed * dt;
        if (st.s * st.dir >= half) { st.s = half * st.dir; st.dir = -st.dir; st.turn = 1; }
        st.yaw = facing(st.dir);
      }
      return { x: ox + dx * st.s, z: oz + dz * st.s, yaw: st.yaw, turning: st.turn > 0 };
    },
  };
}
