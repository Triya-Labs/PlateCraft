# PlateCraft

**Flat patterns, marking-out steps and cut files for sheet and plate** in a free web app that keeps working
offline. It makes duct and pipe transitions, reducers, miter bends, straight ducts, elbows, offsets, hoppers,
cylinder shells, cones, pipe branches, bent profiles, trays, boxes and lids.

Pick a shape, tap a size on the drawing and type yours. The 3D part, the true-scale pattern and the weight
update as you type. Then mark it out by hand one step at a time, or save a cut file for the machine.

No account and no runtime dependencies. Your jobs stay on your device.

![Geometry catalogue](assets/reference/duct-geometries.png)

---

## What it covers

Any combination of these at **either** end, in any orientation:

| Opening | Parameters |
| --- | --- |
| Rectangle / square | X, Y, corner radius (one value or four different ones) |
| Round | Ø D |
| Flat oval (obround) | X, Y |
| Ellipse | ØX, ØY (sampled at equal arc length) |

…combined with:

- **Offset** `dtX` / `dtY` — concentric, eccentric, flat-on-bottom, flat-on-side
- **Incline** `A` at any azimuth — the top opening keeps its true size in the tilted plane
- **Rotation** of the top opening in its own plane
- **Round ends** cut to the true circumference, or as straight facets
- **Divisions** `N` = 8, 12, 16, 20, 24 (N/4 facets per corner, used for radiused corners too)
- **Seam position** at any of the eight stations, split into **1, 2 or 4 pattern pieces**
- **Triangulation** by shortest diagonal or a fixed direction

### Miter bends

Segmented (lobster-back) elbows:

| Input | Notes |
| --- | --- |
| Section | Round pipe (pick an NPS size or type any Ø) or rectangular duct W × H, optional corner radius |
| Size given as | Outside, mean or inside — converted with the wall thickness `t` |
| Bend radius `R`, angle `θ` | Quick picks for R = 1D / 1.5D / 2D / 3D and θ = 45° / 60° / 90° |
| Pieces `n` | 2 to 8. Gives `n − 1` joints, each cut at **α = θ / (2(n − 1))**; the end pieces are half pieces |
| Straight tangent | Optional extra length on each end piece for fit-up |
| Ordinate lines | 8 … 48 division lines round the section |
| Seam | Side (neutral axis), throat, heel or — for ducts — a corner |
| Pattern for | Neutral surface (rolling from plate) or outside surface (wrap-around template on existing pipe) |
| Duct cut as | One wrapped blank per piece, or separate heel, throat and cheek panels |

The pattern sheet draws each **unique** piece once with its quantity (end piece × 2, middle piece × `n − 2`),
with numbered ordinate lines and their true lengths. The report adds the piece schedule (centreline, heel and
throat length of every piece), the ordinate table for marking out, joint set-out coordinates, centre-to-face,
the pipe length needed when the pieces are nested, weld length per joint, area and weight.

That covers the whole shop catalogue — rect→rect straight / offset / inclined, rect→round concentric /
radiused / offset / inclined, radiused rect→rect — plus round→round reducers and oblique cones,
round→rect, square→round, flat-oval and elliptical work. All of them are on the
**Shapes** screen; the picture above is generated from them.

## Outputs

- **DXF (R12, millimetres, 1:1)** — cut outline as a closed polyline, fold lines, point numbers,
  true-length labels, full aligned dimensions, seam callouts, notes and a title block, on layers
  `CUT / BEND / MARK / DIM / TEXT / NOTE / CENTER / SEAM`. `BEND` holds real folds only; `MARK` holds layout
  lines on flat faces. Optionally with the plan and elevation views beside it.
- **SVG** at true physical size, **PNG** of the 3D view
- **OBJ** and **binary STL** of the constructed 3D surface
- **CSV** cutting report — true lengths, girths, element sides, pattern coordinates
- **JSON** part file (save / reopen), and **Send this part** makes a link that opens the exact part

## Report

Surface area, weight for your gauge and density with a seam allowance, enclosed volume, free area and
chord girth at both openings, facet shortfall against the true circle, element count, real fold lines
and their brake angles, steepest side taper, largest blank size, and the **pattern accuracy** figure —
the app's own measurement of how far any developed edge differs from its true 3D length (it is zero
to within floating-point noise).

Tables: true lengths station by station, chord girth at both ends with coordinates, every element with
its three sides, fold angles, and the cut-outline coordinates of each piece.

---

## Running it

It is a static site. Any web server will do:

```bash
npm run serve        # http://localhost:8080
```

Then use the browser's **Install** option (or the Install button in the header) to keep it on the
desktop or home screen. Once installed it works with no network at all.

## Deploying to Cloudflare Pages

