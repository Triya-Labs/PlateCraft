/**
 * Straight collars on the ends of a transition.
 *
 * A collar is its own strip, joined to the opening. It stands square to the
 * plane of that opening, so it develops to a rectangle whose long side is the
 * girth of the opening it meets. Its seams are turned away from the body's.
 *
 * @module core/collars
 */

import { add, mul, dot, dist3, triArea } from './vec.js';
import { makeFlat } from './flat.js';
import { bendAllowance, bendDeduction, bendOf, midSetback } from './bend.js';
import { onCurve } from './develop.js';
import { ringNodes } from './tables.js';
import { seamCuts } from './model.js';

const ENDS = [
  { id: 'end1', key: 'collar1', name: 'Bottom collar' },
  { id: 'end2', key: 'collar2', name: 'Top collar' },
];
const lengthOf = (p, key) => Math.max(0, Number(p[key]) || 0);

/** The collars this part asks for, with the ring they stand on and the way they run. */
export function collarsOf(model) {
  const { params: p, frame } = model;
  return ENDS.filter((e) => lengthOf(p, e.key) > 0).map((e) => {
    const top = e.id === 'end2';
    const L = lengthOf(p, e.key);
    const away = top ? frame.normal : [0, 0, -1];
    const ring = top ? model.top : model.base;
    return { ...e, top, length: L, ring, free: ring.map((q) => add(q, mul(away, L))), shape: top ? model.topShape : model.baseShape };
  });
}

/** Ring positions of the collar seams: between the seams of the body. */
function cutsOf(model) {
  const { pieces, seamStation } = model.params;
  const n = pieces || 1, s = ((seamStation % 8) + 8) % 8;
  // One or two pieces have their seams on the middle of a side, never in a corner.
  const first = n === 4 ? s + 1 : s + 2 - (s % 2);
  return Array.from({ length: n }, (_, i) => model.stations[(first + (i * 8) / n) % 8]);
}

/**
 * What to take off a strip that ends in a square corner. Two plates cut square
 * touch there on the inside line, so each stops at the inside size of its side.
 */
function cornerTrim(model, collar, cut) {
  const { M, regions } = model, { t } = bendOf(model.params);
  if (!(t > 0) || onCurve(collar.shape, regions[cut % M])) return 0;
  const at = (i) => collar.ring[((i % M) + M) % M];
  const leg = (step) => { // direction of the first real edge going this way from the cut
    for (let k = 1; k < M; k++) {
      const L = dist3(at(cut), at(cut + step * k));
      if (L > 1e-7) return mul(add(at(cut + step * k), mul(at(cut), -1)), step / L);
    }
    return [0, 0, 0];
  };
  const turn = Math.acos(Math.max(-1, Math.min(1, dot(leg(-1), leg(1)))));
  return (t / 2) * Math.tan(turn / 2);
}

/** Flat girth of a collar piece: where each ring position lands, and its folds. */
function layOut(model, collar, start, span) {
  const { M, regions } = model, bend = bendOf(model.params);
  const at = (i) => collar.ring[i % M];
  const spots = [{ i: start, x: 0 }], folds = [], rolled = [];
  const first = cornerTrim(model, collar, start), last = cornerTrim(model, collar, start + span);
  let x = -first, prev = null, short = false, spare = -first;
  for (let j = start; j < start + span; j++) {
    const step = dist3(at(j), at(j + 1));
    if (step < 1e-7) continue;
    const dir = mul(add(at(j + 1), mul(at(j), -1)), 1 / step);
    if (prev) {
      const angle = Math.acos(Math.max(-1, Math.min(1, prev[0] * dir[0] + prev[1] * dir[1] + prev[2] * dir[2])));
      const region = regions[j % M];
      if (onCurve(collar.shape, region)) {
        rolled.push(x);
        spare = Infinity;
      } else if (angle > 1e-6 && bend.t > 0) {
        const D = bendDeduction(angle, bend.r, bend.t, bend.k, 'mean'), sb = midSetback(angle, bend.r, bend.t);
        if (spare < sb) short = true;
        spare = -sb;
        folds.push({ x: x - D / 2, angle, allowance: bendAllowance(angle, bend.r, bend.t, bend.k), radius: bend.r });
        x -= D;
        spots.at(-1).x = x + D / 2;
      } else if (angle > 1e-6) folds.push({ x, angle });
    }
    prev = dir;
    x += step;
    spare += step;
    spots.push({ i: j + 1, x });
  }
  x -= last; spare -= last;
  spots.at(-1).x = x;
  return { x, spots, folds, rolled, short: short || spare < 0 };
}

const spansOf = (model) => {
  const cuts = cutsOf(model).sort((a, b) => a - b);
  return cuts.map((c, i) => ({ start: c, span: (((cuts[(i + 1) % cuts.length] - c) + model.M) % model.M) || model.M }));
};

