/**
 * Service worker: precaches the whole app shell so it runs with no network.
 *
 * The file list is explicit rather than generated — the project has no build
 * step, and tests/pwa.test.js fails if a source file is added without being
 * listed here. `npm run build` stamps CACHE_VERSION with a hash of the shell,
 * so every deploy that changes a file reaches installed copies; the value
 * below is only used when the source tree is served directly.
 */

const CACHE_VERSION = 'oet-duct-dev';

const SHELL = [
  './',
  './index.html',
  './manifest.webmanifest',
  './src/css/app.css',
  './src/css/outputs.css',
  './src/app.js',
  './src/core/vec.js',
  './src/core/profiles.js',
  './src/core/model.js',
  './src/core/develop.js',
  './src/core/tables.js',
  './src/core/presets.js',
  './src/core/miter.js',
  './src/core/bend.js',
  './src/draw/drawing.js',
  './src/draw/dims.js',
  './src/draw/pattern.js',
  './src/draw/views.js',
  './src/draw/miter.js',
  './src/render/svg.js',
  './src/export/dxf.js',
  './src/export/mesh3d.js',
  './src/export/download.js',
  './src/export/zip.js',
  './src/output/flat.js',
  './src/output/cut.js',
  './src/ui/theme.js',
  './src/ui/controls.js',
  './src/ui/viewport2d.js',
  './src/ui/viewer3d.js',
  './src/ui/report.js',
  './src/ui/miterReport.js',
  './src/ui/gallery.js',
  './src/ui/about.js',
  './src/ui/outputs.js',
  './assets/icons/icon.svg',
  './assets/icons/icon-192.png',
  './assets/icons/icon-512.png',
  './assets/icons/icon-maskable-512.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE_VERSION)
      .then((c) => c.addAll(SHELL))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  e.respondWith(
    caches.match(req, { ignoreSearch: true }).then((hit) => hit || fetch(req).then((res) => {
      if (res.ok && res.type === 'basic') {
        const copy = res.clone();
        caches.open(CACHE_VERSION).then((c) => c.put(req, copy));
      }
      return res;
    }).catch(() => caches.match('./index.html'))),
  );
});
