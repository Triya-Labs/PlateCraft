import test from 'node:test';
import assert from 'node:assert/strict';
import { applyJoints, turnOver, setFace, JOINT_TYPES } from '../src/core/joints.js';
import { ringArea, ringToPoints as flattenRing } from '../src/core/flat.js';
import { evaluatePart } from '../src/parts/evaluate.js';
import { defaultParams } from '../src/core/model.js';
import { presetParams } from '../src/core/presets.js';

const close = (a, b, tol = 1e-9, msg = '') => assert.ok(Math.abs(a - b) <= tol, `${msg} expected ${b}, got ${a}`);
const dist = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]);
const flat = (outline, edges, extra = {}) => ({
  tag: 'A', name: 'x', qty: 1, hand: 'any', face: 'inside', outline, edges, folds: [], marks: [], points: [], notes: [], holes: [],
  area: ringArea(outline), bounds: { minx: Math.min(...outline.map((p) => p[0])), maxx: Math.max(...outline.map((p) => p[0])), miny: 0, maxy: 0 }, ok: true, ...extra,
});
/** 1000 × 500 shell: base along the bottom, seams at the sides. */
const EDGES = [{ id: 'base', from: 0, to: 1 }, { id: 'seam2', from: 1, to: 2 }, { id: 'top', from: 2, to: 3 }, { id: 'seam1', from: 3, to: 0 }];
const shell = (extra) => flat([[0, 0], [1000, 0], [1000, 500], [0, 500]], EDGES, extra);
const box = (ring) => { const f = flattenRing(ring); return [0, 1].flatMap((k) => [Math.min(...f.map((p) => p[k])), Math.max(...f.map((p) => p[k]))]); };

test('each seam type grows a plain shell by exactly the entered metal', () => {
  const cases = [
    [{ type: 'none' }, 0, 1000], [{ type: 'gap', size: 3 }, 1.5, 998.5], [{ type: 'lap', size: 25 }, 0, 1025],
    [{ type: 'grooved', size: 10 }, -15, 1015], [{ type: 'pittsburgh', size: 30, size2: 8 }, -30, 1008], [{ type: 'each', size: 12, size2: 20 }, -12, 1020],
  ];
  for (const [seam, x0, x1] of cases) {
    const [f] = applyJoints([shell()], { seam });
    const [a, b, c, d] = box(f.outline);
    close(a, x0, 1e-9, seam.type); close(b, x1, 1e-9, seam.type); close(c, 0); close(d, 500);
    close(f.area, (x1 - x0) * 500, 1e-6, seam.type);
  }
});

test('no joints, or zero widths, leave the pattern untouched', () => {
  for (const j of [undefined, {}, { seam: { type: 'lap', size: 0 } }, { seam: { type: 'nonsense', size: 9 } }]) {
    assert.deepEqual(applyJoints([shell()], j)[0].outline, shell().outline);
  }
});

test('laps and flanges together leave the blank corners open', () => {
  const [f] = applyJoints([shell()], { seam: { type: 'each', size: 20, size2: 20 }, base: { type: 'flange', size: 30 }, top: { type: 'lap', size: 40 } });
  close(f.area, 1000 * 500 + 2 * 20 * 500 + 30 * 1000 + 40 * 1000, 1e-6, 'no double metal in the corners');
  assert.deepEqual(box(f.outline).map((v) => Math.round(v * 1e6) / 1e6 + 0), [-20, 1020, -30, 540]);
  assert.equal(f.folds.length, 1); // only the flange folds
  assert.deepEqual([f.folds[0].angle, f.folds[0].dir], [90, 'down']);
  assert.equal(f.marks.filter((m) => m.kind === 'joint').length, 4);
  assert.deepEqual(f.netOutline, shell().outline);
  close(f.netArea, 500000);
});

test('a gap on one edge and a flange on the next meet correctly', () => {
  const [f] = applyJoints([shell()], { seam: { type: 'gap', size: 4 }, base: { type: 'flange', size: 30 } });
  close(f.area, 996 * 500 + 996 * 30, 1e-6);
});

