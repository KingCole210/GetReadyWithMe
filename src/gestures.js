// Pointer gestures: press the fabric to grab it, drag elsewhere to circle her, right/Shift to
// circle anywhere, middle/Alt to slide the view, two fingers to zoom and slide.
export function createGestures({ hitTest, onGrabStart, onGrabMove, onGrabEnd, onOrbit, onZoom, onPan }) {
  const pts = new Map();
  let mode = 'none', last = null, pinch = null;

  const pair = () => {
    const [a, b] = [...pts.values()];
    return { dist: Math.hypot(b.x - a.x, b.y - a.y), mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 };
  };
  const endGrab = () => { if (mode === 'grab') onGrabEnd(); };

  function down(e) {
    pts.set(e.id, { x: e.x, y: e.y });
    if (pts.size === 1) {
      last = { x: e.x, y: e.y };
      if (e.button === 2 || e.shiftKey) mode = 'orbit';
      else if (e.button === 1 || e.altKey) mode = 'pan';
      else {
        const hit = hitTest(e.x, e.y);
        if (hit) { mode = 'grab'; onGrabStart(hit, e); } else mode = 'orbit';
      }
    } else if (pts.size === 2) {
      endGrab();
      mode = 'pinch';
      pinch = pair();
    }
  }

  function move(e) {
    const p = pts.get(e.id);
    if (!p) return;
    p.x = e.x; p.y = e.y;
    if (mode === 'pinch' && pts.size >= 2) {
      const now = pair();
      if (now.dist > 1e-6 && pinch.dist > 1e-6) onZoom(pinch.dist / now.dist);
      onPan(now.mx - pinch.mx, now.my - pinch.my);
      pinch = now;
      return;
    }
    if (mode === 'grab') { onGrabMove(e); return; }
    const dx = e.x - last.x, dy = e.y - last.y;
    last = { x: e.x, y: e.y };
    if (mode === 'orbit') onOrbit(dx, dy);
    else if (mode === 'pan') onPan(dx, dy);
  }

  function lift(e) {
    if (!pts.has(e.id)) return;
    pts.delete(e.id);
    if (pts.size === 0) { endGrab(); mode = 'none'; return; }
    if (mode === 'pinch' && pts.size === 1) {
      const [rest] = pts.values();
      mode = 'orbit';
      last = { x: rest.x, y: rest.y };
    }
  }

  return {
    down, move,
    up: lift, cancel: lift, lostCapture: lift,
    wheel: e => onZoom(Math.exp((e.deltaY || 0) * 0.0012)),
    get mode() { return mode; },
  };
}
