/**
 * Rolled plate: parallel-line development of cylinders and radial-line
 * development of cones. Both unroll exactly, so points on a cut are placed at
 * their true position and only the curve between samples is approximated.
 *
 * Patterns come out with the outside face up. Positions round the part are
 * angles, anticlockwise seen from the top end.
 *
 * @module core/flat/rolled
 */

import { arcPath } from './path.js';

export const TAU = 2 * Math.PI;
/** Samples round a full turn for a curved cut. */
export const FINE = 360;

/** Angles from `a0` to `a1`, fine enough to cut, always including the division lines. */
export function girthAngles(a0, a1, divisions) {
  const spans = Math.max(1, Math.round((divisions * Math.abs(a1 - a0)) / TAU));
  const per = Math.max(1, Math.ceil(FINE / divisions));
  const out = [];
  for (let i = 0; i <= spans * per; i++) out.push({ a: a0 + ((a1 - a0) * i) / (spans * per), mark: i % per === 0 });
  return out;
}

/**
 * Unroll part of a cylinder of radius `r` trimmed by `lo(a)` and `hi(a)`.
 * @param {Record<string, any>} o {r, from, to, divisions, lo, hi, first, edgeLo, edgeHi}
 */
export function unrollCylinder({ r, from = 0, to = TAU, divisions = 16, lo, hi, first = 1, edgeLo = 'end', edgeHi = 'end' }) {
  const g = girthAngles(from, to, divisions).map((s) => ({ ...s, x: r * (s.a - from), lo: lo(s.a), hi: hi(s.a) }));
  let n = first;
  const ordinates = g.filter((s) => s.mark).map((s) => ({ n: n++, x: s.x, lo: s.lo, hi: s.hi, angle: s.a }));
  const contour = [...g.map((s) => [s.x, s.lo, 0]), ...g.slice().reverse().map((s) => [s.x, s.hi, 0])];
  const edges = g.map((_, i) => (i < g.length - 1 ? edgeLo : 'seam2')).concat(g.map((_, i) => (i < g.length - 1 ? edgeHi : 'seam1')));
  return { contour, edges, ordinates, face: 'outside' };
}

/** Turn a pattern half a turn, so its square end sits on the bottom edge. */
export function halfTurn(raw) {
  const f = (p) => [-p[0], -p[1], p[2] || 0];
  const xy = (p) => [-p[0], -p[1]];
  return {
    ...raw,
    contour: raw.contour.map(f),
    holes: (raw.holes || []).map((h) => h.map(f)),
    marks: (raw.marks || []).map((m) => (m.path ? { ...m, path: m.path.map(f) } : { ...m, p: xy(m.p) })),
    ordinates: (raw.ordinates || []).map((o) => ({ ...o, x: -o.x, lo: -o.hi, hi: -o.lo })).reverse(),
  };
}

/**
 * Cone geometry from its mid-thickness end radii and height. `lean` is the half
 * angle at the apex; `up` tells whether the apex is above the base.
 */
export function coneOf(r1, r2, h) {
  const slant = Math.hypot(h, r1 - r2);
  const sin = Math.abs(r1 - r2) / slant;
  return { r1, r2, h, slant, sin, lean: Math.asin(Math.min(1, sin)), rho1: r1 / sin, rho2: r2 / sin, up: r1 > r2, sector: TAU * sin };
}

/** Where a point of the cone lands on the sheet, apex at the origin. */
export const coneAt = (cone, rho, a, mid) => {
  const w = (a - mid) * cone.sin;
  return [rho * Math.sin(w), (cone.up ? -1 : 1) * rho * Math.cos(w)];
};

/** Height above the base of a point `rho` from the apex along the slope. */
export const coneHeight = (cone, rho) => ((cone.up ? cone.rho1 - rho : rho - cone.rho1) * cone.h) / cone.slant;

/** Slope distance from the apex at height z above the base. */
export const coneRho = (cone, z) => cone.rho1 + ((cone.up ? -z : z) * cone.slant) / cone.h;

/** A plain sector with true arcs, from angle `from` to `to` round the cone. */
export function unrollCone(cone, from, to) {
  const half = ((to - from) * cone.sin) / 2;
  const axis = cone.up ? -Math.PI / 2 : Math.PI / 2;
  const arc = (r, s) => (r > 1e-9 ? arcPath([0, 0], r, axis - s * half, axis + s * half) : [[0, 0, 0]]);
  const outer = arc(Math.max(cone.rho1, cone.rho2), 1);
  const inner = arc(Math.min(cone.rho1, cone.rho2), -1);
  const contour = [...outer, ...inner];
  // Walked anticlockwise, the outer arc ends at the last seam when the apex is above.
  const [o, i] = cone.up ? ['end1', 'end2'] : ['end2', 'end1'];
  const [s, e] = cone.up ? ['seam2', 'seam1'] : ['seam1', 'seam2'];
  const edges = [...outer.map((_, k) => (k < outer.length - 1 ? o : s)), ...inner.map((_, k) => (k < inner.length - 1 ? i : e))];
  return { contour, edges, face: 'outside' };
}

/** A cone trimmed to `lo(a)` and `hi(a)`, given as slope distances from the apex. */
export function unrollConeTrimmed(cone, from, to, divisions, base, top) {
  const mid = (from + to) / 2;
  const g = girthAngles(from, to, divisions);
  const run = (f) => g.map((s) => [...coneAt(cone, f(s.a), s.a, mid), 0]);
  const contour = [...run(base), ...run(top).reverse()];
  const edges = [...g, ...g].map((_, i) => (i % g.length < g.length - 1 ? (i < g.length ? 'end1' : 'end2') : i < g.length ? 'seam2' : 'seam1'));
  const rays = g.filter((s) => s.mark).map((s, i) => ({
    n: i + 1, angle: s.a, base: base(s.a), top: top(s.a), a: coneAt(cone, base(s.a), s.a, mid), b: coneAt(cone, top(s.a), s.a, mid),
  }));
  return { contour, edges, rays, face: 'outside' };
}
