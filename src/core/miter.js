/**
 * Miter (segmented) bends — round pipe and rectangular duct.
 *
 * A miter bend of `n` pieces turning through `θ` has `n − 1` joints. Each
 * joint deflects the run by `θ/(n−1)`, so every joint plane is cut at
 *
 *     α = θ / (2(n − 1))          (the cut angle, "miter half-angle")
 *
 * to the square section. The two end pieces are half pieces; the `n − 2`
 * middle pieces are full pieces. Every joint plane passes through the centre
 * of the bend radius R, and each piece's straight axis is tangent to the
 * radius-R centreline arc — at its mid-length for a middle piece, at its square
 * end for an end piece. That is what keeps the centre-to-face dimension equal
 * to R·tan(θ/2), the same as a smooth bend of radius R.
 *
 * Each piece is a straight prism, so it develops *exactly* by unrolling its
 * cross-section: a surface generator at girth position `s`, whose radial
 * offset from the centreline in the plane of the bend is `u(s)` (positive
 * toward the heel), is cut by a joint plane at an angle `Δ` from the piece's
 * tangent point at
 *
 *     λ(s) = (R + u(s)) · tan Δ
 *
 * For a round section `u = r·cos φ` and the cut line is the familiar sine
 * curve; for a rectangular duct `u` is piecewise linear in `s`, so the cut
 * lines are straight and the cheeks come out as trapezoids. One formula, any
 * section — the same idea as the station ring in core/profiles.js.
 *
 * Coordinates: the inlet runs along +X at z = 0, the bend plane is XZ and the
 * bend turns toward +Z about the centre C = (0, 0, R). +Y is perpendicular to
 * the bend plane.
 *
 * @module core/miter
 */

import { add, mul, dist3, triArea } from './vec.js';
import { bendOf, weldGap, squareCutOverlap, bevelAdvice, DEFAULT_K } from './bend.js';

/** Default miter-bend parameters (stored under `params.miter`). */
export function defaultMiterParams() {
  return {
    section: 'circle',   // 'circle' | 'rect'
    d: 610,              // diameter (round)
    w: 800,              // width in the plane of the bend, heel ↔ throat (rect)
    h: 500,              // depth, cheek to cheek (rect)
    r: 0,                // corner radius (rect)
    sizeRef: 'od',       // the entered size is 'od' | 'mean' | 'id'
    surface: 'neutral',  // pattern for 'neutral' (plate rolling) | 'outside' (wrap-around template)
    radius: 915,         // centreline bend radius R
    angle: 90,           // total bend angle θ (degrees)
    pieces: 5,           // n, 2..8
    tangent: 0,          // straight extension on each end piece
    divisions: 16,       // ordinate divisions round the section
    seam: 'side',        // 'side' | 'throat' | 'heel' | 'corner'
    rectSplit: 'wrap',   // 'wrap' (one blank per piece) | 'panels' (heel, throat, 2 cheeks)
  };
}

export const MITER_PIECE_OPTIONS = [2, 3, 4, 5, 6, 7, 8];
export const MITER_DIVISIONS = [8, 12, 16, 24, 32, 48];

/** Common pipe ODs, ASME B36.10M (mm). */
export const NPS_OD = [
  ['2', 60.3], ['3', 88.9], ['4', 114.3], ['6', 168.3], ['8', 219.1], ['10', 273.1],
  ['12', 323.9], ['14', 355.6], ['16', 406.4], ['18', 457], ['20', 508], ['22', 559],
  ['24', 610], ['26', 660], ['28', 711], ['30', 762], ['32', 813], ['34', 864],
  ['36', 914], ['40', 1016], ['42', 1067], ['48', 1219], ['56', 1422], ['60', 1524],
];

const rad = (d) => (d * Math.PI) / 180;
const deg = (r) => (r * 180) / Math.PI;

/** Merge user input over the defaults and clamp it into a buildable range. */
export function normalizeMiter(m) {
  const p = { ...defaultMiterParams(), ...(m || {}) };
  p.pieces = Math.min(8, Math.max(2, Math.round(Number(p.pieces) || 5)));
  p.divisions = Math.max(4, Math.round((Number(p.divisions) || 16) / 4) * 4);
  for (const k of ['d', 'w', 'h', 'r', 'radius', 'angle', 'tangent']) p[k] = Number(p[k]) || 0;
  p.r = Math.max(0, p.r);
  p.tangent = Math.max(0, p.tangent);
  if (p.section !== 'rect') p.section = 'circle';
  if (p.section === 'circle' && p.seam === 'corner') p.seam = 'side';
  return p;
}

/**
 * Section sizes on the surface the pattern is developed for.
 * The entered size may be outside, mean or inside; the pattern is either the
 * neutral (mid-thickness) surface for rolling plate, or the outside surface
 * for a wrap-around template marked on existing pipe.
 */
export function patternSection(m, t) {
  const toMean = { od: -t, mean: 0, id: t }[m.sizeRef] ?? 0;
  const toSurface = m.surface === 'outside' ? t : 0;
  const adj = toMean + toSurface;
  if (m.section === 'circle') {
    const d = Math.max(0, m.d + adj);
    return { kind: 'circle', d, a: d / 2, halfU: d / 2 };
  }
  const w = Math.max(0, m.w + adj), h = Math.max(0, m.h + adj);
  // A corner radius lives on the same surface as the size it was given with, so
  // moving to another surface changes it by half as much as the full width.
  // Zero stays zero: that means a sharp brake corner, on any surface.
  const r = m.r > 0 ? Math.min(Math.max(0, m.r + adj / 2), w / 2, h / 2) : 0;
  return { kind: 'rect', w, h, r, halfU: w / 2 };
}

