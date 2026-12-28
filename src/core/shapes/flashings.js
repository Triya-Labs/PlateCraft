/**
 * Roof work: the cricket behind a chimney and the flashing round a pipe.
 *
 * Axes: x along the eaves, y level and pointing up the slope, z up. Both parts are
 * drawn with the weather face up.
 *
 * @module core/shapes/flashings
 */

import { unfoldNet, showFace } from '../flat/net.js';
import { rectPath } from '../flat/path.js';
import { coneAt, coneOf, girthAngles, TAU } from '../flat/rolled.js';
import { Mesh } from '../flat/mesh.js';
import { bendOf } from '../bend.js';
import { polylineSelfIntersects } from '../develop.js';
import { readNumbers, metalChecks, failed, shapeModel, rad, err, warn, info } from './common.js';

/* ------------------------------------------------------------------ cricket */

export const CRICKET = { w: 900, roof: 30, slope: 20, wall: 150, flange: 200, make: 'one' };

/** Distance from a point to the straight edge a–b. */
function toEdge(p, a, b) {
  const d = [b[0] - a[0], b[1] - a[1]], L2 = d[0] ** 2 + d[1] ** 2;
  const s = L2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * d[0] + (p[1] - a[1]) * d[1]) / L2)) : 0;
  return Math.hypot(p[0] - a[0] - d[0] * s, p[1] - a[1] - d[1] * s);
}

/**
 * Cricket (saddle): two slopes that shed water round a chimney. The ridge is
 * level and runs from the chimney back until it meets the roof.
 */
export function buildCricket(params) {
  const { v, warnings } = readNumbers(params.cricket, 'cricket', {
    w: ['Chimney width', 0, 1e5], roof: ['Roof pitch', 1, 80], slope: ['Cricket slope', 1, 80], wall: ['Upstand on the chimney', 0, 1e4], flange: ['Flange on the roof', 0, 1e4],
  });
  warnings.push(...metalChecks(params, true));
  const stop = () => shapeModel('cricket', params, { warnings });
  if (failed(warnings)) return stop();

  const half = v.w / 2, th = rad(v.roof), ph = rad(v.slope), rise = half * Math.tan(ph), run = rise / Math.tan(th);
  const one = v.make === 'one', bend = bendOf(params);
  /**
   * Faces of one side; `s` is −1 for the left and 1 for the right. In one piece, the upstand and the
   * flange stop `short` and `clear` of the ridge along their folds, because three bends run together there.
   */
  const sideFaces = (s, ridge, short = 0, clear = 0) => {
    const A = [s * half, 0, 0], B = [0, 0, rise], C = [0, run, rise];
    const up = v.wall / Math.cos(ph);
    // In the plane of the roof: x, and the distance up the slope.
    const on = (x, y) => [x, y * Math.cos(th), y * Math.sin(th)], Lr = run / Math.cos(th), D = Math.hypot(half, Lr);
    const n = [(s * Lr) / D, half / D], d = [(-s * half) / D, Lr / D], a = [s * half + n[0] * v.flange, n[1] * v.flange];
    const foot = on(a[0] - (d[0] * a[1]) / d[1], 0);        // carried down to the line of the chimney
    const headAt = one ? [n[0] * v.flange - d[0] * clear, Lr + n[1] * v.flange - d[1] * clear] : [0, a[1] - (d[1] * a[0]) / d[0]];
    const head = on(...headAt);
    // A one-piece cricket opens at the ridge, so its upstands stop square to their folds there.
    const wallEnd = one ? [s * (v.wall * Math.sin(ph) + short * Math.cos(ph)), 0, rise + v.wall * Math.cos(ph) - short * Math.sin(ph)] : [0, 0, rise + up];
    const Aup = [A[0], 0, up], w = 'free';
    // Two halves are cut square and touch along the underside of the ridge, so the weather faces stop short of it.
    const stop = one ? 0 : bend.t * Math.tan(ph);
    const faces = s < 0
      ? [{ pts: [A, B, C], edges: ['fold', ridge, 'fold'], stop: { 1: stop } }, { pts: [B, A, Aup, wallEnd], edges: ['fold', w, w, one ? w : ridge], on: 0, relief: { 0: short } }, { pts: [A, C, head, foot], edges: ['fold', one ? w : ridge, w, w], on: 0, relief: { 1: clear } }]
      : [{ pts: [B, A, C], edges: ['fold', 'fold', ridge], stop: { 2: stop } }, { pts: [A, B, wallEnd, Aup], edges: ['fold', one ? w : ridge, w, w], on: 0, relief: { 1: short } }, { pts: [C, A, foot, head], edges: ['fold', w, w, one ? w : ridge], on: 0, relief: { 0: clear } }];
    return faces.map((f, i) => ({ ...f, side: ['slope', 'upstand', 'roof flange'][i] }));
  };
  const groupsFor = (short, clear) => {
    const left = sideFaces(-1, one ? 'fold' : 'seam1', short, clear), right = sideFaces(1, one ? 'fold' : 'seam2', short, clear);
    return one
      ? [{ name: 'Cricket', faces: [...left, { ...right[0], on: 0 }, { ...right[1], on: 3 }, { ...right[2], on: 3 }] }]
      : [{ name: 'Left half', faces: left }, { name: 'Right half', faces: right }];
  };
  const develop = (groups) => groups.map((g) => ({ ...unfoldNet(g.faces, bend), name: g.name, face: 'outside', edgeNames: { seam1: 'Ridge seam', seam2: 'Ridge seam' } }));
  // The smallest cut-back at each end of the ridge that keeps the metal apart, in steps of the bend size.
  const step = Math.max(1, bend.t, (bend.r + bend.t) / 4), most = Math.min(half / Math.cos(ph), Math.hypot(half, run / Math.cos(th))) / 3;
  let groups = groupsFor(one ? step : 0, one ? step : 0), raws = develop(groups);
  /** Metal crossing itself, or a slit beside the ridge too narrow for a cutter. */
  const clash = (list) => list.some(({ problem, contour: c }) => !problem && (
    polylineSelfIntersects([...c, c[0]].map((p) => p.slice(0, 2)))
    || c.some((p, a) => c.some((q, b) => ![0, 1, 2, c.length - 1, c.length - 2, c.length - 3].includes((b - a + c.length) % c.length) && toEdge(p, q, c[(b + 1) % c.length]) < Math.max(1, bend.t)))));
  for (let n = 2; one && clash(raws) && n * step < most; n++) { groups = groupsFor(n * step, n * step); raws = develop(groups); }
  // Upright at the chimney corner and square at the ridge, the ends of a tall upstand run into each other.
  if (one && clash(raws)) {
    warnings.push(err('The upstand is too tall to make this cricket in one piece. Make it in two halves or lower the upstand.', 'cricket.wall'));
    return stop();
  }
  if (raws.some((q) => q.problem)) { warnings.push(err('There is not enough flat left beside the bends. Use a smaller bend radius.', 'bend.radius')); raws = []; }
  const mesh = new Mesh();
  for (const g of groups) g.faces.forEach((f) => showFace(mesh, f, true));
  if (v.slope < 10) warnings.push(warn('The cricket is very flat, so water may stand on it.', 'cricket.slope'));
  if (one) warnings.push(info('In one piece, the upstand and the roof flange open into a gap at each end of the ridge. Cover both with a soldered or sealed patch, or make it in two halves.'));
  return shapeModel('cricket', params, {
    raws, mesh, warnings, base: [], top: [],
    data: { rise, run, valley: Math.hypot(half, run / Math.cos(th)), valleySlope: Math.atan2(rise, Math.hypot(half, run)) },
  });
}

