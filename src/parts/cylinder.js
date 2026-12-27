/**
 * Part definition: a rolled cylinder shell, square or cut at an angle.
 * @module parts/cylinder
 */

import { buildCylinder, CYLINDER } from '../core/shapes/cylinder.js';
import { size, angle, choice, heading, SIZE_REF } from './fields.js';
import { measureRound, flatPart, metalTab, joints, divisionsField, card, ordinateSection, PLATE } from './shared.js';

const cut = (p) => p.cylinder.cut1 || p.cylinder.cut2;

export const cylinder = {
  ...flatPart,
  id: 'cylinder',
  title: 'Cylinder shell',
  family: 'cone',
  keywords: ['pipe', 'tank', 'tube', 'chimney', 'silo', 'vessel', 'rolled', 'round duct'],
  defaults: CYLINDER,
  measure: ({ data: d, params }) => measureRound([1, 1].map(() => d.mean + (Number(params.thickness) || 0)), d.length),
  choices: { sizeRef: ['id', 'mean', 'od'], seam: ['high', 'side', 'low'], surface: ['neutral', 'outside'] },
  required: ['d', 'length', 'cut1', 'cut2', 'turn', 'plates'],
  presets: [
    { id: 'cylinder-shell', title: 'Cylinder shell', own: { d: 1000, length: 1500 }, thickness: 6 },
    { id: 'cylinder-plates', title: 'Large shell, 3 plates', own: { d: 3000, length: 1500, plates: 3 }, thickness: 8 },
    { id: 'cylinder-angled', title: 'Pipe cut at an angle', own: { d: 400, length: 800, cut2: 30 }, thickness: 5 },
  ],
  tabs: [['size', 'Sizes'], ['seam', 'Seam'], ['metal', 'Metal']],
  camera: { az: -62, el: 20 },
  side: 'Mark on the outside face',
  name: (p) => (cut(p) ? 'Cylinder, angled end' : 'Cylinder shell'),

  fields(p, tab) {
    if (tab === 'size') {
      return [
        heading('Cylinder'),
        size('cylinder.d', 'Diameter'),
        size('cylinder.length', 'Length on the centre line'),
        heading('Diameter is'),
        choice('cylinder.sizeRef', SIZE_REF),
        heading('Ends cut at an angle'),
        angle('cylinder.cut1', 'Bottom, from square', { min: -80, max: 80 }),
        angle('cylinder.cut2', 'Top, from square', { min: -80, max: 80 }),
        ...(p.cylinder.cut1 && p.cylinder.cut2 ? [angle('cylinder.turn', 'Turn from the top cut to the bottom cut, anticlockwise from above')] : []),
      ];
    }
    if (tab === 'seam') {
      return [
        heading('Plates round the girth'),
        choice('cylinder.plates', [1, 2, 3, 4, 6].map((n) => [n, String(n)])),
        ...(cut(p) ? [heading('Seam at'), choice('cylinder.seam', [['high', 'High side'], ['side', 'Side'], ['low', 'Low side']]),
          heading('Marking lines round the shell'), divisionsField('cylinder.divisions')] : []),
        heading('Pattern is for'),
        choice('cylinder.surface', [['neutral', 'Rolling from plate'], ['outside', 'Wrapping a pipe']]),
      ];
    }
    return metalTab(p, PLATE);
  },

  dims({ params: { cylinder: c } }) {
    const r = c.d / 2;
    const x = -r * 1.3;
    return [
      { key: 'cylinder.d', a: [-r, -r * 1.3, 0], b: [r, -r * 1.3, 0], sign: 'Ø ' },
      { key: 'cylinder.length', a: [x, -r, 0], b: [x, -r, c.length], sign: 'L ' },
    ];
  },
  build: buildCylinder,
  edges: () => joints({ end1: 'Bottom end', end2: 'Top end', seam: 'Long seam' }),

  reportData({ data: d }, { pieces }) {
    return {
      cards: [
        card('Flat girth', d.girth, 'length', { accent: true, hint: 'Before any joint allowance' }),
        card('Mid-thickness diameter', d.mean),
        ...(d.square ? [card('Length', d.length)] : [card('Longest side', d.longest), card('Shortest side', d.shortest)]),
        card('Plates', d.plates, 'count'),
      ],
      sections: ordinateSection(pieces),
    };
  },
};