/**
 * Press-brake corners of a wrapped rectangular duct: a small arc at the pattern
 * surface whose developed length is the neutral arc. Separate panels, rolled
 * corners and round pipe have none.
 */
export function brakeCorner(m, sec, params) {
  if (sec.kind !== 'rect' || sec.r > 1e-9 || m.rectSplit === 'panels') return null;
  const { t, r, k } = bendOf(params);
  if (!(t > 0)) return null;
  const at = Math.min(r + (m.surface === 'outside' ? t : t / 2), sec.w / 2 * 0.999, sec.h / 2 * 0.999);
  // A wrap-around template covers the real outside; a blank gets the neutral arc.
  return { r: at, scale: m.surface === 'outside' ? 1 : (r + k * t) / at };
}

/**
 * Walk the cross-section once, counter-clockwise viewed from the outlet,
 * starting at the seam. Every sample carries its exact girth position `s`
 * (arc length, not chord), its offset `u` toward the heel and `v` across the
 * bend plane. `mark` flags the division / station generators used for the
 * ordinate table; `fold` flags a sharp corner (a real brake line).
 */
export function sectionPath(sec, m) {
  const els = sec.kind === 'circle' ? circleElements(sec, m) : rectElements(sec, m);
  // Each element is {type:'line', a, b, label?} or {type:'arc', c, r, a0, a1}
  const pts = [];
  let s = 0;
  const push = (u, v, extra = {}) => {
    const last = pts[pts.length - 1];
    if (last && Math.hypot(last.u - u, last.v - v) < 1e-9) { Object.assign(last, mergeFlags(last, extra)); return; }
    pts.push({ s, u, v, mark: false, fold: false, label: '', ...extra });
  };
  for (const e of els) {
    if (e.type === 'line') {
      push(e.a[0], e.a[1], e.startFlags || {});
      s += Math.hypot(e.b[0] - e.a[0], e.b[1] - e.a[1]);
      push(e.b[0], e.b[1], e.endFlags || {});
    } else {
      const s0 = s;
      push(e.c[0] + e.r * Math.cos(e.a0), e.c[1] + e.r * Math.sin(e.a0), e.flagsAt?.(0) || {});
      for (let i = 1; i <= e.steps; i++) {
        const th = e.a0 + ((e.a1 - e.a0) * i) / e.steps;
        s = s0 + e.r * Math.abs(th - e.a0) * (e.scale ?? 1);
        push(e.c[0] + e.r * Math.cos(th), e.c[1] + e.r * Math.sin(th), e.flagsAt?.(i) || {});
      }
    }
  }
  const P = s;
  // The path is closed: the last sample is the seam again.
  const last = pts[pts.length - 1];
  if (Math.hypot(last.u - pts[0].u, last.v - pts[0].v) > 1e-6) {
    pts.push({ ...pts[0], s: P });
  } else {
    last.s = P; last.mark = pts[0].mark; last.fold = pts[0].fold; last.label = pts[0].label;
  }
  pts[0].mark = true;
  pts[pts.length - 1].mark = true;
  return { pts, P };
}

const mergeFlags = (a, b) => ({
  mark: a.mark || !!b.mark, fold: a.fold || !!b.fold, label: a.label || b.label || '',
});

/** Round section: one full arc from the seam, divided into N equal parts. */
function circleElements(sec, m) {
  const a = sec.a;
  const N = m.divisions;
  const per = Math.max(1, Math.ceil(144 / N));   // fine samples between division lines
  const start = { heel: 0, side: Math.PI / 2, throat: Math.PI }[m.seam] ?? Math.PI / 2;
  return [{
    type: 'arc', c: [0, 0], r: a, a0: start, a1: start + 2 * Math.PI,
    steps: N * per,
    flagsAt: (i) => (i % per === 0 ? { mark: true } : {}),
  }];
}

/**
 * Rectangular / radiused-rectangular section as lines and quarter arcs.
 * Starts at the heel centre (u = +w/2) and is then rotated to the seam.
 */
function rectElements(sec, m = {}) {
  const { w, h } = sec;
  const hx = w / 2, hy = h / 2;
  if (sec.bend) return bentRectElements(sec, m);
  const { r } = sec;
  const sharp = r < 1e-9;
  const els = [];
  const corner = (cx, cy, q) => {
    if (sharp) return;
    els.push({
      type: 'arc', c: [cx, cy], r, a0: (Math.PI / 2) * q, a1: (Math.PI / 2) * (q + 1), steps: 8,
      flagsAt: (i) => (i === 4 ? { mark: true, label: 'corner' } : {}),
    });
  };
  const cflag = sharp ? { mark: true, fold: true, label: 'corner' } : { mark: true };
  // Quarter-by-quarter, labelled at the side centres.
  els.push({ type: 'line', a: [hx, 0], b: [hx, hy - r], startFlags: { mark: true, label: 'heel' }, endFlags: cflag });
  corner(hx - r, hy - r, 0);
  els.push({ type: 'line', a: [hx - r, hy], b: [0, hy], startFlags: cflag, endFlags: { mark: true, label: 'side' } });
  els.push({ type: 'line', a: [0, hy], b: [-hx + r, hy], endFlags: cflag });
  corner(-hx + r, hy - r, 1);
  els.push({ type: 'line', a: [-hx, hy - r], b: [-hx, 0], startFlags: cflag, endFlags: { mark: true, label: 'throat' } });
  els.push({ type: 'line', a: [-hx, 0], b: [-hx, -hy + r], endFlags: cflag });
  corner(-hx + r, -hy + r, 2);
  els.push({ type: 'line', a: [-hx + r, -hy], b: [0, -hy], startFlags: cflag, endFlags: { mark: true, label: 'side' } });
  els.push({ type: 'line', a: [0, -hy], b: [hx - r, -hy], endFlags: cflag });
  corner(hx - r, -hy + r, 3);
  els.push({ type: 'line', a: [hx, -hy + r], b: [hx, 0], startFlags: cflag, endFlags: { mark: true } });
  return els;
}

