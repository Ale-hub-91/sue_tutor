// Service worker: rende l'app installabile e utilizzabile (la grafica) anche offline.
// Strategia "network first": se sei online ottieni sempre l'ultima versione pubblicata su GitHub,
// altrimenti usa la copia salvata. Le chiamate all'API di Anthropic (altro dominio) non vengono toccate.

const CACHE = 'english-coach-v3';
const SHELL = [
  './',
  'index.html',
  'manifest.webmanifest',
  'css/style.css',
  'js/app.js',
  'js/util.js',
  'js/storage.js',
  'js/boot.js',
  'js/llm.js',
  'js/providers.js',
  'js/voice.js',
  'js/prompts.js',
  'js/scenarios.js',
  'icons/icon-192.png',
  'icons/icon-512.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // API e altri domini: rete diretta

  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy));
        }
        return res;
      })
      .catch(() => caches.match(req).then((hit) => hit || caches.match('index.html'))),
  );
});
