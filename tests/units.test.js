import test from 'node:test';
import assert from 'node:assert/strict';

import {
  LENGTH_UNITS, formatLength, formatWeight, formatArea, entryUnit, readLength, readNumber, parseLength, formatter,
} from '../src/core/units.js';
import { ALL_PRESETS, presetParams } from '../src/core/presets.js';
import { evaluatePart, patternSheet } from '../src/parts/evaluate.js';
import { reportOf, formatReport, reportCSV } from '../src/core/report.js';
import { toDXF } from '../src/export/dxf.js';

const reads = (cases, unit) => {
  for (const [text, mm] of cases) {
    const got = parseLength(text, unit);
    if (mm === null) assert.equal(got, null, `${text} should be refused, got ${got}`);
    else assert.ok(got !== null && Math.abs(got - mm) < 1e-6, `${text} in ${unit}: expected ${mm}, got ${got}`);
  }
};

test('a decimal comma is a decimal, never a missing separator', () => {
  reads([['12,5', 12.5], ['12.5', 12.5], ['0,8', 0.8], [',5', 0.5], ['.5', 0.5], ['0,250', 0.25], ['1250,75', 1250.75]], 'mm');
});

test('thousands are read when they are certain and refused when they are not', () => {
  reads([['1,250.5', 1250.5], ['1.250,5', 1250.5], ['1 250', 1250], ['12 500,5', 12500.5], ['1,000,000', 1e6]], 'mm');
  const r = readLength('1,250', 'mm');
  assert.equal(r.mm, null);
  assert.match(r.problem, /1250 or 1\.25/);
  reads([['1,25,0', null], ['1.2.3', null], ['1,250 mm', null]], 'mm');
});

test('any unit may be typed, whatever the screen shows', () => {
  for (const { id } of LENGTH_UNITS) {
    reads([
      ['30 cm', 300], ['30cm', 300], ['1.2m', 1200], ['1,2 m', 1200], ['600mm', 600], ['24in', 609.6], ['24 inches', 609.6], ['24"', 609.6],
      ['2ft', 609.6], ["2'", 609.6], ['2 3/8"', 60.325], ['7/8 in', 22.225], ['2-3/8"', 60.325], ['2⅜″', 60.325],
      ["1' 2 3/8\"", 365.125], ["1'2\"", 355.6], ["4'-6\"", 1371.6], ['4 ft 6 in', 1371.6], ['4ft-6', 1371.6], ["4' 6", 1371.6], ["1’ 2”", 355.6],
      ["4' 6 1/2\"", 1384.3], ["-3'", -914.4], ['−12 mm', -12],
    ], id);
  }
});

test('a bare number is in the unit shown', () => {
  for (const [unit, mm] of [['mm', 12.5], ['cm', 125], ['m', 12500], ['in', 317.5], ['dec', 317.5], ['ft', 317.5]]) {
    assert.equal(parseLength('12.5', unit), mm, unit);
    assert.equal(entryUnit(unit).mm * 12.5, mm, unit);
  }
  reads([['3/4', 19.05], ['47 1/4', 1200.15]], 'in');
});

test('anything else is refused, not guessed', () => {
  for (const t of ['', ' ', 'abc', '12x', '12 parsecs', '1/0', '5 6 7', "6\" 2'", "4' 14\"", '3 mm 4 mm', '1e5', '--4', '12..5', 'NaN', '99999 m', null, undefined]) {
    assert.equal(parseLength(t, 'mm'), null, `${t}`);
    assert.ok(readLength(t, 'mm').problem, `${t} says why`);
  }
  assert.equal(readNumber('12,5').value, 12.5);
  assert.equal(readNumber('-3').value, -3);
  assert.equal(readNumber('x').value, null);
});

test('what is shown can be typed back, within the precision shown', () => {
  for (const mm of [0.8, 12.5, 304.8, 600, 1199.6, 3657.6]) {
    for (const [unit, dp, tol] of [['mm', 1, 0.05], ['cm', 1, 0.05], ['m', 1, 0.05], ['in', 1, 0.8], ['dec', 1, 0.0128], ['ft', 1, 0.8]]) {
      const text = formatLength(mm, unit, dp);
      assert.ok(Math.abs(parseLength(text, unit) - mm) <= tol + 1e-9, `${mm} mm as ${text} (${unit})`);
    }
  }
});

