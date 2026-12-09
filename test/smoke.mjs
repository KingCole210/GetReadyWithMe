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

// Wait for simulated (not wall-clock) seconds: software rendering can run the physics slowly.
async function waitSim(page, seconds) {
  const start = await page.evaluate(() => window.__fittingRoom.simTime());
  await page.waitForFunction(t => window.__fittingRoom.simTime() >= t, start + seconds, { timeout: 120000, polling: 100 });
}

async function project(page, p) {
  return page.evaluate(([x, y, z]) => window.__fittingRoom.screenOf(x, y, z), p);
}

async function interactionChecks(browser) {
  const { page, errors } = await openPage(browser, { width: 390, height: 844 });
  // Pinch the left thigh below the hem, pull, release: the knit wakes, then sleeps again.
  const thigh = await project(page, await page.evaluate(() => window.__fittingRoom.thighPoint()));
  await page.mouse.move(thigh.x, thigh.y);
  await page.mouse.down();
  for (let i = 1; i <= 8; i++) { await page.mouse.move(thigh.x + i * 5, thigh.y); await page.waitForTimeout(30); }
  check(await page.evaluate(() => window.__fittingRoom.grabbing()), 'pinching the tights grabs them');
  check(await page.evaluate(() => window.__fittingRoom.tightsActive()), 'the knit wakes under the finger');
  await page.mouse.up();
  await waitSim(page, 1.5);
  check(!(await page.evaluate(() => window.__fittingRoom.tightsActive())), 'the knit springs back and sleeps after release');

  // Tug the hem outward: it moves, then settles back near where it hung.
  const hem = await page.evaluate(() => window.__fittingRoom.hemPoint());
  const hemScreen = await project(page, hem);
  await page.mouse.move(hemScreen.x, hemScreen.y);
  await page.mouse.down();
  for (let i = 1; i <= 10; i++) { await page.mouse.move(hemScreen.x + i * 4, hemScreen.y + i * 2); await page.waitForTimeout(30); }
  const during = await page.evaluate(() => window.__fittingRoom.hemPoint());
  const moved = Math.hypot(during[0] - hem[0], during[1] - hem[1], during[2] - hem[2]);
  check(moved > 0.01, 'tugging the hem moves the skirt', `${(moved * 100).toFixed(1)} cm`);
  await page.mouse.up();
  await waitSim(page, 3);
  const after = await page.evaluate(() => window.__fittingRoom.hemPoint());
  const back = Math.hypot(after[0] - hem[0], after[1] - hem[1], after[2] - hem[2]);
  check(back < 0.025, 'the skirt settles back after a tug', `${(back * 100).toFixed(1)} cm from where it hung`);

  // Lengths: even Short covers her briefs from the front (crotch at 0.79 m); Long is longer still.
  const shortHem = await page.evaluate(() => window.__fittingRoom.hemHeight());
  await page.evaluate(() => { document.querySelector('[data-tab="bottom"]').click(); document.querySelector('[data-length="Long"]').click(); });
  await waitSim(page, 0.3);
  const longHem = await page.evaluate(() => window.__fittingRoom.hemHeight());
  const lift = (await page.evaluate(() => window.__fittingRoom.shoes())).lift;   // heels make her taller
  check(shortHem - lift < 0.74 && longHem < shortHem - 0.08, 'Short covers her briefs and Long is longer', `hems at ${(shortHem - lift).toFixed(2)} m and ${(longHem - lift).toFixed(2)} m, standing ${lift.toFixed(3)} m taller`);
  await page.evaluate(() => document.querySelector('[data-length="Short"]').click());

  // Change the outfit in the middle of a pinch: the grab ends cleanly.
  const thigh2 = await project(page, await page.evaluate(() => window.__fittingRoom.thighPoint()));
  await page.mouse.move(thigh2.x, thigh2.y);
  await page.mouse.down();
  await page.mouse.move(thigh2.x + 20, thigh2.y);
  await page.evaluate(() => { document.querySelector('[data-tab="bottom"]').click(); document.querySelector('[data-style="Underwear"]').click(); });
  check(!(await page.evaluate(() => window.__fittingRoom.grabbing())), 'changing the outfit mid-pinch ends the grab');
  check(!(await page.evaluate(() => window.__fittingRoom.skirtVisible())), 'Underwear hides the skirt');
  await page.mouse.up();

  // The outfit survives a reload.
  await page.reload();
  await page.waitForFunction(() => window.__fittingRoom && window.__fittingRoom.ready, null, { timeout: 90000 });
  check((await page.evaluate(() => window.__fittingRoom.outfit())).bottom.style === 'Underwear', 'the outfit is remembered after a reload');
  await page.evaluate(() => { document.querySelector('[data-tab="bottom"]').click(); document.querySelector('[data-style="Pleated skirt"]').click(); });

  // The pleated dress, with air from below: the hem rises.
  await page.evaluate(() => { document.querySelector('[data-tab="bottom"]').click(); document.querySelector('[data-style="Pleated dress"]').click(); });
  await waitSim(page, 0.5);
  check(await page.evaluate(() => window.__fittingRoom.dressVisible()), 'the pleated dress can be chosen');
  const still = await page.evaluate(() => window.__fittingRoom.hemHeight());
  await page.click('#wind');
  let highest = still;
  for (let i = 0; i < 12; i++) { await waitSim(page, 0.25); highest = Math.max(highest, await page.evaluate(() => window.__fittingRoom.hemHeight())); }
  check(highest - still > 0.08, 'air from below lifts the dress', `hem rose ${((highest - still) * 100).toFixed(0)} cm`);
  await page.click('#wind');

  // A saved dress comes back after a reload.
  await page.reload();
  const reloaded = await page.waitForFunction(() => window.__fittingRoom && window.__fittingRoom.ready, null, { timeout: 30000 }).then(() => true, () => false);
  check(reloaded && await page.evaluate(() => window.__fittingRoom.dressVisible()), 'a saved dress loads after a reload', errors.slice(-2).join(' | '));
  await page.evaluate(() => { document.querySelector('[data-tab="bottom"]').click(); document.querySelector('[data-style="Pleated skirt"]').click(); });

  // Pull the tights hard: they rip.
  const thigh3 = await project(page, await page.evaluate(() => window.__fittingRoom.thighPoint()));
  await page.mouse.move(thigh3.x, thigh3.y);
  await page.mouse.down();
  for (let i = 1; i <= 20; i++) { await page.mouse.move(thigh3.x + i * 12, thigh3.y - i * 4); await page.waitForTimeout(30); }
  await waitSim(page, 0.6);
  await page.mouse.up();
  await waitSim(page, 0.5);
  check(await page.evaluate(() => window.__fittingRoom.tornFaces()) > 0, 'pulling hard rips the tights');

  // Walking: she walks on the spot, the skirt keeps up, and stopping brings her back to rest.
  await page.click('#walk');
  await waitSim(page, 2);
  const walking = await page.evaluate(() => window.__fittingRoom.walking());
  const hemWalking = await page.evaluate(() => window.__fittingRoom.hemHeight());
  await page.click('#walk');
  await waitSim(page, 1.5);
  check(walking === 1 && Number.isFinite(hemWalking) && await page.evaluate(() => window.__fittingRoom.walking()) === 0, 'she walks on the spot and stops again');

  check(Array.isArray(await page.evaluate(() => window.__fittingRoom.addons())), 'the add-on host is running');
  const up = await page.evaluate(() => window.__fittingRoom.upper());
  check(up.triangles > 10000 && up.top, 'her upper body and top are on', JSON.stringify(up));

  // Shoes: each pair goes on, heels lift her, and she can walk in them.
  await page.click('[data-tab="shoes"]');
  const lifts = {};
  for (const style of ['Sneakers', 'Ankle boots', 'Heels']) {
    await page.click(`[data-shoes="${style}"]`);
    await waitSim(page, 0.4);
    lifts[style] = await page.evaluate(() => window.__fittingRoom.shoes());
  }
  await page.screenshot({ path: path.join(root, 'out', 'heels.png') });
  check(lifts.Heels.visible && lifts.Heels.lift > 0.04 && lifts.Sneakers.lift > 0.015 && lifts.Sneakers.lift < lifts.Heels.lift
    && lifts['Ankle boots'].lift > lifts.Sneakers.lift, 'shoes go on and heels lift her', JSON.stringify(Object.fromEntries(Object.entries(lifts).map(([k, v]) => [k, +v.lift.toFixed(3)]))));

  // Catwalk toward the camera: she leaves the middle, turns at the end, and the view keeps her in it.
  await page.click('#walk');
  await page.click('[data-gait="Catwalk"]');
  await page.click('#pace');
  let far = 0, turned = false;
  for (let k = 0; k < 8; k++) {
    await waitSim(page, 0.5);
    const w = await page.evaluate(() => window.__fittingRoom.where());
    far = Math.max(far, Math.hypot(w.x, w.z));
    if (Math.cos(w.yaw) < -0.5) turned = true;
  }
  const where = await page.evaluate(() => window.__fittingRoom.where());
  await page.screenshot({ path: path.join(root, 'out', 'catwalk.png') });
  check(where.gait === 'Catwalk' && where.pacing && far > 0.3 && turned && await page.evaluate(() => window.__fittingRoom.cutHidden()),
    'catwalk toward the camera, turn round and back', JSON.stringify({ far, turned, where }));
  await page.click('#pace');
  await page.click('[data-gait="Walk"]');
  await page.click('#walk');
  await waitSim(page, 1.2);

  // Turning the phone sideways keeps working.
  await page.setViewportSize({ width: 844, height: 390 });
  await page.waitForTimeout(800);
  await page.screenshot({ path: path.join(root, 'out', 'landscape.png') });
  check(await page.evaluate(() => window.__fittingRoom.cutHidden()), 'landscape still hides the top of the body');
  check(errors.length === 0, 'no errors during interaction', errors.slice(0, 3).join(' | '));
  await page.close();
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
    await interactionChecks(browser);
  } finally {
    await browser.close();
  }
  const failed = checks.filter(c => !c.ok).length;
  console.log(`\n${checks.length - failed}/${checks.length} smoke checks passed`);
  process.exit(failed ? 1 : 0);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
