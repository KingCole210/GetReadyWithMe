import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readConfig } from '../src/config.js';
import { normalizeOutfit, loadOutfit, saveOutfit, randomOutfit, STORAGE_KEY, LENGTHS, SHOE_CHOICES } from '../src/outfit.js';

const cfg = readConfig();

function fakeStorage(initial = {}) {
  const data = { ...initial };
  return {
    data,
    getItem: k => (k in data ? data[k] : null),
    setItem: (k, v) => { data[k] = String(v); },
  };
}

function mulberry32(seed) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

test('the storage key is versioned', () => {
  assert.equal(STORAGE_KEY, 'fitting-room-look-v1');
});

test('normalizeOutfit maps an unknown style to the first style', () => {
  const o = normalizeOutfit({ legwear: { style: 'Socks' }, bottom: { style: 'Cape' } }, cfg);
  assert.equal(o.legwear.style, 'Tights');
  assert.equal(o.bottom.style, 'Pleated skirt');
});

test('normalizeOutfit maps an unlisted color to the first color', () => {
  const o = normalizeOutfit({
    legwear: { style: 'Tights', color: '#123456' },
    bottom: { style: 'Pleated skirt', pattern: 'solid', color: '#123456' },
    skin: { tone: '#000000' },
  }, cfg);
  assert.equal(o.legwear.color, cfg.tights.colors[0].hex);
  assert.equal(o.bottom.color, cfg.skirt.colors[0].hex);
  assert.equal(o.skin.tone, cfg.skinTones[0]);
});

test('normalizeOutfit snaps an unlisted denier to the nearest listed one', () => {
  assert.equal(normalizeOutfit({ legwear: { style: 'Tights', denier: 33 } }, cfg).legwear.denier, 40);
  assert.equal(normalizeOutfit({ legwear: { style: 'Tights', denier: 'x' } }, cfg).legwear.denier, cfg.start.legwear.denier);
});

test('normalizeOutfit maps an unknown pattern to solid', () => {
  assert.equal(normalizeOutfit({ bottom: { style: 'Pleated skirt', pattern: 'Polka' } }, cfg).bottom.pattern, 'solid');
});

test('normalizeOutfit keeps a valid outfit as it is', () => {
  assert.deepEqual(normalizeOutfit(cfg.start, cfg), cfg.start);
});

test('loadOutfit returns the start outfit when nothing is saved', () => {
  assert.deepEqual(loadOutfit(fakeStorage(), cfg), cfg.start);
});

test('loadOutfit returns the start outfit for corrupted JSON', () => {
  assert.deepEqual(loadOutfit(fakeStorage({ [STORAGE_KEY]: '{oops' }), cfg), cfg.start);
});

test('loadOutfit returns the start outfit when getItem throws', () => {
  const broken = { getItem() { throw new Error('denied'); }, setItem() {} };
  assert.deepEqual(loadOutfit(broken, cfg), cfg.start);
  assert.deepEqual(loadOutfit(null, cfg), cfg.start);
});

test('saveOutfit then loadOutfit round-trips', () => {
  const s = fakeStorage();
  const o = normalizeOutfit({ legwear: { style: 'None' }, bottom: { style: 'Underwear' }, skin: { tone: cfg.skinTones[3] } }, cfg);
  saveOutfit(s, o);
  assert.deepEqual(loadOutfit(s, cfg), o);
});

test('saveOutfit swallows a throwing setItem', () => {
  const broken = { getItem: () => null, setItem() { throw new Error('quota'); } };
  assert.doesNotThrow(() => saveOutfit(broken, cfg.start));
  assert.doesNotThrow(() => saveOutfit(undefined, cfg.start));
});

test('randomOutfit is always valid', () => {
  const rand = mulberry32(7);
  for (let i = 0; i < 200; i++) {
    const o = randomOutfit(cfg, rand);
    assert.deepEqual(normalizeOutfit(o, cfg), o);
  }
});

