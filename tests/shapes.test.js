/**
 * Independent checks for the flat-part shapes. Patterns are folded or rolled
 * back into 3D here, or compared with closed forms, without using the code that
 * made them.
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import { buildCylinder, CYLINDER } from '../src/core/shapes/cylinder.js';
import { buildCone, CONE } from '../src/core/shapes/cone.js';
import { buildDuct, buildHopper, DUCT, HOPPER } from '../src/core/shapes/tubes.js';
import {
  buildElbow, buildSquareElbow, buildOffset, ELBOW, SQUARE_ELBOW, OFFSET,
} from '../src/core/shapes/cheeks.js';
import { buildBranch, BRANCH } from '../src/core/shapes/branch.js';
import { bulgeArc, edgePoints, runPoints } from '../src/core/flat.js';
import { SHAPE_PRESETS, presetParams } from '../src/core/presets.js';
import { cleanParams } from '../src/core/params.js';
import { evaluatePart, patternSheet } from '../src/parts/evaluate.js';
import { getPath } from '../src/parts/fields.js';
import { toDXF } from '../src/export/dxf.js';

const rad = (d) => (d * Math.PI) / 180;
const close = (a, b, tol, msg = '') => assert.ok(Math.abs(a - b) <= tol, `${msg} expected ${b}, got ${a} (tol ${tol})`);
const METAL = { thickness: 0, density: 7850, bend: { radius: 0, k: 0.44 } };
const make = (build, defaults, id) => (own = {}, metal = {}) => {
  const m = build({ ...METAL, ...metal, [id]: { ...defaults, ...own } });
  return m;
};
const cylinder = make(buildCylinder, CYLINDER, 'cylinder');
const cone = make(buildCone, CONE, 'cone');
const duct = make(buildDuct, DUCT, 'duct');
const hopper = make(buildHopper, HOPPER, 'hopper');
const elbow = make(buildElbow, ELBOW, 'elbow');
const square = make(buildSquareElbow, SQUARE_ELBOW, 'squareElbow');
const offset = make(buildOffset, OFFSET, 'offset');
const branch = make(buildBranch, BRANCH, 'branch');
const errors = (m) => m.warnings.filter((w) => w.level === 'error');
const good = (m) => { assert.deepEqual(errors(m), []); assert.ok(m.dev.ok); return m.dev.pieces; };

const sub = (a, b) => a.map((x, i) => x - b[i]);
const dot = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0);
const len = (a) => Math.sqrt(dot(a, a));
const unit = (a) => a.map((x) => x / len(a));
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const mean = (pts) => pts[0].map((_, i) => pts.reduce((s, p) => s + p[i], 0) / pts.length);
const run = (flat, id) => edgePoints(flat, flat.edges.find((e) => e.id === id)).map((p) => p.slice(0, 2));
const runLength = (pts) => pts.slice(1).reduce((s, p, i) => {
  const a = bulgeArc(pts[i], p, pts[i][2]);
  return s + (a ? a.r * Math.abs(a.sweep) : Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1]));
}, 0);

/** The same straight-sided flat with a corner wherever a fold meets its outline. */
function withFoldCorners(flat) {
  const n = flat.outline.length, outline = [], index = [];
  flat.outline.forEach((p, i) => {
    index.push(outline.length);
    outline.push(p);
    const q = flat.outline[(i + 1) % n], L = Math.hypot(q[0] - p[0], q[1] - p[1]);
    flat.folds.flatMap((f) => [f.a, f.b])
      .map((c) => ({ c, s: ((c[0] - p[0]) * (q[0] - p[0]) + (c[1] - p[1]) * (q[1] - p[1])) / L, off: Math.abs((c[0] - p[0]) * (q[1] - p[1]) - (c[1] - p[1]) * (q[0] - p[0])) / L }))
      .filter((x) => x.off < 1e-6 && x.s > 1e-6 && x.s < L - 1e-6).sort((a, b) => a.s - b.s).forEach((x) => outline.push(x.c));
  });
  return { ...flat, outline, edges: flat.edges.map((e) => ({ ...e, from: index[e.from], to: index[e.to] })) };
}

