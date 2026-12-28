/**
 * Part definition: a transition between any two openings.
 * @module parts/transition
 */

import { buildModel } from '../core/model.js';
import { developModel } from '../core/develop.js';
import { normalizeShape, offsetShape, profilePerimeter, describeShape } from '../core/profiles.js';
import { toCSV, fullReport } from '../core/tables.js';
import { planTriangulated } from '../core/marking.js';
import { buildPatternSheet } from '../draw/pattern.js';
import { buildViews } from '../draw/views.js';
import { transitionNotes, transitionReport } from './reports.js';
import { transitionFlats } from './flats.js';
import { collarWarnings, shownModel } from '../core/collars.js';
import { taperOf } from '../core/limits.js';
import {
  size, angle, choice, list, heading, actions, metalFields, SIZE_REF,
} from './fields.js';

const KINDS = [['rect', 'Rect'], ['circle', 'Round'], ['obround', 'Oval'], ['ellipse', 'Ellipse']];
const CORNERS = ['Back right', 'Back left', 'Front left', 'Front right'];
const EMPTY = { pieces: [], seam: { cuts: [], stationName: '-' }, ok: false };

const extent = (s) => { const n = normalizeShape(s); return [n.x, n.y]; };
const uniform = (r) => r.every((v) => v === r[0]);

/** Keep the opening's overall size when its shape changes. */
function changeKind(p, end, kind) {
  const [x, was] = extent(p[end]);
  if (kind === 'circle') p[end] = { kind, d: Math.min(x, was) };
  else {
    const y = kind !== 'rect' && x === was ? Math.round(x / 2) : was;
    if (kind === 'rect') p[end] = { kind, x, y, radius: [0, 0, 0, 0] };
    else if (kind === 'obround') p[end] = { kind, x, y };
    else p[end] = { kind, dx: x, dy: y };
  }
}

function openingFields(p, end, title, perCorner) {
  const s = p[end];
  const where = title.split(' ')[0].toLowerCase();
  const f = (k, label, o = {}) => size(`${end}.${k}`, label, { where, ...o });
  /** @type {Record<string, any>[]} */
  const out = [heading(title), choice(`${end}.kind`, KINDS, { apply: (q, v) => changeKind(q, end, v) })];
  if (s.kind === 'circle') return [...out, f('d', 'Diameter')];
  if (s.kind === 'ellipse') return [...out, f('dx', 'Width'), f('dy', 'Depth')];
  out.push(f('x', 'Width'), f('y', 'Depth'));
  if (s.kind !== 'rect') return out;
  if (perCorner[end] || !uniform(s.radius)) {
    return [...out, ...CORNERS.map((c, i) => f(`radius.${i}`, `${c} radius`, { min: 0 })),
      actions([['Same radius on every corner', (q, ui) => { ui.perCorner[end] = false; q[end].radius = q[end].radius.map((_, i, r) => r[0]); }]])];
  }
  return [...out,
    f('radius.0', 'Corner radius', { min: 0, set: (q, v) => { q[end].radius = [v, v, v, v]; } }),
    actions([['Different radius on each corner', (q, ui) => { ui.perCorner[end] = true; }]])];
}

function alignTo(p, axis) {
  const i = axis === 'offsetX' ? 0 : 1;
  p[axis] = -(extent(p.base)[i] - extent(p.top)[i]) / 2;
}

/** Name of the shape as it is now, not as it was when picked. */
function name(p) {
  const word = (s) => {
    if (s.kind !== 'rect') return { circle: 'Round', obround: 'Flat oval', ellipse: 'Ellipse' }[s.kind];
    if (s.radius.some((r) => r > 0)) return 'Rounded rect';
    return s.x === s.y ? 'Square' : 'Rect';
  };
  const a = word(p.base), b = word(p.top);
  const tail = [
    p.tiltAngle ? 'sloping top' : '',
    p.offsetX || p.offsetY ? 'offset' : '',
    p.topRotation && p.top.kind !== 'circle' ? 'turned' : '',
  ].filter(Boolean).slice(0, 1).map((t) => `, ${t}`).join('');
  if (a === 'Round' && b === 'Round') return p.base.d === p.top.d ? `Round tube${tail}` : `Cone reducer${tail}`;
  return `${a} to ${b.toLowerCase()}${tail}`;
}

