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

**`src/ui/`** holds the shell: theme, the input panel, a pan/zoom SVG viewport, the 3D canvas viewer,
the report and the catalogue. `src/app.js` wires them together and owns the recompute cycle:

```
input event → readParams() → buildModel() → developModel() → refresh the active view only
```

Only the visible view is rebuilt, so typing in a field stays responsive even at N = 24 with four
pieces. The job is written to `localStorage` and encoded in the URL fragment on every change.

## The 3D viewer

Canvas 2D with a painter's algorithm, not WebGL. For a convex-ish sheet-metal shell of a few dozen
triangles, back-to-front painting is exact enough and behaves identically everywhere, with no context
to lose and no shader toolchain to maintain. Edges are classified (ring / seam / fold / triangulation)
so each can be coloured and toggled, and the fill is painted before that triangle's own edges, which
gives correct occlusion for free.

## Offline

`sw.js` precaches the entire shell with an explicit file list. The list is explicit rather than
generated because there is no build step — and `tests/pwa.test.js` fails if a file is added to `src/`
without being listed, which keeps the two in step. The same test asserts that no source file
references a remote URL, so the "no dependencies" claim cannot rot.

## Miter bends

Miter bends are a second product on the same rails. `core/miter.js` builds a model with the same surface shape
the transition model has — `verts`, `tris`, `base`/`top` rings, `metrics`, `warnings` — plus an explicit
`edgeKinds` map, so the 3D viewer and the OBJ/STL exporters take it unchanged. Its development, schedules and
ordinate table live in the same module; `draw/miter.js` builds the pattern sheet and the elevation/section on
the shared drawing model, so SVG and DXF need nothing new, and `ui/miterReport.js` renders the report.

`params.mode` (`'transition'` or `'miter'`) selects the product; the miter inputs live under `params.miter`, so
both jobs survive in local storage and in a shared URL, and switching back and forth loses nothing. `app.js`
dispatches on `model.kind` for every view and export.

## Adding a new shape

1. Add the kind to `SHAPE_KINDS` and to `normalizeShape()` in `src/core/profiles.js`. If it can be
   expressed as a rounded rectangle (a circle and a flat oval both can), that is all the geometry
   needed; otherwise add a sampler that returns the same `4k+8` ring structure.
2. Add its fields to `shapeFieldsHTML()`, `readShape()` and `writeShape()` in `src/ui/controls.js`.
3. Add a preset to `src/core/presets.js`.

Nothing else changes: development, dimensioning, DXF, 3D and the report all work off the ring.
The catalogue tests iterate over `PRESETS`, so the new geometry is covered the moment it is listed.