/** Fold a flat part made in zero-thickness metal back into 3D, drawn face toward +z. */
function foldUp(flat) {
  const F = flat.folds;
  const pts = flat.outline.map((p) => [p[0], p[1], 0]);
  // Each fold runs between two corners of the outline and splits it in two.
  const at = (p) => flat.outline.findIndex((q) => Math.hypot(p[0] - q[0], p[1] - q[1]) < 1e-6);
  const beyond = F.map((f, i) => {
    const [u, v] = [at(f.a), at(f.b)].sort((x, y) => x - y);
    assert.ok(u >= 0, 'fold ends on the outline');
    const within = (p) => { const k = at(p); return k > u && k < v; };
    const next = F[i + 1] || F[i - 1];
    // Beyond is the part holding the next fold, or not holding the one before.
    const holds = next ? within(next.a) || within(next.b) : true;
    const inside = F[i + 1] ? holds : !holds || !next;
    return flat.outline.map((_, k) => k !== u && k !== v && ((k > u && k < v) === inside));
  });
  for (let i = F.length - 1; i >= 0; i--) {
    const f = F[i];
    let k = unit([f.b[0] - f.a[0], f.b[1] - f.a[1], 0]);
    // Turn about k so that the far side moves up (+z) for 'up'.
    const far = pts.findIndex((_, j) => beyond[i][j]);
    const arm = sub([...flat.outline[far].slice(0, 2), 0], [...f.a, 0]);
    const lifts = cross(k, arm)[2] > 0;
    if (lifts !== (f.dir === 'up')) k = k.map((x) => -x);
    const c = Math.cos(rad(f.angle)), s = Math.sin(rad(f.angle));
    pts.forEach((p, j) => {
      if (!beyond[i][j]) return;
      const v = sub(p, [...f.a, 0]), kv = cross(k, v), d = dot(k, v);
      pts[j] = v.map((x, a) => x * c + kv[a] * s + k[a] * d * (1 - c) + (a < 2 ? f.a[a] : 0));
    });
  }
  return pts;
}
/** 3D points of a named edge after folding, from the seam1 end to the seam2 end. */
function folded(raw, id) {
  const flat = withFoldCorners(raw);
  const pts = foldUp(flat), n = pts.length;
  const e = flat.edges.find((x) => x.id === id);
  const out = [];
  for (let i = e.from; ; i = (i + 1) % n) { out.push(pts[i]); if (i === e.to) break; }
  return id === 'end2' ? out : out.reverse();
}

/* ------------------------------------------------------------------ hopper */

test('a one-piece hopper folds up into both openings, the right way round', () => {
  for (const own of [{}, { offX: 140, offY: -90 }, { w1: 900, h1: 250, offX: -300, offY: 60, height: 500 }, { w1: 1800, h1: 1300 }]) {
    const p = { ...HOPPER, ...own };
    const [flat] = good(hopper({ ...own, split: 'one' }));
    const low = folded(flat, 'end1'), high = folded(flat, 'end2');
    // Walking the wrap meets the corners in turn and comes back to the start.
    assert.equal(low.length, 5);
    for (const r of [low, high]) close(len(sub(r[0], r[4])), 0, 1e-6, 'seam closes');
    const hand = low[0][0] < low[1][0] ? 1 : -1;
    assert.ok(hand);
    for (const [r, w, h] of [[low, p.w1, p.h1], [high, p.w2, p.h2]]) {
      close(len(sub(r[1], r[0])), w, 1e-6); close(len(sub(r[2], r[1])), h, 1e-6);
      close(len(sub(r[2], r[0])), Math.hypot(w, h), 1e-6, 'square corners');
      close(len(sub(r[3], r[1])), Math.hypot(w, h), 1e-6, 'square corners');
    }
    const x = unit(sub(high[1], high[0])), y = unit(sub(high[2], high[1])), z = cross(x, y);
    const shift = sub(mean(low.slice(0, 4)), mean(high.slice(0, 4)));
    close(dot(shift, x), p.offX, 1e-6, 'outlet shift sideways');
    close(dot(shift, y), p.offY, 1e-6, 'outlet shift front to back');
    close(dot(shift, z), -p.height, 1e-6, 'height, and corners anticlockwise from above');
    // The inside face is up: the middle of the hopper is above the first wall.
    assert.ok(mean([...low.slice(0, 4), ...high.slice(0, 4)])[2] > 0);
  }
});

test('hopper angles, height from a slope and volume match worked values', () => {
  const m = hopper();
  const at = (s) => (m.data.walls.find((w) => w.side === s).slope * 180) / Math.PI;
  close(at('right'), 61.39, 0.005); close(at('front'), 67.75, 0.005);
  close((m.data.valley * 180) / Math.PI, 55.71, 0.005);
  m.data.corners.forEach((c) => close((c.bend * 180) / Math.PI, 79.55, 0.005));
  const valley = hopper({ by: 'valley', angle: 55 });
  close(valley.data.valley, rad(55), 1e-9);
  close(hopper({ by: 'wall', angle: 60 }).data.height, 600 * Math.tan(rad(60)), 1e-6);
  // Volume by slicing.
  let v = 0;
  for (let i = 0; i < 2000; i++) { const s = (i + 0.5) / 2000; v += (300 + 1200 * s) * (300 + 900 * s) * (1100 / 2000); }
  close(m.data.volume, v, v * 1e-6);
});

