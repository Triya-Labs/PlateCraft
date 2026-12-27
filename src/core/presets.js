/**
 * The geometry catalogue.
 *
 * Entries 1-8 reproduce the shop-drawing catalogue the app was specified from
 * (rect↔rect and rect↔round, square or radiused corners, concentric, offset and
 * inclined). The rest are the combinations that fall out of the same engine and
 * come up just as often on site.
 *
 * @module core/presets
 */

import { defaultParams } from './model.js';
import { defaultMiterParams } from './miter.js';
import { DEFAULT_K } from './bend.js';
import { PARTS } from '../parts/index.js';

const rect = (x, y, r = 0) => ({ kind: 'rect', x, y, radius: [r, r, r, r] });
const rrect = (x, y, r) => ({ kind: 'rect', x, y, radius: Array.isArray(r) ? r : [r, r, r, r] });
const circle = (d) => ({ kind: 'circle', d });
const oval = (x, y) => ({ kind: 'obround', x, y });
const ellipse = (dx, dy) => ({ kind: 'ellipse', dx, dy });

/** @type {{id:string,title:string,group:string,note:string,params:object}[]} */
export const PRESETS = [
  {
    id: 'rr-straight',
    title: 'Rect → Rect, straight',
    group: 'Catalogue',
    note: 'Square-corner transition, both openings parallel. Offsets dtX/dtY shift the small end; set dtY = −(Y1−Y2)/2 for flat-on-bottom.',
    params: { base: rect(1200, 1000), top: rect(500, 800), height: 600, offsetX: 0, offsetY: 0 },
  },
  {
    id: 'rr-offset',
    title: 'Rect → Rect, offset',
    group: 'Catalogue',
    note: 'Eccentric square-corner transition — the classic riser offset.',
    params: { base: rect(1200, 1000), top: rect(500, 800), height: 600, offsetX: 250, offsetY: -100 },
  },
  {
    id: 'rr-incline',
    title: 'Rect → Rect, inclined top',
    group: 'Catalogue',
    note: 'Top opening tilted by angle A — used where the piece meets a sloping run. X2/Y2 are true sizes in the tilted plane.',
    params: { base: rect(1200, 1000), top: rect(600, 800), height: 700, tiltAngle: 20, tiltAzimuth: 0, offsetX: 100 },
  },
  {
    id: 'rc-concentric',
    title: 'Rect → Round, concentric',
    group: 'Catalogue',
    note: 'Square-to-round on centre. Two-piece pattern with seams on the east and west side centres.',
    params: { base: rect(1200, 1000), top: circle(800), height: 600, pieces: 2, divisions: 16 },
  },
  {
    id: 'rc-radius',
    title: 'Radiused rect → Round',
    group: 'Catalogue',
    note: 'Base corners radiused R1 — smoother airflow and no sharp gore apex. Four-piece pattern.',
    params: { base: rrect(1200, 1000, 150), top: circle(800), height: 600, pieces: 4, divisions: 16 },
  },
  {
    id: 'rc-offset',
    title: 'Rect → Round, offset',
    group: 'Catalogue',
    note: 'Eccentric square-to-round with dtX/dtY. Three seam positions keep each piece inside sheet width.',
    params: { base: rect(1200, 1000), top: circle(700), height: 650, offsetX: 200, offsetY: -120, pieces: 2, divisions: 16 },
  },
  {
    id: 'rc-incline',
    title: 'Rect → Round, inclined',
    group: 'Catalogue',
    note: 'Round end tilted by A and offset — the takeoff-to-sloping-riser piece.',
    params: { base: rect(1200, 1000), top: circle(700), height: 700, tiltAngle: 25, tiltAzimuth: 0, offsetX: 150, pieces: 2, divisions: 16 },
  },
  {
    id: 'rrad-rect',
    title: 'Radiused rect → Rect',
    group: 'Catalogue',
    note: 'Different corner radii on the base (R1 on the leading corners, R3 trailing) reducing into a square-corner outlet.',
    params: { base: rrect(1200, 1000, [200, 200, 120, 120]), top: rect(600, 500), height: 600, offsetX: 120, offsetY: -80, divisions: 16 },
  },
  {
    id: 'rrad-rect-incline',
    title: 'Radiused rect → Rect, inclined',
    group: 'Catalogue',
    note: 'Radiused base, tilted and offset outlet — the hardest of the catalogue set and a good check that the pattern still closes.',
    params: { base: rrect(1200, 1000, 180), top: rect(600, 500), height: 700, tiltAngle: 18, offsetX: 150, offsetY: -60, divisions: 16 },
  },

  {
    id: 'round-round',
    title: 'Round → Round reducer',
    group: 'Round work',
    note: 'Concentric cone frustum. Developed by triangulation, so it stays exact when you offset it.',
    params: { base: circle(1000), top: circle(600), height: 700, divisions: 24 },
  },
  {
    id: 'round-round-ecc',
    title: 'Round → Round, eccentric',
    group: 'Round work',
    note: 'Oblique cone — flat on one side. dtX/dtY set the offset.',
    params: { base: circle(1000), top: circle(600), height: 700, offsetX: 200, divisions: 24 },
  },
  {
    id: 'round-rect',
    title: 'Round → Rect (round at base)',
    group: 'Round work',
    note: 'Same surface the other way up: round inlet into a rectangular plenum.',
    params: { base: circle(900), top: rect(1200, 700), height: 550, pieces: 2, divisions: 16 },
  },
  {
    id: 'square-round',
    title: 'Square → Round',
    group: 'Round work',
    note: 'Equal-sided base — the textbook square-to-round, four identical gores.',
    params: { base: rect(900, 900), top: circle(700), height: 550, pieces: 4, divisions: 16 },
  },
  {
    id: 'rect-oval',
    title: 'Rect → Flat oval',
    group: 'Oval work',
    note: 'Flat-oval outlet for tight ceiling voids.',
    params: { base: rect(1200, 800), top: oval(900, 400), height: 600, pieces: 2, divisions: 16 },
  },
  {
    id: 'round-oval',
    title: 'Round → Flat oval',
    group: 'Oval work',
    note: 'Spiral pipe into flat oval — both ends curved, so every element is a gore.',
    params: { base: circle(800), top: oval(1000, 400), height: 500, pieces: 2, divisions: 20 },
  },
  {
    id: 'rect-ellipse',
    title: 'Rect → Ellipse',
    group: 'Oval work',
    note: 'Elliptical outlet, sampled at equal arc length so the facets stay even.',
    params: { base: rect(1100, 900), top: ellipse(900, 500), height: 600, pieces: 2, divisions: 20 },
  },
  {
    id: 'rr-rounded-both',
    title: 'Radiused rect → Radiused rect',
    group: 'Extras',
    note: 'Radiused corners at both ends — common on kitchen and fume hood collars.',
    params: { base: rrect(1200, 1000, 150), top: rrect(600, 500, 80), height: 600, divisions: 16 },
  },
  {
    id: 'rr-twist',
    title: 'Rect → Rect, rotated 45°',
    group: 'Extras',
    note: 'Outlet rotated in its own plane. The pattern twists but every edge is still a true length.',
    params: { base: rect(1000, 1000), top: rect(700, 700), height: 700, topRotation: 45, divisions: 16 },
  },
  {
    id: 'flat-bottom',
    title: 'Rect → Rect, flat on bottom',
    group: 'Extras',
    note: 'Bottom faces flush — dtY set to −(Y1−Y2)/2 automatically.',
    params: { base: rect(1200, 1000), top: rect(600, 600), height: 600, offsetY: -200 },
  },
  {
    id: 'square-round-tilt',
    title: 'Square → Round, tilted 30°',
    group: 'Extras',
    note: 'Steep tilt with a round outlet — a stress test for the development and the overlap check.',
    params: { base: rect(1000, 1000), top: circle(600), height: 800, tiltAngle: 30, tiltAzimuth: 45, pieces: 2, divisions: 20 },
  },
];

