/**
 * Independent checks for a transition that lands on a pipe or cone. The finished
 * shape is worked out here by bisection from the sizes alone, and the flat
 * pattern has to agree with it in length and distance.
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import { buildLanding, LANDING } from '../src/core/shapes/landing.js';
import { edgePoints, runPoints } from '../src/core/flat.js';

const rad = (d) => (d * Math.PI) / 180;
const close = (a, b, tol, msg = '') => assert.ok(Math.abs(a - b) <= tol, `${msg} expected ${b}, got ${a} (tol ${tol})`);
const land = (own = {}, metal = {}) => buildLanding({ thickness: 0, density: 7850, bend: { radius: 0, k: 0.44 }, ...metal, landing: { ...LANDING, ...own } });
const errors = (m) => m.warnings.filter((w) => w.level === 'error');
const good = (m) => { assert.deepEqual(errors(m), []); assert.ok(m.dev.ok); return m.dev.pieces; };
const sub = (a, b) => a.map((x, i) => x - b[i]), dot = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0), dist = (a, b) => Math.hypot(...sub(a, b));
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => a.map((x) => x / Math.hypot(...a));

/** The shape from its sizes: how far a point is above the parent, and points on the frame of the branch. */
function own(c) {
  const cone = c.parent === 'cone', A = rad(cone ? c.rise : c.angle), z0 = cone ? c.level : 0;
  const at = (x, y, w) => [x * Math.sin(A) + w * Math.cos(A), y + c.offset, z0 - x * Math.cos(A) + w * Math.sin(A)];
  const tilt = Math.atan2((c.d1 - c.d2) / 2, c.coneH);
  const above = cone
    ? (p) => (Math.hypot(p[0], p[1]) - (c.d1 / 2 - p[2] * Math.tan(tilt))) * Math.cos(tilt) - c.mainT / 2
    : (p) => Math.hypot(p[1], p[2]) - c.main / 2;
  /** First place a line from p through q meets the parent, by stepping and halving. */
  const meet = (p, q) => {
    const g = unit(sub(q, p)), on = (s) => p.map((x, i) => x + g[i] * s);
    let lo = 0;
    while (above(on(lo + 1)) > 0) { lo += 1; assert.ok(lo < 1e4); }
    let hi = lo + 1;
    for (let i = 0; i < 60; i++) { const m = (lo + hi) / 2; if (above(on(m)) > 0) lo = m; else hi = m; }
    return on(lo);
  };
  const low = c.reach - dist(at(0, 0, c.reach), meet(at(0, 0, c.reach), at(0, 0, 0)));
  const [a, b] = c.top === 'rect' ? [c.w / 2, c.h / 2] : [c.d / 2, c.d / 2], [X, Y] = c.foot === 'rect' ? [c.fw / 2, c.fh / 2] : [c.fd / 2, c.fd / 2];
  const line = (x, y) => meet(at(a * x, b * y, c.reach), at(X * x, Y * y, low));
  return { at, above, low, line, a, b, X, Y };
}
const lengths = (pts) => pts.reduce((s, p, i) => (i ? [...s, s[i - 1] + dist(p, pts[i - 1])] : [0]), []);
const walk = (pts, n, len = lengths(pts)) => n.map((s) => { let i = 1; while (i < pts.length - 1 && len[i] < s) i++; const f = (s - len[i - 1]) / (len[i] - len[i - 1]); return pts[i].map((x, k) => pts[i - 1][k] + (x - pts[i - 1][k]) * f); });
const run = (flat, id) => runPoints(edgePoints(flat, flat.edges.find((e) => e.id === id)));
const samples = (n, f) => Array.from({ length: n + 1 }, (_, i) => f(i / n));

const PLACES = [{}, { offset: 70 }, { angle: 65, reach: 800 }, { angle: 115, reach: 900, offset: -50 }, { parent: 'cone', reach: 900 }, { parent: 'cone', rise: 35, reach: 1000, level: 400, offset: 60 }];