export const transition = {
  id: 'transition',
  title: 'Transition',
  tabs: [['size', 'Sizes'], ['place', 'Position'], ['seam', 'Seam'], ['metal', 'Metal']],
  camera: { az: -58, el: 24 },

  name,

  fields(p, tab, ui) {
    if (tab === 'size') {
      return [
        ...openingFields(p, 'base', 'Bottom opening', ui.perCorner),
        ...openingFields(p, 'top', 'Top opening', ui.perCorner),
        heading('Between them'),
        size('height', 'Height'),
        heading('Straight collars'),
        size('collar1', 'Bottom collar', { min: 0 }),
        size('collar2', 'Top collar', { min: 0 }),
        heading('These sizes are'),
        choice('sizeRef', SIZE_REF),
      ];
    }
    if (tab === 'place') {
      return [
        heading('Line up'),
        actions([
          ['Centre', (q) => { q.offsetX = 0; q.offsetY = 0; }],
          ['Flat bottom', (q) => alignTo(q, 'offsetY')],
          ['Flat side', (q) => alignTo(q, 'offsetX')],
        ]),
        size('offsetX', 'Shift sideways', { min: -1e5 }),
        size('offsetY', 'Shift front to back', { min: -1e5 }),
        heading('Top opening'),
        angle('tiltAngle', 'Slope', { min: -80, max: 80 }),
        ...(p.tiltAngle ? [angle('tiltAzimuth', 'Leans toward')] : []),
        ...(p.top.kind === 'circle' ? [] : [angle('topRotation', 'Turn')]),
      ];
    }
    if (tab === 'seam') {
      return [
        heading('Make it in'),
        choice('pieces', [[1, '1 piece'], [2, '2 pieces'], [4, '4 pieces']]),
        heading('First seam at'),
        choice('seamStation', ['Right', 'Back right', 'Back', 'Back left', 'Left', 'Front left', 'Front', 'Front right'].map((n, i) => [i, n]), { columns: 4 }),
        heading('Lines round a full circle'),
        choice('divisions', [8, 12, 16, 20, 24].map((n) => [n, String(n)])),
        heading('Round ends are'),
        choice('roundEnds', [['arc', 'Rolled'], ['chord', 'Straight facets']]),
        list('diagonal', 'Lines across flat faces', [['auto', 'Shortest way'], ['forward', 'Bottom to next top'], ['backward', 'Next bottom to top']]),
      ];
    }
    return metalFields(p, [0.6, 0.8, 1, 1.2, 1.6]);
  },

  /** Dimension lines in model space; the key is the field each one edits. */
  dims(m) {
    const p = m.params;
    const F = m.frame;
    const [X, Y] = extent(p.base), [x, y] = extent(p.top);
    const gap = Math.max(X, Y) * 0.13;
    const onTop = (u, v) => F.origin.map((o, i) => o + F.ex[i] * u + F.ey[i] * v);
    const keys = (end) => ({ circle: ['d'], ellipse: ['dx', 'dy'] }[p[end].kind] || ['x', 'y']).map((k) => `${end}.${k}`);
    const [bx, by] = keys('base'), [tx, ty] = keys('top');
    /** @type {Record<string, any>[]} */
    const out = [{ key: bx, a: [-X / 2, -Y / 2 - gap, 0], b: [X / 2, -Y / 2 - gap, 0], sign: by ? '' : 'Ø ' }];
    if (by) out.push({ key: by, a: [X / 2 + gap, -Y / 2, 0], b: [X / 2 + gap, Y / 2, 0] });
    if (!ty) out.push({ key: tx, a: onTop(-x / 2, 0), b: onTop(x / 2, 0), sign: 'Ø ' });
    else {
      out.push({ key: tx, a: onTop(-x / 2, y / 2 + gap / 2), b: onTop(x / 2, y / 2 + gap / 2) });
      out.push({ key: ty, a: onTop(-x / 2 - gap / 2, -y / 2), b: onTop(-x / 2 - gap / 2, y / 2) });
    }
    const corner = [-X / 2 - gap, -Y / 2 - gap];
    out.push({ key: 'height', a: [...corner, 0], b: [...corner, p.height], sign: 'H ' });
    return out;
  },

  build(p) {
    const m = buildModel(p);
    if (!m.warnings.some((w) => w.level === 'error')) m.warnings.push(...collarWarnings(m));
    return { ...m, shown: shownModel(m) };
  },
  // Even seam positions are the middles of the sides.
  stiffen: (p) => (p.seamStation % 2 ? true : 'halved'),
  limits: (model) => ({ taper: taperOf(model) }),
  develop: (m) => (m.warnings.some((w) => w.level === 'error') ? EMPTY : developModel(m)),
  flats: transitionFlats,
  notes: transitionNotes,
  reportData: transitionReport,
  cornerSeams: (p) => [p.base, p.top].some((s) => s.kind === 'rect' && [s.radius || 0].flat().some((r) => !(r > 0))),
  edges: (p) => [
    { id: 'end1', name: 'Bottom opening' }, { id: 'end2', name: 'Top opening' }, { id: 'seam', name: 'Seam' },
    ...(p?.collar1 > 0 || p?.collar2 > 0 ? [{ id: 'joint', name: 'Collar to body' }] : []),
  ],
  /** Piece counts worth offering when the blank is too big for the sheet. */
  splits: (p) => [2, 4].filter((n) => n > p.pieces),
  facts: () => [],
  pieceName: (piece, i) => `Piece ${i + 1}`,
  /** For billing: outside perimeters, and the straight line between the centres of the openings. */
  measure(m) {
    const t = Math.max(0, Number(m.params.thickness) || 0);
    const [a, b] = [m.baseShape, m.topShape].map((s) => offsetShape(s, t));
    return {
      ends: [profilePerimeter(a), profilePerimeter(b)], length: Math.hypot(...m.frame.origin),
      size: (len) => `${describeShape(a, '', len)} to ${describeShape(b, '', len)}`,
    };
  },
  side: 'Mark on the inside face',
  plan: planTriangulated,
  sheet: buildPatternSheet,
  views: (m) => buildViews(m, { plan: true, elevation: true, side: true }),
  viewsName: 'Plan',
  csv: toCSV,
  report: fullReport,
};
