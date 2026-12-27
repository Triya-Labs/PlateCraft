/**
 * Part definition: a segmented elbow in flat-oval duct.
 * @module parts/ovalElbow
 */

import { buildOvalElbow, OVAL_ELBOW } from '../core/shapes/ovalElbow.js';
import { size, angle, choice, heading, SIZE_REF } from './fields.js';
import { flatPart, metalTab, joints, divisionsField, card, degrees, ordinateSection, SHEET } from './shared.js';

export const ovalElbow = {
  ...flatPart,
  id: 'ovalElbow',
  title: 'Flat-oval elbow',
  family: 'oval',
  keywords: ['bend', 'segmented', 'gored', 'lobster back', 'hvac', 'spiral', 'hard way', 'easy way', 'obround'],
  defaults: OVAL_ELBOW,
  choices: { sizeRef: ['id', 'mean', 'od'], seam: ['heel', 'side', 'throat'] },
  required: ['w', 'h', 'radius', 'angle', 'pieces', 'tangent'],
  presets: [
    { id: 'oval-elbow-flat', title: 'Flat-oval elbow, easy way', own: { w: 300, h: 700, radius: 450 } },
    { id: 'oval-elbow-edge', title: 'Flat-oval elbow, hard way', own: { w: 700, h: 300, radius: 900 } },
  ],
  tabs: [['size', 'Sizes'], ['seam', 'Pieces'], ['metal', 'Metal']],
  camera: { az: -58, el: 18 },
  side: 'Mark on the outside face',
  name: ({ ovalElbow: e }) => `Flat-oval elbow ${+e.angle.toFixed(1)}°`,

  fields(p, tab) {
    if (tab === 'size') {
      return [
        heading('Opening'), size('ovalElbow.w', 'Size in the plane of the bend'), size('ovalElbow.h', 'Size across the bend'),
        heading('These sizes are'), choice('ovalElbow.sizeRef', SIZE_REF),
        heading('Bend'), angle('ovalElbow.angle', 'Turn', { min: 1, max: 180 }), size('ovalElbow.radius', 'Radius to the centre line'),
        size('ovalElbow.tangent', 'Straight at each end', { min: 0 }),
      ];
    }
    if (tab === 'seam') {
      return [
        heading('Pieces'), choice('ovalElbow.pieces', [2, 3, 4, 5, 6, 7, 8].map((n) => [n, String(n)])),
        heading('Seam at'), choice('ovalElbow.seam', [['heel', 'Outside of the bend'], ['side', 'Side'], ['throat', 'Inside of the bend']]),
        heading('Marking lines round the duct'), divisionsField('ovalElbow.divisions'),
      ];
    }
    return metalTab(p, SHEET);
  },

  dims({ base, params: { ovalElbow: e } }) {
    const x = base[0]?.[0] ?? 0, g = Math.max(e.w, e.h) * 0.15;
    return [
      { key: 'ovalElbow.w', a: [x, -e.h / 2 - g, -e.w / 2], b: [x, -e.h / 2 - g, e.w / 2] },
      { key: 'ovalElbow.h', a: [x, -e.h / 2, -e.w / 2 - g], b: [x, e.h / 2, -e.w / 2 - g] },
    ];
  },
  build: buildOvalElbow,
  edges: () => joints({ end1: 'Inlet end', end2: 'Outlet end', joint: 'Joints between pieces', seam: 'Long seams' }),
  notes: ({ params: { ovalElbow: e } }, dev, { len }) => [`FLAT-OVAL ELBOW ${len(e.w)} x ${len(e.h)}   ${e.angle} DEG   RADIUS ${len(e.radius)}   ${e.pieces} PIECES`],

  reportData({ data: d }, { pieces }) {
    return {
      cards: [
        degrees('Cut angle at each joint', d.alpha, { accent: true }), card('Flat girth', d.girth, 'length', { accent: true, hint: 'Before any joint allowance' }),
        card('Centre to face', d.face), card(d.middles ? 'Middle piece, longest' : 'End piece, longest', d.heel), card(d.middles ? 'Middle piece, shortest' : 'End piece, shortest', d.throat),
      ],
      sections: ordinateSection(pieces),
    };
  },
};
