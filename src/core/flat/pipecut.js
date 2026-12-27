/**
 * Where one round pipe meets another.
 *
 * The main pipe lies along x with its axis through the origin. The branch axis
 * leaves the main axis plane at `beta` from +x, rising toward +z, and is moved
 * sideways by `offset` along y. Round the branch, angle 0 is the side leaning
 * over the main (the crotch, on the +x side) and 180° is the heel.
 *
 * @module core/flat/pipecut
 */

/** Distance along the branch from the main's centre plane to a cylinder of radius R. */
export function reachAt(R, rho, a, beta, offset) {
  const y = offset + rho * Math.sin(a);
  const z2 = R * R - y * y;
  if (z2 < 0) return null;
  return (Math.sqrt(z2) + rho * Math.cos(a) * Math.cos(beta)) / Math.sin(beta);
}

/**
 * Cut line for a branch wall from radius `ri` to `ro` sitting on radius R. A
 * torch or laser cuts square through the plate, so every line is cut to the
 * first point of its wall to touch: the branch then fits without grinding and
 * any gap is on the side left open for weld.
 */
export function fitCut(R, ri, ro, a, beta, offset) {
  const f = (rho) => reachAt(R, rho, a, beta, offset);
  // The wall may overhang the main; only the part above it can touch.
  const s = Math.sin(a);
  let hi = ro;
  if (Math.abs(offset + ro * s) > R) hi = (Math.sign(offset + ro * s) * R - offset) / s;
  if (hi <= ri || ro - ri < 1e-12) return f(ri);
  return f(peak(f, ri, Math.min(hi, ro) - (hi < ro ? 1e-9 : 0)));
}

/** Position of the largest value of a concave function on [a, b]. */
export function peak(f, a, b) {
  const g = (Math.sqrt(5) - 1) / 2;
  let lo = a, hi = b;
  for (let i = 0; i < 60 && hi - lo > 1e-9; i++) {
    const p = hi - g * (hi - lo), q = lo + g * (hi - lo);
    if (f(p) < f(q)) lo = p; else hi = q;
  }
  const m = (lo + hi) / 2;
  return [a, b].reduce((best, x) => (f(x) > f(best) ? x : best), m);
}

/**
 * Hole in the main for a cylinder of radius `rho` passing through its wall from
 * Ra to Rb. The hole is cut square to the plate, so it has to clear the branch
 * at every depth: it is the outline of all the depths together.
 *
 * @returns {{a:number, lo:number, hi:number}[]} main angle from the crown, with the
 *          hole's extent along x at that angle
 */
export function holeSections(Ra, Rb, rho, beta, offset, samples = 180) {
  const at = (y, R) => Math.asin(Math.max(-1, Math.min(1, y / R)));
  const y0 = offset - rho, y1 = offset + rho;
  const a0 = Math.min(at(y0, Ra), at(y0, Rb)), a1 = Math.max(at(y1, Ra), at(y1, Rb));
  const cot = Math.cos(beta) / Math.sin(beta);
  const out = [];
  for (let i = 0; i <= samples; i++) {
    // Close spacing at the two ends, where the outline turns back on itself.
    const a = (a0 + a1) / 2 - ((a1 - a0) / 2) * Math.cos((Math.PI * i) / samples);
    const s = Math.sin(a), c = Math.cos(a);
    // Depths at which the branch reaches this angle at all.
    let from = Ra, to = Rb;
    if (s > 1e-12) { from = Math.max(from, y0 / s); to = Math.min(to, y1 / s); }
    if (s < -1e-12) { from = Math.max(from, y1 / s); to = Math.min(to, y0 / s); }
    if (to < from) to = from;
    const half = (R) => Math.sqrt(Math.max(0, rho * rho - (R * s - offset) ** 2)) / Math.sin(beta);
    const hiAt = (R) => R * c * cot + half(R), loAt = (R) => -(R * c * cot - half(R));
    out.push({ a, hi: hiAt(peak(hiAt, from, to)), lo: -loAt(peak(loAt, from, to)) });
  }
  return out;
}
