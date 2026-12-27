/**
 * 3D preview of a part, in the form the viewer and the OBJ/STL export read.
 * @module core/flat/mesh
 */

import { triArea } from '../vec.js';

const key = (a, b) => (a < b ? `${a}_${b}` : `${b}_${a}`);

export class Mesh {
  constructor() { this.verts = []; this.tris = []; this.edgeKinds = new Map(); }

  _tri(a, b, c, tag) {
    const A = triArea(this.verts[a], this.verts[b], this.verts[c]);
    this.tris.push({ v: [a, b, c], quad: 0, area: A, degenerate: A < 1e-9, tag });
    for (const [p, q] of [[a, b], [b, c], [c, a]]) if (!this.edgeKinds.has(key(p, q))) this.edgeKinds.set(key(p, q), 'none');
  }

  _edge(a, b, kind) { this.edgeKinds.set(key(a, b), kind); }

  /** A surface between rows of points: `rows[i][j]`. Row ends are drawn as rings. */
  grid(rows, { closed = false, seams = [], wires = [], tag = '' } = {}) {
    const at = rows.map((r) => r.map((p) => this.verts.push(p) - 1));
    const n = rows[0].length, m = closed ? n : n - 1;
    for (let i = 0; i < rows.length - 1; i++) {
      for (let j = 0; j < m; j++) {
        const k = (j + 1) % n;
        this._tri(at[i][j], at[i][k], at[i + 1][k], tag);
        this._tri(at[i][j], at[i + 1][k], at[i + 1][j], tag);
      }
      seams.forEach((j) => this._edge(at[i][j], at[i + 1][j], 'seam'));
      wires.forEach((j) => this._edge(at[i][j], at[i + 1][j], 'wire'));
    }
    for (const i of [0, rows.length - 1]) for (let j = 0; j < m; j++) this._edge(at[i][j], at[i][(j + 1) % n], 'ring');
    return this;
  }

  /** A flat polygon in space, cut into triangles that wind the way it does. `map` takes plan points to 3D. */
  polygon(pts2, map, kind = 'wire', tag = '') {
    const ids = pts2.map((p) => this.verts.push(map(p)) - 1);
    const n = ids.length, area = pts2.reduce((s, p, i) => s + p[0] * pts2[(i + 1) % n][1] - p[1] * pts2[(i + 1) % n][0], 0);
    if (area > 0) for (const [a, b, c] of earClip(pts2)) this._tri(ids[a], ids[b], ids[c], tag);
    else for (const [a, b, c] of earClip(pts2.slice().reverse())) this._tri(ids[n - 1 - c], ids[n - 1 - b], ids[n - 1 - a], tag);
    ids.forEach((id, i) => this._edge(id, ids[(i + 1) % ids.length], kind));
    return this;
  }

  /** The four walls of a rectangular tube, corner to corner through the rings. */
  tube(rings, folded = [], tag = '') {
    const at = rings.map((r) => r.map((p) => this.verts.push(p) - 1));
    for (let i = 0; i < rings.length - 1; i++) {
      for (let j = 0; j < 4; j++) {
        const k = (j + 1) % 4;
        this._tri(at[i][j], at[i][k], at[i + 1][k], tag);
        this._tri(at[i][j], at[i + 1][k], at[i + 1][j], tag);
        this._edge(at[i][j], at[i + 1][j], folded.includes(j) ? 'wire' : 'seam');
        if (i) this._edge(at[i][j], at[i][k], 'wire');
      }
    }
    for (const i of [0, rings.length - 1]) for (let j = 0; j < 4; j++) this._edge(at[i][j], at[i][(j + 1) % 4], 'ring');
    return this;
  }

  done() { return { verts: this.verts, tris: this.tris, edgeKinds: this.edgeKinds }; }
}

/** Triangles of a simple anticlockwise polygon, as index triples. */
export function earClip(pts) {
  const area2 = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  // An outline bridged to a hole passes the same spot twice; that must not block an ear.
  const same = (p, q) => Math.abs(p[0] - q[0]) < 1e-9 && Math.abs(p[1] - q[1]) < 1e-9;
  const idx = pts.map((_, i) => i);
  const out = [];
  let guard = pts.length * pts.length;
  while (idx.length > 3 && guard-- > 0) {
    let done = false;
    for (let i = 0; i < idx.length; i++) {
      const [a, b, c] = [idx[(i - 1 + idx.length) % idx.length], idx[i], idx[(i + 1) % idx.length]];
      const A = area2(pts[a], pts[b], pts[c]);
      if (A < -1e-9) continue;
      const blocked = A > 1e-9 && idx.some((j) => j !== a && j !== b && j !== c && ![a, b, c].some((k) => same(pts[j], pts[k]))
        && area2(pts[a], pts[b], pts[j]) >= -1e-9 && area2(pts[b], pts[c], pts[j]) >= -1e-9 && area2(pts[c], pts[a], pts[j]) >= -1e-9);
      if (blocked) continue;
      if (A > 1e-9) out.push([a, b, c]);
      idx.splice(i, 1);
      done = true;
      break;
    }
    if (!done) break;
  }
  if (idx.length === 3) out.push([idx[0], idx[1], idx[2]]);
  return out;
}
