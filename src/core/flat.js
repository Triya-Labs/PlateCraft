/**
 * The flat part: one piece of metal as it is cut, in millimetres. Every shape
 * develops into a list of these, and the pattern sheet, cut files, prints and
 * BOM read nothing else. The fields are listed in docs/parts.md.
 *
 * Rings are closed without repeating the first point. A point is
 * `[x, y, bulge?]`, where bulge describes a true arc to the next point as DXF
 * does: the tangent of a quarter of its angle, positive anticlockwise.
 *
 * @module core/flat
 */

import { polylineSelfIntersects } from './develop.js';

const SAME = 1e-7;
const gap = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** Centre, radius and angles of the arc from `a` to `b`, or null when it is straight. */
export function bulgeArc(a, b, bulge) {
  const c = gap(a, b);
  if (!bulge || c < 1e-12) return null;
  const r = (c * (1 + bulge * bulge)) / (4 * Math.abs(bulge));
  const off = (1 - bulge * bulge) / (4 * bulge); // centre from the chord's middle, along its left normal
  const centre = [
    (a[0] + b[0]) / 2 - (b[1] - a[1]) * off,
    (a[1] + b[1]) / 2 + (b[0] - a[0]) * off,
  ];
  return { centre, r, start: Math.atan2(a[1] - centre[1], a[0] - centre[0]), sweep: 4 * Math.atan(bulge) };
}

/** Points along an open run of vertices, its last one included. Arcs stay within `tol` mm of true. */
export function runPoints(pts, tol = 0.05) {
  const out = [];
  pts.forEach((p, i) => {
    out.push([p[0], p[1]]);
    const next = pts[i + 1];
    const arc = next && bulgeArc(p, next, p[2]);
    if (!arc) return;
    const step = 2 * Math.acos(Math.max(0.5, 1 - tol / arc.r));
    const n = Math.max(2, Math.ceil(Math.abs(arc.sweep) / step));
    for (let k = 1; k < n; k++) {
      const t = arc.start + (arc.sweep * k) / n;
      out.push([arc.centre[0] + arc.r * Math.cos(t), arc.centre[1] + arc.r * Math.sin(t)]);
    }
  });
  return out;
}

/** A closed ring as straight points, for anything that cannot take arcs. The first point is not repeated. */
export const ringToPoints = (ring, tol) => runPoints([...ring, ring[0]], tol).slice(0, -1);

/** Signed area of a ring with its arcs, positive when anticlockwise. */
export function ringArea(ring) {
  let s = 0;
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length];
    s += (a[0] * b[1] - b[0] * a[1]) / 2;
    const arc = bulgeArc(a, b, a[2]);
    if (arc) s += ((arc.r * arc.r) / 2) * (arc.sweep - Math.sin(arc.sweep));
  });
  return s;
}

/** Cutting length of a ring, arcs at true length. */
export function ringLength(ring) {
  return ring.reduce((s, a, i) => {
    const b = ring[(i + 1) % ring.length];
    const arc = bulgeArc(a, b, a[2]);
    return s + (arc ? arc.r * Math.abs(arc.sweep) : gap(a, b));
  }, 0);
}

/** Exact extents of a run of vertices, arcs included. */
export function runBounds(pts, closed = true) {
  let minx = Infinity, miny = Infinity, maxx = -Infinity, maxy = -Infinity;
  const acc = (x, y) => {
    minx = Math.min(minx, x); maxx = Math.max(maxx, x);
    miny = Math.min(miny, y); maxy = Math.max(maxy, y);
  };
  pts.forEach((a, i) => {
    acc(a[0], a[1]);
    if (!closed && i === pts.length - 1) return;
    const arc = bulgeArc(a, pts[(i + 1) % pts.length], a[2]);
    if (!arc) return;
    // The arc's own extremes, where it passes a quarter point.
    const [lo, hi] = arc.sweep > 0 ? [arc.start, arc.start + arc.sweep] : [arc.start + arc.sweep, arc.start];
    for (let q = Math.ceil(lo / (Math.PI / 2)); q * (Math.PI / 2) <= hi; q++) {
      const t = q * (Math.PI / 2);
      acc(arc.centre[0] + arc.r * Math.cos(t), arc.centre[1] + arc.r * Math.sin(t));
    }
  });
  return { minx, miny, maxx, maxy, w: maxx - minx, h: maxy - miny };
}

/** The same ring walked the other way. */
function reverseRing(ring) {
  const n = ring.length;
  return ring.map((_, j) => {
    const p = ring[n - 1 - j];
    const b = ring[(2 * n - 2 - j) % n][2];
    return b ? [p[0], p[1], -b] : [p[0], p[1]];
  });
}

/** Drop repeated points, the closing one included. */
function cleanRing(ring) {
  const out = ring.filter((p, i) => i === 0 || !(gap(p, ring[i - 1]) <= SAME));
  while (out.length > 1 && gap(out[0], out.at(-1)) <= SAME) out.pop();
  return out;
}

