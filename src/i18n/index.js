/**
 * The app in other languages.
 *
 * Every module writes its text in English. This one swaps that text for the
 * chosen language, looking it up in text.js by the English itself, so nothing
 * else in the app needs to know about languages. A line in text.js can have
 * gaps, `Biggest of {n} blanks`, and then stands for any text of that shape:
 *
 * - `{n}`, `{n2}`: a number, a size or a point number, with no letters in it
 * - `{w}`, `{w2}`: words that have a line of their own, which are translated too
 * - `{a}`, `{b}`: a size, or words that ought to have a line of their own
 * - `{m}`, `{q}`: anything, such as a part's name, which is not looked for
 *
 * Text without a translation stays in English. Text the person typed, such as
 * a job name, belongs in an element with `translate="no"`.
 *
 * @module i18n
 */

/** `checked` says that a native speaker who knows the trade has read it. */
export const LANGUAGES = [
  { id: 'en', name: 'English', lang: 'en', checked: true },
  { id: 'es', name: 'Español', lang: 'es', checked: false },
  { id: 'hi', name: 'हिन्दी', lang: 'hi', checked: false },
  { id: 'zh', name: '简体中文', lang: 'zh-Hans', checked: false },
  { id: 'ja', name: '日本語', lang: 'ja', checked: false },
];
const KEY = 'oet.fab.language';
const GAP = /\{(\w+)\}/g;

let current = 'en';
/** @type {Map<string, string>} */
let exact = new Map();
/** @type {{test:RegExp, names:string[], to:string, fixed:number}[]} */
let shapes = [];
let cache = new Map();
/** English text that was looked up and not found, for tools/check-text.mjs. */
export const missing = new Set();
/** Words that filled a gap in a translated line but have no line themselves, so they still show in English. */
export const leftover = new Set();

export const language = () => current;

/** The language asked for before, or the first of the browser's that we have. */
export function preferred(wanted = globalThis.navigator?.languages || []) {
  const kept = globalThis.localStorage?.getItem(KEY);
  if (LANGUAGES.some((l) => l.id === kept)) return kept;
  for (const w of wanted) {
    const hit = LANGUAGES.find((l) => l.id === w.slice(0, 2).toLowerCase());
    if (hit) return hit.id;
  }
  return 'en';
}

/**
 * Turn rows of [English, translation] into something that can be looked up.
 * @param {[string, string][]} rows
 */
export function useRows(rows) {
  exact = new Map();
  shapes = [];
  cache = new Map();
  missing.clear();
  leftover.clear();
  for (const [en, to] of rows) {
    if (!to) continue;
    const names = [...en.matchAll(GAP)].map((m) => m[1]);
    if (!names.length) { exact.set(en, to); continue; }
    const parts = en.split(/\{\w+\}/).map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    const gap = (name) => (/^n\d?$/.test(name) ? "([^\\sA-Za-z]+(?: (?:\\d+\\/\\d+|mm|cm|m²|m|ft²|in|kg|lb|×)[″\"]?)*)" : '(.+?)');
    const test = new RegExp(`^${parts.map((s, i) => s + (i < names.length ? gap(names[i]) : '')).join('')}$`, 's');
    shapes.push({ test, names, to, fixed: parts.join('').length });
  }
  // The line with the most fixed text is the closest match.
  shapes.sort((a, b) => b.fixed - a.fixed);
}

const SENTENCE = /(?<=[.?!])(?<!e\.g\.) (?=[A-Z\d])/;
const joiner = () => (/^(zh|ja)$/.test(current) ? '' : ' ');

/** Several sentences, each with its own line. Null unless every one of them has one. */
function findAll(text) {
  const parts = text.split(SENTENCE);
  if (parts.length < 2) return null;
  const got = parts.map((s) => find(s) ?? (wordless(s) ? s : null));
  return got.includes(null) ? null : got.join(joiner());
}

function find(text) {
  const whole = exact.get(text);
  if (whole !== undefined) return whole;
  for (const s of shapes) {
    const m = s.test.exec(text);
    if (!m) continue;
    const got = m.slice(1).map((x) => find(x) ?? findAll(x));
    // A gap must not swallow the start of the next sentence.
    if (got.some((x, i) => x === null && SENTENCE.test(m[i + 1]))) continue;
    if (s.names.some((name, i) => /^w\d?$/.test(name) && (got[i] ?? m[i + 1]) === m[i + 1])) continue;
    got.forEach((x, i) => { if (x === null && /^[a-l]$/.test(s.names[i]) && !wordless(m[i + 1])) leftover.add(m[i + 1]); });
    return s.to.replace(GAP, (_, name) => { const i = s.names.indexOf(name); return got[i] ?? m[i + 1]; });
  }
  return null;
}

