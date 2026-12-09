// Fitting Room: wires the body, clothes, physics, camera and studio together.
import * as THREE from 'three';
import { readConfig } from './config.js';
import { loadOutfit, saveOutfit, randomOutfit, normalizeOutfit } from './outfit.js';
import { buildBody } from './body.js';
import { buildTights, stepTights, pinchTights, moveTightsPinch, releaseTights, setTightsRips, mendTights, liveIndices, tornShade, ladderShade } from './tights.js';
import { buildBriefs } from './briefs.js';
import { buildShoes, shoeCovers } from './shoes.js';
import { buildUpper } from './upper/index.js';
import { armShare } from './upper/field.js';
import { buildTop } from './top.js';
import { eyeGeometry, makeEyeMaterial } from './upper/eyes.js';
import { buildTiara, makeTiaraMaterials } from './tiara.js';
import { createUpperDeformer, armCapsules, createSkeleton, walkPose, poseBones, createDeformer, legCapsules, uncarry, restBones, GAITS, strideTravel, createPace } from './walk.js';
import { buildSkirt, stepSkirt, grabSkirt, moveSkirtGrab, releaseSkirt, hemProfile, skirtMiddle } from './skirt.js';
import { createRig, cutHidden } from './camera.js';
import { createGestures } from './gestures.js';
import { fixedSteps } from './loop.js';
import { createStage } from './stage.js';
import { createWardrobe } from './ui.js';
import { createPluginHost, createEvents } from './plugins.js';
import { plugins as simPlugins } from './sim/index.js';
import {
  makeSkinMaterial, makeBriefsMaterial, makeBindingMaterial, makeTightsMaterial, makeSkirtMaterial, setTightsLook, setSkirtLook, underSkirt,
  makeShoeMaterials, setShoeColor,
} from './materials.js';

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
  const P = body.render.positions, Nn = body.render.normals, U = body.render.metric, n = P.length / 3;
  const keep = new Int32Array(n).fill(-1), pos = [], nrm = [], uv = [];
  for (let v = 0; v < n; v++) {
    const y = P[v * 3 + 1];
    if (y < yMin || y > yMax) continue;
    keep[v] = pos.length / 3;
    for (let c = 0; c < 3; c++) { pos.push(P[v * 3 + c] + Nn[v * 3 + c] * offset); nrm.push(Nn[v * 3 + c]); }
    uv.push(U[v * 2], U[v * 2 + 1]);
  }
  const idx = [], I = body.render.indices;
  for (let t = 0; t < I.length; t += 3) {
    const a = keep[I[t]], b = keep[I[t + 1]], c = keep[I[t + 2]];
    if (a >= 0 && b >= 0 && c >= 0) idx.push(a, b, c);
  }
  return { positions: new Float32Array(pos), normals: new Float32Array(nrm), uvs: new Float32Array(uv), indices: new Uint32Array(idx) };
}

