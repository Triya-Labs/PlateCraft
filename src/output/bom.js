/**
 * The plate bill of materials: one line per different blank, totalled by
 * material and thickness, with the stock sheets each group needs and, when the
 * shop has entered its rates, the cost.
 *
 * Numbers stay in mm, kg and m² here; units are applied when they are shown.
 *
 * @module output/bom
 */

import { blankOf, place } from './nest.js';
import { flattenRing } from './flat.js';
import { flatWeight, ringLength } from '../core/flat.js';
import { PDF, fitText, textWidth, sizeToFit, wrapText } from '../export/pdf.js';
import { formatLength, formatWeight, isImperial } from '../core/units.js';
import { tr } from './tr.js';

export const materialName = (p) => p.material || (p.density ? `${p.density} kg/m³` : 'Not stated');
/** Parts that can come off the same sheet share a key. */
export const groupKey = (p) => `${p.material || p.density}|${p.thickness}`;

const cutLength = (p) => [p.outline, ...p.holes].reduce((s, r) => s + ringLength(r), 0);

/**
 * @param {Record<string, any>[]} parts flat parts; `extra` is a % added to the weight for joints not drawn on the outline
 * @returns {{groups:Record<string, any>[], qty:number, area:number, weight:number, templates:Record<string, any>[]}} areas in m², weights in kg.
 *   `templates` are paper strips for marking existing pipe: they take no metal and are only listed
 */
export function plateBOM(parts) {
  const groups = new Map(), templates = [];
  for (const part of parts) {
    if (part.problem) throw new Error(`${part.tag}: ${part.problem}`);
    if (part.template) { templates.push(part); continue; }
    const key = groupKey(part);
    if (!groups.has(key)) {
      groups.set(key, { key, material: materialName(part), thickness: part.thickness, density: part.density, rows: [], parts: [], qty: 0, area: 0, weight: 0, cut: 0, pierces: 0 });
    }
    const g = groups.get(key);
    const area = part.area / 1e6;
    const weight = flatWeight(part) * (1 + (part.extra || 0) / 100);
    const b = blankOf(part);
    g.rows.push({
      tag: part.tag, name: part.name, qty: part.qty, hand: part.hand,
      l: b.l, w: b.w, area, weight, areaAll: area * part.qty, weightAll: weight * part.qty,
    });
    g.parts.push(part);
    g.qty += part.qty; g.area += area * part.qty; g.weight += weight * part.qty;
    g.cut += (cutLength(part) / 1000) * part.qty;
    g.pierces += (1 + part.holes.length) * part.qty;
  }
  const list = [...groups.values()].sort((a, b) => a.material.localeCompare(b.material) || a.thickness - b.thickness);
  const sum = (k) => list.reduce((s, g) => s + g[k], 0);
  return { groups: list, qty: sum('qty'), area: sum('area'), weight: sum('weight'), templates };
}

export function defaultRates() {
  return {
    currency: '',
    perKg: {},            // price of a kg, by group key
    basis: 'sheets',      // charge 'sheets' (whole sheets bought) or 'net' (blank weight plus waste)
    waste: 10,            // %, for 'net'
    perMetre: 0,          // cutting, per metre
    hours: 0, perHour: 0, // labour for the whole job
    margin: 0,            // % on top
  };
}

/**
 * @param {Record<string, any>} bom plateBOM()
 * @param {Record<string, Record<string, any>>} nests nest result by group key
 * @param {Record<string, any>} rates see {@link defaultRates}
 * @returns {Record<string, any>|null} null while no rate is entered. `missing` names groups with no price,
 *   `leftOut` the blanks that fit no sheet and are not in the material cost.
 */
export function costOf(bom, nests, rates) {
  const r = { ...defaultRates(), ...rates };
  const price = (g) => Number(r.perKg[g.key]) || 0;
  const labour = (Number(r.hours) || 0) * (Number(r.perHour) || 0);
  const cutting = bom.groups.reduce((s, g) => s + g.cut, 0) * (Number(r.perMetre) || 0);
  if (!labour && !cutting && !bom.groups.some(price)) return null;
  const material = bom.groups.map((g) => {
    const n = nests[g.key];
    const kg = r.basis === 'sheets' && n
      ? (n.count * n.options.length * n.options.width * g.thickness * g.density) / 1e9
      : g.weight * (1 + (Number(r.waste) || 0) / 100);
    return { key: g.key, material: g.material, thickness: g.thickness, kg, cost: kg * price(g) };
  });
  const sub = material.reduce((s, m) => s + m.cost, 0) + cutting + labour;
  const margin = (sub * (Number(r.margin) || 0)) / 100;
  // Whole-sheet prices cannot cover a blank that fits no sheet, so say so.
  const leftOut = r.basis === 'sheets' ? bom.groups.flatMap((g) => (nests[g.key]?.tooBig || []).map((t) => t.part.tag)) : [];
  return { material, cutting, labour, margin, total: sub + margin, leftOut, missing: bom.groups.filter((g) => !price(g)).map((g) => `${g.material}, ${g.thickness} mm`) };
}

