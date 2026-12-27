/**
 * Joint allowances: grows (or cuts back) a flat pattern along its named edges.
 *
 * Works on the flat parts of any shape. The outline runs anticlockwise, so the
 * outside of an edge is on the right of its direction of travel. Weld gaps are
 * taken first, by moving the edges inward and re-crossing them. Laps, locks and
 * flanges are then added as strips on what is left, each with square ends, so a
 * blank corner between two strips is notched and never carries double metal.
 *
 * Every size is flat metal: the blank grows by exactly the number entered.
 *
 * @module core/joints
 */

import { makeFlat, ringToPoints, runPoints } from './flat.js';

/**
 * A strip is slit where the folds meeting the edge add up to this much, or the
 * edge itself turns this much: a brake corner. High enough to pass over the
 * facets of a round end, which reach 45° at 8 divisions.
 */
const CORNER_DEG = 50;

/** Joint types by family. `sides` gives the growth of the two mating edges. */
export const JOINT_TYPES = {
  seam: [
    { id: 'none', name: 'Butt, no allowance', sides: () => [0, 0] },
    { id: 'gap', name: 'Weld gap', size: 'Gap', sides: (s) => [-s / 2, -s / 2] },
    { id: 'lap', name: 'Lap', size: 'Lap width', sides: (s) => [0, s] },
    { id: 'grooved', name: 'Grooved lock', size: 'Lock width', sides: (s) => [1.5 * s, 1.5 * s] },
    { id: 'pittsburgh', name: 'Pittsburgh lock', size: 'Pocket side', size2: 'Flange side', sides: (s, s2) => [s, s2] },
    { id: 'each', name: 'Set each side', size: 'Side 1', size2: 'Side 2', sides: (s, s2) => [s, s2] },
  ],
  end: [
    { id: 'none', name: 'Raw edge', sides: () => [0] },
    { id: 'gap', name: 'Weld gap', size: 'Cut back', sides: (s) => [-s] },
    { id: 'lap', name: 'Slip or lap', size: 'Width', sides: (s) => [s] },
    { id: 'flange', name: 'Flange, turned out', size: 'Width', fold: true, sides: (s) => [s] },
  ],
};
JOINT_TYPES.joint = JOINT_TYPES.seam;
/** Welded edges between panels: both mating edges carry the same id, so they share the gap. */
JOINT_TYPES.corner = [JOINT_TYPES.seam[0], JOINT_TYPES.seam[1]].map((x) => ({ ...x, sides: (s) => [x.sides(s)[0]] }));

/** 'seam1' -> { family: 'seam', side: 0 }; an open end is its own family. */
export function edgeFamily(id) {
  const m = /^(seam|joint)([12])$/.exec(id);
  return m ? { family: m[1], side: Number(m[2]) - 1 } : { family: id, side: 0 };
}

/** Growth of one edge in mm (negative cuts back), with its joint type. */
export function edgeGrowth(id, joints) {
  const { family, side } = edgeFamily(id);
  const j = joints?.[family];
  const list = JOINT_TYPES[family] || JOINT_TYPES.end;
  const type = list.find((x) => x.id === j?.type) || list[0];
  const size = Math.max(0, Number(j?.size) || 0), size2 = Math.max(0, Number(j?.size2) || 0);
  return { d: type.sides(size, size2)[side] || 0, type };
}

/* ---------------------------------------------------------------- geometry */

const add = (p, v, s = 1) => [p[0] + v[0] * s, p[1] + v[1] * s];
const crossOf = (a, b) => a[0] * b[1] - a[1] * b[0];
const dotOf = (a, b) => a[0] * b[0] + a[1] * b[1];
const degOf = (r) => (r * 180) / Math.PI;
const rot = (v, a) => [v[0] * Math.cos(a) - v[1] * Math.sin(a), v[0] * Math.sin(a) + v[1] * Math.cos(a)];
const right = (u) => [u[1], -u[0]];

/** Directions of travel at both ends of the segment p -> q with DXF bulge b. */
function tangents(p, q, b) {
  const L = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
  const u = [(q[0] - p[0]) / L, (q[1] - p[1]) / L];
  const half = 2 * Math.atan(b || 0);
  return [rot(u, -half), rot(u, half)];
}

