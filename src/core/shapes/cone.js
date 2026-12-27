/**
 * Concentric cone or frustum, developed as a true sector.
 *
 * The end diameters are read at the edge of the plate on the face chosen
 * (inside, mid-thickness or outside), with the ends cut square to the plate. The
 * height is between those same edges. The mid-thickness cone is therefore the
 * entered one moved t/2 square to its slope, with the same height and slant.
 *
 * @module core/shapes/cone
 */

import { coneOf, unrollCone, TAU } from '../flat/rolled.js';
import { Mesh } from '../flat/mesh.js';
import { readNumbers, metalChecks, failed, shapeModel, toMean, rad, err, warn } from './common.js';

export const CONE = {
  d1: 1000, d2: 400, sizeRef: 'id', by: 'height', height: 600, slant: 670, angle: 30, plates: 1,
};

export function buildCone(params) {
  const by = params.cone?.by;
  const { v, warnings } = readNumbers(params.cone, 'cone', {
    d1: ['Bottom diameter', -0, 1e5], d2: ['Top diameter', -0, 1e5], plates: ['Number of plates', 1, 12],
    ...(by === 'slant' ? { slant: ['Slant length', 0, 1e5] }
      : by === 'angle' ? { angle: ['Slope from the centre line', 0, 89] } : { height: ['Height', 0, 1e5] }),
  });
  warnings.push(...metalChecks(params));
  const stop = () => shapeModel('cone', params, { warnings });
  if (failed(warnings)) return stop();
  if (Math.abs(v.d1 - v.d2) < 1e-6) { warnings.push(err('Both diameters are the same. Use the cylinder shell instead.', 'cone.d2')); return stop(); }

  const run = Math.abs(v.d1 - v.d2) / 2;
  let h = v.height;
  if (by === 'slant') {
    if (v.slant <= run) { warnings.push(err(`The slant length must be more than ${run.toFixed(1)} mm, half the difference between the diameters.`, 'cone.slant')); return stop(); }
    h = Math.sqrt(v.slant * v.slant - run * run);
  } else if (by === 'angle') h = run / Math.tan(rad(v.angle));

  const t = Number(params.thickness) || 0;
  const cosLean = h / Math.hypot(h, run);
  const dr = (toMean(v.sizeRef, t) / 2) * cosLean;
  // An end of zero diameter is a point: the plate runs to the apex.
  let r1 = v.d1 / 2 + dr, r2 = v.d2 / 2 + dr, hm = h;
  if (v.d1 === 0 || r1 < 0) { hm = (h * r2) / (r2 - r1); r1 = 0; }
  if (v.d2 === 0 || r2 < 0) { hm = (h * r1) / (r1 - r2); r2 = 0; }
  const cone = coneOf(r1, r2, hm);
  const small = Math.min(r1, r2);
  if (small > 0 && small * 2 <= t) warnings.push(err('The plate is too thick for the small end.', v.d1 < v.d2 ? 'cone.d1' : 'cone.d2'));
  if (failed(warnings)) return stop();
  if (small > 0 && small < 5 * t) warnings.push(warn('The small end is a tight roll for the thickness. Check that your rolls can make it.'));

  const n = Math.round(v.plates);
  const one = unrollCone(cone, 0, TAU / n);
  const raws = [{ ...one, qty: n, name: n === 1 ? 'Cone' : 'Cone plate' }];

  const N = 72, seam = -Math.PI / 2;
  const ring = (r, z) => Array.from({ length: N }, (_, j) => { const a = seam + (TAU * j) / N; return [r * Math.cos(a), r * Math.sin(a), z]; });
  const base = ring(r1, 0), top = ring(r2, hm);
  const mesh = new Mesh().grid([base, top], {
    closed: true, seams: Array.from({ length: n }, (_, i) => Math.round((i * N) / n)), wires: [N / 4, N / 2, (3 * N) / 4],
  });
  const big = Math.max(cone.rho1, cone.rho2), little = Math.min(cone.rho1, cone.rho2), sector = cone.sector / n;
  return shapeModel('cone', params, {
    raws, mesh, warnings, base, top,
    data: {
      cone, plates: n, height: h, slant: cone.slant, lean: cone.lean, outerRadius: big, innerRadius: little, sector,
      outerChord: 2 * big * Math.sin(Math.min(Math.PI, sector) / 2), innerChord: 2 * little * Math.sin(Math.min(Math.PI, sector) / 2),
      outerArc: big * sector, innerArc: little * sector, overallHeight: h + t * cone.sin,
    },
  });
}