test('hopper panels meet: neighbouring edges are the same length', () => {
  const pieces = good(hopper({ offX: 120, offY: 75, skirt1: 60, skirt2: 90 }));
  const edges = pieces.flatMap((f) => f.edges.filter((e) => /^seam/.test(e.id)).map((e) => ({ id: e.id, l: runLength(edgePoints(f, e)) })));
  const one = edges.filter((e) => e.id === 'seam1').map((e) => e.l).sort((a, b) => a - b);
  const two = edges.filter((e) => e.id === 'seam2').map((e) => e.l).sort((a, b) => a - b);
  assert.equal(one.length, 4);
  one.forEach((l, i) => close(l, two[i], 1e-6));
  close(pieces.reduce((s, f) => s + f.edges.filter((e) => e.id === 'end2').reduce((q, e) => q + runLength(edgePoints(f, e)), 0), 0), 2 * (1500 + 1200), 1e-6);
});

test('collars fold back to upright', () => {
  for (const f of good(hopper({ offX: 120, skirt1: 60, skirt2: 90 })).map(withFoldCorners)) {
    const pts = foldUp(f);
    const lo = folded(f, 'end1'), hi = folded(f, 'end2');
    // The first and last strips are both upright, so they are parallel.
    const n = pts.length, e1 = f.edges.find((e) => e.id === 'end1');
    const up1 = unit(sub(pts[(e1.to + 1) % n], pts[e1.to]));
    const e2 = f.edges.find((e) => e.id === 'end2');
    const up2 = unit(sub(pts[e2.from], pts[(e2.from - 1 + n) % n]));
    close(len(sub(up1, up2)), 0, 1e-6, f.name);
    assert.ok(lo.length === 2 && hi.length === 2);
  }
});

/* ----------------------------------------------------------- straight ducts */

test('a folded duct takes the bend allowance of a hand calculation', () => {
  // Inside 600 × 400, 3 mm sheet, 3 mm inside radius, K 0.44.
  const ba = (Math.PI / 2) * (3 + 0.44 * 3);
  const metal = { thickness: 3, bend: { radius: 3, k: 0.44 } };
  const one = good(duct({ split: 'one' }, metal))[0];
  close(one.bounds.w, 594 * 2 + 394 * 2 + 3 * ba + 6, 1e-9, 'three bends, and a welded corner that keeps its 2 × 3 mm');
  const half = good(duct({ split: 'halves' }, metal));
  assert.equal(half.length, 1); assert.equal(half[0].qty, 2);
  close(half[0].bounds.w, 1000 - 6 + ba, 1e-9);
  // The same duct from outside sizes, by the usual outside bend deduction.
  const od = good(duct({ split: 'halves', w: 606, h: 406, sizeRef: 'od' }, metal))[0];
  close(od.bounds.w, (606 - 3) + (406 - 3) - (2 * 6 - ba), 1e-9);
  assert.deepEqual(good(duct({ split: 'panels' }, metal)).map((f) => [f.qty, f.bounds.w]), [[2, 600], [2, 400]]);
});

/* ------------------------------------------------------------------- cones */

test('cone matches the worked sector and rolls to both diameters', () => {
  const m = cone({ d1: 1000, d2: 400, height: 600 });
  const [f] = good(m);
  close(m.data.slant, 670.8204, 1e-4); close(m.data.outerRadius, 1118.034, 1e-3); close(m.data.innerRadius, 447.2136, 1e-4);
  close((m.data.sector * 180) / Math.PI, 160.997, 1e-3);
  const arcs = f.outline.map((p, i) => bulgeArc(p, f.outline[(i + 1) % f.outline.length], p[2])).filter(Boolean);
  arcs.forEach((a) => close(Math.hypot(a.centre[0] - arcs[0].centre[0], a.centre[1] - arcs[0].centre[1]), 0, 1e-6, 'one centre'));
  const edge = (id) => runLength(edgePoints(f, f.edges.find((e) => e.id === id)));
  close(edge('end1'), Math.PI * 1000, 1e-6); close(edge('end2'), Math.PI * 400, 1e-6);
  close(edge('seam1'), m.data.slant, 1e-6);
  close(f.area, Math.PI * (500 + 200) * m.data.slant, 1e-3);
});

test('cone thickness: the plate face lands on the entered diameters', () => {
  for (const [ref, face] of [['id', -1], ['od', 1]]) {
    for (const own of [{}, { d1: 300, d2: 900, height: 200 }]) {
      const m = cone({ ...own, sizeRef: ref }, { thickness: 10 });
      const p = { ...CONE, ...own };
      const { r1, r2, h } = m.data.cone;
      // Outward normal of the slope, then step half a thickness to the entered face.
      const n = unit([h, r1 - r2]);
      close(r1 + face * 5 * n[0], p.d1 / 2, 1e-9); close(r2 + face * 5 * n[0], p.d2 / 2, 1e-9);
      const [f] = good(m);
      close(runLength(edgePoints(f, f.edges.find((e) => e.id === 'end1'))), 2 * Math.PI * r1, 1e-6);
    }
  }
});