/** Length of a segment along its line or arc. */
function lengthOf(s, q) {
  const chord = Math.hypot(q[0] - s.p[0], q[1] - s.p[1]);
  return s.b ? (chord * Math.atan(Math.abs(s.b))) / Math.sin(2 * Math.atan(Math.abs(s.b))) * 2 : chord;
}

/** The stretch of a segment from `from` to `to`, measured along it. */
function stretch(s, from, to) {
  if (!s.b) return { ...s, p: add(s.p, s.u0, from) };
  const turn = (4 * Math.atan(s.b)) / s.L, a = turn * from;
  const chord = (2 * Math.sin(a / 2)) / turn;
  return { ...s, p: add(s.p, rot(s.u0, a / 2), chord), b: Math.tan((turn * (to - from)) / 4), u0: rot(s.u0, a), u1: rot(s.u0, turn * to) };
}

/** Interior angle of the outline at a vertex, from the directions in and out. */
const interior = (uIn, uOut) => Math.PI - Math.atan2(crossOf(uIn, uOut), dotOf(uIn, uOut));

/** Where the edge moved out by d1 meets the next one moved out by d2. */
function crossing(v, uIn, uOut, d1, d2) {
  const c = crossOf(uIn, uOut);
  const n1 = right(uIn), n2 = right(uOut);
  if (Math.abs(c) < 1e-6) return add(v, n1, (d1 + d2) / 2);
  const w = [n2[0] * d2 - n1[0] * d1, n2[1] * d2 - n1[1] * d1];
  return add(add(v, n1, d1), uIn, crossOf(w, uOut) / c);
}

/** True when v lies on p -> q, clear of its ends. `z` is the cross product already worked out. */
function within(p, q, v, z) {
  const L2 = (q[0] - p[0]) ** 2 + (q[1] - p[1]) ** 2, L = Math.sqrt(L2);
  if (L < 1e-6 || Math.abs(z) > 1e-6 * L) return false;
  const t = ((v[0] - p[0]) * (q[0] - p[0]) + (v[1] - p[1]) * (q[1] - p[1])) / L;
  return t > 1e-4 && t < L - 1e-4;
}

function crossesItself(ring) {
  const n = ring.length;
  const boxes = ring.map((p, i) => { const q = ring[(i + 1) % n]; return [Math.min(p[0], q[0]), Math.max(p[0], q[0]), Math.min(p[1], q[1]), Math.max(p[1], q[1])]; });
  const side = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  for (let i = 0; i < n; i++) for (let j = i + 2; j < n; j++) {
    if (i === 0 && j === n - 1) continue;
    const A = boxes[i], B = boxes[j];
    if (A[1] < B[0] || B[1] < A[0] || A[3] < B[2] || B[3] < A[2]) continue;
    const a = ring[i], b = ring[(i + 1) % n], c = ring[j], d = ring[(j + 1) % n];
    const s1 = side(a, b, c), s2 = side(a, b, d), s3 = side(c, d, a), s4 = side(c, d, b);
    const e = 1e-6;
    if (((s1 > e && s2 < -e) || (s1 < -e && s2 > e)) && ((s3 > e && s4 < -e) || (s3 < -e && s4 > e))) return true;
    // A corner resting part-way along another edge is also metal meeting metal.
    if ([[a, b, c, s1], [a, b, d, s2], [c, d, a, s3], [c, d, b, s4]].some(([p, q, v, z]) => within(p, q, v, z))) return true;
  }
  return false;
}

/* ------------------------------------------------------------------- joints */

/** Segments of a flat, each with its edge id. */
function segmentsOf(flat) {
  const n = flat.outline.length;
  const owner = new Array(n).fill(null);
  for (const e of flat.edges || []) {
    // An edge that ends where it starts covers the whole ring.
    const count = ((e.to - e.from + n - 1) % n) + 1;
    for (let k = 0; k < count; k++) owner[(e.from + k) % n] = e.id;
  }
  return flat.outline.map((p, i) => {
    const q = flat.outline[(i + 1) % n];
    const [u0, u1] = tangents(p, q, p[2]);
    return { p: [p[0], p[1]], b: p[2] || 0, u0, u1, id: owner[i] };
  });
}

