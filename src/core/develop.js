/**
 * Flat-pattern development by triangulation.
 *
 * The surface is one edge-connected strip of triangles. Starting from a seed
 * edge laid on the sheet, every following triangle is placed by intersecting
 * two arcs — radius = the triangle's true 3D side lengths — and choosing the
 * solution on the far side of the shared edge. That is the pencil-and-trammel
 * method, done in double precision, so every developed edge is a true length by
 * construction.
 *
 * @module core/develop
 */

import { dist3, dist2, triArea, sub, cross, dot, norm3 } from './vec.js';
import { seamCuts, foldAcross, FLAT_FOLD_DEG } from './model.js';
import { STATION_NAMES, normalizeShape } from './profiles.js';
import { bendDeduction, bendOf, weldGap } from './bend.js';

/**
 * Intersection of circles (u, du) and (v, dv), picking the solution on the
 * opposite side of line u→v from the reference point `away`.
 * @returns {number[]|null} 2D point, or null when the circles cannot meet
 */
export function arcIntersect(u, du, v, dv, away) {
  const dx = v[0] - u[0], dy = v[1] - u[1];
  const d = Math.hypot(dx, dy);
  if (d < 1e-12) return null;
  const a = (du * du - dv * dv + d * d) / (2 * d);
  let h2 = du * du - a * a;
  const tol = 1e-6 * Math.max(1, du * du);
  if (h2 < -tol) return null;
  if (h2 < 0) h2 = 0;
  const h = Math.sqrt(h2);
  const mx = u[0] + (a * dx) / d, my = u[1] + (a * dy) / d;
  const c1 = [mx - (h * dy) / d, my + (h * dx) / d];
  const c2 = [mx + (h * dy) / d, my - (h * dx) / d];
  if (!away) return c1;
  const side = (q) => dx * (q[1] - u[1]) - dy * (q[0] - u[0]);
  return side(c1) * side(away) <= 0 ? c1 : c2;
}

/**
 * Unroll an ordered, edge-connected triangle list.
 * @param {number[][]} verts 3D vertices
 * @param {number[][]} tris triangles as index triples, consecutive ones sharing an edge
 * @param {{p0:number[], p1:number[], away:number[]}} seed
 *        placement of the first triangle's first two vertices
 * @returns {{dev:(number[]|null)[], ok:boolean, placed:number}}
 */
export function developStrip(verts, tris, seed) {
  const dev = new Array(verts.length).fill(null);
  if (!tris.length) return { dev, ok: false, placed: 0 };

  const first = tris[0];
  dev[first[0]] = seed.p0;
  dev[first[1]] = seed.p1;
  dev[first[2]] = arcIntersect(
    dev[first[0]], dist3(verts[first[0]], verts[first[2]]),
    dev[first[1]], dist3(verts[first[1]], verts[first[2]]),
    seed.away,
  );
  if (!dev[first[2]]) return { dev, ok: false, placed: 2 };

  let prev = first;
  let ok = true;
  for (let n = 1; n < tris.length; n++) {
    const t = tris[n];
    const placed = t.filter((id) => dev[id] !== null);
    const missing = t.filter((id) => dev[id] === null);
    if (missing.length === 0) { prev = t; continue; }
    if (missing.length > 1 || placed.length < 2) { ok = false; continue; }
    const nid = missing[0];
    // Reference point: the previous triangle's vertex not shared with this one.
    const refId = prev.find((id) => !t.includes(id) && dev[id] !== null);
    const ref = refId === undefined ? null : dev[refId];
    const q = arcIntersect(
      dev[placed[0]], dist3(verts[placed[0]], verts[nid]),
      dev[placed[1]], dist3(verts[placed[1]], verts[nid]),
      ref,
    );
    if (!q) { ok = false; continue; }
    dev[nid] = q;
    prev = t;
  }
  return { dev, ok, placed: dev.filter(Boolean).length };
}

/**
 * Develop the whole model into one or more sheet-metal pieces.
 *
 * Each piece gets its own local vertex list built by walking the ring from one
 * seam cut to the next. Walking locally (rather than reusing the model's welded
 * ring indices) is what lets a single full-ring piece open up at the seam: the
 * first and last stations are the same point in space but different vertices on
 * the sheet.
 *
 * @param {Record<string, any>} model result of buildModel()
 * @returns {{pieces:object[], seam:object, ok:boolean}}
 */
