/**
 * Part definition: cones and cylinders stacked by level, with rolled knuckles.
 * @module parts/stack
 */

import { buildStack, STACK, MAX_SECTIONS } from '../core/shapes/stack.js';
import { size, choice, heading, actions, SIZE_REF } from './fields.js';
import { flatPart, metalTab, joints, card, table, PLATE } from './shared.js';

export const stack = {
  ...flatPart,
  id: 'stack',
  title: 'Stacked cones',
  family: 'cone',
  keywords: ['silo', 'cyclone', 'vessel', 'tank', 'knuckle', 'multi level', 'chimney', 'funnel', 'shell'],
  defaults: STACK,
  choices: { sizeRef: ['id', 'mean', 'od'] },
  required: ['d', 'plates', 'sections'],
  presets: [
    { id: 'stack-silo', title: 'Silo with cone bottom', own: { d: 300, sections: [{ h: 1100, d: 1500, knuckle: 0 }, { h: 1800, d: 1500, knuckle: 0 }], plates: 2 }, thickness: 4 },
    { id: 'stack-cyclone', title: 'Cyclone body', own: { d: 200, sections: [{ h: 900, d: 600, knuckle: 0 }, { h: 600, d: 600, knuckle: 0 }] }, thickness: 3 },
    { id: 'stack-knuckle', title: 'Cone with a knuckle', own: { d: 1200, sections: [{ h: 300, d: 1200, knuckle: 0 }, { h: 500, d: 600, knuckle: 80 }] }, thickness: 6 },
  ],
  tabs: [['size', 'Sizes'], ['seam', 'Pieces'], ['metal', 'Metal']],
  camera: { az: -62, el: 16 },
  side: 'Mark on the outside face',
  name: ({ stack: s }) => (s.sections.some((x, i) => i && x.knuckle > 0) ? 'Cone with a knuckle' : 'Stacked cones'),

  fields(p, tab) {
    const list = p.stack.sections;
    if (tab === 'size') {
      return [
        heading('Bottom'), size('stack.d', 'Bottom diameter'),
        ...list.flatMap((_, i) => [
          heading(`Section ${i + 1}, going up`),
          size(`stack.sections.${i}.h`, 'Height'), size(`stack.sections.${i}.d`, 'Diameter at its top'),
          ...(i ? [size(`stack.sections.${i}.knuckle`, 'Knuckle radius at its bottom, inside the bend (0 = none)', { min: 0 })] : []),
        ]),
        actions([
          ...(list.length < MAX_SECTIONS ? [['Add a section', (q) => { const s = q.stack.sections; s.push({ h: s.at(-1).h, d: s.at(-1).d, knuckle: 0 }); }]] : []),
          ...(list.length > 1 ? [['Remove the top one', (q) => { q.stack.sections.pop(); }]] : []),
        ]),
        heading('Diameters are'), choice('stack.sizeRef', SIZE_REF),
      ];
    }
    if (tab === 'seam') return [heading('Plates round each section'), choice('stack.plates', [1, 2, 3, 4, 6].map((n) => [n, String(n)]))];
    return metalTab(p, PLATE);
  },

  dims({ params: { stack: s } }) {
    const wide = Math.max(s.d, ...s.sections.map((x) => x.d)) / 2;
    let z = 0;
    return [
      { key: 'stack.d', a: [-s.d / 2, -wide * 1.2, 0], b: [s.d / 2, -wide * 1.2, 0], sign: 'Ø ' },
      ...s.sections.flatMap((x, i) => {
        const z0 = z;
        z += x.h;
        return [
          { key: `stack.sections.${i}.h`, a: [-wide * 1.25, -wide, z0], b: [-wide * 1.25, -wide, z], sign: 'H ' },
          { key: `stack.sections.${i}.d`, a: [-x.d / 2, -wide * 1.2, z], b: [x.d / 2, -wide * 1.2, z], sign: 'Ø ' },
        ];
      }),
    ];
  },
  build: buildStack,
  edges: ({ stack: s }) => joints({ end1: 'Bottom end', end2: 'Top end', seam: 'Long seams', ...(s.sections.length > 1 ? { joint: 'Joints between sections' } : {}) }),
  notes: ({ data: d }) => [
    'PLATES CUT SQUARE. SECTIONS TOUCH ON ONE FACE AT EACH CORNER AND THE OTHER SIDE IS OPEN FOR WELD',
    ...(d.knuckles ? ['KNUCKLE BLANKS ARE APPROXIMATE. LEAVE TRIM AND PROVE ONE PIECE FIRST'] : []),
  ],

  reportData({ data: d }) {
    return {
      cards: [
        card('Overall height', d.height, 'length', { accent: true }), card('Largest diameter', d.largest), card('Volume inside', d.volume, 'volume', { hint: d.knuckles ? 'Taken with sharp corners' : 'Between the inside faces' }),
        card('Plates in all', d.report.length * d.plates, 'count'),
      ],
      sections: [
        table('Sections, from the bottom', [['Section', 'text'], ['Lower radius', 'length'], ['Upper radius', 'length'], ['Length up the slope', 'length'], ['Slope from the centre line', 'angle', 2]],
          d.report.map((r) => [r.name, r.r0, r.r1, r.L, (r.lean * 180) / Math.PI]), 'Radii are at mid-thickness, on the plate as cut.'),
        ...(d.knuckles ? [table('Knuckles', [['Ring', 'text'], ['Edge has to stretch or shrink by', 'percent', 2]], d.report.filter((r) => r.stretch !== undefined).map((r) => [r.name, r.stretch * 100]))] : []),
      ],
    };
  },
};
