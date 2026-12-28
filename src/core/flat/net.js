/**
 * Unfolds a tree of flat faces into one blank: any plate with flanges or walls
 * folded along its edges, holes included. Faces are given in 3D on the surface
 * that ends up facing you, each listed anticlockwise from that side, meeting at
 * sharp corners. Every fold takes its bend allowance, as in flat/panels.js,
 * which does the same for a plain chain of faces.
 *
 * @module core/flat/net
 */

import { sub, dot, cross, norm3, add, mul, dist3 } from '../vec.js';
import { bendAllowance, insideSetback, outsideSetback } from '../bend.js';
import { ringToPoints } from '../flat.js';
import { polygonNormal } from './panels.js';
import { arcPath, rectPath, reversePath } from './path.js';
import { earClip } from './mesh.js';

/**
 * @typedef {object} Face
 * @property {number[][]} pts   corners in 3D
 * @property {string[]} edges   edge id of each side, from corner i to i + 1
 * @property {number} [on]      index of the face it is folded from; the first face has none
 * @property {Record<number, number>} [relief] corners of the shared side to pull in along it, in mm, where two
 *   folded edges would meet end to end
 * @property {Record<number, number>} [stop] how far a side that is welded, not bent, stops short of its corner line
 * @property {number[][][]} [holes] closed paths in the face's own plane, see `frame`
 */

/** The plane of a face: origin at its first corner, x along its first side. */
export function frame(pts) {
  const n = polygonNormal(pts), ex = norm3(sub(pts[1], pts[0])), ey = cross(n, ex);
  return {
    n,
    flat: (p) => { const d = sub(p, pts[0]); return [dot(d, ex), dot(d, ey)]; },
    space: (q) => add(pts[0], add(mul(ex, q[0]), mul(ey, q[1]))),
  };
}

const lineMeet = (p, d, q, e) => {
  const c = d[0] * e[1] - d[1] * e[0];
  if (Math.abs(c) < 1e-9) return null;
  const s = ((q[0] - p[0]) * e[1] - (q[1] - p[1]) * e[0]) / c;
  return [p[0] + d[0] * s, p[1] + d[1] * s];
};
const unit2 = (a, b) => { const L = Math.hypot(b[0] - a[0], b[1] - a[1]); return [(b[0] - a[0]) / L, (b[1] - a[1]) / L]; };

/** Corners of a polygon after moving each side in by `cut[i]`. */
function trimmed(pts, cut) {
  const n = pts.length;
  const side = pts.map((p, i) => { const d = unit2(p, pts[(i + 1) % n]); return { d, p: [p[0] - d[1] * cut[i], p[1] + d[0] * cut[i]] }; });
  const out = pts.map((_, i) => { const a = side[(i - 1 + n) % n], b = side[i]; return lineMeet(a.p, a.d, b.p, b.d) || b.p; });
  // Where a curved edge runs into a bend, the bend can swallow several of its short chords.
  pts.forEach((_, i) => {
    if (!(cut[i] > 0)) return;
    const { d, p } = side[i], inset = (q) => d[0] * (q[1] - p[1]) - d[1] * (q[0] - p[0]);
    for (const way of [1, -1]) {
      const gone = [way > 0 ? (i + 1) % n : i];
      for (let j = gone[0]; gone.length < n - 2; j = gone.at(-1)) {
        const next = (j + way + n) % n;
        if (cut[way > 0 ? j : next] > 0) break;
        if (inset(pts[next]) >= 0) { if (gone.length > 1) { const q = lineMeet(p, d, pts[j], unit2(pts[j], pts[next])) || pts[next]; gone.forEach((k) => { out[k] = q; }); } break; }
        gone.push(next);
      }
    }
  });
  return out;
}

/**
 * @param {Face[]} faces the first is the one the rest unfold from
 * @param {{r:number, k:number, t:number}} bend
 * @returns {Record<string, any>} raw piece, or `{ problem: 'bend' | 'hole', face }` when bends leave no
 *   flat on a face or a hole runs into a bend
 */
