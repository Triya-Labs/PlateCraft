/**
 * Part definitions: hood, plenum box, end cap and rainwater head.
 * @module parts/boxes
 */

import {
  buildHood, HOOD, buildPlenum, PLENUM, MAX_OPENINGS, buildCap, CAP, buildRainwater, RAINWATER,
} from '../core/shapes/boxes.js';
import { size, choice, list, heading, actions, SIZE_REF } from './fields.js';
import { flatPart, metalTab, joints, card, degrees, table, SHEET, YES_NO } from './shared.js';

const REFS = ['id', 'mean', 'od'];
const SHAPES = [['round', 'Round'], ['rect', 'Rectangular']];
const inside = { ...flatPart, side: 'Mark on the inside face' };
const FACES = [['front', 'Front'], ['right', 'Right'], ['back', 'Back'], ['left', 'Left'], ['top', 'Top'], ['bottom', 'Bottom']];

export const hood = {
  ...inside,
  id: 'hood',
  stiffen: () => true,
  title: 'Extract hood',
  family: 'duct',
  keywords: ['canopy', 'kitchen', 'fume', 'exhaust', 'cooker', 'welding', 'extraction', 'island'],
  defaults: HOOD,
  choices: { sizeRef: REFS, place: ['wall', 'centre'], shape: ['round', 'rect'] },
  required: ['w', 'd', 'height', 'lip', 'topW', 'topD', 'count', 'size', 'sizeD'],
  presets: [
    { id: 'hood-wall', title: 'Kitchen hood, against a wall', own: {}, thickness: 1 },
    { id: 'hood-island', title: 'Canopy hood, open all round', own: { w: 1200, d: 1200, topW: 400, topD: 400, place: 'centre', count: 1, size: 300, height: 550 }, thickness: 1 },
  ],
  tabs: [['size', 'Sizes'], ['out', 'Outlets'], ['metal', 'Metal']],
  camera: { az: -58, el: 24 },
  name: ({ hood: h }) => (h.place === 'wall' ? 'Wall hood' : 'Canopy hood'),

  fields(p, tab) {
    const h = p.hood;
    if (tab === 'size') {
      return [
        heading('Bottom opening'), size('hood.w', 'Width'), size('hood.d', 'Depth, front to back'), size('hood.lip', 'Upright lip', { min: 0 }),
        heading('Flat top'), size('hood.topW', 'Width'), size('hood.topD', 'Depth, front to back'), size('hood.height', 'Overall height'),
        heading('Back of the hood'), choice('hood.place', [['wall', 'Upright, on a wall'], ['centre', 'Slopes like the front']]),
        heading('These sizes are'), choice('hood.sizeRef', SIZE_REF),
      ];
    }
    if (tab === 'out') {
      return [
        heading('Outlets in the top'), choice('hood.count', [0, 1, 2, 3, 4].map((n) => [n, String(n)])),
        ...(h.count > 0 ? [choice('hood.shape', SHAPES), size('hood.size', h.shape === 'rect' ? 'Hole width' : 'Hole diameter'), ...(h.shape === 'rect' ? [size('hood.sizeD', 'Hole depth')] : [])] : []),
      ];
    }
    return metalTab(p, SHEET, h.lip > 0);
  },

  dims({ params: { hood: h } }) {
    const x = h.w / 2, y = h.d / 2, g = Math.max(h.w, h.d) * 0.12, back = h.place === 'wall' ? (h.d - h.topD) / 2 : 0;
    return [
      { key: 'hood.w', a: [-x, -y - g, 0], b: [x, -y - g, 0] }, { key: 'hood.d', a: [x + g, -y, 0], b: [x + g, y, 0] },
      { key: 'hood.height', a: [-x - g, -y - g, 0], b: [-x - g, -y - g, h.height], sign: 'H ' },
      { key: 'hood.topW', a: [-h.topW / 2, back - h.topD / 2, h.height + g / 2], b: [h.topW / 2, back - h.topD / 2, h.height + g / 2] },
    ];
  },
  build: buildHood,
  cornerSeams: () => true,
  edges: () => joints({ end1: 'Bottom edge', seam: 'Corner seams', corner: 'Edges welded to the top' }),

  reportData({ data: d }) {
    return {
      cards: [
        ...(d.count ? [card('Open area of the outlets', d.openArea, 'area', { accent: true }), card('Outlet spacing, centre to centre', d.pitch)] : []),
        degrees('Slope of the front, from level', (d.slopes.front * Math.PI) / 180), degrees('Slope of the back', (d.slopes.back * Math.PI) / 180), degrees('Slope of the ends', (d.slopes.ends * Math.PI) / 180),
      ],
      sections: [],
    };
  },
};

