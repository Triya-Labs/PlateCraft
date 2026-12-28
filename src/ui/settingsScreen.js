/**
 * Settings: look, units, installing, and About.
 * @module ui/settingsScreen
 */

import { LENGTH_UNITS, WEIGHT_UNITS, formatLength } from '../core/units.js';
import { LIMITS } from '../core/limits.js';
import { THEMES, currentTheme, applyTheme } from './theme.js';
import { ACCURACY, APP_VERSION, HOME_URL, REPO_URL, issueUrl } from './about.js';
import { $, pressed, toast } from './dom.js';
import { saved, save } from './store.js';
import { partLink } from './link.js';
import { LANGUAGES, language, setLanguage } from '../i18n/index.js';

let installPrompt = null;
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  installPrompt = e;
  const row = $('#install');
  if (row) row.hidden = false;
});

const row = (what, id, name, value, on) => `<button class="pick" data-do="settings.${what}" data-value="${id}" ${pressed(on)}><b>${name}</b><span class="num">${value}</span></button>`;

const limitRow = (l) => {
  const { on, value } = saved.limits[l.id];
  return `<div class="limit"><button class="pick" data-do="settings.limit" data-value="${l.id}" ${pressed(on)}><b>${l.name}</b><span>${on ? 'On' : 'Off'}</span></button>
    <label><input type="number" inputmode="decimal" id="limit-${l.id}" value="${value}" min="${l.min}" max="${l.max}" step="any" aria-label="${l.name}"> ${l.unit}</label>
    <p class="note">${l.note}</p></div>`;
};

export function render(main) {
  const unchecked = LANGUAGES.filter((l) => !l.checked);
  const issue = issueUrl({ mode: saved.params.mode, jobUrl: partLink(saved.params), userAgent: navigator.userAgent });
  main.innerHTML = `<div class="page"><div class="wrap narrow"><h1>Settings</h1>
    <h2>Look</h2><div class="looks">${THEMES.map((t) => `<button data-do="settings.look" data-value="${t.id}" ${pressed(currentTheme() === t.id)}><i class="swatch ${t.id}"></i>${t.name}</button>`).join('')}</div>
    <h2>Language</h2><div class="languages" translate="no">${LANGUAGES.map((l) => `<button lang="${l.lang}" data-do="settings.language" data-value="${l.id}" ${pressed(language() === l.id)}>${l.name}</button>`).join('')}</div>
    ${unchecked.length ? `<p class="note" id="unchecked"><span>Not yet checked by a native speaker:</span> <span translate="no">${unchecked.map((l) => l.name).join(', ')}</span>. <span>Some shop words may be wrong, so check with the English before you cut.</span> <a href="${issue}" target="_blank" rel="noopener">Report issue</a></p>` : ''}
    <h2>Lengths</h2><p class="note">Change them any time. The part stays exactly the same size, and drawing files stay in millimetres.</p>
    ${LENGTH_UNITS.map((u) => row('length', u.id, u.name, formatLength(1200, u.id, 1), saved.length === u.id)).join('')}
    <h2>Weight</h2>${WEIGHT_UNITS.map((u) => row('weight', u.id, u.name, u.id, saved.weight === u.id)).join('')}
    <h2>Design checks</h2><p class="note">Turn on the rules your job uses and set your own values. The part screen warns when a part breaks one. It never stops you making it.</p>
    ${LIMITS.map(limitRow).join('')}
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
  for (const l of LIMITS) {
    $(`#limit-${l.id}`).addEventListener('change', (e) => {
      const v = e.target.valueAsNumber;
      if (v >= l.min && v <= l.max) { saved.limits[l.id] = { on: true, value: v }; again('limit', l.id); } else e.target.value = saved.limits[l.id].value;
    });
  }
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
  async language(v) { try { await setLanguage(v); } catch { toast('That language did not load. Try again when you are online.'); } if (location.hash === '#settings') again('language', v); },
  length(v) { saved.length = v; again('length', v); },
  weight(v) { saved.weight = v; again('weight', v); },
  limit(id) { saved.limits[id].on = !saved.limits[id].on; again('limit', id); },
  async install(_, el) { el.hidden = true; const p = installPrompt; installPrompt = null; await p?.prompt(); },
};