test('cone to a point, in several plates, and by slant or slope', () => {
  const m = cone({ d2: 0, height: 500, plates: 4 });
  const [f] = good(m);
  assert.equal(f.qty, 4);
  close(f.area * 4, Math.PI * 500 * Math.hypot(500, 500), 1e-3);
  close(cone({ by: 'slant', slant: 500 }).data.height, 400, 1e-9);
  close(cone({ by: 'angle', angle: 45 }).data.height, 300, 1e-9);
  assert.equal(errors(cone({ by: 'slant', slant: 300 }))[0].field, 'cone.slant');
  assert.equal(errors(cone({ d2: 1000 })).length, 1);
});

/* --------------------------------------------------------------- cylinders */

test('cylinder shell girth follows the mid-thickness, whatever size is given', () => {
  for (const [d, sizeRef] of [[800, 'od'], [780, 'id'], [790, 'mean']]) {
    close(good(cylinder({ d, sizeRef }, { thickness: 10 }))[0].bounds.w, Math.PI * 790, 1e-6);
  }
  const plates = good(cylinder({ plates: 3 }));
  assert.equal(plates.length, 1); assert.equal(plates[0].qty, 3);
});

test('an angled cylinder rolls back so that each end is flat at its angle', () => {
  const own = { d: 500, sizeRef: 'mean', length: 900, cut1: 12, cut2: 30, turn: 70, seam: 'high' };
  const [f] = good(cylinder(own));
  const r = 250;
  // Outside face up: moving right goes anticlockwise seen from the outlet.
  const roll = ([x, y]) => [r * Math.cos(x / r), r * Math.sin(x / r), y];
  const plane = (pts, tilt, toward) => {
    const n = [-Math.tan(tilt) * Math.cos(toward), -Math.tan(tilt) * Math.sin(toward), 1];
    const d = dot(n, pts[0]);
    pts.forEach((p) => close(dot(n, p), d, 1e-6));
    return d;
  };
  const a = plane(run(f, 'end1').map(roll), rad(12), rad(70));
  const b = plane(run(f, 'end2').map(roll), rad(30), 0);
  close(b - a, 900, 1e-6, 'length on the centre line');
  assert.equal(errors(cylinder({ length: 100, cut2: 45 }))[0].field, 'cylinder.length');
});

/* ---------------------------------------------------------------- branches */

/** Axes of the branch: across toward the crotch, sideways, and along. */
const axes = (deg) => { const b = rad(deg); return { e: [Math.sin(b), 0, -Math.cos(b)], d: [Math.cos(b), 0, Math.sin(b)] }; };

test('branch cut lengths match the worked examples', () => {
  const own = { main: 300, mainT: 0, branch: 200, reach: 400 };
  const a = branch(own);
  close(400 - a.data.longest, 111.803, 1e-3); close(400 - a.data.shortest, 150, 1e-9);
  const b = branch({ ...own, angle: 45 });
  close(400 - b.data.shortest, 312.132, 1e-3); close(400 - b.data.longest, 112.132, 1e-3);
});

test('a rolled branch pattern lies on the main pipe, on the correct hand', () => {
  for (const own of [{ angle: 90 }, { angle: 45, offset: 40 }, { angle: 120, offset: -35 }, { angle: 60, branch: 300 }]) {
    const p = { ...BRANCH, mainT: 0, ...own };
    const [f] = good(branch(p));
    const { e, d } = axes(p.angle), r = p.branch / 2;
    for (const [x, y] of run(f, 'joint1')) {
      // Free end at the bottom, outside face up: moving right goes clockwise from the seam, on the longest side.
      const a = (p.angle > 90 ? 0 : Math.PI) - x / r, l = p.reach - y;
      const q = [0, 1, 2].map((i) => e[i] * r * Math.cos(a) + d[i] * l + (i === 1 ? r * Math.sin(a) + p.offset : 0));
      close(Math.hypot(q[1], q[2]), p.main / 2, 1e-3, `angle ${p.angle}`);
      assert.ok(q[2] > -1e-3);
    }
  }
});

test('with thickness, a square-cut branch touches the main and never cuts into it', () => {
  for (const own of [{ angle: 90 }, { angle: 45, offset: 25 }, { angle: 50, fit: 'in' }, { angle: 90, branch: 280 }]) {
    const p = { ...BRANCH, main: 320, mainT: 8, branch: 200, reach: 600, ...own };
    const t = 10, m = branch(p, { thickness: t });
    const [f] = good(m);
    const { e, d } = axes(p.angle);
    const ro = p.branch / 2, rm = ro - t / 2;
    const R = p.main / 2 - (p.fit === 'in' ? p.mainT : 0);
    let nearest = Infinity;
    for (const [x, y] of run(f, 'joint1')) {
      const a = Math.PI - x / rm, l = p.reach - y;
      let least = Infinity;
      for (let k = 0; k <= 40; k++) {
        const rho = ro - (t * k) / 40;
        const q = [0, 1, 2].map((i) => e[i] * rho * Math.cos(a) + d[i] * l + (i === 1 ? rho * Math.sin(a) + p.offset : 0));
        least = Math.min(least, Math.hypot(q[1], q[2]) - R);
      }
      assert.ok(least > -1e-6, `cuts in by ${least}`);
      assert.ok(least < 0.02, `stands off by ${least}`);
      nearest = Math.min(nearest, least);
    }
    close(nearest, 0, 1e-3);
  }
});

