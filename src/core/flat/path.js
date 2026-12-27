/**
 * Building closed cut paths from straight lines and true arcs. Points are
 * `[x, y, bulge]` as in core/flat.js, which measures and flattens them.
 *
 * @module core/flat/path
 */

export const bulgeOf = (sweep) => Math.tan(sweep / 4);

/**
 * Points along an arc about `c`, as path points. Long arcs are split so no
 * segment turns more than 90°, which keeps every reader accurate.
 * The end point is included with a zero bulge.
 */
export function arcPath(c, r, a0, a1) {
  const n = Math.max(1, Math.ceil(Math.abs(a1 - a0) / (Math.PI / 2) - 1e-9));
  const step = (a1 - a0) / n;
  const out = [];
  for (let i = 0; i <= n; i++) {
    const a = a0 + step * i;
    out.push([c[0] + r * Math.cos(a), c[1] + r * Math.sin(a), i < n ? bulgeOf(step) : 0]);
  }
  return out;
}

export const rectPath = (w, h, x = 0, y = 0) => [[x, y, 0], [x + w, y, 0], [x + w, y + h, 0], [x, y + h, 0]];

/** The same path walked the other way round. */
export function reversePath(path) {
  const n = path.length;
  return path.map((_, i) => {
    const p = path[n - 1 - i];
    const before = path[(2 * n - 2 - i) % n];    // its bulge covered the segment now leaving p
    return [p[0], p[1], -(before[2] || 0)];
  });
}
