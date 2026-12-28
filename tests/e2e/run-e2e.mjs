/**
 * End-to-end check of the built app in a real browser.
 *
 * Serves the project over HTTP (the service worker and ES modules need a real
 * origin), drives the UI, and verifies that every view renders, the catalogue
 * loads a preset, sizes can be typed, marking out runs to the end, the looks
 * switch and the downloads contain what they should. Screenshots land in tests/e2e/out for eyeballing.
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
// its _headers file, as Cloudflare does (so the CSP is exercised too).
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
  '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.png': 'image/png',
};

const server = createServer(async (req, res) => {
  const url = decodeURIComponent(req.url.split('?')[0]);
  const path = join(root, url.replace(/^\/+/, ''), url.endsWith('/') ? 'index.html' : '');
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
const watch = (p) => {
  p.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  p.on('pageerror', (e) => errors.push(String(e)));
};
watch(page);
const settle = (ms = 150, p = page) => p.waitForTimeout(ms);
const press = (what, value, p = page) => p.click(`[data-do="${what}"]${value === undefined ? '' : `[data-value="${value}"]`}`);
const open = async (hash, p = page) => { await p.evaluate((h) => { location.hash = h; }, hash); await settle(200, p); };
const shot = (name, p = page) => p.screenshot({ path: join(outDir, `${name}.png`) });
const stored = () => page.evaluate(() => JSON.parse(localStorage.getItem('oet.fab.v1')));
/** Distinct colours on a canvas: tells a drawing from a blank one. */
const colours = (selector, p = page) => p.evaluate((sel) => {
  const c = document.querySelector(sel);
  const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
  const seen = new Set();
  for (let i = 0; i < d.length; i += 4 * 13) seen.add(`${d[i]},${d[i + 1]},${d[i + 2]},${d[i + 3]}`);
  return seen.size;
}, selector);

await page.goto(base, { waitUntil: 'networkidle' });
await settle(300);
check('page loads with no console errors', errors.length === 0, errors.join(' | '));
check('White is the look on a first visit', (await page.getAttribute('html', 'data-theme')) === 'light');
check('the stored fonts load', await page.evaluate(() => document.fonts.check('600 16px Barlow') && [...document.fonts].some((f) => f.status === 'loaded')));

// --- shapes --------------------------------------------------------------
const tiles = await page.locator('.tile').count();
check('every shape is listed', tiles >= 28, `${tiles} shapes`);
check('shape pictures are drawn', (await colours('.tile canvas')) > 5);
await page.fill('#search', 'silo');
check('searching by use finds shapes', (await page.locator('.tile').count()) > 0 && (await page.locator('.tile').count()) < tiles);
await page.fill('#search', 'zzzz');
check('an empty search says what to try', /No shape matches/.test(await page.textContent('#families')));
await page.fill('#search', '');
await shot('01-shapes');
await press('shapes.pick', 'rc-radius');
await settle();
check('picking a shape opens it with its sizes', (await stored()).params.base.radius[0] === 150 && (await stored()).params.top.d === 800 && (await stored()).params.pieces === 4);

// --- part ----------------------------------------------------------------
await open('shapes');
await press('shapes.pick', 'rc-concentric');
await settle();
check('the part is drawn in 3D', (await colours('#drawing')) > 12);
check('sizes can be tapped on the drawing', (await page.locator('.tag').count()) >= 4);
await shot('02-part');
await press('part.view', 'flat');
check('the flat pattern is drawn', (await colours('#drawing')) > 3);
await shot('03-flat');
await press('part.view', 'plan');
await settle();
check('plan and elevation are drawn', (await page.locator('#plan svg path').count()) > 20);
await press('part.view', '3d');

await page.locator('.tag').filter({ hasText: 'H 600' }).click();
for (const d of '900') await press('part.key', d);
check('typing on the keypad changes the part', (await stored()).params.height === 900);
await press('part.key', '⌫'); await press('part.key', '⌫'); await press('part.key', '⌫');
check('a cleared size keeps the last good one and says so', (await stored()).params.height > 0 && /Type a size/.test(await page.textContent('#padNote')));
for (const d of '750') await page.keyboard.press(d);
await page.keyboard.press('Enter');
check('typing on a keyboard works too', (await stored()).params.height === 750);
await press('part.undo');
check('undo brings the old size back', (await stored()).params.height === 600);
await press('part.redo');
check('redo repeats the change', (await stored()).params.height === 750);
await page.keyboard.press('Control+z');

await page.locator('[data-do="part.choose"][data-value="id"]').click();
check('sizes can be given inside the metal', (await stored()).params.sizeRef === 'id');
await page.locator('[data-do="part.choose"][data-value="mean"]').click();
await press('part.tab', 'seam');
await page.locator('[data-do="part.choose"][data-value="1"]').first().click();
await press('part.split');
check('the offered split makes the blanks fit the sheet', (await stored()).params.pieces > 1 && /Fits/.test(await page.textContent('#facts')));
await press('part.undo');
await press('part.undo');

