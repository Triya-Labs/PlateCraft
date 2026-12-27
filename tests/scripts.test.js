import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PDF, fitText, runLengths, setTextPainter, textWidth, wrapText } from '../src/export/pdf.js';
import { cutFiles, defaultCutOptions } from '../src/output/cut.js';
import { evaluatePart } from '../src/parts/evaluate.js';
import { defaultParams } from '../src/core/model.js';

const fake = {
  width: (s) => Array.from(s).length,
  paint: (s) => ({ w: 16, h: 4, base: 3, left: 2, em: 4, bits: Uint8Array.from([255, 255, 255, 255, 1, 2, 3, s.length]) }),
};
const raw = (pdf) => Buffer.from(pdf.toBytes()).toString('latin1');

test('text the base fonts hold stays text; other scripts become pictures, once each', () => {
  setTextPainter(fake);
  try {
    const pdf = new PDF('t');
    pdf.addPage(100, 100).text(10, 10, 'Tolva Ø300 ñ', 3).text(10, 20, '漏斗', 4).text(10, 30, '漏斗', 4, { align: 'end' });
    pdf.addPage(100, 100).text(10, 20, '漏斗', 4, { rot: 90 });
    pdf.addPage(100, 100).text(10, 20, 'What?', 4);
    const s = raw(pdf);
    assert.equal(s.match(/\/Subtype \/Image/g).length, 1);
    assert.equal(s.match(/\/I1 Do/g).length, 3);
    assert.equal(s.match(/Tj/g).length, 2);
    // Every object is where the table says it is.
    const at = Number(/startxref\n(\d+)/.exec(s)[1]);
    s.slice(at).match(/\d{10} 00000 n/g).forEach((l, i) => assert.ok(s.startsWith(`${i + 1} 0 obj`, Number(l.slice(0, 10)))));
    assert.match(s, /\/XObject << \/I1 11 0 R >>/);
    // 16 × 4 px at 4 px to 4 mm, starting 2 px left and 1 px below the baseline
    const k = 72 / 25.4, op = /q 0 0 0 rg (.*) cm \/I1/.exec(s)[1].split(' ').map(Number);
    [16 * k, 0, 0, 4 * k, 8 * k, 19 * k].forEach((v, i) => assert.ok(Math.abs(op[i] - v) < 1e-3));
  } finally { setTextPainter(null); }
});

test('run lengths unpack to the same bytes', () => {
  const unpack = (s) => {
    const out = [];
    for (let i = 0; ;) {
      const n = s.charCodeAt(i++);
      if (n === 128) return out;
      if (n < 128) { for (let k = 0; k <= n; k++) out.push(s.charCodeAt(i++)); } else { for (let k = 0; k < 257 - n; k++) out.push(s.charCodeAt(i)); i++; }
    }
  };
  for (const b of [[], [1], [1, 1], [1, 2, 2, 3], Array(300).fill(0), Array.from({ length: 700 }, (_, i) => (i * i * 7) % 5), Array.from({ length: 400 }, (_, i) => i % 256)]) {
    assert.deepEqual(unpack(runLengths(Uint8Array.from(b))), b);
  }
});

test('long lines break and shorten in every script', () => {
  setTextPainter(fake);
  try {
    assert.deepEqual(wrapText('在板上画基线。然后量', 1, 5), ['在板上画基', '线。然后量']);
    for (const l of wrapText('从左端量 119.6 mm 向上', 1, 8)) assert.ok(textWidth(l, 1) <= 8, l);
    const cut = fitText('हिन्दी में लंबा नाम', 1, 6);
    assert.ok(cut.endsWith('…') && textWidth(cut, 1) <= 6);
    assert.ok(!/^\p{M}/u.test('हिन्दी में लंबा नाम'.slice(cut.length - 1)), 'no letter loses its vowel sign');
  } finally { setTextPainter(null); }
  assert.deepEqual(wrapText('one two  three', 3, 12), ['one two', 'three']);
});

test('cut files keep plain, distinct names whatever the tag is written in', () => {
  const [flat] = evaluatePart(defaultParams()).flats;
  const names = (tags) => cutFiles(tags.map((tag) => ({ ...flat, tag })), defaultCutOptions(), { format: 'dxf', separate: true, stem: 'x' }).map((f) => f.name.split('-t0')[0]);
  assert.deepEqual(names(['हॉपर', '漏斗', 'ホッパー-A', 'P1', 'p1', 'Codo ñ']), ['part_1', 'part_2', 'A_3', 'P1', 'p1_5', 'Codo_n']);
  assert.equal(new Set(names(['part_2', '漏斗', 'a', 'A', 'a_4'])).size, 5);
  assert.match(cutFiles([flat], defaultCutOptions(), { format: 'dxf', separate: false, stem: '漏斗' })[0].name, /^job-cut/);
});
