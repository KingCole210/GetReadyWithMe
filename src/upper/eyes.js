// Her eyes: a white with faint warmth toward the edges, a hazel iris with fine radial fibres, a
// dark pupil, and a wet, glossy surface. Each eye is a ball set in its socket behind the lids.
import * as THREE from 'three';
import { HEAD } from './head.js';

function eyeTexture() {
  const S = 256, c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d'), mid = S / 2;
  // the white, warmer and a little pink toward the edges
  const white = g.createRadialGradient(mid, mid, S * 0.1, mid, mid, S * 0.5);
  white.addColorStop(0, '#f4efe9'); white.addColorStop(0.7, '#efe3dc'); white.addColorStop(1, '#e6c9c2');
  g.fillStyle = white; g.fillRect(0, 0, S, S);
  // iris: radial fibres in hazel and brown, darker at the rim
  const R = S * 0.215;
  const iris = g.createRadialGradient(mid, mid, R * 0.25, mid, mid, R);
  iris.addColorStop(0, '#6b4a22'); iris.addColorStop(0.45, '#7d6233'); iris.addColorStop(0.8, '#5a4a2c'); iris.addColorStop(1, '#2c2418');
  g.fillStyle = iris; g.beginPath(); g.arc(mid, mid, R, 0, Math.PI * 2); g.fill();
  for (let k = 0; k < 160; k++) {
    const a = (k / 160) * Math.PI * 2 + Math.sin(k * 7.1) * 0.02, l = 0.55 + 0.4 * Math.abs(Math.sin(k * 3.7));
    g.strokeStyle = k % 3 ? 'rgba(160,120,60,0.35)' : 'rgba(40,30,15,0.35)'; g.lineWidth = 1;
    g.beginPath(); g.moveTo(mid + Math.cos(a) * R * 0.3, mid + Math.sin(a) * R * 0.3); g.lineTo(mid + Math.cos(a) * R * l, mid + Math.sin(a) * R * l); g.stroke();
  }
  g.fillStyle = '#0b0807'; g.beginPath(); g.arc(mid, mid, R * 0.36, 0, Math.PI * 2); g.fill();   // pupil
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// One eye's geometry at the left eye's place (mirror x for the right), looking straight ahead:
// the texture is laid on from the front, so its middle is the pupil.
export function eyeGeometry(side) {
  const E = HEAD.eye, g = new THREE.SphereGeometry(E.r, 32, 24);
  const p = g.attributes.position, uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const th = Math.acos(Math.max(-1, Math.min(1, z / E.r))), ph = Math.atan2(y, x), r = (th / Math.PI) * 0.5 * 1.25;
    uv.setXY(i, 0.5 + Math.cos(ph) * Math.min(0.5, r), 0.5 + Math.sin(ph) * Math.min(0.5, r));
    p.setXYZ(i, side * E.x + x, E.y + y, E.z + z);
  }
  g.computeVertexNormals();
  return g;
}

export function makeEyeMaterial() {
  return new THREE.MeshPhysicalMaterial({ map: eyeTexture(), roughness: 0.35, clearcoat: 1, clearcoatRoughness: 0.03, specularIntensity: 0.6 });
}
