/**
 * Part definitions: tank courses, tapered bend, dished end, insulation
 * cladding and screw flight.
 * @module parts/revolve
 */

import { buildCourses, COURSES, buildTaperBend, TAPER_BEND, buildDome, DOME, buildCladding, CLADDING, buildFlight, FLIGHT } from '../core/shapes/revolve.js';
import { size, angle, choice, heading, SIZE_REF } from './fields.js';
import { flatPart, metalTab, joints, divisionsField, card, degrees, table, ordinateSection, SHEET, PLATE } from './shared.js';

const REFS = ['id', 'mean', 'od'];
const whole = (key, label, min, max) => size(key, label, { min, max, unit: '' });

export const courses = {
  ...flatPart,
  id: 'courses',
  title: 'Tank shell in courses',
  family: 'cone',
  keywords: ['tank', 'strake', 'silo', 'storage', 'chimney', 'stack', 'plate', 'shell', 'penstock'],
  defaults: COURSES,
  choices: { sizeRef: REFS, stagger: ['half', 'third'] },
  required: ['d', 'height', 'plateL', 'plateW'],
  presets: [{ id: 'tank-courses', title: 'Tank shell in courses', own: {}, thickness: 6 }],
  tabs: [['size', 'Sizes'], ['metal', 'Metal']],
  camera: { az: -62, el: 16 },
  side: 'Mark on the outside face',
  name: () => 'Tank shell',
  fields(p, tab) {
    if (tab !== 'size') return metalTab(p, PLATE);
    return [
      heading('Tank'), size('courses.d', 'Diameter'), size('courses.height', 'Shell height'), heading('Diameter is'), choice('courses.sizeRef', SIZE_REF),
      heading('Plates you can get'), size('courses.plateL', 'Longest plate'), size('courses.plateW', 'Plate width, one course'),
      heading('Move the upright seams by'), choice('courses.stagger', [['half', 'Half a plate'], ['third', 'A third']]),
    ];
  },
  dims({ params: { courses: c } }) {
    const r = c.d / 2;
    return [{ key: 'courses.d', a: [-r, -r * 1.2, 0], b: [r, -r * 1.2, 0], sign: 'Ø ' }, { key: 'courses.height', a: [-r * 1.2, -r, 0], b: [-r * 1.2, -r, c.height], sign: 'H ' }];
  },
  build: buildCourses,
  edges: () => joints({ end1: 'Bottom edges', end2: 'Top edges', seam: 'Upright seams' }),
  notes: ({ data: d }, dev, { len }) => [`${d.rows} COURSES OF ${d.plates} PLATES   MOVE EACH COURSE ROUND BY ${len(d.offset)}`],
  reportData({ data: d }) {
    return { cards: [
      card('Flat girth', d.girth, 'length', { accent: true }), card('Plates in each course', d.plates, 'count'), card('Courses', d.rows, 'count'), card('Length of each plate', d.plate, 'length', { accent: true }),
      card('Move each course round by', d.offset), card('Upright welds', d.vertical), card('Round welds between courses', d.round), card('Volume', d.volume, 'volume'),
    ], sections: [] };
  },
};