// --- units and looks -----------------------------------------------------
await open('settings');
await press('settings.length', 'in');
await press('settings.weight', 'lb');
await open('part');
await press('part.view', '3d');
await settle();
check('inches show as fractions and the part keeps its size', /23\s5\/8/.test(await page.textContent('#tags')) && (await stored()).params.height === 600);
await open('settings');
await press('settings.length', 'mm');
await press('settings.weight', 'kg');
for (const look of ['blue', 'dark', 'light']) {
  await press('settings.look', look);
  check(`the ${look} look applies`, (await page.getAttribute('html', 'data-theme')) === look);
  await shot(`04-settings-${look}`);
}
await press('settings.limit', 'taper');
await page.fill('#limit-taper', '1');
await page.press('#limit-taper', 'Tab');
await open('part');
check('a design limit that is on warns on the part', /Your limit is 1°/.test(await page.textContent('#main')));
await open('settings');
await press('settings.limit', 'taper');
check('the accuracy note is in About', /trial piece/.test(await page.textContent('#main')));

// --- marking out ---------------------------------------------------------
async function markAll() {
  let steps = 0;
  while (await page.locator('#next, #nextPiece').count()) {
    if (!(await page.locator('.say h2').textContent()).trim()) return 0;
    await page.click('#next, #nextPiece');
    steps++;
  }
  return (await page.locator('#finish').count()) ? steps : 0;
}
await open('mark');
await page.click('#next');
await shot('05-mark');
check('a marking step gives two lengths', (await page.locator('.lengths b').count()) === 2);
await page.click('#method');
check('the same step can be read as X-Y', /From left/.test(await page.textContent('.lengths')));
await page.click('#method');
const marked = await markAll();
check('marking out runs to the end', marked > 15, `${marked} steps`);

// --- report --------------------------------------------------------------
await open('report');
check('report shows summary cards', (await page.locator('.card').count()) >= 8);
check('report shows the shop tables', (await page.locator('#reportBody table').count()) >= 5);
const accuracy = await page.locator('.card').filter({ hasText: 'Pattern accuracy' }).innerText();
check('report proves the pattern is exact', /\b0\.000/.test(accuracy), accuracy);
await shot('06-report');

