/**
 * Branches that need a cone or land on one, a node of several pipes, and duct
 * taps for a flat wall.
 *
 * Every line of a branch is followed from its free end toward the other part
 * and cut where the first point of its wall touches, as for a pipe branch.
 *
 * @module core/shapes/taps
 */

import { unrollCylinder, unrollCone, coneOf, coneAt, girthAngles, halfTurn, TAU } from '../flat/rolled.js';
import { hitPipe, hitCone, runTo, along } from '../flat/ruled.js';
import { rectPath, arcPath } from '../flat/path.js';
import { tubeBlanks, foldedCorners } from '../flat/panels.js';
import { noRoom } from './tubes.js';
import { Mesh } from '../flat/mesh.js';
import { bendOf } from '../bend.js';
import { cross, dot } from '../vec.js';
import { readNumbers, metalChecks, failed, shapeModel, toMean, toInside, rad, err } from './common.js';

/** A plate just larger than the hole, with centre lines through (cx, cy). */
export function holePlate(hole, cx, cy, labels = ['', '']) {
  const xs = hole.flatMap((p) => [p[0]]), ys = hole.map((p) => p[1]);
  const b = [Math.min(...xs, cx), Math.max(...xs, cx), Math.min(...ys, cy), Math.max(...ys, cy)];
  const rim = 0.15 * Math.max(b[1] - b[0], b[3] - b[2]);
  const [x0, x1, y0, y1] = [b[0] - rim, b[1] + rim, b[2] - rim, b[3] + rim];
  return {
    contour: rectPath(x1 - x0, y1 - y0, x0, y0), edges: Array(4).fill('free'), holes: [hole], face: 'outside', row: 1, name: 'Hole template', template: true,
    marks: [{ a: [x0, cy], b: [x1, cy], label: labels[0], kind: 'centre' }, { a: [cx, y0], b: [cx, y1], label: labels[1], kind: 'centre' }],
  };
}

const ring = (n, f) => Array.from({ length: n }, (_, i) => f((TAU * i) / n));

/* ------------------------------------------------------ cone on a round pipe */

export const CONE_TAP = { main: 500, mainT: 1, d: 250, base: 350, sizeRef: 'od', offset: 0, reach: 400, divisions: 16 };