test('a flange is slit at brake corners, down to the joint line', () => {
  const t = 2;
  const o = [[0, 0], [300, 0], [1000, 0], [1000, 500], [300, 500], [0, 500]];
  const e = [{ id: 'base', from: 0, to: 2 }, { id: 'seam2', from: 2, to: 3 }, { id: 'top', from: 3, to: 5 }, { id: 'seam1', from: 5, to: 0 }];
  const folds = [{ a: [300, 0], b: [300, 500], angle: 90, dir: 'up' }];
  const [f] = applyJoints([flat(o, e, { folds })], { base: { type: 'flange', size: 25 } }, { thickness: t });
  close(f.area, 500000 + 25 * (1000 - t), 1e-6, 'slit is one thickness wide');
  assert.ok(f.outline.some((p) => dist(p, [300, 0]) < 1e-9), 'slit reaches the corner');
  // A fan of small folds onto one point is the same corner.
  const fan = [0, 1, 2, 3].map((k) => ({ a: [300, 0], b: [280 + 10 * k, 500], angle: 22, dir: 'up' }));
  close(applyJoints([flat(o, e, { folds: fan })], { base: { type: 'flange', size: 25 } }, { thickness: t })[0].area, f.area, 1e-6);
  // A single 22° facet of a round end is not.
  close(applyJoints([flat(o, e, { folds: [fan[0]] })], { base: { type: 'flange', size: 25 } }, { thickness: t })[0].area, 525000, 1e-6);
});

test('flanges at an inward corner are trimmed where they meet', () => {
  // Base dips in at (500, 100): the two strips would overlap there.
  const o = [[0, 0], [500, 100], [1000, 0], [1000, 600], [0, 600]];
  const e = [{ id: 'base', from: 0, to: 2 }, { id: 'seam2', from: 2, to: 3 }, { id: 'top', from: 3, to: 4 }, { id: 'seam1', from: 4, to: 0 }];
  const folds = [{ a: [500, 100], b: [500, 600], angle: 90, dir: 'up' }];
  const [f] = applyJoints([flat(o, e, { folds })], { base: { type: 'flange', size: 50 } });
  assert.equal(f.ok, true);
  const L = Math.hypot(500, 100), cut = 50 * Math.tan(Math.atan2(100, 500)); // lost triangle on each strip
  const full = ringArea(o) + 2 * (L * 50 - (50 * cut) / 2);
  close(full - f.area, 50 * 1, 1.5, 'only the overlap and a 1 mm slit are missing');
});

test('an arc grows about its own centre', () => {
  // Cone sector: radii 400 and 1000, 60° wide, true arcs.
  const a = Math.PI / 3, b = Math.tan(a / 4), P = (r, t) => [r * Math.sin(t), -r * Math.cos(t)];
  const o = [[...P(1000, -a / 2), b], P(1000, a / 2), [...P(400, a / 2), -b], P(400, -a / 2)];
  const net = (a / 2) * (1000 ** 2 - 400 ** 2);
  close(ringArea(o), net, 1e-6);
  const [f] = applyJoints([flat(o, EDGES)], { base: { type: 'lap', size: 30 }, top: { type: 'lap', size: 20 } });
  close(f.area, (a / 2) * (1030 ** 2 - 380 ** 2), 1e-6, 'annulus grown by both laps');
  for (const p of flattenRing(f.outline)) assert.ok([380, 400, 1000, 1030].some((r) => Math.abs(Math.hypot(...p) - r) < 1e-6), 'on the true radii');
  const [g] = applyJoints([flat(o, EDGES)], { seam: { type: 'gap', size: 4 } });
  close(net - g.area, 4 * 600, 0.02, 'half the gap off each seam');
  assert.deepEqual(applyJoints([flat(o, EDGES)], { base: { type: 'flange', size: 30 } })[0].stretched, ['base'], 'a flange on a curve is reported');
});

