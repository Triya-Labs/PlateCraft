/**
 * Interactive 3D preview of the transition surface.
 *
 * Deliberately a dependency-free canvas renderer: triangles are sorted back to
 * front and painted, which is exact enough for a convex-ish sheet-metal shell
 * and keeps the whole app installable as a few small files with no WebGL
 * context to lose.
 *
 * @module ui/viewer3d
 */

import { sub, cross, norm3, dot, add, mul } from '../core/vec.js';
import { currentTheme } from './theme.js';

const PAL = {
  light: {
    bg: '#f4f7fa', grid: '#dae1e9', gridAxis: '#b3bfcc',
    face: [26, 132, 168], ambient: 0.46, wire: '#0c4256', tri: '#67a1b5',
    ring: '#083d51', seam: '#b3401f', text: '#6d7a88',
  },
  dark: {
    bg: '#080d12', grid: '#16222c', gridAxis: '#2b3d49',
    face: [46, 150, 178], ambient: 0.16, wire: '#8fdcef', tri: '#2f7186',
    ring: '#bdf0ff', seam: '#e2a33b', text: '#8b98a6',
  },
};

export class Viewer3D {
  /** @param {HTMLCanvasElement} canvas */
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.model = null;
    this.dev = null;
    this.az = 42; this.el = 26; this.dist = 3000;
    this.radius = 1000;
    this.target = [0, 0, 0];
    this.pan = [0, 0];
    this._needFit = true;
    this.fov = 32;
    this.opts = { shade: true, wire: true, tri: true, seam: true, grid: true, spin: false };
    this._drag = null;
    this._raf = null;
    this._bind();
  }

  setModel(model, dev) {
    const before = this.model ? this.radius : 0;
    this.model = model;
    this.dev = dev;
    const r = boundingRadius(model);
    // Keep the camera while sizes are nudged; reframe when the job changes.
    if (!before || r > before * 1.35 || r < before * 0.74) this.fit();
    else { this.radius = r; this.draw(); }
  }

  setOptions(o) { Object.assign(this.opts, o); this.draw(); }

  setCamera(preset) {
    const p = { iso: [42, 26], front: [-90, 0], side: [0, 0], top: [-90, 89.5], back: [90, 0] }[preset];
    if (p) { [this.az, this.el] = p; }
    this.fit();
  }

  /**
   * Frame the whole model. The distance is finished inside draw(), where the
   * canvas aspect ratio is known — the tab may still be hidden when a new model
   * arrives, and a hidden canvas measures zero.
   */
  fit() {
    if (!this.model) return;
    const c = centre(this.model);
    this.target = c;
    this.radius = boundingRadius(this.model, c);
    this.pan = [0, 0];
    this._needFit = true;
    this.draw();
  }

  /** Camera basis and eye position for the current orbit angles. */
  _camera() {
    const a = (this.az * Math.PI) / 180, e = (this.el * Math.PI) / 180;
    const dir = [Math.cos(e) * Math.cos(a), Math.cos(e) * Math.sin(a), Math.sin(e)];
    const eye = add(this.target, mul(dir, this.dist));
    const fwd = norm3(mul(dir, -1));
    const worldUp = Math.abs(fwd[2]) > 0.999 ? [0, 1, 0] : [0, 0, 1];
    const right = norm3(cross(fwd, worldUp));
    const up = norm3(cross(right, fwd));
    return { eye, fwd, right, up };
  }

  draw() {
    const cv = this.canvas, ctx = this.ctx;
    const dpr = Math.min(2.5, window.devicePixelRatio || 1);
    const r = cv.getBoundingClientRect();
    const w = Math.max(1, Math.round(r.width * dpr)), h = Math.max(1, Math.round(r.height * dpr));
    if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
    const pal = PAL[currentTheme()] || PAL.light;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = pal.bg;
    ctx.fillRect(0, 0, w, h);
    if (!this.model) return;

    const halfV = (this.fov * Math.PI) / 360;
    if (this._needFit) {
      // Fit to whichever of the two field angles is tighter, with a margin.
      const halfH = Math.atan((w / h) * Math.tan(halfV));
      this.dist = (this.radius / Math.sin(Math.min(halfV, halfH))) * 1.06;
      this._needFit = false;
    }
    const cam = this._camera();
    const focal = (h / 2) / Math.tan(halfV);
    const cx = w / 2 + this.pan[0] * dpr, cy = h / 2 + this.pan[1] * dpr;
    const project = (p) => {
      const v = sub(p, cam.eye);
      const z = dot(v, cam.fwd);
      if (z < 1e-3) return null;
      return [cx + (focal * dot(v, cam.right)) / z, cy - (focal * dot(v, cam.up)) / z, z];
    };

    if (this.opts.grid) this._grid(ctx, project, pal, dpr);

    const M = this.model;
    const light = norm3(add(add(mul(cam.right, -0.45), mul(cam.up, 0.55)), mul(cam.fwd, -0.7)));
    const edgeKind = M.edgeKinds || this._edgeKinds();
    const fallback = M.edgeKinds ? 'none' : 'wire';

    const faces = [];
    for (const t of M.tris) {
      if (t.degenerate) continue;
      const p = t.v.map((i) => M.verts[i]);
      const s = p.map(project);
      if (s.some((q) => !q)) continue;
      faces.push({ t, s, z: (s[0][2] + s[1][2] + s[2][2]) / 3, p });
    }
    faces.sort((a, b) => b.z - a.z);

    const lw = Math.max(1, dpr * 0.9);
    for (const f of faces) {
      const [A, B, C] = f.s;
      if (this.opts.shade) {
        const n = norm3(cross(sub(f.p[1], f.p[0]), sub(f.p[2], f.p[0])));
        // Lambert with ambient, then a little lift toward white on lit faces.
        const lam = Math.abs(dot(n, light)) ** 0.85;
        const k = pal.ambient + (1 - pal.ambient) * lam;
        const c = pal.face;
        const mix = (v) => Math.round(Math.min(255, v * k + (255 - v) * lam * 0.28));
        ctx.fillStyle = `rgb(${mix(c[0])},${mix(c[1])},${mix(c[2])})`;
        ctx.beginPath();
        ctx.moveTo(A[0], A[1]); ctx.lineTo(B[0], B[1]); ctx.lineTo(C[0], C[1]); ctx.closePath();
        ctx.fill();
      }
      const [i, j, k2] = f.t.v;
      for (const [u, v, s1, s2] of [[i, j, A, B], [j, k2, B, C], [k2, i, C, A]]) {
        const kind = edgeKind.get(key(u, v)) || fallback;
        if (kind === 'none') continue;
        if (kind === 'tri' && !this.opts.tri) continue;
        if (kind !== 'tri' && !this.opts.wire && kind !== 'seam' && kind !== 'ring') continue;
        if (kind === 'seam' && !this.opts.seam) continue;
        ctx.strokeStyle = kind === 'seam' ? pal.seam : kind === 'ring' ? pal.ring : kind === 'tri' ? pal.tri : pal.wire;
        ctx.lineWidth = kind === 'seam' ? lw * 2.2 : kind === 'ring' ? lw * 1.7 : kind === 'tri' ? lw * 0.7 : lw;
        ctx.beginPath();
        ctx.moveTo(s1[0], s1[1]); ctx.lineTo(s2[0], s2[1]);
        ctx.stroke();
      }
    }
    this._hud();
  }

  /** Classify every mesh edge so the renderer can colour it. */
  _edgeKinds() {
    const M = this.model;
    const map = new Map();
    const seamRings = new Set((this.dev?.seam?.cuts) || []);
    for (let i = 0; i < M.M; i++) {
      const b0 = M.weldBase[i], b1 = M.weldBase[(i + 1) % M.M];
      const t0 = M.M + M.weldTop[i], t1 = M.M + M.weldTop[(i + 1) % M.M];
      if (b0 !== b1) map.set(key(b0, b1), 'ring');
      if (t0 !== t1) map.set(key(t0, t1), 'ring');
      map.set(key(b0, t0), seamRings.has(i) ? 'seam' : 'wire');
      const q = M.quads[i];
      map.set(key(q.diagonal[0], q.diagonal[1]), 'tri');
    }
    return map;
  }

  _grid(ctx, project, pal, dpr) {
    const M = this.model;
    let span = 0;
    for (const p of M.verts) span = Math.max(span, Math.abs(p[0]), Math.abs(p[1]));
    span = Math.max(span, 100) * 1.8;
    const pow = 10 ** Math.floor(Math.log10(span / 8));
    const step = [1, 2, 5, 10].map((m) => m * pow).find((v) => span / v <= 12) || pow;
    const n = Math.ceil(span / step);
    ctx.lineWidth = Math.max(0.6, dpr * 0.6);
    for (let i = -n; i <= n; i++) {
      const v = i * step;
      ctx.strokeStyle = i === 0 ? pal.gridAxis : pal.grid;
      for (const seg of [[[v, -n * step, 0], [v, n * step, 0]], [[-n * step, v, 0], [n * step, v, 0]]]) {
        const a = project(seg[0]), b = project(seg[1]);
        if (!a || !b) continue;
        ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();
      }
    }
  }

  _hud() {
    const el = document.getElementById('hud3d');
    if (!el || !this.model) return;
    const m = this.model.metrics;
    el.textContent = `az ${this.az.toFixed(0)}° · el ${this.el.toFixed(0)}° · ${m.triangleCount} elements · ${m.areaM2.toFixed(3)} m²`;
  }

  startSpin(on) {
    this.opts.spin = on;
    if (this._raf) cancelAnimationFrame(this._raf);
    if (!on) return;
    let last = performance.now();
    const step = (t) => {
      if (!this.opts.spin) return;
      this.az = (this.az + (t - last) * 0.02) % 360;
      last = t;
      this.draw();
      this._raf = requestAnimationFrame(step);
    };
    this._raf = requestAnimationFrame(step);
  }

  _bind() {
    const cv = this.canvas;
    cv.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.dist = Math.max(1, this.dist * Math.exp(e.deltaY * 0.0012));
      this.draw();
    }, { passive: false });

    cv.addEventListener('pointerdown', (e) => {
      cv.setPointerCapture(e.pointerId);
      this._drag = { x: e.clientX, y: e.clientY, pan: e.shiftKey || e.button === 1 || e.button === 2 };
    });
    cv.addEventListener('contextmenu', (e) => e.preventDefault());
    cv.addEventListener('pointermove', (e) => {
      if (!this._drag) return;
      const dx = e.clientX - this._drag.x, dy = e.clientY - this._drag.y;
      if (this._drag.pan) {
        this.pan = [this.pan[0] + dx, this.pan[1] + dy];
      } else {
        this.az -= dx * 0.4;
        this.el = Math.max(-89, Math.min(89, this.el + dy * 0.35));
      }
      this._drag.x = e.clientX; this._drag.y = e.clientY;
      this.draw();
    });
    const end = () => { this._drag = null; };
    cv.addEventListener('pointerup', end);
    cv.addEventListener('pointercancel', end);
    cv.addEventListener('dblclick', () => this.fit());
    new ResizeObserver(() => this.draw()).observe(cv);
    document.addEventListener('themechange', () => this.draw());
  }
}

const key = (a, b) => (a < b ? `${a}_${b}` : `${b}_${a}`);

function centre(model) {
  let c = [0, 0, 0];
  for (const p of model.verts) c = add(c, p);
  return mul(c, 1 / model.verts.length);
}

function boundingRadius(model, c = centre(model)) {
  let r = 1;
  for (const p of model.verts) r = Math.max(r, Math.hypot(p[0] - c[0], p[1] - c[1], p[2] - c[2]));
  return r;
}
