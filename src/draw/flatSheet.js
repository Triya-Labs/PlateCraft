/**
 * The pattern sheet for any shape, drawn from its flat parts alone: cut lines,
 * folds, marking lines, numbers, true lengths, notes and a title block.
 *
 * @module draw/flatSheet
 */

import { Drawing, LAYERS } from './drawing.js';
import { dimAligned, dimH, dimV, dimStyle, edgeLabel } from './dims.js';
import { formatter, isImperial } from '../core/units.js';
import { bulgeArc, edgePoints, flatWeight } from '../core/flat.js';

const MARK_LAYER = { tangent: LAYERS.CENTER, centre: LAYERS.CENTER, joint: LAYERS.SEAM };
const HANDS = { left: ' - LEFT HAND', right: ' - RIGHT HAND', pair: ' (PAIRS, OPPOSITE HAND)' };

/**
 * @param {Record<string, any>[]} flats
 * @param {Record<string, any>} [opts] {dimensions:'none'|'labels'|'full', numbers, bendLines, notes, titleBlock,
 *        title, lines: extra note lines, units: see formatter() in core/units.js}
 * @returns {Drawing}
 */
export function buildFlatSheet(flats, opts = {}) {
  /** @type {Record<string, any>} */
  const o = { dimensions: 'labels', numbers: true, bendLines: true, notes: true, titleBlock: true, title: '', lines: [], ...opts };
  const fmt = formatter(o.units);
  const sheet = new Drawing('pattern');
  // One text height for the whole sheet, so small pieces stay readable.
  const th = Math.max(1, ...flats.map((f) => Math.max(f.bounds.w, f.bounds.h))) / 62;
  const gap = th * 8;
  const rows = [...new Set(flats.map((f) => f.row))].sort((a, b) => a - b);
  let y = 0;
  for (const row of rows) {
    const drawings = flats.filter((f) => f.row === row).map((f) => buildFlat(f, { ...o, textHeight: th }));
    const top = Math.max(...drawings.map((d) => d.bounds().maxy));
    let x = 0, low = 0;
    for (const d of drawings) {
      const b = d.bounds();
      sheet.merge(d, x - b.minx, y - top);
      x += b.w + gap;
      low = Math.min(low, b.miny - top);
    }
    y += low - gap;
  }
  if (!o.notes) return sheet;

  const total = sheet.bounds();
  const h = Math.max(total.w, total.h) / 60;
  const lines = [...o.lines, ...sheetNotes(flats, fmt)];
  lines.forEach((t, k) => sheet.text([total.minx, total.miny - h * 2.4 - k * h * 1.7], t, h, { anchor: 'start', layer: LAYERS.NOTE }));
  if (o.titleBlock) titleBlock(sheet, flats, fmt, o.title, total, h, lines.length);
  return sheet;
}

