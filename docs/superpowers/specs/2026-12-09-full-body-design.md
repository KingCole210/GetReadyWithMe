# Full body: design

## Intent

Fitting Room is the user's realistic 3D dress-up game. She is currently built from the waist
down, and the camera is held so the cut at her waist never shows. The user wants her **whole
body, hyper-realistic**, as the next focus. A bedroom environment comes after the body. The
Sims-style life sim moves to a different game; this game stays about clothes.

The user's earlier feedback holds: she should look like a pretty, well-proportioned woman (a
good figure and a nice rear end), with no squeamishness about skin. She is always dressed at
least in underwear: briefs below, and a top above, because she needs one once her upper body
exists.

## Goals

- Her whole body, from her feet to the top of her head, as **one continuous skin** with no
  visible seams: waist, ribcage, chest, back with shoulder blades, collarbones, shoulders, arms,
  elbows, wrists, hands with fingers and nails, neck, head, a face, ears, eyes and hair.
- Hyper-real: true anatomy and proportions, with the same skin shading as her legs, raised in
  detail (pores, finer translucency) so it holds up close. The face is the hardest part and will
  take several rounds of pictures and adjustments.
- Everything that works today keeps working: tights, briefs, skirts and the dress, shoes,
  tearing, pinching, walking (all three gaits, toward the camera), wind and the outfit UI.
- A basic **fitted tank top** that she always wears for now (a garment made from the skin, like
  the briefs), so she's dressed above as well as below.
- Her arms move when she walks: a natural swing, and they never pass through her body or her
  skirt.
- The camera frames her full body and can still come in close. The cut-hiding goes once the
  head exists.
- It still runs on a phone.

## Non-goals (for now)

- The bedroom (it's next, after the body).
- Tops, jackets and other upper-body clothing beyond the tank (a later wardrobe category).
- Facial expressions, talking, blinking and hand gestures beyond a relaxed pose.
- Customising her face or body shape from the UI. The EDIT ME shape values keep working for the
  legs; upper-body shape values can come later.
- Swapping her body for a downloaded or scanned model (ruled out: it would break the clothing
  physics, and the free scans don't match her).

## Anti-goals (a failure even if it technically works)

- Seams or steps where new parts meet the old body, or where arms meet shoulders.
- Uncanny or "ugly" features: a dead stare, a mannequin face, sausage fingers, a stiff boxy
  torso.
- Losing the phone frame rate, or breaking any existing physics or test.

## Constraints

- Built in code, like the rest (three.js 0.180, esbuild single-file build, node tests,
  Playwright smoke test). No new runtime dependencies.
- Her current lower body is fixed: rings from the soles (y = 0) up to y = 1.10 (the cut), the
  crotch at 0.79 and the navel at 1.02, so her standing height is about 1.68 m. The tights, the
  briefs, the shoe cutting and the walking weights all read that ring mesh, and it must not
  change below the waist.
- The physics stays waist-down. The top is a garment made from the skin, carried by the
  skeleton like the briefs, not simulated cloth.
- The `AGENTS.md` lanes: this work changes `body.js` and `walk.js` (the other agent's lane) in a
  big way, so the lanes need updating. See "Lanes" below.

## Approach (chosen: A)

Considered:

- **A. Grow the upper body from the same code (chosen).** The torso, arms, hands, neck and head
  are defined as one smooth shape made of anatomical pieces blended together: ribcage,
  breasts, shoulder blades, collarbones, deltoids, arm muscles, elbows, wrist bones, palm,
  finger segments, skull, cheekbones, jaw, nose, lips, eye sockets and ears. That shape is
  turned into skin and joined onto the existing waist. One continuous skin; every system keeps
  working. The cost is that the face takes iteration.
- B. Separate meshes joined at the shoulders and neck: quicker, but the joins show on bare skin.
- C. Graft on a downloaded head scan: instantly real, but the free scans are mostly men, don't
  match her skin, and come with licence limits.

### How A is built

- **Shape.** One signed distance field for everything above the waist (like her feet already
  are), in her own frame. Near the cut line (y 1.10) it blends into exactly the cross-section of
  her existing top ring, so the join is smooth.
- **Skin.** The field is turned into a triangle mesh by contouring it: finer around the face and
  hands, coarser on the torso. The bottom edge of the new mesh is zipped to the existing top
  ring, so the result is one closed skin. Normals come from the field, so the shading stays
  smooth. Fine detail (pores, lips, knuckle creases) goes into the skin shader as detail maps,
  not geometry.
- **Rest pose.** Standing, arms relaxed at her sides angled slightly out, elbows soft, hands
  relaxed with fingers gently curled, looking straight ahead.
- **Skeleton.** Spine, chest, neck and head bones, plus shoulder, upper arm, forearm and hand
  per side (fingers stay in their rest pose for now). Skin weights come from position, as they
  do for the legs now. The walk gets an arm swing opposite to the legs and a little chest
  counter-rotation.
- **Face.** Eyes are separate meshes (white, iris and pupil with depth, a wet shine) set in the
  sockets, with lids from the field. Brows and lashes are shader or strand cards. Hair is a
  shaped hair cap plus layered strand cards, with a shader for sheen and soft edges. The face
  proportions follow standard references (eye line at half the head height, and so on).
- **Tank top.** Cut from the new skin along its neckline, armholes and hem, lifted off and
  pulled taut, like the briefs, with finished edges. It is carried by the skeleton.
- **Camera.** Full-body framing by default, with zoom and orbit. The cut-hiding stays until the
  head exists, then goes.
- **Performance.** If building the skin is too slow on a phone, it's built once and kept (made
  at build time or cached). The face and hands get the triangle budget; the torso gets less.

## Order (pictures after each step)

1. Torso: waist, ribcage, chest, back and shoulder blades, collarbones, up to the base of the
   neck and the shoulder tops (arm stumps capped and hidden until step 2), plus the tank top.
2. Shoulders and arms, with the arm swing when walking.
3. Hands.
4. Neck and head shape.
5. Face details, eyes and hair. The cut-hiding goes; full-body camera.

## Lanes

The other agent was given "small body and clothes changes". The full body is a big change to
`body.js`, `walk.js` and `materials.js`. Until it's done, those files are in Claude's lane; the
other agent keeps small changes to `tights.js`, `skirt.js`, `cloth.js`, `briefs.js`, `shoes.js`,
`cut.js` and the EDIT ME values. `AGENTS.md` is updated when the work starts.

## Decided by the user

- Whole body now; a bedroom after. The life sim goes to another game; this one is about clothes.
- Hyper-realistic.
- Approach A.

## Calls Claude made (open to change)

- A fitted tank top as her always-on top.
- Rest pose with arms relaxed at her sides; arm swing when walking.
- The build order above, with the camera opening up as parts arrive.
- Fine detail in shaders rather than geometry, for the phone.

## Left to the builder

- Contouring method and resolutions, triangle budgets, and whether the skin is built at load
  or at build time (measure on the phone-quality settings).
- Exact anatomical measurements, from standard female proportions for 1.68 m, tuned by eye
  with the user's feedback.
