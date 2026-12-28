/**
 * Part definition: a tray, open box or lid folded from one sheet.
 * @module parts/tray
 */

import { buildTray, TRAY } from '../core/shapes/folded.js';
import { size, choice, heading, SIZE_REF } from './fields.js';
import { flatPart, metalTab, joints, card, table } from './shared.js';

export const tray = {
  ...flatPart,
  id: 'tray',
  title: 'Tray, box or lid',
  family: 'folded',
  keywords: ['pan', 'enclosure', 'drip', 'cover', 'cabinet', 'folded', 'press brake', 'lid', 'electrical'],
  defaults: TRAY,
  choices: { use: ['tray', 'lid'], sizeRef: ['id', 'mean', 'od'], lipSide: ['in', 'out'], relief: ['round', 'square', 'none'] },
  required: ['w', 'l', 'h'],
  presets: [
    { id: 'tray-plain', title: 'Tray', own: { w: 400, l: 600, h: 80 }, thickness: 1.5 },
    { id: 'tray-lip', title: 'Box with lips', own: { w: 400, l: 500, h: 200, lip: 20 }, thickness: 1.5 },
    { id: 'tray-tabs', title: 'Box with corner tabs', own: { w: 300, l: 400, h: 120, tab: 18, relief: 'square' }, thickness: 1.2 },
    { id: 'tray-lid', title: 'Lid over a box', own: { use: 'lid', w: 400, l: 600, h: 30 }, thickness: 1.5 },
  ],
  tabs: [['size', 'Sizes'], ['corner', 'Corners'], ['metal', 'Metal']],
  camera: { az: -58, el: 34 },
  name: ({ tray: v }) => (v.use === 'lid' ? 'Box lid' : v.lip > 0 ? 'Box with lips' : 'Tray'),

  fields(p, tab) {
    const v = p.tray, lid = v.use === 'lid';
    if (tab === 'size') {
      return [
        heading('This is'), choice('tray.use', [['tray', 'Tray or box'], ['lid', 'Lid over a box']]),
        heading(lid ? 'Outside of the box it covers' : 'Sizes'),
        size('tray.w', 'Width'), size('tray.l', 'Length'), size('tray.h', lid ? 'Depth inside the lid' : 'Depth'),
        ...(lid ? [size('tray.clearance', 'Clearance each side', { min: 0, max: 100 })] : [heading('These sizes are'), choice('tray.sizeRef', SIZE_REF)]),
        heading('Lip round the top. 0 for none'), size('tray.lip', 'Lip width, outside', { min: 0 }),
        ...(v.lip > 0 ? [choice('tray.lipSide', [['in', 'Turned in'], ['out', 'Turned out']])] : []),
      ];
    }
    if (tab === 'corner') {
      return [
        heading('Corner relief'), choice('tray.relief', [['round', 'Round'], ['square', 'Square'], ['none', 'None']]),
        heading('Tabs behind the corners. 0 for none'), size('tray.tab', 'Tab width, outside', { min: 0 }),
      ];
    }
    return metalTab(p, [0.8, 1, 1.5, 2, 3], true);
  },

  dims({ params: { tray: v }, data: d }) {
    if (!d.half) return [];
    const [x, y] = d.half, [z0, z1] = d.mesh, g = Math.max(x, y) * 0.2;
    return [
      { key: 'tray.w', a: [-x, -y - g, z0], b: [x, -y - g, z0] },
      { key: 'tray.l', a: [x + g, -y, z0], b: [x + g, y, z0] },
      { key: 'tray.h', a: [-x, -y, z0], b: [-x, -y, z1], sign: v.use === 'lid' ? '' : 'H ' },
    ];
  },
  build: buildTray,
  cornerSeams: () => true,
  edges: (p) => (p.tray.tab > 0 ? [] : joints({ seam: 'Corners' })),

  reportData({ data: d }) {
    const line = (name, [a, b]) => [name, a, b];
    return {
      cards: [
        card('Blank width', d.blank[0], 'length', { dp: 2, accent: true }), card('Blank length', d.blank[1], 'length', { dp: 2, accent: true }),
        card('Inside width', d.inside[0]), card('Inside length', d.inside[1]), card('Inside depth', d.inside[2]),
        card('Outside width', d.outside[0]), card('Outside length', d.outside[1]), card('Outside depth', d.outside[2]),
        card('Metal used by each bend', d.bend.BA, 'length', { dp: 2 }),
      ],
      sections: [
        table('Distance between bend lines', [['Bends', 'text'], ['Across the width', 'length', 2], ['Along the length', 'length', 2]],
          [line('Base to walls', d.lines.base), ...(d.lines.lip ? [line('Walls to lips', d.lines.lip)] : [])]),
      ],
    };
  },
};
