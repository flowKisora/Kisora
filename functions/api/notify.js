// Appelée par la base (membres.sql) : envoie un signal sans contenu aux appareils indiqués.
// Variables Cloudflare : VAPID_PUBLIC, VAPID_PRIVATE, NOTIFY_SECRET.
const b64 = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64 = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const str = (o) => b64(new TextEncoder().encode(JSON.stringify(o)));
const HOSTS = /^https:\/\/([a-z0-9-]+\.)*(googleapis\.com|push\.apple\.com|push\.services\.mozilla\.com|notify\.windows\.com)\//;

export async function onRequestPost({ request, env }) {
  if (!env.NOTIFY_SECRET || request.headers.get('x-kisora') !== env.NOTIFY_SECRET) return new Response('Refusé', { status: 401 });
  const { endpoints = [] } = await request.json();
  const pub = unb64(env.VAPID_PUBLIC);
  const key = await crypto.subtle.importKey('jwk',
    { kty: 'EC', crv: 'P-256', d: env.VAPID_PRIVATE, x: b64(pub.slice(1, 33)), y: b64(pub.slice(33, 65)) },
    { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const results = await Promise.all(endpoints.filter((e) => HOSTS.test(e)).slice(0, 45).map(async (endpoint) => {
    const data = `${str({ typ: 'JWT', alg: 'ES256' })}.${str({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 3600, sub: 'https://www.kisora.online' })}`;
    const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, new TextEncoder().encode(data));
    try {
      const r = await fetch(endpoint, { method: 'POST', headers: { TTL: '86400', Urgency: 'high', Authorization: `vapid t=${data}.${b64(sig)}, k=${env.VAPID_PUBLIC}` } });
      return r.status;
    } catch { return 0; }
  }));
  return new Response(JSON.stringify({ results }), { headers: { 'content-type': 'application/json' } });
}