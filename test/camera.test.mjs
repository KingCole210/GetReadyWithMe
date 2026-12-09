import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PerspectiveCamera } from 'three';
import { createRig, cutHidden } from '../src/camera.js';

const ASPECTS = [0.46, 1.0, 1.6, 2.2];
const deg = d => (d * Math.PI) / 180;

test('the cut stays hidden at every aspect, elevation limit and zoom', () => {
  for (const aspect of ASPECTS) {
    for (const elev of [-90, -8, 0, 22, 90]) {
      for (const zoom of [0.01, 1, 100]) {
        const rig = createRig(), cam = new PerspectiveCamera();
        rig.elevation = deg(elev);
        rig.zoom(zoom);
        rig.apply(cam, aspect);
        assert.ok(cutHidden(cam, rig.cutY, rig.cutRadius), `aspect ${aspect}, elevation ${elev}, zoom ${zoom}`);
      }
    }
  }
});

test('panning up as far as possible still hides the cut', () => {
  for (const aspect of ASPECTS) {
    const rig = createRig(), cam = new PerspectiveCamera();
    for (let i = 0; i < 50; i++) rig.pan(0, 400);
    rig.apply(cam, aspect);
    assert.ok(cutHidden(cam, rig.cutY, rig.cutRadius), `aspect ${aspect}`);
  }
});

test('elevation stays between -8 and 22 degrees', () => {
  const rig = createRig();
  rig.orbit(0, 100000);
  assert.ok(Math.abs(rig.elevation - deg(22)) < 1e-9 || Math.abs(rig.elevation - deg(-8)) < 1e-9);
  rig.orbit(0, -200000);
  assert.ok(rig.elevation >= deg(-8) - 1e-9 && rig.elevation <= deg(22) + 1e-9);
});

test('the default view shows the whole legs on a phone', () => {
  const rig = createRig(), cam = new PerspectiveCamera();
  rig.apply(cam, 0.46);
  const foot = new (cam.position.constructor)(0.1, 0.01, 0.1).project(cam);
  assert.ok(foot.y > -1 && foot.y < 1 && Math.abs(foot.x) < 1, `foot at ${foot.x.toFixed(2)}, ${foot.y.toFixed(2)}`);
});

test('the side view is reached within a second', () => {
  const rig = createRig();
  rig.setView('side');
  for (let t = 0; t < 1; t += 1 / 60) rig.update(1 / 60);
  assert.ok(Math.abs(rig.azimuth - Math.PI / 2) < deg(1), `azimuth ${rig.azimuth}`);
  rig.setView('front');
  for (let t = 0; t < 1; t += 1 / 60) rig.update(1 / 60);
  assert.ok(Math.abs(rig.azimuth) < deg(1), `azimuth ${rig.azimuth}`);
});

test('zoom stays between close-up and the whole figure', () => {
  const rig = createRig();
  rig.zoom(0.001);
  assert.ok(Math.abs(rig.distance - 0.55) < 1e-9);
  rig.zoom(1000);
  assert.ok(rig.distance <= rig.maxDistance + 1e-9);
});

test('when she walks somewhere, the camera keeps her in view and her cut hidden', () => {
  for (const aspect of [0.46, 1.6]) {
    const rig = createRig(), cam = new PerspectiveCamera();
    rig.follow(0.4, -0.3);
    rig.apply(cam, aspect);
    const foot = new (cam.position.constructor)(0.4 + 0.1, 0.01, -0.3 + 0.1).project(cam);
    assert.ok(foot.y > -1 && foot.y < 1 && Math.abs(foot.x) < 1, `aspect ${aspect}: foot at ${foot.x.toFixed(2)}, ${foot.y.toFixed(2)}`);
    assert.ok(cutHidden(cam, rig.cutY, rig.cutRadius, 0.4, -0.3), `aspect ${aspect}`);
  }
});

test('when she is whole, the view goes from right above her to down near the floor looking up', () => {
  const rig = createRig({ cutY: 10, cutRadius: 0.01, frameTop: 1.74, tilt: [-70, 80] }), cam = new PerspectiveCamera();
  rig.orbit(0, 1e5); rig.apply(cam, 0.46);
  assert.ok(rig.elevation > (75 * Math.PI) / 180, 'looks down from above');
  rig.zoom(0.35); rig.orbit(0, -1e5); rig.apply(cam, 0.46);   // (closer in, to look up at her)
  assert.ok(rig.elevation < (-20 * Math.PI) / 180, 'looks up from below');
  assert.ok(cam.position.y >= 0.03, `camera stays above the floor (${cam.position.y.toFixed(3)})`);
});