/* ------------------------------------------------------------ pipe flashing */

export const PIPE_FLASHING = { d: 114.3, gap: 3, roof: 30, height: 200, flare: 10, up: 300, down: 250, side: 200, divisions: 16 };

/**
 * Upright cone or sleeve round a pipe, standing on a flat plate laid on a
 * pitched roof. The height is from the plate to the top, on the pipe's centre line.
 */
export function buildPipeFlashing(params) {
  const { v, warnings } = readNumbers(params.pipeFlashing, 'pipeFlashing', {
    d: ['Pipe diameter', 0, 1e5], gap: ['Clearance round the pipe', -0, 1e3], roof: ['Roof pitch', -0, 75], height: ['Height', 0, 1e5], flare: ['Slope of the cone', -0, 60],
    up: ['Plate above the pipe', 0, 1e5], down: ['Plate below the pipe', 0, 1e5], side: ['Plate to each side', 0, 1e5], divisions: ['Marking lines', 4, 96],
  });
  warnings.push(...metalChecks(params));
  const stop = () => shapeModel('pipeFlashing', params, { warnings });
  if (failed(warnings)) return stop();

  const t = Number(params.thickness) || 0, T = Math.tan(rad(v.roof)), f = rad(v.flare), sin = Math.sin(f), cos = Math.cos(f);
  if (T * Math.tan(f) >= 0.98) { warnings.push(err('The cone slopes as much as the roof allows. Use a steeper cone.', 'pipeFlashing.flare')); return stop(); }
  // The pipe clears the inner edge at the top; mid-thickness is half a sheet out from it.
  const r0 = v.d / 2 + v.gap + (t / 2) * cos, z0 = v.height + (t / 2) * sin;
  /** Slope length from the top to the plate, at depth q out from mid-thickness. */
  const reach = (a, q) => (z0 + q * sin - T * Math.cos(a) * (r0 + q * cos)) / (cos + T * Math.cos(a) * sin);
  const cut = (a) => Math.min(reach(a, t / 2), reach(a, -t / 2));   // cut square, so the first face to touch decides
  const shortest = cut(0), longest = cut(Math.PI);
  if (shortest <= 0) { warnings.push(err(`The roof is steep, so the cone must be more than ${(T * (r0 + t)).toFixed(0)} mm high to clear it on the upper side.`, 'pipeFlashing.height')); return stop(); }
  const seam = Math.PI, angles = girthAngles(seam, seam + TAU, v.divisions), last = angles.length - 1;
  const edges = [...angles.map((_, i) => (i < last ? 'joint1' : 'seam2')), ...angles.map((_, i) => (i < last ? 'end2' : 'seam1'))];
  /** @type {Record<string, any>} */
  const boot = { edges, face: 'outside', name: v.flare ? 'Cone' : 'Sleeve', edgeNames: { joint1: 'Joint to the roof plate', end2: 'Top edge' } };
  if (v.flare > 1e-6) {
    // A cone with its apex above; distances run from the apex.
    const rho = r0 / sin, big = coneOf(r0 + longest * sin, r0, longest * cos);
    const at = (a, s) => [...coneAt(big, rho + s, a, seam + Math.PI), 0];
    boot.contour = [...angles.map((g) => at(g.a, cut(g.a))), ...angles.slice().reverse().map((g) => at(g.a, 0))];
    boot.marks = angles.filter((g) => g.mark).map((g) => ({ a: at(g.a, cut(g.a)).slice(0, 2), b: at(g.a, 0).slice(0, 2), kind: 'layout' })).slice(1, -1);
  } else {
    boot.contour = [...angles.map((g) => [r0 * (g.a - seam), longest - cut(g.a), 0]), ...angles.slice().reverse().map((g) => [r0 * (g.a - seam), longest, 0])];
    boot.ordinates = angles.filter((g) => g.mark).map((g, i) => ({ n: i + 1, x: r0 * (g.a - seam), lo: longest - cut(g.a), hi: longest }));
  }

  // The plate, seen square to the roof: x along the eaves, y up the slope.
  const hole = Array.from({ length: 360 }, (_, i) => {
    const a = (TAU * i) / 360, s = reach(a, -t / 2), r = r0 + s * sin - (t / 2) * cos;
    // Angles run from the uphill side round to the left as seen from above.
    return [-r * Math.sin(a), (r * Math.cos(a)) / Math.cos(rad(v.roof)), 0];
  });
  const ys = hole.map((q) => q[1]), box = { up: Math.max(...ys), down: -Math.min(...ys), side: Math.max(...hole.map((q) => q[0])) };
  for (const k of ['up', 'down', 'side']) {
    if (v[k] <= box[k]) warnings.push(err(`The plate must reach more than ${box[k].toFixed(0)} mm from the centre of the pipe here, to clear the hole.`, `pipeFlashing.${k}`));
  }
  if (failed(warnings)) return stop();
  const plate = {
    contour: rectPath(2 * v.side, v.up + v.down, -v.side, -v.down), edges: ['free', 'free', 'free', 'free'], holes: [hole], face: 'outside', name: 'Roof plate', row: 1,
    marks: [{ a: [-v.side, 0], b: [v.side, 0], label: 'PIPE CENTRE', kind: 'centre' }, { a: [0, -v.down], b: [0, v.up], label: 'UP THE ROOF', kind: 'centre' }],
  };

  const N = 72, mesh = new Mesh(), th = rad(v.roof);
  // Seen from above, uphill is +y and the angle runs anticlockwise from it.
  const on = (a, s) => { const r = r0 + s * sin; return [-r * Math.sin(a), r * Math.cos(a), z0 - s * cos]; };
  const ring = (g) => Array.from({ length: N }, (_, i) => { const a = seam + (TAU * i) / N; return on(a, g(a)); });
  const top = ring(() => 0);
  mesh.grid([ring(cut), top], { closed: true, seams: [0] });
  const roof = ([x, y]) => [x, y * Math.cos(th), y * Math.sin(th)];
  showFace(mesh, { pts: [[-v.side, -v.down], [v.side, -v.down], [v.side, v.up], [-v.side, v.up]].map(roof), holes: [hole.filter((_, i) => i % 5 === 0).map(([x, y]) => [x + v.side, y + v.down, 0])] }, true);
  return shapeModel('pipeFlashing', params, {
    raws: [boot, plate], mesh, warnings, base: [], top,
    data: { longest, shortest, holeAlong: box.up + box.down, holeAcross: 2 * box.side, holeUp: box.up, topDiameter: v.d + 2 * v.gap },
  });
}
