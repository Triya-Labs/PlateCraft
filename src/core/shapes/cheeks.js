/**
 * Rectangular fittings with two flat cheeks and rolled or folded wrappers:
 * radius elbow, square-throat elbow and S-curve offset.
 *
 * The cheek is drawn in the plane of the turn on the inside surface. The two
 * wrappers follow its edges and are `h` wide, cheek to cheek.
 *
 * @module core/shapes/cheeks
 */

import { runPoints, bulgeArc } from '../flat.js';
import { arcPath, reversePath, bulgeOf } from '../flat/path.js';
import { bendOf } from '../bend.js';
import { wrapStrip } from '../flat/panels.js';
import { Mesh } from '../flat/mesh.js';
import { readNumbers, metalChecks, failed, shapeModel, toInside, rad, err, warn, info } from './common.js';
import { angledOffset, tubeModel } from './tubes.js';

const same = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-9;
const lengthOf = (path) => path.slice(1).reduce((s, q, i) => {
  const arc = bulgeArc(path[i], q, path[i][2]);
  return s + (arc ? arc.r * Math.abs(arc.sweep) : Math.hypot(q[0] - path[i][0], q[1] - path[i][1]));
}, 0);
const joinPath = (...parts) => parts.flat().filter((p, i, all) => i === 0 || !same(p, all[i - 1]) || p[2]).filter((p, i, all) => i === all.length - 1 || !same(p, all[i + 1]));

/**
 * Cheeks and wrappers from the two walls of the duct in plan. Both walls run
 * inlet to outlet; `right` lies on the right-hand side of the flow.
 * @param {string} kind
 * @param {Record<string, any>} params
 * @param {Record<string, any>} walls `left` and `right` are `{path, name}`
 */
export function cheeked(kind, params, { left, right, h, symmetric, marks = [], notes = [], extra = [], extraMesh, warnings, data }) {
  const bend = bendOf(params);
  const back = reverseOpen(left.path);
  const contour = [...right.path.slice(0, -1), [...right.path.at(-1).slice(0, 2), 0], ...back.slice(0, -1), [...back.at(-1).slice(0, 2), 0]];
  const edges = contour.map((_, i) => (i === right.path.length - 1 ? 'end2' : i === contour.length - 1 ? 'end1' : 'seam1'));
  /** @type {Record<string, any>[]} */
  const raws = [{ contour, edges, marks, notes, name: 'Cheek', qty: 2, hand: symmetric ? 'any' : 'pair', face: 'inside' }];
  for (const [wall, inside] of [[right, 'left'], [left, 'right']]) {
    if (lengthOf(wall.path) < 1e-9) continue;
    const strip = wrapStrip(wall.path, h, inside, bend);
    if (!strip) { warnings.push(err(`There is not enough flat left beside the bend in the ${wall.name.toLowerCase()}. Use a smaller bend radius or longer straights.`)); continue; }
    data.lengths = { ...data.lengths, [wall.name.toLowerCase()]: strip.length };
    raws.push({ ...strip, name: wall.name, face: 'inside', row: 1 });
  }
  raws.push(...extra);

  const mesh = new Mesh();
  const plan = runPoints([...contour, contour[0]], h / 400 + 0.5).slice(0, -1);
  for (const z of [h / 2, -h / 2]) mesh.polygon(z > 0 ? plan : plan.slice().reverse(), (p) => [p[0], p[1], z], 'seam');
  for (const [wall, up] of [[right, 1], [left, -1]]) {
    if (lengthOf(wall.path) < 1e-9) continue;
    const line = runPoints(wall.path, h / 400 + 0.5);
    mesh.grid([line.map((p) => [p[0], p[1], (-up * h) / 2]), line.map((p) => [p[0], p[1], (up * h) / 2])]);
  }
  extraMesh?.(mesh);
  const end = (a, b) => [[a[0], a[1], -h / 2], [b[0], b[1], -h / 2], [b[0], b[1], h / 2], [a[0], a[1], h / 2]];
  return shapeModel(kind, params, {
    raws, mesh, warnings, base: end(left.path[0], right.path[0]), top: end(left.path.at(-1), right.path.at(-1)), data: { ...data, contour, h },
  });
}

