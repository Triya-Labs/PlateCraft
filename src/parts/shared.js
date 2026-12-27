/**
 * Pieces the flat-part definitions have in common.
 * @module parts/shared
 */

import { developShape, deg } from '../core/shapes/common.js';
import { planFlat } from '../core/marking.js';
import { choice, metalFields } from './fields.js';

/** Metal tab, with the bend settings only when the part has folds. */
export const metalTab = (p, common, folds) => metalFields(p, common).filter((f) => folds || !('key' in f && f.key.startsWith('bend.')));

export const SHEET = [0.6, 0.8, 1, 1.2, 1.6];
export const PLATE = [3, 5, 6, 8, 10];
export const YES_NO = [['yes', 'Yes'], ['no', 'No']];

/** What every flat-part definition does the same way. */
export const flatPart = {
  develop: developShape,
  splits: () => [],
  facts: () => [],
  pieceName: (piece) => piece.name,
  plan: planFlat,
  viewsName: 'Views',
};

/** For billing: a rectangular duct, from its inside sizes at both ends and its centre-line length. */
export function measureBox({ thickness }, ends, length) {
  const out = ends.map((e) => e.map((v) => v + 2 * (Number(thickness) || 0)));
  const same = out[0].every((v, i) => Math.abs(v - out[1][i]) < 1e-6);
  return { ends: out.map(([w, h]) => 2 * (w + h)), length, size: (len) => (same ? out.slice(1) : out).map((e) => e.map((v) => len(v)).join(' × ')).join(' to ') };
}

/** For billing: a round part, from its outside diameter at both ends. */
export const measureRound = (ends, length) => ({
  ends: ends.map((d) => Math.PI * d), length, size: (len) => (Math.abs(ends[0] - ends[1]) < 1e-6 ? ends.slice(1) : ends).map((d) => `Ø${len(d)}`).join(' to '),
});

/** Joints offered on a part; the names say where they are on this shape. */
export const joints = (names) => Object.entries(names).map(([id, name]) => ({ id, name }));

export const divisionsField = (key) => choice(key, [8, 12, 16, 24, 32].map((n) => [n, String(n)]));

/* -------------------------------------------------------------- report data */

export const card = (label, value, kind = 'length', o = {}) => ({ label, value, kind, ...o });
export const degrees = (label, radians, o = {}) => card(label, deg(radians), 'angle', { dp: 2, ...o });

/** Numbered lines round a rolled part, for marking the cut by hand. */
export function ordinateSection(flats, title = 'Marking lines') {
  const rows = flats.flatMap((f) => (f.ordinates || []).map((o) => [f.name, o.n, o.x, o.lo, o.hi]));
  return rows.length ? [{
    title, hint: 'Measured on the flat pattern from its lower left corner.',
    columns: [['Piece', 'text'], ['Line', 'count'], ['From left', 'length'], ['Low mark', 'length'], ['High mark', 'length']].map(([label, kind]) => ({ label, kind })),
    rows,
  }] : [];
}

export const table = (title, columns, rows, hint) => ({
  title, ...(hint ? { hint } : {}), columns: columns.map(([label, kind, dp]) => ({ label, kind, ...(dp === undefined ? {} : { dp }) })), rows,
});
