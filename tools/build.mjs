/**
 * Copies the deployable app shell into dist/ for static hosting
 * (Cloudflare Pages: build command `npm run build`, output directory `dist`).
 *
 * The app has no compile step; this keeps tests, docs, tools and the legacy
 * prototype out of the published site, and stamps the service worker's cache
 * name with a hash of the shell. Without that stamp an installed copy would
 * keep serving its old cache after a deploy.
 *
 * The build fails if the service worker lists a file the site does not ship,
 * because one missing file makes the whole offline install fail.
 */

import { cpSync, rmSync, mkdirSync, readFileSync, writeFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'dist');

export const SHELL = [
  'index.html',
  'manifest.webmanifest',
  'sw.js',
  '_headers',
  'src',
  'assets/icons',
  'help',
  'assets/fonts',
];

function walk(dir, acc = []) {
  for (const name of readdirSync(dir).sort()) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, acc); else acc.push(p);
  }
  return acc;
}

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
for (const p of SHELL) cpSync(join(root, p), join(out, p), { recursive: true });

// Content hash of everything except the service worker itself.
const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const hash = createHash('sha256');
for (const f of walk(out)) {
  const rel = relative(out, f).split('\\').join('/');
  if (rel === 'sw.js') continue;
  hash.update(rel).update('\0').update(readFileSync(f));
}
const stamp = `platecraft-${version}-${hash.digest('hex').slice(0, 10)}`;

const swPath = join(out, 'sw.js');
const sw = readFileSync(swPath, 'utf8');
const stamped = sw.replace(/const CACHE_VERSION = '[^']*';/, `const CACHE_VERSION = '${stamp}';`);
if (stamped === sw) throw new Error('sw.js: CACHE_VERSION declaration not found');
writeFileSync(swPath, stamped);

const missing = [...stamped.matchAll(/'\.\/([^']+)'/g)].map((m) => m[1])
  .filter((f) => f && !existsSync(join(out, f)));
if (missing.length) throw new Error(`service worker precaches files missing from dist/: ${missing.join(', ')}`);

console.log(`Built ${SHELL.length} entries into dist/ — cache ${stamp}`);
