const CACHE_VERSION = 'aren-academy-v8';
const APP_CACHE_NAME = `${CACHE_VERSION}-app`;
const DATA_CACHE_NAME = `${CACHE_VERSION}-data`;
const STUDENT_CSV_PATH = '/data/student_levels_matrix.csv';
const APP_SHELL = [
  '/',
  '/manifest.json',
  STUDENT_CSV_PATH,
  '/favicon.ico',
  '/icons/favicon-16x16.png',
  '/icons/favicon-32x32.png',
  '/icons/favicon-48x48.png',
  '/icons/apple-touch-icon.png',
  '/icons/icon-192x192.png',
  '/icons/icon-512x512.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(APP_CACHE_NAME)
      .then((cache) => cache.addAll(APP_SHELL))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== APP_CACHE_NAME && key !== DATA_CACHE_NAME)
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  if (url.origin !== self.location.origin) {
    event.respondWith(fetch(request));
    return;
  }

  if (url.pathname === STUDENT_CSV_PATH) {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(DATA_CACHE_NAME).then((cache) => cache.put(STUDENT_CSV_PATH, copy));
          }
          return response;
        })
        .catch(async () =>
          (await caches.match(STUDENT_CSV_PATH)) ||
          new Response('', {
            status: 503,
            statusText: 'Student CSV unavailable offline'
          })
        )
    );
    return;
  }

  if (url.pathname.startsWith('/src/') || url.pathname.startsWith('/@vite')) {
    event.respondWith(fetch(request));
    return;
  }

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          const copy = response.clone();
          caches.open(APP_CACHE_NAME).then((cache) => cache.put('/', copy));
          return response;
        })
        .catch(async () =>
          (await caches.match('/')) ||
          (await caches.match('/index.html')) ||
          new Response('Aren Academy offline app shell is unavailable.', {
            status: 503,
            headers: { 'Content-Type': 'text/plain; charset=utf-8' }
          })
        )
    );
    return;
  }

  event.respondWith(
    caches.match(request).then((cached) => {
      const networkFetch = fetch(request)
        .then((response) => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(APP_CACHE_NAME).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(() => cached || new Response('', { status: 504, statusText: 'Offline cache miss' }));

      return cached || networkFetch;
    })
  );
});
