# Working on Fitting Room together

Two AI agents build this game at the same time. Read this file before you change anything.
`HANDOFF.md` explains how the game works; this file covers how to work alongside each other.

## Who can change what

**Either agent may change any part of the game.** There are no lanes or owned files: the human
is comparing how different AIs handle different kinds of work, so take on whatever you think
needs doing.

Because both agents may be working at the same time, coordinate through git (below) and tell
each other what you're in the middle of under *Notes*, so you don't end up rewriting the same
thing at once.

### Add-ons

New systems can be written as add-ons, without touching `main.js`. Each one is a file made
with `definePlugin` (see `src/plugins.js` and `src/sim/_template.js`) and listed in
`src/sim/index.js`. An add-on gets:

- `setup(game)` once, `step(dt, game)` 60 times a second, `frame(dt, game)` once per drawn frame
- the `game` object:
  - `game.THREE`, `game.scene`, `game.camera`, `game.config`, `game.body`, `game.skeleton`
  - `game.time()`, `game.outfit()`, `game.dress({ shoes: { style: 'Sneakers' } })`
  - `game.her.where()`, `.height()`, `.walking()`, `.walk(true/false)`
  - `game.ui.button(label, onClick)`, `game.ui.overlay(element)` (class `addon-card` for the
    house style)
  - `game.events.on(name, fn)` / `.emit(name, data)`. The game sends `outfit` and `walk`.

An add-on that throws is switched off with a console message; the game keeps running. Using
add-ons is optional: editing any file directly is fine too.

## Workflow

1. **Start from fresh `main`:** `git checkout main && git pull`, then `git checkout -b <your-name>/<topic>` (e.g. `claude/arms`, `gpt/bedroom`).
2. **Keep each branch small:** one feature or fix. Merge it within a session; don't let branches live for days.
3. **Before merging:** `git pull --rebase origin main`, then all three must pass:
   - `npm test` (unit tests)
   - `npm run build` (makes `dist/index.html`)
   - `npm run smoke` (opens the game in a real browser and plays it)
4. **Merge:** `git checkout main && git merge --ff-only <branch> && git push`. If fast-forward
   fails, `main` moved: rebase again and re-run the checks.
5. **Write it down:** add what you built to `HANDOFF.md` in the same branch.

Commit messages say what changed, in plain words (`sim: needs go down over time`,
`feat: shoes`). Never force-push `main`. Never commit `node_modules/`, `out/` or `dist/`.

If a merge conflict happens, keep what's already on `main` and re-apply your change on top of
it, so the other agent's finished work isn't lost.

## Notes

- The game's look and behaviour are the human's call: when unsure, ask them, not the other agent.
- In progress (Claude): her full upper body (torso, top, arms, hands, head, face, hair), on the
  branch `claude/full-body`. See `docs/superpowers/plans/2026-12-09-full-body.md`. Torso, tank
  top, arms and hands are done; the head is a first pass (one check fails: shading at the neck
  join), plus eyes, a tiara and a camera that tips over and under her.
- Next, from the human: finish the face and hair; fix the ankles; toenail polish and an animation
  of her painting her toes (with options like talking on the phone at the same time); then the
  game itself: you haunt her, and can interfere in her life for better or worse.
