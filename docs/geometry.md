# The geometry, in full

## 1. Station rings

Every profile — rectangle, radiused rectangle, square, circle, flat oval, ellipse — is sampled into
the same structure, walked counter-clockwise starting at the middle of the east (+X) side:

```
[ E-mid ,  NE arc (k+1 pts) ,  N-mid ,  NW arc (k+1) ,
  W-mid ,  SW arc (k+1)     ,  S-mid ,  SE arc (k+1) ]
```

so a ring always holds `M = 4k + 8` points, where `k = N/4` is the number of facets on one corner.
Both openings are sampled with the same `k`, so **ring index `i` at the base corresponds to ring
index `i` at the top**. That single property is what lets one routine develop every geometry.

Degenerate regions are the interesting part, and they are deliberate:

| Profile | Corner regions | Side regions |
| --- | --- | --- |
| Square-corner rectangle | collapse to one point → **gore fan** | full length |
| Radiused rectangle | `k` facets | shortened |
| Circle | `k` facets (a quadrant each) | collapse to zero → **flat triangle** |
| Flat oval | `k` facets | zero on two sides |
| Ellipse | `k` facets at equal arc length | zero |

Corner radii are clamped so neighbouring fillets cannot overlap.

### Round ends: arc or chord girth

Points placed on a circle are joined by chords, and `N` chords add up to less than the circumference. By default
(`roundEnds: 'arc'`) every curved corner is sampled at radius `r·f`, with `f = (δ/2)/sin(δ/2)` and `δ = 2π/N`, so
its chords equal the true arc and the cut edge of a round end is exactly `π·D`. Straight sides stay straight, and
because the model itself is adjusted, every developed edge is still a true length. An ellipse is scaled by
perimeter / chord sum. `roundEnds: 'chord'` puts the points on the entered size instead, for faceted press-brake work.

### Inside, mid-thickness or outside sizes

The ring is always built at mid-thickness. `sizeRef` says what the entered sizes are: `id` adds `t` to each overall
size, `od` takes `t` off, `mean` uses them as they are. Corner radii change by `t/2`; square corners stay square.
On a round end that moves the girth by `π·t`. The shift is taken square to the opening, as shops do, so a steep side
wall differs by a small fraction of `t`. An ellipse is resized the same way, which leaves its girth slightly short
of the true parallel curve: 0.07·t at 900 × 500, 0.4·t at 1000 × 200.

## 2. Placing the two openings

The base ring lies in `z = 0`. The top ring is built in its own plane and mapped through an
orthonormal frame:

```
origin = (dtX, dtY, H)
axis   = (−sin φ, cos φ, 0)          φ = tilt azimuth
ex, ey = Rodrigues rotation of (1,0,0), (0,1,0) about axis by A
P(u,v) = origin + u·ex + v·ey
```

The opening leans **toward** the azimuth: at φ = 0 its normal tips toward +X and its +X edge is the low side.

Because `ex` and `ey` stay orthonormal, the top opening keeps its **true size in the tilted plane** —
which is what you want, since it has to mate a duct running at that angle. `H` remains the vertical
rise to the centre of the opening; the report shows the resulting range of heights.

## 3. Triangulation

The surface is the closed strip of quads between corresponding ring indices. Quad `i` spans base
`i → i+1` and top `i → i+1`, and is split by a diagonal into two triangles:

- forward diagonal `base i → top i+1`: triangles `(a0, b1, b0)` then `(a0, a1, b1)`
- backward diagonal `base i+1 → top i`: triangles `(a0, a1, b0)` then `(a1, b1, b0)`

Either ordering **enters** on edge `(a0, b0)` and **leaves** on edge `(a1, b1)`, so the strip stays
edge-connected whichever diagonal each quad picks. *Shortest diagonal* is the default, and is the
better choice on a warped quad: it is the flatter of the two ways to break it.

Coincident neighbours are welded to a single vertex before triangulating. Without that, a square
corner (five ring points on one physical point) or a circle's zero-length side would produce
duplicate vertices with different indices, and the strip would silently lose its edge connectivity.
Triangles that come out degenerate are flagged and skipped; the chain still holds, because the
skipped triangle's two live neighbours share the edge it would have carried.

## 4. Development

Cut the strip at the seam and unroll it. The first triangle's leading edge is laid on the sheet; then
each following triangle places its one new vertex where two arcs meet — radii equal to the triangle's
**true 3D side lengths**, struck from the two already-placed vertices — choosing the intersection on
the far side of the shared edge from the previous triangle's apex:

```
q = arcIntersect(dev[u], |U−W|₃, dev[v], |V−W|₃, ref)
```

This is the trammel-and-dividers method a sheet-metal worker uses on the bench, done in double
precision. Every developed edge is a true length by construction, and the app measures its own error:
the *pattern accuracy* figure in the report is the largest difference found between any developed edge
and its 3D length. It is zero to within floating-point noise (< 10⁻⁶ mm) for every built-in geometry,
and the test suite asserts it.

Each piece is built from its own local vertex list, walked from one seam cut to the next. Walking
locally rather than reusing the model's ring indices is what lets a **single full-ring piece open at
the seam**: the first and last stations are the same point in space but different vertices on the
sheet.

Finally each piece is rigidly transformed into shop orientation — base girth along the bottom, top
girth above. When the unrolled strip lands the other way up it is **rotated 180°, never mirrored**: a
mirrored pattern is the opposite hand, and the fold marks would end up on the wrong face of the sheet.