/** An open path walked from its other end. */
const reverseOpen = (path) => { const r = reversePath([...path.slice(0, -1), [...path.at(-1).slice(0, 2), 0]]); return [...r.slice(0, -1), [...r.at(-1).slice(0, 2), 0]]; };

/* ------------------------------------------------------------- radius elbow */

export const ELBOW = { w: 600, h: 400, throat: 600, angle: 90, end1: 0, end2: 0, sizeRef: 'id' };

/** Centre of the bend at the origin; flow starts along +y and turns left. */
export function buildElbow(params) {
  const { v, warnings } = readNumbers(params.elbow, 'elbow', {
    w: ['Width', 0, 1e5], h: ['Depth', 0, 1e5], throat: ['Throat radius', 0, 1e5], angle: ['Bend angle', 0, 180],
    end1: ['Inlet straight', -0, 1e5], end2: ['Outlet straight', -0, 1e5],
  });
  warnings.push(...metalChecks(params));
  const stop = () => shapeModel('elbow', params, { warnings });
  if (failed(warnings)) return stop();
  const t = Number(params.thickness) || 0, s = toInside(v.sizeRef, t);
  const w = v.w + s, h = v.h + s;
  // The throat radius is the inside face of the duct when sizes are inside.
  const rt = v.throat - s / 2, rh = rt + w, a = rad(v.angle);
  if (!(w > 0 && h > 0)) warnings.push(err('The plate is too thick for this opening.', 'elbow.w'));
  if (rt - t <= 0) warnings.push(err('The throat radius must be more than the thickness. Use the square-throat elbow for a sharp throat.', 'elbow.throat'));
  if (failed(warnings)) return stop();
  const ratio = (rt + w / 2) / w;
  if (ratio < 1.5 - 1e-9) warnings.push(info(`The centre-line radius is ${ratio.toFixed(2)} × the width. Many duct specifications ask for 1.5 ×, or turning vanes.`));

  const wall = (r) => {
    const out = [Math.cos(a), Math.sin(a)], along = [-Math.sin(a), Math.cos(a)];
    return joinPath([[r, -v.end1, 0]], arcPath([0, 0], r, 0, a), [[r * out[0] + along[0] * v.end2, r * out[1] + along[1] * v.end2, 0]]);
  };
  return cheeked('elbow', params, {
    right: { path: wall(rh), name: 'Heel' }, left: { path: wall(rt), name: 'Throat' }, h, symmetric: Math.abs(v.end1 - v.end2) < 1e-9, warnings,
    data: { w, throat: rt, heel: rh, centre: rt + w / 2, angle: a, ratio },
  });
}

/* ------------------------------------------------------ square-throat elbow */

export const SQUARE_ELBOW = {
  w: 600, h: 400, angle: 90, end1: 150, end2: 150, heel: 'square', heelRadius: 300, vanes: 'yes', vaneRadius: 114, vaneGap: 83, vaneEdge: 0, sizeRef: 'id',
};

