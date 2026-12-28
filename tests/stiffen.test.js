/** Stiffening lines against panel sizes worked out by hand. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluatePart } from '../src/parts/evaluate.js';
import { markPlans } from '../src/parts/markPlans.js';
import { reportOf } from '../src/core/report.js';
import { cleanParams } from '../src/core/params.js';
import { defaultParams } from '../src/core/model.js';
import { presetParams } from '../src/core/presets.js';
import { isStiffening } from '../src/core/stiffen.js';
import { slimParams } from '../src/output/labels.js';

const near = (a, b, tol, what = '') => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a} is not ${b}`);
const L = (m) => Math.hypot(m.b[0] - m.a[0], m.b[1] - m.a[1]);
const lines = (r) => r.flats.flatMap((f) => f.marks.filter(isStiffening));
const duct = (stiffen, own = {}, more = {}) => evaluatePart({ mode: 'duct', thickness: 1, density: 7850, bend: { radius: 1, k: 0.44 }, duct: { w: 600, h: 400, length: 1200, sizeRef: 'id', split: 'panels', ...own }, stiffen, ...more });

test('a cross-break joins the corners of every wide panel, and only those', () => {
  const r = duct({ type: 'cross', spacing: 600, min: 450 });
  assert.ok(r.ok);
  const got = r.flats.flatMap((f) => f.marks.filter(isStiffening).map((m) => [f, m]));
  assert.equal(got.length, 2, 'one blank, made twice, 600 wide');
  for (const [f, m] of got) {
    assert.equal(f.qty, 2);
    near(L(m), Math.hypot(600, 1200) - 20, 1e-6, 'corner to corner, 10 mm short at each end');
    const mid = [(m.a[0] + m.b[0]) / 2, (m.a[1] + m.b[1]) / 2];
    near(mid[0], (f.bounds.minx + f.bounds.maxx) / 2, 1e-6); near(mid[1], (f.bounds.miny + f.bounds.maxy) / 2, 1e-6);
  }
});

test('beads and stiffeners run across the flow, evenly, no further apart than asked', () => {
  for (const [type, short] of [['bead', 20], ['stiffener', 0]]) {
    const r = duct({ type, spacing: 500, min: 0 });
    // 1200 long: 500 needs two lines, 400 apart, on each of the four sides.
    for (const f of r.flats) {
      const own = f.marks.filter(isStiffening), w = Math.min(f.bounds.w, f.bounds.h);
      assert.equal(own.length, 2);
      const tall = f.bounds.h > f.bounds.w, along = own.map((m) => (tall ? m.a[1] - f.bounds.miny : m.a[0] - f.bounds.minx)).sort((a, b) => a - b);
      near(along[0], 400, 1e-6); near(along[1], 800, 1e-6);
      for (const m of own) { near(L(m), w - short, 1e-6); near(tall ? m.a[1] - m.b[1] : m.a[0] - m.b[0], 0, 1e-6, 'square to the flow'); }
    }
    const table = reportOf(r).sections.find((s) => s.title === 'Panel stiffening');
    near(table.rows.reduce((s, x) => s + x[3], 0), 2 * 2 * (600 + 400) - 8 * short, 1e-6, 'total length');
  }
});

test('a folded duct is marked panel by panel, clear of the bends, and the cut size stays', () => {
  for (const split of ['one', 'halves', 'cover']) {
    const r = duct({ type: 'cross', spacing: 600, min: 0 }, { split }), plain = duct(undefined, { split });
    assert.equal(r.flats.reduce((s, f) => s + f.marks.filter(isStiffening).length * f.qty, 0), 8, split);
    assert.deepEqual(r.flats.map((f) => f.outline), plain.flats.map((f) => f.outline));
    for (const f of r.flats) for (const m of f.marks.filter(isStiffening)) for (const d of f.folds) {
      for (const p of [m.a, m.b]) assert.ok(Math.abs(p[0] - d.a[0]) > 2 || Math.abs(d.a[0] - d.b[0]) > 1, `${split} ${p} on a bend`);
    }
  }
});

test('transitions: a tapered wall takes lines, a triangle does not', () => {
  const taper = { ...defaultParams(), base: { kind: 'rect', x: 1000, y: 800, radius: [0, 0, 0, 0] }, top: { kind: 'rect', x: 600, y: 480, radius: [0, 0, 0, 0] }, height: 700, thickness: 0.001 };
  const r = evaluatePart({ ...taper, stiffen: { type: 'stiffener', spacing: 400, min: 450 }, collar1: 60 });
  assert.ok(r.ok);
  const own = lines(r);
  // The seam is up the middle of an 800 side, so that wall is marked as two halves.
  assert.equal(own.length, 5, 'one half-way up each wall, none on the collar');
  const got = own.map(L).sort((a, b) => a - b);
  [320, 320, 640, 800, 800].forEach((v, i) => near(got[i], v, 0.01, 'width half-way up'));
  const whole = evaluatePart({ ...taper, seamStation: 1, stiffen: { type: 'cross', spacing: 400, min: 450 } }), split = evaluatePart({ ...taper, stiffen: { type: 'cross', spacing: 400, min: 450 } });
  // Wall 800 to 480 wide on a slope of 700 rise and 200 run: a diagonal is 640 across and the slope up.
  const slope = Math.hypot(700, 200), diagonal = Math.hypot(640, slope);
  assert.equal(lines(whole).length, 8); assert.equal(lines(split).length, 10);
  near(Math.min(...lines(whole).map(L)), diagonal - 20, 0.05, 'whole wall');
  // Beside the seam the two parts of that diagonal run 800 : 480.
  const parts = lines(split).map(L).sort((a, b) => a - b).slice(0, 4);
  [480, 480, 800, 800].forEach((v, i) => near(parts[i], (diagonal * v) / 1280 - 10, 0.05, 'half a wall'));
  const round = evaluatePart({ ...taper, top: { kind: 'circle', d: 500 }, stiffen: { type: 'cross', spacing: 400, min: 0 } });
  assert.ok(round.ok); assert.equal(lines(round).length, 0);
  assert.ok(round.issues.some((w) => w.level === 'info' && /No flat panel/.test(w.text)));
});

test('hoppers and offsets take lines on every wall; joints and the face up do not move them', () => {
  for (const id of ['hopper-panels', 'hopper-collars', 'offset-angled', 'offset-two-plane']) {
    const r = evaluatePart({ ...presetParams(id), stiffen: { type: 'bead', spacing: 100, min: 0 } });
    assert.ok(r.ok && lines(r).length > 0, id);
  }
  const plain = duct({ type: 'cross', spacing: 600, min: 450 }), lap = duct({ type: 'cross', spacing: 600, min: 450 }, {}, { joints: { end1: { type: 'lap', size: 30 } }, faceUp: 'outside' });
  assert.deepEqual(lines(lap).map((m) => Math.round(L(m) * 1e6)), lines(plain).map((m) => Math.round(L(m) * 1e6)));
});

test('the marking steps show the lines, on either face, and settings survive saving', () => {
  for (const faceUp of ['inside', 'outside']) {
    const r = duct({ type: 'bead', spacing: 500, min: 450 }, {}, { faceUp }), plans = markPlans(r);
    const steps = plans.flatMap(({ plan, piece }) => plan.steps.filter((s) => /bead/.test(s.text)).map((s) => [plan, piece, s]));
    assert.equal(steps.length, 2);
    for (const [plan, piece, s] of steps) near(plan.points[s.add[0]].p[0] - piece.bounds.minx, s.lengths[0][1], 1e-6, faceUp);
  }
  const p = cleanParams(duct({ type: 'bead', spacing: 500, min: 450 }).params);
  assert.deepEqual(p.stiffen, { type: 'bead', spacing: 500, min: 450 });
  assert.equal(cleanParams({ ...p, stiffen: { type: 'rivets' } }).stiffen, undefined);
  const slim = slimParams({ ...p, bend: { radius: 3, k: 0.4 } });
  assert.deepEqual([slim.stiffen, slim.bend], [p.stiffen, { radius: 3, k: 0.4 }], 'a label opens the same part');
});
