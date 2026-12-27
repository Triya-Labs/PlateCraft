/**
 * Minimal 3D/2D vector helpers.
 * Points are plain arrays: [x, y, z] or [x, y].
 * @module core/vec
 */

export const add = (a, b) => [a[0] + b[0], a[1] + b[1], (a[2] || 0) + (b[2] || 0)];
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], (a[2] || 0) - (b[2] || 0)];
export const mul = (a, s) => [a[0] * s, a[1] * s, (a[2] || 0) * s];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + (a[2] || 0) * (b[2] || 0);

export const cross = (a, b) => [
  (a[1] * (b[2] || 0)) - ((a[2] || 0) * b[1]),
  ((a[2] || 0) * b[0]) - (a[0] * (b[2] || 0)),
  (a[0] * b[1]) - (a[1] * b[0]),
];

export const len3 = (a) => Math.hypot(a[0], a[1], a[2] || 0);
export const norm3 = (a) => { const l = len3(a) || 1; return mul(a, 1 / l); };

/** Distance between two 3D points. */
export const dist3 = (p, q) => Math.hypot(q[0] - p[0], q[1] - p[1], (q[2] || 0) - (p[2] || 0));
/** Distance between two 2D points. */
export const dist2 = (p, q) => Math.hypot(q[0] - p[0], q[1] - p[1]);

/** Area of the 3D triangle p-q-r (half the cross-product magnitude). */
export function triArea(p, q, r) {
  return 0.5 * len3(cross(sub(q, p), sub(r, p)));
}

/** Unit normal of triangle p-q-r; returns [0,0,0] for a degenerate triangle. */
export function triNormal(p, q, r) {
  const n = cross(sub(q, p), sub(r, p));
  const l = len3(n);
  return l < 1e-12 ? [0, 0, 0] : mul(n, 1 / l);
}

/** Rodrigues rotation of vector `v` about unit axis `k` by `ang` radians. */
export function rotateAxis(v, k, ang) {
  const c = Math.cos(ang), s = Math.sin(ang);
  return add(add(mul(v, c), mul(cross(k, v), s)), mul(k, dot(k, v) * (1 - c)));
}

export const deg = (r) => (r * 180) / Math.PI;
export const rad = (d) => (d * Math.PI) / 180;

/** True when two points coincide within `eps`. */
export const same = (p, q, eps = 1e-7) => dist3(p, q) <= eps;
