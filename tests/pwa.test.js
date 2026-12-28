import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(root, p), 'utf8');

function walk(dir, out = []) {
  for (const name of readdirSync(join(root, dir))) {
    const rel = `${dir}/${name}`;
    if (statSync(join(root, rel)).isDirectory()) walk(rel, out);
    else out.push(rel);
  }
  return out;
}

test('the service worker precaches every source file', () => {
  const sw = read('sw.js');
  const entries = [...sw.slice(0, sw.indexOf('];')).matchAll(/'\.\/([^']+)'/g)].map((m) => m[1]);
  const listed = new Set(entries);
  assert.equal(entries.length, listed.size, 'a file listed twice makes the whole offline install fail');
  for (const f of walk('src')) {
    assert.ok(listed.has(f), `${f} is missing from the service worker shell list`);
  }
  for (const f of listed) {
    if (f === '') continue;
    assert.ok(existsSync(join(root, f)), `service worker lists ${f}, which does not exist`);
  }
});

test('the manifest is valid and its icons exist', () => {
  const m = JSON.parse(read('manifest.webmanifest'));
  for (const key of ['name', 'short_name', 'start_url', 'display', 'icons', 'theme_color', 'background_color']) {
    assert.ok(m[key], `manifest is missing ${key}`);
  }
  assert.ok(m.icons.length >= 3);
  for (const icon of m.icons) assert.ok(existsSync(join(root, icon.src)), `missing icon ${icon.src}`);
  assert.ok(m.icons.some((i) => i.purpose === 'maskable'), 'a maskable icon is needed for Android');
  assert.ok(m.icons.some((i) => i.sizes === '512x512'));
});

