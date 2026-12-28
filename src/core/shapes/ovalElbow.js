/**
 * Segmented elbow in flat-oval duct. The joints are planes through the centre of
 * the bend, laid out as in core/miter.js, so every piece unrolls exactly.
 *
 * `w` is measured in the plane of the bend and `h` across it. With the larger
 * size in `w` the elbow turns on edge (hard way), otherwise on the flat (easy way).
 *
 * @module core/shapes/ovalElbow
 */

import { ovalOf, ovalRing, unrollOval } from '../flat/section.js';
import { pieceAngles, pieceEnds, piecePoint } from '../miter.js';
import { squareCutOverlap, bevelAdvice } from '../bend.js';
import { Mesh } from '../flat/mesh.js';
import { readNumbers, metalChecks, failed, shapeModel, toMean, err, warn } from './common.js';

export const OVAL_ELBOW = {
  w: 700, h: 300, sizeRef: 'id', radius: 700, angle: 90, pieces: 5, tangent: 0, seam: 'side', divisions: 16,
};

export function buildOvalElbow(params) {
  const { v, warnings } = readNumbers(params.ovalElbow, 'ovalElbow', {
    w: ['Size in the plane of the bend', 0, 1e5], h: ['Size across the bend', 0, 1e5], radius: ['Bend radius', 0, 1e5],
    angle: ['Bend angle', 1, 180], pieces: ['Number of pieces', 2, 12], tangent: ['Straight at each end', -0, 1e5], divisions: ['Marking lines', 4, 96],
  });
  warnings.push(...metalChecks(params));
  const stop = () => shapeModel('ovalElbow', params, { warnings });
  if (failed(warnings)) return stop();

  const t = Number(params.thickness) || 0, s = toMean(v.sizeRef, t);
  const o = ovalOf(v.w + s, v.h + s);
  if (o.r * 2 <= t) warnings.push(err('The sheet is too thick for this opening.', v.w < v.h ? 'ovalElbow.w' : 'ovalElbow.h'));
  if (v.radius <= (o.a + t) / 2) warnings.push(err(`The bend radius must be more than ${((o.a + t) / 2).toFixed(1)} mm, half the size in the plane of the bend.`, 'ovalElbow.radius'));
  const m = { pieces: Math.round(v.pieces), angle: v.angle };
  const { alpha, pieces } = pieceAngles(m);
  if (alpha > Math.PI / 4 + 1e-9) warnings.push(err('Each joint would be cut at more than 45°. Use more pieces.', 'ovalElbow.pieces'));
  if (failed(warnings)) return stop();
  if (v.radius < v.w) warnings.push(warn('The throat is tight: the radius to the centre line is less than the size in the plane of the bend.', 'ovalElbow.radius'));

  warnings.push(...bevelAdvice(squareCutOverlap(alpha, t)));

  const seam = { heel: 0, side: o.girth / 4, throat: o.girth / 2 }[v.seam] ?? o.girth / 4;
  const raws = pieces.map((pa) => ({
    ...unrollOval(o, {
      from: seam, divisions: v.divisions,
      lo: (q) => pieceEnds(pa, v.radius, q.u, v.tangent)[0], hi: (q) => pieceEnds(pa, v.radius, q.u, v.tangent)[1],
      edgeLo: pa.squareA ? 'end1' : 'joint1', edgeHi: pa.squareB ? 'end2' : 'joint2',
    }),
    name: pa.type === 'middle' ? 'Middle piece' : `End piece, ${pa.squareA ? 'inlet' : 'outlet'}`,
    row: pa.squareA ? 0 : pa.squareB ? 2 : 1,
    edgeNames: { joint1: 'Joint, inlet side', joint2: 'Joint, outlet side' },
  }));

  const around = ovalRing(o, seam);
  const at = (pa, end) => around.map((q) => piecePoint(pa, v.radius, q.u, q.v, pieceEnds(pa, v.radius, q.u, v.tangent)[end]));
  const rings = [at(pieces[0], 0), ...pieces.map((pa) => at(pa, 1))];
  const mesh = new Mesh();
  // One run per piece, so every joint shows as a ring.
  for (let i = 0; i < pieces.length; i++) mesh.grid([rings[i], rings[i + 1]], { closed: true, seams: [0] });
  const len = (pa, u) => { const [a, b] = pieceEnds(pa, v.radius, u, v.tangent); return b - a; };
  const mid = pieces[1].type === 'middle' ? pieces[1] : null;
  return shapeModel('ovalElbow', params, {
    raws, mesh, warnings, base: rings[0], top: rings.at(-1),
    data: {
      oval: o, girth: o.girth, alpha, face: v.radius * Math.tan((v.angle * Math.PI) / 360) + v.tangent,
      heel: len(mid || pieces[0], o.a / 2), throat: len(mid || pieces[0], -o.a / 2), middles: m.pieces - 2,
    },
  });
}
