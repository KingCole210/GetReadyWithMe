import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPluginHost, createEvents, definePlugin } from '../src/plugins.js';
import { plugins } from '../src/sim/index.js';

test('add-ons are set up once, then stepped and drawn every time, in order', () => {
  const calls = [], game = { tag: 'game' };
  const host = createPluginHost(game, { log: () => {} });
  host.add(definePlugin({ name: 'a', setup: g => calls.push(['setup a', g.tag]), step: dt => calls.push(['step a', dt]), frame: () => calls.push(['frame a']) }));
  host.add(definePlugin({ name: 'b', step: () => calls.push(['step b']) }));
  host.setup(); host.step(1 / 60); host.frame(0.016);
  assert.deepEqual(calls, [['setup a', 'game'], ['step a', 1 / 60], ['step b'], ['frame a']]);
  assert.deepEqual(host.list(), ['a', 'b']);
});

test('an add-on that throws is switched off; the game and the others carry on', () => {
  const ran = [], errors = [];
  const host = createPluginHost({}, { log: (...a) => errors.push(a.join(' ')) });
  host.add(definePlugin({ name: 'broken', step() { throw new Error('boom'); } }));
  host.add(definePlugin({ name: 'fine', step() { ran.push(1); } }));
  host.setup();
  host.step(1 / 60); host.step(1 / 60);
  assert.equal(ran.length, 2);
  assert.deepEqual(host.list(), ['fine']);
  assert.equal(errors.length, 1);
  assert.match(errors[0], /broken/);
});

test('add-ons need a name, and names are unique', () => {
  assert.throws(() => definePlugin({ step() {} }), /name/);
  const host = createPluginHost({});
  host.add(definePlugin({ name: 'x' }));
  assert.throws(() => host.add(definePlugin({ name: 'x' })), /already/);
});

test('events: listen, hear, stop listening', () => {
  const ev = createEvents(), heard = [];
  const off = ev.on('outfit', look => heard.push(look));
  ev.emit('outfit', 1); off(); ev.emit('outfit', 2);
  ev.emit('nobody-listens', 3);
  assert.deepEqual(heard, [1]);
});

test('the life-sim add-on list loads and every entry is a proper add-on', () => {
  assert.ok(Array.isArray(plugins));
  for (const p of plugins) assert.ok(p && typeof p.name === 'string', 'each add-on comes from definePlugin');
});
