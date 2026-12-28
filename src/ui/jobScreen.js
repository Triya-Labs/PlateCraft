/**
 * The job: its parts, how many of each, and what they weigh together.
 * @module ui/jobScreen
 */

import { markProblem, qtyProblem, MAX_QTY, jobFile, jobFileName } from '../core/job.js';
import { formatArea } from '../core/units.js';
import { cleanShop } from '../core/shop.js';
import { cleanOffcuts } from '../output/offcuts.js';
import { downloadText } from '../export/download.js';
import { drawPart } from './canvas.js';
import { $, esc, go, toast } from './dom.js';
import { saved, len, weight, save } from './store.js';
import * as jobs from './jobs.js';
import { saveShop } from './shop.js';

const day = (time) => new Date(time).toLocaleDateString(document.documentElement.lang, { day: 'numeric', month: 'short', year: 'numeric' });
/** A job's name, which is the shop's own words, and what is in it. */
export const jobTitle = (j) => (j.name ? `<b translate="no">${esc(j.name)}</b>` : '<b>Job without a name</b>');
export const jobAbout = (j) => `${j.customer ? `<span translate="no">${esc(j.customer)}, </span>` : ''}<span>${j.parts} part${j.parts === 1 ? '' : 's'}</span>, <span translate="no">${day(j.modified)}</span>`;

let others = [];
let asking = ''; // id of the job whose Delete was pressed once
let fromBackup = null; // shop tables and offcuts waiting for a yes or no
let menu = '';   // id of the part whose options are open

export function render(main) {
  draw(main);
  refreshOthers();
}

