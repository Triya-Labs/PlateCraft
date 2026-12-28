/**
 * Independent checks for boxes with openings and for roof flashings. Expected
 * values are worked out here from the finished shape, or the pattern is folded or
 * rolled back into 3D with its own code.
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  buildHood, HOOD, buildPlenum, PLENUM, buildCap, CAP, buildRainwater, RAINWATER,
} from '../src/core/shapes/boxes.js';
import { buildCricket, CRICKET, buildPipeFlashing, PIPE_FLASHING } from '../src/core/shapes/flashings.js';
import { edgePoints, runPoints, ringArea } from '../src/core/flat.js';
import { SHAPE_PRESETS, presetParams } from '../src/core/presets.js';
import { evaluatePart } from '../src/parts/evaluate.js';

const rad = (d) => (d * Math.PI) / 180;
const close = (a, b, tol, msg = '') => assert.ok(Math.abs(a - b) <= tol, `${msg} expected ${b}, got ${a} (tol ${tol})`);
const make = (build, defaults, id) => (own = {}, metal = {}) => build({ thickness: 0, density: 7850, bend: { radius: 0, k: 0.44 }, ...metal, [id]: { ...defaults, ...own } });
const hood = make(buildHood, HOOD, 'hood'), plenum = make(buildPlenum, PLENUM, 'plenum'), cap = make(buildCap, CAP, 'cap'), rainwater = make(buildRainwater, RAINWATER, 'rainwater');
const cricket = make(buildCricket, CRICKET, 'cricket'), flashing = make(buildPipeFlashing, PIPE_FLASHING, 'pipeFlashing');
const errors = (m) => m.warnings.filter((w) => w.level === 'error');
const good = (m) => { assert.deepEqual(errors(m), []); assert.ok(m.dev.ok); return m.dev.pieces; };
const named = (flats, name) => flats.find((f) => f.name.toLowerCase().split(', ').includes(name.toLowerCase()));
const centre = (ring) => { const p = runPoints([...ring, ring[0]], 0.001), x = p.map((q) => q[0]), y = p.map((q) => q[1]); return [(Math.min(...x) + Math.max(...x)) / 2, (Math.min(...y) + Math.max(...y)) / 2]; };
const sub = (a, b) => a.map((x, i) => x - b[i]);
const dot = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0);
const len = (a) => Math.sqrt(dot(a, a));
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
/** Metal a 1 mm sheet bent to radius r gains (+) or loses (−) at a corner, against the sum of its inside faces. */
const gain = (deg, r, t, k, up) => rad(deg) * (r + k * t) - 2 * Math.tan(rad(deg) / 2) * (up ? r : r + t);

test('hood plates have the true slopes, and a folded lip takes its bend', () => {
  const own = { w: 1500, d: 900, topW: 1100, topD: 400, lip: 100, height: 600, place: 'wall', count: 3, size: 200 };
  const flats = good(hood(own));
  // Front leans 500 back over 500 up; the ends lean 200 in; the back is upright.
  close(named(flats, 'Front').bounds.h, 100 + Math.hypot(500, 500), 1e-6);
  close(named(flats, 'Back').bounds.h, 600, 1e-6);
  close(named(flats, 'Right').bounds.h, 100 + Math.hypot(500, 200), 1e-6);
  const area = (Math.PI * 200 * 200) / 4;
  close(named(flats, 'Top').area, 1100 * 400 - 3 * area, 1e-6);
  const trapezium = (a, b, h) => ((a + b) / 2) * h;
  close(named(flats, 'Front').area, 1500 * 100 + trapezium(1500, 1100, Math.hypot(500, 500)), 1e-6);
  close(named(flats, 'Right').area, 900 * 100 + trapezium(900, 400, Math.hypot(500, 200)), 1e-6);
  const xs = named(flats, 'Top').holes.map((h) => centre(h)[0]).sort((a, b) => a - b);
  [1100 / 6, 550, (1100 * 5) / 6].forEach((x, i) => close(xs[i], x, 1e-6, 'outlets share the top equally'));
  const bent = good(hood({ ...own, count: 0 }, { thickness: 1, bend: { radius: 2, k: 0.4 } }));
  close(named(bent, 'Front').bounds.h, 100 + Math.hypot(500, 500) + gain(45, 2, 1, 0.4, true), 1e-6);
  assert.equal(errors(hood({ count: 4, topW: 700, size: 200 }))[0].field, 'hood.size');
  assert.equal(errors(hood({ height: 100 }))[0].field, 'hood.height');
});