export const plenum = {
  ...inside,
  id: 'plenum',
  stiffen: () => true,
  title: 'Plenum box',
  family: 'duct',
  keywords: ['spigot', 'manifold', 'distribution', 'enclosure', 'air box', 'housing', 'hvac', 'openings'],
  defaults: PLENUM,
  choices: { sizeRef: REFS, open: ['none', 'top', 'bottom', 'front'], make: ['panels', 'wrap'], face: FACES.map(([f]) => f), shape: ['round', 'rect'] },
  required: ['w', 'd', 'h', 'openings'],
  presets: [
    { id: 'plenum-spigots', title: 'Plenum with round openings', own: {} },
    {
      id: 'plenum-wrap',
      title: 'Plenum, folded walls',
      own: {
        w: 600, d: 400, h: 300, make: 'wrap', open: 'bottom',
        openings: [{ face: 'top', shape: 'rect', w: 300, h: 200, x: 300, y: 200 }, { face: 'left', shape: 'round', w: 150, h: 150, x: 200, y: 150 }, { face: 'right', shape: 'round', w: 150, h: 150, x: 200, y: 150 }],
      },
    },
  ],
  tabs: [['size', 'Sizes'], ['open', 'Openings'], ['seam', 'Pieces'], ['metal', 'Metal']],
  camera: { az: -52, el: 26 },
  name: () => 'Plenum box',

  fields(p, tab) {
    const b = p.plenum, all = b.openings;
    if (tab === 'size') {
      return [heading('Box'), size('plenum.w', 'Width'), size('plenum.d', 'Depth, front to back'), size('plenum.h', 'Height'), heading('These sizes are'), choice('plenum.sizeRef', SIZE_REF)];
    }
    if (tab === 'open') {
      return [
        ...all.flatMap((o, i) => {
          const key = (k) => `plenum.openings.${i}.${k}`, flat = o.face === 'top' || o.face === 'bottom';
          return [
            heading(`Opening ${i + 1}`), list(key('face'), 'In the', FACES), choice(key('shape'), SHAPES),
            size(key('w'), o.shape === 'rect' ? 'Width' : 'Diameter'), ...(o.shape === 'rect' ? [size(key('h'), 'Height')] : []),
            size(key('x'), 'Centre from the left', { min: 0 }), size(key('y'), flat ? 'Centre from the front' : 'Centre from the bottom', { min: 0 }),
          ];
        }),
        heading(all.length ? 'Positions are from outside, looking at that side, on the sizes of the box' : 'No openings yet'),
        actions([
          ...(all.length < MAX_OPENINGS ? [['Add an opening', (q) => { const s = q.plenum; s.openings.push({ ...(s.openings.at(-1) || PLENUM.openings[0]) }); }]] : []),
          ...(all.length ? [['Remove the last', (q) => { q.plenum.openings.pop(); }]] : []),
        ]),
      ];
    }
    if (tab === 'seam') {
      return [
        heading('Open side'), choice('plenum.open', [['none', 'None'], ['top', 'Top'], ['bottom', 'Bottom'], ['front', 'Front']]),
        heading('Make the walls'), choice('plenum.make', [['panels', 'Separate'], ['wrap', 'Folded in one']]),
      ];
    }
    return metalTab(p, SHEET, b.make === 'wrap');
  },

  dims({ params: { plenum: b } }) {
    const x = b.w / 2, y = b.d / 2, g = Math.max(b.w, b.d) * 0.13;
    return [
      { key: 'plenum.w', a: [-x, -y - g, 0], b: [x, -y - g, 0] }, { key: 'plenum.d', a: [x + g, -y, 0], b: [x + g, y, 0] },
      { key: 'plenum.h', a: [-x - g, -y - g, 0], b: [-x - g, -y - g, b.h], sign: 'H ' },
    ];
  },
  build: buildPlenum,
  cornerSeams: () => true,
  edges: ({ plenum: b }) => joints({ ...(b.open === 'none' ? {} : b.open === 'top' ? { end2: 'Open edges' } : { end1: 'Open edges' }), seam: 'Upright corner seams', corner: 'Edges welded to the top and bottom' }),

  reportData({ data: d, params: { plenum: b } }) {
    return {
      cards: [card('Volume inside', d.volume, 'volume', { accent: true }), card('Open area of the openings', d.openArea, 'area'), card('Openings', d.openings, 'count')],
      sections: d.openings ? [table('Openings', [['No.', 'count'], ['Side', 'text'], ['Size', 'length'], ['Height', 'length'], ['From the left', 'length'], ['From the bottom or front', 'length']],
        b.openings.map((o, i) => [i + 1, o.face, o.w, o.shape === 'rect' ? o.h : o.w, o.x, o.y]))] : [],
    };
  },
};

