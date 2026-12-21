import { json, db, feda, transaction } from '../_lib.js';

export async function onRequestPost({ request, env }) {
  try {
    if ((await db(env, 'rpc/free_mode', { method: 'POST', body: '{}' }).catch(() => false)) === true)
      return json({ error: 'KISORA est gratuit pour le moment.' }, 403);
    const auth = request.headers.get('authorization') || '';
    const u = await fetch(`${env.SUPABASE_URL}/auth/v1/user`, { headers: { apikey: env.SUPABASE_SERVICE_KEY, authorization: auth } });
    if (!u.ok) return json({ error: 'Reconnectez-vous' }, 401);
    const user = await u.json();

    const { product } = await request.json();
    // Le prix vient toujours de la base, jamais du navigateur.
    const [p] = await db(env, `products?id=eq.${encodeURIComponent(product)}&select=*`);
    if (!p) return json({ error: 'Offre inconnue' }, 400);
    const [pay] = await db(env, 'payments', { method: 'POST', body: JSON.stringify({ user_id: user.id, product: p.id, amount: p.price }) });

    const t = transaction(await feda(env, '/transactions', {
      method: 'POST',
      body: JSON.stringify({
        description: `KISORA - ${p.label}`, amount: p.price, currency: { iso: 'XOF' },
        callback_url: `${new URL(request.url).origin}/?paiement=1`,
        customer: { email: user.email },
      }),
    }));
    await db(env, `payments?id=eq.${pay.id}`, { method: 'PATCH', body: JSON.stringify({ provider_id: String(t.id) }) });
    const token = await feda(env, `/transactions/${t.id}/token`, { method: 'POST' });
    return json({ url: token.url });
  } catch (e) {
    console.error(e);
    return json({ error: 'Paiement indisponible, réessayez.' }, 500);
  }
}