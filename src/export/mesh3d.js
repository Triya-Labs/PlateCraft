/**
 * 3D mesh exporters for the surface of any part.
 *
 * OBJ carries the surface as-is (quads split into the same triangles the
 * pattern is built from). STL is written binary for size and is what most
 * CAM/3D-print/BIM tools expect. Both are in millimetres.
 *
 * @module export/mesh3d
 */

import { sub, cross, norm3 } from '../core/vec.js';

/** Triangle list of the surface (optionally with the two openings capped). */
export function surfaceTriangles(built, { caps = false } = {}) {
  const model = built.shown || built;
  const out = model.tris.filter((t) => !t.degenerate).map((t) => t.v.map((i) => model.verts[i]));
  if (caps) {
    const fan = (ring, flip) => {
      const c = ring.reduce((a, p) => [a[0] + p[0], a[1] + p[1], a[2] + p[2]], [0, 0, 0]).map((v) => v / ring.length);
      for (let i = 0; i < ring.length; i++) {
        const p = ring[i], q = ring[(i + 1) % ring.length];
        if (Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]) < 1e-7) continue;
        out.push(flip ? [c, q, p] : [c, p, q]);
      }
    };
    fan(model.base, true);
    fan(model.top, false);
  }
  return out;
}

/** Wavefront OBJ text. */
export function toOBJ(model, opts = {}) {
  const tris = surfaceTriangles(model, opts);
  const keyOf = (p) => p.map((v) => v.toFixed(5)).join(',');
  const index = new Map();
  const verts = [];
  const faces = [];
  for (const t of tris) {
    const ids = t.map((p) => {
      const k = keyOf(p);
      if (!index.has(k)) { verts.push(p); index.set(k, verts.length); }
      return index.get(k);
    });
    if (new Set(ids).size === 3) faces.push(ids);
  }
  const p = model.params;
  const mode = p.mode || 'transition';
  const about = model.kind === 'miter' ? [`# miter: ${JSON.stringify(model.m)}`]
    : mode === 'transition' ? [`# base: ${JSON.stringify(p.base)}`, `# top:  ${JSON.stringify(p.top)}`]
      : [`# ${mode}: ${JSON.stringify(p[mode])}`];
  const L = ['# PlateCraft - surface mesh (millimetres)', ...about, `o ${{ miter: 'miter_bend', transition: 'duct_transition' }[mode] || mode.replace(/\W/g, '_')}`];
  for (const v of verts) L.push(`v ${v[0].toFixed(4)} ${v[1].toFixed(4)} ${v[2].toFixed(4)}`);
  for (const f of faces) L.push(`f ${f[0]} ${f[1]} ${f[2]}`);
  return L.join('\n');
}

/** Binary STL as an ArrayBuffer. */
export function toSTL(model, opts = {}) {
  const tris = surfaceTriangles(model, { caps: true, ...opts });
  const buf = new ArrayBuffer(84 + tris.length * 50);
  const dv = new DataView(buf);
  const header = 'PlateCraft - binary STL - millimetres';
  for (let i = 0; i < 80; i++) dv.setUint8(i, i < header.length ? header.charCodeAt(i) : 32);
  dv.setUint32(80, tris.length, true);
  let o = 84;
  for (const [a, b, c] of tris) {
    const nrm = norm3(cross(sub(b, a), sub(c, a)));
    for (const v of [nrm, a, b, c]) {
      dv.setFloat32(o, v[0], true); dv.setFloat32(o + 4, v[1], true); dv.setFloat32(o + 8, v[2], true);
      o += 12;
    }
    dv.setUint16(o, 0, true); o += 2;
  }
  return buf;
}

/** ASCII STL text (handy for diffing and for tests). */
export function toSTLAscii(model, opts = {}) {
  const tris = surfaceTriangles(model, { caps: true, ...opts });
  const L = ['solid platecraft'];
  for (const [a, b, c] of tris) {
    const nrm = norm3(cross(sub(b, a), sub(c, a)));
    L.push(`  facet normal ${nrm.map((v) => v.toFixed(6)).join(' ')}`);
    L.push('    outer loop');
    for (const v of [a, b, c]) L.push(`      vertex ${v.map((x) => x.toFixed(4)).join(' ')}`);
    L.push('    endloop', '  endfacet');
  }
  L.push('endsolid platecraft');
  return L.join('\n');
}
