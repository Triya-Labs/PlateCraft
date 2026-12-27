/**
 * End-to-end check of the built app in a real browser.
 *
 * Serves the project over HTTP (the service worker and ES modules need a real
 * origin), drives the UI, and verifies that every view renders, the catalogue
 * loads a preset, the theme switches and the DXF/OBJ/STL downloads contain what
 * they should. Screenshots land in tests/e2e/out for eyeballing.
 *
 * Run with: npm run test:e2e
 */

import { createServer } from 'node:http';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join, extname, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';

const require = createRequire(import.meta.url);
const { chromium } = (() => {
  for (const id of ['playwright', '/opt/node22/lib/node_modules/playwright']) {
    try { return require(id); } catch { /* try next */ }
  }
  throw new Error('playwright is required for the end-to-end run');
})();

const repo = join(dirname(fileURLToPath(import.meta.url)), '../..');
const outDir = join(repo, 'tests/e2e/out');
// Test the deploy artifact itself: build dist/ and serve it with the rules in
// its _headers file, as Cloudflare Pages does (so the CSP is exercised too).
execFileSync(process.execPath, [join(repo, 'tools/build.mjs')], { stdio: 'inherit' });
const root = join(repo, 'dist');
const headerRules = parseHeaders(await readFile(join(root, '_headers'), 'utf8'));

function parseHeaders(text) {
  const rules = [];
  let cur = null;
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim() || line.trim().startsWith('#')) continue;
    if (!/^\s/.test(line)) { cur = { path: line.trim(), headers: {} }; rules.push(cur); continue; }
    const i = line.indexOf(':');
    if (cur && i > 0) cur.headers[line.slice(0, i).trim()] = line.slice(i + 1).trim();
  }
  return rules;
}
function headersFor(url) {
  const out = {};
  for (const r of headerRules) {
    const hit = r.path.endsWith('*') ? url.startsWith(r.path.slice(0, -1)) : url === r.path;
    if (hit) Object.assign(out, r.headers);
  }
  return out;
}
const MIME = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css',
  '.json': 'application/json', '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml', '.png': 'image/png',
};

const server = createServer(async (req, res) => {
  const url = decodeURIComponent(req.url.split('?')[0]);
  const path = join(root, url === '/' ? 'index.html' : url.replace(/^\/+/, ''));
  if (!path.startsWith(root) || !existsSync(path)) { res.writeHead(404); res.end('not found'); return; }
  try {
    const body = await readFile(path);
    res.writeHead(200, { 'Content-Type': MIME[extname(path)] || 'application/octet-stream', ...headersFor(url) });
    res.end(body);
  } catch { res.writeHead(500); res.end('error'); }
});
await new Promise((r) => server.listen(0, r));
const base = `http://127.0.0.1:${server.address().port}/`;