test('rectangular to round: every corner cone keeps its true distances', () => {
  for (const place of PLACES) {
    const c = { ...LANDING, top: 'rect', foot: 'round', fd: 290, ...place }, me = own(c);
    const [flat] = good(land(c));
    const foot = samples(2880, (f) => { const th = -Math.PI + f * 2 * Math.PI; return me.line(Math.cos(th), Math.sin(th)); });
    let cut = run(flat, 'joint1'), top = run(flat, 'end2');
    if (cut[0][0] > cut.at(-1)[0]) cut = cut.slice().reverse();
    if (top[0][0] > top.at(-1)[0]) top = top.slice().reverse();
    const total = lengths(foot).at(-1), flatLen = lengths(cut);
    close(flatLen.at(-1), total, total * 1e-3, 'length of the foot');
    close(lengths(top).at(-1), 2 * (c.w + c.h), 1e-6, 'girth of the free end');
    // From the seam in the middle of the left side: corners of the free end in the pattern and in space.
    const g = lengths(top), near = (s) => top[g.findIndex((x) => Math.abs(x - s) < 1e-6)];
    const flatAt = [c.h / 2, c.h / 2 + c.w, c.h * 1.5 + c.w, c.h * 1.5 + 2 * c.w].map(near);
    const space = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => me.at(me.a * x, me.b * y, c.reach));
    const pick = samples(200, (f) => f), F2 = walk(cut, pick.map((f) => f * flatLen.at(-1))), F3 = walk(foot, pick.map((f) => f * total));
    let seen = 0;
    F2.forEach((q, i) => {
      // Straight lines on the sheet reach the foot from the nearest corner cone only, so one corner must match.
      const gaps = flatAt.map((p, k) => Math.abs(dist(p, q) - dist(space[k], F3[i])));
      close(Math.min(...gaps), 0, 0.25, `${JSON.stringify(place)} ${i}`);
      gaps.forEach((x, k) => { if (Math.abs(i / 200 - (k + 0.5) / 4) < 0.06) { close(x, 0, 0.25, `${JSON.stringify(place)} corner ${k} at ${i}`); seen++; } });
    });
    assert.ok(seen >= 80);
  }
});

test('round to rectangular: flat sides, true corners, and cones to the round end', () => {
  for (const place of PLACES) {
    const c = { ...LANDING, top: 'round', foot: 'rect', ...place }, me = own(c);
    const [flat] = good(land(c));
    // Corners of the foot are where neighbouring sides cross; sides are walked in between.
    const C = [[-1, -1], [1, -1], [1, 1], [-1, 1]], side = (j, f) => { const p = C[j], q = C[(j + 1) % 4]; return me.line(p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f); };
    const foot = [...samples(400, (f) => side(3, 0.5 + f / 2)), ...[0, 1, 2].flatMap((j) => samples(800, (f) => side(j, f)).slice(1)), ...samples(400, (f) => side(3, f / 2)).slice(1)];
    let cut = run(flat, 'joint1'), top = run(flat, 'end2');
    if (cut[0][0] > cut.at(-1)[0]) cut = cut.slice().reverse();
    if (top[0][0] > top.at(-1)[0]) top = top.slice().reverse();
    const L3 = lengths(foot), L2 = lengths(cut);
    close(L2.at(-1), L3.at(-1), 0.1, 'length of the foot');
    close(lengths(top).at(-1), Math.PI * c.d, 0.05, 'girth');
    const marks = [400, 1200, 2000, 2800].map((i) => L3[i]);
    const knee = walk(cut, marks.map((s) => (s * L2.at(-1)) / L3.at(-1))), g = lengths(top).at(-1);
    knee.forEach((q, k) => {
      for (const f of [0.02, 0.3, 0.5, 0.8, 0.98]) {
        const th = -Math.PI + ((k + f) * Math.PI) / 2, [p] = walk(top, [((k + f) / 4) * g]);
        close(dist(p, q), dist(me.at(me.a * Math.cos(th), me.a * Math.sin(th), c.reach), foot[[400, 1200, 2000, 2800][k]]), 0.1, `${JSON.stringify(place)} corner ${k}`);
      }
    });
    // Each side is a flat triangle, so its middle keeps its distance to the quarter point.
    [0, 1, 2].forEach((j) => {
      const [p] = walk(top, [((j + 1) / 4) * g]), [q] = walk(cut, [((L3[800 + j * 800] || 0) * L2.at(-1)) / L3.at(-1)]), th = -Math.PI / 2 + (j * Math.PI) / 2;
      close(dist(p, q), dist(me.at(me.a * Math.cos(th), me.a * Math.sin(th), c.reach), foot[800 + j * 800]), 0.1, `side ${j}`);
    });
  }
});

