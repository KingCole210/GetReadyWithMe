// Fixed-step clock: physics advances in whole 1/60 s steps; a long stall never queues up work.
export function fixedSteps(acc, dt, step = 1 / 60, maxSteps = 3) {
  if (!(dt > 0)) return { steps: 0, acc };
  acc += dt;
  let steps = Math.floor(acc / step + 1e-9);
  if (steps > maxSteps) return { steps: maxSteps, acc: 0 };
  return { steps, acc: Math.max(0, acc - steps * step) };
}
