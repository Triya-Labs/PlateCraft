/**
 * Measurement sheet for billing finished work: the outside area of each part as
 * contracts measure it, average perimeter × centre-line length, beside the metal
 * really used. The two differ on anything tapered, so both are always shown.
 *
 * A shape takes part by giving `measure(model)` in its definition:
 * `{ ends: [perimeter, perimeter], length, size(len) }`, outside sizes in mm, and
 * `area` in mm² when the part is more than one run between its two ends.
 *
 * @module output/measure
 */

import { PDF, fitText, sizeToFit, textWidth, wrapText } from '../export/pdf.js';
import { formatter } from '../core/units.js';
import { formatArea, formatThickness, groupKey, materialName } from './bom.js';
import { language } from '../i18n/index.js';
import { tr } from './tr.js';

/**
 * @param {{mark:string, name:string, qty:number, result:Record<string, any>}[]} parts evaluated parts
 * @returns {{groups:Record<string, any>[], qty:number, billed:number, metal:number, unmeasured:string[]}} areas in m²
 */
export function measureParts(parts) {
  const groups = new Map(), unmeasured = [];
  for (const { mark, name, qty, result: r } of parts) {
    // A template is paper to mark a cut with, not work to bill.
    const flats = r.flats.filter((f) => !f.template);
    if (!flats.length) continue;
    const m = r.def.measure?.(r.model) || null;
    if (!m) unmeasured.push(mark);
    const key = groupKey(flats[0]);
    if (!groups.has(key)) groups.set(key, { key, material: materialName(flats[0]), thickness: flats[0].thickness, rows: [], qty: 0, billed: 0, metal: 0 });
    const g = groups.get(key);
    const metal = flats.reduce((s, f) => s + (f.area * f.qty) / 1e6, 0);
    const billed = m ? (m.area ?? ((m.ends[0] + m.ends[1]) / 2) * m.length) / 1e6 : 0;
    g.rows.push({ mark, name, qty, measured: !!m, ends: m?.ends, length: m?.length, size: m?.size, billed, metal });
    g.qty += qty; g.billed += billed * qty; g.metal += metal * qty;
  }
  const list = [...groups.values()].sort((a, b) => a.material.localeCompare(b.material) || a.thickness - b.thickness);
  const sum = (k) => list.reduce((s, g) => s + g[k], 0);
  return { groups: list, qty: sum('qty'), billed: sum('billed'), metal: sum('metal'), unmeasured };
}

export const RULE = 'Area to bill is the average outside perimeter of the two ends × the centre-line length. Metal used is the area of the blanks with joints, before sheet waste.';
export const unmeasuredLine = (m) => (m.unmeasured.length ? `No billing measure for ${m.unmeasured.join(', ')}. The area to bill leaves ${m.unmeasured.length === 1 ? 'it' : 'them'} out.` : '');

const COLS = [
  { k: 'Tag', w: 24 }, { k: 'Part', w: 58 }, { k: 'Size', w: 62 }, { k: 'Length', w: 24, end: true }, { k: 'Qty', w: 13, end: true },
  { k: 'Bill each', w: 28, end: true }, { k: 'Bill total', w: 30, end: true }, { k: 'Metal used', w: 30, end: true },
];

/** Word order around "to" differs between languages, so the two ends are looked up apart. */
const sizeText = (s) => (language() === 'en' ? s : s.split(' to ').map(tr).join(' – '));

/** A flat cone, such as a tank roof, takes far more metal than the rule measures. */
export const flatLine = (m) => {
  const tags = m.groups.flatMap((g) => g.rows.filter((r) => r.measured && r.metal > 1.25 * r.billed).map((r) => r.mark));
  return tags.length ? `Much more metal than area to bill: ${tags.join(', ')}. Agree with the customer which one is paid.` : '';
};