test('chute with parallel sides on a pipe: worked by hand', () => {
  const c = { top: 'rect', foot: 'rect', w: 300, h: 200, fw: 300, fh: 200, main: 500, reach: 600, make: 'panels', sizeRef: 'id' };
  const flats = good(land(c)), corner = 600 - Math.sqrt(250 ** 2 - 100 ** 2);
  const front = flats.find((f) => f.name.startsWith('Front')), end = flats.find((f) => f.name.startsWith('Right'));
  close(front.bounds.w, 300, 1e-6); close(front.bounds.h, corner, 1e-6);
  assert.equal(front.qty, 2);
  // The ends are 200 wide under an arc of radius 250.
  const under = 100 * Math.sqrt(250 ** 2 - 100 ** 2) + 250 ** 2 * Math.asin(0.4);
  close(end.area, 200 * 600 - under, 1);
  close(front.area, 300 * corner, 1e-3);
  // Folded in one piece, with square bends.
  const t = 2, r = 3, k = 0.4, gain = (Math.PI / 2) * (r + k * t) - 2 * r;
  const [wrap] = good(land({ ...c, make: 'one' }, { thickness: t, bend: { radius: r, k } }));
  close(wrap.bounds.w, 1000 + 3 * gain, 1e-6); assert.equal(wrap.folds.length, 3);
  wrap.folds.forEach((f) => { close(f.angle, 90, 1e-9); assert.equal(f.dir, 'up'); });
  // Thick plate: the pipe is higher nearer its top, so the inside face touches first.
  close(wrap.bounds.h, corner, 1e-6);
  // Splits hold the same metal.
  const area = (make) => good(land({ ...c, make, fw: 380, angle: 70 })).filter((f) => !f.template).reduce((s, f) => s + f.area * f.qty, 0);
  close(area('one'), area('panels'), 1e-3); close(area('halves'), area('panels'), 1e-3);
});

test('thick plate just touches the parent, never cuts into it, and bends smoothly', () => {
  for (const place of PLACES) {
    for (const ends of [{ top: 'rect', foot: 'round' }, { top: 'round', foot: 'round' }, { top: 'round', foot: 'rect' }]) {
      const c = { ...LANDING, fd: 290, ...ends, ...place }, t = 5, m = land(c, { thickness: t }), me = own(c);
      good(m);
      const { foot, free } = m.data, msg = JSON.stringify({ ...place, ...ends });
      let worst = 0, last = null, sharp = 0;
      for (let i = 1; i < foot.length; i++) {
        const moved = dist(foot[i], foot[i - 1]) > 1e-3, edge = moved ? sub(foot[i], foot[i - 1]) : sub(free[i], free[i - 1]);
        if (Math.hypot(...edge) < 1e-3) continue;
        const n = unit(cross(edge, sub(free[i], foot[i])));
        if (last) sharp = Math.max(sharp, Math.acos(Math.min(1, dot(n, last))));
        last = n;
        if (!moved || (ends.foot === 'rect' && (dist(foot[i], foot[i + 1] || foot[i]) < 1e-3 || dist(foot[i - 1], foot[i - 2] || foot[i - 1]) < 1e-3))) continue;
        const gap = Math.min(...samples(40, (f) => me.above(foot[i].map((x, k) => x + n[k] * t * (f - 0.5)))));
        worst = Math.max(worst, Math.abs(gap));
      }
      assert.ok(worst < 0.08, `${msg} gap ${worst}`);
      assert.ok(sharp < rad(6), `${msg} crease of ${(sharp * 180) / Math.PI}°`);
    }
  }
});

test('the hole is the bore of the foot', () => {
  const c = { ...LANDING, top: 'round', foot: 'rect', angle: 70, reach: 800, mainT: 8, offset: 30 }, t = 6;
  const flats = good(land(c, { thickness: t })), me = own(c), hole = flats.find((f) => f.template).holes[0];
  const cx = me.low * Math.cos(rad(c.angle)), R = c.main / 2;
  const ring = hole.map(([x, y]) => [x, y]), g = flats.find((f) => f.template).marks;
  // Read places from the centre lines drawn on the template.
  const X = g.find((k) => k.label === 'CENTRE LINE').a[0], Y = g.find((k) => k.label === 'TOP OF PIPE').a[1];
  const H = c.reach - me.low, near = [];
  for (const [x, y] of ring) {
    const a = (y - Y) / (R - c.mainT / 2), p = [x - X + cx, R * Math.sin(a), R * Math.cos(a)], B = rad(c.angle);
    const w = p[0] * Math.cos(B) + p[2] * Math.sin(B), u = p[0] * Math.sin(B) - p[2] * Math.cos(B), s = p[1] - c.offset, f = (w - me.low) / H;
    // Distance inside the mid-thickness side planes.
    const inX = (me.X + (me.a - me.X) * f - Math.abs(u)) * Math.cos(Math.atan((me.a - me.X) / H)), inY = (me.Y + (me.b - me.Y) * f - Math.abs(s)) * Math.cos(Math.atan((me.b - me.Y) / H));
    near.push(Math.min(inX, inY));
  }
  near.forEach((x) => close(x, t / 2, 0.01, 'bore'));
});

