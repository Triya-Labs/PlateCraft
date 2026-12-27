/**
 * Reference parts: at least three of every kind, with the sizes and areas a
 * fabricator can work out on paper. The arithmetic is written out beside each
 * one and uses nothing from the app, so a change that moves a cut line fails here.
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import { evaluatePart } from '../src/parts/evaluate.js';
import { defaultParams } from '../src/core/model.js';
import { defaultMiterParams } from '../src/core/miter.js';
import { findKind } from '../src/parts/index.js';

const { PI, tan, sin, cos, hypot, sqrt } = Math;
const rad = (d) => (d * PI) / 180;
/** Metal used by a bend, and what it takes off sizes to the outside or inside corner. */
const used = (a, r, t, k = 0.44) => a * (r + k * t);
const offOutside = (a, r, t) => 2 * tan(a / 2) * (r + t) - used(a, r, t);
const offInside = (a, r, t) => 2 * tan(a / 2) * r - used(a, r, t);
const Q = PI / 2;

const flats = (mode, own, t, ref = 'id') => {
  const base = { ...defaultParams(), thickness: t, density: 7850, allowance: 0, sizeRef: ref, bend: { radius: t, k: 0.44 } };
  const p = mode === 'transition' ? { ...base, ...own } : { ...base, mode, [mode]: { ...JSON.parse(JSON.stringify(findKind(mode).defaults || {})), ...own, sizeRef: ref } };
  const r = evaluatePart(p);
  assert.deepEqual(r.issues.filter((i) => i.level === 'error').map((i) => i.text), []);
  assert.ok(r.flats.length);
  return r.flats;
};
const area = (list) => list.reduce((s, f) => s + f.area * f.qty, 0);
const girth = (list) => list.reduce((s, f) => s + f.bounds.w * f.qty, 0);
const near = (got, want, tol, msg) => assert.ok(Math.abs(got - want) <= tol, `${msg}: expected ${want}, got ${got}`);

