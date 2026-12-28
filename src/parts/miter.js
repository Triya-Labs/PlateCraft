/**
 * Part definition: a segmented (lobster-back) bend in round pipe or rectangular duct.
 * @module parts/miter
 */

import {
  buildMiter, developMiter, miterCSV, miterFullReport, NPS_OD, MITER_PIECE_OPTIONS, MITER_DIVISIONS,
} from '../core/miter.js';
import { profilePerimeter, describeShape } from '../core/profiles.js';
import { planOrdinates } from '../core/marking.js';
import { buildMiterSheet, buildMiterViews } from '../draw/miter.js';
import { miterNotes, miterReport } from './reports.js';
import { miterFlats } from './flats.js';
import {
  size, angle, choice, list, heading, actions, metalFields, SIZE_REF,
} from './fields.js';

const across = (m) => (m.section === 'circle' ? m.d : m.w);

export const miter = {
  id: 'miter',
  title: 'Miter bend',
  choices: {
    section: ['circle', 'rect'], sizeRef: ['id', 'mean', 'od'], surface: ['neutral', 'outside'],
    seam: ['side', 'throat', 'heel', 'corner'], rectSplit: ['wrap', 'panels'],
  },
  tabs: [['size', 'Sizes'], ['seam', 'Seam'], ['metal', 'Metal']],
  camera: { az: -62, el: 24 },

  name: (p) => `${p.miter.section === 'circle' ? 'Round' : 'Rectangular'} bend ${+p.miter.angle.toFixed(1)}°, ${p.miter.pieces} pieces`,

  fields(p, tab) {
    const m = p.miter;
    if (tab === 'size') {
      const section = m.section === 'circle'
        ? [
          list('miter.d', 'Pipe size', [['', 'Other size'], ...NPS_OD.map(([n, od]) => [od, `NPS ${n} (${od} mm)`])], {
            apply: (q, v) => { if (v !== '') { q.miter.d = Number(v); q.miter.sizeRef = 'od'; } },
          }),
          size('miter.d', 'Diameter'),
        ]
        : [size('miter.w', 'Width, heel to throat'), size('miter.h', 'Depth'), size('miter.r', 'Corner radius', { min: 0 })];
      return [
        heading('Section'),
        choice('miter.section', [['circle', 'Round pipe'], ['rect', 'Rectangular']], {
          apply: (q, v) => { q.miter.section = v; if (v === 'circle' && q.miter.seam === 'corner') q.miter.seam = 'side'; },
        }),
        ...section,
        heading('Bend'),
        size('miter.radius', 'Bend radius'),
        angle('miter.angle', 'Bend angle', { min: 1, max: 180 }),
        actions([1, 1.5, 2, 3].map((k) => [`R ${k}D`, (q) => { q.miter.radius = Math.round(across(q.miter) * k); }])),
        heading('Number of pieces'),
        choice('miter.pieces', MITER_PIECE_OPTIONS.map((n) => [n, String(n)])),
        size('miter.tangent', 'Extra straight, each end', { min: 0 }),
        heading('These sizes are'),
        choice('miter.sizeRef', SIZE_REF),
      ];
    }
    if (tab === 'seam') {
      return [
        heading('Seam at'),
        choice('miter.seam', [['side', 'Side'], ['throat', 'Throat'], ['heel', 'Heel'], ...(m.section === 'rect' ? [['corner', 'Corner']] : [])]),
        ...(m.section === 'rect' ? [heading('Cut each piece as'), choice('miter.rectSplit', [['wrap', 'One wrap'], ['panels', 'Loose panels']])] : []),
        heading('Marking lines round the section'),
        choice('miter.divisions', MITER_DIVISIONS.map((n) => [n, String(n)])),
        heading('Pattern is for'),
        choice('miter.surface', [['neutral', 'Rolling from plate'], ['outside', 'Wrapping a pipe']]),
      ];
    }
    return metalFields(p, m.section === 'circle' ? [3, 5, 6, 8, 10] : [0.8, 1, 1.2, 1.6, 3]);
  },

  dims(model) {
    const { m, R, Lt } = model;
    const a = (m.angle * Math.PI) / 180;
    const centre = [0, 0, R];
    const half = across(m) / 2;
    const x = -Lt - half * 0.35;
    return [
      { key: 'miter.radius', a: centre, b: [0, 0, 0], sign: 'R ' },
      { key: 'miter.angle', a: centre, b: [Math.sin(a) * R, 0, R - Math.cos(a) * R], at: centre },
      { key: m.section === 'circle' ? 'miter.d' : 'miter.w', a: [x, 0, -half], b: [x, 0, half], sign: m.section === 'circle' ? 'Ø ' : '' },
    ];
  },

  build: buildMiter,
  limits: ({ metrics, params: { miter: m } }) => ({
    miterCut: metrics.alphaDeg,
    ...(m.section === 'rect' ? { rectBend: m.radius / m.w } : { roundBend: m.radius / m.d }),
  }),
  develop: developMiter,
  flats: miterFlats,
  notes: miterNotes,
  reportData: miterReport,
  cornerSeams: ({ miter: m }) => m.section === 'rect' && !(m.r > 0),
  edges: (p) => [
    { id: 'end1', name: 'Inlet end' }, { id: 'end2', name: 'Outlet end' },
    { id: 'joint', name: 'Mitre joints' },
    p.miter.section === 'rect' && p.miter.rectSplit === 'panels' && !(p.miter.r > 0)
      ? { id: 'corner', name: 'Corners' } : { id: 'seam', name: 'Seam' },
  ],
  splits: () => [],
  facts: (model) => [['Cut angle', `${+model.metrics.alphaDeg.toFixed(2)}°`]],
  pieceName: (piece) => piece.name.replace(/ [AB]\b/, ''),
  /** For billing: outside perimeter, and the centre lines of the pieces end to end. */
  measure({ m, params, metrics }) {
    const more = { od: 0, mean: 1, id: 2 }[m.sizeRef] * (Number(params.thickness) || 0);
    const round = m.section === 'circle';
    const spec = round ? { kind: 'circle', d: m.d + more } : { kind: 'rect', x: m.w + more, y: m.h + more, radius: Array(4).fill(m.r > 0 ? m.r + more / 2 : 0) };
    const around = profilePerimeter(spec);
    return {
      ends: [around, around], length: 2 * metrics.endPiece.centre + (m.pieces - 2) * (metrics.midPiece?.centre || 0),
      size: (len) => `${describeShape(spec, '', len)}, ${+m.angle.toFixed(1)}°`,
    };
  },
  side: 'Mark on the outside face',
  plan: planOrdinates,
  sheet: buildMiterSheet,
  views: (m) => buildMiterViews(m),
  viewsName: 'Section',
  csv: miterCSV,
  report: miterFullReport,
};
