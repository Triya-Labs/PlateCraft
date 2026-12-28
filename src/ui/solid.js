/**
 * Fills the faces of a 3D part pixel by pixel, keeping the nearest one at each
 * pixel. Sorting whole faces by distance cannot get parts right where one pipe
 * runs into another, and this needs no WebGL.
 *
 * Works in picture coordinates: x to the right, y down, z towards the viewer.
 *
 * @module ui/solid
 */

/** Room to work in, kept between frames. */
let store = { size: 0, near: new Float32Array(0) };

/**
 * @param {{p:number[][], rgb:number[]}[]} faces triangles, each corner as [x, y, z]
 * @param {{data:Uint8ClampedArray|Uint8Array, width:number, height:number}} image RGBA, empty
 * @returns {Float32Array} depth of the nearest face at each pixel, -Infinity where there is none
 */
export function fillFaces(faces, { data, width, height }) {
  const size = width * height;
  if (store.size < size) store = { size, near: new Float32Array(size) };
  const near = store.near.subarray(0, size).fill(-Infinity);
  const pixels = new Uint32Array(data.buffer, data.byteOffset, size);
  for (const { p: [a, b, c], rgb } of faces) {
    const area = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    if (Math.abs(area) < 1e-9) continue; // seen edge on
    const dzdx = ((b[2] - a[2]) * (c[1] - a[1]) - (c[2] - a[2]) * (b[1] - a[1])) / area;
    const dzdy = ((c[2] - a[2]) * (b[0] - a[0]) - (b[2] - a[2]) * (c[0] - a[0])) / area;
    const paint = (255 << 24) | (rgb[2] << 16) | (rgb[1] << 8) | rgb[0];
    const top = Math.max(0, Math.ceil(Math.min(a[1], b[1], c[1]) - 0.5)), bottom = Math.min(height - 1, Math.floor(Math.max(a[1], b[1], c[1]) - 0.5));
    for (let row = top; row <= bottom; row++) {
      const y = row + 0.5;
      // Where this row enters and leaves the triangle.
      let from = Infinity, to = -Infinity;
      for (const [u, v] of [[a, b], [b, c], [c, a]]) {
        if ((u[1] <= y) === (v[1] <= y)) continue;
        const x = u[0] + ((y - u[1]) * (v[0] - u[0])) / (v[1] - u[1]);
        if (x < from) from = x;
        if (x > to) to = x;
      }
      const first = Math.max(0, Math.ceil(from - 0.5)), last = Math.min(width - 1, Math.floor(to - 0.5));
      let z = a[2] + (first + 0.5 - a[0]) * dzdx + (y - a[1]) * dzdy;
      for (let i = row * width + first, end = row * width + last; i <= end; i++, z += dzdx) {
        if (z > near[i]) { near[i] = z; pixels[i] = paint; }
      }
    }
  }
  return near;
}

/**
 * The parts of a line that no face hides, as pairs of ends.
 * @param {number[]} a [x, y, z]
 * @param {number[]} b
 * @param {number} slack how far behind the nearest face a line may be and still count as on it
 * @returns {number[][][]}
 */
export function seen(a, b, near, width, height, slack) {
  const steps = Math.max(1, Math.ceil(Math.max(Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1])) / 2));
  const at = (t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  const shows = (t) => {
    const [x, y, z] = at(t), col = Math.floor(x), row = Math.floor(y);
    // A line lies on the edge of its own faces, so any pixel beside it may show it.
    for (let r = row - 1; r <= row + 1; r++) for (let c = col - 1; c <= col + 1; c++) {
      if (r < 0 || c < 0 || r >= height || c >= width || z >= near[r * width + c] - slack) return true;
    }
    return false;
  };
  const out = [];
  let start = -1;
  for (let i = 0; i <= steps; i++) {
    const on = shows((i + 0.5) / (steps + 1));
    if (on && start < 0) start = i;
    if (start >= 0 && (!on || i === steps)) { out.push([at(start / (steps + 1)), at((on ? i + 1 : i) / (steps + 1))]); start = -1; }
  }
  return out;
}
