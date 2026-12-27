/**
 * Cylinder shell with square or angled ends.
 *
 * The length is measured on the centre line. An end cut at an angle rises
 * toward its own high side; the outlet's high side is the zero direction and
 * the inlet's is turned from it by `turn`.
 *
 * @module core/shapes/cylinder
 */

import { unrollCylinder, TAU } from '../flat/rolled.js';
import { Mesh } from '../flat/mesh.js';
import { readNumbers, metalChecks, failed, shapeModel, toMean, rad, err, warn } from './common.js';

export const CYLINDER = {
  d: 800, sizeRef: 'od', length: 1200, cut1: 0, cut2: 0, turn: 0, plates: 1, seam: 'side', divisions: 16, surface: 'neutral',
};
const SEAM = { high: 0, side: Math.PI / 2, low: Math.PI };

export function buildCylinder(params) {
  const { v, warnings } = readNumbers(params.cylinder, 'cylinder', {
    d: ['Diameter', 0, 1e5], length: ['Length', 0, 1e5],
    cut1: ['Inlet cut angle', -80, 80], cut2: ['Outlet cut angle', -80, 80], turn: ['Turn between the cuts', -360, 360],
    plates: ['Number of plates', 1, 12], divisions: ['Marking lines', 4, 96],
  });
  warnings.push(...metalChecks(params));
  if (failed(warnings)) return shapeModel('cylinder', params, { warnings });

  const t = Number(params.thickness) || 0;
  const mean = v.d + toMean(v.sizeRef, t);
  if (mean - t <= 0) warnings.push(err('The plate is too thick for this diameter.', 'cylinder.d'));
  const r = (mean + (v.surface === 'outside' ? t : 0)) / 2;
  const t1 = Math.tan(rad(v.cut1)), t2 = Math.tan(rad(v.cut2)), turn = rad(v.turn);
  const lo = (a) => r * t1 * Math.cos(a - turn);
  const hi = (a) => v.length + r * t2 * Math.cos(a);
  // hi − lo is a single sine wave, so its extremes are exact.
  const swing = r * Math.hypot(t2 - t1 * Math.cos(turn), t1 * Math.sin(turn));
  const shortest = v.length - swing, longest = v.length + swing;
  if (shortest <= 0) warnings.push(err('The two end cuts cross each other. Make it longer or reduce the cut angles.', 'cylinder.length'));
  if (failed(warnings)) return shapeModel('cylinder', params, { warnings });
  if (mean / 2 < 5 * t) warnings.push(warn('This is a tight roll for the thickness. Check that your rolls can make it.', 'cylinder.d'));

  const seam = SEAM[v.seam] ?? SEAM.side;
  const square = !v.cut1 && !v.cut2;
  const n = Math.round(v.plates), per = Math.max(1, Math.round(v.divisions / n));
  const raws = [];
  for (let i = 0; i < n; i++) {
    const from = seam + (TAU * i) / n;
    const u = unrollCylinder({ r, from, to: from + TAU / n, divisions: per * n, lo, hi, first: 1 + i * per, edgeLo: 'end1', edgeHi: 'end2' });
    raws.push({ ...u, ordinates: square ? [] : u.ordinates, template: v.surface === 'outside', weightFactor: mean / 2 / r, name: n === 1 ? 'Shell' : square ? 'Shell plate' : `Shell plate ${i + 1}` });
  }

  const N = 72;
  const ring = (f) => Array.from({ length: N }, (_, j) => { const a = seam + (TAU * j) / N; return [r * Math.cos(a), r * Math.sin(a), f(a)]; });
  const base = ring(lo), top = ring(hi);
  const mesh = new Mesh().grid([base, top], {
    closed: true, seams: Array.from({ length: n }, (_, i) => Math.round((i * N) / n)), wires: [N / 4, N / 2, (3 * N) / 4],
  });
  return shapeModel('cylinder', params, {
    raws, mesh, warnings, base, top,
    data: { r, girth: TAU * r, mean, shortest, longest, length: v.length, plates: n, square, seam },
  });
}
