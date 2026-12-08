# Fitting Room (Realistic Dress-Up) — Stage 1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the first playable version of a realistic, waist-down 3D dress-up game whose tights and pleated skirt can be pinched, stretched and tugged, spring back, and never tear.

**Architecture:** Pure-logic ES modules (body shape, cloth solver, tights, skirt, camera rig, gestures, outfit) are unit-tested in Node. Browser modules (materials, stage, UI, main) use three.js. `build.mjs` bundles `src/main.js` with esbuild (three.js kept external, loaded from a CDN through an import map) and writes one self-contained `dist/index.html` whose EDIT ME block sits at the top.

**Tech Stack:** three.js 0.180.0 (cdn.jsdelivr.net/npm, import map), esbuild 0.28 (dev only), Node 22 `node:test`, Playwright 1.63 driving `/usr/bin/google-chrome` with SwiftShader for smoke tests.

**Spec:** Claude Doc "Realistic Dress-Up Game — Design", https://claude.ai/artifact/8QWBprxn3bAz9wmMdhLRwx

## Global Constraints

- One self-contained HTML page, published as a new artifact; Dress Up 3D is not touched.
- Realism made in code: no model, texture, image or sound files. Textures are generated on canvases at load.
- Original code only. Filament is a look-and-feel reference; none of its code, sounds or art is copied.
- EDIT ME block at the top of the page holds clothes, colors, thicknesses, shape and settings in plain words.
- three.js 0.180.0 from `https://cdn.jsdelivr.net/npm/three@0.180.0/` via import map; no other remote scripts; fonts only from Google Fonts.
- Waist-down body: from just above the navel (cut at y = 1.10 m) to the feet. The camera never shows the cut, at any angle or zoom.
- Underwear is always on under everything. No anatomical detail.
- Nothing ever tears: every garment is strain-limited and every pull is clamped.
- Tights thicknesses 10, 20, 40, 80 denier, plus None (bare legs). Five skin tones.
- Target 60 fps on an iPhone 12 / Pixel 6 class phone, never below 30.
- Reduce-motion setting pauses wind and idle movement.
- Page title "Fitting Room" (working title), `<meta name="claude:search">` right after the title.
- Outfit saved in localStorage key `fitting-room-look-v1`, wrapped in try/catch.

## Review Focus

1. A very fast flick while pinching (target jumps metres in one frame): fabric must stay intact and calm, no NaN, no explosion. → tests in Tasks 4, 5, 6.
2. A pinch that ends off-canvas, by `pointercancel` (iOS system gesture) or lost pointer capture: the grab must end and the fabric spring back. → test in Task 7.
3. Changing the outfit or style while a pinch is held: the grab ends cleanly, no stale mesh references. → smoke test in Task 9.
4. Tab hidden or phone locked, then resumed (a multi-second frame): physics clamps the step count and stays stable. → test in Task 7.
5. Rotating the phone or resizing the window mid-game: the canvas resizes and the cut stays hidden at the new aspect. → test in Task 7, smoke check in Task 9.

## File Structure

| File | Responsibility |
| --- | --- |
| `package.json` | `type: module`; scripts `test`, `build`, `smoke` |
| `build.mjs` | esbuild bundle + inline into `page/template.html` → `dist/index.html` |
| `page/template.html` | head, EDIT ME block, styles, UI markup, import map, `<!--APP-->` slot |
| `src/config.js` | defaults + validation of the EDIT ME object |
| `src/outfit.js` | outfit normalisation, save/load, random outfit |
| `src/mathx.js` | clamp, lerp, smoothstep, value noise |
| `src/body.js` | procedural waist-down body mesh, rings, seam pairs, collision |
| `src/cloth.js` | XPBD cloth solver with grab and strain limiting |
| `src/tights.js` | tights mesh, coverage maths, local pinch simulation, stretch attribute |
| `src/skirt.js` | pleated skirt rest shape, simulation, hem grab, wind, AO |
| `src/camera.js` | orbit rig with limits and cut-hiding framing |
| `src/gestures.js` | pointer gesture state machine |
| `src/loop.js` | fixed-step clock |
| `src/materials.js` | skin, briefs, tights, skirt materials + generated textures |
| `src/stage.js` | renderer, lights, cyclorama backdrop, shadows |
| `src/ui.js` | wardrobe panel and top bar |
| `src/main.js` | wiring and game loop; `window.__fittingRoom` debug hook |
| `test/*.test.mjs` | Node unit tests |
| `test/smoke.mjs` | Playwright smoke test + screenshots in `out/` |

