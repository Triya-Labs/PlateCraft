/**
 * Press-brake bend arithmetic.
 *
 * Angles are the bend angle in radians: how far the sheet turns from flat, so a
 * square corner is π/2 and a hem is π. `r` is the inside radius, `t` the
 * thickness and `k` the K-factor (neutral line depth from the inside face as a
 * fraction of `t`).
 *
 * Geometry fixes everything here except `k`. It depends on the material, the
 * tooling and the bending method, so a shop should set it from a test bend.
 *
 * @module core/bend
 */

import { formatter, lengthText } from './units.js';

/** Common starting K-factor for air bending mild steel. Not a substitute for a test bend. */
export const DEFAULT_K = 0.44;

/** Flat length consumed by the bend: the neutral arc. */
export const bendAllowance = (angle, r, t, k = DEFAULT_K) => angle * (r + k * t);

/** Distance from a tangent line to the sharp corner of a face lying `depth` out from the inside face. */
const setback = (angle, r, depth) => (angle < Math.PI - 1e-9 ? Math.tan(angle / 2) * (r + depth) : Infinity);

/** Tangent line to the sharp corner of the inside faces. */
export const insideSetback = (angle, r) => setback(angle, r, 0);
/** Tangent line to the sharp corner of the mid-thickness surface. */
export const midSetback = (angle, r, t) => setback(angle, r, t / 2);
/** Tangent line to the sharp corner of the outside faces. */
export const outsideSetback = (angle, r, t) => setback(angle, r, t);

/**
 * How far each of two square-cut plates stops short of the sharp corner of the
 * surface `depth` out from the inside, when they are welded instead of bent.
 * They touch along the inside corner line and the outside is open for weld.
 */
export const weldGap = (angle, depth) => (depth > 0 ? Math.min(Math.tan(Math.min(angle, 3) / 2), 4) * depth : 0);

/**
 * What to take off the sum of two flanges measured to their sharp corner, to get
 * the flat length. `ref` says where the flanges are measured: 'id' (inside
 * faces), 'mean' (mid-thickness) or 'od' (outside faces). Negative means add.
 */
export function bendDeduction(angle, r, t, k = DEFAULT_K, ref = 'od') {
  const s = { id: insideSetback(angle, r), mean: midSetback(angle, r, t), od: outsideSetback(angle, r, t) }[ref];
  return 2 * s - bendAllowance(angle, r, t, k);
}

/** One line for drawings and reports: what the corners were developed with. `fmt` is a formatter() from core/units.js. */
export function bendNote(params, fmt = formatter()) {
  const { r, k } = bendOf(params);
  return `BENDS: INSIDE RADIUS ${lengthText(r, fmt.units.length, 2, 64)}, K ${+k.toFixed(3)} - CONFIRM K WITH A TEST BEND`;
}

/**
 * Bend settings of a part: inside radius, thickness and K-factor. A radius left
 * at zero means "same as the thickness", the usual choice for air bending.
 */
export function bendOf(params) {
  const t = Math.max(0, Number(params.thickness) || 0);
  const r = Number(params.bend?.radius), k = Number(params.bend?.k);
  return { t, r: r > 0 ? r : t, k: k > 0 && k <= 1 ? k : DEFAULT_K };
}

/**
 * How far a plate cut square at mid-thickness runs past the plane it shares
 * with the next piece, on the face that gets there first. `lean` is the angle
 * between the plate and the normal of that plane.
 */
export const squareCutOverlap = (lean, t) => (t / 2) * Math.abs(Math.tan(lean));

/** Advice for angled joints cut at mid-thickness, or nothing when it does not matter. */
export const bevelAdvice = (past) => (past > 1
  ? [{ level: 'warn', print: true, text: `Bevel the edges where the pieces meet. Cut square, the plates overlap by up to ${past.toFixed(1)} mm on one face there.` }] : []);