/** Cone standing square on a round pipe, `base` across at the top of the main. */
export function buildConeTap(params) {
  const { v, warnings } = readNumbers(params.coneTap, 'coneTap', {
    main: ['Main diameter', 0, 1e5], mainT: ['Main wall thickness', -0, 500], d: ['Branch diameter', 0, 1e5], base: ['Base diameter', 0, 1e5],
    offset: ['Shift off centre', -1e5, 1e5], reach: ['Length from the centre of the main', 0, 1e5], divisions: ['Marking lines', 4, 96],
  });
  warnings.push(...metalChecks(params));
  const stop = () => shapeModel('coneTap', params, { warnings });
  if (failed(warnings)) return stop();
  const t = Number(params.thickness) || 0, T = v.mainT, e = v.offset;
  const Rm = (v.main + toMean(v.sizeRef, T)) / 2, Ro = Rm + T / 2;
  const run = (v.base - v.d) / 2, rise = v.reach - Ro;
  if (rise <= 0) { warnings.push(err('The branch is shorter than the main is high. Lengthen it.', 'coneTap.reach')); return stop(); }
  if (Math.abs(run) < 1e-6) { warnings.push(err('Both diameters are the same. Use the pipe branch instead.', 'coneTap.base')); return stop(); }
  if (run < 0) { warnings.push(err('The base must be larger than the branch.', 'coneTap.base')); return stop(); }
  const slope = Math.hypot(run, rise), n = [rise / slope, run / slope]; // outward normal: across, up
  // The mid-thickness edge lies half a plate square to the slope from the entered one.
  const shift = toMean(v.sizeRef, t) / 2, dr = shift * n[0], zTop = v.reach + shift * n[1];
  const r2 = v.d / 2 + dr, r1 = v.base / 2 + dr;
  if (r2 * 2 <= t || Ro - T <= 0) { warnings.push(err('The plate is too thick for this diameter.', 'coneTap.d')); return stop(); }
  const cone = coneOf(r1, r2, rise);
  /** Slope length from the top end to the main, at angle a, for the wall `q` out from mid-thickness. */
  const start = (a, q) => { const r = r2 + q * n[0]; return [r * Math.cos(a), e + r * Math.sin(a), zTop + q * n[1]]; };
  const down = (a) => [(run / slope) * Math.cos(a), (run / slope) * Math.sin(a), -rise / slope];
  const hit = (p, g) => hitPipe(p, g, Ro);
  const cut = (a) => runTo((q) => start(a, q), down(a), t, hit);
  const angles = girthAngles(0, TAU, 360);
  if (angles.some(({ a }) => hit(start(a, -t / 2), down(a)) === null)) {
    warnings.push(err('The cone runs off the side of the main pipe. Reduce the base diameter or the shift.', 'coneTap.base'));
    return stop();
  }

  const u = coneSheet(cone, TAU / 2, v.divisions, (a) => cone.rho2 + cut(a), () => cone.rho2);
  const hole = angles.slice(0, -1).map(({ a }) => { const s = hit(start(a, -t / 2), down(a)), p = along(start(a, -t / 2), down(a), s); return [p[0], Rm * Math.atan2(p[1], p[2]), 0]; });
  const raws = [{ ...u, name: 'Cone' }, { ...holePlate(hole, 0, 0, ['TOP OF MAIN', 'BRANCH CENTRE']), thickness: T }];

  const mesh = new Mesh();
  const seen = ring(72, (a) => a + Math.PI);
  const foot = seen.map((a) => along(start(a, 0), down(a), cut(a))), top = seen.map((a) => start(a, 0));
  mesh.grid([foot, top], { closed: true, seams: [0], wires: [18, 36, 54] });
  const L = v.base * 1.2;
  mesh.grid([ring(72, (a) => [L, Rm * Math.sin(a), Rm * Math.cos(a)]), ring(72, (a) => [-L, Rm * Math.sin(a), Rm * Math.cos(a)])], { closed: true });
  const cuts = angles.map(({ a }) => cut(a));
  return shapeModel('coneTap', params, { raws, mesh, warnings, base: [], top, data: { cone, rays: u.rays, longest: Math.max(...cuts), shortest: Math.min(...cuts), outerRadius: cone.rho2 } });
}

/** A cone pattern with a square top arc and a cut foot, seam at angle `seam`, with ordinate rays. */
function coneSheet(cone, seam, divisions, foot, top) {
  const mid = seam + Math.PI, g = girthAngles(seam, seam + TAU, divisions);
  const at = (rho, a) => coneAt(cone, rho, a, mid);
  const contour = [...g.map((s) => [...at(foot(s.a), s.a), 0]), ...g.slice().reverse().map((s) => [...at(top(s.a), s.a), 0])];
  const edges = [...g.map((_, i) => (i < g.length - 1 ? 'joint1' : 'seam2')), ...g.map((_, i) => (i < g.length - 1 ? 'end2' : 'seam1'))];
  const marks = g.filter((s) => s.mark).map((s) => ({ a: at(top(s.a), s.a), b: at(foot(s.a), s.a) })).slice(1, -1);
  const rays = g.filter((s) => s.mark).map((s, i) => ({ n: i + 1, length: Math.abs(foot(s.a) - top(s.a)) }));
  return { contour, edges, marks, points: rays.map((q, i) => ({ label: String(q.n), p: at(foot(seam + (TAU * i) / (rays.length - 1)), seam + (TAU * i) / (rays.length - 1)) })), rays, face: 'outside' };
}

/* ------------------------------------------------------------- pipe on a cone */

export const PIPE_CONE = { d1: 1000, d2: 300, height: 900, coneT: 4, d: 200, angle: 0, level: 350, offset: 0, reach: 700, sizeRef: 'od', divisions: 16, surface: 'neutral' };

