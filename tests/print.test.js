import test from 'node:test';
import assert from 'node:assert/strict';

import { defaultParams } from '../src/core/model.js';
import { evaluatePart } from '../src/parts/evaluate.js';
import { ringBounds, ringArea } from '../src/output/flat.js';
import { bestPlan, correct, defaultPrintOptions, planTiles, templatePDF, sheetName, turned } from '../src/output/print.js';
import { PDF, encode, textWidth, wrapText, fitText } from '../src/export/pdf.js';

const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg || ''} ${a} vs ${b}`);
const { flats } = evaluatePart({ ...defaultParams(), top: { kind: 'circle', d: 800 }, pieces: 2 });
const plate = (w, h) => ({
  tag: 'P1', name: 'Plate', qty: 1, hand: 'any', thickness: 3, density: 7850, face: 'outside',
  outline: [[0, 0], [w, 0], [w, h], [0, h]], holes: [], folds: [], marks: [], points: [], area: w * h, problem: '',
});
const K = 72 / 25.4;
/** Page streams, and every straight stroke on them in mm on the paper. */
function read(bytes) {
  const s = Buffer.from(bytes).toString('latin1');
  return [...s.matchAll(/MediaBox \[0 0 ([\d.]+) ([\d.]+)\][\s\S]*?stream\n([\s\S]*?)\nendstream/g)].map((m) => ({
    w: m[1] / K, h: m[2] / K, body: m[3],
    paths: [...m[3].matchAll(/^([-\d.]+ [-\d.]+ m(?: [-\d.]+ [-\d.]+ l)+)/gm)].map((p) => [...p[1].matchAll(/([-\d.]+) ([-\d.]+) [ml]/g)].map((q) => [q[1] / K, q[2] / K])),
    clip: (/q ([-\d.]+) ([-\d.]+) ([-\d.]+) ([-\d.]+) re W n/.exec(m[3]) || []).slice(1).map((v) => v / K),
  }));
}

test('the PDF is well formed: every offset in its index points at its object', () => {
  const s = Buffer.from(templatePDF(flats).pdf.toBytes()).toString('latin1');
  assert.ok(s.startsWith('%PDF-1.7') && s.endsWith('%%EOF\n'));
  const at = Number(/startxref\n(\d+)/.exec(s)[1]);
  assert.equal(s.slice(at, at + 4), 'xref');
  const rows = [...s.slice(at).matchAll(/^(\d{10}) 00000 n $/gm)].map((m) => Number(m[1]));
  rows.forEach((o, i) => assert.ok(s.startsWith(`${i + 1} 0 obj\n`, o), `object ${i + 1}`));
  for (const m of s.matchAll(/<< \/Length (\d+) >>\nstream\n/g)) assert.equal(s.substr(m.index + m[0].length + Number(m[1]), 10), '\nendstream');
  assert.ok(!/NaN|Infinity|undefined/.test(s));
  assert.match(s, /\/PrintScaling \/None/);
});

test('check lines measure 100 mm on every template sheet, across and up', () => {
  const pages = read(templatePDF(flats).pdf.toBytes()).filter((p) => p.clip.length);
  assert.ok(pages.length > 10);
  for (const p of pages) {
    const len = p.paths.filter((q) => q.length === 2).map(([a, b]) => [Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1])]);
    assert.ok(len.some(([x, y]) => y < 1e-6 && Math.abs(x - 100) < 1e-3), 'across');
    assert.ok(len.some(([x, y]) => x < 1e-6 && Math.abs(y - 100) < 1e-3), 'up');
  }
});

test('the outline is true size on paper, and sheets agree on every shared point', () => {
  for (const paper of ['a4', 'a3', 'letter', 'roll']) {
    for (const part of flats) {
      const plan = bestPlan(part, { paper });
      const { pdf } = templatePDF([part], { paper });
      const pages = read(pdf.toBytes()).filter((p) => p.clip.length);
      const used = plan.tiles.filter((t) => t.used);
      assert.equal(pages.length, used.length);
      const src = plan.turn ? turned(part) : part;
      pages.forEach((p, i) => {
        // Undo this sheet's window: the outline must land back on the part.
        const t = used[i], [cx, cy] = p.clip;
        const ring = p.paths.find((q) => q.length === src.outline.length);
        ring.forEach((q, k) => { near(q[0] - cx + t.x, src.outline[k][0], 2e-3); near(q[1] - cy + t.y, src.outline[k][1], 2e-3); });
      });
    }
  }
});

test('the sheets cover the whole outline, with the overlap shared', () => {
  const o = { ...defaultPrintOptions() };
  for (const [w, h] of [[50, 50], [181, 245], [400, 300], [1999, 37], [20, 3000]]) {
    const part = plate(w, h), plan = planTiles(part, { w: 210, h: 297 }, o);
    const used = plan.tiles.filter((t) => t.used);
    for (let k = 0; k <= 200; k++) {
      const f = k / 200;
      for (const p of [[w * f, 0], [w * f, h], [0, h * f], [w, h * f], [w * f, h * f]]) {
        assert.ok(used.some((t) => p[0] >= t.x + 1 && p[0] <= t.x + t.w - 1 && p[1] >= t.y + 1 && p[1] <= t.y + t.h - 1), `${w}x${h} at ${p}`);
      }
    }
    for (const t of plan.tiles) for (const u of plan.tiles) if (u.r === t.r && u.c === t.c + 1) near(t.x + t.w - u.x, o.overlap, 1e-9);
    for (const x of plan.joinsX) assert.equal(plan.tiles.filter((t) => t.r === 0 && x > t.x && x < t.x + t.w).length, 2, 'two sheets print each join');
  }
});

test('sheets with no metal on them are left out', () => {
  const L = { ...plate(1, 1), outline: [[0, 0], [1500, 0], [1500, 60], [60, 60], [60, 1500], [0, 1500]] };
  const plan = bestPlan(L);
  assert.ok(plan.sheets < plan.tiles.length / 2, `${plan.sheets} of ${plan.tiles.length}`);
});

test('everything stays on the paper, inside the margins', () => {
  for (const paper of ['a4', 'letter', 'a1', 'roll']) {
    for (const p of read(templatePDF(flats, { paper }).pdf.toBytes()).filter((x) => x.clip.length)) {
      const [x, y, w, h] = p.clip;
      assert.ok(x >= 10 && y >= 10 - 1e-6 && x + w <= p.w - 10 + 1e-3 && y + h <= p.h - 10 + 1e-3, paper);
    }
  }
});

test('a printer that is 1.5% short is put right on the next print', () => {
  const s = correct(1, 98.5);
  near(100 * s * 0.985, 100, 1e-9);
  near(correct(s, 100), s, 1e-12, 'a good second print changes nothing');
  const [page] = read(templatePDF([plate(100, 80)], { scaleX: s }).pdf.toBytes());
  const ring = page.paths.find((q) => q.length === 4 && Math.abs(Math.max(...q.map((v) => v[1])) - Math.min(...q.map((v) => v[1])) - 80) < 0.01);
  near((Math.max(...ring.map((q) => q[0])) - Math.min(...ring.map((q) => q[0]))) * 0.985, 100, 0.01);
  assert.throws(() => correct(1, 70), /fit to page/);
  assert.throws(() => correct(1, ''), /close to 100/);
});

test('long pieces print in one length along a roll', () => {
  const { flats: parts } = evaluatePart({ ...defaultParams(), mode: 'miter' });
  const plan = bestPlan({ ...parts[1] }, { paper: 'roll', rollWidth: 610 });
  assert.equal(plan.sheets, 1); assert.ok(plan.turn);
  near(ringArea(turned(parts[1]).outline), ringArea(parts[1].outline), 1e-3);
  near(ringBounds(turned(parts[1]).outline).h, ringBounds(parts[1].outline).w, 1e-9);
});

test('bad input is refused with a reason', () => {
  assert.throws(() => templatePDF([]), /no pattern/);
  assert.throws(() => templatePDF([{ ...plate(10, 10), problem: 'The pattern overlaps itself.' }]), /P1: The pattern overlaps/);
  assert.throws(() => templatePDF([plate(20000, 20000)]), /larger paper/);
  assert.throws(() => templatePDF([plate(10, 10)], { margin: 120 }), /too small/);
  assert.throws(() => templatePDF([plate(10, 10)], { paper: 'roll', rollWidth: 10 }), /roll width/);
});

test('text is encoded, measured, wrapped and cut to fit', () => {
  assert.deepEqual(encode('Ø5°'), [216, 53, 176]);
  assert.equal(String.fromCharCode(...encode('α=5')), 'alpha=5');
  assert.deepEqual(encode('हि'), [63, 63]);
  near(textWidth('Hello', 10), 22.78, 1e-9);
  for (const l of wrapText('the quick brown fox jumps over the lazy dog', 4, 30)) assert.ok(textWidth(l, 4) <= 30);
  assert.ok(textWidth(fitText('a very long name indeed', 4, 20), 4) <= 20);
  assert.equal(sheetName({ r: 27, c: 4 }), 'AB5');
  const p = new PDF('t'); p.addPage(100, 100).text(0, 0, 'a(b)\\', 3);
  assert.match(Buffer.from(p.toBytes()).toString('latin1'), /<612862295c> Tj/);
});
