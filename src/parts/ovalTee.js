/**
 * Part definition: a flat-oval or round branch on a flat-oval main.
 * @module parts/ovalTee
 */

import { buildOvalTee, OVAL_TEE } from '../core/shapes/ovalTee.js';
import { size, angle, choice, heading, SIZE_REF } from './fields.js';
import { flatPart, metalTab, joints, divisionsField, card, ordinateSection, SHEET } from './shared.js';

export const ovalTee = {
  ...flatPart,
  id: 'ovalTee',
  title: 'Flat-oval tee',
  family: 'oval',
  keywords: ['branch', 'tap', 'takeoff', 'spiral', 'hvac', 'obround', 'junction'],
  defaults: OVAL_TEE,
  choices: { sizeRef: ['id', 'mean', 'od'], seam: ['heel', 'side', 'crotch'], hole: ['template', 'plate'] },
  required: ['w', 'h', 'along', 'across', 'angle', 'offset', 'reach', 'mainLength', 'position'],
  presets: [
    { id: 'oval-tee-flat', title: 'Oval tee from the flat side', own: { w: 700, h: 300, along: 400, across: 200 } },
    { id: 'oval-tee-round', title: 'Round branch on flat oval', own: { w: 600, h: 300, along: 250, across: 250, offset: 120, hole: 'template' } },
    { id: 'oval-tee-edge', title: 'Oval lateral from the round side', own: { w: 300, h: 700, along: 400, across: 200, angle: 60, reach: 800, mainLength: 1500, position: 500 } },
  ],
  tabs: [['size', 'Sizes'], ['seam', 'Pattern'], ['metal', 'Metal']],
  camera: { az: -50, el: 28 },
  side: 'Mark on the outside face',
  name: ({ ovalTee: b }) => `Flat-oval tee ${+b.angle.toFixed(1)}°${b.offset ? ', offset' : ''}`,

  fields(p, tab) {
    const b = p.ovalTee;
    if (tab === 'size') {
      return [
        heading('Main duct'), size('ovalTee.w', 'Size across the branch'), size('ovalTee.h', 'Size in line with the branch'),
        heading('Branch leaves from the'),
        choice('ovalTee.from', [['flat', 'Flat side'], ['round', 'Rounded side']], {
          // Which way the main lies is held in its two sizes.
          value: p.ovalTee.w >= p.ovalTee.h ? 'flat' : 'round',
          apply(q, v) { const t = q.ovalTee, sizes = [t.w, t.h].map(Number).sort((a, b) => a - b); [t.h, t.w] = v === 'flat' ? sizes : sizes.reverse(); },
        }),
        heading('Branch duct'), size('ovalTee.along', 'Size along the main'), size('ovalTee.across', 'Size across the main'),
        size('ovalTee.reach', 'Length from the centre of the main'),
        heading('These sizes are'), choice('ovalTee.sizeRef', SIZE_REF),
        heading('Position'), angle('ovalTee.angle', 'Angle to the main', { min: 30, max: 150 }), size('ovalTee.offset', 'Shift off centre', { min: -1e5 }),
      ];
    }
    if (tab === 'seam') {
      return [
        heading('Branch seam at'), choice('ovalTee.seam', [['heel', 'Back'], ['side', 'Side'], ['crotch', 'Front']]),
        heading('Marking lines round the branch'), divisionsField('ovalTee.divisions'),
        heading('Main duct'), choice('ovalTee.hole', [['template', 'Hole template only'], ['plate', 'Whole plate with hole']]),
        ...(b.hole === 'plate' ? [size('ovalTee.mainLength', 'Main length'), size('ovalTee.position', 'Branch centre from the end')] : []),
      ];
    }
    return metalTab(p, SHEET);
  },

  dims({ params: { ovalTee: b } }) {
    const a = (b.angle * Math.PI) / 180, r = b.along / 2;
    const at = (u, l) => [u * Math.sin(a) + l * Math.cos(a), b.offset, l * Math.sin(a) - u * Math.cos(a)];
    const x = -Math.max(b.w, b.h) * 1.2, y = -b.w / 2;
    return [
      { key: 'ovalTee.along', a: at(-r, b.reach), b: at(r, b.reach) }, { key: 'ovalTee.reach', a: at(-r * 1.4, 0), b: at(-r * 1.4, b.reach), sign: 'L ' },
      { key: 'ovalTee.w', a: [x, y, -b.h / 2], b: [x, -y, -b.h / 2] }, { key: 'ovalTee.h', a: [x, y * 1.2, -b.h / 2], b: [x, y * 1.2, b.h / 2] },
    ];
  },
  build: buildOvalTee,
  edges: ({ ovalTee: b }) => joints({ ...(b.hole === 'plate' ? { end1: 'Ends of the main' } : {}), end2: 'Free end of the branch', seam: 'Long seams' }),
  notes: ({ data: d, params: { ovalTee: b } }, dev, { len }) => [
    `MAIN ${len(b.w)} x ${len(b.h)}   BRANCH ${len(b.along)} x ${len(b.across)}   ANGLE ${b.angle} DEG${b.offset ? `   OFFSET ${len(b.offset)}` : ''}`,
    ...(d.dress > 1 ? [`GRIND THE HOLE BACK TO THE BRANCH BORE: UP TO ${len(d.dress)} OF THE MAIN STANDS INSIDE IT`] : []),
    'BRANCH SITS ON THE MAIN. THIN LINES ON THE MAIN SHOW WHERE ROLLING STARTS AND ENDS',
  ],

  reportData({ data: d }, { pieces }) {
    return {
      cards: [
        card('Longest line of the branch', d.longest, 'length', { accent: true }), card('Shortest line of the branch', d.shortest, 'length', { accent: true }),
        card('Hole along the main', d.holeAlong), card('Hole round the main', d.holeRound, 'length', { hint: 'Measured on the pattern' }),
        card('Flat girth of the main', d.girth), card('Flat girth of the branch', d.branchGirth),
      ],
      sections: ordinateSection(pieces.filter((f) => f.name === 'Branch'), 'Branch marking lines'),
    };
  },
};