export const cap = {
  ...flatPart,
  id: 'cap',
  title: 'End cap',
  family: 'duct',
  keywords: ['blank', 'blanking', 'cover', 'closure', 'lid', 'stop end', 'round', 'oval'],
  defaults: CAP,
  choices: { shape: ['rect', 'round', 'oval'], sizeRef: REFS },
  required: ['w', 'h', 'dia', 'depth'],
  presets: [
    { id: 'cap-rect', title: 'End cap, rectangular', own: {} },
    { id: 'cap-round', title: 'End cap, round', own: { shape: 'round' } },
    { id: 'cap-oval', title: 'End cap, flat oval', own: { shape: 'oval', w: 600, h: 250 } },
  ],
  tabs: [['size', 'Sizes'], ['metal', 'Metal']],
  camera: { az: -58, el: 34 },
  side: 'Mark on the face shown',
  name: ({ cap: c }) => `End cap, ${{ round: 'round', oval: 'flat oval' }[c.shape] || 'rectangular'}`,

  fields(p, tab) {
    const c = p.cap;
    if (tab === 'size') {
      return [
        heading('Shape'), choice('cap.shape', [['rect', 'Rectangular'], ['round', 'Round'], ['oval', 'Flat oval']]),
        heading('Size of the cap'), ...(c.shape === 'round' ? [size('cap.dia', 'Diameter')] : [size('cap.w', 'Width'), size('cap.h', 'Height')]),
        size('cap.depth', 'Depth of the rim, inside', { min: c.shape === 'rect' ? 1 : 0 }),
        heading('These sizes are'), choice('cap.sizeRef', SIZE_REF),
      ];
    }
    return metalTab(p, SHEET, c.shape === 'rect');
  },

  dims({ params: { cap: c } }) {
    const w = c.shape === 'round' ? c.dia : c.w, h = c.shape === 'round' ? c.dia : c.h, g = Math.max(w, h) * 0.13;
    return c.shape === 'round' ? [{ key: 'cap.dia', a: [-w / 2, -h / 2 - g, 0], b: [w / 2, -h / 2 - g, 0], sign: 'Ø ' }]
      : [{ key: 'cap.w', a: [-w / 2, -h / 2 - g, 0], b: [w / 2, -h / 2 - g, 0] }, { key: 'cap.h', a: [w / 2 + g, -h / 2, 0], b: [w / 2 + g, h / 2, 0] }];
  },
  build: buildCap,
  cornerSeams: ({ cap: c }) => c.shape === 'rect',
  edges: ({ cap: c }) => joints({ end2: 'Open edge of the rim', seam: c.shape === 'rect' ? 'Corners' : 'Rim seam', ...(c.shape === 'rect' ? {} : { joint: 'Rim to end plate' }) }),
  notes: ({ params: { cap: c } }) => (c.shape === 'rect' ? [] : ['THE END PLATE COVERS THE END OF THE RIM AND IS FLUSH WITH ITS OUTSIDE']),
  reportData: ({ data: d }) => ({ cards: [card('Inside width', d.w), card('Inside height', d.h), card('Depth inside', d.depth), card('Length of the rim', d.girth)], sections: [] }),
};

