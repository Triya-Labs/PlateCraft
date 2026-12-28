/**
 * Part definitions: rectangular elbows, with a rolled throat or a square one.
 * @module parts/elbow
 */

import { buildElbow, buildSquareElbow, ELBOW, SQUARE_ELBOW } from '../core/shapes/cheeks.js';
import { size, angle, choice, heading, actions, SIZE_REF } from './fields.js';
import { measureBox, flatPart, metalTab, joints, card, degrees, table, SHEET, YES_NO } from './shared.js';

const rad = (d) => (d * Math.PI) / 180;
const seams = joints({ end1: 'Inlet end', end2: 'Outlet end', seam: 'Cheek seams' });

export const elbow = {
  ...flatPart,
  id: 'elbow',
  title: 'Radius elbow',
  family: 'duct',
  keywords: ['bend', 'rectangular', 'hvac', 'duct', 'curved', 'sweep'],
  defaults: ELBOW,
  measure: ({ data: d, params }) => measureBox(params, [[d.w, d.h], [d.w, d.h]], d.centre * d.angle + Number(params.elbow.end1) + Number(params.elbow.end2)),
  choices: { sizeRef: ['id', 'mean', 'od'] },
  required: ['w', 'h', 'throat', 'angle', 'end1', 'end2'],
  presets: [
    { id: 'elbow-90', title: 'Radius elbow 90°', own: { w: 600, h: 400, throat: 600 } },
    { id: 'elbow-45', title: 'Radius elbow 45°', own: { w: 500, h: 300, throat: 500, angle: 45, end1: 50, end2: 50 } },
  ],
  tabs: [['size', 'Sizes'], ['metal', 'Metal']],
  camera: { az: -60, el: 50 },
  side: 'Mark on the inside face',
  name: ({ elbow: e }) => `Radius elbow ${+e.angle.toFixed(1)}°`,

  fields(p, tab) {
    if (tab !== 'size') return metalTab(p, SHEET);
    return [
      heading('Opening'), size('elbow.w', 'Width, throat to heel'), size('elbow.h', 'Depth'),
      heading('These sizes are'), choice('elbow.sizeRef', SIZE_REF),
      heading('Bend'), angle('elbow.angle', 'Bend angle', { min: 1, max: 180 }), size('elbow.throat', 'Throat radius'),
      actions([0.5, 1].map((k) => [k === 1 ? 'Throat = width' : 'Throat = half width', (q) => { q.elbow.throat = q.elbow.w * k; }])),
      heading('Extra straight'), size('elbow.end1', 'Inlet', { min: 0 }), size('elbow.end2', 'Outlet', { min: 0 }),
    ];
  },
  dims({ params: { elbow: e } }) {
    const z = e.h / 2, a = rad(e.angle), mid = a / 2, R = e.throat + e.w;
    return [
      { key: 'elbow.w', a: [e.throat, -e.end1 - e.w * 0.12, z], b: [R, -e.end1 - e.w * 0.12, z] },
      { key: 'elbow.h', a: [R * 1.05, -e.end1, -z], b: [R * 1.05, -e.end1, z] },
      { key: 'elbow.throat', a: [0, 0, z], b: [e.throat * Math.cos(mid), e.throat * Math.sin(mid), z], sign: 'R ' },
      { key: 'elbow.angle', a: [e.throat * 0.5, 0, z], b: [e.throat * 0.5 * Math.cos(a), e.throat * 0.5 * Math.sin(a), z], at: [0, 0, z] },
    ];
  },
  build: buildElbow,
  limits: ({ data: d }) => ({ rectBend: d.ratio }),
  cornerSeams: () => true,
  edges: () => seams,

  reportData({ data: d }) {
    return {
      cards: [
        card('Heel radius', d.heel, 'length', { accent: true, hint: 'Inside face' }), card('Throat radius', d.throat, 'length', { accent: true, hint: 'Inside face' }),
        card('Heel plate length', d.lengths.heel), card('Throat plate length', d.lengths.throat),
        card('Centre-line radius', d.centre), card('Radius ÷ width', d.ratio, 'number', { dp: 2 }),
      ],
      sections: [],
    };
  },
};

