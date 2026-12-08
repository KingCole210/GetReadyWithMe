# Fitting Room: handoff notes

A realistic 3D dress-up game in the browser. The cloth behaves like real fabric, in the
style of the Filament demo (play.liyue.io/filament), except nothing ever tears. Stage 1
covers the body from the waist down. All the code is original, written from scratch, with no
code or assets taken from Filament.

The owner wants it to look real, "not Roblox", and wants to be able to edit it themselves.

## What works today

- A procedural body from the waist down, in five skin tones: hips, a rounded bottom with a crease
  under each cheek, legs, knees and calves. Skin uses pores, a roughness map and wrap-around light
  for a soft, skin-like look.
- Anatomical feet and ankles: heel, domed instep, raised inner arch, a ball line that slopes back
  to the little toe, five toes, inner and outer ankle bones, and the Achilles tendon. They come
  from a signed-distance shape model that the mesh rings are fitted to (`footField` in
  `src/body.js`).
- **Briefs** are their own garment (`src/briefs.js`):
  - cut from the body's surface along a waistband and two leg openings (a classic bikini cut)
  - relaxed under fabric tension straight out from the skin, so they span hollows instead of
    hugging every curve
  - elastic bindings with real thickness along all three edges, and a cotton jersey texture
  - the tights sit over them
- The lights turn with the camera, so whichever side you view her from is lit and shaded.
- **Tights** in 10/20/40/80 denier or none (bare legs), in six colours. The tights are sheer, and
  where they're stretched, seen face-on or seen edge-on, they let more or less skin show
  through. Pinch the tights and pull: the fabric lifts off the leg into a smooth tent, then
  springs back and goes to sleep.
- **Pleated skirt**: a knife-pleated skirt, solid or in one of three plaids, in three lengths:
  Short (her briefs show below the hem; this is the starting look), Medium and Long. Grab the
  hem and tug it. The pleats open, then fold back.
- **Pleated dress**: a full sunray-pleated dress with a bodice layer above the waist, also in
  Short, Medium and Long (Long is a midi).
- Each style and length is built the first time it's worn, then kept, so switching back is
  instant.
- **Wind** is air from below, like the subway-grate scene in old movies. It comes in puffs that
  start the moment the button is pressed, and the dress billows up and out.
- Underwear (briefs) is always on underneath. Choosing "Underwear" as the bottom just removes
  the skirt or dress.
- Orbit, zoom and pan the camera. The camera never shows above the waist cut at y = 1.10 m.
- The outfit is saved on the device under the localStorage key `fitting-room-look-v1`.
- The page is a single self-contained HTML file that runs on phones and desktops.

## Quick start

```bash
npm install
npm test          # 110 unit tests (node:test), about 20 s
npm run build     # bundles src/ into dist/index.html (one self-contained page)
npm run smoke     # 20 browser checks; needs Chrome at /usr/bin/google-chrome
```

Open `dist/index.html` in a browser to play. three.js 0.180.0 loads from cdn.jsdelivr.net
through the import map in `page/template.html`. Everything else is inlined into the page.

## Editing the game

The `window.GAME = {...}` block at the top of `page/template.html`, marked **EDIT ME**, holds
the fun knobs:

- title, skin tones, tights colours and thicknesses
- skirt colours, plaids, pleat count and its Short, Medium and Long lengths (metres from the
  waistband down)
- dress pleats and its Short, Medium and Long lengths
- body shape: hips, thighs, calves, leg length
- wind strength
- quality
- the starting outfit

`src/config.js` checks and clamps every value, so a typo falls back to a default instead of
breaking the page. Rebuild after editing (`npm run build`).

## Map of the code

| File | What it does |
| --- | --- |
| `src/config.js` | Defaults and validation of the EDIT ME block |
| `src/outfit.js` | Outfit state: normalise, save, load, random |
| `src/mathx.js` | clamp, lerp, smoothstep, monotone spline |
| `src/body.js` | Procedural body mesh from lofted rings, feet fitted to a shape model; collision (`pushOutside`); landmarks |
| `src/briefs.js` | The briefs: cut, tension fit, elastic bindings, and how far the tights must sit over them |
| `src/cloth.js` | XPBD cloth solver: distance constraints, strain limiting, attachments, grab with reach limits |
| `src/tights.js` | Tights layer, coverage maths, local pinch simulation that sleeps and wakes |
| `src/skirt.js` | Pleated skirt and dress: rest shape, simulation, hem grab, air from below, fold shading, hem profile |
| `src/camera.js` | Orbit rig with limits that keep the waist cut out of view |
| `src/gestures.js` | Pointer gestures: pinch, orbit, zoom, pan, cancel, lost capture |
| `src/loop.js` | Fixed-step clock: 60 Hz, at most 3 steps per frame |
| `src/materials.js` | Skin, briefs, tights and skirt materials (three.js shader patches), generated textures, under-skirt shade |
| `src/stage.js` | Renderer, lights, environment, floor shadow |
| `src/ui.js` | Wardrobe panel |
| `src/main.js` | Wiring and game loop; `window.__fittingRoom` read-only hooks used by the smoke test |
| `page/template.html` | Page markup, styles, EDIT ME block, import map |
| `build.mjs` | esbuild bundle into the template, producing `dist/index.html` |

