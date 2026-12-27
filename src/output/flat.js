/**
 * The flat part: one plain, renderer-free description of a blank that every
 * shop output reads (cut files, full-size prints, marking-out sheet, BOM).
 *
 * All lengths are millimetres. Rings are closed without repeating the first
 * point; a point may carry a third value, the DXF bulge of the arc that runs
 * from it to the next point. The outline is the final cut line at true size.
 *
 * @typedef {object} FlatPart
 * @property {string} tag        short unique mark, safe for file names
 * @property {string} name
 * @property {number} qty        blanks to cut
 * @property {string} hand       'any', 'left', 'right' or 'pair' (half of the blanks are mirrored)
 * @property {string} material   '' when only the density is known
 * @property {number} thickness
 * @property {number} density    kg/m³
 * @property {'inside'|'outside'} face  face of the metal that is up as drawn
 * @property {number[][]} outline
 * @property {number[][][]} holes
 * @property {{a:number[], b:number[], angle:number|null, dir:'up'|'down'}[]} folds
 * @property {{a:number[], b:number[], label:string}[]} marks  scribed, never folded
 * @property {{label:string, p:number[]}[]} points
 * @property {number} area       mm², one blank
 * @property {number} extra      % added to weight for joints not on the outline
 * @property {boolean} template  a wrap-around template for existing pipe, not a blank
 * @property {string} problem    why it must not be cut; '' when it is fine
 *
 * The adapter below serves today's two products until every shape produces flat
 * parts itself; the ring helpers under it are used by all outputs.
 *
 * @module output/flat
 */

import { pieceInteriorLines, polylineSelfIntersects } from '../core/develop.js';
import { ringNodes } from '../core/tables.js';
import { dist2 } from '../core/vec.js';

/** Flat parts of today's transition and miter models. */
export function flatParts(model, dev, opts = {}) {
  const base = opts.tag || 'P1';
  const list = dev.pieces.map((piece) => (model.kind === 'miter' ? miterPart(model, piece) : transitionPart(model, piece)));
  const fatal = model.warnings.find((w) => w.level === 'error');
  list.forEach((part, i) => {
    part.tag = list.length > 1 ? `${base}-${i + 1}` : base;
    if (fatal) part.problem = fatal.text;
    else if (!part.ok) part.problem = 'The pattern could not be developed.';
    else if (crosses(part.outline)) part.problem = 'The pattern overlaps itself. Split it into more pieces or move the seam.';
  });
  return list;
}

function common(model, piece) {
  const p = model.params;
  return {
    tag: '', name: piece.name, qty: piece.qty || 1, hand: 'any', material: p.material || '',
    thickness: Number(p.thickness) || 0, density: Number(p.density) || 0,
    outline: openRing(piece.outline), holes: [], folds: [], marks: [], points: [],
    area: 0, extra: Number(p.allowance) || 0, template: false, ok: piece.ok, problem: '',
  };
}

function transitionPart(model, piece) {
  const part = { ...common(model, piece), face: 'inside' };
  if (!piece.ok) return part;
  for (const l of pieceInteriorLines(piece)) {
    if (l.flat) part.marks.push({ a: l.p, b: l.q, label: '' });
    else part.folds.push({ a: l.p, b: l.q, angle: l.angle, dir: l.reverse ? 'down' : 'up' });
  }
  const run = (side, ids) => {
    const { nodes, indexOf } = ringNodes(model, side);
    const [weld, off] = side === 'base' ? [model.weldBase, 0] : [model.weldTop, model.M];
    const out = [];
    ids.forEach((id, s) => {
      if (out.length && dist2(out.at(-1).p, piece.dev[id]) <= 1e-7) return;
      out.push({ p: piece.dev[id], label: nodes[indexOf.get(off + weld[piece.ringAt[s]])].label });
    });
    // A full wrap meets itself at the seam: same station, two places on the sheet.
    if (out.length > 1 && out.at(-1).label === out[0].label) out.at(-1).label += ' end';
    return out;
  };
  part.points = [...run('base', piece.baseIdx), ...run('top', piece.topIdx)];
  part.area = ringArea(part.outline);
  return part;
}

