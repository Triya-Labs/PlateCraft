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
  tap: [
    () => [['round', area(flats('tap', { style: 'round', d: 200, length: 150 }, 1, 'id').filter((f) => !f.template)), PI * 201 * 150, 1e-3]],
    () => {
      // Ø300 to Ø200 over 120: slant √(50² + 120²) = 130, and mid-thickness is ½·120/130 further out.
      const f = flats('tap', { style: 'cone', d: 200, base: 300, length: 120 }, 1, 'id').filter((x) => !x.template);
      return [['cone', area(f), PI * (250 + 120 / 130) * 130, 1e-3]];
    },
    () => {
      const f = flats('tap', { style: 'straight', w: 300, h: 200, length: 150, split: 'panels' }, 1, 'id').filter((x) => !x.template);
      return [['straight', area(f), 2 * (300 + 200) * 150, 1e-3]];
    },
  ],
  coneTap: [0, 15, -15].map((shift) => () => {
    // The lines at the front and back of the main stop at the height √(250² − y²) where they meet it.
    const f = flats('coneTap', { main: 500, mainT: 0.001, d: 200, base: 300, offset: shift, reach: 400 }, 0.001, 'mean')[0];
    // Slope 50 out in 150 down. Longest line by walking down each one to the main.
    const s = hypot(50, 150);
    let most = 0;
    for (let i = 0; i < 720; i++) {
      let lo = 0, hi = 2 * s;
      for (let k = 0; k < 60; k++) {
        const m = (lo + hi) / 2, r = 100 + (50 / s) * m, y = shift + r * sin(rad(i / 2)), z = 400 - (150 / s) * m;
        if (hypot(y, z) > 250 && z > 0) lo = m; else hi = m;
      }
      most = Math.max(most, lo);
    }
    // The top arc of the pattern has the radius from the apex: 100·s/50.
    const apexTop = (100 * s) / 50, ends = f.edges.find((e) => e.id === 'joint1');
    const top = f.edges.find((e) => e.id === 'end2'), n = f.outline.length;
    const run = (e) => { const p = []; for (let i = e.from; ; i = (i + 1) % n) { p.push(f.outline[i]); if (i === e.to && p.length > 1) return p; } };
    const t = run(top), [p, q, r] = [t[0], t[Math.floor(t.length / 3)], t[Math.floor((2 * t.length) / 3)]];
    const D = 2 * (p[0] * (q[1] - r[1]) + q[0] * (r[1] - p[1]) + r[0] * (p[1] - q[1])), S = (v) => v[0] ** 2 + v[1] ** 2;
    const c = [(S(p) * (q[1] - r[1]) + S(q) * (r[1] - p[1]) + S(r) * (p[1] - q[1])) / D, (S(p) * (r[0] - q[0]) + S(q) * (p[0] - r[0]) + S(r) * (q[0] - p[0])) / D];
    return [['top radius', hypot(p[0] - c[0], p[1] - c[1]), apexTop, 0.01], ['longest line', Math.max(...run(ends).map((v) => hypot(v[0] - c[0], v[1] - c[1]))) - apexTop, most, 0.02]];
  }),
  pipeCone: [0, 20, -10].map((rise) => () => {
    // On the centre plane the pipe's top and bottom lines are straight lines meeting the cone's side, r = 500 − z·350/900.
    const f = flats('pipeCone', { d1: 1000, d2: 300, height: 900, coneT: 0.001, d: 200, angle: rise, level: 350, offset: 0, reach: 800, surface: 'neutral' }, 0.001, 'mean').find((x) => x.name === 'Pipe');
    const a = rad(rise);
    let least = Infinity;
    for (let i = 0; i < 1440; i++) {
      const u = 100 * cos(rad(i / 4)), v = 100 * sin(rad(i / 4));
      let lo = 0, hi = 800;
      for (let k = 0; k < 60; k++) {
        const s = (lo + hi) / 2, x = s * cos(a) - u * sin(a), z = 350 + s * sin(a) + u * cos(a);
        if (hypot(x, v) > 500 - (z * 350) / 900) hi = s; else lo = s;
      }
      least = Math.min(least, hi);
    }
    return [['girth', f.bounds.w, PI * 200, 0.01], ['longest line', f.bounds.h, 800 - least, 0.02]];
  }),
  node: [90, 60, 45].map((deg) => () => {
    // One Ø100 branch on a Ø200 main, thin: the shortest reach is on the line at (u, v).
    const f = flats('node', { main: 200, count: 1, d1: 100, a1: deg, turn1: 0, l1: 500, surface: 'neutral' }, 0.001, 'mean')[0];
    const a = rad(deg);
    let least = Infinity;
    for (let i = 0; i < 3600; i++) least = Math.min(least, (sqrt(100 ** 2 - (50 * sin(rad(i / 10))) ** 2) - 50 * cos(rad(i / 10)) * cos(a)) / sin(a));
    return [['girth', f.bounds.w, PI * 100, 0.01], ['longest line', f.bounds.h, 500 - least, 0.02]];
  }),
  ypiece: [500, 600, 800].map((spread) => () => {
    // Outlet arcs keep their true length, and the crotch line of a leg is the one inside the inlet's far side.
    const f = flats('ypiece', { d1: 600, d2: 300, legs: 2, spread, height: 700 }, 1, 'mean')[0], n = f.outline.length;
    const len = (id) => f.edges.filter((e) => e.id === id).reduce((s, e) => { let d = 0; for (let i = e.from; i !== e.to; i = (i + 1) % n) { const p = f.outline[i], q = f.outline[(i + 1) % n]; d += hypot(p[0] - q[0], p[1] - q[1]); } return s + d; }, 0);
    // The seam starts where the line from (−300, 0) to (spread/2 − 150, 700) crosses the middle plane.
    const over = spread / 2 - 150 + 300, k = 300 / over;
    return [['outlet', len('end2'), PI * 300, 0.05], ['half the inlet', len('end1'), PI * 300, 0.05], ['seam', len('seam1'), (1 - k) * hypot(over, 700), 1e-3]];
  }),
  reducingElbow: [90, 60, 120].map((deg) => () => {
    // Heel tangents from both ends meet at X. The nearer end sets the bend; the other keeps a straight.
    const a = rad(deg), f = flats('reducingElbow', { w1: 500, w2: 400, h: 300, throat: 400, angle: deg }, 1, 'id');
    const l1 = (800 - 900 * cos(a)) / sin(a), l2 = (900 - 800 * cos(a)) / sin(a), T = Math.min(l1, l2), R = T / tan(a / 2);
    const by = (n) => f.find((x) => x.name.toLowerCase().includes(n));
    return [
      ['cheek', by('cheek').area, (900 * l1 + 800 * l2) / 2 - (400 * 400 * a) / 2 - R * R * (tan(a / 2) - a / 2), 1e-3],
      ['heel', by('heel').bounds.w, Math.abs(l1 - l2) + a * (R + 0.5), 1e-6], ['throat', by('throat').bounds.w, a * 399.5, 1e-6],
    ];
  }),
  rectY: [90, 60, 75].map((deg) => () => {
    // Two like legs, 500 wide off an 800 main. The heels, radius 800 about points 700 either side, cross at 700 / 800 = cos.
    // The plates are 1 thick, so their outer faces, radius 801, cross a little higher, at 700 / 801 = cos. Both heels start there.
    const a = rad(deg), f = flats('rectY', { w: 800, h: 300, wl: 500, wr: 500, al: deg, ar: deg, rl: 300, rr: 300, start: 100, end: 50 }, 1, 'id');
    const c = Math.acos(700 / 800), s = Math.acos(700 / 801), wraps = f.filter((x) => !/cheek/i.test(x.name)).reduce((s, x) => s + x.bounds.w * x.qty, 0);
    // Cheek: the inlet, and twice (leg's ring sector + outlet straight) less the half of the overlap below the crotch.
    const half = 800 * 800 * c - 700 * 800 * sin(c); // upper half of the overlap of the two circles
    // The cheek is cut straight across between the heels, which fills the slit from the crotch up to there:
    // twice the integral of 700 - sqrt(800² - y²) from 800·sin(c) to 800·sin(s).
    const under = (x) => (800 * 800 * (x + sin(x) * Math.cos(x))) / 2;
    const slit = 2 * (700 * 800 * (sin(s) - sin(c)) - (under(s) - under(c)));
    return [
      ['wrappers', wraps, 2 * ((a - s) * 800.5 + 50 + a * 299.5 + 50 + 100), 1e-5],
      ['cheek', f.find((x) => /cheek/i.test(x.name)).area, 800 * 100 + 2 * ((a / 2) * (800 ** 2 - 300 ** 2) + 500 * 50) - half + slit, 1e-2],
    ];
  }),
  polyRound: [4, 6, 8].map((n) => () => {
    // Centred: n equal flat triangles, and the round and polygon edges at true length.
    const f = flats('polyRound', { sides: n, flats: 600, d: 300, height: 400, offX: 0, offY: 0, split: 1 }, 1, 'mean')[0], N = f.outline.length;
    const len = (id) => f.edges.filter((e) => e.id === id).reduce((s, e) => { let d = 0; for (let i = e.from; i !== e.to; i = (i + 1) % N) { const p = f.outline[i], q = f.outline[(i + 1) % N]; d += hypot(p[0] - q[0], p[1] - q[1]); } return s + d; }, 0);
    return [['polygon', len('end1'), 2 * n * 300 * tan(PI / n), 1e-6], ['round', len('end2'), PI * 300, 0.05], ['seam', len('seam1'), hypot(300 - 150, 400), 1e-6]];
  }),
  courses: [['id', 6], ['mean', 0], ['od', -6]].map(([ref, grow]) => () => [['area', area(flats('courses', { d: 5000, height: 4000, plateL: 6000, plateW: 1500 }, 6, ref)), PI * (5000 + grow) * 4000, 1e-3]]),
  taperBend: [90, 45, 60].map((deg) => () => {
    // All pieces come from one cone as long as the centre line: 2R·tan at each joint.
    const L = 3 * 2 * 900 * tan(rad(deg) / 6);
    return [['area', area(flats('taperBend', { d1: 500, d2: 300, radius: 900, angle: deg, pieces: 4 }, 1, 'mean')), PI * 400 * hypot(100, L), 200]];
  }),
  dome: [4, 5, 6].map((n) => () => {
    // Hemisphere R 500 from cone rings between equal angles, with a flat Ø200 crown.
    const from = Math.asin(0.2), step = (PI / 2 - from) / n;
    let want = PI * 100 ** 2;
    for (let i = 0; i < n; i++) want += PI * 500 * (sin(from + i * step) + sin(from + (i + 1) * step)) * 1000 * sin(step / 2);
    return [['area', area(flats('dome', { d: 1000, form: 'hemi', make: 'rings', count: n, crown: 200, skirt: 0 }, 2, 'mean')), want, 1e-2]];
  }),
  cladding: [
    () => [['jacket', area(flats('cladding', { part: 'straight', pipe: 100, ins: 50, length: 1000 }, 0.8)), PI * 200.8 * 1000, 1e-3]],
    () => [['elbow', area(flats('cladding', { part: 'elbow', pipe: 100, ins: 50, radius: 300, angle: 90, pieces: 7 }, 0.8)), PI * 200.8 * 6 * 2 * 300 * tan(rad(7.5)), 30]],
    () => [['cap', area(flats('cladding', { part: 'cap', pipe: 100, ins: 50 }, 0.8)), PI * (100.8 ** 2 - 50 ** 2), 1e-3]],
  ],
  flight: [[200, 100, 200], [300, 80, 300], [400, 150, 250]].map(([d, shaft, pitch]) => () => {
    // One turn: both edges are helices, √((πd)² + pitch²), and the ring between them is as wide as the flight.
    const f = flats('flight', { d, shaft, clear: 0, pitch, qty: 1 }, 4)[0];
    return [['area', f.area, ((hypot(PI * d, pitch) + hypot(PI * shaft, pitch)) / 2) * ((d - shaft) / 2), 1e-3]];
  }),
  plate: [
    () => [['ring', flats('plate', { style: 'ring', d: 400, bore: 220, bolts: 8, pcd: 350, hole: 18, qty: 1 }, 10)[0].area, (PI / 4) * (400 ** 2 - 220 ** 2 - 8 * 18 ** 2), 1e-3]],
    () => [['gusset', flats('plate', { style: 'gusset', a: 200, b: 150, toe: 20, snipe: 25, qty: 1 }, 10)[0].area, 200 * 150 - (180 * 130) / 2 - (25 * 25) / 2, 1e-6]],
    () => [['baffle', flats('plate', { style: 'baffle', d: 400, cut: 25, qty: 1 }, 10)[0].area, PI * 200 ** 2 - (200 ** 2 * Math.acos(0.5) - 100 * sqrt(200 ** 2 - 100 ** 2)), 1e-3]],
  ],
};

for (const [mode, cases] of Object.entries(REFERENCE)) {
  test(`reference parts: ${mode}`, () => {
    assert.ok(cases.length >= 3);
    cases.forEach((run, i) => { for (const [what, got, want, tol] of run()) near(got, want, tol, `case ${i + 1}, ${what}`); });
  });
}
