/**
 * Part definition: a straight rectangular duct.
 * @module parts/duct
 */

import { buildDuct, DUCT } from '../core/shapes/tubes.js';
import { TUBE_SPLITS } from '../core/flat/panels.js';
import { size, choice, heading, SIZE_REF } from './fields.js';
import { measureBox, flatPart, metalTab, joints, card, SHEET } from './shared.js';

export const duct = {
  ...flatPart,
  id: 'duct',
  title: 'Straight duct',
  family: 'duct',
  keywords: ['rectangular', 'square', 'hvac', 'casing', 'chute', 'box section', 'trunking'],
  defaults: DUCT,
  measure: ({ data: d, params }) => measureBox(params, [[d.w, d.h], [d.w, d.h]], d.length),
  choices: { sizeRef: ['id', 'mean', 'od'], split: ['one', 'halves', 'cover', 'panels'] },
  required: ['w', 'h', 'length'],
  presets: [
    { id: 'duct-halves', title: 'Straight duct, two halves', own: { w: 600, h: 400, length: 1200 } },
    { id: 'duct-one', title: 'Straight duct, one piece', own: { w: 300, h: 200, length: 1200, split: 'one' } },
    { id: 'duct-panels', title: 'Straight duct, four panels', own: { w: 1200, h: 800, length: 1200, split: 'panels' } },
  ],
  tabs: [['size', 'Sizes'], ['seam', 'Pieces'], ['metal', 'Metal']],
  camera: { az: -58, el: 24 },
  side: 'Mark on the inside face',
  name: ({ duct: d }) => (d.w === d.h ? 'Square duct' : 'Rectangular duct'),

  fields(p, tab) {
    if (tab === 'size') {
      return [heading('Opening'), size('duct.w', 'Width'), size('duct.h', 'Depth'), heading('These sizes are'), choice('duct.sizeRef', SIZE_REF),
        heading('Length'), size('duct.length', 'Length')];
    }
    if (tab === 'seam') return [heading('Make it in'), choice('duct.split', TUBE_SPLITS, { columns: 2 })];
    return metalTab(p, SHEET, p.duct.split !== 'panels');
  },

  dims({ params: { duct: d } }) {
    const g = Math.max(d.w, d.h) * 0.13, x = d.w / 2, y = d.h / 2;
    return [
      { key: 'duct.w', a: [-x, -y - g, 0], b: [x, -y - g, 0] },
      { key: 'duct.h', a: [x + g, -y, 0], b: [x + g, y, 0] },
      { key: 'duct.length', a: [-x - g, -y - g, 0], b: [-x - g, -y - g, d.length], sign: 'L ' },
    ];
  },
  build: buildDuct,
  stiffen: () => true,
  cornerSeams: () => true,
  edges: () => joints({ end1: 'Bottom end', end2: 'Top end', seam: 'Corner seams' }),

  reportData({ data: d }, { pieces }) {
    const folds = pieces.flatMap((f) => f.folds);
    return {
      cards: [
        card('Inside width', d.w), card('Inside depth', d.h), card('Length', d.length),
        card('Inside perimeter', 2 * (d.w + d.h)),
        ...(folds.length ? [card('Metal used by each bend', folds[0].allowance, 'length', { dp: 2, accent: true, hint: 'Bend allowance' })] : []),
      ],
      sections: [],
    };
  },
};
