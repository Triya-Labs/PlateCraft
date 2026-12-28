/**
 * The catalogue as a fabricator looks for it: families of shapes, a plain name
 * for every ready-made arrangement, and the words other trades use for them.
 *
 * New shapes list their examples on their own definition, under `presets`. The
 * transitions and mitre bends are in core/presets.js, with one line here.
 *
 * @module parts/catalogue
 */

import { ALL_PRESETS, SHAPE_PRESETS } from '../core/presets.js';

export const FAMILIES = [
  { id: 'round', name: 'Square to round', words: 'hvac duct fume hood dust extraction chimney' },
  { id: 'reducer', name: 'Reducers and offsets', words: 'hvac duct hopper chute plenum rectangular' },
  { id: 'bend', name: 'Miter bends', words: 'mitre elbow lobster back pipe pipeline exhaust segment penstock' },
  { id: 'duct', name: 'Ducts and elbows', words: 'hvac rectangular ventilation casing chute' },
  { id: 'hopper', name: 'Hoppers', words: 'bulk handling dust collection farming silo bin' },
  { id: 'folded', name: 'Folded profiles and trays', words: 'press brake sheet metal bracket enclosure cabinet roofing' },
  { id: 'junction', name: 'Branches and Y-pieces', words: 'pipe piping process structure handrail exhaust' },
  { id: 'cone', name: 'Cones and round work', words: 'silo tank funnel cyclone reducer pipe' },
  { id: 'cladding', name: 'Insulation cladding', words: 'lagging jacket insulation pipe plant marine hvac' },
  { id: 'roof', name: 'Roofing and flashing', words: 'roof chimney gutter rainwater weather' },
  { id: 'plate', name: 'Flanges and plates', words: 'flat plate cnc plasma laser structure bracket' },
  { id: 'oval', name: 'Oval and ellipse', words: 'spiral duct exhaust tank' },
];

const NAMES = {
  'rc-concentric': ['round', 'Rect to round, centred'],
  'rc-offset': ['round', 'Rect to round, offset'],
  'rc-radius': ['round', 'Rounded corners to round'],
  'rc-incline': ['round', 'Rect to round, sloping top'],
  'square-round': ['round', 'Square to round'],
  'square-round-tilt': ['round', 'Square to round, tilted 30°'],
  'round-rect': ['round', 'Round to rect'],
  'rr-straight': ['reducer', 'Straight reducer'],
  'rr-offset': ['reducer', 'Offset reducer'],
  'flat-bottom': ['reducer', 'Flat bottom'],
  'rr-incline': ['reducer', 'Sloping top'],
  'rr-twist': ['reducer', 'Turned 45°'],
  'rrad-rect': ['reducer', 'Rounded corners to square'],
  'rrad-rect-incline': ['reducer', 'Rounded corners, sloping top'],
  'rr-rounded-both': ['reducer', 'Rounded corners both ends'],
  'miter-90-4': ['bend', 'Round 90°, 4 pieces'],
  'miter-90-5': ['bend', 'Round 90°, 5 pieces'],
  'miter-90-6': ['bend', 'Round 90°, 6 pieces'],
  'miter-45-3': ['bend', 'Round 45°, 3 pieces'],
  'miter-wrap-template': ['bend', 'Wrap template for pipe'],
  'miter-rect-90-5': ['bend', 'Rectangular 90°, 5 pieces'],
  'miter-rect-panels': ['bend', 'Rectangular, loose panels'],
  'miter-rect-radius': ['bend', 'Rounded corners 60°'],
  'round-round': ['cone', 'Cone reducer'],
  'round-round-ecc': ['cone', 'Cone, flat on one side'],
  'rect-oval': ['oval', 'Rect to flat oval'],
  'round-oval': ['oval', 'Round to flat oval'],
  'rect-ellipse': ['oval', 'Rect to ellipse'],
};

function entry(id, family, name, words) {
  const f = FAMILIES.find((x) => x.id === family);
  return { id, family, name, search: `${name} ${words} ${f.name} ${f.words}`.toLowerCase() };
}

export const CATALOGUE = [
  ...ALL_PRESETS.map((p) => {
    const [family, name] = NAMES[p.id] || ['reducer', p.title];
    return entry(p.id, family, name, `${p.title} ${p.note}`);
  }),
  ...SHAPE_PRESETS.map((p) => entry(p.id, p.part.family, p.title, `${p.part.title} ${p.part.keywords.join(' ')}`)),
];

/** Entries whose name or use contains every word typed. */
export function searchCatalogue(query, family = '') {
  const words = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  return CATALOGUE.filter((c) => (!family || c.family === family) && words.every((w) => c.search.includes(w)));
}