function miterPart(model, piece) {
  const part = { ...common(model, piece), face: 'outside' };
  if (!piece.ok) return part;
  if (piece.panel === 'cheek') part.hand = 'pair';
  const { minx, maxx } = piece.bounds;
  piece.marks.forEach((mk, i) => {
    if (mk.x > minx + 1e-6 && mk.x < maxx - 1e-6) {
      const line = { a: [mk.x, mk.lo], b: [mk.x, mk.hi] };
      if (mk.fold) part.folds.push({ ...line, angle: 90, dir: 'down' });
      else part.marks.push({ ...line, label: String(mk.n) });
    }
    const end = i > 0 && i === piece.marks.length - 1 && mk.n === piece.marks[0].n ? ' end' : '';
    part.points.push({ label: `${mk.n}${end}`, p: [mk.x, mk.lo] }, { label: `${mk.n}'${end}`, p: [mk.x, mk.hi] });
  });
  part.template = model.m.surface === 'outside';
  // Plate is weighed at mid-thickness, whichever surface the pattern is drawn on.
  part.area = ringArea(part.outline) * (model.metrics.meanGirth / model.metrics.girth);
  return part;
}

/* ------------------------------------------------------------------- rings */

/** Drop the repeated closing point, if there is one. */
export function openRing(pts) {
  const n = pts.length;
  return n > 1 && dist2(pts[0], pts[n - 1]) < 1e-6 ? pts.slice(0, -1) : pts.slice();
}

/** Replace bulged edges by chords that stay within `tol` mm of the arc. */
export function flattenRing(ring, tol = 0.02) {
  if (!ring.some((p) => p[2])) return ring;
  const out = [];
  ring.forEach((p, i) => {
    out.push([p[0], p[1]]);
    if (!p[2]) return;
    const q = ring[(i + 1) % ring.length];
    const { c, r, a0, sweep } = bulgeArc(p, q, p[2]);
    const step = 2 * Math.acos(Math.max(0, 1 - Math.min(tol, r) / r));
    const n = Math.max(2, Math.ceil(Math.abs(sweep) / step));
    for (let k = 1; k < n; k++) {
      const a = a0 + (sweep * k) / n;
      out.push([c[0] + r * Math.cos(a), c[1] + r * Math.sin(a)]);
    }
  });
  return out;
}

/** Centre, radius, start angle and signed sweep of a DXF bulge arc. */
export function bulgeArc(p, q, bulge) {
  const dx = q[0] - p[0], dy = q[1] - p[1];
  const k = (1 - bulge * bulge) / (4 * bulge);
  const c = [(p[0] + q[0]) / 2 - dy * k, (p[1] + q[1]) / 2 + dx * k];
  return { c, r: Math.hypot(p[0] - c[0], p[1] - c[1]), a0: Math.atan2(p[1] - c[1], p[0] - c[0]), sweep: 4 * Math.atan(bulge) };
}

export function signedArea(ring) {
  const r = flattenRing(ring);
  let s = 0;
  for (let i = 0; i < r.length; i++) {
    const a = r[i], b = r[(i + 1) % r.length];
    s += a[0] * b[1] - b[0] * a[1];
  }
  return s / 2;
}

export const ringArea = (ring) => Math.abs(signedArea(ring));

export function ringBounds(ring) {
  const r = flattenRing(ring);
  const xs = r.map((p) => p[0]), ys = r.map((p) => p[1]);
  const minx = Math.min(...xs), maxx = Math.max(...xs), miny = Math.min(...ys), maxy = Math.max(...ys);
  return { minx, miny, maxx, maxy, w: maxx - minx, h: maxy - miny };
}

/** Same ring turned to run counter-clockwise (or clockwise). */
export function windRing(ring, ccw = true) {
  if ((signedArea(ring) > 0) === ccw) return ring;
  const n = ring.length;
  // Reversed, each edge starts at its old end, so its bulge moves along and flips.
  return ring.map((_, i) => {
    const p = ring[(n - i) % n], b = ring[(n - i - 1 + n) % n][2];
    return b ? [p[0], p[1], -b] : [p[0], p[1]];
  });
}

/** The other hand: turned over left to right. */
export const mirrorRing = (ring) => ring.map((p) => (p[2] ? [-p[0], p[1], -p[2]] : [-p[0], p[1]]));

