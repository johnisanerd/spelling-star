// Retired. An earlier version used this service worker to turn on
// cross-origin isolation for multi-core speech; it was slower in real browsers.
// If a browser still has it installed, it removes itself and changes nothing.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.registration.unregister()));