/** Corner angle at each end of the seam-type edges, keyed by the edge met there. */
function seamAngles(flats) {
  const least = {};
  for (const f of flats) {
    const s = segmentsOf(f), n = s.length;
    s.forEach((q, i) => {
      const pr = s[(i + n - 1) % n];
      if (pr.id === q.id) return;
      const a = interior(pr.u1, q.u0);
      for (const [mine, other] of [[pr.id, q.id], [q.id, pr.id]]) {
        if (mine && /^(seam|joint)[12]$/.test(mine)) {
          const key = `${edgeFamily(mine).family}|${edgeFamily(other || '').family}`;
          least[key] = Math.min(least[key] ?? Math.PI / 2, a);
        }
      }
    });
  }
  return least;
}

/** Sum of the fold angles that meet the outline at a point.
 * @returns {number} */
function foldAt(flat, p) {
  let sum = 0;
  for (const f of flat.folds || []) if ([f.a, f.b].some((q) => Math.hypot(q[0] - p[0], q[1] - p[1]) < 1e-6)) sum += f.angle;
  return sum;
}

/**
 * Leave the edge bare for `slit` mm each side of every brake corner, so the
 * strips on either side can fold apart. Short segments round the bend are bare
 * as a whole. `src` keeps the vertex each segment came from.
 */
function cutSlits(flat, segs, grow, slit) {
  const n = segs.length;
  const list = segs.map((s, i) => ({ ...s, src: i, L: lengthOf(s, segs[(i + 1) % n].p), head: 0, tail: 0 }));
  for (let i = 0; i < n; i++) {
    const pr = (i + n - 1) % n;
    if (!(grow[i].d > 0) || segs[pr].id !== segs[i].id) continue;
    const turn = degOf(Math.atan2(crossOf(segs[pr].u1, segs[i].u0), dotOf(segs[pr].u1, segs[i].u0)));
    if (foldAt(flat, segs[i].p) < CORNER_DEG && Math.abs(turn) < CORNER_DEG) continue;
    for (const step of [1, -1]) {
      const key = step > 0 ? 'head' : 'tail';
      let left = slit;
      for (let j = step > 0 ? i : pr, k = 0; left > 1e-9 && k < n && segs[j].id === segs[i].id; j = (j + step + n) % n, k++) {
        list[j][key] = Math.max(list[j][key], Math.min(left, list[j].L));
        left -= list[j].L;
      }
    }
  }
  return list.flatMap((s) => {
    if (!s.head && !s.tail) return [s];
    if (s.head + s.tail >= s.L - 1e-6) return [{ ...s, bare: true }];
    return [
      ...(s.head ? [{ ...stretch(s, 0, s.head), bare: true }] : []),
      stretch(s, s.head, s.L - s.tail),
      ...(s.tail ? [{ ...stretch(s, s.L - s.tail, s.L), bare: true }] : []),
    ];
  });
}

/**
 * Outer corners of a strip along one edge. A segment shorter than the strip
 * takes away on an inward turn would come out backwards, so it is dropped and
 * its neighbours are carried on until they meet.
 */
