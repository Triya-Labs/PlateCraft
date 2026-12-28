/**
 * Part definition: a rectangular duct offset, with flat walls or an S-curve.
 * @module parts/offset
 */

import { buildOffset, OFFSET } from '../core/shapes/cheeks.js';
import { size, choice, heading, SIZE_REF } from './fields.js';
import { measureBox, flatPart, metalTab, joints, card, degrees, SHEET } from './shared.js';

export const offset = {
  ...flatPart,
  id: 'offset',
  title: 'Duct offset',
  family: 'duct',
  keywords: ['ogee', 's-bend', 'swan neck', 'rectangular', 'hvac', 'chute', 'jog', 'two-plane'],
  defaults: OFFSET,
  measure: ({ data: d, params }) => measureBox(params, [[d.w, d.h], [d.w, d.h]], (d.radius ? 2 * d.radius * d.turn : d.sloping) + Number(params.offset.end1) + Number(params.offset.end2)),
  choices: { sizeRef: ['id', 'mean', 'od'], style: ['angled', 'curve'], joint: ['mitred', 'straight'] },
  required: ['w', 'h', 'dx', 'dy', 'run', 'end1', 'end2'],
  presets: [
    { id: 'offset-angled', title: 'Duct offset, angled', own: { w: 600, h: 400, dx: 300, run: 600 } },
    { id: 'offset-curve', title: 'Duct offset, S-curve', own: { style: 'curve', w: 500, h: 300, dx: 300, run: 900, end1: 50, end2: 50 } },
    { id: 'offset-two-plane', title: 'Duct offset, two directions', own: { w: 500, h: 400, dx: 250, dy: 200, run: 700 } },
  ],
  tabs: [['size', 'Sizes'], ['place', 'Offset'], ['metal', 'Metal']],
  camera: { az: -58, el: 24 },
  side: 'Mark on the inside face',
  name: ({ offset: o }) => (o.style === 'curve' ? 'S-curve duct offset' : `Duct offset${o.dx && o.dy ? ', two directions' : ''}`),

  fields(p, tab) {
    const o = p.offset;
    if (tab === 'size') {
      return [
        heading('Style'),
        choice('offset.style', [['angled', 'Flat walls'], ['curve', 'S-curve']]),
        ...(o.style === 'angled' ? [heading('Joints'), choice('offset.joint', [['mitred', 'Mitred, full size'], ['straight', 'Square, simpler']])] : []),
        heading('Opening'), size('offset.w', 'Width'), size('offset.h', 'Depth'),
        heading('These sizes are'), choice('offset.sizeRef', SIZE_REF),
      ];
    }
    if (tab === 'place') {
      return [
        heading('Offset'), size('offset.dx', 'Across the width', { min: -1e5 }),
        ...(o.style === 'angled' ? [size('offset.dy', 'Across the depth', { min: -1e5 })] : []),
        heading('Lengths'), size('offset.run', 'Sloping part'),
        size('offset.end1', 'Inlet straight', { min: 0 }), size('offset.end2', 'Outlet straight', { min: 0 }),
      ];
    }
    return metalTab(p, SHEET, o.style === 'angled');
  },

  dims({ params: { offset: o } }) {
    // The S-curve is modelled lying down, with the flow along y.
    const flat = o.style === 'curve';
    const at = (x, y, z) => (flat ? [x, z, -y] : [x, y, z]);
    const X = o.w / 2, Y = o.h / 2, g = Math.max(X, Y) * 0.25, z1 = o.end1, z2 = o.end1 + o.run, side = -X - g + Math.min(0, o.dx);
    return [
      { key: 'offset.w', a: at(-X, -Y - g, 0), b: at(X, -Y - g, 0) },
      { key: 'offset.h', a: at(X + g, -Y, 0), b: at(X + g, Y, 0) },
      { key: 'offset.run', a: at(side, -Y, z1), b: at(side, -Y, z2) },
      { key: 'offset.dx', a: at(0, -Y, z2 + o.end2 + g), b: at(o.dx, -Y, z2 + o.end2 + g) },
    ];
  },
  build: buildOffset,
  stiffen: (p) => p.offset.style === 'angled',
  cornerSeams: () => true,
  edges: () => joints({ end1: 'Inlet end', end2: 'Outlet end', seam: 'Corner seams' }),

  reportData({ data: d }) {
    return {
      cards: [
        degrees('Offset angle', d.turn, { accent: true }), card('Overall length', d.height),
        ...(d.radius ? [card('Centre-line radius', d.radius, 'length', { accent: true })] : [
          card('Length on the slope', d.sloping),
          card('Clear width on the slope', d.across[0]), card('Clear depth on the slope', d.across[1]),
        ]),
      ],
      sections: [],
    };
  },
};
