import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LIMITS, cleanLimits, defaultLimits } from '../src/core/limits.js';
import { ALL_PRESETS, SHAPE_PRESETS, presetParams } from '../src/core/presets.js';
import { evaluatePart } from '../src/parts/evaluate.js';

const only = (id, value) => ({ ...defaultLimits(), [id]: { on: true, value } });
const hits = (params, limits) => evaluatePart(params, { limits }).issues.filter((w) => w.limit).map((w) => w.limit);
const own = (id, sizes) => { const p = presetParams(id); Object.assign(p[p.mode], sizes); return p; };

test('limits are off until the shop turns them on, and never block a part', () => {
  for (const { id } of [...ALL_PRESETS, ...SHAPE_PRESETS]) assert.deepEqual(hits(presetParams(id), defaultLimits()), [], id);
  const strict = Object.fromEntries(LIMITS.map((l) => [l.id, { on: true, value: l.least ? l.max : l.min }]));
  const seen = new Set();
  for (const { id } of [...ALL_PRESETS, ...SHAPE_PRESETS]) {
    const r = evaluatePart(presetParams(id), { limits: strict });
    assert.ok(r.ok, id);
    r.issues.filter((w) => w.limit).forEach((w) => { seen.add(w.limit); assert.equal(w.level, 'warn'); assert.ok(!/NaN|undefined/.test(w.text), w.text); });
  }
  assert.equal(seen.size, LIMITS.length, 'every limit is measured by some shape');
});

test('each limit warns on the right side of its value', () => {
  assert.deepEqual(hits(own('elbow-90', { w: 600, throat: 299 }), only('rectBend', 1)), ['rectBend']);
  assert.deepEqual(hits(own('elbow-90', { w: 600, throat: 300 }), only('rectBend', 1)), []);
  assert.deepEqual(hits(own('branch-90', { main: 300, branch: 210 }), only('branchSize', 0.67)), ['branchSize']);
  assert.deepEqual(hits(own('branch-90', { main: 300, branch: 200 }), only('branchSize', 0.67)), []);
  assert.deepEqual(hits(own('branch-45', { angle: 135 }), only('branchAngle', 45)), []);
  assert.deepEqual(hits(own('branch-45', { angle: 60 }), only('branchAngle', 45)), ['branchAngle']);
  // 90° in 3 pieces is cut at 22.5°, in 2 pieces at 45°.
  const bend = (pieces) => { const p = presetParams('miter-90-4'); p.miter.pieces = pieces; return p; };
  assert.deepEqual(hits(bend(3), only('miterCut', 22.5)), []); assert.deepEqual(hits(bend(2), only('miterCut', 22.5)), ['miterCut']);
  // 1200 down to 800 wide over 746.41 high: 15° each side.
  const r = { ...presetParams('rr-straight'), height: 200 / Math.tan(Math.PI / 12), offsetX: 0, offsetY: 0, sizeRef: 'mean' };
  r.base = { ...r.base, x: 1200, y: 600 }; r.top = { ...r.top, x: 800, y: 600 };
  assert.deepEqual(hits(r, only('taper', 30.01)), []); assert.deepEqual(hits(r, only('taper', 29.9)), ['taper']);
});

test('limits from storage are checked', () => {
  assert.deepEqual(cleanLimits(null), defaultLimits());
  assert.deepEqual(cleanLimits({ rectBend: { on: 'yes', value: 'x' }, taper: { on: true, value: 1e9 }, evil: 1 }), { ...defaultLimits(), taper: { on: true, value: 30 } });
  assert.deepEqual(cleanLimits({ rectBend: { on: true, value: 1 } }).rectBend, { on: true, value: 1 });
});