const M2_FT2 = 10.7639104;
export const formatArea = (m2, unit) => (isImperial(unit) ? `${(m2 * M2_FT2).toFixed(2)} ft²` : `${m2.toFixed(3)} m²`);
/** A thickness always shows its millimetres. */
export const formatThickness = (mm, unit) => (isImperial(unit) ? `${(mm / 25.4).toFixed(3)} in (${mm} mm)` : `${mm} mm`);
/** Blank sizes round up: a blank a little small is scrap. */
function size(l, w, unit) {
  const up = (v) => (isImperial(unit) ? Math.ceil((v / 25.4) * 16 - 1e-6) / 16 * 25.4 : Math.ceil(v - 1e-6));
  const name = { mm: ' mm', cm: ' cm', m: ' m' }[unit] || '';
  return `${formatLength(up(l), unit)} × ${formatLength(up(w), unit)}${name}`;
}
export { size as formatBlank };
export const formatMoney = (v, currency) => `${currency ? `${currency} ` : ''}${v.toLocaleString('en', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** What a total leaves out, in words. */
export const costGaps = (c) => [
  ...(c.missing.length ? [`Not in the total: no price entered for ${c.missing.join('; ')}`] : []),
  ...(c.leftOut.length ? [`Not in the total: material for ${c.leftOut.join(', ')}, which fits no sheet`] : []),
];

/** What to say about one group's sheets. */
export function sheetLine(n, unit) {
  if (!n) return '';
  const { length, width } = n.options;
  const reused = n.sheets.filter((x) => x.offcut).map((x) => x.offcut);
  const own = reused.length ? `offcut${reused.length === 1 ? '' : 's'} ${reused.join(', ')}` : '';
  if (own && !n.count && !n.tooBig.length) return `None, it all comes from ${own}`;
  const s = n.count
    ? `${own ? `${own[0].toUpperCase()}${own.slice(1)}, then ` : ''}${n.count} sheet${n.count === 1 ? '' : 's'} of ${size(length, width, unit)}, ${(n.use * 100).toFixed(0)}% used`
    : `No part fits a sheet of ${size(length, width, unit)}`;
  return n.tooBig.length && n.count ? `${s}, without ${n.tooBig.map((t) => t.part.tag).join(', ')}` : s;
}
export const tooBigLine = (n, unit) => n.tooBig.map((t) => `${t.part.tag} needs ${size(t.blank.l, t.blank.w, unit)} and does not fit the sheet. Split it into more pieces or use a larger sheet.`);

/* -------------------------------------------------------------------- files */

/**
 * CSV in plain numbers, for a spreadsheet: always mm, m² and kg, as the
 * headings say.
 */
export function bomCSV(bom, nests = {}, cost = null, about = {}) {
  const L = [];
  // A name that starts like a formula must stay text in a spreadsheet.
  const cell = (v) => (typeof v === 'number' ? String(Number(v.toFixed(4))) : `"${(/^[=+\-@\t\r]/.test(v) ? `'${v}` : String(v ?? '')).replace(/"/g, '""')}"`);
  const row = (...c) => L.push(c.map(cell).join(','));
  row('Plate BOM', about.title || '');
  L.push('');
  row('Tag', 'Part', 'Material', 'Thickness (mm)', 'Quantity', 'Blank length (mm)', 'Blank width (mm)', 'Area each (m2)', 'Weight each (kg)', 'Total area (m2)', 'Total weight (kg)', 'Note');
  for (const g of bom.groups) {
    for (const r of g.rows) row(r.tag, r.name, g.material, g.thickness, r.qty, Math.ceil(r.l - 1e-6), Math.ceil(r.w - 1e-6), r.area, r.weight, r.areaAll, r.weightAll, note(r));
  }
  L.push('');
  row('Material', 'Thickness (mm)', 'Pieces', 'Total area (m2)', 'Total weight (kg)', 'Cutting length (m)', 'Sheets', 'Sheet length (mm)', 'Sheet width (mm)', 'Sheet used (%)', 'Too big for the sheet', 'Offcuts used');
  for (const g of bom.groups) {
    const n = nests[g.key];
    row(g.material, g.thickness, g.qty, g.area, g.weight, g.cut, ...(n ? [n.count, n.options.length, n.options.width, n.use * 100, n.tooBig.map((t) => t.part.tag).join(' '), n.sheets.filter((s) => s.offcut).map((s) => s.offcut).join(' ')] : ['', '', '', '', '', '']));
  }
  row('All', '', bom.qty, bom.area, bom.weight);
  if (templateLine(bom)) row(templateLine(bom));
  if (cost) {
    L.push('');
    row('Cost', about.currency || '');
    for (const m of cost.material) row(`${m.material}, ${m.thickness} mm: ${m.kg.toFixed(1)} kg`, m.cost);
    row('Cutting', cost.cutting); row('Labour', cost.labour); row('Margin', cost.margin); row('Total', cost.total);
    for (const t of costGaps(cost)) row(t);
  }
  if (about.footer) { L.push(''); row(about.footer); }
  return `\uFEFF${L.join('\r\n')}`;
}

