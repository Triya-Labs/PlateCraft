/**
 * Marks that show where to stiffen large flat panels: a cross-break from corner
 * to corner, beads, or the lines where stiffeners are fixed.
 *
 * They are lines to work to and change no cut size. A panel is a four-sided
 * flat area between folds and cut edges. Triangles get none. Shapes whose walls
 * are rolled do not offer it.
 *
 * @module core/stiffen
 */

export const STIFFEN = { type: 'none', spacing: 600, min: 450 };
export const STIFFEN_TYPES = [['none', 'None'], ['cross', 'Cross-break'], ['bead', 'Beads'], ['stiffener', 'Stiffeners']];
const NAMES = { cross: 'Cross-break', bead: 'Bead', stiffener: 'Stiffener' };
/** Cross-breaks and beads stop short of the edges and folds. */
const CLEAR = 10;

const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
const len = (v) => Math.hypot(v[0], v[1]);
const at = (a, b, s) => [a[0] + (b[0] - a[0]) * s, a[1] + (b[1] - a[1]) * s];
/** Distance from p to the segment a–b. */
function apart(p, a, b) {
  const u = sub(b, a), L2 = u[0] ** 2 + u[1] ** 2;
  const s = L2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * u[0] + (p[1] - a[1]) * u[1]) / L2)) : 0;
  return len(sub(p, at(a, b, s)));
}

/** Cut the outline along every fold. Each area is a list of points; `arc` marks points on an arc. */
function areasOf(flat) {
  let areas = [flat.outline.map((p, i) => ({ p: [p[0], p[1]], arc: !!(p[2] || flat.outline.at(i - 1)[2]) }))];
  for (const f of flat.folds) {
    areas = areas.flatMap((ring) => {
      const n = ring.length;
      const spot = (q) => {
        for (let i = 0; i < n; i++) if (apart(q, ring[i].p, ring[(i + 1) % n].p) < 0.01) return i;
        return -1;
      };
      const i = spot(f.a), j = spot(f.b);
      if (i < 0 || j < 0 || i === j) return [ring];
      const walk = (from, to) => { const out = []; for (let k = (from + 1) % n; ; k = (k + 1) % n) { out.push(ring[k]); if (k === to) break; } return out; };
      const A = { p: f.a, arc: false }, B = { p: f.b, arc: false };
      return [[A, ...walk(i, j), B], [B, ...walk(j, i), A]];
    });
  }
  return areas;
}

/** The four corners of an area, or null when it is not a flat four-sided one. */
function corners(area, tol) {
  if (area.some((q) => q.arc)) return null;
  let pts = area.map((q) => q.p).filter((p, i, all) => len(sub(p, all[(i + 1) % all.length])) > 1e-3);
  for (;;) {
    if (pts.length <= 3) return null;
    const off = pts.map((p, i) => apart(p, pts.at(i - 1), pts[(i + 1) % pts.length]));
    const least = Math.min(...off);
    if (least > tol) break;
    pts = pts.filter((_, i) => i !== off.indexOf(least));
  }
  return pts.length === 4 ? pts : null;
}

/** Edge ids found along one side of a panel. */
function idsAlong(flat, a, b) {
  const mid = at(a, b, 0.5), n = flat.outline.length;
  let best = '', d = 5;
  for (const e of flat.edges) {
    const count = ((e.to - e.from + n - 1) % n) + 1;
    for (let k = 0; k < count; k++) {
      const x = apart(mid, flat.outline[(e.from + k) % n], flat.outline[(e.from + k + 1) % n]);
      if (x < d) { d = x; best = e.id; }
    }
  }
  return best;
}

/**
 * The panels of a net pattern, corners first. Sides 0 and 2 run across the
 * flow, sides 1 and 3 along it. `seam` is the side that lies on a seam, or -1.
 * @returns {{q:number[][], seam:number}[]}
 */