---

### Task 1: Project setup, config and outfit

**Files:** Create `package.json`, `src/config.js`, `src/outfit.js`, `test/config.test.mjs`, `test/outfit.test.mjs`

**Interfaces:**
- Produces: `DEFAULTS`; `readConfig(raw?: object) -> Config`; `normalizeOutfit(raw, config) -> Outfit`; `loadOutfit(storage, config) -> Outfit`; `saveOutfit(storage, outfit) -> void`; `randomOutfit(config, rand = Math.random) -> Outfit`; `STORAGE_KEY = 'fitting-room-look-v1'`.
- `Config = { title, skinTones: string[5], tights: { thicknesses: number[], colors: {name,hex}[], stretchiness }, skirt: { colors: {name,hex}[], plaids: {name, colors: string[], sett: number[]}[], pleats, length }, briefsColor, shape: { hips, thighs, calves, legLength }, wind: { strength }, quality: 'auto'|'low'|'high', start: Outfit }`
- `Outfit = { legwear: { style: 'Tights'|'None', denier, color }, bottom: { style: 'Pleated skirt'|'Underwear', pattern: 'solid'|<plaid name>, color }, skin: { tone } }`

- [ ] **Step 1: Write failing tests** — `readConfig()` returns DEFAULTS; shape multipliers clamp to 0.85–1.15; pleats clamp to 10–24 (integer); length clamps to 0.30–0.50; stretchiness clamps to 0.5–2; a bad hex (`'red'`, `'#12'`) falls back to the default list entry; unknown keys are ignored. `normalizeOutfit` maps an unknown style to the first style, an unlisted color to the first color, denier 33 to the nearest listed (40). `loadOutfit` returns `config.start` for missing key, corrupted JSON, and a storage whose `getItem` throws; `saveOutfit` swallows a throwing `setItem`; `randomOutfit` is valid for 200 seeded draws.
- [ ] **Step 2: Run `node --test test/` — expect FAIL (modules missing).**
- [ ] **Step 3: Implement both modules.** Defaults: skin tones `#f1d2c0 #e0b293 #c48b67 #92603e #5d3b27`; tights colors black `#16161a`, nude `#c9a58c`, white `#f2f0ec`, navy `#1d2742`, grey `#6e6e74`, burgundy `#5a1a26`; start outfit sheer black 20D tights + pleated skirt in a navy/green plaid; briefs `#26262b`.
- [ ] **Step 4: Run `node --test test/` — expect PASS.**
- [ ] **Step 5: Commit** `feat: config and outfit state`.

### Task 2: Body shape and mesh

**Files:** Create `src/mathx.js`, `src/body.js`, `test/body.test.mjs`

**Interfaces:**
- Produces: `buildBody(shape, { segments = 64, ringStep = 0.01 }) -> Body`, `Body = { positions, normals, uvs: Float32Array, indices: Uint32Array, segments, legs: [{ start, rings }] (vertex offset and ring count per leg, left leg first, side +1 = +X), rings: { y: Float32Array, poly: Float32Array }[] per leg (horizontal rings only, for collision), seamPairs: Uint32Array, cutY: 1.10, crotchY, landmarks }`.
- Landmarks (legLength = 1): cutY 1.10, navel 1.02, briefs top 0.93, widest hip 0.87, crotch 0.79, knee 0.48, calf 0.36, ankle 0.085, sole 0.003, ankle centres at x = ±0.095.

Approach: each leg is a lofted tube of rings. Below the crotch a ring is an asymmetric ellipse (outer, inner, front, back radii) plus kneecap, calf, shin, malleolus and Achilles features. Above the crotch it is the leg's half of one smooth symmetric pelvis curve closed along the midline (x = 0), so the two halves meet the midline at right angles and the visible surface is smooth; the midline faces are hidden inside. A blend between `crotchY − 0.02` and `crotchY + 0.06` joins the two. Ring index split: the first `round(segments × 250/360)` vertices run front → outer → back; the rest run the inner side. Below the ankle the tube sweeps forward into the foot with a flat sole and a rounded toe end. Seam vertices on the midline above the crotch are listed in `seamPairs` (left index, right index) and their normals are averaged.