const note = (r) => (r.hand === 'pair' ? 'half to the other hand' : '');
/** Paper strips in the list, in words. */
export const templateLine = (bom) => (bom.templates?.length ? `Paper templates, no metal needed: ${bom.templates.map((t) => t.tag).join(', ')}. Print them full size.` : '');

const COLS = [
  { k: 'Tag', w: 26 }, { k: 'Part', w: 78 }, { k: 'Qty', w: 14, end: true }, { k: 'Blank', w: 47, end: true },
  { k: 'Area each', w: 27, end: true }, { k: 'Weight each', w: 27, end: true }, { k: 'Total weight', w: 29, end: true }, { k: 'Done', w: 14 },
];

/** Printable BOM with a picture of every nested sheet. */
export function bomPDF(bom, nests = {}, cost = null, about = {}) {
  const unit = about.unit || 'mm', wu = about.weightUnit || 'kg';
  const pdf = new PDF(tr(`Plate BOM: ${about.title || 'Job'}`));
  const W = 297, H = 210, M = 14;
  let pg, y;
  const page = () => {
    pg = pdf.addPage(W, H);
    y = H - M - 6;
    pg.text(M, y, fitText(tr(`Plate BOM: ${about.title || 'Job'}`), 6, W - 2 * M - 40, true), 6, { bold: true });
    pg.text(W - M, y, about.date || '', 3.2, { align: 'end' });
    if (about.footer) pg.text(M, 7, fitText(tr(about.footer), 2.2, W - 2 * M), 2.2, { color: '#606060' });
    y -= 9;
  };
  const room = (h) => { if (y - h < M) page(); };
  const lines = (s, size, bold = false) => {
    for (const l of wrapText(s, size, W - 2 * M - 2)) { room(6); pg.text(M + 1, y, l, size, { bold }); y -= 5.5; }
  };
  const cells = (vals, bold) => {
    let x = M;
    COLS.forEach((c, i) => {
      const fs = bold ? sizeToFit(vals[i] ?? '', 3.3, c.w - 3, bold) : 3.3, s = fitText(vals[i] ?? '', fs, c.w - 3 + 1e-6, bold);
      pg.text(c.end ? x + c.w - 2 : x + 1, y, s, fs, { bold, align: c.end ? 'end' : 'start' });
      x += c.w;
    });
  };
  const head = () => { cells(COLS.map((c) => tr(c.k)), true); pg.line([M, y - 2], [W - M, y - 2], { width: 0.3 }); y -= 6.5; };
  page();
  for (const g of bom.groups) {
    room(28);
    pg.text(M, y, `${tr(g.material)}, ${formatThickness(g.thickness, unit)}`, 4.4, { bold: true });
    y -= 7;
    head();
    for (const r of g.rows) {
      if (y - 6 < M) { page(); head(); }
      const extra = note(r);
      cells([r.tag, `${tr(r.name)}${extra ? ` (${tr(extra)})` : ''}`, String(r.qty), size(r.l, r.w, unit), formatArea(r.area, unit), formatWeight(r.weight, wu, 2), formatWeight(r.weightAll, wu, 2)]);
      pg.rect(M + 256, y - 0.8, 3.6, 3.6, { width: 0.2 });
      pg.line([M, y - 2.2], [W - M, y - 2.2], { width: 0.08, color: '#909090' });
      y -= 6;
    }
    room(14);
    pg.text(M + 1, y, tr(`${g.qty} piece${g.qty === 1 ? '' : 's'}   ${formatArea(g.area, unit)}   ${formatWeight(g.weight, wu, 2)}`), 3.6, { bold: true });
    y -= 5.5;
    const n = nests[g.key];
    if (n) {
      lines(`${tr('Metal to order')}: ${tr(sheetLine(n, unit))}`, 3.6);
      for (const s of tooBigLine(n, unit)) lines(tr(s), 3.6, true);
    }
    y -= 4;
  }
  if (templateLine(bom)) { lines(tr(templateLine(bom)), 3.6); y -= 2.5; }
  if (bom.groups.length > 1) { room(8); pg.text(M, y, tr(`Whole job: ${bom.qty} pieces, ${formatArea(bom.area, unit)}, ${formatWeight(bom.weight, wu, 2)}`), 4, { bold: true }); y -= 9; }
  if (cost) {
    const gaps = costGaps(cost);
    const costs = [...cost.material.map((m) => [`${tr(m.material)}, ${m.thickness} mm: ${formatWeight(m.kg, wu)}`, m.cost]), [tr('Cutting'), cost.cutting], [tr('Labour'), cost.labour], [tr('Margin'), cost.margin]].filter((l) => l[1]);
    room(12 + (costs.length + gaps.length) * 5.5);
    pg.text(M, y, tr('Cost'), 4.4, { bold: true }); y -= 6.5;
    for (const [k, v] of costs) { pg.text(M + 1, y, k, 3.6); pg.text(M + 150, y, formatMoney(v, about.currency), 3.6, { align: 'end' }); y -= 5.5; }
    pg.line([M, y + 3.6], [M + 150, y + 3.6], { width: 0.2 });
    pg.text(M + 1, y, tr('Total'), 3.8, { bold: true }); pg.text(M + 150, y, formatMoney(cost.total, about.currency), 3.8, { bold: true, align: 'end' });
    y -= 5.5;
    for (const t of gaps) lines(tr(t), 3.4, true);
  }
  for (const g of bom.groups) {
    const n = nests[g.key];
    n?.sheets.forEach((s, i) => {
      page();
      pg.text(M, y, `${tr(g.material)}, ${formatThickness(g.thickness, unit)}   ${tr(s.offcut ? `Offcut ${s.offcut}` : `Sheet ${i + 1 - n.sheets.length + n.count} of ${n.count}`)}   ${size(s.length, s.width, unit)}   ${tr(`${((s.area / (s.length * s.width)) * 100).toFixed(0)}% used`)}`, 4, { bold: true });
      y -= 5;
      drawSheet(pg, s, M, M, W - 2 * M, y - M);
    });
  }
  return pdf;
}

/** One nested sheet, scaled into a box on the page. */
export function drawSheet(pg, s, x, y, w, h) {
  const { length, width } = s;
  const k = Math.min(w / length, h / width);
  const y0 = y + h - width * k;
  const X = (p) => [x + p[0] * k, y0 + p[1] * k];
  pg.rect(x, y0, length * k, width * k, { width: 0.3 });
  for (const p of s.placed) {
    const q = place(p);
    pg.poly(flattenRing(q.outline).map(X), { width: 0.2, closed: true, fill: '#e8eef2' });
    for (const r of q.holes) pg.poly(flattenRing(r).map(X), { width: 0.2, closed: true, fill: '#ffffff' });
    const c = flattenRing(q.outline).reduce((a, v, _, all) => [a[0] + v[0] / all.length, a[1] + v[1] / all.length], [0, 0]);
    const t = `${p.tag}${p.flipped ? ` (${tr('other hand')})` : ''}`;
    const fs = Math.min(3.4, (Math.sqrt(p.part.area) * k * 0.6) / Math.max(1, textWidth(t, 1)));
    if (fs > 1) pg.text(...X(c), t, fs, { align: 'middle' });
  }
}
