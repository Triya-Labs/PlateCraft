/**
 * Independent checks for flat-oval elbows and tees and for stacked cones.
 * Nothing here uses the code that made the patterns: ovals are walked as very
 * fine polygons, cut pipes are tested against the solid they sit on, and plates
 * are laid back in cross-section.
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import { buildOvalElbow, OVAL_ELBOW } from '../src/core/shapes/ovalElbow.js';
import { buildOvalTee, OVAL_TEE } from '../src/core/shapes/ovalTee.js';
import { buildStack, STACK } from '../src/core/shapes/stack.js';
import { bulgeArc, edgePoints, runPoints } from '../src/core/flat.js';
import { evaluatePart } from '../src/parts/evaluate.js';
import { presetParams } from '../src/core/presets.js';

const close = (a, b, tol, msg = '') => assert.ok(Math.abs(a - b) <= tol, `${msg} expected ${b}, got ${a} (tol ${tol})`);
const make = (build, defaults, id) => (own = {}, metal = {}) => build({ thickness: 0, density: 7850, bend: { radius: 0, k: 0.44 }, ...metal, [id]: { ...defaults, ...own } });
const elbow = make(buildOvalElbow, OVAL_ELBOW, 'ovalElbow');
const tee = make(buildOvalTee, OVAL_TEE, 'ovalTee');
const stack = make(buildStack, STACK, 'stack');
const errors = (m) => m.warnings.filter((w) => w.level === 'error');
const good = (m) => { assert.deepEqual(errors(m), []); assert.ok(m.dev.ok); return m.dev.pieces; };
const edge = (f, id) => runPoints(edgePoints(f, f.edges.find((e) => e.id === id)), 0.001);
const length = (p) => p.slice(1).reduce((s, q, i) => s + Math.hypot(q[0] - p[i][0], q[1] - p[i][1]), 0);

/** Distance from a point to an a × b oval, negative inside. */
function outside(a, b, x, y) {
  const r = Math.min(a, b) / 2;
  return Math.hypot(Math.max(0, Math.abs(x) - (a / 2 - r)), Math.max(0, Math.abs(y) - (b / 2 - r))) - r;
}
/** Points round an a × b oval, found by shooting rays, with the distance walked from the ray at `start`. Anticlockwise. */
function walk(a, b, start = 0, n = 60000) {
  const out = [];
  let s = 0, last = null;
  for (let i = 0; i <= n; i++) {
    const w = start + (2 * Math.PI * i) / n, c = Math.cos(w), q = Math.sin(w);
    let lo = 0, hi = a + b;
    for (let k = 0; k < 44; k++) { const m = (lo + hi) / 2; if (outside(a, b, m * c, m * q) < 0) lo = m; else hi = m; }
    const p = [lo * c, lo * q];
    if (last) s += Math.hypot(p[0] - last[0], p[1] - last[1]);
    out.push([...p, s]);
    last = p;
  }
  return out;
}
/** The same line with a point at least every 5 mm, because straight cuts keep only their ends. */
const dense = (pts) => pts.flatMap((p, i) => {
  const q = pts[i + 1] || p, n = Math.max(1, Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) / 5));
  return Array.from({ length: n }, (_, k) => [p[0] + ((q[0] - p[0]) * k) / n, p[1] + ((q[1] - p[1]) * k) / n]);
});
/** Where a pattern distance lands on a walked oval. */
function find(pts, s) {
  let lo = 0, hi = pts.length - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (pts[m][2] <= s) lo = m; else hi = m; }
  const [p, q] = [pts[lo], pts[hi]], k = Math.max(0, Math.min(1, (s - p[2]) / (q[2] - p[2] || 1)));
  return [p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k];
}

