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
 * What to take off the sum of two flanges measured to their sharp corner, to get
 * the flat length. `ref` says where the flanges are measured: 'id' (inside
 * faces), 'mean' (mid-thickness) or 'od' (outside faces). Negative means add.
 */
export function bendDeduction(angle, r, t, k = DEFAULT_K, ref = 'od') {
  const s = { id: insideSetback(angle, r), mean: midSetback(angle, r, t), od: outsideSetback(angle, r, t) }[ref];
  return 2 * s - bendAllowance(angle, r, t, k);
}
