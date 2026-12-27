/**
 * The three looks. White ("light") is the default; the choice is remembered
 * per browser.
 * @module ui/theme
 */

const KEY = 'oet.duct.theme';

export const THEMES = [
  { id: 'light', name: 'White', bar: '#eeeeea' },
  { id: 'blue', name: 'Blue', bar: '#1d3c9c' },
  { id: 'dark', name: 'Dark', bar: '#1b1c1b' },
];

export function currentTheme() {
  return document.documentElement.getAttribute('data-theme') || 'light';
}

export function applyTheme(id) {
  const theme = THEMES.find((t) => t.id === id) || THEMES[0];
  document.documentElement.setAttribute('data-theme', theme.id);
  try { localStorage.setItem(KEY, theme.id); } catch { /* private mode */ }
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme.bar);
  document.dispatchEvent(new CustomEvent('themechange', { detail: theme.id }));
}

export function initTheme() {
  let saved = null;
  try { saved = localStorage.getItem(KEY); } catch { /* ignore */ }
  applyTheme(saved);
}
