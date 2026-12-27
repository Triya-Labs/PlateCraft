/**
 * The geometry catalogue: preset cards with live thumbnails generated from the
 * same drawing engine that produces the shop views.
 *
 * @module ui/gallery
 */

import { ALL_PRESETS, PRESET_GROUPS, presetParams } from '../core/presets.js';
import { buildModel } from '../core/model.js';
import { buildViews } from '../draw/views.js';
import { buildMiter } from '../core/miter.js';
import { buildMiterViews } from '../draw/miter.js';
import { renderSVG, PALETTES } from '../render/svg.js';
import { currentTheme } from './theme.js';

/**
 * @param {HTMLElement} host
 * @param {(id:string)=>void} onPick
 */
export function renderGallery(host, onPick) {
  const pal = PALETTES[currentTheme()] || PALETTES.light;
  const html = [];
  for (const group of PRESET_GROUPS) {
    html.push(`<div class="ggroup">${group}</div><div class="gallery">`);
    for (const p of ALL_PRESETS.filter((x) => x.group === group)) {
      html.push(`<article class="gcard" data-id="${p.id}" tabindex="0" role="button">
        <div class="thumb">${thumb(p, pal)}</div>
        <div class="meta"><div class="t">${escape(p.title)}</div><div class="n">${escape(p.note)}</div></div>
      </article>`);
    }
    html.push('</div>');
  }
  host.innerHTML = html.join('');
  const pick = (el) => { const id = el?.dataset?.id; if (id) onPick(id); };
  host.querySelectorAll('.gcard').forEach((el) => {
    el.addEventListener('click', () => pick(el));
    el.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(el); } });
  });
}

const cache = new Map();

function thumb(preset, pal) {
  const key = `${preset.id}:${currentTheme()}`;
  if (cache.has(key)) return cache.get(key);
  let svg;
  try {
    const params = { ...presetParams(preset.id), divisions: 12 };
    const dw = params.mode === 'miter'
      ? buildMiterViews(buildMiter(params), { dims: false, titles: false, section: true })
      : buildViews(buildModel(params), { plan: true, elevation: true, side: false, dims: false, titles: false });
    svg = renderSVG(dw, { palette: pal, background: false, padding: undefined });
  } catch {
    svg = '';
  }
  cache.set(key, svg);
  return svg;
}

export function clearThumbCache() { cache.clear(); }

const escape = (s) => String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
