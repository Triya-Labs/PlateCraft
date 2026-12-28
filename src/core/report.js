/**
 * Reports of any shape as raw numbers with a kind, and the two ways to write
 * them out: as text in the chosen units, and as CSV. What a report holds comes
 * from the shape's `reportData()`; see docs/parts.md.
 *
 * @module core/report
 */

import { formatter } from './units.js';
import { ringLength } from './flat.js';
import { stiffenTable } from './stiffen.js';

const col = (label, kind = 'text', dp) => ({ label, kind, dp });

/** The part every report shares: what to cut, from the flat parts alone. */
export function flatSections(flats) {
  return [{
    title: 'Blanks to cut',
    columns: [col('Mark'), col('Piece'), col('Qty', 'count'), col('Width', 'length'), col('Length', 'length'), col('Cutting length', 'length'), col('Area each', 'area')],
    rows: flats.map((f) => [f.tag, f.name, f.qty, f.bounds.w, f.bounds.h, [f.outline, ...f.holes].reduce((s, r) => s + ringLength(r), 0), f.area]),
  }];
}

function stiffenSections(flats) {
  const rows = stiffenTable(flats);
  return rows.length ? [{ title: 'Panel stiffening', hint: 'For the whole part', columns: [col('Mark'), col('Kind'), col('Lines', 'count'), col('Total length', 'length')], rows }] : [];
}

/** Report of an evaluated part: the shape's own tables, then the blanks. */
export function reportOf(result) {
  const { def, model, dev, flats, totals } = result;
  const own = flats.length && def.reportData ? def.reportData(model, dev) : {};
  return {
    cards: [
      { label: 'Weight', value: totals.weight, kind: 'weight', accent: true },
      { label: 'Metal in the blanks', value: totals.area, kind: 'area' },
      { label: 'Pieces to cut', value: totals.pieces, kind: 'count' },
      ...(own.cards || []),
    ],
    sections: [...flatSections(flats), ...stiffenSections(flats), ...(own.sections || [])],
  };
}

/** The same report with every value as text, ready to show. */
export function formatReport(data, units) {
  const fmt = formatter(units);
  return {
    cards: data.cards.map((c) => ({ ...c, text: fmt.value(c.value, c.kind, c.dp) })),
    sections: data.sections.map((s) => ({
      ...s, rows: s.rows.map((r) => r.map((v, i) => fmt.value(v, s.columns[i].kind, s.columns[i].dp))),
    })),
  };
}

const cell = (v) => {
  const s = String(v ?? '');
  // A leading = + - or @ would run as a formula in a spreadsheet, unless it is a number.
  const safe = /^[=+\-@]/.test(s) && !/^[-+]?[\d.]+$/.test(s) ? `'${s}` : s;
  return /[",\r\n]/.test(safe) || safe !== s ? `"${safe.replaceAll('"', '""')}"` : safe;
};

/** Report as CSV, one table after another. Lengths are in the chosen units. */
export function reportCSV(title, data, units) {
  const t = formatReport(data, units);
  const { length } = formatter(units).units;
  const head = (c) => (c.kind === 'length' ? `${c.label} (${{ dec: 'in', ft: 'ft in' }[length] || length})` : c.label);
  const lines = [[title], [], ['Summary'], ...t.cards.map((c) => [c.label, c.kind === 'length' ? `${c.text} ${length === 'mm' || length === 'cm' || length === 'm' ? length : ''}`.trim() : c.text])];
  for (const s of t.sections) lines.push([], [s.title], s.columns.map(head), ...s.rows);
  return lines.map((r) => r.map(cell).join(',')).join('\r\n');
}
