/**
 * Dimension primitives drawn as plain geometry (extension lines, dimension
 * line, solid arrow heads, text). Exploded dimensions are deliberate: they read
 * identically in every CAD, CAM and laser nesting package, with no dimension
 * style, text style or units to negotiate.
 *
 * @module draw/dims
 */

import { LAYERS } from './drawing.js';

/** Default proportions, scaled by the drawing's `h` (text height in mm). */
export const dimStyle = (h) => ({
  h,
  arrow: h * 0.9,
  gap: h * 0.5,        // gap between the measured point and its extension line
  extend: h * 0.6,     // extension line overshoot past the dimension line
  textGap: h * 0.35,
});

const fmt = (v, dp = 1) => {
  const n = Math.abs(v) < 5e-4 ? 0 : v;
  return dp === 0 ? String(Math.round(n)) : n.toFixed(dp);
};

/**
 * Aligned dimension between two points, offset perpendicular to them.
 * @param {import('./drawing.js').Drawing} dw
 * @param {number[]} p1
 * @param {number[]} p2
 * @param {number} off perpendicular offset (sign chooses the side)
 * @param {string} [label] defaults to the measured length
 * @param {Record<string, any>} [st] proportions from dimStyle()
 */
export function dimAligned(dw, p1, p2, off, label, st) {
  const L = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);
  if (L < 1e-9) return dw;
  const ux = (p2[0] - p1[0]) / L, uy = (p2[1] - p1[1]) / L;
  const nx = -uy, ny = ux;
  const s = st || dimStyle(Math.max(L / 12, 1));
  const q1 = [p1[0] + nx * off, p1[1] + ny * off];
  const q2 = [p2[0] + nx * off, p2[1] + ny * off];
  const sg = Math.sign(off) || 1;
  // extension lines
  dw.line([p1[0] + nx * sg * s.gap, p1[1] + ny * sg * s.gap], [q1[0] + nx * sg * s.extend, q1[1] + ny * sg * s.extend], LAYERS.DIM);
  dw.line([p2[0] + nx * sg * s.gap, p2[1] + ny * sg * s.gap], [q2[0] + nx * sg * s.extend, q2[1] + ny * sg * s.extend], LAYERS.DIM);
  dw.line(q1, q2, LAYERS.DIM);
  arrow(dw, q1, [ux, uy], s.arrow);
  arrow(dw, q2, [-ux, -uy], s.arrow);
  let rot = (Math.atan2(uy, ux) * 180) / Math.PI;
  if (rot > 90 || rot <= -90) rot += 180;
  const mid = [(q1[0] + q2[0]) / 2, (q1[1] + q2[1]) / 2];
  const rr = (rot * Math.PI) / 180;
  const tx = mid[0] - Math.sin(rr) * s.textGap;
  const ty = mid[1] + Math.cos(rr) * s.textGap;
  dw.text([tx, ty], label ?? fmt(L), s.h, { rot, anchor: 'middle', layer: LAYERS.DIM });
  return dw;
}

/** Horizontal dimension placed at height `y`. */
export function dimH(dw, p1, p2, y, label, st) {
  const s = st || dimStyle(Math.max(Math.abs(p2[0] - p1[0]) / 14, 1));
  const a = [p1[0], y], b = [p2[0], y];
  const dir = Math.sign(y - Math.max(p1[1], p2[1])) || -1;
  dw.line([p1[0], p1[1] + dir * s.gap], [p1[0], y + dir * s.extend], LAYERS.DIM);
  dw.line([p2[0], p2[1] + dir * s.gap], [p2[0], y + dir * s.extend], LAYERS.DIM);
  dw.line(a, b, LAYERS.DIM);
  const ux = Math.sign(b[0] - a[0]) || 1;
  arrow(dw, a, [ux, 0], s.arrow);
  arrow(dw, b, [-ux, 0], s.arrow);
  dw.text([(a[0] + b[0]) / 2, y + s.textGap], label ?? fmt(Math.abs(p2[0] - p1[0])), s.h, { anchor: 'middle', layer: LAYERS.DIM });
  return dw;
}

/** Vertical dimension placed at abscissa `x`. */
export function dimV(dw, p1, p2, x, label, st) {
  const s = st || dimStyle(Math.max(Math.abs(p2[1] - p1[1]) / 14, 1));
  const a = [x, p1[1]], b = [x, p2[1]];
  const dir = Math.sign(x - Math.max(p1[0], p2[0])) || -1;
  dw.line([p1[0] + dir * s.gap, p1[1]], [x + dir * s.extend, p1[1]], LAYERS.DIM);
  dw.line([p2[0] + dir * s.gap, p2[1]], [x + dir * s.extend, p2[1]], LAYERS.DIM);
  dw.line(a, b, LAYERS.DIM);
  const uy = Math.sign(b[1] - a[1]) || 1;
  arrow(dw, a, [0, uy], s.arrow);
  arrow(dw, b, [0, -uy], s.arrow);
  dw.text([x - s.textGap, (a[1] + b[1]) / 2], label ?? fmt(Math.abs(p2[1] - p1[1])), s.h, { rot: 90, anchor: 'middle', layer: LAYERS.DIM });
  return dw;
}

/** Leader line with text at the tail. */
export function leader(dw, from, to, label, h, layer = LAYERS.NOTE) {
  dw.line(from, to, layer);
  const s = dimStyle(h);
  arrow(dw, from, [to[0] - from[0], to[1] - from[1]], s.arrow, true);
  const right = to[0] >= from[0];
  dw.line(to, [to[0] + (right ? h : -h) * 1.2, to[1]], layer);
  dw.text([to[0] + (right ? h : -h) * 1.5, to[1] - h * 0.35], label, h, { anchor: right ? 'start' : 'end', layer });
  return dw;
}

/** Solid triangular arrow head at `p` pointing along `dir`. */
export function arrow(dw, p, dir, size, normalize = false) {
  let [dx, dy] = dir;
  const L = Math.hypot(dx, dy) || 1;
  if (normalize || Math.abs(L - 1) > 1e-9) { dx /= L; dy /= L; }
  const nx = -dy, ny = dx;
  const b = [p[0] + dx * size, p[1] + dy * size];
  dw.solid([
    p,
    [b[0] + nx * size * 0.16, b[1] + ny * size * 0.16],
    [b[0] - nx * size * 0.16, b[1] - ny * size * 0.16],
  ], LAYERS.DIM);
  return dw;
}

/** Short text tag placed just off the middle of an edge, aligned to it. */
export function edgeLabel(dw, a, b, label, h, layer = LAYERS.TEXT, frac = 0.5) {
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
  if (L < h) return dw;
  let rot = (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI;
  if (rot > 90 || rot <= -90) rot += 180;
  const rr = (rot * Math.PI) / 180;
  const mx = a[0] + (b[0] - a[0]) * frac, my = a[1] + (b[1] - a[1]) * frac;
  dw.text([mx - Math.sin(rr) * h * 0.45, my + Math.cos(rr) * h * 0.45], label, h, { rot, anchor: 'middle', layer });
  return dw;
}

export { fmt as fmtLen };
