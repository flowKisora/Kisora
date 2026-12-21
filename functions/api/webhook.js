import { json, settle } from '../_lib.js';

// Le contenu reçu n'est pas cru sur parole : settle() revérifie auprès de FedaPay.
export async function onRequestPost({ request, env }) {
  try {
    const body = await request.json();
    const id = body?.entity?.id;
    if (!/^\d+$/.test(String(id))) return json({ ignored: true });
    return json({ status: await settle(env, String(id)) });
  } catch (e) {
    console.error(e);
    return json({ error: 'retry' }, 500);
  }
}
