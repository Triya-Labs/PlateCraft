/**
 * Drawings for miter bends: the flat-pattern sheet (one pattern per unique
 * piece, with quantity) and the elevation in the plane of the bend plus the
 * section with its division lines. Built on the same drawing model as the
 * transition sheets, so screen, SVG and DXF all come from one pass.
 *
 * @module draw/miter
 */

import { bendNote } from '../core/bend.js';
import { Drawing, LAYERS } from './drawing.js';
import { dimAligned, dimH, dimV, dimStyle, edgeLabel, fmtLen } from './dims.js';
import { piecePoint, pieceEnds, ordinateTable } from '../core/miter.js';

const fmtN = (v) => (Math.abs(v - Math.round(v)) < 1e-9 ? String(Math.round(v)) : Number(v).toFixed(1));
const deg = (r) => (r * 180) / Math.PI;

/* ------------------------------------------------------------ pattern sheet */

/**
 * @param {Record<string, any>} model buildMiter() result
 * @param {Record<string, any>} dev developMiter() result
 * @param {Record<string, any>} [opts] {dimensions:'none'|'labels'|'full', numbers, bendLines, notes, titleBlock}
 */
export function buildMiterSheet(model, dev, opts = {}) {
  const o = { dimensions: 'labels', numbers: true, bendLines: true, titleBlock: true, notes: true, ...opts };
  const sheet = new Drawing('miter-pattern');
  const span = Math.max(1, ...dev.pieces.map((p) => Math.max(p.bounds.w, p.bounds.h * 2.2)));
  // One text height for the whole sheet, so small panels stay readable.
  const th = span / 70;
  const gap = th * 8;
  // One row per piece type (end, middle); panels of a type sit side by side.
  const rows = [];
  for (const piece of dev.pieces) {
    const row = rows.find((r) => r.type === piece.type);
    if (row) row.pieces.push(piece); else rows.push({ type: piece.type, pieces: [piece] });
  }
  let y = 0;
  for (const row of rows) {
    const drawings = row.pieces.map((piece) => buildMiterPiece(model, piece, { ...o, textHeight: th }));
    const maxY = Math.max(...drawings.map((d) => d.bounds().maxy));
    let x = 0, rowMin = Infinity;
    for (const d of drawings) {
      const b = d.bounds();
      sheet.merge(d, x - b.minx, y - maxY);
      x += b.w + gap;
      rowMin = Math.min(rowMin, b.miny - maxY);
    }
    y += rowMin - gap;
  }
  const total = sheet.bounds();
  const h = Math.max(total.w, total.h) / 60;
  if (o.notes) {
    const lines = miterNoteLines(model, dev);
    lines.forEach((t, k) => sheet.text([total.minx, total.miny - h * 2.4 - k * h * 1.7], t, h, { anchor: 'start', layer: LAYERS.NOTE }));
    if (o.titleBlock) titleBlock(sheet, model, total, h, lines.length);
  }
  return sheet;
}