The live address is **platecraft.openengtools.com**. Its DNS is already on Cloudflare, so Cloudflare adds the
record itself when the domain is attached to the project.

**1. Create the project (once).** In the Cloudflare account that holds `openengtools.com`: **Workers & Pages →
Create application → Pages → Import an existing Git repository**, allow access to
`Triya-Labs/PlateCraft`, then set:

| Setting                | Value            |
| ---------------------- | ---------------- |
| Project name           | `platecraft-oet` |
| Production branch      | `main`           |
| Framework preset       | None             |
| Build command          | `npm run build`  |
| Build output directory | `dist`           |

Node is pinned to 22 by `.node-version`. From then on every push to `main` deploys to
`platecraft-oet.pages.dev`, and other branches get their own preview address.

**2. Go live.** When the release is ready, open the project's **Custom domains → Set up a custom domain** and
enter `platecraft.openengtools.com`. Do not create the DNS record by hand first, or visitors get a 522 error.
Share only this address: saved jobs belong to the address they were made on.

**3. Check it.** `npm run check:live -- https://platecraft.openengtools.com` compares every served file and
header with the current checkout.

To undo a bad release, open **Deployments**, pick the last good one and choose **Rollback to this deployment**.

**Without Git.** `npm run deploy` builds and uploads from a machine (log in once with `npx wrangler login`).
`npm run preview` serves the built `dist/` locally on port 8080.

What the build does (`tools/build.mjs`):

- copies only the app shell (`index.html`, `manifest.webmanifest`, `sw.js`, `src/`, `assets/icons/`,
  `_headers`) into `dist/`, leaving tests, docs, tools and the prototype out;
- stamps the service worker's cache name with the version and a hash of the shell, so each deploy that
  changes a file reaches installed copies (they show a *New version — Reload* prompt), while a redeploy of
  unchanged files does not;
- fails if the service worker precaches a file the site does not ship.

`_headers` keeps `sw.js`, the manifest and the app files revalidating, and sets a strict
Content-Security-Policy (`'self'` only), `X-Frame-Options`, `Permissions-Policy` and friends. If you turn on
Cloudflare Web Analytics for the site, add `https://static.cloudflareinsights.com` to `script-src` and
`https://cloudflareinsights.com` to `connect-src`, or the beacon will be blocked.

## Links and feedback

