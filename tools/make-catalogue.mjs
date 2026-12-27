/**
 * Renders the geometry catalogue as a single reference sheet
 * (assets/reference/duct-geometries.svg + .png), laid out like the shop
 * drawing set the app was specified from: elevation over plan, one tile per
 * geometry. Regenerate with `npm run catalogue` after editing src/core/presets.js.
 */
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { createRequire } from 'node:module';

import { PRESETS, presetParams } from '../src/core/presets.js';
import { buildModel } from '../src/core/model.js';
import { buildViews } from '../src/draw/views.js';
import { Drawing, LAYERS } from '../src/draw/drawing.js';
import { renderSVG, PALETTES } from '../src/render/svg.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const COLS = 4;

const sheet = new Drawing('catalogue');
const tiles = PRESETS.map((p) => {
  const model = buildModel({ ...presetParams(p.id), divisions: 16 });
  const dw = buildViews(model, { plan: true, elevation: true, side: false, dims: true, titles: false });
  return { preset: p, dw, b: dw.bounds() };
});

const cellW = Math.max(...tiles.map((t) => t.b.w)) * 1.35;
const cellH = Math.max(...tiles.map((t) => t.b.h)) * 1.3;
const h = cellW / 34;

tiles.forEach((t, i) => {
  const col = i % COLS, row = Math.floor(i / COLS);
  const x0 = col * cellW, y0 = -row * cellH;
  const dx = x0 + (cellW - t.b.w) / 2 - t.b.minx;
  const dy = y0 + (cellH - t.b.h) / 2 - t.b.miny + h * 3;
  sheet.merge(t.dw, dx, dy);
  sheet.poly([[x0, y0], [x0 + cellW * 0.97, y0], [x0 + cellW * 0.97, y0 + cellH * 0.97], [x0, y0 + cellH * 0.97]], LAYERS.NOTE, true);
  sheet.text([x0 + cellW * 0.03, y0 + h * 1.4], `${i + 1}. ${t.preset.title.toUpperCase()}`, h * 1.5, { anchor: 'start', layer: LAYERS.NOTE });
});

const b = sheet.bounds();
sheet.text([b.minx, b.maxy + h * 4], 'OET DUCT TRANSITIONS - GEOMETRY CATALOGUE', h * 2.6, { anchor: 'start', layer: LAYERS.NOTE });
sheet.text([b.minx, b.maxy + h * 1.6], 'PLAN AND ELEVATION OF EVERY BUILT-IN GEOMETRY. NOT TO SCALE BETWEEN TILES.', h * 1.4, { anchor: 'start', layer: LAYERS.NOTE });

const svg = renderSVG(sheet, { palette: PALETTES.light, responsive: false });
writeFileSync(join(root, 'assets/reference/duct-geometries.svg'), svg);
console.log('wrote assets/reference/duct-geometries.svg');

try {
  const require = createRequire(import.meta.url);
  const { chromium } = (() => {
    for (const id of ['playwright', '/opt/node22/lib/node_modules/playwright']) {
      try { return require(id); } catch { /* next */ }
    }
    throw new Error('no playwright');
  })();
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1800, height: 1200 } });
  await page.setContent(`<style>html,body{margin:0;background:#fff}svg{width:1800px;height:auto;display:block}</style>${svg}`);
  const buf = await page.locator('svg').screenshot();
  writeFileSync(join(root, 'assets/reference/duct-geometries.png'), buf);
  console.log('wrote assets/reference/duct-geometries.png');
  await browser.close();
} catch (e) {
  console.log('PNG skipped (playwright unavailable):', e.message);
}
