import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.localStorage ??= { getItem: () => null, setItem() {} };
const { paintOrder } = await import('../src/ui/canvas.js');
const { evaluatePart } = await import('../src/parts/evaluate.js');
const { presetParams } = await import('../src/core/presets.js');

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** Depth where the view line through (x, y) meets the face, or null if it misses or grazes an edge. */
function meets(face, x, y, right, up, eye) {
  const s = face.p.map((q) => [dot(q, right), dot(q, up)]);
  const turns = s.map(([px, py], i) => {
    const [qx, qy] = s[(i + 1) % s.length];
    return ((qx - px) * (y - py) - (qy - py) * (x - px)) / (Math.hypot(qx - px, qy - py) || 1);
  });
  if (!(turns.every((t) => t > 0.01) || turns.every((t) => t < -0.01))) return null;
  const facing = dot(face.normal, eye);
  if (Math.abs(facing) < 1e-6) return null;
  return (dot(face.normal, face.p[0]) - x * dot(face.normal, right) - y * dot(face.normal, up)) / facing;
}

test('flat-sided parts are painted so that nearer faces cover farther ones', () => {
  for (const name of ['tray-lip', 'profile-lipped', 'profile-hem']) {
    const { model } = evaluatePart(presetParams(name));
    let compared = 0;
    for (let az = -170; az < 180; az += 35) for (const el of [-40, 15, 26, 60]) {
      const A = (az * Math.PI) / 180, E = (el * Math.PI) / 180;
      const right = [-Math.sin(A), Math.cos(A), 0];
      const up = [-Math.sin(E) * Math.cos(A), -Math.sin(E) * Math.sin(A), Math.cos(E)];
      const eye = [Math.cos(E) * Math.cos(A), Math.cos(E) * Math.sin(A), Math.sin(E)];
      const faces = paintOrder(model, new Map(), eye);
      const xs = model.verts.map((q) => dot(q, right)), ys = model.verts.map((q) => dot(q, up));
      const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
      for (let i = 1; i < 24; i++) for (let j = 1; j < 24; j++) {
        const x = x0 + ((x1 - x0) * i) / 24.1, y = y0 + ((y1 - y0) * j) / 24.1;
        const depths = faces.map((f) => meets(f, x, y, right, up, eye)).filter((d) => d !== null);
        for (let k = 1; k < depths.length; k++) { compared++; assert.ok(depths[k] >= depths[k - 1] - 1e-6, `${name} at ${az}, ${el}`); }
      }
    }
    assert.ok(compared > 1000, `${name}: ${compared} overlaps compared`);
  }
});