// --- files ---------------------------------------------------------------
async function grab(selector) {
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 15000 }), page.click(selector)]);
  const path = join(outDir, dl.suggestedFilename());
  await dl.saveAs(path);
  return { path, name: dl.suggestedFilename(), body: await readFile(path) };
}
await open('output');
const cutFile = await grab('#outputs [data-act="cut"]');
const cutText = cutFile.body.toString('latin1');
check('the cut file holds outlines only', /-cut-mm\.dxf$/.test(cutFile.name) && cutText.includes('POLYLINE') && !/\r\n(TEXT|LINE|SOLID)\r\n/.test(cutText.split('ENTITIES')[1]), cutFile.name);
await page.selectOption('#outputs [data-key="unit"]', 'in');
await page.check('#outputs [data-key="separate"]');
const cutZip = await grab('#outputs [data-act="cut"]');
check('one file for each part comes as a ZIP', /\.zip$/.test(cutZip.name) && cutZip.body.readUInt32LE(0) === 0x04034b50, cutZip.name);
const paper = await grab('#outputs [data-act="print"]');
check('the full-size template is a PDF at exact page size', /-full-size-a4\.pdf$/.test(paper.name) && /MediaBox \[0 0 (595\.2756 841\.8898|841\.8898 595\.2756)\]/.test(paper.body.toString('latin1')), paper.name);
await page.click('#outputs .out-more summary');
await page.fill('#outputs [data-key="mx"]', '98.5');
await page.click('#outputs [data-act="correct"]');
check('a short check line corrects the next print', /1\.0152 across, 1\.0000 up/.test(await page.textContent('#outputs [data-role="fix"]')));
await shot('07-output');
await page.click('#outputs [data-act="reset"]');
await page.waitForSelector('#outputs .out-nest');
check('the BOM counts sheets and shows them', /sheets? of 2500 × 1250 mm/.test(await page.textContent('#outputs [data-sec="bom"]')), (await page.textContent('#outputs .out-group p')).trim());
const markFile = await grab('#outputs [data-act="mark"]');
check('the marking-out sheet downloads as a PDF', /-marking-out\.pdf$/.test(markFile.name) && markFile.body.subarray(0, 5).toString() === '%PDF-');
const bomFile = await grab('#outputs [data-act="bom"]');
check('the BOM downloads as a PDF', /-plate-bom\.pdf$/.test(bomFile.name) && bomFile.body.subarray(0, 5).toString() === '%PDF-');
const bomSheet = await grab('#outputs [data-act="csv"]');
check('the BOM downloads as a spreadsheet', /Blank length \(mm\)/.test(bomSheet.body.toString()));
const nested = await grab('#outputs [data-act="nest"]');
check('nested cut files download', /-nested-sheets\.zip$|-sheet1of1-/.test(nested.name), nested.name);
await page.click('#outputs [data-role="cost"] summary');
await page.fill('#outputs [data-rate="kg0"]', '2');
await page.press('#outputs [data-rate="kg0"]', 'Tab');
check('Tab moves on to the next box', await page.evaluate(() => document.activeElement.dataset.rate) === 'basis');
await page.fill('#outputs [data-rate="hours"]', '3');
const typed = await grab('#outputs [data-act="csv"]');
check('a click straight after typing still counts', typed.name.endsWith('.csv') && (await page.inputValue('#outputs [data-rate="hours"]')) === '3');
check('a rate gives a cost', /Total \d/.test(await page.textContent('#outputs [data-role="cost"]')));
await page.locator('#outputs [data-sec="bom"]').screenshot({ path: join(outDir, '07c-bom.png') });
const stockBox = '#outputs [data-group="0"] [data-key="sheet"]';
await page.selectOption(stockBox, { label: '3000 × 1500 mm' });
await page.waitForFunction(() => /sheets? of 3000 × 1500 mm/.test(document.querySelector('#outputs .out-group p')?.textContent));
check('a stock sheet is picked from the shop list', await page.locator('#outputs [data-key="sheetL"]').count() === 0);
await page.selectOption(stockBox, '');
await page.fill('#outputs [data-key="sheetL"]', '2600');
await page.press('#outputs [data-key="sheetL"]', 'Tab');
await page.waitForFunction(() => /sheets? of 2600 × 1500 mm/.test(document.querySelector('#outputs .out-group p')?.textContent));
check('any other sheet size can be typed', true);
await page.selectOption(stockBox, { label: '2500 × 1250 mm' });
await page.waitForFunction(() => /sheets? of 2500 × 1250 mm/.test(document.querySelector('#outputs .out-group p')?.textContent));
await page.click('#outputs [data-role="offcuts"] summary');
await page.fill('#outputs [data-off="l"]', '2400');
await page.fill('#outputs [data-off="w"]', '1200');
await page.click('#outputs [data-act="off-add"]');
await page.waitForSelector('#outputs [aria-label="Parts on offcut R1"]');
check('an offcut is filled before a new sheet', true);
await page.click('#outputs [data-act="off-cut"]');
await page.waitForSelector('#outputs [data-act="off-undo"]');
check('cutting takes the used offcut off the list', /used R1/.test(await page.textContent('#outputs [data-sec="bom"] .out-msg[role="status"]:last-of-type')) && await page.locator('#outputs [data-id="R1"]').count() === 0);
await page.click('#outputs [data-act="off-undo"]');
await page.waitForSelector('#outputs [data-id="R1"]');
check('the offcut update can be undone', true);
await page.locator('#outputs [data-sec="bom"]').screenshot({ path: join(outDir, '07d-offcuts.png') });
await page.click('#outputs [data-id="R1"]');
await page.waitForSelector('#outputs [data-id="R1"]', { state: 'detached' });
const scripts = await page.evaluate(async () => {
  const { PDF } = await import('./src/export/pdf.js');
  const pdf = new PDF('t');
  pdf.addPage(100, 100).text(10, 10, 'हॉपर', 4).text(10, 20, '漏斗', 4).text(10, 30, 'ホッパー', 4).text(10, 40, 'Codo ñ', 4);
  return Array.from(pdf.toBytes(), (b) => String.fromCharCode(b)).join('');
});
check('Hindi, Chinese and Japanese print as pictures, Spanish as text', scripts.match(/\/Subtype \/Image/g)?.length === 3 && scripts.match(/Tj/g)?.length === 1);
const billed = await grab('#outputs [data-act="measure"]');
check('the measurement sheet downloads as a PDF', /-measurement\.pdf$/.test(billed.name) && billed.body.subarray(0, 5).toString() === '%PDF-');
const labels = await grab('#outputs [data-act="labels"]');
check('piece labels download as a PDF', /-labels\.pdf$/.test(labels.name) && labels.body.subarray(0, 5).toString() === '%PDF-');
await page.reload({ waitUntil: 'networkidle' }); // the browser stops a page after ten downloads