test('the hole clears the branch through the whole wall and no more', () => {
  for (const own of [{ angle: 90, fit: 'in', gap: 2 }, { angle: 50, fit: 'in', gap: 1, offset: 20 }, { angle: 60, fit: 'on', offset: -30 }, { angle: 110, fit: 'in', gap: 0, offset: -15 }]) {
    const p = { ...BRANCH, main: 400, mainT: 12, branch: 200, reach: 600, hole: 'plate', mainLength: 1500, position: 700, ...own };
    const t = 6, m = branch(p, { thickness: t });
    const main = good(m)[1];
    const { d } = axes(p.angle);
    const Ro = 200, Rm = 194, depths = p.fit === 'in' ? Array.from({ length: 61 }, (_, i) => 188 + (12 * i) / 60) : [Ro];
    const want = p.fit === 'in' ? 100 + p.gap : 100 - t;
    close(main.bounds.h, 2 * Math.PI * Rm, 1e-6); close(main.bounds.w, 1500, 1e-9);
    for (const [px, py] of main.holes[0]) {
      const a = (py - main.bounds.h / 2) / Rm, x = px - p.position;
      // Distance from the branch axis at each depth of the wall below this edge point.
      const away = depths.map((R) => {
        const q = [x, R * Math.sin(a) - p.offset, R * Math.cos(a)], s = dot(q, d);
        return len(sub(q, d.map((c) => c * s)));
      });
      close(Math.min(...away), want, 0.02, `${p.fit} ${p.angle}`);
    }
  }
});

test('branches that cannot be made are refused at the input to change', () => {
  const field = (own, metal) => errors(branch(own, metal))[0]?.field;
  assert.equal(field({ branch: 400 }), 'branch.branch');
  assert.equal(field({ offset: 120 }), 'branch.offset');
  assert.equal(field({ reach: 100 }), 'branch.reach');
  assert.equal(field({ hole: 'plate', position: 40 }), 'branch.position');
  assert.equal(field({ branch: 300, fit: 'in' }, { thickness: 5 }), 'branch.branch');
});

/* ------------------------------------------------------------------ elbows */

test('radius elbow matches the worked example, and thickness moves only the wrappers', () => {
  const m = elbow();
  const [cheek, heel, throat] = good(m);
  close(heel.bounds.w, 1884.956, 1e-3); close(throat.bounds.w, 942.478, 1e-3);
  close(m.metrics.areaM2, 2.8274, 1e-4);
  close(cheek.area, (Math.PI / 4) * (1200 ** 2 - 600 ** 2), 1e-6);
  const thick = good(elbow({}, { thickness: 4 }));
  close(thick[0].area, cheek.area, 1e-9);
  close(thick[1].bounds.w, (Math.PI / 2) * 1202, 1e-9); close(thick[2].bounds.w, (Math.PI / 2) * 598, 1e-9);
  // Outside sizes describe the same elbow when they are the inside ones plus the plate.
  const od = good(elbow({ w: 608, h: 408, throat: 596, sizeRef: 'od' }, { thickness: 4 }));
  od.forEach((f, i) => close(f.area, thick[i].area, 1e-6));
});

test('elbow cheek edges are as long as the wrappers that follow them', () => {
  for (const m of [elbow({ angle: 37, end1: 80, end2: 25 }), square({ angle: 65, heel: 'radius', heelRadius: 220, end1: 90, end2: 200 }), square(), offset({ style: 'curve' }), offset({ style: 'curve', dx: -220, end2: 0 })]) {
    const [cheek, ...wraps] = good(m);
    const seams = cheek.edges.filter((e) => e.id === 'seam1').map((e) => runLength(edgePoints(cheek, e))).sort((a, b) => a - b);
    const strips = wraps.filter((f) => f.name !== 'Turning vane').map((f) => f.bounds.w).sort((a, b) => a - b);
    assert.equal(seams.length, 2);
    seams.forEach((l, i) => close(l, strips[i], 1e-6, m.kind));
  }
});

