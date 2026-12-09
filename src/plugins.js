// Add-ons: how new systems join the game without editing main.js. Each add-on lives in its own
// file (the life-sim side goes in src/sim/ and is listed in src/sim/index.js) and is made with
// definePlugin:
//
//   export default definePlugin({
//     name: 'clock',
//     setup(game) { ... },        // once, when the studio is ready
//     step(dt, game) { ... },     // every simulation step (60 a second; dt = 1/60)
//     frame(dt, game) { ... },    // every drawn frame, just before it's drawn
//   });
//
// `game` is what the add-on can see and do (see the game object in main.js and AGENTS.md).
// An add-on that throws is switched off with a message in the console; the game carries on.

export function definePlugin(p) {
  if (!p || typeof p.name !== 'string' || !p.name) throw new Error('an add-on needs a name');
  return { setup: null, step: null, frame: null, ...p };
}

export function createPluginHost(game, { log = (...a) => console.error(...a) } = {}) {
  const live = [];
  const run = (phase, ...args) => {
    for (const p of [...live]) {
      if (!p[phase]) continue;
      try { p[phase](...args, game); } catch (err) {
        live.splice(live.indexOf(p), 1);
        log(`[add-on ${p.name}] switched off after an error in ${phase}:`, err && err.message ? err.message : err);
      }
    }
  };
  return {
    add(p) {
      if (live.some(q => q.name === p.name)) throw new Error(`an add-on called ${p.name} is already in`);
      live.push(p);
    },
    setup() { for (const p of [...live]) { if (!p.setup) continue; try { p.setup(game); } catch (err) { live.splice(live.indexOf(p), 1); log(`[add-on ${p.name}] switched off after an error in setup:`, err && err.message ? err.message : err); } } },
    step(dt) { run('step', dt); },
    frame(dt) { run('frame', dt); },
    list: () => live.map(p => p.name),
  };
}

// A small message board: game.events.on('outfit', look => ...) / game.events.emit('my-thing', data).
export function createEvents() {
  const map = new Map();
  return {
    on(name, fn) {
      if (!map.has(name)) map.set(name, new Set());
      map.get(name).add(fn);
      return () => map.get(name).delete(fn);
    },
    emit(name, data) { for (const fn of map.get(name) || []) fn(data); },
  };
}
