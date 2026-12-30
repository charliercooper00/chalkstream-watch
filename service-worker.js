const CACHE = 'chalkstream-shell-v7';
const SHELL = ['./', './index.html', './styles.css', './diary.css', './freshness.js', './app.js', './diary.mjs?v=7', './diary-core.mjs', './conditions.mjs', './lookback.mjs', './config.js', './manifest.webmanifest', './icons/icon-192.png', './icons/logo.svg', './icons/knit.woff2', './vendor/supabase-js-2.57.4.mjs', './data/snapshot.json'];
// A weak riverside signal can leave a request hanging, so use the saved copy after this long.
const SLOW_NETWORK_MS = 4000;
// After one hang, use saved copies straight away for a while instead of waiting again for every file.
const SLOW_NETWORK_REST_MS = 30000;
let slowUntil = 0;

self.addEventListener('install', event => event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(SHELL))));
self.addEventListener('activate', event => event.waitUntil((async () => {
  for (const key of await caches.keys()) if (key.startsWith('chalkstream-shell-') && key !== CACHE) await caches.delete(key);
  await self.clients.claim();
})()));

async function fetchAndSave(request) {
  const response = await fetch(request);
  if (response.ok) {
    // Copy before returning: once the page starts reading the response it can no longer be cloned.
    const copy = response.clone();
    try { await (await caches.open(CACHE)).put(request, copy); } catch { /* Storage full: the live response still works. */ }
  }
  return response;
}

self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  // Only this site's own public files are cached, never account responses or private diary data.
  if (event.request.method !== 'GET' || url.origin !== self.location.origin) return;
  const network = fetchAndSave(event.request);
  event.waitUntil(network.catch(() => {}));
  event.respondWith((async () => {
    const saved = await caches.match(event.request);
    if (!saved) return network;
    if (Date.now() < slowUntil) return saved;
    let timer;
    const slow = new Promise(resolve => { timer = setTimeout(() => { slowUntil = Date.now() + SLOW_NETWORK_REST_MS; resolve(saved); }, SLOW_NETWORK_MS); });
    try { return await Promise.race([network, slow]); } catch { return saved; } finally { clearTimeout(timer); }
  })());
});