/** Sharp-cornered duct as folded on a brake: flats joined by bends, marked at the bend centre. */
function bentRectElements(sec, m) {
  const hx = sec.w / 2, hy = sec.h / 2;
  const corners = [[1, 1], [-1, 1], [-1, -1], [1, -1]];
  // A seam on a corner is not a bend, so that corner stays sharp.
  const rs = corners.map((_, q) => (q === 0 && m.seam === 'corner' ? 0 : sec.bend.r));
  const mids = [[hx, 0, 'heel'], [0, hy, 'side'], [-hx, 0, 'throat'], [0, -hy, 'side']];
  const els = [];
  for (let q = 0; q < 4; q++) {
    const [su, sv] = corners[q], r = rs[q];
    const a = q % 2 ? [su * (hx - r), sv * hy] : [su * hx, sv * (hy - r)];
    const b = q % 2 ? [su * hx, sv * (hy - r)] : [su * (hx - r), sv * hy];
    const [m0, m1] = [mids[q], mids[(q + 1) % 4]];
    const flag = r ? {} : { mark: true, fold: true, label: 'corner' };
    els.push({ type: 'line', a: m0, b: a, startFlags: { mark: true, label: m0[2] }, endFlags: flag });
    if (r) {
      els.push({
        type: 'arc', c: [su * (hx - r), sv * (hy - r)], r, scale: sec.bend.scale, steps: 8,
        a0: (Math.PI / 2) * q, a1: (Math.PI / 2) * (q + 1),
        flagsAt: (i) => (i === 4 ? { mark: true, fold: true, label: 'corner' } : {}),
      });
    }
    els.push({ type: 'line', a: b, b: m1, startFlags: flag, endFlags: { mark: true, label: q < 3 ? m1[2] : '' } });
  }
  return els;
}

/** Rotate a closed rectangular path so it starts at the requested seam. */
export function rotatePath(path, sec, seam) {
  if (sec.kind === 'circle') return path;
  const { pts, P } = path;
  const ring = pts.slice(0, -1);
  const target = {
    heel: (q) => Math.abs(q.u - sec.w / 2) < 1e-9 && Math.abs(q.v) < 1e-9,
    side: (q) => Math.abs(q.u) < 1e-9 && Math.abs(q.v - sec.h / 2) < 1e-9,
    throat: (q) => Math.abs(q.u + sec.w / 2) < 1e-9 && Math.abs(q.v) < 1e-9,
    corner: (q) => q.label === 'corner' && q.u > 0 && q.v > 0,
  }[seam] || (() => false);
  let i0 = ring.findIndex(target);
  if (i0 < 0) i0 = 0;
  const s0 = ring[i0].s;
  const out = [];
  for (let j = 0; j < ring.length; j++) {
    const q = ring[(i0 + j) % ring.length];
    out.push({ ...q, s: ((q.s - s0) + P) % P });
  }
  out[0].s = 0;
  out.push({ ...out[0], s: P });
  out[0].mark = true; out[out.length - 1].mark = true;
  return { pts: out, P };
}

/** A walk along the section with both its ends stopped short by `stop`. */
function shorten(pts, stop) {
  if (!(stop > 0)) return pts;
  const between = (p, q) => {
    const f = Math.min(1, stop / Math.abs(q.s - p.s)), mix = (k) => p[k] + (q[k] - p[k]) * f;
    return { ...p, ...Object.fromEntries(['s', 'u', 'v', 'lo', 'hi'].filter((k) => k in p).map((k) => [k, mix(k)])) };
  };
  return [between(pts[0], pts[1]), ...pts.slice(1, -1), between(pts.at(-1), pts.at(-2))];
}

/** The section walked from the seam. With the seam on a welded corner, both ends stop at the inside corner line. */
function cutPath(m, sec) {
  const path = rotatePath(sectionPath(sec, m), sec, m.seam);
  if (m.rectSplit === 'panels' || !(sec.stop > 0)) return path;
  const pts = shorten(path.pts, sec.stop).map((q) => ({ ...q, s: q.s - sec.stop }));
  return { pts, P: path.P - 2 * sec.stop };
}

/** Area of the blanks for a section: girth by length, less what the welded corners take off. */
function blankArea(model, sec, path) {
  const { m, layout, R, Lt } = model;
  const centre = layout.reduce((s, pa) => { const [a, b] = pieceEnds(pa, R, 0, Lt); return s + b - a; }, 0);
  // Without a corner seam ∮u ds = 0 for a section symmetric about its centre, so the centre-line length is exact.
  if (!(sec.stop > 0)) return path.P * centre;
  if (m.rectSplit === 'panels') return (path.P - 8 * sec.stop) * centre;
  return layout.reduce((sum, pa) => {
    const len = (u) => { const [a, b] = pieceEnds(pa, R, u, Lt); return b - a; };
    return sum + path.pts.slice(1).reduce((s, q, i) => s + ((q.s - path.pts[i].s) * (len(q.u) + len(path.pts[i].u))) / 2, 0);
  }, 0);
}

