import { json, settle } from '../_lib.js';

// Appelé au retour de la page de paiement (filet de sécurité si le webhook tarde).
export async function onRequestGet({ request, env }) {
  const id = new URL(request.url).searchParams.get('id') || '';
  if (!/^\d+$/.test(id)) return json({ status: 'unknown' }, 400);
  try { return json({ status: await settle(env, id) }); }
  catch (e) { console.error(e); return json({ status: 'error' }, 500); }
}