test('an elbow cheek turns the duct through the angle and keeps its width', () => {
  for (const [m, a] of [[elbow({ angle: 37, end1: 80, end2: 25 }), 37], [square({ angle: 65, end1: 90, end2: 200 }), 65], [elbow({ angle: 180 }), 180]]) {
    const [cheek] = good(m);
    const [p, q] = run(cheek, 'end1'), [r, s] = run(cheek, 'end2');
    close(Math.hypot(q[0] - p[0], q[1] - p[1]), 600, 1e-6); close(Math.hypot(s[0] - r[0], s[1] - r[1]), 600, 1e-6);
    // Going round the plate, the outlet edge runs back against the inlet edge.
    const turn = Math.atan2(s[1] - r[1], s[0] - r[0]) - Math.atan2(q[1] - p[1], q[0] - p[0]) + Math.PI;
    close(Math.cos(turn), Math.cos(rad(a)), 1e-9); close(Math.sin(turn), Math.sin(rad(a)), 1e-9);
  }
});

test('square-throat elbow: area, folds and vanes', () => {
  const m = square();
  const [cheek, heel, throat, vane] = good(m);
  close(cheek.area, 750 * 750 - 150 * 150, 1e-6);
  close(heel.bounds.w, 1500, 1e-9); close(throat.bounds.w, 300, 1e-9);
  assert.equal(heel.folds[0].dir, 'up'); assert.equal(throat.folds[0].dir, 'down');
  // 848.5 mm from corner to corner at no more than 83 mm: 11 spaces, 10 vanes.
  assert.equal(vane.qty, 10); close(m.data.vane.gap, Math.hypot(600, 600) / 11, 1e-9);
  close(vane.bounds.w, (Math.PI / 2) * 114, 1e-9);
  // Outside leg lengths, folded to a 3 mm inside radius, less the bend deduction.
  const metal = { thickness: 3, bend: { radius: 3, k: 0.44 } }, ba = (Math.PI / 2) * 4.32;
  const bent = good(square({}, metal));
  close(bent[1].bounds.w, 1500 - 6 + ba, 1e-9, 'heel wraps outside the duct corner');
  close(bent[2].bounds.w, 300 - 12 + ba, 1e-9, 'throat plate has its outside face on the duct side');
  assert.equal(errors(square({ heel: 'radius', heelRadius: 900 }))[0].field, 'squareElbow.heelRadius');
});

/* ----------------------------------------------------------------- offsets */

test('angled offset panels fold up to the entered offset and meet at the corners', () => {
  for (const own of [{}, { dx: 250, dy: 180 }, { dx: -250, dy: 180, joint: 'straight' }, { dx: 200, dy: 0, joint: 'straight', end1: 0, end2: 0 }]) {
    const p = { ...OFFSET, ...own };
    const m = offset(own);
    const pieces = good(m);
    const L = p.end1 + p.run + p.end2;
    const seams = [[], []];
    for (const f of pieces) {
      const lo = folded(f, 'end1'), hi = folded(f, 'end2');
      // The two ends are parallel copies: the same width, moved by the whole offset.
      const across = unit(sub(lo[1], lo[0]));
      close(len(sub(sub(hi[1], hi[0]), sub(lo[1], lo[0]))), 0, 1e-6);
      close(len(sub(hi[0], lo[0])), Math.hypot(p.dx, p.dy, L), 1e-6, f.name);
      const slide = Math.abs(dot(sub(hi[0], lo[0]), across));
      assert.ok([Math.abs(p.dx), Math.abs(p.dy)].some((v) => Math.abs(v - slide) < 1e-6), `${f.name} slides ${slide}`);
      for (const e of f.edges.filter((x) => /^seam/.test(x.id))) {
        seams[e.id === 'seam1' ? 0 : 1].push(...Array(f.qty).fill(edgePoints(f, e).slice(1).map((q, i, all) => Math.hypot(q[0] - (i ? all[i - 1] : edgePoints(f, e)[0])[0], q[1] - (i ? all[i - 1] : edgePoints(f, e)[0])[1]).toFixed(5)).sort().join(' ')));
      }
    }
    if (pieces.every((f) => f.qty === 1)) assert.deepEqual(seams[0].sort(), seams[1].sort());
  }
});

test('mitred joints keep the full section through the slope, square ones narrow it', () => {
  const across = (own) => good(offset({ dx: 250, dy: 180, ...own })).map((f) => {
    const e = edgePoints(f, f.edges.find((x) => /^seam/.test(x.id))), g = edgePoints(f, f.edges.filter((x) => /^seam/.test(x.id))[1]);
    // Perpendicular distance between the sloping parts of the two seams.
    const u = unit(sub(e[2].slice(0, 2), e[1].slice(0, 2))), v = sub(g[1].slice(0, 2), e[1].slice(0, 2));
    return Math.abs(u[0] * v[1] - u[1] * v[0]);
  });
  assert.deepEqual(across({}).map((x) => +x.toFixed(6)).sort(), [400, 400, 600, 600]);
  assert.ok(across({ joint: 'straight' }).every((x) => x < 599.9));
  assert.equal(errors(offset({ end1: 10 }))[0].field, 'offset.end1');
});

