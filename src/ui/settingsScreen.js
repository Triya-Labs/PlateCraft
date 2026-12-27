/**
 * Settings: look, units, installing, and About.
 * @module ui/settingsScreen
 */

import { LENGTH_UNITS, WEIGHT_UNITS, formatLength } from '../core/units.js';
import { THEMES, currentTheme, applyTheme } from './theme.js';
import { ACCURACY, APP_VERSION, HOME_URL, REPO_URL, issueUrl } from './about.js';
import { $, pressed } from './dom.js';
import { saved, save } from './store.js';
import { partLink } from './link.js';

let installPrompt = null;
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  installPrompt = e;
  const row = $('#install');
  if (row) row.hidden = false;
});

const row = (what, id, name, value, on) => `<button class="pick" data-do="settings.${what}" data-value="${id}" ${pressed(on)}><b>${name}</b><span class="num">${value}</span></button>`;

export function render(main) {
  const issue = issueUrl({ mode: saved.params.mode, jobUrl: partLink(saved.params), userAgent: navigator.userAgent });
  main.innerHTML = `<div class="page"><div class="wrap narrow"><h1>Settings</h1>
    <h2>Look</h2><div class="looks">${THEMES.map((t) => `<button data-do="settings.look" data-value="${t.id}" ${pressed(currentTheme() === t.id)}><i class="swatch ${t.id}"></i>${t.name}</button>`).join('')}</div>
    <h2>Lengths</h2><p class="note">Change them any time. The part stays exactly the same size, and drawing files stay in millimetres.</p>
    ${LENGTH_UNITS.map((u) => row('length', u.id, u.name, formatLength(1200, u.id, 1), saved.length === u.id)).join('')}
    <h2>Weight</h2>${WEIGHT_UNITS.map((u) => row('weight', u.id, u.name, u.id, saved.weight === u.id)).join('')}
    <h2>Your shop</h2><a class="pick" href="#shop"><b>Shop tables</b><span>metals, sheets and joint sizes</span></a>
    <h2>App</h2>
    <button class="pick" id="install" data-do="settings.install" ${installPrompt ? '' : 'hidden'}><b>Install on this device</b></button>
    <a class="pick" href="help/" target="_blank" rel="noopener"><b>Help</b><span>opens in a new tab</span></a>
    <a class="pick" href="${issue}" target="_blank" rel="noopener"><b>Report a problem</b><span>on GitHub, with this part attached</span></a>
    <a class="pick" href="${HOME_URL}" rel="noopener"><b>More tools</b><span>openengtools.com</span></a>
    <h2>About PlateCraft</h2>
    <p class="note">Version <span id="appVersion">${APP_VERSION}</span>. Free, and works with no network once loaded. Nothing you type leaves this device unless you send it.</p>
    <p class="note" id="about">Source code: <a id="lnkRepo" href="${REPO_URL}" target="_blank" rel="noopener">${REPO_URL.replace('https://', '')}</a></p>
    <p class="note accuracy">${ACCURACY}</p>
    <a class="btn go" href="#part">Back to the part</a></div></div>`;
}

const again = (what, v) => {
  save();
  const y = $('.page').scrollTop;
  render($('#main'));
  $('.page').scrollTop = y;
  $(`[data-do="settings.${what}"][data-value="${v}"]`)?.focus({ preventScroll: true });
};

export const actions = {
  look(v) { applyTheme(v); again('look', v); },
  length(v) { saved.length = v; again('length', v); },
  weight(v) { saved.weight = v; again('weight', v); },
  async install(_, el) { el.hidden = true; const p = installPrompt; installPrompt = null; await p?.prompt(); },
};
