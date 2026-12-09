// Materials and the textures they use, all generated at load (no image files).
import * as THREE from 'three';
import { tightsCoverage, pantyCoverage, toeCoverage } from './tights.js';

// ---- generated textures ----

// Tileable value noise on a size x size grid with `cells` cells per side.
function periodicNoise(size, cells, seed) {
  const g = new Float32Array(cells * cells);
  let s = seed;
  for (let i = 0; i < g.length; i++) { s = (s * 16807) % 2147483647; g[i] = s / 2147483647; }
  const out = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const fx = (x / size) * cells, fy = (y / size) * cells;
      const x0 = Math.floor(fx), y0 = Math.floor(fy), tx = fx - x0, ty = fy - y0;
      const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
      const at = (i, j) => g[((j % cells + cells) % cells) * cells + ((i % cells + cells) % cells)];
      const a = at(x0, y0) + (at(x0 + 1, y0) - at(x0, y0)) * sx;
      const b = at(x0, y0 + 1) + (at(x0 + 1, y0 + 1) - at(x0, y0 + 1)) * sx;
      out[y * size + x] = a + (b - a) * sy;
    }
  }
  return out;
}

function dataTexture(size, fill, { srgb = false } = {}) {
  const data = new Uint8Array(size * size * 4);
  fill(data);
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 4;
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

// A normal map from a height field (strength in texels).
function normalsFrom(height, size, strength) {
  return data => {
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const h = (i, j) => height[((j + size) % size) * size + ((i + size) % size)];
        const dx = (h(x + 1, y) - h(x - 1, y)) * strength, dy = (h(x, y + 1) - h(x, y - 1)) * strength;
        const len = Math.hypot(dx, dy, 1), i = (y * size + x) * 4;
        data[i] = ((-dx / len) * 0.5 + 0.5) * 255; data[i + 1] = ((-dy / len) * 0.5 + 0.5) * 255;
        data[i + 2] = ((1 / len) * 0.5 + 0.5) * 255; data[i + 3] = 255;
      }
    }
  };
}

let poreCache = null;
export function skinTextures() {
  if (poreCache) return poreCache;
  const S = 256;
  const fine = periodicNoise(S, 64, 7), mid = periodicNoise(S, 16, 11), broad = periodicNoise(S, 4, 19);
  const height = new Float32Array(S * S);
  for (let i = 0; i < height.length; i++) height[i] = fine[i] * 0.6 + mid[i] * 0.4 - (fine[i] > 0.78 ? (fine[i] - 0.78) * 2.5 : 0);
  const normalMap = dataTexture(S, normalsFrom(height, S, 1.4));
  // a faint, even variation in colour (any stronger reads as blotchy skin) and roughness
  const tint = dataTexture(S, data => {
    for (let i = 0; i < S * S; i++) {
      const v = 0.975 + broad[i] * 0.03 + mid[i] * 0.012;
      data[i * 4] = Math.min(255, v * 255); data[i * 4 + 1] = Math.min(255, (v - 0.015) * 255);
      data[i * 4 + 2] = Math.min(255, (v - 0.02) * 255); data[i * 4 + 3] = 255;
    }
  }, { srgb: true });
  const rough = dataTexture(S, data => {
    for (let i = 0; i < S * S; i++) { const v = 0.82 + mid[i] * 0.18; data[i * 4] = data[i * 4 + 1] = data[i * 4 + 2] = v * 255; data[i * 4 + 3] = 255; }
  });
  for (const t of [normalMap, tint, rough]) t.repeat.set(1 / 0.06, 1 / 0.06);   // one tile per 6 cm
  poreCache = { normalMap, tint, rough };
  return poreCache;
}

let twillCache = null;
function twillNormal() {
  if (twillCache) return twillCache;
  const S = 64, h = new Float32Array(S * S);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) h[y * S + x] = 0.5 + 0.5 * Math.sin(((x + y) / S) * Math.PI * 2 * 8);
  twillCache = dataTexture(S, normalsFrom(h, S, 0.9));
  twillCache.repeat.set(1 / 0.012, 1 / 0.012);     // diagonal ribs every 1.5 mm
  return twillCache;
}

