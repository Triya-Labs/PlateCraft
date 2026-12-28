/**
 * Retakes the help screenshots from the built app, on a phone and on a laptop.
 *
 *   npm run help:shots             all of them
 *   npm run help:shots -- mark     only the ones named
 *
 * Each entry says how to get to a screen from a freshly opened app. Waits are
 * for something on the screen, never for a time, so runs give the same picture.
 */

import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync, existsSync, statSync } from 'node:fs';
import { dirname, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { presetParams } from '../../src/core/presets.js';
import { encodeJob } from './job-link.mjs';
import { FIRST_PART } from './values.mjs';

const require = createRequire(import.meta.url);
const { chromium } = (() => {
  for (const id of ['playwright', '/opt/node22/lib/node_modules/playwright']) {
    try { return require(id); } catch { /* try next */ }
  }
  throw new Error('playwright is required to take screenshots');
})();

const tap = (page, act, value) => page.click(`[data-do="${act}"]${value === undefined ? '' : `[data-value="${value}"]`}`);

/** Scroll so that something sits at the top of the page. */
const bring = (page, sel) => page.locator(sel).first().evaluate((el) => el.scrollIntoView({ block: 'start' }));

const ELBOW_WITH_JOINTS = {
  ...presetParams('elbow-90'),
  joints: { seam: { type: 'pittsburgh', size: 24, size2: 8 }, end1: { type: 'flange', size: 25 }, end2: { type: 'flange', size: 25 } },
};

/** Three parts in one job, the first of them already open. */
async function fillJob(page) {
  await tap(page, 'part.job');
  for (const id of ['elbow-90', 'cone-frustum']) {
    await page.evaluate(() => { location.hash = 'shapes'; });
    await tap(page, 'shapes.pick', id);
    await tap(page, 'part.job');
  }
  await page.evaluate(() => { location.hash = 'job'; });
  await page.fill('[data-job="name"]', 'Roof extract');
  await page.press('[data-job="name"]', 'Tab');
  await page.locator('[data-do="job.more"]').first().click();
  await page.locator('#toast').evaluate((el) => { el.style.display = 'none'; });
}

/** One row in the duct thickness table. The figures are made up. */
async function fillDucts(page) {
  await tap(page, 'shop.add', 'ducts');
  for (const [key, value] of [['size', '750'], ['pressure', '500'], ['thickness', '0.8']]) {
    await page.fill(`[data-shop="ducts.0.${key}"]`, value);
    // The screen draws again once the value is saved. Typing before that is lost.
    const old = await page.$('.shoptables');
    await page.press(`[data-shop="ducts.0.${key}"]`, 'Tab');
    await page.waitForFunction((el) => !el.isConnected, old);
  }
  await page.locator('h2:has-text("Duct thickness")').evaluate((el) => { el.style.scrollMarginTop = '110px'; el.scrollIntoView(); document.activeElement?.blur(); });
}

/** id → the part to open, the screen, and what to do there. */
const SHOTS = {
  part: { job: FIRST_PART, screen: 'part' },
  shapes: { screen: 'shapes' },
  search: { screen: 'shapes', act: (p) => p.fill('input[type=search]', 'silo') },
  keypad: { job: FIRST_PART, screen: 'part', act: (p) => tap(p, 'part.edit', 'height') },
  flat: { job: FIRST_PART, screen: 'part', act: (p) => tap(p, 'part.view', 'flat') },
  offset: { job: { ...presetParams('rc-offset'), pieces: 1 }, screen: 'part' },
  elbow: { job: presetParams('elbow-90'), screen: 'part' },
  hopper: { job: presetParams('hopper-panels'), screen: 'part' },
  branch: { job: presetParams('branch-45'), screen: 'part' },
  cone: { job: presetParams('cone-frustum'), screen: 'part' },
  tray: { job: presetParams('tray-lip'), screen: 'part' },
  profile: { job: presetParams('profile-lipped'), screen: 'part' },
  ypiece: { job: presetParams('ypiece-2'), screen: 'part' },
  tap: { job: presetParams('tap-shoe'), screen: 'part' },
  taper: { job: presetParams('taper-bend-90'), screen: 'part' },
  oval: { job: presetParams('oval-tee-flat'), screen: 'part' },
  silo: { job: presetParams('stack-silo'), screen: 'part' },
  cladding: { job: presetParams('cladding-elbow'), screen: 'part' },
  plate: { job: presetParams('plate-ring'), screen: 'part' },
  mark: { job: FIRST_PART, screen: 'mark', act: async (p) => { for (let i = 0; i < 5; i++) await tap(p, 'mark.step', '1'); } },
  cut: { job: FIRST_PART, screen: 'output' },
  print: { job: FIRST_PART, screen: 'output', act: (p) => bring(p, '[data-sec="print"]') },
  bom: { job: { ...FIRST_PART, pieces: 4 }, screen: 'output', act: async (p) => { await p.waitForSelector('.out-nest'); await bring(p, '.out-group .out-grid'); } },
  measure: { job: FIRST_PART, screen: 'output', act: (p) => bring(p, '[data-sec="measure"]') },
  joints: { job: ELBOW_WITH_JOINTS, screen: 'part', act: (p) => tap(p, 'part.tab', 'joints') },
  job: { job: FIRST_PART, screen: 'part', act: fillJob },
  shop: { screen: 'shop' },
  ducts: { screen: 'shop', act: fillDucts },
  hood: { job: presetParams('hood-wall'), screen: 'part' },
  flashing: { job: presetParams('pipe-flashing'), screen: 'part' },
  checks: { screen: 'settings', act: (p) => bring(p, 'h2:has-text("Design checks")') },
  settings: { screen: 'settings' },
};
const SIZES = {
  phone: { viewport: { width: 390, height: 780 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
  wide: { viewport: { width: 1280, height: 760 }, deviceScaleFactor: 2 },
};

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const out = join(root, 'help/img');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };

execFileSync(process.execPath, [join(root, 'tools/build.mjs')], { stdio: 'inherit' });
const server = createServer((req, res) => {
  let path = join(root, 'dist', decodeURIComponent(new URL(req.url, 'http://x').pathname));
  if (existsSync(path) && statSync(path).isDirectory()) path = join(path, 'index.html');
  if (!existsSync(path)) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'Content-Type': TYPES[extname(path)] || 'application/octet-stream' });
  res.end(readFileSync(path));
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}/`;

const only = process.argv.slice(2);
for (const id of only) if (!SHOTS[id]) throw new Error(`no screenshot called ${id}`);
mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
const failed = [];
try {
  for (const [size, options] of Object.entries(SIZES)) {
    for (const [id, shot] of Object.entries(SHOTS)) {
      if (only.length && !only.includes(id)) continue;
      const context = await browser.newContext({ ...options, colorScheme: 'light', reducedMotion: 'reduce', serviceWorkers: 'block' });
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', (e) => errors.push(String(e)));
      page.setDefaultTimeout(8000);
      try {
        await page.goto(base + (shot.job ? `#j=${encodeJob(shot.job)}` : ''), { waitUntil: 'networkidle' });
        await page.evaluate((s) => { location.hash = s; }, shot.screen);
        await page.evaluate(() => document.fonts.ready);
        await shot.act?.(page);
        await page.evaluate(() => new Promise((r) => { requestAnimationFrame(() => requestAnimationFrame(r)); }));
        if (errors.length) throw new Error(errors.join(' | '));
        const png = await page.screenshot();
        const webp = await page.evaluate(async (src) => {
          const img = new Image(); img.src = src; await img.decode();
          const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
          c.getContext('2d').drawImage(img, 0, 0);
          return c.toDataURL('image/webp', 0.86).split(',')[1];
        }, `data:image/png;base64,${png.toString('base64')}`);
        const file = Buffer.from(webp, 'base64');
        writeFileSync(join(out, `${id}-${size}.webp`), file);
        console.log(`${id}-${size}.webp  ${(file.length / 1024).toFixed(0)} KB`);
      } catch (e) {
        failed.push(`${id}-${size}: ${String(e.message).split('\n')[0]}`);
      }
      await context.close();
    }
  }
} finally { await browser.close(); server.close(); }
execFileSync(process.execPath, [join(root, 'tools/make-help.mjs')], { stdio: 'inherit' });
if (failed.length) { console.error(`Not taken:\n${failed.join('\n')}`); process.exitCode = 1; }