/** Throat corner at the origin; flow starts along +y and turns left. */
export function buildSquareElbow(params) {
  const p = params.squareElbow;
  const { v, warnings } = readNumbers(p, 'squareElbow', {
    w: ['Width', 0, 1e5], h: ['Depth', 0, 1e5], angle: ['Bend angle', 0, 150], end1: ['Inlet throat length', -0, 1e5], end2: ['Outlet throat length', -0, 1e5],
    ...(p?.heel === 'radius' ? { heelRadius: ['Heel radius', 0, 1e5] } : {}),
    ...(p?.vanes === 'yes' ? { vaneRadius: ['Vane radius', 0, 1e5], vaneGap: ['Vane spacing', 0, 1e5], vaneEdge: ['Vane straight edge', -0, 1e4] } : {}),
  });
  const folds = v.heel !== 'radius' || v.end1 > 0 || v.end2 > 0;
  warnings.push(...metalChecks(params, folds));
  const stop = () => shapeModel('squareElbow', params, { warnings });
  if (failed(warnings)) return stop();
  const t = Number(params.thickness) || 0, s = toInside(v.sizeRef, t);
  const w = v.w + s, h = v.h + s, a = rad(v.angle), tan = Math.tan(a / 2);
  if (!(w > 0 && h > 0)) { warnings.push(err('The plate is too thick for this opening.', 'squareElbow.w')); return stop(); }

  const out = [Math.cos(a), Math.sin(a)], along = [-Math.sin(a), Math.cos(a)];
  /** L-shaped wall `x` from the throat wall, its corner rounded to `r`. */
  const wall = (x, r) => {
    const c = [x, x * tan], cut = r * tan;
    const from = [x, -v.end1, 0], to = [x * out[0] + along[0] * v.end2, x * out[1] + along[1] * v.end2, 0];
    if (!r) return joinPath([from], [[...c, 0]], [to]);
    return joinPath([from], [[c[0], c[1] - cut, bulgeOf(a)]], [[c[0] + along[0] * cut, c[1] + along[1] * cut, 0]], [to]);
  };
  const rh = v.heel === 'radius' ? v.heelRadius : 0;
  const leg = w * tan + Math.min(v.end1, v.end2);
  if (rh * tan > leg + 1e-9) { warnings.push(err(`The heel radius does not fit. The largest is ${(leg / tan).toFixed(1)} mm.`, 'squareElbow.heelRadius')); return stop(); }

  const diagonal = w / Math.cos(a / 2);
  const marks = [], notes = [], extra = [], vaneArcs = [];
  let vane = null;
  if (v.vanes === 'yes') {
    // Vanes sit at even spaces on the line from the throat corner to the heel corner.
    const count = Math.max(1, Math.ceil(diagonal / v.vaneGap - 1e-9) - 1);
    const gap = diagonal / (count + 1);
    const r = v.vaneRadius, cut = r * tan;
    for (let i = 1; i <= count; i++) {
      const x = (w * i) / (count + 1), c = [x, x * tan];
      const path = [[c[0], c[1] - cut, bulgeOf(a)], [c[0] + along[0] * cut, c[1] + along[1] * cut, 0]];
      if (v.vaneEdge) path.push([path[1][0] + along[0] * v.vaneEdge, path[1][1] + along[1] * v.vaneEdge, 0]);
      vaneArcs.push(path);
      marks.push({ path });
      notes.push({ text: `V${i}`, p: [c[0] - cut * 0.29 * Math.sin(a), c[1] - cut * 0.29] });
    }
    const length = r * a + v.vaneEdge;
    vane = { count, gap, radius: r, length };
    extra.push({
      contour: [[0, 0, 0], [length, 0, 0], [length, h, 0], [0, h, 0]], edges: ['seam2', 'free', 'seam2', 'free'], name: 'Turning vane', qty: count, face: 'inside', row: 2,
      marks: v.vaneEdge ? [{ a: [r * a, 0], b: [r * a, h] }] : [],
    });
    const tail = cut + v.vaneEdge;
    if (cut > v.end1 + 1e-9 || tail > v.end2 + 1e-9) warnings.push(warn('The vane nearest the throat reaches past the end of the elbow. Lengthen the throat or use a smaller vane.', 'squareElbow.vaneRadius'));
    if (rh > 0) warnings.push(info('Vanes are set out to the square heel corner. With a rounded heel, check that the outer vane clears it.'));
  } else warnings.push(info('A square throat without turning vanes has a high pressure drop.'));

  const model = cheeked('squareElbow', params, {
    right: { path: wall(w, rh), name: 'Heel' }, left: { path: v.end1 || v.end2 ? wall(0, 0) : [[0, 0, 0], [0, 0, 0]], name: 'Throat' },
    h, symmetric: Math.abs(v.end1 - v.end2) < 1e-9 && !v.vaneEdge, marks, notes, extra, warnings,
    data: { w, angle: a, diagonal, vane },
    extraMesh: (mesh) => vaneArcs.forEach((path) => {
      const line = runPoints(path, 1);
      mesh.grid([line.map((q) => [q[0], q[1], -h / 2]), line.map((q) => [q[0], q[1], h / 2])]);
    }),
  });
  return model;
}

