/**
 * Round Y-piece (breeches): one round inlet, two to four round outlets.
 *
 * Every leg is an oblique cone from the whole inlet circle to its own outlet,
 * cut where it meets its neighbours, on planes through the inlet's axis. The
 * outlets are level with each other and parallel to the inlet.
 *
 * @module core/shapes/ypiece
 */

import { TAU } from '../flat/rolled.js';
import { unrollStrip, level } from '../flat/ruled.js';
import { Mesh } from '../flat/mesh.js';
import { cross, norm3 } from '../vec.js';
import { readNumbers, metalChecks, failed, shapeModel, toMean, deg, err, warn } from './common.js';

export const YPIECE = { d1: 600, d2: 400, legs: 2, spread: 600, height: 700, sizeRef: 'od' };
const FINE = 360;

export function buildYPiece(params) {
  const { v, warnings } = readNumbers(params.ypiece, 'ypiece', {
    d1: ['Inlet diameter', 0, 1e5], d2: ['Outlet diameter', 0, 1e5], legs: ['Number of legs', 2, 4],
    spread: ['Outlet spread', 0, 1e5], height: ['Height', 0, 1e5],
  });
  warnings.push(...metalChecks(params));
  const stop = () => shapeModel('ypiece', params, { warnings });
  if (failed(warnings)) return stop();
  const t = Number(params.thickness) || 0, s = toMean(v.sizeRef, t);
  const R = (v.d1 + s) / 2, r = (v.d2 + s) / 2, n = Math.round(v.legs), reach = v.spread / 2, H = v.height;
  if (Math.min(R, r) * 2 <= t) { warnings.push(err('The plate is too thick for this diameter.', 'ypiece.d2')); return stop(); }
  const half = Math.PI / n;
  // Each outlet has to clear the plane it shares with the next leg.
  if (reach * Math.sin(half) < r + t / 2 + 0.5) {
    warnings.push(err(`The outlets run into each other. The spread must be at least ${((2 * r + t + 1) / Math.sin(half)).toFixed(1)} mm.`, 'ypiece.spread'));
    return stop();
  }
  const lean = Math.atan2(reach, H);
  if (deg(lean) > 45) warnings.push(warn(`Each leg leans ${deg(lean).toFixed(0)}° from straight. Under 45° flows better and is easier to roll.`));

  // Planes shared with the neighbours, as normals pointing into this leg.
  const planes = [[Math.sin(half), -Math.cos(half)], [Math.sin(half), Math.cos(half)]];
  const side = (m, p) => m[0] * p[0] + m[1] * p[1];
  // Start at the crotch, so the seam is the short line there.
  const stops = [-half, half, 0].map((a) => ((a % TAU) + TAU) % TAU);
  const angles = [...Array.from({ length: FINE }, (_, i) => (TAU * i) / FINE), ...stops]
    .map((a) => (a - Math.PI + TAU) % TAU).sort((a, b) => a - b).filter((a, i, all) => !i || a - all[i - 1] > 1e-9).map((a) => a + Math.PI);
  angles.push(3 * Math.PI);
  const foot = [], head = [], low = [];
  for (const a of angles) {
    const p = [R * Math.cos(a), R * Math.sin(a), 0], q = [reach + r * Math.cos(a), r * Math.sin(a), H];
    let k = 0;
    for (const m of planes) { const d = side(m, p); if (d < 0) k = Math.max(k, d / (d - side(m, q))); }
    foot.push(p.map((c, i) => c + (q[i] - c) * k)); head.push(q); low.push(k);
  }
  const strip = unrollStrip(foot, head, { idA: (i) => (low[i] > 1e-9 || low[i + 1] > 1e-9 ? 'joint1' : 'end1') });
  const raws = [{ ...level(strip, strip.b[0], strip.b.at(-1)), name: 'Leg', qty: n }];

  const mesh = new Mesh();
  for (let k = 0; k < n; k++) {
    const c = Math.cos(2 * half * k), z = Math.sin(2 * half * k);
    const turn = (p) => [p[0] * c - p[1] * z, p[0] * z + p[1] * c, p[2]];
    const pick = (pts) => pts.filter((_, i) => i % 4 === 0 || low[i] === 0 !== (low[i + 1] === 0) || i === pts.length - 1).map(turn);
    mesh.grid([pick(foot), pick(head)], { seams: [0] });
  }
  // A plate cut square at mid-thickness runs past the shared plane on one face.
  let past = 0;
  angles.forEach((a, i) => {
    if (low[i] < 1e-9) return;
    const g = [reach + (r - R) * Math.cos(a), (r - R) * Math.sin(a), H], w = norm3(cross([-Math.sin(a), Math.cos(a), 0], g));
    for (const m of planes) {
      if (Math.abs(side(m, foot[i])) > 1e-6) continue;
      const c = Math.abs(side(m, w));
      past = Math.max(past, (t / 2) * (c / Math.sqrt(1 - c * c)));
    }
  });
  if (past > 1) warnings.push({ ...warn(`Bevel the edges where the legs meet. Cut square, the plates overlap by up to ${past.toFixed(1)} mm on one face there.`), print: true });
  const crotch = Math.max(...foot.map((p) => p[2]));
  let joint = 0;
  for (let i = 1; i < foot.length; i++) if (low[i] > 1e-9 || low[i - 1] > 1e-9) joint += Math.hypot(...foot[i].map((c, j) => c - foot[i - 1][j]));
  return shapeModel('ypiece', params, {
    raws, mesh, warnings, base: Array.from({ length: 72 }, (_, i) => [R * Math.cos((TAU * i) / 72), R * Math.sin((TAU * i) / 72), 0]), top: [],
    data: { past, R, r, legs: n, lean, crotch, joint: (joint * n) / 2, foot, head, longest: Math.hypot(H, reach + r - R) },
  });
}
