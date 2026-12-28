/**
 * Flat parts for the two original shapes, whose developments carry more than a
 * flat part needs. New shapes return flat parts from develop() directly.
 *
 * @module parts/flats
 */

import { makeFlat } from '../core/flat.js';
import { pieceInteriorLines } from '../core/develop.js';
import { collarFlats } from '../core/collars.js';
import { ringNodes } from '../core/tables.js';

const metal = ({ params: p }) => ({ thickness: Number(p.thickness) || 0, density: Number(p.density) || 0 });
const letter = (i) => String.fromCharCode(65 + i);

export function transitionFlats(model, dev) {
  const names = { base: ringNodes(model, 'base'), top: ringNodes(model, 'top') };
  const { collar1, collar2 } = model.params;
  const body = dev.pieces.map((piece, i) => {
    const common = { piece: i, tag: letter(i), name: piece.name, ...metal(model), face: 'inside' };
    if (!piece.ok) return makeFlat({ ...common, outline: [], problem: 'The pattern could not be developed' });
    const at = (ids) => ids.map((id) => piece.dev[id]);
    const base = at(piece.baseIdx), top = at(piece.topIdx);
    const lines = pieceInteriorLines(piece);

    const points = [];
    const number = (side, ids, weld, off) => {
      const { nodes, indexOf } = names[side];
      const run = [];
      ids.forEach((id, s) => {
        if (s && id === ids[s - 1]) return;
        run.push({ label: nodes[indexOf.get(off + weld[piece.ringAt[s]])].label, p: piece.dev[id] });
      });
      // A full wrap meets itself at the seam: one station, two places on the sheet.
      if (run.length > 1 && run.at(-1).label === run[0].label) run.at(-1).label += ' end';
      points.push(...run);
    };
    number('base', piece.baseIdx, model.weldBase, 0);
    number('top', piece.topIdx, model.weldTop, model.M);

    return makeFlat({
      ...common, bent: piece.bends > 0,
      runs: [
        { id: collar1 > 0 ? 'joint1' : 'end1', name: collar1 > 0 ? 'Joint to the bottom collar' : 'Bottom opening', pts: base },
        { id: 'seam2', name: 'Seam, side 2', pts: [base.at(-1), top.at(-1)] },
        { id: collar2 > 0 ? 'joint1' : 'end2', name: collar2 > 0 ? 'Joint to the top collar' : 'Top opening', pts: [...top].reverse() },
        { id: 'seam1', name: 'Seam, side 1', pts: [top[0], base[0]] },
      ],
      folds: lines.filter((l) => !l.flat).map((l) => ({ a: l.p, b: l.q, angle: l.angle, dir: l.reverse ? 'down' : 'up' })),
      marks: lines.filter((l) => l.flat).map((l) => ({ a: l.p, b: l.q, label: '', kind: 'layout' })),
      points,
    });
  });
  return dev.pieces.length ? [...body, ...collarFlats(model, metal(model), dev.pieces.length)] : body;
}

export function miterFlats(model, dev) {
  const { halfU } = model.sec;
  const near = (a, b) => Math.abs(a - b) < 1e-6;
  const where = (m) => {
    if (near(m.u, halfU) && near(m.v, 0)) return 'HEEL';
    if (near(m.u, -halfU) && near(m.v, 0)) return 'THROAT';
    return near(m.u, 0) ? 'SIDE' : '';
  };
  // The two end pieces have the same net shape, but the joints on them may
  // differ, so they start as two parts and are merged again if they match.
  const ends = dev.pieces.filter((p) => p.type === 'end');
  const middles = dev.pieces.filter((p) => p.type === 'middle');
  const flat = (piece, mates, row, /** @type {Record<string, any>} */ { name, group, qty, lower: lo, upper: hi }) => {
    const { lower, upper, bounds: b } = piece;
    const inner = piece.marks.filter((m) => m.x > b.minx + 1e-6 && m.x < b.maxx - 1e-6);
    const line = (m) => ({ a: [m.x, m.lo], b: [m.x, m.hi] });
    const reach = b.w * 0.07;
    // Loose panels are welded to each other along the corners of the duct.
    const side = (n) => (piece.panel ? { id: 'corner', name: 'Corner' } : { id: `seam${n}`, name: `Seam, side ${n}` });
    const panel = piece.panel ? `, ${piece.panel}` : '';
    return makeFlat({
      tag: `${letter(row)}${mates.length > 1 ? mates.indexOf(piece) + 1 : ''}`,
      name: name + panel, group: group && group + panel, piece: dev.pieces.indexOf(piece),
      qty, hand: piece.panel === 'cheek' ? 'pair' : 'any',
      ...metal(model), face: 'outside', row,
      // A wrap-around template is drawn on the outside; the plate is weighed at mid-thickness.
      bent: !!model.sec.bend && model.m.surface !== 'outside',
      template: model.m.surface === 'outside', weightFactor: model.metrics.meanGirth / model.metrics.girth,
      runs: [
        { ...lo, pts: lower },
        { ...side(2), pts: [lower.at(-1), upper.at(-1)] },
        { ...hi, pts: [...upper].reverse() },
        { ...side(1), pts: [upper[0], lower[0]] },
      ],
      // Seen from outside, a corner folds away from you.
      folds: inner.filter((m) => m.fold).map((m) => ({ ...line(m), angle: 90, dir: 'down' })),
      marks: [
        ...inner.filter((m) => !m.fold).map((m) => ({ ...line(m), label: String(m.n), kind: 'ordinate' })),
        ...(piece.type === 'middle' && !piece.panel
          ? [{ a: [b.minx - reach, 0], b: [b.maxx + reach, 0], label: 'TL', kind: 'tangent' }] : []),
      ],
      points: piece.marks.flatMap((m, i) => {
        const far = i > 0 && m.n === piece.marks[0].n ? ' end' : '';
        return [{ label: `${m.n}${far}`, p: [m.x, m.lo] }, { label: `${m.n}'${far}`, p: [m.x, m.hi] }];
      }),
      notes: piece.marks.filter(where).map((m) => ({ text: where(m), p: [m.x, m.hi] })),
    });
  };
  const joint1 = { id: 'joint1', name: 'Mitre joint, inlet side' };
  const joint2 = { id: 'joint2', name: 'Mitre joint, outlet side' };
  const end = (row, word, square, cut) => ends.map((p) => flat(p, ends, row, {
    name: `End piece, ${word}`, group: 'End piece', qty: p.qty / 2, lower: { id: square, name: `Open end, ${word}` }, upper: cut,
  }));
  return [
    ...end(0, 'inlet', 'end1', joint2),
    ...middles.map((p) => flat(p, middles, 1, { name: 'Middle piece', qty: p.qty, lower: joint1, upper: joint2 })),
    ...end(2, 'outlet', 'end2', joint1),
  ];
}
