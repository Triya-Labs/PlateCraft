/**
 * Application wiring: state, recomputation, views and exports.
 * @module app
 */

import { buildModel, defaultParams } from './core/model.js';
import { developModel } from './core/develop.js';
import { normalizeShape } from './core/profiles.js';
import { toCSV, fullReport } from './core/tables.js';
import { presetParams } from './core/presets.js';
import { buildMiter, developMiter, miterCSV, miterFullReport } from './core/miter.js';
import { buildPatternSheet } from './draw/pattern.js';
import { buildMiterSheet, buildMiterViews } from './draw/miter.js';
import { buildViews } from './draw/views.js';
import { Drawing } from './draw/drawing.js';
import { toDXF } from './export/dxf.js';
import { toOBJ, toSTL } from './export/mesh3d.js';
import { downloadBlob, downloadText, fileStem } from './export/download.js';
import { renderSVG, PALETTES } from './render/svg.js';
import { initTheme, toggleTheme, currentTheme } from './ui/theme.js';
import {
  shapeFieldsHTML, fillStations, syncShapeVisibility, readParams, writeParams,
  fillNps, syncMode, syncMiterVisibility,
} from './ui/controls.js';
import { Viewport2D } from './ui/viewport2d.js';
import { Viewer3D } from './ui/viewer3d.js';
import { renderReport } from './ui/report.js';
import { renderMiterReport } from './ui/miterReport.js';
import { mountOutputs } from './ui/outputs.js';
import { renderGallery, clearThumbCache } from './ui/gallery.js';
import { APP_VERSION, HOME_URL, REPO_URL, issueUrl } from './ui/about.js';

const $ = (id) => document.getElementById(id);
const STORE = 'oet.duct.job';

const state = {
  params: defaultParams(),
  model: null,
  dev: null,
  view: 'vpattern',
  patternOpts: { dimensions: 'labels', numbers: true, bendLines: true },
  sideView: false,
  lastMode: null,
};

let vpPattern, vpViews, viewer3d;

/* ---------------------------------------------------------------- boot */

function boot() {
  initTheme();
  $('baseFields').innerHTML = shapeFieldsHTML('base');
  $('topFields').innerHTML = shapeFieldsHTML('top');
  fillStations($('seamStation'));
  fillNps($('mNps'));

  vpPattern = new Viewport2D($('stagePattern'));
  vpViews = new Viewport2D($('stageViews'));
  viewer3d = new Viewer3D($('canvas3d'));

  const shortcut = location.hash || '';   // read before recompute() rewrites the fragment
  state.params = loadInitialParams();
  writeParams(state.params);
  bind();
  recompute({ refit: true });
  openFromShortcut(shortcut);
  $('appVersion').textContent = `v${APP_VERSION}`;
  registerSW();
}

/**
 * Manifest shortcuts land on `#gallery` or `#view=…`. They carry no job, so
 * the saved one is loaded and the fragment is replaced by the job as usual.
 */
