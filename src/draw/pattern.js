/**
 * Builds the flat-pattern sheet drawing: cut outlines, fold lines, station
 * numbers, true-length labels, dimensions, seam callouts and a title block.
 *
 * @module draw/pattern
 */

import { bendNote } from '../core/bend.js';
import { Drawing, LAYERS } from './drawing.js';
import { dimAligned, dimH, dimV, dimStyle, edgeLabel, fmtLen } from './dims.js';
import { pieceInteriorLines } from '../core/develop.js';
import { describeShape, sizeRefName } from '../core/profiles.js';
import { ringNodes } from '../core/tables.js';
import { dist2 } from '../core/vec.js';

export const DIM_MODES = ['none', 'labels', 'full'];

/**
 * @param {Record<string, any>} model
 * @param {{pieces:Record<string, any>[], seam:Record<string, any>}} dev
 * @param {Record<string, any>} [opts]
 * @returns {Drawing}
 */
export function buildPatternSheet(model, dev, opts = {}) {
  const o = {
    dimensions: 'labels',
    numbers: true,
    bendLines: true,
    titleBlock: true,
    notes: true,
    ...opts,
  };
  const sheet = new Drawing('pattern');
  const sizes = dev.pieces.map((p) => p.bounds);
  const maxH = Math.max(1, ...sizes.map((b) => b.h));
  const gap = Math.max(...sizes.map((b) => b.w), maxH) * 0.14;

  let x = 0;
  for (let i = 0; i < dev.pieces.length; i++) {
    const piece = dev.pieces[i];
    const d = buildPiece(model, piece, o);
    const b = d.bounds();
    sheet.merge(d, x - b.minx, -b.miny);
    x += b.w + gap;
  }

  const total = sheet.bounds();
  const h = Math.max(total.w, total.h) / 60;
  if (o.notes) {
    const lines = noteLines(model, dev);
    lines.forEach((t, k) => sheet.text([total.minx, total.miny - h * 2.4 - k * h * 1.7], t, h, { anchor: 'start', layer: LAYERS.NOTE }));
    if (o.titleBlock) titleBlock(sheet, model, dev, total, h, lines.length);
  }
  return sheet;
}

