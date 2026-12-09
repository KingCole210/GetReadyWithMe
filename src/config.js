// The EDIT ME block in the page fills window.GAME; readConfig checks it against these defaults.
import { normalizeOutfit, LENGTHS } from './outfit.js';

export const DEFAULTS = {
  title: 'Fitting Room',
  skinTones: ['#f1d2c0', '#e0b293', '#c48b67', '#92603e', '#5d3b27'],
  tights: {
    thicknesses: [10, 20, 40, 80],
    colors: [
      { name: 'Black', hex: '#16161a' },
      { name: 'Nude', hex: '#c9a58c' },
      { name: 'White', hex: '#f2f0ec' },
      { name: 'Navy', hex: '#1d2742' },
      { name: 'Grey', hex: '#6e6e74' },
      { name: 'Burgundy', hex: '#5a1a26' },
    ],
    stretchiness: 1,
  },
  skirt: {
    colors: [
      { name: 'Navy', hex: '#1d2742' },
      { name: 'Black', hex: '#141418' },
      { name: 'Charcoal', hex: '#3a3b40' },
      { name: 'Burgundy', hex: '#5a1a26' },
      { name: 'Camel', hex: '#a8845c' },
      { name: 'White', hex: '#efede8' },
    ],
    plaids: [
      { name: 'Navy plaid', colors: ['#1c2a44', '#24402f', '#101218', '#b9a15e'], sett: [24, 16, 6, 2] },
      { name: 'Red plaid', colors: ['#8e1f2a', '#1d1f2a', '#2e3a5a', '#d7c9a7'], sett: [28, 8, 10, 2] },
      { name: 'Grey plaid', colors: ['#6b6e74', '#2b2d33', '#a9abb0', '#7a2630'], sett: [20, 10, 6, 2] },
    ],
    pleats: 16,
    lengths: { Short: 0.29, Medium: 0.36, Long: 0.45 },
  },
  dress: { pleats: 26, lengths: { Short: 0.46, Medium: 0.54, Long: 0.62 } },
  briefsColor: '#26262b',
  shape: { hips: 1, thighs: 1, calves: 1, legLength: 1 },
  // Her tank top: the colours it comes in
  top: {
    colors: [
      { name: 'White', hex: '#f2efe9' }, { name: 'Black', hex: '#17171a' }, { name: 'Grey', hex: '#9a9a9e' },
      { name: 'Blush', hex: '#e7b9b4' }, { name: 'Sage', hex: '#a7b49b' }, { name: 'Navy', hex: '#223150' },
    ],
  },
  // Shoes: the colours each pair comes in
  shoes: {
    Heels: [
      { name: 'Black', hex: '#111113' }, { name: 'Red', hex: '#9c1420' },
      { name: 'Nude', hex: '#c99c84' }, { name: 'White', hex: '#eeeae4' },
    ],
    Sneakers: [
      { name: 'White', hex: '#f1efea' }, { name: 'Black', hex: '#1a1a1d' },
      { name: 'Pink', hex: '#e8a9b8' }, { name: 'Navy', hex: '#22304f' },
    ],
    'Ankle boots': [
      { name: 'Black', hex: '#141416' }, { name: 'Cognac', hex: '#7a3f1d' }, { name: 'Taupe', hex: '#8a7766' },
    ],
  },
  wind: { strength: 1 },
  walk: { gait: 'Walk', pace: 0.42 },
  quality: 'auto',
  start: {
    legwear: { style: 'Tights', denier: 20, color: '#16161a', rips: true },
    bottom: { style: 'Pleated skirt', pattern: 'Navy plaid', color: '#1d2742', length: 'Short' },
    skin: { tone: '#f1d2c0' },
    shoes: { style: 'Heels', color: '#111113' },
    top: { color: '#f2efe9' },
    tiara: true,
  },
};

const HEX = /^#[0-9a-f]{6}$/i;
const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const isNum = v => typeof v === 'number' && Number.isFinite(v);
const clampNum = (v, lo, hi, fallback) => (isNum(v) ? Math.min(hi, Math.max(lo, v)) : fallback);
const copy = v => JSON.parse(JSON.stringify(v));

// A list of colors: good entries stay, a bad entry takes the default at the same place.
function colorList(raw, defaults, isGood, maxLength = 12) {
  if (!Array.isArray(raw) || raw.length === 0) return copy(defaults);
  const out = [];
  raw.slice(0, maxLength).forEach((item, i) => {
    if (isGood(item)) out.push(copy(item));
    else if (i < defaults.length) out.push(copy(defaults[i]));
  });
  return out.length ? out : copy(defaults);
}