test('the hole for a round foot is its bore, on a cone and on a pipe', () => {
  for (const place of PLACES) {
    const c = { ...LANDING, top: 'round', foot: 'round', fd: 290, mainT: 6, ...place }, t = 6, me = own(c), cone = c.parent === 'cone';
    const flats = good(land(c, { thickness: t })), sheet = flats.find((f) => f.holes.length), B = rad(cone ? c.rise : c.angle), H = c.reach - me.low;
    const tilt = Math.atan2((c.d1 - c.d2) / 2, c.coneH), slope = Math.atan((me.a - me.X) / H);
    // Point of the sheet back on the parent, out to its outside face.
    let back;
    if (cone) { // the centre line of the sheet runs down from the apex
      const line = sheet.marks.find((k) => k.label === 'BRANCH SIDE'), far = c.d1 / 2 / Math.sin(tilt), L = Math.hypot(line.b[0] - line.a[0], line.b[1] - line.a[1]);
      const u = [(line.b[0] - line.a[0]) / L, (line.b[1] - line.a[1]) / L], tip = [line.a[0] + u[0] * far, line.a[1] + u[1] * far];
      back = ([x, y]) => {
        const e = [x - tip[0], y - tip[1]], rho = Math.hypot(...e), turn = Math.atan2(-(e[0] * u[1] - e[1] * u[0]), -(e[0] * u[0] + e[1] * u[1])) / Math.sin(tilt);
        const r = rho * Math.sin(tilt) + (c.mainT / 2) * Math.cos(tilt), z = (far - rho) * Math.cos(tilt) + (c.mainT / 2) * Math.sin(tilt);
        return [[1, -1].map((s) => [r * Math.cos(turn), s * r * Math.sin(turn), z])];
      };
    } else {
      const X = sheet.marks.find((k) => k.label === 'CENTRE LINE').a[0], Y = sheet.marks.find((k) => k.label === 'TOP OF PIPE').a[1], R = c.main / 2;
      back = ([x, y]) => { const a = (y - Y) / (R - c.mainT / 2); return [[[x - X + me.low * Math.cos(B), R * Math.sin(a), R * Math.cos(a)]]]; };
    }
    const off = (p) => {
      const z = p[2] - (cone ? c.level : 0), w = p[0] * Math.cos(B) + z * Math.sin(B), u = p[0] * Math.sin(B) - z * Math.cos(B), s = p[1] - c.offset;
      return (me.X + ((me.a - me.X) * (w - me.low)) / H - Math.hypot(u, s)) * Math.cos(slope);
    };
    // Whichever way round the sheet reads, all points must agree on one of them.
    const hands = sheet.holes[0].map((q) => back(q)[0].map(off));
    const worst = hands[0].map((_, k) => Math.max(...hands.map((h) => Math.abs(h[k] - t / 2))));
    assert.ok(Math.min(...worst) < 0.02, `${JSON.stringify(place)} ${worst}`);
  }
});

test('impossible sizes are refused at the right field', () => {
  const field = (o, metal) => errors(land(o, metal))[0]?.field;
  assert.equal(field({ reach: 200 }), 'landing.reach');
  assert.equal(field({ offset: 400 }), 'landing.offset');
  assert.equal(field({ fh: 700 }), 'landing.fw');
  assert.equal(field({ fd: 640, foot: 'round' }), 'landing.fd');
  assert.equal(field({ parent: 'cone', level: 1190 }), 'landing.fw');
  assert.equal(field({ parent: 'cone', d2: 1200 }), 'landing.d2');
  assert.equal(field({ d: '' }), 'landing.d'); assert.equal(field({ top: 'rect', h: '' }), 'landing.h');
  assert.equal(field({ parent: 'cone', coneH: '' }), 'landing.coneH');
  assert.equal(field({ d: 4 }, { thickness: 5 }), 'landing.d');
});