function start() {
  const config = readConfig(window.GAME);
  let storage = null;
  try { storage = window.localStorage; } catch (e) { /* storage blocked */ }
  let outfit = loadOutfit(storage, config);
  const quality = pickQuality(config.quality);
  $('title').textContent = config.title;
  document.title = config.title;

  const canvas = $('view');
  const stage = createStage(canvas, quality);
  const body = buildBody(config.shape, quality.body);

  const skin = makeSkinMaterial(outfit.skin.tone);
  // (its own copies of the skin: posing writes into them, and later garments are cut from the
  // body at rest)
  const bodyMesh = new THREE.Mesh(geometry({ ...body.render, positions: Float32Array.from(body.render.positions), normals: Float32Array.from(body.render.normals), uvs: body.render.metric }, { inShoe: [new Float32Array(body.render.positions.length / 3), 1] }), skin);
  // The legs take no shadow-map shadows: the skirt's shadow on them is drawn by the
  // under-skirt shade instead, which stays smooth where a shadow map breaks into patches.
  bodyMesh.castShadow = true;
  stage.scene.add(bodyMesh);

  // Underwear, always on: briefs cut and fitted as their own garment, with elastic bindings.
  const briefsCut = buildBriefs(body);
  const briefs = new THREE.Mesh(geometry(briefsCut), makeBriefsMaterial(config.briefsColor));
  const binding = new THREE.Mesh(geometry({ ...briefsCut.edge, uvs: null }), makeBindingMaterial(config.briefsColor));
  stage.scene.add(briefs, binding);

  // Her upper body: its own skin, joined to the waist, and her tank top over it.
  const upper = buildUpper(body, { quality: quality.body.segments < 64 ? 'low' : 'high' });
  const skinUpper = makeSkinMaterial(outfit.skin.tone, { triplanar: true });
  const upperMesh = new THREE.Mesh(geometry({ positions: Float32Array.from(upper.positions), normals: Float32Array.from(upper.normals), uvs: null, indices: upper.indices },
    { rest: [Float32Array.from(upper.positions), 3], restNormal: [Float32Array.from(upper.normals), 3], nail: [upper.nail, 1] }), skinUpper);
  upperMesh.castShadow = true;
  const topCut = buildTop(upper, armShare(body));
  const topMat = makeBriefsMaterial(outfit.top.color), topTrimMat = makeBindingMaterial(outfit.top.color);
  const topMesh = new THREE.Mesh(geometry({ positions: Float32Array.from(topCut.positions), normals: Float32Array.from(topCut.normals), uvs: null, indices: topCut.indices }), topMat);
  const topTrim = new THREE.Mesh(geometry({ ...topCut.trim, uvs: null }), topTrimMat);
  topMesh.castShadow = topTrim.castShadow = true;
  stage.scene.add(upperMesh, topMesh, topTrim);
  // her eyes, and the tiara
  const eyeMat = makeEyeMaterial();
  const eyes = [1, -1].map(s => new THREE.Mesh(eyeGeometry(s), eyeMat));
  const tiaraGeo = buildTiara({ shape: upper.field }), tiaraMats = makeTiaraMaterials();
  const tiara = [new THREE.Mesh(tiaraGeo.metal, tiaraMats.metal), new THREE.Mesh(tiaraGeo.gems, tiaraMats.gems)];
  for (const m of [...eyes, ...tiara]) { m.geometry.computeBoundingSphere(); stage.scene.add(m); }
  for (const m of tiara) m.castShadow = true;

  const tightsTop = 0.99 + (body.cutY - 1.1);
  const tights = buildTights(body, { stretchiness: config.tights.stretchiness, topY: tightsTop, lift: briefsCut.lift });
  const tightsMat = makeTightsMaterial({ color: outfit.legwear.color, denier: outfit.legwear.denier, top: tightsTop, crotch: body.crotchY });
  // The tights simulate in her resting pose; what's drawn is that, carried into her walking pose.
  const tightsShow = { positions: Float32Array.from(tights.positions), normals: Float32Array.from(tights.normals), stretch: Float32Array.from(tights.renderStretch) };
  const tightsMesh = new THREE.Mesh(
    geometry({ positions: tightsShow.positions, normals: tightsShow.normals, uvs: null, indices: tights.indices }, { metric: [tights.metric, 2], stretch: [tightsShow.stretch, 1], torn: [new Float32Array(tights.toParticle.length), 1], ladder: [new Float32Array(tights.toParticle.length * 2), 2], inShoe: [new Float32Array(tights.toParticle.length), 1] }, true),
    tightsMat,
  );
  tightsMesh.renderOrder = 2;
  tightsMesh.visible = outfit.legwear.style === 'Tights';
  stage.scene.add(tightsMesh);

  // Skirts and dresses: each style and length is built the first time it's worn, then kept.
  // The dress also has a bodice above the waist, so it reads as a dress.
  const lift = body.cutY - 1.1;
  const look0 = { plaid: config.skirt.plaids.find(p => p.name === outfit.bottom.pattern), color: outfit.bottom.color };
  const skirtMat = makeSkirtMaterial(look0), dressMat = makeSkirtMaterial(look0);
  const top = layer(body, 0.0025, 1.03 + lift, body.cutY + 0.01);
  const bodice = new THREE.Mesh(geometry(top, { ao: [new Float32Array(top.positions.length / 3).fill(1), 1] }), dressMat);
  bodice.castShadow = bodice.receiveShadow = true;
  bodice.visible = false;
  stage.scene.add(bodice);
  // Walking: a skeleton carries the skin, the briefs, the bodice and the tights.
  const skeleton = createSkeleton(body);
  const posable = mesh => {
    const g = mesh.geometry, pos = g.attributes.position, nrm = g.attributes.normal;
    pos.setUsage(THREE.DynamicDrawUsage); nrm.setUsage(THREE.DynamicDrawUsage);
    g.boundingSphere.radius += 0.3;                  // room for a swinging leg
    return { g, restP: Float32Array.from(pos.array), restN: Float32Array.from(nrm.array), def: createDeformer(skeleton, pos.array) };
  };
  const posables = [bodyMesh, briefs, binding, bodice].map(posable);
  for (const mesh of [upperMesh, topMesh, topTrim, ...eyes, ...tiara]) {
    const p = posable(mesh);
    p.def = createUpperDeformer(skeleton, p.restP, armShare(body));
    posables.push(p);
  }

  // Shoes: each pair is built the first time it's worn, then kept. A pair carries its stance
  // (heels tip her up onto the balls of her feet) and what touches the floor.
  const pairs = new Map();
  function pair(style) {
    if (style === 'Barefoot') return null;
    if (!pairs.has(style)) {
      const built = buildShoes(body, skeleton, style), mats = makeShoeMaterials(style);
      const meshes = ['upper', 'sole', 'heel', 'trim'].filter(k => built[k]).map(k => {
        const g = built[k], mesh = new THREE.Mesh(geometry({ positions: Float32Array.from(g.positions), normals: Float32Array.from(g.normals), uvs: null, indices: g.indices }), mats[k]);
        mesh.castShadow = mesh.receiveShadow = true;
        mesh.visible = false;
        mesh.name = `${style} ${k}`;
        stage.scene.add(mesh);
        return { mesh, ...posable(mesh) };
      });
      pairs.set(style, { built, mats, meshes, strides: null });
    }
    return pairs.get(style);
  }
  let shoesOn = null;
  const tightsDef = createDeformer(skeleton, tights.positions);
  tightsMesh.geometry.boundingSphere.radius += 0.3;
  // how much the knit over each knee opens as the knee bends (front of the knee, either leg)
  const kneeOpen = new Float32Array(tights.toParticle.length);
  for (let rv = 0; rv < kneeOpen.length; rv++) {
    const p = tights.toParticle[rv], y = tights.rest[p * 3 + 1], nz = tights.restNormals[p * 3 + 2];
    kneeOpen[rv] = Math.max(0, nz) * Math.exp(-Math.pow((y - skeleton.kneeY) / 0.05, 2)) * (tights.rest[p * 3] >= 0 ? 1 : -1);
  }
  let bones = restBones();
  // Ways of walking (Walk, Stroll, Catwalk): changing mid-stride blends from one to the next.
  const strideSet = () => Object.fromEntries(Object.keys(GAITS).map(g => [g, strideTravel(skeleton, g)]));
  let strides = strideSet();
  const barefootStrides = strides;
  const mixPose = (a, b, t) => {
    const leg = (p, q) => ({ hip: p.hip + (q.hip - p.hip) * t, knee: p.knee + (q.knee - p.knee) * t, ankle: p.ankle + (q.ankle - p.ankle) * t, toe: p.toe + (q.toe - p.toe) * t, cross: p.cross + (q.cross - p.cross) * t });
    const arm = (p, q) => ({ swing: (p ? p.swing : 0) + ((q ? q.swing : 0) - (p ? p.swing : 0)) * t, bend: (p ? p.bend : 0) + ((q ? q.bend : 0) - (p ? p.bend : 0)) * t });
    return { left: leg(a.left, b.left), right: leg(a.right, b.right), leftArm: arm(a.leftArm, b.leftArm), rightArm: arm(a.rightArm, b.rightArm), pelvis: { roll: a.pelvis.roll + (b.pelvis.roll - a.pelvis.roll) * t, yaw: a.pelvis.yaw + (b.pelvis.yaw - a.pelvis.yaw) * t, bob: 0 } };
  };
  const STILL = mixPose(walkPose(0), walkPose(0), 0);
  for (const side of [STILL.left, STILL.right]) side.hip = side.knee = side.ankle = side.cross = side.toe = 0;
  STILL.pelvis.roll = STILL.pelvis.yaw = 0;
  STILL.leftArm = { swing: 0, bend: 0 }; STILL.rightArm = { swing: 0, bend: 0 };
  function poseAt(phase, amp) {
    const g = state.gaitMix < 1 ? mixPose(walkPose(phase, state.gaitFrom), walkPose(phase, state.gait), state.gaitMix) : walkPose(phase, state.gait);
    return mixPose(STILL, g, amp);
  }
  // how far she moves (metres) as the stride goes from one phase to the next, in the current gait
  function travel(from, to) {
    const at = (name, p) => strides[name].at(p) + (to < from && p === to ? strides[name].length : 0);
    const d = name => at(name, to) - at(name, from);
    return state.gaitMix < 1 ? d(state.gaitFrom) + (d(state.gait) - d(state.gaitFrom)) * state.gaitMix : d(state.gait);
  }
  const awayFromHome = () => state.root.x !== 0 || state.root.z !== 0 || state.root.yaw !== 0;
  const posed = () => state.walkAmp > 0 || awayFromHome() || !!skeleton.shoe;
  function showPose(pose) {
    for (const m of [...posables, ...(shoesOn ? shoesOn.meshes : [])]) {
      m.def.deform(bones, m.restP, m.g.attributes.position.array, m.restN, m.g.attributes.normal.array);
      m.g.attributes.position.needsUpdate = m.g.attributes.normal.needsUpdate = true;
    }
    showTights(pose);
  }
  function showTights(pose) {
    const g = tightsMesh.geometry;
    if (posed()) {
      tightsDef.deform(bones, tights.positions, tightsShow.positions, tights.normals, tightsShow.normals);
      const kl = pose ? pose.left.knee : 0, kr = pose ? pose.right.knee : 0;
      for (let rv = 0; rv < kneeOpen.length; rv++) {
        const o = kneeOpen[rv];
        tightsShow.stretch[rv] = tights.renderStretch[rv] * (1 + 0.8 * Math.abs(o) * (o > 0 ? kl : kr));
      }
    } else {
      tightsShow.positions.set(tights.positions); tightsShow.normals.set(tights.normals); tightsShow.stretch.set(tights.renderStretch);
    }
    g.attributes.position.needsUpdate = g.attributes.normal.needsUpdate = g.attributes.stretch.needsUpdate = true;
  }

  const garments = new Map();
  function garment(style, length) {
    if (style !== 'Pleated skirt' && style !== 'Pleated dress') return null;
    const key = `${style}:${length}`;
    if (!garments.has(key)) {
      const dress = style === 'Pleated dress';
      const cloth = dress
        ? buildSkirt(body, {
          pleats: config.dress.pleats, length: config.dress.lengths[length], waistY: 1.05 + lift,
          perPleat: 4, fullness: 1.7, rowStep: 0.028, pleatMemory: 6e-4, drape: 6e-4,
        })
        : buildSkirt(body, { pleats: config.skirt.pleats, length: config.skirt.lengths[length], waistY: 1.04 + lift });
      if (bones.pelvis[7]) { const c = cloth.cloth; for (let i = 1; i < c.x.length; i += 3) { c.x[i] += bones.pelvis[7]; c.prev[i] += bones.pelvis[7]; } }   // she's in heels
      const mesh = new THREE.Mesh(geometry(cloth, { ao: [cloth.ao, 1] }, true), dress ? dressMat : skirtMat);
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.visible = false;
      stage.scene.add(mesh);
      garments.set(key, { cloth, mesh });
    }
    return garments.get(key);
  }
  const wearing = () => garment(outfit.bottom.style, outfit.bottom.length) || { cloth: null, mesh: null };

  // she's whole now: nothing to keep out of view (a "cut" far above her), and the view fits all of her
  const NO_CUT = 10;
  const rig = createRig({ cutY: NO_CUT, cutRadius: 0.01, frameTop: 1.74 + (body.cutY - 1.1), tilt: [-70, 85] });
  const PACE_HALF = config.walk.pace;
  const state = {
    wind: false, time: 0, frameMs: 0, ready: false, grab: null, pinchRest: null,
    walking: false, walkAmp: 0, walkPhase: 0, poseDirty: false,
    gait: config.walk.gait, gaitFrom: config.walk.gait, gaitMix: 1,          // how she walks, blending after a change
    pacing: false, pace: null,                           // toward the camera and back
    root: { x: 0, z: 0, yaw: 0 },                        // where she stands and which way she faces
  };
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ---- the outfit ----
  function wear(look) {
    endGrab();
    const was = outfit.legwear, now = look.legwear;
    // A different pair (style, thickness or colour) starts whole; switching ripping off keeps the holes.
    if (was.style !== now.style || was.denier !== now.denier || was.color !== now.color) mendTights(tights);
    setTightsRips(tights, now.rips);
    outfit = look;
    tightsMesh.visible = look.legwear.style === 'Tights';
    setTightsLook(tightsMat, look.legwear);
    const fabric = { plaid: config.skirt.plaids.find(p => p.name === look.bottom.pattern), color: look.bottom.color };
    setSkirtLook(skirtMat, fabric);
    setSkirtLook(dressMat, fabric);
    const worn = garment(look.bottom.style, look.bottom.length);
    for (const g of garments.values()) g.mesh.visible = g === worn;
    bodice.visible = look.bottom.style === 'Pleated dress';
    // shoes: show the pair, take on its stance, and work out how far each stride goes in them
    const nextShoes = pair(look.shoes.style);
    for (const p of pairs.values()) for (const m of p.meshes) m.mesh.visible = p === nextShoes;
    if (nextShoes) setShoeColor(nextShoes.mats, look.shoes.color);
    if (nextShoes !== shoesOn) {
      shoesOn = nextShoes;
      skeleton.shoe = nextShoes ? nextShoes.built.stance : null;
      if (nextShoes && !nextShoes.strides) nextShoes.strides = strideSet();
      strides = nextShoes ? nextShoes.strides : barefootStrides;
      const before = bones.pelvis;
      bones = posed() ? poseBones(skeleton, STILL, awayFromHome() ? state.root : null) : restBones();
      state.poseDirty = true;
      // skirts and dresses go up or down with her, already hanging
      const dy = bones.pelvis[7] - before[7];
      if (dy) for (const g of garments.values()) { const c = g.cloth.cloth; for (let i = 1; i < c.x.length; i += 3) { c.x[i] += dy; c.prev[i] += dy; } }
      // hide the skin and tights the shoes cover
      const covers = nextShoes ? shoeCovers(skeleton, look.shoes.style) : () => false;
      const bodyIn = bodyMesh.geometry.attributes.inShoe, R = body.render.positions;
      for (let i = 0; i < bodyIn.count; i++) bodyIn.array[i] = covers(R[i * 3], R[i * 3 + 1], R[i * 3 + 2]) ? 1 : 0;
      const tightsIn = tightsMesh.geometry.attributes.inShoe;
      for (let rv = 0; rv < tightsIn.count; rv++) { const p = tights.toParticle[rv] * 3; tightsIn.array[rv] = covers(tights.rest[p], tights.rest[p + 1], tights.rest[p + 2]) ? 1 : 0; }
      bodyIn.needsUpdate = tightsIn.needsUpdate = true;
    }
    skin.color.set(look.skin.tone);
    skinUpper.color.set(look.skin.tone);
    topMat.color.set(look.top.color); topTrimMat.color.set(look.top.color);
    for (const m of tiara) m.visible = look.tiara;
    saveOutfit(storage, look);
    if (events) events.emit('outfit', look);
  }
  let events = null;
  const wardrobe = createWardrobe(
    { tabs: $('tabs'), styles: $('styles'), extra: $('extra'), extraLabel: $('extraLabel'), swatches: $('swatches') },
    config, outfit, wear,
  );
  $('walk').addEventListener('click', () => setWalking(!state.walking));
  function setWalking(on) {
    if (on === state.walking) return;
    state.walking = !state.walking;
    $('walk').setAttribute('aria-pressed', String(state.walking));
    $('moves').hidden = !state.walking;
    canvas.parentElement.classList.toggle('walking', state.walking);
    if (state.walking && state.pacing) state.pace = createPace(rig.azimuth, PACE_HALF, 1.3, state.root);
    if (events) events.emit('walk', state.walking);
  }
  for (const b of $('moves').querySelectorAll('[data-gait]')) {
    b.setAttribute('aria-pressed', String(b.dataset.gait === state.gait));
    b.addEventListener('click', () => {
      if (b.dataset.gait === state.gait) return;
      state.gaitFrom = state.gait; state.gait = b.dataset.gait; state.gaitMix = 0;
      for (const o of $('moves').querySelectorAll('[data-gait]')) o.setAttribute('aria-pressed', String(o === b));
    });
  }
  $('pace').addEventListener('click', () => {
    state.pacing = !state.pacing;
    $('pace').setAttribute('aria-pressed', String(state.pacing));
    // she sets off toward wherever the camera is now; turning it off, she walks on the spot
    state.pace = state.pacing ? createPace(rig.azimuth, PACE_HALF, 1.3, state.root) : null;
  });
  $('random').addEventListener('click', () => {
    const look = randomOutfit(config);
    look.legwear.rips = outfit.legwear.rips;          // Random changes clothes, not settings
    wear(look); wardrobe.set(look);
  });
  $('wind').addEventListener('click', () => {
    state.wind = !state.wind;
    state.windStart = state.time;
    $('wind').setAttribute('aria-pressed', String(state.wind));
  });
  $('front').addEventListener('click', () => rig.setView('front'));
  $('side').addEventListener('click', () => rig.setView('side'));

  // ---- pinching the fabric ----
  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2(), plane = new THREE.Plane(), hitPoint = new THREE.Vector3(), camDir = new THREE.Vector3();
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.009, 0.013, 32),
    new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.55, depthTest: false }),
  );
  ring.renderOrder = 10;
  ring.visible = false;
  stage.scene.add(ring);

  function rayAt(x, y) {
    const r = canvas.getBoundingClientRect();
    ndc.set(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1);
    raycaster.setFromCamera(ndc, stage.camera);
    return raycaster;
  }
  function hitTest(x, y) {
    const shoeMeshes = shoesOn ? shoesOn.meshes.map(m => m.mesh) : [];
    const targets = [...[...garments.values()].map(g => g.mesh), bodice, tightsMesh, bodyMesh, upperMesh, topMesh, topTrim, ...shoeMeshes].filter(m => m.visible);
    const hits = rayAt(x, y).intersectObjects(targets, false);
    if (!hits.length || [bodyMesh, bodice, upperMesh, topMesh, topTrim].includes(hits[0].object) || shoeMeshes.includes(hits[0].object)) return null;
    const h = hits[0];
    if (h.object === tightsMesh && posed()) {   // where that spot of the tights is at rest
      const pr = tights.toParticle[h.face.a];
      return { garment: 'tights', point: h.point.clone(), rest: [...tights.x.subarray(pr * 3, pr * 3 + 3)] };
    }
    return { garment: h.object === tightsMesh ? 'tights' : 'skirt', point: h.point.clone() };
  }
  function startGrab(hit) {
    const p = hit.point.toArray();
    state.pinchRest = hit.rest || null;
    if (hit.garment === 'tights') pinchTights(tights, hit.rest || p); else grabSkirt(wearing().cloth, p);
    stage.camera.getWorldDirection(camDir);
    plane.setFromNormalAndCoplanarPoint(camDir, hit.point);
    state.grab = hit.garment;
    ring.position.copy(hit.point);
    ring.visible = true;
    canvas.classList.add('grabbing');
    $('hint').classList.add('gone');
  }
  function moveGrab(e) {
    if (!state.grab) return;
    if (!rayAt(e.x, e.y).ray.intersectPlane(plane, hitPoint)) return;
    if (state.grab === 'tights') {
      const target = state.pinchRest ? uncarry(bones, skeleton, state.pinchRest, hitPoint.toArray()) : hitPoint.toArray();
      moveTightsPinch(tights, target);
    } else moveSkirtGrab(wearing().cloth, hitPoint.toArray());
    ring.position.copy(hitPoint);
  }
  function endGrab() {
    if (state.grab === 'tights') releaseTights(tights);
    if (state.grab === 'skirt') for (const g of garments.values()) releaseSkirt(g.cloth);
    state.grab = null;
    ring.visible = false;
    canvas.classList.remove('grabbing');
  }
  const gestures = createGestures({
    hitTest,
    onGrabStart: startGrab,
    onGrabMove: moveGrab,
    onGrabEnd: endGrab,
    onOrbit: (dx, dy) => { rig.orbit(dx, dy); $('hint').classList.add('gone'); },
    onZoom: f => rig.zoom(f),
    onPan: (dx, dy) => rig.pan(dx, dy),
  });
  const ev = e => ({ id: e.pointerId, x: e.clientX, y: e.clientY, button: e.button, shiftKey: e.shiftKey, altKey: e.altKey });
  canvas.addEventListener('pointerdown', e => { try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* ok */ } gestures.down(ev(e)); });
  canvas.addEventListener('pointermove', e => gestures.move(ev(e)));
  canvas.addEventListener('pointerup', e => gestures.up(ev(e)));
  canvas.addEventListener('pointercancel', e => gestures.cancel(ev(e)));
  canvas.addEventListener('lostpointercapture', e => gestures.lostCapture(ev(e)));
  canvas.addEventListener('contextmenu', e => e.preventDefault());
  canvas.addEventListener('wheel', e => { e.preventDefault(); gestures.wheel(e); }, { passive: false });
  canvas.addEventListener('keydown', e => {
    const k = e.key;
    if (k === 'ArrowLeft') rig.orbit(-40, 0); else if (k === 'ArrowRight') rig.orbit(40, 0);
    else if (k === 'ArrowUp') rig.orbit(0, -30); else if (k === 'ArrowDown') rig.orbit(0, 30);
    else if (k === '+' || k === '=') rig.zoom(0.85); else if (k === '-' || k === '_') rig.zoom(1.18);
    else if (k === '0') rig.setView('front');
    else return;
    e.preventDefault();
  });

  // Dress her in the saved look, now that everything wear() touches exists.
  wear(outfit);

  // Add-ons (src/sim/): what they can see and do. Keep this small and stable; it's the
  // contract between the two lanes (see AGENTS.md).
  events = createEvents();
  const game = {
    THREE, scene: stage.scene, camera: stage.camera, config, body, skeleton, events,
    time: () => state.time,
    outfit: () => outfit,
    dress(change) {                                  // change part of the look, e.g. { shoes: { style: 'Sneakers' } }
      const next = normalizeOutfit({ ...outfit, ...change }, config);
      wear(next); wardrobe.set(next);
    },
    her: {
      where: () => ({ ...state.root }),              // where she stands and which way she faces
      height: () => bones.drop || 0,                 // how much taller she is (heels)
      walking: () => state.walking,
      walk(on) { setWalking(!!on); },
    },
    ui: {
      button(label, onClick, title = '') {           // a chip in the top bar
        const b = document.createElement('button');
        b.className = 'chip'; b.type = 'button'; b.textContent = label; if (title) b.title = title;
        b.addEventListener('click', onClick);
        canvas.parentElement.querySelector('.acts').appendChild(b);
        return b;
      },
      overlay(el) { $('addons').appendChild(el); return el; },   // something shown over the studio
    },
  };
  const addons = createPluginHost(game);
  for (const p of simPlugins) addons.add(p);
  addons.setup();
  events.emit('outfit', outfit);

  let acc = 0, last = performance.now();
  function frame(now) {
    const dt = Math.min(0.25, (now - last) / 1000);
    last = now;
    const t0 = performance.now();
    const clock = fixedSteps(acc, dt);
    acc = clock.acc;
    let pose = null;
    for (let s = 0; s < clock.steps; s++) {
      state.time += 1 / 60;
      // ease into and out of the walk
      const was = state.walkAmp;
      state.walkAmp = Math.max(0, Math.min(1, state.walkAmp + (state.walking ? 1 : -1) * (1 / 60) / 0.6));
      if (state.gaitMix < 1) state.gaitMix = Math.min(1, state.gaitMix + (1 / 60) / 0.5);
      if (state.walkAmp > 0) {
        const rate = GAITS[state.gaitFrom].rate + (GAITS[state.gait].rate - GAITS[state.gaitFrom].rate) * state.gaitMix;
        const from = state.walkPhase;
        state.walkPhase = (from + rate / 60) % 1;
        // pacing: her body moves exactly as far as the planted foot slides back under her
        if (state.pace) state.root = state.pace.advance(1 / 60, travel(from, state.walkPhase) * state.walkAmp * 60);
      }
      pose = state.walkAmp > 0 ? poseAt(state.walkPhase, state.walkAmp) : null;
      const placed = awayFromHome();
      bones = pose ? poseBones(skeleton, pose, placed ? state.root : null) : (placed || shoesOn) ? poseBones(skeleton, STILL, placed ? state.root : null) : restBones();
      const legs = (pose || placed || shoesOn || was > 0) ? { pelvis: bones.pelvis, capsules: [...legCapsules(bones, skeleton), ...armCapsules(bones, skeleton)], profileBelow: pose ? body.crotchY + 0.02 : -Infinity } : null;
      const worn = wearing();
      if (worn.mesh && worn.mesh.visible) {
        stepSkirt(worn.cloth, 1 / 60, { body, windOn: state.wind && !reduceMotion, windStrength: config.wind.strength, time: state.time - (state.windStart || 0), pose: legs });
      }
      if (tightsMesh.visible) stepTights(tights, 1 / 60, body);
      if (pose || was > 0 || state.wasPlaced !== placed) state.poseDirty = true;
      state.wasPlaced = placed;
      addons.step(1 / 60);
    }
    if (state.poseDirty) { showPose(pose); state.poseDirty = false; tights.renderDirty = false; }
    const shown = wearing();
    if (clock.steps && shown.mesh && shown.mesh.visible) {
      const g = shown.mesh.geometry;
      g.attributes.position.needsUpdate = g.attributes.normal.needsUpdate = g.attributes.ao.needsUpdate = true;
      g.computeBoundingSphere();
    }
    underSkirt.uSkirtOn.value = shown.mesh && shown.mesh.visible ? 1 : 0;
    if (underSkirt.uSkirtOn.value) {
      hemProfile(shown.cloth, underSkirt.uHem.value);
      [underSkirt.uSkirtCx.value, underSkirt.uSkirtCz.value] = skirtMiddle(shown.cloth);
      underSkirt.uSkirtTop.value = shown.cloth.waistY;
    }
    if (tights.renderDirty) {
      showTights(pose);
      tights.renderDirty = false;
    }
    if (tights.tornDirty) {                          // holes and ladders: draw only what's left
      const g = tightsMesh.geometry;
      g.setIndex(new THREE.BufferAttribute(liveIndices(tights), 1));
      tornShade(tights, g.attributes.torn.array);
      ladderShade(tights, g.attributes.ladder.array);
      g.attributes.torn.needsUpdate = g.attributes.ladder.needsUpdate = true;
      tights.tornDirty = false;
    }
    stage.resize();
    rig.update(dt);
    rig.follow(state.root.x, state.root.z);
    rig.cutY = NO_CUT;
    rig.apply(stage.camera, stage.aspect);
    stage.follow(stage.camera, state.root);
    addons.frame(dt);
    stage.render();
    state.frameMs = state.frameMs * 0.9 + (performance.now() - t0) * 0.1;
    if (!state.ready) { state.ready = true; $('loading').hidden = true; }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  // Read-only hooks for automated checks.
  const v = new THREE.Vector3();
  window.__fittingRoom = {
    get ready() { return state.ready; },
    frameMs: () => state.frameMs,
    simTime: () => state.time,
    outfit: () => JSON.parse(JSON.stringify(outfit)),
    grabbing: () => !!state.grab,
    tightsActive: () => !!tights.sim,
    walking: () => state.walkAmp,
    where: () => ({ ...state.root, gait: state.gait, pacing: state.pacing }),
    addons: () => addons.list(),
    upper: () => ({ triangles: upper.indices.length / 3, top: topMesh.visible, color: outfit.top.color, tiara: tiara[0].visible, eyes: eyes.length }),
    shoesOnly() { for (const m of stage.scene.children) if (m.isMesh && !(shoesOn && shoesOn.meshes.some(q => q.mesh === m)) && m.geometry.type !== 'CircleGeometry' && m.geometry.type !== 'PlaneGeometry') m.visible = false; },
    view(y, azimuth, distance, elevation) {          // for screenshots: point the camera
      rig.anim = null; rig.target.y = y; rig.azimuth = azimuth; rig.zoomed = true; rig.distance = distance;
      if (elevation !== undefined) rig.elevation = elevation;
    },
    shoes: () => ({ style: outfit.shoes.style, lift: bones.drop || 0, visible: !!shoesOn && shoesOn.meshes.every(m => m.mesh.visible) }),
    tornFaces: () => tights.torn.reduce((n, v) => n + v, 0),
    skirtVisible: () => outfit.bottom.style === 'Pleated skirt' && !!wearing().mesh?.visible,
    dressVisible: () => outfit.bottom.style === 'Pleated dress' && !!wearing().mesh?.visible,
    hemHeight() {
      const c = wearing().cloth;
      if (!c) return NaN;
      const first = (c.rows - 1) * c.columns;
      let y = 0;
      for (let j = 0; j < c.columns; j++) y += c.cloth.x[(first + j) * 3 + 1];
      return y / c.columns;
    },
    cutHidden: () => cutHidden(stage.camera, rig.cutY, rig.cutRadius, state.root.x, state.root.z),
    screenOf(x, y, z) {
      const r = canvas.getBoundingClientRect();
      v.set(x, y, z).project(stage.camera);
      return { x: r.left + ((v.x + 1) / 2) * r.width, y: r.top + ((1 - v.y) / 2) * r.height };
    },
    thighPoint() {
      let best = 0, bd = Infinity;
      for (let i = 0; i < tights.n; i++) {
        const d = Math.hypot(tights.x[i * 3] - 0.09, tights.x[i * 3 + 1] - 0.56, tights.x[i * 3 + 2] - 0.3);
        if (d < bd) { bd = d; best = i; }
      }
      return [...tights.x.subarray(best * 3, best * 3 + 3)];
    },
    hemPoint() {
      const c = wearing().cloth, x = c.cloth.x, first = (c.rows - 3) * c.columns;   // just above the hem
      let best = first;
      for (let j = 0; j < c.columns; j++) {
        const i = first + j;
        if (x[i * 3 + 2] + 0.3 * x[i * 3] > x[best * 3 + 2] + 0.3 * x[best * 3]) best = i;
      }
      return [...x.subarray(best * 3, best * 3 + 3)];
    },
  };
}

try {
  start();
} catch (err) {
  console.error(err);
  const box = document.getElementById('loading');
  if (box) { box.hidden = false; box.textContent = 'The 3D studio could not start on this device.'; }
}
