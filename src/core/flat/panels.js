/**
 * Flat panels and bends.
 *
 * Fittings made from flat plate are worked out on their inside surface: plates
 * that are welded at a corner meet along the inside corner line, and a fold
 * takes its bend allowance.
 *
 * @module core/flat/panels
 */

import { sub, dot, cross, norm3, add, mul, dist3 } from '../vec.js';
import { bendAllowance, insideSetback, outsideSetback } from '../bend.js';
import { bulgeArc } from '../flat.js';

/** Tangent line to the sharp inside-surface corner, for a fold seen from inside. */
const setbackOf = (angle, dir, { r, t }) => (dir === 'up' ? insideSetback(angle, r) : outsideSetback(angle, r, t));

const TURN = 1e-7;

/** Unit normal of a planar polygon (Newell), on the side it reads anticlockwise from. */
export function polygonNormal(pts) {
  let n = [0, 0, 0];
  for (let i = 0; i < pts.length; i++) n = add(n, cross(sub(pts[i], pts[0]), sub(pts[(i + 1) % pts.length], pts[0])));
  return norm3(n);
}

/** Largest distance of a point from the polygon's plane. */
export function planarity(pts) {
  const n = polygonNormal(pts);
  return Math.max(...pts.map((p) => Math.abs(dot(sub(p, pts[0]), n))));
}

/**
 * Lay a chain of flat faces out as one blank. Each face shares one edge with
 * the next and is listed anticlockwise as seen from inside the part, which is
 * the face that ends up facing you.
 *
 * @param {{pts:number[][], edges:string[]}[]} faces
 * @param {{r:number, k:number, t:number}} bend
 * @returns {{contour, edges, folds}} raw piece, inside face up
 */
export function unfoldChain(faces, bend) {
  /** @type {Record<string, any>[]} */
  const flat = faces.map((f) => ({ ...layFlat(f.pts), edges: f.edges, n: polygonNormal(f.pts), src: f.pts }));
  const folds = [];

  for (let i = 0; i < flat.length - 1; i++) {
    const A = flat[i], B = flat[i + 1];
    const [ia, ib] = sharedEdge(A.src, B.src);
    A.exit = ia; B.entry = ib;
    // Put B on the far side of the shared edge, true to its sharp corner.
    const n = A.pts.length, m = B.pts.length;
    const p = A.pts[ia], q = A.pts[(ia + 1) % n];
    const move = rigid(B.pts[(ib + 1) % m], B.pts[ib], p, q);
    B.pts = B.pts.map(move);

    const angle = Math.acos(Math.max(-1, Math.min(1, dot(A.n, B.n))));
    const far = add(B.src[(ib + 2) % m], mul(B.src[ib], -1));
    const dir = dot(A.n, far) >= 0 ? 'up' : 'down';
    const bent = angle > TURN;
    const sb = bent ? setbackOf(angle, dir, bend) : 0;
    const ba = bent ? bendAllowance(angle, bend.r, bend.t, bend.k) : 0;
    // Outward normal of A's edge, for an anticlockwise polygon.
    const L = Math.hypot(q[0] - p[0], q[1] - p[1]);
    const out = [(q[1] - p[1]) / L, -(q[0] - p[0]) / L];
    const shift = ba - 2 * sb;
    B.pts = B.pts.map((r) => [r[0] + out[0] * shift, r[1] + out[1] * shift]);
    A.exitCut = sb; B.entryCut = sb;
    if (bent) folds.push({ i, angle, dir, radius: bend.r, allowance: ba });
  }

  // Trim each face back to its tangent lines, then walk round the blank.
  const near = [], back = [];
  flat.forEach((f, i) => {
    const n = f.pts.length;
    const at = (k) => trimmed(f, k);
    const run = (from, to) => { // vertices from..to inclusive, anticlockwise
      const r = [];
      for (let k = from; ; k = (k + 1) % n) { r.push({ p: at(k), e: f.edges[k] }); if (k === to) break; }
      return r;
    };
    const next = (k) => (k + 1) % n;
    if (f.entry === undefined && f.exit === undefined) near.push(...run(0, n - 1));
    else if (f.entry === undefined) near.push(...run(next(f.exit), f.exit));
    else if (f.exit === undefined) near.push(...run(next(f.entry), f.entry));
    else {
      near.push(...run(next(f.entry), f.exit));
      back.unshift(...run(next(f.exit), f.entry));
    }
    if (i < flat.length - 1) {
      // The free edge carries on across the bend.
      const last = near.at(-1);
      last.e = f.edges[(f.exit - 1 + n) % n];
    }
  });
  const walk = [...near, ...back];
  // The far side of each bend also belongs to the free edge beside it.
  flat.forEach((f) => {
    if (f.entry === undefined) return;
    const n = f.pts.length, p = trimmed(f, f.entry);
    const hit = walk.find((w) => Math.hypot(w.p[0] - p[0], w.p[1] - p[1]) < 1e-9 && w.e === f.edges[f.entry]);
    if (hit) hit.e = f.edges[(f.entry - 1 + n) % n];
  });

  for (const d of folds) {
    const A = flat[d.i], B = flat[d.i + 1];
    const a0 = trimmed(A, A.exit), a1 = trimmed(A, (A.exit + 1) % A.pts.length);
    const b1 = trimmed(B, B.entry), b0 = trimmed(B, (B.entry + 1) % B.pts.length);
    d.a = [(a0[0] + b0[0]) / 2, (a0[1] + b0[1]) / 2];
    d.b = [(a1[0] + b1[0]) / 2, (a1[1] + b1[1]) / 2];
    delete d.i;
  }
  return { contour: walk.map((w) => [w.p[0], w.p[1], 0]), edges: walk.map((w) => w.e), folds };
}

