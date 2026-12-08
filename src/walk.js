// Walking on the spot. A small skeleton (pelvis; per leg a thigh, shin and foot) is placed in
// the body from its landmarks, and every point of the body and of the clothes is carried by it
// with smooth weights that depend only on where the point sits at rest. So the skin, the briefs
// and the tights all move together, and the cloth keeps simulating in the resting frame.
import { smoothstep, clamp } from './mathx.js';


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
  return {
    crotch, hipY, kneeY: L.knee, ankleY: L.ankle,
    // joints of the left leg; the right mirrors in x
    hip: [0.085, hipY, 0.01], knee: [kx, L.knee, kz + 0.004], ankle: [ax, L.ankle, az],
    toe: [ax - 0.01, 0.0, az + 0.17], heel: [ax, 0.0, az - 0.05],
  };
}

// Ways of walking. rate: strides per second; hip/knee: swing sizes; push/strike: toe-off and
// heel-strike strength; roll/yaw: hip sway; cross: how far each foot is placed toward the middle
// (a catwalk puts one foot in front of the other).
export const GAITS = {
  Walk: { rate: 0.9, hip: 0.36, knee: 1.0, push: 0.32, strike: 0.2, roll: 0.035, yaw: 0.06, cross: 0.0 },
  Stroll: { rate: 0.72, hip: 0.27, knee: 0.85, push: 0.22, strike: 0.14, roll: 0.03, yaw: 0.05, cross: 0.0 },
  Catwalk: { rate: 0.95, hip: 0.34, knee: 0.9, push: 0.42, strike: 0.08, roll: 0.075, yaw: 0.11, cross: 0.07 },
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
      cross: g.cross,
    };
  };
  const a = 2 * Math.PI * phase;
  return {
    left: leg(phase), right: leg(phase + 0.5),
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

// Bone matrices for a pose: per side [thigh, shin, foot], plus the pelvis. A leg swinging forward
// is a rotation by -angle about x (z forward, y up).
// `root` ({ x, z, yaw }) places her in the room: where she stands and which way she faces.
export function poseBones(sk, pose, root = null) {
  const pelvisC = [0, sk.hipY, 0];
  let P = mul(rotAbout(1, pose.pelvis.yaw, pelvisC), rotAbout(2, pose.pelvis.roll, pelvisC));
  const side = (s, q) => {
    const m = p => [p[0] * s, p[1], p[2]];
    // The legs undo the hip sway so the feet stay under her, then angle in for a catwalk.
    const thigh = mul(P, mul(rotAbout(2, -pose.pelvis.roll - s * (q.cross || 0), m(sk.hip)), rotAbout(0, -q.hip, m(sk.hip))));
    const shin = mul(thigh, rotAbout(0, q.knee, m(sk.knee)));
    const foot = mul(shin, rotAbout(0, -q.ankle, m(sk.ankle)));
    return [thigh, shin, foot];
  };
  const bones = { pelvis: P, left: side(1, pose.left), right: side(-1, pose.right) };
  // Keep her standing on the floor: lift or lower everything so the lowest heel or toe touches it.
  let low = Infinity;
  for (const [s, b] of [[1, bones.left], [-1, bones.right]]) {
    for (const p of [sk.toe, sk.heel]) low = Math.min(low, apply(b[2], p[0] * s, p[1], p[2])[1]);
  }
  let lift = [1, 0, 0, 0, 0, 1, 0, -low, 0, 0, 1, 0];
  if (root) lift = mul(mul([1, 0, 0, root.x, 0, 1, 0, 0, 0, 0, 1, root.z], rotAbout(1, root.yaw, [0, 0, 0])), lift);
  bones.pelvis = mul(lift, P);
  for (const k of ['left', 'right']) bones[k] = bones[k].map(M => mul(lift, M));
  bones.drop = -low;
  return bones;
}

// Skin weights for a resting point: [pelvis, thigh, shin, foot] and which side's leg.
export function weightsAt(sk, x, y, z, out) {
  const ax = Math.abs(x);
  let thigh = smoothstep(sk.hipY + 0.07, sk.hipY - 0.06, y);
  // where the legs join the body the two sides meet at the middle, which must stay with the
  // pelvis: fade the thigh out toward the middle over the whole joining zone
  thigh *= 1 - smoothstep(sk.crotch - 0.13, sk.crotch - 0.01, y) * (1 - smoothstep(0.004, 0.08, ax));
  const shin = smoothstep(sk.kneeY + 0.045, sk.kneeY - 0.045, y);
  const foot = smoothstep(sk.ankleY + 0.03, sk.ankleY - 0.015, y);
  out[0] = 1 - thigh; out[1] = thigh * (1 - shin); out[2] = thigh * shin * (1 - foot); out[3] = thigh * shin * foot;
  out[4] = x >= 0 ? 1 : -1;
  return out;
}

// Blended matrix for weights w (from weightsAt).
export function blend(bones, w) {
  const leg = w[4] > 0 ? bones.left : bones.right, M = new Array(12);
  for (let i = 0; i < 12; i++) M[i] = w[0] * bones.pelvis[i] + w[1] * leg[0][i] + w[2] * leg[1][i] + w[3] * leg[2][i];
  return M;
}

// A deformer for one set of resting points: weights are worked out once, then each call carries
// positions (and normals) into the current pose.
export function createDeformer(sk, rest) {
  const n = rest.length / 3, W = new Float32Array(n * 5), w = new Array(5);
  for (let i = 0; i < n; i++) {
    weightsAt(sk, rest[i * 3], rest[i * 3 + 1], rest[i * 3 + 2], w);
    for (let k = 0; k < 5; k++) W[i * 5 + k] = w[k];
  }
  return {
    weights: W,
    deform(bones, src, dst, nSrc = null, nDst = null) {
      const P = bones.pelvis, Lb = bones.left, Rb = bones.right;
      for (let i = 0; i < n; i++) {
        const o = i * 5, leg = W[o + 4] > 0 ? Lb : Rb, a = W[o], b = W[o + 1], c = W[o + 2], d = W[o + 3];
        const T = leg[0], S = leg[1], F = leg[2];
        const x = src[i * 3], y = src[i * 3 + 1], z = src[i * 3 + 2];
        for (let r = 0; r < 3; r++) {
          const m0 = a * P[r * 4] + b * T[r * 4] + c * S[r * 4] + d * F[r * 4];
          const m1 = a * P[r * 4 + 1] + b * T[r * 4 + 1] + c * S[r * 4 + 1] + d * F[r * 4 + 1];
          const m2 = a * P[r * 4 + 2] + b * T[r * 4 + 2] + c * S[r * 4 + 2] + d * F[r * 4 + 2];
          const m3 = a * P[r * 4 + 3] + b * T[r * 4 + 3] + c * S[r * 4 + 3] + d * F[r * 4 + 3];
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
export function carry(bones, sk, p) { return apply(blend(bones, weightsAt(sk, p[0], p[1], p[2], new Array(5))), p[0], p[1], p[2]); }
export function uncarry(bones, sk, restRef, p) {
  const M = blend(bones, weightsAt(sk, restRef[0], restRef[1], restRef[2], new Array(5)));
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

export const restBones = () => ({ pelvis: IDENT, left: [IDENT, IDENT, IDENT], right: [IDENT, IDENT, IDENT], drop: 0 });
export { apply as applyMatrix, clamp };

// How far she has moved forward at each point of a stride, so the foot on the ground stays put:
// her body travels exactly as far as the planted heel or toe slides back under her.
// Returns { length (metres per stride), speed (metres per second), at(phase) (metres into the stride) }.
export function strideTravel(sk, gait = 'Walk') {
  const g = GAITS[gait] || GAITS.Walk, K = 240, table = new Float64Array(K + 1);
  const contact = (b, pick) => {
    let best = null;
    for (const [leg, s] of [[b.left[2], 1], [b.right[2], -1]]) for (const p of [sk.heel, sk.toe]) {
      const q = apply(leg, p[0] * s, p[1], p[2]);
      if (pick ? pick === `${s}${p === sk.heel}` : (!best || q[1] < best.q[1])) best = { q, key: `${s}${p === sk.heel}` };
    }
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
