import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULTS, readConfig } from '../src/config.js';

test('readConfig with nothing returns the defaults', () => {
  assert.deepEqual(readConfig(), DEFAULTS);
  assert.deepEqual(readConfig(undefined), DEFAULTS);
  assert.deepEqual(readConfig({}), DEFAULTS);
});

test('shape multipliers clamp to 0.85-1.15 and bad values use the default', () => {
  const c = readConfig({ shape: { hips: 2, thighs: 0.1, calves: 1.05, legLength: 'x' } });
  assert.equal(c.shape.hips, 1.15);
  assert.equal(c.shape.thighs, 0.85);
  assert.equal(c.shape.calves, 1.05);
  assert.equal(c.shape.legLength, DEFAULTS.shape.legLength);
});

test('pleats clamp to whole numbers from 10 to 24', () => {
  assert.equal(readConfig({ skirt: { pleats: 3 } }).skirt.pleats, 10);
  assert.equal(readConfig({ skirt: { pleats: 99 } }).skirt.pleats, 24);
  assert.equal(readConfig({ skirt: { pleats: 17.6 } }).skirt.pleats, 18);
});

test('the skirt comes in Short, Medium and Long, each clamped to 0.20-0.50 m', () => {
  assert.deepEqual(readConfig().skirt.lengths, { Short: 0.33, Medium: 0.39, Long: 0.46 });
  assert.deepEqual(readConfig({ skirt: { lengths: { Short: 0.1, Long: 0.9 } } }).skirt.lengths, { Short: 0.2, Medium: 0.39, Long: 0.5 });
  assert.deepEqual(readConfig({ skirt: { lengths: { Medium: 'x' } } }).skirt.lengths, { Short: 0.33, Medium: 0.39, Long: 0.46 });
});

test('stretchiness clamps to 0.5-2', () => {
  assert.equal(readConfig({ tights: { stretchiness: 0 } }).tights.stretchiness, 0.5);
  assert.equal(readConfig({ tights: { stretchiness: 5 } }).tights.stretchiness, 2);
});

test('a bad hex color falls back to the default entry at the same place', () => {
  const c = readConfig({ skinTones: ['red', '#12', '#abcdef'] });
  assert.equal(c.skinTones[0], DEFAULTS.skinTones[0]);
  assert.equal(c.skinTones[1], DEFAULTS.skinTones[1]);
  assert.equal(c.skinTones[2], '#abcdef');
  const t = readConfig({ tights: { colors: [{ name: 'Oops', hex: 'blue' }] } });
  assert.deepEqual(t.tights.colors[0], DEFAULTS.tights.colors[0]);
  assert.equal(readConfig({ briefsColor: 'nope' }).briefsColor, DEFAULTS.briefsColor);
});

test('unknown keys are ignored', () => {
  const c = readConfig({ foo: 1, shape: { tail: 3 } });
  assert.equal('foo' in c, false);
  assert.equal('tail' in c.shape, false);
});

test('the start outfit is checked against the config', () => {
  const c = readConfig({ start: { legwear: { style: 'Socks', denier: 33 } } });
  assert.equal(c.start.legwear.style, 'Tights');
  assert.equal(c.start.legwear.denier, 40);
});

test('a partial start outfit keeps the defaults for the parts it leaves out', () => {
  const c = readConfig({ start: { skin: { tone: DEFAULTS.skinTones[2] } } });
  assert.equal(c.start.skin.tone, DEFAULTS.skinTones[2]);
  assert.deepEqual(c.start.bottom, DEFAULTS.start.bottom);
  assert.deepEqual(c.start.legwear, DEFAULTS.start.legwear);
});

test('the dress has its own pleats (16-36) and Short, Medium and Long lengths (0.40-0.75 m)', () => {
  assert.deepEqual(readConfig().dress, { pleats: 26, lengths: { Short: 0.46, Medium: 0.54, Long: 0.62 } });
  const c = readConfig({ dress: { pleats: 99, lengths: { Short: 0.2, Long: 2 } } });
  assert.equal(c.dress.pleats, 36);
  assert.deepEqual(c.dress.lengths, { Short: 0.4, Medium: 0.54, Long: 0.75 });
});

test('walk settings: pacing distance stays inside the floor, unknown gaits fall back to Walk', () => {
  assert.deepEqual(readConfig({}).walk, { gait: 'Walk', pace: 0.42 });
  assert.deepEqual(readConfig({ walk: { gait: 'Catwalk', pace: 0.3 } }).walk, { gait: 'Catwalk', pace: 0.3 });
  assert.deepEqual(readConfig({ walk: { gait: 'Moonwalk', pace: 9 } }).walk, { gait: 'Walk', pace: 0.5 });
});
