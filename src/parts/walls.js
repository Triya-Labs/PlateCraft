/**
 * Part definitions: reducing elbow, rectangular Y-branch, polygon to round and
 * flat plates.
 * @module parts/walls
 */

import { buildReducingElbow, REDUCING_ELBOW, buildRectY, RECT_Y, buildPolyRound, POLY_ROUND, buildPlate, PLATE_PART } from '../core/shapes/walls.js';
import { taperOf } from '../core/limits.js';
import { size, angle, choice, heading, SIZE_REF } from './fields.js';
import { flatPart, metalTab, joints, card, SHEET, PLATE } from './shared.js';

const REFS = ['id', 'mean', 'od'], DEG = Math.PI / 180;
const whole = (key, label, min, max) => size(key, label, { min, max, unit: '' });

export const reducingElbow = {
  ...flatPart,
  id: 'reducingElbow',
  title: 'Reducing elbow',
  family: 'duct',
  keywords: ['rectangular', 'bend', 'reducer', 'taper', 'hvac', 'radius'],
  defaults: REDUCING_ELBOW,
  choices: { sizeRef: REFS },
  required: ['w1', 'w2', 'h', 'throat', 'angle'],
  presets: [
    { id: 'reducing-elbow', title: 'Reducing elbow 90°', own: {} },
    { id: 'expanding-elbow', title: 'Widening elbow 60°', own: { w1: 400, w2: 550, angle: 60, throat: 450 } },
  ],
  tabs: [['size', 'Sizes'], ['metal', 'Metal']],
  camera: { az: -118, el: 32 },
  side: 'Mark on the inside face',
  name: ({ reducingElbow: e }) => `${e.w2 > e.w1 ? 'Widening' : 'Reducing'} elbow ${+Number(e.angle).toFixed(1)}°`,
  fields(p, tab) {
    if (tab !== 'size') return metalTab(p, SHEET);
    return [
      heading('Openings'), size('reducingElbow.w1', 'Inlet width, throat to heel'), size('reducingElbow.w2', 'Outlet width'), size('reducingElbow.h', 'Depth, both ends'),
      heading('These sizes are'), choice('reducingElbow.sizeRef', SIZE_REF),
      heading('Bend'), size('reducingElbow.throat', 'Throat radius'), angle('reducingElbow.angle', 'Bend angle', { min: 1, max: 150 }),
    ];
  },
  dims({ params: { reducingElbow: e } }) {
    const r = e.throat, a = e.angle * DEG, z = -e.h / 2, at = (q) => [q * Math.cos(a), q * Math.sin(a), z], g = e.w1 * 0.1;
    return [
      { key: 'reducingElbow.w1', a: [r, -g, z], b: [r + e.w1, -g, z] },
      { key: 'reducingElbow.w2', a: at(r), b: at(r + e.w2) },
      { key: 'reducingElbow.h', a: [r + e.w1 + g, 0, -e.h / 2], b: [r + e.w1 + g, 0, e.h / 2] },
      { key: 'reducingElbow.throat', a: [0, 0, e.h / 2], b: [r * Math.cos(a / 2), r * Math.sin(a / 2), e.h / 2], sign: 'R ' },
    ];
  },
  build: buildReducingElbow,
  limits: ({ params: { reducingElbow: e } }) => ({ rectBend: e.throat / Math.max(e.w1, e.w2) + 0.5 }),
  cornerSeams: () => true,
  edges: () => joints({ end1: 'Inlet end', end2: 'Outlet end', seam: 'Corner seams' }),
  reportData({ data: d }) {
    return { cards: [card('Heel radius', d.heel, 'length', { accent: true }), card('Straight on the heel', d.straight), card('Heel wrapper length', d.lengths.heel), card('Throat wrapper length', d.lengths.throat)], sections: [] };
  },
};

