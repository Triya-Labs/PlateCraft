/**
 * Print or cut: every file the app makes, grouped by what it is for.
 * @module ui/outputScreen
 */

import { toDXF } from '../export/dxf.js';
import { toOBJ, toSTL } from '../export/mesh3d.js';
import { downloadBlob, downloadText, fileStem } from '../export/download.js';
import { renderSVG, PALETTES } from '../render/svg.js';
import { reportOf, reportCSV } from '../core/report.js';
import { patternSheet } from '../parts/evaluate.js';
import { drawPart } from './canvas.js';
import { $, esc, pressed, toast } from './dom.js';
import { saved, view, geometry, largestBlank, len, save, units } from './store.js';
import { partLink } from './link.js';
import { mountOutputs } from './outputs.js';
import { currentJob, openEntry } from './jobs.js';
import { ACCURACY } from './about.js';

const FILES = [
  { group: 'Drawings', items: [
    ['dxf', 'Pattern drawing (DXF)', 'Full size in millimetres, with lengths and notes. Use the cut file above for the machine.', 'Save'],
    ['dxfFull', 'Pattern and views (DXF)', 'The same drawing with the dimensioned views beside it.', 'Save'],
    ['svg', 'Pattern drawing (SVG)', 'True size, for a plotter or drawing program.', 'Save'],
    ['print', 'Print the drawing', 'Pattern, views and main figures, shrunk to fit the page. Do not measure from it.', 'Print'],
    ['csv', 'Cutting report (CSV)', 'True lengths and pattern coordinates for a spreadsheet, in your units.', 'Save'],
  ] },
  { group: 'Share', items: [
    ['link', 'Send this part', 'A link that opens this exact part on another phone or computer.', 'Send'],
    ['json', 'Part file', 'Keep a copy, or move it to another device. Open it from the Job screen.', 'Save'],
  ] },
  { group: '3D', items: [
    ['png', 'Picture of the part (PNG)', 'As it is turned on the part screen.', 'Save'],
    ['stl', '3D model (STL)', 'For CAD or 3D printing.', 'Save'],
    ['obj', '3D model (OBJ)', 'For CAD and rendering.', 'Save'],
  ] },
];
const DIMS = [['none', 'Outline'], ['labels', 'Lengths'], ['full', 'Full dimensions']];

/** What the files are made from: the part on the bench, or every part of the job. */
const partsToMake = () => (wholeJob()
  ? currentJob().parts.filter((p) => !p.problem).map((p) => ({ params: p.params, qty: p.qty, name: p.mark }))
  : [{ params: saved.params, qty: 1, name: openEntry()?.mark || '' }]);
const wholeJob = () => saved.scope === 'job' && currentJob().parts.length > 0;

export function render(main) {
  const job = currentJob(), whole = wholeJob();
  if (!whole) saved.scope = 'part';
  const g = geometry();
  const big = g.error ? null : largestBlank(g.flats);
  main.innerHTML = `<div class="page"><div class="wrap narrow">
    <h1>Print or cut</h1>
    ${job.parts.length ? `<div class="segment scope">${[['part', 'This part'], ['job', `Whole job, ${job.parts.length} part${job.parts.length === 1 ? '' : 's'}`]]
    .map(([v, n]) => `<button data-do="output.scope" data-value="${v}" ${pressed(saved.scope === v)}>${n}</button>`).join('')}</div>` : ''}
    ${whole ? `<p class="note">${job.name ? `<span translate="no">${esc(job.name)}</span>` : '<span>Job without a name</span>'}. <span>One file or print run for everything in the job, with quantities.</span></p>` : `<p class="note"><span>${esc(g.kind.name(g.params))}</span>${big ? `, <span>biggest blank ${len(big.w)} × ${len(big.h)}, ${g.params.thickness} mm thick</span>` : ''}</p>`}
    ${!whole && g.error ? `<p class="problem inline" role="alert">${esc(g.error)} Files can be saved once this is fixed.</p>` : ''}
    <div id="outputs"></div>
    ${whole ? '<a class="btn" href="#job">Back to the job</a><p class="note accuracy">' + ACCURACY + '</p></div></div>' : `<a class="pick" href="#report"><b>Full report</b><span>true lengths, areas and tables</span></a>
    <h2>Show on drawings</h2>
    <div class="segment">${DIMS.map(([v, n]) => `<button data-do="output.dims" data-value="${v}" ${pressed(saved.exportDims === v)}>${n}</button>`).join('')}</div>
    <button class="segment single" data-do="output.numbers" ${pressed(saved.exportNumbers)}>Point numbers</button>
    ${FILES.map((s) => `<h2>${s.group}</h2>${s.items.filter(([id]) => id !== 'dxfFull' || g.kind.views).map(([id, name, about, verb]) => `<div class="file"><h3>${name}</h3><p>${about}</p>
      <button class="btn ${''}" id="out-${id}" data-do="output.${id}" aria-label="${verb}: ${name}" ${g.error ? 'disabled' : ''}>${verb}</button></div>`).join('')}`).join('')}
    <p class="note accuracy">${ACCURACY}</p>
    <a class="btn" href="#part">Back to the part</a></div></div>`}`;
  mountOutputs($('#outputs'), partsToMake, { ...units(), footer: ACCURACY, title: whole ? currentJob().name : '' });
}

