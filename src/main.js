// Fitting Room: wires the body, clothes, physics, camera and studio together.
import * as THREE from 'three';
import { readConfig } from './config.js';
import { loadOutfit } from './outfit.js';
import { buildBody } from './body.js';
import { buildTights, stepTights } from './tights.js';
import { buildSkirt, stepSkirt } from './skirt.js';
import { createRig } from './camera.js';
import { fixedSteps } from './loop.js';
import { createStage } from './stage.js';
import { makeSkinMaterial, makeBriefsMaterial, makeTightsMaterial, makeSkirtMaterial } from './materials.js';

const $ = id => document.getElementById(id);

function pickQuality(setting) {
  const small = Math.min(screen.width, screen.height) < 820 || matchMedia('(pointer: coarse)').matches;
  const low = setting === 'low' || (setting === 'auto' && small);
  return low
    ? { body: { segments: 48, ringStep: 0.012 }, shadowMap: 1024, pixelRatio: 1.5 }
    : { body: { segments: 64, ringStep: 0.01 }, shadowMap: 2048, pixelRatio: 2 };
}

function geometry({ positions, normals, uvs, indices }, extra = {}, dynamic = false) {
  const g = new THREE.BufferGeometry();
  const attr = (name, array, size) => {
    const a = new THREE.BufferAttribute(array, size);
    if (dynamic) a.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute(name, a);
  };
  attr('position', positions, 3);
  attr('normal', normals, 3);
  if (uvs) attr('uv', uvs, 2);
  for (const [name, [array, size]] of Object.entries(extra)) attr(name, array, size);
  g.setIndex(new THREE.BufferAttribute(indices, 1));
  g.computeBoundingSphere();
  return g;
}

// A thin layer just off the skin between two heights (used for the underwear).
function layer(body, offset, yMin, yMax) {
  const P = body.render.positions, Nn = body.render.normals, n = P.length / 3;
  const keep = new Int32Array(n).fill(-1), pos = [], nrm = [];
  for (let v = 0; v < n; v++) {
    const y = P[v * 3 + 1];
    if (y < yMin || y > yMax) continue;
    keep[v] = pos.length / 3;
    for (let c = 0; c < 3; c++) { pos.push(P[v * 3 + c] + Nn[v * 3 + c] * offset); nrm.push(Nn[v * 3 + c]); }
  }
  const idx = [], I = body.render.indices;
  for (let t = 0; t < I.length; t += 3) {
    const a = keep[I[t]], b = keep[I[t + 1]], c = keep[I[t + 2]];
    if (a >= 0 && b >= 0 && c >= 0) idx.push(a, b, c);
  }
  return { positions: new Float32Array(pos), normals: new Float32Array(nrm), indices: new Uint32Array(idx) };
}

function start() {
  const config = readConfig(window.GAME);
  let storage = null;
  try { storage = window.localStorage; } catch (e) { /* storage blocked */ }
  const outfit = loadOutfit(storage, config);
  const quality = pickQuality(config.quality);
  $('title').textContent = config.title;
  document.title = config.title;

  const canvas = $('view');
  const stage = createStage(canvas, quality);
  const body = buildBody(config.shape, quality.body);

  const skin = makeSkinMaterial(outfit.skin.tone);
  const bodyMesh = new THREE.Mesh(geometry({ ...body.render, uvs: body.render.metric }), skin);
  bodyMesh.castShadow = bodyMesh.receiveShadow = true;
  stage.scene.add(bodyMesh);

  const briefsTop = body.landmarks.briefsTop;
  const briefs = new THREE.Mesh(
    geometry({ ...layer(body, 0.0008, body.crotchY - 0.03, briefsTop + 0.01) }),
    makeBriefsMaterial(config.briefsColor, { crotchY: body.crotchY, top: briefsTop }),
  );
  briefs.receiveShadow = true;
  stage.scene.add(briefs);

  const tightsTop = 0.99 + (body.cutY - 1.1);
  const tights = buildTights(body, { stretchiness: config.tights.stretchiness, topY: tightsTop });
  const tightsMat = makeTightsMaterial({ color: outfit.legwear.color, denier: outfit.legwear.denier, top: tightsTop });
  const tightsMesh = new THREE.Mesh(
    geometry({ ...tights, uvs: null }, { metric: [tights.metric, 2], stretch: [tights.renderStretch, 1] }, true),
    tightsMat,
  );
  tightsMesh.receiveShadow = true;
  tightsMesh.renderOrder = 2;
  tightsMesh.visible = outfit.legwear.style === 'Tights';
  stage.scene.add(tightsMesh);

  const plaid = config.skirt.plaids.find(p => p.name === outfit.bottom.pattern);
  const skirt = buildSkirt(body, { pleats: config.skirt.pleats, length: config.skirt.length, waistY: 1.04 + (body.cutY - 1.1) });
  const skirtMesh = new THREE.Mesh(
    geometry(skirt, { ao: [skirt.ao, 1] }, true),
    makeSkirtMaterial({ plaid, color: outfit.bottom.color }),
  );
  skirtMesh.castShadow = skirtMesh.receiveShadow = true;
  skirtMesh.visible = outfit.bottom.style === 'Pleated skirt';
  stage.scene.add(skirtMesh);

  const rig = createRig({ cutY: body.cutY });
  const state = { wind: false, time: 0, frameMs: 0, ready: false };

  let acc = 0, last = performance.now();
  function frame(now) {
    const dt = Math.min(0.25, (now - last) / 1000);
    last = now;
    const t0 = performance.now();
    const clock = fixedSteps(acc, dt);
    acc = clock.acc;
    for (let s = 0; s < clock.steps; s++) {
      state.time += 1 / 60;
      if (skirtMesh.visible) stepSkirt(skirt, 1 / 60, { body, windOn: state.wind, windStrength: config.wind.strength, time: state.time });
      if (tightsMesh.visible) stepTights(tights, 1 / 60, body);
    }
    if (clock.steps && skirtMesh.visible) {
      const g = skirtMesh.geometry;
      g.attributes.position.needsUpdate = g.attributes.normal.needsUpdate = g.attributes.ao.needsUpdate = true;
      g.computeBoundingSphere();
    }
    if (tights.renderDirty) {
      const g = tightsMesh.geometry;
      g.attributes.position.needsUpdate = g.attributes.normal.needsUpdate = g.attributes.stretch.needsUpdate = true;
      tights.renderDirty = false;
    }
    stage.resize();
    rig.update(dt);
    rig.apply(stage.camera, stage.aspect);
    stage.render();
    state.frameMs = state.frameMs * 0.9 + (performance.now() - t0) * 0.1;
    if (!state.ready) { state.ready = true; $('loading').hidden = true; }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  window.__fittingRoom = {
    get ready() { return state.ready; },
    frameMs: () => state.frameMs,
    outfit: () => JSON.parse(JSON.stringify(outfit)),
  };
}

try {
  start();
} catch (err) {
  console.error(err);
  const box = document.getElementById('loading');
  if (box) { box.hidden = false; box.textContent = 'The 3D studio could not start on this device.'; }
}