test('plenum openings land where they were measured from outside, folded or not', () => {
  const P = { w: 800, d: 500, h: 400 };
  const openings = [
    { face: 'front', shape: 'round', w: 100, h: 0, x: 150, y: 120 }, { face: 'right', shape: 'rect', w: 90, h: 60, x: 100, y: 300 },
    { face: 'back', shape: 'round', w: 80, h: 0, x: 700, y: 60 }, { face: 'left', shape: 'round', w: 60, h: 0, x: 400, y: 200 },
    { face: 'top', shape: 'round', w: 110, h: 0, x: 200, y: 90 }, { face: 'bottom', shape: 'round', w: 120, h: 0, x: 600, y: 400 },
  ];
  // Patterns show the inside, so a place read from the left outside is from the right here.
  const flats = good(plenum({ ...P, openings }));
  const want = { front: [800 - 150, 120], right: [500 - 100, 300], back: [100, 60], left: [100, 200] };
  for (const [side, at] of Object.entries(want)) {
    const f = named(flats, side), c = centre(f.holes[0]);
    close(c[0], at[0], 1e-6, side); close(c[1], at[1], 1e-6, side);
  }
  const top = centre(named(flats, 'top').holes[0]), low = centre(named(flats, 'bottom').holes[0]);
  close(top[0], 600, 1e-6); close(top[1], 90, 1e-6); close(low[0], 600, 1e-6); close(low[1], 400, 1e-6);

  // Folded: from inside, front, right, back and left follow each other right to left.
  const t = 1, r = 2, k = 0.4, g = gain(90, r, t, k, true);
  const wrap = named(good(plenum({ ...P, openings, make: 'wrap' }, { thickness: t, bend: { radius: r, k } })), 'Walls');
  close(wrap.bounds.w, 2 * (800 + 500) + 3 * g, 1e-6);
  const xs = wrap.holes.map((h) => centre(h)[0]).sort((a, b) => a - b);
  // left | back | right | front, each start moved on by the bends before it
  [100, 500 + g + 100, 1300 + 2 * g + 400, 1800 + 3 * g + 650].forEach((x, i) => close(xs[i], x, 1e-6, `hole ${i}`));
  assert.ok(wrap.folds.every((f) => f.dir === 'up' && Math.abs(f.angle - 90) < 1e-9) && wrap.folds.length === 3);

  const at = (o) => ({ face: 'front', shape: 'round', w: 100, h: 100, x: 200, y: 200, ...o });
  assert.match(errors(plenum({ ...P, openings: [at(), at({ x: 290 })] }))[0].text, /overlap/);
  assert.equal(errors(plenum({ ...P, openings: [at(), at({ x: 301 })] })).length, 0);
  assert.match(errors(plenum({ ...P, openings: [at({ shape: 'rect', w: 300, h: 20 }), at({ shape: 'rect', w: 20, h: 300 })] }))[0].text, /overlap/, 'crossing slots');
  assert.match(errors(plenum({ ...P, openings: [at({ x: 40 })] }))[0].text, /runs into its edge/);
  assert.match(errors(plenum({ ...P, open: 'front', openings: [at()] }))[0].text, /left open/);
  assert.equal(good(plenum({ ...P, open: 'front', openings: [] })).reduce((s, f) => s + f.qty, 0), 5);
});

