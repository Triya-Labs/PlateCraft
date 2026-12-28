/**
 * Part definition: a round branch on a round pipe, with the hole in the main.
 * @module parts/branch
 */

import { buildBranch, BRANCH } from '../core/shapes/branch.js';
import { NPS_OD } from '../core/miter.js';
import { size, angle, choice, list, heading, SIZE_REF } from './fields.js';
import { measureRound, flatPart, metalTab, joints, divisionsField, card, ordinateSection, PLATE } from './shared.js';

const pipeSize = (key, label) => list(key, label, [['', 'Other size'], ...NPS_OD.map(([n, od]) => [od, `NPS ${n} (${od} mm)`])], {
  apply: (q, v) => { if (v !== '') { q.branch[key.split('.')[1]] = Number(v); q.branch.sizeRef = 'od'; } },
});

export const branch = {
  ...flatPart,
  id: 'branch',
  title: 'Pipe branch',
  family: 'junction',
  keywords: ['tee', 'lateral', 'saddle', 'fishmouth', 'cope', 'nozzle', 'stub', 'notch', 'pipe'],
  defaults: BRANCH,
  /** The branch along its centre line from the face of the main, and the main when it is cut from plate too. */
  measure({ data: d, params: { branch: b, thickness } }) {
    const more = (t) => ({ od: 0, mean: 1, id: 2 }[b.sizeRef] || 0) * (Number(t) || 0);
    const D = b.main + more(b.mainT), length = b.reach - Math.sqrt(Math.max(0, (D / 2) ** 2 - b.offset ** 2)) / Math.sin(d.beta);
    const m = measureRound([1, 1].map(() => b.branch + more(thickness)), length);
    return b.hole === 'plate' ? { ...m, area: m.ends[0] * length + Math.PI * D * b.mainLength } : m;
  },
  choices: {
    sizeRef: ['id', 'mean', 'od'], fit: ['on', 'in'], seam: ['heel', 'side', 'crotch'], surface: ['neutral', 'outside'], hole: ['template', 'plate'],
  },
  required: ['main', 'mainT', 'branch', 'angle', 'offset', 'reach', 'gap', 'mainLength', 'position'],
  presets: [
    { id: 'branch-90', title: 'Pipe tee, 90°', own: { main: 323.9, mainT: 9.5, branch: 219.1, reach: 350, surface: 'outside' }, thickness: 8.2 },
    { id: 'branch-45', title: 'Pipe lateral, 45°', own: { main: 323.9, mainT: 9.5, branch: 168.3, angle: 45, reach: 500, surface: 'outside' }, thickness: 7.1 },
    { id: 'branch-duct', title: 'Round duct tee from sheet', own: { main: 500, mainT: 1, branch: 300, reach: 400, hole: 'plate', mainLength: 900, position: 450 }, thickness: 1 },
    { id: 'branch-offset', title: 'Branch off to one side', own: { main: 400, mainT: 6, branch: 200, offset: 90, reach: 400, fit: 'in' }, thickness: 5 },
  ],
  tabs: [['size', 'Sizes'], ['seam', 'Pattern'], ['metal', 'Metal']],
  camera: { az: -50, el: 28 },
  side: 'Mark on the outside face',
  name: ({ branch: b }) => `Pipe branch ${+b.angle.toFixed(1)}°${b.offset ? ', offset' : ''}`,

  fields(p, tab) {
    const b = p.branch;
    if (tab === 'size') {
      return [
        heading('Main pipe'),
        pipeSize('branch.main', 'Main pipe size'),
        size('branch.main', 'Main diameter'),
        size('branch.mainT', 'Main wall thickness', { min: 0, max: 200 }),
        heading('Branch pipe'),
        pipeSize('branch.branch', 'Branch pipe size'),
        size('branch.branch', 'Branch diameter'),
        size('branch.reach', 'Length from the centre of the main'),
        heading('Diameters are'),
        choice('branch.sizeRef', SIZE_REF),
        heading('Position'),
        angle('branch.angle', 'Angle to the main', { min: 15, max: 165 }),
        size('branch.offset', 'Shift off centre', { min: -1e5 }),
        heading('The branch'),
        choice('branch.fit', [['on', 'Sits on the main'], ['in', 'Goes into the hole']]),
        ...(b.fit === 'in' ? [size('branch.gap', 'Gap all round', { min: 0, max: 100 })] : []),
      ];
    }
    if (tab === 'seam') {
      return [
        heading('Pattern is for'),
        choice('branch.surface', [['neutral', 'Rolling from plate'], ['outside', 'Wrapping a pipe']]),
        heading('Branch seam at'),
        choice('branch.seam', [['heel', 'Longest side'], ['side', 'Side'], ['crotch', 'Shortest side']]),
        heading('Marking lines round the branch'),
        divisionsField('branch.divisions'),
        heading('Main pipe'),
        choice('branch.hole', [['template', 'Hole template only'], ['plate', 'Whole plate with hole']]),
        ...(b.hole === 'plate' ? [size('branch.mainLength', 'Main length'), size('branch.position', 'Branch centre from the end')] : []),
      ];
    }
    return metalTab(p, PLATE);
  },

  dims({ params: { branch: b } }) {
    const a = (b.angle * Math.PI) / 180, R = b.main / 2, r = b.branch / 2;
    const at = (u, l) => [u * Math.sin(a) + l * Math.cos(a), b.offset, l * Math.sin(a) - u * Math.cos(a)];
    return [
      { key: 'branch.branch', a: at(-r, b.reach), b: at(r, b.reach), sign: 'Ø ' },
      { key: 'branch.reach', a: at(-r * 1.4, 0), b: at(-r * 1.4, b.reach), sign: 'L ' },
      { key: 'branch.main', a: [-R * 2, -R, 0], b: [-R * 2, R, 0], sign: 'Ø ' },
      { key: 'branch.angle', a: [R * 1.5, b.offset, 0], b: at(0, R * 1.5), at: [0, b.offset, 0] },
    ];
  },
  build: buildBranch,
  limits: ({ params: { branch: b } }) => ({ branchSize: b.branch / b.main, branchAngle: Math.min(b.angle, 180 - b.angle) }),
  edges: ({ branch: b }) => joints({ ...(b.hole === 'plate' ? { end1: 'Ends of the main' } : {}), end2: 'Free end of the branch', seam: 'Long seams' }),
  notes: ({ data: d, params: { branch: b, thickness } }, dev, { len }) => [
    `${b.fit === 'in' ? 'SET-IN' : 'SET-ON'} BRANCH   MAIN DIA ${len(b.main)} x ${len(b.mainT)}   BRANCH DIA ${len(b.branch)} x ${len(thickness)} (${{ id: 'INSIDE', od: 'OUTSIDE' }[b.sizeRef] || 'MID-THICKNESS'})   ANGLE ${b.angle} DEG${b.offset ? `   OFFSET ${len(b.offset)}` : ''}`,
    ...(d.dress > 1 ? [`GRIND THE HOLE BACK TO THE BRANCH BORE: UP TO ${len(d.dress)} OF THE MAIN STANDS INSIDE IT`] : []),
    'CUT SQUARE THROUGH THE WALL. LINE UP THE TEMPLATE CENTRE LINES WITH THE TOP OF THE MAIN',
  ],

  reportData({ data: d }, { pieces }) {
    return {
      cards: [
        card('Longest line of the branch', d.longest, 'length', { accent: true }),
        card('Shortest line of the branch', d.shortest, 'length', { accent: true }),
        card('Hole along the main', d.holeAlong), card('Hole round the main', d.holeRound, 'length', { hint: 'Measured on the pattern' }),
        card('Weld length', d.weld),
      ],
      sections: ordinateSection(pieces.filter((f) => f.name === 'Branch'), 'Branch marking lines'),
    };
  },
};