export const taperBend = {
  ...flatPart,
  id: 'taperBend',
  title: 'Tapered bend',
  family: 'bend',
  keywords: ['reducing elbow', 'lobster back', 'segment', 'gore', 'cone', 'fan', 'exhaust', 'cyclone'],
  defaults: TAPER_BEND,
  choices: { sizeRef: REFS },
  required: ['d1', 'd2', 'radius', 'angle', 'pieces'],
  presets: [
    { id: 'taper-bend-90', title: 'Round reducing bend 90°', own: {}, thickness: 1.2 },
    { id: 'taper-bend-45', title: 'Round reducing bend 45°', own: { d1: 400, d2: 250, radius: 700, angle: 45, pieces: 3 }, thickness: 1.2 },
  ],
  tabs: [['size', 'Sizes'], ['seam', 'Pattern'], ['metal', 'Metal']],
  camera: { az: -70, el: 16 },
  side: 'Mark on the outside face',
  name: ({ taperBend: b }) => `Tapered bend ${+Number(b.angle).toFixed(1)}°, ${b.pieces} pieces`,
  fields(p, tab) {
    if (tab === 'size') return [heading('Diameters'), size('taperBend.d1', 'Inlet diameter'), size('taperBend.d2', 'Outlet diameter'), heading('Diameters are'), choice('taperBend.sizeRef', SIZE_REF), heading('Bend'), size('taperBend.radius', 'Centre line radius'), angle('taperBend.angle', 'Bend angle', { min: 1, max: 180 }), whole('taperBend.pieces', 'Pieces', 2, 12)];
    if (tab === 'seam') return [heading('Marking lines round each piece'), divisionsField('taperBend.divisions')];
    return metalTab(p, SHEET);
  },
  dims({ params: { taperBend: b } }) {
    const r = b.d1 / 2;
    return [{ key: 'taperBend.d1', a: [-r, -r * 1.3, 0], b: [r, -r * 1.3, 0], sign: 'Ø ' }];
  },
  build: buildTaperBend,
  limits: ({ params: { taperBend: b }, data }) => ({ roundBend: b.radius / Math.max(b.d1, b.d2), miterCut: (data.beta * 180) / Math.PI }),
  edges: () => joints({ end1: 'Inlet end', end2: 'Outlet end', seam: 'Long seams' }),
  notes: () => ['TURN EVERY SECOND PIECE HALF A TURN. ITS SEAM THEN FALLS ON THE OTHER SIDE'],
  reportData({ data: d }) {
    return {
      cards: [
        degrees('Cut angle at each joint', d.beta, { accent: true }), card('Length along the centre line', d.length), card('Radius of the large arc', Math.max(d.cone.rho1, d.cone.rho2)),
        card('Outlet centre, sideways', d.end[0], 'length', { hint: 'From the inlet centre line' }), card('Outlet centre, up', d.end[1], 'length', { hint: 'From the inlet' }),
      ],
      sections: [table('Marking lines', [['Piece', 'count'], ['Line', 'count'], ['Low end from the apex', 'length'], ['High end from the apex', 'length']], d.pieces.flatMap((rays, i) => rays.map((q) => [i + 1, q.n, q.base, q.top])), 'All pieces lie on one sector. Measure each line from its apex.')],
    };
  },
};

export const dome = {
  ...flatPart,
  id: 'dome',
  title: 'Dished end',
  family: 'cone',
  keywords: ['head', 'tank end', 'torispherical', 'ellipsoidal', 'hemisphere', 'sphere', 'dome', 'petal', 'orange peel', 'gore', 'knuckle', 'vessel'],
  defaults: DOME,
  choices: { sizeRef: REFS, form: ['toris', 'ellip', 'hemi'], make: ['petals', 'rings'] },
  required: ['d', 'crown', 'skirt', 'count', 'crownR', 'knuckle'],
  presets: [
    { id: 'dome-toris', title: 'Dished end, 24 petals', own: {}, thickness: 8 },
    { id: 'dome-hemi', title: 'Hemisphere, 18 petals', own: { form: 'hemi', count: 18, d: 3000, crown: 900, skirt: 0 }, thickness: 10 },
    { id: 'dome-rings', title: 'Dome from cone rings', own: { form: 'hemi', make: 'rings', count: 5, d: 800, crown: 200, skirt: 0 }, thickness: 2 },
  ],
  tabs: [['size', 'Sizes'], ['make', 'Make'], ['metal', 'Metal']],
  camera: { az: -62, el: 26 },
  side: 'Mark on the outside face',
  name: ({ dome: d }) => ({ toris: 'Dished end', ellip: 'Elliptical end, 2:1', hemi: 'Hemisphere' }[d.form]),
  fields(p, tab) {
    const d = p.dome;
    if (tab === 'size') return [heading('Shape'), choice('dome.form', [['toris', 'Dished'], ['ellip', '2:1 elliptical'], ['hemi', 'Hemisphere']]), heading('Sizes'), size('dome.d', 'Diameter'), ...(d.form === 'toris' ? [size('dome.crownR', 'Crown radius, inside'), size('dome.knuckle', 'Knuckle radius, inside')] : []), size('dome.skirt', 'Straight flange', { min: 0 }), heading('Diameter is'), choice('dome.sizeRef', SIZE_REF)];
    if (tab === 'make') return [heading('Make it from'), choice('dome.make', [['petals', 'Pressed petals'], ['rings', 'Cone rings']]), whole('dome.count', d.make === 'rings' ? 'Number of rings' : 'Number of petals', 1, 48), size('dome.crown', 'Crown plate diameter')];
    return metalTab(p, PLATE);
  },
  dims({ params: { dome: d } }) {
    const r = d.d / 2;
    return [{ key: 'dome.d', a: [-r, -r * 1.2, 0], b: [r, -r * 1.2, 0], sign: 'Ø ' }];
  },
  build: buildDome,
  edges: ({ dome: d }) => joints({ end1: 'Rim', ...(d.make === 'rings' ? {} : { end2: 'Edge at the crown' }), seam: 'Long seams' }),
  notes: ({ data: d, params: p }) => [...(p.dome.form === 'ellip' ? ['THE 2:1 ELLIPSE IS TAKEN AT MID-THICKNESS, SO THE INSIDE DEPTH IS A QUARTER OF THE THICKNESS LESS THAN AN EXACT 2:1 INSIDE'] : []), ...(d.petals ? ['APPROXIMATE: A DISHED PLATE STRETCHES WHEN PRESSED. MAKE ONE PETAL AS A TRIAL AND LEAVE METAL TO TRIM'] : ['THE RINGS ARE TRUE CONES, SO THE DOME HAS FLAT STEPS'])],
  reportData({ data: d }) {
    return {
      cards: [
        card('Depth, without the straight flange', d.depth), ...(d.petals ? [card('Petal length on the middle line', d.petalLength, 'length', { accent: true }), card('Petal width at the rim', d.petalWidth, 'length', { accent: true }), card('Edge is longer than the seam by', d.excess, 'length', { hint: 'Error of the flat petal, to trim or press in' })] : []),
        card('Surface of the finished end', d.dished, 'area'), card('Round the outside, over the crown', d.blank, 'length', { hint: 'Rim to rim' }),
      ],
      sections: [],
    };
  },
};