/** A vertex moved along its free edge to the tangent line of the bend beside it. */
function trimmed(f, k) {
  const n = f.pts.length;
  const p = f.pts[k];
  const slide = (edge, cut, other) => {
    const a = f.pts[edge], b = f.pts[(edge + 1) % n], o = f.pts[other];
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const depth = Math.abs((b[0] - a[0]) * (o[1] - a[1]) - (b[1] - a[1]) * (o[0] - a[0])) / L;
    const s = cut / depth;
    return [p[0] + (o[0] - p[0]) * s, p[1] + (o[1] - p[1]) * s];
  };
  for (const [edge, cut] of [[f.exit, f.exitCut], [f.entry, f.entryCut]]) {
    if (edge === undefined || !cut) continue;
    if (k === edge) return slide(edge, cut, (k - 1 + n) % n);
    if (k === (edge + 1) % n) return slide(edge, cut, (k + 1) % n);
  }
  return p;
}

/** True shape of a planar polygon, first edge along +X. */
function layFlat(pts) {
  const n = polygonNormal(pts);
  const ex = norm3(sub(pts[1], pts[0]));
  const ey = cross(n, ex);
  return { pts: pts.map((p) => { const d = sub(p, pts[0]); return [dot(d, ex), dot(d, ey)]; }) };
}

function sharedEdge(a, b) {
  const near = (p, q) => dist3(p, q) < 1e-6;
  for (let i = 0; i < a.length; i++) {
    for (let j = 0; j < b.length; j++) {
      if (near(a[i], b[(j + 1) % b.length]) && near(a[(i + 1) % a.length], b[j])) return [i, j];
    }
  }
  throw new Error('unfoldChain: neighbouring faces do not share an edge');
}

/** The rigid motion taking p→P and the direction p→q onto P→Q. */
function rigid(p, q, P, Q) {
  const r = Math.atan2(Q[1] - P[1], Q[0] - P[0]) - Math.atan2(q[1] - p[1], q[0] - p[0]);
  const c = Math.cos(r), s = Math.sin(r);
  return (v) => { const x = v[0] - p[0], y = v[1] - p[1]; return [P[0] + x * c - y * s, P[1] + x * s + y * c]; };
}

/**
 * The plate that wraps one edge of a flat cheek: straight runs, rolled arcs and
 * sharp folds, laid out straight. The path is the inside line of the plate.
 *
 * @param {number[][]} path open path [x, y, bulge]
 * @param {number} width plate width, cheek to cheek
 * @param {'left'|'right'} inside which side of the path the duct is on
 * @returns {Record<string, any>|null} raw piece, inside face up, or null when the bends leave no flat
 */