// Single jersey: columns of V-shaped knit loops, as on cotton underwear.
let jerseyCache = null;
function jerseyNormal() {
  if (jerseyCache) return jerseyCache;
  const S = 64, h = new Float32Array(S * S);
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const u = (x / S) * 4, col = u - Math.floor(u) - 0.5;           // four loop columns per tile
      const v = (y / S) * 6 + Math.abs(col) * 1.2;                     // six courses, bent into a V
      const ridge = Math.exp(-Math.pow(v - Math.floor(v) - 0.5, 2) * 18);
      h[y * S + x] = ridge * (1 - 0.6 * Math.pow(Math.abs(col) * 2, 6));   // dips between columns
    }
  }
  jerseyCache = dataTexture(S, normalsFrom(h, S, 1.1));
  jerseyCache.repeat.set(1 / 0.004, 1 / 0.004);     // loops about 1 mm wide
  return jerseyCache;
}

// A tartan: warp and weft threads in the sett's colours, woven 2/2 twill, mirrored repeat.
const plaidCache = new Map();
export function plaidTexture(plaid) {
  const key = JSON.stringify(plaid);
  if (plaidCache.has(key)) return plaidCache.get(key);
  const half = [];
  plaid.sett.forEach((count, ci) => { for (let i = 0; i < count; i++) half.push(ci); });
  const threads = [...half, ...half.slice().reverse()];
  const S = 512, cols = plaid.colors.map(hex => new THREE.Color(hex));
  const tex = dataTexture(S, data => {
    for (let y = 0; y < S; y++) {
      for (let x = 0; x < S; x++) {
        const warp = cols[threads[Math.floor((x / S) * threads.length)]];
        const weft = cols[threads[Math.floor((y / S) * threads.length)]];
        const c = (x + y) % 4 < 2 ? warp : weft;
        const shade = 0.93 + 0.07 * Math.sin((x * 1.7 + y * 0.6) * 0.9);
        const i = (y * S + x) * 4;
        data[i] = Math.min(255, Math.pow(c.r, 1 / 2.2) * 255 * shade);
        data[i + 1] = Math.min(255, Math.pow(c.g, 1 / 2.2) * 255 * shade);
        data[i + 2] = Math.min(255, Math.pow(c.b, 1 / 2.2) * 255 * shade);
        data[i + 3] = 255;
      }
    }
  }, { srgb: true });
  tex.repeat.set(1 / 0.11, 1 / 0.11);                // one full sett every 11 cm
  plaidCache.set(key, tex);
  return tex;
}

// ---- materials ----

const lighten = (hex, k) => new THREE.Color(hex).lerp(new THREE.Color('#ffffff'), k);

// Shade under the skirt: anything inside the hem and below the waistband loses most of its
// light, fading in over the last few centimetres below the hem. One set of uniforms shared by
// the skin, briefs and tights, updated every frame from the hem's height all the way round.
export const underSkirt = {
  uHem: { value: new Float32Array(16) },
  uSkirtCx: { value: 0 },                  // the middle of her waist, wherever she's standing
  uSkirtCz: { value: 0 },
  uSkirtTop: { value: 0 },
  uSkirtOn: { value: 0 },
};
const UNDER_SKIRT = `
uniform float uHem[16];
uniform float uSkirtCx;
uniform float uSkirtCz;
uniform float uSkirtTop;
uniform float uSkirtOn;
varying vec3 vWorld;
float underSkirt(vec3 p) {
  if (uSkirtOn < 0.5) return 1.0;
  float a = mod(atan(p.z - uSkirtCz, p.x - uSkirtCx) / 6.2831853 * 16.0 + 16.0, 16.0);
  int i0 = int(floor(a)) % 16, i1 = (i0 + 1) % 16;
  float hem = mix(uHem[i0], uHem[i1], fract(a));
  float inside = smoothstep(hem - 0.09, hem + 0.05, p.y) * (1.0 - smoothstep(uSkirtTop - 0.01, uSkirtTop + 0.01, p.y));
  return mix(1.0, 0.36, inside);
}`;
// Skin and tights inside a shoe aren't drawn (an `inShoe` attribute, 1 where the shoe covers),
// so nothing can poke through the leather.
function hideInShoes(shader) {
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\nattribute float inShoe;\nvarying float vInShoe;')
    .replace('#include <begin_vertex>', '#include <begin_vertex>\nvInShoe = inShoe;');
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', '#include <common>\nvarying float vInShoe;')
    .replace('void main() {', 'void main() {\n  if (vInShoe > 0.5) discard;');
}
function shadeUnderSkirt(shader, { varying = true } = {}) {
  Object.assign(shader.uniforms, underSkirt);
  if (varying) {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWorld;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;');
  }
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', '#include <common>' + UNDER_SKIRT)
    .replace('#include <opaque_fragment>', 'outgoingLight *= underSkirt(vWorld);\n#include <opaque_fragment>');
}