/**
 * The joint layout: for each piece the centreline angle of its tangent point
 * (βm) and of its two ends (βa, βb), all measured from the inlet.
 */
export function pieceAngles(m) {
  const n = m.pieces;
  const theta = rad(m.angle);
  const alpha = theta / (2 * (n - 1));
  const out = [];
  for (let k = 0; k < n; k++) {
    if (k === 0) out.push({ k, type: 'end', bm: 0, ba: 0, bb: alpha, squareA: true, squareB: false });
    else if (k === n - 1) out.push({ k, type: 'end', bm: theta, ba: theta - alpha, bb: theta, squareA: false, squareB: true });
    else {
      const ba = alpha + (k - 1) * 2 * alpha;
      out.push({ k, type: 'middle', bm: ba + alpha, ba, bb: ba + 2 * alpha, squareA: false, squareB: false });
    }
  }
  return { alpha, theta, pieces: out };
}

/** Distance along a piece from its tangent point to each end, for offset u. */
export function pieceEnds(pa, R, u, Lt) {
  const lo = pa.squareA ? -Lt : (R + u) * Math.tan(pa.ba - pa.bm);
  const hi = pa.squareB ? Lt : (R + u) * Math.tan(pa.bb - pa.bm);
  return [lo, hi];
}

/** 3D point on piece `pa` at section offset (u, v), `lam` along its axis. */
export function piecePoint(pa, R, u, v, lam) {
  const er = [Math.sin(pa.bm), 0, -Math.cos(pa.bm)];
  const t = [Math.cos(pa.bm), 0, Math.sin(pa.bm)];
  return add(add(add([0, 0, R], mul(er, R + u)), [0, v, 0]), mul(t, lam));
}

/**
 * Build the complete miter-bend model: 3D mesh (in the same shape the
 * transition model uses, so the 3D viewer and OBJ/STL exporters work on it
 * unchanged), metrics and warnings.
 * @param {Record<string, any>} params full app parameter set; geometry is read from `params.miter`
 */
export function buildMiter(params) {
  const m = normalizeMiter(params.miter);
  const t = Number(params.thickness) || 0;
  const sec = patternSection(m, t);
  const meanSec = patternSection({ ...m, surface: 'neutral' }, t);
  sec.bend = brakeCorner(m, sec, params);
  meanSec.bend = brakeCorner({ ...m, surface: 'neutral' }, meanSec, params);
  const panels = sec.kind === 'rect' && m.rectSplit === 'panels' && sec.r < 1e-9;
  const welded = panels || (sec.kind === 'rect' && m.seam === 'corner' && sec.r < 1e-9);
  // Plates welded at a corner stop at the inside corner line, on whichever surface the pattern lies.
  const stop = (surface) => (welded ? weldGap(Math.PI / 2, surface === 'outside' ? t : t / 2) : 0);
  sec.stop = stop(m.surface);
  meanSec.stop = stop('neutral');
  const path = cutPath(m, sec);
  // Number the division lines once, from the seam, so the ordinate table, the
  // section view and every pattern (panels included) use the same numbers.
  path.pts.filter((q) => q.mark || q.fold).forEach((q, i) => { q.n = i + 1; });
  const R = m.radius;
  const Lt = m.tangent;
  const { alpha, theta, pieces: layout } = pieceAngles(m);

  const verts = [];
  const tris = [];
  const edgeKinds = new Map();
  const key = (a, b) => (a < b ? `${a}_${b}` : `${b}_${a}`);
  const open = !panels && sec.stop > 0;    // the two edges of a corner seam are separate points
  const ringPts = open ? path.pts : path.pts.slice(0, -1);   // closed ring, no duplicate seam
  const nr = ringPts.length;
  const segs = [];

  for (const pa of layout) {
    const lo0 = verts.length;
    for (const q of ringPts) verts.push(piecePoint(pa, R, q.u, q.v, pieceEnds(pa, R, q.u, Lt)[0]));
    const hi0 = verts.length;
    for (const q of ringPts) verts.push(piecePoint(pa, R, q.u, q.v, pieceEnds(pa, R, q.u, Lt)[1]));
    for (let i = 0; i < nr; i++) {
      const j = (i + 1) % nr;
      const a0 = lo0 + i, a1 = lo0 + j, b0 = hi0 + i, b1 = hi0 + j;
      const fwd = dist3(verts[a0], verts[b1]) <= dist3(verts[a1], verts[b0]);
      const pair = fwd ? [[a0, b1, b0], [a0, a1, b1]] : [[a0, a1, b0], [a1, b1, b0]];
      for (const tv of pair) {
        const A = triArea(verts[tv[0]], verts[tv[1]], verts[tv[2]]);
        tris.push({ v: tv, quad: i, piece: pa.k, area: A, degenerate: A < 1e-9 });
      }
      edgeKinds.set(key(a0, a1), 'ring');
      edgeKinds.set(key(b0, b1), 'ring');
      const q = ringPts[i];
      // Panels are cut apart at the corners, so those are the seams there.
      const seam = panels ? q.fold : i === 0;
      edgeKinds.set(key(a0, b0), seam ? 'seam' : q.mark || q.fold ? 'wire' : 'none');
      // Diagonals only split flat faces or a fine round mesh; neither is a fold.
      edgeKinds.set(fwd ? key(a0, b1) : key(a1, b0), 'none');
    }
    segs.push({ ...pa, lo0, hi0 });
  }

  const inlet = layout[0];
  const outlet = layout[layout.length - 1];
  const base = ringPts.map((q) => piecePoint(inlet, R, q.u, q.v, -Lt));
  const top = ringPts.map((q) => piecePoint(outlet, R, q.u, q.v, Lt));

  const model = {
    kind: 'miter', params: { ...params, miter: m }, m, sec, meanSec, path, R, Lt, alpha, theta,
    layout: segs, verts, tris, edgeKinds, base, top,
  };
  model.area = tris.reduce((s, x) => s + x.area, 0);
  model.metrics = miterMetrics(model, params);
  model.warnings = validateMiter(model, params);
  return model;
}