function stripCorners(segs, base, grow) {
  const n = segs.length;
  const outer = new Array(n).fill(null);
  const same = (i) => { const p = (i + n - 1) % n; return grow[i].d > 0 && grow[p].d > 0 && segs[i].id === segs[p].id; };
  const meet = (i, j) => { // outer lines of the segments i and j
    const p = add(base[(i + 1) % n], right(segs[i].u1), grow[i].d), q = add(base[j], right(segs[j].u0), grow[j].d);
    const c = crossOf(segs[i].u1, segs[j].u0);
    if (Math.abs(c) < 1e-6) return add(p, [q[0] - p[0], q[1] - p[1]], 0.5);
    return add(p, segs[i].u1, crossOf([q[0] - p[0], q[1] - p[1]], segs[j].u0) / c);
  };
  /** Where the outer line of segment i meets the square end of the strip at `foot`. */
  const squareEnd = (i, on, dir, foot, u) => {
    const p = add(on, right(dir), grow[i].d), w = right(u), c = crossOf(dir, w);
    return Math.abs(c) < 1e-6 ? p : add(p, dir, crossOf([foot[0] - p[0], foot[1] - p[1]], w) / c);
  };
  const starts = [], ends = []; // strip ends whose own segment was dropped
  for (let first = 0; first < n; first++) {
    if (!(grow[first].d > 0) || (same(first) && !segs.every((_, i) => same(i)))) continue;
    const run = [first];
    while (run.length < n && same((run.at(-1) + 1) % n)) run.push((run.at(-1) + 1) % n);
    const closed = run.length === n && same(first);
    const keep = run.slice();
    for (;;) {
      const [s0, s1] = [run[0], run.at(-1)];
      const from = squareEnd(keep[0], base[keep[0]], segs[keep[0]].u0, base[s0], segs[s0].u0);
      const to = squareEnd(keep.at(-1), base[(keep.at(-1) + 1) % n], segs[keep.at(-1)].u1, base[(s1 + 1) % n], segs[s1].u1);
      const at = keep.map((s, k) => (k ? meet(keep[k - 1], s) : closed ? meet(keep.at(-1), s) : from));
      if (!closed) at.push(to);
      let worst = -1e-9, drop = -1;
      for (let k = 0; k < keep.length; k++) {
        if (segs[keep[k]].b) continue;
        const a = at[k], b = at[(k + 1) % at.length], u = segs[keep[k]].u0;
        const len = (b[0] - a[0]) * u[0] + (b[1] - a[1]) * u[1];
        if (len < worst) { worst = len; drop = k; }
      }
      if (drop < 0 || keep.length < 2) {
        // Dropped segments shrink to the corner that replaced them.
        run.forEach((s, k) => {
          const next = keep.findIndex((q) => run.indexOf(q) >= k);
          outer[s] = next < 0 ? at[closed ? 0 : keep.length] : at[next];
        });
        if (!closed) {
          outer[first] = null;
          if (keep[0] !== s0) starts[s0] = from;
          if (keep.at(-1) !== s1) ends[s1] = to;
        }
        break;
      }
      keep.splice(drop, 1);
    }
    if (closed) break;
  }
  return { outer, starts, ends };
}

