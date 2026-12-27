/**
 * Browser download helpers.
 * @module export/download
 */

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
  const s = (x) => (x.kind === 'circle' ? `D${round(x.d)}` : x.kind === 'ellipse' ? `E${round(x.dx)}x${round(x.dy)}` : `${round(x.x)}x${round(x.y)}`);
  return `duct-${s(p.base)}-to-${s(p.top)}-H${round(p.height)}`;
}
const round = (v) => Math.round(Number(v) || 0);