/** One flat part in its own coordinates. */
export function buildFlat(flat, o = {}) {
  const dw = new Drawing(flat.name);
  const b = flat.bounds;
  const h = o.textHeight || Math.max(b.w, b.h, 1) / 62;
  if (flat.outline.length < 2) {
    dw.text([0, 0], (flat.problem || 'NO PATTERN').toUpperCase(), h, { anchor: 'start', layer: LAYERS.NOTE });
    return dw;
  }
  const st = dimStyle(h);
  const { len } = formatter(o.units);
  const labels = o.dimensions !== 'none';
  dw.poly(flat.outline, LAYERS.CUT, true);
  for (const hole of flat.holes) dw.poly(hole, LAYERS.CUT, true);

  const on = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]);
  if (o.bendLines !== false) {
    for (const f of flat.folds) {
      dw.line(f.a, f.b, LAYERS.BEND);
      if (labels) edgeLabel(dw, f.a, f.b, `${len(on(f.a, f.b))}${f.dir === 'down' ? ' DN' : ''}`, h * 0.8, LAYERS.TEXT, 0.55);
    }
  }
  for (const m of flat.marks) {
    const layer = MARK_LAYER[m.kind] || LAYERS.MARK;
    const guide = m.kind === 'tangent' || m.kind === 'centre' || m.kind === 'joint';
    if (o.bendLines === false && !guide) continue;
    dw.line(m.a, m.b, layer);
    if (guide) {
      if (m.label) dw.text([m.b[0] + h * 0.6, m.b[1] - h * 0.35], m.label, h * 0.9, { anchor: 'start', layer });
    } else if (labels && m.kind !== 'curve') edgeLabel(dw, m.a, m.b, len(on(m.a, m.b)), h * 0.8, LAYERS.TEXT, m.kind === 'ordinate' ? 0.5 : 0.55);
  }

  const mid = [(b.minx + b.maxx) / 2, (b.miny + b.maxy) / 2];
  if (labels) {
    const all = [flat.outline, ...flat.holes];
    for (const ring of all) {
      ring.forEach((p, i) => {
        const q = ring[(i + 1) % ring.length];
        const arc = bulgeArc(p, q, p[2]);
        if (arc) {
          const t = arc.start + arc.sweep / 2;
          const at = (r) => [arc.centre[0] + r * Math.cos(t), arc.centre[1] + r * Math.sin(t)];
          if (arc.r * Math.abs(arc.sweep) > h * 3) {
            const outer = at(arc.r + h * 1.2);
            dw.text(outer, `R${len(arc.r)}  ARC ${len(arc.r * Math.abs(arc.sweep))}`, h * 0.85, { anchor: 'middle', layer: LAYERS.TEXT });
          }
          return;
        }
        if (on(p, q) >= h * 1.6) edgeLabel(dw, p, q, len(on(p, q)), h * 0.85, LAYERS.TEXT);
        if (o.dimensions === 'full' && on(p, q) >= h * 2.2) {
          const nx = -(q[1] - p[1]), ny = q[0] - p[0];
          const out = nx * ((p[0] + q[0]) / 2 - mid[0]) + ny * ((p[1] + q[1]) / 2 - mid[1]) >= 0 ? 1 : -1;
          dimAligned(dw, p, q, out * h * 3.4, len(on(p, q)), st);
        }
      });
    }
  }
  if (o.numbers !== false) {
    for (const { p, label } of flat.points) {
      const up = p[1] >= mid[1];
      dw.text([p[0], p[1] + (up ? h * 0.8 : -h * 1.5)], String(label), h * 0.95, { anchor: 'middle', layer: LAYERS.TEXT });
    }
  }
  if (labels) {
    for (const e of flat.edges) {
      const side = /^seam(\d)$/.exec(e.id);
      if (!side) continue;
      const pts = edgePoints(flat, e);
      const [p, q] = [pts[0], pts.at(-1)];
      const L = on(p, q) || 1; // the metal is on the left of the way round, so go right
      const at = [(p[0] + q[0]) / 2 + ((q[1] - p[1]) / L) * h * 2.4, (p[1] + q[1]) / 2 - ((q[0] - p[0]) / L) * h * 2.4 - h * 0.4];
      dw.text(at, `S${side[1]}`, h * 1.1, { anchor: 'middle', layer: LAYERS.SEAM });
    }
  }
  for (const n of flat.notes) dw.text([n.p[0], n.p[1] + (n.p[1] >= mid[1] ? h * 2.2 : -h * 2.8)], n.text, h * 0.85, { anchor: 'middle', layer: LAYERS.NOTE });

  // Envelope, for choosing the sheet
  const bb = dw.bounds();
  dimH(dw, [b.minx, b.miny], [b.maxx, b.miny], bb.miny - h * 2.5, len(b.w), st);
  dimV(dw, [b.minx, b.miny], [b.minx, b.maxy], bb.minx - h * 2.5, len(b.h), st);
  const under = dw.bounds().miny;
  const name = `${flat.tag ? `${flat.tag}  ` : ''}${flat.name}`.toUpperCase();
  dw.text([b.minx, under - h * 2.2], `${name} - QTY ${flat.qty}${HANDS[flat.hand] || ''}`, h * 1.25, { anchor: 'start', layer: LAYERS.NOTE });
  if (!flat.ok) dw.text([b.minx, under - h * 4.2], `DO NOT CUT - ${flat.problem.toUpperCase()}`, h * 1.25, { anchor: 'start', layer: LAYERS.SEAM });
  return dw;
}

