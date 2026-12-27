import { test } from 'node:test';
import assert from 'node:assert/strict';
import { qrCode } from '../src/export/qr.js';
import { labelsPDF, partURL, slimParams } from '../src/output/labels.js';
import { evaluatePart } from '../src/parts/evaluate.js';
import { defaultParams } from '../src/core/model.js';
import { PARTS } from '../src/parts/index.js';

const read = (url) => JSON.parse(Buffer.from(url.split('#j=')[1], 'base64').toString('utf8'));
const paramsOf = (d) => ({ ...defaultParams(), mode: d.id, ...(d.defaults ? { [d.id]: d.defaults } : {}) });
const text = (pdf) => Buffer.from(pdf.toBytes()).toString('latin1');

test('both copies of the format bits agree', () => {
  const q = qrCode('01234567', 'M');
  assert.equal(q.version, 1); assert.equal(q.size, 21);
  const one = [], two = [];
  for (let i = 0; i <= 5; i++) one.push(q.rows[i][8]);
  one.push(q.rows[7][8], q.rows[8][8], q.rows[8][7]);
  for (let i = 9; i < 15; i++) one.push(q.rows[8][14 - i]);
  for (let i = 0; i < 8; i++) two.push(q.rows[8][20 - i]);
  for (let i = 8; i < 15; i++) two.push(q.rows[6 + i][8]);
  assert.deepEqual(one, two);
  assert.equal(q.rows[13][8], true);
});

test('the version grows with the text up to the capacities of the standard', () => {
  for (const [level, v, n] of [['L', 1, 17], ['M', 1, 14], ['L', 9, 230], ['L', 10, 271], ['M', 25, 997], ['L', 40, 2953], ['M', 40, 2331]]) {
    assert.equal(qrCode('a'.repeat(n), level).version, v);
    if (v < 40) assert.equal(qrCode('a'.repeat(n + 1), level).version, v + 1);
    else assert.throws(() => qrCode('a'.repeat(n + 1), level), /too long/);
  }
});

test('the code on a label opens the same part, for every shape', () => {
  for (const d of PARTS) {
    const r = evaluatePart({ ...paramsOf(d), thickness: 4 });
    const again = evaluatePart(read(partURL('https://example.org/', r.params)));
    assert.deepEqual(again.flats, r.flats, d.id);
    assert.ok(r.flats.length, d.id);
  }
});

test('only inputs of other shapes are left out of the code', () => {
  const p = { ...defaultParams(), mode: 'miter', faceUp: 'inside', later: 1 };
  const s = slimParams(p);
  assert.equal(s.base, undefined); assert.equal(s.height, undefined);
  assert.equal(s.faceUp, 'inside'); assert.equal(s.later, 1); assert.deepEqual(s.miter, p.miter);
  assert.equal(slimParams({ ...p, mode: 'transition' }).miter, undefined);
});

test('one label for each piece, or for each kind', () => {
  const r = evaluatePart({ ...defaultParams(), mode: 'miter' });
  const items = r.flats.map((flat) => ({ flat: { ...flat, tag: `P1-${flat.tag}` }, url: partURL('https://example.org/', r.params) }));
  const n = r.flats.reduce((a, f) => a + f.qty, 0);
  assert.equal(labelsPDF(items).labels, n);
  assert.equal(labelsPDF(items, { each: false }).labels, items.length);
  const pages = (o) => (text(labelsPDF(items, o).pdf).match(/\/MediaBox/g) || []).length;
  assert.equal(pages({ sheet: 'roll' }), n);
  assert.equal(pages({ sheet: 'a4', skip: 10 - n }), 1);
  assert.equal(pages({ sheet: 'a4', skip: 9 }), 1 + Math.ceil((n - 1) / 10));
  assert.throws(() => labelsPDF([]), /no pieces/);
});

test('a part too detailed for a code still gets its label', () => {
  const [flat] = evaluatePart(defaultParams()).flats;
  const out = labelsPDF([{ flat: { ...flat, tag: 'P9' }, url: 'x'.repeat(4000) }]);
  assert.deepEqual(out.uncoded, ['P9']); assert.equal(out.labels, flat.qty);
});

test('a paper template is labelled as one, with no plate weight', () => {
  const flats = evaluatePart(defaultParams()).flats.map((f, i) => ({ ...f, tag: `T${i}`, qty: 1 }));
  const shown = (template) => text(labelsPDF(flats.map((flat) => ({ flat: { ...flat, template }, url: 'https://e.org/#j=a' }))).pdf);
  const hex = (s) => Buffer.from(s, 'latin1').toString('hex');
  assert.ok(shown(true).toLowerCase().includes(hex('Paper template, not plate')));
  assert.ok(!shown(true).toLowerCase().includes(hex(' kg')));
  assert.ok(shown(false).toLowerCase().includes(hex(' kg')));
});
