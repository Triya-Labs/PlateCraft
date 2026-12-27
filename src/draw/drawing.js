/**
 * A tiny, renderer-agnostic 2D drawing model in real millimetres.
 *
 * Everything the app draws — flat patterns, plan and elevation views,
 * dimensions, notes — is built as a list of these primitives once, then handed
 * to the SVG renderer (screen and file) and the DXF writer. One geometry pass,
 * two outputs, no drift between what you see and what you cut.
 *
 * @module draw/drawing
 */

import { runBounds } from '../core/flat.js';

/** Layer names used across the app. */
export const LAYERS = {
  CUT: 'CUT',        // outline to be cut
  BEND: 'BEND',      // fold / triangulation lines
  DIM: 'DIM',        // dimension lines, arrows, dimension text
  TEXT: 'TEXT',      // point numbers and edge labels
  NOTE: 'NOTE',      // titles and notes
  CENTER: 'CENTER',  // centre lines
  HIDDEN: 'HIDDEN',  // hidden edges in views
  SEAM: 'SEAM',      // seam callouts
  MARK: 'MARK',      // marking-out lines (miter ordinates) — scribed, not folded
};

/** DXF colour index + screen role for every layer. */
export const LAYER_STYLE = {
  CUT: { color: 7, role: 'cut', width: 1.6 },
  BEND: { color: 4, role: 'bend', width: 0.9, dash: 'dashed' },
  DIM: { color: 1, role: 'dim', width: 0.7 },
  TEXT: { color: 3, role: 'text', width: 0.7 },
  NOTE: { color: 8, role: 'note', width: 0.7 },
  CENTER: { color: 5, role: 'center', width: 0.7, dash: 'center' },
  HIDDEN: { color: 8, role: 'hidden', width: 0.7, dash: 'dashed' },
  SEAM: { color: 6, role: 'seam', width: 1.2 },
  MARK: { color: 5, role: 'center', width: 0.6, dash: 'dashed' },
};

export class Drawing {
  constructor(name = 'drawing') {
    this.name = name;
    this.prims = [];
  }

  line(a, b, layer = LAYERS.CUT) {
    this.prims.push({ t: 'line', layer, a, b });
    return this;
  }

  /** A point may carry a bulge as its third value: a true arc to the next point (see core/flat.js). */
  poly(pts, layer = LAYERS.CUT, closed = false) {
    if (pts.length > 1) this.prims.push({ t: 'poly', layer, pts, closed });
    return this;
  }

  arc(c, r, a0, a1, layer = LAYERS.CUT) {
    this.prims.push({ t: 'arc', layer, c, r, a0, a1 });
    return this;
  }

  circle(c, r, layer = LAYERS.CUT) {
    this.prims.push({ t: 'circle', layer, c, r });
    return this;
  }

  /**
   * @param {number[]} p insertion point
   * @param {string} s text
   * @param {number} h cap height in mm
   * @param {Record<string, any>} [o] {rot, anchor:'start'|'middle'|'end', vAlign:'base'|'middle'|'top', layer}
   */
  text(p, s, h, o = {}) {
    this.prims.push({
      t: 'text', layer: o.layer || LAYERS.TEXT, p, s: String(s), h,
      rot: o.rot || 0, anchor: o.anchor || 'middle', vAlign: o.vAlign || 'base',
    });
    return this;
  }

  /** Filled polygon, used for arrow heads and dots. */
  solid(pts, layer = LAYERS.DIM) {
    this.prims.push({ t: 'solid', layer, pts });
    return this;
  }

  /** Append another drawing, offset by (dx, dy). */
  merge(other, dx = 0, dy = 0) {
    for (const p of other.prims) this.prims.push(offsetPrim(p, dx, dy));
    return this;
  }

  bounds() {
    let minx = Infinity, miny = Infinity, maxx = -Infinity, maxy = -Infinity;
    const acc = (p) => {
      if (!p) return;
      minx = Math.min(minx, p[0]); maxx = Math.max(maxx, p[0]);
      miny = Math.min(miny, p[1]); maxy = Math.max(maxy, p[1]);
    };
    for (const q of this.prims) {
      switch (q.t) {
        case 'line': acc(q.a); acc(q.b); break;
        case 'poly': {
          const r = runBounds(q.pts, q.closed);
          acc([r.minx, r.miny]); acc([r.maxx, r.maxy]); break;
        }
        case 'solid': q.pts.forEach(acc); break;
        case 'circle': acc([q.c[0] - q.r, q.c[1] - q.r]); acc([q.c[0] + q.r, q.c[1] + q.r]); break;
        case 'arc': {
          acc([q.c[0] - q.r, q.c[1] - q.r]); acc([q.c[0] + q.r, q.c[1] + q.r]); break;
        }
        case 'text': {
          const w = q.s.length * q.h * 0.62;
          const dx = q.anchor === 'middle' ? w / 2 : q.anchor === 'end' ? w : 0;
          acc([q.p[0] - dx, q.p[1] - q.h * 0.3]);
          acc([q.p[0] - dx + w, q.p[1] + q.h * 1.1]);
          break;
        }
        default: break;
      }
    }
    if (!Number.isFinite(minx)) return { minx: 0, miny: 0, maxx: 1, maxy: 1, w: 1, h: 1 };
    return { minx, miny, maxx, maxy, w: maxx - minx, h: maxy - miny };
  }

  isEmpty() { return this.prims.length === 0; }
}

function offsetPrim(p, dx, dy) {
  // A point may carry more than x and y (the bulge of an arc): keep it.
  const mv = (q) => [q[0] + dx, q[1] + dy, ...q.slice(2)];
  switch (p.t) {
    case 'line': return { ...p, a: mv(p.a), b: mv(p.b) };
    case 'poly': return { ...p, pts: p.pts.map(mv) };
    case 'solid': return { ...p, pts: p.pts.map(mv) };
    case 'circle': case 'arc': return { ...p, c: mv(p.c) };
    case 'text': return { ...p, p: mv(p.p) };
    default: return p;
  }
}

/** Flatten an arc primitive into points, for renderers without arc support. */
export function arcPoints(c, r, a0, a1, segments = 48) {
  const pts = [];
  const s = (a1 - a0) / segments;
  for (let i = 0; i <= segments; i++) {
    const a = ((a0 + s * i) * Math.PI) / 180;
    pts.push([c[0] + r * Math.cos(a), c[1] + r * Math.sin(a)]);
  }
  return pts;
}