test('end caps: folded rim, disc and flat-oval plate', () => {
  const t = 1, r = 1, k = 0.44, g = gain(90, r, t, k, true);
  const [flat] = good(cap({ w: 400, h: 300, depth: 40 }, { thickness: t, bend: { radius: r, k } }));
  close(flat.bounds.w, 400 + 80 + 2 * g, 1e-6); close(flat.bounds.h, 300 + 80 + 2 * g, 1e-6);
  assert.equal(flat.folds.length, 4);
  const round = good(cap({ shape: 'round', dia: 300, depth: 50 }, { thickness: 2 }));
  close(named(round, 'Disc').area, (Math.PI * 304 ** 2) / 4, 1e-6);
  close(named(round, 'Rim').bounds.w, Math.PI * 302, 1e-6);
  for (const [w, h] of [[600, 250], [250, 600]]) {
    const oval = good(cap({ shape: 'oval', w, h, depth: 0 }));
    close(oval[0].area, 350 * 250 + (Math.PI * 250 ** 2) / 4, 1e-6);
    close(oval[0].bounds.w, w, 1e-6); close(oval[0].bounds.h, h, 1e-6);
  }
});

test('rainwater head: upright back, true slopes, and the overflow at its height', () => {
  const own = { w: 350, d: 220, box: 150, taper: 150, outW: 100, outD: 100, collar: 60, back: 40, slotW: 120, slotH: 40, slotUp: 90 };
  const flats = good(rainwater(own));
  const slant = Math.hypot(150, 120);                 // all of the depth is taken up by the front
  close(named(flats, 'Front').bounds.h, 60 + slant + 150, 1e-6);
  close(named(flats, 'Back').bounds.h, 60 + 150 + 150 + 40, 1e-6);
  close(named(flats, 'Right').bounds.h, 60 + Math.hypot(150, 125) + 150, 1e-6);
  close(centre(named(flats, 'Front').holes[0])[1], 60 + slant + 90 + 20, 1e-6);
  const t = 1, r = 1, k = 0.44, a = (Math.atan2(120, 150) * 180) / Math.PI;
  const bent = good(rainwater(own, { thickness: t, bend: { radius: r, k } }));
  close(named(bent, 'Front').bounds.h, 60 + slant + 150 + gain(a, r, t, k, true) + gain(a, r, t, k, false), 1e-6);
  assert.equal(errors(rainwater({ outW: 400 }))[0].field, 'rainwater.outW');
  assert.equal(errors(rainwater({ slotUp: 120 }))[0].field, 'rainwater.slotW');
  assert.equal(errors(rainwater({ outlet: 'round', hole: 100 }))[0].field, 'rainwater.hole');
});

/** Fold a blank up along its folds, each splitting it in two, keeping the part that holds `fixed` still. */
function foldBack(flat, fixed) {
  const folds = flat.folds.map((f) => ({ ...f, a3: [...f.a, 0], b3: [...f.b, 0] }));
  const side = (f, p) => (f.b[0] - f.a[0]) * (p[1] - f.a[1]) - (f.b[1] - f.a[1]) * (p[0] - f.a[0]);
  return (p) => {
    // Folds between the point and the fixed face, nearest the point first.
    const hit = folds.filter((f) => {
      const s0 = side(f, fixed), s1 = side(f, p);
      if (s0 * s1 >= -1e-9) return false;
      const u = s0 / (s0 - s1), q = [fixed[0] + (p[0] - fixed[0]) * u, fixed[1] + (p[1] - fixed[1]) * u];
      const L = Math.hypot(f.b[0] - f.a[0], f.b[1] - f.a[1]), w = ((q[0] - f.a[0]) * (f.b[0] - f.a[0]) + (q[1] - f.a[1]) * (f.b[1] - f.a[1])) / L;
      return w > -0.5 && w < L + 0.5;
    }).sort((f, g) => { const u = (h) => side(h, fixed) / (side(h, fixed) - side(h, p)); return u(g) - u(f); });
    let q = [...p, 0];
    for (const f of hit) {
      let axis = sub(f.b3, f.a3); axis = axis.map((x) => x / len(axis));
      const lifts = side(f, p) > 0;                    // turning by +angle about a→b lifts what lies to its left
      const ang = rad(f.angle) * (lifts === (f.dir === 'up') ? 1 : -1), v = sub(q, f.a3), c = Math.cos(ang), s = Math.sin(ang), x = cross(axis, v), d = dot(axis, v);
      q = v.map((e, i) => e * c + x[i] * s + axis[i] * d * (1 - c) + f.a3[i]);
    }
    return q;
  };
}

