# Architecture

The app is deliberately plain: ES modules loaded straight by the browser, no bundler, no framework,
no runtime dependency. That is a maintenance decision — a shop tool that has to work in five years on
whatever laptop is in the office should not depend on a toolchain being reinstalled.

```
                    ┌───────────────┐
   parameters ─────▶│  core/model   │──▶ 3D surface, metrics, warnings
                    └───────┬───────┘
                            │
                    ┌───────▼───────┐
                    │ core/develop  │──▶ flat pattern pieces
                    └───────┬───────┘
                            │
        ┌───────────────────┼────────────────────┐
        │                   │                    │
┌───────▼──────┐   ┌────────▼────────┐   ┌───────▼───────┐
│ core/tables  │   │ draw/pattern    │   │ export/mesh3d │
│ report, CSV  │   │ draw/views      │   │ OBJ, STL      │
└──────────────┘   └────────┬────────┘   └───────────────┘
                            │  Drawing (millimetres)
                   ┌────────┴────────┐
             ┌─────▼─────┐     ┌─────▼─────┐
             │ render/svg│     │ export/dxf│
             │  screen   │     │   file    │
             └───────────┘     └───────────┘
```

## Layers

**`src/core/`** is the engine. It has no DOM references at all, which is why the whole of it is unit
tested directly under `node --test`. `profiles.js` turns a shape spec into a station ring, `model.js`
places the two rings in space and triangulates between them, `develop.js` flattens the strip,
`tables.js` turns the result into the numbers the shop works from, and `presets.js` is the catalogue.

**`src/draw/`** builds a **drawing model** — a flat list of primitives (`line`, `poly`, `arc`,
`circle`, `text`, `solid`) with a layer, in real millimetres. This is the single source of truth for
anything two-dimensional. Both the on-screen SVG and the exported DXF are rendered from the same
drawing, so the pattern you look at and the pattern you cut cannot drift apart. It is also what makes
the drawings testable: a test can assert on primitives without parsing a file format.

**`src/render/` and `src/export/`** are the two consumers of that model, plus the 3D mesh exporters.
The DXF writer targets **R12 (AC1009)** on purpose: every CAD, CAM, nesting and plasma controller
still reads it, and `$INSUNITS = 4` removes any unit ambiguity. Dimensions are written as real
geometry rather than `DIMENSION` entities, so nothing depends on the receiving system's dimension
styles, text styles or scale factors.

**`src/ui/`** holds one module per screen (`shapesScreen`, `partScreen`, `markScreen`, `outputScreen`,
`reportScreen`, `jobScreen`, `settingsScreen`). Each exports `render(main)`, `actions` for its buttons (`data-do="part.undo"`
calls `actions.undo` of the part screen) and, where needed, `paint`, `onKey` and `leave`. `src/app.js` starts the
app and picks the screen from the address (`#part`, `#mark` and so on). `store.js` holds the current part, the
settings that are remembered and undo and redo. Screens read everything about a part from its definition in
`src/parts/` through `evaluatePart()`, so they never ask what kind of part it is. See [parts.md](parts.md).

```
key press → store params → evaluatePart() (cached) → repaint the visible drawing
```

The current part and settings are kept in `localStorage`; jobs are kept in IndexedDB through `ui/jobs.js`. A link carries a part as `#j=…`, which also opens links made by
version 1.1.

**Looks.** White (`light`, the default), Blue and Dark differ only in the CSS variables at the top of `app.css`
and in the drawing colours in `canvas.js` and `render/svg.js`. Files and prints always use the White colours.

**Screen sizes.** Phones show one thing at a time. From 900 px the drawing and the sizes sit side by side, and from
1500 px the flat pattern stays open next to the 3D part.

## The 3D drawing

Canvas 2D with a painter's algorithm in `ui/canvas.js`, not WebGL. For a sheet-metal shell of a few dozen
triangles, back-to-front painting is exact enough and behaves identically everywhere, with no context to lose.

## Offline

`sw.js` precaches the entire shell with an explicit file list. The list is explicit rather than
generated because there is no build step — and `tests/pwa.test.js` fails if a file is added to `src/`
without being listed, which keeps the two in step. The same test asserts that no source file
references a remote URL, so the "no dependencies" claim cannot rot.

## Miter bends

Miter bends are a second product on the same rails. `core/miter.js` builds a model with the same surface shape
the transition model has — `verts`, `tris`, `base`/`top` rings, `metrics`, `warnings` — plus an explicit
`edgeKinds` map, so the 3D drawing and the OBJ/STL exporters take it unchanged. Its development, schedules and
ordinate table live in the same module; `draw/miter.js` builds the pattern sheet and the elevation/section on
the shared drawing model, so SVG and DXF need nothing new, and `ui/miterReport.js` renders the report.

`params.mode` (`'transition'` or `'miter'`) selects the product; the miter inputs live under `params.miter`, so
both survive in a saved part and in a shared link. The part definition chooses every view and export.

## Adding a new opening shape

1. Add the kind to `SHAPE_KINDS` and to `normalizeShape()` in `src/core/profiles.js`. If it can be
   expressed as a rounded rectangle (a circle and a flat oval both can), that is all the geometry
   needed; otherwise add a sampler that returns the same `4k+8` ring structure.
2. Add its inputs to `openingFields()` in `src/parts/transition.js`.
3. Add a preset to `src/core/presets.js` and list it in `src/parts/catalogue.js`.

Nothing else changes: development, dimensioning, DXF, 3D and the report all work off the ring.
The catalogue tests iterate over `PRESETS`, so the new geometry is covered the moment it is listed.
