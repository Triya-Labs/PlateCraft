/**
 * Transition whose foot lands on a round pipe or an upright cone: any mix of
 * round and rectangular ends.
 *
 * It is an ordinary transition between the free end and an opening drawn square
 * to the centre line where that line meets the parent, with its lines run on
 * until they touch. The plate is made only of flat faces and of cones that have
 * their point at a corner, so every pattern unrolls exactly.
 *
 * @module core/shapes/landing
 */

import { unrollCone, coneOf, coneAt, TAU } from '../flat/rolled.js';
import { unrollStrip, level, hitPipe, hitCone, runTo, along } from '../flat/ruled.js';
import { holePlate } from './taps.js';
import { unfoldNet } from '../flat/net.js';
import { SIDES } from '../flat/panels.js';
import { Mesh } from '../flat/mesh.js';
import { bendOf } from '../bend.js';
import { add, sub, mul, dot, cross, norm3 } from '../vec.js';
import { readNumbers, metalChecks, failed, shapeModel, toMean, toInside, rad, err } from './common.js';

export const LANDING = {
  parent: 'pipe', main: 600, mainT: 1, d1: 1200, d2: 300, coneH: 1200, level: 600,
  top: 'round', d: 250, w: 300, h: 200, foot: 'rect', fd: 350, fw: 400, fh: 300,
  angle: 90, rise: 0, offset: 0, reach: 600, sizeRef: 'mean', make: 'one', divisions: 16,
};

/** Samples round a quarter, and along a side. */
const QUARTER = 90, SIDE = 60;
const range = (n, f) => Array.from({ length: n + 1 }, (_, i) => f(i / n));

/** The parent: where lines meet its outside face, and what is on its far side. */
function parentOf(v) {
  if (v.parent === 'cone') {
    const run = (v.d1 - v.d2) / 2, slant = Math.hypot(v.coneH, run), nr = v.coneH / slant, nz = run / slant, k = -run / v.coneH;
    // Radii are at mid-thickness; the outside face lies half a plate square to the slope.
    const r0 = v.d1 / 2 + v.mainT / 2 / nr, A = rad(v.rise);
    return {
      origin: [0, v.offset, v.level], d: [Math.cos(A), 0, Math.sin(A)], e1: [Math.sin(A), 0, -Math.cos(A)], nr, nz,
      hit: (p, g) => hitCone(p, g, r0, k),
      height: (p) => (Math.hypot(p[0], p[1]) - r0 - k * p[2]) * nr,
      on: (p) => p[2] >= 0 && p[2] <= v.coneH && p[0] > 0,
    };
  }
  const R = v.main / 2, B = rad(v.angle);
  return {
    origin: [0, v.offset, 0], d: [Math.cos(B), 0, Math.sin(B)], e1: [Math.sin(B), 0, -Math.cos(B)],
    hit: (p, g) => hitPipe(p, g, R), height: (p) => Math.hypot(p[1], p[2]) - R, on: (p) => p[2] > 0,
  };
}

