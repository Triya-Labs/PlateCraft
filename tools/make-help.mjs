/**
 * Builds the help pages in help/ from docs/help/. See docs/help/README.md.
 * `--check` writes nothing and exits with an error if help/ is out of date.
 */

import { readFileSync, writeFileSync, readdirSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { figure } from './help/figures.mjs';
import { VALUES } from './help/values.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = join(root, 'docs/help');
const slugify = (s) => s.toLowerCase().replace(/<[^>]+>/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const strip = (s) => s.replace(/<svg[\s\S]*?<\/svg>/g, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
const attr = (s) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

/** Width and height from a WebP file made by the screenshot script. */
export function webpSize(buf) {
  const type = buf.toString('latin1', 12, 16);
  if (type === 'VP8X') return [1 + buf.readUIntLE(24, 3), 1 + buf.readUIntLE(27, 3)];
  if (type === 'VP8L') { const b = buf.readUInt32LE(21); return [1 + (b & 0x3fff), 1 + ((b >> 14) & 0x3fff)]; }
  return [buf.readUInt16LE(26) & 0x3fff, buf.readUInt16LE(28) & 0x3fff];
}

function readPage(file) {
  const raw = readFileSync(join(src, file), 'utf8');
  const cut = raw.indexOf('\n\n');
  const page = Object.fromEntries(raw.slice(0, cut).split('\n').map((l) => [l.slice(0, l.indexOf(':')), l.slice(l.indexOf(':') + 1).trim()]));
  page.slug = file === 'index.html' ? '' : file.replace(/\.html$/, '');
  page.order = Number(page.order);
  page.body = raw.slice(cut + 2).trim();
  return page;
}

/** @returns {{files: Map<string,string>, missing: string[], shots: string[]}} */
export function renderHelp() {
  const pages = readdirSync(src).filter((f) => f.endsWith('.html')).map(readPage).sort((a, b) => a.order - b.order);
  const missing = new Set(), shots = new Set();
  const files = new Map();
  const index = [];

  pages.forEach((page, i) => {
    const up = page.slug ? '../' : '';
    const shot = (id, alt, caption) => {
      shots.add(id);
      const img = (size) => {
        const path = `help/img/${id}-${size}.webp`;
        if (!existsSync(join(root, path))) { missing.add(path); return null; }
        const [w, h] = webpSize(readFileSync(join(root, path)));
        return { src: `${up}img/${id}-${size}.webp`, w: Math.round(w / 2), h: Math.round(h / 2) };
      };
      const phone = img('phone'), wide = img('wide');
      if (!phone || !wide) return '';
      return `<figure class="shot"><picture><source media="(max-width: 699px)" srcset="${phone.src}" width="${phone.w}" height="${phone.h}">`
        + `<img src="${wide.src}" width="${wide.w}" height="${wide.h}" alt="${attr(alt)}" loading="lazy"></picture><figcaption>${caption}</figcaption></figure>`;
    };
    const heads = [];
    const body = page.body
      .replace(/\{\{(shot|fig) ([\w-]+) \| ([^|]+) \| ([^}]+)\}\}/g, (_, kind, id, alt, cap) => (kind === 'shot'
        ? shot(id, alt.trim(), cap.trim())
        : `<figure><div class="scroll">${figure(id, attr(alt.trim()))}</div><figcaption>${cap.trim()}</figcaption></figure>`))
      .replace(/\{\{v (\w+)\}\}/g, (_, k) => { if (!(k in VALUES)) throw new Error(`no value ${k}`); return VALUES[k]; })
      .replace(/<table/g, '<div class="scroll" tabindex="0"><table').replace(/<\/table>/g, '</table></div>')
      .replace(/<h2(?: id="([^"]+)")?>(.*?)<\/h2>/g, (_, id, t) => { const h = id || slugify(t); heads.push([h, strip(t)]); return `<h2 id="${h}">${t}</h2>`; });
    if (/\{\{/.test(body)) throw new Error(`${page.title}: unknown {{…}} mark`);

    // Search entries: the page itself, then each section with its own words.
    const parts = body.split(/<h2 id="([^"]+)">.*?<\/h2>/);
    index.push([page.slug ? `${page.slug}/` : '', page.title, '', strip(`${page.lead} ${parts[0]}`)]);
    for (let k = 1; k < parts.length; k += 2) index.push([`${page.slug ? `${page.slug}/` : ''}#${parts[k]}`, page.title, heads.find((h) => h[0] === parts[k])[1], strip(parts[k + 1])]);

    const href = (p) => (p.slug ? `${up}${p.slug}/` : up || './');
    const groups = [...new Set(pages.map((p) => p.group))];
    const nav = groups.map((g) => `<h2>${g}</h2><ul>${pages.filter((p) => p.group === g)
      .map((p) => `<li><a href="${href(p)}"${p === page ? ' aria-current="page"' : ''}>${p.nav}</a></li>`).join('')}</ul>`).join('');
    const prev = pages[i - 1], next = pages[i + 1];
    const toc = heads.length > 1 ? `<aside class="toc"><p>On this page</p><ul>${heads.map(([h, t]) => `<li><a href="#${h}">${t}</a></li>`).join('')}</ul></aside>` : '';
    files.set(`${page.slug ? `${page.slug}/` : ''}index.html`, `<!DOCTYPE html>
<html lang="en" data-theme="light">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${page.slug ? `${page.title} · PlateCraft help` : page.title}</title>
<meta name="description" content="${attr(strip(page.lead))}">
<link rel="icon" href="${up}../assets/icons/icon.svg" type="image/svg+xml">
<link rel="stylesheet" href="${up}help.css">
<script src="${up}help.js"></script>
</head>
<body data-root="${up || './'}">
<a class="skip" href="#main">Skip to the text</a>
<header class="bar"><a class="name" href="${up || './'}">PlateCraft <span>help</span></a><a class="open" href="${up}../">Open the app</a></header>
<div class="frame">
<details class="menu" open><summary>Contents and search</summary><div class="menu-in">
<div class="find"><label for="q">Search the help</label><input id="q" type="search" autocomplete="off" placeholder="Kerf, seam, cone…"><div id="hits" role="status"></div></div>
<nav aria-label="Help pages">${nav}</nav></div></details>
<main id="main"><h1>${page.title}</h1><p class="lead">${page.lead}</p>
${body}
<div class="turn">${prev ? `<a href="${href(prev)}"><small>Back</small>${prev.nav}</a>` : '<span></span>'}${next ? `<a class="next" href="${href(next)}"><small>Next</small>${next.nav}</a>` : ''}</div>
</main>${toc}
</div>
</body>
</html>
`);
  });
  files.set('search.js', `/** Search index of the help, written by tools/make-help.mjs. */\nwindow.HELP_INDEX = ${JSON.stringify(index)};\n`);
  return { files, missing: [...missing], shots: [...shots] };
}

/** Help files the service worker keeps for offline use, as addresses under the site root. */
export function helpUrls() {
  const { files } = renderHelp();
  const pages = [...files.keys()].filter((f) => f.endsWith('index.html')).map((f) => `help/${f.replace(/index\.html$/, '')}`);
  const img = join(root, 'help/img');
  const images = existsSync(img) ? readdirSync(img).sort().map((f) => `help/img/${f}`) : [];
  return [...pages, 'help/help.css', 'help/help.js', 'help/search.js', ...images];
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { files, missing } = renderHelp();
  const swPath = join(root, 'sw.js');
  const sw = readFileSync(swPath, 'utf8');
  const list = `const HELP = [\n${helpUrls().map((u) => `  './${u}',`).join('\n')}\n];`;
  const swNew = sw.replace(/const HELP = \[[\s\S]*?\];/, list);
  if (!sw.includes('const HELP = [')) throw new Error('sw.js has no HELP list');
  const stale = swNew !== sw ? ['sw.js'] : [];
  for (const [f, text] of files) {
    const path = join(root, 'help', f);
    if (existsSync(path) && readFileSync(path, 'utf8') === text) continue;
    stale.push(`help/${f}`);
    if (!process.argv.includes('--check')) { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, text); }
  }
  if (process.argv.includes('--check')) {
    if (stale.length) { console.error(`Out of date, run npm run help: ${stale.join(', ')}`); process.exit(1); }
  } else {
    writeFileSync(swPath, swNew);
    console.log(`${files.size} help files, ${stale.length} changed`);
  }
  if (missing.length) console.log(`Screenshots not taken yet: ${missing.join(', ')}`);
}