await mkdir(outDir, { recursive: true });
const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`);
};

const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
const page = await context.newPage();
const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', (e) => errors.push(String(e)));

await page.goto(base, { waitUntil: 'networkidle' });
await page.waitForTimeout(400);

check('page loads with no console errors', errors.length === 0, errors.join(' | '));
check('status line shows calculated numbers', /m²/.test(await page.textContent('#statusLine')), await page.textContent('#statusLine'));

// --- flat pattern view -------------------------------------------------
const patternPaths = await page.locator('#stagePattern svg path').count();
check('flat pattern renders geometry', patternPaths > 20, `${patternPaths} paths`);
const patternTexts = await page.locator('#stagePattern svg text').count();
check('flat pattern is annotated', patternTexts > 10, `${patternTexts} labels`);
await page.screenshot({ path: join(outDir, '01-pattern-light.png') });

// zoom / pan
const beforeVB = await page.getAttribute('#stagePattern svg', 'viewBox');
await page.locator('#vpattern [data-zoom="in"]').click();
const afterVB = await page.getAttribute('#stagePattern svg', 'viewBox');
check('zoom changes the viewBox', beforeVB !== afterVB);
await page.locator('#vpattern [data-zoom="fit"]').click();
const box = await page.locator('#stagePattern').boundingBox();
await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
await page.mouse.down();
await page.mouse.move(box.x + box.width / 2 + 120, box.y + box.height / 2 + 60, { steps: 6 });
await page.mouse.up();
check('drag pans the viewport', (await page.getAttribute('#stagePattern svg', 'viewBox')) !== afterVB);

// --- dimension modes ---------------------------------------------------
await page.selectOption('#dimMode', 'full');
await page.waitForTimeout(200);
const dimPaths = await page.locator('#stagePattern svg path').count();
check('full dimensioning adds dimension geometry', dimPaths > patternPaths, `${patternPaths} → ${dimPaths}`);
await page.screenshot({ path: join(outDir, '02-pattern-full-dims.png') });
await page.selectOption('#dimMode', 'labels');

// --- 3D view -----------------------------------------------------------
await page.click('#tab3d');
await page.waitForTimeout(500);
const px = await page.evaluate(() => {
  const c = document.getElementById('canvas3d');
  const ctx = c.getContext('2d');
  const d = ctx.getImageData(0, 0, c.width, c.height).data;
  const colours = new Set();
  for (let i = 0; i < d.length; i += 4 * 97) colours.add(`${d[i]},${d[i + 1]},${d[i + 2]}`);
  return colours.size;
});
check('3D view draws a shaded model', px > 12, `${px} distinct sampled colours`);
await page.screenshot({ path: join(outDir, '03-3d.png') });
const camBefore = await page.textContent('#hud3d');
await page.mouse.move(720, 500); await page.mouse.down();
await page.mouse.move(880, 540, { steps: 8 }); await page.mouse.up();
check('3D orbits on drag', camBefore !== (await page.textContent('#hud3d')));

// --- plan & elevation --------------------------------------------------
await page.click('#tabViews');
await page.waitForTimeout(300);
check('plan & elevation renders', (await page.locator('#stageViews svg path').count()) > 20);
await page.screenshot({ path: join(outDir, '04-views.png') });

// --- report ------------------------------------------------------------
await page.click('#tabReport');
await page.waitForTimeout(300);
const cards = await page.locator('#reportBody .card').count();
const tables = await page.locator('#reportBody table').count();
check('report shows summary cards', cards === 10, `${cards} cards`);
check('report shows the shop tables', tables >= 5, `${tables} tables`);
const accuracy = await page.locator('#reportBody .card').filter({ hasText: 'Pattern accuracy' }).textContent();
check('report proves the pattern is exact', /±0\.000/.test(accuracy), accuracy.replace(/\s+/g, ' ').trim());
await page.screenshot({ path: join(outDir, '05-report.png') });

// --- catalogue ---------------------------------------------------------
await page.click('#btnGallery');
await page.waitForTimeout(400);
const cardsN = await page.locator('#galleryBody .gcard').count();
const thumbs = await page.locator('#galleryBody .gcard .thumb svg').count();
check('catalogue lists every geometry', cardsN >= 20, `${cardsN} entries`);
check('catalogue thumbnails render', thumbs === cardsN, `${thumbs}/${cardsN}`);
await page.screenshot({ path: join(outDir, '06-gallery.png') });
await page.locator('.gcard[data-id="rc-radius"]').click();
await page.waitForTimeout(300);
check('picking a preset loads its parameters',
  (await page.inputValue('#baseR')) === '150' && (await page.inputValue('#topD')) === '800',
  `baseR=${await page.inputValue('#baseR')} topD=${await page.inputValue('#topD')} pieces=${await page.inputValue('#pieces')}`);
check('preset sets the piece count', (await page.inputValue('#pieces')) === '4');

// --- editing -----------------------------------------------------------
await page.click('#tabPattern');
const savedRef = () => page.evaluate(() => JSON.parse(localStorage.getItem('oet.duct.job')).sizeRef);
await page.selectOption('#sizeRef', 'id');
await page.waitForTimeout(300);
await page.click('#tabReport');
check('inside sizes are saved with the job and stated in the report', (await savedRef()) === 'id' && /inside sizes/.test(await page.textContent('#reportBody')));
await page.selectOption('#sizeRef', 'mean');
await page.click('#tabPattern');
await page.fill('#height', '900');
await page.waitForTimeout(300);
const status = await page.textContent('#statusLine');
await page.fill('#height', '');
await page.waitForTimeout(300);
check('a cleared height gives no pattern and says why', /Height must be greater than zero/.test(await page.textContent('#stagePattern')));
await page.fill('#height', '600');
await page.waitForTimeout(300);
check('editing a field recomputes', status !== (await page.textContent('#statusLine')), status);
await page.click('#btnFlatBottom');
await page.waitForTimeout(250);
check('flat-on-bottom sets the offset', parseFloat(await page.inputValue('#offsetY')) < 0, await page.inputValue('#offsetY'));
await page.click('#btnConcentric');

// --- theme -------------------------------------------------------------
await page.click('#btnTheme');
await page.waitForTimeout(300);
check('dark theme applies', (await page.getAttribute('html', 'data-theme')) === 'dark');
await page.screenshot({ path: join(outDir, '07-dark.png') });
await page.click('#btnTheme');
check('theme toggles back to light', (await page.getAttribute('html', 'data-theme')) === 'light');

// --- URL state ---------------------------------------------------------
check('the job is encoded in the URL', /#j=/.test(page.url()));
const shared = page.url();
const page2 = await context.newPage();
await page2.goto(shared, { waitUntil: 'networkidle' });
await page2.waitForTimeout(400);
check('a shared URL restores the job', (await page2.inputValue('#topD')) === '800', await page2.inputValue('#topD'));
await page2.close();

// --- downloads ---------------------------------------------------------
async function grab(selector) {
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 15000 }), page.click(selector)]);
  const path = join(outDir, dl.suggestedFilename());
  await dl.saveAs(path);
  return { path, name: dl.suggestedFilename(), body: await readFile(path) };
}

const dxf = await grab('#btnDxfPattern');
const dxfText = dxf.body.toString('latin1');
check('DXF downloads with a sensible name', /\.dxf$/.test(dxf.name), dxf.name);
check('DXF is R12 in millimetres', dxfText.includes('AC1009') && /\$INSUNITS\r\n70\r\n4/.test(dxfText));
check('DXF contains cut geometry and notes', dxfText.includes('POLYLINE') && dxfText.includes('CUT') && dxfText.includes('OET DUCT TRANSITION'));
check('DXF has no bad numbers', !/NaN|Infinity/.test(dxfText));

const full = await grab('#btnDxfFull');
check('full DXF adds the plan and elevation views',
  full.body.toString('latin1').includes('PLAN') && full.body.length > dxf.body.length,
  `${full.body.length} vs ${dxf.body.length} bytes`);

await page.click('#btnOutputs');
const cutFile = await grab('#outputsBody [data-act="cut"]');
const cutText = cutFile.body.toString('latin1');
check('the cut file holds outlines only', /-cut-mm\.dxf$/.test(cutFile.name) && cutText.includes('POLYLINE') && !/\r\n(TEXT|LINE|SOLID)\r\n/.test(cutText.split('ENTITIES')[1]), cutFile.name);
await page.selectOption('#outputsBody [data-key="unit"]', 'in');
await page.check('#outputsBody [data-key="separate"]');
const cutZip = await grab('#outputsBody [data-act="cut"]');
check('one file for each part comes as a ZIP', /\.zip$/.test(cutZip.name) && cutZip.body.readUInt32LE(0) === 0x04034b50, cutZip.name);
await page.screenshot({ path: join(outDir, '07b-outputs.png') });
await page.click('#outputsClose');

const obj = await grab('#btnObj');
const objText = obj.body.toString();
check('OBJ exports the 3D surface', /^v /m.test(objText) && /^f /m.test(objText),
  `${(objText.match(/^f /gm) || []).length} faces`);

const stl = await grab('#btnStl');
const tris = stl.body.readUInt32LE(80);
check('binary STL is well formed', stl.body.length === 84 + tris * 50 && tris > 0, `${tris} triangles`);

const csv = await grab('#btnCsv');
check('CSV report downloads', /Summary/.test(csv.body.toString()) && /Pattern coordinates/.test(csv.body.toString()));

const svg = await grab('#btnSvg');
check('SVG export is true scale', /width="[\d.]+mm"/.test(svg.body.toString()));

const json = await grab('#btnJson');
const job = JSON.parse(json.body.toString());
check('job JSON round-trips the parameters', job.params && job.params.height === 600 && job.report.trueLengths.length > 0);

// --- miter bends --------------------------------------------------------
await page.click('#tabPattern');
await page.click('label:has(#modeMiter)');
await page.waitForTimeout(400);
check('miter mode shows its own inputs', await page.isVisible('#mRadius') && !(await page.isVisible('#height')));
check('miter pattern renders', (await page.locator('#stagePattern svg path').count()) > 20);
check('miter status shows the cut angle', /α 11\.25°/.test(await page.textContent('#statusLine')), await page.textContent('#statusLine'));
await page.screenshot({ path: join(outDir, '08-miter-pattern.png') });
await page.click('label:has(input[name="mPieces"][value="4"])');
await page.waitForTimeout(300);
check('choosing 4 pieces recuts at 15°', /α = 15\.00°/.test(await page.textContent('#mSummary')), await page.textContent('#mSummary'));
await page.selectOption('#mNps', '914');
await page.waitForTimeout(150);
check('NPS pick fills the diameter', (await page.inputValue('#mD')) === '914');
await page.click('[data-rmul="1.5"]');
await page.waitForTimeout(250);
check('1.5D sets the bend radius', (await page.inputValue('#mRadius')) === '1371', await page.inputValue('#mRadius'));
await page.click('#tab3d');
await page.waitForTimeout(400);
check('miter 3D view draws', /elements/.test(await page.textContent('#hud3d')));
await page.screenshot({ path: join(outDir, '09-miter-3d.png') });
await page.click('#tabViews');
await page.waitForTimeout(300);
check('elevation & section renders', (await page.locator('#stageViews svg path').count()) > 20 && (await page.textContent('#tabViews')) === 'Elevation & section');
await page.screenshot({ path: join(outDir, '10-miter-views.png') });
await page.click('#tabReport');
await page.waitForTimeout(300);
const mcards = await page.locator('#reportBody .card').count();
check('miter report shows cards and the ordinate table', mcards === 10 && /Ordinates/.test(await page.textContent('#reportBody')), `${mcards} cards`);
const macc = await page.locator('#reportBody .card').filter({ hasText: 'Pattern accuracy' }).textContent();
check('miter pattern is exact', /±0\.000/.test(macc));
await page.screenshot({ path: join(outDir, '11-miter-report.png') });
const mdxf = await grab('#btnDxfPattern');
check('miter DXF downloads', /^miter-.*\.dxf$/.test(mdxf.name) && mdxf.body.toString('latin1').includes('OET MITER BEND'), mdxf.name);
const mcsv = await grab('#btnCsv');
check('miter CSV has the ordinates', /Ordinates/.test(mcsv.body.toString()));
await page.click('#btnGallery');
await page.waitForTimeout(300);
await page.locator('.gcard[data-id="miter-rect-panels"]').click();
await page.waitForTimeout(300);
check('a miter preset loads the rectangular duct', (await page.inputValue('#mSection')) === 'rect' && (await page.inputValue('#mRectSplit')) === 'panels');
await page.click('#tabPattern');
await page.waitForTimeout(300);
check('panels are drawn with quantities', /16 blanks/i.test(await page.textContent('#patternCaption')), await page.textContent('#patternCaption'));
await page.screenshot({ path: join(outDir, '12-miter-panels.png') });
const mpage = await context.newPage();
await mpage.goto(page.url(), { waitUntil: 'networkidle' });
await mpage.waitForTimeout(400);
check('a shared URL restores a miter job', (await mpage.isChecked('#modeMiter')) && (await mpage.inputValue('#mW')) === '1000');
await mpage.close();
await page.click('label:has(#modeTransition)');
await page.waitForTimeout(300);
check('switching back keeps the transition job', (await page.inputValue('#topD')) === '800' && /elements/.test(await page.textContent('#statusLine')));

// --- links out --------------------------------------------------------
check('homepage button points at openengtools.com', (await page.getAttribute('#lnkHome', 'href')) === 'https://www.openengtools.com'
  && (await page.getAttribute('.brand', 'href')) === 'https://www.openengtools.com');
await page.focus('#lnkIssue');
const issue = new URL(await page.getAttribute('#lnkIssue', 'href'));
check('issue button pre-fills a GitHub issue with the job',
  issue.href.startsWith('https://github.com/Triya-Labs/Duct_Transitions/issues/new')
  && issue.searchParams.get('body').includes('#j=') && issue.searchParams.get('body').includes('App version'),
  issue.searchParams.get('title'));
check('issue link opens in a new tab safely', (await page.getAttribute('#lnkIssue', 'target')) === '_blank'
  && /noopener/.test(await page.getAttribute('#lnkIssue', 'rel')));
check('panel footer shows the version and both links', /^v\d+\.\d+\.\d+$/.test(await page.textContent('#appVersion'))
  && (await page.locator('.panel-foot a').count()) === 2, await page.textContent('#appVersion'));
await page.click('#btnHelp');
check('help dialog links to feedback and the homepage', (await page.locator('#helpBody a[href*="issues/new"]').count()) === 1
  && (await page.locator('#helpBody a[href="https://www.openengtools.com"]').count()) === 1);
await page.keyboard.press('Escape');
const sc = await context.newPage();
await sc.goto(`${base}#gallery`, { waitUntil: 'networkidle' });
await sc.waitForTimeout(400);
check('the catalogue shortcut opens the catalogue', await sc.isVisible('#galleryModal.open'));
await sc.goto(`${base}#view=report`, { waitUntil: 'networkidle' });
await sc.waitForTimeout(400);
check('the report shortcut opens the report', await sc.isVisible('#vreport.active'));
await sc.close();

// --- offline -----------------------------------------------------------
await page.waitForTimeout(800);
const swReady = await page.evaluate(() => navigator.serviceWorker?.controller !== null || navigator.serviceWorker?.ready.then(() => true));
check('service worker registers', !!swReady);
await context.setOffline(true);
const page3 = await context.newPage();
let offlineOk;
try {
  await page3.goto(base, { waitUntil: 'domcontentloaded', timeout: 15000 });
  await page3.waitForTimeout(900);
  offlineOk = (await page3.locator('#stagePattern svg path').count()) > 20;
} catch { offlineOk = false; }
check('the app still works with the network off', offlineOk);
await page3.close().catch(() => {});
await context.setOffline(false);

check('no console errors during the whole run', errors.length === 0, errors.slice(0, 3).join(' | '));

await writeFile(join(outDir, 'results.json'), JSON.stringify(results, null, 2));
await browser.close();
server.close();

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} end-to-end checks passed`);
if (failed.length) { console.error('FAILED:', failed.map((f) => f.name).join(', ')); process.exit(1); }