/** Nothing to translate in numbers, sizes, symbols, addresses, currency codes and our own name. */
const wordless = (s) => !/[A-Za-z]{2}/.test(s.replace(/\b(mm|cm|kg|lb|in|ft|m²|Pa|DXF|SVG|PDF|CSV|STL|OBJ|PNG|QR|OK|PlateCraft|[A-Z]{3})\b|\S+\.com\S*/g, ''));

/** @returns {string} the text in the chosen language, or as it is */
export function t(text) {
  if (current === 'en' || !text) return text;
  const hit = cache.get(text);
  if (hit !== undefined) return hit;
  const [, before, core, after] = /^(\s*)(.*?)(\s*)$/s.exec(text);
  const plain = core.replace(/\s+/g, ' ');
  let out = find(plain);
  if (out === null) {
    // Notes are often several sentences, each of which has its own line.
    const sentences = plain.split(SENTENCE);
    if (sentences.length > 1) {
      out = sentences.map((s) => { const got = find(s); if (got === null && !wordless(s)) missing.add(s); return got ?? s; }).join(joiner());
    } else if (plain && !wordless(plain)) missing.add(plain);
  }
  const done = out === null ? text : before + out + after;
  if (cache.size > 5000) cache.clear();
  cache.set(text, done);
  return done;
}

/** Load a language and translate what is on the page. */
export async function setLanguage(id, { keep = true } = {}) {
  if (id !== 'en') {
    const { TEXT, ORDER } = await import('./text.js');
    const column = ORDER.indexOf(id);
    useRows(TEXT.map((r) => [r[0], r[column]]));
  }
  current = id;
  cache.clear();
  if (keep) localStorage.setItem(KEY, id);
  if (globalThis.document) {
    document.documentElement.lang = LANGUAGES.find((l) => l.id === id).lang;
    translatePage();
  }
}

/* ---------------------------------------------------------------- the page */

const ATTRIBUTES = ['aria-label', 'placeholder', 'title'];
const SKIP = 'svg, script, style, [translate="no"]';
/** What each piece of text said in English, and what it was changed to. */
const texts = new WeakMap();
const attributes = new WeakMap();
let observer = null;

function swap(now, was) {
  // Untouched since it was translated: go back to the English and start from there.
  const en = was && was.to === now ? was.en : now;
  return { en, to: t(en) };
}

function translateText(node) {
  if (node.parentElement?.closest(SKIP) || !node.data.trim()) return;
  const got = swap(node.data, texts.get(node));
  texts.set(node, got);
  if (got.to !== node.data) node.data = got.to;
}

function translateAttributes(el) {
  if (el.closest(SKIP)) return;
  for (const a of ATTRIBUTES) {
    const now = el.getAttribute(a);
    if (!now) continue;
    const mine = attributes.get(el) || {};
    mine[a] = swap(now, mine[a]);
    attributes.set(el, mine);
    if (mine[a].to !== now) el.setAttribute(a, mine[a].to);
  }
}

function translateTree(root) {
  if (root.nodeType === 3) { translateText(root); return; }
  if (root.nodeType !== 1 || root.closest(SKIP)) return;
  const walk = document.createTreeWalker(root, 5); // elements and text
  for (let n = walk.currentNode; n; n = walk.nextNode()) {
    if (n.nodeType === 3) translateText(n); else translateAttributes(/** @type {Element} */ (n));
  }
}

/** Translate the page, and from now on whatever is put on it, before it is painted. */
function translatePage() {
  translateTree(document.body);
  if (!observer) {
    observer = new MutationObserver((changes) => {
      if (current === 'en') return;
      for (const c of changes) {
        if (c.type === 'childList') c.addedNodes.forEach(translateTree);
        else if (c.type === 'attributes') translateAttributes(/** @type {Element} */ (c.target));
        else translateText(c.target);
      }
      observer.takeRecords(); // our own changes
    });
    observer.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRIBUTES });
  } else observer.takeRecords();
}