test('flat-oval elbow pieces meet on planes through the centre of the bend', () => {
  for (const own of [{}, { w: 300, h: 700, radius: 450, pieces: 4 }, { w: 400, h: 400, radius: 600, angle: 60, pieces: 3, tangent: 80 }, { seam: 'throat', angle: 45, pieces: 2 }]) {
    const p = { ...OVAL_ELBOW, ...own }, flats = good(elbow(own));
    const start = { heel: 0, side: Math.PI / 2, throat: Math.PI }[p.seam];
    const oval = walk(p.w, p.h, start), girth = oval.at(-1)[2];
    const tan = Math.tan((p.angle * Math.PI) / 360 / (p.pieces - 1));
    const inlet = flats.find((f) => f.edges.some((e) => e.id === 'end1'));
    const low = edge(inlet, 'end1')[0][1];
    for (const [x, y] of edge(inlet, 'joint2')) {
      const [u] = find(oval, x);
      // On the joint plane, height above the tangent point over distance from the bend centre is tan(cut angle).
      close((y - low - p.tangent) / (p.radius + u), tan, 1e-5, `${p.seam} ${x}`);
    }
    for (const f of flats) close(f.bounds.w, girth, 0.01, 'girth');
    // Every cut averages out to the centre line, so the area is that of the centre line.
    const area = flats.reduce((s, f) => s + f.area * f.qty, 0);
    close(area, girth * (2 * (p.pieces - 1) * p.radius * tan + 2 * p.tangent), area * 1e-4);
    assert.equal(flats.reduce((s, f) => s + f.qty, 0), p.pieces);
  }
  // Mid-thickness girth of a 700 × 300 inside, 1 mm sheet: straight sides 2 × 400, ends π × 301.
  close(good(elbow({}, { thickness: 1 }))[0].bounds.w, 800 + Math.PI * 301, 1e-9);
  assert.equal(errors(elbow({ radius: 350 }))[0].field, 'ovalElbow.radius');
  assert.equal(errors(elbow({ angle: 180, pieces: 2 }))[0].field, 'ovalElbow.pieces');
});

const TEES = [
  {}, { along: 200, across: 200, offset: 200 }, { along: 300, across: 500, angle: 50, reach: 900, mainLength: 2000, position: 900 },
  { w: 300, h: 700, along: 400, across: 200, reach: 600 }, { w: 300, h: 700, along: 150, across: 150, offset: 60, angle: 120, reach: 900, mainLength: 2000, position: 1000 },
  { w: 400, h: 400, along: 250, across: 250, angle: 45, reach: 700, mainLength: 2000, position: 700 },
];

test('a flat-oval branch, cut square, just touches the solid main all round', () => {
  for (const own of TEES) {
    for (const t of [0, 4]) {
      const p = { ...OVAL_TEE, ...own }, b = (p.angle * Math.PI) / 180;
      const [branch] = good(tee({ ...own, sizeRef: 'mean' }, { thickness: t }));
      const cut = dense(edge(branch, 'joint1')), top = edge(branch, 'end2')[0][1];
      const oval = walk(p.along, p.across, Math.PI);
      const girth = oval.at(-1)[2];
      close(branch.bounds.w, girth, 0.01);
      const x0 = Math.min(...cut.map((q) => q[0]));
      let checked = 0;
      for (const [x, y] of cut) {
        // The pattern is drawn upside down, so it runs right to left.
        const s = girth - (x - x0), l = p.reach - Math.abs(y - top);
        if (s < 1e-6 || s > girth - 1e-6) continue;
        const [u, v] = find(oval, s), q = find(oval, Math.min(girth, s + 0.05)), r = find(oval, Math.max(0, s - 0.05));
        const L = Math.hypot(q[0] - r[0], q[1] - r[1]), n = [(q[1] - r[1]) / L, -(q[0] - r[0]) / L];
        let least = Infinity;
        for (let d = -t / 2; d <= t / 2 + 1e-9; d += t / 40 || 1) {
          const uu = u + d * n[0], vv = v + d * n[1], Y = p.offset + vv;
          // Clearance straight along the branch down to the main, where the main is below it at all.
          const half = (p.w + t) / 2;
          if (Math.abs(Y) > half) continue;
          let lo = -2000, hi = l + 2000;      // above the main at hi, inside it at lo
          for (let k = 0; k < 60; k++) { const m = (lo + hi) / 2, z = m * Math.sin(b) - uu * Math.cos(b); if (z < 0 || outside(p.w + t, p.h + t, Y, z) < 0) lo = m; else hi = m; }
          least = Math.min(least, l - lo);
        }
        close(least, 0, 0.02, `${JSON.stringify(own)} t${t} at ${x.toFixed(1)}`);
        checked++;
      }
      assert.ok(checked > 80, `${checked} points`);
    }
  }
});