/** Grow one flat. `thickness` sets the width of the corner slits. */
function growFlat(flat, joints, least, thickness) {
  const net = segmentsOf(flat);
  const growth = net.map((s) => (s.id ? edgeGrowth(s.id, joints) : { d: 0, type: null }));
  if (growth.every((g) => !g.d)) return flat;

  // 1. Weld gaps: move edges in and cross them again.
  const moved = net.map((s, i) => {
    const pr = (i + net.length - 1) % net.length;
    const d1 = Math.min(0, growth[pr].d), d2 = Math.min(0, growth[i].d);
    return d1 || d2 ? crossing(s.p, net[pr].u1, s.u0, d1, d2) : s.p;
  });

  // 2. Strips. At a vertex the outline leaves one strip and enters the next.
  const slit = Math.max(1, thickness || 0) / 2;
  const segs = cutSlits(flat, net, growth, slit), n = segs.length;
  const grow = segs.map((s) => (s.bare ? { d: 0, type: null } : growth[s.src]));
  // A split point lies on an edge that grows, so only true vertices can move.
  const base = segs.map((s, i) => (i && segs[i - 1].src === s.src ? s.p : moved[s.src]));
  const { outer, starts, ends } = stripCorners(segs, base, grow);
  /** Turn of the outline across the bare stretch beside segment i, looking forward (1) or back (-1). */
  const turnPast = (i, step) => {
    let j = (i + step + n) % n;
    if (!segs[j].bare) return 0;
    while (segs[j].bare && j !== i) j = (j + step + n) % n;
    if (segs[j].id !== segs[i].id) return 0;
    const [u, v] = step > 0 ? [segs[i].u1, segs[j].u0] : [segs[j].u1, segs[i].u0];
    return Math.atan2(crossOf(u, v), dotOf(u, v));
  };
  const out = [];
  const startAt = new Array(n), endAt = new Array(n);
  const put = (p, b = 0) => {
    const last = out[out.length - 1];
    if (last && Math.hypot(last[0] - p[0], last[1] - p[1]) < 1e-7) { last[2] = b; return out.length - 1; }
    out.push([p[0], p[1], b]);
    return out.length - 1;
  };
  for (let i = 0; i < n; i++) {
    const pr = (i + n - 1) % n;
    const a = segs[pr], s = segs[i], v = base[i];
    const d1 = Math.max(0, grow[pr].d), d2 = Math.max(0, grow[i].d);
    const b = s.b;
    if (!d1 && !d2) { endAt[pr] = put(v); startAt[i] = put(v, b); continue; }
    if (outer[i]) { endAt[pr] = put(outer[i]); startAt[i] = put(out[endAt[pr]], b); continue; }
    // Each strip ends square, or at the mating edge's own angle where that is
    // sharper. Beside a slit on an inward corner it is trimmed to clear the
    // strip across the slit.
    const lean = (id, other, d) => {
      const key = `${edgeFamily(id || '').family}|${edgeFamily(other || '').family}`;
      const phi = least[key] ?? Math.PI / 2;
      return phi < Math.PI / 2 - 1e-9 ? d / Math.tan(phi) : 0;
    };
    const clear = (k, step, d) => d * Math.tan(Math.max(0, -turnPast(k, step)) / 2);
    const l1 = s.bare ? clear(pr, 1, d1) : lean(a.id, s.id, d1);
    const l2 = a.bare ? clear(i, -1, d2) : lean(s.id, a.id, d2);
    /** End of a strip `d` wide at v, trimmed by l. On an arc it stays on the arc's own centre. */
    const endOf = (seg, u, d, l) => {
      const p = add(add(v, right(u), d), u, l);
      if (!seg.b || !l) return p;
      const turn = 4 * Math.atan(seg.b), next = segs[(segs.indexOf(seg) + 1) % n].p;
      const r = Math.hypot(next[0] - seg.p[0], next[1] - seg.p[1]) / (2 * Math.sin(turn / 2)); // negative when it turns right
      const c = add(v, right(u), -r), w = [p[0] - v[0], p[1] - v[1]], e = [v[0] - c[0], v[1] - c[1]];
      // Along w from v to the circle |r + d| about c.
      const A = dotOf(w, w), B = dotOf(w, e), D = B * B - A * (dotOf(e, e) - (r + d) ** 2);
      if (D < 0) return p;
      const k = [(-B - Math.sqrt(D)) / A, (-B + Math.sqrt(D)) / A].reduce((x, y) => (Math.abs(x - 1) < Math.abs(y - 1) ? x : y));
      return add(v, w, k);
    };
    const inner = interior(a.u1, s.u0) > Math.PI + 1e-6 && d1 && d2 ? crossing(v, a.u1, s.u0, d1, d2) : null;
    if (d1) { endAt[pr] = put(inner || ends[pr] || endOf(a, a.u1, d1, -l1)); if (!inner) put(v); } else endAt[pr] = put(v);
    if (d2) startAt[i] = put(inner || starts[i] || endOf(s, s.u0, d2, l2), b);
    else startAt[i] = put(v, b);
  }
  if (out.length > 1 && Math.hypot(out[0][0] - out.at(-1)[0], out[0][1] - out.at(-1)[1]) < 1e-7) {
    const last = out.length - 1;
    out.pop();
    for (const list of [startAt, endAt]) list.forEach((k, i) => { if (k === last) list[i] = 0; });
  }

  // An arc keeps its centre, so its bulge follows from where its ends landed.
  segs.forEach((s, i) => {
    if (!s.b || !grow[i].d && !grow[(i + 1) % n].d && !grow[(i + n - 1) % n].d) return;
    const q = segs[(i + 1) % n].p, a = 4 * Math.atan(s.b);
    const radius = Math.hypot(q[0] - s.p[0], q[1] - s.p[1]) / (2 * Math.sin(a / 2));
    const c = add(s.p, right(s.u0), -radius);
    const from = out[startAt[i]], to = out[endAt[i]];
    let sweep = Math.atan2(to[1] - c[1], to[0] - c[0]) - Math.atan2(from[1] - c[1], from[0] - c[0]);
    while (sweep - a > Math.PI) sweep -= 2 * Math.PI;
    while (a - sweep > Math.PI) sweep += 2 * Math.PI;
    from[2] = Math.tan(sweep / 4);
  });

  // 3. The net line of every strip: a fold for a straight flange, else a mark.
  const folds = [...(flat.folds || [])], marks = [...(flat.marks || [])];
  const curved = new Set();
  for (let i = 0; i < n; i++) {
    if (!(grow[i].d > 0)) continue;
    const j = (i + 1) % n;
    const pts = runPoints([[...base[i], segs[i].b], base[j]]);
    for (let k = 0; k + 1 < pts.length; k++) {
      marks.push({ a: pts[k], b: pts[k + 1], label: k || (i && segs[i - 1].id === segs[i].id) ? '' : grow[i].type.name, kind: 'joint' });
    }
    if (!grow[i].type.fold) continue;
    const next = segs[j];
    if (segs[i].b || (next.id === segs[i].id && !next.bare && Math.abs(crossOf(segs[i].u1, next.u0)) > 1e-3)) curved.add(segs[i].id);
    else folds.push({ a: base[i], b: base[j], angle: 90, dir: flat.face === 'outside' ? 'up' : 'down', joint: segs[i].id });
  }

  const ring = out.map(([x, y, b]) => (b ? [x, y, b] : [x, y]));
  const headOf = (v) => segs.findIndex((s) => s.src === v), tailOf = (v) => segs.findLastIndex((s) => s.src === v);
  const edges = (flat.edges || []).map((e) => ({ ...e, from: startAt[headOf(e.from)], to: endAt[tailOf((e.to + net.length - 1) % net.length)] }));
  const grown = makeFlat({ ...flat, outline: ring, edges, folds, marks });
  if (!flat.problem && (!grown.ok || crossesItself(ringToPoints(grown.outline)))) {
    grown.ok = false;
    grown.problem = 'The joint allowances run into each other on this pattern. Make them narrower, or split the pattern into more pieces';
  }
  return { ...grown, netOutline: flat.outline, netArea: flat.area, stretched: [...curved] };
}

