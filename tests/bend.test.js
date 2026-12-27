import test from 'node:test';
import assert from 'node:assert/strict';
import { bendAllowance, bendDeduction, insideSetback, midSetback, outsideSetback, DEFAULT_K } from '../src/core/bend.js';

const close = (a, b, tol = 1e-9, msg = '') => assert.ok(Math.abs(a - b) <= tol, `${msg} expected ${b}, got ${a}`);

test('a square bend matches the hand calculation', () => {
  // t = 3, r = 3, K = 0.44: BA = (π/2)(3 + 1.32) = 6.7858; outside setback 6.
  close(bendAllowance(Math.PI / 2, 3, 3, 0.44), 6.785840131753953);
  close(outsideSetback(Math.PI / 2, 3, 3), 6);
  close(bendDeduction(Math.PI / 2, 3, 3, 0.44), 12 - 6.785840131753953);
});

test('allowance is the length of the neutral arc, integrated point by point', () => {
  for (const [deg, r, t, k] of [[90, 3, 3, 0.44], [45, 2, 1.5, 0.33], [135, 10, 6, 0.5], [180, 1, 1, 0.4]]) {
    const a = (deg * Math.PI) / 180, n = 20000;
    let s = 0;
    const at = (i) => [(r + k * t) * Math.cos((a * i) / n), (r + k * t) * Math.sin((a * i) / n)];
    for (let i = 0; i < n; i++) s += Math.hypot(at(i + 1)[0] - at(i)[0], at(i + 1)[1] - at(i)[1]);
    close(bendAllowance(a, r, t, k), s, 1e-6);
  }
});

test('setbacks reach the crossing of the two offset faces', () => {
  for (const deg of [30, 90, 120]) {
    const a = (deg * Math.PI) / 180, r = 4, t = 3;
    for (const [f, d] of [[insideSetback, 0], [midSetback, t / 2], [outsideSetback, t]]) {
      // Face 1 is y = 0 up to the tangent point x = 0; face 2 is tangent after turning by a.
      const R = r + d, p = [R * Math.sin(a), R - R * Math.cos(a)];
      close(f(a, r, t), p[0] - p[1] / Math.tan(a), 1e-9, `${deg} at depth ${d}`);
    }
  }
});

test('the flat length does not depend on where the flanges are measured', () => {
  const a = Math.PI / 2, r = 3, t = 3;
  const inside = 100;
  const flat = (len, ref) => 2 * len - bendDeduction(a, r, t, DEFAULT_K, ref);
  close(flat(inside, 'id'), flat(inside + t / 2, 'mean'));
  close(flat(inside, 'id'), flat(inside + t, 'od'));
});
