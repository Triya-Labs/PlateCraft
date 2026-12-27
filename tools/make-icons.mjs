/**
 * Rasterises assets/icons/icon.svg into the PNG sizes the manifest asks for.
 * Uses the Chromium that ships with the dev container — run `npm run icons`
 * after changing the SVG. The PNGs are committed so the app needs no build.
 */
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const require = createRequire(import.meta.url);
// Playwright may only be installed globally in this container; try both.
const { chromium } = (() => {
  for (const id of ['playwright', '/opt/node22/lib/node_modules/playwright']) {
    try { return require(id); } catch { /* try next */ }
  }
  throw new Error('playwright not found — install it to regenerate the icons');
})();

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const svg = readFileSync(join(root, 'assets/icons/icon.svg'), 'utf8');

const targets = [
  { file: 'icon-192.png', size: 192, pad: 0 },
  { file: 'icon-512.png', size: 512, pad: 0 },
  { file: 'icon-maskable-512.png', size: 512, pad: 0.1 },
];

const browser = await chromium.launch();
for (const t of targets) {
  const page = await browser.newPage({ viewport: { width: t.size, height: t.size }, deviceScaleFactor: 1 });
  const inset = Math.round(t.size * t.pad);
  await page.setContent(`<style>html,body{margin:0;background:#0a6e8f}
    .w{width:${t.size}px;height:${t.size}px;display:grid;place-items:center}
    svg{width:${t.size - inset * 2}px;height:${t.size - inset * 2}px}</style><div class="w">${svg}</div>`);
  const buf = await page.locator('.w').screenshot({ omitBackground: false });
  writeFileSync(join(root, 'assets/icons', t.file), buf);
  console.log('wrote', t.file, buf.length, 'bytes');
  await page.close();
}
await browser.close();