test('lengths read as a shop writes them', () => {
  assert.equal(formatLength(1200, 'in'), '47 1/4″');
  assert.equal(formatLength(1200, 'ft'), '3′ 11 1/4″');
  assert.equal(formatLength(609.6, 'ft'), '2′ 0″');
  assert.equal(formatLength(304.7, 'ft'), '1′ 0″', 'rounding carries into feet');
  assert.equal(formatLength(-19.05, 'in'), '-3/4″');
  assert.equal(formatLength(10, 'in', 0, 64), '25/64″');
  assert.equal(formatLength(1234, 'm'), '1.234');
  assert.equal(formatLength(NaN, 'mm'), '—');
  assert.equal(formatWeight(10, 'lb'), '22.0 lb');
  assert.equal(formatArea(92903.04 * 2, 'ft'), '2.00 ft²');
});

test('a formatter writes every kind of report value in the chosen units', () => {
  const mm = formatter(), ft = formatter({ length: 'ft', weight: 'lb' });
  assert.equal(mm.value(1200, 'length'), '1200.0');
  assert.equal(ft.value(1200, 'length'), '3′ 11 1/4″');
  assert.equal(mm.value(2.5e6, 'area', 2), '2.50 m²');
  assert.equal(ft.value(1, 'weight'), '2.20 lb');
  assert.equal(mm.value(11.25, 'angle', 2), '11.25°');
  assert.equal(mm.value(3, 'count'), '3');
  assert.equal(mm.value(null, 'length'), '');
  assert.equal(mm.value('Piece A'), 'Piece A');
  assert.equal(ft.lenText(1200), '3′ 11 1/4″');
  assert.equal(formatter({ length: 'cm' }).lenText(1200), '120 cm');
});

test('changing units changes the words on a sheet, never the cut line', () => {
  const r = evaluatePart(presetParams('rc-concentric'));
  // Wider labels move pieces apart on the sheet, so compare shapes, not places.
  const cut = (dw) => dw.prims.filter((p) => p.layer === 'CUT')
    .map(({ pts }) => pts.map((q) => q.map((v, i) => +(v - (pts[0][i] ?? 0)).toFixed(6) + 0)));
  const texts = (dw) => dw.prims.filter((p) => p.t === 'text').map((p) => p.s).join('\n');
  const mm = patternSheet(r), ft = patternSheet(r, { units: { length: 'ft', weight: 'lb' } });
  assert.deepEqual(cut(ft), cut(mm));
  assert.match(texts(mm), /MILLIMETRES/);
  assert.match(texts(ft), /FEET AND INCHES/);
  assert.match(texts(ft), /3′ 11 1\/4″ × 3′ 3 3\/8″/);
  assert.match(texts(ft), /\.0315" \(0\.8 mm\)/, 'thickness keeps its mm beside inches');
  assert.ok(!/ mm| kg\b| m2/.test(texts(ft).replace('(0.8 mm)', '').replace('kg/m3', '')), 'no metric left over');
  const words = [...toDXF(ft).matchAll(/\r\n0\r\nTEXT\r\n[\s\S]*?\r\n1\r\n(.*)/g)].map((m) => m[1]);
  assert.ok(words.length > 20 && words.every((w) => !w.includes('?')), 'foot and inch marks survive in the DXF');
});

test('reports hold raw numbers and read out in any unit', () => {
  for (const { id } of ALL_PRESETS) {
    const data = reportOf(evaluatePart(presetParams(id)));
    for (const s of data.sections) {
      for (const row of s.rows) {
        assert.equal(row.length, s.columns.length, `${id}: ${s.title}`);
        row.forEach((v, i) => {
          if (s.columns[i].kind !== 'text') assert.ok(v === null || Number.isFinite(v), `${id}: ${s.title}, ${s.columns[i].label}`);
        });
      }
    }
    for (const { id: length } of LENGTH_UNITS) {
      assert.ok(!/NaN|undefined|Infinity/.test(reportCSV(id, data, { length })), `${id} in ${length}`);
    }
  }
  const data = reportOf(evaluatePart(presetParams('miter-90-5')));
  const text = formatReport(data, { length: 'cm' });
  assert.equal(text.cards.find((c) => c.label === 'Centre to face').text, '91.5');
  assert.match(reportCSV('t', data, { length: 'in' }), /Heel \(in\)/);
});

test('a CSV cell can never run as a formula', () => {
  const data = { cards: [], sections: [{ title: '=1+1', columns: [{ label: 'a', kind: 'text' }, { label: 'b', kind: 'length' }], rows: [['@x,"y"', -5]] }] };
  const lines = reportCSV('-job', data).split('\r\n');
  assert.equal(lines[0], `"'-job"`);
  assert.equal(lines.at(-3), `"'=1+1"`);
  assert.equal(lines.at(-1), `"'@x,""y""",-5.0`);
});