/** One unique pattern, girth along +X, piece axis along +Y. */
export function buildMiterPiece(model, piece, o = {}) {
  const dw = new Drawing(piece.name);
  if (!piece.ok) {
    dw.text([0, 0], 'PATTERN COULD NOT BE DEVELOPED', 20, { anchor: 'start', layer: LAYERS.NOTE });
    return dw;
  }
  const b = piece.bounds;
  const size = Math.max(b.w, b.h * 2.2);
  const h = o.textHeight || size / 70;
  const st = dimStyle(h);
  dw.poly(piece.outline, LAYERS.CUT, true);

  // Tangent line: where the piece's axis touches the bend radius. Middle
  // pieces are symmetric about it; the cut ordinates are measured from it.
  if (piece.type === 'middle' && !piece.panel) {
    const ext = h * 2;
    dw.line([b.minx - ext, 0], [b.maxx + ext, 0], LAYERS.CENTER);
    dw.text([b.maxx + ext + h * 0.6, -h * 0.35], 'TL', h * 0.9, { anchor: 'start', layer: LAYERS.CENTER });
  }

  const inner = piece.marks.filter((mk) => mk.x > b.minx + 1e-6 && mk.x < b.maxx - 1e-6);
  if (o.bendLines !== false) {
    for (const mk of inner) dw.line([mk.x, mk.lo], [mk.x, mk.hi], mk.fold ? LAYERS.BEND : LAYERS.MARK);
  }

  if (o.dimensions !== 'none') {
    for (const mk of piece.marks) {
      const L = mk.hi - mk.lo;
      if (L < h * 2) continue;
      // Ordinate: the true length of this generator, written along it.
      edgeLabel(dw, [mk.x, mk.lo], [mk.x, mk.hi], fmtLen(L), h * 0.85, LAYERS.TEXT, 0.5);
    }
  }

  if (o.numbers !== false) {
    piece.marks.forEach((mk) => {
      dw.text([mk.x, b.miny - h * 1.6], String(mk.n), h * 0.95, { anchor: 'middle', layer: LAYERS.TEXT });
    });
    // Where heel, throat and the sides fall — the fitter needs these to set the piece.
    for (const mk of piece.marks) {
      const where = stationWord(mk, model.sec);
      if (where) dw.text([mk.x, mk.hi + h * 0.7], where, h * 0.75, { anchor: 'middle', layer: LAYERS.NOTE });
    }
  }

  if (o.dimensions === 'full') {
    const top = b.maxy + h * 4;
    for (let i = 0; i < piece.marks.length - 1; i++) {
      const a = piece.marks[i], c = piece.marks[i + 1];
      if (c.x - a.x > h * 3) dimH(dw, [a.x, a.hi], [c.x, c.hi], top, undefined, st);
    }
    const heel = piece.marks.reduce((x, mk) => (mk.hi - mk.lo > x.hi - x.lo ? mk : x), piece.marks[0]);
    dimV(dw, [b.maxx, heel.lo], [b.maxx, heel.hi], b.maxx + h * 6, `${fmtN(heel.hi - heel.lo)}`, st);
  }

  // Envelope: girth by length, what you check against stock.
  const bb = dw.bounds();
  dimH(dw, [b.minx, b.miny], [b.maxx, b.miny], bb.miny - h * 2.5, `${fmtN(b.w)}`, st);
  dimV(dw, [b.minx, b.miny], [b.minx, b.maxy], bb.minx - h * 2.5, `${fmtN(b.h)}`, st);

  const after = dw.bounds();
  const hand = piece.panel === 'cheek' ? ' (PAIRS, OPPOSITE HAND)' : '';
  dw.text([b.minx, after.miny - h * 2.2], `${piece.name.toUpperCase()} - QTY ${piece.qty}${hand}`, h * 1.3, { anchor: 'start', layer: LAYERS.NOTE });
  return dw;
}

function stationWord(mk, sec) {
  const half = sec.halfU;
  if (Math.abs(mk.u - half) < 1e-6 && Math.abs(mk.v) < 1e-6) return 'HEEL';
  if (Math.abs(mk.u + half) < 1e-6 && Math.abs(mk.v) < 1e-6) return 'THROAT';
  if (Math.abs(mk.u) < 1e-6) return 'SIDE';
  return '';
}

export function miterNoteLines(model, dev) {
  const { m, metrics: mt, sec } = model;
  const p = model.params;
  const size = m.section === 'circle'
    ? `ROUND ${m.sizeRef.toUpperCase()} ${fmtN(m.d)}`
    : `RECT ${fmtN(m.w)} x ${fmtN(m.h)}${m.r ? ` R${fmtN(m.r)}` : ''} (${m.sizeRef.toUpperCase()})`;
  return [
    `PLATECRAFT MITER BEND - ${size}  R=${fmtN(m.radius)}  ANGLE ${fmtN(m.angle)}DEG  ${m.pieces} PIECES  CUT ANGLE ${mt.alphaDeg.toFixed(3)}DEG`,
    `PATTERN SURFACE: ${m.surface === 'outside' ? `OUTSIDE (WRAP TEMPLATE) GIRTH ${mt.girth.toFixed(1)}` : `NEUTRAL (MID-THICKNESS) GIRTH ${mt.girth.toFixed(1)}`}   SEAM AT ${dev.seam.stationName.toUpperCase()}   t=${p.thickness} mm`,
    `${mt.centreToFace === null ? `CENTRE TO CENTRE ${mt.centreToCentre.toFixed(1)}` : `CENTRE TO FACE ${mt.centreToFace.toFixed(1)}`}   PIPE LENGTH NESTED ${mt.pipeLength.toFixed(0)}   WELD/JOINT ${mt.jointWeld.toFixed(0)}   WEIGHT ${mt.weight.toFixed(2)} kg`,
    'ALL DIMENSIONS ARE TRUE LENGTHS IN MILLIMETRES - PLOT AT 1:1 - NUMBERED LINES ARE ORDINATES (SEE REPORT)',
    `SOLID = CUT   DASHED = ${sec.kind === 'rect' && sec.r < 1e-9 ? 'FOLD / ' : ''}MARKING LINE   TL = TANGENT LINE   STAGGER SEAMS ON ADJACENT PIECES`,
    ...(sec.bend && m.surface !== 'outside' ? [bendNote(p)] : []),
    'PATTERN IS VIEWED FROM OUTSIDE THE DUCT, INLET SIDE DOWN',
  ];
}