const PARTS = [['elbow', 'Elbow'], ['straight', 'Straight'], ['reducer', 'Reducer'], ['cap', 'End cap']];
export const cladding = {
  ...flatPart,
  id: 'cladding',
  title: 'Insulation cladding',
  family: 'cladding',
  keywords: ['lagging', 'jacket', 'jacketing', 'insulation', 'elbow', 'gore', 'lobster back', 'aluminium', 'aluminum', 'pipe cover'],
  defaults: CLADDING,
  choices: { part: PARTS.map(([v]) => v) },
  required: ['pipe', 'ins', 'length', 'radius', 'angle', 'pieces', 'pipe2', 'reducer'],
  presets: [
    { id: 'cladding-elbow', title: 'Elbow cladding, 7 pieces', own: {}, thickness: 0.8 },
    { id: 'cladding-straight', title: 'Pipe jacket', own: { part: 'straight' }, thickness: 0.8 },
    { id: 'cladding-reducer', title: 'Reducer cladding', own: { part: 'reducer' }, thickness: 0.8 },
    { id: 'cladding-cap', title: 'End cap', own: { part: 'cap' }, thickness: 0.8 },
  ],
  tabs: [['size', 'Sizes'], ['seam', 'Pattern'], ['metal', 'Metal']],
  camera: { az: -62, el: 20 },
  side: 'Mark on the outside face',
  name: ({ cladding: c }) => ({ elbow: 'Elbow cladding', straight: 'Pipe jacket', reducer: 'Reducer cladding', cap: 'Cladding end cap' }[c.part]),
  fields(p, tab) {
    const c = p.cladding;
    if (tab === 'size') {
      return [
        heading('Cladding for'), choice('cladding.part', PARTS, { columns: 2 }),
        heading('Pipe'), size('cladding.pipe', 'Pipe outside diameter'), size('cladding.ins', 'Insulation thickness', { min: 0 }),
        ...(c.part === 'straight' ? [size('cladding.length', 'Length')] : []),
        ...(c.part === 'elbow' ? [heading('Elbow'), size('cladding.radius', 'Elbow radius'), angle('cladding.angle', 'Bend angle', { min: 1, max: 180 }), whole('cladding.pieces', 'Pieces', 3, 24)] : []),
        ...(c.part === 'reducer' ? [heading('Reducer'), size('cladding.pipe2', 'Small pipe outside diameter'), size('cladding.reducer', 'Length')] : []),
      ];
    }
    if (tab === 'seam') return c.part === 'elbow' ? [heading('Marking lines round the pipe'), divisionsField('cladding.divisions')] : [];
    return metalTab(p, SHEET);
  },
  dims({ params: { cladding: c } }) {
    const r = c.pipe / 2, g = r + c.ins;
    return [{ key: 'cladding.pipe', a: [-r, -g * 1.3, 0], b: [r, -g * 1.3, 0], sign: 'Ø ' }, ...(c.part === 'straight' ? [{ key: 'cladding.length', a: [-g * 1.3, -g, 0], b: [-g * 1.3, -g, c.length], sign: 'L ' }] : [])];
  },
  build: buildCladding,
  edges: ({ cladding: c }) => joints(c.part === 'cap' ? { end1: 'Outside edge' } : c.part === 'elbow' ? { end1: 'Edge that goes under', end2: 'Edge that laps over', seam: 'Long seam at the throat' } : { end1: 'Bottom end', end2: 'Top end', seam: 'Long seam' }),
  notes: ({ params: { cladding: c }, data: d }, dev, { len }) => [`PIPE DIA ${len(c.pipe)}   INSULATION ${len(c.ins)}   OVER INSULATION DIA ${len(d.D)}`, 'ADD LAPS UNDER JOINTS. SIZES ARE WITHOUT LAPS UNLESS SHOWN'],
  reportData({ data: d }, { pieces }) {
    return {
      cards: [
        card('Diameter over the insulation', d.D, 'length', { accent: true }), card('Girth without laps', d.girth),
        ...(d.heel ? [card('Gore width at the heel', d.heel), card('Gore width at the throat', d.throat)] : []),
        ...(d.outer ? [card('Outer radius', d.outer), card('Inner radius', d.inner), degrees('Angle of the sector', d.sector)] : []),
      ],
      sections: ordinateSection(pieces),
    };
  },
};

