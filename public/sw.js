// Aucune mise en cache : le site reste toujours à jour. Affiche seulement un message hors connexion.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (e) => {
  if (e.request.mode !== 'navigate') return;
  e.respondWith(fetch(e.request).catch(() => new Response(
    '<meta charset="utf-8"><meta name="viewport" content="width=device-width"><body style="background:#14091f;color:#fbf4ff;font-family:sans-serif;text-align:center;padding:30vh 20px"><h1>KISORA</h1><p>Pas de connexion Internet. Réessayez dès qu\'elle revient.</p>',
    { headers: { 'content-type': 'text/html; charset=utf-8' } })));
});

// Notifications : texte volontairement discret (aucun nom sur l'écran verrouillé)
self.addEventListener('push', (e) => e.waitUntil(self.registration.showNotification('KISORA', {
  body: 'Du nouveau sur votre compte', icon: '/icon-192.png', tag: 'kisora', renotify: true,
})));
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    .then((list) => (list.length ? list[0].focus() : self.clients.openWindow('/'))));
});
