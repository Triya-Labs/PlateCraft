/**
 * Part definitions: conical branch, pipe on a cone, several pipes at one
 * point, and the duct tap.
 * @module parts/taps
 */

import { buildConeTap, CONE_TAP, buildPipeCone, PIPE_CONE, buildNode, NODE, buildTap, TAP } from '../core/shapes/taps.js';
import { NPS_OD } from '../core/miter.js';
import { size, angle, choice, list, heading, SIZE_REF } from './fields.js';
import { flatPart, metalTab, joints, divisionsField, card, table, ordinateSection, SHEET, PLATE } from './shared.js';

const REFS = ['id', 'mean', 'od'];
const SURFACE = [['neutral', 'Rolling from plate'], ['outside', 'Wrapping a pipe']];
const DEG = Math.PI / 180;

export const coneTap = {
  ...flatPart,
  id: 'coneTap',
  title: 'Conical branch',
  family: 'junction',
  keywords: ['tee', 'takeoff', 'take-off', 'boot', 'saddle', 'reducing', 'low loss', 'tap', 'round duct'],
  defaults: CONE_TAP,
  choices: { sizeRef: REFS },
  required: ['main', 'mainT', 'd', 'base', 'offset', 'reach'],
  presets: [
    { id: 'cone-tap', title: 'Conical tee from sheet', own: { main: 500, mainT: 1, d: 250, base: 350, reach: 400 }, thickness: 1 },
    { id: 'cone-tap-offset', title: 'Conical tee, off centre', own: { main: 600, mainT: 1.2, d: 200, base: 280, offset: 60, reach: 480 }, thickness: 1.2 },
  ],
  tabs: [['size', 'Sizes'], ['seam', 'Pattern'], ['metal', 'Metal']],
  camera: { az: -50, el: 28 },
  side: 'Mark on the outside face',
  name: () => 'Conical branch',
  fields(p, tab) {
    if (tab === 'size') {
      return [
        heading('Main pipe'), size('coneTap.main', 'Main diameter'), size('coneTap.mainT', 'Main wall thickness', { min: 0, max: 200 }),
        heading('Branch'), size('coneTap.d', 'Branch diameter'), size('coneTap.base', 'Diameter at the top of the main'), size('coneTap.reach', 'Length from the centre of the main'),
        heading('Diameters are'), choice('coneTap.sizeRef', SIZE_REF),
        heading('Position'), size('coneTap.offset', 'Shift off centre', { min: -1e5 }),
      ];
    }
    if (tab === 'seam') return [heading('Marking lines round the branch'), divisionsField('coneTap.divisions')];
    return metalTab(p, SHEET);
  },
  dims({ params: { coneTap: c } }) {
    const R = c.main / 2, r = c.d / 2;
    return [
      { key: 'coneTap.d', a: [-r, c.offset, c.reach], b: [r, c.offset, c.reach], sign: 'Ø ' },
      { key: 'coneTap.reach', a: [-c.base * 0.8, c.offset, 0], b: [-c.base * 0.8, c.offset, c.reach], sign: 'L ' },
      { key: 'coneTap.main', a: [-R * 1.4, -R, 0], b: [-R * 1.4, R, 0], sign: 'Ø ' },
      { key: 'coneTap.base', a: [-c.base / 2, c.offset, R], b: [c.base / 2, c.offset, R], sign: 'Ø ' },
    ];
  },
  build: buildConeTap,
  limits: ({ params: { coneTap: c } }) => ({ branchSize: c.d / c.main }),
  edges: () => joints({ end2: 'Free end of the branch', seam: 'Long seam' }),
  notes: ({ params: { coneTap: c } }, dev, { len }) => [
    `CONICAL BRANCH DIA ${len(c.d)}, ${len(c.base)} AT THE TOP OF THE MAIN   MAIN DIA ${len(c.main)} x ${len(c.mainT)}${c.offset ? `   OFFSET ${len(c.offset)}` : ''}`,
    'LINE UP THE TEMPLATE CENTRE LINES WITH THE TOP OF THE MAIN',
  ],
  reportData({ data: d }) {
    return {
      cards: [
        card('Radius of the small arc', d.outerRadius, 'length', { accent: true, hint: 'Swing this arc first' }),
        card('Longest line of the branch', d.longest, 'length', { accent: true }), card('Shortest line of the branch', d.shortest, 'length', { accent: true }),
      ],
      sections: [table('Branch marking lines', [['Line', 'count'], ['Length from the small arc', 'length']], d.rays.map((q) => [q.n, q.length]))],
    };
  },
};