/** Each case returns [what, got, worked out, tolerance] rows. */
const REFERENCE = {
  transition: [
    ...[['id', 3], ['mean', 0], ['od', -3]].map(([ref, grow]) => () => {
      // Straight 800 × 500 duct, 600 high, 3 mm: mid-thickness girth less four brake corners.
      const end = { kind: 'rect', x: 800, y: 500, radius: [0, 0, 0, 0] };
      const f = flats('transition', { base: end, top: end, height: 600 }, 3, ref);
      const g = 2 * (800 + 500 + 2 * grow) - 4 * (2 * tan(PI / 4) * 4.5 - used(Q, 3, 3));
      return [['area', area(f), g * 600, 0.01]];
    }),
  ],
  miter: [
    ...[['id', 3], ['mean', 0], ['od', -3]].map(([ref, grow]) => () => {
      // Four-piece 90° round bend: three joints of 15° half angle, 2R·tan 15° of centreline each.
      const f = flats('miter', { ...defaultMiterParams(), section: 'circle', d: 400, radius: 600, angle: 90, pieces: 4, surface: 'neutral' }, 3, ref);
      return [['area', area(f), PI * (400 + grow) * 3 * 2 * 600 * tan(rad(15)), 60]];
    }),
  ],
  cylinder: [
    () => [['girth', girth(flats('cylinder', { d: 600, length: 1000, plates: 1 }, 10, 'id')), PI * 610, 1e-6]],
    () => [['girth', girth(flats('cylinder', { d: 600, length: 1000, plates: 2 }, 10, 'od')), PI * 590, 1e-6]],
    // A 30° cut leaves the mean length, and so the area, unchanged.
    () => [['area', area(flats('cylinder', { d: 600, length: 1000, cut2: 30, plates: 1 }, 10, 'mean')), PI * 600 * 1000, 400]],
  ],
  cone: [
    // Mean Ø800 to Ø400 over 600 high: half the sum of the girths, times the slant.
    () => [['area', area(flats('cone', { d1: 800, d2: 400, by: 'height', height: 600, plates: 1 }, 3, 'mean')), PI * 600 * hypot(200, 600), 1e-3]],
    () => [['area', area(flats('cone', { d1: 800, d2: 0, by: 'slant', slant: 500, plates: 2 }, 3, 'mean')), PI * 400 * 500, 1e-3]],
    () => {
      // Inside sizes in 10 mm: the middle of the plate is 5·cos a further out at both ends.
      const slant = hypot(200, 600), out = 5 * (600 / slant);
      return [['area', area(flats('cone', { d1: 800, d2: 400, by: 'height', height: 600, plates: 1 }, 10, 'id')), PI * (600 + 2 * out) * slant, 1e-3]];
    },
  ],
  duct: [
    // One piece folds at three corners, halves at one each, panels at none.
    () => [['girth', girth(flats('duct', { w: 600, h: 400, length: 1000, split: 'one' }, 1.2, 'id')), 2000 - 3 * offInside(Q, 1.2, 1.2), 1e-6]],
    () => [['girth', girth(flats('duct', { w: 600, h: 400, length: 1000, split: 'halves' }, 1.2, 'od')), 2 * (597.6 + 397.6) - 2 * offInside(Q, 1.2, 1.2), 1e-6]],
    () => [['area', area(flats('duct', { w: 600, h: 400, length: 1000, split: 'panels' }, 1.2, 'id')), 2000 * 1000, 1e-3]],
  ],
  elbow: [90, 45, 60].map((deg) => () => {
    const a = rad(deg), f = flats('elbow', { w: 400, h: 300, throat: 200, angle: deg, end1: 50, end2: 50 }, 1, 'id');
    const by = (n) => f.find((x) => x.name.toLowerCase().includes(n));
    return [
      ['cheek', by('cheek').area, 400 * 100 + (a / 2) * (600 ** 2 - 200 ** 2), 1e-3],
      ['heel wrapper', by('heel').bounds.w, 100 + a * 600.5, 1e-6],
      ['throat wrapper', by('throat').bounds.w, 100 + a * 199.5, 1e-6],
    ];
  }),
  squareElbow: [90, 45, 60].map((deg) => () => {
    const a = rad(deg), f = flats('squareElbow', { w: 400, h: 300, angle: deg, end1: 100, end2: 100, heel: 'square', heelRadius: 50, vanes: 'no', vaneRadius: 100, vaneGap: 80, vaneEdge: 0 }, 1, 'id');
    const by = (n) => f.find((x) => x.name.toLowerCase().includes(n));
    return [
      ['cheek', by('cheek').area, 400 * 200 + 400 * 400 * tan(a / 2), 1e-3],
      ['heel wrapper', by('heel').bounds.w, 200 + 800 * tan(a / 2) - offInside(a, 1, 1), 1e-6],
      ['throat wrapper', by('throat').bounds.w, 200 - offOutside(a, 1, 1), 1e-6],
    ];
  }),
  hopper: [[1000, 800, 600], [1000, 1000, 400], [900, 600, 1000]].map(([w, h, z]) => () => {
    // Four trapeziums from a 300 × 200 outlet, each as tall as its own slope.
    const f = flats('hopper', { w1: 300, h1: 200, w2: w, h2: h, by: 'height', height: z, angle: 60, offX: 0, offY: 0, skirt1: 0, skirt2: 0, split: 'panels' }, 2, 'id');
    return [['area', area(f), (300 + w) * hypot(z, (h - 200) / 2) + (200 + h) * hypot(z, (w - 300) / 2), 1e-3]];
  }),
  offset: [150, 250, 300].map((dx) => () => {
    // Two flat cheeks shifted sideways keep their area; the two wrappers follow the slope.
    const f = flats('offset', { style: 'curve', joint: 'mitred', w: 300, h: 300, dx, dy: 0, run: 1200, end1: 50, end2: 50 }, 1, 'id');
    const R = (dx * dx + 1200 * 1200) / (4 * dx), centre = 100 + 2 * R * 2 * Math.atan(dx / 1200);
    return [['cheek', f.find((x) => /heek/.test(x.name)).area, 300 * centre, 1e-3], ['wrapper', f.find((x) => /wrapper/.test(x.name)).bounds.w, centre, 1e-6]];
  }),
  branch: [90, 60, 45].map((deg) => () => {
    // A thin Ø200 branch on a Ø400 main. A line of the branch at (u, v) from its axis
    // meets the main where the height is √(200² − v²), so it stops (√(200² − v²) − u·cos a) / sin a
    // from the main's axis. The longest line is the smallest of these round the pipe.
    const T = 0.001;
    const f = flats('branch', { main: 400, mainT: T, branch: 200, angle: deg, offset: 0, reach: 900, fit: 'on', gap: 2, seam: 'heel', divisions: 16, surface: 'neutral', hole: 'template', mainLength: 3000, position: 1500 }, T, 'od')[0];
    const a = rad(deg);
    let least = Infinity;
    for (let i = 0; i < 3600; i++) {
      const u = 100 * cos(rad(i / 10)), v = 100 * sin(rad(i / 10));
      least = Math.min(least, (sqrt(200 ** 2 - v * v) - u * cos(a)) / sin(a));
    }
    return [['girth', f.bounds.w, PI * 200, 0.01], ['longest line', f.bounds.h, 900 - least, 0.05]];
  }),
  profile: [
    () => [['width', girth(flats('profile', { form: 'custom', legs: [50, 100, 50], turns: [90, 90], length: 500 }, 2, 'od')), 200 - 2 * offOutside(Q, 2, 2), 1e-6]],
    () => [['width', girth(flats('profile', { form: 'custom', legs: [50, 100, 50], turns: [90, -90], length: 500 }, 2, 'od')), 200 - 2 * offOutside(Q, 2, 2), 1e-6]],
    () => [['width', girth(flats('profile', { form: 'custom', legs: [40, 60], turns: [60], length: 500 }, 3, 'id')), 100 - offInside(rad(60), 3, 3), 1e-6]],
  ],
  tray: [[400, 300, 50], [250, 250, 80], [1000, 600, 120]].map(([w, l, h]) => () => {
    const f = flats('tray', { w, l, h, lip: 0, tab: 0 }, 2, 'od')[0], off = 2 * offOutside(Q, 2, 2);
    return [['blank across', f.bounds.w, w + 2 * h - off, 1e-6], ['blank along', f.bounds.h, l + 2 * h - off, 1e-6]];
  }),
};

for (const [mode, cases] of Object.entries(REFERENCE)) {
  test(`reference parts: ${mode}`, () => {
    assert.ok(cases.length >= 3);
    cases.forEach((run, i) => { for (const [what, got, want, tol] of run()) near(got, want, tol, `case ${i + 1}, ${what}`); });
  });
}
