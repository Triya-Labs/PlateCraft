# Flat-part shapes: conventions and methods

The shapes in `src/core/shapes/` are built from the methods in `src/core/flat/`. Each has a thin definition in
`src/parts/`. The shared format is in [parts.md](parts.md).

| Method | File | Used by |
|---|---|---|
| Flat panels and folds | `flat/panels.js` | straight duct, hopper, angled offset, elbow and S-curve wrappers |
| Parallel line | `flat/rolled.js` | cylinder shell, pipe branch, pipe on a cone, pipes at one point, cladding gores, tank courses |
| Radial line, true arcs | `flat/rolled.js` | cone, conical branch, tapered bend, dome from cone rings, stacked cones and knuckles |
| Strip between two curves | `flat/ruled.js` | Y-piece, polygon to round |
| Lines run into a pipe or cone | `flat/ruled.js` | conical branch, pipe on a cone, pipes at one point |
| Cheeks and wrappers | `shapes/cheeks.js`, `shapes/walls.js` | elbows, S-curve, rectangular Y |
| Approximate | `shapes/revolve.js` | dished-end petals, screw flights |
| Pipe meeting pipe | `flat/pipecut.js` | pipe branch and its hole |
| Flat-oval pipe | `flat/section.js` | flat-oval elbow and tee |
| Any tree of flat faces, with holes | `flat/net.js` | hood, plenum box, end cap, rainwater head, roof cricket, transition on a pipe or cone |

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

## Other junctions

- **Pipe on a cone** and **conical branch** are cut like a pipe branch that sits on the main, to the first point of the
  wall that touches. Their holes match the bore at the outside face.
- **Pipes at one point** are listed in welding order. Each is cut to the main and to every pipe before it. The main is
  not cut.
- **Y-piece legs** are oblique cones from the whole inlet circle to each outlet. They meet on planes through the inlet's
  axis, on the mid-thickness surface. Plates cut square there overlap on one face; the report gives the most, and asks for
  a bevel over 1 mm.

## Collars on transitions

`collar1` and `collar2` add a straight strip to an opening, square to the plane of that opening. It is a separate piece
(`core/collars.js`): the edge of the body is generally not straight on the sheet, so a collar cannot be folded up from it.
Its girth is that of the opening, less a bend deduction at each square corner. Strips that meet at a square corner are cut
to the inside size there, as flat panels are. With one or two pieces its seams are on the
middle of a side; they are always clear of the body's. The body edge becomes `joint1`, the collar's mating edge `joint2`,
and `end1` or `end2` moves to the free edge. The height is measured without collars.

## Plates that meet at a corner

Flat walls are cut to the inside surface, so square-cut plates touch along the inside corner line and leave the outside
open for weld. The crotch of a rectangular Y is the one corner that turns the other way: both heel plates lie in the gap
between the legs. Each starts where its outer corner is the point where the two outer faces cross. The cheeks are cut straight across between
those two starts, so no slit is left under the plates.

## Approximate patterns

A dished plate and a screw flight cannot be laid flat exactly. Their flats have `approx: true` and the sheet says so. A
petal keeps the true length along its middle and the true width at every ring, so its edge comes out a little long. The
report gives that excess. Dome rings are true cones, so they are exact for the stepped shape they make.

## Tapered bend

The pieces come from one straight cone, cut by planes that lean the same amount to alternate sides. Every second piece is
turned half a turn. End sizes are read on the chosen face in the plane of each end.

## Preview of flat plates

`model.solid` says the preview is a closed solid, so the viewer leaves out faces that point away.

## Seam sides

At every corner of a rectangular fitting, `seam1` is the front, back or cheek plate and `seam2` the plate beside it. A
lock or lap on one side only therefore works however the fitting is split.

## How they are checked

`tests/shapes.test.js`, `tests/junctions.test.js` and `tests/walls.test.js` fold or roll the finished patterns back into
3D with their own code and measure the result, or compare them with closed forms, numerical integration and hand
calculations. They cover hand (mirror) as well as size.
`tests/ovalStack.test.js` does the same for the shapes below.

## Flat oval

`flat/section.js` unrolls a flat-oval pipe between two cuts; a round pipe is the same thing without its straight sides.
Elbow sizes are given in the plane of the bend and across it, and tee sizes across the branch and in line with it, so
one input covers a bend or branch on either side of the oval. A branch is cut square and stops where its wall first
touches the main, as pipe branches do.

## Stacked cones

Plates are cut square, so at a corner only one face of each can meet. Sections are cut back until they just touch, and
the other side is left open for weld. A knuckle curves both ways and cannot be laid flat exactly: its blank is the cone
that touches it half way along, with the true length of the curve, and the report says how far its edges have to stretch.

## Hoods, boxes and flashings

`flat/net.js` unfolds flat faces joined along their edges, however they branch, and takes the bend allowance out at each
fold. Openings are placed as they are read standing outside the box, then turned over with the sheet.
A cricket's face is the triangle between the chimney, the valley and the ridge. In one piece the two upstands stop short
of the ridge bend, because they would meet end to end there.
A pipe flashing's cone is cut to the first point of its wall that touches the roof plate.
`tests/boxesFlashings.test.js` folds or rolls these back and compares them with the roof, the chimney and the pipe.

## Transition on a pipe or cone

The foot is sized square to the centre line, where that line meets the parent. Lines through matching places on both ends
run on until the wall touches. Flat sides stay flat, and each rolled corner is a cone with its point at a corner of the
rectangular end, so nothing is approximate. With a round foot, the plate leaves each flat triangle where the triangle
touches the foot curve, which moves off the quarter point when the branch is shifted.
`tests/landing.test.js` works the shape out again by bisection and compares distances and lengths on the sheet.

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