function openFromShortcut(h) {
  if (/^#gallery\b/.test(h)) $('btnGallery').click();
  const v = /^#view=(\w+)/.exec(h);
  const map = { pattern: 'vpattern', '3d': 'v3d', views: 'vviews', report: 'vreport' };
  if (v && map[v[1]]) setView(map[v[1]]);
}

function loadInitialParams() {
  const fromHash = readHash();
  if (fromHash) return fromHash;
  try {
    const raw = localStorage.getItem(STORE);
    if (raw) return { ...defaultParams(), ...JSON.parse(raw) };
  } catch { /* ignore */ }
  return defaultParams();
}

/* ------------------------------------------------------------- compute */

let timer = null;
function scheduleRecompute() {
  clearTimeout(timer);
  timer = setTimeout(() => recompute(), 90);
}

const isMiter = () => state.params.mode === 'miter';

function recompute({ refit = false } = {}) {
  state.params = readParams();
  const miter = isMiter();
  let model;
  try {
    model = miter ? buildMiter(state.params) : buildModel(state.params);
  } catch (err) {
    $('statusLine').textContent = 'Geometry error';
    console.error(err);
    return;
  }
  const fatal = model.warnings.find((w) => w.level === 'error');
  state.model = model;
  if (miter) state.dev = developMiter(model);
  else state.dev = fatal ? { pieces: [], seam: { cuts: [], stationName: '-' }, ok: false } : developModel(model);
  if (miter) miterSummary(model);
  if (state.lastMode !== state.params.mode) { refit = true; state.lastMode = state.params.mode; syncTabs(); }
  persist();
  refresh(refit);
}

/** Live one-liner under the piece picker: the numbers a fitter asks for first. */
function miterSummary(model) {
  const el = $('mSummary');
  const err = model.warnings.find((w) => w.level === 'error');
  if (err) { el.className = 'callout warn'; el.textContent = err.text; return; }
  const mt = model.metrics;
  const mid = mt.midPiece;
  el.className = mt.alphaDeg > 22.5 + 1e-9 ? 'callout warn' : 'callout';
  el.innerHTML = `Cut angle <strong>α = ${mt.alphaDeg.toFixed(2)}°</strong> · ${mt.joints} joint${mt.joints === 1 ? '' : 's'}<br>`
    + `2 end${mid ? ` + ${mt.middle} middle` : ''} · ${mt.centreToFace === null ? `C-to-C ${mt.centreToCentre.toFixed(0)}` : `C-to-F ${mt.centreToFace.toFixed(0)}`} mm<br>`
    + (mid ? `middle: heel ${mid.heel.toFixed(1)} · throat ${mid.throat.toFixed(1)} mm`
      : `end: heel ${mt.endPiece.heel.toFixed(1)} · throat ${mt.endPiece.throat.toFixed(1)} mm`);
}

/** Tab captions follow the product being developed. */
function syncTabs() {
  const miter = isMiter();
  $('tabViews').textContent = miter ? 'Elevation & section' : 'Plan & elevation';
  $('viewsCaption').textContent = miter
    ? 'Elevation in the plane of the bend and the section with its ordinate lines — dimensioned, true scale'
    : 'Plan and elevation of the input geometry — dimensioned, true scale';
  $('optSideView').hidden = miter;
  $('btnDxfFull').textContent = miter ? 'DXF — pattern + elevation & section' : 'DXF — pattern + plan & elevation';
}

function refresh(refit = false) {
  const { model, dev } = state;
  const m = model.metrics;
  const miter = model.kind === 'miter';
  $('statusLine').textContent = miter
    ? `α ${m.alphaDeg.toFixed(2)}° · ${model.m.pieces} pcs · ${m.areaM2.toFixed(3)} m² · ${m.weight.toFixed(1)} kg`
    : `${m.areaM2.toFixed(3)} m² · ${m.weight.toFixed(1)} kg · ${m.triangleCount} elements`;

  if (state.view === 'vpattern') {
    const sheet = miter ? buildMiterSheet : buildPatternSheet;
    const dw = dev.pieces.length ? sheet(model, dev, { ...state.patternOpts, notes: false, titleBlock: false }) : emptyDrawing(`No pattern: ${model.warnings.find((w) => w.level === 'error')?.text || 'check the inputs'}`);
    vpPattern.setDrawing(dw, { refit });
    const total = dev.pieces.reduce((s, p) => s + p.bounds.w, 0);
    $('patternCaption').textContent = !dev.pieces.length ? ''
      : miter
        ? `${dev.pieces.length} pattern(s) · ${dev.pieces.reduce((s, p) => s + p.qty, 0)} blanks to cut · girth ${m.girth.toFixed(1)} mm`
        : `${dev.pieces.length} piece(s) · widest ${Math.max(...dev.pieces.map((p) => p.bounds.w)).toFixed(0)} mm · total run ${total.toFixed(0)} mm`;
  } else if (state.view === 'vviews') {
    vpViews.setDrawing(miter ? buildMiterViews(model) : buildViews(model, { plan: true, elevation: true, side: state.sideView }), { refit });
  } else if (state.view === 'v3d') {
    viewer3d.setModel(model, dev);
  } else if (state.view === 'vreport') {
    (miter ? renderMiterReport : renderReport)($('reportBody'), model, dev);
  }
}

function emptyDrawing(msg) {
  const dw = new Drawing('empty');
  dw.text([0, 0], msg, 40, { anchor: 'middle', layer: 'NOTE' });
  return dw;
}

function persist() {
  try { localStorage.setItem(STORE, JSON.stringify(state.params)); } catch { /* ignore */ }
  const enc = btoa(unescape(encodeURIComponent(JSON.stringify(state.params))));
  history.replaceState(null, '', `#j=${enc}`);
}

function readHash() {
  const m = /[#&]j=([^&]+)/.exec(location.hash || '');
  if (!m) return null;
  try {
    return { ...defaultParams(), ...JSON.parse(decodeURIComponent(escape(atob(m[1])))) };
  } catch { return null; }
}

/* --------------------------------------------------------------- views */

function setView(id) {
  state.view = id;
  document.querySelectorAll('.view').forEach((el) => el.classList.toggle('active', el.id === id));
  document.querySelectorAll('.tab').forEach((el) => el.setAttribute('aria-selected', String(el.dataset.view === id)));
  refresh(false);
  if (id === 'v3d') viewer3d.draw();
}

/* -------------------------------------------------------------- events */

function bind() {
  document.querySelectorAll('.tab').forEach((t) => t.addEventListener('click', () => setView(t.dataset.view)));

  document.querySelector('aside.panel').addEventListener('input', (e) => {
    if (e.target.name === 'mode') syncMode();
    if (e.target.id === 'mSection' || e.target.id === 'mD') syncMiterVisibility();
    if (e.target.id === 'mNps' && e.target.value) $('mD').value = e.target.value;
    if (e.target.id === 'baseKind' || e.target.id === 'topKind'
      || e.target.id === 'baseRPer' || e.target.id === 'topRPer') {
      syncShapeVisibility(e.target.id.startsWith('base') ? 'base' : 'top');
    }
    scheduleRecompute();
  });
  document.querySelector('aside.panel').addEventListener('change', () => scheduleRecompute());

  $('btnPanel').addEventListener('click', () => $('panel').classList.toggle('open'));
  $('btnTheme').addEventListener('click', () => { toggleTheme(); clearThumbCache(); });
  document.addEventListener('themechange', () => {
    vpPattern.render(); vpViews.render(); viewer3d.draw();
    if ($('galleryModal').classList.contains('open')) renderGallery($('galleryBody'), applyPreset);
  });

  // Quick alignment helpers
  $('btnFlatBottom').addEventListener('click', () => {
    const b = normalizeShape(readParams().base), t = normalizeShape(readParams().top);
    $('offsetY').value = -((b.y - t.y) / 2).toFixed(1);
    recompute();
  });
  $('btnFlatSide').addEventListener('click', () => {
    const b = normalizeShape(readParams().base), t = normalizeShape(readParams().top);
    $('offsetX').value = -((b.x - t.x) / 2).toFixed(1);
    recompute();
  });
  $('btnConcentric').addEventListener('click', () => {
    $('offsetX').value = 0; $('offsetY').value = 0; $('tiltAngle').value = 0;
    recompute();
  });

  // Miter quick picks
  document.querySelectorAll('[data-rmul]').forEach((b) => b.addEventListener('click', () => {
    const size = $('mSection').value === 'rect' ? parseFloat($('mW').value) : parseFloat($('mD').value);
    if (Number.isFinite(size)) $('mRadius').value = Math.round(size * parseFloat(b.dataset.rmul));
    recompute();
  }));
  document.querySelectorAll('[data-ang]').forEach((b) => b.addEventListener('click', () => {
    $('mAngle').value = b.dataset.ang;
    recompute();
  }));

  // Pattern viewport options
  $('dimMode').addEventListener('change', (e) => { state.patternOpts.dimensions = e.target.value; refresh(false); });
  toggle('optNumbers', (on) => { state.patternOpts.numbers = on; refresh(false); });
  toggle('optBend', (on) => { state.patternOpts.bendLines = on; refresh(false); });
  toggle('optSideView', (on) => { state.sideView = on; refresh(true); });

  document.querySelectorAll('[data-zoom]').forEach((b) => b.addEventListener('click', () => {
    const vp = state.view === 'vviews' ? vpViews : vpPattern;
    const k = b.dataset.zoom;
    if (k === 'fit') vp.fit(); else vp.zoomBy(k === 'in' ? 1.3 : 1 / 1.3);
  }));

  // 3D options
  document.querySelectorAll('[data-cam]').forEach((b) => b.addEventListener('click', () => viewer3d.setCamera(b.dataset.cam)));
  toggle('c3dShade', (on) => viewer3d.setOptions({ shade: on }));
  toggle('c3dWire', (on) => viewer3d.setOptions({ wire: on }));
  toggle('c3dTri', (on) => viewer3d.setOptions({ tri: on }));
  toggle('c3dSeam', (on) => viewer3d.setOptions({ seam: on }));
  toggle('c3dGrid', (on) => viewer3d.setOptions({ grid: on }));
  toggle('c3dSpin', (on) => viewer3d.startSpin(on));
  $('c3dFit').addEventListener('click', () => viewer3d.fit());

  // Exports
  $('btnDxfPattern').addEventListener('click', () => exportDXF(false));
  $('btnDxfFull').addEventListener('click', () => exportDXF(true));
  $('btnSvg').addEventListener('click', exportSVG);
  $('btnObj').addEventListener('click', () => downloadText(toOBJ(state.model), `${fileStem(state.model)}.obj`, 'text/plain'));
  $('btnStl').addEventListener('click', () => downloadBlob(new Blob([toSTL(state.model)], { type: 'model/stl' }), `${fileStem(state.model)}.stl`));
  $('btnCsv').addEventListener('click', () => downloadText(
    (isMiter() ? miterCSV : toCSV)(state.model, state.dev), `${fileStem(state.model)}-report.csv`, 'text/csv',
  ));
  $('btnJson').addEventListener('click', () => downloadText(
    JSON.stringify({ app: 'OET Duct Transitions', version: 2, params: state.params, report: (isMiter() ? miterFullReport : fullReport)(state.model, state.dev) }, null, 2),
    `${fileStem(state.model)}.json`, 'application/json',
  ));
  $('btnLoad').addEventListener('click', () => $('fileLoad').click());
  $('fileLoad').addEventListener('change', async (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    try {
      const data = JSON.parse(await f.text());
      writeParams({ ...defaultParams(), ...(data.params || data) });
      recompute({ refit: true });
    } catch { alert('That file is not a saved duct transition job.'); }
    e.target.value = '';
  });
  $('btnPrint').addEventListener('click', () => window.print());

  // Modals
  $('btnOutputs').addEventListener('click', () => { mountOutputs($('outputsBody'), () => [{ params: state.params, qty: 1, name: '' }]); $('outputsModal').classList.add('open'); });
  $('outputsClose').addEventListener('click', () => $('outputsModal').classList.remove('open'));
  $('btnGallery').addEventListener('click', () => {
    renderGallery($('galleryBody'), applyPreset);
    $('galleryCount').textContent = `${document.querySelectorAll('#galleryBody .gcard').length} geometries`;
    $('galleryModal').classList.add('open');
  });
  $('galleryClose').addEventListener('click', () => $('galleryModal').classList.remove('open'));
  // Report an issue: refresh the pre-filled link right before it is followed,
  // so it carries the job as it is now.
  for (const id of ['lnkIssue', 'lnkIssueFoot']) {
    const a = $(id);
    const fill = () => { a.href = issueUrl({ mode: state.params.mode, jobUrl: location.href, userAgent: navigator.userAgent }); };
    a.addEventListener('pointerdown', fill);
    a.addEventListener('focus', fill);
    a.addEventListener('click', fill);
  }
  $('btnHelp').addEventListener('click', () => { $('helpBody').innerHTML = helpHTML(); $('helpModal').classList.add('open'); });
  $('helpClose').addEventListener('click', () => $('helpModal').classList.remove('open'));
  document.querySelectorAll('.modal').forEach((m) => m.addEventListener('click', (e) => { if (e.target === m) m.classList.remove('open'); }));

  document.addEventListener('keydown', (e) => {
    if (/^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)) return;
    if (e.key === 'Escape') document.querySelectorAll('.modal.open').forEach((m) => m.classList.remove('open'));
    if (e.key === 't' || e.key === 'T') { toggleTheme(); clearThumbCache(); }
    if (e.key === 'f' || e.key === 'F') {
      if (state.view === 'v3d') viewer3d.fit();
      else (state.view === 'vviews' ? vpViews : vpPattern).fit();
    }
    const idx = ['1', '2', '3', '4'].indexOf(e.key);
    if (idx >= 0) setView(['v3d', 'vpattern', 'vviews', 'vreport'][idx]);
  });

  window.addEventListener('hashchange', () => {
    if (/^#(gallery|view=)/.test(location.hash)) { const h = location.hash; persist(); openFromShortcut(h); return; }
    const p = readHash();
    if (p && JSON.stringify(p) !== JSON.stringify(state.params)) { writeParams(p); recompute({ refit: true }); }
  });
}

function toggle(id, fn) {
  const el = $(id);
  if (!el) return;
  el.addEventListener('click', () => {
    const on = el.getAttribute('aria-pressed') !== 'true';
    el.setAttribute('aria-pressed', String(on));
    fn(on);
  });
}

function applyPreset(id) {
  const next = presetParams(id);
  // A preset fills one product; keep what is typed in for the other.
  if (next.mode === 'miter') Object.assign(next, { ...state.params, mode: 'miter', miter: next.miter, thickness: next.thickness, density: next.density });
  else next.miter = state.params.miter;
  writeParams(next);
  $('galleryModal').classList.remove('open');
  recompute({ refit: true });
}

/* ------------------------------------------------------------- exports */

function exportDXF(withViews) {
  const { model, dev } = state;
  if (!dev.pieces.length) return;
  const miter = model.kind === 'miter';
  const sheet = (miter ? buildMiterSheet : buildPatternSheet)(model, dev, { ...state.patternOpts, notes: true, titleBlock: true });
  if (withViews) {
    const views = miter ? buildMiterViews(model) : buildViews(model, { plan: true, elevation: true, side: true });
    const sb = sheet.bounds(), vb = views.bounds();
    sheet.merge(views, sb.maxx - vb.minx + Math.max(sb.w, vb.w) * 0.12, -vb.miny + sb.miny);
  }
  downloadText(toDXF(sheet), `${fileStem(model)}${withViews ? '-full' : '-pattern'}.dxf`, 'application/dxf');
}

function exportSVG() {
  const stem = fileStem(state.model);
  if (state.view === 'v3d') {
    $('canvas3d').toBlob((b) => downloadBlob(b, `${stem}-3d.png`, 'image/png'));
    return;
  }
  const miter = state.model.kind === 'miter';
  const dw = state.view === 'vviews'
    ? (miter ? buildMiterViews(state.model) : buildViews(state.model, { plan: true, elevation: true, side: state.sideView }))
    : (miter ? buildMiterSheet : buildPatternSheet)(state.model, state.dev, { ...state.patternOpts, notes: true, titleBlock: true });
  const svg = renderSVG(dw, { palette: PALETTES[currentTheme()], responsive: false });
  downloadText(svg, `${stem}-${state.view === 'vviews' ? 'views' : 'pattern'}.svg`, 'image/svg+xml');
}

/* ---------------------------------------------------------------- help */

function helpHTML() {
  return `<div style="max-width:78ch;font-size:14px;line-height:1.6">
  <h3 style="margin:6px 0">Workflow</h3>
  <ol style="margin:0 0 14px 18px">
    <li>Open the <strong>Geometry catalogue</strong> and pick the closest arrangement — it fills every field for you.</li>
    <li>Type your real sizes in the panel. Everything redraws as you type.</li>
    <li>Check the <strong>3D model</strong> tab: that is the piece you are about to cut.</li>
    <li>Set the seam position and how many pieces the pattern is split into, so each piece fits your sheet.</li>
    <li>Export <strong>DXF — flat pattern</strong>. It is 1:1 in millimetres, layered, and needs no scaling.</li>
  </ol>
  <h3 style="margin:6px 0">What the inputs mean</h3>
  <ul style="margin:0 0 14px 18px">
    <li><strong>Shape</strong> — rectangle (radius 0 gives square corners), round, flat oval, ellipse. Any shape may be at either end.</li>
    <li><strong>Corner radius</strong> — one value, or four different ones with the per-corner box.</li>
    <li><strong>Height H</strong> — vertical rise to the centre of the top opening.</li>
    <li><strong>dtX / dtY</strong> — how far the top opening is shifted in plan. The buttons set flat-on-bottom and flat-on-side for you.</li>
    <li><strong>Incline A</strong> — tilt of the top plane; its azimuth is the plan direction the opening leans toward, which is the low side of the opening. 0° leans toward +X, 90° toward +Y.</li>
    <li><strong>Divisions N</strong> — facets per full circle (N/4 per corner). 16 is the usual choice; 8 gives an octagon.</li>
    <li><strong>Pieces / seam</strong> — where the pattern is cut open and into how many blanks.</li>
  </ul>
  <h3 style="margin:6px 0">Miter bends</h3>
  <ul style="margin:0 0 14px 18px">
    <li>Switch the panel to <strong>Miter bend</strong>. Pick round pipe (NPS list or any diameter) or a rectangular duct.</li>
    <li><strong>R</strong> is the centreline bend radius (the 1D / 1.5D / 2D / 3D buttons set it from the size); <strong>θ</strong> is the total turn.</li>
    <li><strong>n pieces</strong> gives n−1 joints, each cut at <strong>α = θ/(2(n−1))</strong>. The end pieces are half pieces.</li>
    <li>The pattern shows each <em>unique</em> piece once with its quantity, numbered ordinate lines and their true lengths.
      The report lists the same ordinates for marking out with a wrap-around template.</li>
    <li><strong>Pattern for</strong>: neutral surface when rolling from plate; outside surface when marking existing pipe.</li>
    <li>Rectangular ducts can be cut as one wrap per piece or as separate heel, throat and cheek panels.</li>
  </ul>
  <h3 style="margin:6px 0">Keyboard</h3>
  <p><span class="kbd">1</span>–<span class="kbd">4</span> switch tabs · <span class="kbd">F</span> fit view ·
  <span class="kbd">T</span> light/dark · <span class="kbd">Esc</span> close dialogs. In any viewport: drag to pan or orbit,
  wheel to zoom, double-click to fit.</p>
  <h3 style="margin:6px 0">Feedback</h3>
  <p>Found a wrong number, a pattern that does not fit, or have an idea?
  <a href="${issueUrl({ mode: state.params.mode, jobUrl: location.href, userAgent: navigator.userAgent })}" target="_blank" rel="noopener">Report an issue on GitHub</a>
  — the link already carries your current job so it can be reproduced exactly. The source is at
  <a href="${REPO_URL}" target="_blank" rel="noopener">github.com/Triya-Labs/Duct_Transitions</a>;
  more tools are on the <a href="${HOME_URL}" rel="noopener">OET homepage</a>. Version ${APP_VERSION}.</p>
  <h3 style="margin:6px 0">Offline &amp; privacy</h3>
  <p>Install it from the browser menu (or the Install button) and it runs with no network at all. Your job is kept in
  this browser only and is also encoded in the address bar, so copying the URL shares the exact job with a colleague.</p>
  </div>`;
}

/* ----------------------------------------------------------------- PWA */

function registerSW() {
  if (!('serviceWorker' in navigator) || location.protocol === 'file:') return;
  navigator.serviceWorker.register(new URL('../sw.js', import.meta.url), { scope: './' }).catch(() => { /* offline use is optional */ });
  // A new deploy installs in the background and takes over at once; this page
  // is still running the old code, so offer a reload rather than forcing one.
  const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || document.querySelector('.update-banner')) return;
    const bar = document.createElement('div');
    bar.className = 'update-banner';
    bar.setAttribute('role', 'status');
    bar.innerHTML = '<span>A new version is ready.</span><button class="primary">Reload</button><button class="ghost" aria-label="Dismiss">✕</button>';
    const [reload, dismiss] = bar.querySelectorAll('button');
    reload.addEventListener('click', () => location.reload());
    dismiss.addEventListener('click', () => bar.remove());
    document.body.appendChild(bar);
  });
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    const btn = $('btnInstall');
    btn.hidden = false;
    btn.addEventListener('click', async () => { btn.hidden = true; e.prompt(); }, { once: true });
  });
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
else boot();