export const pipeCone = {
  ...flatPart,
  id: 'pipeCone',
  title: 'Pipe on a cone',
  family: 'junction',
  keywords: ['nozzle', 'hopper outlet', 'cyclone inlet', 'reducer branch', 'tank cone', 'stub', 'silo'],
  defaults: PIPE_CONE,
  choices: { sizeRef: REFS, surface: ['neutral', 'outside'] },
  required: ['d1', 'd2', 'height', 'coneT', 'd', 'angle', 'level', 'offset', 'reach'],
  presets: [
    { id: 'pipe-cone-level', title: 'Level pipe on a cone', own: {}, thickness: 4 },
    { id: 'pipe-cone-square', title: 'Pipe square to a cone', own: { angle: 21.25, level: 250, d: 168.3, surface: 'outside' }, thickness: 7.1 },
    { id: 'pipe-cone-offset', title: 'Side inlet on a cone', own: { offset: 180, d: 150, level: 300 }, thickness: 3 },
  ],
  tabs: [['size', 'Sizes'], ['seam', 'Pattern'], ['metal', 'Metal']],
  camera: { az: -35, el: 24 },
  side: 'Mark on the outside face',
  name: () => 'Pipe on a cone',
  fields(p, tab) {
    if (tab === 'size') {
      return [
        heading('Cone'), size('pipeCone.d1', 'Bottom diameter', { min: 0 }), size('pipeCone.d2', 'Top diameter', { min: 0 }), size('pipeCone.height', 'Cone height'), size('pipeCone.coneT', 'Cone thickness', { min: 0, max: 200 }),
        heading('Pipe'), size('pipeCone.d', 'Pipe diameter'), size('pipeCone.reach', 'Length from the cone centre line'),
        heading('Diameters are'), choice('pipeCone.sizeRef', SIZE_REF),
        heading('Position'), size('pipeCone.level', 'Height where it crosses the centre line', { min: -1e5 }),
        angle('pipeCone.angle', 'Rise from level', { min: -75, max: 75 }), size('pipeCone.offset', 'Shift off centre', { min: -1e5 }),
      ];
    }
    if (tab === 'seam') return [heading('Pipe pattern is for'), choice('pipeCone.surface', SURFACE), heading('Marking lines round the pipe'), divisionsField('pipeCone.divisions')];
    return metalTab(p, PLATE);
  },
  dims({ params: { pipeCone: c } }) {
    const a = c.angle * DEG, end = [c.reach * Math.cos(a), c.offset, c.level + c.reach * Math.sin(a)], r = c.d / 2, R = Math.max(c.d1, c.d2) / 2;
    return [
      { key: 'pipeCone.d', a: [end[0] + r * Math.sin(a), end[1], end[2] - r * Math.cos(a)], b: [end[0] - r * Math.sin(a), end[1], end[2] + r * Math.cos(a)], sign: 'Ø ' },
      { key: 'pipeCone.d1', a: [-c.d1 / 2, -R * 1.2, 0], b: [c.d1 / 2, -R * 1.2, 0], sign: 'Ø ' },
      { key: 'pipeCone.height', a: [-R * 1.25, -R, 0], b: [-R * 1.25, -R, c.height], sign: 'H ' },
      { key: 'pipeCone.level', a: [end[0], c.offset, 0], b: [end[0], c.offset, c.level] },
    ];
  },
  build: buildPipeCone,
  edges: () => joints({ end1: 'Ends of the cone', end2: 'Free end of the pipe', seam: 'Long seams' }),
  notes: ({ params: { pipeCone: c } }, dev, { len }) => [
    `PIPE DIA ${len(c.d)} SITS ON THE CONE   RISE ${c.angle} DEG   CROSSES THE CENTRE LINE AT ${len(c.level)}${c.offset ? `   OFFSET ${len(c.offset)}` : ''}`,
    'HOLE MATCHES THE PIPE BORE AT THE OUTSIDE FACE. CUT SQUARE THROUGH THE WALL, THEN DRESS TO THE BORE',
  ],
  reportData({ data: d }, { pieces }) {
    return {
      cards: [card('Longest line of the pipe', d.longest, 'length', { accent: true }), card('Shortest line of the pipe', d.shortest, 'length', { accent: true })],
      sections: ordinateSection(pieces.filter((f) => f.name === 'Pipe'), 'Pipe marking lines'),
    };
  },
};

