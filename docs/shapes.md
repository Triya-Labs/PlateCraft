# Flat-part shapes: conventions and methods

The shapes in `src/core/shapes/` are built from the methods in `src/core/flat/`. Each has a thin definition in
`src/parts/`. The shared format is in [parts.md](parts.md).

| Method | File | Used by |
|---|---|---|
| Flat panels and folds | `flat/panels.js` | straight duct, hopper, angled offset, elbow and S-curve wrappers |
| Parallel line | `flat/rolled.js` | cylinder shell, pipe branch |
| Radial line, true arcs | `flat/rolled.js` | cone |
| Pipe meeting pipe | `flat/pipecut.js` | pipe branch and its hole |

## Which surface is developed

- **Flat walls** use the inside surface. Welded plates meet along the inside corner line, so an outside corner is open
  for weld. Folds take the bend allowance from `core/bend.js`. A fold marked DN turns away from the inside face.
- **Rolled plate** uses the mid-thickness surface. A pattern for wrapping round existing pipe uses the outside.
- **Cone diameters** are read at the plate edge on the chosen face, with the ends cut square to the plate. The
  mid-thickness cone is therefore the entered one moved half a thickness square to the slope, not half a thickness
  outward. Height is between the same two edges; the report also gives the overall height.

Flat walls are drawn with the inside face up, rolled plate with the outside face up.

## Pipe branches

A saw, torch or laser cuts square through the plate, so each line of the branch is cut to the first point of its wall
that touches the main. The branch fits without grinding, and any gap is left open for weld. A set-in branch finishes
at the bore of the main and its hole clears the branch at every depth of the wall, plus the gap.

## Seam sides

At every corner of a rectangular fitting, `seam1` is the front, back or cheek plate and `seam2` the plate beside it. A
lock or lap on one side only therefore works however the fitting is split.

## How they are checked

`tests/shapes.test.js` folds or rolls the finished patterns back into 3D with its own code and measures the result, or
compares them with closed forms and hand calculations. It covers hand (mirror) as well as size.

## Bent profiles, trays and lids

`src/core/shapes/folded.js`. Sizes run to the sharp corner of the chosen face; a hem is always measured over its fold.
Each bend uses `angle × (r + K·t)` of flat. The bend line drawn is the middle of the bend, and the inside face is up.

- **Trays**: walls meet along the inside corner line, open outside for weld. Relief clears the square where two bends
  cross: square cuts exactly that square, round is the circle through its corners. Tabs lie against the inside of the
  next wall and always use square relief.
- **Inside depth** runs from the base to the rim, or to the underside of a lip turned in.
- **Lips** turned in are trimmed on the mitre, and lips turned out meet on it. Lip and tab widths are outside sizes.
- **Lids** are sized from the outside of the box plus the clearance on each side.
- The short-flange warning, `4t + r` outside, is a common rule of thumb. The real limit depends on the brake and die.

`tests/folded.test.js` compares blanks with hand arithmetic and folds them back up with its own code.
