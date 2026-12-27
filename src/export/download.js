/**
 * Browser download helpers.
 * @module export/download
 */

import { kindOf } from '../parts/index.js';

export function downloadBlob(data, filename, mime) {
  const blob = data instanceof Blob ? data : new Blob([data], { type: mime || 'application/octet-stream' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export const downloadText = (text, filename, mime = 'text/plain;charset=utf-8') => downloadBlob(text, filename, mime);

/** Slug used for generated file names. */
export function fileStem(model) {
  const p = model.params;
  if (model.kind === 'miter') {
    const m = model.m;
    const size = m.section === 'circle' ? `D${round(m.d)}` : `${round(m.w)}x${round(m.h)}`;
    return `miter-${size}-R${round(m.radius)}-${round(m.angle)}deg-${m.pieces}pc`;
  }
  if (p.mode && p.mode !== 'transition') {
    // Its first sizes, so that a small and a large cylinder do not share a file name.
    const def = kindOf(p), own = p[p.mode] || {};
    const sizes = (def.required || []).filter((k) => typeof own[k] === 'number').slice(0, 4).map((k) => round(own[k]));
    return [slug(def.name(p)) || p.mode, sizes.join('x')].filter(Boolean).join('-');
  }
  const s = (x) => (x.kind === 'circle' ? `D${round(x.d)}` : x.kind === 'ellipse' ? `E${round(x.dx)}x${round(x.dy)}` : `${round(x.x)}x${round(x.y)}`);
  return `duct-${s(p.base)}-to-${s(p.top)}-H${round(p.height)}`;
}
/** A part's title as a file name that every system accepts. */
const slug = (t) => t.replace(/Ø\s*/g, 'D').replace(/°/g, 'deg').replace(/×/g, 'x').normalize('NFKD').replace(/[^\w.]+/g, '-').replace(/^[-.]+|[-.]+$/g, '').slice(0, 80);
const round = (v) => Math.round(Number(v) || 0);
