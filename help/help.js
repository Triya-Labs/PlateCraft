/**
 * Help pages: follow the app's look, fold the contents on a phone, search.
 * The pages read fine without it.
 */
(() => {
  const root = document.documentElement;
  const KEY = 'oet.duct.theme';
  const look = () => {
    let v = null;
    try { v = localStorage.getItem(KEY); } catch { /* private mode */ }
    root.dataset.theme = ['light', 'blue', 'dark'].includes(v) ? v : 'light';
  };
  look();
  addEventListener('storage', (e) => { if (e.key === KEY) look(); });

  document.addEventListener('DOMContentLoaded', () => {
    const menu = document.querySelector('.menu');
    const wide = matchMedia('(min-width: 1000px)');
    const fold = () => { menu.open = wide.matches; };
    fold();
    wide.addEventListener('change', fold);

    const q = document.getElementById('q'), hits = document.getElementById('hits');
    const base = document.body.dataset.root;
    let loading;
    const load = () => (loading ||= new Promise((done, fail) => {
      const s = document.createElement('script');
      s.src = `${base}search.js`; s.onload = done; s.onerror = () => { loading = null; fail(); };
      document.head.append(s);
    }));
    q.addEventListener('focus', () => load().catch(() => {}));
    q.addEventListener('input', async () => {
      const words = q.value.toLowerCase().split(/\s+/).filter(Boolean);
      menu.classList.toggle('searching', words.length > 0);
      if (!words.length) { hits.replaceChildren(); return; }
      try { await load(); } catch { hits.textContent = 'Search could not load. Use the contents below.'; menu.classList.remove('searching'); return; }
      const now = q.value.toLowerCase().split(/\s+/).filter(Boolean);
      if (now.join(' ') !== words.join(' ')) return;
      // A word in a heading counts for more than one in the text.
      const found = window.HELP_INDEX.map(([url, page, head, text]) => {
        const h = `${page} ${head}`.toLowerCase(), t = text.toLowerCase();
        if (!words.every((w) => h.includes(w) || t.includes(w))) return null;
        return { url, page, head, score: words.filter((w) => (head || page).toLowerCase().includes(w)).length };
      }).filter(Boolean).sort((a, b) => b.score - a.score).slice(0, 8);
      if (!found.length) { hits.textContent = `Nothing found for “${q.value.trim()}”. Try a shorter word.`; return; }
      const ul = document.createElement('ul');
      for (const f of found) {
        const a = document.createElement('a');
        a.href = base + f.url;
        a.textContent = f.head || f.page;
        if (f.head) { const s = document.createElement('small'); s.textContent = f.page; a.append(s); }
        a.addEventListener('click', () => { if (!wide.matches) menu.open = false; });
        const li = document.createElement('li'); li.append(a); ul.append(li);
      }
      hits.replaceChildren(ul);
    });
  });
})();