export function panelsOf(flat) {
  if (!flat.outline || flat.outline.length < 4 || flat.holes.length) return [];
  const tol = Math.max(0.01, ...flat.folds.map((f) => 2 * ((f.radius || 0) + (flat.thickness || 0))));
  return areasOf(flat).flatMap((area) => {
    const q = corners(area, tol);
    if (!q) return [];
    const ids = q.map((p, i) => idsAlong(flat, p, q[(i + 1) % 4]));
    const end = (i) => /^(end|joint)/.test(ids[i]) || /^(end|joint)/.test(ids[i + 2]);
    const seam = (i) => /^(seam|corner)/.test(ids[i]) || /^(seam|corner)/.test(ids[i + 2]);
    const turn = (k) => ({ q: q.map((_, i) => q[(i + k) % 4]), seam: [1, 3].find((i) => /^seam/.test(ids[(i + k) % 4])) ?? -1 });
    if (end(0) || (!end(1) && seam(1))) return [turn(0)];
    return end(1) || seam(0) ? [turn(1)] : [];
  });
}

const clear = (a, b, by) => { const L = len(sub(b, a)); return L > 4 * by ? [at(a, b, by / L), at(a, b, 1 - by / L)] : [a, b]; };

/**
 * Lines for one flat, as marks.
 * @param {Record<string, any>} flat net pattern
 * @param {Record<string, any>} settings params.stiffen
 * @param {boolean} [halved] the seams run up the middle of walls, so a panel beside one is half a wall
 */
export function stiffenMarks(flat, settings, halved = false) {
  const s = { ...STIFFEN, ...settings }, name = NAMES[s.type], spacing = Number(s.spacing), min = Number(s.min) || 0;
  if (!name || flat.approx || flat.template || (s.type !== 'cross' && !(spacing > 0))) return [];
  const gap = CLEAR + Math.max(0, ...flat.folds.map((f) => (f.allowance || 0) / 2));
  return panelsOf(flat).flatMap(({ q, seam }) => {
    const half = halved && seam > 0;
    const width = (half ? 2 : 1) * Math.max(len(sub(q[1], q[0])), len(sub(q[2], q[3])));
    const long = Math.max(len(sub(q[2], q[1])), len(sub(q[3], q[0])));
    if (width <= min || long < min / 3) return []; // a collar needs nothing, however wide
    if (s.type === 'cross' && half) {
      // Half of a cross: from the far corners to where the diagonals of the whole wall meet, on the seam.
      const [lo, hi, a, b] = seam === 1 ? [q[1], q[2], q[0], q[3]] : [q[0], q[3], q[1], q[2]];
      const w0 = len(sub(a, lo)), w1 = len(sub(b, hi)), mid = at(lo, hi, w0 / (w0 + w1));
      return [a, b].map((c) => ({ a: clear(c, mid, gap)[0], b: mid, label: name, kind: 'cross' }));
    }
    if (s.type === 'cross') return [[q[0], q[2]], [q[1], q[3]]].map(([a, b]) => { const [p, r] = clear(a, b, gap); return { a: p, b: r, label: name, kind: 'cross' }; });
    const n = Math.min(200, Math.ceil(long / spacing - 1e-9) - 1);
    return Array.from({ length: Math.max(0, n) }, (_, i) => {
      const f = (i + 1) / (n + 1), a = at(q[0], q[3], f), b = at(q[1], q[2], f);
      const [p, r] = s.type === 'bead' ? clear(a, b, gap) : [a, b];
      return { a: p, b: r, label: name, kind: s.type };
    });
  });
}

const KINDS = new Set(Object.keys(NAMES));
export const isStiffening = (mark) => KINDS.has(mark.kind);

/** Net flats with their stiffening lines added. */
export const addStiffening = (flats, settings, halved = false) => (settings && settings.type !== 'none'
  ? flats.map((f) => { const lines = f.ok === false ? [] : stiffenMarks(f, settings, halved); return lines.length ? { ...f, marks: [...f.marks, ...lines] } : f; }) : flats);

/** What to buy or run: lines and their total length for each blank. */
export function stiffenTable(flats) {
  return flats.flatMap((f) => {
    const own = f.marks.filter(isStiffening);
    return own.length ? [[f.tag, own[0].label, own.length * f.qty, own.reduce((s, m) => s + len(sub(m.b, m.a)), 0) * f.qty]] : [];
  });
}