export const rainwater = {
  ...inside,
  id: 'rainwater',
  title: 'Rainwater head',
  family: 'roof',
  keywords: ['hopper head', 'conductor head', 'leader head', 'gutter', 'downpipe', 'downspout', 'scupper'],
  defaults: RAINWATER,
  choices: { sizeRef: REFS, outlet: ['rect', 'round'], overflow: ['yes', 'no'] },
  required: ['w', 'd', 'box', 'taper', 'outW', 'outD', 'collar', 'back', 'hole', 'slotW', 'slotH', 'slotUp'],
  presets: [
    { id: 'rainwater-rect', title: 'Rainwater head, square outlet', own: {} },
    { id: 'rainwater-round', title: 'Rainwater head, round outlet', own: { outlet: 'round', outW: 130, outD: 130, hole: 104 } },
  ],
  tabs: [['size', 'Sizes'], ['out', 'Outlet'], ['metal', 'Metal']],
  camera: { az: -56, el: 26 },
  name: () => 'Rainwater head',

  fields(p, tab) {
    const r = p.rainwater;
    if (tab === 'size') {
      return [
        heading('Box'), size('rainwater.w', 'Width'), size('rainwater.d', 'Depth from the wall'), size('rainwater.box', 'Height of the upright part'), size('rainwater.taper', 'Height of the sloping part'),
        size('rainwater.back', 'Fixing strip above the back', { min: 0 }), heading('These sizes are'), choice('rainwater.sizeRef', SIZE_REF),
      ];
    }
    if (tab === 'out') {
      return [
        heading('Outlet'), choice('rainwater.outlet', [['rect', 'Rectangular collar'], ['round', 'Round hole']]),
        size('rainwater.outW', r.outlet === 'round' ? 'Flat bottom, width' : 'Outlet width'), size('rainwater.outD', r.outlet === 'round' ? 'Flat bottom, depth' : 'Outlet depth'),
        r.outlet === 'round' ? size('rainwater.hole', 'Hole diameter') : size('rainwater.collar', 'Collar length', { min: 0 }),
        heading('Overflow in the front'), choice('rainwater.overflow', YES_NO),
        ...(r.overflow === 'yes' ? [size('rainwater.slotW', 'Overflow width'), size('rainwater.slotH', 'Overflow height'), size('rainwater.slotUp', 'Its lower edge, above the slope')] : []),
      ];
    }
    return metalTab(p, SHEET, true);
  },

  dims({ params: { rainwater: r }, data }) {
    const x = r.w / 2, y = r.d / 2, g = Math.max(r.w, r.d) * 0.15, H = data.height ?? r.box + r.taper;
    return [
      { key: 'rainwater.w', a: [-x, -y - g, H], b: [x, -y - g, H] }, { key: 'rainwater.d', a: [x + g, -y, H], b: [x + g, y, H] },
      { key: 'rainwater.box', a: [-x - g, -y - g, H - r.box], b: [-x - g, -y - g, H], sign: 'H ' }, { key: 'rainwater.taper', a: [-x - g, -y - g, H - r.box - r.taper], b: [-x - g, -y - g, H - r.box], sign: 'H ' },
    ];
  },
  build: buildRainwater,
  cornerSeams: () => true,
  edges: ({ rainwater: r }) => joints({ end1: 'Outlet end', end2: 'Top edge', seam: 'Corner seams', ...(r.outlet === 'round' ? { corner: 'Edges welded to the bottom' } : {}) }),

  reportData({ data: d }) {
    return {
      cards: [
        card('Outlet area', d.outArea, 'area', { accent: true }), ...(d.overflow ? [card('Overflow area', d.overflow, 'area')] : []),
        card('Height without the fixing strip', d.height), card('Volume', d.volume, 'volume'), degrees('Shallowest slope, from level', d.slope),
      ],
      sections: [],
    };
  },
};
