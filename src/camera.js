// Orbit camera with a long lens. It never shows where the body ends at the top: after every
// change the view is lowered until a ring wider than the cut sits above the frame.
import { Vector3 } from 'three';

const deg = d => (d * Math.PI) / 180;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const ELEV_MIN = deg(-8), ELEV_MAX = deg(22), FOV = 26, MIN_DIST = 0.55;
const HOME_ELEV = deg(4), HOME_TARGET = [0, 0.54, 0];
const tmp = new Vector3();

// Distance that fits her (`top` metres tall, 0.6 m wide) in view at this aspect.
function homeDistance(aspect, top = 1.14) {
  const t = 2 * Math.tan(deg(FOV) / 2);
  return Math.max(top, 0.6 / Math.max(aspect, 0.2)) / t + 0.3;
}

export function cutHidden(camera, cutY, cutRadius, cx = 0, cz = 0) {
  for (let k = 0; k < 16; k++) {
    const a = (k / 16) * 2 * Math.PI;
    tmp.set(cx + Math.cos(a) * cutRadius, cutY, cz + Math.sin(a) * cutRadius).project(camera);
    if (tmp.z > -1 && tmp.z < 1 && tmp.y < 1.02) return false;
  }
  return true;
}

// `frameTop`: how tall the framed part of her is (the legs alone: 1.14).
// `tilt`: how far the view can tip, in degrees [down from below, down from above].
export function createRig({ cutY = 1.10, cutRadius = 0.2, frameTop = 1.14, tilt = null } = {}) {
  const tMin = tilt ? deg(tilt[0]) : ELEV_MIN, tMax = tilt ? deg(tilt[1]) : ELEV_MAX;
  const homeTarget = [HOME_TARGET[0], frameTop * (HOME_TARGET[1] / 1.14), HOME_TARGET[2]];
  const rig = {
    cutY, cutRadius, frameTop,
    azimuth: 0, elevation: HOME_ELEV,
    distance: homeDistance(1, frameTop), maxDistance: homeDistance(1, frameTop) * 1.3,
    target: new Vector3(...homeTarget),
    zoomed: false, anim: null,
    track: { x: 0, z: 0 },                // where she is standing; the view moves with her

    follow(x, z) { this.track.x = x; this.track.z = z; },

    orbit(dx, dy) {
      this.anim = null;
      this.azimuth -= dx * 0.008;
      this.elevation = clamp(this.elevation + dy * 0.006, tMin, tMax);
    },
    zoom(f) {
      if (!(f > 0)) return;
      this.anim = null;
      this.zoomed = true;
      this.distance = clamp(this.distance * f, MIN_DIST, this.maxDistance);
    },
    pan(dx, dy) {
      this.anim = null;
      const k = this.distance * 0.0012;
      const rx = Math.cos(this.azimuth), rz = -Math.sin(this.azimuth);   // screen right on the ground
      this.target.x = clamp(this.target.x - dx * k * rx, -0.35, 0.35);
      this.target.z = clamp(this.target.z - dx * k * rz, -0.35, 0.35);
      this.target.y = clamp(this.target.y + dy * k, 0.12, this.frameTop * 0.88);
    },
    setView(name) {
      const az = name === 'side' ? Math.PI / 2 : 0;
      let d = az - this.azimuth;
      d = ((d + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI;   // shortest way round
      this.anim = { azimuth: this.azimuth + d, elevation: HOME_ELEV, target: new Vector3(...homeTarget), home: true };
    },
    update(dt) {
      if (!this.anim) return false;
      const a = this.anim, k = 1 - Math.exp(-dt * 7);
      this.azimuth += (a.azimuth - this.azimuth) * k;
      this.elevation += (a.elevation - this.elevation) * k;
      this.target.lerp(a.target, k);
      if (a.home) { this.zoomed = false; this.distance += (this.home - this.distance) * k; }
      if (Math.abs(a.azimuth - this.azimuth) < 1e-4 && Math.abs(a.elevation - this.elevation) < 1e-4) {
        this.azimuth = a.azimuth; this.elevation = a.elevation;
        this.anim = null;
      }
      return true;
    },
    home: homeDistance(1, frameTop),

    apply(camera, aspect) {
      camera.fov = FOV; camera.aspect = aspect; camera.near = 0.05; camera.far = 40;
      this.home = homeDistance(aspect, this.frameTop);
      this.maxDistance = this.home * 1.3;
      if (!this.zoomed && !this.anim) this.distance = this.home;
      this.distance = clamp(this.distance, MIN_DIST, this.maxDistance);
      // never below the floor: looking up, the camera stops just above it
      const lowest = Math.asin(clamp((0.04 - this.target.y) / this.distance, -1, 1));
      this.elevation = clamp(this.elevation, Math.max(tMin, lowest), tMax);
      const place = (drop, dist) => {
        const ce = Math.cos(this.elevation);
        const tx = this.target.x + this.track.x, tz = this.target.z + this.track.z;
        camera.position.set(
          tx + Math.sin(this.azimuth) * ce * dist,
          this.target.y - drop + Math.sin(this.elevation) * dist,
          tz + Math.cos(this.azimuth) * ce * dist,
        );
        camera.lookAt(tx, this.target.y - drop, tz);
        camera.updateProjectionMatrix();
        camera.updateMatrixWorld(true);
        return cutHidden(camera, this.cutY, this.cutRadius, this.track.x, this.track.z);
      };
      for (let tries = 0; tries < 30; tries++) {
        if (place(0, this.distance)) return;
        const most = this.target.y + 0.6;
        if (place(most, this.distance)) {
          let lo = 0, hi = most;
          for (let it = 0; it < 24; it++) { const mid = (lo + hi) / 2; if (place(mid, this.distance)) hi = mid; else lo = mid; }
          this.target.y -= hi;
          place(0, this.distance);
          return;
        }
        this.distance = Math.max(MIN_DIST, this.distance * 0.9);
      }
    },
  };
  return rig;
}
