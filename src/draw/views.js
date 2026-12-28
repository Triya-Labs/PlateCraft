/**
 * Plan and elevation views of the input geometry, laid out and dimensioned the
 * way the shop drawings in the geometry catalogue are: elevation on top, plan
 * below, sharing a vertical centre line.
 *
 * @module draw/views
 */

import { Drawing, LAYERS } from './drawing.js';
import { dimH, dimV, dimStyle, leader } from './dims.js';
import { normalizeShape, sizeRefName } from '../core/profiles.js';
import { dist2 } from '../core/vec.js';

/**
 * @param {Record<string, any>} model
 * @param {{plan?:boolean, elevation?:boolean, side?:boolean, dims?:boolean, titles?:boolean}} [opts]
 *        `dims:false` gives the clean outline used for catalogue thumbnails.
 * @returns {Drawing}
 */
export function buildViews(model, opts = {}) {
  const o = { plan: true, elevation: true, side: false, dims: true, titles: true, ...opts };
  const dw = new Drawing('views');
  const nb = normalizeShape(model.params.base);
  const nt = normalizeShape(model.params.top);
  const span = Math.max(nb.x, nb.y, nt.x, nt.y, model.params.height);
  const h = span / 26;
  const st = dimStyle(h);
  const gapY = span * (o.dims ? 0.55 : 0.28);

  const plan = planView(model, h, st, o);
  const planB = plan.bounds();
  if (o.elevation) {
    const elev = elevationView(model, h, st, 'front', o);
    const elevB = elev.bounds();
    dw.merge(elev, 0, -elevB.miny + planB.maxy + gapY);
  }
  if (o.plan) dw.merge(plan, 0, 0);
  if (o.side) {
    const side = elevationView(model, h, st, 'side', o);
    const sb = side.bounds();
    dw.merge(side, planB.maxx + span * 0.45 - sb.minx, -sb.miny + planB.maxy + gapY);
  }
  return dw;
}

/** Plan (top) view: both openings projected onto XY plus the fold lines. */
export function planView(model, h, st, o = { dims: true, titles: true }) {
  const dw = new Drawing('plan');
  const nb = normalizeShape(model.params.base);
  const p = model.params;

  const baseP = dedupe(model.base.map((q) => [q[0], q[1]]));
  const topP = dedupe(model.top.map((q) => [q[0], q[1]]));
  dw.poly(close(baseP), LAYERS.CUT, true);
  dw.poly(close(topP), LAYERS.CUT, true);

  for (const q of model.quads) {
    const a = model.verts[q.diagonal[0]], b = model.verts[q.diagonal[1]];
    if (dist2([a[0], a[1]], [b[0], b[1]]) > 1e-6) dw.line([a[0], a[1]], [b[0], b[1]], LAYERS.BEND);
  }
  for (let i = 0; i < model.M; i++) {
    const a = model.verts[model.weldBase[i]], b = model.verts[model.M + model.weldTop[i]];
    if (dist2([a[0], a[1]], [b[0], b[1]]) > 1e-6) dw.line([a[0], a[1]], [b[0], b[1]], LAYERS.BEND);
  }

  const b = dw.bounds();
  const ext = Math.max(b.w, b.h) * 0.09;
  dw.line([b.minx - ext, 0], [b.maxx + ext, 0], LAYERS.CENTER);
  dw.line([0, b.miny - ext], [0, b.maxy + ext], LAYERS.CENTER);
  if (!o.dims) return dw;

  dimH(dw, [-nb.x / 2, b.miny], [nb.x / 2, b.miny], b.miny - ext * 2.2, `X1 = ${fmtN(nb.x)}`, st);
  dimV(dw, [b.maxx, -nb.y / 2], [b.maxx, nb.y / 2], b.maxx + ext * 2.2, `Y1 = ${fmtN(nb.y)}`, st);

  const nt = normalizeShape(p.top);
  const topLabel = p.top.kind === 'circle' ? `ØD2 = ${fmtN(p.top.d)}` : `X2 = ${fmtN(nt.x)}`;
  dimH(dw, [p.offsetX - nt.x / 2, b.maxy], [p.offsetX + nt.x / 2, b.maxy], b.maxy + ext * 2.2, topLabel, st);
  if (p.top.kind !== 'circle') {
    dimV(dw, [b.minx, p.offsetY - nt.y / 2], [b.minx, p.offsetY + nt.y / 2], b.minx - ext * 2.2, `Y2 = ${fmtN(nt.y)}`, st);
  }
  if (p.offsetX) dimH(dw, [0, p.offsetY], [p.offsetX, p.offsetY], p.offsetY + ext * 1.1, `dtX = ${fmtN(p.offsetX)}`, st);
  if (p.offsetY) dimV(dw, [p.offsetX, 0], [p.offsetX, p.offsetY], p.offsetX + ext * 1.1, `dtY = ${fmtN(p.offsetY)}`, st);
  if (nb.radii && nb.radii[0] > 0) {
    const r = nb.radii[0];
    leader(dw, [nb.x / 2 - r * 0.3, nb.y / 2 - r * 0.3], [nb.x / 2 + ext, nb.y / 2 + ext], `R1 = ${fmtN(r)}`, h, LAYERS.NOTE);
  }
  if (o.titles) dw.text([b.minx, b.miny - ext * 4.2], `PLAN (${sizeRefName(p.sizeRef).toUpperCase()} SIZES)`, h * 1.3, { anchor: 'start', layer: LAYERS.NOTE });
  return dw;
}