const dxf = await grab('#out-dxf');
const dxfText = dxf.body.toString('latin1');
check('DXF downloads with a sensible name', /\.dxf$/.test(dxf.name), dxf.name);
check('DXF is R12 in millimetres', dxfText.includes('AC1009') && /\$INSUNITS\r\n70\r\n4/.test(dxfText));
check('DXF contains cut geometry', dxfText.includes('POLYLINE') && dxfText.includes('CUT'));
check('DXF has no bad numbers', !/NaN|Infinity/.test(dxfText));
await press('output.dims', 'full');
const dims = await grab('#out-dxf');
check('full dimensioning adds dimensions', dims.body.length > dxf.body.length, `${dxf.body.length} → ${dims.body.length} bytes`);
await press('output.dims', 'labels');
const full = await grab('#out-dxfFull');
check('full DXF adds the plan and elevation views', full.body.toString('latin1').includes('PLAN') && full.body.length > dxf.body.length);
const objText = (await grab('#out-obj')).body.toString();
check('OBJ exports the 3D surface', /^v /m.test(objText) && /^f /m.test(objText));
const stl = await grab('#out-stl');
const tris = stl.body.readUInt32LE(80);
check('binary STL is well formed', stl.body.length === 84 + tris * 50 && tris > 0, `${tris} triangles`);
// The browser stops a page after ten downloads, so start afresh.
await page.reload({ waitUntil: 'networkidle' });
const csv = await grab('#out-csv');
check('CSV report downloads', /Summary/.test(csv.body.toString()) && /Pattern coordinates/.test(csv.body.toString()));
check('SVG export is true scale', /width="[\d.]+mm"/.test((await grab('#out-svg')).body.toString()));
check('PNG picture downloads', (await grab('#out-png')).body.length > 5000);
const json = await grab('#out-json');
const job = JSON.parse(json.body.toString());
check('the part file round-trips the parameters', job.params?.height === 600 && job.report.sections.length > 3);
await page.evaluate(() => { window.print = () => {}; });
await press('output.print');
check('the print page has the pattern, the views and the accuracy note', (await page.locator('#print svg').count()) === 2 && /trial piece/.test(await page.textContent('#print')));
await page.evaluate(() => { document.getElementById('print').innerHTML = ''; });

// --- miter bends ---------------------------------------------------------
await open('shapes');
await press('shapes.pick', 'miter-90-4');
await settle();
check('a miter bend is drawn', (await colours('#drawing')) > 12);
check('its cut angle is shown', /15°/.test(await page.textContent('#facts')), await page.textContent('#facts'));
await shot('08-miter');
await open('mark');
const miterSteps = await markAll();
check('marking out covers every piece of the bend', miterSteps > 30, `${miterSteps} steps`);
await open('report');
check('miter report shows cards and the ordinate table', (await page.locator('.card').count()) >= 8 && /Ordinates/.test(await page.textContent('#reportBody')));
await open('output');
const mdxf = await grab('#out-dxf');
check('miter DXF downloads', /^miter-.*\.dxf$/.test(mdxf.name) && mdxf.body.toString('latin1').includes('MITER BEND'), mdxf.name);
check('miter CSV has the ordinates', /Ordinates/.test((await grab('#out-csv')).body.toString()));

// --- moving parts between devices ----------------------------------------
await open('job');
await page.setInputFiles('#jobFile', json.path);
await page.waitForSelector('.jobrow');
await press('job.edit');
await settle();
check('opening a part file restores the part', (await stored()).params.height === 600 && page.url().endsWith('#part'));

// --- jobs ----------------------------------------------------------------
await open('job');
await press('job.fresh');
await settle(200);
check('a new job starts empty', /No parts in this job yet/.test(await page.textContent('#main')));
await page.fill('[data-job="name"]', 'Plant room 3');
for (const id of ['rc-concentric', 'miter-90-4']) {
  await open('shapes');
  await press('shapes.pick', id);
  await page.click('#addToJob');
}
await page.click('#toast button');
await settle();
check('parts are added to the job with their own marks', (await page.locator('.jobrow').count()) === 2 && /P1 .*P2 /s.test(await page.textContent('.parts')));
const totalBefore = await page.textContent('.totals');
await page.locator('[data-do="job.more"]').first().click();
check('a quantity changes the totals', (await page.inputValue('[data-qty] >> nth=0')) === '2' && (await page.textContent('.totals')) !== totalBefore);
await page.fill('[data-qty] >> nth=0', '2.5');
await page.keyboard.press('Tab');
check('a quantity that is not whole is refused', (await page.inputValue('[data-qty] >> nth=0')) === '2');
await page.locator('[data-do="job.edit"]').first().click();
await page.locator('.tag').filter({ hasText: 'H 600' }).click();
for (const d of '820') await page.keyboard.press(d);
await page.keyboard.press('Enter');
await settle(200);
await page.goto(`${base}#shapes`);
await page.reload({ waitUntil: 'networkidle' });
await open('job');
check('the job is still there after a reload', (await page.inputValue('[data-job="name"]')) === 'Plant room 3' && (await page.locator('.jobrow').count()) === 2);
await page.locator('[data-do="job.edit"]').first().click();
await settle();
check('editing a part of the job changes the job', /H 820/.test(await page.textContent('#tags')) && /P1/.test(await page.textContent('#addToJob')));
await open('job');
await shot('10-job');
await page.locator('[data-do="job.menu"]').nth(1).click();
await press('job.remove');
check('a part can be removed', (await page.locator('.jobrow').count()) === 1);
await page.click('#toast button');
check('and put back', (await page.locator('.jobrow').count()) === 2);
const jobJson = await grab('[data-do="job.save"]');
check('the job saves as a file under its name', /^Plant-room-3\.json$/.test(jobJson.name) && JSON.parse(jobJson.body.toString()).parts.length === 2, jobJson.name);
await press('job.output');
await settle(300);
const whole = await grab('#outputs [data-act="cut"]');
check('the cut file holds the whole job', whole.body.length > 1000 && (await page.locator('#out-dxf').count()) === 0 && /^Plant_room_3-cut/.test(whole.name), whole.name);
await page.waitForSelector('#outputs .out-nest');
const jobBom = (await grab('#outputs [data-act="csv"]')).body.toString();
check('the plate list covers every part of the job', /\bP1/.test(jobBom) && /\bP2/.test(jobBom));
const jobFiles = {};
for (const act of ['print', 'mark', 'bom', 'measure', 'labels', 'nest']) jobFiles[act] = (await grab(`#outputs [data-act="${act}"]`)).body;
check('every output works for the whole job', Object.values(jobFiles).every((b) => b.length > 1000), Object.entries(jobFiles).map(([k, b]) => `${k} ${b.length}`).join(', '));
await press('output.scope', 'part');
check('print or cut can go back to one part', (await page.locator('#out-dxf').count()) === 1);
await context.grantPermissions(['clipboard-read', 'clipboard-write']);
await open('output');
await press('output.link');
await settle();
const link = await page.evaluate(() => navigator.clipboard.readText());
await open('shapes');
await press('shapes.pick', 'miter-90-4');
const other = await context.newPage();
watch(other);
await other.goto(link, { waitUntil: 'networkidle' });
check('a link opens the exact part', /Rect to round/.test(await other.textContent('#partName')), await other.textContent('#partName'));
await other.goto(`${base}#shapes`);
await other.goto(link.slice(0, -40));
await settle(300, other);
check('a damaged link opens no part and says so', other.url().endsWith('#shapes') && /was not opened/.test(await other.textContent('#toast')));
await other.goto(`${base}#gallery`);
await settle(300, other);
check('the old catalogue shortcut opens the shapes', await other.isVisible('#search'));
await other.goto(`${base}#view=report`);
await settle(300, other);
check('the old report shortcut opens the report', await other.isVisible('#reportBody'));
await other.close();