// Skin on a mesh with no texture coordinates (her upper body): the same pore, tint and
// roughness maps, projected from three sides in her resting frame and blended by the surface
// direction, so they stick to the skin as she moves.
function triplanarSkin(shader, scale) {
  shader.uniforms.uTriScale = { value: scale };
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\nattribute vec3 rest;\nattribute vec3 restNormal;\nattribute float nail;\nvarying vec3 vRestP;\nvarying vec3 vRestN;\nvarying float vNail;')
    .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRestP = rest; vRestN = restNormal; vNail = nail;');
  const tri = `
    vec3 triW() { vec3 w = pow(abs(vRestN), vec3(4.0)); return w / (w.x + w.y + w.z); }
    vec4 tri(sampler2D t) { vec3 w = triW(); return texture2D(t, vRestP.zy * uTriScale) * w.x + texture2D(t, vRestP.xz * uTriScale) * w.y + texture2D(t, vRestP.xy * uTriScale) * w.z; }`;
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', '#include <common>\nuniform float uTriScale;\nvarying vec3 vRestP;\nvarying vec3 vRestN;\nvarying float vNail;' + tri)
    .replace('#include <map_fragment>', `diffuseColor *= tri(map);
      float nailMask = smoothstep(0.2, 0.8, vNail);                                    // fingernails: pinker, paler at the tips, glossy
      diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.02, 0.86, 0.86) + vec3(0.06), nailMask);`)
    .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(roughness * tri(roughnessMap).g, 0.22, nailMask);')
    .replace('#include <normal_fragment_maps>', `
      {
        vec3 w = triW();
        vec3 tnX = texture2D(normalMap, vRestP.zy * uTriScale).xyz * 2.0 - 1.0;
        vec3 tnY = texture2D(normalMap, vRestP.xz * uTriScale).xyz * 2.0 - 1.0;
        vec3 tnZ = texture2D(normalMap, vRestP.xy * uTriScale).xyz * 2.0 - 1.0;
        vec3 d = w.x * vec3(0.0, tnX.y, tnX.x) + w.y * vec3(tnY.x, 0.0, tnY.y) + w.z * vec3(tnZ.x, tnZ.y, 0.0);
        normal = normalize(normal + (viewMatrix * vec4(d, 0.0)).xyz * normalScale.x * 0.5);   // a detail bump laid on in her own frame
      }`);
}

export function makeSkinMaterial(tone, { triplanar = false } = {}) {
  const tex = skinTextures();
  const m = new THREE.MeshPhysicalMaterial({
    color: tone, map: tex.tint, roughnessMap: tex.rough, roughness: 0.56,
    normalMap: tex.normalMap, normalScale: new THREE.Vector2(0.22, 0.22),
    specularIntensity: 0.42, sheen: 0.35, sheenRoughness: 0.55, sheenColor: new THREE.Color('#ffb9a3'),
  });
  // Soft skin: light wraps past the shadow line with a warm, reddish tint.
  m.onBeforeCompile = shader => {
    shader.uniforms.uScatter = { value: new THREE.Color(0.9, 0.42, 0.28) };
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <lights_physical_pars_fragment>',
      'uniform vec3 uScatter;\n' + THREE.ShaderChunk.lights_physical_pars_fragment.replace(
        'reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );',
        `float wrapNL = saturate( ( dot( geometryNormal, directLight.direction ) + 0.45 ) / 1.45 );
        reflectedLight.directDiffuse += directLight.color * BRDF_Lambert( material.diffuseColor ) * ( vec3( dotNL ) + ( wrapNL - dotNL ) * uScatter );`,
      ),
    );
    if (!triplanar) shadeUnderSkirt(shader);        // (her upper body is never under the skirt)
    hideInShoes(shader);
    if (triplanar) triplanarSkin(shader, 1 / 0.06);
  };
  if (triplanar) m.customProgramCacheKey = () => 'skin-triplanar';
  return m;
}

