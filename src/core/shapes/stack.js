/**
 * Stacked cones and cylinders: a silo, cyclone or vessel given by its diameter
 * at each level, with an optional rolled knuckle where two sections meet.
 *
 * Diameters are read on the chosen face of the plate, and heights between the
 * same corners. Plates are cut square, so at a corner only one face of each can
 * meet: every section is cut back until the two just touch and the open side is
 * left for weld. Where a knuckle is given, the sections stop at its tangent lines.
 *
 * Cones and cylinders unroll exactly. A knuckle curves both ways and does not:
 * its blank is the cone that touches it half way along, with the true length
 * of the curve. The report gives how far each edge has to stretch or shrink.
 *
 * @module core/shapes/stack
 */

import { coneOf, unrollCone, TAU } from '../flat/rolled.js';
import { rectPath } from '../flat/path.js';
import { Mesh } from '../flat/mesh.js';
import { readNumbers, metalChecks, failed, shapeModel, deg, err, warn, info } from './common.js';

export const STACK = {
  d: 600, sizeRef: 'id', plates: 1,
  sections: [{ h: 800, d: 1500, knuckle: 0 }, { h: 1200, d: 1500, knuckle: 0 }],
};
export const MAX_SECTIONS = 10;

export function buildStack(params) {
  const p = params.stack, list = Array.isArray(p?.sections) ? p.sections : [];
  const { v, warnings } = readNumbers(p, 'stack', { d: ['Bottom diameter', 0, 1e5], plates: ['Plates round each section', 1, 12] });
  const secs = list.map((s, i) => {
    const r = readNumbers(s, `stack.sections.${i}`, {
      h: [`Height of section ${i + 1}`, 0, 1e5], d: [`Top diameter of section ${i + 1}`, 0, 1e5], ...(i ? { knuckle: [`Knuckle below section ${i + 1}`, -0, 1e5] } : {}),
    });
    warnings.push(...r.warnings);
    return r.v;
  });
  warnings.push(...metalChecks(params));
  if (!secs.length || secs.length > MAX_SECTIONS) warnings.push(err(`Use between 1 and ${MAX_SECTIONS} sections.`));
  const stop = () => shapeModel('stack', params, { warnings });
  if (failed(warnings)) return stop();

  const t = Number(params.thickness) || 0;
  const m = { id: t / 2, od: -t / 2 }[v.sizeRef] ?? 0;      // from the entered face out to mid-thickness
  const parts = secs.map((s, i) => {
    const r0 = (i ? secs[i - 1].d : v.d) / 2, r1 = s.d / 2, L = Math.hypot(r1 - r0, s.h);
    return { r0, r1, h: s.h, L, dir: [(r1 - r0) / L, s.h / L], out: [s.h / L, (r0 - r1) / L], cut0: 0, cut1: 0, z: 0 };
  });
  let z = 0;
  for (const q of parts) { q.z = z; z += q.h; }

  const knuckles = [];
  for (let i = 1; i < parts.length; i++) {
    const A = parts[i - 1], B = parts[i], R = secs[i].knuckle;
    const turn = Math.acos(Math.max(-1, Math.min(1, A.dir[0] * B.dir[0] + A.dir[1] * B.dir[1])));
    const opens = B.dir[0] * A.out[0] + B.dir[1] * A.out[1] < 0;    // the outside of the plate opens at this corner
    const half = Math.tan(turn / 2) * (opens ? 1 : -1);
    if (R > 0) {
      if (turn < 1e-6) { warnings.push(err(`Sections ${i} and ${i + 1} run straight on, so there is no corner for a knuckle.`, `stack.sections.${i}.knuckle`)); continue; }
      const rm = R + t / 2, back = rm * Math.abs(half) - m * half;
      A.cut1 = back; B.cut0 = back;
      knuckles.push({ i, turn, opens, rm, A, B });
    } else {
      // Depths through the plate, measured from the entered face.
      const back = Math.max(0, -(m - t / 2) * half, -(m + t / 2) * half);
      A.cut1 = back; B.cut0 = back;
    }
    if (turn > Math.PI / 3 && !(R > 0)) warnings.push(info(`Sections ${i} and ${i + 1} meet at a sharp ${deg(turn).toFixed(0)}° corner. A knuckle spreads the load on a vessel.`));
  }
  parts.forEach((q, i) => {
    if (q.L - q.cut0 - q.cut1 <= 1e-6) warnings.push(err(`Section ${i + 1} is too short for the corners at its ends. Make it higher or use a smaller knuckle.`, `stack.sections.${i}.h`));
  });
  if (failed(warnings)) return stop();

  /** Mid-thickness point of a section, `s` up its slope from the lower corner. */
  const mid = (q, s) => [q.r0 + q.dir[0] * s + q.out[0] * m, q.z + q.dir[1] * s + q.out[1] * m];
  const n = Math.round(v.plates), rows = [], raws = [], report = [];
  const spans = [];       // rows of the preview that make one smooth surface
  const add = (name, a, b, L, more = {}) => {
    raws.push({ ...ring(a[0], b[0], L, n), qty: n, name: n === 1 ? name : `${name}, plate`, row: raws.length, ...more });
  };
  parts.forEach((q, i) => {
    const a = mid(q, q.cut0), b = mid(q, q.L - q.cut1), L = q.L - q.cut0 - q.cut1;
    if (Math.min(a[0], b[0]) <= t / 2) { warnings.push(err(`The plate is too thick for the small end of section ${i + 1}.`, a[0] < b[0] && i === 0 ? 'stack.d' : `stack.sections.${a[0] < b[0] ? i - 1 : i}.d`)); return; }
    const k = knuckles.find((x) => x.i === i);
    if (k) knuckle(k, mid(k.A, k.A.L - k.A.cut1), a);
    add(`Section ${i + 1}`, a, b, L, { edgeNames: edgeNames(i, parts.length), rename: { end1: i ? 'joint2' : 'end1', end2: i < parts.length - 1 ? 'joint1' : 'end2' } });
    if (!i) rows.push(a);
    rows.push(b);
    spans.push([rows.length - 2, rows.length]);
    report.push({ name: `Section ${i + 1}`, r0: a[0], r1: b[0], L, lean: Math.asin(Math.min(1, Math.abs(q.dir[0]))) });
  });
  if (failed(warnings)) return stop();

  /** A ring rolled and pressed to the knuckle radius, from the end of one section to the start of the next. */
  function knuckle(k, from, to) {
    const { rm, turn, A, opens } = k, side = opens ? -1 : 1;     // which side of the plate the centre lies
    const c = [from[0] + side * A.out[0] * rm, from[1] + side * A.out[1] * rm];
    const at = (w) => { // turned by w from the lower tangent line
      const s = Math.sin(w), co = Math.cos(w);
      return [c[0] - side * A.out[0] * rm * co + A.dir[0] * rm * s, c[1] - side * A.out[1] * rm * co + A.dir[1] * rm * s];
    };
    const L = rm * turn, half = turn / 2, mean = at(half)[0];
    // The tangent there, along which the curve is laid out straight.
    const lean = A.dir[0] * Math.cos(half) + side * A.out[0] * Math.sin(half);
    const a = mean - (lean * L) / 2, b = mean + (lean * L) / 2;
    const stretch = Math.max(Math.abs(from[0] / a - 1), Math.abs(to[0] / b - 1));
    if (Math.min(a, b) <= t / 2) { warnings.push(err(`The knuckle below section ${k.i + 1} is too large for its diameter.`, `stack.sections.${k.i}.knuckle`)); return; }
    raws.push({
      ...ring(a, b, L, n), qty: n, name: n === 1 ? `Knuckle ${k.i} to ${k.i + 1}` : `Knuckle ${k.i} to ${k.i + 1}, plate`, row: raws.length, approx: true,
      edgeNames: { joint1: `Joint to section ${k.i + 1}`, joint2: `Joint to section ${k.i}` }, rename: { end1: 'joint2', end2: 'joint1' },
    });
    for (let j = 1; j <= 6; j++) rows.push(at((turn * j) / 6));
    spans.push([rows.length - 7, rows.length]);
    report.push({ name: `Knuckle ${k.i} to ${k.i + 1}`, r0: from[0], r1: to[0], L, stretch, lean: Math.asin(Math.min(1, Math.abs(lean))) });
    if (stretch > 0.05) warnings.push(warn(`The edge of the knuckle below section ${k.i + 1} has to be worked by ${(stretch * 100).toFixed(1)}%. Cut a trial piece first.`));
  }

  for (const r of raws) { r.edges = r.edges.map((e) => r.rename[e] || e); delete r.rename; }
  if (knuckles.length) warnings.push(warn('A knuckle cannot be laid out flat exactly. Leave trim on its edges and try one piece first.'));
  const N = 72, circle = ([r, y]) => Array.from({ length: N }, (_, j) => { const a = -Math.PI / 2 + (TAU * j) / N; return [r * Math.cos(a), r * Math.sin(a), y]; });
  const mesh = new Mesh(), rings = rows.map(circle), seams = Array.from({ length: n }, (_, i) => Math.round((i * N) / n));
  for (const [from, to] of spans) mesh.grid(rings.slice(from, to), { closed: true, seams });
  // Inside face of each section as radius r + k·z, moved in from the entered face square to the plate.
  const deep = { id: 0, od: t }[v.sizeRef] ?? t / 2;
  const inner = parts.map((q) => { const k = (q.r1 - q.r0) / q.h; return { k, r: q.r0 - k * q.z - (deep * q.L) / q.h }; });
  const levels = [0, ...inner.slice(1).map((b, i) => { const a = inner[i]; return Math.abs(a.k - b.k) < 1e-9 ? parts[i + 1].z : (b.r - a.r) / (a.k - b.k); }), z];
  const volume = inner.reduce((s, l, i) => { const a = l.r + l.k * levels[i], b = l.r + l.k * levels[i + 1]; return s + (Math.PI * (levels[i + 1] - levels[i]) * (a * a + a * b + b * b)) / 3; }, 0);
  return shapeModel('stack', params, {
    raws, mesh, warnings, base: rings[0], top: rings.at(-1), data: { height: z, plates: n, report, volume, knuckles: knuckles.length, largest: Math.max(v.d, ...secs.map((s) => s.d)) },
  });
}

const edgeNames = (i, n) => ({ end1: 'Bottom end', end2: 'Top end', ...(i ? { joint2: `Joint to section ${i}` } : {}), ...(i < n - 1 ? { joint1: `Joint to section ${i + 2}` } : {}) });

/** One plate of a ring from mid-thickness radius `a` to `b`, `L` along the slope. */
function ring(a, b, L, n) {
  if (Math.abs(a - b) < 1e-7) return { contour: rectPath((TAU * a) / n, L), edges: ['end1', 'seam2', 'end2', 'seam1'], face: 'outside' };
  return unrollCone(coneOf(a, b, Math.sqrt(Math.max(0, L * L - (a - b) ** 2))), 0, TAU / n);
}
