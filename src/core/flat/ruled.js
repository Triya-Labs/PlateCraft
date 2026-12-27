/**
 * Triangulation of a strip between two curves, and cuts made by straight lines
 * running into another surface.
 *
 * @module core/flat/ruled
 */

import { dist3, sub, dot, add, mul } from '../vec.js';
import { arcIntersect } from '../develop.js';

/**
 * Lay out the strip between two rails of points, `A[i]` joined to `B[i]`.
 * With the points running anticlockwise seen from the B end, the outside face
 * comes out up, A along the bottom.
 *
 * @param {number[][]} A
 * @param {number[][]} B
 * @param {{idA?:(i:number)=>string, idB?:(i:number)=>string}} [ids] edge id of the segment i → i+1
 */
export function unrollStrip(A, B, { idA = () => 'end1', idB = () => 'end2' } = {}) {
  const a = [[0, 0]], b = [[0, dist3(A[0], B[0])]];
  let ok = true;
  // The new point goes on the right of the line running up from A to B.
  const place = (p, dp, q, dq) => {
    const c = arcIntersect(p, dp, q, dq, null);
    if (!c) { ok = false; return p; }
    const s = (q[0] - p[0]) * (c[1] - p[1]) - (q[1] - p[1]) * (c[0] - p[0]);
    if (s <= 0) return c;
    // Reflect in the line p–q.
    const L2 = (q[0] - p[0]) ** 2 + (q[1] - p[1]) ** 2;
    return [c[0] + (2 * s * (q[1] - p[1])) / L2, c[1] - (2 * s * (q[0] - p[0])) / L2];
  };
  for (let i = 0; i < A.length - 1; i++) {
    const da = dist3(A[i], A[i + 1]), db = dist3(B[i], B[i + 1]);
    if (dist3(A[i], B[i]) < 1e-9) { // the strip has closed to a point
      ok = false; break;
    }
    const nextA = () => (da < 1e-9 ? a[i] : place(a[i], da, b[i], dist3(B[i], A[i + 1])));
    const nextB = () => (db < 1e-9 ? b[i] : place(a[i], dist3(A[i], B[i + 1]), b[i], db));
    if (da < 1e-9) { a.push(a[i]); b.push(nextB()); continue; }
    if (db < 1e-9) { b.push(b[i]); a.push(nextA()); continue; }
    if (dist3(A[i], B[i + 1]) <= dist3(A[i + 1], B[i])) {
      const q = nextB();
      b.push(q); a.push(place(a[i], da, q, dist3(A[i + 1], B[i + 1])));
    } else {
      const q = nextA();
      a.push(q); b.push(place(q, dist3(A[i + 1], B[i + 1]), b[i], db));
    }
  }
  const n = A.length;
  return {
    contour: [...a, ...b.slice().reverse()].map((p) => [p[0], p[1], 0]),
    edges: [...a.map((_, i) => (i < n - 1 ? idA(i) : 'seam2')), ...b.map((_, i) => (i < n - 1 ? idB(n - 2 - i) : 'seam1'))],
    a, b, ok, face: 'outside',
  };
}

/** Turn a raw pattern so the line p→q lies level, for a tidy blank. */
export function level(raw, p, q) {
  const t = Math.atan2(q[1] - p[1], q[0] - p[0]), c = Math.cos(t), s = Math.sin(t);
  const xy = ([x, y]) => [x * c + y * s, y * c - x * s];
  const f = (v) => [...xy(v), v[2] || 0];
  return {
    ...raw, contour: raw.contour.map(f),
    folds: (raw.folds || []).map((d) => ({ ...d, a: xy(d.a), b: xy(d.b) })),
    marks: (raw.marks || []).map((m) => ({ ...m, a: xy(m.a), b: xy(m.b) })),
  };
}

/* ------------------------------------------------ lines meeting other parts */

/** Smallest root of a·s² + 2·b·s + c = 0 that is ahead of the start, or null. */
function firstRoot(a, b, c) {
  if (Math.abs(a) < 1e-14) return Math.abs(b) < 1e-14 ? null : ahead(-c / (2 * b));
  const d = b * b - a * c;
  if (d < -1e-9 * Math.max(1, b * b)) return null;
  const q = Math.sqrt(Math.max(0, d));
  const [s1, s2] = [(-b - q) / a, (-b + q) / a].sort((x, y) => x - y);
  return ahead(s1) ?? ahead(s2);
}
const ahead = (s) => (s >= -1e-9 ? s : null);

/** Distance along unit direction g from p to a pipe of radius R about the line c + s·u. */
export function hitPipe(p, g, R, u = [1, 0, 0], c = [0, 0, 0]) {
  const w = sub(p, c);
  const pp = sub(w, mul(u, dot(w, u))), gg = sub(g, mul(u, dot(g, u)));
  return firstRoot(dot(gg, gg), dot(pp, gg), dot(pp, pp) - R * R);
}

/** The same to an upright cone whose radius is r0 + k·z. */
export function hitCone(p, g, r0, k) {
  const r = r0 + k * p[2], q = k * g[2];
  return firstRoot(g[0] ** 2 + g[1] ** 2 - q * q, p[0] * g[0] + p[1] * g[1] - r * q, p[0] ** 2 + p[1] ** 2 - r * r);
}

/** Plate depths to test for a wall `t` thick, from the inside face to the outside. */
export const depths = (t) => (t > 0 ? Array.from({ length: 17 }, (_, i) => t * (i / 16 - 0.5)) : [0]);

/**
 * How far a line of the pattern runs before any part of its wall touches.
 * `from(q)` is where that line starts at depth q from mid-thickness. Lines that
 * miss are ignored, unless all do.
 */
export function runTo(from, g, t, hit) {
  const s = depths(t).map((q) => hit(from(q), g)).filter((x) => x !== null);
  return s.length ? Math.min(...s) : null;
}

export const along = (p, g, s) => add(p, mul(g, s));