/** Centreline, heel and throat lengths of one piece. */
export function pieceLengths(model, pa) {
  const { R, Lt, sec } = model;
  const len = (u) => { const [a, b] = pieceEnds(pa, R, u, Lt); return b - a; };
  return { centre: len(0), heel: len(sec.halfU), throat: len(-sec.halfU) };
}

function miterMetrics(model, params) {
  const { m, R, alpha, theta, Lt, path, layout } = model;
  const t = Number(params.thickness) || 0;
  const density = Number(params.density) || 0;
  const allowance = Number(params.allowance) || 0;

  const lengths = layout.map((pa) => pieceLengths(model, pa));
  const centreTotal = lengths.reduce((s, l) => s + l.centre, 0);
  // The pattern is cut to the exact girth, so report that rather than the faceted mesh.
  const areaExact = blankArea(model, model.sec, path);
  const areaM2 = areaExact / 1e6;
  const meanPath = cutPath(m, model.meanSec), meanGirth = meanPath.P;
  const unitWeight = (t / 1000) * density;

  // Weld length of one joint: the 3D length of the cut curve.
  let joint = 0;
  if (layout.length > 1) {
    const a = layout[0];
    for (let i = 0; i < path.pts.length - 1; i++) {
      const q0 = path.pts[i], q1 = path.pts[i + 1];
      joint += dist3(
        piecePoint(a, R, q0.u, q0.v, pieceEnds(a, R, q0.u, Lt)[1]),
        piecePoint(a, R, q1.u, q1.v, pieceEnds(a, R, q1.u, Lt)[1]),
      );
    }
  }
  const mid = lengths.find((_, i) => layout[i].type === 'middle');
  return {
    alphaDeg: deg(alpha), thetaDeg: deg(theta),
    joints: m.pieces - 1, middle: Math.max(0, m.pieces - 2),
    // A 180° return has parallel faces, so there is no centre-to-face: use the
    // centre-to-centre distance of the two legs instead.
    centreToFace: m.angle < 180 ? R * Math.tan(theta / 2) + Lt : null,
    centreToCentre: m.angle < 180 ? null : 2 * R,
    arcLength: R * theta,
    centreTotal,
    pipeLength: centreTotal,
    girth: path.P, meanGirth,
    areaM2,
    unitWeight,
    weight: (blankArea(model, model.meanSec, meanPath) / 1e6) * unitWeight * (1 + allowance / 100),
    meshAreaM2: model.area / 1e6,
    jointWeld: joint, totalWeld: joint * (m.pieces - 1),
    endPiece: lengths[0], midPiece: mid || null,
    triangleCount: model.tris.filter((x) => !x.degenerate).length,
    rOverD: R / ((model.meanSec.kind === 'circle' ? model.meanSec.d : model.meanSec.w) || 1),
  };
}

/** Blank or impossible material values, shared by transitions and miters. */
export function materialWarnings(p) {
  const t = Number(p.thickness) || 0, rho = Number(p.density) || 0;
  if (t < 0 || rho < 0) return [{ level: 'error', text: 'Thickness and density cannot be negative.' }];
  const w = [];
  if (t === 0) w.push({ level: 'warn', text: 'Thickness is blank or zero: the weight is zero and no plate thickness is allowed for.' });
  if (rho === 0) w.push({ level: 'warn', text: 'Density is blank or zero: the weight is zero.' });
  const { radius = 0, k = DEFAULT_K } = p.bend || {};
  if (!(radius >= 0)) w.push({ level: 'error', text: 'The bend radius cannot be negative.' });
  if (!(k > 0 && k <= 1)) w.push({ level: 'error', text: 'The K-factor must be above 0 and no more than 1. Use 0.44 if you have no test bend.' });
  return w;
}

