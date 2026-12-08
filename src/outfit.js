// Outfit state: what she is wearing, checked against the config, saved on this device.

export const STORAGE_KEY = 'fitting-room-look-v1';

export const LEGWEAR_STYLES = ['Tights', 'None'];
export const BOTTOM_STYLES = ['Pleated skirt', 'Pleated dress', 'Underwear'];
export const LENGTHS = ['Short', 'Medium', 'Long'];

const pick = (list, value, fallback) => (list.includes(value) ? value : fallback);

function nearest(list, value, fallback) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  let best = list[0];
  for (const v of list) if (Math.abs(v - value) < Math.abs(best - value)) best = v;
  return best;
}

export function normalizeOutfit(raw, config) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const leg = r.legwear && typeof r.legwear === 'object' ? r.legwear : {};
  const bot = r.bottom && typeof r.bottom === 'object' ? r.bottom : {};
  const skin = r.skin && typeof r.skin === 'object' ? r.skin : {};
  const start = config.start || {};
  const tightsHex = config.tights.colors.map(c => c.hex);
  const skirtHex = config.skirt.colors.map(c => c.hex);
  const plaidNames = config.skirt.plaids.map(p => p.name);
  const startDenier = start.legwear && config.tights.thicknesses.includes(start.legwear.denier)
    ? start.legwear.denier
    : config.tights.thicknesses[0];
  return {
    legwear: {
      style: pick(LEGWEAR_STYLES, leg.style, LEGWEAR_STYLES[0]),
      denier: nearest(config.tights.thicknesses, leg.denier, startDenier),
      color: pick(tightsHex, leg.color, tightsHex[0]),
      rips: typeof leg.rips === 'boolean' ? leg.rips : !(start.legwear && start.legwear.rips === false),
    },
    bottom: {
      style: pick(BOTTOM_STYLES, bot.style, BOTTOM_STYLES[0]),
      pattern: pick(['solid', ...plaidNames], bot.pattern, 'solid'),
      color: pick(skirtHex, bot.color, skirtHex[0]),
      length: pick(LENGTHS, bot.length, start.bottom && LENGTHS.includes(start.bottom.length) ? start.bottom.length : 'Medium'),
    },
    skin: { tone: pick(config.skinTones, skin.tone, config.skinTones[0]) },
  };
}

export function loadOutfit(storage, config) {
  try {
    const text = storage && storage.getItem(STORAGE_KEY);
    if (!text) return normalizeOutfit(config.start, config);
    return normalizeOutfit(JSON.parse(text), config);
  } catch (e) {
    return normalizeOutfit(config.start, config);
  }
}

export function saveOutfit(storage, outfit) {
  try {
    if (storage) storage.setItem(STORAGE_KEY, JSON.stringify(outfit));
  } catch (e) {
    // Private browsing or a full disk: the outfit just isn't remembered.
  }
}

export function randomOutfit(config, rand = Math.random) {
  const any = list => list[Math.floor(rand() * list.length) % list.length];
  return normalizeOutfit({
    legwear: {
      style: any(LEGWEAR_STYLES),
      denier: any(config.tights.thicknesses),
      color: any(config.tights.colors).hex,
    },
    bottom: {
      style: any(BOTTOM_STYLES),
      pattern: any(['solid', ...config.skirt.plaids.map(p => p.name)]),
      color: any(config.skirt.colors).hex,
      length: any(LENGTHS),
    },
    skin: { tone: any(config.skinTones) },
  }, config);
}