test('strips on two curves that meet at an inward corner clear each other', () => {
  // Two heels of radius 700 about (-300, 0) and (1100, 0) meet at the crotch (400, 0) and rise away from it.
  // Below them the sheet is a plain block.
  const R = 700, a = Math.PI / 4, w = 28, t = 1, from = 0.3;
  const L = (x) => [-300 + R * Math.cos(x), R * Math.sin(x)], M = (x) => [1100 - R * Math.cos(x), R * Math.sin(x)];
  // Move the crotch up the arcs so that they cross at an angle: centres 2R·cos(from) apart.
  const shift = R * (1 - Math.cos(from));
  const l = (x) => [L(x)[0] + shift, L(x)[1]], m = (x) => [M(x)[0] - shift, M(x)[1]];
  const b = Math.tan((a - from) / 4);
  const o = [[-400, -300], [1200, -300], [1200, m(a)[1]], [...m(a), b], [...l(from), b], l(a), [-400, l(a)[1]]];
  close(dist(l(from), m(from)), 0, 1e-9, 'the heels meet');
  const e = [{ id: 'base', from: 0, to: 1 }, { id: 'free', from: 1, to: 3 }, { id: 'seam1', from: 3, to: 5 }, { id: 'free', from: 5, to: 0 }];
  const [f] = applyJoints([flat(o, e)], { seam: { type: 'each', size: w, size2: 0 } }, { thickness: t });
  assert.equal(f.ok, true, f.problem);
  // Every point of the cut line above the crotch is on a strip's outer arc, on a net edge or on the bare slit.
  const centres = [[-300 + shift, 0], [1100 - shift, 0]];
  for (const p of flattenRing(f.outline)) {
    if (p[1] < l(from)[1] + 1e-6 || p[0] < l(a)[0] - 1 || p[0] > m(a)[0] + 1) continue;
    const r = centres.map((c) => dist(p, c));
    const mine = p[0] < 400 ? r[0] : r[1];
    assert.ok(mine > R - 1e-6 && mine < R + w + 1e-6, `${p}: ${mine}`);
  }
  // Left and right strips are mirror images and never pass the middle.
  const strip = flattenRing(f.outline).filter((p) => dist(p, centres[0]) > R + w - 1e-3 && dist(p, centres[0]) < R + w + 1e-3 && p[1] > 0);
  assert.ok(strip.length > 4 && strip.every((p) => p[0] < 400), 'the left strip stays on its side');
  assert.ok(f.outline.some((p) => dist(p, l(from)) < 1e-9), 'the slit reaches the crotch');
});

test('a lap on a raked seam does not stick out past the mating edge', () => {
  // Trapezium: both base corners 70°, so the lap must be cut back to 70° at the base.
  const h = 400, k = h / Math.tan((70 * Math.PI) / 180);
  const o = [[0, 0], [1000, 0], [1000 - k, h], [k, h]];
  const [f] = applyJoints([flat(o, EDGES)], { seam: { type: 'lap', size: 50 } });
  // Lay the mating sheet on the lap: seam1 on seam2. Its base edge leaves the seam at 70°.
  const s = 70 * Math.PI / 180, u = [Math.cos(Math.PI - s), Math.sin(Math.PI - s)]; // up seam2 from the base corner
  const dir = [u[0] * Math.cos(-s) - u[1] * Math.sin(-s), u[0] * Math.sin(-s) + u[1] * Math.cos(-s)];
  for (const p of f.outline) if ((p[0] - 1000) * u[1] - p[1] * u[0] > 1e-6) {
    assert.ok(dir[0] * p[1] - dir[1] * (p[0] - 1000) >= -1e-6, 'lap lies behind the mating sheet');
  }
});

test('edges still name the right runs after growth', () => {
  const [f] = applyJoints([shell()], { seam: { type: 'lap', size: 25 }, base: { type: 'flange', size: 30 } });
  const run = (id) => { const e = f.edges.find((x) => x.id === id); return dist(f.outline[e.from], f.outline[e.to]); };
  close(run('base'), 1000); close(run('seam2'), 500); close(run('top'), 1000); close(run('seam1'), 500);
  close(f.outline[f.edges[0].from][1], -30);
});

test('allowances that collide stop the pattern', () => {
  const o = [[0, 0], [100, 0], [100, 300], [60, 300], [60, 20], [40, 20], [40, 300], [0, 300]];
  const e = [{ id: 'seam1', from: 3, to: 4 }, { id: 'seam2', from: 5, to: 6 }];
  const [f] = applyJoints([flat(o, e)], { seam: { type: 'each', size: 15, size2: 15 } });
  assert.equal(f.ok, false); assert.match(f.problem, /narrower/);
});

test('turning a blank over mirrors it and twice brings it back', () => {
  const [f] = applyJoints([shell({ folds: [{ a: [300, 0], b: [300, 500], angle: 90, dir: 'up' }], hand: 'left' })], { seam: { type: 'lap', size: 25 } });
  const g = turnOver(f);
  assert.ok(ringArea(g.outline) > 0, 'still anticlockwise');
  close(ringArea(g.outline), f.area, 1e-6);
  assert.deepEqual([g.face, g.hand, g.folds[0].dir], ['outside', 'right', 'down']);
  close(g.folds[0].a[0], 1025 - 300);
  const e = g.edges.find((x) => x.id === 'seam2'); close(dist(g.outline[e.from], g.outline[e.to]), 500); close(g.outline[e.from][0], 0);
  assert.deepEqual(turnOver(g).outline, f.outline);
  assert.equal(setFace([f], 'inside')[0], f); assert.equal(setFace([f], 'outside')[0].face, 'outside'); assert.equal(setFace([f])[0], f);
});

