/**
 * Part definition: a round Y-piece with two to four legs.
 * @module parts/ypiece
 */

import { buildYPiece, YPIECE } from '../core/shapes/ypiece.js';
import { size, choice, heading, SIZE_REF } from './fields.js';
import { flatPart, metalTab, joints, card, degrees, SHEET } from './shared.js';

export const ypiece = {
  ...flatPart,
  id: 'ypiece',
  title: 'Y-piece',
  family: 'junction',
  keywords: ['breeches', 'pants', 'trousers', 'wye', 'bifurcation', 'splitter', 'manifold', 'chute', 'round'],
  defaults: YPIECE,
  choices: { sizeRef: ['id', 'mean', 'od'], legs: [2, 3, 4] },
  required: ['d1', 'd2', 'legs', 'spread', 'height'],
  presets: [
    { id: 'ypiece-2', title: 'Y-piece, 2 legs', own: { d1: 600, d2: 400, spread: 600, height: 700 }, thickness: 1.2 },
    { id: 'ypiece-3', title: 'Splitter, 3 legs', own: { d1: 600, d2: 300, legs: 3, spread: 650, height: 650 }, thickness: 1.2 },
    { id: 'ypiece-4', title: 'Splitter, 4 legs', own: { d1: 800, d2: 300, legs: 4, spread: 900, height: 900 }, thickness: 2 },
  ],
  tabs: [['size', 'Sizes'], ['metal', 'Metal']],
  camera: { az: -62, el: 20 },
  side: 'Mark on the outside face',
  name: ({ ypiece: y }) => `Y-piece, ${y.legs} legs`,

  fields(p, tab) {
    if (tab !== 'size') return metalTab(p, SHEET);
    return [
      heading('Number of legs'), choice('ypiece.legs', [2, 3, 4].map((n) => [n, String(n)])),
      heading('Diameters'), size('ypiece.d1', 'Inlet diameter'), size('ypiece.d2', 'Outlet diameter'),
      heading('Diameters are'), choice('ypiece.sizeRef', SIZE_REF),
      heading('Position'),
      size('ypiece.spread', p.ypiece.legs === 2 ? 'Between the outlet centres' : 'Circle through the outlet centres'),
      size('ypiece.height', 'Height'),
    ];
  },

  dims({ params: { ypiece: y } }) {
    const R = y.d1 / 2, r = y.d2 / 2, x = y.spread / 2, g = -Math.max(R, r) * 1.25;
    return [
      { key: 'ypiece.d1', a: [-R, g, 0], b: [R, g, 0], sign: 'Ø ' },
      { key: 'ypiece.d2', a: [x - r, 0, y.height], b: [x + r, 0, y.height], sign: 'Ø ' },
      ...(y.legs === 2 ? [{ key: 'ypiece.spread', a: [-x, g, y.height], b: [x, g, y.height] }] : []),
      { key: 'ypiece.height', a: [-x - r * 1.3, g, 0], b: [-x - r * 1.3, g, y.height], sign: 'H ' },
    ];
  },
  build: buildYPiece,
  edges: () => joints({ end1: 'Inlet', end2: 'Outlets', seam: 'Long seams' }),
  notes: ({ params: { ypiece: y }, data: d }, dev, { len }) => [
    `${y.legs} LEGS THE SAME   INLET DIA ${len(y.d1)}   OUTLET DIA ${len(y.d2)}   ${y.legs === 2 ? 'BETWEEN CENTRES' : 'CENTRES ON DIA'} ${len(y.spread)}   HEIGHT ${len(y.height)}`,
    'LEGS MEET ON FLAT PLANES THROUGH THE INLET CENTRE LINE. SEAM IS AT THE CROTCH',
    ...(d.past > 1 ? [`BEVEL THE JOINT BETWEEN THE LEGS: PLATES CUT SQUARE OVERLAP BY UP TO ${len(d.past)} ON ONE FACE`] : []),
  ],

  reportData({ data: d }) {
    return {
      cards: [
        degrees('Lean of each leg', d.lean), card('Crotch height above the inlet', d.crotch, 'length', { accent: true }),
        card('Weld length between the legs', d.joint), card('Overlap where legs meet, cut square', d.past, 'length', { dp: 2, hint: 'On one face, at the worst place' }), card('Longest side of a leg', d.longest),
        card('Outlet area for each inlet area', (d.legs * d.r ** 2) / d.R ** 2, 'number', { dp: 2 }),
      ],
      sections: [],
    };
  },
};
