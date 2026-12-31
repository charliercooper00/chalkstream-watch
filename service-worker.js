// The publishing workflow replaces "dev" with the commit, so every release has its own complete copy.
const VERSION = 'dev';
const CACHE = `chalkstream-shell-${VERSION}`;
// These files only work together, so they are saved and replaced as one set and never mixed.
const APP = ['./', './index.html', './styles.css', './diary.css', './freshness.js', './app.js', './diary.mjs', './diary-core.mjs', './conditions.mjs', './lookback.mjs', './tour.mjs', './report.mjs', './photos.mjs', './trip-picture.mjs', './place-pin.mjs', './river-shapes.mjs', './manifest.webmanifest', './icons/icon-180.png', './icons/icon-192.png', './icons/logo.svg', './icons/knit.woff2', './vendor/supabase-js-2.57.4.mjs'];
// These change without a release, so the newest copy is used whenever there is signal.
const LIVE = ['./config.js', './data/snapshot.json'];
const appPaths = new Set(APP.map(file => new URL(file, self.location).pathname));
// A weak riverside signal can leave a request hanging, so use the saved copy after this long.
const SLOW_NETWORK_MS = 4000;
// After one hang, use saved copies straight away for a while instead of waiting again for every file.
const SLOW_NETWORK_REST_MS = 30000;
let slowUntil = 0;

self.addEventListener('install', event => event.waitUntil((async () => {
  // The version in the address and "reload" avoid older copies held by the browser or the web host.
  const files = await Promise.all([...APP, ...LIVE].map(async file => {
    const response = await fetch(`${file}?v=${VERSION}`, {cache: 'reload'});
    if (!response.ok) throw new Error(`${file}: ${response.status}`);
    return [file, response];
  }));
  const cache = await caches.open(CACHE);
  await Promise.all(files.map(([file, response]) => cache.put(file, response)));
  await self.skipWaiting();
})()));
self.addEventListener('activate', event => event.waitUntil((async () => {
  const old = (await caches.keys()).filter(key => key.startsWith('chalkstream-shell-') && key !== CACHE);
  await Promise.all(old.map(key => caches.delete(key)));
  await self.clients.claim();
  // Releases before this one cannot reload themselves and may be showing mixed files.
  if (old.some(key => /-v\d+$/.test(key))) for (const page of await self.clients.matchAll({type: 'window'})) page.navigate(page.url).catch(() => {});
})()));

async function fetchAndSave(request) {
  const response = await fetch(request, {cache: 'no-cache'});
  if (response.ok) {
    // Copy before returning: once the page starts reading the response it can no longer be cloned.
    const copy = response.clone();
    try { await (await caches.open(CACHE)).put(request, copy); } catch { /* Storage full: the live response still works. */ }
  }
  return response;
}

async function newest(request, network) {
  const saved = await caches.match(request);
  if (!saved) return network;
  if (Date.now() < slowUntil) return saved;
  let timer;
  const slow = new Promise(resolve => { timer = setTimeout(() => { slowUntil = Date.now() + SLOW_NETWORK_REST_MS; resolve(saved); }, SLOW_NETWORK_MS); });
  try { return await Promise.race([network, slow]); } catch { return saved; } finally { clearTimeout(timer); }
}

self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  // Only this site's own public files are cached, never account responses or private diary data.
  if (event.request.method !== 'GET' || url.origin !== self.location.origin) return;
  if (VERSION !== 'dev' && appPaths.has(url.pathname)) {
    event.respondWith(caches.open(CACHE).then(cache => cache.match(event.request, {ignoreSearch: true})).then(saved => saved || fetch(event.request)));
    return;
  }
  const network = fetchAndSave(event.request);
  event.waitUntil(network.catch(() => {}));
  event.respondWith(newest(event.request, network));
});
