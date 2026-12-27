/**
 * Theme handling. Light is the default; the choice is remembered per browser.
 * @module ui/theme
 */

const KEY = 'oet.duct.theme';

export function currentTheme() {
  return document.documentElement.getAttribute('data-theme') || 'light';
}

export function applyTheme(name) {
  document.documentElement.setAttribute('data-theme', name);
  try { localStorage.setItem(KEY, name); } catch { /* private mode */ }
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', name === 'dark' ? '#0b0f14' : '#0a6e8f');
  document.dispatchEvent(new CustomEvent('themechange', { detail: name }));
}

export function initTheme() {
  let saved = null;
  try { saved = localStorage.getItem(KEY); } catch { /* ignore */ }
  applyTheme(saved === 'dark' || saved === 'light' ? saved : 'light');
}

export function toggleTheme() {
  applyTheme(currentTheme() === 'dark' ? 'light' : 'dark');
}