function titleBlock(sheet, model, total, h, nNotes) {
  const { m, metrics: mt } = model;
  const p = model.params;
  const rows = [
    ['MADE WITH', 'PLATECRAFT - OPENENGTOOLS.COM'],
    ['DRAWING', 'MITER BEND - FLAT PATTERN DEVELOPMENT'],
    ['SECTION', m.section === 'circle' ? `ROUND ${m.sizeRef.toUpperCase()} ${fmtN(m.d)} mm` : `RECT ${fmtN(m.w)} x ${fmtN(m.h)} mm`],
    ['BEND', `R ${fmtN(m.radius)}  ${fmtN(m.angle)} DEG  ${m.pieces} PCS  ALPHA ${mt.alphaDeg.toFixed(3)} DEG`],
    ['MATERIAL', `t = ${p.thickness} mm   rho = ${p.density} kg/m3`],
    ['AREA / WT', `${mt.areaM2.toFixed(4)} m2   ${mt.weight.toFixed(2)} kg`],
    ['SCALE', '1:1 (TRUE SCALE)'],
    ['DATE', new Date().toISOString().slice(0, 10)],
  ];
  const rh = h * 2.0;
  const w1 = h * 9, w2 = h * 34;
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

/* -------------------------------------------------------------------- views */

/**
 * Elevation in the plane of the bend, with the section beside it.
 * @param {Record<string, any>} model
 * @param {{dims?:boolean, titles?:boolean, section?:boolean}} [opts]
 */
export function buildMiterViews(model, opts = {}) {
  const o = { dims: true, titles: true, section: true, ...opts };
  const dw = new Drawing('miter-views');
  const elev = miterElevation(model, o);
  dw.merge(elev, 0, 0);
  if (o.section) {
    const sec = miterSectionView(model, o);
    const eb = elev.bounds(), sb = sec.bounds();
    const gap = Math.max(eb.w, eb.h) * 0.12;
    dw.merge(sec, eb.maxx + gap - sb.minx, eb.miny - sb.miny);
  }
  return dw;
}

/** Elevation looking square onto the bend plane (−Y): X right, Z up. */
export function miterElevation(model, o = { dims: true, titles: true }) {
  const dw = new Drawing('miter-elevation');
  const { layout, R, sec, Lt, theta, alpha } = model;
  if (model.warnings.some((w) => w.level === 'error')) {
    dw.text([0, 0], 'CHECK THE INPUTS', 40, { anchor: 'middle', layer: LAYERS.NOTE });
    return dw;
  }
  const pr = (q) => [q[0], q[2]];
  const hu = sec.halfU;
  const at = (pa, u, end) => pr(piecePoint(pa, R, u, 0, pieceEnds(pa, R, u, Lt)[end]));
  const span = R + hu + Lt;
  const h = span / 24;
  const st = dimStyle(h);

  // Pieces
  for (const pa of layout) {
    dw.poly([at(pa, hu, 0), at(pa, hu, 1), at(pa, -hu, 1), at(pa, -hu, 0)], LAYERS.CUT, true);
  }
  // Centreline through the pieces and the true radius arc it is tangent to
  const cl = [];
  for (const pa of layout) { cl.push(at(pa, 0, 0)); cl.push(at(pa, 0, 1)); }
  dw.poly(cl, LAYERS.CENTER);
  const C = [0, R];
  dw.arc(C, R, -90, deg(theta) - 90, LAYERS.CENTER);
  // Joint planes all pass through the centre of the bend
  for (let k = 0; k < layout.length - 1; k++) dw.line(C, at(layout[k], -hu, 1), LAYERS.CENTER);
  dw.line(C, at(layout[0], -hu, 0), LAYERS.CENTER);
  dw.line(C, at(layout.at(-1), -hu, 1), LAYERS.CENTER);
  dw.circle(C, h * 0.25, LAYERS.CENTER);

  // Piece numbers
  layout.forEach((pa, i) => {
    const q = pr(piecePoint(pa, R, 0, 0, (pieceEnds(pa, R, 0, Lt)[0] + pieceEnds(pa, R, 0, Lt)[1]) / 2));
    dw.text([q[0], q[1] - h * 0.4], String(i + 1), h * 1.1, { anchor: 'middle', layer: LAYERS.TEXT });
  });
  if (!o.dims) return dw;

  // Tangent lines to their intersection, and the centre-to-face dimensions
  const T = [R * Math.tan(theta / 2), 0];
  const inFace = [-Lt, 0];
  const outFace = pr(piecePoint(layout.at(-1), R, 0, 0, Lt));
  if (theta < Math.PI * 0.95) {
    dw.line(at(layout[0], 0, 1), T, LAYERS.CENTER);
    dw.line(at(layout.at(-1), 0, 0), T, LAYERS.CENTER);
    const A = `A = ${fmtN(model.metrics.centreToFace)}`;
    dimAligned(dw, inFace, T, -(hu + h * 3), A, st);
    dimAligned(dw, T, outFace, -(hu + h * 3), A, st);
  }
  // Radius, angles
  const mid = [R * Math.sin(theta / 2), R - R * Math.cos(theta / 2)];
  dimAligned(dw, C, mid, 0, `R = ${fmtN(R)}`, st);
  dw.text([C[0] + h * 0.8, C[1] + h * 2.1], `θ = ${fmtN(deg(theta))}°`, h, { anchor: 'start', layer: LAYERS.DIM });
  dw.text([C[0] + h * 0.8, C[1] + h * 0.6], `α = ${deg(alpha).toFixed(2)}°  n = ${layout.length}`, h, { anchor: 'start', layer: LAYERS.DIM });

  if (o.titles) {
    const b = dw.bounds();
    dw.text([b.minx, b.miny - h * 2.4], `ELEVATION IN PLANE OF BEND - ${model.m.pieces} PIECES`, h * 1.2, { anchor: 'start', layer: LAYERS.NOTE });
  }
  return dw;
}

/**
 * Section seen from the outlet end looking back at the inlet, heel down to match the elevation, with the
 * numbered division lines that the ordinate table and pattern refer to.
 */
export function miterSectionView(model, o = { dims: true, titles: true }) {
  const dw = new Drawing('miter-section');
  const { path, sec, m } = model;
  const pr = (q) => [q.v, -q.u];
  dw.poly(path.pts.map(pr), LAYERS.CUT, true);
  const size = sec.kind === 'circle' ? sec.d : Math.max(sec.w, sec.h);
  const h = size / 18;
  const st = dimStyle(h);
  const ext = size * 0.12;
  dw.line([-size / 2 - ext, 0], [size / 2 + ext, 0], LAYERS.CENTER);
  dw.line([0, -size / 2 - ext], [0, size / 2 + ext], LAYERS.CENTER);

  const rows = ordinateTable(model);
  rows.slice(0, -1).forEach((r) => {
    const p = pr(r);
    const L = Math.hypot(p[0], p[1]) || 1;
    dw.line([0, 0], p, LAYERS.MARK);
    dw.text([p[0] + (p[0] / L) * h * 1.3, p[1] + (p[1] / L) * h * 1.3 - h * 0.35], String(r.n), h * 0.8, { anchor: 'middle', layer: LAYERS.TEXT });
  });
  const s0 = pr(path.pts[0]);
  dw.circle(s0, h * 0.3, LAYERS.SEAM);
  if (!o.dims) return dw;

  const side = (sec.kind === 'circle' ? sec.a : sec.h / 2) + h * 2.6;
  dw.text([-side, -sec.halfU + h * 0.2], 'HEEL', h * 0.85, { anchor: 'end', layer: LAYERS.NOTE });
  dw.text([-side, sec.halfU - h * 0.9], 'THROAT', h * 0.85, { anchor: 'end', layer: LAYERS.NOTE });
  if (sec.kind === 'circle') {
    dimH(dw, [-sec.a, 0], [sec.a, 0], -sec.a - h * 4.2, `Ø${fmtN(sec.d)}`, st);
  } else {
    dimH(dw, [-sec.h / 2, -sec.w / 2], [sec.h / 2, -sec.w / 2], -sec.w / 2 - h * 4.2, `${fmtN(sec.h)}`, st);
    dimV(dw, [sec.h / 2, -sec.w / 2], [sec.h / 2, sec.w / 2], sec.h / 2 + h * 3.2, `${fmtN(sec.w)}`, st);
  }
  if (o.titles) {
    const b = dw.bounds();
    const surf = m.surface === 'outside' ? 'OUTSIDE' : 'NEUTRAL';
    dw.text([b.minx, b.miny - h * 1.8], `SECTION FROM OUTLET END - DIVISION LINES (${surf} SIZE)`, h, { anchor: 'start', layer: LAYERS.NOTE });
  }
  return dw;
}