function validateMiter(model, params) {
  const w = [];
  const { m, sec, R, metrics: mt } = model;
  const t = Number(params.thickness) || 0;
  w.push(...materialWarnings(params));
  const size = sec.kind === 'circle' ? sec.d : Math.min(sec.w, sec.h);
  if (!(size > 0) || (sec.kind === 'rect' && !(sec.w > 0 && sec.h > 0))) w.push({ level: 'error', text: 'The section must have positive dimensions.' });
  if (!(m.angle > 0) || m.angle > 180) w.push({ level: 'error', text: 'Bend angle must be between 0° and 180°.' });
  if (mt.alphaDeg >= 90 - 1e-9) w.push({ level: 'error', text: 'A 180° bend cannot be made from two pieces (the cut would be parallel to the pipe). Use three or more.' });
  if (R <= sec.halfU + 1e-9) {
    w.push({ level: 'error', text: `Bend radius R must exceed half the section (${(sec.halfU).toFixed(1)} mm) — otherwise the throat folds through itself.` });
  }
  if (w.some((x) => x.level === 'error')) return w;

  if (sec.kind === 'rect' && m.r > Math.min(m.w, m.h) / 2 + 1e-9) {
    w.push({ level: 'warn', text: `Corner radius ${m.r} mm does not fit the section. The pattern uses R${sec.r.toFixed(1)}.` });
  }

  if (mt.alphaDeg > 22.5 + 1e-9) {
    w.push({ level: 'warn', text: `Cut angle α = ${mt.alphaDeg.toFixed(2)}° exceeds 22.5°. Piping codes (e.g. ASME B31.3 §304.2.3) put miters steeper than 22.5° under much tighter pressure limits — add pieces to reduce α.` });
  }
  const throatMin = Math.max(25, 4 * t);
  const tp = mt.midPiece ? mt.midPiece.throat : mt.endPiece.throat;
  if (tp < throatMin) {
    w.push({ level: 'warn', text: `Throat length of a ${mt.midPiece ? 'middle' : 'end'} piece is only ${tp.toFixed(1)} mm — too short to fit up and weld comfortably. Increase R or use fewer pieces.` });
  }
  if (sec.kind === 'circle' && mt.rOverD < 1) {
    w.push({ level: 'info', text: `R/D = ${mt.rOverD.toFixed(2)}. Below 1D the throat is very tight; 1.5D is the usual long-radius choice.` });
  }
  if (sec.kind === 'rect' && mt.rOverD < 1) {
    w.push({ level: 'info', text: `R/W = ${mt.rOverD.toFixed(2)}. Tight-throat rectangular elbows usually need turning vanes (see SMACNA) to keep the pressure drop down.` });
  }
  if (m.pieces === 2) w.push({ level: 'info', text: 'Two pieces is a single miter: one cut at θ/2. Expect a high pressure drop; three or more pieces is usual for process lines.' });
  // An outside template goes round a made pipe, which is cut along the plane itself.
  if (m.surface !== 'outside') w.push(...bevelAdvice(squareCutOverlap(model.alpha, t)));
  if (sec.kind === 'rect' && m.rectSplit === 'panels' && sec.r > 0) {
    w.push({ level: 'info', text: 'Panels need sharp corners — with a corner radius the pattern stays wrapped in one blank per piece.' });
  }
  return w;
}

/* --------------------------------------------------------------- development */

/**
 * Develop the bend. Pieces of the same type are identical parts (the outlet
 * end piece is the inlet end piece turned round), so only the unique patterns
 * are developed, each with its quantity.
 *
 * A pattern is laid out with the girth along +X from the seam and the piece
 * axis along +Y, with y = 0 on the tangent line (middle piece) or the square
 * end (end piece). Because the surface is a prism, x is the exact arc length
 * and every generator keeps its true length — the development is exact.
 */
export function developMiter(model) {
  const { m, sec, path, layout, R, Lt } = model;
  const ok = !model.warnings.some((w) => w.level === 'error');
  if (!ok) return { pieces: [], ok: false, seam: { cuts: [], stationName: seamName(m) } };

  const types = [];
  types.push({ pa: layout[0], name: 'End piece', tag: 'A', qty: 2 });
  if (layout.length > 2) types.push({ pa: layout[1], name: 'Middle piece', tag: 'B', qty: layout.length - 2 });

  const split = sec.kind === 'rect' && m.rectSplit === 'panels' && sec.r < 1e-9;
  // Panels are cut at the corners, so start the walk on one.
  const walk = split ? rotatePath(path, sec, 'corner') : path;
  const pieces = [];
  for (const ty of types) {
    // End pieces are drawn square end down: the inlet piece as-is.
    const gen = walk.pts.map((q) => {
      const [lo, hi] = pieceEnds(ty.pa, R, q.u, Lt);
      return { ...q, lo, hi };
    });
    if (!split) {
      pieces.push(makePiece(gen, `${ty.name} ${ty.tag}`, ty.qty, ty.pa, model, '', 0));
    } else {
      // Cut the wrap at every fold; name each panel after where it sits.
      const cuts = [0];
      gen.forEach((g, i) => { if (i > 0 && i < gen.length - 1 && g.fold) cuts.push(i); });
      cuts.push(gen.length - 1);
      for (let c = 0; c < cuts.length - 1; c++) {
        const run = shorten(gen.slice(cuts[c], cuts[c + 1] + 1), sec.stop);
        pieces.push(makePiece(run, `${ty.name} ${ty.tag}`, ty.qty, ty.pa, model, panelName(run, sec), run[0].s));
      }
    }
  }
  const merged = split ? mergePanels(pieces) : pieces;
  return { pieces: merged, ok: merged.every((p) => p.ok), seam: { cuts: [0], stationName: seamName(m) }, split };
}

