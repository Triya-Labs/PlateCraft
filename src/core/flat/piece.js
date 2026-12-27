/**
 * Turns the output of a development method into flat parts.
 *
 * A method returns a closed `contour` with one edge id per segment (`edges[i]`
 * for the segment leaving point i), plus folds, marks and numbered ordinates.
 * core/flat.js then closes, turns, measures and checks it.
 *
 * @module core/flat/piece
 */

import { makeFlat, runPoints, runBounds } from '../flat.js';
import { reversePath } from './path.js';

/** Names of the edges a joint can be put on, the same on every shape. */
const EDGES = {
  end1: 'Inlet end', end2: 'Outlet end', seam1: 'Seam, side 1', seam2: 'Seam, side 2', joint1: 'Cut to the other pipe', free: 'Free edge',
};

export function toFlat(raw, metal = {}) {
  const { contour, edges } = tidy(raw.contour, raw.edges);
  const b = runBounds(contour);
  const f = (p) => [p[0] - b.minx, p[1] - b.miny];
  const path = (c) => c.map((p) => (p[2] ? [...f(p), p[2]] : f(p)));
  const ordinates = (raw.ordinates || []).map((o) => ({ ...o, x: o.x - b.minx, lo: o.lo - b.miny, hi: o.hi - b.miny }));
  return makeFlat({
    name: raw.name || '', qty: raw.qty || 1, hand: raw.hand || 'any', face: raw.face || 'inside', row: raw.row || 0, approx: !!raw.approx, bent: !!raw.folds?.length,
    template: !!raw.template, weightFactor: raw.weightFactor || 1, ...metal, ...(raw.thickness === undefined ? {} : { thickness: raw.thickness }),
    runs: runsOf(path(contour), edges, raw.edgeNames),
    holes: (raw.holes || []).map(path),
    folds: (raw.folds || []).map((d) => ({ ...d, a: f(d.a), b: f(d.b), angle: (d.angle * 180) / Math.PI })),
    marks: [
      ...(raw.marks || []).flatMap((m) => scribe(m, f)),
      ...ordinates.map((o) => ({ a: [o.x, o.lo], b: [o.x, o.hi], label: String(o.n), kind: 'ordinate' })),
    ],
    points: [
      ...(raw.points || []).map((q) => ({ ...q, p: f(q.p) })),
      ...ordinates.map((o) => ({ label: String(o.n), p: [o.x, o.lo] })),
    ],
    notes: (raw.notes || []).map((q) => ({ ...q, p: f(q.p) })),
    ordinates,
  });
}

/** Marks are straight lines, so a curved scribe line becomes short ones. */
function scribe(m, f) {
  if (m.a) return [{ kind: m.kind || 'layout', label: m.label || '', a: f(m.a), b: f(m.b) }];
  const pts = runPoints(m.path, 0.2).map(f);
  return pts.slice(1).map((p, i) => ({ kind: 'curve', label: i ? '' : m.label || '', a: pts[i], b: p }));
}

/** Group neighbouring segments with the same id into runs. */
function runsOf(pts, ids, names = {}) {
  const n = ids.length;
  const start = Math.max(0, ids.findIndex((id, i) => id !== ids[(i - 1 + n) % n]));
  const runs = [];
  for (let k = 0; k < n; k++) {
    const i = (start + k) % n, next = pts[(i + 1) % n].slice(0, 2);
    if (runs.at(-1)?.id === ids[i]) runs.at(-1).pts.splice(-1, 1, pts[i], next);
    else runs.push({ id: ids[i], name: names[ids[i]] || EDGES[ids[i]], pts: [pts[i], next] });
  }
  return runs;
}

/** Drop repeated points, and points in the middle of a straight edge. */
function tidy(contour, edges) {
  let pts = contour.map((p, i) => ({ p: [p[0], p[1], p[2] || 0], e: edges[i] }));
  const gap = (a, b) => Math.hypot(a.p[0] - b.p[0], a.p[1] - b.p[1]);
  pts = pts.filter((q, i) => gap(q, pts[(i + 1) % pts.length]) > 1e-7);
  pts = pts.filter((q, i) => {
    const a = pts[(i - 1 + pts.length) % pts.length], c = pts[(i + 1) % pts.length];
    if (a.p[2] || q.p[2] || a.e !== q.e) return true;
    const ux = q.p[0] - a.p[0], uy = q.p[1] - a.p[1], vx = c.p[0] - q.p[0], vy = c.p[1] - q.p[1];
    const off = Math.abs(ux * vy - uy * vx) / Math.max(1e-12, Math.hypot(ux + vx, uy + vy));
    return !(off < 1e-9 && ux * vx + uy * vy > 0);
  });
  return { contour: pts.map((q) => q.p), edges: pts.map((q) => q.e) };
}

