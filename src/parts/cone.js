/**
 * Part definition: a concentric cone or frustum with true arcs.
 * @module parts/cone
 */

import { buildCone, CONE } from '../core/shapes/cone.js';
import { size, angle, choice, heading, SIZE_REF } from './fields.js';
import { measureRound, flatPart, metalTab, joints, card, degrees, PLATE } from './shared.js';

export const cone = {
  ...flatPart,
  id: 'cone',
  title: 'Cone',
  family: 'cone',
  keywords: ['frustum', 'reducer', 'funnel', 'tank roof', 'cyclone', 'silo', 'concentric'],
  defaults: CONE,
  /** Along the axis, as reducers are measured; the wall itself is longer. */
  measure({ base, top, params }) {
    const [r1, r2] = [base, top].map((ring) => Math.hypot(ring[0][0], ring[0][1])), h = top[0][2];
    const out = ((Number(params.thickness) || 0) * h) / Math.hypot(h, r1 - r2);
    return measureRound([r1, r2].map((r) => (r ? 2 * r + out : 0)), h);
  },
  choices: { sizeRef: ['id', 'mean', 'od'], by: ['height', 'slant', 'angle'] },
  required: ['d1', 'd2', 'height', 'slant', 'angle', 'plates'],
  presets: [
    { id: 'cone-frustum', title: 'Cone, true arcs', own: { d1: 1000, d2: 400, height: 600 }, thickness: 3 },
    { id: 'cone-point', title: 'Cone to a point', own: { d1: 800, d2: 0, height: 400 }, thickness: 2 },
    { id: 'cone-roof', title: 'Tank roof, 6 plates', own: { d1: 4000, d2: 500, by: 'angle', angle: 75, plates: 6 }, thickness: 5 },
  ],
  tabs: [['size', 'Sizes'], ['seam', 'Seam'], ['metal', 'Metal']],
  camera: { az: -62, el: 20 },
  side: 'Mark on the outside face',
  name: ({ cone: c }) => (c.d1 && c.d2 ? 'Cone' : 'Cone to a point'),

  fields(p, tab) {
    if (tab === 'size') {
      const by = p.cone.by;
      return [
        heading('Diameters'),
        size('cone.d1', 'Bottom diameter', { min: 0 }),
        size('cone.d2', 'Top diameter', { min: 0 }),
        heading('Diameters are'),
        choice('cone.sizeRef', SIZE_REF),
        heading('Set the cone by'),
        choice('cone.by', [['height', 'Height'], ['slant', 'Slant'], ['angle', 'Slope']]),
        by === 'slant' ? size('cone.slant', 'Slant length')
          : by === 'angle' ? angle('cone.angle', 'Slope from the centre line', { min: 1, max: 89 })
            : size('cone.height', 'Height'),
      ];
    }
    if (tab === 'seam') return [heading('Number of plates'), choice('cone.plates', [1, 2, 3, 4, 6, 8].map((n) => [n, String(n)]), { columns: 3 })];
    return metalTab(p, PLATE);
  },

  dims({ params: { cone: c }, data }) {
    const r1 = c.d1 / 2, r2 = c.d2 / 2, R = Math.max(r1, r2), h = data.height ?? c.height;
    return [
      { key: 'cone.d1', a: [-r1, -R * 1.2, 0], b: [r1, -R * 1.2, 0], sign: 'Ø ' },
      { key: 'cone.d2', a: [-r2, 0, h], b: [r2, 0, h], sign: 'Ø ' },
      ...(c.by === 'height' ? [{ key: 'cone.height', a: [-R * 1.25, -R, 0], b: [-R * 1.25, -R, h], sign: 'H ' }] : []),
    ];
  },
  build: buildCone,
  edges: ({ cone: c }) => joints({ ...(c.d1 ? { end1: 'Bottom end' } : {}), ...(c.d2 ? { end2: 'Top end' } : {}), seam: 'Seam' }),

  reportData({ data: d }) {
    return {
      cards: [
        card('Outer radius', d.outerRadius, 'length', { accent: true, hint: 'Swing this arc first' }),
        card('Inner radius', d.innerRadius, 'length', { accent: true, hint: 'From the same centre' }),
        degrees(d.plates > 1 ? 'Angle of each plate' : 'Angle of the sector', d.sector, { accent: true, dp: 3 }),
        card('Chord of the outer arc', d.outerChord, 'length', { hint: d.sector > Math.PI ? 'Longest straight across' : 'End to end' }),
        card('Outer arc length', d.outerArc), card('Inner arc length', d.innerArc),
        card('Slant length', d.slant), card('Height between the ends', d.height),
        card('Overall height', d.overallHeight, 'length', { hint: 'Including the plate edges' }),
        degrees('Slope from the centre line', d.lean),
      ],
      sections: [],
    };
  },
};