test('the hole in a flat-oval main is the bore of the branch, seen along the branch', () => {
  for (const own of TEES) {
    const t = 2, p = { ...OVAL_TEE, ...own }, b = (p.angle * Math.PI) / 180;
    const main = good(tee({ ...own, sizeRef: 'mean' }, { thickness: t }))[1];
    assert.equal(main.name, 'Main');
    const mid = walk(p.h, p.w, 0), girth = mid.at(-1)[2];       // from the middle of the branch side
    close(main.bounds.h, girth, 0.01);
    close(main.bounds.w, p.mainLength, 1e-9);
    const centre = main.marks.find((m) => m.label === 'BRANCH CENTRE').a[0], line = main.marks.find((m) => m.label.startsWith('CENTRE')).a[1];
    for (const [x, y] of runPoints(main.holes[0])) {
      const s = ((y - line) % girth + girth) % girth;
      const [z, w] = find(mid, s), q = find(mid, Math.min(girth, s + 0.05)), r = find(mid, Math.max(0, s - 0.05));
      const L = Math.hypot(q[0] - r[0], q[1] - r[1]), nz = (q[1] - r[1]) / L, ny = -(q[0] - r[0]) / L;
      const Z = z + (nz * t) / 2, Y = w + (ny * t) / 2, X = x - centre;
      const u = X * Math.sin(b) - Z * Math.cos(b);
      close(outside(p.along - t, p.across - t, u, Y - p.offset), 0, 0.02, JSON.stringify(own));
    }
  }
  assert.equal(errors(tee({ across: 720 }))[0].field, 'ovalTee.across');
  assert.equal(errors(tee({ offset: 300 }))[0].field, 'ovalTee.offset');
  assert.equal(errors(tee({ reach: 150 }))[0].field, 'ovalTee.reach');
  assert.equal(errors(tee({ position: 100 }))[0].field, 'ovalTee.position');
});

/** Radii and slope length of a ring, read back from its cut pattern. */
function readRing(flats, name, qty) {
  const f = flats.find((x) => x.name.split(', ')[0] === name);
  const ids = f.edges.map((e) => e.id), low = ids.includes('end1') ? 'end1' : 'joint2', high = ids.includes('end2') ? 'end2' : 'joint1';
  return { f, r0: (length(edge(f, low)) * qty) / (2 * Math.PI), r1: (length(edge(f, high)) * qty) / (2 * Math.PI), L: length(edge(f, 'seam1')) };
}