test('a cricket folds up to fit the chimney and the roof', () => {
  for (const own of [{}, { w: 1200, roof: 45, slope: 30, wall: 100, flange: 150 }, { w: 600, roof: 18, slope: 15 }]) {
    const c = { ...CRICKET, ...own }, half = c.w / 2, rise = half * Math.tan(rad(c.slope)), run = rise / Math.tan(rad(c.roof));
    for (const flat of good(cricket({ ...own, make: 'halves' }))) {
      const left = flat.name.startsWith('Left');
      // The sloping face is the triangle between the two folds and the ridge; its corners in the pattern:
      const [f1, f2] = flat.folds, near = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]) < 1e-6;
      const A = [f1.a, f1.b].find((p) => near(p, f2.a) || near(p, f2.b));
      const ends = [f1, f2].map((f) => (near(f.a, A) ? f.b : f.a));
      const AB = half / Math.cos(rad(c.slope)), AC = Math.hypot(half, run, rise);
      const [B, C] = Math.abs(Math.hypot(ends[0][0] - A[0], ends[0][1] - A[1]) - AB) < 1e-6 ? ends : [ends[1], ends[0]];
      close(Math.hypot(B[0] - A[0], B[1] - A[1]), AB, 1e-6, 'edge on the chimney'); close(Math.hypot(C[0] - A[0], C[1] - A[1]), AC, 1e-6, 'valley');
      close(Math.hypot(C[0] - B[0], C[1] - B[1]), run, 1e-6, 'ridge');
      const lift = foldBack(flat, [(A[0] + B[0] + C[0]) / 3, (A[1] + B[1] + C[1]) / 3]);
      // Carry the folded blank to its place on the roof: A, B and C are known there.
      const world = [[left ? -half : half, 0, 0], [0, 0, rise], [0, run, rise]], src = [A, B, C].map((p) => [...p, 0]);
      const basis = ([p, q, r]) => { const x = sub(q, p).map((e) => e / len(sub(q, p))), n = cross(x, sub(r, p)), z = n.map((e) => e / len(n)); return [x, cross(z, x), z]; };
      const S = basis(src), W = basis(world);
      assert.ok(W[2][2] * S[2][2] > 0, 'weather face up');
      const place = (p) => { const d = S.map((e) => dot(e, sub(p, src[0]))); return world[0].map((o, i) => o + W[0][i] * d[0] + W[1][i] * d[1] + W[2][i] * d[2]); };
      let wall = 0, roof = 0;
      for (const p of flat.outline.map((q) => q.slice(0, 2)).filter((q) => ![A, B, C].some((x) => near(x, q)))) {
        const [x, y, z] = place(lift(p));
        if (Math.abs(y) < 1e-6 && z > 1e-3) { wall++; continue; }        // against the chimney
        close(z, y * Math.tan(rad(c.roof)), 1e-6, 'flange lies on the roof'); roof++;
        assert.ok(Math.abs(x) > -1e-9);
      }
      assert.ok(wall >= 2 && roof >= 2, `${wall} ${roof}`);
      const tall = Math.max(...flat.outline.map((q) => place(lift(q.slice(0, 2)))[2]));
      assert.ok(tall >= rise + c.wall - 1e-6);
    }
    const [one] = good(cricket(own, { thickness: 0.6, bend: { radius: 1, k: 0.44 } }));
    assert.equal(one.folds.length, 5);
    assert.equal(one.folds.filter((f) => f.dir === 'down').length, 1, 'only the ridge folds down');
  }
});