/**
 * Miter bends. Pipe sizes are ASME B36.10M ODs with standard wall; duct
 * sizes are inside dimensions.
 */
const pipe = (d, t, radius, angle, pieces, extra = {}) => ({
  mode: 'miter', thickness: t,
  miter: { section: 'circle', d, sizeRef: 'od', radius, angle, pieces, ...extra },
});
const duct = (w, h, radius, angle, pieces, extra = {}) => ({
  mode: 'miter', thickness: 1.0,
  miter: { section: 'rect', w, h, sizeRef: 'id', radius, angle, pieces, divisions: 16, ...extra },
});

export const MITER_PRESETS = [
  {
    id: 'miter-90-4',
    title: 'Round miter 90°, 4 pieces',
    group: 'Miter bends',
    note: 'NPS 36 (OD 914), R = 1.5D. Three joints cut at 15° — the common large-bore choice.',
    params: pipe(914, 9.53, 1371, 90, 4),
  },
  {
    id: 'miter-90-5',
    title: 'Round miter 90°, 5 pieces',
    group: 'Miter bends',
    note: 'NPS 24 (OD 610), R = 1.5D. Four joints at 11.25°, seam on the neutral axis.',
    params: pipe(610, 9.53, 915, 90, 5),
  },
  {
    id: 'miter-90-6',
    title: 'Round miter 90°, 6 pieces',
    group: 'Miter bends',
    note: 'NPS 48 (OD 1219), R = 1.5D. Five joints at 9° — smoothest flow of the three.',
    params: pipe(1219, 12.7, 1829, 90, 6),
  },
  {
    id: 'miter-45-3',
    title: 'Round miter 45°, 3 pieces',
    group: 'Miter bends',
    note: 'NPS 20 (OD 508), R = 1.5D, with 100 mm straight tangents for fit-up.',
    params: pipe(508, 9.53, 762, 45, 3, { tangent: 100 }),
  },
  {
    id: 'miter-wrap-template',
    title: 'Wrap-around template on OD',
    group: 'Miter bends',
    note: 'NPS 30 (OD 762), 5 pieces — pattern on the outside surface for marking existing pipe, 24 ordinates.',
    params: pipe(762, 9.53, 1143, 90, 5, { surface: 'outside', divisions: 24, seam: 'throat' }),
  },
  {
    id: 'miter-rect-90-5',
    title: 'Rectangular miter 90°, 5 pieces',
    group: 'Miter bends',
    note: 'Duct 800 × 500 (W in the bend plane), R = 800. One wrapped blank per piece, Pittsburgh seam on a corner.',
    params: duct(800, 500, 800, 90, 5, { seam: 'corner' }),
  },
  {
    id: 'miter-rect-panels',
    title: 'Rectangular miter, panels',
    group: 'Miter bends',
    note: 'Duct 1000 × 600, 4 pieces, cut as separate heel, throat and cheek panels — trapezoid cheeks, rectangular wrappers.',
    params: duct(1000, 600, 1000, 90, 4, { rectSplit: 'panels' }),
  },
  {
    id: 'miter-rect-radius',
    title: 'Radiused rect miter 60°, 4 pieces',
    group: 'Miter bends',
    note: 'Duct 900 × 450 with R100 corners, 60° turn. The rolled corners are carried round in one blank.',
    params: duct(900, 450, 900, 60, 4, { r: 100, seam: 'throat' }),
  },
];

