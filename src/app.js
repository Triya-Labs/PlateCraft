/**
 * Starts the app and moves between screens. Each screen is a module with
 * `render`, `actions` for its buttons and, where needed, `paint` for a resize,
 * `onKey` and `leave`.
 *
 * @module app
 */

import * as shapes from './ui/shapesScreen.js';
import * as part from './ui/partScreen.js';
import * as mark from './ui/markScreen.js';
import * as job from './ui/jobScreen.js';
import { startJobs } from './ui/jobs.js';
import { loadShop } from './ui/shop.js';
import * as output from './ui/outputScreen.js';
import * as report from './ui/reportScreen.js';
import * as shop from './ui/shopScreen.js';
import * as settings from './ui/settingsScreen.js';
import { initTheme } from './ui/theme.js';
import { partLink, readLink } from './ui/link.js';
import { $, toast } from './ui/dom.js';
import { issueUrl } from './ui/about.js';
import { preferred, setLanguage } from './i18n/index.js';
import { load, openPart, saved, view } from './ui/store.js';

const SCREENS = { shapes, part, job, mark, output, report, settings, shop };
const FULL = ['part', 'mark'];               // no bottom bar on a phone

let current = null;

/** Screen named by the address; links and shortcuts from older versions still work. */
function route() {
  const hash = location.hash;
  if (/[#&]j=/.test(hash)) {
    const params = readLink(hash);
    // Never fall back to another part: someone could cut it, taking it for the one in the link.
    if (params) openPart(params); else toast('That link is damaged or incomplete, so its part was not opened.', { name: 'OK', run() {} });
    const next = params ? 'part' : 'shapes';
    history.replaceState(null, '', `#${next}`);
    return next;
  }
  if (hash === '#gallery') return 'shapes';
  const old = /^#view=(\w+)/.exec(hash)?.[1];
  if (old === 'report') return 'report';
  if (old) { view.stage = { pattern: 'flat', views: 'plan' }[old] || '3d'; return 'part'; }
  return SCREENS[hash.slice(1)] ? hash.slice(1) : 'shapes';
}

/** Which main tab a screen belongs to. */
const navFor = (name) => (['shapes', 'job', 'settings'].includes(name) ? name : name === 'shop' ? 'settings' : name === 'output' && saved.scope === 'job' ? 'job' : 'part');

function markNav(name) {
  document.querySelectorAll('#nav a[href^="#"]').forEach((a) => {
    const on = a.hash === `#${navFor(name)}`;
    if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  });
}

function show() {
  const name = route();
  current?.leave?.();
  current = SCREENS[name];
  document.body.classList.toggle('full', FULL.includes(name));
  markNav(name);
  current.render($('#main'));
}

function bind() {
  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-do]');
    if (!el || el.disabled) return;
    const [screen, action] = el.dataset.do.split('.');
    SCREENS[screen].actions[action](el.dataset.value, el);
  });
  document.addEventListener('keydown', (e) => {
    if (/^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)) return;
    current?.onKey?.(e);
  });
  // The report carries the part as it is at the moment of the click.
  $('#lnkIssue').addEventListener('click', (e) => {
    e.currentTarget.href = issueUrl({ mode: saved.params.mode, jobUrl: partLink(saved.params), userAgent: navigator.userAgent });
  });
  window.addEventListener('hashchange', show);
  document.addEventListener('navchange', () => markNav(route()));
  document.addEventListener('jobchange', () => { if (current === job) show(); });
  document.addEventListener('themechange', () => current?.paint?.());
  let frame = 0;
  new ResizeObserver(() => { cancelAnimationFrame(frame); frame = requestAnimationFrame(() => current?.paint?.()); }).observe($('#main'));
  document.fonts?.ready.then(() => current?.paint?.());
}

function registerSW() {
  if (!('serviceWorker' in navigator) || location.protocol === 'file:') return;
  navigator.serviceWorker.register(new URL('../sw.js', import.meta.url), { scope: './' }).catch(() => { /* offline use is optional */ });
  // A new deploy installs in the background and takes over at once; this page
  // is still running the old code, so offer a reload rather than forcing one.
  const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (hadController) $('#update').hidden = false; });
  $('#updateNow').addEventListener('click', () => location.reload());
  $('#updateLater').addEventListener('click', () => { $('#update').hidden = true; });
}

initTheme();
load();
await startJobs();
await loadShop();
bind();
await setLanguage(preferred(), { keep: false }).catch(() => { /* its file did not load: stay in English */ });
show();
registerSW();