export function buildLanding(params) {
  const p = params.landing || {};
  /** @type {Record<string, [string, number, number]>} */
  const rules = {
    ...(p.parent === 'cone'
      ? { d1: ['Cone bottom diameter', -0, 1e5], d2: ['Cone top diameter', -0, 1e5], coneH: ['Cone height', 0, 1e5], level: ['Height on the cone', -1e5, 1e5], rise: ['Rise from level', -75, 75] }
      : { main: ['Pipe diameter', 0, 1e5], angle: ['Angle to the pipe', 30, 150] }),
    mainT: ['Wall thickness', -0, 500],
    ...(p.top === 'rect' ? { w: ['Free end, first size', 0, 1e5], h: ['Free end, second size', 0, 1e5] } : { d: ['Free end diameter', 0, 1e5] }),
    ...(p.foot === 'rect' ? { fw: ['Foot, first size', 0, 1e5], fh: ['Foot, second size', 0, 1e5] } : { fd: ['Foot diameter', 0, 1e5] }),
    offset: ['Shift off centre', -1e5, 1e5], reach: ['Length from the centre line', 0, 1e5], divisions: ['Marking lines', 4, 96],
  };
  const { v, warnings } = readNumbers(p, 'landing', rules);
  const flat = v.top === 'rect' && v.foot === 'rect';
  warnings.push(...metalChecks(params, flat && v.make !== 'panels'));
  const stop = (text, field) => { if (text) warnings.push(err(text, field && `landing.${field}`)); return shapeModel('landing', params, { warnings }); };
  if (failed(warnings)) return stop();
  if (v.parent === 'cone' && Math.abs(v.d1 - v.d2) < 1e-6) return stop('Both cone diameters are the same. Land it on a pipe instead.', 'd2');

  const t = Number(params.thickness) || 0, own = parentOf(v), { d, e1, origin, hit } = own;
  const e2 = [0, 1, 0], back = mul(d, -1), sizeKey = v.foot === 'rect' ? 'fw' : 'fd';
  /** @param {number[]} q across, sideways, along the centre line */
  const world = (q) => { const [x, y, w] = q; return add(origin, add(add(mul(e1, x), mul(e2, y)), mul(d, w))); };
  const free = world([0, 0, v.reach]);
  const middle = own.height(free) > 0 ? hit(free, back) : null;
  if (own.height(free) <= 0) return stop('It is too short to come out of the parent. Lengthen it.', 'reach');
  if (middle === null || !own.on(along(free, back, middle))) return stop('The centre line misses the parent. Reduce the shift.', 'offset');
  const H = middle, low = v.reach - H;

  // Half sizes. A box is measured on its inside faces, a rolled plate at mid-thickness.
  const extra = (flat ? toInside(v.sizeRef, t) : toMean(v.sizeRef, t)) / 2, q0 = flat ? t / 2 : 0;
  const [a, b] = (v.top === 'rect' ? [v.w / 2, v.h / 2] : [v.d / 2, v.d / 2]).map((x) => x + extra);
  const [A, B] = (v.foot === 'rect' ? [v.fw / 2, v.fh / 2] : [v.fd / 2, v.fd / 2]).map((x) => x + extra);
  if (Math.min(a, b) <= t / 2) return stop('The plate is too thick for the free end.', v.top === 'rect' ? 'w' : 'd');
  if (Math.min(A, B) <= t / 2) return stop('The plate is too thick for the foot.', sizeKey);

  /**
   * The line through the same place on both ends, that place given on a square
   * or circle of half size 1. `slim` takes that much off all round.
   * @param {number[]} at
   */
  const line = (at, slim = [0, 0]) => {
    const [x, y] = at;
    const from = world([(a - slim[0]) * x, (b - slim[1]) * y, v.reach]), to = world([(A - slim[0]) * x, (B - slim[1]) * y, low]);
    return { from, g: norm3(sub(to, from)) };
  };
  let missed = false;
  /** Foot on a line for a wall that faces any of `normals`. */
  const land = (l, normals) => {
    const s = normals.map((n) => (n ? runTo((q) => add(l.from, mul(n, q + q0)), l.g, t, hit) : hit(l.from, l.g))).filter((x) => x !== null);
    const f = s.length === normals.length ? along(l.from, l.g, Math.min(...s)) : null;
    if (f && own.on(f)) return f;
    missed = true;
    return l.from;
  };
  // Outward normals of the flat sides, in the order front, right, back, left.
  const nx = Math.hypot(H, a - A), ny = Math.hypot(H, b - B);
  const lean = (e, s, gap, L) => add(mul(e, (s * H) / L), mul(d, -(s * s * gap) / L));
  const face = [lean(e2, -1, b - B, ny), lean(e1, 1, a - A, nx), lean(e2, 1, b - B, ny), lean(e1, -1, a - A, nx)];
  const CORNERS = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  const square = (j, f) => CORNERS[j].map((c, i) => c + (CORNERS[(j + 1) % 4][i] - c) * f);
  const round = (th) => [Math.cos(th), Math.sin(th)];
  const slim = [((t / 2) * nx) / H, ((t / 2) * ny) / H];

  const runs = [];                 // [free end point, foot point] pairs, split at the seams
  let hole, sides = null;
  const topAt = (xy) => line(xy).from;
  if (v.foot === 'rect') {
    const corner = CORNERS.map((c, j) => { const n1 = face[(j + 3) % 4], n2 = face[j]; return land(line(c), flat ? [n1, n2] : [n1, norm3(add(n1, n2)), n2]); });
    sides = CORNERS.map((_, j) => [corner[j], ...range(SIDE, (f) => f).slice(1, -1).map((f) => land(line(square(j, f)), [face[j]])), corner[(j + 1) % 4]]);
    hole = CORNERS.flatMap((_, j) => range(SIDE, (f) => square(j, f)).slice(0, -1).map((xy) => line(xy, flat ? [0, 0] : slim)));
    if (!flat) {
      const m = SIDE / 2, quad = (j) => topAt(round((j * TAU) / 4 - TAU / 4));
      const half = (from) => {
        const out = [];
        for (const [i, j] of [from, (from + 1) % 4, (from + 2) % 4].entries()) {
          sides[j].slice(i === 0 ? m : 0, i === 2 ? m + 1 : undefined).forEach((q) => out.push([quad(j), q]));
          if (i < 2) range(QUARTER, (f) => topAt(round(((j - 1 + f) * TAU) / 4))).slice(1, -1).forEach((q) => out.push([q, corner[(j + 1) % 4]]));
        }
        return out;
      };
      runs.push(half(3), half(1));
    }
  } else {
    const F0 = (th) => land(line(round(th)), [null]);
    const slope = (F, th) => sub(F(th + 1e-4), F(th - 1e-4));
    const boxed = v.top === 'rect', apex = CORNERS.map(topAt);
    // Where the flat triangle from side j of the free end touches the foot: the plate runs on smoothly from there.
    const touch = CORNERS.map((_, j) => {
      const mid = ((j - 1) * TAU) / 4, edge = norm3(sub(apex[(j + 1) % 4], apex[j]));
      if (!boxed) return mid;
      const twist = (x) => dot(cross(edge, norm3(slope(F0, mid + x))), norm3(sub(apex[j], F0(mid + x))));
      if (Math.abs(twist(0)) < 1e-9) return mid;
      const found = [];
      for (const way of [1, -1]) {
        for (let i = 0; i < 40; i++) {
          let lo = way * rad(i), hi = way * rad(i + 1);
          if (twist(lo) * twist(hi) > 0) continue;
          for (let n = 0; n < 40; n++) { const c = (lo + hi) / 2; if (twist(lo) * twist(c) <= 0) hi = c; else lo = c; }
          found.push(lo);
          break;
        }
      }
      return mid + (found.sort((x, y) => Math.abs(x) - Math.abs(y))[0] || 0);
    });
    const start = (j, turn = 0) => touch[j] + turn * TAU;
    /** Free end point that the plate at `th` runs to, `th` between two touch points. */
    const reachTo = (th) => {
      if (!boxed) return topAt(round(th));
      for (let turn = -1; turn <= 2; turn++) for (let j = 0; j < 4; j++) if (th >= start(j, turn) - 1e-12 && th <= (j < 3 ? start(j + 1, turn) : start(0, turn + 1)) + 1e-12) return apex[(j + 1) % 4];
      return apex[0];
    };
    const outward = (th) => norm3(cross(slope(F0, th), sub(reachTo(th), F0(th))));
    const foot = (th) => land(line(round(th)), t > 0 ? [outward(th)] : [null]);
    hole = range(4 * QUARTER, (f) => { const l = line(round(f * TAU)); return t > 0 ? { ...l, from: add(l.from, mul(outward(f * TAU), -t / 2)) } : l; }).slice(0, -1);
    const half = (from, turn) => {
      if (!boxed) return range(2 * QUARTER, (f) => { const th = -TAU / 2 + turn * (TAU / 2) + (f * TAU) / 2; return [topAt(round(th)), foot(th)]; });
      const out = [], at = (i) => { const j = from + i; return start(j % 4, Math.floor(j / 4)); };
      const centre = (j) => mul(add(apex[j % 4], apex[(j + 1) % 4]), 0.5);
      out.push([centre(from), foot(at(0))]);
      for (let i = 0; i < 2; i++) range(QUARTER, (f) => { const q = foot(at(i) + (at(i + 1) - at(i)) * f); out.push([apex[(from + i + 1) % 4], q]); });
      out.push([centre(from + 2), foot(at(2))]);
      return out;
    };
    runs.push(half(3, 0), half(1, 1));
  }
  const cut = hole.map(({ from, g }) => { const s = hit(from, g); if (s === null || !own.on(along(from, g, s))) { missed = true; return from; } return along(from, g, s); });
  if (missed) return stop(v.parent === 'cone' ? 'The foot runs off the cone. Move it or make it smaller.' : 'The foot runs off the side of the pipe. Make it smaller or reduce the shift.', sizeKey);

  const tops = flat ? CORNERS.map((_, j) => range(SIDE, (f) => topAt(square(j, f)))) : null;
  const pairs = flat ? sides.flatMap((s, j) => s.map((q, i) => [tops[j][i], q])) : runs.flat();
  if (pairs.some(([x]) => own.height(x) <= t / 2)) return stop('It is too short to come out of the parent. Lengthen it.', 'reach');
  if (pairs.some(([x, y]) => [0.2, 0.4, 0.6, 0.8, 0.95].some((f) => own.height(add(x, mul(sub(y, x), f))) < -1e-6))) return stop('The sides would cut through the parent before they reach the foot. Lengthen it or change the sizes.', 'reach');

  const mesh = new Mesh(), raws = [];
  if (flat) {
    const faces = SIDES.map((_, j) => ({
      pts: [tops[j][0], tops[j].at(-1), ...sides[j].slice().reverse()],
      edges: ['end2', j % 2 ? 'seam2' : 'seam1', ...Array(SIDE).fill('joint1'), j % 2 ? 'seam2' : 'seam1'],
    }));
    const groups = { one: [[0, 1, 2, 3]], halves: [[0, 1], [2, 3]], panels: [[0], [1], [2], [3]] }[v.make] || [[0], [1], [2], [3]];
    for (const g of groups) {
      const raw = unfoldNet(g.map((j, i) => ({ ...faces[j], edges: g.length > 1 ? faces[j].edges.map((e) => (!e.startsWith('seam') ? e : i ? 'seam2' : 'seam1')) : faces[j].edges, on: i ? i - 1 : undefined })), bendOf(params));
      if (raw.problem) return stop('The bends leave no flat on this side. Use a smaller bend radius or separate sides.', 'fw');
      const name = g.map((j) => SIDES[j]).join(' + ');
      raws.push({ ...raw, face: 'inside', name: g.length === 4 ? 'Full wrap' : name[0].toUpperCase() + name.slice(1) });
    }
    SIDES.forEach((_, j) => mesh.grid([sides[j], tops[j]], { seams: [0] }));
  } else {
    const list = v.make === 'halves' ? runs : [[...runs[0], ...runs[1].slice(1)]];
    const each = Math.max(1, Math.round((4 * QUARTER) / v.divisions));
    list.forEach((run, i) => {
      const strip = unrollStrip(run.map((x) => x[1]), run.map((x) => x[0]), { idA: () => 'joint1' });
      if (!strip.ok) { warnings.push(err('The sides close to a point. Lengthen it or change the sizes.', 'landing.reach')); return; }
      // Marking lines on the rolled parts: even steps along each fan.
      const marks = []; let n = 0;
      for (let j = 1; j < run.length - 1; j++) {
        const [t0, f0] = run[j - 1], [t1, f1] = run[j], turns = v.foot === 'rect' ? f0 === f1 : boxedSame(t0, t1) || v.top !== 'rect';
        if (!turns) { n = 0; continue; }
        if (++n % each === 0) marks.push({ a: strip.a[j], b: strip.b[j], kind: 'roll' });
      }
      const piece = level({ ...strip, marks }, strip.b[0], strip.b.at(-1));
      raws.push({ ...piece, name: list.length === 1 ? 'Transition' : `Half ${i + 1}` });
      mesh.grid([run.map((x) => x[1]), run.map((x) => x[0])], { seams: [0] });
    });
  }
  if (failed(warnings)) return stop();

  const lengths = pairs.map(([x, y]) => Math.hypot(...sub(x, y)));
  raws.push(parentPiece(v, own, cut, along(free, back, middle)));
  parentMesh(mesh, v, Math.max(A, a) * 2);
  return shapeModel('landing', params, {
    raws, mesh, warnings, top: [],
    data: { longest: Math.max(...lengths), shortest: Math.min(...lengths), height: H, low, foot: pairs.map((x) => x[1]), free: pairs.map((x) => x[0]), cut },
  });
}