const branches = (n) => [1, 2, 3].slice(0, Number(n));
export const node = {
  ...flatPart,
  id: 'node',
  title: 'Pipes at one point',
  family: 'junction',
  keywords: ['node', 'truss', 'brace', 'cluster', 'cope', 'fishmouth', 'saddle', 'structure', 'frame', 'multi pipe'],
  defaults: NODE,
  choices: { sizeRef: REFS, surface: ['neutral', 'outside'], count: [1, 2, 3] },
  required: ['main', 'count', ...[1, 2, 3].flatMap((i) => [`d${i}`, `a${i}`, `turn${i}`, `l${i}`])],
  presets: [
    { id: 'node-k', title: 'Truss node, 2 braces', own: {}, thickness: 6 },
    { id: 'node-3', title: 'Node, 3 pipes', own: { count: 3 }, thickness: 6 },
  ],
  tabs: [['size', 'Pipes'], ['seam', 'Pattern'], ['metal', 'Metal']],
  camera: { az: -60, el: 18 },
  side: 'Mark on the outside face',
  name: ({ node: q }) => `Node, ${q.count} ${Number(q.count) === 1 ? 'branch' : 'branches'}`,
  fields(p, tab) {
    if (tab === 'size') {
      return [
        heading('Main pipe'), list('node.main', 'Main pipe size', [['', 'Other size'], ...NPS_OD.map(([n, od]) => [od, `NPS ${n} (${od} mm)`])], { apply: (q, v) => { if (v !== '') { q.node.main = Number(v); q.node.sizeRef = 'od'; } } }),
        size('node.main', 'Main diameter'),
        heading('Diameters are'), choice('node.sizeRef', SIZE_REF),
        heading('Number of branches'), choice('node.count', [1, 2, 3].map((n) => [n, String(n)])),
        ...branches(p.node.count).flatMap((i) => [
          heading(`Branch ${i}`), size(`node.d${i}`, 'Diameter'), angle(`node.a${i}`, 'Angle to the main', { min: 15, max: 165 }),
          angle(`node.turn${i}`, 'Turn round the main'), size(`node.l${i}`, 'Length from the meeting point'),
        ]),
      ];
    }
    if (tab === 'seam') return [heading('Pattern is for'), choice('node.surface', SURFACE), heading('Marking lines'), divisionsField('node.divisions')];
    return metalTab(p, PLATE);
  },
  dims({ params: { node: q } }) {
    const R = q.main / 2;
    return [{ key: 'node.main', a: [R * 2, -R, 0], b: [R * 2, R, 0], sign: 'Ø ' }, ...branches(q.count).map((i) => {
      const a = q[`a${i}`] * DEG, w = q[`turn${i}`] * DEG, L = q[`l${i}`];
      return { key: `node.l${i}`, a: [0, 0, 0], b: [L * Math.cos(a), L * Math.sin(a) * Math.sin(w), L * Math.sin(a) * Math.cos(w)], sign: 'L ' };
    })];
  },
  build: buildNode,
  edges: () => joints({ end2: 'Free ends', seam: 'Long seams' }),
  notes: ({ params: { node: q } }, dev, { len }) => [
    `MAIN DIA ${len(q.main)} RUNS THROUGH AND IS NOT CUT   ALL CENTRE LINES MEET AT ONE POINT`,
    `FIT IN ORDER: ${branches(q.count).map((i) => `BRANCH ${i}`).join(', ')}. EACH IS CUT TO THE ONES BEFORE IT`,
  ],
  reportData({ data: d }, { pieces }) {
    return {
      cards: d.cards.flatMap((c) => [card(`Branch ${c.i}, longest line`, c.longest, 'length', { accent: true }), card(`Branch ${c.i}, shortest line`, c.shortest)]),
      sections: ordinateSection(pieces, 'Marking lines'),
    };
  },
};

