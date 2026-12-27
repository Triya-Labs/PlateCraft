import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { renderHelp, helpUrls } from '../tools/make-help.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const { files, missing, shots } = renderHelp();
const pages = [...files].filter(([f]) => f.endsWith('.html'));

test('the help pages match their source and the numbers the engine gives', () => {
  execFileSync(process.execPath, [join(root, 'tools/make-help.mjs'), '--check'], { stdio: 'pipe' });
});

test('every screenshot has a phone and a laptop version, and none is left over', () => {
  assert.deepEqual(missing, []);
  const used = new Set(shots.flatMap((id) => [`${id}-phone.webp`, `${id}-wide.webp`]));
  assert.deepEqual(readdirSync(join(root, 'help/img')).filter((f) => !used.has(f)), []);
});

test('every link, anchor and picture in the help leads somewhere', () => {
  const ids = new Map(pages.map(([f, html]) => [`/help/${f.replace(/index\.html$/, '')}`, new Set([...html.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]))]));
  for (const [file, html] of pages) {
    const here = new URL(`http://x/help/${file.replace(/index\.html$/, '')}`);
    for (const [, href] of html.matchAll(/(?:href|src|srcset)="([^"]+)"/g)) {
      const u = new URL(href, here);
      assert.equal(u.host, 'x', `${file} loads or links outside the site: ${href}`);
      if (ids.has(u.pathname)) {
        if (u.hash) assert.ok(ids.get(u.pathname).has(u.hash.slice(1)), `${file}: no section ${href}`);
      } else assert.ok(existsSync(join(root, u.pathname)), `${file}: ${href} does not exist`);
    }
    assert.ok(/<img(?![^>]*alt="[^"]+")/.test(html) === false, `${file}: a picture has no description`);
  }
});

test('the whole help is kept for offline use', () => {
  const sw = readFileSync(join(root, 'sw.js'), 'utf8');
  for (const u of helpUrls()) assert.ok(sw.includes(`'./${u}'`), `${u} is not in the service worker`);
});