test('the pleated dress is a bottom style', () => {
  const o = normalizeOutfit({ bottom: { style: 'Pleated dress', pattern: 'solid', color: cfg.skirt.colors[5].hex } }, cfg);
  assert.equal(o.bottom.style, 'Pleated dress');
  assert.equal(o.bottom.color, cfg.skirt.colors[5].hex);
});

test('a skirt or dress is Short, Medium or Long, and a missing or odd length falls back to the start length', () => {
  assert.deepEqual(LENGTHS, ['Short', 'Medium', 'Long']);
  assert.equal(cfg.start.bottom.length, 'Short');
  assert.equal(normalizeOutfit({ bottom: { style: 'Pleated skirt', length: 'Long' } }, cfg).bottom.length, 'Long');
  assert.equal(normalizeOutfit({ bottom: { style: 'Pleated skirt', length: 'Mega' } }, cfg).bottom.length, 'Short');
  assert.equal(normalizeOutfit({ bottom: { style: 'Pleated dress' } }, cfg).bottom.length, 'Short');
  const rand = mulberry32(7);
  for (let k = 0; k < 20; k++) assert.ok(LENGTHS.includes(randomOutfit(cfg, rand).bottom.length));
});

test('tights can rip unless switched off, and an odd value falls back to on', () => {
  assert.equal(cfg.start.legwear.rips, true);
  assert.equal(normalizeOutfit({ legwear: { style: 'Tights', rips: false } }, cfg).legwear.rips, false);
  assert.equal(normalizeOutfit({ legwear: { style: 'Tights', rips: 'yes' } }, cfg).legwear.rips, true);
});

test('shoes: Barefoot, Heels, Sneakers or Ankle boots, each in its own colours', () => {
  assert.deepEqual(SHOE_CHOICES, ['Barefoot', 'Heels', 'Sneakers', 'Ankle boots']);
  const start = normalizeOutfit({}, cfg);
  assert.deepEqual(start.shoes, cfg.start.shoes);
  const red = cfg.shoes.Heels.find(c => c.name === 'Red').hex;
  assert.deepEqual(normalizeOutfit({ shoes: { style: 'Heels', color: red } }, cfg).shoes, { style: 'Heels', color: red });
  // a colour another style has falls back to this style's first
  const pink = cfg.shoes.Sneakers.find(c => c.name === 'Pink').hex;
  assert.equal(normalizeOutfit({ shoes: { style: 'Ankle boots', color: pink } }, cfg).shoes.color, cfg.shoes['Ankle boots'][0].hex);
  assert.equal(normalizeOutfit({ shoes: { style: 'Clogs' } }, cfg).shoes.style, 'Barefoot');
  for (let k = 0; k < 20; k++) {
    const r = randomOutfit(cfg, () => k / 20).shoes;
    assert.ok(SHOE_CHOICES.includes(r.style));
  }
});

test('a top: always on, in one of its colours; outfits saved before tops existed still load', () => {
  const start = normalizeOutfit({}, cfg);
  assert.deepEqual(start.top, cfg.start.top);
  const old = normalizeOutfit({ legwear: { style: 'Tights' }, bottom: { style: 'Pleated skirt' } }, cfg);
  assert.ok(cfg.top.colors.some(c => c.hex === old.top.color));
  assert.equal(normalizeOutfit({ top: { color: '#123456' } }, cfg).top.color, cfg.start.top.color);
  const black = cfg.top.colors.find(c => c.name === 'Black').hex;
  assert.equal(normalizeOutfit({ top: { color: black } }, cfg).top.color, black);
});

test('a tiara she can wear or not; older saved outfits get the default', () => {
  assert.equal(normalizeOutfit({}, cfg).tiara, cfg.start.tiara);
  assert.equal(normalizeOutfit({ tiara: false }, cfg).tiara, false);
  assert.equal(normalizeOutfit({ tiara: true }, cfg).tiara, true);
  assert.equal(normalizeOutfit({ tiara: 'yes' }, cfg).tiara, cfg.start.tiara);
});
