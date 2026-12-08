import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fixedSteps } from '../src/loop.js';

test('a normal frame takes one physics step', () => {
  const r = fixedSteps(0, 1 / 60);
  assert.equal(r.steps, 1);
  assert.ok(r.acc < 1e-9);
});

test('a five-second stall takes at most three steps and drops the backlog', () => {
  const r = fixedSteps(0, 5);
  assert.equal(r.steps, 3);
  assert.ok(r.acc < 1 / 60);
});

test('short frames build up until a step is due', () => {
  let r = fixedSteps(0, 1 / 240);
  assert.equal(r.steps, 0);
  r = fixedSteps(r.acc, 1 / 240); r = fixedSteps(r.acc, 1 / 240); r = fixedSteps(r.acc, 1 / 240 + 1e-6);
  assert.equal(r.steps, 1);
});

test('nonsense frame times take no steps', () => {
  assert.equal(fixedSteps(0, NaN).steps, 0);
  assert.equal(fixedSteps(0, -1).steps, 0);
});