test('every joint type offers a label and a size where it needs one', () => {
  for (const list of Object.values(JOINT_TYPES)) for (const t of list) {
    assert.ok(t.name); assert.equal(t.id === 'none', !t.size);
  }
});

test('an edge that ends where it starts covers the whole ring, and panels share a corner gap', () => {
  const disc = { outline: [[-100, 0, 1], [100, 0, 1]], edges: [{ id: 'end1', from: 0, to: 0 }], face: 'inside', folds: [], marks: [] };
  const [big] = applyJoints([disc], { end1: { type: 'lap', size: 10 } }, { thickness: 2 });
  assert.ok(Math.abs(big.area - Math.PI * 110 ** 2) < 1e-6, String(big.area));
  const panel = { outline: [[0, 0], [300, 0], [300, 200], [0, 200]], edges: [{ id: 'corner', from: 0, to: 0 }], face: 'inside', folds: [], marks: [] };
  const [cut] = applyJoints([panel], { corner: { type: 'gap', size: 3 } }, { thickness: 2 });
  assert.ok(Math.abs(cut.area - 297 * 197) < 1e-6, String(cut.area));
});

test('allowances reach the blank of a whole part, and either face can be up', () => {
  const duct = { kind: 'rect', x: 800, y: 500, radius: [0, 0, 0, 0] };
  const p = { ...defaultParams(), base: duct, top: duct, sizeRef: 'id', height: 600, thickness: 3, density: 7850, bend: { radius: 3, k: 0.44 } };
  // Hand calculation: girth 2(800 + 500) - 8·3 + 2π(3 + 0.44·3), then 25 of lap and 30 at the top.
  const girth = 2600 - 24 + 2 * Math.PI * 4.32;
  const net = evaluatePart(p), cut = evaluatePart({ ...p, joints: { seam: { type: 'lap', size: 25 }, end2: { type: 'lap', size: 30 } } });
  close(net.flats[0].bounds.w, girth, 1e-6); close(cut.flats[0].bounds.w, girth + 25, 1e-6); close(cut.flats[0].bounds.h, 630, 1e-6);
  // Net blank + seam strip + top strip, less a slit of one thickness at each of the four corners.
  close(cut.flats[0].area, girth * 600 + 25 * 600 + girth * 30 - 4 * 3 * 30, 1e-5);
  close(cut.totals.weight, cut.flats[0].area * 3 * 7850e-9, 1e-9);
  const [over] = evaluatePart({ ...p, faceUp: 'outside' }).flats;
  assert.equal(over.face, 'outside'); assert.ok(over.folds.every((f) => f.dir === 'down')); close(over.area, net.flats[0].area, 1e-6);
});

test('mitre end pieces stay one blank until their joints differ', () => {
  const p = presetParams('miter-90-5');
  const ends = (joints) => evaluatePart({ ...p, joints }).flats.filter((f) => /^End/.test(f.name));
  assert.deepEqual(ends({}).map((f) => f.qty), [2]);
  assert.deepEqual(ends({ end1: { type: 'lap', size: 40 } }).map((f) => f.qty), [1, 1]);
  const [a, b] = ends({ joint: { type: 'lap', size: 20 } });
  // The overlap goes on one side of each joint only.
  assert.ok(Math.abs(a.area - b.area) > 1, 'one side carries the lap');
});

test('a wrapped mitre piece takes a lap wider than its bend radius', () => {
  // The cut line rounds each corner in steps far shorter than the lap is wide.
  const r = evaluatePart({ ...presetParams('miter-rect-90-5'), joints: { joint: { type: 'lap', size: 12 } } });
  assert.equal(r.ok, true, r.issues.map((i) => i.text).join());
  const mid = r.flats.find((f) => f.name === 'Middle piece');
  // 12 mm along the whole joint, except the slits at the bends (3 bends, 1 mm) and the trimmed corners.
  const joint = mid.netOutline.reduce((s, p, i, o) => { const q = o[(i + 1) % o.length]; return Math.abs(q[0] - p[0]) > 1e-6 ? s + dist(p, q) : s; }, 0) / 2;
  const added = mid.area - mid.netArea;
  assert.ok(added < 12 * joint && added > 12 * joint - 3 * 12 - 4 * 144 * Math.tan(0.2), `${added} of ${12 * joint}`);
});