/** One developed piece as its own drawing, in its own coordinates. */
export function buildPiece(model, piece, o = {}) {
  const dw = new Drawing(piece.name);
  if (!piece.ok || !piece.outline.length) {
    dw.text([0, 0], 'PATTERN COULD NOT BE DEVELOPED', 20, { anchor: 'start', layer: LAYERS.NOTE });
    return dw;
  }
  const b = piece.bounds;
  const size = Math.max(b.w, b.h);
  const h = size / 55;                    // text height
  const st = dimStyle(h);

  dw.poly(piece.outline, LAYERS.CUT, true);

  // Fold lines on BEND; layout lines across a flat face on MARK, never on BEND,
  // so nobody brakes a face that should stay flat.
  const inner = pieceInteriorLines(piece);
  if (o.bendLines !== false) {
    for (const l of inner) {
      dw.line(l.p, l.q, l.flat ? LAYERS.MARK : LAYERS.BEND);
      if (o.dimensions !== 'none') edgeLabel(dw, l.p, l.q, `${fmtLen(l.length)}${l.reverse ? ' DN' : ''}`, h * 0.78, LAYERS.TEXT, 0.55);
    }
  }

  // Station runs, de-duplicated for labelling
  const baseRun = dedupe(piece.baseIdx.map((i) => piece.dev[i]));
  const topRun = dedupe(piece.topIdx.map((i) => piece.dev[i]));

  if (o.dimensions !== 'none') {
    for (const run of [baseRun, topRun]) {
      for (let i = 0; i < run.length - 1; i++) edgeLabel(dw, run[i], run[i + 1], fmtLen(dist2(run[i], run[i + 1])), h * 0.85, LAYERS.TEXT);
    }
    // Seam edges
    const s1 = [piece.dev[piece.baseIdx[0]], piece.dev[piece.topIdx[0]]];
    const s2 = [piece.dev[piece.baseIdx.at(-1)], piece.dev[piece.topIdx.at(-1)]];
    edgeLabel(dw, s1[0], s1[1], fmtLen(dist2(s1[0], s1[1])), h * 0.85, LAYERS.TEXT);
    edgeLabel(dw, s2[0], s2[1], fmtLen(dist2(s2[0], s2[1])), h * 0.85, LAYERS.TEXT);
    const c = centroid2(piece.outline);
    const tag = (/** @type {any[]} */ [a, b2], /** @type {string} */ name) => { // beside the seam edge, on the outside of the blank
      const mx = (a[0] + b2[0]) / 2, my = (a[1] + b2[1]) / 2, L = dist2(a, b2) || 1;
      let nx = -(b2[1] - a[1]) / L, ny = (b2[0] - a[0]) / L;
      if (nx * (mx - c[0]) + ny * (my - c[1]) < 0) { nx = -nx; ny = -ny; }
      dw.text([mx + nx * h * 2.4, my + ny * h * 2.4 - h * 0.4], name, h * 1.1, { anchor: 'middle', layer: LAYERS.SEAM });
    };
    tag(s1, 'S1');
    tag(s2, 'S2');
  }

  if (o.numbers !== false) {
    // Point numbers are the ones in the report tables, on every piece.
    const labels = (side, ids) => {
      const { nodes, indexOf } = ringNodes(model, side);
      const [weld, off] = side === 'base' ? [model.weldBase, 0] : [model.weldTop, model.M];
      const out2 = [];
      ids.forEach((id, s) => {
        const p = piece.dev[id];
        if (out2.length && dist2(out2.at(-1).p, p) <= 1e-7) return;
        out2.push({ p, label: nodes[indexOf.get(off + weld[piece.ringAt[s]])].label });
      });
      return out2;
    };
    labels('base', piece.baseIdx).forEach(({ p, label }) => dw.text([p[0], p[1] - h * 1.5], label, h * 0.95, { anchor: 'middle', layer: LAYERS.TEXT }));
    labels('top', piece.topIdx).forEach(({ p, label }) => dw.text([p[0], p[1] + h * 0.8], label, h * 0.95, { anchor: 'middle', layer: LAYERS.TEXT }));
  }

  if (o.dimensions === 'full') {
    const c = centroid2(piece.outline);
    const off = size * 0.055;
    const seg = (a, bb) => {
      if (dist2(a, bb) < h * 2.2) return;                 // too small to dimension
      const mx = (a[0] + bb[0]) / 2 - c[0], my = (a[1] + bb[1]) / 2 - c[1];
      const nx = -(bb[1] - a[1]), ny = bb[0] - a[0];
      const sgn = (nx * mx + ny * my) >= 0 ? 1 : -1;
      dimAligned(dw, a, bb, sgn * off, undefined, st);
    };
    for (let i = 0; i < baseRun.length - 1; i++) seg(baseRun[i], baseRun[i + 1]);
    for (let i = 0; i < topRun.length - 1; i++) seg(topRun[i], topRun[i + 1]);
  }

  // Overall envelope, always useful for choosing sheet size
  const bb = dw.bounds();
  dimH(dw, [b.minx, b.miny], [b.maxx, b.miny], bb.miny - size * 0.06, undefined, st);
  dimV(dw, [b.minx, b.miny], [b.minx, b.maxy], bb.minx - size * 0.06, undefined, st);

  const after = dw.bounds();
  dw.text([b.minx, after.miny - h * 2.2], piece.name.toUpperCase(), h * 1.25, { anchor: 'start', layer: LAYERS.NOTE });
  return dw;
}

function dedupe(pts) {
  const out = [];
  for (const p of pts) {
    if (!p) continue;
    if (!out.length || dist2(out[out.length - 1], p) > 1e-7) out.push(p);
  }
  return out;
}