// Briefs: soft cotton-modal jersey with a little sheen. The garment is cut to shape, so there
// is no mask here; the edges are separate elastic bindings (makeBindingMaterial).
export function makeBriefsMaterial(color) {
  const m = new THREE.MeshPhysicalMaterial({
    color, roughness: 0.72, sheen: 0.6, sheenRoughness: 0.5, sheenColor: lighten(color, 0.35),
    normalMap: jerseyNormal(), normalScale: new THREE.Vector2(0.35, 0.35),
  });
  m.onBeforeCompile = shader => shadeUnderSkirt(shader);
  return m;
}
export function makeBindingMaterial(color) {
  const m = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(color).multiplyScalar(0.92), roughness: 0.6, sheen: 0.45, sheenRoughness: 0.5, sheenColor: lighten(color, 0.25),
  });
  m.onBeforeCompile = shader => shadeUnderSkirt(shader);
  return m;
}

export function makeTightsMaterial({ color, denier, top, crotch }) {
  const m = new THREE.MeshPhysicalMaterial({
    color, transparent: true, depthWrite: false, roughness: 0.46,
    sheen: 0.35, sheenRoughness: 0.5, sheenColor: lighten(color, 0.3), specularIntensity: 0.3,
  });
  m.userData.uniforms = {
    uCoverage: { value: tightsCoverage(denier) }, uTop: { value: top }, uCrotch: { value: crotch },
    uPanty: { value: pantyCoverage(denier) }, uToe: { value: toeCoverage(denier) },
  };
  m.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, m.userData.uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float stretch;\nattribute vec2 metric;\nattribute float torn;\nattribute vec2 ladder;\nvarying float vStretch;\nvarying vec2 vMetric;\nvarying float vTorn;\nvarying vec2 vLadder;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvStretch = stretch;\nvMetric = metric;\nvTorn = torn;\nvLadder = ladder;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uCoverage;\nuniform float uTop;\nuniform float uCrotch;\nuniform float uPanty;\nuniform float uToe;\nvarying float vStretch;\nvarying vec2 vMetric;\nvarying float vTorn;\nvarying vec2 vLadder;')
      .replace('#include <opaque_fragment>', `
        if (vTorn > 0.5) discard;                                                     // a hole or a ladder
        // Real sheer tights: a denser panty over the hips, ending in a line round the top of each
        // thigh (a little lower on the outside), with a fine seam up the middle; a denser toe.
        float ax = abs(vWorld.x);
        float pantyLine = uCrotch - 0.025 + 0.03 * smoothstep(0.03, 0.17, ax);
        float panty = smoothstep(pantyLine - 0.0015, pantyLine + 0.0015, vWorld.y);
        float toe = smoothstep(0.112, 0.122, vWorld.z) * (1.0 - smoothstep(0.045, 0.055, vWorld.y));
        float base = max(uCoverage, max(uPanty * panty, uToe * toe));
        base = mix(base, 0.97, panty * (1.0 - smoothstep(0.0004, 0.0009, ax)) * step(uCrotch - 0.03, vWorld.y));   // centre seam
        base = mix(base, min(1.0, base + 0.12), (1.0 - smoothstep(0.0, 0.0012, abs(vWorld.y - pantyLine - 0.002))) * step(0.03, ax));   // edge of the panty
        float cover = base / max(1.0, vStretch);
        cover = mix(cover, 0.92, smoothstep(0.22, 0.5, vTorn) * 0.7);                  // the knit rolls at a torn edge
        if (vLadder.y > 0.25) {                                                        // a ladder: one column of loops has dropped
          float d = abs(vMetric.x - vLadder.x / vLadder.y), on = smoothstep(0.25, 0.6, vLadder.y);
          float rung = 0.5 + 0.5 * cos(vMetric.y * 6.2832 / 0.0011);                   // the crossing threads that are left
          rung = mix(rung, 0.5, smoothstep(0.3, 0.8, fwidth(vMetric.y / 0.0011)));
          cover = mix(cover, min(1.0, cover * 1.4), on * smoothstep(0.0012, 0.002, d) * (1.0 - smoothstep(0.002, 0.0032, d)));
          cover = mix(cover, 0.04 + 0.22 * rung, on * (1.0 - smoothstep(0.0012, 0.0021, d)));
        }
        // Knitted waistband: an opaque ribbed band with a rolled top edge.
        float band = smoothstep(uTop - 0.026, uTop - 0.0235, vWorld.y);
        cover = mix(cover, 0.95 + 0.04 * sin(vMetric.x * 6.2832 / 0.0016), band);
        float cosV = abs(dot(normalize(normal), normalize(vViewPosition)));
        float seen = 1.0 - pow(1.0 - clamp(cover, 0.0, 0.995), 1.0 / max(cosV, 0.08));
        vec2 k = vMetric * vec2(1500.0, 1250.0);                                      // knit loops, ~0.7 mm
        float fw = max(fwidth(k.x), fwidth(k.y));
        float loops = 0.5 + 0.5 * sin(k.x * 6.2832) * sin(k.y * 6.2832 + 1.4 * sin(k.x * 3.1416));
        seen *= mix(1.0, 0.8 + 0.4 * loops, (1.0 - smoothstep(0.3, 0.8, fw)) * (1.0 - cover));
        diffuseColor.a = clamp(seen, 0.0, 1.0);
        #include <opaque_fragment>`);
    shadeUnderSkirt(shader);
    hideInShoes(shader);
  };
  return m;
}