function makePiece(gen, name, qty, pa, model, panel, s0) {
  const lower = gen.map((g) => [g.s - s0, g.lo]);
  const upper = gen.map((g) => [g.s - s0, g.hi]);
  const outline = dedupe([...lower, ...upper.slice().reverse()]);
  if (outline.length && Math.hypot(outline[0][0] - outline.at(-1)[0], outline[0][1] - outline.at(-1)[1]) > 1e-9) outline.push(outline[0]);
  const marks = gen.map((g, i) => ({ i, n: g.n, x: g.s - s0, lo: g.lo, hi: g.hi, mark: g.mark, fold: g.fold, label: g.label, u: g.u, v: g.v }))
    .filter((g) => g.mark || g.fold);
  let area = 0;
  for (let i = 0; i < gen.length - 1; i++) {
    const ds = gen[i + 1].s - gen[i].s;
    area += ds * ((gen[i].hi - gen[i].lo) + (gen[i + 1].hi - gen[i + 1].lo)) / 2;
  }
  // Accuracy: every developed generator against its 3D length.
  let err = 0;
  for (const g of gen) {
    const p0 = piecePoint(pa, model.R, g.u, g.v, g.lo), p1 = piecePoint(pa, model.R, g.u, g.v, g.hi);
    err = Math.max(err, Math.abs(dist3(p0, p1) - (g.hi - g.lo)));
  }
  const xs = outline.map((p) => p[0]), ys = outline.map((p) => p[1]);
  const bounds = {
    minx: Math.min(...xs), maxx: Math.max(...xs), miny: Math.min(...ys), maxy: Math.max(...ys),
  };
  bounds.w = bounds.maxx - bounds.minx; bounds.h = bounds.maxy - bounds.miny;
  return {
    name: panel ? `${name} — ${panel}` : name,
    type: pa.type, qty: panel === 'cheek' ? qty * 2 : qty, panel,
    outline, lower, upper, marks, area, err, bounds,
    ok: outline.length > 3 && Number.isFinite(bounds.w),
    closed: !panel,
  };
}

/** Both cheek panels of a piece are the same plate, so list them once with double quantity. */
function mergePanels(pieces) {
  const out = [];
  const seen = new Set();
  for (const p of pieces) {
    const k = `${p.type}:${p.panel}`;
    if (p.panel === 'cheek' && seen.has(k)) continue;
    seen.add(k);
    out.push(p);
  }
  return out;
}

function panelName(run, sec) {
  const mid = run[Math.floor(run.length / 2)];
  const um = run.reduce((s, g) => s + g.u, 0) / run.length;
  if (Math.abs(um - sec.w / 2) < 1e-6) return 'heel';
  if (Math.abs(um + sec.w / 2) < 1e-6) return 'throat';
  return mid ? 'cheek' : 'panel';
}

function seamName(m) {
  return { side: 'side (neutral axis)', throat: 'throat', heel: 'heel', corner: 'corner' }[m.seam] || m.seam;
}

function dedupe(pts) {
  const out = [];
  for (const p of pts) if (!out.length || Math.hypot(out.at(-1)[0] - p[0], out.at(-1)[1] - p[1]) > 1e-9) out.push(p);
  return out;
}

/** Largest generator-length error over all developed pieces (mm). */
export function miterDevError(dev) {
  return dev.pieces.reduce((mx, p) => Math.max(mx, p.err), 0);
}

/* ------------------------------------------------------------------- tables */

/** One row per piece of the bend, in order from the inlet. */
export function pieceSchedule(model) {
  return model.layout.map((pa) => {
    const L = pieceLengths(model, pa);
    return {
      n: pa.k + 1,
      type: pa.type === 'end' ? (pa.k === 0 ? 'End (inlet)' : 'End (outlet)') : 'Middle',
      from: deg(pa.ba), to: deg(pa.bb),
      centre: L.centre, heel: L.heel, throat: L.throat,
    };
  });
}

/**
 * Ordinates for marking out: at every division line round the section, the
 * length of the generator for a middle piece and for an end piece, and the
 * offset of the cut from the piece's tangent line. These are the numbers the
 * fitter steps off on a wrap-around template.
 */
export function ordinateTable(model) {
  const { path, layout, R, Lt } = model;
  const end = layout[0];
  const mid = layout.length > 2 ? layout[1] : null;
  let n = 0;
  return path.pts.filter((q) => q.mark || q.fold).map((q) => {
    const tanA = Math.tan(model.alpha);
    n += 1;
    return {
      n,
      angle: model.sec.kind === 'circle' ? deg((q.s / path.P) * 2 * Math.PI) : null,
      s: q.s, u: q.u, v: q.v,
      where: describeStation(q, model.sec),
      offset: (R + q.u) * tanA,
      end: pieceEnds(end, R, q.u, Lt)[1] - pieceEnds(end, R, q.u, Lt)[0],
      middle: mid ? pieceEnds(mid, R, q.u, Lt)[1] - pieceEnds(mid, R, q.u, Lt)[0] : null,
    };
  });
}

function describeStation(q, sec) {
  const half = sec.halfU;
  if (Math.abs(q.u - half) < 1e-6 && Math.abs(q.v) < 1e-6) return 'heel';
  if (Math.abs(q.u + half) < 1e-6 && Math.abs(q.v) < 1e-6) return 'throat';
  if (Math.abs(q.u) < 1e-6) return 'side';
  if (q.fold) return 'corner';
  return '';
}

/**
 * Joint centres in the bend plane, for setting out on the floor. The piece axes
 * are tangents to the radius-R arc, so they meet outside it, at R / cos α from
 * the bend centre. The first joint is therefore on the inlet axis (z = 0).
 */