export function wrapStrip(path, width, inside, bend) {
  const hand = inside === 'left' ? 1 : -1;
  const n = path.length;
  const dirAt = (i, end) => {
    const p = path[i], q = path[i + 1], arc = bulgeArc(p, q, p[2]);
    if (!arc) return Math.atan2(q[1] - p[1], q[0] - p[0]);
    return arc.start + (end ? arc.sweep : 0) + (Math.sign(arc.sweep) * Math.PI) / 2;
  };
  let x = 0;
  const folds = [], marks = [], rolls = [];
  let start = 0;
  for (let i = 0; i < n - 1; i++) {
    const p = path[i], q = path[i + 1], arc = bulgeArc(p, q, p[2]);
    // Metal lies away from the duct, so an arc that curls round the duct grows.
    let len = arc
      ? Math.abs(arc.sweep) * (arc.r + (Math.sign(arc.sweep) * hand * bend.t) / 2)
      : Math.hypot(q[0] - p[0], q[1] - p[1]);
    len -= start;
    start = 0;
    let fold = null;
    if (i < n - 2) {
      const turn = wrapAngle(dirAt(i + 1, false) - dirAt(i, true));
      if (Math.abs(turn) > 1e-6) {
        const up = turn * hand > 0;
        const A = Math.abs(turn);
        const sb = setbackOf(A, up ? 'up' : 'down', bend);
        const ba = bendAllowance(A, bend.r, bend.t, bend.k);
        len -= sb; start = sb;
        fold = { angle: A, dir: up ? 'up' : 'down', radius: bend.r, allowance: ba };
      }
    }
    if (len < -1e-9) return null;               // no straight left between bends
    if (arc) {
      marks.push(x, x + len);
      rolls.push({ from: x, to: x + len, radius: arc.r });
    }
    x += len;
    if (fold) {
      const at = x + fold.allowance / 2;
      folds.push({ a: [at, 0], b: [at, width], ...fold });
      x += fold.allowance;
    }
  }
  const inner = [...new Set(marks)].filter((m) => m > 1e-6 && m < x - 1e-6).map((m) => ({ a: [m, 0], b: [m, width] }));
  return {
    contour: [[0, 0, 0], [x, 0, 0], [x, width, 0], [0, width, 0]],
    edges: ['seam2', 'end2', 'seam2', 'end1'], folds, marks: inner, rolls, length: x,
  };
}

const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));

/* ---------------------------------------------------------- four-sided tubes */

export const SIDES = ['front', 'right', 'back', 'left'];

/**
 * Faces of a duct that stays rectangular from one ring of four corners to the
 * next. Corners run anticlockwise seen from the outlet, starting front left.
 * Returns `faces[side][step]`, each anticlockwise seen from inside.
 */
export function tubeFaces(rings) {
  return SIDES.map((_, j) => {
    const k = (j + 1) % 4;
    // At every corner a front or back plate meets a side plate, so each joint
    // has a first and a second side however the duct is split.
    const seam = j % 2 ? 'seam2' : 'seam1';
    const col = [];
    for (let i = 0; i < rings.length - 1; i++) {
      col.push({
        pts: [rings[i][k], rings[i][j], rings[i + 1][j], rings[i + 1][k]],
        edges: [i ? 'fold' : 'end1', seam, i < rings.length - 2 ? 'fold' : 'end2', seam],
      });
    }
    return col;
  });
}

export const TUBE_SPLITS = [['one', 'One piece'], ['halves', 'Two halves'], ['cover', 'Three sides + cover'], ['panels', 'Four panels']];

const GROUPS = { one: [[0, 1, 2, 3]], halves: [[0, 1], [2, 3]], cover: [[3, 0, 1], [2]], panels: [[0], [1], [2], [3]] };

/** Blanks for a rectangular tube. More than one step can only be made as four panels. */
export function tubeBlanks(rings, split, bend) {
  const faces = tubeFaces(rings);
  const groups = rings.length > 2 ? GROUPS.panels : GROUPS[split] || GROUPS.panels;
  return groups.map((g) => {
    // Seen from inside, the sides follow each other right to left.
    const chain = g.length > 1 ? g.map((j) => faces[j][0]) : faces[g[0]];
    const raw = unfoldChain(chain, bend);
    const name = g.map((j) => SIDES[j]).join(' + ');
    return { ...raw, name: g.length === 4 ? 'Full wrap' : `${name[0].toUpperCase()}${name.slice(1)}`, face: 'inside' };
  });
}

/** Bend angle at each long corner, and the angle of that corner line to the ends. */
export function tubeCorners(rings, step = 0) {
  const faces = tubeFaces(rings);
  return [0, 1, 2, 3].map((k) => { // corner k lies between sides k-1 and k
    const n1 = polygonNormal(faces[(k + 3) % 4][step].pts), n2 = polygonNormal(faces[k][step].pts);
    const e = sub(rings[step + 1][k], rings[step][k]);
    return {
      bend: Math.acos(Math.max(-1, Math.min(1, dot(n1, n2)))),
      length: Math.hypot(...e),
      slope: Math.atan2(Math.abs(e[2]), Math.hypot(e[0], e[1])),
    };
  });
}

/** Corners that are folded rather than welded, by how the duct is split. */
export const foldedCorners = (split, steps) => (steps > 1 ? [] : { one: [1, 2, 3], halves: [1, 3], cover: [0, 1] }[split] || []);
