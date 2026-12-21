export const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });

export async function db(env, path, init = {}) {
  const r = await fetch(`${env.SUPABASE_URL}/rest/v1/${path}`, {
    ...init,
    headers: { apikey: env.SUPABASE_SERVICE_KEY, authorization: `Bearer ${env.SUPABASE_SERVICE_KEY}`, 'content-type': 'application/json', prefer: 'return=representation' },
  });
  if (!r.ok) throw new Error(`Supabase ${r.status} ${await r.text()}`);
  const t = await r.text();
  return t ? JSON.parse(t) : null;
}

export async function feda(env, path, init = {}) {
  const host = env.FEDAPAY_ENV === 'live' ? 'https://api.fedapay.com' : 'https://sandbox-api.fedapay.com';
  const r = await fetch(`${host}/v1${path}`, { ...init, headers: { authorization: `Bearer ${env.FEDAPAY_SECRET_KEY}`, 'content-type': 'application/json' } });
  if (!r.ok) throw new Error(`FedaPay ${r.status} ${await r.text()}`);
  return r.json();
}

export const transaction = (d) => d['v1/transaction'] || d.transaction || d;

// Source de vérité : on redemande toujours le statut à FedaPay avant de créditer.
export async function settle(env, providerId) {
  const [pay] = await db(env, `payments?provider_id=eq.${encodeURIComponent(providerId)}&select=*`);
  if (!pay) return 'unknown';
  if (pay.status === 'paid') return 'paid';
  const t = transaction(await feda(env, `/transactions/${encodeURIComponent(providerId)}`));
  if (t.status !== 'approved' || Number(t.amount) !== pay.amount) return t.status || 'pending';
  await db(env, 'rpc/apply_payment', { method: 'POST', body: JSON.stringify({ pid: pay.id }) });
  return 'paid';
}