// --- top bar and About ---------------------------------------------------
await open('settings');
check('Home points at openengtools.com', (await page.getAttribute('#lnkHome', 'href')) === 'https://openengtools.com');
check('Help opens in a new tab', (await page.getAttribute('#lnkHelp', 'target')) === '_blank' && (await page.getAttribute('#lnkHelp', 'href')) === 'help/');
await page.evaluate(() => document.addEventListener('click', (e) => { if (e.target.id === 'lnkIssue') e.preventDefault(); }));
await page.click('#lnkIssue');
const issue = new URL(await page.getAttribute('#lnkIssue', 'href'));
check('Report issue opens a GitHub issue with the part attached',
  issue.href.startsWith('https://github.com/Triya-Labs/PlateCraft/issues/new')
  && issue.searchParams.get('body').includes('#j=') && issue.searchParams.get('body').includes('App version'));
check('the repository is linked in About', (await page.getAttribute('#lnkRepo', 'href')) === 'https://github.com/Triya-Labs/PlateCraft');

// --- jobs in the browser's own storage ----------------------------------
const fresh = await browser.newContext(); // its own storage
const bare = await fresh.newPage();
await bare.goto(`${base}manifest.webmanifest`);
const jobs = await bare.evaluate(async () => {
  const { openStore, JobChanged } = await import('/src/store/jobs.js');
  const { newJob, addPart } = await import('/src/core/job.js');
  const { defaultParams } = await import('/src/core/model.js');
  localStorage.setItem('oet.duct.job', JSON.stringify(defaultParams()));
  const store = await openStore();
  const out = { persistent: store.persistent, old: (await store.bringInOldPart())?.parts.length, again: await store.bringInOldPart() };
  let job = newJob('Plant room');
  for (let i = 0; i < 50; i++) job = addPart(job, defaultParams(), { qty: i + 1 });
  const saved = await store.save(job);
  await store.setSetting('units', { length: 'ft' });
  const other = await openStore();
  const back = (await other.get(job.id)).job;
  const sorted = (v) => JSON.stringify(v, (_, x) => (x && typeof x === 'object' && !Array.isArray(x)
    ? Object.fromEntries(Object.entries(x).sort(([p], [q]) => (p < q ? -1 : 1))) : x));
  out.same = sorted(back) === sorted(saved);
  await other.save(back);
  try { await store.save(saved); out.clash = 'overwritten'; } catch (err) { out.clash = err instanceof JobChanged; }
  const file = await store.backup();
  out.restoreSame = await store.bringIn(file).then((r) => [r.added.length, r.same]);
  await store.remove(job.id);
  const r = await store.bringIn(file);
  out.restored = [r.added.length, r.same, r.settings.units.length, (await store.get(job.id)).job.parts.length];
  const edited = await store.save({ ...(await store.get(job.id)).job, name: 'Changed here' });
  const third = await store.bringIn(file);
  out.kept = [third.copied, (await store.get(job.id)).job.name, edited.name];
  out.listed = (await store.list()).length;
  return out;
});
await fresh.close();
check('jobs are kept in the browser database', jobs.persistent && jobs.same, JSON.stringify(jobs));
check('the part remembered by older versions becomes a job, once', jobs.old === 1 && jobs.again === null);
check('a save from another window is not overwritten', jobs.clash === true);
check('a backup restores what was removed and skips what is there', `${jobs.restoreSame}` === '0,2' && `${jobs.restored}` === '1,1,ft,50');
check('restoring never replaces a job that has changed', jobs.kept[0] === 1 && jobs.kept[1] === 'Changed here' && jobs.listed === 3);