test('a one-piece cricket clears itself where the bends meet, at any slope', () => {
  // The faces round each end of the ridge always add up to less than a full turn, so it can always be cut in one.
  for (const roof of [10, 35, 70]) for (const slope of [10, 40, 75]) for (const [t, r] of [[0.6, 1], [3, 4]]) {
    const own = { roof, slope, w: 700, wall: 80 }, msg = JSON.stringify({ ...own, t });
    const [f] = good(cricket({ ...own, make: 'one' }, { thickness: t, bend: { radius: r, k: 0.44 } }));
    const p = f.outline, n = p.length;
    // Any two edges that are not neighbours stay a cutter's width apart, beside the ridge too.
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      if ([0, 1, 2, n - 1, n - 2].includes((i - j + n) % n)) continue;
      assert.ok(Math.hypot(p[i][0] - p[j][0], p[i][1] - p[j][1]) >= Math.max(1, t) - 1e-9, `${msg} ${i} ${j}`);
    }
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { // corners against edges
      if ([0, 1, 2, n - 1, n - 2, n - 3].includes((j - i + n) % n)) continue;
      const a = p[j], b = p[(j + 1) % n], d = [b[0] - a[0], b[1] - a[1]], s = Math.max(0, Math.min(1, ((p[i][0] - a[0]) * d[0] + (p[i][1] - a[1]) * d[1]) / (d[0] ** 2 + d[1] ** 2)));
      assert.ok(Math.hypot(p[i][0] - a[0] - s * d[0], p[i][1] - a[1] - s * d[1]) >= Math.max(1, t) - 1e-9, `${msg} edge ${i} ${j}`);
    }
    // Only slivers beside the ridge are given up against the two halves, never more than a strip along it.
    const halves = good(cricket({ ...own, make: 'halves' }, { thickness: t, bend: { radius: r, k: 0.44 } })).reduce((s, q) => s + q.area * q.qty, 0);
    assert.ok(f.area < halves, msg);
    assert.equal(f.folds.length, 5);
    assert.ok(f.folds.every((q) => Math.hypot(q.a[0] - q.b[0], q.a[1] - q.b[1]) > 0.6 * Math.min(350, 350 * Math.tan(rad(slope)) / Math.tan(rad(roof)))), msg);
  }
});