/**
 * Round pipe set on the outside of an upright cone. Its axis starts at `level`
 * above the base, `offset` to the side, and points outward along +x, `angle`
 * up from level.
 */
export function buildPipeCone(params) {
  const { v, warnings } = readNumbers(params.pipeCone, 'pipeCone', {
    d1: ['Cone bottom diameter', -0, 1e5], d2: ['Cone top diameter', -0, 1e5], height: ['Cone height', 0, 1e5], coneT: ['Cone thickness', -0, 500],
    d: ['Pipe diameter', 0, 1e5], angle: ['Pipe angle from level', -75, 75], level: ['Height of the pipe', -1e5, 1e5], offset: ['Shift off centre', -1e5, 1e5],
    reach: ['Pipe length from the cone centre', 0, 1e5], divisions: ['Marking lines', 4, 96],
  });
  warnings.push(...metalChecks(params));
  const stop = () => shapeModel('pipeCone', params, { warnings });
  if (failed(warnings)) return stop();
  if (Math.abs(v.d1 - v.d2) < 1e-6) { warnings.push(err('Both cone diameters are the same. Use the pipe branch instead.', 'pipeCone.d2')); return stop(); }
  const t = Number(params.thickness) || 0, T = v.coneT;
  const rise = v.height, run = (v.d1 - v.d2) / 2, sl = Math.hypot(rise, run), nr = rise / sl, nz = run / sl;
  // The mid-thickness cone lies half a plate square to the slope from the entered one.
  const shift = toMean(v.sizeRef, T) / 2, off = shift * nr, zs = shift * nz;
  const r1 = Math.max(0, v.d1 / 2 + off), r2 = Math.max(0, v.d2 / 2 + off);
  const cone = coneOf(r1, r2, rise);
  // Outside face of the cone as radius r0 + k·z.
  const k = (r2 - r1) / rise, r0 = r1 + (T / 2) * nr - k * (zs + (T / 2) * nz);
  const rm = (v.d + toMean(v.sizeRef, t)) / 2, A = rad(v.angle);
  if (rm * 2 <= t) { warnings.push(err('The plate is too thick for this pipe.', 'pipeCone.d')); return stop(); }
  const d = [Math.cos(A), 0, Math.sin(A)], e1 = [Math.sin(A), 0, -Math.cos(A)], back = d.map((c) => -c);
  const start = (a, q) => [0, 1, 2].map((i) => e1[i] * (rm + q) * Math.cos(a) + (i === 1 ? (rm + q) * Math.sin(a) + v.offset : 0) + (i === 2 ? v.level : 0) + d[i] * v.reach);
  const hit = (p, g) => hitCone(p, g, r0, k);
  const cut = (a) => runTo((q) => start(a, q), back, t, hit);
  const angles = girthAngles(0, TAU, 360);
  // The pipe must start outside the cone and land on the plate itself.
  const outside = (p) => Math.hypot(p[0], p[1]) > r0 + k * p[2] || r0 + k * p[2] < 0;
  if (angles.some(({ a }) => !outside(start(a, t / 2)) || !outside(start(a, -t / 2)))) { warnings.push(err('The pipe is too short to come out of the cone.', 'pipeCone.reach')); return stop(); }
  const lands = angles.map(({ a }) => { const s = hit(start(a, -t / 2), back); return s === null || s > v.reach + Math.max(v.d1, v.d2) ? null : along(start(a, -t / 2), back, s); });
  if (lands.some((p) => !p || p[2] < 0 || p[2] > rise || p[0] < 0)) { warnings.push(err('The pipe runs off the cone. Move it or make it smaller.', 'pipeCone.level')); return stop(); }
  if (angles.some(({ a }) => { const s = cut(a), p = along(start(a, 0), back, s); return p[2] < 0 || p[2] > rise; })) { warnings.push(err('The pipe wall runs over the edge of the cone.', 'pipeCone.level')); return stop(); }

  const wrap = v.surface === 'outside', rs = rm + (wrap ? t / 2 : 0);
  const pipe = unrollCylinder({ r: rs, from: 0, to: TAU, divisions: v.divisions, lo: (a) => -cut(a), hi: () => 0, edgeLo: 'joint1', edgeHi: 'end2' });
  // Hole at mid-thickness: straight in from the outside face.
  const hole = lands.slice(0, -1).map((p) => {
    const a = Math.atan2(p[1], p[0]), z = p[2] - (T / 2) * nz, r = Math.hypot(p[0], p[1]) - (T / 2) * nr;
    const rho = Math.hypot(r, r / Math.tan(cone.lean));
    return { a, z, p: [...coneAt(cone, rho, a, 0), 0] };
  });
  const sheet = unrollCone(cone, -Math.PI, Math.PI);
  const line = hole.reduce((s, h) => s + h.a, 0) / hole.length;
  const raws = [{ ...halfTurn(pipe), name: 'Pipe', template: wrap, weightFactor: rm / rs },
    { ...sheet, edges: sheet.edges.map((e) => (e === 'end2' ? 'end1' : e)), holes: [hole.map((h) => h.p)], row: 1, name: 'Cone with hole', thickness: T, marks: [{ a: coneAt(cone, cone.rho1, 0, 0), b: coneAt(cone, cone.rho2, 0, 0), kind: 'centre', label: 'PIPE SIDE' }] }];

  const mesh = new Mesh();
  const seen = ring(72, (a) => a);
  const foot = seen.map((a) => along(start(a, 0), back, cut(a))), top = seen.map((a) => start(a, 0));
  mesh.grid([foot, top], { closed: true, seams: [0], wires: [18, 36, 54] });
  mesh.grid([ring(72, (a) => [-r1 * Math.cos(a), -r1 * Math.sin(a), zs]), ring(72, (a) => [-r2 * Math.cos(a), -r2 * Math.sin(a), rise + zs])], { closed: true, seams: [0] });
  const cuts = angles.map(({ a }) => cut(a));
  return shapeModel('pipeCone', params, { raws, mesh, warnings, base: [], top, data: { cone, longest: Math.max(...cuts), shortest: Math.min(...cuts), line } });
}

