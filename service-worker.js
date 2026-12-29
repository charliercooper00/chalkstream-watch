const CACHE = 'chalkstream-shell-v2';
const SHELL = ['./', './index.html', './styles.css', './diary.css', './app.js', './diary.mjs?v=3', './diary-core.mjs', './config.js', './manifest.webmanifest', './vendor/supabase-js-2.57.4.mjs'];
self.addEventListener('install', event => event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(SHELL))));
self.addEventListener('activate', event => event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith('chalkstream-shell-') && key !== CACHE).map(key => caches.delete(key))))));
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== self.location.origin) return;
  // Never cache account responses or private diary data. The snapshot is public.
  if (url.pathname.endsWith('/data/snapshot.json')) {
    event.respondWith(fetch(event.request).then(response => { if (response.ok) caches.open(CACHE).then(cache => cache.put(event.request, response.clone())); return response; }).catch(() => caches.match(event.request)));
  } else {
    event.respondWith(fetch(event.request).catch(() => caches.match(event.request)));
  }
});