test('separate plates fit at full thickness where they meet', () => {
  const t = 4;
  // Outside 600 x 400 x 300: square-cut plates that touch at the inside corners are 592, 392 and 292.
  const box = good(plenum({ w: 600, d: 400, h: 300, sizeRef: 'od', openings: [] }, { thickness: t }));
  const size = (n) => { const b = named(box, n).bounds; return [b.w, b.h]; };
  [['Front', [592, 292]], ['Right', [392, 292]], ['Top', [592, 392]]].forEach(([n, want]) => size(n).forEach((x, i) => close(x, want[i], 1e-6, n)));

  // Any plates in space: lay every inside face from the sizes, grow it outward by t, and look for shared metal.
  const solids = (faces) => faces.map((pts) => {
    const n = cross(sub(pts[1], pts[0]), sub(pts[2], pts[0])).map((x, _, a) => x / len(a));
    return { pts, n };
  });
  const holds = ({ pts, n }, p) => { // strictly inside the plate
    const h = dot(n, sub(p, pts[0]));
    return h > 1e-6 && h < t - 1e-6 && pts.every((a, i) => dot(cross(n, sub(pts[(i + 1) % pts.length], a)), sub(p, a)) > 1e-6);
  };
  const ring = (w, d, z, y = 0) => [[-w / 2, y - d / 2, z], [w / 2, y - d / 2, z], [w / 2, y + d / 2, z], [-w / 2, y + d / 2, z]];
  for (const [low, high] of [[ring(900, 600, 0), ring(300, 200, 400, 200)], [ring(200, 200, 0), ring(500, 300, 200, -50)]]) {
    const plates = solids([...low.map((p, i) => [p, low[(i + 1) % 4], high[(i + 1) % 4], high[i]]), high]);
    for (const [i, a] of plates.entries()) for (const [j, b] of plates.entries()) {
      if (i === j) continue;
      for (let k = 0; k < 400; k++) { // points of plate a close to its edges
        const e = k % a.pts.length, p = a.pts[e], q = a.pts[(e + 1) % a.pts.length], f = ((k * 0.618) % 1), c = a.pts.reduce((s, x) => s.map((y, m) => y + x[m] / a.pts.length), [0, 0, 0]);
        const on = p.map((x, m) => x + (q[m] - x) * f), into = on.map((x, m) => x + ((c[m] - x) * ((k * 0.377) % 1)) * 0.03 + a.n[m] * t * ((k * 0.271) % 1));
        assert.ok(!(holds(a, into) && holds(b, into)), `plates ${i} and ${j}`);
      }
    }
  }

  // The halves of a cricket are laid out on the weather face and lean away on both sides of the ridge. Cut square,
  // their undersides meet when each stops t·tan(slope) short. The upstands are level with each other and do not.
  const slope = 25, th = 3;
  for (const f of good(cricket({ w: 900, roof: 30, slope, make: 'halves' }, { thickness: th, bend: { radius: 2, k: 0.4 } }))) {
    // The fold on the chimney lies along the sheet, so bends move nothing sideways.
    const seam = f.edges.find((e) => e.id.startsWith('seam')), p = edgePoints(f, seam);
    const upright = p.slice(1).map((q, i) => [p[i], q]).find(([a, b]) => Math.abs(a[0] - b[0]) < 1e-6 && Math.abs(a[1] - b[1]) > 100);
    const end = p.slice(1).map((q, i) => [p[i], q]).find(([a, b]) => Math.min(a[1], b[1]) < 1e-6);
    const [lo, hi] = end[0][1] < end[1][1] ? end : [end[1], end[0]];
    const corner = lo[0] + ((hi[0] - lo[0]) * CRICKET.wall) / (hi[1] - lo[1]);   // 150 up, where the faces meet sharp
    close(Math.abs(corner - upright[0][0]), th * Math.tan(rad(slope)), 1e-6, f.name);
    assert.equal(Math.sign(corner - upright[0][0]), f.name.startsWith('Left') ? 1 : -1, 'short of the ridge, not past it');
  }
});

test('an upstand too tall for one piece is refused by name, and fits in halves', () => {
  // On a 45° slope the corner of the upstand leans in by its own height: 300 along a 282.8 fold.
  const tall = { w: 400, slope: 45, wall: 300 };
  assert.deepEqual(errors(cricket({ ...tall, make: 'one' })).map((w) => w.field), ['cricket.wall']);
  good(cricket({ ...tall, make: 'halves' })); good(cricket({ ...tall, wall: 270, make: 'one' }));
});