/**
 * Apply joint allowances to every flat of a part.
 *
 * @param {object[]} flats net patterns with named edges
 * @param {object} joints `{ seam: { type, size, size2 }, joint, end1, end2, corner }`
 * @param {{thickness?:number}} [opts]
 * @returns {object[]} new flats; the input is not changed
 */
export function applyJoints(flats, joints, { thickness = 0 } = {}) {
  if (!joints) return flats;
  const least = seamAngles(flats);
  return flats.map((f) => growFlat(f, joints, least, thickness));
}

/* ------------------------------------------------------------------ face up */

const mirrorRing = (ring, x0) => {
  const n = ring.length;
  // Reversing the order keeps the ring anticlockwise. A bulge belongs to the
  // segment that starts at its point, so it moves to the other end; its sign
  // flips twice (mirror, then reversal) and stays.
  return ring.map((_, i) => {
    const p = ring[n - 1 - i], b = ring[(2 * n - 2 - i) % n][2];
    return b ? [x0 - p[0], p[1], b] : [x0 - p[0], p[1]];
  });
};

/** The same blank turned over left to right, so its other face is up. */
export function turnOver(flat) {
  const x0 = flat.bounds.minx + flat.bounds.maxx, n = flat.outline.length;
  const mv = (p) => [x0 - p[0], p[1]];
  const line = (l) => ({ ...l, a: mv(l.a), b: mv(l.b) });
  return {
    ...flat,
    face: flat.face === 'outside' ? 'inside' : 'outside',
    hand: { left: 'right', right: 'left' }[flat.hand] || flat.hand,
    outline: mirrorRing(flat.outline, x0),
    ...(flat.netOutline ? { netOutline: mirrorRing(flat.netOutline, x0) } : {}),
    holes: (flat.holes || []).map((h) => mirrorRing(h, x0)),
    folds: (flat.folds || []).map((f) => ({ ...line(f), dir: { up: 'down', down: 'up' }[f.dir] || f.dir })),
    marks: (flat.marks || []).map(line),
    points: (flat.points || []).map((q) => ({ ...q, p: mv(q.p) })),
    notes: (flat.notes || []).map((q) => ({ ...q, p: mv(q.p) })),
    edges: (flat.edges || []).map((e) => ({ ...e, from: n - 1 - e.to, to: n - 1 - e.from })),
  };
}

/** Show the chosen face of every flat: 'inside', 'outside', or anything else for as developed. */
export const setFace = (flats, face) => (face === 'inside' || face === 'outside'
  ? flats.map((f) => (f.face && f.face !== face ? turnOver(f) : f)) : flats);
