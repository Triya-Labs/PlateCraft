/**
 * Small helpers shared by the screens.
 * @module ui/dom
 */

export const $ = (selector, root = document) => root.querySelector(selector);
export const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const pressed = (on) => `aria-pressed="${!!on}"`;

const ICONS = {
  back: '<path d="M15 5l-7 7 7 7"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  undo: '<path d="M8 5L4 9l4 4M4 9h10a5 5 0 010 10h-3"/>',
  redo: '<path d="M16 5l4 4-4 4M20 9H10a5 5 0 000 10h3"/>',
};
export const icon = (name) => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}</svg>`;

let timer = 0;
/** A short message at the foot of the screen, with an optional `{name, run}` button. */
export function toast(text, action) {
  const el = $('#toast');
  el.textContent = text;
  if (action) {
    const b = document.createElement('button');
    b.textContent = action.name;
    b.addEventListener('click', () => { el.classList.remove('on'); action.run(); });
    el.append(b);
  }
  el.classList.add('on');
  clearTimeout(timer);
  timer = setTimeout(() => el.classList.remove('on'), action ? 7000 : 3200);
}

export function go(hash) {
  if (location.hash === `#${hash}`) window.dispatchEvent(new Event('hashchange'));
  else location.hash = hash;
}