- [ ] **Step 1: Write failing tests** — all positions finite; vertex count = Σ rings × segments; left vertex k mirrors right vertex k (x negated) within 1e-6; max y = 1.10 ± 1e-6; min y in [0, 0.012]; full width at y 0.87 = 0.36 × hips ± 5%; leg width at knee < at y 0.70 and calf width at y 0.36 > ankle width at y 0.09; every seam pair coincides within 1e-6; normals unit length ± 1e-3; changing `legLength` to 1.1 raises the knee landmark by 10% ± 1%.
- [ ] **Step 2: Run — FAIL.**  **Step 3: Implement.**  **Step 4: Run — PASS.**
- [ ] **Step 5: Commit** `feat: procedural waist-down body`.

### Task 3: Body collision

**Files:** Modify `src/body.js`; Create `test/collide.test.mjs`

**Interfaces:**
- Produces: `pushOutside(body, x: Float32Array, i: number, margin: number) -> boolean` — moves particle `i` horizontally to the nearest point on the interpolated ring polygons of either leg plus `margin`, for `y` between the ankle and the cut; returns whether it moved. Uses a bounding-circle early-out per ring.

- [ ] **Step 1: Write failing tests** — a point at the knee axis ends on the surface + margin (distance to polygon = margin ± 0.5 mm); a point 0.5 m away is unchanged and returns false; a point 5 mm inside the thigh moves out by 5 mm + margin ± 0.5 mm; a point between the thighs above the crotch is pushed out to the front or back, never left inside; 10 000 random queries finish under 40 ms.
- [ ] **Step 2–4: FAIL → implement → PASS.**  **Step 5: Commit** `feat: body collision`.

### Task 4: XPBD cloth solver

**Files:** Create `src/cloth.js`, `test/cloth.test.mjs`

**Interfaces:**
- Produces: `createCloth(rest: Float32Array, invMass?: Float32Array) -> Cloth` (`x, prev, v, rest`: Float32Array 3n; `w`: invMass n; `active`: Uint8Array n, default all 1); `addDistances(cloth, pairs: Uint32Array, compliance, maxStrain = Infinity)` (rest lengths from `rest`); `setAttach(cloth, indices, compliance)` (zero-length spring to rest); `grab(cloth, indices, weights, anchor)`, `setGrabTarget(cloth, target)`, `releaseGrab(cloth)`; `stepCloth(cloth, dt, { substeps = 8, gravity = [0, -9.81, 0], damping = 2, collide, force })`.

Approach: small-steps XPBD, one iteration per substep, λ reset each substep; inactive or zero-mass particles are kinematic. After the constraint pass, strain limiting projects any edge longer than `L × (1 + maxStrain)` back to that length. Grabbed particles follow `target + (rest_i − anchor)` with compliance scaled by weight. `dt` is clamped to 1/30.

- [ ] **Step 1: Write failing tests** — attached 10 × 10 grid without gravity moves < 1e-6 over 120 frames; zero-mass particles never move; a 20-link hanging chain ends within 1% of rest length after 300 frames; grab centre, move target 5 cm over 10 frames, hold 30: displacement ≥ 4 cm; release: max deviation < 2 mm after 30 frames; target 1 m away for 60 frames: no edge longer than `L × (1 + maxStrain) × 1.001`; target jumping ±10 m every frame for 120 frames: all finite, all within 2 m of rest; a sphere `collide` callback keeps every particle outside it.
- [ ] **Step 2–4: FAIL → implement → PASS.**  **Step 5: Commit** `feat: XPBD cloth solver`.

### Task 5: Tights

**Files:** Create `src/tights.js`, `test/tights.test.mjs`

**Interfaces:**
- Consumes: `Body`, `pushOutside`, cloth API.
- Produces: `tightsCoverage(denier) = 1 − exp(−0.024 × denier)`; `stretchedCoverage(c, areaRatio) = c / max(1, areaRatio)`; `grazingCoverage(c, cosView) = 1 − (1 − c)^(1 / max(cosView, 0.08))`; `buildTights(body, { thickness = 0.0016, topY = 0.99 }) -> Tights` (`positions, normals, uvs, indices, stretch: Float32Array, cloth, seamPairs`, render arrays updated in place); `pinchTights(t, point)`, `moveTightsPinch(t, target)`, `releaseTights(t)`, `stepTights(t, dt, body) -> boolean` (true while anything is moving).

Approach: tights vertices are the body's leg vertices up to `topY`, pushed out along the normal by `thickness`. Seam pairs are tied with zero-length, zero-compliance constraints so the two halves never part. A pinch activates only particles within 0.16 m of the grab point (both legs); the rest stay at rest. Grab target is clamped to a soft limit `maxPull = 0.07 × stretchiness` using `maxPull × tanh(d / maxPull)`. After release the region simulates until every active particle is within 0.3 mm of rest, then sleeps. `stretch` is the per-vertex area ratio (1 at rest).

