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
  './src/app.js',
  './src/core/bend.js',
  './src/core/develop.js',
  './src/core/flat.js',
  './src/core/flat/mesh.js',
  './src/core/flat/panels.js',
  './src/core/flat/path.js',
  './src/core/flat/piece.js',
  './src/core/flat/pipecut.js',
  './src/core/flat/rolled.js',
  './src/core/job.js',
  './src/core/joints.js',
  './src/core/marking.js',
  './src/core/miter.js',
  './src/core/model.js',
  './src/core/params.js',
  './src/core/presets.js',
  './src/core/profiles.js',
  './src/core/report.js',
  './src/core/shapes/branch.js',
  './src/core/shapes/cheeks.js',
  './src/core/shapes/common.js',
  './src/core/shapes/cone.js',
  './src/core/shapes/cylinder.js',
  './src/core/shapes/folded.js',
  './src/core/shapes/tubes.js',
  './src/core/shop.js',
  './src/core/tables.js',
  './src/core/units.js',
  './src/core/vec.js',
  './src/css/app.css',
  './src/css/outputs.css',
  './src/draw/dims.js',
  './src/draw/drawing.js',
  './src/draw/flatSheet.js',
  './src/draw/miter.js',
  './src/draw/pattern.js',
  './src/draw/views.js',
  './src/export/download.js',
  './src/export/dxf.js',
  './src/export/mesh3d.js',
  './src/export/pdf.js',
  './src/export/qr.js',
  './src/export/zip.js',
  './src/output/bom.js',
  './src/output/cut.js',
  './src/output/flat.js',
  './src/output/labels.js',
  './src/output/markout.js',
  './src/output/nest.js',
  './src/output/offcuts.js',
  './src/output/print.js',
  './src/parts/branch.js',
  './src/parts/catalogue.js',
  './src/parts/cone.js',
  './src/parts/cylinder.js',
  './src/parts/duct.js',
  './src/parts/elbow.js',
  './src/parts/evaluate.js',
  './src/parts/fields.js',
  './src/parts/flats.js',
  './src/parts/hopper.js',
  './src/parts/index.js',
  './src/parts/markPlans.js',
  './src/parts/miter.js',
  './src/parts/offset.js',
  './src/parts/profile.js',
  './src/parts/reports.js',
  './src/parts/shared.js',
  './src/parts/transition.js',
  './src/parts/tray.js',
  './src/render/svg.js',
  './src/store/jobs.js',
  './src/ui/about.js',
  './src/ui/canvas.js',
  './src/ui/dom.js',
  './src/ui/jobScreen.js',
  './src/ui/jobs.js',
  './src/ui/link.js',
  './src/ui/markScreen.js',
  './src/ui/morph.js',
  './src/ui/outputScreen.js',
  './src/ui/outputs.js',
  './src/ui/partFields.js',
  './src/ui/partScreen.js',
  './src/ui/reportScreen.js',
  './src/ui/settingsScreen.js',
  './src/ui/shapesScreen.js',
  './src/ui/shop.js',
  './src/ui/shopScreen.js',
  './src/ui/store.js',
  './src/ui/theme.js',
  './src/ui/viewport2d.js',
  './assets/fonts/barlow-latin-500-normal.woff2',
  './assets/fonts/barlow-latin-600-normal.woff2',
  './assets/fonts/barlow-latin-700-normal.woff2',
  './assets/fonts/barlow-semi-condensed-latin-600-normal.woff2',
  './assets/fonts/barlow-semi-condensed-latin-700-normal.woff2',
  './assets/icons/icon.svg',
  './assets/icons/icon-192.png',
  './assets/icons/icon-512.png',
  './assets/icons/icon-maskable-512.png',
];

// Help pages and their screenshots, listed by `npm run help`. They are kept too,
// but a missing picture must never stop the app itself from installing.
const HELP = [
  './help/',
  './help/first-part/',
  './help/shapes/',
  './help/sizes/',
  './help/metal/',
  './help/marking-out/',
  './help/cut-files/',
  './help/printing/',
  './help/plate-list/',
  './help/rolled/',
  './help/transitions/',
  './help/miter-bends/',
  './help/ducts/',
  './help/hoppers/',
  './help/branches/',
  './help/units/',
  './help/accuracy/',
  './help/offline/',
  './help/problems/',
  './help/words/',
  './help/help.css',
  './help/help.js',
  './help/search.js',
  './help/img/bom-phone.webp',
  './help/img/bom-wide.webp',
  './help/img/branch-phone.webp',
  './help/img/branch-wide.webp',
  './help/img/cone-phone.webp',
  './help/img/cone-wide.webp',
  './help/img/cut-phone.webp',
  './help/img/cut-wide.webp',
  './help/img/elbow-phone.webp',
  './help/img/elbow-wide.webp',
  './help/img/flat-phone.webp',
  './help/img/flat-wide.webp',
  './help/img/hopper-phone.webp',
  './help/img/hopper-wide.webp',
  './help/img/keypad-phone.webp',
  './help/img/keypad-wide.webp',
  './help/img/mark-phone.webp',
  './help/img/mark-wide.webp',
  './help/img/offset-phone.webp',
  './help/img/offset-wide.webp',
  './help/img/part-phone.webp',
  './help/img/part-wide.webp',
  './help/img/print-phone.webp',
  './help/img/print-wide.webp',
  './help/img/search-phone.webp',
  './help/img/search-wide.webp',
  './help/img/settings-phone.webp',
  './help/img/settings-wide.webp',
  './help/img/shapes-phone.webp',
  './help/img/shapes-wide.webp',
];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE_VERSION)
      .then((c) => c.addAll(SHELL).then(() => Promise.allSettled(HELP.map((u) => c.add(u)))))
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
