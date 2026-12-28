/**
 * Part definitions: roof cricket and pipe flashing.
 * @module parts/flashings
 */

import { buildCricket, CRICKET, buildPipeFlashing, PIPE_FLASHING } from '../core/shapes/flashings.js';
import { NPS_OD } from '../core/miter.js';
import { size, angle, choice, list, heading } from './fields.js';
import { flatPart, metalTab, joints, divisionsField, card, degrees, ordinateSection, SHEET } from './shared.js';

const roofPart = { ...flatPart, family: 'roof', side: 'Mark on the weather face', camera: { az: 60, el: 52 } };

export const cricket = {
  ...roofPart,
  id: 'cricket',
  title: 'Roof cricket',
  keywords: ['saddle', 'chimney', 'valley', 'diverter', 'flashing', 'back gutter'],
  defaults: CRICKET,
  choices: { make: ['one', 'halves'] },
  required: ['w', 'roof', 'slope', 'wall', 'flange'],
  presets: [
    { id: 'cricket-one', title: 'Cricket, one piece', own: {}, thickness: 0.6 },
    { id: 'cricket-halves', title: 'Cricket in two halves', own: { w: 1500, roof: 35, slope: 25, make: 'halves' }, thickness: 0.7 },
  ],
  tabs: [['size', 'Sizes'], ['seam', 'Pieces'], ['metal', 'Metal']],
  name: () => 'Roof cricket',

  fields(p, tab) {
    if (tab === 'size') {
      return [
        heading('Chimney and roof'), size('cricket.w', 'Width of the chimney'), angle('cricket.roof', 'Roof pitch, from level', { min: 1, max: 80 }),
        heading('Cricket'), angle('cricket.slope', 'Its slope, from level', { min: 1, max: 80 }),
        size('cricket.wall', 'Upstand against the chimney'), size('cricket.flange', 'Flange on the roof'),
      ];
    }
    if (tab === 'seam') return [heading('Make it in'), choice('cricket.make', [['one', 'One piece'], ['halves', 'Two halves']])];
    return metalTab(p, SHEET, true);
  },

  dims({ params: { cricket: c } }) {
    const x = c.w / 2;
    return [{ key: 'cricket.w', a: [-x, -c.w * 0.1, 0], b: [x, -c.w * 0.1, 0] }, { key: 'cricket.wall', a: [x * 1.1, 0, 0], b: [x * 1.1, 0, c.wall] }];
  },
  build: buildCricket,
  cornerSeams: () => 'sloped',
  edges: ({ cricket: c }) => joints(c.make === 'halves' ? { seam: 'Ridge seam' } : {}),
  notes: ({ params: { cricket: c } }, dev, { len }) => [
    `CHIMNEY WIDTH ${len(c.w)}   ROOF PITCH ${c.roof} DEG   CRICKET SLOPE ${c.slope} DEG`,
    c.make === 'one' ? 'PATCH THE GAPS AT BOTH ENDS OF THE RIDGE' : 'LOCK OR SOLDER THE TWO HALVES ALONG THE RIDGE',
  ],

  reportData({ data: d }) {
    return {
      cards: [
        card('Ridge height above the chimney corner', d.rise, 'length', { accent: true }), card('Ridge length', d.run, 'length', { accent: true }),
        card('Valley length', d.valley), degrees('Valley slope, from level', d.valleySlope),
      ],
      sections: [],
    };
  },
};

export const pipeFlashing = {
  ...roofPart,
  id: 'pipeFlashing',
  camera: { az: -52, el: 26 },
  title: 'Pipe flashing',
  keywords: ['roof', 'vent', 'boot', 'jack', 'flue', 'penetration', 'sleeve', 'collar', 'soaker'],
  defaults: PIPE_FLASHING,
  required: ['d', 'roof', 'height', 'flare', 'gap', 'up', 'down', 'side'],
  presets: [
    { id: 'pipe-flashing', title: 'Pipe flashing, sloping cone', own: {}, thickness: 0.6 },
    { id: 'pipe-flashing-sleeve', title: 'Pipe flashing, straight sleeve', own: { d: 200, roof: 22, flare: 0, height: 250, up: 350, down: 300, side: 300 }, thickness: 0.8 },
  ],
  tabs: [['size', 'Sizes'], ['plate', 'Roof plate'], ['metal', 'Metal']],
  name: ({ pipeFlashing: f }) => `Pipe flashing, ${+f.roof.toFixed(1)}° roof`,

  fields(p, tab) {
    if (tab === 'size') {
      return [
        heading('Pipe and roof'),
        list('pipeFlashing.d', 'Pipe size', [['', 'Other size'], ...NPS_OD.map(([n, od]) => [od, `NPS ${n} (${od} mm)`])], {
          apply: (q, v) => { if (v !== '') q.pipeFlashing.d = Number(v); },
        }),
        size('pipeFlashing.d', 'Outside diameter of the pipe'), size('pipeFlashing.gap', 'Clearance all round', { min: 0, max: 1000 }),
        angle('pipeFlashing.roof', 'Roof pitch, from level', { min: 0, max: 75 }),
        heading('Cone'), size('pipeFlashing.height', 'Height on the centre line'), angle('pipeFlashing.flare', 'Its slope, from upright (0 = straight sleeve)', { min: 0, max: 60 }),
        heading('Marking lines round the cone'), divisionsField('pipeFlashing.divisions'),
      ];
    }
    if (tab === 'plate') return [heading('Plate, from the centre of the pipe'), size('pipeFlashing.up', 'Up the roof'), size('pipeFlashing.down', 'Down the roof'), size('pipeFlashing.side', 'To each side')];
    return metalTab(p, SHEET);
  },

  dims({ params: { pipeFlashing: f } }) {
    const c = Math.cos((f.roof * Math.PI) / 180), s = Math.sin((f.roof * Math.PI) / 180);
    return [
      { key: 'pipeFlashing.d', a: [-f.d / 2, 0, f.height * 1.08], b: [f.d / 2, 0, f.height * 1.08], sign: 'Ø ' },
      { key: 'pipeFlashing.side', a: [0, f.up * c * 1.05, f.up * s * 1.05], b: [f.side, f.up * c * 1.05, f.up * s * 1.05] },
    ];
  },
  build: buildPipeFlashing,
  edges: () => joints({ end2: 'Top edge of the cone', seam: 'Seam of the cone' }),
  notes: () => ['THE CONE STANDS ON THE PLATE. ITS SEAM IS ON THE DOWNHILL SIDE'],

  reportData({ data: d }, { pieces }) {
    return {
      cards: [
        card('Longest line of the cone', d.longest, 'length', { accent: true, hint: 'Downhill side' }), card('Shortest line of the cone', d.shortest, 'length', { accent: true, hint: 'Uphill side' }),
        card('Hole up the roof', d.holeAlong), card('Hole across the roof', d.holeAcross), card('Hole above the pipe centre', d.holeUp), card('Inside diameter at the top', d.topDiameter),
      ],
      sections: ordinateSection(pieces),
    };
  },
};