- [ ] **Step 1: Write failing tests** — coverage(10) = 0.213 ± 0.005, coverage(80) = 0.853 ± 0.005, monotonic; stretchedCoverage(0.38, 2) = 0.19; grazingCoverage(0.38, 0.25) = 0.852 ± 0.005; tights sit 1.6 ± 0.3 mm off the body; a pinch at the front midline activates particles on both legs; pulling there 6 cm keeps every seam pair within 1 mm; a far target (2 m) gives displacement ≤ maxPull × 1.05 and no NaN; `stretch` > 1.2 near a 6 cm pull and 1 ± 0.01 elsewhere; after release, deviation < 2 mm within 30 frames and `stepTights` returns false within 90 frames.
- [ ] **Step 2–4: FAIL → implement → PASS.**  **Step 5: Commit** `feat: tights with local pinch simulation`.

### Task 6: Pleated skirt

**Files:** Create `src/skirt.js`, `test/skirt.test.mjs`

**Interfaces:**
- Consumes: `Body`, `pushOutside`, cloth API.
- Produces: `buildSkirt(body, { pleats = 16, length = 0.40, waistY = 1.04, perPleat = 6 }) -> Skirt` (`positions, normals, uvs` in fabric space (u = developed width in metres, v = metres below the waistband), `indices, ao: Float32Array, cloth`); `grabSkirt(s, point)`, `moveSkirtGrab(s, target)`, `releaseSkirt(s)`; `stepSkirt(s, dt, { body, windOn, windStrength, time })`; `hemPerimeter(s) -> number`.

Approach: rings of knife pleats (sawtooth with a long visible face and a short return face) from the waistband to the hem; the top 0.05 m is stitched down and pinned. Constraints: ring and vertical edges (compliance 1e-8, maxStrain 0.03), shear diagonals, skip-one ring and skip-one vertical constraints that hold the pleat folds and spring them back. Collision via `pushOutside` with margin 0.006 and the floor. Grab picks the nearest particle plus neighbours within 0.03 m (falloff); the target is clamped so its distance to the pinned waistband particle above it never exceeds the fabric's rest path length × 1.03. Wind is a per-triangle aerodynamic force with slow gusts. `ao` darkens concave pleat folds, recomputed from current positions.

- [ ] **Step 1: Write failing tests** — vertex count = pleats × perPleat × rows; hem perimeter > waist perimeter; after 120 hanging frames the last 10 frames move < 0.5 mm and no particle is more than 1 mm inside the body; pulling the hem 10 cm outward raises hem perimeter > 3%; 120 frames after release the perimeter is back within 1%; a 2 m target: no NaN, no structural edge over 3% strain; wind on: max displacement over 60 frames > 5 mm and still no particle inside the body.
- [ ] **Step 2–4: FAIL → implement → PASS.**  **Step 5: Commit** `feat: pleated skirt simulation`.

### Task 7: Camera rig, gestures and clock

**Files:** Create `src/camera.js`, `src/gestures.js`, `src/loop.js`, `test/camera.test.mjs`, `test/gestures.test.mjs`, `test/loop.test.mjs`

**Interfaces:**
- Produces: `createRig({ cutY = 1.10, cutRadius = 0.2 }) -> Rig` with `azimuth, elevation, distance, target: Vector3`, `orbit(dx, dy)`, `zoom(factor)`, `pan(dx, dy)`, `setView('front'|'side')`, `update(dt)`, `apply(camera: PerspectiveCamera, aspect)`; `cutHidden(camera, cutY, cutRadius) -> boolean`; `createGestures({ hitTest, onGrabStart, onGrabMove, onGrabEnd, onOrbit, onZoom, onPan }) -> { down, move, up, cancel, lostCapture, wheel }` (events are `{ id, x, y, button, shiftKey, altKey }`); `fixedSteps(acc, dt, step = 1/60, maxSteps = 3) -> { steps, acc }`.

Rules: elevation −8°…+22°; fov 24°; distance 0.55 m…fit-to-frame; after every change `apply` lowers the target until 16 points of the cut ring project above the top edge (NDC y ≥ 1.02). One pointer on a garment = grab; on the background = orbit; right button or Shift = orbit anywhere; Alt or middle = pan; two pointers = zoom and pan.