/* ------------------------------------------------- several pipes at one point */

export const NODE = {
  main: 219.1, count: 2, sizeRef: 'od', surface: 'outside', divisions: 16, gap: 0,
  d1: 114.3, a1: 45, turn1: 0, l1: 600, d2: 114.3, a2: 135, turn2: 0, l2: 600, d3: 88.9, a3: 90, turn3: 90, l3: 500,
};

/**
 * Up to three branches whose axes meet at one point on the axis of a through
 * pipe. Each is cut to the main and to every branch before it in the list, in
 * the order they are welded.
 */
export function buildNode(params) {
  const count = Math.round(Number(params.node?.count) || 0);
  /** @type {Record<string, [string, number, number]>} */
  const rules = { main: ['Main diameter', 0, 1e5], count: ['Number of branches', 1, 3], divisions: ['Marking lines', 4, 96] };
  for (let i = 1; i <= Math.min(3, count); i++) {
    Object.assign(rules, { [`d${i}`]: [`Branch ${i} diameter`, 0, 1e5], [`a${i}`]: [`Branch ${i} angle`, 15, 165], [`turn${i}`]: [`Branch ${i} turn`, -360, 360], [`l${i}`]: [`Branch ${i} length`, 0, 1e5] });
  }
  const { v, warnings } = readNumbers(params.node, 'node', rules);
  warnings.push(...metalChecks(params));
  const stop = () => shapeModel('node', params, { warnings });
  if (failed(warnings)) return stop();
  const t = Number(params.thickness) || 0;
  const outer = (d) => (d + (v.sizeRef === 'id' ? 2 * t : v.sizeRef === 'mean' ? t : 0)) / 2;
  const Ro = outer(v.main);
  const pipes = [];
  for (let i = 1; i <= count; i++) {
    const b = rad(v[`a${i}`]), w = rad(v[`turn${i}`]), ro = outer(v[`d${i}`]);
    // The same frame as a pipe branch, turned about the main.
    const spin = ([x, y, z]) => [x, y * Math.cos(w) + z * Math.sin(w), z * Math.cos(w) - y * Math.sin(w)];
    const d = spin([Math.cos(b), 0, Math.sin(b)]), e1 = spin([Math.sin(b), 0, -Math.cos(b)]);
    pipes.push({ i, d, e1, e2: cross(d, e1), ro, rm: ro - t / 2, L: v[`l${i}`] });
  }
  const raws = [], cards = [];
  const mesh = new Mesh();
  for (const p of pipes) {
    if (p.rm <= t / 2) { warnings.push(err(`Branch ${p.i}: the plate is too thick for its diameter.`, `node.d${p.i}`)); continue; }
    if (p.ro > Ro + 1e-9) { warnings.push(err(`Branch ${p.i} is larger than the main pipe.`, `node.d${p.i}`)); continue; }
    const back = p.d.map((c) => -c);
    const start = (a, q) => [0, 1, 2].map((k) => p.e1[k] * (p.rm + q) * Math.cos(a) + p.e2[k] * (p.rm + q) * Math.sin(a) + p.d[k] * p.L);
    const others = pipes.filter((o) => o.i < p.i);
    const twin = others.find((o) => dot(o.d, p.d) > Math.cos(rad(10)));
    if (twin) { warnings.push(err(`Branches ${twin.i} and ${p.i} are almost in line with each other.`, `node.a${p.i}`)); continue; }
    const inside = (q) => {
      if (Math.hypot(q[1], q[2]) < Ro) return true;
      return others.some((o) => { const s = dot(q, o.d); return s > 0 && Math.hypot(...q.map((c, k) => c - o.d[k] * s)) < o.ro; });
    };
    if (Array.from({ length: 72 }, (_, j) => start((TAU * j) / 72, t / 2)).some(inside)) { warnings.push(err(`Branch ${p.i} is too short to clear the other pipes.`, `node.l${p.i}`)); continue; }
    const cut = (a) => runTo((q) => start(a, q), back, t, (s, g) => {
      const near = [hitPipe(s, g, Ro), ...others.map((o) => { const h = hitPipe(s, g, o.ro, o.d); return h !== null && dot(along(s, g, h), o.d) > 0 ? h : null; })].filter((x) => x !== null);
      return near.length ? Math.min(...near) : null;
    });
    const wrap = v.surface === 'outside', rs = wrap ? p.ro : p.rm;
    const u = unrollCylinder({ r: rs, from: Math.PI, to: Math.PI + TAU, divisions: v.divisions, lo: (a) => -cut(a), hi: () => 0, edgeLo: 'joint1', edgeHi: 'end2' });
    raws.push({ ...halfTurn(u), name: `Branch ${p.i}`, row: p.i - 1, template: wrap, weightFactor: p.rm / rs });
    const cuts = girthAngles(0, TAU, 360).map(({ a }) => cut(a));
    cards.push({ i: p.i, longest: Math.max(...cuts), shortest: Math.min(...cuts) });
    const seen = ring(72, (a) => a + Math.PI);
    mesh.grid([seen.map((a) => along(start(a, 0), back, cut(a))), seen.map((a) => start(a, 0))], { closed: true, seams: [0], wires: [18, 36, 54] });
  }
  if (failed(warnings)) return stop();
  const R = Ro - t / 2, X = Math.max(...pipes.map((p) => Math.abs(p.d[0]) * p.L * 0.8), Ro * 2);
  mesh.grid([ring(72, (a) => [X, R * Math.sin(a), R * Math.cos(a)]), ring(72, (a) => [-X, R * Math.sin(a), R * Math.cos(a)])], { closed: true });
  return shapeModel('node', params, { raws, mesh, warnings, data: { cards, pipes, Ro } });
}