export function unfoldNet(faces, bend) {
  /** @type {Record<string, any>[]} */
  const nodes = faces.map((f) => { const fr = frame(f.pts); return { ...f, fr, flat: f.pts.map(fr.flat), kids: new Map(), cut: f.pts.map((_, i) => f.stop?.[i] || 0), move: (p) => p }; });
  const folds = [];
  nodes.forEach((B, i) => {
    if (!i) return;
    const A = nodes[B.on ?? i - 1], n = A.pts.length, m = B.pts.length;
    const near = (p, q) => dist3(p, q) < 1e-6;
    let ia = -1, ib = -1;
    for (let a = 0; a < n && ia < 0; a++) ib = B.pts.findIndex((q, b) => near(A.pts[a], B.pts[(b + 1) % m]) && near(A.pts[(a + 1) % n], q)), ia = ib < 0 ? -1 : a;
    if (ia < 0) throw new Error('unfoldNet: a face does not share an edge with the one it folds from');
    const angle = Math.acos(Math.max(-1, Math.min(1, dot(A.fr.n, B.fr.n))));
    const middle = mul(B.pts.reduce((s, p) => add(s, p), [0, 0, 0]), 1 / m);
    const dir = dot(A.fr.n, sub(middle, A.pts[ia])) >= 0 ? 'up' : 'down', bent = angle > 1e-7;
    const sb = !bent ? 0 : dir === 'up' ? insideSetback(angle, bend.r) : outsideSetback(angle, bend.r, bend.t);
    const allowance = bent ? bendAllowance(angle, bend.r, bend.t, bend.k) : 0;
    A.cut[ia] = sb; B.cut[ib] = sb;
    // Lay B beyond the shared side, then slide it by what the bend uses.
    const p = A.move(A.flat[ia]), q = A.move(A.flat[(ia + 1) % n]), u = unit2(p, q), w = unit2(B.flat[(ib + 1) % m], B.flat[ib]), o = B.flat[(ib + 1) % m];
    const c = u[0] * w[0] + u[1] * w[1], s = u[1] * w[0] - u[0] * w[1], shift = allowance - 2 * sb;
    B.move = ([x, y, b]) => {
      const X = x - o[0], Y = y - o[1], r = [p[0] + X * c - Y * s + u[1] * shift, p[1] + X * s + Y * c - u[0] * shift];
      return b ? [...r, b] : r;
    };
    B.entry = ib;
    A.kids.set(ia, B);
    if (bent) folds.push({ A, B, ia, ib, angle, dir, radius: bend.r, allowance });
  });
  for (const [i, f] of nodes.entries()) {
    const own = trimmed(f.flat, f.cut), n = own.length;
    const ok = own.every((p, j) => { const q = own[(j + 1) % n], d = unit2(f.flat[j], f.flat[(j + 1) % n]); return (q[0] - p[0]) * d[0] + (q[1] - p[1]) * d[1] > -1e-9; });
    if (!ok) return { problem: 'bend', face: i };
    for (const h of f.holes || []) {
      const clear = ringToPoints(h).every(([x, y]) => own.every((p, j) => { const d = unit2(f.flat[j], f.flat[(j + 1) % n]); return d[0] * (y - p[1]) - d[1] * (x - p[0]) > 1e-9; }));
      if (!clear) return { problem: 'hole', face: i };
    }
    for (const [c, d] of Object.entries(f.relief || {})) {
      const j = Number(c), u = unit2(own[f.entry], own[(f.entry + 1) % n]), way = j === f.entry ? d : -d;
      own[j] = [own[j][0] + u[0] * way, own[j][1] + u[1] * way];
    }
    f.at = own.map(f.move);
  }
  const out = [];
  const walk = (f) => {
    const n = f.at.length, from = f.entry === undefined ? 0 : f.entry + 1, count = f.entry === undefined ? n : n - 1;
    for (let k = 0; k < count; k++) {
      const i = (from + k) % n, kid = f.kids.get(i);
      // Across a bend the outline carries on along the free side of the folded face.
      out.push({ p: f.at[i], e: kid ? kid.edges[(kid.entry + 1) % kid.edges.length] : f.edges[i] });
      if (kid) { walk(kid); const m = kid.at.length; out.push({ p: kid.at[kid.entry], e: kid.edges[(kid.entry - 1 + m) % m] }); }
    }
  };
  walk(nodes[0]);
  const kept = out.filter((w, i) => { const q = out[(i + 1) % out.length].p; return Math.hypot(w.p[0] - q[0], w.p[1] - q[1]) > 1e-9; });
  const half = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  return {
    contour: kept.map((w) => [w.p[0], w.p[1], 0]), edges: kept.map((w) => (w.e === 'fold' ? 'free' : w.e)), // where bends meet, a sliver of the fold line is a cut edge
    folds: folds.map(({ A, B, ia, ib, ...d }) => ({
      ...d, a: half(A.at[ia], B.at[(ib + 1) % B.at.length]), b: half(A.at[(ia + 1) % A.at.length], B.at[ib]),
    })),
    holes: nodes.flatMap((f) => (f.holes || []).map((h) => h.map(f.move))),
  };
}

