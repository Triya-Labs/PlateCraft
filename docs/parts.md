# Parts: the shared contract

Every shape the app can make is one **part definition** in `src/parts/`, listed in `src/parts/index.js`. Every
pattern it produces is a list of **flat parts**. Screens read the definition; cut files, prints, BOM and jobs read
the flat parts. A new shape needs one module, one line in the index and one test file.

Everything stored or calculated is in **millimetres, degrees, kg and kg/m³**. Units are a matter of display and
typing only (`src/core/units.js`).

## Parameters

A part's parameters are one plain object. `mode` is the id of its definition. Shared inputs sit at the top level;
a shape's own inputs sit under its id, as mitre bends have always done:

```js
{ mode: 'cylinder', cylinder: { d: 800, length: 1200 }, thickness: 3, density: 7850, material: 'Mild steel', allowance: 0,
  bend: { radius: 3, k: 0.44 }, joints: { seam: { type: 'lap', size: 25 } }, faceUp: 'inside' }
```

(Transitions are the exception: their inputs are at the top level, so that old links and files still open.)

## Part definition

```js
export const cylinder = {
  id: 'cylinder',                 // stored in jobs and links: never rename
  title: 'Cylinder shell', family: 'round', keywords: ['pipe', 'tank'],
  defaults: { d: 800, length: 1200, seam: 'side' },   // the shape's own params, complete
  choices: { seam: ['side', 'top'] },                 // allowed values of every non-numeric param
  required: ['d', 'length'],      // sizes a saved part must have, or it is refused

  // screens
  tabs, camera, name(p), fields(p, tab, ui), dims(model),    // see transition.js and fields.js
  side: 'Mark on the outside face', pieceName(piece, i), splits(p), facts(model),
  measure(model) {},              // optional, for billing: { ends: [perimeter, perimeter], length, size(len), area? }, outside sizes in mm

  // geometry
  build(params) {},               // -> model, always; problems go in model.warnings
  develop(model) {},              // -> { pieces: FlatPart[], ok }. No pieces when there is an error
  limits(model) {},                // optional: what core/limits.js can check, such as { rectBend: 1.2 }
  stiffen(params) {},             // optional: true when its walls are flat panels that params.stiffen can mark, 'halved' when seams run up the middle of walls
  edges(params) {},               // optional: [{ id, name }] keys of params.joints that apply

  // drawings and reports, optional
  views(model) {}, viewsName, plan,
  notes(model, dev, fmt) {},      // lines under the pattern sheet, which is otherwise generic; fmt.len(mm) writes a length
  reportData(model, dev) {},      // raw values, see below
};
```

`model` is private to the shape except: `model.params`; `model.warnings` as
`[{ level: 'error'|'warn'|'info', text, field? }]`, where `field` is the key of the input at fault;
`model.metrics.areaM2` and `.weight`; and for the 3D view `verts`, `tris` (`{ v: [i, j, k], degenerate }`, wound
outward), `base`, `top` and an optional `edgeKinds: Map('i_j' -> 'ring'|'seam'|'wire'|'none')` with i < j.

## Evaluating a part

```js
import { evaluatePart } from './src/parts/evaluate.js';
const { ok, def, params, model, dev, flats, issues, totals } = evaluatePart(params);
```

`patternSheet(result, opts)` from the same module draws the pattern sheet of any shape.

It cleans the params, builds, develops, applies joints and returns flat parts. `flats` is empty whenever an issue has
level `error`, so nothing can be exported from bad input. It never throws for bad input. `totals` is
`{ pieces, area, weight }` for the whole part, taken from the blanks as cut.

## Flat part

```js
{ tag: 'A', name: 'End piece', qty: 2,
  hand: 'any',                       // 'any' | 'left' | 'right' | 'pair' (half of qty is mirrored)
  material: '', thickness: 3, density: 7850,
  face: 'inside',                    // which face is up as drawn: 'inside' | 'outside'
  outline: [[x, y, bulge?], …],      // final cut line, allowances included
  holes: [ring, …],
  folds:  [{ a, b, angle, dir: 'up'|'down', radius? }],
  marks:  [{ a, b, label, kind }],   // 'layout' | 'curve' | 'ordinate' | 'tangent' | 'centre' | 'joint' | 'cross' | 'bead' | 'stiffener'
  points: [{ label, p }],            // numbered points, same numbers as the report
  notes:  [{ text, p }],             // words on the metal: HEEL, S1
  edges:  [{ id, name, from, to }],  // named runs of the outline, vertex index from -> to, may wrap
  row: 0,                            // flats with the same row are drawn side by side
  area,                              // mm², one piece, holes removed
  bounds: { minx, miny, maxx, maxy, w, h },
  bent: false,                       // brake corners were developed with params.bend, so the sheet states r and K
  template: false,                   // a wrap-around template for existing pipe, not a blank
  weightFactor: 1,                   // when the pattern is not drawn on the mid-thickness surface
  approx: false,                     // true when the surface can only be flattened approximately
  ok, problem }                      // problem: why it must not be cut, or ''
```

Rings are closed without repeating the first point, and outlines run anticlockwise. `bulge` is the DXF bulge of a true
arc to the next point (the tangent of a quarter of its angle, positive anticlockwise) and is left out for a straight
edge. A full circle is two points with bulge 1. Build flats with `makeFlat()` from `src/core/flat.js`, which closes and
orients the rings and works out area, bounds and overlap. Give it `runs: [{ id, name, pts }]` instead of `outline`, each
starting where the last one ended, and it makes both the outline and its named edges. An edge whose `from` equals its `to` covers the whole ring.

