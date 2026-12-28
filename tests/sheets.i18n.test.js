import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setLanguage } from '../src/i18n/index.js';
import { evaluatePart } from '../src/parts/evaluate.js';
import { defaultParams } from '../src/core/model.js';
import { plateBOM, bomPDF } from '../src/output/bom.js';
import { nest } from '../src/output/nest.js';
import { textWidth, sizeToFit } from '../src/export/pdf.js';

const hex = (s) => Buffer.from(s, 'latin1').toString('hex');

test('printed sheets follow the language of the app, and leave typed text alone', async () => {
  // "Cutting" has a translation; as a tag the person typed, it must stay.
  const flats = evaluatePart(defaultParams()).flats.map((f) => ({ ...f, tag: 'Cutting' }));
  const bom = plateBOM(flats);
  const nests = Object.fromEntries(bom.groups.map((g) => [g.key, nest(g.parts, { length: 6000, width: 2500 })]));
  const text = () => Buffer.from(bomPDF(bom, nests, null, { title: 'X' }).toBytes()).toString('latin1').toLowerCase();
  const english = text();
  await setLanguage('es', { keep: false });
  try {
    const spanish = text();
    for (const [en, es] of [['Total weight', 'Peso total'], ['Metal to order', 'Metal a pedir']]) {
      assert.ok(english.includes(hex(en)) && !english.includes(hex(es)), en);
      assert.ok(spanish.includes(hex(es)) && !spanish.includes(hex(en)), es);
    }
    assert.ok(spanish.includes(hex('Cutting')));
  } finally { await setLanguage('en', { keep: false }); }
});

test('a heading too wide for its column gets smaller, down to a limit', () => {
  assert.equal(sizeToFit('Qty', 3, 50), 3);
  const s = 'Total weight', w = textWidth(s, 3) * 0.8;
  assert.ok(Math.abs(textWidth(s, sizeToFit(s, 3, w)) - w) < 1e-9);
  assert.ok(Math.abs(sizeToFit(s, 3, 1) - 1.8) < 1e-9);
});