/** Front (XZ) or side (YZ) elevation with the true silhouette outlined. */
export function elevationView(model, h, st, which = 'front', o = { dims: true, titles: true }) {
  const dw = new Drawing(`elevation-${which}`);
  const ax = which === 'front' ? 0 : 1;
  const pr = (q) => [q[ax], q[2]];
  const basePts = model.base.map(pr);
  const topPts = model.top.map(pr);

  for (let i = 0; i < model.M; i++) {
    dw.line(pr(model.verts[model.weldBase[i]]), pr(model.verts[model.M + model.weldTop[i]]), LAYERS.BEND);
  }
  dw.poly(hull(basePts.concat(topPts)), LAYERS.CUT, true);
  const { shown } = model;
  if (shown && shown.base !== model.base) dw.poly(hull(basePts.concat(shown.base.map(pr))), LAYERS.CUT, true);
  if (shown && shown.top !== model.top) dw.poly(hull(topPts.concat(shown.top.map(pr))), LAYERS.CUT, true);
  const bx = extentOf(basePts), tx = extentOf(topPts);
  dw.line([bx.min, 0], [bx.max, 0], LAYERS.CUT);
  dw.line(topPts[extremeIdx(topPts, -1)], topPts[extremeIdx(topPts, 1)], LAYERS.CUT);

  const b = dw.bounds();
  const ext = Math.max(b.w, b.h) * 0.09;
  dw.line([0, -ext], [0, b.maxy + ext], LAYERS.CENTER);
  if (!o.dims) return dw;

  dimV(dw, [b.maxx, 0], [b.maxx, model.params.height], b.maxx + ext * 2.2, `H = ${fmtN(model.params.height)}`, st);
  if (model.params.tiltAngle) {
    const t = topPts[extremeIdx(topPts, 1)];
    leader(dw, t, [t[0] + ext * 1.6, t[1] + ext * 1.6], `A = ${fmtN(model.params.tiltAngle)}°`, h, LAYERS.NOTE);
  }
  const mid = [(bx.min + tx.min) / 2, model.params.height / 2];
  leader(dw, mid, [mid[0] - ext * 2.4, mid[1] + ext * 1.4], `T = ${model.params.thickness}`, h, LAYERS.NOTE);
  if (o.titles) {
    dw.text([b.minx, b.miny - ext * 2.4],
      which === 'front' ? 'ELEVATION (LOOKING +Y)' : 'SIDE ELEVATION (LOOKING -X)',
      h * 1.3, { anchor: 'start', layer: LAYERS.NOTE });
  }
  return dw;
}

const fmtN = (v) => (Number.isInteger(v) ? String(v) : Number(v).toFixed(1));

function dedupe(pts) {
  const out = [];
  for (const p of pts) if (!out.length || dist2(out[out.length - 1], p) > 1e-7) out.push(p);
  if (out.length > 1 && dist2(out[0], out[out.length - 1]) < 1e-7) out.pop();
  return out;
}
const close = (pts) => (pts.length ? pts.concat([pts[0]]) : pts);

function extentOf(pts) {
  return { min: Math.min(...pts.map((p) => p[0])), max: Math.max(...pts.map((p) => p[0])) };
}
function extremeIdx(pts, dir) {
  let best = 0;
  for (let i = 1; i < pts.length; i++) if (pts[i][0] * dir > pts[best][0] * dir) best = i;
  return best;
}

/** Convex hull (monotone chain) used for the elevation silhouette. */
export function hull(pts) {
  const p = pts.slice().sort((a, b) => (a[0] - b[0]) || (a[1] - b[1]));
  if (p.length < 3) return p;
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [];
  for (const q of p) {
    while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop();
    lo.push(q);
  }
  const up = [];
  for (let i = p.length - 1; i >= 0; i--) {
    const q = p[i];
    while (up.length >= 2 && cross(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop();
    up.push(q);
  }
  lo.pop(); up.pop();
  const h2 = lo.concat(up);
  return h2.concat([h2[0]]);
}