test('S-curve offset lands on the offset with walls parallel throughout', () => {
  const m = offset({ style: 'curve', dx: 300, run: 700 });
  const [cheek] = good(m);
  const seams = cheek.edges.filter((e) => e.id === 'seam1').map((e) => runPoints(edgePoints(cheek, e), 0.001));
  const [p, q] = run(cheek, 'end1'), [r, s] = run(cheek, 'end2');
  close(Math.abs((p[0] + q[0]) / 2 - (r[0] + s[0]) / 2), 300, 1e-6);
  close(Math.abs((p[1] + q[1]) / 2 - (r[1] + s[1]) / 2), 1000, 1e-6);
  for (const pt of seams[0].slice(5, -5)) {
    const gap = Math.min(...seams[1].slice(1).map((b, i) => { // nearest point of the other wall
      const a = seams[1][i], d = sub(b, a), t = Math.max(0, Math.min(1, dot(sub(pt, a), d) / (dot(d, d) || 1)));
      return len(sub(pt, [a[0] + d[0] * t, a[1] + d[1] * t]));
    }));
    close(gap, 600, 0.05);
  }
  assert.equal(errors(offset({ style: 'curve', run: 200 }))[0].field, 'offset.run');
});

/* -------------------------------------------------------------- every shape */

test('a blank or non-number size stops the pattern and names the field', () => {
  for (const [make2, defaults, id] of [[cylinder, CYLINDER, 'cylinder'], [cone, CONE, 'cone'], [duct, DUCT, 'duct'], [hopper, HOPPER, 'hopper'], [elbow, ELBOW, 'elbow'], [square, SQUARE_ELBOW, 'squareElbow'], [offset, OFFSET, 'offset'], [branch, BRANCH, 'branch']]) {
    let hits = 0;
    for (const k of Object.keys(defaults).filter((x) => typeof defaults[x] === 'number')) {
      for (const v of ['', NaN, null]) {
        const m = make2({ [k]: v });
        if (!errors(m).length) continue;     // an input this setting does not use
        hits++;
        assert.equal(errors(m)[0].field, `${id}.${k}`);
        assert.equal(m.dev.pieces.length, 0);
      }
    }
    assert.ok(hits >= 9, `${id}: ${hits}`);
    good(make2());
  }
});

test('every ready-made example goes from its definition to a drawing, a DXF and a report', () => {
  assert.ok(SHAPE_PRESETS.length >= 20);
  for (const { id, part } of SHAPE_PRESETS) {
    const params = presetParams(id);
    const r = evaluatePart(params);
    // What the shop has to allow for is not a fault in the example.
    assert.deepEqual(r.issues.filter((w) => w.level !== 'info' && !w.print && !/cannot be (flattened|laid out flat) exactly/.test(w.text)), [], id);
    assert.ok(r.ok, id);
    assert.deepEqual(cleanParams(JSON.parse(JSON.stringify(params))), cleanParams(params), id);
    assert.ok(r.model.verts.length > 7 && r.model.verts.every((v) => v.every(Number.isFinite)), id);
    const ids = new Set(part.edges(params).map((e) => e.id));
    for (const f of r.flats) for (const e of f.edges) assert.ok(/^free|^joint/.test(e.id) || ids.has(e.id) || ids.has(e.id.replace(/\d$/, '')), `${id} ${e.id}`);
    close(r.totals.weight, r.model.metrics.weight, 1e-9 * r.totals.weight, id);
    const dxf = toDXF(patternSheet(r, { dimensions: 'full' }));
    assert.ok(!/NaN|Infinity|undefined/.test(dxf) && !/[^\x20-\x7E\r\n]/.test(dxf), id);
    for (const [tab] of part.tabs) {
      for (const f of part.fields(r.params, tab, {})) {
        if (!f.key) continue;
        // Some work out what they show instead of reading one input.
        const shown = 'value' in f ? f.value : getPath(r.params, f.key);
        assert.notEqual(shown, undefined, `${id} ${f.key}`);
        if (f.type === 'choice' && !['density', 'thickness'].includes(f.key)) assert.ok(f.options.some(([v]) => v === shown), `${id} ${f.key} offers its own value`);
      }
    }
    for (const d of part.dims(r.model)) assert.ok([...d.a, ...d.b].every(Number.isFinite) && getPath(r.params, d.key) !== undefined, `${id} ${d.key}`);
    const { cards, sections } = part.reportData(r.model, r.dev);
    for (const c of cards) assert.ok(Number.isFinite(c.value), `${id} ${c.label}`);
    for (const s of sections) for (const row of s.rows) assert.equal(row.length, s.columns.length, `${id} ${s.title}`);
    for (const f of r.flats) {
      const plan = part.plan(r.model, f);
      for (const s of plan.steps) {
        for (const k of [...s.add, ...s.lines.flat(), ...(s.arcs || []).flat()]) assert.ok(plan.points[k], `${id} ${f.name} point ${k}`);
        for (const [n, v] of s.lengths) assert.ok(Number.isFinite(v), `${id} ${n}`);
      }
    }
  }
});