## 5. Checks the app runs on itself

| Check | Meaning |
| --- | --- |
| Pattern accuracy | Largest developed-edge error against the true 3D length |
| Self-overlap | Segment-intersection test on each piece's cut outline |
| Re-entrant plan | Top opening leaving the base footprint — the surface folds back on itself |
| Facet shortfall | Chord girth against the true perimeter, at the chosen `N` |
| Fold angles | Dihedral angle across each interior edge; under 0.5° is flat, not a bend, and is drawn on MARK instead of BEND |

## 6. Numbers you can verify by hand

- **Concentric rect→rect area**
  `A = (X1+X2)·√(H² + ((Y1−Y2)/2)²) + (Y1+Y2)·√(H² + ((X1−X2)/2)²)`
- **Faceted cone frustum area**
  `A = N · (c1+c2)/2 · √(H² + (r1−r2)²)` with chord `c = 2R sin(π/N)` and apothem `r = R cos(π/N)`
- **Cylinder** develops to a rectangle of exactly girth × height
- **Volume** matches the prismatoid formula `V = H/6 · (A_base + 4·A_mid + A_top)`
- **Facet shortfall** (chord girth only): 2.56 % at N = 8, 1.15 % at 12, 0.64 % at 16, 0.41 % at 20, 0.29 % at 24
- **Weight**: `W = ρ · t · A · (1 + allowance)`

Each of these is a test in `tests/geometry.test.js` and `tests/develop.test.js`.

### Brake corners

The surface is built with sharp corners at mid-thickness. A real bend of angle `β`, inside radius `r` and K-factor
`K` is shorter by `2·tan(β/2)·(r + t/2) − β·(r + K·t)`. That strip is taken out along each fold between square
corners, which moves everything beyond the fold and leaves the flat faces their true size. Folds that touch a
rolled curve are left alone, because the curve already has its full arc length. Radius 0 means `r = t`; `K`
defaults to 0.44 and should come from the shop's own test bend. A seam on a corner is not a
bend: the two plates are cut square and touch along the inside corner line, so each stops `(t/2)·tan(β/2)` short of the
mid-thickness corner.

## 7. Miter bends

A bend of `θ` made from `n` straight pieces has `n − 1` joints. Each joint turns the run by `θ/(n−1)`, so
each joint plane is cut at

```
α = θ / (2(n − 1))
```

to the square section. The end pieces are half pieces, the `n − 2` middle pieces are full pieces. Every joint
plane contains the bend centre `C`, and each piece's straight axis is tangent to the radius-`R` arc — at its
middle for a middle piece, at its square end for an end piece. Piece `k` therefore spans centreline angles

```
end (inlet)   0        → α            tangent at 0
middle k      α+(k−1)2α → α+k·2α      tangent at the middle
end (outlet)  θ−α      → θ            tangent at θ
```

and the outlet face lands exactly where a smooth bend of radius `R` would put it: centre-to-face `R·tan(θ/2)`.

### Development

A piece is a straight prism, so it develops exactly by unrolling its section. Take a surface generator at girth
position `s` (true arc length from the seam) whose offset from the centreline toward the heel is `u(s)`. With the
inlet along +X and the bend turning toward +Z about `C = (0, 0, R)`, a point on that generator is

```
P(λ) = C + (R + u)·e_r(β_m) + v·ŷ + λ·t(β_m)      e_r(β) = (sin β, 0, −cos β), t(β) = (cos β, 0, sin β)
```

and the joint plane at angle `β` (normal `t(β)`) cuts it at

```
λ = (R + u) · tan(β − β_m)
```

So every generator of a middle piece runs `(R + u)·tan α` either side of the tangent line, and the pattern is
the set of points `(s, λ)`:

| Section | `u(s)` | Cut line | Pieces |
| --- | --- | --- | --- |
| Round, radius `r` | `r·cos(s/r)` | sine curve | heel `2(R+r)tan α`, throat `2(R−r)tan α` |
| Rectangle `W × H` | linear on each face | straight | cheeks are trapezoids, heel and throat are rectangles |
| Radiused rectangle | linear on the flats, `r·cos` on the corners | mixed | one wrapped blank |

Because `∮u ds = 0` for a section symmetric about its centre, the developed area is simply
**girth × centreline length**. The outlet end piece is the inlet end piece turned round, and all middle pieces
are identical, so only two unique patterns are needed (six, as panels, for a duct).

### Surfaces, nesting and welds

- *Neutral surface* (rolling from plate): girth `π(D − t)` for an OD-sized pipe. *Outside surface* (wrap-around
  template on existing pipe): girth `π·D`. Weight always uses the neutral surface.
- Cut from one straight length, consecutive pieces nest when every other piece is turned 180° about its axis
  (the joint planes then coincide), so the pipe needed is the sum of the centreline lengths plus kerf.
- A round joint is an ellipse with semi-axes `r` and `r / cos α`; its perimeter is the weld length per joint.

- Joint centres lie at `R / cos α` from the bend centre, because the straight piece axes are tangents to the arc.
- A corner radius moves with the surface: `r ∓ t/2` when the size is given outside or inside.

These are all tests in `tests/miter.test.js` and `tests/validation.test.js`.

## 8. Which way up is the pattern

- **Transitions** are drawn seen from **inside** the duct. Folds go up unless a line is tagged `DN`.
- **Miter pieces** are drawn seen from **outside** the duct, inlet side down.

Both are printed on the sheet. Turning a blank over gives the opposite hand.