export const squareElbow = {
  ...flatPart,
  id: 'squareElbow',
  title: 'Square-throat elbow',
  family: 'duct',
  keywords: ['bend', 'rectangular', 'hvac', 'duct', 'turning vanes', 'mitre', 'square'],
  defaults: SQUARE_ELBOW,
  /** The centre lines run to the corner where they cross. */
  measure: ({ data: d, params }) => measureBox(params, [[d.w, d.h], [d.w, d.h]], d.w * Math.tan(d.angle / 2) + Number(params.squareElbow.end1) + Number(params.squareElbow.end2)),
  choices: { sizeRef: ['id', 'mean', 'od'], heel: ['square', 'radius'], vanes: ['yes', 'no'] },
  required: ['w', 'h', 'angle', 'end1', 'end2', 'heelRadius', 'vaneRadius', 'vaneGap', 'vaneEdge'],
  presets: [
    { id: 'square-elbow-vanes', title: 'Square elbow with vanes', own: { w: 600, h: 400 } },
    { id: 'square-elbow-radius', title: 'Square throat, radius heel', own: { w: 500, h: 300, heel: 'radius', heelRadius: 400, vanes: 'no' } },
  ],
  tabs: [['size', 'Sizes'], ['vanes', 'Vanes'], ['metal', 'Metal']],
  camera: { az: -60, el: 50 },
  side: 'Mark on the inside face',
  name: ({ squareElbow: e }) => `Square-throat elbow ${+e.angle.toFixed(1)}°`,

  fields(p, tab) {
    const e = p.squareElbow;
    if (tab === 'size') {
      return [
        heading('Opening'), size('squareElbow.w', 'Width, throat to heel'), size('squareElbow.h', 'Depth'),
        heading('These sizes are'), choice('squareElbow.sizeRef', SIZE_REF),
        heading('Bend'), angle('squareElbow.angle', 'Bend angle', { min: 1, max: 150 }),
        size('squareElbow.end1', 'Throat length, inlet', { min: 0 }), size('squareElbow.end2', 'Throat length, outlet', { min: 0 }),
        heading('Heel'), choice('squareElbow.heel', [['square', 'Square'], ['radius', 'Rounded']]),
        ...(e.heel === 'radius' ? [size('squareElbow.heelRadius', 'Heel radius')] : []),
      ];
    }
    if (tab === 'vanes') {
      return [
        heading('Turning vanes'), choice('squareElbow.vanes', YES_NO),
        ...(e.vanes === 'yes' ? [
          size('squareElbow.vaneRadius', 'Vane radius'), size('squareElbow.vaneGap', 'Largest spacing'),
          size('squareElbow.vaneEdge', 'Straight edge after the curve', { min: 0 }),
        ] : []),
      ];
    }
    return metalTab(p, SHEET, true);
  },
  dims({ params: { squareElbow: e } }) {
    const z = e.h / 2, a = rad(e.angle), out = -Math.sin(a), up = Math.cos(a);
    return [
      { key: 'squareElbow.w', a: [0, -e.end1 - e.w * 0.12, z], b: [e.w, -e.end1 - e.w * 0.12, z] },
      { key: 'squareElbow.h', a: [e.w * 1.08, -e.end1, -z], b: [e.w * 1.08, -e.end1, z] },
      ...(e.end1 ? [{ key: 'squareElbow.end1', a: [-e.w * 0.08, -e.end1, z], b: [-e.w * 0.08, 0, z] }] : []),
      ...(e.end2 ? [{ key: 'squareElbow.end2', a: [-up * e.w * 0.08, out * e.w * 0.08, z], b: [out * e.end2 - up * e.w * 0.08, up * e.end2 + out * e.w * 0.08, z] }] : []),
    ];
  },
  build: buildSquareElbow,
  cornerSeams: () => true,
  edges: () => seams,

  reportData({ data: d }) {
    const v = d.vane;
    return {
      cards: [
        card('Heel plate length', d.lengths.heel, 'length', { accent: true }),
        ...(d.lengths.throat ? [card('Throat plate length', d.lengths.throat)] : []),
        card('Corner to corner', d.diagonal), degrees('Bend', d.angle),
        ...(v ? [card('Vanes', v.count, 'count'), card('Vane spacing', v.gap, 'length', { hint: 'On the line from throat to heel' }), card('Vane blank length', v.length)] : []),
      ],
      sections: v ? [table('Vane positions', [['Vane', 'text'], ['From the throat corner', 'length']],
        Array.from({ length: v.count }, (_, i) => [`V${i + 1}`, v.gap * (i + 1)]), 'Along the line from the throat corner to the square heel corner.')] : [],
    };
  },
};
