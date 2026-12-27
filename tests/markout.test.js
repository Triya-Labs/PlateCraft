import test from 'node:test';
import assert from 'node:assert/strict';

import { defaultParams } from '../src/core/model.js';
import { makeFlat } from '../src/core/flat.js';
import { edgeGrowth } from '../src/core/joints.js';
import { evaluatePart } from '../src/parts/evaluate.js';
import { PRESETS, presetParams } from '../src/core/presets.js';
import { ringBounds } from '../src/output/flat.js';
import { allowanceRows, coordinates, foldRows, markoutPDF, planFor } from '../src/output/markout.js';

const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg || ''} ${a} vs ${b}`);
const textOf = (pdf) => pdf.pages.map((p) => p.ops.join('\n')).join('\n').match(/<([0-9a-f]*)> Tj/g).map((m) => Buffer.from(m.slice(1, -4), 'hex').toString('latin1'));
const all = PRESETS.map((p) => evaluatePart(presetParams(p.id))).concat([evaluatePart({ ...defaultParams(), mode: 'miter' })]).filter((r) => r.ok);
const flange = makeFlat({
  tag: 'X', name: 'Flange', thickness: 3, outline: [[10, 20], [310, 20, 0.4], [310, 220], [10, 220]],
  holes: [[[90, 120, 1], [50, 120, 1]]], folds: [{ a: [110, 20], b: [110, 220], angle: 90, dir: 'up' }],
});

test('every piece gets its own steps, with its own numbers', () => {
  for (const r of all) {
    for (const flat of r.flats) {
      const plan = planFor(r, flat);
      assert.ok(plan, `${r.def.name(r.params)} ${flat.tag}`);
      for (const q of flat.points) {
        const away = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
        const drawn = plan.steps.flatMap((s) => s.lines).some(([i, j]) => {
          const a = plan.points[i].p, b = plan.points[j].p;
          return Math.abs(away(a, q.p) + away(q.p, b) - away(a, b)) < 1e-6;
        });
        assert.ok(drawn || Object.values(plan.points).some((p) => away(p.p, q.p) < 1e-3), `${flat.tag}: point ${q.label}`);
      }
    }
  }
  const two = evaluatePart({ ...defaultParams(), base: { kind: 'rect', x: 400, y: 300, radius: [0, 0, 0, 0] }, top: { kind: 'circle', d: 200 }, height: 250, pieces: 2 });
  const names = two.flats.map((f) => planFor(two, f).steps[0].text);
  assert.equal(new Set(names).size, two.flats.length, 'pieces of the same shape keep their own numbers');
});

test('following the arc steps with trammels alone rebuilds the pattern', () => {
  const r = evaluatePart({ ...defaultParams(), top: { kind: 'circle', d: 800 }, pieces: 2 });
  for (const flat of r.flats) {
    const plan = planFor(r, flat), at = {};
    for (const s of plan.steps) {
      if (s.folds || !s.add.length) continue;
      if (s.add.length === 2) { at[s.add[0]] = [0, 0]; at[s.add[1]] = [0, s.lengths[0][1]]; continue; }
      const [[a], [b]] = s.arcs, [ra, rb] = s.lengths.map((l) => l[1]);
      const [p, q] = [at[a], at[b]], d = Math.hypot(q[0] - p[0], q[1] - p[1]);
      const u = (ra * ra - rb * rb + d * d) / (2 * d), h = Math.sqrt(Math.max(0, ra * ra - u * u));
      const e = [(q[0] - p[0]) / d, (q[1] - p[1]) / d];
      const both = [1, -1].map((k) => [p[0] + e[0] * u - k * e[1] * h, p[1] + e[1] * u + k * e[0] * h]);
      // The marker takes the crossing on the bare side: the one that matches the picture.
      const err = (c) => Object.keys(at).reduce((t, i) => t + Math.abs(Math.hypot(c[0] - at[i][0], c[1] - at[i][1]) - Math.hypot(plan.points[s.add[0]].p[0] - plan.points[i].p[0], plan.points[s.add[0]].p[1] - plan.points[i].p[1])), 0);
      at[s.add[0]] = err(both[0]) < err(both[1]) ? both[0] : both[1];
    }
    const ids = Object.keys(at);
    for (const i of ids) for (const j of ids) near(Math.hypot(at[i][0] - at[j][0], at[i][1] - at[j][1]), Math.hypot(plan.points[i].p[0] - plan.points[j].p[0], plan.points[i].p[1] - plan.points[j].p[1]), 0.01, `${i} to ${j}`);
  }
});

test('coordinates start at the lower left corner and reach every corner once', () => {
  for (const r of all) {
    for (const flat of r.flats) {
      const rows = coordinates(flat), b = ringBounds(flat.outline);
      assert.equal(new Set(rows.map((x) => x.label)).size, rows.length, 'names do not repeat');
      for (const x of rows) assert.ok(x.x >= -1e-6 && x.y >= -1e-6 && x.x <= b.w + 1e-6 && x.y <= b.h + 1e-6);
    }
  }
  const rows = coordinates(flange);
  assert.deepEqual(rows.map((x) => [x.label, x.x, x.y]), [['c1', 0, 0], ['c2', 300, 0], ['c3', 300, 200], ['c4', 0, 200], ['f1', 100, 0], ['f2', 100, 200]]);
  assert.deepEqual(foldRows(flange, rows).map((x) => [x.where, x.length, x.angle]), [['f1 to f2', 200, 90]]);
});

test('the sheet states steps, curves, folds and a check, in the chosen unit', () => {
  const text = textOf(markoutPDF([{ flat: flange, plan: null }]));
  assert.ok(text.includes('radius 145 mm, centre 195 mm along and 100 mm up'), 'the curve by centre and radius');
  assert.ok(text.includes('radius 20 mm, centre 60 mm along and 100 mm up'), 'the hole');
  assert.ok(text.some((s) => /c1 to c3 must measure 360\.6 mm/.test(s)));
  const inch = textOf(markoutPDF([{ flat: flange, plan: null }], { units: { length: 'in' } }));
  assert.ok(!inch.some((s) => /\d mm/.test(s)), 'no millimetres on an inch sheet');
});

test('sheets for every catalogue shape stay on the page', () => {
  for (const r of all) {
    const pdf = markoutPDF(r.flats.map((flat) => ({ flat, plan: planFor(r, flat) })), { units: { length: 'ft' } });
    for (const p of pdf.pages) {
      const s = p.ops.join('\n');
      assert.ok(!/NaN|undefined/.test(s));
      for (const m of s.matchAll(/([-\d.]+) ([-\d.]+) Tm/g)) assert.ok(m[1] > 0 && m[1] < 595 - 30 && m[2] > 14 && m[2] < 842, `text at ${m[1]}, ${m[2]}`);
    }
  }
  assert.throws(() => markoutPDF([{ flat: { ...flange, problem: 'The pattern overlaps itself' }, plan: null }]), /X: The pattern overlaps/);
});

test('with joints, the marked line plus the listed allowances is the cut line', () => {
  const joints = { seam: { type: 'lap', size: 20 }, joint: { type: 'gap', size: 4 }, end1: { type: 'lap', size: 15 } };
  for (const p of [{ mode: 'miter' }, { mode: 'transition' }]) {
    const r = evaluatePart({ ...defaultParams(), ...p, joints });
    for (const flat of r.flats) {
      const rows = coordinates(flat), list = allowanceRows(flat, rows, r.params.joints);
      const perimeter = (e) => { let s = 0; for (let i = e.from; i !== e.to; i = (i + 1) % flat.outline.length) { const a = flat.outline[i], b = flat.outline[(i + 1) % flat.outline.length]; s += Math.hypot(a[0] - b[0], a[1] - b[1]); } return s; };
      // Net area grown by each edge's width comes to the cut area, but for the corners.
      const added = flat.edges.reduce((t, e) => t + perimeter(e) * edgeGrowth(e.id, r.params.joints).d, 0);
      assert.ok(Math.abs(flat.area - flat.netArea - added) < 0.12 * Math.abs(added) + 2000, `${flat.tag}: ${flat.area - flat.netArea} vs ${added}`);
      assert.equal(list.length, flat.edges.filter((e) => edgeGrowth(e.id, r.params.joints).d).length);
      assert.ok(list.length, flat.tag);
      const text = textOf(markoutPDF([{ flat, plan: planFor(r, flat), joints: r.params.joints }]));
      assert.ok(text.some((t) => t.startsWith('Then draw the cut line')));
      for (const e of list) assert.ok(text.includes(`${Math.abs(e.d)} mm ${e.d > 0 ? 'outside' : 'inside'}`), e.where);
    }
  }
  assert.deepEqual(allowanceRows(evaluatePart(defaultParams()).flats[0], [], undefined), []);
});