/** Ready-made examples of the shapes that keep them on their own definition. */
export const SHAPE_PRESETS = PARTS.flatMap((part) => (part.presets || []).map((p) => ({ ...p, part })));

/** Full parameters of a flat-part shape: its defaults, then what the example changes. */
function shapeParams(part, { own = {}, thickness = 0.8 } = {}) {
  return {
    mode: part.id, [part.id]: { ...part.defaults, ...own },
    thickness, density: 7850, allowance: 0, bend: { radius: Math.max(1, thickness), k: DEFAULT_K },
  };
}

/** Full parameter set for a preset id. */
export function presetParams(id) {
  const mp = MITER_PRESETS.find((x) => x.id === id);
  if (mp) return { ...defaultParams(), ...mp.params, miter: { ...defaultMiterParams(), ...mp.params.miter } };
  const shape = SHAPE_PRESETS.find((x) => x.id === id);
  if (shape) return shapeParams(shape.part, shape);
  const p = PRESETS.find((x) => x.id === id);
  if (!p) return defaultParams();
  return { ...defaultParams(), ...p.params };
}

/** Transitions and mitre bends, which the first screens list by group. */
export const ALL_PRESETS = [...PRESETS, ...MITER_PRESETS];

export const PRESET_GROUPS = [...new Set(ALL_PRESETS.map((p) => p.group))];