/** The flat turned over, as a bare outline with its folds, for comparing plates. */
function turned(f) {
  const n = f.outline.length;
  const m = (p) => [-p[0], p[1]];
  const ids = idsOf(f);
  return {
    outline: reversePath(f.outline.map((p) => [...m(p), -(p[2] || 0)])),
    ids: ids.map((_, i) => ids[(2 * n - 2 - i) % n]),
    folds: f.folds.map((d) => ({ ...d, dir: d.dir === 'up' ? 'down' : 'up', a: m(d.a), b: m(d.b) })),
  };
}

function idsOf(f) {
  const n = f.outline.length, ids = new Array(n);
  for (const e of f.edges) for (let i = e.from, first = true; first || i !== e.to; i = (i + 1) % n) { ids[i] = e.id; first = false; }
  return ids;
}

/** True when plate B can be laid exactly on A by sliding and turning it. */
function covers(A, B, tol = 1e-4) {
  const P = A.outline, Q = B.outline, n = P.length;
  if (n !== Q.length || A.folds.length !== B.folds.length) return false;
  const turn = (o, e) => Math.atan2(e[1] - o[1], e[0] - o[0]);
  const near = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]) < tol;
  for (let k = 0; k < n; k++) {
    const r = turn(P[0], P[1 % n]) - turn(Q[k], Q[(k + 1) % n]);
    const c = Math.cos(r), s = Math.sin(r);
    const move = (q) => { const x = q[0] - Q[k][0], y = q[1] - Q[k][1]; return [P[0][0] + x * c - y * s, P[0][1] + x * s + y * c]; };
    const same = P.every((p, i) => {
      const j = (i + k) % n;
      return near(p, move(Q[j])) && Math.abs((p[2] || 0) - (Q[j][2] || 0)) < 1e-6 && A.ids[i] === B.ids[j];
    });
    if (same && A.folds.every((d) => B.folds.some((e) => e.dir === d.dir && Math.abs(e.angle - d.angle) < 1e-9
      && ((near(d.a, move(e.a)) && near(d.b, move(e.b))) || (near(d.a, move(e.b)) && near(d.b, move(e.a))))))) return true;
  }
  return false;
}

/** Numbered ordinates follow from the outline; anything else drawn on a plate makes it its own part. */
const bare = (f) => f.hand === 'any' && !f.holes.length && f.marks.every((m) => m.kind === 'ordinate');

/** List identical plates once with a quantity; a mirrored twin makes a pair. */
export function mergePlates(flats) {
  const out = [];
  const join = (a, b, hand) => {
    a.qty += b.qty;
    a.hand = hand;
    if (!a.name.split(', ').includes(b.name)) a.name += `, ${b.name[0].toLowerCase()}${b.name.slice(1)}`;
  };
  for (const f of flats) {
    const plain = bare(f);
    const own = { outline: f.outline, folds: f.folds, ids: idsOf(f) };
    const hit = plain && out.find((g) => bare(g) && g.face === f.face && g.approx === f.approx && g.hand === 'any'
      && covers({ outline: g.outline, folds: g.folds, ids: idsOf(g) }, own));
    if (hit) { join(hit, f, 'any'); continue; }
    const twin = plain && out.find((g) => bare(g) && g.face === f.face && g.approx === f.approx && g.hand === 'any' && g.qty === f.qty
      && covers({ outline: g.outline, folds: g.folds, ids: idsOf(g) }, turnedFace(f)));
    if (twin) { join(twin, f, 'pair'); continue; }
    out.push({ ...f });
  }
  return out;
}

/** A mirrored part folds the same way up, so only the shape is reflected. */
const turnedFace = (f) => { const m = turned(f); return { ...m, folds: m.folds.map((d) => ({ ...d, dir: d.dir === 'up' ? 'down' : 'up' })) }; };

/** Finish a development: flat parts lettered in order, and whether all can be cut. */
export function finish(raws, metal) {
  const pieces = mergePlates(raws.map((r) => toFlat(r, metal)))
    .map((f, i) => ({ ...f, tag: String.fromCharCode(65 + (i % 26)) + (i > 25 ? Math.floor(i / 26) : '') }));
  return { pieces, ok: pieces.length > 0 && pieces.every((p) => p.ok) };
}