function centroid2(pts) {
  const s = pts.reduce((a, p) => [a[0] + p[0], a[1] + p[1]], [0, 0]);
  return [s[0] / pts.length, s[1] / pts.length];
}

/** Notes printed under the sheet (also reused by the on-screen caption). */
export function noteLines(model, dev) {
  const p = model.params;
  const m = model.metrics;
  const tilt = p.tiltAngle ? `  TILT ${p.tiltAngle}° @ AZ ${p.tiltAzimuth}°` : '';
  const off = (p.offsetX || p.offsetY) ? `  OFFSET dtX ${p.offsetX} dtY ${p.offsetY}` : '  CONCENTRIC';
  return [
    `PLATECRAFT DUCT TRANSITION - ${describeShape(p.base).toUpperCase()}  TO  ${describeShape(p.top).toUpperCase()}  (${sizeRefName(p.sizeRef).toUpperCase()} SIZES)`,
    `HEIGHT ${p.height}${off}${tilt}   DIVISIONS N=${p.divisions}   ROUND ENDS ${p.roundEnds === 'chord' ? 'FACETED (CHORD GIRTH)' : 'TRUE ARC GIRTH'}   PIECES ${dev.pieces.length}   SEAM AT ${dev.seam.stationName}`,
    `SURFACE AREA ${m.areaM2.toFixed(4)} M2   MATERIAL t=${p.thickness} mm   WEIGHT ${m.weight.toFixed(2)} kg (incl. ${p.allowance}% allowance)`,
    'ALL DIMENSIONS ARE TRUE LENGTHS IN MILLIMETRES - PLOT AT 1:1 - PATTERN IS ON THE MID-THICKNESS SURFACE',
    ...(dev.pieces.some((q) => q.bends) ? [bendNote(p)] : []),
    'SOLID = CUT LINE   LAYER BEND = FOLD   LAYER MARK = LAYOUT LINE ON A FLAT FACE, DO NOT BEND   S1,S2 = SEAM EDGES',
    'PATTERN IS VIEWED FROM INSIDE THE DUCT - FOLD UP UNLESS A LINE IS TAGGED DN (DOWN)',
  ];
}

/** Simple ruled title block anchored at the bottom-left of the sheet. */
function titleBlock(sheet, model, dev, total, h, nNotes) {
  const p = model.params;
  const m = model.metrics;
  const rows = [
    ['MADE WITH', 'PLATECRAFT - OPENENGTOOLS.COM'],
    ['DRAWING', 'DUCT TRANSITION - FLAT PATTERN DEVELOPMENT'],
    ['BASE', describeShape(p.base).toUpperCase()],
    ['TOP', describeShape(p.top).toUpperCase()],
    ['HEIGHT', `${p.height} mm`],
    ['MATERIAL', `t = ${p.thickness} mm   rho = ${p.density} kg/m3`],
    ['AREA / WT', `${m.areaM2.toFixed(4)} m2   ${m.weight.toFixed(2)} kg`],
    ['SCALE', '1:1 (TRUE SCALE)'],
    ['DATE', new Date().toISOString().slice(0, 10)],
  ];
  const rh = h * 2.0;
  const w1 = h * 9, w2 = h * 30;
  const x0 = total.minx;
  const y0 = total.miny - h * 2.4 - nNotes * h * 1.7 - rh * rows.length - h * 2;
  for (let i = 0; i < rows.length; i++) {
    const y = y0 + rh * (rows.length - 1 - i);
    sheet.poly([[x0, y], [x0 + w1 + w2, y], [x0 + w1 + w2, y + rh], [x0, y + rh]], LAYERS.NOTE, true);
    sheet.line([x0 + w1, y], [x0 + w1, y + rh], LAYERS.NOTE);
    sheet.text([x0 + h * 0.5, y + rh * 0.32], rows[i][0], h * 0.9, { anchor: 'start', layer: LAYERS.NOTE });
    sheet.text([x0 + w1 + h * 0.5, y + rh * 0.32], rows[i][1], h * 0.9, { anchor: 'start', layer: LAYERS.NOTE });
  }
}