- [ ] **Step 1: Write failing tests** — for aspects 0.46, 1.0, 1.6 and 2.2, at every elevation limit and at max distance, `cutHidden` is true after `apply`; `setView('side')` reaches azimuth 90° within 1 s of `update`; down on a garment then up emits grabStart → grabEnd; down on a garment then `cancel` or `lostCapture` emits grabEnd; down on background emits orbit on move; two pointers emit zoom with the distance ratio; `fixedSteps(0, 5)` gives 3 steps and acc < 1/60; `fixedSteps(0, 1/60)` gives 1 step.
- [ ] **Step 2–4: FAIL → implement → PASS.**  **Step 5: Commit** `feat: camera rig, gestures, fixed clock`.

### Task 8: First render — stage, materials, page and build

**Files:** Create `page/template.html`, `build.mjs`, `src/materials.js`, `src/stage.js`, `src/main.js` (render-only), `test/smoke.mjs`

**Interfaces:**
- Consumes: Tasks 1–7.
- Produces: `createStage(canvas, quality) -> { renderer, scene, camera, resize(), render() }`; `makeSkinMaterial(tone)`, `makeBriefsMaterial(color)`, `makeTightsMaterial({ color, denier })` (uniforms `denier`, `color`; `stretch` attribute; view-angle + stretch + knit alpha injected via `onBeforeCompile`), `makeSkirtMaterial(pattern)` (fabric-space plaid canvas texture, twill normal texture, `ao` attribute); `node build.mjs` → `dist/index.html`.

Look: Neutral tone mapping; cyclorama backdrop in deep slate teal with a soft floor gradient; key light front-left with soft shadows (skirt shades thighs), rim light behind, room-environment IBL; long-lens camera. Skin: physical material with sheen, generated pore normal map and colour variation. Briefs drawn on a body-offset layer with a per-fragment leg-opening mask. Knit detail fades with `fwidth` so it never shimmers.

- [ ] **Step 1: Write the smoke test** — serve `dist/`, route the CDN to `node_modules/three`, open at 390 × 844 and 1280 × 800: no console or page errors; canvas centre region not one flat colour; screenshots `out/phone.png`, `out/desktop.png`.
- [ ] **Step 2: Run `node test/smoke.mjs` — FAIL (no build).**
- [ ] **Step 3: Implement**, then `node build.mjs`.
- [ ] **Step 4: Run smoke — PASS; open both screenshots and check the look against the spec's "How it should look".**
- [ ] **Step 5: Commit** `feat: first render`.

### Task 9: Interaction, wardrobe and persistence

**Files:** Create `src/ui.js`; Modify `src/main.js`, `page/template.html`, `test/smoke.mjs`

**Interfaces:**
- Consumes: gestures, rig, tights/skirt grab API, outfit API.
- Produces: `createWardrobe(root, config, outfit, onChange)`; debug hook `window.__fittingRoom = { outfit(), grabbing(), tightsActive(), skirtVisible(), frameMs() }`.

Rules: raycast tights and skirt for `hitTest`; the drag target lives on the camera-facing plane through the grab point; a soft ring marks the grab point; any outfit change calls release first; Wind toggle; Random; Front/Side buttons; 44 px targets; phone layout stacks title, stage, panel.

- [ ] **Step 1: Extend smoke test** — drag across the thigh in the default view: `tightsActive()` true during, false 1.5 s after release; drag the hem: skirt moves and settles; switch Bottom to Underwear mid-drag: `grabbing()` false, no errors; reload: outfit restored; resize 390 × 844 → 844 × 390: no errors, screenshot `out/landscape.png`.
- [ ] **Step 2: Run — FAIL.**  **Step 3: Implement.**  **Step 4: Run — PASS.**
- [ ] **Step 5: Commit** `feat: interaction and wardrobe`.

### Task 10: Realism pass, performance check, publish

**Files:** Modify `src/materials.js`, `src/stage.js`, `src/body.js` as the screenshots demand; Create `test/perf.test.mjs`

- [ ] **Step 1: Write the perf test** — one frame of `stepSkirt` + an active `stepTights` pinch averages under 4 ms in Node over 120 frames.
- [ ] **Step 2: Run — fix until PASS.**
- [ ] **Step 3: Screenshot close-ups (knee, tights edge, skirt folds) and fix anything plasticky, aliased or clipping.**
- [ ] **Step 4: Full run: `node --test test/ && node build.mjs && node test/smoke.mjs` — all PASS.**
- [ ] **Step 5: Publish `dist/index.html` as a new artifact titled "Fitting Room" (icon `game`), commit** `chore: stage 1 release`.