## How the physics works, in brief

- **Solver**: small-steps XPBD with these features:
  - Constraints are solved in one fixed order. Alternating sweeps made the cloth jitter.
  - Hard strain limits are applied after the soft solve, so the weave never stretches past
    its limit. That limit is also why nothing can tear.
  - A grab holds a patch of particles. Every other particle gets a reach limit, which is its
    path length along the fabric from the grab, so even a wild pull can't overstretch anything.
- **Tights** are skin-tight and asleep at rest:
  - A pinch wakes only the fabric within 13 cm and simulates it as a small cloth with a
    pinned rim.
  - Each particle stays on the outer side of its own resting skin plane.
  - The pinch lifts the fabric off the leg, leaning a little toward the finger. The fingers
    gather the held patch as it lifts, so the tent rises to a point without folding under.
  - The pull limit is 7 cm and grows stiffer toward the limit (tanh).
- **Skirt and dress**:
  - A pleated tube stitched at the waistband (top 5 cm pinned).
  - It collides with a precomputed radial profile of the body, which is O(1) per particle.
  - Pleat memory comes from soft ring bending.
  - The held hem point chases the finger at up to 3.6 m/s, and a tug is clamped to 18 cm.
- **Air from below**: a per-particle updraft, strongest at the hem and fading toward the waist,
  with a travelling flutter round the skirt. Push weakens as the fabric nears the air's speed,
  so the dress billows rather than flipping over.
- **Budget**: a skirt plus an active tights pinch costs about 2.6 ms per frame in Node. The test
  limit is 4 ms. The full dress in wind costs about 2.7 ms on the phone body mesh.

## Tests and conventions

- The work was test-first throughout. Every behaviour has a `node:test` unit test in `test/`.
  Read the test names for the spec.
- `test/perf.test.mjs` uses the fastest of five 30-frame batches, because the machine it ran on
  was noisy. Even so, it can occasionally fail on a busy machine. Rerun it before treating a
  failure as real.
- `test/smoke.mjs` uses Playwright with real Chrome (SwiftShader WebGL). It covers:
  - rendering on phone and desktop
  - pinch, release and sleep
  - hem tug
  - changing outfit mid-pinch
  - skirt lengths (Short shows her briefs, Long covers them)
  - reload persistence, including a saved dress
  - dress lift in the air
  - landscape keeping the cut hidden

  It waits on simulated time, not wall time.
- The plan is in `docs/superpowers/plans/`. `docs/superpowers/decisions-stage-1.md` lists every
  judgement call made during the build, each with what it costs if it was wrong. Read it before
  changing tuning values.

## Next up: ripping the tights (asked for, not built yet)

The owner asked for the tights to "tear and break", like Filament. Only the tights should rip.
Here is the plan worked out so far:

- **Switch:** add a "Can rip" chip in the Legwear tab, saved with the outfit as
  `legwear.rips`, on by default. When it's on, a pinch may pull past `MAX_PULL`, to about
  1.6×.
- **Breaking:** in `stepTights`, after `stepCloth`, check every knit constraint of the pinch
  sub-cloth. Today the strain limit holds edges at `maxStrain` (1.5, meaning up to 2.5× rest),
  and a hard pull reaches that limit. Set the tear threshold below it, for example at 1.2.
  To break an edge, set `cloth.dist.comp[c]` and `cloth.dist.max[c]` to `Infinity`; the solver
  then skips it. Keep a `t.broken` flag for each knit edge, and have `buildSim` skip broken
  edges.
- **Holes:** remove the faces on both sides of a broken edge, kept in a `t.torn` flag per face.
  Render triangle `f` corresponds to face `f`, which is worth checking in a test. Compact the
  live triangles to the front of the index buffer and use `setDrawRange`.
- **Ladders:** after a tear, start a run up or down the leg along that column. It should remove
  one quad-wide strip at about 10 cm/s for 3–10 cm, and stop at the waistband and the foot.
- **New pair:** a torn pair stays torn until the legwear changes (style, thickness or colour).
  Then reset `broken`, `torn` and any runs.

## Known rough edges / good next steps

- The pore pattern on bare legs mirrors along the back of each leg. This is how the texture
  seam was removed.
- There's a tiny kink in the elastic binding at the back corner of each leg opening.
- `hemProfile` in `src/skirt.js` allocates two small typed arrays every frame. They could be
  cached.
- One test in `test/perf.test.mjs` is still named "the phone dress", although phones now use the
  same dress as desktop.
- Stage 2 would be the upper body. Today the camera rig and the dress bodice stop at y = 1.10 m.
- Easy wins: more underwear styles or colours (`briefsColor` in the EDIT ME block), more skirt
  lengths, more garments built on `buildSkirt`.