export const rectY = {
  ...flatPart,
  id: 'rectY',
  title: 'Rectangular Y-branch',
  family: 'duct',
  keywords: ['tee', 'wye', 'splitter', 'breeches', 'bullhead', 'divided flow', 'hvac', 'branch'],
  defaults: RECT_Y,
  choices: { sizeRef: REFS },
  required: ['w', 'h', 'wl', 'wr', 'al', 'ar', 'rl', 'rr', 'start', 'end'],
  presets: [
    { id: 'rect-tee', title: 'Tee, both legs turn 90°', own: {} },
    { id: 'rect-y', title: 'Y-branch, 45° each way', own: { w: 700, wl: 450, wr: 450, al: 45, ar: 45, rl: 500, rr: 500, end: 150 } },
    { id: 'rect-side', title: 'Straight main, one side leg', own: { w: 900, wl: 600, al: 0, wr: 400, ar: 90, rr: 250 } },
  ],
  tabs: [['size', 'Main'], ['legs', 'Legs'], ['metal', 'Metal']],
  camera: { az: -62, el: 34 },
  side: 'Mark on the inside face',
  name: ({ rectY: y }) => (Number(y.al) === 90 && Number(y.ar) === 90 ? 'Rectangular tee' : 'Rectangular Y-branch'),
  fields(p, tab) {
    const y = p.rectY;
    if (tab === 'size') return [heading('Main opening'), size('rectY.w', 'Width'), size('rectY.h', 'Depth, all openings'), heading('These sizes are'), choice('rectY.sizeRef', SIZE_REF), heading('Straight parts'), size('rectY.start', 'At the main opening', { min: 0 }), size('rectY.end', 'At the outlets', { min: 0 })];
    if (tab === 'legs') {
      return [['Left leg', 'l'], ['Right leg', 'r']].flatMap(([name, k]) => [heading(name), size(`rectY.w${k}`, 'Width'), angle(`rectY.a${k}`, 'Turns by', { min: 0, max: 120 }), ...(Number(y[`a${k}`]) ? [size(`rectY.r${k}`, 'Throat radius')] : [])]);
    }
    return metalTab(p, SHEET);
  },
  dims({ params: { rectY: y } }) {
    const g = y.w * 0.1, z = -y.h / 2;
    const out = (s, r, w, a) => (q) => { const f = a * DEG; return [s * (-y.w / 2 - r + (r + q) * Math.cos(f) - y.end * Math.sin(f)), (r + q) * Math.sin(f) + y.end * Math.cos(f), z]; };
    const l = out(1, y.rl, y.wl, y.al), r = out(-1, y.rr, y.wr, y.ar);
    return [
      { key: 'rectY.w', a: [-y.w / 2, -y.start - g, z], b: [y.w / 2, -y.start - g, z] },
      { key: 'rectY.h', a: [y.w / 2 + g, -y.start, z], b: [y.w / 2 + g, -y.start, -z] },
      ...(y.al ? [{ key: 'rectY.wl', a: l(0), b: l(y.wl) }] : []), ...(y.ar ? [{ key: 'rectY.wr', a: r(0), b: r(y.wr) }] : []),
    ];
  },
  build: buildRectY,
  cornerSeams: () => true,
  edges: () => joints({ end1: 'Main opening', end2: 'Leg openings', seam: 'Corner seams' }),
  reportData({ data: d }) {
    return {
      cards: [
        card('Crotch above the main opening', d.notch, 'length', { accent: true, hint: 'Where the heel plates start side by side' }),
        card('Inside faces would meet at', d.crotch, 'length', { hint: 'Above the main opening' }),
        card('Leg area for each main area', (d.areas[1] + d.areas[2]) / d.areas[0], 'number', { dp: 2 }),
        ...Object.entries(d.lengths).map(([k, v]) => card(`${k} length`, v)),
      ],
      sections: [],
    };
  },
};

