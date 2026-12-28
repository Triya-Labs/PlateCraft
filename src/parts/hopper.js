/**
 * Part definition: a hopper or pyramid with flat walls.
 * @module parts/hopper
 */

import { buildHopper, HOPPER } from '../core/shapes/tubes.js';
import { TUBE_SPLITS } from '../core/flat/panels.js';
import { deg } from '../core/shapes/common.js';
import { size, angle, choice, heading, actions, SIZE_REF } from './fields.js';
import { measureBox, flatPart, metalTab, joints, card, degrees, table, PLATE } from './shared.js';

const collar = (p) => p.hopper.skirt1 > 0 || p.hopper.skirt2 > 0;
const CORNERS = ['Front left', 'Front right', 'Back right', 'Back left'];

export const hopper = {
  ...flatPart,
  id: 'hopper',
  title: 'Hopper',
  family: 'hopper',
  keywords: ['pyramid', 'chute', 'bin', 'silo outlet', 'dust collector', 'funnel', 'bulk', 'grain'],
  defaults: HOPPER,
  /** The taper, and any straight collars at their own size. */
  measure({ data: d, params }) {
    const { offX, offY, skirt1, skirt2 } = params.hopper;
    const taper = Math.hypot(Number(offX), Number(offY), d.height), c1 = Number(skirt1), c2 = Number(skirt2);
    const m = measureBox(params, [[d.w1, d.h1], [d.w2, d.h2]], taper);
    const area = ((m.ends[0] + m.ends[1]) / 2) * taper + m.ends[0] * c1 + m.ends[1] * c2;
    return { ...m, length: taper + c1 + c2, area };
  },
  choices: { sizeRef: ['id', 'mean', 'od'], by: ['height', 'wall', 'valley'], split: ['one', 'halves', 'cover', 'panels'] },
  required: ['w1', 'h1', 'w2', 'h2', 'height', 'angle', 'offX', 'offY', 'skirt1', 'skirt2'],
  presets: [
    { id: 'hopper-panels', title: 'Hopper, four panels', own: { w2: 1500, h2: 1200, w1: 300, h1: 300, height: 1100 }, thickness: 5 },
    { id: 'hopper-collars', title: 'Hopper with collars', own: { w2: 1200, h2: 1200, w1: 250, h1: 250, by: 'valley', angle: 55, skirt1: 60, skirt2: 80 }, thickness: 4 },
    { id: 'hopper-offset', title: 'Hopper, outlet to one side', own: { w2: 1000, h2: 800, w1: 250, h1: 250, height: 800, offX: 300 }, thickness: 4 },
  ],
  tabs: [['size', 'Sizes'], ['place', 'Position'], ['seam', 'Pieces'], ['metal', 'Metal']],
  camera: { az: -58, el: 24 },
  side: 'Mark on the inside face',
  name: ({ hopper: h }) => `Hopper${h.offX || h.offY ? ', offset outlet' : ''}`,

  fields(p, tab) {
    const h = p.hopper;
    if (tab === 'size') {
      return [
        heading('Top opening'), size('hopper.w2', 'Width'), size('hopper.h2', 'Depth'),
        heading('Bottom outlet'), size('hopper.w1', 'Width'), size('hopper.h1', 'Depth'),
        heading('These sizes are'), choice('hopper.sizeRef', SIZE_REF),
        heading('Set the height by'),
        choice('hopper.by', [['height', 'Height'], ['wall', 'Wall slope'], ['valley', 'Corner slope']]),
        h.by === 'height' ? size('hopper.height', 'Height')
          : angle('hopper.angle', h.by === 'valley' ? 'Least corner slope, from level' : 'Least wall slope, from level', { min: 1, max: 89 }),
        heading('Upright collars'),
        size('hopper.skirt2', 'At the top', { min: 0 }), size('hopper.skirt1', 'At the outlet', { min: 0 }),
      ];
    }
    if (tab === 'place') {
      return [
        heading('Outlet position'),
        actions([
          ['Centre', (q) => { q.hopper.offX = 0; q.hopper.offY = 0; }],
          ['Right wall upright', (q) => { q.hopper.offX = (q.hopper.w2 - q.hopper.w1) / 2; }],
          ['Back wall upright', (q) => { q.hopper.offY = (q.hopper.h2 - q.hopper.h1) / 2; }],
        ]),
        size('hopper.offX', 'Shift sideways', { min: -1e5 }), size('hopper.offY', 'Shift front to back', { min: -1e5 }),
      ];
    }
    if (tab === 'seam') return [heading('Make it in'), ...(collar(p) ? [] : [choice('hopper.split', TUBE_SPLITS, { columns: 2 })]), ...(collar(p) ? [heading('Four panels, because of the collars')] : [])];
    return metalTab(p, PLATE, collar(p) || h.split !== 'panels');
  },

  dims({ params: { hopper: h }, data }) {
    const H = data.height ?? h.height, X = h.w2 / 2, Y = h.h2 / 2, g = Math.max(X, Y) * 0.2;
    return [
      { key: 'hopper.w2', a: [-X, -Y - g, H], b: [X, -Y - g, H] }, { key: 'hopper.h2', a: [X + g, -Y, H], b: [X + g, Y, H] },
      { key: 'hopper.w1', a: [h.offX - h.w1 / 2, h.offY - h.h1 / 2 - g, 0], b: [h.offX + h.w1 / 2, h.offY - h.h1 / 2 - g, 0] },
      { key: 'hopper.h1', a: [h.offX + h.w1 / 2 + g, h.offY - h.h1 / 2, 0], b: [h.offX + h.w1 / 2 + g, h.offY + h.h1 / 2, 0] },
      ...(h.by === 'height' ? [{ key: 'hopper.height', a: [-X - g, -Y - g, 0], b: [-X - g, -Y - g, H], sign: 'H ' }] : []),
    ];
  },
  build: buildHopper,
  stiffen: () => true,
  cornerSeams: () => true,
  edges: () => joints({ end1: 'Outlet flange', end2: 'Top flange', seam: 'Corner seams' }),
  facts: ({ data }) => [['Corner slope', `${deg(data.valley).toFixed(1)}°`]],

  reportData({ data: d }) {
    return {
      cards: [
        degrees('Shallowest corner', d.valley, { accent: true, hint: 'Always shallower than the walls beside it' }),
        card('Height of the slope', d.height), card('Volume of the slope', d.volume, 'volume'),
      ],
      sections: [
        table('Walls', [['Wall', 'text'], ['Slope from level', 'angle', 2]], d.walls.map((w) => [w.side[0].toUpperCase() + w.side.slice(1), deg(w.slope)])),
        table('Corners', [['Corner', 'text'], ['Slope from level', 'angle', 2], ['Length', 'length'], ['Bend', 'angle', 2]],
          d.corners.map((c, i) => [CORNERS[i], deg(c.slope), c.length, deg(c.bend)]), 'Bend is how far the sheet turns from flat.'),
      ],
    };
  },
};
