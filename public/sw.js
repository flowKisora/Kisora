// Aucune mise en cache : le site reste toujours à jour. Affiche seulement un message hors connexion.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (e) => {
if (e.request.mode !== 'navigate') return;
e.respondWith(fetch(e.request).catch(() => new Response(
'
KISORA
Pas de connexion Internet. Réessayez dès qu\'elle revient.
',
{ headers: { 'content-type': 'text/html; charset=utf-8' } })));
});