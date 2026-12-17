// Lightweight network-first Service Worker for PWA Add to Home Screen
// Never serves stale JS/HTML after new deployments
self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('fetch', (event) => {
  // Pass through directly to network so Firebase Hosting deploys are always fresh
  if (event.request.method !== 'GET') return;
  event.respondWith(fetch(event.request));
});

