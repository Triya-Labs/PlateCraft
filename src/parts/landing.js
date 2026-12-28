/**
 * Part definition: a transition whose foot lands on a round pipe or a cone.
 * @module parts/landing
 */

import { buildLanding, LANDING } from '../core/shapes/landing.js';
import { size, angle, choice, heading, SIZE_REF } from './fields.js';
import { flatPart, metalTab, divisionsField, joints, card, SHEET } from './shared.js';

const ENDS = [['round', 'Round'], ['rect', 'Rectangular']];
const flat = (l) => l.top === 'rect' && l.foot === 'rect';

export const landing = {
  ...flatPart,
  id: 'landing',
  title: 'Transition onto a pipe or cone',
  family: 'junction',
  keywords: ['saddle', 'chute', 'cyclone inlet', 'square to round', 'take-off', 'tap', 'boot', 'spout', 'hopper', 'curved end'],
  defaults: LANDING,
  choices: { parent: ['pipe', 'cone'], top: ['round', 'rect'], foot: ['round', 'rect'], sizeRef: ['id', 'mean', 'od'], make: ['one', 'halves', 'panels'] },
  required: ['main', 'mainT', 'd1', 'd2', 'coneH', 'level', 'd', 'w', 'h', 'fd', 'fw', 'fh', 'angle', 'rise', 'offset', 'reach'],
  presets: [
    { id: 'landing-round-rect', title: 'Round to rect, on a pipe', own: {}, thickness: 1 },
    { id: 'landing-rect-round', title: 'Rect to round, on a pipe', own: { top: 'rect', foot: 'round', w: 300, h: 250, fd: 350, make: 'halves' }, thickness: 1 },
    { id: 'landing-chute', title: 'Chute onto a pipe, sloping', own: { top: 'rect', foot: 'rect', w: 400, h: 300, fw: 300, fh: 250, angle: 60, reach: 800, make: 'panels', sizeRef: 'id' }, thickness: 2 },
    { id: 'landing-cone', title: 'Round to rect inlet, on a cone', own: { parent: 'cone', top: 'round', foot: 'rect', d: 250, fw: 300, fh: 220, mainT: 3, reach: 800 }, thickness: 2 },
  ],
  tabs: [['size', 'Sizes'], ['parent', 'Lands on'], ['seam', 'Pattern'], ['metal', 'Metal']],
  camera: { az: -58, el: 24 },
  side: 'Mark on the outside face',
  name: ({ landing: l }) => `${l.top === 'rect' ? 'Rect' : 'Round'} to ${l.foot === 'rect' ? 'rect' : 'round'}, on a ${l.parent}`,

  fields(p, tab) {
    const l = p.landing, cone = l.parent === 'cone', first = cone ? 'up the cone' : 'along the pipe', second = cone ? 'across the cone' : 'across the pipe';
    if (tab === 'size') {
      return [
        heading('Free end'), choice('landing.top', ENDS),
        ...(l.top === 'rect' ? [size('landing.w', `Size ${first}`), size('landing.h', `Size ${second}`)] : [size('landing.d', 'Diameter')]),
        heading('Foot, square to the centre line where it lands'), choice('landing.foot', ENDS),
        ...(l.foot === 'rect' ? [size('landing.fw', `Size ${first}`), size('landing.fh', `Size ${second}`)] : [size('landing.fd', 'Diameter')]),
        heading('Sizes are'), choice('landing.sizeRef', SIZE_REF),
      ];
    }
    if (tab === 'parent') {
      return [
        heading('Lands on'), choice('landing.parent', [['pipe', 'Pipe'], ['cone', 'Cone']]),
        ...(cone
          ? [size('landing.d1', 'Bottom diameter, mid-metal', { min: 0 }), size('landing.d2', 'Top diameter, mid-metal', { min: 0 }), size('landing.coneH', 'Cone height'), size('landing.mainT', 'Cone thickness', { min: 0, max: 200 })]
          : [size('landing.main', 'Outside diameter of the pipe'), size('landing.mainT', 'Pipe wall thickness', { min: 0, max: 200 })]),
        heading('Position'),
        ...(cone
          ? [size('landing.level', 'Height where it crosses the centre line', { min: -1e5 }), angle('landing.rise', 'Rise from level', { min: -75, max: 75 })]
          : [angle('landing.angle', 'Angle to the pipe', { min: 30, max: 150 })]),
        size('landing.reach', 'Length from the parent centre line'), size('landing.offset', 'Shift off centre', { min: -1e5 }),
      ];
    }
    if (tab === 'seam') {
      return [
        heading('Made in'), choice('landing.make', [['one', 'One piece'], ['halves', 'Two halves'], ...(flat(l) ? [['panels', 'Four sides']] : [])]),
        ...(flat(l) ? [] : [heading('Rolling lines round the corners'), divisionsField('landing.divisions')]),
      ];
    }
    return metalTab(p, SHEET, flat(l) && l.make !== 'panels');
  },

  dims({ params: { landing: l } }) {
    const cone = l.parent === 'cone', a = ((cone ? l.rise : l.angle) * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a), z = cone ? l.level : 0;
    const at = (x, y, w) => [x * s + w * c, y + l.offset, z - x * c + w * s];
    const [w, h] = l.top === 'rect' ? [l.w, l.h] : [l.d, l.d];
    return [
      ...(l.top === 'rect'
        ? [{ key: 'landing.w', a: at(-w / 2, -h * 0.65, l.reach), b: at(w / 2, -h * 0.65, l.reach) }, { key: 'landing.h', a: at(w * 0.65, -h / 2, l.reach), b: at(w * 0.65, h / 2, l.reach) }]
        : [{ key: 'landing.d', a: at(-w / 2, 0, l.reach), b: at(w / 2, 0, l.reach), sign: 'Ø ' }]),
      { key: 'landing.reach', a: at(-w * 0.9, 0, 0), b: at(-w * 0.9, 0, l.reach) },
    ];
  },
  build: buildLanding,
  cornerSeams: ({ landing: l }) => flat(l),
  edges: ({ landing: l }) => joints({ end2: 'Free end', seam: flat(l) ? 'Corners' : 'Seams', ...(l.parent === 'cone' ? { end1: 'Ends of the cone' } : {}) }),
  notes: ({ params: { landing: l } }, dev, { len }) => [
    `FREE END ${l.top === 'rect' ? `${len(l.w)} X ${len(l.h)}` : `DIA ${len(l.d)}`}   FOOT ${l.foot === 'rect' ? `${len(l.fw)} X ${len(l.fh)}` : `DIA ${len(l.fd)}`} SQUARE TO THE CENTRE LINE   ${l.parent === 'cone' ? `RISE ${l.rise}` : `ANGLE ${l.angle}`} DEG`,
    'HOLE MATCHES THE BORE OF THE FOOT AT THE OUTSIDE FACE. CUT SQUARE THROUGH THE WALL, THEN DRESS TO THE BORE',
    ...(flat(l) ? [] : ['ROLL OR PRESS THE CORNERS ALONG THE MARKED LINES. THE SIDES BETWEEN THEM STAY FLAT']),
  ],

  reportData({ data: d }) {
    return {
      cards: [
        card('Longest line', d.longest, 'length', { accent: true }), card('Shortest line', d.shortest, 'length', { accent: true }),
        card('Length on the centre line', d.height), card('Parent centre line to its face', d.low),
      ],
      sections: [],
    };
  },
};
