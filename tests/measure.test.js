import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaultParams } from '../src/core/model.js';
import { findKind } from '../src/parts/index.js';
import { evaluatePart } from '../src/parts/evaluate.js';
import { flatLine, measureCSV, measureParts, measurePDF } from '../src/output/measure.js';
import { plateBOM, templateLine, bomPDF } from '../src/output/bom.js';

const near = (a, b, tol) => assert.ok(Math.abs(a - b) <= tol, `${a} vs ${b}`);
const rect = (x, y) => ({ kind: 'rect', x, y, radius: [0, 0, 0, 0] });
const one = (over, qty = 1, mark = 'P1') => ({ mark, name: 'Part', qty, result: evaluatePart({ ...defaultParams(), sizeRef: 'od', ...over }) });

test('tapers measure as average perimeter × centre line, by hand', () => {
  for (const [base, top, height, area] of [
    [rect(800, 600), rect(500, 400), 500, 1.150],
    [rect(800, 600), { kind: 'circle', d: 500 }, 500, (2.8 + Math.PI * 0.5) / 2 * 0.5],
    [rect(1200, 500), rect(600, 500), 400, 1.120],
  ]) near(measureParts([one({ base, top, height })]).billed, area, 1e-9);
});

test('inside and mid-thickness sizes are measured on the outside', () => {
  const at = (sizeRef) => measureParts([one({ base: rect(400, 300), top: rect(400, 300), height: 1000, thickness: 2, sizeRef })]).billed;
  near(at('od'), 1.4, 1e-9); near(at('mean'), 1.4 + 8 * 0.001, 1e-9); near(at('id'), 1.4 + 8 * 0.002, 1e-9);
});

test('an offset lengthens the centre line', () => {
  near(measureParts([one({ base: rect(400, 300), top: rect(400, 300), height: 400, offsetX: 300 })]).billed, 1.4 * 0.5, 1e-9);
});

test('a mitre bend measures its centre lines piece by piece', () => {
  const m = { ...defaultParams().miter, d: 600, sizeRef: 'od', radius: 900, angle: 90, pieces: 4 };
  const row = measureParts([one({ mode: 'miter', miter: m, thickness: 6 }, 2)]);
  const length = 6 * 900 * Math.tan(Math.PI / 12);
  near(row.groups[0].rows[0].length, length, 1e-6);
  near(row.billed, (2 * Math.PI * 600 * length) / 1e6, 1e-9);
});

test('totals are kept by metal and thickness, and a shape with no measure is named', () => {
  const bare = one({}, 1, 'P3');
  bare.result = { ...bare.result, def: { ...bare.result.def, measure: undefined } };
  const m = measureParts([one({}, 3), one({ thickness: 1.2 }, 1, 'P2'), bare]);
  assert.equal(m.groups.length, 2); assert.deepEqual(m.unmeasured, ['P3']);
  near(m.billed, m.groups.reduce((s, g) => s + g.billed, 0), 1e-12);
  assert.match(measureCSV(m), /No billing measure for P3/);
  assert.ok(measurePDF(m, { title: 'Job' }).toBytes().length);
});

test('a wrap-around template takes no metal and is not billed', () => {
  const p = { mode: 'miter', miter: { ...defaultParams().miter, surface: 'outside' }, thickness: 6 };
  const part = one(p);
  for (const f of part.result.flats) near(f.bounds.w, Math.PI * 610, 1e-6);
  const bom = plateBOM(part.result.flats);
  assert.equal(bom.groups.length, 0); assert.equal(bom.weight, 0);
  assert.match(templateLine(bom), /no metal needed: A, B/);
  assert.ok(bomPDF(bom).toBytes().length);
  assert.equal(measureParts([part]).groups.length, 0);
  assert.throws(() => measurePDF(measureParts([part])), /nothing to measure/);
});

test('the launch shapes measure as worked out by hand', () => {
  const at = (mode, own, thickness = 1) => {
    const m = measureParts([{ mark: 'P', name: '', qty: 1, result: evaluatePart({ ...defaultParams(), thickness, mode, [mode]: { ...findKind(mode).defaults, ...own } }) }]);
    assert.deepEqual(m.unmeasured, [], mode); assert.equal(m.groups.length, 1, mode);
    return m.billed * 1e6;
  };
  const P = 2 * (602 + 402);                                   // 600 × 400 inside, 1 mm sheet
  near(at('duct', { w: 600, h: 400, length: 1200 }), P * 1200, 1e-3);
  near(at('elbow', { w: 600, h: 400, throat: 600, angle: 90, end1: 50, end2: 70 }), P * (900 * Math.PI / 2 + 120), 1e-3);
  near(at('squareElbow', { w: 600, h: 400, angle: 90, end1: 150, end2: 150 }), P * (300 + 300 + 300), 1e-3);
  near(at('offset', { style: 'angled', w: 600, h: 400, dx: 300, dy: 0, run: 400, end1: 150, end2: 150 }), P * (500 + 300), 1e-3);
  // S-curve 300 across in 900: tan(half turn) = 300/900, radius = run / (2 sin turn)
  const turn = 2 * Math.atan(300 / 900);
  near(at('offset', { style: 'curve', w: 600, h: 400, dx: 300, run: 900, end1: 0, end2: 0 }), P * 2 * turn * (900 / (2 * Math.sin(turn))), 1e-2);
  near(at('hopper', { w1: 300, h1: 300, w2: 1500, h2: 1200, by: 'height', height: 1100, offX: 0, offY: 0, skirt1: 50, skirt2: 80 }), 1208 * 50 + 5408 * 80 + (1208 + 5408) / 2 * 1100, 1e-3);
  near(at('cylinder', { d: 800, sizeRef: 'od', length: 1200 }, 6), Math.PI * 800 * 1200, 1e-3);
  near(at('cylinder', { d: 800, sizeRef: 'id', length: 1200 }, 6), Math.PI * 812 * 1200, 1e-3);
  near(at('cone', { d1: 1000, d2: 400, sizeRef: 'od', by: 'height', height: 600 }, 3), Math.PI * 700 * 600, 1e-2);
  near(at('branch', { main: 300, mainT: 6, branch: 200, sizeRef: 'od', angle: 90, offset: 0, reach: 400, hole: 'template' }, 5), Math.PI * 200 * 250, 1e-3);
});

test('a flat cone is pointed out, because it takes far more metal than it bills', () => {
  const cone = (height, mark) => ({ ...one({ mode: 'cone', cone: { ...findKind('cone').defaults, d1: 2000, d2: 200, by: 'height', height } }), mark });
  const m = measureParts([cone(250, 'ROOF'), cone(3000, 'STEEP')]);
  assert.match(flatLine(m), /: ROOF\. /);
  assert.match(measureCSV(m), /Much more metal than area to bill: ROOF/);
  assert.equal(flatLine(measureParts([cone(3000, 'STEEP')])), '');
});
