/**
 * Ring helpers shared by the shop outputs. The flat part itself is described
 * in core/flat.js; these work on its outlines and holes, whose points may carry
 * a bulge (a true arc to the next point).
 *
 * @module output/flat
 */

import { polylineSelfIntersects } from '../core/develop.js';
import { ringToPoints, runBounds, ringArea as signed } from '../core/flat.js';
import { dist2 } from '../core/vec.js';

/** Replace arcs by chords that stay within `tol` mm of them. */
export const flattenRing = (ring, tol = 0.02) => (ring.some((p) => p[2]) ? ringToPoints(ring, tol) : ring);
/** Positive when the ring runs anticlockwise. */
export const signedArea = signed;
export const ringArea = (ring) => Math.abs(signed(ring));
export const ringBounds = (ring) => runBounds(ring);

/** Same ring turned to run counter-clockwise (or clockwise). */
export function windRing(ring, ccw = true) {
  if ((signedArea(ring) > 0) === ccw) return ring;
  const n = ring.length;
  // Reversed, each edge starts at its old end, so its bulge moves along and flips.
  return ring.map((_, i) => {
    const p = ring[(n - i) % n], b = ring[(n - i - 1 + n) % n][2];
    return b ? [p[0], p[1], -b] : [p[0], p[1]];
  });
}

/** The other hand: turned over left to right. */
export const mirrorRing = (ring) => ring.map((p) => (p[2] ? [-p[0], p[1], -p[2]] : [-p[0], p[1]]));

/** The whole part turned over left to right. */
export function mirrorPart(part) {
  const m = (p) => [-p[0], p[1]];
  const line = (l) => ({ ...l, a: m(l.a), b: m(l.b) });
  return {
    ...part, outline: windRing(mirrorRing(part.outline), true), holes: part.holes.map(mirrorRing),
    folds: part.folds.map(line), marks: part.marks.map(line), points: part.points.map((q) => ({ ...q, p: m(q.p) })),
    notes: (part.notes || []).map((q) => ({ ...q, p: m(q.p) })),
  };
}

/** Does the closed ring cross itself? */
export function crosses(ring) {
  const r = flattenRing(ring, 0.1);
  return polylineSelfIntersects([...r, r[0]]);
}

/**
 * Remove points that lie on the line between their neighbours, so a straight
 * edge is one move for the machine. No point moves; nothing is off by more
 * than `tol`.
 */
export function cleanRing(ring, tol = 0.002) {
  if (ring.some((p) => p[2]) || ring.length < 4) return ring;
  // Split at two far-apart points and thin each half (Ramer–Douglas–Peucker).
  let far = 0;
  ring.forEach((p, i) => { if (dist2(p, ring[0]) > dist2(ring[far], ring[0])) far = i; });
  const thin = (pts) => {
    const keep = new Set([0, pts.length - 1]);
    const stack = [[0, pts.length - 1]];
    while (stack.length) {
      const [i, j] = stack.pop();
      let worst = tol, at = -1;
      for (let k = i + 1; k < j; k++) {
        const d = segDist(pts[k], pts[i], pts[j]);
        if (d > worst) { worst = d; at = k; }
      }
      if (at > 0) { keep.add(at); stack.push([i, at], [at, j]); }
    }
    return pts.filter((_, i) => keep.has(i));
  };
  const out = [...thin(ring.slice(0, far + 1)).slice(0, -1), ...thin([...ring.slice(far), ring[0]]).slice(0, -1)];
  return out.length >= 3 ? out : ring;
}

function segDist(p, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy;
  const t = L2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L2)) : 0;
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}

/**
 * Grow a counter-clockwise ring by `d` (a clockwise hole closes up by `d`).
 * @returns {number[][]|null} null when the shape is too tight for the offset
 */
export function offsetRing(ring, d) {
  const r = cleanRing(flattenRing(ring));
  const n = r.length;
  const nrm = r.map((p, i) => {
    const q = r[(i + 1) % n], L = dist2(p, q) || 1;
    return [(q[1] - p[1]) / L, -(q[0] - p[0]) / L];
  });
  const out = [];
  const from = [];   // index in `out` where edge i starts
  for (let i = 0; i < n; i++) {
    const a = nrm[(i - 1 + n) % n], b = nrm[i], p = r[i];
    const c = 1 + a[0] * b[0] + a[1] * b[1];
    const convex = (a[0] * b[1] - a[1] * b[0]) * d > 0;
    if (convex && c < 0.5) {          // sharper than 120°: bevel instead of a long spike
      out.push([p[0] + a[0] * d, p[1] + a[1] * d]);
      from.push(out.length);
      out.push([p[0] + b[0] * d, p[1] + b[1] * d]);
    } else {
      if (c < 1e-6) return null;
      from.push(out.length);
      out.push([p[0] + ((a[0] + b[0]) * d) / c, p[1] + ((a[1] + b[1]) * d) / c]);
    }
  }
  // An edge that turned round means the offset swallowed a detail.
  for (let i = 0; i < n; i++) {
    const p = r[i], q = r[(i + 1) % n], u = out[from[i]];
    const v = out[(from[(i + 1) % n] - (isBevel(from, out.length, i, n) ? 1 : 0) + out.length) % out.length];
    if ((q[0] - p[0]) * (v[0] - u[0]) + (q[1] - p[1]) * (v[1] - u[1]) <= 0) return null;
  }
  return crosses(out) ? null : out;
}

/** Did vertex i+1 of the source ring become two points? */
function isBevel(from, total, i, n) {
  const j = (i + 1) % n;
  const prevStart = from[i];
  return j === 0 ? from[0] === 1 : from[j] - prevStart === 2;
}