test('a pipe flashing stands on the roof all round, and its hole is the bore of the cone', () => {
  for (const own of [{}, { flare: 25, roof: 40, height: 400, up: 500, down: 900, side: 500 }, { flare: 0, roof: 22 }, { roof: 0 }]) {
    const p = { ...PIPE_FLASHING, ...own }, t = 3, f = rad(p.flare), T = Math.tan(rad(p.roof)), cos = Math.cos(f), sin = Math.sin(f);
    const flats = good(flashing(own, { thickness: t }));
    const boot = named(flats, p.flare ? 'Cone' : 'Sleeve'), plate = named(flats, 'Roof plate');
    const top = runPoints(edgePoints(boot, boot.edges.find((e) => e.id === 'end2'))), cut = runPoints(edgePoints(boot, boot.edges.find((e) => e.id === 'joint1')));
    const rTop = p.d / 2 + p.gap;                       // inside edge at the top
    let place;                                          // pattern point -> [angle from the seam, slope distance down from the top]
    if (p.flare) {
      const [a, b, c] = [top[0], top[Math.floor(top.length / 2)], top.at(-1)], D = 2 * (a[0] * (b[1] - c[1]) + b[0] * (c[1] - a[1]) + c[0] * (a[1] - b[1]));
      const q = (e) => e[0] ** 2 + e[1] ** 2;
      const apex = [(q(a) * (b[1] - c[1]) + q(b) * (c[1] - a[1]) + q(c) * (a[1] - b[1])) / D, (q(a) * (c[0] - b[0]) + q(b) * (a[0] - c[0]) + q(c) * (b[0] - a[0])) / D];
      const R = Math.hypot(a[0] - apex[0], a[1] - apex[1]);
      close(R * sin, rTop + (t / 2) * cos, 1e-6, 'top radius');
      place = (e) => [Math.atan2(e[0] - apex[0], apex[1] - e[1]) / sin, Math.hypot(e[0] - apex[0], e[1] - apex[1]) - R];
    } else {
      const mid = (top[0][0] + top.at(-1)[0]) / 2, R = rTop + t / 2;
      place = (e) => [(e[0] - mid) / R, top[0][1] - e[1]];
    }
    for (const e of cut) {
      const [a, s] = place(e);                          // a = 0 is opposite the seam: uphill
      const gaps = [0, 1].map((outer) => { // both faces of the plate, from the inside edge at the top
        const r = rTop + s * sin + outer * t * cos, z = p.height - s * cos + outer * t * sin;
        return z - T * r * Math.cos(a);
      });
      close(Math.min(...gaps), 0, 0.02, `${JSON.stringify(own)} at ${a.toFixed(2)}`);
    }
    const line = plate.marks.find((m) => m.label === 'PIPE CENTRE').a[1], x0 = plate.marks.find((m) => m.label === 'UP THE ROOF').a[0];
    for (const [x, y] of runPoints([...plate.holes[0], plate.holes[0][0]])) {
      const X = x - x0, Y = (y - line) * Math.cos(rad(p.roof)), z = (y - line) * Math.sin(rad(p.roof));
      close(Math.hypot(X, Y), rTop + ((p.height - z) * sin) / cos, 0.02, 'bore');
    }
  }
  assert.equal(errors(flashing({ flare: 60, roof: 40 }))[0].field, 'pipeFlashing.flare');
  assert.equal(errors(flashing({ roof: 60, height: 90, flare: 0 }))[0].field, 'pipeFlashing.height');
  assert.equal(errors(flashing({ side: 60 }))[0].field, 'pipeFlashing.side');
});

test('blank sizes are named, and previews show all of the metal', () => {
  for (const [f, id, defaults] of [[hood, 'hood', HOOD], [plenum, 'plenum', PLENUM], [cap, 'cap', CAP], [rainwater, 'rainwater', RAINWATER], [cricket, 'cricket', CRICKET], [flashing, 'pipeFlashing', PIPE_FLASHING]]) {
    let hits = 0;
    for (const k of Object.keys(defaults).filter((x) => typeof defaults[x] === 'number')) {
      const m = f({ [k]: '' });
      if (!errors(m).length) continue;                  // not used by this setting
      hits++;
      assert.equal(errors(m)[0].field, `${id}.${k}`); assert.equal(m.dev.pieces.length, 0);
    }
    assert.ok(hits >= 3, id);
  }
  for (const { id } of SHAPE_PRESETS.filter((x) => ['hood', 'plenum', 'cap', 'rainwater', 'cricket', 'pipeFlashing', 'stack', 'ovalElbow'].includes(x.part.id))) {
    const { model } = evaluatePart({ ...presetParams(id), thickness: 0.01, bend: { radius: 0.01, k: 0.5 } });
    close(model.tris.reduce((s, t) => s + t.area, 0) / 1e6, model.metrics.areaM2, model.metrics.areaM2 * 0.01, id);
    assert.ok(model.dev.pieces.every((f) => ringArea(f.outline) > 0));
  }
});
