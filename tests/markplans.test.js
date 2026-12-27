import test from 'node:test';
import assert from 'node:assert/strict';
import { ALL_PRESETS, presetParams } from '../src/core/presets.js';
import { CATALOGUE } from '../src/parts/catalogue.js';
import { evaluatePart } from '../src/parts/evaluate.js';
import { markPlans } from '../src/parts/markPlans.js';

const near = (a, b, tol = 1e-6) => Math.abs(a - b) <= tol;
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const marks = (params) => markPlans(evaluatePart(params));

test('every shape has a plan whose lengths can be read off a tape', () => {
  for (const { id } of CATALOGUE) {
    for (const { plan, name, face } of marks(presetParams(id))) {
      assert.ok(name && plan.steps.length > 1, id);
      assert.match(face, /^(inside|outside)$/, id);
      for (const s of plan.steps) for (const [label, v] of s.lengths) assert.ok(v >= 0 && Number.isFinite(v) && label, `${id}: ${label} ${v}`);
    }
  }
});

test('turning a part over mirrors every point and keeps every length between points', () => {
  for (const { id } of ALL_PRESETS) {
    const params = presetParams(id);
    const a = marks(params), b = marks({ ...params, faceUp: a[0].face === 'inside' ? 'outside' : 'inside' });
    a.forEach((one, i) => {
      const two = b[i];
      assert.notEqual(one.face, two.face, id);
      for (const k of Object.keys(one.plan.points)) {
        assert.ok(near(one.plan.points[k].p[0], -two.plan.points[k].p[0]) && near(one.plan.points[k].p[1], two.plan.points[k].p[1]), id);
      }
      two.plan.steps.forEach((s, n) => (s.arcs || []).forEach(([from, to], m) => {
        if (s.add.length === 1 && s.arcs.length === s.lengths.length) assert.ok(near(s.lengths[m][1], dist(two.plan.points[from].p, two.plan.points[to].p)), `${id} step ${n}`);
      }));
      const fold = one.plan.steps.find((s) => s.folds), turned = two.plan.steps.find((s) => s.folds);
      if (fold) assert.equal(fold.down + turned.down, fold.count, `${id}: up folds become down folds`);
    });
  }
});

test('lengths from the left end follow the sheet when it is turned', () => {
  const params = presetParams('miter-90-4');
  const [a] = marks(params), [b] = marks({ ...params, faceUp: 'inside' });
  const at = (m, n) => m.plan.steps[n].lengths.find(([l]) => /left/.test(l))[1];
  for (let n = 1; n < 6; n++) assert.ok(near(at(a, n) + at(b, n), a.piece.bounds.w), `line ${n}`);
});

test('allowances come last, with the size each edge grows', () => {
  const params = { ...presetParams('rc-concentric'), pieces: 1, joints: { seam: { type: 'lap', size: 25, size2: 0 }, end1: { type: 'gap', size: 3, size2: 0 } } };
  const [{ plan }] = marks(params);
  const step = plan.steps.find((s) => s.edges);
  assert.deepEqual(step.lengths.map(([, v]) => v).sort((x, y) => x - y), [3, 25]);
  assert.match(step.text, /Add the allowances outside the lines, and cut back/);
  assert.ok(plan.steps.indexOf(step) > plan.steps.findLastIndex((s) => s.add.length), 'after every point is marked');
  assert.equal(marks({ ...params, joints: {} })[0].plan.steps.some((s) => s.edges), false);
});