/** The whole part turned over left to right. */
export function mirrorPart(part) {
  const m = (p) => [-p[0], p[1]];
  const line = (l) => ({ ...l, a: m(l.a), b: m(l.b) });
  return {
    ...part, outline: windRing(mirrorRing(part.outline), true), holes: part.holes.map(mirrorRing),
    folds: part.folds.map(line), marks: part.marks.map(line), points: part.points.map((q) => ({ ...q, p: m(q.p) })),
  };
}

/** Does the closed ring cross itself? */
export function crosses(ring) {
  const r = flattenRing(ring, 0.1);
  return polylineSelfIntersects([...r, r[0]]);
}

/**
 * Remove points that lie on the line between their neighbours, so a straight
 * edge is one move for the machine. No point moves; nothing is off by more
 * than `tol`.
 */
export function cleanRing(ring, tol = 0.002) {
  if (ring.some((p) => p[2]) || ring.length < 4) return ring;
  // Split at two far-apart points and thin each half (Ramer–Douglas–Peucker).
  let far = 0;
  ring.forEach((p, i) => { if (dist2(p, ring[0]) > dist2(ring[far], ring[0])) far = i; });
  const thin = (pts) => {
    const keep = new Set([0, pts.length - 1]);
    const stack = [[0, pts.length - 1]];
    while (stack.length) {
      const [i, j] = stack.pop();
      let worst = tol, at = -1;
      for (let k = i + 1; k < j; k++) {
        const d = segDist(pts[k], pts[i], pts[j]);
        if (d > worst) { worst = d; at = k; }
      }
      if (at > 0) { keep.add(at); stack.push([i, at], [at, j]); }
    }
    return pts.filter((_, i) => keep.has(i));
  };
  const out = [...thin(ring.slice(0, far + 1)).slice(0, -1), ...thin([...ring.slice(far), ring[0]]).slice(0, -1)];
  return out.length >= 3 ? out : ring;
}

function segDist(p, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy;
  const t = L2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L2)) : 0;
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}

/**
 * Grow a counter-clockwise ring by `d` (a clockwise hole closes up by `d`).
 * @returns {number[][]|null} null when the shape is too tight for the offset
 */
export function offsetRing(ring, d) {
  const r = cleanRing(flattenRing(ring));
  const n = r.length;
  const nrm = r.map((p, i) => {
    const q = r[(i + 1) % n], L = dist2(p, q) || 1;
    return [(q[1] - p[1]) / L, -(q[0] - p[0]) / L];
  });
  const out = [];
  const from = [];   // index in `out` where edge i starts
  for (let i = 0; i < n; i++) {
    const a = nrm[(i - 1 + n) % n], b = nrm[i], p = r[i];
    const c = 1 + a[0] * b[0] + a[1] * b[1];
    const convex = (a[0] * b[1] - a[1] * b[0]) * d > 0;
    if (convex && c < 0.5) {          // sharper than 120°: bevel instead of a long spike
      out.push([p[0] + a[0] * d, p[1] + a[1] * d]);
      from.push(out.length);
      out.push([p[0] + b[0] * d, p[1] + b[1] * d]);
    } else {
      if (c < 1e-6) return null;
      from.push(out.length);
      out.push([p[0] + ((a[0] + b[0]) * d) / c, p[1] + ((a[1] + b[1]) * d) / c]);
    }
  }
  // An edge that turned round means the offset swallowed a detail.
  for (let i = 0; i < n; i++) {
    const p = r[i], q = r[(i + 1) % n], u = out[from[i]];
    const v = out[(from[(i + 1) % n] - (isBevel(from, out.length, i, n) ? 1 : 0) + out.length) % out.length];
    if ((q[0] - p[0]) * (v[0] - u[0]) + (q[1] - p[1]) * (v[1] - u[1]) <= 0) return null;
  }
  return crosses(out) ? null : out;
}

/** Did vertex i+1 of the source ring become two points? */
function isBevel(from, total, i, n) {
  const j = (i + 1) % n;
  const prevStart = from[i];
  return j === 0 ? from[0] === 1 : from[j] - prevStart === 2;
}