test('stacked sections touch at every corner without cutting into each other', () => {
  // Cones only: a radius read from the pattern then fixes the height on the slope.
  const own = { d: 500, sections: [{ h: 300, d: 900 }, { h: 400, d: 1100 }, { h: 350, d: 500 }, { h: 200, d: 800 }].map((s) => ({ ...s, knuckle: 0 })) };
  for (const sizeRef of ['id', 'mean', 'od']) {
    for (const plates of [1, 3]) {
      const t = 10, flats = good(stack({ ...own, sizeRef, plates }, { thickness: t }));
      const m = { id: t / 2, mean: 0, od: -t / 2 }[sizeRef];
      let z = 0, last = null, d = own.d;
      own.sections.forEach((s, i) => {
        const { r0, r1, L } = readRing(flats, `Section ${i + 1}`, plates);
        const slope = Math.hypot(s.h, (s.d - d) / 2), dir = [(s.d - d) / 2 / slope, s.h / slope], n = [dir[1], -dir[0]];
        close(Math.abs(r1 - r0), Math.abs(dir[0]) * L, 1e-3, 'cone angle');
        const at = (r) => { const k = (r - (d / 2 + n[0] * m)) / dir[0]; return [r, z + n[1] * m + dir[1] * k]; };
        const a = at(r0), b = at(r1);
        const plate = [[a, -1], [b, -1], [b, 1], [a, 1]].map(([p, k]) => [p[0] + (k * n[0] * t) / 2, p[1] + (k * n[1] * t) / 2]);
        if (last) {
          // Separated along the line that halves the corner, with one point of each on it.
          const w = [last.dir[0] + dir[0], last.dir[1] + dir[1]], W = Math.hypot(...w), c = [d / 2, z];
          const across = (p) => ((p[0] - c[0]) * w[0] + (p[1] - c[1]) * w[1]) / W;
          close(Math.max(...last.plate.map(across)), 0, 2e-3, `${sizeRef} below ${i + 1}`);
          close(Math.min(...plate.map(across)), 0, 2e-3, `${sizeRef} above ${i + 1}`);
        }
        last = { plate, dir };
        z += s.h; d = s.d;
      });
    }
  }
});

test('a silo with a cone bottom matches hand values', () => {
  // Inside sizes, 10 mm plate, 45° cone Ø400 to Ø1000 (300 high) under a cylinder 500 high.
  const flats = good(stack({ d: 400, sections: [{ h: 300, d: 1000, knuckle: 0 }, { h: 500, d: 1000, knuckle: 0 }] }, { thickness: 10 }));
  const cone = readRing(flats, 'Section 1', 1), shell = readRing(flats, 'Section 2', 1);
  // The plate opens outward at this corner, so nothing is cut back.
  close(cone.L, 300 * Math.SQRT2, 1e-6); close(shell.L, 500, 1e-6);
  close(cone.r0, 200 + 5 * Math.SQRT1_2, 1e-3); close(cone.r1, 500 + 5 * Math.SQRT1_2, 1e-3); close(shell.r0, 505, 1e-6);
  // Outside sizes: the inner edges would clash, so both are cut back by 10·tan 22.5°.
  const od = good(stack({ d: 400, sizeRef: 'od', sections: [{ h: 300, d: 1000, knuckle: 0 }, { h: 500, d: 1000, knuckle: 0 }] }, { thickness: 10 }));
  close(readRing(od, 'Section 2', 1).L, 500 - 10 * Math.tan(Math.PI / 8), 1e-6);
  close(readRing(od, 'Section 1', 1).L, 300 * Math.SQRT2 - 10 * Math.tan(Math.PI / 8), 1e-6);
  const v = stack({ d: 400, sections: [{ h: 300, d: 1000, knuckle: 0 }, { h: 500, d: 1000, knuckle: 0 }] }, { thickness: 10 }).data.volume;
  close(v, (Math.PI * 300 * (200 ** 2 + 200 * 500 + 500 ** 2)) / 3 + Math.PI * 500 ** 2 * 500, 1);
});