export const polyRound = {
  ...flatPart,
  id: 'polyRound',
  title: 'Polygon to round',
  family: 'round',
  keywords: ['octagon', 'hexagon', 'triangle', 'transition', 'steeple', 'pole base', 'chimney', 'hood', 'roof'],
  defaults: POLY_ROUND,
  choices: { sizeRef: REFS, split: [1, 2] },
  required: ['sides', 'flats', 'd', 'height', 'offX', 'offY'],
  presets: [
    { id: 'octagon-round', title: 'Octagon to round', own: {} },
    { id: 'hexagon-round', title: 'Hexagon to round, off centre', own: { sides: 6, offX: 100, split: 2 } },
  ],
  tabs: [['size', 'Sizes'], ['seam', 'Pieces'], ['metal', 'Metal']],
  camera: { az: -62, el: 24 },
  side: 'Mark on the outside face',
  name: ({ polyRound: q }) => `${{ 3: 'Triangle', 4: 'Square', 5: 'Pentagon', 6: 'Hexagon', 8: 'Octagon' }[q.sides] || `${q.sides}-sided`} to round`,
  fields(p, tab) {
    if (tab === 'size') {
      return [
        heading('Bottom'), whole('polyRound.sides', 'Number of sides', 3, 24), size('polyRound.flats', 'Size across the flats'),
        heading('Top'), size('polyRound.d', 'Diameter'), heading('These sizes are'), choice('polyRound.sizeRef', SIZE_REF),
        heading('Position'), size('polyRound.height', 'Height'), size('polyRound.offX', 'Shift sideways', { min: -1e5 }), size('polyRound.offY', 'Shift front to back', { min: -1e5 }),
      ];
    }
    if (tab === 'seam') return [heading('Make it in'), choice('polyRound.split', [[1, 'One piece'], [2, 'Two halves']])];
    return metalTab(p, SHEET);
  },
  dims({ params: { polyRound: q } }) {
    const F = q.flats / 2, r = q.d / 2, g = F * 1.3;
    return [
      { key: 'polyRound.flats', a: [g, -F, 0], b: [g, F, 0] },
      { key: 'polyRound.d', a: [q.offX - r, q.offY, q.height], b: [q.offX + r, q.offY, q.height], sign: 'Ø ' },
      { key: 'polyRound.height', a: [-g, -g, 0], b: [-g, -g, q.height], sign: 'H ' },
    ];
  },
  build: buildPolyRound,
  limits: (model) => ({ taper: taperOf(model) }),
  edges: () => joints({ end1: 'Polygon end', end2: 'Round end', seam: 'Seams' }),
  notes: () => ['FORM THE CORNERS BETWEEN THE MARKED LINES. THE TRIANGLES BETWEEN THEM STAY FLAT'],
  reportData({ data: d }) {
    return { cards: [card('Length of each side', d.side), card('Across the corners', d.corner), card('Round girth', d.girth)], sections: [] };
  },
};