test('a list that does not hold the present size says so instead of naming another', () => {
  let odd = 0;
  for (const { id, part } of SHAPE_PRESETS) {
    const { params } = evaluatePart(presetParams(id));
    for (const [tab] of part.tabs) for (const f of part.fields(params, tab, {}).filter((x) => x.type === 'list')) {
      const now = getPath(params, f.key);
      if (f.options.some(([v]) => String(v) === String(now))) continue;
      odd++;
      assert.equal(f.options[0][0], '', `${id} ${f.key} shows ${f.options[0][1]} for ${now}`);
      f.apply(params, '');
      assert.equal(getPath(params, f.key), now, `${id} ${f.key} keeps its size`);
    }
  }
  assert.ok(odd > 0);
});

test('previews are wound outward', () => {
  for (const { id } of SHAPE_PRESETS.filter((p) => ['duct', 'hopper', 'cylinder', 'cone', 'elbow', 'offset'].includes(p.part.id))) {
    const { verts, tris, base, top } = evaluatePart(presetParams(id)).model;
    // Volume swept from the middle by the walls and the two open ends together.
    const c = mean(verts);
    const vol = (a, b, d) => dot(sub(a, c), cross(sub(b, c), sub(d, c))) / 6;
    let v = tris.reduce((s, t) => s + vol(...t.v.map((i) => verts[i])), 0);
    for (const [ring, s] of [[base, -1], [top, 1]]) for (let i = 1; i < ring.length - 1; i++) v += s * vol(ring[0], ring[i], ring[i + 1]);
    assert.ok(v > 0, `${id} ${v}`);
  }
});

test('a sit-on branch says how much of the main stands inside its bore', () => {
  const own = { main: 300, mainT: 10, branch: 150, sizeRef: 'od', offset: 60, reach: 300, fit: 'on' };
  const m = branch(own, { thickness: 5 });
  // Brute force: every square-cut hole wall point, down through the main.
  const bore = 70;
  let worst = 0;
  for (let i = 0; i < 3600; i++) {
    const f = (i * Math.PI) / 1800, y = 60 + bore * Math.sin(f), a = Math.asin(y / 150), x = bore * Math.cos(f);
    for (let q = 0; q <= 10; q += 0.5) worst = Math.max(worst, bore - Math.hypot(x, (150 - q) * Math.sin(a) - 60));
  }
  close(m.data.dress, worst, 0.01);
  assert.ok(worst > 1);
  assert.equal(branch({ ...own, fit: 'in' }, { thickness: 5 }).data.dress, 0);
});

test('a bend radius of zero means the thickness, and folded plates say they are bent', () => {
  const own = { w: 600, h: 400, length: 500 };
  const a = good(duct(own, { thickness: 2, bend: { radius: 0, k: 0.44 } })), b = good(duct(own, { thickness: 2, bend: { radius: 2, k: 0.44 } }));
  assert.deepEqual(a.map((p) => p.outline), b.map((p) => p.outline));
  assert.ok(a.some((p) => p.folds.length) && a.every((p) => p.bent === p.folds.length > 0));
});

test('the preview of a fitting with cheeks covers all of its metal', () => {
  for (const { id } of SHAPE_PRESETS.filter((p) => ['elbow', 'offset', 'squareElbow', 'duct', 'hopper'].includes(p.part.id))) {
    const { model } = evaluatePart({ ...presetParams(id), thickness: 0.01, bend: { radius: 0.01, k: 0.5 }, joints: undefined });
    const shown = model.tris.reduce((s, t) => s + t.area, 0) / 1e6;
    close(shown, model.metrics.areaM2, model.metrics.areaM2 * 0.01, id);
  }
});

test('the branch seam is on the side it names, whichever way the branch leans', () => {
  for (const angle of [60, 120]) for (const [seam, pick] of [['heel', Math.max], ['crotch', Math.min]]) {
    const base = presetParams('branch-90');
    const { flats } = evaluatePart({ ...base, branch: { ...base.branch, angle, reach: 600, seam } });
    const f = flats.find((q) => q.name === 'Branch');
    const at = f.outline.map((p) => p[0]), left = Math.min(...at);
    const lengths = new Map();
    for (const [x, y] of f.outline) { const k = Math.round((x - left) * 100); lengths.set(k, [...(lengths.get(k) || []), y]); }
    const spans = [...lengths.values()].filter((ys) => ys.length > 1).map((ys) => Math.max(...ys) - Math.min(...ys));
    const edge = lengths.get(0);
    assert.ok(Math.abs(Math.max(...edge) - Math.min(...edge) - pick(...spans)) < 0.05, `${seam} at ${angle}`);
  }
});