/** Reasons a collar cannot be made as asked. */
export function collarWarnings(model) {
  const out = [];
  for (const e of ENDS) {
    const v = model.params[e.key];
    if (!(Number(v ?? 0) >= 0) || v === '' || v === null) out.push({ level: 'error', field: e.key, text: `${e.name} length must be zero or more.` });
  }
  if (out.length) return out;
  for (const c of collarsOf(model)) {
    if (spansOf(model).some((s) => layOut(model, c, s.start, s.span).short)) {
      out.push({ level: 'error', field: c.key, text: `${c.name}: a side is too short for the bend radius. Use a smaller radius or no collar.` });
    }
  }
  return out;
}

/** Flat parts of the collars, inside face up. */
export function collarFlats(model, metal, firstTag) {
  let n = firstTag;
  return collarsOf(model).flatMap((c) => {
    const { nodes, indexOf } = ringNodes(model, c.top ? 'top' : 'base');
    const weld = c.top ? model.weldTop : model.weldBase, off = c.top ? model.M : 0;
    const spans = spansOf(model);
    return spans.map(({ start, span }, k) => {
      const { x, spots, folds, rolled } = layOut(model, c, start, span);
      // Seen from inside, going round anticlockwise runs to the left, so the strip is laid right to left.
      const at = (d, y) => [x - d, y];
      const [lo, hi] = [0, c.length];
      const yJoint = c.top ? lo : hi, yFree = c.top ? hi : lo;
      const line = (d) => ({ a: at(d, lo), b: at(d, hi) });
      const joint = [at(x, yJoint), at(0, yJoint)], free = [at(x, yFree), at(0, yFree)];
      const bottom = c.top ? joint : free, topRun = (c.top ? free : joint).slice().reverse();
      const [idLo, idHi] = c.top ? ['joint2', c.id] : [c.id, 'joint2'];
      const names = { joint2: 'Joint to the body', end1: 'Bottom opening', end2: 'Top opening' };
      const labels = spots.map((s) => ({ label: nodes[indexOf.get(off + weld[s.i % model.M])].label, p: at(s.x, yJoint) }));
      if (labels.length > 1 && labels.at(-1).label === labels[0].label) labels.at(-1).label += ' end';
      return makeFlat({
        piece: n, tag: String.fromCharCode(65 + n++), name: spans.length > 1 ? `${c.name} ${k + 1}` : c.name,
        ...metal, face: 'inside', row: 1, bent: folds.length > 0,
        runs: [
          { id: idLo, name: names[idLo], pts: bottom },
          { id: 'seam1', name: 'Seam, side 1', pts: [bottom[1], topRun[0]] },
          { id: idHi, name: names[idHi], pts: topRun },
          { id: 'seam2', name: 'Seam, side 2', pts: [topRun[1], bottom[0]] },
        ],
        folds: folds.map((f) => ({ ...line(f.x), angle: (f.angle * 180) / Math.PI, dir: 'up', radius: f.radius, allowance: f.allowance })),
        marks: rolled.map((d) => ({ ...line(d), label: '', kind: 'layout' })),
        points: labels,
      });
    });
  });
}

/** The part with its collars on, for the 3D view and the 3D files. Without collars it is the model itself. */
export function shownModel(model) {
  const collars = collarsOf(model);
  if (!collars.length) return model;
  const key = (a, b) => (a < b ? `${a}_${b}` : `${b}_${a}`);
  const verts = model.verts.slice(), tris = model.tris.slice(), edgeKinds = new Map();
  const bodySeams = new Set(seamCuts(model).cuts);
  for (const q of model.quads) {
    if (q.a0 !== q.a1) edgeKinds.set(key(q.a0, q.a1), 'ring');
    if (q.b0 !== q.b1) edgeKinds.set(key(q.b0, q.b1), 'ring');
  }
  for (const q of model.quads) {
    const k = key(q.a0, q.b0);
    if (bodySeams.has(q.index)) edgeKinds.set(k, 'seam'); else if (!edgeKinds.has(k)) edgeKinds.set(k, 'wire');
  }
  const seams = new Set(cutsOf(model));
  const rings = { base: model.base, top: model.top };
  for (const c of collars) {
    const from = verts.length;
    verts.push(...c.free);
    rings[c.top ? 'top' : 'base'] = c.free;
    const weld = c.top ? model.weldTop : model.weldBase, off = c.top ? model.M : 0;
    for (let i = 0; i < model.M; i++) {
      const j = (i + 1) % model.M;
      const a = off + weld[i], b = off + weld[j], d = from + weld[i], e = from + weld[j];
      if (a === b) continue;
      for (const v of c.top ? [[a, b, e], [a, e, d]] : [[d, e, b], [d, b, a]]) {
        const area = triArea(...v.map((n) => verts[n]));
        tris.push({ v, quad: -1, area, degenerate: area < 1e-9 });
      }
      edgeKinds.set(key(d, e), 'ring');
      if (!edgeKinds.has(key(a, d))) edgeKinds.set(key(a, d), 'wire');
    }
    for (const i of seams) edgeKinds.set(key(off + weld[i], from + weld[i]), 'seam');
  }
  return { ...model, verts, tris, edgeKinds, ...rings };
}