/* ------------------------------------------------------------------- offset */

export const OFFSET = {
  style: 'angled', joint: 'mitred', w: 600, h: 400, dx: 300, dy: 0, run: 600, end1: 150, end2: 150, sizeRef: 'id',
};

export function buildOffset(params) {
  const curve = params.offset?.style === 'curve';
  const { v, warnings } = readNumbers(params.offset, 'offset', {
    w: ['Width', 0, 1e5], h: ['Depth', 0, 1e5], dx: ['Offset sideways', -1e5, 1e5], ...(curve ? {} : { dy: ['Offset front to back', -1e5, 1e5] }),
    run: ['Length of the offset part', 0, 1e5], end1: ['Inlet straight', -0, 1e5], end2: ['Outlet straight', -0, 1e5],
  });
  warnings.push(...metalChecks(params, !curve));
  const stop = () => shapeModel('offset', params, { warnings });
  if (failed(warnings)) return stop();
  const t = Number(params.thickness) || 0, s = toInside(v.sizeRef, t);
  const w = v.w + s, h = v.h + s;
  if (!(w > 0 && h > 0)) { warnings.push(err('The plate is too thick for this opening.', 'offset.w')); return stop(); }
  if (!v.dx && (curve || !v.dy)) { warnings.push(err('The offset is zero. Use the straight duct instead.', 'offset.dx')); return stop(); }
  if (!curve) {
    const g = angledOffset(params, v, warnings, w, h);
    if (!g) return stop();
    return tubeModel('offset', params, g.rings, 'panels', warnings, { ...g, w, h, height: v.end1 + v.run + v.end2 });
  }

  // Two equal arcs that meet halfway: each covers half the run and half the offset.
  const f = Math.abs(v.dx), turn = 2 * Math.atan(f / v.run), R = v.run / (2 * Math.sin(turn));
  if (R - w / 2 - t <= 0) {
    warnings.push(err(`The curve is too tight for this width. The centre-line radius is ${R.toFixed(1)} mm and must be more than half the width. Lengthen the offset part.`, 'offset.run'));
    return stop();
  }
  const sgn = Math.sign(v.dx);
  const mid = v.end1 + v.run / 2;
  /** Wall at `x` from the centre line, toward the offset side when positive. */
  const wall = (x) => {
    const r1 = R - x, r2 = R + x;
    const first = arcPath([R, v.end1], r1, Math.PI, Math.PI - turn);
    const second = arcPath([f - R, v.end1 + v.run], r2, -turn, 0);
    const pts = joinPath([[x, 0, 0]], first, second, [[f + x, v.end1 + v.run + v.end2, 0]]);
    return pts.map((q) => [sgn * q[0], q[1], sgn * q[2]]);
  };
  const [rightX, leftX] = sgn > 0 ? [w / 2, -w / 2] : [-w / 2, w / 2];
  return cheeked('offset', params, {
    right: { path: wall(rightX), name: 'Right wrapper' }, left: { path: wall(leftX), name: 'Left wrapper' }, h, symmetric: false, warnings,
    data: { w, turn, radius: R, mid, height: v.end1 + v.run + v.end2 },
  });
}