export function developModel(model) {
  const { M } = model;
  const seam = seamCuts(model);
  const cuts = Array.from(new Set(seam.cuts)).sort((a, b) => a - b);
  const nPieces = cuts.length;
  const pieces = [];

  for (let pi = 0; pi < nPieces; pi++) {
    const start = cuts[pi];
    const end = cuts[(pi + 1) % nPieces];
    const span = nPieces === 1 ? M : (((end - start) + M) % M);
    if (span <= 0) continue;
    pieces.push(developPiece(model, start, span, pi, nPieces));
  }
  return { pieces, seam, ok: pieces.every((p) => p.ok) };
}

/** Develop one piece spanning `span` quads starting at ring index `start`. */
export function developPiece(model, start, span, pi, nPieces) {
  const { M, verts, weldBase, weldTop } = model;

  // Local vertex table: base run s = 0..span, then top run s = 0..span.
  const basePts = [], topPts = [], ringAt = [];
  for (let s = 0; s <= span; s++) {
    const r = (start + s) % M;
    ringAt.push(r);
    basePts.push(verts[weldBase[r]]);
    topPts.push(verts[M + weldTop[r]]);
  }
  const wb = localWeld(basePts);
  const wt = localWeld(topPts);
  const nb = span + 1;
  const bIdx = (s) => wb[s];            // local id of base station s
  const tIdx = (s) => nb + wt[s];       // local id of top station s

  const lverts = new Array(nb * 2).fill(null);
  for (let s = 0; s <= span; s++) { lverts[bIdx(s)] = basePts[s]; lverts[tIdx(s)] = topPts[s]; }

  const tris = [];
  for (let s = 0; s < span; s++) {
    const q = model.quads[(start + s) % M];
    const a0 = bIdx(s), a1 = bIdx(s + 1), b0 = tIdx(s), b1 = tIdx(s + 1);
    const useForward = q.forward;
    const pair = useForward ? [[a0, b1, b0], [a0, a1, b1]] : [[a0, a1, b0], [a1, b1, b0]];
    for (const t of pair) {
      const [x, y, z] = t.map((i) => lverts[i]);
      const A = triArea(x, y, z);
      if (A < 1e-9) continue;
      tris.push({ v: t, area: A, quad: q.index, station: s, diagonal: useForward ? [a0, b1] : [a1, b0] });
    }
  }

  const res = tris.length
    ? developStrip(lverts, tris.map((t) => t.v), seedFor(lverts, tris))
    : { dev: [], ok: false };

  const baseIdx = [], topIdx = [];
  for (let s = 0; s <= span; s++) { baseIdx.push(bIdx(s)); topIdx.push(tIdx(s)); }

  const piece = {
    index: pi, startRing: start, endRing: (start + span) % M, span,
    ringAt, lverts, tris, dev: res.dev,
    baseIdx, topIdx,
    closed: nPieces === 1,
    ok: res.ok && baseIdx.every((i) => res.dev[i]) && topIdx.every((i) => res.dev[i]),
  };
  if (piece.ok) { orientPiece(piece); bendCorners(piece, model); weldCorners(piece, model); }
  piece.outline = pieceOutline(piece);
  piece.bounds = boundsOf(piece.outline);
  piece.selfOverlap = piece.ok ? polylineSelfIntersects(piece.outline) : false;
  piece.area = tris.reduce((s2, t) => s2 + t.area, 0);
  piece.name = pieceName(model, piece, nPieces);
  return piece;
}

/** Seed placement: first triangle's leading edge laid along +Y. */
function seedFor(lverts, tris) {
  const t0 = tris[0].v;
  const L = dist3(lverts[t0[0]], lverts[t0[1]]) || 1;
  return { p0: [0, 0], p1: [0, L], away: [-1, L / 2] };
}

/** Weld consecutive coincident points inside one piece (no ring closure). */
function localWeld(pts, eps = 1e-7) {
  const w = new Array(pts.length);
  w[0] = 0;
  for (let i = 1; i < pts.length; i++) w[i] = dist3(pts[i], pts[i - 1]) < eps ? w[i - 1] : i;
  return w;
}

/**
 * Rigid transform of a developed piece into shop-drawing orientation:
 * base girth along +X from the origin, top girth above it.
 */