export function setTightsLook(m, { color, denier }) {
  m.color.set(color);
  m.sheenColor.copy(lighten(color, 0.3));
  m.userData.uniforms.uCoverage.value = tightsCoverage(denier);
  m.userData.uniforms.uPanty.value = pantyCoverage(denier);
  m.userData.uniforms.uToe.value = toeCoverage(denier);
}

export function makeSkirtMaterial(look) {
  const m = new THREE.MeshPhysicalMaterial({
    roughness: 0.86, sheen: 0.4, sheenRoughness: 0.75, side: THREE.DoubleSide,
    normalMap: twillNormal(), normalScale: new THREE.Vector2(0.3, 0.3),
  });
  setSkirtLook(m, look);
  m.onBeforeCompile = shader => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float ao;\nvarying float vAo;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvAo = ao;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vAo;')
      .replace('#include <map_fragment>', `#include <map_fragment>
        diffuseColor.rgb *= vAo;
        if (!gl_FrontFacing) diffuseColor.rgb *= 0.6;`);
  };
  return m;
}

export function setSkirtLook(m, { plaid, color }) {
  if (plaid) { m.map = plaidTexture(plaid); m.color.set('#ffffff'); m.sheenColor = new THREE.Color('#ffffff').multiplyScalar(0.25); }
  else { m.map = null; m.color.set(color); m.sheenColor = lighten(color, 0.4).multiplyScalar(0.35); }
  m.needsUpdate = true;
}

// Shoes: patent leather heels, canvas sneakers with rubber soles, leather ankle boots.
// Returns one material per part (upper, sole, heel, trim); setShoeColor recolours a pair.
export function makeShoeMaterials(style) {
  const P = (o) => new THREE.MeshPhysicalMaterial(o);
  if (style === 'Heels') {
    const patent = P({ color: '#111113', roughness: 0.2, clearcoat: 1, clearcoatRoughness: 0.06, specularIntensity: 0.8 });
    return { upper: patent, heel: patent, trim: patent, sole: P({ color: '#2a1d18', roughness: 0.55 }), tinted: [patent] };
  }
  if (style === 'Sneakers') {
    const canvas = P({ color: '#f1efea', roughness: 0.86, sheen: 0.5, sheenRoughness: 0.6, normalMap: jerseyNormal(), normalScale: new THREE.Vector2(0.5, 0.5) });
    return { upper: canvas, trim: P({ color: '#f4f2ee', roughness: 0.7, sheen: 0.4 }), sole: P({ color: '#d9d5cb', roughness: 0.66 }), heel: canvas, tinted: [canvas] };
  }
  const leather = P({ color: '#141416', roughness: 0.42, clearcoat: 0.35, clearcoatRoughness: 0.35 });
  return { upper: leather, trim: leather, heel: P({ color: '#1d1714', roughness: 0.5 }), sole: P({ color: '#1a1614', roughness: 0.65 }), tinted: [leather] };
}
export function setShoeColor(mats, color) {
  for (const m of mats.tinted) { m.color.set(color); if (m.sheenColor) m.sheenColor.copy(lighten(color, 0.3)); }
}
