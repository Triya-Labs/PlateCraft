import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.localStorage ??= { getItem: () => null, setItem() {} };
const { fillFaces, seen } = await import('../src/ui/solid.js');
const { evaluatePart } = await import('../src/parts/evaluate.js');
const { presetParams } = await import('../src/core/presets.js');

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];

/** Depth where the line of sight through (x, y) meets the triangle, or null if it misses or grazes an edge. */
function meets([a, b, c], x, y) {
  const turns = [[a, b], [b, c], [c, a]].map(([p, q]) => ((q[0] - p[0]) * (y - p[1]) - (q[1] - p[1]) * (x - p[0])) / (Math.hypot(q[0] - p[0], q[1] - p[1]) || 1));
  if (!(turns.every((t) => t > 0.01) || turns.every((t) => t < -0.01))) return null;
  const n = cross(sub(b, a), sub(c, a));
  if (Math.abs(n[2]) < 1e-6 * Math.hypot(...n)) return null;
  return a[2] - ((x - a[0]) * n[0] + (y - a[1]) * n[1]) / n[2];
}

const SIZE = 60;
const blank = () => ({ data: new Uint8ClampedArray(SIZE * SIZE * 4), width: SIZE, height: SIZE });

test('every pixel shows the nearest face, also where one pipe runs into another', () => {
  for (const name of ['tray-lip', 'profile-lipped', 'profile-hem', 'cone-tap', 'square-elbow-vanes', 'node-k']) {
    const { model } = evaluatePart(presetParams(name));
    let overlaps = 0;
    for (let az = -170; az < 180; az += 70) for (const el of [-40, 15, 60]) {
      const A = (az * Math.PI) / 180, E = (el * Math.PI) / 180;
      const axes = [[-Math.sin(A), Math.cos(A), 0], [Math.sin(E) * Math.cos(A), Math.sin(E) * Math.sin(A), -Math.cos(E)], [Math.cos(E) * Math.cos(A), Math.cos(E) * Math.sin(A), Math.sin(E)]];
      const turned = model.verts.map((q) => axes.map((d) => dot(q, d)));
      const low = [0, 1].map((k) => Math.min(...turned.map((q) => q[k])));
      const scale = SIZE / Math.max(...[0, 1].map((k) => Math.max(...turned.map((q) => q[k])) - low[k]));
      const at = turned.map(([x, y, z]) => [(x - low[0]) * scale, (y - low[1]) * scale, z * scale]);
      const faces = model.tris.filter((t) => !t.degenerate).map((t, i) => ({ p: t.v.map((n) => at[n]), rgb: [i & 255, i >> 8, 0] }));
      const image = blank(), near = fillFaces(faces, image);
      for (let row = 0; row < SIZE; row += 2) for (let col = 0; col < SIZE; col += 2) {
        const hits = faces.map((f, i) => ({ i, z: meets(f.p, col + 0.5, row + 0.5) })).filter((h) => h.z !== null);
        if (!hits.length) continue;
        const best = Math.max(...hits.map((h) => h.z)), i = row * SIZE + col;
        assert.ok(near[i] >= best - 1e-2, `${name} at ${az}, ${el}: a farther face shows`);
        if (hits.length > 1 && Math.abs(near[i] - best) < 1e-2) {
          const shown = image.data[4 * i] + 256 * image.data[4 * i + 1];
          const z = meets(faces[shown].p, col + 0.5, row + 0.5);
          if (z !== null) { overlaps++; assert.ok(z >= best - 1e-2, `${name}: wrong colour`); }
        }
      }
    }
    assert.ok(overlaps > 300, `${name}: ${overlaps} overlaps compared`);
  }
});

test('a line is drawn only where no face hides it', () => {
  // A square in front of the middle of the picture.
  const near = fillFaces([{ p: [[20, 20, 5], [40, 20, 5], [40, 40, 5]], rgb: [0, 0, 0] }, { p: [[20, 20, 5], [40, 40, 5], [20, 40, 5]], rgb: [0, 0, 0] }], blank());
  const behind = seen([0, 30, 0], [60, 30, 0], near, SIZE, SIZE, 0.1);
  assert.equal(behind.length, 2);
  assert.ok(Math.abs(behind[0][1][0] - 20) < 4 && Math.abs(behind[1][0][0] - 40) < 4, JSON.stringify(behind));
  const front = seen([0, 30, 9], [60, 30, 9], near, SIZE, SIZE, 0.1);
  assert.deepEqual(front.map((run) => run.map((q) => q[0])), [[0, 60]]);
  assert.equal(seen([25, 30, 5], [35, 30, 5], near, SIZE, SIZE, 0.1).length, 1, 'a line on the face itself shows');
});
