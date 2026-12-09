// The wardrobe panel: tabs for Legwear, Bottom, Shoes and Skin, with styles, thickness and colours.
import { LEGWEAR_STYLES, BOTTOM_STYLES, LENGTHS, SHOE_CHOICES, normalizeOutfit } from './outfit.js';

const TABS = [['top', 'Top'], ['legwear', 'Legwear'], ['bottom', 'Bottom'], ['shoes', 'Shoes'], ['skin', 'Skin']];

// A small woven preview of a plaid for its swatch (a data: URL, so no image files).
function plaidSwatch(plaid) {
  const c = document.createElement('canvas');
  c.width = c.height = 48;
  const g = c.getContext('2d');
  const half = [];
  plaid.sett.forEach((count, i) => { for (let k = 0; k < count; k++) half.push(i); });
  const threads = [...half, ...half.slice().reverse()];
  for (let y = 0; y < 48; y++) {
    for (let x = 0; x < 48; x++) {
      const warp = plaid.colors[threads[Math.floor((x / 48) * threads.length)]];
      const weft = plaid.colors[threads[Math.floor((y / 48) * threads.length)]];
      g.fillStyle = (x + y) % 4 < 2 ? warp : weft;
      g.fillRect(x, y, 1, 1);
    }
  }
  return c.toDataURL();
}

export function createWardrobe(els, config, outfit, onChange) {
  let tab = 'legwear', look = outfit;
  const plaidUrls = new Map(config.skirt.plaids.map(p => [p.name, plaidSwatch(p)]));

  const button = (cls, text, pressed, onClick, attrs = {}) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = cls;
    if (text) b.textContent = text;
    b.setAttribute('aria-pressed', String(pressed));
    for (const [k, v] of Object.entries(attrs)) b.setAttribute(k, v);
    b.addEventListener('click', onClick);
    return b;
  };
  const change = patch => {
    look = normalizeOutfit({ ...look, ...patch }, config);
    render();
    onChange(look);
  };

  function render() {
    els.tabs.replaceChildren(...TABS.map(([id, label]) => {
      const b = button('', label, tab === id, () => { tab = id; render(); }, { role: 'tab', 'data-tab': id, 'aria-selected': String(tab === id) });
      b.removeAttribute('aria-pressed');
      return b;
    }));
    const styles = [], extra = [], swatches = [];
    if (tab === 'legwear') {
      const leg = look.legwear;
      for (const s of LEGWEAR_STYLES) styles.push(button('opt', s === 'None' ? 'Bare legs' : s, leg.style === s, () => change({ legwear: { ...leg, style: s } }), { 'data-style': s }));
      if (leg.style === 'Tights') {
        for (const d of config.tights.thicknesses) extra.push(button('opt', `${d}D`, leg.denier === d, () => change({ legwear: { ...leg, denier: d } }), { 'aria-label': `${d} denier` }));
        extra.push(button('opt', 'Rips', leg.rips, () => change({ legwear: { ...leg, rips: !leg.rips } }), { 'aria-label': 'Tights can rip', 'data-rips': '' }));
        for (const c of config.tights.colors) {
          const b = button('sw', '', leg.color === c.hex, () => change({ legwear: { ...leg, color: c.hex } }), { 'aria-label': c.name, title: c.name });
          b.style.background = c.hex;
          swatches.push(b);
        }
      }
    } else if (tab === 'bottom') {
      const bot = look.bottom;
      for (const s of BOTTOM_STYLES) styles.push(button('opt', s, bot.style === s, () => change({ bottom: { ...bot, style: s } }), { 'data-style': s }));
      if (bot.style !== 'Underwear') {
        for (const len of LENGTHS) extra.push(button('opt', len, bot.length === len, () => change({ bottom: { ...bot, length: len } }), { 'data-length': len }));
        for (const c of config.skirt.colors) {
          const b = button('sw', '', bot.pattern === 'solid' && bot.color === c.hex, () => change({ bottom: { ...bot, pattern: 'solid', color: c.hex } }), { 'aria-label': c.name, title: c.name });
          b.style.background = c.hex;
          swatches.push(b);
        }
        for (const p of config.skirt.plaids) {
          const b = button('sw', '', bot.pattern === p.name, () => change({ bottom: { ...bot, pattern: p.name } }), { 'aria-label': p.name, title: p.name });
          b.style.backgroundImage = `url(${plaidUrls.get(p.name)})`;
          swatches.push(b);
        }
      }
    } else if (tab === 'top') {
      for (const [label, on] of [['Tiara', true], ['No tiara', false]]) styles.push(button('opt', label, look.tiara === on, () => change({ tiara: on }), { 'data-tiara': String(on) }));
      for (const c of config.top.colors) {
        const b = button('sw', '', look.top.color === c.hex, () => change({ top: { color: c.hex } }), { 'aria-label': c.name, title: c.name });
        b.style.background = c.hex;
        swatches.push(b);
      }
    } else if (tab === 'shoes') {
      const sh = look.shoes;
      for (const s of SHOE_CHOICES) styles.push(button('opt', s, sh.style === s, () => change({ shoes: { style: s, color: sh.style === s ? sh.color : null } }), { 'data-shoes': s }));
      for (const c of config.shoes[sh.style] || []) {
        const b = button('sw', '', sh.color === c.hex, () => change({ shoes: { ...sh, color: c.hex } }), { 'aria-label': c.name, title: c.name });
        b.style.background = c.hex;
        swatches.push(b);
      }
    } else {
      for (const tone of config.skinTones) {
        const b = button('sw', '', look.skin.tone === tone, () => change({ skin: { tone } }), { 'aria-label': `Skin tone ${config.skinTones.indexOf(tone) + 1}` });
        b.style.background = tone;
        swatches.push(b);
      }
    }
    els.styles.replaceChildren(...styles);
    els.extra.replaceChildren(...extra);
    els.extraLabel.hidden = extra.length === 0;
    els.extraLabel.textContent = tab === 'bottom' ? 'Length' : 'Thickness';
    els.swatches.replaceChildren(...swatches);
  }

  render();
  return {
    set(next) { look = next; render(); },
  };
}