test('index.html only references files that exist', () => {
  const html = read('index.html');
  const refs = [...html.matchAll(/(?:href|src)="([^"#:]+)"/g)].map((x) => x[1]);
  assert.ok(refs.length > 3);
  for (const r of refs.filter((x) => x !== 'help/')) assert.ok(existsSync(join(root, r)), `index.html references missing ${r}`);
  assert.ok(html.includes('type="module"'), 'the app is loaded as an ES module');
  assert.ok(html.includes('data-theme="light"'), 'light theme is the default');
});

// Outbound links the user may follow. They are never fetched by the app.
const LINKS = ['https://openengtools.com', 'https://github.com/Triya-Labs/PlateCraft'];

test('nothing loads from the network — the app has no runtime dependencies', () => {
  const files = [...walk('src'), 'index.html', 'sw.js'];
  for (const f of files) {
    const text = read(f);
    const hits = [...text.matchAll(/https?:\/\/[^\s"'`)]+/g)].map((m) => m[0])
      .filter((u) => !u.startsWith('http://www.w3.org/'))    // SVG/XML namespaces are not fetched
      .filter((u) => !LINKS.some((l) => u.startsWith(l)));
    assert.deepEqual(hits, [], `${f} references remote resources: ${hits.join(', ')}`);
  }
  // The allowed links appear only as plain hyperlinks (or in the module that builds them).
  const html = read('index.html');
  for (const m of html.matchAll(/(\w+)="(https?:[^"]+)"/g)) assert.equal(m[1], 'href', `index.html loads ${m[2]} via ${m[1]}`);
  for (const f of walk('src')) {
    if (f === 'src/ui/about.js' || !f.endsWith('.js')) continue;
    assert.ok(!LINKS.some((l) => read(f).includes(l)), `${f} hard-codes an outbound link; import it from ui/about.js`);
  }
  assert.ok(!/\bfetch\(|importScripts\(/.test(read('src/ui/about.js')));
});

test('homepage and issue-report links are in the top bar, and the repository is in About', () => {
  const html = read('index.html');
  assert.ok(/id="lnkHome"[^>]+href="https:\/\/openengtools\.com"/.test(html), 'header homepage button');
  assert.ok(/id="lnkHelp" href="help\/" target="_blank"/.test(html), 'help opens in a new tab');
  assert.ok(/id="lnkIssue"[^>]+href="https:\/\/github\.com\/Triya-Labs\/PlateCraft\/issues\/new"/.test(html), 'header issue button');
  assert.ok(/id="lnkRepo" href="\$\{REPO_URL\}"/.test(read('src/ui/settingsScreen.js')), 'repository link in About');
  for (const m of html.matchAll(/<a [^>]*target="_blank"[^>]*>/g)) assert.ok(/rel="noopener"/.test(m[0]), `${m[0]} needs rel=noopener`);
});

test('the pre-filled issue carries the version and the job, and stays a valid length', async () => {
  const { issueUrl, APP_VERSION } = await import('../src/ui/about.js');
  const pkg = JSON.parse(read('package.json'));
  assert.equal(APP_VERSION, pkg.version, 'about.js and package.json agree on the version');
  const job = 'https://ducts.example/#j=abc123';
  const u = new URL(issueUrl({ mode: 'miter', jobUrl: job, userAgent: 'test' }));
  assert.equal(u.origin + u.pathname, 'https://github.com/Triya-Labs/PlateCraft/issues/new');
  const body = u.searchParams.get('body');
  assert.ok(body.includes(APP_VERSION) && body.includes(job) && body.includes('Miter bend'));
  assert.ok(u.searchParams.get('title').startsWith('[Miter bend]'));
  const huge = issueUrl({ mode: 'transition', jobUrl: `https://x/#j=${'A'.repeat(20000)}` });
  assert.ok(huge.length < 7000, 'an over-long job is not linked');
  assert.ok(new URL(huge).searchParams.get('body').includes('attach the saved job'));
});

test('the Cloudflare build ships the shell and stamps the service worker', async () => {
  const { execFileSync } = await import('node:child_process');
  execFileSync(process.execPath, [join(root, 'tools/build.mjs')], { stdio: 'pipe' });
  const dist = (p) => join(root, 'dist', p);
  for (const f of ['index.html', 'manifest.webmanifest', 'sw.js', '_headers', 'src/app.js', 'assets/icons/icon-512.png']) {
    assert.ok(existsSync(dist(f)), `dist/${f} missing`);
  }
  for (const f of ['tests', 'docs', 'tools', 'legacy', 'package.json', 'node_modules']) assert.ok(!existsSync(dist(f)), `dist/${f} should not ship`);
  const sw = readFileSync(dist('sw.js'), 'utf8');
  const v = /const CACHE_VERSION = '([^']+)'/.exec(sw)[1];
  assert.match(v, /^platecraft-\d+\.\d+\.\d+-[0-9a-f]{10}$/, 'cache name carries version and content hash');
  for (const m of sw.matchAll(/'\.\/([^']+)'/g)) if (m[1]) assert.ok(existsSync(dist(m[1])), `precached ${m[1]} missing from dist`);
  const headers = readFileSync(dist('_headers'), 'utf8');
  assert.ok(/\/sw\.js\s*\n\s*Cache-Control: no-cache/.test(headers), 'service worker is never cached');
  assert.ok(/Content-Security-Policy: default-src 'self'/.test(headers));
  // Same input, same stamp: a redeploy of unchanged files does not force an update.
  execFileSync(process.execPath, [join(root, 'tools/build.mjs')], { stdio: 'pipe' });
  assert.ok(readFileSync(dist('sw.js'), 'utf8').includes(v));
  const toml = read('wrangler.toml');
  assert.ok(/\[assets\]\s*directory\s*=\s*"\.\/dist"/.test(toml), 'wrangler deploy uploads dist');
  assert.ok(/\[build\]\s*command\s*=\s*"npm run build"/.test(toml), 'wrangler deploy builds first');
  assert.ok(!/pages_build_output_dir/.test(toml), 'a Pages setting makes wrangler deploy fail');
});

test('every module has a docblock and no leftover debugging', () => {
  for (const f of walk('src')) {
    if (!f.endsWith('.js')) continue;
    const text = read(f);
    assert.ok(/^\/\*\*/m.test(text), `${f} has no module docblock`);
    assert.ok(!/console\.log\(/.test(text), `${f} still logs to the console`);
    assert.ok(!/\bdebugger\b/.test(text), `${f} contains a debugger statement`);
  }
});

test('the legacy single-file prototype is kept for reference', () => {
  assert.ok(existsSync(join(root, 'legacy/duct-transitions_v0.html')));
});

test('all core modules are importable in isolation', async () => {
  for (const f of walk('src')) {
    if (!f.endsWith('.js')) continue;
    if (f.startsWith('src/ui/') || f === 'src/app.js' || f === 'src/export/download.js') continue; // need a DOM
    const mod = await import(new URL(`../${f}`, import.meta.url));
    assert.ok(Object.keys(mod).length > 0, `${f} exports nothing`);
  }
});