function orientPiece(piece) {
  const d = piece.dev;
  const p0 = d[piece.baseIdx[0]];
  const p1 = d[piece.baseIdx[piece.baseIdx.length - 1]];
  let ang = 0;
  if (dist2(p0, p1) > 1e-9) ang = -Math.atan2(p1[1] - p0[1], p1[0] - p0[0]);
  const c = Math.cos(ang), s = Math.sin(ang);
  const xf = (p) => {
    const x = p[0] - p0[0], y = p[1] - p0[1];
    return [x * c - y * s, x * s + y * c];
  };
  for (let i = 0; i < d.length; i++) if (d[i]) d[i] = xf(d[i]);
  // Keep the top run above the base run. Rotate rather than mirror: a mirrored
  // pattern is the opposite hand, and the fold marks would end up on the wrong
  // face of the sheet.
  const mean = (ids) => ids.reduce((a, i) => a + (d[i] ? d[i][1] : 0), 0) / ids.length;
  if (mean(piece.topIdx) < mean(piece.baseIdx)) {
    for (let i = 0; i < d.length; i++) if (d[i]) d[i] = [-d[i][0], -d[i][1]];
  }
}

/** Is this ring position on a rolled curve (rather than a square corner or a straight side)? */
export function onCurve(shape, region) {
  const n = normalizeShape(shape);
  if (n.kind === 'ellipse') return true;
  if (region.type === 'corner') return n.radii[region.q] > 1e-9;
  const span = region.q % 2 ? n.x : n.y; // N and S sides run along X
  return span - n.radii[region.q] - n.radii[(region.q + 3) % 4] < 1e-9;
}

/**
 * Take the bend deduction out at every press-brake corner.
 *
 * The surface is built with sharp corners at mid-thickness, but metal goes round
 * a bend by the shorter neutral arc. The difference is a strip of constant width
 * centred on the fold line, so removing it is a plain shift of everything beyond
 * the fold. Folds that reach a rolled end are left alone: the curve already has
 * its true arc length. `netDev` keeps the uncorrected layout.
 */
function bendCorners(piece, model) {
  const { t, r, k } = bendOf(model.params);
  piece.netDev = piece.dev;
  piece.bends = 0;
  if (!(t > 0)) return;
  const { tris, lverts, dev } = piece;
  const nb = piece.span + 1;
  const curved = (i) => onCurve(i < nb ? model.baseShape : model.topShape, model.regions[piece.ringAt[i < nb ? i : i - nb]]);
  const shift = [[0, 0]];
  const folds = [];
  let removed = 0;
  for (let n = 1; n < tris.length; n++) {
    const a = tris[n - 1].v, b = tris[n].v;
    const [u, v] = a.filter((i) => b.includes(i));
    const { angle } = foldAcross(lverts, a, b, u);
    let D = 0;
    if (angle > FLAT_FOLD_DEG && !curved(u) && !curved(v)) D = bendDeduction((angle * Math.PI) / 180, r, t, k, 'mean');
    const L = dist2(dev[u], dev[v]);
    let nx = -(dev[v][1] - dev[u][1]) / L, ny = (dev[v][0] - dev[u][0]) / L;
    const apex = dev[b.find((i) => !a.includes(i))];
    if ((apex[0] - dev[u][0]) * nx + (apex[1] - dev[u][1]) * ny < 0) { nx = -nx; ny = -ny; }
    const s = shift[n - 1];
    shift.push([s[0] - nx * D, s[1] - ny * D]);
    if (D) { folds.push({ n, u, v }); removed += Math.abs(D); }
  }
  piece.bends = folds.length;
  if (!removed) return;

  const first = new Map(), last = new Map();
  tris.forEach((q, n) => q.v.forEach((i) => { if (!first.has(i)) first.set(i, n); last.set(i, n); }));
  const plus = (p, q) => [p[0] + q[0], p[1] + q[1]];
  const out = dev.slice();
  for (const [i, n0] of first) {
    const sa = shift[n0], sb = shift[last.get(i)];
    const mid = [(sa[0] + sb[0]) / 2, (sa[1] + sb[1]) / 2];
    out[i] = plus(dev[i], mid);
    const mine = folds.filter((f) => f.n > n0 && f.n <= last.get(i) && (f.u === i || f.v === i));
    if (mine.length !== 1) continue;
    // One fold here: run each neighbouring cut edge on to the bend centre line,
    // so the edge of each flat face stays exactly where it should be.
    const other = dev[mine[0].u === i ? mine[0].v : mine[0].u];
    const f = [other[0] - dev[i][0], other[1] - dev[i][1]];
    const run = i < nb ? piece.baseIdx : piece.topIdx;
    const at = run.indexOf(i), end = run.lastIndexOf(i);
    const ends = [];
    for (const [j, s] of [[run[at - 1], sa], [run[end + 1], sb]]) {
      if (j === undefined) continue;
      const e = [dev[i][0] - dev[j][0], dev[i][1] - dev[j][1]];
      const den = e[0] * f[1] - e[1] * f[0];
      if (Math.abs(den) < 1e-9) continue;
      const w = [mid[0] - s[0], mid[1] - s[1]];
      const m = (w[0] * f[1] - w[1] * f[0]) / den;
      ends.push([dev[i][0] + s[0] + e[0] * m, dev[i][1] + s[1] + e[1] * m]);
    }
    if (ends.length) out[i] = [ends.reduce((q, p) => q + p[0], 0) / ends.length, ends.reduce((q, p) => q + p[1], 0) / ends.length];
  }
  piece.dev = out;
}

