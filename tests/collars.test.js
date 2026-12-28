/** Collars rolled and folded back up from the flat strip, then compared with the opening they stand on. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluatePart } from '../src/parts/evaluate.js';
import { defaultParams } from '../src/core/model.js';
import { surfaceTriangles } from '../src/export/mesh3d.js';

const part = (o) => evaluatePart({ ...defaultParams(), base: { kind: 'rect', x: 600, y: 400, radius: [0, 0, 0, 0] }, top: { kind: 'circle', d: 300 }, thickness: 1, sizeRef: 'id', collar1: 50, collar2: 80, ...o });
const near = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a} is not ${b}`);
const collars = (r) => r.flats.filter((f) => /collar/.test(f.name));
const errors = (r) => r.issues.filter((w) => w.level === 'error');

test('a round collar is the true girth by its length', () => {
  const r = part();
  assert.ok(r.ok);
  const c = r.flats.find((f) => f.name === 'Top collar');
  near(c.bounds.w, Math.PI * 301, 0.01, 'girth at mid-thickness');
  near(c.bounds.h, 80, 1e-9, 'length');
  assert.equal(c.folds.length, 0);
});

test('a square-cornered collar loses one bend deduction at each corner', () => {
  const c = part().flats.find((f) => f.name === 'Bottom collar');
  // Inside sizes 600 x 400, t = 1, r = 1, K = 0.44: flats run between tangent lines 1 mm from each inside corner.
  const flat = 2 * (598 + 398) + 4 * (Math.PI / 2) * 1.44;
  near(c.bounds.w, flat, 1e-6, 'blank length');
  assert.equal(c.folds.length, 4);
  const xs = c.folds.map((f) => f.a[0] - c.bounds.minx).sort((a, b) => a - b);
  // Its seam is on the middle of the 600 side: half a side, then 400, 600, 400.
  const half = (Math.PI / 4) * 1.44;
  near(xs[0], 299 + half, 1e-6, 'first fold');
  near(xs[1] - xs[0], 398 + 2 * half, 1e-6, 'short side');
  near(xs[2] - xs[1], 598 + 2 * half, 1e-6, 'long side');
});

test('the edge that meets the body is as long as the opening, for every shape of opening', () => {
  const tops = [{ kind: 'obround', x: 500, y: 200 }, { kind: 'ellipse', dx: 500, dy: 300 }, { kind: 'circle', d: 350 }, { kind: 'rect', x: 300, y: 260, radius: [30, 60, 0, 20] }];
  for (const top of tops) for (const pieces of [1, 2, 4]) for (const seamStation of [0, 1, 6]) {
    const r = part({ top, pieces, seamStation, tiltAngle: 20, tiltAzimuth: 30, offsetX: 40 });
    assert.ok(r.ok, JSON.stringify([top, r.issues]));
    const mine = collars(r).filter((f) => f.name.startsWith('Top'));
    const qty = mine.reduce((s, f) => s + f.qty, 0);
    assert.equal(qty, pieces);
    const g = r.model.metrics.topGirth, w = mine.reduce((s, f) => s + f.bounds.w * f.qty, 0);
    const square = top.kind === 'rect' ? 1 : 0; // one square corner, unless the seam falls in it
    const D = 2 * 1.5 - (Math.PI / 2) * 1.44;
    const lost = mine.reduce((s, f) => s + f.folds.length * f.qty, 0);
    assert.ok(lost <= square); // a seam in that corner takes half of the 1 mm thickness off both strips instead
    near(w, g - lost * D - (square - lost) * 1, square ? 0.01 : 1e-6, `${top.kind} ${pieces} ${seamStation}`);
  }
});

test('four strips that meet at square corners are cut to the inside sizes', () => {
  // Outside 600 x 400 in 4 mm: the inside is 592 x 392, and square-cut strips touch along the inside corner lines.
  const base = { kind: 'rect', x: 600, y: 400, radius: [0, 0, 0, 0] };
  const strips = (o) => collars(part({ base, sizeRef: 'od', thickness: 4, collar2: 0, pieces: 4, ...o })).flatMap((f) => Array(f.qty).fill(f.bounds.w)).sort((a, b) => a - b);
  strips({ seamStation: 0 }).forEach((w, i) => near(w, [392, 392, 592, 592][i], 1e-6, 'strip'));
  // Meeting on the middles of the sides instead, each has one bend and keeps the mid-thickness girth.
  const folded = strips({ seamStation: 1 });
  folded.forEach((w) => near(w, (596 + 396) / 2 - (2 * 6 - (Math.PI / 2) * (4 + 0.44 * 4)), 1e-6, 'corner piece'));
  // Rounded corners roll through the seam, so nothing comes off.
  near(strips({ seamStation: 0, base: { ...base, radius: [60, 60, 60, 60] } }).reduce((s, w) => s + w, 0), 2 * (596 + 396) - 8 * 58 + 2 * Math.PI * 58, 1e-3, 'rolled corners');
});

test('folded up, corners of different radius land in their own places', () => {
  // Walk the strip from the first seam: turning left at every fold and roll must close the ring.
  const base = { kind: 'rect', x: 600, y: 400, radius: [0, 80, 0, 40] };
  const r = part({ base, thickness: 0.001, collar2: 0 });
  const c = collars(r)[0];
  const right = c.bounds.maxx;
  // Seam on the middle of the back side; going round anticlockwise from above it runs left along that side.
  const stops = [...c.folds.map((f) => right - f.a[0]), ...c.marks.filter((m) => m.kind === 'layout').map((m) => right - m.a[0])].sort((a, b) => a - b);
  // First comes the back left corner, rolled at 80, so the straight part there is 300 - 80.
  near(stops[0], 220, 0.2, 'first corner after the seam');
  const folds = c.folds.map((f) => right - f.a[0]).sort((a, b) => a - b);
  // Then half pi of 80, the rest of the 400 side, and the square front left corner.
  near(folds[0], 220 + 40 * Math.PI + 320, 0.2, 'front left corner');
  near(folds[1], folds[0] + 560 + 20 * Math.PI + 360, 0.2, 'back right corner');
});

test('collars stand square to a sloping opening in the 3D files', () => {
  const r = part({ tiltAngle: 25, tiltAzimuth: 0 });
  const zs = surfaceTriangles(r.model).flat().map((p) => p[2]);
  near(Math.min(...zs), -50, 1e-9, 'lowest point');
  const n = [Math.sin((25 * Math.PI) / 180), 0, Math.cos((25 * Math.PI) / 180)];
  const c = [0, 0, 600];
  const out = surfaceTriangles(r.model).flat().map((p) => p.reduce((s, v, i) => s + (v - c[i]) * n[i], 0));
  near(Math.max(...out), 80, 1e-9, 'reach past the opening');
  // Closed with its caps, the surface holds a positive volume: nothing is inside out.
  const vol = (t) => t.reduce((s, [a, b, d]) => s + (a[0] * (b[1] * d[2] - b[2] * d[1]) - a[1] * (b[0] * d[2] - b[2] * d[0]) + a[2] * (b[0] * d[1] - b[1] * d[0])) / 6, 0);
  const plain = part({ tiltAngle: 25, tiltAzimuth: 0, collar1: 0, collar2: 0 });
  const added = vol(surfaceTriangles(r.model, { caps: true })) - vol(surfaceTriangles(plain.model, { caps: true }));
  near(added, 601 * 401 * 50 + Math.PI * 150.5 ** 2 * 80, 0.02 * added, 'volume the collars add');
});

test('joints, seams and problems', () => {
  const r = part({ joints: { joint: { type: 'lap', size: 12 }, end1: { type: 'flange', size: 25 } } });
  const c = r.flats.find((f) => f.name === 'Bottom collar');
  near(c.bounds.h, 50 + 12 + 25, 1e-6, 'lap one side, flange on the other');
  const plain = part({ collar1: 0, collar2: 0 });
  assert.equal(plain.flats.length, 1);
  assert.deepEqual(plain.flats[0].edges.map((e) => e.id).sort(), ['end1', 'end2', 'seam1', 'seam2']);
  assert.ok(errors(part({ collar1: -5 })).length);
  assert.ok(errors(part({ base: { kind: 'rect', x: 600, y: 8, radius: [0, 0, 0, 0] }, thickness: 5 })).length);
});