/* ---------------------------------------------------------- taps for flat duct */

export const TAP = { style: 'shoe', w: 300, h: 200, d: 200, base: 300, length: 150, shoe: 100, sizeRef: 'id', split: 'halves' };

/** Take-off for the flat side of a duct: rectangular, 45° shoe, round or conical. */
export function buildTap(params) {
  const style = params.tap?.style, round = style === 'round' || style === 'cone';
  const { v, warnings } = readNumbers(params.tap, 'tap', {
    ...(round ? { d: ['Branch diameter', 0, 1e5] } : { w: ['Width along the duct', 0, 1e5], h: ['Depth', 0, 1e5] }),
    ...(style === 'cone' ? { base: ['Base diameter', 0, 1e5] } : {}), ...(style === 'shoe' ? { shoe: ['Shoe length', 0, 1e5] } : {}),
    length: [style === 'shoe' ? 'Collar length' : 'Length', style === 'shoe' ? -0 : 0, 1e5],
  });
  warnings.push(...metalChecks(params, !round));
  const stop = () => shapeModel('tap', params, { warnings });
  if (failed(warnings)) return stop();
  const t = Number(params.thickness) || 0;
  const mesh = new Mesh();
  const holeOf = (path, x = 0) => ({ ...holePlate(path, x, 0, ['DUCT CENTRE LINE', 'BRANCH CENTRE']) });
  if (round) {
    const r = (v.d + toMean(v.sizeRef, t)) / 2;
    let raw, base, rb = r;
    if (r * 2 <= t) { warnings.push(err('The plate is too thick for this diameter.', 'tap.d')); return stop(); }
    if (style === 'cone') {
      if (v.base <= v.d) { warnings.push(err('The base must be larger than the branch.', 'tap.base')); return stop(); }
      const cos = v.length / Math.hypot(v.length, (v.base - v.d) / 2), dr = (toMean(v.sizeRef, t) / 2) * cos;
      const cone = coneOf(v.base / 2 + dr, v.d / 2 + dr, v.length);
      rb = cone.r1;
      raw = { ...unrollCone(cone, 0, TAU), name: 'Conical tap' };
      base = [rb, v.d / 2 + dr];
    } else {
      raw = { ...unrollCylinder({ r, lo: () => 0, hi: () => v.length, edgeLo: 'end1', edgeHi: 'end2' }), ordinates: [], name: 'Round tap' };
      base = [r, r];
    }
    const at = (q, z) => ring(72, (a) => [q * Math.cos(a), q * Math.sin(a), z]);
    mesh.grid([at(base[0], 0), at(base[1], v.length)], { closed: true, seams: [0], wires: [18, 36, 54] });
    const bore = rb - t / 2;
    return shapeModel('tap', params, { raws: [raw, holeOf(arcPath([0, 0], bore, 0, TAU).slice(0, -1))], mesh, warnings, base: at(base[0], 0), top: at(base[1], v.length), data: { area: Math.PI * (v.d / 2) ** 2 } });
  }
  const s = toInside(v.sizeRef, t), w = v.w + s, h = v.h + s, x = style === 'shoe' ? v.shoe : 0;
  if (!(w > 0 && h > 0)) { warnings.push(err('The plate is too thick for this opening.', 'tap.w')); return stop(); }
  // The shoe widens the side that faces the air by its own height, which is 45°.
  const box = (x0, z) => [[x0, -h / 2, z], [w / 2, -h / 2, z], [w / 2, h / 2, z], [x0, h / 2, z]];
  const rings = [box(-w / 2 - x, 0)];
  if (x) rings.push(box(-w / 2, x));
  if (v.length > 0) rings.push(box(-w / 2, x + v.length));
  const steps = rings.length - 1;
  mesh.tube(rings, foldedCorners(v.split, steps));
  const flap = bendOf(params);
  const blocked = noRoom(rings, v.split, flap);
  if (blocked) { warnings.push(err(`There is not enough flat left beside the bend on the ${blocked}. Use a smaller bend radius or longer sides.`, 'bend.radius')); return stop(); }
  const raws = [...tubeBlanks(rings, v.split, flap), holeOf(rectPath(w + x, h, -w / 2 - x, -h / 2))];
  return shapeModel('tap', params, { raws, mesh, warnings, base: rings[0], top: rings.at(-1), data: { area: w * h, steps } });
}