const patternOptions = () => ({ dimensions: saved.exportDims, numbers: saved.exportNumbers, bendLines: true, notes: true, titleBlock: true });

function dxf(withViews) {
  const g = geometry();
  const { kind, model } = g;
  const sheet = patternSheet(g, patternOptions());
  if (withViews && kind.views) {
    const views = kind.views(model);
    const a = sheet.bounds(), b = views.bounds();
    sheet.merge(views, a.maxx - b.minx + Math.max(a.w, b.w) * 0.12, -b.miny + a.miny);
  }
  downloadText(toDXF(sheet), `${fileStem(model)}${withViews ? '-full' : '-pattern'}.dxf`, 'application/dxf');
}

/** Print view: drawings on white, whatever look the screen has. */
function print() {
  const g = geometry();
  const { kind, model, flats, totals } = g;
  const svg = (d) => renderSVG(d, { palette: PALETTES.light });
  const big = largestBlank(flats);
  $('#print').innerHTML = `<section><h1>${esc(kind.name(model.params))}</h1>
    <p>Biggest blank ${big.w.toFixed(1)} × ${big.h.toFixed(1)} mm · ${model.params.thickness} mm · ${totals.weight.toFixed(1)} kg · Not to scale, do not measure from this page</p>
    <div>${svg(patternSheet(g, patternOptions()))}</div></section>
    ${kind.views ? `<section><div>${svg(kind.views(model))}</div></section>` : ''}<p>${ACCURACY}</p>`;
  window.print();
}

async function link() {
  const url = partLink(saved.params);
  const title = geometry().kind.name(saved.params);
  try {
    if (navigator.share && window.matchMedia('(pointer: coarse)').matches) await navigator.share({ title, url });
    else { await navigator.clipboard.writeText(url); toast('Link copied'); }
  } catch (err) {
    if (err?.name !== 'AbortError') toast('This browser blocked sharing. Save the part file instead.');
  }
}

function png() {
  const g = geometry();
  const canvas = document.createElement('canvas');
  canvas.className = 'offscreen';
  document.body.append(canvas);
  drawPart(canvas, g, { camera: { ...view.camera, x: 0, y: 0, zoom: 1 }, pad: [40, 40, 40, 40] });
  canvas.toBlob((b) => { downloadBlob(b, `${fileStem(g.model)}-3d.png`, 'image/png'); canvas.remove(); });
}

const again = (id) => { save(); const y = $('.page').scrollTop; render($('#main')); $('.page').scrollTop = y; $(id)?.focus({ preventScroll: true }); };

export const actions = {
  scope(v) { saved.scope = v; again(`[data-do="output.scope"][data-value="${v}"]`); document.dispatchEvent(new Event('navchange')); },
  dims(v) { saved.exportDims = v; again(`[data-do="output.dims"][data-value="${v}"]`); },
  numbers() { saved.exportNumbers = !saved.exportNumbers; again('[data-do="output.numbers"]'); },
  dxf: () => dxf(false),
  dxfFull: () => dxf(true),
  svg() {
    const g = geometry();
    downloadText(renderSVG(patternSheet(g, patternOptions()), { palette: PALETTES.light, responsive: false }), `${fileStem(g.model)}-pattern.svg`, 'image/svg+xml');
  },
  print,
  csv() { const g = geometry(); downloadText(reportCSV(g.kind.name(g.params), reportOf(g), units()), `${fileStem(g.model)}-report.csv`, 'text/csv'); },
  link,
  json() {
    const g = geometry();
    downloadText(JSON.stringify({ app: 'PlateCraft', version: 2, params: saved.params, report: reportOf(g) }, null, 2), `${fileStem(g.model)}.json`, 'application/json');
  },
  png,
  stl() { const { model } = geometry(); downloadBlob(new Blob([toSTL(model)], { type: 'model/stl' }), `${fileStem(model)}.stl`); },
  obj() { const { model } = geometry(); downloadText(toOBJ(model), `${fileStem(model)}.obj`); },
};
