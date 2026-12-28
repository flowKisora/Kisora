// Aucune mise en cache : le site reste toujours à jour. Affiche seulement un message hors connexion.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (e) => {
  if (e.request.mode !== 'navigate') return;
  e.respondWith(fetch(e.request).catch(() => new Response(
    '<meta charset="utf-8"><meta name="viewport" content="width=device-width"><body style="background:#14091f;color:#fbf4ff;font-family:sans-serif;text-align:center;padding:30vh 20px"><h1>KISORA</h1><p>Pas de connexion Internet. Réessayez dès qu\'elle revient.</p>',
    { headers: { 'content-type': 'text/html; charset=utf-8' } })));
});

// Notifications : texte volontairement discret (aucun nom sur l'écran verrouillé),
// et nombre de messages non lus sur l'icône de l'application.
self.window = self;                       // config.js écrit dans « window »
try { importScripts('/config.js'); } catch { /* sans réglages : notification simple */ }

async function unreadCount() {
  try {
    const sub = await self.registration.pushManager.getSubscription();
    const cfg = self.KISORA;
    const r = await fetch(`${cfg.SUPABASE_URL}/rest/v1/rpc/push_unread`, {
      method: 'POST', headers: { apikey: cfg.SUPABASE_ANON_KEY, 'content-type': 'application/json' },
      body: JSON.stringify({ sub: sub.endpoint }),
    });
    const n = r.ok ? await r.json() : null;
    return Number.isInteger(n) ? n : null;
  } catch { return null; }
}
const setBadge = (n) => Promise.resolve(n > 0 ? self.navigator.setAppBadge?.(n) : self.navigator.clearAppBadge?.()).catch(() => {});

self.addEventListener('push', (e) => e.waitUntil((async () => {
  const [n, windows] = await Promise.all([unreadCount(), self.clients.matchAll({ type: 'window', includeUncontrolled: true })]);
  if (n !== null) await setBadge(n);
  windows.forEach((w) => w.postMessage({ kisora: 'push' }));
  // une notification est toujours affichée (obligatoire sur iPhone) ; sans son si KISORA est à l'écran
  await self.registration.showNotification('KISORA', {
    body: n > 1 ? `${n} messages non lus` : n === 1 ? '1 message non lu' : 'Du nouveau sur votre compte',
    icon: '/icon-192.png', tag: 'kisora', data: { messages: n > 0 },
    ...(windows.some((w) => w.visibilityState === 'visible') ? { silent: true } : { renotify: true }),
  });
})()));
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const messages = e.notification.data?.messages;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
    if (!list.length) return self.clients.openWindow(messages ? '/?messages=1' : '/');
    if (messages) list[0].postMessage({ kisora: 'open-messages' });
    return list[0].focus();
  }));
});