export function jointTable(model) {
  const { layout, R, alpha } = model;
  const Rj = R / Math.cos(alpha);
  const out = [];
  for (let k = 0; k < layout.length - 1; k++) {
    const b = layout[k].bb;
    const c = [Rj * Math.sin(b), R - Rj * Math.cos(b)];
    out.push({ n: k + 1, angle: deg(b), x: c[0], z: c[1] });
  }
  return out;
}

/** Summary cards for the report. */
export function miterCards(model, dev) {
  const mt = model.metrics;
  const p = model.params;
  const err = dev ? miterDevError(dev) : 0;
  const mid = mt.midPiece;
  return [
    { k: 'Cut angle α', v: mt.alphaDeg.toFixed(3), u: '°', accent: true, hint: `θ/(2(n−1)) = ${mt.thetaDeg}° / ${2 * mt.joints}` },
    { k: 'Pieces', v: `${model.m.pieces}`, u: 'pcs', hint: `2 end + ${mt.middle} middle · ${mt.joints} joint(s)` },
    mt.centreToFace === null
      ? { k: 'Centre to centre', v: mt.centreToCentre.toFixed(1), u: 'mm', hint: '2R, between the two parallel legs' }
      : { k: 'Centre to face', v: mt.centreToFace.toFixed(1), u: 'mm', hint: `R·tan(θ/2)${model.Lt ? ` + ${model.Lt} tangent` : ''}` },
    mid
      ? { k: 'Middle piece', v: mid.centre.toFixed(1), u: 'mm', hint: `Heel ${mid.heel.toFixed(1)} · throat ${mid.throat.toFixed(1)}` }
      : { k: 'End piece', v: mt.endPiece.centre.toFixed(1), u: 'mm', hint: `Heel ${mt.endPiece.heel.toFixed(1)} · throat ${mt.endPiece.throat.toFixed(1)}` },
    { k: 'Pipe length needed', v: mt.pipeLength.toFixed(0), u: 'mm', hint: 'Pieces nested end to end, alternate ones turned 180°; add saw kerf per cut' },
    { k: 'Weld per joint', v: mt.jointWeld.toFixed(0), u: 'mm', hint: `${mt.joints} joint(s) · ${(mt.totalWeld / 1000).toFixed(2)} m total` },
    { k: 'Surface area', v: mt.areaM2.toFixed(4), u: 'm²', hint: 'Developed girth × total centreline length' },
    { k: `Weight @ ${p.thickness} mm`, v: mt.weight.toFixed(2), u: 'kg', hint: `${mt.unitWeight.toFixed(2)} kg/m² · ${p.allowance || 0}% allowance` },
    { k: 'Developed girth', v: mt.girth.toFixed(1), u: 'mm', hint: model.m.surface === 'outside' ? 'Outside surface (wrap-around template)' : 'Neutral surface (plate rolling)' },
    { k: 'Pattern accuracy', v: err < 1e-6 ? '±0.000' : `±${err.toFixed(4)}`, u: 'mm', hint: 'Largest difference between a developed generator and its true length' },
  ];
}

/** Everything as one plain object — used by the JSON export. */
export function miterFullReport(model, dev) {
  return {
    generated: new Date().toISOString(),
    kind: 'miter',
    params: model.params,
    metrics: model.metrics,
    warnings: model.warnings,
    summary: miterCards(model, dev),
    pieces: pieceSchedule(model),
    ordinates: ordinateTable(model),
    joints: jointTable(model),
    patterns: dev.pieces.map((p) => ({
      name: p.name, qty: p.qty, width: p.bounds.w, height: p.bounds.h,
      outline: p.outline.map(([x, y]) => [x - p.bounds.minx, y - p.bounds.miny]),
    })),
  };
}

/** CSV of the main tables, for the estimator's spreadsheet. */
export function miterCSV(model, dev) {
  const L = [];
  const row = (...c) => L.push(c.map((v) => (typeof v === 'number' ? v.toFixed(3) : `"${String(v ?? '').replace(/"/g, '""')}"`)).join(','));
  row('PlateCraft miter bend - report');
  row('Generated', new Date().toISOString());
  L.push('');
  row('Summary'); row('Quantity', 'Value', 'Unit');
  for (const c of miterCards(model, dev)) row(c.k, c.v, c.u);
  L.push('');
  row('Piece schedule'); row('Piece', 'Type', 'From (deg)', 'To (deg)', 'Centreline', 'Heel', 'Throat');
  for (const r of pieceSchedule(model)) row(r.n, r.type, r.from, r.to, r.centre, r.heel, r.throat);
  L.push('');
  row('Ordinates'); row('Line', 'Position', 'Girth from seam', 'Offset u', 'End piece length', 'Middle piece length', 'Cut offset from TL');
  for (const r of ordinateTable(model)) row(r.n, r.where, r.s, r.u, r.end, r.middle ?? '', r.offset);
  L.push('');
  row('Joint centres (bend plane)'); row('Joint', 'Angle (deg)', 'X', 'Z');
  for (const r of jointTable(model)) row(r.n, r.angle, r.x, r.z);
  L.push('');
  row('Pattern outlines (mm, origin lower-left)');
  for (const p of dev.pieces) {
    row(p.name, `qty ${p.qty}`); row('Point', 'X', 'Y');
    p.outline.slice(0, -1).forEach(([x, y], i) => row(i + 1, x - p.bounds.minx, y - p.bounds.miny));
    L.push('');
  }
  return L.join('\r\n');
}
