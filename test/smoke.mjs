// Smoke test: the built page loads in real Chrome (software WebGL), renders the scene and
// throws no errors. Screenshots land in out/. Run after `node build.mjs`.
import { chromium } from 'playwright-core';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sharp = createRequire('/home/claude/.npm-global/lib/node_modules/')('sharp');
const THREE_CDN = 'https://cdn.jsdelivr.net/npm/three@0.180.0/';
const checks = [];
const check = (ok, name, detail = '') => { checks.push({ ok, name, detail }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`); };

export async function openPage(browser, viewport) {
  const page = await browser.newPage({ viewport, deviceScaleFactor: 1 });
  const errors = [];
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', e => errors.push(String(e)));
  await page.route(`${THREE_CDN}**`, async route => {
    const rel = route.request().url().slice(THREE_CDN.length);
    route.fulfill({ body: await readFile(path.join(root, 'node_modules/three', rel)), contentType: 'text/javascript' });
  });
  await page.route('https://fonts.googleapis.com/**', r => r.fulfill({ body: '', contentType: 'text/css' }));
  await page.route('https://fonts.gstatic.com/**', r => r.abort());
  await page.goto('file://' + path.join(root, 'dist/index.html'));
  await page.waitForFunction(() => window.__fittingRoom && window.__fittingRoom.ready, null, { timeout: 90000 });
  await page.waitForTimeout(1200);
  return { page, errors };
}

async function lumaSpread(png) {
  const { data, info } = await sharp(png).raw().toBuffer({ resolveWithObject: true });
  const { width, height, channels } = info;
  let sum = 0, sum2 = 0, n = 0;
  for (let y = Math.floor(height * 0.25); y < height * 0.75; y += 2) {
    for (let x = Math.floor(width * 0.25); x < width * 0.75; x += 2) {
      const i = (y * width + x) * channels, l = 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
      sum += l; sum2 += l * l; n++;
    }
  }
  const mean = sum / n;
  return Math.sqrt(Math.max(0, sum2 / n - mean * mean));
}

export function launch() {
  return chromium.launch({
    executablePath: '/usr/bin/google-chrome',
    headless: true,
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
  });
}

async function main() {
  await mkdir(path.join(root, 'out'), { recursive: true });
  const browser = await launch();
  try {
    for (const [name, viewport] of [['phone', { width: 390, height: 844 }], ['desktop', { width: 1280, height: 800 }]]) {
      const { page, errors } = await openPage(browser, viewport);
      check(errors.length === 0, `${name}: no console or page errors`, errors.slice(0, 3).join(' | '));
      const canvas = await page.$('canvas');
      check(!!canvas, `${name}: canvas present`);
      const shot = await canvas.screenshot();
      await writeFile(path.join(root, 'out', `${name}.png`), shot);
      const spread = await lumaSpread(shot);
      check(spread > 8, `${name}: the stage shows something`, `luma spread ${spread.toFixed(1)}`);
      await page.screenshot({ path: path.join(root, 'out', `${name}-page.png`) });
      if (globalThis.extraChecks) await globalThis.extraChecks(name, page, errors, check);
      await page.close();
    }
  } finally {
    await browser.close();
  }
  const failed = checks.filter(c => !c.ok).length;
  console.log(`\n${checks.length - failed}/${checks.length} smoke checks passed`);
  process.exit(failed ? 1 : 0);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
