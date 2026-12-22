const CACHE_NAME = 'arise-shell-v14';
const APP_SHELL = ['./', './index.html', './manifest.webmanifest', './icon.svg', './supabase.js', './reminders.js', './team.js', './activity.js', './calendar.js?v=8', './calendar.css', './calendar-sync.js?v=8', './account.js?v=1', './app.js?v=1', './diagnostics.js?v=1', './vendor/supabase-2.121.0.js', './privacy.html'];
APP_SHELL.splice(APP_SHELL.indexOf('./account.js?v=1'), 1, './billing.js?v=1', './account.js?v=2');
APP_SHELL.splice(APP_SHELL.indexOf('./app.js?v=1'), 1, './app.js?v=3');
APP_SHELL.push('./captcha.js?v=1');
const APP_SHELL_PATHS = new Set(APP_SHELL.map(path => new URL(path, self.location.href).pathname));

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE_NAME).then(cache => cache.addAll(APP_SHELL)));
  self.skipWaiting();
});

self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key !== CACHE_NAME).map(key => caches.delete(key)))));
  self.clients.claim();
});

self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== self.location.origin) return;
  if (event.request.mode === 'navigate') {
    event.respondWith(fetch(event.request).catch(() => caches.match('./index.html')));
    return;
  }
  if (!APP_SHELL_PATHS.has(url.pathname)) return;
  event.respondWith(caches.match(event.request).then(cached => cached || fetch(event.request).then(response => {
    if (response.ok) caches.open(CACHE_NAME).then(cache => cache.put(event.request, response.clone()));
    return response;
  })));
});
