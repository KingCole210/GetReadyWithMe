// Her arms at rest: hanging at her sides, angled a little out, elbows a little bent. Joint
// positions (left arm; the right mirrors) and the shape along them.
const deg = d => (d * Math.PI) / 180;
const add = (p, d, l) => [p[0] + d[0] * l, p[1] + d[1] * l, p[2] + d[2] * l];
const unit = v => { const l = Math.hypot(...v); return v.map(c => c / l); };

const shoulder = [0.168, 1.352, -0.01];
const upperDir = unit([Math.sin(deg(9)), -Math.cos(deg(9)), -0.03]);
const elbow = add(shoulder, upperDir, 0.29);
const foreDir = unit([Math.sin(deg(7)), -1, Math.tan(deg(11))]);
const wrist = add(elbow, foreDir, 0.24);

export const ARM = {
  shoulder, elbow, wrist, upperDir, foreDir,
  // radius along each segment (start, end) and how flat it is front to back (1 = round)
  upper: { r: [0.046, 0.034] },
  fore: { r: [0.037, 0.024], flat: 0.78 },
};
