/**
 * Pan / zoom viewport for a Drawing, backed by an SVG element.
 *
 * Zooming manipulates the viewBox rather than a CSS transform, so text and
 * geometry stay crisp at any magnification and the scale bar can report a real
 * ratio. Line weights are non-scaling, matching CAD behaviour.
 *
 * @module ui/viewport2d
 */

import { renderSVG, fitViewBox, PALETTES } from '../render/svg.js';
import { currentTheme } from './theme.js';

export class Viewport2D {
  /** @param {HTMLElement} host a `.stage` element */
  constructor(host) {
    this.host = host;
    this.drawing = null;
    this.viewBox = null;
    this.svg = null;
    this._drag = null;
    this._pinch = null;
    host.insertAdjacentHTML('beforeend',
      '<div class="scalebar"><div class="bar"></div><span></span></div><div class="hud"></div>');
    this.scalebar = host.querySelector('.scalebar');
    this.hud = host.querySelector('.hud');
    this._bind();
  }

  /**
   * Replace the drawing. The current pan/zoom is kept while you tweak a
   * dimension, but a drawing that has changed size or moved substantially
   * (a new preset, a different piece count) refits itself — otherwise the
   * pattern can end up off screen.
   */
  setDrawing(drawing, { refit = false } = {}) {
    const first = !this.drawing;
    this.drawing = drawing;
    this.render();
    if (first || refit || !this.viewBox || this._changedALot(drawing)) this.fit();
    else this._apply();
  }

  _changedALot(drawing) {
    const b = drawing.bounds();
    const p = this._fitBounds;
    if (!p) return true;
    const scale = Math.max(b.w / Math.max(p.w, 1e-6), b.h / Math.max(p.h, 1e-6));
    if (scale > 1.35 || scale < 0.74) return true;
    const span = Math.max(p.w, p.h, 1e-6);
    const dx = (b.minx + b.maxx) / 2 - (p.minx + p.maxx) / 2;
    const dy = (b.miny + b.maxy) / 2 - (p.miny + p.maxy) / 2;
    return Math.hypot(dx, dy) > span * 0.3;
  }

  render() {
    if (!this.drawing) return;
    const pal = PALETTES[currentTheme()] || PALETTES.light;
    const html = renderSVG(this.drawing, { palette: pal, background: false, viewBox: this.viewBox || undefined });
    const old = this.host.querySelector('svg');
    if (old) old.remove();
    this.host.insertAdjacentHTML('afterbegin', html);
    this.svg = this.host.querySelector('svg');
    this._apply();
  }

  fit() {
    if (!this.drawing) return;
    const r = this.host.getBoundingClientRect();
    this.viewBox = fitViewBox(this.drawing, r.width / Math.max(1, r.height));
    this._fitBounds = this.drawing.bounds();
    this._apply();
  }

  zoomBy(factor, cx, cy) {
    if (!this.viewBox) return;
    const [x, y, w, h] = this.viewBox;
    const r = this.host.getBoundingClientRect();
    const fx = cx === undefined ? 0.5 : (cx - r.left) / Math.max(1, r.width);
    const fy = cy === undefined ? 0.5 : (cy - r.top) / Math.max(1, r.height);
    const nw = Math.max(1e-3, w / factor), nh = Math.max(1e-3, h / factor);
    this.viewBox = [x + (w - nw) * fx, y + (h - nh) * fy, nw, nh];
    this._apply();
  }

  panBy(dxPx, dyPx) {
    if (!this.viewBox) return;
    const r = this.host.getBoundingClientRect();
    const [x, y, w, h] = this.viewBox;
    this.viewBox = [x - (dxPx * w) / Math.max(1, r.width), y - (dyPx * h) / Math.max(1, r.height), w, h];
    this._apply();
  }

  _apply() {
    if (!this.svg || !this.viewBox) return;
    this.svg.setAttribute('viewBox', this.viewBox.map((v) => v.toFixed(4)).join(' '));
    this._scalebar();
  }

  /** Round-number scale bar plus the on-screen ratio. */
  _scalebar() {
    const r = this.host.getBoundingClientRect();
    if (!r.width || !this.viewBox) return;
    const mmPerPx = this.viewBox[2] / r.width;
    const target = r.width * 0.16 * mmPerPx;
    const pow = 10 ** Math.floor(Math.log10(Math.max(target, 1e-6)));
    const nice = [1, 2, 5, 10].map((m) => m * pow).find((v) => v >= target) || pow;
    const px = nice / mmPerPx;
    const bar = this.scalebar.querySelector('.bar');
    bar.style.width = `${px.toFixed(1)}px`;
    this.scalebar.querySelector('span').textContent = nice >= 1000 ? `${(nice / 1000).toFixed(nice % 1000 ? 1 : 0)} m` : `${nice} mm`;
    const pxPerMm = 1 / mmPerPx;
    const ratio = pxPerMm >= 1 ? `${pxPerMm.toFixed(2)} : 1` : `1 : ${(1 / pxPerMm).toFixed(1)}`;
    this.hud.textContent = `screen scale ${ratio}`;
  }

  _bind() {
    const h = this.host;
    h.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.zoomBy(Math.exp(-e.deltaY * 0.0016), e.clientX, e.clientY);
    }, { passive: false });

    h.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 && e.button !== 1) return;
      h.setPointerCapture(e.pointerId);
      this._drag = { x: e.clientX, y: e.clientY };
      h.style.cursor = 'grabbing';
    });
    h.addEventListener('pointermove', (e) => {
      if (!this._drag) return;
      this.panBy(e.clientX - this._drag.x, e.clientY - this._drag.y);
      this._drag = { x: e.clientX, y: e.clientY };
    });
    const end = (e) => {
      this._drag = null;
      h.style.cursor = '';
      if (e.pointerId !== undefined && h.hasPointerCapture?.(e.pointerId)) h.releasePointerCapture(e.pointerId);
    };
    h.addEventListener('pointerup', end);
    h.addEventListener('pointercancel', end);
    h.addEventListener('dblclick', () => this.fit());
    new ResizeObserver(() => this._scalebar()).observe(h);
  }
}
