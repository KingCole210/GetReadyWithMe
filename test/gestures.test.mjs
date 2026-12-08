import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGestures } from '../src/gestures.js';

function recorder(hitAt = () => null) {
  const log = [];
  const g = createGestures({
    hitTest: (x, y) => hitAt(x, y),
    onGrabStart: hit => log.push(['grabStart', hit]),
    onGrabMove: e => log.push(['grabMove', e.x, e.y]),
    onGrabEnd: () => log.push(['grabEnd']),
    onOrbit: (dx, dy) => log.push(['orbit', dx, dy]),
    onZoom: f => log.push(['zoom', f]),
    onPan: (dx, dy) => log.push(['pan', dx, dy]),
  });
  return { g, log, kinds: () => log.map(l => l[0]) };
}
const P = (id, x, y, extra = {}) => ({ id, x, y, button: 0, shiftKey: false, altKey: false, ...extra });
const onCloth = () => ({ garment: 'tights' });

test('pressing the fabric then lifting grabs and releases it', () => {
  const r = recorder(onCloth);
  r.g.down(P(1, 10, 10)); r.g.move(P(1, 20, 15)); r.g.up(P(1, 20, 15));
  assert.deepEqual(r.kinds(), ['grabStart', 'grabMove', 'grabEnd']);
});

test('a cancelled pointer or lost capture ends the grab', () => {
  for (const end of ['cancel', 'lostCapture']) {
    const r = recorder(onCloth);
    r.g.down(P(1, 10, 10)); r.g[end](P(1, 10, 10));
    assert.deepEqual(r.kinds(), ['grabStart', 'grabEnd'], end);
  }
});

test('dragging the background orbits', () => {
  const r = recorder();
  r.g.down(P(1, 10, 10)); r.g.move(P(1, 30, 5));
  assert.deepEqual(r.log, [['orbit', 20, -5]]);
});

test('the right button or Shift orbits even over fabric', () => {
  for (const extra of [{ button: 2 }, { shiftKey: true }]) {
    const r = recorder(onCloth);
    r.g.down(P(1, 0, 0, extra)); r.g.move(P(1, 5, 0, extra));
    assert.deepEqual(r.kinds(), ['orbit']);
  }
});

test('the middle button or Alt pans', () => {
  for (const extra of [{ button: 1 }, { altKey: true }]) {
    const r = recorder(onCloth);
    r.g.down(P(1, 0, 0, extra)); r.g.move(P(1, 5, 7, extra));
    assert.deepEqual(r.log, [['pan', 5, 7]]);
  }
});

test('two fingers zoom by their distance ratio and pan by their midpoint', () => {
  const r = recorder();
  r.g.down(P(1, 0, 0)); r.g.down(P(2, 100, 0));
  r.g.move(P(2, 200, 0));
  const zoom = r.log.find(l => l[0] === 'zoom');
  assert.ok(zoom && Math.abs(zoom[1] - 0.5) < 1e-9, `zoom ${zoom && zoom[1]}`);
  assert.ok(r.log.some(l => l[0] === 'pan' && l[1] === 50 && l[2] === 0));
});

test('a second finger during a grab ends the grab', () => {
  const r = recorder(onCloth);
  r.g.down(P(1, 0, 0)); r.g.down(P(2, 50, 0));
  assert.deepEqual(r.kinds(), ['grabStart', 'grabEnd']);
});

test('the wheel zooms out on scroll down', () => {
  const r = recorder();
  r.g.wheel({ deltaY: 100 });
  assert.ok(r.log[0][0] === 'zoom' && r.log[0][1] > 1);
});