const boxedSame = (p, q) => Math.hypot(...sub(p, q)) < 1e-9;

/** The hole at mid-thickness of the parent, straight in from its outside face. */
function parentPiece(v, own, cut, centre) {
  const T = v.mainT;
  if (v.parent !== 'cone') {
    const R = (v.main - T) / 2;
    return { ...holePlate(cut.map((p) => [p[0], R * Math.atan2(p[1], p[2]), 0]), centre[0], 0, ['TOP OF PIPE', 'CENTRE LINE']), thickness: T };
  }
  const cone = coneOf(v.d1 / 2, v.d2 / 2, v.coneH), sheet = unrollCone(cone, -Math.PI, Math.PI);
  const ring = cut.map((p) => { const r = Math.hypot(p[0], p[1]) - (T / 2) * own.nr; return [...coneAt(cone, r / cone.sin, Math.atan2(p[1], p[0]), 0), 0]; });
  return {
    ...sheet, edges: sheet.edges.map((e) => (e === 'end2' ? 'end1' : e)), holes: [ring], row: 1, name: 'Cone with hole', thickness: T,
    marks: [{ a: coneAt(cone, cone.rho1, 0, 0), b: coneAt(cone, cone.rho2, 0, 0), kind: 'centre', label: 'BRANCH SIDE' }],
  };
}

function parentMesh(mesh, v, size) {
  const ring = (f) => Array.from({ length: 72 }, (_, i) => f((TAU * i) / 72));
  if (v.parent === 'cone') {
    const at = (r, z) => ring((a) => [-r * Math.cos(a), -r * Math.sin(a), z]);
    mesh.grid([at(v.d1 / 2, 0), at(v.d2 / 2, v.coneH)], { closed: true, seams: [0] });
    return;
  }
  const R = (v.main - v.mainT) / 2, X = Math.max(size, R * 1.6) + Math.abs(Math.cos(rad(v.angle))) * v.reach * 0.5;
  mesh.grid([X, -X].map((x) => ring((a) => [x, R * Math.sin(a), R * Math.cos(a)])), { closed: true });
}