Edge ids mean the same on every shape:

| id | edge |
|---|---|
| `end1`, `end2` | open ends: inlet or bottom, outlet or top |
| `seam1`, `seam2` | the two sides of a seam, printed as S1 and S2 |
| `joint1`, `joint2` | cuts between pieces of one part, such as mitres: the inlet side and the outlet side of the piece |
| `corner` | welded edges between flat panels |

Pieces that are identical until joints are added share a `group` name. After the joint step, those that are still the
same blank become one flat with the quantities added.

**Joints.** `develop()` returns the net pattern with `edges` named. One step inside `evaluatePart`,
`applyJoints(flats, joints, { thickness })`, then grows `outline` along those edges, puts the net edge in `marks` with kind `joint`, and updates area and bounds. A shape never handles
joints itself. `params.joints` is keyed `end1`, `end2`, `seam` (both sides), `joint` (both sides) and `corner`; a shape's
`edges()` lists the keys that apply to it.

**Stiffening.** `params.stiffen` is `{ type, spacing, min }`, or absent. `evaluatePart` adds the lines to the net
pattern of a shape whose `stiffen(params)` is true, before the joints (`src/core/stiffen.js`). They change no cut size.

## Report data

Raw values, never formatted strings, so that units can change:

```js
{ cards: [{ label, value, kind, dp?, hint?, accent? }],
  sections: [{ title, hint?, columns: [{ label, kind, dp? }], rows: [[…]] }] }
```

`kind`: `length`, `area` (mm²), `volume` (mm³), `weight`, `angle`, `percent`, `count`, `number`, `text`.

`reportOf(result)` in `src/core/report.js` adds the weight, the metal and the list of blanks, which every shape has, so
`reportData()` only returns what is special to the shape. `formatReport(data, units)` gives the same report as text and
`reportCSV(title, data, units)` as a file.

## Units

`units` is `{ length, weight, den }`: an id from `LENGTH_UNITS`, one from `WEIGHT_UNITS`, and the smallest fraction of
an inch (16, 32 or 64). Everything that writes text takes it: `patternSheet(result, { units })`, `formatReport`,
`reportCSV`, and `formatter(units)` for single values. `readLength(text, unit)` reads what a person types, in any unit,
and returns `{ mm, problem }`; show `problem` beside the input when `mm` is null.

## Jobs

A job is `{ id, name, customer, note, created, modified, rev, parts }`, and each part is
`{ id, mark, name, qty, note, params, problem? }`. `src/core/job.js` makes changes (`addPart`, `editPart`, `copyPart`,
`movePart`, `removePart`, `editJob`); each returns a new job, so undo is keeping the old one. `markProblem` and
`qtyProblem` give the words to show beside an input.

`evaluateJob(job)` in `src/parts/evaluate.js` returns `{ ok, parts, flats, issues, totals }` for the whole job. Its
`flats` carry `part` (the part's mark), a tag such as `P2-A`, and quantities multiplied by the number of parts, so cut
files, prints and the BOM can take them as they are. It remembers results by the `params` object: replace params, never
change them in place.

`openStore()` in `src/store/jobs.js` keeps jobs and settings on the device: `list`, `get`, `save`, `remove`, `setting`,
`setSetting`, `backup`, `bringIn` (a job file or a backup) and `bringInOldPart`. `save` returns the job to go on editing
and throws `JobChanged` when another window saved it first. Settings in use, all in the
backup file: `units`, `shop`, and `offcuts` (from the shop outputs). `bringIn` returns the settings of a backup without
storing them: check each one (`cleanShop`, `cleanOffcuts`) and ask before replacing what is on the device.

A part that cannot be read stays in its job with a `problem` and is never cut. To change what a saved part means, raise
`JOB_VERSION` and convert older jobs in `readJob`; the saved examples in `tests/job.test.js` must keep opening.

## Shop tables

The setting `shop` is `{ materials, sheets, joints, ducts }`, read with `cleanShop(await store.setting('shop')).shop` from
`src/core/shop.js`; `defaultShop()` gives the starting values.

- `materials`: `{ id, name, density, gauge }`. Choosing one sets `params.material` to its name and `params.density` to
  its density, together. `evaluatePart` puts the name on every blank, where the BOM groups by it. Editing the table
  never changes a saved part. `gauge` is an id from `GAUGE_SYSTEMS`, or empty for a metal sold by thickness.
- `sheets`: `{ id, name, length, width }`, the long side first. `sheetsThatFit(sheets, flat.bounds, margin)` gives those a blank fits on.
- `joints`: the shop's usual sizes in mm by family and type, as `joints.seam.pittsburgh = { size: 24, size2: 8 }`. The
  families are `seam`, `joint`, `corner` and `end` (both open ends). Empty until the shop fills it in; never suggest a size.
- `ducts`: starting thickness by duct size and pressure, as `{ id, shape, material, size, pressure, thickness }`. `shape` is
  `round` or `rect`, `size` the largest diameter or longer side in mm, `pressure` the highest pressure in Pa (negative
  for suction), and `material` a metal's name or empty for any. It starts empty and must stay so: no published standard
  has been checked. `ductThickness(ducts, duct)` returns the row that covers a duct, or null. Show it as the shop's own
  suggestion and let the user apply it.

`gaugeList(system)` gives the rows of a gauge picker. Show `label` as it is, because it holds the thickness; a bare gauge
number means a different thickness in each system. Changing the metal must leave `thickness` alone. Only millimetres are
stored.