/** Join named runs end to end into one ring, noting which vertices each covers. */
function joinRuns(runs) {
  const ring = [];
  const edges = [];
  let problem = '';
  for (const { id, name, pts } of runs) {
    if (ring.length && gap(ring.at(-1), pts[0]) > 1e-3) problem = 'The outline does not close';
    const from = Math.max(0, ring.length - 1);
    pts.forEach((p, i) => {
      if (!ring.length) { ring.push([...p]); return; }
      const last = ring.at(-1);
      if (!(gap(last, p) <= SAME)) ring.push([...p]);
      else if (i === 0 && p[2]) last[2] = p[2]; // the next run may leave this corner on an arc
    });
    if (ring.length - 1 > from) edges.push({ id, name: name || id, from, to: ring.length - 1 });
  }
  if (ring.length > 1) {
    if (gap(ring[0], ring.at(-1)) > 1e-3) problem = 'The outline does not close';
    else {
      ring.pop();
      for (const e of edges) { e.from %= ring.length; e.to %= ring.length; }
    }
  }
  return { ring, edges, problem };
}

/** Vertices of a named edge in order. An edge that ends where it starts covers the whole ring. */
export function edgePoints(flat, edge) {
  const n = flat.outline.length;
  const count = ((edge.to - edge.from + n - 1) % n) + 1;
  return Array.from({ length: count + 1 }, (_, i) => flat.outline[(edge.from + i) % n]);
}

/**
 * Complete a flat part. Give either `outline` (with `edges` by vertex index) or
 * `runs`: `[{ id, name, pts }]`, each starting where the one before it ended.
 * Rings are closed and turned the right way, and area, bounds and the overlap
 * check are worked out, so call it again after changing an outline.
 *
 * @param {Record<string, any>} spec
 * @returns {Record<string, any>} flat part
 */
export function makeFlat(spec) {
  const { runs, ...rest } = spec;
  /** @type {Record<string, any>} */
  const flat = {
    tag: '', name: '', qty: 1, hand: 'any', material: '', thickness: 0, density: 0, face: 'inside',
    holes: [], folds: [], marks: [], points: [], notes: [], edges: [], row: 0, approx: false, template: false, weightFactor: 1,
    ...rest,
  };
  let problem = '';
  if (runs) {
    const joined = joinRuns(runs);
    flat.outline = joined.ring;
    flat.edges = joined.edges;
    problem = joined.problem;
  } else flat.outline = cleanRing(spec.outline || []);

  const rings = [flat.outline, ...flat.holes];
  if (rings.some((r) => r.some((p) => !Number.isFinite(p[0]) || !Number.isFinite(p[1])))) problem = 'The pattern could not be developed';
  else if (flat.outline.length < 2 || Math.abs(ringArea(flat.outline)) < 1e-6) problem = 'The pattern has no area';

  if (!problem && ringArea(flat.outline) < 0) {
    const n = flat.outline.length;
    flat.outline = reverseRing(flat.outline);
    flat.edges = flat.edges.map((e) => ({ ...e, from: n - 1 - e.to, to: n - 1 - e.from })).reverse();
  }
  flat.holes = flat.holes.map(cleanRing);
  flat.bounds = flat.outline.length ? runBounds(flat.outline) : { minx: 0, miny: 0, maxx: 0, maxy: 0, w: 0, h: 0 };
  flat.area = problem ? 0 : ringArea(flat.outline) - flat.holes.reduce((s, r) => s + Math.abs(ringArea(r)), 0);

  if (!problem) {
    const pts = ringToPoints(flat.outline, 0.5);
    if (polylineSelfIntersects([...pts, pts[0]])) problem = 'The pattern overlaps itself. Add pieces or move the seam';
    else if (flat.holes.length && holeOutside(flat)) problem = 'A hole breaks through the edge of the pattern';
  }
  flat.problem = problem || spec.problem || '';
  flat.ok = !flat.problem;
  return flat;
}

function holeOutside(flat) {
  const outer = ringToPoints(flat.outline, 0.5);
  return flat.holes.some((h) => ringToPoints(h, 0.5).some((p) => !inside(p, outer)));
}

function inside([x, y], ring) {
  let hit = false;
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length];
    if ((a[1] > y) !== (b[1] > y) && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]) hit = !hit;
  });
  return hit;
}

/**
 * Pieces that came out as the same blank become one, with their quantities
 * added. Pieces that may turn out alike share a `group`, which names the result.
 */
export function mergeSame(flats) {
  const out = [];
  const seen = new Map();
  const round = (v) => (typeof v === 'number' ? Math.round(v * 1e4) / 1e4 + 0 : v);
  for (const flat of flats) {
    const { group, outline, holes, folds, marks, face, hand } = flat;
    const key = group && JSON.stringify([group, outline, holes, folds, marks, face, hand], (_, v) => round(v));
    const twin = key && seen.get(key);
    if (twin) {
      const i = out.indexOf(twin);
      out[i] = { ...twin, name: group, qty: twin.qty + flat.qty };
      seen.set(key, out[i]);
    } else {
      out.push(flat);
      if (key) seen.set(key, flat);
    }
  }
  return out;
}

/** Weight of one piece in kg. */
export const flatWeight = (flat) => (flat.area * flat.weightFactor * flat.thickness * flat.density) / 1e9;