export function measurePDF(m, about = {}) {
  if (!m.groups.length) throw new Error('There is nothing to measure. Check the sizes.');
  const f = formatter(about.units), unit = f.units.length;
  const pdf = new PDF(tr(`Measurement sheet: ${about.title || 'Job'}`));
  const W = 297, H = 210, M = 14;
  let pg, y;
  const page = () => {
    pg = pdf.addPage(W, H);
    y = H - M - 6;
    pg.text(M, y, fitText(tr(`Measurement sheet: ${about.title || 'Job'}`), 6, W - 2 * M - 40, true), 6, { bold: true });
    pg.text(W - M, y, about.date || '', 3.2, { align: 'end' });
    if (about.footer) pg.text(M, 7, fitText(tr(about.footer), 2.2, W - 2 * M), 2.2, { color: '#606060' });
    y -= 9;
  };
  const cells = (vals, bold) => {
    let x = M;
    COLS.forEach((c, i) => {
      const fs = bold ? sizeToFit(vals[i] ?? '', 3.3, c.w - 3, bold) : 3.3;
      pg.text(c.end ? x + c.w - 2 : x + 1, y, fitText(vals[i] ?? '', fs, c.w - 3 + 1e-6, bold), fs, { bold, align: c.end ? 'end' : 'start' });
      x += c.w;
    });
  };
  const rule = (width) => { pg.line([M, y - 2.1], [W - M, y - 2.1], { width }); y -= 6.2; };
  const head = () => { cells(COLS.map((c) => tr(c.k)), true); rule(0.3); };
  page();
  for (const l of wrapText(tr(RULE), 3.2, W - 2 * M)) { pg.text(M, y, l, 3.2); y -= 4.4; }
  y -= 3.6;
  for (const g of m.groups) {
    if (y - 28 < M) page();
    pg.text(M, y, `${tr(g.material)}, ${formatThickness(g.thickness, unit)}`, 4.4, { bold: true }); y -= 7;
    head();
    for (const r of g.rows) {
      if (y - 6 < M) { page(); head(); }
      cells([r.mark, tr(r.name), r.size ? sizeText(r.size(f.len)) : '', r.measured ? f.len(r.length) : '', String(r.qty), r.measured ? formatArea(r.billed, unit) : tr('not measured'), r.measured ? formatArea(r.billed * r.qty, unit) : '', formatArea(r.metal * r.qty, unit)]);
      rule(0.08);
    }
    cells([tr('Total'), '', '', '', String(g.qty), '', formatArea(g.billed, unit), formatArea(g.metal, unit)], true);
    y -= 11;
  }
  if (y - 34 < M) page();
  if (m.groups.length > 1) { cells([tr('Whole job'), '', '', '', String(m.qty), '', formatArea(m.billed, unit), formatArea(m.metal, unit)], true); y -= 9; }
  for (const note of [unmeasuredLine(m), flatLine(m)]) if (note) { for (const l of wrapText(tr(note), 3.4, W - 2 * M - 6)) { pg.text(M, y, l, 3.4, { bold: true }); y -= 5; } y -= 1; }
  for (const [i, k] of ['Measured by', 'Checked by', 'Date'].entries()) {
    const x = M + i * 95, name = tr(k);
    pg.text(x, y - 6, name, 3.4); pg.line([x + Math.max(24, textWidth(name, 3.4) + 3), y - 6.6], [x + 78, y - 6.6], { width: 0.15 });
  }
  return pdf;
}

/** Plain numbers for a spreadsheet: always mm and m², as the headings say. */
export function measureCSV(m, about = {}) {
  const cell = (v) => (typeof v === 'number' ? String(Number(v.toFixed(4))) : `"${(/^[=+\-@\t\r]/.test(v) ? `'${v}` : String(v ?? '')).replace(/"/g, '""')}"`);
  const L = [];
  const row = (...c) => L.push(c.map(cell).join(','));
  row('Measurement sheet', about.title || ''); row(RULE); L.push('');
  row('Tag', 'Part', 'Size (mm)', 'Material', 'Thickness (mm)', 'Quantity', 'Perimeter, end 1 (mm)', 'Perimeter, end 2 (mm)', 'Centre-line length (mm)', 'Area to bill, each (m2)', 'Area to bill, total (m2)', 'Metal used, total (m2)');
  const plain = (v) => String(Number(v.toFixed(1)));
  for (const g of m.groups) {
    for (const r of g.rows) row(r.mark, r.name, r.size ? r.size(plain) : '', g.material, g.thickness, r.qty, ...(r.measured ? [r.ends[0], r.ends[1], r.length, r.billed, r.billed * r.qty] : ['', '', '', '', '']), r.metal * r.qty);
  }
  L.push('');
  row('Material', 'Thickness (mm)', 'Quantity', 'Area to bill (m2)', 'Metal used (m2)');
  for (const g of m.groups) row(g.material, g.thickness, g.qty, g.billed, g.metal);
  row('All', '', m.qty, m.billed, m.metal);
  for (const note of [unmeasuredLine(m), flatLine(m)]) if (note) row(note);
  if (about.footer) { L.push(''); row(about.footer); }
  return `\uFEFF${L.join('\r\n')}`;
}