/** Shape filters a mouse cannot get to, because they lie past the edge. */
const hiddenFilters = (p) => p.$$eval('.chip', (all) => all.filter((b) => b.getBoundingClientRect().right > innerWidth).map((b) => `out of reach: ${b.textContent}`));

// --- screen sizes --------------------------------------------------------
for (const [name, width, height] of [['small phone', 360, 640], ['phone', 390, 844], ['phone on its side', 844, 390], ['tablet', 820, 1180], ['laptop', 1366, 768], ['desktop', 1920, 1080], ['large screen', 2560, 1440]]) {
  await page.setViewportSize({ width, height });
  const bad = [];
  for (const screen of ['shapes', 'part', 'job', 'mark', 'output', 'report', 'settings', 'shop']) {
    await open(screen);
    bad.push(...await page.evaluate((s) => {
      const out = document.documentElement.scrollWidth > innerWidth ? [`${s} is too wide`] : [];
      for (const el of document.querySelectorAll('button, .btn, select, #main input[type="text"], [data-job], #nav a, #top a')) {
        const r = (el.closest('.field') || el).getBoundingClientRect();
        if (r.width && (r.height < 43.5 || r.right > innerWidth + 1) && !el.closest('.chips')) out.push(`${s}: ${el.textContent.trim().slice(0, 20)} ${Math.round(r.width)}×${Math.round(r.height)}`);
      }
      return out;
    }, screen));
  }
  await open('shapes');
  bad.push(...await hiddenFilters(page));
  check(`every screen fits a ${name} with full-size controls`, bad.length === 0, bad.slice(0, 4).join(' | '));
}
{
  const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const p = await phone.newPage();
  await p.goto(page.url().split('#')[0]);
  await p.waitForSelector('.chip');
  const row = await p.$eval('.chips', (el) => { el.scrollLeft = 9999; return { tall: el.clientHeight, end: el.lastElementChild.getBoundingClientRect().right }; });
  check('the shape filters stay in one row to swipe on a phone', row.tall < 80 && row.end <= 390, JSON.stringify(row));
  await phone.close();
}
await page.setViewportSize({ width: 1920, height: 1080 });
await open('part');
check('a wide screen shows the flat pattern beside the part', (await colours('#drawing')) > 12 && (await colours('#flat')) > 3);
await shot('09-wide');

// --- joints and shop tables ----------------------------------------------
await page.setViewportSize({ width: 390, height: 844 });
await open('shapes');
await page.click('.tile[data-value="elbow-90"]');
await settle();
const blank = () => page.evaluate(() => document.querySelector('#facts, .facts')?.innerText || '');
const netBlank = await blank();
await press('part.tab', 'joints');
await page.selectOption('.fields .field:has-text("Cheek seams") select', 'pittsburgh');
check('a joint with no usual size asks for its size', await page.isVisible('.keys'));
await page.keyboard.type('24');
await press('part.next');
await page.keyboard.type('8');
await page.keyboard.press('Enter');
check('joint allowances make the blank bigger', netBlank !== '' && (await blank()) !== netBlank, await blank());
await open('shop');
await page.fill('[data-shop="joints.seam.lap.size"]', '1 1/2 in');
await page.press('[data-shop="joints.seam.lap.size"]', 'Tab');
await settle();
check('a usual joint size can be typed in another unit', (await page.inputValue('[data-shop="joints.seam.lap.size"]')) === '38.1');
await page.fill('[data-shop="materials.0.density"]', 'heavy');
await page.press('[data-shop="materials.0.density"]', 'Tab');
await settle();
check('a density that is not a number is refused', (await page.inputValue('[data-shop="materials.0.density"]')) === '7850');
await press('shop.remove', 'materials.1');
await settle();
const without = await page.inputValue('[data-shop="materials.1.name"]');
await page.click('#toast button');
await settle();
check('a removed metal comes back with Undo', without !== 'Galvanised steel' && (await page.inputValue('[data-shop="materials.1.name"]')) === 'Galvanised steel');

