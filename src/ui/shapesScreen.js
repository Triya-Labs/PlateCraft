/**
 * Shapes: search by shape or by use, families, and the last part worked on.
 * @module ui/shapesScreen
 */

import { presetParams } from '../core/presets.js';
import { FAMILIES, searchCatalogue } from '../parts/catalogue.js';
import { kindOf } from '../parts/index.js';
import { drawPart } from './canvas.js';
import { $, esc, pressed, go, toast } from './dom.js';
import { currentJob, recentJobs, switchTo } from './jobs.js';
import { saved, view, geometry, openPart } from './store.js';

export function render(main) {
  main.innerHTML = `<div class="page">
    <div class="banner"><div class="wrap">
      <h1>What are you making?</h1>
      <input id="search" type="search" placeholder="Search a shape or a use, like silo" aria-label="Search shapes" value="${esc(view.query)}" autocomplete="off">
      <button class="resume" id="resume" data-do="shapes.resume"><canvas data-part="current" aria-hidden="true"></canvas>
        <span><b>${esc(kindOf(saved.params).name(saved.params))}</b>Last part you worked on</span><i>Continue</i></button>
    </div></div>
    <div class="chips" role="group" aria-label="Families">${[{ id: '', name: 'All' }, ...FAMILIES]
    .map((f) => `<button class="chip" data-do="shapes.family" data-value="${f.id}" ${pressed(view.family === f.id)}>${f.name}</button>`).join('')}</div>
    <div class="wrap recent" id="recent" hidden></div>
    <div class="wrap families" id="families"></div></div>`;
  $('#search').addEventListener('input', (e) => { view.query = e.target.value; list(); });
  list();
  recent();
}

async function recent() {
  const found = await recentJobs();
  const host = $('#recent');
  if (!host || !found.length) return;
  host.hidden = !!(view.query || view.family);
  host.innerHTML = `<h2>Recent jobs</h2><div class="recentjobs">${found.map((j) => `<button class="jobcard" data-do="shapes.job" data-value="${j.id}"><b>${esc(j.name || 'Job without a name')}</b>
    <small>${j.customer ? `${esc(j.customer)}, ` : ''}${j.parts} part${j.parts === 1 ? '' : 's'}</small></button>`).join('')}</div>`;
}

function list() {
  if ($('#recent')?.childElementCount) $('#recent').hidden = !!(view.query || view.family);
  const found = searchCatalogue(view.query, view.family);
  $('#families').innerHTML = FAMILIES.map((f) => {
    const mine = found.filter((c) => c.family === f.id);
    return mine.length ? `<section><h2>${f.name}</h2><div class="tiles">${mine
      .map((c) => `<button class="tile" data-do="shapes.pick" data-value="${c.id}"><canvas data-part="${c.id}" aria-hidden="true"></canvas><b>${c.name}</b></button>`).join('')}</div></section>` : '';
  }).join('') || `<p class="empty">No shape matches “${esc(view.query)}”. Try cone, round, offset or bend.</p>`;
  paint();
}

export function paint() {
  document.querySelectorAll('canvas[data-part]').forEach((cv) => {
    const g = geometry(cv.dataset.part === 'current' ? saved.params : presetParams(cv.dataset.part));
    if (g.model && !g.error) drawPart(cv, g, { camera: { ...g.kind.camera, zoom: 1, x: 0, y: 0 } });
  });
}

export const actions = {
  resume: () => go('part'),
  async job(id) { try { if (id !== currentJob().id) await switchTo(id); go('job'); } catch (err) { toast(err.message); } },
  pick(id) {
    // A ready-made part brings sizes and seams; the shop's own metal stays unless the preset needs its own.
    openPart(presetParams(id));
    go('part');
  },
  family(id, el) {
    view.family = id;
    el.parentElement.querySelectorAll('.chip').forEach((b) => b.setAttribute('aria-pressed', String(b === el)));
    list();
  },
};