const STYLES = [['ring', 'Round flange'], ['frame', 'Rectangular'], ['gusset', 'Gusset'], ['baffle', 'Baffle']];
export const plate = {
  ...flatPart,
  id: 'plate',
  title: 'Flat plate',
  family: 'plate',
  keywords: ['flange', 'blind', 'base plate', 'bolt holes', 'gusset', 'stiffener', 'bracket', 'baffle', 'segment', 'disc', 'frame'],
  defaults: PLATE_PART,
  choices: { style: STYLES.map(([v]) => v) },
  required: ['d', 'bore', 'bolts', 'pcd', 'hole', 'w', 'h', 'inW', 'inH', 'nx', 'ny', 'edge', 'a', 'b', 'toe', 'snipe', 'cut', 'qty'],
  presets: [
    { id: 'plate-ring', title: 'Round flange with bolt holes', own: {}, thickness: 10 },
    { id: 'plate-frame', title: 'Rectangular flange', own: { style: 'frame' }, thickness: 5 },
    { id: 'plate-base', title: 'Base plate, 4 holes', own: { style: 'frame', w: 250, h: 250, inW: 0, inH: 0, nx: 2, ny: 2, edge: 40, hole: 22 }, thickness: 16 },
    { id: 'plate-gusset', title: 'Gusset', own: { style: 'gusset', qty: 4 }, thickness: 10 },
    { id: 'plate-baffle', title: 'Baffle, segment cut', own: { style: 'baffle', d: 800 }, thickness: 6 },
  ],
  tabs: [['size', 'Sizes'], ['metal', 'Metal']],
  camera: { az: -62, el: 40 },
  side: 'Mark on either face',
  name: ({ plate: q }) => ({ ring: q.bore ? 'Ring flange' : 'Blank flange', frame: q.inW && q.inH ? 'Rectangular flange' : 'Base plate', gusset: 'Gusset', baffle: 'Baffle' }[q.style]),
  fields(p, tab) {
    if (tab !== 'size') return metalTab(p, PLATE);
    const q = p.plate, st = q.style;
    return [
      heading('Kind of plate'), choice('plate.style', STYLES, { columns: 2 }), heading('Sizes'),
      ...(st === 'ring' ? [size('plate.d', 'Outside diameter'), size('plate.bore', 'Bore', { min: 0 }), whole('plate.bolts', 'Bolt holes', 0, 200), ...(q.bolts ? [size('plate.pcd', 'Bolt circle diameter'), size('plate.hole', 'Hole diameter')] : [])]
        : st === 'frame' ? [size('plate.w', 'Outside width'), size('plate.h', 'Outside depth'), size('plate.inW', 'Opening width', { min: 0 }), size('plate.inH', 'Opening depth', { min: 0 }), whole('plate.nx', 'Holes along the width', 0, 100), whole('plate.ny', 'Holes along the depth', 0, 100), ...(q.nx || q.ny ? [size('plate.edge', 'Hole centre from the edge'), size('plate.hole', 'Hole diameter')] : [])]
          : st === 'gusset' ? [size('plate.a', 'Height'), size('plate.b', 'Width'), size('plate.toe', 'Toe', { min: 0 }), size('plate.snipe', 'Corner cut-off', { min: 0 })]
            : [size('plate.d', 'Outside diameter'), whole('plate.cut', 'Cut, percent of the diameter', 1, 99)]),
      heading('How many'), whole('plate.qty', 'Number off', 1, 9999),
    ];
  },
  dims({ params: { plate: q } }) {
    if (q.style === 'ring' || q.style === 'baffle') return [{ key: 'plate.d', a: [-q.d / 2, -q.d * 0.6, 0], b: [q.d / 2, -q.d * 0.6, 0], sign: 'Ø ' }, ...(q.style === 'ring' && q.bore ? [{ key: 'plate.bore', a: [-q.bore / 2, 0, 0], b: [q.bore / 2, 0, 0], sign: 'Ø ' }] : [])];
    if (q.style === 'frame') { const g = 0.1 * Math.max(q.w, q.h); return [{ key: 'plate.w', a: [-q.w / 2, -q.h / 2 - g, 0], b: [q.w / 2, -q.h / 2 - g, 0] }, { key: 'plate.h', a: [q.w / 2 + g, -q.h / 2, 0], b: [q.w / 2 + g, q.h / 2, 0] }]; }
    const g = 0.12 * Math.max(q.a, q.b);
    return [{ key: 'plate.b', a: [0, -g, 0], b: [q.b, -g, 0] }, { key: 'plate.a', a: [-g, 0, 0], b: [-g, q.a, 0] }];
  },
  build: buildPlate,
  edges: () => [],
  notes: ({ params: { plate: q } }, dev, { len }) => (q.style === 'ring' && Number(q.bolts) ? [`${q.bolts} HOLES DIA ${len(q.hole)} ON DIA ${len(q.pcd)}, STRADDLING THE CENTRE LINES`] : []),
  reportData({ data: d }) {
    return { cards: [card('Holes', d.holes, 'count'), ...(d.chord ? [card(d.height ? 'Length of the cut' : 'Between bolt holes, straight', d.chord, 'length', { accent: true })] : []), ...(d.height ? [card('Height left', d.height)] : [])], sections: [] };
  },
};