**Home** in the top bar goes to [openengtools.com](https://openengtools.com). **Report issue** opens a new
GitHub issue pre-filled with the app version, the browser and a link that reopens the exact part, so a report
can be reproduced in one click. Read it before you send it: the link carries the sizes you typed, and issues
are public. The repository is linked in Settings.

## Testing

```bash
npm ci               # once, installs the linter and type checker (nothing it installs ships with the app)
npm run lint         # catches mistakes such as undefined or unused names; it does not enforce a style
npm run typecheck    # checks the calculation, drawing and export code against its JSDoc types
npm test             # unit tests — geometry, development, miter bends, exports, PWA and build integrity
npm run test:e2e     # end-to-end checks in headless Chromium against the built dist/, screenshots in tests/e2e/out
```

The unit tests check the maths against closed-form answers rather than against themselves:

- rect→rect area against `(X1+X2)·√(H²+((Y1−Y2)/2)²) + (Y1+Y2)·√(H²+((X1−X2)/2)²)`
- faceted cone frustum area against the trapezoid sum
- volume against the prismatoid formula
- a cylinder unrolling to a rectangle of exactly girth × height
- a cone frustum unrolling to a true annular sector (all base points equidistant from the developed apex)
- **every** developed edge in **every** catalogue geometry matching its 3D true length to < 1 µm
- no pattern self-overlaps; pieces tile the model exactly once and their areas sum to the model's
- DXF is valid R12, in millimetres, ASCII-only, with no NaNs, at true scale
- miter bends: α = θ/(2(n−1)) for every n; heel and throat = 2(R ± r)·tan α; the outlet lands at the
  smooth-bend position (centre-to-face R·tan(θ/2)); neighbouring pieces meet on the identical joint curve;
  girth = π·D on the chosen surface; round ordinates follow 2(R + r·cos φ)·tan α; weld per joint equals the
  cut ellipse; patterns × quantity tile the surface area exactly

The end-to-end run builds `dist/` and serves it with the rules from `_headers` (so the CSP is exercised
exactly as Cloudflare applies it), then drives the real screens: sizes are typed, marking out runs to the end, every
download is checked, a link restores the part, every screen fits seven sizes from a 360 px phone to a 2560 px
desktop, and the app still works with the network turned off.

## Cut files

**Cut files for any machine** writes closed outlines at true size and nothing else, as DXF or SVG, in mm or inch, for
laser, plasma, waterjet, oxy-fuel or router. Fold marks, layout lines and part tags are optional and have their own
layers. Kerf stays with the cutting software; for a hand torch the outline can be moved out by half the kerf, and the
file name, first line and layer then say so.

## Full-size paper templates

The app writes its own PDF, because print commands rescale pages. A part is spread over A4 to A0, Letter, Tabloid or a
roll. Every sheet carries 100 mm check lines across and up, a map, the part tag, and join lines that both neighbours
print. If a printer runs short, enter what the check line measures and the next PDF makes up the difference.

## Marking-out sheet

For marking by hand: a numbered picture of each blank, the moves to make in order, the same points as distances from
one corner, curves by radius and centre, folds with angle and direction, and a check measurement.

## Plate BOM and nesting

Every different blank gets a line with its quantity, smallest rectangle, area and weight, totalled by material and
thickness. Parts are nested by their true shape on the stock sheet you enter, so the sheet count is one you can order
from, and each sheet can be saved as a cut file. Blanks that fit no sheet are named. With your own rates for material,
cutting and labour the BOM also gives a cost. It saves as a PDF or a spreadsheet.

## Offcuts

The BOM can fill the offcuts you have before it opens new sheets. When a job is
cut, one button takes the used offcuts off the list and adds the leftover strips
that are long enough to keep. The list stays on the device.

## Languages on printed sheets

Part names, tags and job titles print in any script, Hindi, Chinese and Japanese
included, using the device's own fonts. Cut file names and DXF text keep to plain
letters, because many machine controls refuse any others.

## Measurement sheet

For billing finished work: the average outside perimeter of the two ends × the
centre-line length, beside the metal really used, totalled by metal and
thickness. As a PDF to sign or a spreadsheet.

## Piece labels

One label for every piece, on A4 or Letter label sheets or a label printer, with
the tag, size, weight and a QR code. The code holds the part itself, so scanning
it opens the exact part in the app without looking anything up.

## Project layout

```
index.html               app shell
manifest.webmanifest     PWA manifest
sw.js                    service worker — precaches the whole app
_headers                 Cloudflare Pages response headers (caching, CSP)
wrangler.toml            Cloudflare Pages project settings
src/
  core/                  the engine, DOM-free and unit-tested
    vec.js               vector helpers
    profiles.js          station rings: rectangle, radiused, round, flat oval, ellipse
    model.js             3D surface, triangulation, metrics, validation
    develop.js           flat pattern by triangulation; seams and pieces
    tables.js            shop tables, CSV and JSON report
    miter.js             miter bends: joint layout, exact development, schedules
    presets.js           the geometry catalogue
  draw/                  renderer-agnostic drawing model in real millimetres
    drawing.js           primitives and layers
    dims.js              dimension lines, arrows, edge labels
    pattern.js           the flat pattern sheet
    views.js             plan and elevation
    miter.js             miter pattern sheet, bend elevation and section
  render/svg.js          drawing → SVG (screen and file)
  export/                DXF, OBJ, STL, download helpers
  output/                flat parts, cut files, templates, nesting and BOM (DOM-free)
  parts/                 what each part type offers: its inputs, dimensions, drawings and names
  ui/                    one module per screen, plus the store, canvas drawing and looks
  css/app.css            all styles; White, Blue and Dark looks
tools/                   icon and catalogue generators
tests/                   unit tests + end-to-end run
legacy/                  the original single-file prototype, kept for reference
```

The key design decision is that **one geometry engine covers every combination**. Both openings are
sampled into the same *station ring* — four corner arcs and four straight sides, `N/4` facets per
corner — so ring index *i* at the base always corresponds to ring index *i* at the top. A square
corner collapses its arc onto a single point, which turns the corner region into the classic gore
fan; a circle collapses its straight sides to zero length, which turns the side region into the
classic flat triangle. One triangulation routine then handles them all, and the second design
decision — a single drawing model feeding both the SVG renderer and the DXF writer — means what you
see on screen is exactly what is cut.

See [docs/geometry.md](docs/geometry.md) for the method in full and
[docs/architecture.md](docs/architecture.md) for how the modules fit together.

## Conventions

- The base opening lies in the plane `z = 0`, centred on the origin, and is sampled counter-clockwise.
- `H` is the **vertical rise to the centre of the top opening**.
- `dtX` / `dtY` shift the top opening in plan; `A` tilts its plane about the horizontal axis
  perpendicular to the azimuth direction.
- Opening sizes may be given **inside, mid-thickness or outside** (mid-thickness by default). The pattern is
  always developed at mid-thickness: inside sizes gain one thickness overall, outside sizes lose one.
- Everything is in millimetres.

## Licence

MIT. See [LICENSE](LICENSE).