test('a knuckle runs smoothly into both sections and keeps its true length and middle girth', () => {
  for (const [d1, sizeRef] of [[600, 'id'], [600, 'od'], [1600, 'id'], [1600, 'mean']]) {
    const t = 8, R = 80, own = { d: 1200, sizeRef, sections: [{ h: 400, d: 1200, knuckle: 0 }, { h: 500, d: d1, knuckle: R }] };
    const flats = good(stack(own, { thickness: t })), k = readRing(flats, 'Knuckle 1 to 2', 1), low = readRing(flats, 'Section 1', 1), high = readRing(flats, 'Section 2', 1);
    const turn = Math.atan2(Math.abs(d1 - 1200) / 2, 500), rm = R + t / 2, inward = d1 < 1200;
    close(k.L, rm * turn, 1e-6, 'arc length');
    const r = 600 + { id: t / 2, mean: 0, od: -t / 2 }[sizeRef];
    const centre = r + (inward ? -rm : rm);                   // the arc starts level, where the cylinder stops
    const at = (w) => centre + (inward ? 1 : -1) * rm * Math.cos(w);
    close((k.r0 + k.r1) / 2, at(turn / 2), 1e-3, 'girth half way');
    close(low.r1, r, 1e-6);
    close(high.r0, at(turn), 1e-3, 'the cone starts where the curve ends');
    // Height: cylinder, then the curve, then the cone, add up to the corner heights.
    const top = low.L + rm * Math.sin(turn) + high.L * Math.cos(turn);
    const m = { id: t / 2, mean: 0, od: -t / 2 }[sizeRef];
    close(top, 900 + (inward ? 1 : -1) * m * Math.sin(turn), 1e-3, `${d1} ${sizeRef}`);
    assert.ok(k.f.approx && !low.f.approx);
  }
  const own = { d: 1200, sections: [{ h: 100, d: 1200, knuckle: 0 }, { h: 500, d: 600, knuckle: 600 }] };
  assert.equal(errors(stack(own))[0].field, 'stack.sections.0.h');
});

test('blank sizes are named, sections included, and the examples open again', () => {
  for (const [make2, id, defaults] of [[elbow, 'ovalElbow', OVAL_ELBOW], [tee, 'ovalTee', OVAL_TEE]]) {
    for (const k of Object.keys(defaults).filter((x) => typeof defaults[x] === 'number')) assert.equal(errors(make2({ [k]: '' }))[0].field, `${id}.${k}`);
  }
  assert.equal(errors(stack({ d: '' }))[0].field, 'stack.d');
  assert.equal(errors(stack({ sections: [{ h: 100, d: NaN, knuckle: 0 }] }))[0].field, 'stack.sections.0.d');
  assert.ok(errors(stack({ sections: [] })).length);
  const p = presetParams('stack-silo'), saved = JSON.parse(JSON.stringify(p));
  saved.stack.sections[1].h = undefined;
  assert.equal(evaluatePart(JSON.parse(JSON.stringify(saved))).ok, false, 'a missing height is refused');
  const arcs = evaluatePart(p).flats[0].outline.filter((q, i, l) => bulgeArc(q, l[(i + 1) % l.length], q[2]));
  assert.ok(arcs.length, 'cones are cut with true arcs');
});

test('stack volume is what the inside faces hold, for sizes to any face', () => {
  const t = 10, own = { d: 400, sections: [{ h: 300, d: 1000, knuckle: 0 }, { h: 500, d: 1000, knuckle: 0 }, { h: 200, d: 700, knuckle: 0 }] };
  const secs = [[200, 500, 0, 300], [500, 500, 300, 800], [500, 350, 800, 1000]];
  for (const [sizeRef, deep] of [['id', 0], ['mean', 5], ['od', 10]]) {
    // Slice by slice: the bore is the largest radius that keeps its distance from every section's line.
    let sum = 0;
    const N = 20000;
    for (let i = 0; i < N; i++) {
      const z = ((i + 0.5) * 1000) / N;
      const r = Math.min(...secs.map(([a, b, lo, hi]) => { const k = (b - a) / (hi - lo); return a + k * (z - lo) - deep * Math.hypot(1, k); }));
      sum += (Math.PI * r * r * 1000) / N;
    }
    close(stack({ ...own, sizeRef }, { thickness: t }).data.volume, sum, sum * 1e-6, sizeRef);
  }
});
