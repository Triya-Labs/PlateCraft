/**
 * Checks a deployed copy of the app against this checkout: every built file is
 * served unchanged, the headers from _headers are in force, and plain http is
 * sent to https (the app cannot install or work offline without it).
 *
 * Run with: npm run check:live -- https://platecraft.openengtools.com
 * Check out the deployed commit first, or the files will rightly differ.
 */

import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const site = (process.argv[2] || 'https://platecraft.openengtools.com').replace(/\/+$/, '');
const problems = [];
const fail = (msg) => { problems.push(msg); console.error(`FAIL ${msg}`); };

execFileSync(process.execPath, [join(root, 'tools/build.mjs')], { stdio: 'inherit' });
const dist = join(root, 'dist');
const walk = (dir) => readdirSync(dir).flatMap((name) => {
  const p = join(dir, name);
  return statSync(p).isDirectory() ? walk(p) : [p];
});

/** Response headers each path must carry, read from the rules in _headers. */
function expectedHeaders(path) {
  const out = {};
  let applies = false;
  for (const line of readFileSync(join(dist, '_headers'), 'utf8').split(/\r?\n/)) {
    if (!line.trim() || line.startsWith('#')) continue;
    if (!/^\s/.test(line)) {
      const rule = line.trim();
      applies = rule.endsWith('*') ? path.startsWith(rule.slice(0, -1)) : rule === path;
    } else if (applies) {
      const i = line.indexOf(':');
      out[line.slice(0, i).trim().toLowerCase()] = line.slice(i + 1).trim();
    }
  }
  return out;
}

const files = walk(dist).filter((f) => !f.endsWith('_headers'));
for (const file of files) {
  const rel = relative(dist, file).split(sep).join('/');
  const path = rel === 'index.html' ? '/' : `/${rel}`;
  let res;
  try { res = await fetch(site + path, { cache: 'no-store' }); } catch (e) {
    fail(`${path}: ${e.cause?.code || e.message}`);
    continue;
  }
  if (!res.ok) { fail(`${path}: HTTP ${res.status}`); continue; }
  if (!Buffer.from(await res.arrayBuffer()).equals(readFileSync(file))) fail(`${path}: differs from this checkout`);
  for (const [name, value] of Object.entries(expectedHeaders(path))) {
    const got = res.headers.get(name);
    if (got !== value) fail(`${path}: ${name} is ${got ?? 'missing'}`);
  }
}

if (site.startsWith('https:')) {
  try {
    const res = await fetch(`${site.replace('https:', 'http:')}/`, { redirect: 'manual' });
    if (!res.headers.get('location')?.startsWith('https:')) fail('http is not redirected to https');
  } catch (e) { fail(`http: ${e.cause?.code || e.message}`); }
}

console.log(problems.length ? `${problems.length} problems at ${site}` : `${files.length} files and their headers are right at ${site}`);
process.exitCode = problems.length ? 1 : 0;
