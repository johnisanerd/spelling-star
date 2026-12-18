// Service worker that adds the two security headers a page needs before the
// browser lets it run code on several processor cores at once
// ("cross-origin isolation"). GitHub Pages can't send these headers itself.
// With them, the natural voice makes speech about 2-4x faster.
//
// Only this site's own files get the headers. Files from other sites (the voice
// model, the speech runtime) are fetched with CORS, which isolation allows.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (new URL(req.url).origin !== self.location.origin) return;
  if (req.cache === 'only-if-cached' && req.mode !== 'same-origin') return;
  event.respondWith(
    fetch(req).then((res) => {
      if (!res || res.status === 0 || res.type === 'opaqueredirect') return res;
      const headers = new Headers(res.headers);
      headers.set('Cross-Origin-Opener-Policy', 'same-origin');
      headers.set('Cross-Origin-Embedder-Policy', 'require-corp');
      headers.set('Cross-Origin-Resource-Policy', 'same-origin');
      return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
    }),
  );
});
