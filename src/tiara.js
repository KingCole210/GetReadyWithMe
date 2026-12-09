// A tiara: a fine silver band across the top of her head from ear to ear, rising at the front
// into a row of points, the tallest in the middle, each topped with a crystal.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const SKULL = { c: [0, 1.6, -0.012], r: [0.071, 0.087, 0.091] };

// a point on her head's surface (lifted `lift`) in direction t round her head, at height y:
// found by coming in from outside along the line toward the middle of her skull
let headShape = null;
function onSkull(t, y, lift) {
  const dir = [Math.sin(t), 0, Math.cos(t)];
  let r = 0.14;
  if (headShape) {
    while (r > 0.02 && headShape(dir[0] * r, y, SKULL.c[2] + dir[2] * r) > 0) r -= 0.0005;
  } else {
    const k = Math.sqrt(Math.max(0.05, 1 - ((y - SKULL.c[1]) / SKULL.r[1]) ** 2));
    r = Math.hypot(Math.sin(t) * SKULL.r[0] * k, Math.cos(t) * SKULL.r[2] * k);
  }
  return new THREE.Vector3(dir[0] * (r + lift), y, SKULL.c[2] + dir[2] * (r + lift));
}

// `shape`: her body's shape (negative inside), so the band sits on her head.
export function buildTiara({ lift = 0.0025, shape = null } = {}) {
  headShape = shape;
  const T = 1.3, bandY = t => 1.655 - 0.052 * (t / T) ** 2;
  const curve = new THREE.CatmullRomCurve3(Array.from({ length: 25 }, (_, i) => { const t = -T + (2 * T * i) / 24; return onSkull(t, bandY(t), lift); }));
  const metal = [new THREE.TubeGeometry(curve, 120, 0.0017, 8, false)];
  const gems = [];
  // the points: thin tapering spikes leaning slightly back, with a bead at the foot
  for (let k = -5; k <= 5; k++) {
    const t = k * 0.16, base = onSkull(t, bandY(t), lift);
    const out = new THREE.Vector3(Math.sin(t), 0, Math.cos(t));
    const h = 0.008 + 0.026 * Math.exp(-((k / 2.4) ** 2));
    const up = new THREE.Vector3(0, 1, 0).addScaledVector(out, 0.28).normalize();
    const spike = new THREE.ConeGeometry(0.0022, h, 8);
    spike.translate(0, h / 2, 0);
    spike.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), up));
    spike.translate(base.x, base.y, base.z);
    metal.push(spike);
    const bead = new THREE.SphereGeometry(0.0024, 10, 8); bead.translate(base.x, base.y, base.z); metal.push(bead);
    const gem = new THREE.OctahedronGeometry(k === 0 ? 0.0062 : 0.0034 + 0.0012 * Math.exp(-((k / 2) ** 2)));
    gem.scale(1, 1.35, 1);
    const top = base.clone().addScaledVector(up, h + (k === 0 ? 0.004 : 0.002));
    gem.translate(top.x, top.y, top.z);
    gems.push(gem);
    // little arcs joining the points
    if (k < 5) {
      const t2 = (k + 1) * 0.16, b2 = onSkull(t2, bandY(t2), lift), mid = base.clone().add(b2).multiplyScalar(0.5).addScaledVector(up, 0.006 + 0.008 * Math.exp(-(((k + 0.5) / 2.4) ** 2)));
      metal.push(new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(base, mid, b2), 12, 0.0008, 5, false));
    }
  }
  for (const g of [...metal, ...gems]) { g.deleteAttribute('uv'); if (g.index === null) g.setIndex([...Array(g.attributes.position.count).keys()]); }
  return { metal: mergeGeometries(metal.map(g => g.toNonIndexed())), gems: mergeGeometries(gems.map(g => g.toNonIndexed())) };
}

export function makeTiaraMaterials() {
  return {
    metal: new THREE.MeshPhysicalMaterial({ color: '#ecebf0', metalness: 1, roughness: 0.16 }),
    gems: new THREE.MeshPhysicalMaterial({ color: '#dff0ff', metalness: 0, roughness: 0.02, ior: 2.4, specularIntensity: 1, clearcoat: 1, clearcoatRoughness: 0, iridescence: 0.7, iridescenceIOR: 1.6, envMapIntensity: 2.5, flatShading: true }),
  };
}
