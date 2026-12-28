/**
 * Piece labels: tag, size, weight and a QR code that opens the exact part on
 * any phone. The code holds the part itself, so nothing is looked up online.
 *
 * @module output/labels
 */

import { PDF, fitText, wrapText } from '../export/pdf.js';
import { qrCode } from '../export/qr.js';
import { flatWeight } from '../core/flat.js';
import { formatter, formatWeight } from '../core/units.js';
import { defaultParams } from '../core/model.js';
import { formatBlank, materialName } from './bom.js';
import { blankOf } from './nest.js';
import { tr } from './tr.js';

export const LABEL_SHEETS = [
  { id: 'a4', name: 'A4, 10 labels of 99 × 57 mm', page: [210, 297], cols: 2, rows: 5, w: 99.1, h: 57, left: 4.65, top: 6, gapX: 2.5 },
  { id: 'letter', name: 'Letter, 10 labels of 4 × 2 in', page: [215.9, 279.4], cols: 2, rows: 5, w: 101.6, h: 50.8, left: 3.97, top: 12.7, gapX: 4.76 },
  { id: 'roll', name: 'Label printer, 100 × 60 mm', page: [100, 60], cols: 1, rows: 1, w: 100, h: 60, left: 0, top: 0, gapX: 0 },
];

const MAX_VERSION = 25;   // denser than this, a phone struggles with a code of this printed size

/**
 * The part without the inputs that only another shape reads, so its code stays
 * small. Every input of the part itself is kept, even one that equals today's
 * default: a sticker must still open the same part after a default changes.
 * Inputs this does not know are kept as well.
 */
export function slimParams(params) {
  const mode = params.mode || 'transition';
  const shared = ['mode', 'thickness', 'density', 'allowance', 'sizeRef', 'bend', mode];
  const drop = mode === 'transition' ? ['miter'] : Object.keys(defaultParams()).filter((k) => !shared.includes(k));
  return Object.fromEntries(Object.entries(params).filter(([k]) => !drop.includes(k)));
}

/** Address that opens a part. `base` is the address of the app. */
export function partURL(base, params) {
  const bytes = new TextEncoder().encode(JSON.stringify(slimParams(params)));
  return `${base}#j=${btoa(String.fromCharCode(...bytes))}`;
}

/**
 * @param {{flat:Record<string, any>, url:string}[]} items
 * @param {{sheet?:string, each?:boolean, skip?:number}} opts each: one label for every piece, not every kind;
 *   skip: places already used on the first sheet
 * @param {{title?:string, units?:Record<string, any>}} [about]
 * @returns {{pdf:PDF, labels:number, uncoded:string[]}} uncoded: pieces whose part is too detailed for a code
 */
export function labelsPDF(items, opts = {}, about = {}) {
  if (!items.length) throw new Error('There are no pieces to label. Check the sizes.');
  const s = LABEL_SHEETS.find((x) => x.id === opts.sheet) || LABEL_SHEETS[0];
  const f = formatter(about.units);
  const pdf = new PDF(tr(`Labels: ${about.title || 'Job'}`));
  const per = s.cols * s.rows, codes = new Map(), uncoded = [];
  let at = Math.min(per - 1, Math.max(0, Math.floor(Number(opts.skip) || 0))), pg = null;
  const total = items.reduce((n, i) => n + (opts.each === false ? 1 : i.flat.qty), 0);
  if (total > 2000) throw new Error(`This makes ${total} labels. Print one for each kind of piece instead.`);
  for (const { flat, url } of items) {
    if (!codes.has(url)) codes.set(url, codeFor(url));
    if (!codes.get(url)) uncoded.push(flat.tag);
    const b = blankOf(flat), pair = flat.hand === 'pair' ? Math.ceil(flat.qty / 2) : Infinity;
    const copies = opts.each === false ? 1 : flat.qty;
    for (let i = 1; i <= copies; i++) {
      if (!pg || at === per) { pg = pdf.addPage(s.page[0], s.page[1]); if (at === per) at = 0; }
      const x = s.left + (at % s.cols) * (s.w + s.gapX), top = s.page[1] - s.top - Math.floor(at / s.cols) * s.h;
      at += 1;
      const code = codes.get(url), quiet = 4;   // the clear border a reader needs, in modules
      const side = Math.min(s.h - 4, 52);
      if (code) {
        const m = side / (code.size + 2 * quiet);
        drawCode(pg, code, x + s.w - 2 - side + quiet * m, top - (s.h - side) / 2 - quiet * m, m);
      }
      const w = s.w - side - 7, lx = x + 4;
      let y = top - 10;
      pg.text(lx, y, fitText(flat.tag, 7, w, true), 7, { bold: true });
      y -= 5.5;
      for (const l of wrapText(tr(flat.name), 3, w).slice(0, 2)) { pg.text(lx, y, fitText(l, 3, w), 3); y -= 3.8; }
      y -= 1;
      const lines = [
        opts.each === false ? tr(`Quantity ${flat.qty}`) : tr(`No. ${i} of ${flat.qty}`),
        ...(flat.hand === 'pair' ? [tr(opts.each === false ? 'Half to the other hand' : i > pair ? 'Other hand' : 'As drawn')] : []),
        flat.template ? tr('Paper template, not plate') : `${f.lenText(flat.thickness, 2)}, ${tr(materialName(flat))}`,
        formatBlank(b.l, b.w, f.units.length),
        flat.template ? '' : formatWeight(flatWeight(flat), f.units.weight, 2),
        about.title || '',
      ];
      for (const l of lines) { if (!l || y < top - s.h + 3) continue; pg.text(lx, y, fitText(l, 3, w), 3); y -= 4; }
    }
  }
  return { pdf, labels: total, uncoded };
}

function codeFor(url) {
  try {
    const code = qrCode(url, 'L');
    return code.version > MAX_VERSION ? null : code;
  } catch { return null; }
}

/** Dark modules as horizontal bars. `x`, `y` is the upper left corner of the code. */
export function drawCode(pg, code, x, y, m) {
  code.rows.forEach((row, r) => {
    for (let c = 0; c < code.size; c++) {
      if (!row[c]) continue;
      const from = c;
      while (c + 1 < code.size && row[c + 1]) c++;
      pg.rect(x + from * m, y - (r + 1) * m, (c - from + 1) * m, m, { width: 0, fill: '#000000' });
    }
  });
}