export const flight = {
  ...flatPart,
  id: 'flight',
  title: 'Screw flight',
  family: 'cone',
  keywords: ['auger', 'conveyor', 'helical', 'helix', 'spiral', 'screw', 'mixer', 'bulk handling', 'grain'],
  defaults: FLIGHT,
  choices: { hand: ['right', 'left'] },
  required: ['d', 'shaft', 'clear', 'pitch', 'qty'],
  presets: [{ id: 'screw-flight', title: 'Screw conveyor flight', own: {}, thickness: 4 }],
  tabs: [['size', 'Sizes'], ['metal', 'Metal']],
  camera: { az: -62, el: 14 },
  side: 'Mark on either face',
  name: () => 'Screw flight',
  fields(p, tab) {
    if (tab !== 'size') return metalTab(p, PLATE);
    return [
      heading('Screw'), size('flight.d', 'Outside diameter'), size('flight.pitch', 'Pitch'), whole('flight.qty', 'Number of flights', 1, 1000),
      heading('Shaft'), size('flight.shaft', 'Shaft outside diameter'), size('flight.clear', 'Clearance on the diameter', { min: 0, max: 100 }),
      heading('Hand'), choice('flight.hand', [['right', 'Right'], ['left', 'Left']]),
    ];
  },
  dims({ params: { flight: f } }) {
    const r = f.d / 2;
    return [{ key: 'flight.d', a: [-r, -r * 1.3, 0], b: [r, -r * 1.3, 0], sign: 'Ø ' }, { key: 'flight.pitch', a: [r * 1.3, 0, 0], b: [r * 1.3, 0, f.pitch] }];
  },
  build: buildFlight,
  edges: () => joints({ seam: 'Ends of each flight' }),
  notes: ({ params: { flight: f } }) => [`APPROXIMATE: THE RING STRETCHES AS IT IS PULLED TO PITCH. MAKE ONE AS A TRIAL   ${f.hand === 'left' ? 'LEFT' : 'RIGHT'} HAND`],
  reportData({ data: d }) {
    return {
      cards: [
        card('Outside radius of the ring', d.ro, 'length', { accent: true, dp: 2 }), card('Hole radius', d.ri, 'length', { accent: true, dp: 2 }), degrees('Angle to keep', d.sweep, { accent: true }), degrees('Gap to cut out', d.gap),
        card('Outer edge of one turn', d.outer), card('Inner edge of one turn', d.inner),
      ],
      sections: [],
    };
  },
};