/* ------------------------------------------------------------------- holes */

/** Round or rectangular opening centred at x, y in a face. */
export const roundHole = (x, y, d) => arcPath([x, y], d / 2, 0, 2 * Math.PI).slice(0, -1);
export const rectHole = (x, y, w, h) => rectPath(w, h, x - w / 2, y - h / 2);

/** @param {number[]} p @param {number[][]} ring */
const inside = (p, ring) => ring.reduce((hit, a, i) => {
  const [x, y] = p, b = ring[(i + 1) % ring.length];
  return (a[1] > y) !== (b[1] > y) && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0] ? !hit : hit;
}, false);
/** True when two openings overlap. They are both convex. */
export function holesClash(a, b) {
  const p = ringToPoints(a, 0.2), q = ringToPoints(b, 0.2);
  // Two crossing slots have no corner inside each other, so their sides are tested too.
  const cut = (a0, a1, b0, b1) => {
    const o = (u, v, w) => (v[0] - u[0]) * (w[1] - u[1]) - (v[1] - u[1]) * (w[0] - u[0]);
    return o(a0, a1, b0) * o(a0, a1, b1) < 0 && o(b0, b1, a0) * o(b0, b1, a1) < 0;
  };
  return p.some((x) => inside(x, q)) || q.some((x) => inside(x, p))
    || p.some((x, i) => q.some((y, j) => cut(x, p[(i + 1) % p.length], y, q[(j + 1) % q.length])));
}

/** Add a face to a preview with its openings left open. `front` is false when the face is listed as seen from inside. */
export function showFace(mesh, face, front = false) {
  const fr = frame(face.pts);
  let ring = face.pts.map(fr.flat);
  const marks = new Set(), n = ring.length;
  for (const h of (face.holes || []).map((x) => ringToPoints(reversePath(x), 1)).sort((a, b) => Math.max(...b.map((p) => p[0])) - Math.max(...a.map((p) => p[0])))) {
    // Join the opening to the outline by a slit between the two closest points that see each other.
    let best = null;
    ring.forEach((p, i) => h.forEach((q, j) => {
      const d = Math.hypot(p[0] - q[0], p[1] - q[1]);
      if (best && d >= best.d) return;
      const mid = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
      if (inside(mid, ring) || ring.length === n) best = { i, j, d };
    }));
    const { i, j } = best;
    ring = [...ring.slice(0, i + 1), ...h.slice(j), ...h.slice(0, j + 1), ...ring.slice(i)];
  }
  // Slits appear twice in the ring; only true edges are drawn.
  const key = (p) => `${p[0].toFixed(6)},${p[1].toFixed(6)}`;
  const seen = new Map();
  ring.forEach((p, i) => { const q = ring[(i + 1) % ring.length], k = [key(p), key(q)].sort().join('|'); seen.set(k, (seen.get(k) || 0) + 1); });
  ring.forEach((p, i) => { const q = ring[(i + 1) % ring.length]; if (seen.get([key(p), key(q)].sort().join('|')) < 2) marks.add(i); });
  const ids = ring.map((p) => mesh.verts.push(fr.space(p)) - 1);
  for (const [a, b, c] of earClip(ring)) { if (front) mesh._tri(ids[a], ids[b], ids[c], ''); else mesh._tri(ids[c], ids[b], ids[a], ''); }
  ids.forEach((id, i) => { if (marks.has(i)) mesh._edge(id, ids[(i + 1) % ids.length], 'wire'); });
}
