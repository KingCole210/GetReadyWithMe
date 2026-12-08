// The studio: renderer, soft key light with shadows, a rim light from behind, a room-light
// environment, and a floor that only shows shadows (the paper backdrop is CSS behind it).
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

function contactShadowTexture() {
  const S = 128, data = new Uint8Array(S * S * 4);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const d = Math.hypot(x / S - 0.5, y / S - 0.5) * 2, a = Math.max(0, 1 - d) ** 2.2;
    const i = (y * S + x) * 4;
    data[i] = data[i + 1] = data[i + 2] = 0; data[i + 3] = a * 255;
  }
  const t = new THREE.DataTexture(data, S, S, THREE.RGBAFormat);
  t.needsUpdate = true;
  return t;
}

export function createStage(canvas, quality) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.setClearColor(0x000000, 0);

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.5;
  pmrem.dispose();

  const key = new THREE.DirectionalLight(0xfff1e6, 2.7);
  key.position.set(-1.2, 3.3, 2.0);
  key.target.position.set(0, 0.6, 0);
  key.castShadow = true;
  key.shadow.mapSize.set(quality.shadowMap, quality.shadowMap);
  Object.assign(key.shadow.camera, { left: -0.75, right: 0.75, top: 0.85, bottom: -0.75, near: 0.5, far: 7 });
  key.shadow.bias = -0.0004;
  key.shadow.normalBias = 0.012;
  scene.add(key, key.target);

  const rim = new THREE.DirectionalLight(0xdce8ff, 1.5);
  rim.position.set(1.9, 1.7, -2.3);
  scene.add(rim);
  // The lights turn with the camera, like a photographer walking round her with the softbox,
  // so whichever side you look from is lit and shaded, never flat and backlit.
  const keyBase = key.position.clone(), rimBase = rim.position.clone();
  // The lights keep their place relative to the camera, and centre on wherever she is standing
  // (`at`: { x, z, yaw }); her floor shadows go with her.
  function follow(camera, at = { x: 0, z: 0, yaw: 0 }) {
    const a = Math.atan2(camera.position.x - at.x, camera.position.z - at.z), c = Math.cos(a), s = Math.sin(a);
    key.position.set(at.x + keyBase.x * c + keyBase.z * s, keyBase.y, at.z - keyBase.x * s + keyBase.z * c);
    rim.position.set(at.x + rimBase.x * c + rimBase.z * s, rimBase.y, at.z - rimBase.x * s + rimBase.z * c);
    key.target.position.set(at.x, 0.6, at.z);
    floor.position.set(at.x, 0, at.z);
    contact.position.set(at.x + Math.sin(at.yaw) * 0.04, 0.0015, at.z + Math.cos(at.yaw) * 0.04);
    contact.rotation.z = at.yaw;
  }
  scene.add(new THREE.HemisphereLight(0xe8f0f0, 0x4a3d36, 0.35));

  // The floor shows shadows only, fading out before the edge of the paper.
  const floorMat = new THREE.ShadowMaterial({ opacity: 0.32 });
  floorMat.onBeforeCompile = shader => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vFloor;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFloor = position.xy;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vFloor;')
      .replace('gl_FragColor = vec4( color, opacity * ( 1.0 - getShadowMask() ) );',
        'gl_FragColor = vec4( color, opacity * ( 1.0 - getShadowMask() ) * ( 1.0 - smoothstep( 0.35, 1.1, length( vFloor ) ) ) );');
  };
  const floor = new THREE.Mesh(new THREE.CircleGeometry(1.2, 64), floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);
  const contact = new THREE.Mesh(
    new THREE.PlaneGeometry(0.62, 0.42),
    new THREE.MeshBasicMaterial({ map: contactShadowTexture(), transparent: true, opacity: 0.55, depthWrite: false }),
  );
  contact.rotation.x = -Math.PI / 2;
  contact.position.set(0, 0.0015, 0.04);
  scene.add(contact);

  const camera = new THREE.PerspectiveCamera(26, 1, 0.05, 40);
  let width = 0, height = 0;
  function resize() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h || (w === width && h === height)) return false;
    width = w; height = h;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, quality.pixelRatio));
    renderer.setSize(w, h, false);
    return true;
  }
  return {
    renderer, scene, camera, resize, follow,
    get aspect() { return height ? width / height : 1; },
    render: () => renderer.render(scene, camera),
  };
}
