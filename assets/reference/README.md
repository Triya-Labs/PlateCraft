# Reference material

## `duct-geometries.svg` / `.png`

The geometry catalogue, **generated from the app's own engine** — plan and elevation of every built-in
arrangement, laid out the way the original shop drawing set is. Regenerate after editing
`src/core/presets.js`:

```bash
npm run catalogue
```

It reproduces the specification set (rect→rect straight / offset / inclined, rect→round concentric /
radiused / offset / inclined, radiused rect→rect and radiused rect→rect inclined) and adds the
round-, oval- and ellipse-ended combinations the same engine covers.

## Original source images

The project was specified from two hand-supplied images, `Duct_geometries.jpg` (the shop drawing
catalogue) and `3D_view_reference.jpg` (the 3D preview style). They were provided in conversation
rather than in the repository, so the binary originals are not committed here. Drop them into this
folder if you want them alongside the generated sheet — nothing in the app or the tests depends on
them.