function draw(main = $('#main')) {
  const top = $('.page')?.scrollTop || 0;
  const job = jobs.currentJob();
  const all = jobs.evaluated();
  const n = all.parts.length;
  main.innerHTML = `<div class="page"><div class="wrap jobwrap">
    <h1>Job</h1>
    <div class="jobhead"><label><span>Job name or number</span><input translate="no" data-job="name" value="${esc(job.name)}" maxlength="200" autocomplete="off"></label>
      <label><span>Customer</span><input translate="no" data-job="customer" value="${esc(job.customer)}" maxlength="200" autocomplete="off"></label></div>
    ${jobs.isKept() ? '' : '<p class="notice warn">This browser is not letting the app save. Save the job as a file before you close it.</p>'}
    ${n ? `<div class="parts">${all.parts.map(row).join('')}</div>
      <div class="totals"><div><small>Pieces to cut</small><b class="num">${all.totals.pieces}</b></div>
        <div><small>Metal in the blanks</small><b class="num">${formatArea(all.totals.area, saved.length, 2)}</b></div>
        <div><small>Weight</small><b class="num">${weight(all.totals.weight)}</b></div></div>
      <div class="btnrow"><button class="btn go" data-do="job.output" ${all.flats.length ? '' : 'disabled'}>Print or cut all</button>
        <a class="btn" href="#shapes">Add another part</a></div>`
    : `<p class="empty">No parts in this job yet. Open a shape, set its sizes and press Add to job.</p>
      <div class="btnrow"><a class="btn go" href="#shapes">Choose a shape</a></div>`}
    ${fromBackup ? `<div class="notice" id="fromBackup" role="alert"><p>That backup also has shop tables and offcuts. Use them in place of the ones on this device?</p>
      <div class="btnrow"><button class="btn" data-do="job.tables" data-value="mine">Keep mine</button><button class="btn" data-do="job.tables" data-value="theirs">Use the backup's</button></div></div>` : ''}
    <h2>Files</h2>
    <div class="btnrow"><button class="btn" data-do="job.save" ${n ? '' : 'disabled'}>Save job file</button>
      <button class="btn" data-do="job.open">Open a file</button><button class="btn" data-do="job.backup">Back up all jobs</button></div>
    <p class="note">Jobs stay on this device only. Clearing the browser's data removes them, so keep a backup.</p>
    <input type="file" id="jobFile" accept="application/json,.json" hidden>
    <h2>Other jobs</h2><div id="others"></div>
  </div></div>`;
  $('.page').scrollTop = top;
  drawOthers();
  paint();
  main.querySelectorAll('[data-job]').forEach((el) => el.addEventListener('change', () => jobs.details({ [el.dataset.job]: el.value.trim() })));
  main.querySelectorAll('[data-qty]').forEach((el) => el.addEventListener('change', () => setQty(el.dataset.qty, Number(el.value))));
  main.querySelectorAll('[data-mark]').forEach((el) => el.addEventListener('change', () => {
    const mark = el.value.trim(), problem = markProblem(jobs.currentJob(), mark, el.dataset.mark);
    if (problem) toast(problem); else jobs.change(el.dataset.mark, { mark });
    draw();
  }));
  $('#jobFile').addEventListener('change', openFile);
}

function row(p) {
  const { result: r } = p;
  const name = p.name || r.def?.name(r.params) || 'Part that cannot be read';
  const big = r.flats.length ? r.flats.map((f) => f.bounds).reduce((a, b) => (b.w * b.h > a.w * a.h ? b : a)) : null;
  const error = r.issues.find((w) => w.level === 'error')?.text;
  const about = error ? `<span class="bad">${esc(error)}</span>` : `${r.totals.pieces === 1 ? 'Blank' : `${r.totals.pieces} blanks, biggest`} ${len(big.w)} × ${len(big.h)}, ${weight(r.totals.weight)}`;
  const open = menu === p.id;
  return `<div class="jobrow"><canvas data-entry="${p.id}" aria-hidden="true"></canvas>
    <button class="jobname" data-do="job.edit" data-value="${p.id}" ${p.problem ? 'disabled' : ''}><b><span translate="no">${esc(p.mark)}</span> <span ${p.name ? 'translate="no"' : ''}>${esc(name)}</span></b><small>${about}</small></button>
    <div class="qty"><button data-do="job.less" data-value="${p.id}" aria-label="One fewer ${esc(p.mark)}" ${p.qty > 1 ? '' : 'disabled'}>−</button>
      <input class="num" data-qty="${p.id}" type="text" inputmode="numeric" value="${p.qty}" aria-label="Quantity of ${esc(p.mark)}">
      <button data-do="job.more" data-value="${p.id}" aria-label="One more ${esc(p.mark)}">+</button></div>
    <button class="more" data-do="job.menu" data-value="${p.id}" aria-expanded="${open}">Options</button>
    ${open ? `<div class="jobmenu"><label><span>Mark on the metal</span><input data-mark="${p.id}" value="${esc(p.mark)}" maxlength="24" autocomplete="off"></label>
      <button class="btn" data-do="job.copy" data-value="${p.id}">Copy</button><button class="btn" data-do="job.remove" data-value="${p.id}">Remove</button></div>` : ''}</div>`;
}

export function paint() {
  const { parts } = jobs.evaluated();
  document.querySelectorAll('canvas[data-entry]').forEach((cv) => {
    const p = parts.find((x) => x.id === cv.dataset.entry);
    if (p?.result.flats.length) drawPart(cv, p.result, { camera: { ...p.result.def.camera, zoom: 1, x: 0, y: 0 } });
  });
}

async function refreshOthers() {
  await jobs.settled();
  others = (await jobs.jobStore().list().catch(() => [])).filter((j) => j.id !== jobs.currentJob().id && (j.parts || j.name));
  drawOthers();
}

function drawOthers() {
  const host = $('#others');
  if (!host) return;
  host.innerHTML = `${others.map((j) => `<div class="other"><button class="jobname" data-do="job.switch" data-value="${j.id}">${jobTitle(j)}
    <small>${jobAbout(j)}</small></button>
    <button class="more" data-do="job.erase" data-value="${j.id}">${asking === j.id ? 'Delete for good' : 'Delete'}</button></div>`).join('')}
    <button class="btn" data-do="job.fresh">Start a new job</button>`;
}

function setQty(id, qty) {
  const problem = qtyProblem(qty);
  if (problem) toast(problem); else jobs.change(id, { qty });
  draw();
}
const step = (id, d, el) => {
  const { qty } = jobs.currentJob().parts.find((p) => p.id === id);
  setQty(id, Math.min(MAX_QTY, Math.max(1, qty + d)));
  $(`[data-do="${el.dataset.do}"][data-value="${id}"]`)?.focus({ preventScroll: true });
};

async function openFile(e) {
  const file = e.target.files?.[0];
  if (!file) return;
  try {
    const r = await jobs.bringIn(await file.text());
    toast(r.problems[0] || (r.added.length ? `Opened ${r.added.length} job${r.added.length === 1 ? '' : 's'}` : 'Everything in that file is already here'));
    menu = '';
    const s = r.settings || {};
    fromBackup = s.shop || s.offcuts?.length ? { shop: s.shop, offcuts: s.offcuts } : null;
    draw();
    refreshOthers();
    if (fromBackup) $('#fromBackup').scrollIntoView({ block: 'center' });
  } catch (err) { toast(err.message); }
  e.target.value = '';
}

export const actions = {
  edit(id) { if (jobs.editEntry(id)) go('part'); },
  less: (id, el) => step(id, -1, el),
  more: (id, el) => step(id, 1, el),
  menu(id) { menu = menu === id ? '' : id; draw(); $(`[data-do="job.menu"][data-value="${id}"]`)?.focus({ preventScroll: true }); },
  copy(id) { jobs.duplicate(id); menu = ''; draw(); },
  remove(id) {
    const back = jobs.remove(id);
    menu = '';
    draw();
    toast('Part removed', { name: 'Undo', run() { back(); draw(); } });
  },
  output() { saved.scope = 'job'; save(); go('output'); },
  save() { const job = jobs.currentJob(); downloadText(jobFile(job), jobFileName(job), 'application/json'); },
  open: () => $('#jobFile').click(),
  async tables(answer) {
    const { shop, offcuts } = fromBackup;
    fromBackup = null;
    if (answer === 'theirs') {
      try {
        if (shop) await saveShop(cleanShop(shop).shop);
        if (offcuts) await jobs.jobStore().setSetting('offcuts', cleanOffcuts(offcuts));
        toast('Shop tables and offcuts replaced');
      } catch (err) { toast(err.message); }
    }
    draw();
  },
  async backup() {
    await jobs.settled();
    downloadText(await jobs.jobStore().backup(), `platecraft-backup-${new Date().toISOString().slice(0, 10)}.json`, 'application/json');
  },
  async switch(id) { try { await jobs.switchTo(id); } catch (err) { toast(err.message); } draw(); refreshOthers(); },
  async fresh() { await jobs.startNew(); menu = ''; draw(); refreshOthers(); $('[data-job="name"]').focus(); },
  async erase(id) {
    if (asking !== id) { asking = id; drawOthers(); $(`[data-do="job.erase"][data-value="${id}"]`).focus(); return; }
    asking = '';
    await jobs.erase(id);
    refreshOthers();
  },
};

/** The current part's button: into the job, or back to it. */
export function addOrShow() {
  if (jobs.openEntry()) { go('job'); return; }
  const part = jobs.addCurrent();
  toast(`Added to the job as ${part.mark}`, { name: 'Open job', run: () => go('job') });
}