/**
 * Where a seam runs along a square corner, two plates meet there with no bend.
 * Cut square, they touch along the inside corner line, so each stops short of
 * the mid-thickness corner by the same amount all along the seam.
 */
function weldCorners(piece, model) {
  const { t } = bendOf(model.params);
  if (!(t > 0)) return;
  const { M, verts } = model;
  const { baseIdx, topIdx, dev, lverts } = piece;
  const normal = (p) => norm3(cross(sub(p[1], p[0]), sub(p[2], p[0])));
  /** The first real triangle of the body on one side of ring position `r`. */
  const wallBeside = (r, way) => {
    for (let i = 0; i < M; i++) {
      const q = model.quads[(r + (way > 0 ? i : -1 - i) + 2 * M) % M];
      const [a0, a1, b0, b1] = [q.a0, q.a1, q.b0, q.b1].map((v) => verts[v]);
      const pair = q.forward ? [[a0, b1, b0], [a0, a1, b1]] : [[a0, a1, b0], [a1, b1, b0]];
      for (const p of way > 0 ? pair : pair.slice().reverse()) if (triArea(...p) >= 1e-9) return normal(p);
    }
    return null;
  };
  const out = dev.slice();
  for (const [s, step, r] of [[0, 1, piece.startRing], [piece.span, -1, piece.endRing]]) {
    if (onCurve(model.baseShape, model.regions[r]) || onCurve(model.topShape, model.regions[r])) continue;
    const [n1, n2] = [wallBeside(r, 1), wallBeside(r, -1)];
    if (!n1 || !n2) continue;
    const angle = Math.acos(Math.max(-1, Math.min(1, dot(n1, n2))));
    if ((angle * 180) / Math.PI <= FLAT_FOLD_DEG) continue;
    const gap = weldGap(angle, t / 2);
    const [p, q] = [dev[baseIdx[s]], dev[topIdx[s]]], L = dist2(p, q);
    if (L < 1e-9) continue;
    const u = [(q[0] - p[0]) / L, (q[1] - p[1]) / L];
    for (const run of [baseIdx, topIdx]) {
      let j = s;
      while (j >= 0 && j <= piece.span && dist3(lverts[run[j]], lverts[run[s]]) < 1e-7) j += step;
      if (j < 0 || j > piece.span) continue;
      // Along the cut edge, to the line that lies `gap` in from the seam.
      const c = dev[run[s]], e = dev[run[j]], len = dist2(c, e), d = [(e[0] - c[0]) / len, (e[1] - c[1]) / len];
      const across = Math.abs(u[0] * d[1] - u[1] * d[0]);
      if (across < 1e-6) continue;
      const m = gap / across;
      out[run[s]] = [c[0] + d[0] * m, c[1] + d[1] * m];
    }
  }
  piece.dev = out;
}

/** Named from the ring positions the piece was actually cut at. */
function pieceName(model, piece, n) {
  const from = STATION_NAMES[model.stations.indexOf(piece.startRing)];
  const to = STATION_NAMES[model.stations.indexOf(piece.endRing)];
  if (n === 1) return `Full development — seam at ${from}`;
  return `Piece ${piece.index + 1} of ${n} — ${from} to ${to}`;
}

