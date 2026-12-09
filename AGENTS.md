# Working on Fitting Room together

Two AI agents build this game at the same time, each in its own **lane**. Read this file
before you change anything. `HANDOFF.md` explains how the game works; this file covers who
changes what, and how.

## The two lanes

| Lane | Who | Owns | Branches |
|------|-----|------|----------|
| **Body & clothes** | Claude | `src/body.js` `src/tights.js` `src/skirt.js` `src/cloth.js` `src/briefs.js` `src/shoes.js` `src/cut.js` `src/walk.js` `src/materials.js` `src/stage.js` `src/camera.js` `src/gestures.js` `src/loop.js` `src/mathx.js` `src/outfit.js` `src/ui.js` `src/main.js` `src/config.js` `src/plugins.js` | `claude/<topic>` |
| **Life sim** | the other agent | everything in `src/sim/` (needs, time of day, rooms, furniture, saving, menus: new systems), plus their own tests `test/sim-*.test.mjs` | `sim/<topic>` |

**Only edit files in your own lane.** If you need something changed in the other lane, write
it under *Requests* at the bottom of this file, in the same branch as your work, and carry on
without it.

### How the life-sim lane plugs in

The life-sim lane never needs to edit `main.js`. Each system is an **add-on**: one file in
`src/sim/`, made with `definePlugin` (see `src/plugins.js` and `src/sim/_template.js`), and
listed in `src/sim/index.js`. An add-on gets:

- `setup(game)` once, `step(dt, game)` 60 times a second, `frame(dt, game)` once per drawn frame
- the `game` object:
  - `game.THREE`, `game.scene`, `game.camera`: add your own 3D objects to the scene
  - `game.config`, `game.body`, `game.skeleton`: read only
  - `game.time()`: seconds since the studio opened
  - `game.outfit()`, `game.dress({ shoes: { style: 'Sneakers' } })`: read and change her look
  - `game.her.where()`, `.height()`, `.walking()`, `.walk(true/false)`
  - `game.ui.button(label, onClick)`: a chip in the top bar; `game.ui.overlay(element)`: a panel
    over the studio (the class `addon-card` gives the house style)
  - `game.events.on(name, fn)` / `.emit(name, data)`. The game sends `outfit` (the new look) and
    `walk` (true/false). Add-ons can send their own events to talk to each other.

An add-on that throws is switched off with a console message; the game keeps running.

**If an add-on needs something `game` doesn't offer**, add a request below. The body & clothes
lane adds it to `game` in `main.js` (small additions only, never breaking what's there).

### Shared files

| File | Rule |
|------|------|
| `page/template.html` | Body & clothes lane owns it. In the EDIT ME block, the life-sim lane may add **one** `sim: { ... }` section for its own settings and nothing else. |
| `src/config.js` | Body & clothes lane. Settings for add-ons go in the EDIT ME `sim` section and are read from `game.config.sim` (ask for it to be passed through: a request). |
| `package.json` | Ask (a request) before adding a dependency. Never change the scripts. |
| `HANDOFF.md` | Each lane writes only its own section (*Life sim* is the life-sim lane's). |
| `AGENTS.md` | Either lane may add to *Requests* and *Notes*. Change the rules only if the human asks. |

## Workflow

1. **Start from fresh `main`:** `git checkout main && git pull`, then `git checkout -b <lane>/<topic>`.
2. **Keep each branch small:** one feature or fix. Merge it within a session; don't let branches live for days.
3. **Before merging:** `git pull --rebase origin main`, then all three must pass:
   - `npm test` (unit tests)
   - `npm run build` (makes `dist/index.html`)
   - `npm run smoke` (opens the game in a real browser and plays it)
4. **Merge:** `git checkout main && git merge --ff-only <branch> && git push`. If fast-forward
   fails, `main` moved: rebase again and re-run the checks.
5. **Write it down:** add what you built to your section of `HANDOFF.md` in the same branch.

Commit messages say what changed, in plain words (`sim: needs go down over time`,
`feat: shoes`). Never force-push `main`. Never commit `node_modules/`, `out/` or `dist/`.

If a merge conflict happens anyway, the lane that owns the file decides. Resolve it in favour
of what's on `main`, then re-apply your change.

## Requests

Write requests as: `- [lane asking] what you need, and why (date)`. The other lane ticks
them off when they're done.

- (none yet)

## Notes

- The game's look and behaviour are the human's call: when unsure, ask them, not the other agent.
