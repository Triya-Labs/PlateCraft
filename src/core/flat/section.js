/**
 * Flat-oval sections: two half circles joined by straight sides. A round pipe is
 * the case with no straight sides.
 *
 * A section is walked anticlockwise as seen from the outlet, as in flat/rolled.js,
 * so patterns come out with the outside face up. `u` and `v` are the two
 * directions across the pipe; the long side may lie along either.
 *
 * @module core/flat/section
 */

const TAU = 2 * Math.PI;

/** Sizes of an oval `a` along u by `b` along v: end radius and half the straight side each way. */
export function ovalOf(a, b) {
  const r = Math.min(a, b) / 2;
  return { a, b, r, fu: a / 2 - r, fv: b / 2 - r, girth: TAU * r + 2 * (Math.max(a, b) - 2 * r) };
}

/** Point, outward normal and position on the oval at a distance `s` round from the +u side. */
export function ovalAt({ r, fu, fv, girth }, s) {
  let left = ((s % girth) + girth) % girth;
  // Quarter by quarter: the half side, the arc, the next half side.
  for (let q = 0; ; q = (q + 1) % 4) {
    const c = [Math.cos((q * Math.PI) / 2), Math.sin((q * Math.PI) / 2)].map(Math.round);
    const first = q % 2 ? fu : fv, second = q % 2 ? fv : fu;
    const turn = (u, v) => ({ u: c[0] * u - c[1] * v, v: c[1] * u + c[0] * v });
    const at = (u, v, nu, nv) => { const p = turn(u, v), n = turn(nu, nv); return { ...p, nu: n.u, nv: n.v }; };
    if (left <= first) return at(r + second, left, 1, 0);
    left -= first;
    const arc = (r * Math.PI) / 2;
    if (left <= arc) { const w = left / r; return at(second + r * Math.cos(w), first + r * Math.sin(w), Math.cos(w), Math.sin(w)); }
    left -= arc;
    if (left < second) return at(second - left, first + r, 0, 1);
    left -= second;
  }
}

/** Places round the oval worth a marking line: each half circle in equal parts, and the middle of each side. */
export function ovalMarks(o, divisions) {
  const per = Math.max(1, Math.round(divisions / 4)), arc = (o.r * Math.PI) / 2, out = [];
  let s = 0;
  for (let q = 0; q < 4; q++) {
    out.push(s);
    s += q % 2 ? o.fu : o.fv;
    for (let i = 0; i <= per; i++) out.push(s + (arc * i) / per);
    s += arc + (q % 2 ? o.fv : o.fu);
  }
  return out.map((x) => (x > o.girth - 1e-7 ? 0 : x)).sort((x, y) => x - y).filter((x, i, l) => !i || x - l[i - 1] > 1e-7);
}

/**
 * Unroll a pipe of this section between `lo` and `hi`, functions of a point on it.
 * @param {ReturnType<typeof ovalOf>} o
 * @param {Record<string, any>} spec {from, divisions, lo, hi, edgeLo, edgeHi, step} `from` is the seam, as a distance round
 */
export function unrollOval(o, { from = 0, divisions = 16, lo, hi, edgeLo, edgeHi, step = o.girth / 360 }) {
  const { girth } = o;
  const marks = [from, ...ovalMarks(o, divisions)].map((m) => ((m - from) % girth + girth) % girth)
    .map((x) => (x > girth - 1e-7 ? 0 : x)).sort((a, b) => a - b).filter((x, i, l) => !i || x - l[i - 1] > 1e-7);
  marks.push(girth);
  const g = [];
  marks.forEach((x, i) => {
    g.push({ x, mark: true });
    if (i === marks.length - 1) return;
    const n = Math.max(1, Math.ceil((marks[i + 1] - x) / step));
    for (let k = 1; k < n; k++) g.push({ x: x + ((marks[i + 1] - x) * k) / n, mark: false });
  });
  const pts = g.map((s) => { const q = ovalAt(o, from + s.x); return { ...s, q, lo: lo(q), hi: hi(q) }; });
  const last = pts.length - 1;
  return {
    contour: [...pts.map((s) => [s.x, s.lo, 0]), ...pts.slice().reverse().map((s) => [s.x, s.hi, 0])],
    edges: [...pts.map((_, i) => (i < last ? edgeLo : 'seam2')), ...pts.map((_, i) => (i < last ? edgeHi : 'seam1'))],
    ordinates: pts.filter((s) => s.mark).map((s, i) => ({ n: i + 1, x: s.x, lo: s.lo, hi: s.hi })),
    face: 'outside',
  };
}

/** Points round the oval for a preview, starting at `from`. */
export function ovalRing(o, from = 0, n = 72) {
  return Array.from({ length: n }, (_, i) => ovalAt(o, from + (o.girth * i) / n));
}

/** How far a point is inside the oval; negative outside. */
export function ovalDepth(o, u, v) {
  const du = Math.max(0, Math.abs(u) - o.fu), dv = Math.max(0, Math.abs(v) - o.fv);
  return o.r - Math.hypot(du, dv);
}