const goodHex = v => typeof v === 'string' && HEX.test(v);
// Short, Medium and Long, in metres from the waistband down, each kept within the garment's range.
const lengthSet = (raw, defaults, lo, hi) =>
  Object.fromEntries(LENGTHS.map(k => [k, clampNum(isObj(raw) ? raw[k] : undefined, lo, hi, defaults[k])]));
const goodNamed = v => isObj(v) && typeof v.name === 'string' && v.name.trim() !== '' && goodHex(v.hex);
const goodPlaid = v => isObj(v) && typeof v.name === 'string' && v.name.trim() !== ''
  && Array.isArray(v.colors) && v.colors.length >= 2 && v.colors.every(goodHex)
  && Array.isArray(v.sett) && v.sett.length === v.colors.length && v.sett.every(n => isNum(n) && n > 0);

export function readConfig(raw) {
  const r = isObj(raw) ? raw : {};
  const D = DEFAULTS;
  const tights = isObj(r.tights) ? r.tights : {};
  const skirt = isObj(r.skirt) ? r.skirt : {};
  const shape = isObj(r.shape) ? r.shape : {};
  const wind = isObj(r.wind) ? r.wind : {};
  const walk = isObj(r.walk) ? r.walk : {};
  const shoes = isObj(r.shoes) ? r.shoes : {};
  const topC = isObj(r.top) ? r.top : {};
  const dress = isObj(r.dress) ? r.dress : {};

  let thicknesses = Array.isArray(tights.thicknesses)
    ? [...new Set(tights.thicknesses.filter(n => isNum(n) && n >= 5 && n <= 120).map(n => Math.round(n)))].sort((a, b) => a - b)
    : [];
  if (!thicknesses.length) thicknesses = copy(D.tights.thicknesses);

  const config = {
    title: typeof r.title === 'string' && r.title.trim() ? r.title.trim().slice(0, 40) : D.title,
    skinTones: colorList(r.skinTones, D.skinTones, goodHex, 8),
    tights: {
      thicknesses,
      colors: colorList(tights.colors, D.tights.colors, goodNamed),
      stretchiness: clampNum(tights.stretchiness, 0.5, 2, D.tights.stretchiness),
    },
    skirt: {
      colors: colorList(skirt.colors, D.skirt.colors, goodNamed),
      plaids: colorList(skirt.plaids, D.skirt.plaids, goodPlaid, 8),
      pleats: Math.round(clampNum(skirt.pleats, 10, 24, D.skirt.pleats)),
      lengths: lengthSet(skirt.lengths, D.skirt.lengths, 0.2, 0.5),
    },
    dress: {
      pleats: Math.round(clampNum(dress.pleats, 16, 36, D.dress.pleats)),
      lengths: lengthSet(dress.lengths, D.dress.lengths, 0.4, 0.75),
    },
    briefsColor: goodHex(r.briefsColor) ? r.briefsColor : D.briefsColor,
    shape: {
      hips: clampNum(shape.hips, 0.85, 1.15, D.shape.hips),
      thighs: clampNum(shape.thighs, 0.85, 1.15, D.shape.thighs),
      calves: clampNum(shape.calves, 0.85, 1.15, D.shape.calves),
      legLength: clampNum(shape.legLength, 0.85, 1.15, D.shape.legLength),
    },
    wind: { strength: clampNum(wind.strength, 0, 2, D.wind.strength) },
    top: { colors: colorList(topC.colors, D.top.colors, goodNamed, 12) },
    shoes: Object.fromEntries(Object.entries(D.shoes).map(([k, list]) => [k, colorList(shoes[k], list, goodNamed, 8)])),
    walk: {
      gait: ['Walk', 'Stroll', 'Catwalk'].includes(walk.gait) ? walk.gait : D.walk.gait,
      pace: clampNum(walk.pace, 0.15, 0.5, D.walk.pace),
    },
    quality: ['auto', 'low', 'high'].includes(r.quality) ? r.quality : D.quality,
  };
  const s = isObj(r.start) ? r.start : {};
  const part = key => ({ ...D.start[key], ...(isObj(s[key]) ? s[key] : {}) });
  config.start = normalizeOutfit({ legwear: part('legwear'), bottom: part('bottom'), skin: part('skin'), shoes: part('shoes'), top: part('top'), tiara: typeof s.tiara === 'boolean' ? s.tiara : D.start.tiara }, config);
  return config;
}
