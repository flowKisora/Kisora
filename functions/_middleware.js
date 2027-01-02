// Aperçu des liens partagés (WhatsApp, Facebook…) : ces applications n'exécutent pas le JavaScript du site,
// le slogan choisi par l'administrateur est donc inscrit dans la page avant son envoi.
const DEFAULT = 'Si tu me donnes un coup...';
const SITE = 'https://www.kisora.online';
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

// L'adresse et la clé publique sont lues dans config.js : aucun réglage à ajouter chez Cloudflare.
async function slogan(context) {
  try {
    const file = await context.env.ASSETS.fetch(new URL('/config.js', context.request.url));
    const text = await file.text();
    const url = text.match(/SUPABASE_URL:\s*['"]([^'"]+)/)[1];
    const key = text.match(/SUPABASE_ANON_KEY:\s*['"]([^'"]+)/)[1];
    const r = await fetch(`${url}/rest/v1/site_content?key=eq.title&select=value`, {
      headers: { apikey: key }, signal: AbortSignal.timeout(2500),
    });
    const [row] = await r.json();
    return row?.value?.trim() || DEFAULT;
  } catch { return null; } // en cas de panne, la page est servie telle quelle
}

export async function onRequest(context) {
  const { request } = context;
  const path = new URL(request.url).pathname;
  // Seulement les pages du site : ni l'API, ni les fichiers, ni les conditions d'utilisation
  if (request.method !== 'GET' || path.startsWith('/api/') || path.startsWith('/cgu') || (path.includes('.') && path !== '/index.html')) return context.next();

  const headers = new Headers(request.headers);
  headers.delete('if-none-match');
  headers.delete('if-modified-since');
  const page = await context.next(new Request(request, { headers }));
  if (page.status !== 200 || !(page.headers.get('content-type') || '').includes('text/html')) return page;

  const words = await slogan(context);
  let html = await page.text();
  if (words) {
    const t = esc(words), title = `KISORA · ${t}`;
    const meta = [
      `<meta property="og:type" content="website">`,
      `<meta property="og:site_name" content="KISORA">`,
      `<meta property="og:title" content="${title}">`,
      `<meta property="og:description" content="${t}">`,
      `<meta property="og:url" content="${SITE}${esc(path)}">`,
      `<meta property="og:image" content="${SITE}/icon-512.png">`,
      `<meta name="twitter:card" content="summary">`,
    ].join('\n');
    html = html
      .replace(/<title>[^<]*<\/title>/, () => `<title>${title}</title>\n${meta}`)
      .replace(/<meta name="description" content="[^"]*">/, () => `<meta name="description" content="${t}">`)
      .replace(/(<div id="welcome"[^>]*>.*?<p>)[^<]*(<\/p>)/, (_, a, b) => a + t + b);
  }
  const out = new Headers(page.headers);
  out.delete('content-length');
  out.delete('etag');
  out.set('cache-control', 'no-cache');
  out.set('x-frame-options', 'DENY');
  out.set('x-content-type-options', 'nosniff');
  out.set('referrer-policy', 'strict-origin-when-cross-origin');
  return new Response(html, { status: 200, headers: out });
}