/** Sheet metal is sold by thickness in mm, so that is always shown beside inches. */
const thicknessText = (t, fmt) => (isImperial(fmt.units.length) ? `${(t / 25.4).toFixed(4).replace(/^0/, '')}" (${+t.toFixed(3)} mm)` : `${t} mm`);

/** What every sheet has to say about how it is drawn. */
const UNIT_NAMES = {
  mm: 'MILLIMETRES', cm: 'CENTIMETRES', m: 'METRES', in: 'INCHES', dec: 'INCHES', ft: 'FEET AND INCHES',
};

function sheetNotes(flats, fmt) {
  const faces = [...new Set(flats.map((f) => f.face))];
  const marks = new Set(flats.flatMap((f) => f.marks.map((m) => m.kind)));
  const key = ['SOLID = CUT LINE'];
  if (flats.some((f) => f.folds.length)) key.push('LAYER BEND = FOLD, UP UNLESS TAGGED DN (DOWN)');
  if (marks.has('layout') || marks.has('curve')) key.push('LAYER MARK = LAYOUT LINE ON A FLAT FACE, DO NOT BEND');
  if (marks.has('ordinate')) key.push('NUMBERED LINES = ORDINATES (SEE REPORT)');
  if (marks.has('joint')) key.push('LAYER SEAM = JOINT LINE');
  if (marks.has('cross')) key.push('LINES CORNER TO CORNER = CROSS-BREAK, A LIGHT CREASE');
  if (marks.has('bead')) key.push('LINES ACROSS A PANEL = BEADS');
  if (marks.has('stiffener')) key.push('LINES ACROSS A PANEL = STIFFENERS');
  return [
    `ALL DIMENSIONS ARE TRUE LENGTHS IN ${UNIT_NAMES[fmt.units.length]} - PLOT AT 1:1`,
    key.join('   '),
    ...(flats.some((f) => f.approx) ? ['APPROXIMATE PATTERN - THIS SURFACE CANNOT BE FLATTENED EXACTLY. TRIM TO FIT'] : []),
    faces.length === 1 ? `PATTERN IS DRAWN WITH THE ${faces[0].toUpperCase()} FACE UP` : 'FACE UP: SEE EACH PIECE',
  ];
}

function titleBlock(sheet, flats, fmt, title, total, h, nNotes) {
  const weight = flats.reduce((s, f) => s + flatWeight(f) * f.qty, 0);
  const area = flats.reduce((s, f) => s + f.area * f.qty, 0);
  const f0 = flats[0];
  const rows = [
    ['MADE WITH', 'PLATECRAFT - OPENENGTOOLS.COM'],
    ['DRAWING', 'FLAT PATTERN DEVELOPMENT'],
    ...(title ? [['PART', title.toUpperCase()]] : []),
    ...(f0 ? [['MATERIAL', `${f0.material ? `${f0.material.toUpperCase()}   ` : ''}t = ${thicknessText(f0.thickness, fmt)}   rho = ${f0.density} kg/m3`]] : []),
    ['AREA / WT', `${fmt.area(area, 4)}   ${fmt.weight(weight)}   (${flats.reduce((s, f) => s + f.qty, 0)} PIECES)`],
    ['SCALE', '1:1 (TRUE SCALE)'],
    ['DATE', new Date().toISOString().slice(0, 10)],
  ];
  const rh = h * 2, w1 = h * 9, w2 = h * 34;
  const x0 = total.minx;
  const y0 = total.miny - h * 2.4 - nNotes * h * 1.7 - rh * rows.length - h * 2;
  rows.forEach(([k, v], i) => {
    const y = y0 + rh * (rows.length - 1 - i);
    sheet.poly([[x0, y], [x0 + w1 + w2, y], [x0 + w1 + w2, y + rh], [x0, y + rh]], LAYERS.NOTE, true);
    sheet.line([x0 + w1, y], [x0 + w1, y + rh], LAYERS.NOTE);
    sheet.text([x0 + h * 0.5, y + rh * 0.32], k, h * 0.9, { anchor: 'start', layer: LAYERS.NOTE });
    sheet.text([x0 + w1 + h * 0.5, y + rh * 0.32], v, h * 0.9, { anchor: 'start', layer: LAYERS.NOTE });
  });
}