/** Closed cut outline of a developed piece (base run out, top run back). */
export function pieceOutline(piece) {
  const d = piece.dev;
  const pts = [];
  const push = (p) => {
    if (!p) return;
    const last = pts[pts.length - 1];
    if (!last || dist2(last, p) > 1e-7) pts.push(p);
  };
  for (const i of piece.baseIdx) push(d[i]);
  for (let s = piece.topIdx.length - 1; s >= 0; s--) push(d[piece.topIdx[s]]);
  if (pts.length && dist2(pts[0], pts[pts.length - 1]) > 1e-7) pts.push(pts[0]);
  return pts;
}

/**
 * Interior lines of a piece: quad diagonals plus the gore rays. Each carries its
 * fold angle; `flat` lines are layout lines on a flat face and must not be bent.
 */
export function pieceInteriorLines(piece) {
  const seen = new Set();
  const out = [];
  const key = (a, b) => (a < b ? `${a}_${b}` : `${b}_${a}`);
  const boundary = new Set();
  for (let s = 0; s < piece.baseIdx.length - 1; s++) boundary.add(key(piece.baseIdx[s], piece.baseIdx[s + 1]));
  for (let s = 0; s < piece.topIdx.length - 1; s++) boundary.add(key(piece.topIdx[s], piece.topIdx[s + 1]));
  boundary.add(key(piece.baseIdx[0], piece.topIdx[0]));
  boundary.add(key(piece.baseIdx[piece.baseIdx.length - 1], piece.topIdx[piece.topIdx.length - 1]));

  const facesOf = new Map();
  for (const t of piece.tris) {
    const [a, b, c] = t.v;
    for (const kk of [key(a, b), key(b, c), key(c, a)]) facesOf.set(kk, [...(facesOf.get(kk) || []), t.v]);
  }

  for (const t of piece.tris) {
    const [a, b, c] = t.v;
    for (const [u, v] of [[a, b], [b, c], [c, a]]) {
      const kk = key(u, v);
      if (boundary.has(kk) || seen.has(kk)) continue;
      seen.add(kk);
      const p = piece.dev[u], q = piece.dev[v];
      if (!p || !q) continue;
      const [f1, f2] = facesOf.get(kk);
      const { angle, reverse } = f2 ? foldAcross(piece.lverts, f1, f2, u) : { angle: 0, reverse: false };
      out.push({ a: u, b: v, p, q, angle, reverse, flat: angle <= FLAT_FOLD_DEG, length: dist2(p, q), true3d: dist3(piece.lverts[u], piece.lverts[v]) });
    }
  }
  return out;
}

export function boundsOf(pts) {
  let minx = Infinity, miny = Infinity, maxx = -Infinity, maxy = -Infinity;
  for (const p of pts) {
    if (!p) continue;
    minx = Math.min(minx, p[0]); maxx = Math.max(maxx, p[0]);
    miny = Math.min(miny, p[1]); maxy = Math.max(maxy, p[1]);
  }
  return { minx, miny, maxx, maxy, w: maxx - minx, h: maxy - miny };
}

/** Cheap O(n²) self-intersection test used as a pattern sanity check. */
export function polylineSelfIntersects(pts) {
  const n = pts.length - 1;
  for (let i = 0; i < n; i++) {
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue; // shared closing vertex
      if (segIntersect(pts[i], pts[i + 1], pts[j], pts[j + 1])) return true;
    }
  }
  return false;
}

function segIntersect(p1, p2, p3, p4) {
  const d = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const eps = 1e-9;
  const d1 = d(p3, p4, p1), d2 = d(p3, p4, p2), d3 = d(p1, p2, p3), d4 = d(p1, p2, p4);
  return ((d1 > eps && d2 < -eps) || (d1 < -eps && d2 > eps))
      && ((d3 > eps && d4 < -eps) || (d3 < -eps && d4 > eps));
}

/**
 * Isometry check: every developed edge must match its 3D true length.
 * Returns the largest absolute deviation in mm — used by the tests and shown
 * in the report as the pattern accuracy figure.
 */
export function developmentError(pieces) {
  let max = 0;
  for (const piece of pieces) {
    for (const t of piece.tris) {
      const [a, b, c] = t.v;
      for (const [u, v] of [[a, b], [b, c], [c, a]]) {
        const p = piece.netDev?.[u], q = piece.netDev?.[v];
        if (!p || !q) continue;
        max = Math.max(max, Math.abs(dist2(p, q) - dist3(piece.lverts[u], piece.lverts[v])));
      }
    }
  }
  return max;
}