// --- typing in any unit, recent jobs, 3D files -----------------------------
const heightOf = async () => (await stored()).params.height;
await open('shapes');
await page.click('.tile[data-value="rc-concentric"]');
await settle();
const typeHeight = async (text) => {
  await page.click('.fields [data-value="height"]');
  await page.keyboard.type(text);
  await page.keyboard.press('Enter');
  await settle();
  return heightOf();
};
check('sizes can be typed in another unit, or with a decimal comma', (await typeHeight('60 cm')) === 600 && Math.abs(await typeHeight('2 3/8"') - 60.325) < 1e-6 && (await typeHeight('812,5')) === 812.5);
await open('settings');
await press('settings.length', 'in');
await open('part');
await page.click('.fields [data-value="height"]');
for (const k of ['2', '3']) await press('part.key', k);
for (const k of ['+f0.5', '+f0.125']) await press('part.key', k);
check('inches have fraction keys', /^23 5\/8/.test(await page.innerText('#reading')) && Math.abs(await heightOf() - 23.625 * 25.4) < 1e-6, await page.innerText('#reading'));
await press('part.done');
await open('settings');
await press('settings.length', 'mm');
await open('shapes');
await settle(300);
const recentJob = await page.getAttribute('.jobcard', 'data-value');
await page.click('.jobcard');
await settle(300);
check('a recent job opens from the Shapes screen', !!recentJob && (await stored()).jobId === recentJob && page.url().endsWith('#job'));
await page.setInputFiles('#jobFile', { name: 'backup.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ format: 'fabrication-backup', version: 1, settings: { shop: { materials: [{ id: 'x', name: 'Weathering steel', density: 7850, gauge: '' }] } }, jobs: [] })) });
await settle(300);
const asked = await page.isVisible('#fromBackup');
await press('job.tables', 'theirs');
await settle(300);
await open('shop');
check("a backup's shop tables are used only after a yes", asked && (await page.inputValue('[data-shop="materials.0.name"]')) === 'Weathering steel');
await press('shop.reset');
await settle();

// --- the shop's own duct thicknesses ---------------------------------------
await open('shapes');
await page.click('.tile[data-value="duct-halves"]');
await page.click('.tabs [data-value="metal"]');
const offered = () => page.locator('.fields .note').allInnerTexts();
const before = (await offered()).length;
await open('shop');
await press('shop.add', 'ducts');
await settle();
for (const [key, value] of [['size', '750'], ['pressure', '500'], ['thickness', '0.7']]) {
  await page.fill(`[data-shop="ducts.0.${key}"]`, value);
  await page.press(`[data-shop="ducts.0.${key}"]`, 'Tab');
  await settle();
}
await open('part');
await page.click('.tabs [data-value="metal"]');
const row = await offered();
await page.click('text=Use 0.7 mm');
const used = (await stored()).params.thickness;
await page.click('.fields [data-value="ductPressure"]');
await page.keyboard.type('900');
await page.keyboard.press('Enter');
await settle();
check('the Metal tab offers the thickness from the shop\'s own duct table', before === 0 && /750 mm and 500 Pa/.test(row[0]) && used === 0.7, row[0]);
check('and says so when no row covers the pressure', /No row covers/.test((await offered())[0]), (await offered())[0]);
await open('shop');
await press('shop.reset');
await settle();

// --- every shape, on a phone, to a first pattern --------------------------
/** Share the work between browsers with their own storage, which run at the same time. */
async function together(jobs, viewport, run) {
  await Promise.all(jobs.map(async (job) => {
    const own = await browser.newContext({ viewport, serviceWorkers: 'block' });
    const p = await own.newPage();
    p.on('pageerror', (e) => errors.push(e.message));
    p.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    await p.goto(base);
    await p.waitForSelector('.tile');
    await run(job, p);
    await own.close();
  }));
}
await open('shapes');
const everyShape = await page.$$eval('.tile', (els) => els.map((el) => el.dataset.value));
const stuck = [];
await together([0, 1, 2, 3].map((k) => everyShape.filter((_, i) => i % 4 === k)), { width: 390, height: 844 }, async (ids, p) => {
  for (const id of ids) {
    await open('shapes', p);
    await p.click(`.tile[data-value="${id}"]`);           // 1: the shape
    await p.click('.views [data-value="flat"]');            // 2: its flat pattern
    await settle(60, p);
    if (await colours('#drawing', p) < 3) stuck.push(`${id}: no pattern`);
    if (await p.isVisible('.problem')) stuck.push(`${id}: ${await p.innerText('.problem')}`);
    await p.click('.finish [href="#mark"]');               // 3: marking it out
    await p.waitForSelector('#next', { timeout: 5000 }).catch(() => stuck.push(`${id}: no marking steps`));
  }
});
check(`all ${everyShape.length} shapes reach a pattern and marking steps in three taps on a phone`, everyShape.length > 50 && stuck.length === 0, stuck.slice(0, 5).join(' | '));

// --- accessibility -------------------------------------------------------
const axe = await readFile(require.resolve('axe-core/axe.min.js'), 'utf8');
await together(['light', 'blue', 'dark'], { width: 390, height: 844 }, async (look, p) => {
  await open('settings', p);
  await press('settings.look', look, p);
  await open('shapes', p);
  await p.click('.tile[data-value="rc-concentric"]');
  await press('part.job', undefined, p); // so the job screen has a part on it
  // A message is measured too faint while it fades out.
  await p.waitForSelector('#toast', { state: 'visible' });
  await p.waitForSelector('#toast', { state: 'hidden' });
  const bad = [];
  for (const [width, height] of [[390, 844], [1440, 900]]) {
    await p.setViewportSize({ width, height });
    for (const screen of ['shapes', 'part', 'keypad', 'job', 'mark', 'output', 'report', 'settings', 'shop']) {
      await open(screen === 'keypad' ? 'part' : screen, p);
      if (screen === 'keypad') { await p.click('.fields [data-do="part.edit"]'); await settle(150, p); }
      await p.evaluate(axe);
      bad.push(...await p.evaluate(async (s) => (await window.axe.run(document)).violations.map((v) => `${s}: ${v.id} ${v.nodes[0].target.join(' ')}`), screen));
      if (screen === 'keypad') await p.keyboard.press('Escape');
    }
  }
  check(`accessibility checks find nothing wrong in the ${look} look`, bad.length === 0, [...new Set(bad)].slice(0, 6).join(' | '));
});

// --- languages ------------------------------------------------------------
await together([['es', 'Ajustes'], ['hi', 'सेटिंग्स'], ['zh', '设置'], ['ja', '設定']], { width: 360, height: 740 }, async ([lang, word], p) => {
  await open('settings', p);
  await press('settings.language', lang, p);
  await p.waitForFunction((l) => document.documentElement.lang.startsWith(l), lang);
  await settle(150, p);
  const said = await p.textContent('h1');
  const warned = (await p.locator('#unchecked a[href*="/issues/new"]').count()) === 1;
  const left = new Set();
  const wide = [];
  const look = async (where) => {
    (await p.evaluate(async () => [...(await import('/src/i18n/index.js')).missing])).forEach((s) => left.add(s));
    if (await p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)) wide.push(where);
  };
  for (const id of ['rc-concentric', 'miter-90-4']) {
    await open('shapes', p);
    await look('shapes');
    await p.click(`.tile[data-value="${id}"]`);
    await settle(150, p);
    for (const tab of await p.$$eval('.tabs button', (all) => all.map((b) => b.dataset.value))) {
      await p.click(`.tabs [data-value="${tab}"]`);
      await look(`part ${tab}`);
    }
    await p.click('.tabs button');
    await p.click('.fields [data-do="part.edit"]');
    await look('keypad');
    await p.keyboard.press('Escape');
    for (const screen of ['job', 'mark', 'output', 'report', 'settings', 'shop']) { await open(screen, p); await look(screen); }
  }
  check(`${lang}: the app is translated`, said === word, said);
  check(`${lang}: Settings says it awaits a native speaker's check`, warned);
  check(`${lang}: no text on the screens is left in English`, left.size === 0, [...left].slice(0, 12).join(' | '));
  await open('shapes', p);
  const far = [];
  for (const width of [360, 960, 1366, 1920]) { await p.setViewportSize({ width, height: 900 }); far.push(...await hiddenFilters(p)); }
  check(`${lang}: a mouse reaches every shape filter at every width`, far.length === 0, far.join(' | '));
  check(`${lang}: every screen fits a small phone`, wide.length === 0, wide.join(', '));
});
await open('settings');
await press('settings.language', 'ja');
await settle(400);
await press('settings.language', 'en');
await settle();
await page.setViewportSize({ width: 1440, height: 900 });
check('a language can be changed back to English', (await page.textContent('h1')) === 'Settings');

// --- offline -------------------------------------------------------------
await settle(600);
check('service worker registers', await page.evaluate(() => Promise.race([navigator.serviceWorker.ready.then(() => true), new Promise((r) => { setTimeout(r, 10000, false); })])));
await context.setOffline(true);
const off = await context.newPage();
let offlineOk;
try {
  await off.goto(`${base}#part`, { waitUntil: 'domcontentloaded', timeout: 15000 });
  await settle(700, off);
  offlineOk = (await colours('#drawing', off)) > 12;
} catch { offlineOk = false; }
check('the app still works with the network off', offlineOk);
const help = await context.newPage();
let helpOk;
try {
  await help.goto(`${base}help/first-part/`);
  await help.locator('main img').first().scrollIntoViewIfNeeded();
  await help.waitForFunction(() => { const i = document.querySelector('main img'); return i.complete && i.naturalWidth > 0; }, null, { timeout: 5000 });
  await help.fill('#q', 'kerf');
  await help.locator('#hits a').first().waitFor({ timeout: 5000 });
  helpOk = (await help.textContent('h1')) === 'Make your first part';
} catch { helpOk = false; }
check('the help opens, shows pictures and searches with the network off', helpOk);
await help.close();
await off.close().catch(() => {});
await context.setOffline(false);

check('no console errors during the whole run', errors.length === 0, errors.slice(0, 3).join(' | '));

await writeFile(join(outDir, 'results.json'), JSON.stringify(results, null, 2));
await browser.close();
server.close();

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} end-to-end checks passed`);
if (failed.length) { console.error('FAILED:', failed.map((f) => f.name).join(', ')); process.exit(1); }
