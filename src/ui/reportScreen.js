/**
 * The full calculation report of any part, in the chosen units.
 * @module ui/reportScreen
 */

import { reportOf, formatReport } from '../core/report.js';
import { $, esc, icon } from './dom.js';
import { geometry, units } from './store.js';

export function render(main) {
  const g = geometry();
  main.innerHTML = `<div class="page"><header class="bar plain"><a class="icon" href="#part" aria-label="Back to the part">${icon('back')}</a><h1>${esc(g.kind.name(g.params))}</h1></header>
    <div class="wrap"><div class="report" id="reportBody"></div></div></div>`;
  const notices = g.issues.map((w) => `<div class="notice ${w.level}">${esc(w.text)}</div>`).join('');
  if (g.error) { $('#reportBody').innerHTML = notices; return; }
  const { cards, sections } = formatReport(reportOf(g), units());
  $('#reportBody').innerHTML = `${notices}
    <div class="cards">${cards.map((c) => `<div class="card"><div class="k">${esc(c.label)}</div><div class="v">${esc(c.text)}</div>${c.hint ? `<div class="h">${esc(c.hint)}</div>` : ''}</div>`).join('')}</div>
    ${sections.filter((s) => s.rows.length).map(table).join('')}`;
}

const table = (s) => `<h2 class="sect">${esc(s.title)}</h2>${s.hint ? `<p class="hint">${esc(s.hint)}</p>` : ''}
  <div class="tablewrap" tabindex="0" role="region" aria-label="${esc(s.title)}"><table><thead><tr>${s.columns.map((c) => `<th scope="col">${esc(c.label)}</th>`).join('')}</tr></thead>
  <tbody>${s.rows.map((r) => `<tr>${r.map((v) => `<td>${esc(v)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
