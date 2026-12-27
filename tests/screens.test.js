import test from 'node:test';
import assert from 'node:assert/strict';
import { PRESETS, MITER_PRESETS, SHAPE_PRESETS, presetParams } from '../src/core/presets.js';
import { formatLength, formatWeight, LENGTH_UNITS } from '../src/core/units.js';
import { cleanParams } from '../src/core/params.js';
import { kindOf } from '../src/parts/index.js';
import { getPath } from '../src/parts/fields.js';
import { CATALOGUE, FAMILIES, searchCatalogue } from '../src/parts/catalogue.js';

const near = (a, b, tol = 1e-6) => Math.abs(a - b) <= tol;
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const ALL = [...PRESETS, ...MITER_PRESETS, ...SHAPE_PRESETS];
const parts = ALL.map((x) => {
  const params = presetParams(x.id), kind = kindOf(params), model = kind.build(params);
  return { id: x.id, params, kind, model, dev: kind.develop(model) };
});

test('lengths and weights read the way a shop writes them', () => {
  assert.equal(formatLength(1200, 'mm', 0), '1200');
  assert.equal(formatLength(1200, 'cm', 1), '120');
  assert.match(formatLength(600, 'in', 1), /^23 5\/8/);
  assert.match(formatLength(304.8 * 3, 'ft', 1), /^3/);
  assert.match(formatWeight(1, 'lb', 1), /2\.2/);
  for (const u of LENGTH_UNITS) assert.ok(!/NaN|undefined/.test(formatLength(0, u.id, 1) + formatLength(-12.5, u.id, 1)), u.id);
});

test('every shape is in the catalogue once, in a known family, and searchable', () => {
  assert.deepEqual(CATALOGUE.map((c) => c.id).sort(), ALL.map((p) => p.id).sort());
  for (const c of CATALOGUE) {
    assert.ok(FAMILIES.some((f) => f.id === c.family), c.id);
    assert.ok(searchCatalogue(c.name, '').some((x) => x.id === c.id), `${c.name} is found by its own name`);
  }
  assert.equal(searchCatalogue('zzzz', '').length, 0);
});

test('each definition describes inputs that exist and dimensions that can be edited', () => {
  for (const { id, params, kind, model } of parts) {
    const ui = { perCorner: { base: false, top: false } };
    const numbers = kind.tabs.flatMap(([tab]) => kind.fields(params, tab, ui)).filter((f) => f.type === 'number');
    for (const f of numbers) assert.ok(Number.isFinite(getPath(params, f.key)), `${id}: ${f.key}`);
    for (const d of kind.dims(model)) assert.ok(numbers.some((f) => f.key === d.key), `${id}: ${d.key} on the drawing has no input`);
    assert.ok(kind.name(params).length > 3 && !/undefined|NaN/.test(kind.name(params)), id);
  }
});

test('marking out by arcs: every point is fixed by two true lengths from known points', () => {
  for (const { id, kind, model, dev } of parts) {
    for (const piece of dev.pieces) {
      const plan = kind.plan(model, piece);
      const known = new Set();
      for (const [i, step] of plan.steps.entries()) {
        assert.ok(step.text && !/undefined|NaN/.test(step.text), `${id} step ${i}`);
        for (const [, v] of step.lengths) assert.ok(Number.isFinite(v), `${id} step ${i} length`);
        for (const [n, [from, to]] of (step.arcs || []).entries()) {
          assert.ok(known.has(from) || !step.add.includes(from), `${id} step ${i}: swings from an unmarked point`);
          if (step.add.length === 1 && step.arcs.length === step.lengths.length) assert.ok(near(step.lengths[n][1], dist(plan.points[from].p, plan.points[to].p)), `${id} step ${i}: length`);
        }
        step.add.forEach((k) => known.add(k));
      }
      assert.equal(known.size, Object.keys(plan.points).length, `${id}: every point gets marked`);
    }
  }
});

test('parts from files and links are cleaned', () => {
  for (const { id, params } of parts) {
    const back = cleanParams(JSON.parse(JSON.stringify(params)));
    assert.equal(kindOf(back).name(back), kindOf(params).name(params), id);
  }
  assert.throws(() => cleanParams(null));
  assert.throws(() => cleanParams({ ...presetParams('rc-concentric'), height: '<img>' }));
  const odd = cleanParams({ ...presetParams('rc-concentric'), evil: '<script>' });
  assert.ok(!('evil' in odd));
});
