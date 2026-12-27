/**
 * Renders a Drawing to SVG. Used both for the on-screen viewports and for the
 * downloadable .svg file, so what you see is exactly what you get.
 *
 * Line weights use `vector-effect: non-scaling-stroke`, which keeps them a
 * constant thickness on screen while the pattern zooms — the behaviour you
 * expect from a CAD viewport.
 *
 * @module render/svg
 */

import { bulgeArc } from '../core/flat.js';
import { LAYER_STYLE, arcPoints } from '../draw/drawing.js';

export const PALETTES = {
  light: {
    bg: '#ffffff', paper: '#ffffff',
    cut: '#101418', bend: '#2b7f95', dim: '#b3401f', text: '#1c6b4a',
    note: '#5a6672', center: '#7a5ea8', hidden: '#9aa5b1', seam: '#b3401f',
  },
  blue: {
    bg: '#1d3c9c', paper: '#1d3c9c',
    cut: '#ffffff', bend: '#b9c8f5', dim: '#ffb199', text: '#ffffff',
    note: '#d5defa', center: '#a9d2ff', hidden: '#8fa4e6', seam: '#ff9a7a',
  },
  dark: {
    bg: '#0b0f13', paper: '#0b0f13',
    cut: '#e8eef2', bend: '#4fb3c9', dim: '#e2704b', text: '#6fd39b',
    note: '#8fa0ad', center: '#a98fd6', hidden: '#55606b', seam: '#e2a33b',
  },
};

const DASH = { dashed: '7 4', center: '14 3 3 3' };

/**
 * @param {import('../draw/drawing.js').Drawing} dw
 * @param {Record<string, any>} [opts] {palette, padding, viewBox, background, scaleText}
 * @returns {string} SVG markup
 */
export function renderSVG(dw, opts = {}) {
  const pal = opts.palette || PALETTES.light;
  const b = dw.bounds();
  const pad = opts.padding ?? Math.max(b.w, b.h) * 0.04 + 1;
  const vb = opts.viewBox || [b.minx - pad, -(b.maxy + pad), b.w + pad * 2, b.h + pad * 2];
  const body = dw.prims.map((p) => prim(p, pal)).join('');
  const attrs = opts.responsive === false
    ? `width="${(b.w + pad * 2).toFixed(2)}mm" height="${(b.h + pad * 2).toFixed(2)}mm"`
    : 'width="100%" height="100%" preserveAspectRatio="xMidYMid meet"';
  return `<svg xmlns="http://www.w3.org/2000/svg" ${attrs} viewBox="${vb.map((v) => v.toFixed(3)).join(' ')}" `
    + `font-family="ui-monospace, 'Cascadia Mono', Consolas, monospace">`
    + (opts.background === false ? '' : `<rect x="${vb[0]}" y="${vb[1]}" width="${vb[2]}" height="${vb[3]}" fill="${pal.paper}"/>`)
    + `<g stroke-linecap="round" stroke-linejoin="round">${body}</g></svg>`;
}

/** Screen-space viewBox for a drawing, honouring an aspect ratio. */
export function fitViewBox(dw, aspect, padFrac = 0.06) {
  const b = dw.bounds();
  const pad = Math.max(b.w, b.h) * padFrac + 1;
  let w = b.w + pad * 2, h = b.h + pad * 2;
  const cx = (b.minx + b.maxx) / 2, cy = -(b.miny + b.maxy) / 2;
  if (aspect > 0) {
    if (w / h < aspect) w = h * aspect; else h = w / aspect;
  }
  return [cx - w / 2, cy - h / 2, w, h];
}

const P = (p) => `${p[0].toFixed(3)},${(-p[1]).toFixed(3)}`;

/** Path data for a polyline whose points may carry bulges. */
function polyPath({ pts, closed }) {
  const n = pts.length;
  let d = `M${P(pts[0])}`;
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const a = pts[i], b = pts[(i + 1) % n];
    const arc = bulgeArc(a, b, a[2]);
    // The screen's Y runs down, so anticlockwise is sweep 0.
    if (arc) d += `A${arc.r.toFixed(3)} ${arc.r.toFixed(3)} 0 ${Math.abs(a[2]) > 1 ? 1 : 0} ${a[2] > 0 ? 0 : 1} ${P(b)}`;
    else if (i < n - 1) d += `L${P(b)}`;
  }
  return closed ? `${d}Z` : d;
}

function prim(p, pal) {
  const st = LAYER_STYLE[p.layer] || LAYER_STYLE.CUT;
  const col = pal[st.role] || pal.cut;
  const stroke = `stroke="${col}" stroke-width="${st.width}" vector-effect="non-scaling-stroke" fill="none"`
    + (st.dash ? ` stroke-dasharray="${DASH[st.dash]}"` : '');
  switch (p.t) {
    case 'line':
      return `<path d="M${P(p.a)}L${P(p.b)}" ${stroke}/>`;
    case 'poly':
      return `<path d="${polyPath(p)}" ${stroke}/>`;
    case 'arc':
      return `<path d="M${arcPoints(p.c, p.r, p.a0, p.a1).map(P).join('L')}" ${stroke}/>`;
    case 'circle':
      return `<circle cx="${p.c[0].toFixed(3)}" cy="${(-p.c[1]).toFixed(3)}" r="${p.r.toFixed(3)}" ${stroke}/>`;
    case 'solid':
      return `<path d="M${p.pts.map(P).join('L')}Z" fill="${col}" stroke="none"/>`;
    case 'text': {
      const anchor = p.anchor === 'start' ? 'start' : p.anchor === 'end' ? 'end' : 'middle';
      const rot = -(p.rot || 0);
      const x = p.p[0], y = -p.p[1];
      const tf = rot ? ` transform="rotate(${rot.toFixed(3)} ${x.toFixed(3)} ${y.toFixed(3)})"` : '';
      return `<text x="${x.toFixed(3)}" y="${y.toFixed(3)}" font-size="${p.h.toFixed(3)}" fill="${col}" `
        + `text-anchor="${anchor}"${tf}>${esc(p.s)}</text>`;
    }
    default: return '';
  }
}

const esc = (s) => String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