const STYLES = [['shoe', '45° shoe'], ['straight', 'Straight'], ['round', 'Round'], ['cone', 'Conical']];
const round = (p) => ['round', 'cone'].includes(p.tap.style);
export const tap = {
  ...flatPart,
  id: 'tap',
  title: 'Duct tap',
  family: 'duct',
  keywords: ['takeoff', 'take-off', 'collar', 'spigot', 'boot', 'shoe', 'branch', 'spin-in', 'plenum', 'hvac', 'hood'],
  defaults: TAP,
  choices: { sizeRef: REFS, style: STYLES.map(([v]) => v), split: ['one', 'halves', 'cover', 'panels'] },
  required: ['w', 'h', 'd', 'base', 'length', 'shoe'],
  presets: [
    { id: 'tap-shoe', title: 'Duct tap with 45° shoe', own: {} },
    { id: 'tap-straight', title: 'Straight duct tap', own: { style: 'straight' } },
    { id: 'tap-round', title: 'Round collar for flat duct', own: { style: 'round' } },
    { id: 'tap-cone', title: 'Conical tap for flat duct', own: { style: 'cone' } },
  ],
  tabs: [['size', 'Sizes'], ['seam', 'Pieces'], ['metal', 'Metal']],
  camera: { az: -58, el: 24 },
  side: 'Mark on the face named on each piece',
  name: ({ tap: q }) => ({ shoe: 'Duct tap, 45° shoe', straight: 'Duct tap', round: 'Round collar', cone: 'Conical tap' }[q.style]),
  fields(p, tab) {
    const st = p.tap.style;
    if (tab === 'size') {
      return [
        heading('Style'), choice('tap.style', STYLES, { columns: 2 }),
        heading('Branch'), ...(round(p) ? [size('tap.d', 'Diameter'), ...(st === 'cone' ? [size('tap.base', 'Diameter at the duct')] : [])] : [size('tap.w', 'Width along the duct'), size('tap.h', 'Depth')]),
        heading('These sizes are'), choice('tap.sizeRef', SIZE_REF),
        heading('Length'), size('tap.length', st === 'shoe' ? 'Straight collar' : 'Length', { min: 0 }), ...(st === 'shoe' ? [size('tap.shoe', 'Shoe, along and out')] : []),
      ];
    }
    if (tab === 'seam') return st === 'straight' ? [heading('Make it in'), choice('tap.split', [['one', 'One piece'], ['halves', 'Two halves'], ['cover', 'Three sides + cover'], ['panels', 'Four panels']], { columns: 2 })] : [];
    return metalTab(p, SHEET, !round(p));
  },
  dims({ params: { tap: q } }) {
    if (round({ tap: q })) return [{ key: 'tap.d', a: [-q.d / 2, 0, q.length], b: [q.d / 2, 0, q.length], sign: 'Ø ' }, { key: 'tap.length', a: [-q.d, 0, 0], b: [-q.d, 0, q.length], sign: 'L ' }];
    const x = q.w / 2, y = q.h / 2, g = Math.max(q.w, q.h) * 0.15, s = q.style === 'shoe' ? q.shoe : 0;
    return [
      { key: 'tap.w', a: [-x, -y - g, s + q.length], b: [x, -y - g, s + q.length] },
      { key: 'tap.h', a: [x + g, -y, 0], b: [x + g, y, 0] },
      { key: 'tap.length', a: [x + g, -y - g, s], b: [x + g, -y - g, s + q.length], sign: 'L ' },
      ...(s ? [{ key: 'tap.shoe', a: [-x - s, -y - g, 0], b: [-x, -y - g, 0] }] : []),
    ];
  },
  build: buildTap,
  cornerSeams: (p) => !round(p),
  edges: (p) => joints({ end1: 'At the duct', end2: 'Branch end', seam: round(p) ? 'Long seam' : 'Corner seams' }),
  notes: ({ params: { tap: q } }) => (q.style === 'shoe' ? ['PUT THE SHOE ON THE SIDE THE AIR COMES FROM'] : []),
  reportData({ data: d }) {
    return { cards: [card('Branch opening area', d.area, 'area', { accent: true })], sections: [] };
  },
};
