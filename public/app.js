const app = document.getElementById('app');
const cfg = window.KISORA;
// Lien « mot de passe oublié » : à lire avant que Supabase ne nettoie l'adresse
let recovering = location.hash.includes('type=recovery');

// Mémoire courte : revenir sur une rubrique ne redemande pas au serveur ce qu'il vient d'envoyer.
// Toute modification (envoi, coup de cœur, connexion...) la vide aussitôt.
const TTL = 30000, memo = new Map(), signed = new Map();
const CACHED = ['conversations', 'admirers', 'new_members', 'my_broadcasts', 'badges', 'discover', 'admin_members', 'admin_reports', 'admin_certifs', 'help_list', 'owner_members', 'my_phone', 'free_mode', 'search_members', 'member_card', 'my_likes', 'feed', 'flags_list', 'anon_unread'];
const QUIET = ['ping', 'thread', 'save_push', 'certif_gesture', 'admin_find', 'owner_find', 'can_photo', 'unread', 'mark_delivered', 'anon_target'];
let generation = 0;
const wipe = () => { generation++; memo.clear(); };
async function quickFetch(input, init = {}) {
  const url = String(input?.url || input), path = url.split('?')[0], method = (init.method || 'GET').toUpperCase();
  const name = path.match(/\/rest\/v1\/rpc\/(\w+)$/)?.[1];
  if (!path.includes('/rest/v1/') || (name ? !CACHED.includes(name) : method !== 'GET')) {
    const quiet = method === 'GET' || method === 'HEAD' || QUIET.includes(name) || path.includes('/storage/v1/object/sign/');
    if (!quiet) wipe();
    try { return await fetch(input, init); } finally { if (!quiet) wipe(); }
  }
  const head = new Headers(init.headers);
  const key = [url, init.body, head.get('Authorization'), head.get('Accept')].join('|');
  let hit = memo.get(key);
  if (!hit || Date.now() - hit.at > TTL) {
    const born = generation;
    hit = { at: Date.now(), res: fetch(input, init) };
    memo.set(key, hit);
    hit.res.then((r) => { if (!r.ok || born !== generation) memo.delete(key); }, () => memo.delete(key));
  }
  return (await hit.res).clone();
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') wipe(); });
const sb = window.supabase && window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY, { global: { fetch: quickFetch } });
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const $ = (s) => app.querySelector(s);
const on = (s, ev, fn) => app.querySelectorAll(s).forEach((el) => el.addEventListener(ev, (e) => fn(e, el)));
app.addEventListener('click', (e) => {
  const menu = app.querySelector('#chat-menu');
  if (!menu) return;
  if (e.target.closest('#chat-menu-toggle')) return;
  if (!e.target.closest('#chat-menu')) {
    menu.hidden = true;
    app.querySelector('#chat-menu-toggle')?.setAttribute('aria-expanded', 'false');
  }
});
const fcfa = (n) => n.toLocaleString('fr-FR') + ' FCFA';
// Adresse officielle : tout lien créé par le site l'utilise, même si on le visite par une autre adresse
const SITE = 'https://www.kisora.online';
let me = null, timer = null, free = false, accTab = 'me', turn = 0, hearts = 'mine';
let typingChannel = null, channelGone = Promise.resolve();

// Pastille discrète : kind = 'check' (succès), 'help' (problème), 'clock' (en cours), 'heart' (match)
function toast(t, kind = 'check') {
  const el = document.getElementById('toast');
  el.innerHTML = `${ic(kind)}<span></span>`;
  el.lastElementChild.textContent = t;
  el.className = `show ${kind}`;
  clearTimeout(el.t); el.t = setTimeout(() => el.classList.remove('show'), kind === 'help' ? 4500 : 2200);
}
async function rpc(name, args) {
  const { data, error } = await sb.rpc(name, args);
  if (error) { toast(error.message, 'help'); throw error; }
  return data;
}
const tier = () => (free ? 'ultra' : me.plan_until && new Date(me.plan_until) > new Date() ? me.plan : null);
function photoUrl(path) {
  if (!path) return Promise.resolve('');
  let hit = signed.get(path);
  if (!hit || Date.now() - hit.at > 3000000) {
    hit = { at: Date.now(), url: sb.storage.from('photos').createSignedUrl(path, 3600).then(({ data }) => data?.signedUrl || '') };
    signed.set(path, hit);
    hit.url.then((u) => { if (!u) signed.delete(path); }, () => signed.delete(path));
  }
  return hit.url;
}
const bg = (url) => (url ? `style="background-image:url('${esc(url)}')"` : '');

/* ---------- Certification ---------- */
const certBadge = `<span class="cert" title="Profil certifié">${ic('badge')}</span>`;
const vipBadge = `<span class="vipb" title="Membre VIP">${ic('crown')}</span>`;
const CERT_MSG = 'Votre demande de certification a bien été reçue. Elle sera prise en compte après paiement. Le numéro de paiement vous sera communiqué par l\'équipe KISORA.';
const certMsg = () => esc(content.certif_msg || CERT_MSG);
const isVip = () => Boolean(me.vip_until && new Date(me.vip_until) > new Date());
/* Options activables par l'administrateur principal. */
let FLAGS = {};
try { FLAGS = JSON.parse(localStorage.getItem('kisora-flags')) || {}; } catch { /* premier passage */ }
const feature = (k) => Boolean(me?.is_owner) || FLAGS[k] !== false;
async function loadFlags() {
  const { data } = await sb.rpc('flags_list');
  if (!data) return;
  FLAGS = Object.fromEntries(data.map((f) => [f.key, f.active]));
  try { localStorage.setItem('kisora-flags', JSON.stringify(FLAGS)); } catch { /* sans mémoire : redemandé */ }
}
// Badges des membres affichés (aucun tant que le script SQL n'est pas exécuté)
async function badges(list) {
  if (!list.length) return new Map();
  const { data } = await sb.rpc('badges', { ids: list.map((p) => p.id) });
  return new Map((data || []).map((b) => [b.id, b]));
}
const marks = (map, id) => (map?.get(id)?.certified || map?.get(id)?.support ? certBadge : '') + (map?.get(id)?.vip && feature('vip') ? vipBadge : '') + (map?.get(id)?.online && feature('presence') ? '<span class="dot" title="En ligne"></span>' : '');
// Le VIP Club n'apparaît qu'aux membres VIP ou invités
const vipVisible = () => feature('vip') && (isVip() || Boolean(me.invite));
const COUNTRIES = ['Bénin', 'Togo', "Côte d'Ivoire", 'Sénégal', 'Burkina Faso', 'Niger', 'Mali', 'Nigeria', 'Ghana', 'Cameroun', 'Gabon', 'France', 'Autre'];
const countrySelect = (value, first = 'Choisir', required = 'required') => `<select name="country" ${required}><option value="">${first}</option>${COUNTRIES.map((c) => `<option ${c === value ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select>`;
// Téléphone : indicatif selon le pays, numéro enregistré au format international
const DIAL = { 'Bénin': '+229', Togo: '+228', "Côte d'Ivoire": '+225', 'Sénégal': '+221', 'Burkina Faso': '+226', Niger: '+227', Mali: '+223', Nigeria: '+234', Ghana: '+233', Cameroun: '+237', Gabon: '+241', France: '+33' };
function fullPhone(raw, country) {
  let n = String(raw || '').replace(/[\s.()/-]/g, '');
  if (!n) return '';
  if (n.startsWith('00')) n = `+${n.slice(2)}`;
  if (!n.startsWith('+') && DIAL[country]) n = DIAL[country] + (['France', 'Nigeria', 'Ghana', 'Gabon'].includes(country) ? n.replace(/^0/, '') : n);
  return n;
}
const phoneError = (n) => (/^\+229(?!01\d{8}$)/.test(n) ? 'Au Bénin, le numéro a 10 chiffres et commence par 01' : /^\+[1-9]\d{7,14}$/.test(n) ? '' : 'Numéro de téléphone invalide');
// Appel sans message d'erreur, pour les éléments facultatifs
const soft = async (fn, args) => (await sb.rpc(fn, args)).data || [];

/* ---------- Présence et notifications ---------- */
const VAPID_PUBLIC = 'BJs1qJt5JdOw3hUb9LDrfpQGdsp7THJTxJaIf9tOwsrKbBLJAuBz3k4-keORiSZt6kJjc5TkqRqqdx-rKXCLauA';
let pinger;
/* Messages non lus : sur l'icône de l'application, sur l'onglet Messages et dans la liste */
let unreadMap = new Map(), unreadTotal = 0, unreadTimer, unreadAsked = 0;
function paintCount(el, n) {
  if (!el) return;
  let dot = el.querySelector(':scope > .count');
  if (!n) return dot?.remove();
  if (!dot) { dot = document.createElement('em'); dot.className = 'count'; el.append(dot); }
  const text = n > 99 ? '99+' : String(n);
  if (dot.textContent !== text) dot.textContent = text;
}
function paintUnread() {
  app.querySelectorAll('nav [data-tab=chats], [data-side=chats]').forEach((el) => paintCount(el, unreadTotal));
  app.querySelectorAll('[data-peer]').forEach((el) => paintCount(el, unreadMap.get(el.dataset.peer) || 0));
}
function showBadge(n) {
  Promise.resolve(n > 0 ? navigator.setAppBadge?.(n) : navigator.clearAppBadge?.()).catch(() => {});
  // plus rien à lire : on retire aussi la notification (c'est elle qui fait le point sur l'icône Android)
  if (!n) navigator.serviceWorker?.ready.then((r) => r.getNotifications({ tag: 'kisora' })).then((l) => l?.forEach((x) => x.data?.messages && x.close())).catch(() => {});
}
async function refreshUnread() {
  if (!me || document.hidden) return;
  const ticket = ++unreadAsked;
  const { data, error } = await sb.rpc('unread');
  if (error || !data || ticket !== unreadAsked || !me) return;   // non_lus.sql pas encore exécuté : rien ne change
  unreadMap = new Map(data.map((x) => [x.peer, x.n]));
  const total = data.reduce((sum, x) => sum + x.n, 0);
  if (total > unreadTotal) wipe();   // la liste des conversations a changé
  unreadTotal = total;
  if (total) sb.rpc('mark_delivered').then(() => {});
  showBadge(total);
  paintUnread();
}
function stopUnread() { clearInterval(unreadTimer); unreadAsked++; unreadMap = new Map(); unreadTotal = 0; showBadge(0); }
document.addEventListener('visibilitychange', () => refreshUnread());
navigator.serviceWorker?.addEventListener('message', (e) => {
  if (e.data?.kisora === 'push') refreshUnread();
  if (e.data?.kisora === 'open-messages' && me) { turn++; views.chats(); }
});
const ping = () => { if (me && document.visibilityState === 'visible') sb.rpc('ping').then(() => {}); };
function startPing() {
  clearInterval(pinger); ping(); pinger = setInterval(ping, 60000);
  clearInterval(unreadTimer); refreshUnread(); unreadTimer = setInterval(refreshUnread, 20000);
}
document.addEventListener('visibilitychange', ping);
const pushOk = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const installed = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const pushOn = () => pushOk() && Notification.permission === 'granted' && localStorage.getItem('kisora-push') !== 'non';
const keyBytes = (k) => Uint8Array.from(atob(k.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
async function subscribePush() {
  const reg = await navigator.serviceWorker.ready;
  const sub = await reg.pushManager.getSubscription() || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(VAPID_PUBLIC) });
  const { error } = await sb.rpc('save_push', { sub: sub.endpoint });
  if (error) throw error;
}
async function enablePush() {
  try {
    if (await Notification.requestPermission() !== 'granted') return toast('Notifications refusées. Autorisez-les dans les réglages du téléphone.', 'help');
    localStorage.removeItem('kisora-push');
    await subscribePush();
    toast('Notifications activées');
  } catch { toast('Impossible d\'activer les notifications sur cet appareil', 'help'); }
}
async function disablePush() {
  localStorage.setItem('kisora-push', 'non');
  try {
    const sub = await (await navigator.serviceWorker.ready).pushManager.getSubscription();
    if (sub) { await sb.rpc('drop_push', { sub: sub.endpoint }); await sub.unsubscribe(); }
  } catch { /* rien à retirer */ }
}
// Champ mot de passe avec l'œil pour vérifier la saisie
const passwordInput = (attrs, name = 'password') => `<span class="pw"><input name="${name}" type="password" required ${attrs}><button type="button" class="eye" aria-label="Afficher le mot de passe">${ic('eye')}</button></span>`;
app.addEventListener('click', (e) => {
  const b = e.target.closest('.eye');
  if (!b) return;
  e.preventDefault();
  const input = b.previousElementSibling, show = input.type === 'password';
  input.type = show ? 'text' : 'password';
  b.innerHTML = ic(show ? 'eyeOff' : 'eye');
  b.setAttribute('aria-label', show ? 'Masquer le mot de passe' : 'Afficher le mot de passe');
});
function popup(title, html) {
  document.getElementById('how')?.remove();
  const el = document.createElement('div'); el.id = 'how'; el.setAttribute('role', 'dialog');
  el.innerHTML = `<div><h3>${title}</h3><p class="pre">${html}</p><button class="ok">J'ai compris</button></div>`;
  el.querySelector('button').onclick = () => el.remove();
  document.body.append(el);
}

/* ---------- Pages publiques ---------- */
const PLANS = [
  ['basic', 'Basic', 5000, ['Découvrir les profils', '10 coups de cœur par jour', 'Messages avec vos matchs']],
  ['premium', 'Premium', 15000, ['Coups de cœur illimités', 'Voir qui vous a aimé', 'Option « sans prise de tête »', '3 jetons par mois']],
  ['ultra', 'Ultra', 25000, ['Tout Premium', 'Profil mis en avant', '10 jetons par mois']],
];
let yearly = false;
const planCards = (cta) => `<div class="row"><button class="btn sm ${yearly ? '' : 'main'}" data-y="0">Mensuel</button><button class="btn sm ${yearly ? 'main' : ''}" data-y="1">Annuel · 2 mois offerts</button></div>
<div class="grid">${PLANS.map(([id, n, p, f]) => `<div class="card ${id === 'premium' ? 'hot' : ''}"><h3>${n}</h3><div class="price">${fcfa(yearly ? p * 10 : p)}</div><p class="mut">${yearly ? 'par an' : 'par mois'}</p><ul>${f.map((x) => `<li>${x}</li>`).join('')}</ul><button class="btn main" data-${cta}="${id}_${yearly ? 'y' : 'm'}">Choisir ${n}</button></div>`).join('')}</div>`;

/* ---------- Contenu modifiable par l'administrateur ---------- */
const TEXTS = [
  ['title', 'Grand titre (slogan)', 'Si tu me donnes un coup...'],
  ['intro', 'Texte sous le titre', "Le cercle de rencontres réservé aux adultes. Discret et respectueux."],
  ['cap1', 'Légende photo 1', 'Un regard'], ['cap2', 'Légende photo 2', 'Un sourire'], ['cap3', 'Légende photo 3', 'Une soirée'],
  ['ban_title', 'Titre de la bannière', "Discrétion d'abord"],
  ['ban_text', 'Texte de la bannière', 'Photos réservées aux membres, blocage et signalement en un geste.'],
];
const IMAGES = [['img1', 'Photo 1'], ['img2', 'Photo 2'], ['img3', 'Photo 3'], ['imgban', 'Bannière'], ['imghome', "Fond de l'accueil membre"], ['imgpublic', 'Fond avant connexion'], ['logo', 'Logo du site']];
let content = {};
const txt = (k) => esc(content[k] || TEXTS.find((t) => t[0] === k)[2]);
const pic = (k, v) => (content[k]?.startsWith(`${cfg.SUPABASE_URL}/storage/v1/object/public/site/`) ? `style="${v}:url('${esc(content[k])}')"` : '');
// Logo : celui choisi par l'administrateur, sinon logo.png
const logoSrc = () => (content.logo?.startsWith(`${cfg.SUPABASE_URL}/storage/v1/object/public/site/`) ? esc(content.logo) : 'logo.png');
const logo = () => `<span class="logo"><img src="${logoSrc()}" alt="KISORA"></span>`;
// Retire les marges vides autour du logo envoyé, en gardant la transparence
async function trimLogo(file) {
  const img = await createImageBitmap(file);
  const k = Math.min(1, 900 / Math.max(img.width, img.height));
  const c = document.createElement('canvas');
  c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
  const g = c.getContext('2d');
  g.drawImage(img, 0, 0, c.width, c.height);
  const d = g.getImageData(0, 0, c.width, c.height).data;
  let x0 = c.width, y0 = c.height, x1 = 0, y1 = 0;
  for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) {
    const i = (y * c.width + x) * 4;
    if (Math.abs(d[i] - d[0]) + Math.abs(d[i + 1] - d[1]) + Math.abs(d[i + 2] - d[2]) + Math.abs(d[i + 3] - d[3]) > 90) {
      x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
    }
  }
  const out = document.createElement('canvas');
  if (x1 <= x0 || y1 <= y0) { x0 = 0; y0 = 0; x1 = c.width - 1; y1 = c.height - 1; }
  out.width = x1 - x0 + 1; out.height = y1 - y0 + 1;
  out.getContext('2d').drawImage(c, x0, y0, out.width, out.height, 0, 0, out.width, out.height);
  return new Promise((ok) => out.toBlob(ok, 'image/png'));
}
const savedSite = () => { try { return JSON.parse(localStorage.getItem('kisora-site')); } catch { return null; } };
function keepSite() {
  if (content.title) document.title = `KISORA · ${content.title}`;
  try { localStorage.setItem('kisora-site', JSON.stringify({ content, free })); } catch { /* stockage indisponible */ }
}
async function loadContent() {
  const { data } = await sb.from('site_content').select('key,value');
  if (data) { content = Object.fromEntries(data.map((r) => [r.key, r.value])); keepSite(); }
}
async function saveContent(rows) {
  const { error } = await sb.from('site_content').upsert(rows);
  if (error) { toast(error.message, 'help'); throw error; }
  await loadContent();
}
// Compression automatique sur l'appareil, avant l'envoi : on baisse la qualité puis la taille
// jusqu'à passer sous le poids visé (WebP, sinon JPEG)
async function shrink(file, max = 1080, budget = 160000) {
  const img = await createImageBitmap(file);
  const c = document.createElement('canvas'), g = c.getContext('2d');
  const make = (type, q) => new Promise((ok) => c.toBlob(ok, type, q));
  let side = Math.min(max, Math.max(img.width, img.height)), type = 'image/webp', blob;
  for (;;) {
    const k = side / Math.max(img.width, img.height);
    c.width = Math.max(1, Math.round(img.width * k)); c.height = Math.max(1, Math.round(img.height * k));
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
    g.imageSmoothingQuality = 'high';
    g.drawImage(img, 0, 0, c.width, c.height);
    for (const q of [0.8, 0.7, 0.6, 0.5]) {
      blob = await make(type, q);
      if (type === 'image/webp' && blob?.type !== type) { type = 'image/jpeg'; blob = await make(type, q); }
      if (blob.size <= budget) return blob;
    }
    if (side <= 640) return blob;
    side = Math.round(side * 0.8);
  }
}

function landing() {
  const shot = (n) => `<figure class="shot s${n}" ${pic('img' + n, '--img')}><div></div><figcaption>${txt('cap' + n)}</figcaption></figure>`;
  app.innerHTML = `<div class="bgfade" ${pic('imgpublic', '--ban') || pic('imgban', '--ban')}></div><div class="top">${logo()}<span class="auth"><button class="btn sm main" id="up">S'inscrire</button><button class="btn sm" id="in">Se connecter</button></span></div>
  <section class="hero">
    <div><span class="pill">${ic('sparkles')} ${free ? 'Lancement : 100 % gratuit' : 'Inscription ouverte aux adultes'}</span>
    <h1>${txt('title').replace(/(\S+\s+\S+)$/, '<em>$1</em>')}</h1>
    <p class="mut">${txt('intro')}</p>
    <div class="row"><button class="btn main big" data-go>Créer mon compte ${ic('next')}</button></div></div>
    <div class="deck">${shot(1)}${shot(2)}${shot(3)}<span class="heart h1">${ic('heart')}</span><span class="heart h2">${ic('heart')}</span></div>
  </section>
  <div class="ribbon" aria-hidden="true"><div>${['Rencontrer', 'Discuter', 'Oser', 'Se respecter'].map((w) => `${w} ${ic('heart')} `).join('').repeat(4)}</div></div>
  <h2 class="center">Comment ça marche</h2>
  <div class="grid">${[['userPlus', 'Inscrivez-vous', 'Gratuit et réservé aux adultes.'], ['camera', 'Créez votre profil', 'Une belle photo, quelques mots, et c\'est parti.'], ['message', 'Faites la rencontre', 'Coup de cœur, match, puis discussion.']].map(([i, t, d]) => `<div class="card step"><span>${ic(i)}</span><h3>${t}</h3><p class="mut">${d}</p></div>`).join('')}</div>
  <section class="banner" ${pic('imgban', '--ban')}><h2>${txt('ban_title')}</h2><p>${txt('ban_text')}</p><button class="btn main big" data-go>Rejoindre KISORA</button></section>
  ${free ? '' : `<h2>Abonnements</h2>${planCards('join')}`}
  <p class="mut center">Photos d'illustration · 18 ans et plus · Toute demande d'argent entre membres est interdite · <a href="cgu.html" style="color:inherit">Conditions</a></p>`;
  enter('landing');
  on('#in', 'click', () => login());
  on('#up', 'click', () => signup());
  on('[data-go],[data-join]', 'click', () => signup());
  on('[data-y]', 'click', (_, el) => { yearly = el.dataset.y === '1'; landing(); });
}

const backBar = () => `<div class="top">${logo()}<button class="btn sm" id="back">${ic('back')} Retour</button></div>`;
function login() {
  app.innerHTML = `${backBar()}<h2 class="center">Bon retour</h2>
  <form><label>E-mail ou numéro<input name="login" required autocomplete="username" autocapitalize="none" placeholder="Hors Bénin : +228…"></label><label>Mot de passe${passwordInput('autocomplete="current-password"')}</label><button class="btn main">Se connecter</button></form>
  <p class="links"><button class="link" id="forgot">Mot de passe oublié ?</button><button class="link" id="up">Créer un compte</button><button class="link" id="aid">${ic('help')} Je n'arrive pas à me connecter</button></p>`;
  enter('login');
  on('#back', 'click', landing);
  on('#up', 'click', signup);
  on('#aid', 'click', guestHelp);
  on('#forgot', 'click', async () => {
    const email = $('input[name=login]').value.trim();
    if (!/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(email)) return toast('Saisissez votre adresse e-mail dans le champ de connexion.', 'help');
    const button = $('#forgot');
    button.disabled = true;
    button.textContent = 'Envoi en cours…';
    try {
      const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: SITE + '/' });
      if (error) throw error;
      toast('Si cette adresse correspond à un compte, un e-mail de réinitialisation a été envoyé.');
    } catch (error) {
      toast('Impossible d’envoyer le lien. Réessayez plus tard.', 'help');
    } finally {
      if (button.isConnected) { button.disabled = false; button.textContent = 'Mot de passe oublié ?'; }
    }
  });
  on('form', 'submit', async (e, f) => {
    e.preventDefault();
    const { login: who, password } = Object.fromEntries(new FormData(f));
    let email = who.trim();
    if (!email.includes('@')) {
      const res = await sb.rpc('login_email', { p_phone: fullPhone(email, 'Bénin'), p_password: password });
      if (res.error) return toast(res.error.message, 'help');
      if (!res.data) return toast('Identifiants incorrects', 'help');
      email = res.data;
    }
    const { error } = await sb.auth.signInWithPassword({ email, password });
    if (error) return toast('Identifiants incorrects ou e-mail non confirmé', 'help');
    start();
  });
}

function signup() {
  const max = new Date(); max.setFullYear(max.getFullYear() - 18);
  app.innerHTML = `${backBar()}<h2 class="center">Créer mon compte</h2>
  <form><label>Prénom ou pseudo<input name="name" required minlength="2" maxlength="40"></label>
  <label>Date de naissance<input name="birthdate" type="date" required max="${max.toISOString().slice(0, 10)}"></label>
  <label>Pays${countrySelect('Bénin')}</label><label>Ville<input name="city" required maxlength="60"></label>
  <label>Téléphone (facultatif)<span class="tel"><i id="dial">+229</i><input name="phone" type="tel" inputmode="tel" maxlength="22" autocomplete="tel-national"></span></label>
  <label>Je suis<select name="gender"><option value="femme">Une femme</option><option value="homme">Un homme</option><option value="autre">Autre</option></select></label>
  <label>Je cherche<select name="seeking"><option value="tous">Tout le monde</option><option value="femme">Des femmes</option><option value="homme">Des hommes</option></select></label>
  <label>E-mail<input name="email" type="email" required></label><label>Mot de passe (8 caractères min.)${passwordInput('minlength="8" autocomplete="new-password"')}</label>
  <label class="check"><input type="checkbox" required> J'ai 18 ans ou plus et j'accepte <a href="cgu.html" target="_blank" style="color:inherit">les conditions</a></label>
  <button class="btn main">S'inscrire</button></form>`;
  enter('signup');
  const signupForm = app.querySelector('form');
  sb?.rpc('signup_open').then(({ data }) => {
    if (data === false && signupForm?.isConnected) signupForm.outerHTML = `<div class="box center">${ic('clock')}<b>Les inscriptions sont fermées pour le moment</b><p class="mut">Revenez un peu plus tard.</p></div>`;
  });
  on('#back', 'click', landing);
  on('select[name=country]', 'change', (_, el) => { $('#dial').textContent = DIAL[el.value] || '+…'; });
  on('form', 'submit', async (e, f) => {
    e.preventDefault();
    const { email, password, ...data } = Object.fromEntries(new FormData(f));
    if (/kisora|assistance|admin/i.test(data.name)) return toast('Ce pseudo est réservé', 'help');
    const phone = fullPhone(data.phone, data.country);
    delete data.phone;
    if (phone) { if (phoneError(phone)) return toast(phoneError(phone), 'help'); data.phone = phone; }
    const res = await sb.auth.signUp({ email, password, options: { data, emailRedirectTo: anonCode ? anonLink(anonCode) : SITE } });
    if (res.error) return toast('Inscription refusée. Vérifiez vos informations.', 'help');
    if (res.data.session) {
      await start();
      if (phone && me && !me.phone) toast('Ce numéro n\'a pas pu être enregistré. Vérifiez-le dans votre profil.', 'help');
      return;
    }
    app.innerHTML = '<h2 class="center">Vérifiez votre boîte e-mail pour confirmer votre compte.</h2>';
  });
}

const SUBJECTS = [['compte', 'Accès à mon compte'], ['paiement', 'Paiement'], ['signalement', 'Signaler un problème'], ['autre', 'Autre']];
const subjectSelect = () => `<label>Sujet<select name="subject">${SUBJECTS.map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select></label>`;
function guestHelp() {
  app.innerHTML = `${backBar()}<h2 class="center">Assistance</h2>
  <form><label>Votre pseudo<input name="pseudo" required minlength="2" maxlength="60"></label>
  <label>E-mail ou numéro pour vous recontacter<input name="contact" required minlength="6" maxlength="100"></label>${subjectSelect()}
  <label>Expliquez le problème (n'écrivez jamais votre mot de passe)<textarea name="body" rows="5" required maxlength="1000"></textarea></label>
  <button class="btn main">Envoyer</button></form>`;
  enter('guest');
  on('#back', 'click', login);
  on('form', 'submit', async (e, f) => {
    e.preventDefault();
    await rpc('help_public', Object.fromEntries(new FormData(f)));
    landing(); popup('Demande envoyée', 'L\'équipe KISORA vous recontactera au moyen indiqué.');
  });
}
function newPassword() {
  app.innerHTML = `<div class="top">${logo()}</div>
    <section class="auth-card">
      <h2 class="center">Nouveau mot de passe</h2>
      <p class="mut center">Choisissez un nouveau mot de passe pour votre compte KISORA.</p>
      <form id="reset-password-form">
        <label>Nouveau mot de passe (8 caractères minimum)${passwordInput('minlength="8" autocomplete="new-password"')}</label>
        <label>Confirmer le nouveau mot de passe${passwordInput('minlength="8" autocomplete="new-password"', 'confirm_password')}</label>
        <button class="btn main" type="submit">Enregistrer mon nouveau mot de passe</button>
      </form>
    </section>`;
  on('#reset-password-form', 'submit', async (e, f) => {
    e.preventDefault();
    const values = Object.fromEntries(new FormData(f));
    if (!values.password || values.password.length < 8) return toast('Le mot de passe doit contenir au moins 8 caractères.', 'help');
    if (values.password !== values.confirm_password) return toast('Les deux mots de passe ne correspondent pas.', 'help');
    const button = f.querySelector('button[type="submit"]');
    button.disabled = true;
    button.textContent = 'Enregistrement…';
    const { error } = await sb.auth.updateUser({ password: values.password });
    if (error) {
      button.disabled = false;
      button.textContent = 'Enregistrer mon nouveau mot de passe';
      return toast('Le lien est peut-être expiré. Demandez un nouveau lien de réinitialisation.', 'help');
    }
    recovering = false;
    history.replaceState(history.state, '', '/');
    await sb.auth.signOut();
    toast('Mot de passe modifié. Connectez-vous avec votre nouveau mot de passe.');
    login();
  });
}

/* ---------- Espace membre ---------- */
const TABS = [['home', 'Accueil', 'house'], ['discover', 'Découvrir', 'flame'], ['likes', 'Cœurs', 'heart'], ['chats', 'Messages', 'message'], ['vip', 'VIP', 'crown'], ['offers', 'Offres', 'gem'], ['account', 'Profil', 'user']];
// Le compte de gestion n'est pas un membre : pas de Découvrir, Admirateurs, VIP ni Offres
const OWNER_TABS = [TABS[0], ['members', 'Membres', 'user'], TABS[3], ['help', 'Assistance', 'help'], ['account', 'Profil', 'pencil']];
// Menu latéral du compte de gestion (PC)
const SIDE = [['Pilotage', [['home', 'Tableau de bord', 'house'], ['members', 'Membres', 'user']]],
  ['À traiter', [['help', 'Assistance', 'help'], ['certif', 'Certifications', 'badge'], ['anon', 'Messages anonymes', 'mail'], ['contract', 'Contrat des membres', 'pencil'], ['reports', 'Signalements', 'flag'], ['chats', 'Messages', 'message']]],
  ['Communication', [['cast', 'Diffusion', 'megaphone'], ['ads', 'Annonces', 'sparkles'], ['vipadm', 'VIP Club', 'crown']]],
  ['Réglages', [['admin', 'Apparence du site', 'pencil'], ['team', 'Équipe', 'shield'], ['me', 'Mon profil', 'logout']]]];
const TITLES = Object.fromEntries(SIDE.flatMap(([, l]) => l.map(([id, label]) => [id, label])));
function go(section) {
  if (['home', 'members', 'help', 'chats', 'anon', 'contract'].includes(section)) return views[section]();
  accTab = section; return views.account();
}
/* Transitions entre rubriques : un effet visuel seulement, le chargement ne change pas */
let shown = '';
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const contentOf = () => app.querySelectorAll(':scope > :not(nav):not(aside):not(.brand):not(.top):not(.bgfade)');
// Dès le toucher : le bouton choisi s'allume et l'ancienne page s'estompe
app.addEventListener('click', (e) => {
  if (e.target.closest('nav [data-tab], .seg [data-t], [data-go], [data-side], [data-i], [data-write]')) turn++;
  const b = e.target.closest('nav [data-tab], .seg [data-t], [data-go], [data-side]');
  if (!b || !me || b.classList.contains('on')) return;
  if (b.matches('[data-tab], [data-t], [data-side]')) [...b.parentElement.children].forEach((x) => x.classList.toggle('on', x === b));
  if (calm.matches) return;
  contentOf().forEach((el) => {
    const dim = el.animate([{ opacity: 1 }, { opacity: 0.55 }], { duration: 220, easing: 'ease-out', fill: 'forwards' });
    setTimeout(() => dim.cancel(), 6000); // si la page ne s'ouvre pas, on ne reste pas estompé
  });
}, true);
// La nouvelle page arrive en glissant : de la droite si on avance dans le menu, de la gauche si on revient
const ORDER = ['contract-gate', 'contract-no', 'contract', 'landing', 'anonask', 'login', 'signup', 'guest', 'home', 'anonwrite', 'anon', 'members', 'discover', 'likes', 'chats', 'chat', 'vip', 'offers', 'help',
  'account-me', 'account-admin', 'account-ads', 'account-vipadm', 'account-certif', 'account-reports', 'account-cast', 'account-team'];
function enter(key) {
  if (key === shown) return; // pas d'effet quand la même page se rafraîchit
  const rank = (k) => ORDER.indexOf(k.startsWith('chat:') ? 'chat' : k);
  const from = shown && rank(key) < rank(shown) ? -16 : 16;
  shown = key;
  track(key);
  scrollTo(0, 0);
  if (calm.matches) return;
  contentOf().forEach((el) => {
    // La carte flottante a déjà son mouvement : fondu seul
    const move = !el.matches('.float');
    el.animate([{ opacity: 0.4, ...(move && { translate: `${from}px 0` }) }, { opacity: 1, ...(move && { translate: '0 0' }) }], { duration: 260, easing: 'cubic-bezier(.22,.61,.36,1)' });
  });
}

/* Bouton « retour » du téléphone : ferme ce qui est ouvert, puis revient à l'écran précédent */
const trail = [], peers = new Map();
let depth = history.state?.d || 0, rewinding = false;
function layer() {
  return app.querySelector(':scope > #viewer, :scope > #sheet') || document.querySelector('body > #how, body > #intro')
    || (isPC() ? null : app.querySelector('#mdetail .card-m'));
}
function closeLayer(el) {
  if (el.id === 'intro') el.querySelector('.skip')?.click();
  else if (el.matches('.card-m')) el.querySelector('#mclose')?.click();
  else if (el.id === 'how') [...el.querySelectorAll('button')].pop()?.click();
  else el.remove();
}
function syncHistory() {
  if (rewinding) return;
  const want = Math.max(0, trail.length - 1) + (layer() ? 1 : 0);
  while (depth < want) history.pushState({ d: ++depth }, '');
  if (depth > want) {
    rewinding = true; history.go(want - depth); depth = want;
    setTimeout(() => { rewinding = false; }, 600);
  }
}
function track(key) {
  const root = me ? 'home' : 'landing', at = trail.indexOf(key);
  if (at >= 0) trail.length = at + 1;
  else if (key === 'home' || key === 'landing') trail.splice(0, trail.length, key);
  else if (key.startsWith('chat:')) {
    const open = trail.findIndex((k) => k.startsWith('chat:'));
    if (open >= 0) trail.length = open;
    if (!trail.length) trail.push(root);
    trail.push(key);
  } else trail.splice(0, trail.length, root, key);
  syncHistory();
}
function openScreen(key) {
  if (key.startsWith('chat:')) return chat(key.slice(5), peers.get(key.slice(5)) || '');
  if (key.startsWith('account-')) { accTab = key.slice(8); return views.account(); }
  const open = { landing, login, signup, guest: guestHelp, anonask: anonInvite, anonwrite: anonWrite }[key];
  return open ? open() : views[key]?.();
}
addEventListener('popstate', (e) => {
  const d = e.state?.d || 0;
  if (rewinding) { rewinding = false; depth = d; return syncHistory(); }
  const back = d < depth;
  depth = d;
  if (back) {
    turn++;
    const top = layer();
    if (top) closeLayer(top);
    else if (trail.length > 1) { trail.pop(); openScreen(trail[trail.length - 1]); }
  }
  syncHistory();
});
new MutationObserver(() => { syncHistory(); paintUnread(); }).observe(app, { childList: true, subtree: true });
new MutationObserver(syncHistory).observe(document.body, { childList: true });

let chatViewportCleanup = null;
function stopChatViewport() {
  if (chatViewportCleanup) chatViewportCleanup();
  chatViewportCleanup = null;
  document.body.classList.remove('kb');
  document.documentElement.style.removeProperty('--chat-viewport-height');
  document.documentElement.style.removeProperty('--chat-viewport-top');
}
// La discussion occupe exactement la zone visible : quand le clavier s'ouvre, la saisie se pose dessus
const tallest = new Map();   // hauteur sans clavier, pour chaque largeur d'écran
function startChatViewport() {
  stopChatViewport();
  const viewport = window.visualViewport, root = document.documentElement.style;
  let later;
  const update = () => {
    const box = app.querySelector('.chat');
    const nearBottom = box && box.scrollHeight - box.scrollTop - box.clientHeight < 90;
    const height = viewport?.height || window.innerHeight;
    const full = Math.max(tallest.get(window.innerWidth) || 0, height, window.innerHeight);
    tallest.set(window.innerWidth, full);
    const typing = Boolean(document.activeElement?.matches('input, textarea'));
    const opened = typing && full - height > 120, was = document.body.classList.contains('kb');
    root.setProperty('--chat-viewport-height', `${height}px`);
    root.setProperty('--chat-viewport-top', `${viewport?.offsetTop || 0}px`);
    document.body.classList.toggle('kb', opened);
    if (nearBottom || (opened && !was)) requestAnimationFrame(() => { if (box?.isConnected) box.scrollTop = box.scrollHeight; });
  };
  const settle = () => { update(); clearTimeout(later); later = setTimeout(update, 350); };   // iPhone annonce la taille en retard
  update();
  viewport?.addEventListener('resize', update);
  viewport?.addEventListener('scroll', update);
  window.addEventListener('resize', update);
  app.addEventListener('focusin', settle);
  app.addEventListener('focusout', settle);
  chatViewportCleanup = () => {
    clearTimeout(later);
    viewport?.removeEventListener('resize', update);
    viewport?.removeEventListener('scroll', update);
    window.removeEventListener('resize', update);
    app.removeEventListener('focusin', settle);
    app.removeEventListener('focusout', settle);
  };
}
// Quitte le canal de la discussion, en éteignant « écrit… » chez l'autre
function dropTyping() {
  const channel = typingChannel;
  if (!channel) return;
  typingChannel = null;
  if (channel.state === 'joined') channel.send({ type: 'broadcast', event: 'typing', payload: { from: me?.id, typing: false } });
  channelGone = Promise.resolve(sb.removeChannel(channel)).catch(() => {});
}
function shell(tab, html, head, key) {
  if (me) loadFlags().catch(() => {});
  clearInterval(timer);
  dropTyping();
  player.pause(); playing = '';
  const tabs = me.is_owner ? OWNER_TABS : TABS.filter(([id]) => (!free || id !== 'offers') && (id !== 'vip' || vipVisible()));
  const current = tab === 'account' ? accTab : tab;
  const inChat = Boolean(key && key.startsWith('chat:'));
  const chatMenu = inChat ? `<div class="chat-menu-wrap"><button type="button" class="chat-menu-toggle" id="chat-menu-toggle" aria-label="Options de la conversation" aria-haspopup="menu" aria-expanded="false">⋮</button><div class="chat-menu" id="chat-menu" role="menu" hidden><button type="button" role="menuitem" data-chat-action="report">Signaler</button><button type="button" role="menuitem" data-chat-action="block">Bloquer</button></div></div>` : '';
  const top = `<div class="top">${logo()}<span class="mut">${free || me.is_owner ? '' : `${me.tokens} jeton(s) · ${tier() ? tier().toUpperCase() : 'sans abonnement'}`}</span>${chatMenu}</div>`;
  const side = me.is_owner ? `<aside class="side">${logo()}${SIDE.map(([group, items]) => `<h6>${group}</h6>${items.map(([id, label, i]) => `<button data-side="${id}" class="${id === current ? 'on' : ''}">${ic(i)} ${label}</button>`).join('')}`).join('')}</aside>` : '';
  app.innerHTML = `${head ? `<div class="brand">${logo()}</div>` + head : top}${html}
  ${side}<nav>${tabs.map(([id, l, i]) => `<button data-tab="${id}" class="${id === (me.is_owner && tab === 'account' && accTab !== 'me' ? 'home' : tab) ? 'on' : ''}"><i>${ic(i)}</i>${l}</button>`).join('')}</nav>`;
  document.body.classList.toggle('in-chat', Boolean(key && key.startsWith('chat:')));
  if (inChat) startChatViewport(); else stopChatViewport();
  document.body.classList.toggle('owner', me.is_owner === true);
  on('[data-tab]', 'click', (_, el) => { if (el.dataset.tab === tab) wipe(); if (el.dataset.tab === 'account' && me.is_owner) accTab = 'me'; views[el.dataset.tab](); });
  on('[data-side]', 'click', (_, el) => go(el.dataset.side));
  enter(key || (tab === 'account' ? `account-${accTab}` : tab));
}
async function reload() {
  const { data: { session } } = await sb.auth.getSession();
  const id = session.user.id;
  const [profile, invite, phone] = await Promise.all([
    sb.from('profiles').select('*').eq('id', id).single(),
    sb.from('vip_requests').select('status,code').eq('user_id', id).maybeSingle(),
    sb.rpc('my_phone'),
    loadFlags().catch(() => {}),
  ]);
  me = profile.data;
  if (me) Object.assign(me, { invite: invite.data || null, phone: phone.data || '' });
}

const today = () => new Date().toLocaleDateString('en-CA');
const live = (a) => a.active && (!a.ends_on || a.ends_on >= today());
const safeLink = (u) => (String(u || '').startsWith('https://') ? esc(u) : '');
const siteImg = (u) => (String(u || '').startsWith(`${cfg.SUPABASE_URL}/storage/v1/object/public/site/`) ? `style="--ad:url('${esc(u)}')"` : '');
async function annonces() {
  const { data } = await sb.from('annonces').select('*').order('created_at', { ascending: false });
  return data || [];
}

// Rubrique dépliante. Les rubriques ouvertes le restent quand la page se rafraîchit.
const folds = new Map();
app.addEventListener('toggle', (e) => { const d = e.target; if (d.dataset?.fold) folds.set(d.dataset.fold, d.open); }, true);
const fold = (id, icon, title, note, html, open = false) => `<details class="box fold" data-fold="${id}" ${folds.get(id) ?? open ? 'open' : ''}><summary>${ic(icon)}<span><b>${title}</b>${note ? `<small>${note}</small>` : ''}</span></summary><div class="fold-body">${html}</div></details>`;

/* ---------- Messages anonymes ----------
   Chaque membre partage un lien ; il faut être inscrit pour écrire. Le destinataire ne voit pas le nom,
   seul l'administrateur principal le voit et peut le débloquer après paiement (voir supabase/anonymes.sql). */
const ANON_KEY = 'kisora-anon';
const anonPending = () => {
  try {
    const x = JSON.parse(localStorage.getItem(ANON_KEY));
    return x && Date.now() - x.at < 7 * 864e5 ? x.code : '';
  } catch { return ''; }
};
let anonCode = '';
function anonKeep(code) {
  anonCode = code;
  try { code ? localStorage.setItem(ANON_KEY, JSON.stringify({ code, at: Date.now() })) : localStorage.removeItem(ANON_KEY); } catch { /* stockage refusé */ }
}
// Les membres ne voient la rubrique qu'une fois anonymes.sql exécuté
const anonOn = () => FLAGS.anonymous === true;
const anonLink = (code) => `${SITE}/${code}`;
// Adresse d'un lien personnel : kisora.online/pseudo (les anciens ?m=code restent acceptés)
const ANON_RESERVED = ['api', 'cgu', 'img', 'index', 'sw', 'config', 'app', 'icons', 'install', 'style', 'logo', 'manifest', 'admin', 'assets', 'kisora'];
function anonFromUrl(q) {
  const code = (q.get('m') || location.pathname.replace(/^\/|\/$/g, '')).toLowerCase();
  return /^[a-z0-9-]{2,30}$/.test(code) && !ANON_RESERVED.includes(code) ? code : '';
}
const anonWhen = (d) => new Date(d).toLocaleString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const anonTruth = (name) => `<p class="anon-truth">${ic('eye')} <span><b>${esc(name)}</b> ne verra pas votre nom. L'équipe KISORA, elle, sait qui écrit, et ${esc(name)} peut demander à connaître votre nom contre paiement.</span></p>`;
const anonGone = () => { anonKeep(''); toast('Ce lien n\'est plus actif', 'help'); };

// Visiteur non inscrit : on propose l'inscription avant d'écrire
async function anonInvite() {
  const asked = turn;
  const { data: name } = await sb.rpc('anon_target', { c: anonCode });
  if (asked !== turn) return;
  if (!name) { anonGone(); return landing(); }
  app.innerHTML = `<div class="top">${logo()}</div><div class="anon-hero">${ic('mail')}<h2>Laissez un message anonyme à ${esc(name)}</h2>
    <p class="mut">Dites ce que vous pensez ou ce que vous attendez. Pour écrire, inscrivez-vous d'abord : c'est rapide.</p></div>
    <div class="anon-box">${anonTruth(name)}<button class="btn main full" id="a-up">${ic('userPlus')} S'inscrire et écrire</button>
    <button class="btn full" id="a-in">J'ai déjà un compte</button></div>`;
  enter('anonask');
  on('#a-up', 'click', signup);
  on('#a-in', 'click', login);
}

async function anonWrite() {
  const asked = turn, code = anonCode;
  const { data: name } = await sb.rpc('anon_target', { c: code });
  if (asked !== turn) return;
  if (!name) { anonGone(); return views.home(); }
  app.innerHTML = `${backBar()}<div class="anon-hero">${ic('mail')}<h2>Message anonyme à ${esc(name)}</h2></div>
    <form id="a-send">${anonTruth(name)}<label>Votre message<textarea name="body" rows="6" required minlength="2" maxlength="500" placeholder="Ce que je pense de toi…"></textarea></label>
    <button class="btn main">${ic('send')} Envoyer</button></form>`;
  enter('anonwrite');
  on('#back', 'click', () => { anonKeep(''); views.home(); });
  on('#a-send', 'submit', async (e, f) => {
    e.preventDefault();
    const button = f.querySelector('button');
    button.disabled = true;
    const { error } = await sb.rpc('anon_send', { c: code, txt: f.body.value.trim() });
    if (error) { button.disabled = false; return toast(error.message, 'help'); }
    anonKeep('');
    toast('Message envoyé');
    views.home();
  });
}

async function anonShare(code) {
  const url = anonLink(code), text = 'Dites-moi ce que vous pensez de moi, de façon anonyme :';
  if (navigator.share) {
    try { return await navigator.share({ title: 'KISORA', text, url }); } catch (e) { if (e.name === 'AbortError') return; }
  }
  try { await navigator.clipboard.writeText(url); toast('Lien copié'); } catch { toast('Copiez le lien affiché', 'help'); }
}

async function anonMember() {
  const asked = turn;
  const { data, error } = await sb.rpc('anon_mine');
  if (asked !== turn) return;
  if (error || !data) { toast('Messages anonymes indisponibles pour le moment', 'help'); return views.home(); }
  const list = data.messages || [], locked = data.hidden_names;
  const linkBox = !data.code ? `<div class="box anon-link"><b>Créez votre lien</b><small>Partagez-le sur vos réseaux : vos contacts vous écrivent sans que leur nom s'affiche.</small><button class="btn main" id="a-make">${ic('plus')} Créer mon lien</button></div>`
    : `<div class="box anon-link"><b>Mon lien</b><input readonly value="${esc(anonLink(data.code))}" aria-label="Mon lien">
      <div class="row"><button class="btn main" id="a-share">${ic('share')} Partager</button><button class="btn" id="a-copy">Copier</button></div>
      <label class="switch"><span>Recevoir des messages</span><input type="checkbox" id="a-open" role="switch" ${data.open ? 'checked' : ''}></label>
      <button class="link" id="a-renew">Changer de lien</button></div>`;
  const unlock = !locked ? '' : data.access === 'pending' ? `<div class="box anon-link"><b>${ic('clock')} Demande en attente</b><p class="pre">${esc(data.pay_message)}</p></div>`
    : `<div class="box anon-link"><b>Qui m'a écrit ?</b>${data.access === 'refused' ? '<small>Votre précédente demande a été refusée.</small>' : ''}<small>${locked} message(s) sans nom. Le déblocage est payant et concerne les messages reçus jusqu'à votre demande.</small>
      <button class="btn main" id="a-ask">${ic('eye')} Demander à voir les noms</button></div>`;
  const card = (m) => `<div class="box anon-msg ${m.new ? 'fresh-msg' : ''}"><p class="pre">${esc(m.body)}</p>
    <small>${m.revealed ? `<b>${esc(m.from_name || 'Compte supprimé')}</b>${m.from_city ? `, ${esc(m.from_city)}` : ''}` : 'Anonyme'} · ${anonWhen(m.at)}${m.reported ? ' · signalé' : ''}</small>
    <div class="anon-acts">${m.reported ? '' : `<button data-act="report" data-id="${m.id}">${ic('flag')} Signaler</button>`}<button data-act="block" data-id="${m.id}">${ic('x')} Bloquer</button><button data-act="delete" data-id="${m.id}">${ic('trash')} Supprimer</button></div></div>`;
  shell('anon', `<div class="acc"><h2>Messages anonymes</h2>${linkBox}${unlock}<h3>Reçus (${list.length})</h3>${list.map(card).join('') || '<p class="mut">Aucun message pour le moment.</p>'}</div>`);
  const run = async (name, args, done) => {
    const { error: e } = await sb.rpc(name, args);
    if (e) return toast(e.message, 'help');
    if (done) toast(done);
    anonMember();
  };
  on('#a-make', 'click', () => run('anon_make_link', { renew: false }, 'Votre lien est prêt'));
  on('#a-share', 'click', () => anonShare(data.code));
  on('#a-copy', 'click', async () => { try { await navigator.clipboard.writeText(anonLink(data.code)); toast('Lien copié'); } catch { $('.anon-link input').select(); } });
  on('#a-open', 'change', (_, el) => run('anon_set_open', { v: el.checked }, el.checked ? 'Lien ouvert' : 'Lien fermé'));
  on('#a-renew', 'click', () => { if (confirm('L\'ancien lien ne fonctionnera plus. Continuer ?')) run('anon_make_link', { renew: true }, 'Nouveau lien créé'); });
  on('#a-ask', 'click', () => run('anon_ask', {}, 'Demande envoyée'));
  const sure = { report: 'Signaler ce message à KISORA ?', block: 'Ne plus recevoir de messages de cette personne ?', delete: 'Supprimer ce message ?' };
  const said = { report: 'Message signalé', block: 'Personne bloquée', delete: 'Message supprimé' };
  on('[data-act]', 'click', (_, el) => { const a = el.dataset.act; if (confirm(sure[a])) run('anon_act', { msg: Number(el.dataset.id), action: a }, said[a]); });
}

async function anonOwner() {
  const asked = turn;
  const { data, error } = await sb.rpc('owner_anon');
  if (asked !== turn) return;
  if (error || !data) { toast('Exécutez anonymes.sql dans Supabase', 'help'); return views.home(); }
  const req = (r) => `<div class="box req"><b>${esc(r.name)}</b><small>${r.city ? `${esc(r.city)} · ` : ''}${r.count} nom(s) demandé(s) · ${anonWhen(r.at)}</small>
    <button class="btn sm main" data-grant="${r.user_id}" data-ok="1" data-name="${esc(r.name)}">Paiement reçu : débloquer</button> <button class="btn sm" data-grant="${r.user_id}" data-ok="0" data-name="${esc(r.name)}">Refuser</button></div>`;
  const card = (m) => `<div class="box anon-msg ${m.reported ? 'fresh-msg' : ''}"><small><b>${esc(m.from_name || 'Compte supprimé')}</b> → ${esc(m.to_name)} · ${anonWhen(m.at)}</small><p class="pre">${esc(m.body)}</p>
    <small>${[m.reported && 'Signalé', m.hidden && 'Masqué par le destinataire', m.revealed && 'Nom débloqué'].filter(Boolean).join(' · ')}</small>
    <div class="anon-acts"><button data-gone="${m.id}">${ic('trash')} Effacer définitivement</button></div></div>`;
  shell('anon', `<div class="acc section"><h2>Messages anonymes</h2>
    ${fold('anon-reqs', 'eye', 'Demandes de noms', `${data.requests.length} en attente`, data.requests.map(req).join('') || '<p class="mut">Aucune demande.</p>', data.requests.length > 0)}
    ${fold('anon-pay', 'pencil', 'Message de paiement', 'Affiché après une demande', `<form id="a-pay"><div class="box"><label class="field">Montant et numéro de paiement<textarea name="msg" rows="4" maxlength="500" required>${esc(data.pay_message)}</textarea></label></div><button class="btn main">Enregistrer</button></form>`)}
    <h3>Derniers messages (${data.messages.length})</h3>${data.messages.map(card).join('') || '<p class="mut">Aucun message.</p>'}</div>`, '<span></span>');
  on('#a-pay', 'submit', async (e, f) => {
    e.preventDefault();
    const { error: err } = await sb.rpc('owner_anon_message', { txt: f.msg.value });
    if (err) return toast(err.message, 'help');
    toast('Message enregistré'); anonOwner();
  });
  on('[data-grant]', 'click', async (_, el) => {
    const ok = el.dataset.ok === '1';
    if (!confirm(ok ? `Confirmez-vous avoir reçu le paiement de ${el.dataset.name} ?` : `Refuser la demande de ${el.dataset.name} ?`)) return;
    const { error: err } = await sb.rpc('owner_anon_grant', { target: el.dataset.grant, accept: ok });
    if (err) return toast(err.message, 'help');
    toast(ok ? 'Noms débloqués' : 'Demande refusée'); anonOwner();
  });
  on('[data-gone]', 'click', async (_, el) => {
    if (!confirm('Effacer ce message pour tout le monde ?')) return;
    const { error: err } = await sb.rpc('owner_anon_delete', { msg: Number(el.dataset.gone) });
    if (err) return toast(err.message, 'help');
    anonOwner();
  });
}

/* ---------- Contrat des membres ----------
   À accepter avant d'accéder à son compte (voir supabase/contrat.sql). */
async function contractGate(c) {
  me = null; // aucune navigation tant que le contrat n'est pas accepté
  app.innerHTML = `<div class="top">${logo()}</div><div class="contract"><h2>Contrat du membre</h2><p class="mut">Lisez-le avant d'accéder à votre compte.</p>
    <div class="box"><p class="pre">${esc(c.body)}</p></div>
    <button class="btn main full" id="c-yes">J'accepte</button><button class="btn full" id="c-no">Je refuse</button></div>`;
  enter('contract-gate');
  const answer = async (accept) => {
    const { error } = await sb.rpc('contract_answer', { v: c.version, accept });
    if (error) { toast(error.message, 'help'); start(); return false; }
    return true;
  };
  on('#c-yes', 'click', async (_, el) => { el.disabled = true; if (await answer(true)) start(); });
  on('#c-no', 'click', async () => {
    if (!confirm('Sans acceptation, vous ne pouvez pas accéder à votre compte. Refuser ?')) return;
    if (!(await answer(false))) return;
    await sb.auth.signOut();
    app.innerHTML = `<div class="top">${logo()}</div><div class="contract center"><h2>Contrat refusé</h2><p class="mut">Vous êtes déconnecté. Vous pouvez vous reconnecter à tout moment pour le relire et l'accepter.</p><button class="btn main full" id="c-back">Relire le contrat</button></div>`;
    enter('contract-no');
    on('#c-back', 'click', login);
  });
}

async function contractMember() {
  const asked = turn;
  const { data } = await sb.rpc('contract_status');
  if (asked !== turn) return;
  if (!data) { toast('Contrat indisponible pour le moment', 'help'); return views.account(); }
  shell('contract', `<div class="acc"><h2>Mon contrat</h2>${data.accepted_at ? `<p class="mut">Accepté le ${new Date(data.accepted_at).toLocaleDateString('fr-FR')}</p>` : ''}<div class="box"><p class="pre contract-text">${esc(data.body)}</p></div></div>`);
}

async function contractOwner() {
  const asked = turn;
  const { data, error } = await sb.rpc('owner_contract');
  if (asked !== turn) return;
  if (error || !data) { toast('Exécutez contrat.sql dans Supabase', 'help'); return views.home(); }
  shell('contract', `<div class="acc section"><h2>Contrat des membres</h2><p class="mut">Version ${data.version} · ${data.accepted} membre(s) l'ont acceptée · ${data.refused.length} refus</p>
    <form id="c-save"><div class="box"><label class="field">Texte du contrat<textarea name="body" rows="22" required minlength="50" maxlength="20000">${esc(data.body)}</textarea></label></div><button class="btn main">Publier les modifications</button></form>
    ${data.refused.length ? `<h3>Refus</h3><div class="box">${data.refused.map((r) => `<div class="code"><span><b>${esc(r.name)}</b><small>${new Date(r.at).toLocaleDateString('fr-FR')}</small></span></div>`).join('')}</div>` : ''}</div>`, '<span></span>');
  on('#c-save', 'submit', async (e, f) => {
    e.preventDefault();
    if (!confirm('Tous les membres devront accepter la nouvelle version. Publier ?')) return;
    const { error: err } = await sb.rpc('owner_contract_save', { txt: f.body.value });
    if (err) return toast(err.message, 'help');
    toast('Contrat publié'); contractOwner();
  });
}

const views = {
  contract: () => (me.is_owner ? contractOwner() : contractMember()),
  anon: () => (me.is_owner ? anonOwner() : anonMember()),
  async home() {
    const asked = turn;
    if (me.is_owner) return ownerHome();
    const [mine, all, admirers, convs, fresh, casts, posts] = await Promise.all([
      reload().then(() => photoUrl(me.photo)),
      annonces(),
      tier() === 'premium' || tier() === 'ultra' ? rpc('admirers') : [],
      rpc('conversations'),
      feature('newcomers') ? soft('new_members') : [],
      soft('my_broadcasts'),
      feature('posts') ? soft('feed') : [],
    ]);
    const unseen = anonOn() ? (await sb.rpc('anon_unread')).data || 0 : 0;
    const wall = await postCards(posts);
    const freshUrls = await Promise.all(fresh.map((p) => photoUrl(p.photo)));
    const extras = `${anonOn() ? `<button class="box notice" data-go="anon">${ic('mail')}<span><b>Messages anonymes${unseen ? ` · ${unseen} nouveau(x)` : ''}</b><small>Partagez votre lien et découvrez ce qu'on pense de vous</small></span></button>` : ''}
      ${feature('vip') && me.invite && !isVip() ? `<button class="box notice gold" data-go="vip">${ic('crown')}<span><b>Vous êtes invité au VIP Club</b><small>Touchez pour activer votre accès</small></span></button>` : ''}
      ${casts.map((c) => `<div class="box notice">${ic('megaphone')}<span><b>${esc(c.title)}</b><small class="pre">${esc(c.body)}</small></span></div>`).join('')}
      ${pushOk() && installed() && Notification.permission === 'default' ? `<button class="box notice" id="pushask">${ic('zap')}<span><b>Activer les notifications</b><small>Soyez prévenu d'un message ou d'un coup de cœur</small></span></button>` : ''}
      ${me.country === null ? `<form id="where" class="box notice col"><b>Complétez votre profil</b><label>Pays${countrySelect('Bénin')}</label><label>Ville<input name="city" required maxlength="60" value="${esc(me.city)}"></label><button class="btn main">Enregistrer</button></form>` : ''}
      ${searchBox()}
      ${fresh.length ? `<h3>Nouveaux sur KISORA</h3><div class="fresh">${fresh.map((p, i) => `<button data-card="${p.id}"><span ${bg(freshUrls[i])}>${freshUrls[i] ? '' : esc(p.name[0])}</span><small>${esc(p.name)}, ${p.age}</small></button>`).join('')}</div>` : ''}`;
    const ads = feature('ads') ? all.filter((a) => a.kind === 'ad' && live(a)).slice(0, 3) : [];
    const news = all.filter((a) => a.kind === 'news' && live(a)).slice(0, 5);
    const hour = new Date().getHours();
    const stat = (to, icon, n, label) => `<button data-go="${to}"><i>${ic(icon)}</i><b>${n}</b><small>${label}</small></button>`;
    const link = (a, cls, inner, attrs = '') => (safeLink(a.link) ? `<a class="${cls}" href="${safeLink(a.link)}" target="_blank" rel="noopener noreferrer sponsored" ${attrs}>${inner}</a>` : `<div class="${cls}" ${attrs}>${inner}</div>`);
    if (asked !== turn) return;
    shell('home', `<div class="bgfade" ${pic('imghome', '--ban') || pic('imgban', '--ban')}></div><div class="home">
      ${ads.length ? `<div class="une"><h3>À la une</h3>${ads.length > 1 ? `<span><button data-step="-1" aria-label="Publicité précédente">${ic('left')}</button><button data-step="1" aria-label="Publicité suivante">${ic('right')}</button></span>` : ''}</div><div class="car ${ads.length > 1 ? 'flow' : ''}"><div class="track">${(ads.length > 1 ? [0, 1] : [0]).map((copy) => ads.map((a) => link(a, copy ? 'ad copy' : 'ad', `<em>Publicité</em><b>${esc(a.title)}</b><p>${esc(a.body)}</p>${safeLink(a.link) ? '<span>En savoir plus</span>' : ''}`, `${siteImg(a.image)}${copy ? ' aria-hidden="true" tabindex="-1"' : ''}`)).join('')).join('')}</div></div>` : ''}
      <header class="hello compose"><button class="me-av" data-go="account" aria-label="Mon profil"><span class="av" ${bg(mine)}></span></button>${feature('posts') ? composeBar() : `<span class="say">Bonjour ${esc(me.name)}</span>`}</header>
      <div class="stats">${stat('likes', 'heart', admirers.length, 'Admirateurs')}${stat('chats', 'message', convs.length, 'Conversations')}${vipVisible() ? stat('vip', 'crown', isVip() ? 'Actif' : 'Invité', 'VIP Club') : feature('newcomers') ? stat('discover', 'userPlus', fresh.length, 'Nouveaux') : stat('discover', 'flame', ic('right'), 'Découvrir')}</div>
      <div class="extras">${extras}</div>
      <button class="btn main full" data-go="discover">${ic('flame')} Découvrir des profils</button>
      ${feature('news') ? `<h3>Actualités KISORA</h3><div class="box">${news.map((a) => `<button type="button" class="newsline" data-news="${a.id}"><span>${ic('megaphone')}</span><div><b>${esc(a.title)}</b><small>${esc(a.body)}</small></div><i>${ic('right')}</i></button>`).join('') || `<div class="newsline"><span>${ic('shield')}</span><div><b>Conseil sécurité</b><small>Premier rendez-vous dans un lieu public. N'envoyez jamais d'argent.</small></div></div>`}</div>` : ''}
      ${feature('posts') ? `<section id="posts"><h3>Publications</h3>${wall || '<p class="mut">Soyez le premier à vous exprimer.</p>'}${posts.length === 15 ? '<button class="btn full" id="moreposts">Voir plus</button>' : ''}</section>` : ''}</div>`, '<span></span>');
    on('[data-go]', 'click', (_, el) => { if (el.dataset.go === 'likes') hearts = 'them'; views[el.dataset.go](); });
    on('.fresh [data-card]', 'click', (_, el) => openCard(el.dataset.card));
    bindComposer();
    bindMore(posts);
    bindSearch();
    on('[data-news]', 'click', (_, el) => openNews(news.find((a) => String(a.id) === el.dataset.news)));
    on('#pushask', 'click', async () => { await enablePush(); views.home(); });
    on('#where', 'submit', async (e, f) => {
      e.preventDefault();
      const { error } = await sb.from('profiles').update(Object.fromEntries(new FormData(f))).eq('id', me.id);
      if (error) return toast(error.message, 'help');
      toast('Profil mis à jour'); views.home();
    });
    const car = $('.car.flow');
    if (!car) return;
    const half = () => car.firstElementChild.offsetWidth / 2;
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    let pos = 0, last = 0, pause = 0, touching = false;
    const hold = (ms = 3000) => { pause = performance.now() + ms; };
    car.addEventListener('touchstart', () => { touching = true; }, { passive: true });
    ['touchend', 'touchcancel'].forEach((e) => car.addEventListener(e, () => { touching = false; hold(); }, { passive: true }));
    ['wheel', 'pointerdown', 'focusin'].forEach((e) => car.addEventListener(e, () => hold(), { passive: true }));
    // Flèches : sauter à l'annonce précédente ou suivante
    on('[data-step]', 'click', (_, el) => {
      const dir = Number(el.dataset.step), w = car.querySelector('.ad').offsetWidth + 12;
      hold(4000);
      if (!still && dir < 0 && car.scrollLeft < w) car.scrollLeft += half();
      if (!still && dir > 0 && car.scrollLeft >= half()) car.scrollLeft -= half();
      car.scrollTo({ left: (Math.round(car.scrollLeft / w) + dir) * w, behavior: still ? 'auto' : 'smooth' });
    });
    if (still) return;
    // Glissement continu, que le doigt peut interrompre
    const glide = (t) => {
      if (!car.isConnected) return;
      const dt = Math.min(t - (last || t), 50);
      last = t;
      if (touching || t < pause) pos = car.scrollLeft;
      else {
        pos += dt * 0.032;
        if (pos >= half()) pos -= half();
        car.scrollLeft = pos;
      }
      requestAnimationFrame(glide);
    };
    requestAnimationFrame(glide);
  },

  async discover() {
    const asked = turn;
    if (!tier()) return views.offers();
    let [list, mine] = await Promise.all([rpc('discover'), photoUrl(me.photo)]);
    const bmap = await badges(list);
    const mark = (x) => marks(bmap, x.id);
    let cityOnly = false;
    const city = (c) => String(c || '').trim().toLowerCase();
    const hour = new Date().getHours();
    const hello = hour >= 18 || hour < 5 ? 'Bonsoir' : 'Bonjour';
    const next = async () => {
      const queue = cityOnly ? list.filter((x) => city(x.city) === city(me.city)) : list;
      const [p, ...rest] = queue;
      const soon = rest.slice(0, 4);
      const [url, ...urls] = await Promise.all([p, ...soon].map((x) => photoUrl(x?.photo)));
      const head = `<div class="bgfade" ${pic('imgban', '--ban')}></div>
      <header class="hello"><span class="av" ${bg(mine)}></span><span><small>${hello} ${esc(me.name)}</small><b>${hour >= 18 ? 'Qui vous plaira ce soir ?' : "Qui vous plaira aujourd'hui ?"}</b></span>${free ? '' : `<em>${ic('zap')} ${me.tokens}</em>`}</header>
      <div class="chips"><button class="${cityOnly ? '' : 'on'}" data-f="0">Tous</button><button class="${cityOnly ? 'on' : ''}" data-f="1">${ic('pin')} Ma ville</button></div>`;
      const body = !p
        ? `<div class="empty"><div>${ic('heart')}</div><h3>Plus de profils pour le moment</h3><p class="mut">Retrouvez vos coups de cœur ou revoyez les profils passés.</p><button class="btn main" id="mylikes">${ic('heart')} Voir mes coups de cœur</button><button class="btn" id="again">Revoir les profils passés</button><button class="link" id="more">Inviter des proches : copier le lien</button></div>`
        : `<div class="float"><article class="hcard" ${bg(url)}>${url ? '' : `<span class="letter">${esc(p.name[0])}</span>`}
        <div class="info"><h2>${esc(p.name)}, ${p.age}${mark(p)}</h2>${p.city ? `<small>${ic('pin')} ${esc(p.city)}</small>` : ''}<p>${esc(p.bio)}</p>
        ${p.ultra && !free ? '<span class="tag">Ultra</span>' : ''}${p.casual ? `<span class="tag">${ic('sparkles')} Sans prise de tête</span>` : ''}</div></article></div>
        <div class="pcinfo"><h2>${esc(p.name)}, ${p.age}${mark(p)}</h2>${p.city ? `<p class="mut">${ic('pin')} ${esc(p.city)}</p>` : ''}<p>${esc(p.bio)}</p>${p.casual ? `<span class="tag">${ic('sparkles')} Sans prise de tête</span>` : ''}</div>
        <div class="rounds"><button id="no" aria-label="Passer">${ic('x')}</button><button id="yes" class="love" aria-label="Coup de cœur">${ic('heart')}</button><button id="urg" aria-label="Message urgent">${ic('zap')}</button></div>
        ${soon.length ? `<h4>À découvrir ensuite</h4><div class="soon">${soon.map((x, k) => `<button data-s="${x.id}"><span ${bg(urls[k])}>${urls[k] ? '' : esc(x.name[0])}</span>${esc(x.name)}</button>`).join('')}</div>` : ''}`;
      if (asked !== turn) return;
      shell('discover', body, head);
      on('[data-f]', 'click', (_, el) => {
        if (el.dataset.f === '1' && !city(me.city)) return toast('Ajoutez votre ville dans Profil', 'help');
        cityOnly = el.dataset.f === '1'; next();
      });
      on('#mylikes', 'click', () => { turn++; hearts = 'mine'; views.likes(); });
      on('#again', 'click', async (_, el) => {
        el.disabled = true;
        await rpc('reset_passes');
        if (!(await rpc('discover')).length) { el.disabled = false; return toast('Aucun profil passé à revoir'); }
        views.discover();
      });
      on('#more', 'click', () => { navigator.clipboard.writeText(SITE); toast('Lien copié'); });
      on('[data-s]', 'click', (_, el) => { const x = list.find((y) => y.id === el.dataset.s); list = [x, ...list.filter((y) => y !== x)]; next(); });
      const act = async (like) => {
        app.querySelectorAll('.rounds button').forEach((x) => (x.disabled = true));
        try {
          if (await rpc('swipe', { target: p.id, is_like: like })) toast(`C'est un match avec ${p.name} !`, 'heart');
          list = list.filter((x) => x !== p);
        } finally { if (!list.length && asked === turn) views.discover(); else next(); }
      };
      on('#no', 'click', () => act(false));
      on('#yes', 'click', () => act(true));
      on('#urg', 'click', () => chat(p.id, p.name));
    };
    await next();
  },

  async likes() {
    const asked = turn;
    const mine = hearts === 'mine', locked = !mine && tier() !== 'premium' && tier() !== 'ultra';
    const list = mine ? await soft('my_likes') : locked ? [] : await rpc('admirers');
    const [urls, bmap] = await Promise.all([Promise.all(list.map((p) => photoUrl(p.photo))), badges(list)]);
    if (asked !== turn) return;
    const rows = list.map((p, i) => personRow(p, urls[i], bmap, mine
      ? (p.matched ? '<span class="tag">Match</span>' : '')
      : `<button class="btn sm" data-like="${p.id}" aria-label="Coup de cœur">${ic('heart')}</button>`)).join('');
    shell('likes', `<div class="hearts"><h2>Cœurs</h2><div class="seg"><button data-t="mine" class="${mine ? 'on' : ''}">J'ai aimé</button><button data-t="them" class="${mine ? '' : 'on'}">Ils m'ont aimé</button></div>
      ${locked ? '<p class="center">Passez à Premium pour voir qui vous a aimé.</p>' : rows || `<p class="mut">${mine ? 'Vos coups de cœur apparaîtront ici.' : 'Personne pour le moment.'}</p>${mine ? `<button class="btn main full" id="godisco">${ic('flame')} Découvrir des profils</button>` : ''}`}</div>`);
    on('[data-t]', 'click', (_, el) => { hearts = el.dataset.t; views.likes(); });
    bindPeople(app);
    on('#godisco', 'click', () => views.discover());
    on('[data-like]', 'click', async (_, el) => { el.disabled = true; if (await rpc('swipe', { target: el.dataset.like, is_like: true })) toast("C'est un match !", 'heart'); views.likes(); });
  },

  async chats() {
    const asked = turn;
    const list = await rpc('conversations');
    const [urls, bmap] = await Promise.all([Promise.all(list.map((p) => photoUrl(p.photo))), badges(list)]);
    const items = convItems(list, urls, null, bmap);
    if (asked !== turn) return;
    shell('chats', isPC() ? `<div class="inbox"><aside><h2>Messages</h2>${me.is_owner ? '' : searchBox()}${items}</aside><section class="pick"><div>${ic('message')}</div><p class="mut">Choisissez une conversation.</p></section></div>` : `<h2>Messages</h2>${me.is_owner ? '' : searchBox()}${items}`);
    openOnClick(list);
    bindSearch();
  },

  async offers() {
    await reload();
    const { data: packs } = await sb.from('products').select('*').eq('kind', 'tokens').order('price');
    const { data: hist } = await sb.from('payments').select('amount,status,created_at').order('created_at', { ascending: false }).limit(5);
    shell('offers', `<h2>Abonnements</h2>${tier() ? `<p class="mut">Actif jusqu'au ${new Date(me.plan_until).toLocaleDateString('fr-FR')}. Changer de niveau remplace le temps restant.</p>` : '<p>Choisissez un abonnement pour découvrir les membres.</p>'}
    ${planCards('buy')}${fold('tokens', 'zap', 'Recharger des jetons', `${me.tokens} jeton(s)`, `<div class="row">${(packs || []).map((p) => `<button class="btn" data-buy="${p.id}">${esc(p.label)} · ${fcfa(p.price)}</button>`).join('')}</div>`)}
    ${fold('payments', 'clock', 'Derniers paiements', '', `${(hist || []).map((h) => `<p class="mut">${new Date(h.created_at).toLocaleDateString('fr-FR')} · ${fcfa(h.amount)} · ${h.status === 'paid' ? 'payé' : 'en attente'}</p>`).join('') || '<p class="mut">Aucun.</p>'}`)}`);
    on('[data-y]', 'click', (_, el) => { yearly = el.dataset.y === '1'; views.offers(); });
    on('[data-buy]', 'click', (_, el) => buy(el));
  },

  async vip() {
    const asked = turn;
    if (me.is_owner) { accTab = 'vipadm'; return views.account(); }
    await reload();
    if (!vipVisible()) return views.home();
    const events = isVip() ? (await annonces()).filter((a) => a.kind === 'vip' && live(a)) : [];
    const perks = [['crown', 'Badge VIP doré'], ['flame', 'Profil mis en avant dans Découvrir'], ['message', '10 messages par jour sans match, et vos messages en tête'], ['help', 'Assistance prioritaire'], ['eyeOff', 'Mode discret'], ['sparkles', 'Soirées et événements réservés']];
    const request = me.invite ? `<div class="box certbox"><b>${ic('crown')} Votre invitation</b><p>Code personnel : ${esc(me.invite.code)}</p><button class="btn main" data-redeem="${esc(me.invite.code)}">${isVip() ? 'Prolonger d\'un mois' : 'Activer mon VIP (1 mois)'}</button></div>` : '';
    if (asked !== turn) return;
    shell('vip', `<div class="acc vipclub"><div class="viphead">${ic('crown')}<h2>VIP Club</h2><p>${isVip() ? `Membre VIP jusqu'au ${new Date(me.vip_until).toLocaleDateString('fr-FR')}` : 'Sur invitation uniquement · 1 mois'}</p></div>
      ${fold('vip-perks', 'sparkles', 'Vos avantages', `${perks.length} avantages`, perks.map(([i, t]) => `<div class="perk">${ic(i)}<span>${t}</span></div>`).join(''), !isVip())}
      ${isVip() ? `<label class="box switch"><span>Mode discret<small>Visible seulement des personnes que vous avez aimées</small></span><input type="checkbox" id="discreet" ${me.discreet ? 'checked' : ''}></label>
        ${fold('vip-events', 'clock', 'Événements VIP', `${events.length}`, `${events.map((a) => `<div class="newsline"><span>${ic('sparkles')}</span><div><b>${esc(a.title)}</b><small>${esc(a.body)}</small>${safeLink(a.link) ? `<a href="${safeLink(a.link)}" target="_blank" rel="noopener noreferrer">En savoir plus</a>` : ''}</div></div>`).join('') || '<p class="mut">Aucun événement annoncé pour le moment.</p>'}`, events.length > 0)}`
        : ''}
      ${request}</div>`, '<span></span>');
    const redeem = async (c) => { await rpc('redeem_vip', { c }); await reload(); toast('Bienvenue au VIP Club'); views.vip(); };
    on('[data-redeem]', 'click', (_, el) => redeem(el.dataset.redeem));
    on('#discreet', 'change', async (_, el) => {
      const { error } = await sb.from('profiles').update({ discreet: el.checked }).eq('id', me.id);
      toast(error ? error.message : el.checked ? 'Mode discret activé' : 'Mode discret désactivé', error ? 'help' : 'check');
    });
  },

  members: () => membersView(),

  async help() {
    const asked = turn;
    const list = await rpc('help_list');
    const staff = me.is_admin;
    const label = (s) => SUBJECTS.find((x) => x[0] === s)?.[1] || s;
    const open = new Set([...app.querySelectorAll('details[data-tk][open]')].map((d) => d.dataset.tk));
    const card = (t) => `<details class="box ln" data-tk="${t.id}" ${open.has(String(t.id)) ? 'open' : ''}><summary><small>${label(t.subject)} · ${t.status === 'open' ? 'En cours' : 'Clôturée'}</small><span>${staff ? `${esc(t.name)}${t.vip ? vipBadge : ''}${t.guest ? ' (sans connexion)' : ''}` : esc(t.messages?.[0]?.body)}</span></summary>
      ${staff && t.contact ? `<p>Contact : <b>${esc(t.contact)}</b></p>` : ''}
      <div class="thread">${(t.messages || []).map((m) => `<div class="msg ${m.staff === Boolean(staff) ? 'me' : ''}">${m.staff && !staff ? '<small>KISORA ${certBadge}</small>' : ''}${esc(m.body)}</div>`).join('')}</div>
      ${t.status === 'open' && !t.guest ? `<form class="send" data-reply="${t.id}"><input name="t" placeholder="Votre réponse" maxlength="1000" required><button class="btn main">Envoyer</button></form>` : ''}
      ${staff && t.status === 'open' ? `<button class="btn sm" data-close="${t.id}">Clôturer la demande</button>` : ''}</details>`;
    if (asked !== turn) return;
    shell('help', `<div class="acc"><h2>Assistance</h2>${me.is_owner ? '' : `<details class="box ln" ${list.length ? '' : 'open'}><summary><small>Nouvelle réclamation</small><span>Expliquez-nous le problème</span></summary>
        <form id="newtk">${subjectSelect()}<label>Message<textarea name="body" rows="4" required maxlength="1000"></textarea></label><button class="btn main">Envoyer</button></form></details>`}
      <h3>${staff ? `Demandes à traiter (${list.length}), VIP en premier` : 'Mes demandes'}</h3>${list.map(card).join('') || '<p class="mut">Aucune demande.</p>'}</div>`, '<span></span>');
    on('#newtk', 'submit', async (e, f) => { e.preventDefault(); await rpc('help_open', Object.fromEntries(new FormData(f))); toast('Demande envoyée'); views.help(); });
    on('[data-reply]', 'submit', async (e, f) => { e.preventDefault(); await rpc('help_reply', { ticket: Number(f.dataset.reply), body: f.t.value }); views.help(); });
    on('[data-close]', 'click', async (_, el) => { if (confirm('Clôturer cette demande ?')) { await rpc('help_close', { ticket: Number(el.dataset.close) }); views.help(); } });
  },

  async account() {
    const asked = turn;
    await reload();
    if (['admin', 'ads', 'certif', 'vipadm', 'reports', 'cast'].includes(accTab) && !me.is_admin) accTab = 'me';
    if (accTab === 'team' && !me.is_owner) accTab = 'me';
    const hasCert = me.certified !== undefined;
    const tabs = [['me', 'Profil'], ...(me.is_admin ? [['admin', 'Accueil'], ['ads', 'Annonces'], ['vipadm', 'VIP'], ['cast', 'Diffusion'], ['reports', 'Signal.']] : []), ...(me.is_admin && hasCert ? [['certif', 'Certif.']] : []), ...(me.is_owner ? [['team', 'Équipe']] : []), ...(me.is_owner ? [] : [['help', 'Assistance']])];
    // Certification : ma demande, la liste à traiter, l'équipe
    const asking = hasCert && !me.is_owner && accTab === 'me' && !me.certified;
    const [url, reports, [myReq, gesture], [requests, reqPhotos, reqSelfies], team, sent, codes, [posts, wall]] = await Promise.all([
      photoUrl(me.photo),
      me.is_admin ? rpc('admin_reports') : [],
      (async () => {
        const req = asking ? (await sb.from('certif_requests').select('status,gesture').eq('user_id', me.id).maybeSingle()).data : null;
        return [req, asking && req?.status !== 'pending' ? await rpc('certif_gesture') : ''];
      })(),
      (async () => {
        const reqs = accTab === 'certif' ? await rpc('admin_certifs') : [];
        return [reqs,
          await Promise.all(reqs.map((r) => photoUrl(r.photo))),
          await Promise.all(reqs.map(async (r) => (r.selfie ? (await sb.storage.from('certif').createSignedUrl(r.selfie, 3600)).data?.signedUrl || '' : '')))];
      })(),
      accTab === 'team' ? rpc('owner_members', { q: '' }) : [],
      accTab === 'cast' ? sb.from('broadcasts').select('*').order('id', { ascending: false }).then((r) => r.data || []) : [],
      accTab === 'vipadm' ? sb.from('invites').select('code,used_at,for_user').order('created_at', { ascending: false }).then((r) => r.data || []) : [],
      (async () => {
        const list = accTab === 'reports' && me.is_admin ? await soft('feed') : [];
        return [list, await postCards(list)];
      })(),
    ]);
    const person = (m) => `<div class="code"><span><b>${esc(m.name)}</b><small>${m.age} ans${m.city ? ` · ${esc(m.city)}` : ''}${m.is_admin ? ' · Admin adjoint' : ''}</small></span><button class="btn sm ${m.is_admin ? '' : 'main'}" data-adm="${m.id}" data-make="${m.is_admin ? 0 : 1}" data-name="${esc(m.name)}">${m.is_admin ? 'Retirer' : 'Nommer admin'}</button></div>`;
    const certBox = () => {
      if (!hasCert || me.is_owner) return '';
      if (me.certified) return `<div class="box certbox"><b>Profil certifié ${certBadge}</b><small>Changer de photo de profil retire le badge.</small></div>`;
      if (myReq?.status === 'pending') return `<div class="box certbox"><b>${ic('clock')} Certification en attente</b><p class="pre">${certMsg()}</p></div>`;
      return `<div class="box certbox"><b>Certification du profil (payante)</b>${myReq ? '<p>Votre précédente demande a été refusée. Vous pouvez recommencer.</p>' : ''}
        <small>Prenez un selfie avec <u>${esc(gesture)}</u>. Il n'est vu que par les administrateurs et supprimé après leur décision.</small>
        <label>Mon selfie<input type="file" id="selfie" accept="image/*" capture="user"></label>
        <button type="button" class="btn main" id="ask">Demander la certification</button></div>`;
    };
    const list = me.is_admin && accTab === 'ads' ? await annonces() : [];
    const tile = (k, l) => `<div class="tile ${k === 'imgban' || k === 'imghome' || k === 'imgpublic' ? 'wide' : ''}${k === 'logo' ? 'wide logotile' : ''}"><label class="thumb" ${content[k] ? `style="background-image:url('${esc(content[k])}')"` : k === 'logo' ? 'style="background-image:url(logo.png)"' : ''}><i>${ic('pencil')}</i><input type="file" data-img="${k}" accept="image/jpeg,image/png,image/webp" aria-label="Changer : ${l}"></label><small>${l}${content[k] ? ` · <button data-reset="${k}">Retirer</button>` : ''}</small></div>`;
    const value = (k) => content[k] || TEXTS.find((t) => t[0] === k)[2];
    const group = (title, keys) => `<details class="ln"><summary><small>${title}</small><span>${keys.map((k) => esc(value(k))).join(' · ')}</span></summary>${keys.map((k) => { const l = TEXTS.find((t) => t[0] === k)[1]; return `<label>${l}<input name="${k}" maxlength="200" value="${esc(value(k))}"></label>`; }).join('')}</details>`;

    const panels = {
      me: () => {
        const pushNote = !pushOk() ? 'Non disponibles ici' : pushOn() ? 'Activées' : 'Désactivées';
        const pushHtml = !pushOk() ? '<p class="mut">Sur iPhone, installez d\'abord l\'application (iOS 16.4 ou plus).</p>' : `<button type="button" class="btn ${pushOn() ? '' : 'main'}" id="push">${pushOn() ? 'Désactiver les notifications' : 'Activer les notifications'}</button>`;
        if (me.is_owner) return fold('owner', 'shield', 'Compte de gestion', 'À quoi sert ce compte', '<p class="mut">Ce compte administre KISORA. Il n\'apparaît pas parmi les membres, et vos messages sont signés « Assistance KISORA ».</p>') + fold('push', 'zap', 'Notifications', pushNote, pushHtml);
        const certState = me.certified ? 'Profil certifié' : myReq?.status === 'pending' ? 'En attente' : 'Non certifié · payante';
        return `${anonOn() ? `<button type="button" class="box notice" id="my-anon">${ic('mail')}<span><b>Messages anonymes</b><small>Mon lien et les messages reçus</small></span></button>` : ''}${hasCert ? fold('cert', 'badge', 'Certification', certState, certBox()) : ''}${fold('push', 'zap', 'Notifications', pushNote, pushHtml)}${fold('privacy', 'eye', 'Confidentialité', 'Statut en ligne', `<label class="box switch"><span>Masquer mon statut en ligne<small>Les membres ne verront pas le point vert</small></span><input type="checkbox" id="hideon" ${me.hide_online ? 'checked' : ''}></label>`)}${fold('info', 'user', 'Mes informations', 'Pseudo, ville, téléphone, à propos', `<form id="info"><div class="box">
        <label class="field">Pseudo<input name="name" value="${esc(me.name)}" required minlength="2" maxlength="40"></label>
        <label class="field">Pays${countrySelect(me.country, 'Choisir', '')}</label><label class="field">Ville<input name="city" value="${esc(me.city)}" maxlength="60" placeholder="Votre ville"></label>
        <label class="field">Téléphone<input name="phone" type="tel" inputmode="tel" maxlength="22" value="${esc(me.phone || '')}" placeholder="Pour vous connecter avec"></label>
        <label class="field">À propos<textarea name="bio" rows="3" maxlength="500" placeholder="Quelques mots sur vous">${esc(me.bio)}</textarea></label>
        <label class="field">Je cherche<select name="seeking">${[['tous', 'Tout le monde'], ['femme', 'Des femmes'], ['homme', 'Des hommes']].map(([v, l]) => `<option value="${v}" ${me.seeking === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label></div>
        <label class="box switch"><span>Sans prise de tête<small>Visible de ceux qui l'ont aussi activé</small></span><input type="checkbox" name="casual" ${me.casual ? 'checked' : ''}></label>
        <button class="btn main">Enregistrer</button></form>`)}<button type="button" class="box notice" id="my-help">${ic('help')}<span><b>Assistance</b><small>Une question, une réclamation</small></span></button><button type="button" class="box notice" id="my-contract">${ic('shield')}<span><b>Mon contrat</b><small>Relire les règles acceptées</small></span></button>`;
      },
      vipadm: () => `<div class="cols"><section>${fold('vip-invite', 'userPlus', 'Inviter un membre', 'Chercher par pseudo', `<form id="vfind"><div class="box"><label class="field">Pseudo du membre<input name="q" required minlength="2" maxlength="40" placeholder="Tapez un pseudo"></label></div><button class="btn main">Chercher</button></form><div id="vlist"></div>
        <p class="mut">Le VIP Club est invisible pour les autres membres. Pour le proposer (prix, numéro de paiement), utilisez la Diffusion.</p>`)}</section>
        <section>${fold('vip-sent', 'crown', 'Invitations envoyées', `${codes.length}`, `<div class="box">${codes.slice(0, 20).map((c) => `<div class="code"><span><b>${esc(c.code)}</b><small class="${c.used_at ? '' : 'ok'}">${c.used_at ? 'Activée' : 'En attente d\'activation'}</small></span></div>`).join('') || '<p class="mut">Aucune invitation.</p>'}</div>`)}</section></div>`,
      cast: () => `<div class="cols"><section>${fold('cast-new', 'megaphone', 'Nouveau message aux membres', 'Par pays ou par ville', `<form id="cast"><div class="box">
        <label class="field">Titre<input name="title" required maxlength="60" placeholder="Ex. : Offre VIP Club"></label>
        <label class="field">Message<textarea name="body" rows="5" required maxlength="500" placeholder="Prix, numéro de paiement, date..."></textarea></label>
        <label class="field">Pays${countrySelect('', 'Tous les pays', '')}</label>
        <label class="field">Ville (vide = toutes)<input name="city" maxlength="60"></label></div>
        <button class="btn main">Envoyer</button></form><p class="mut">Le message s'affiche 30 jours sur l'accueil des membres visés, avec une notification.</p>`)}</section>
        <section>${fold('cast-sent', 'message', 'Messages envoyés', `${sent.length}`, `<div class="box">${sent.map((c) => `<div class="code"><span><b>${esc(c.title)}</b><small>${esc(c.city || c.country || 'Tous les membres')} · ${new Date(c.created_at).toLocaleDateString('fr-FR')}</small></span><button class="btn sm" data-uncast="${c.id}" aria-label="Supprimer">${ic('trash')}</button></div>`).join('') || '<p class="mut">Aucun message.</p>'}</div>`)}</section></div>`,
      reports: () => `${fold('mod-wall', 'image', 'Publications récentes', `${posts.length}`, `<div class="modwall">${wall || '<p class="mut">Aucune publication.</p>'}${posts.length === 15 ? '<button class="btn full" id="moreposts">Voir plus</button>' : ''}</div>`)}${fold('mod-reports', 'flag', 'Signalements', reports.length ? `${reports.length} à traiter` : 'Rien à traiter', `${reports.map((r) => `<div class="box report"><b>${esc(r.name)}</b><p>${esc(r.reason)}</p><button class="btn sm" data-r="${r.id}" data-ban="0">Classer</button> <button class="btn sm main" data-r="${r.id}" data-ban="1">Bannir</button></div>`).join('') || '<p class="mut">Aucun signalement à traiter.</p>'}`, reports.length > 0)}`,
      ads: () => `<div class="cols"><section>${fold('ad-new', 'plus', 'Nouvelle annonce', 'Publicité, actualité ou événement VIP', `<form id="ad"><div class="box">
        <label class="field">Type<select name="kind"><option value="ad">Publicité (À la une)</option><option value="news">Actualité KISORA</option><option value="vip">Événement VIP (réservé aux VIP)</option></select></label>
        <label class="field">Titre<input name="title" required maxlength="60" placeholder="Nom ou titre"></label>
        <label class="field">Texte<input name="body" maxlength="140" placeholder="Une courte phrase"></label>
        <label class="field">Texte complet (actualité, facultatif)<textarea name="details" rows="4" maxlength="3000" placeholder="Affiché quand on touche l'actualité"></textarea></label>
        <label class="field">Lien (facultatif)<input name="link" type="url" pattern="https://.*" maxlength="300" placeholder="https://..."></label>
        <label class="field">Dernier jour d'affichage (facultatif)<input name="ends_on" type="date" min="${today()}"></label>
        <label class="field">Image (publicité)<input name="file" type="file" accept="image/jpeg,image/png,image/webp"></label></div>
        <button class="btn main">Publier</button></form>`)}</section>
        <section>${fold('ad-list', 'sparkles', 'Mes annonces', `${list.length}`, `<div class="box">${list.map((a) => `<div class="code"><span><b>${esc(a.title)}</b><small>${a.kind === 'ad' ? 'Publicité' : a.kind === 'vip' ? 'Événement VIP' : 'Actualité'} · ${!a.active ? 'Masquée' : !live(a) ? 'Expirée' : a.ends_on ? `Jusqu'au ${new Date(a.ends_on).toLocaleDateString('fr-FR')}` : 'Affichée'}</small></span><span class="tools"><button class="btn sm" data-toggle="${a.id}">${a.active ? 'Masquer' : 'Afficher'}</button><button class="btn sm" data-del="${a.id}" aria-label="Supprimer">${ic('trash')}</button></span></div>`).join('') || '<p class="mut">Aucune annonce.</p>'}</div>
        <p class="mut">Les 3 publicités et les 5 actualités les plus récentes sont affichées.</p>`)}</section></div>`,
      certif: () => `<div class="cols"><section>${fold('cert-msg', 'pencil', 'Message de paiement', 'Envoyé avec chaque demande', `<form id="cmsg"><div class="box">
        <label class="field">Envoyé à chaque membre qui demande la certification (montant et numéro de paiement)<textarea name="msg" rows="5" maxlength="500" required>${esc(content.certif_msg || CERT_MSG)}</textarea></label></div>
        <button class="btn main">Enregistrer le message</button></form>`)}
        ${me.is_owner ? fold('cert-direct', 'userPlus', 'Certifier un membre', 'Sans demande', `<form id="direct"><div class="box"><label class="field">Pseudo du membre<input name="q" required minlength="2" maxlength="40" placeholder="Tapez un pseudo"></label></div><button class="btn main">Chercher</button></form><div id="directlist"></div>`) : ''}</section>
        <section>${fold('cert-reqs', 'badge', 'Demandes en attente', `${requests.length}`, `${requests.map((r, i) => `<div class="box req"><b>${esc(r.name)}, ${r.age}</b><small>${r.city ? `${esc(r.city)} · ` : ''}Demande du ${new Date(r.at).toLocaleDateString('fr-FR')} · Geste demandé : ${esc(r.gesture)}</small>
        <div class="pair"><figure><a href="${esc(reqPhotos[i])}" target="_blank" rel="noopener"><span ${bg(reqPhotos[i])}></span></a><figcaption>Photo de profil</figcaption></figure><figure><a href="${esc(reqSelfies[i])}" target="_blank" rel="noopener"><span ${bg(reqSelfies[i])}></span></a><figcaption>Selfie</figcaption></figure></div>
        <button class="btn sm main" data-cert="${i}" data-ok="1">Paiement reçu : certifier</button> <button class="btn sm" data-cert="${i}" data-ok="0">Refuser</button></div>`).join('') || '<p class="mut">Aucune demande.</p>'}`, requests.length > 0)}</section></div>`,
      team: () => `<div class="cols"><section>${fold('team-list', 'shield', 'Administrateurs adjoints', `${team.length} sur 3`, `<div class="box">${team.map(person).join('') || '<p class="mut">Aucun adjoint pour le moment.</p>'}</div>`)}</section>
        <section>${fold('team-add', 'userPlus', 'Nommer un membre', 'Chercher par pseudo', `<form id="find"><div class="box"><label class="field">Pseudo du membre<input name="q" required minlength="2" maxlength="40" placeholder="Tapez un pseudo"></label></div><button class="btn main">Chercher</button></form>
        <div id="found"></div>
        <p class="mut">Les adjoints gèrent le site, les annonces, les signalements et les certifications. Seul vous pouvez nommer ou retirer un admin.</p>`)}</section></div>`,
      admin: () => `<div class="cols"><section>${fold('look-photos', 'camera', 'Photos de l’accueil', 'Images, fonds et logo', `<div class="box tiles">${IMAGES.slice(0, 3).map(([k, l]) => tile(k, l)).join('')}${tile('imgban', 'Bannière')}${tile('imghome', "Fond de l'accueil membre")}${tile('imgpublic', 'Fond avant connexion')}${tile('logo', 'Logo du site')}</div>`)}</section>
        <section>${fold('look-texts', 'pencil', 'Textes de l’accueil', 'Slogan, légendes, bannière', `<form id="texts"><div class="box">${group('Slogan', ['title'])}${group('Sous-titre', ['intro'])}${group('Légendes des photos', ['cap1', 'cap2', 'cap3'])}${group('Bannière', ['ban_title', 'ban_text'])}</div><button class="btn main">Publier les textes</button></form>`)}</section></div>`,
    };

    const sub = me.is_owner && accTab !== 'me'; // section du compte de gestion : titre à la place de l'en-tête
    if (asked !== turn) return;
    shell('account', sub ? `<div class="acc section"><h2>${TITLES[accTab]}</h2>${panels[accTab]()}</div>` : `<div class="acc"><div class="who"><label class="ava" ${bg(url)}>${url ? '' : esc(me.name[0])}<i>${ic('camera')}</i><input type="file" id="file" accept="image/jpeg,image/png,image/webp" aria-label="Changer ma photo"></label>
      <div><b>${esc(me.name)}${me.certified ? certBadge : ''}${isVip() ? vipBadge : ''}</b><small>${me.is_owner ? 'Compte de gestion' : `${me.city ? `${ic('pin')} ${esc(me.city)}` : 'Ville non renseignée'}${me.is_admin ? ' · Administrateur' : ''}`}</small></div><button id="out" aria-label="Se déconnecter" title="Se déconnecter">${ic('logout')}</button></div>
      <div class="seg ${me.is_owner ? 'gone' : ''}">${tabs.map(([k, l]) => `<button class="${accTab === k ? 'on' : ''}" data-t="${k}">${l}</button>`).join('')}</div>${panels[accTab]()}</div>`, '<span></span>');

    on('#my-anon', 'click', () => views.anon());
    on('#my-help', 'click', () => views.help());
    on('#my-contract', 'click', () => views.contract());
    on('#ask', 'click', async (_, el) => {
      const file = $('#selfie').files[0];
      if (!me.photo) return toast("Ajoutez d'abord une photo de profil", 'help');
      if (!file) return toast('Prenez d’abord votre selfie', 'help');
      el.disabled = true; toast('Envoi en cours…', 'clock');
      let blob;
      try { blob = await shrink(file); } catch { el.disabled = false; return toast('Image illisible', 'help'); }
      const path = `${me.id}/${crypto.randomUUID()}.jpg`;
      const up = await sb.storage.from('certif').upload(path, blob, { contentType: blob.type });
      if (up.error) { el.disabled = false; return toast(up.error.message, 'help'); }
      const { error } = await sb.rpc('request_certif', { path });
      if (error) { await sb.storage.from('certif').remove([path]); el.disabled = false; return toast(error.message, 'help'); }
      await loadContent(); await views.account();
      popup('Demande reçue', certMsg());
    });
    on('#cmsg', 'submit', async (e, f) => {
      e.preventDefault();
      await saveContent([{ key: 'certif_msg', value: f.msg.value.trim() }]);
      toast('Message enregistré'); views.account();
    });
    on('[data-cert]', 'click', async (_, el) => {
      const r = requests[el.dataset.cert], ok = el.dataset.ok === '1';
      if (!confirm(ok ? `Confirmez-vous avoir reçu le paiement de ${r.name} et que le selfie correspond à sa photo ?` : `Refuser la demande de ${r.name} ?`)) return;
      await rpc('admin_certify', { target: r.user_id, accept: ok, seen_photo: r.photo });
      if (r.selfie) await sb.storage.from('certif').remove([r.selfie]);
      toast(ok ? 'Profil certifié' : 'Demande refusée'); views.account();
    });
    const bindTeam = () => app.querySelectorAll('[data-adm]').forEach((el) => {
      el.onclick = async () => {
        const make = el.dataset.make === '1';
        if (!confirm(make ? `Nommer ${el.dataset.name} administrateur ?` : `Retirer ${el.dataset.name} des administrateurs ?`)) return;
        await rpc('owner_set_admin', { target: el.dataset.adm, make });
        toast(make ? 'Admin nommé' : 'Admin retiré'); views.account();
      };
    });
    bindTeam();
    on('#find', 'submit', async (e, f) => {
      e.preventDefault();
      const found = (await rpc('owner_members', { q: f.q.value })).filter((m) => !m.is_admin);
      $('#found').innerHTML = `<div class="box">${found.map(person).join('') || '<p class="mut">Aucun membre trouvé.</p>'}</div>`;
      bindTeam();
    });
    on('#ad', 'submit', async (e, f) => {
      e.preventDefault();
      const btn = f.querySelector('button'); btn.disabled = true;
      const { file, ...d } = Object.fromEntries(new FormData(f));
      d.link = d.link.trim() || null; d.ends_on = d.ends_on || null;
      d.details = d.details.trim() || undefined;
      if (file && file.size) {
        let blob;
        try { blob = await shrink(file); } catch { btn.disabled = false; return toast('Image illisible', 'help'); }
        const path = `${crypto.randomUUID()}.jpg`;
        const up = await sb.storage.from('site').upload(path, blob, { contentType: 'image/jpeg', cacheControl: '31536000' });
        if (up.error) { btn.disabled = false; return toast(up.error.message, 'help'); }
        d.image = sb.storage.from('site').getPublicUrl(path).data.publicUrl;
      }
      const { error } = await sb.from('annonces').insert(d);
      if (error) { btn.disabled = false; return toast(error.message, 'help'); }
      toast('Annonce publiée'); views.account();
    });
    on('[data-toggle]', 'click', async (_, el) => {
      const a = list.find((x) => String(x.id) === el.dataset.toggle);
      const { error } = await sb.from('annonces').update({ active: !a.active }).eq('id', a.id);
      if (error) return toast(error.message, 'help');
      views.account();
    });
    on('[data-del]', 'click', async (_, el) => {
      if (!confirm('Supprimer cette annonce ?')) return;
      const { error } = await sb.from('annonces').delete().eq('id', el.dataset.del);
      if (error) return toast(error.message, 'help');
      views.account();
    });
    on('[data-t]', 'click', (_, el) => { if (el.dataset.t === 'help') return views.help(); accTab = el.dataset.t; views.account(); });
    on('#out', 'click', async () => { if (pushOk()) await disablePush(); localStorage.removeItem('kisora-push'); clearInterval(pinger); stopUnread(); document.body.classList.remove('owner'); await sb.auth.signOut(); wipe(); signed.clear(); me = null; accTab = 'me'; landing(); });
    on('#file', 'change', async (_, el) => {
      if (!el.files[0]) return;
      toast('Envoi en cours…', 'clock');
      let blob;
      try { blob = await shrink(el.files[0]); } catch { return toast('Image illisible', 'help'); }
      const path = `${me.id}/${crypto.randomUUID()}`;
      const up = await sb.storage.from('photos').upload(path, blob, { contentType: blob.type, cacheControl: '31536000' });
      if (up.error) return toast(up.error.message, 'help');
      const { error } = await sb.from('profiles').update({ photo: path }).eq('id', me.id);
      if (error) return toast(error.message, 'help');
      views.account();
    });
    on('#info', 'submit', async (e, f) => {
      e.preventDefault();
      const d = Object.fromEntries(new FormData(f)); d.casual = 'casual' in d; d.country = d.country || null;
      const phone = fullPhone(d.phone, d.country || 'Bénin');
      delete d.phone;
      if (phone && phoneError(phone)) return toast(phoneError(phone), 'help');
      if (phone !== (me.phone || '')) { await rpc('set_phone', { p: phone }); me.phone = phone; }
      const { error } = await sb.from('profiles').update(d).eq('id', me.id);
      if (error) return toast(error.message, 'help');
      toast('Profil enregistré'); views.account();
    });
    on('#inv', 'click', async () => { await rpc('create_invite'); views.account(); });
    on('[data-copy]', 'click', (_, el) => { navigator.clipboard.writeText(el.dataset.copy); toast('Code copié'); });
    on('#vfind', 'submit', async (e, f) => {
      e.preventDefault();
      const found = await rpc('admin_find', { q: f.q.value });
      $('#vlist').innerHTML = found.map((m) => `<div class="box req"><b>${esc(m.name)}, ${m.age}${m.vip ? vipBadge : ''}</b><small>${esc([m.city, m.country].filter(Boolean).join(', '))}</small>
        ${m.invited ? '<small>Invitation en attente</small>' : `<button class="btn sm main" data-invite="${m.id}" data-name="${esc(m.name)}">${m.vip ? 'Prolonger le VIP' : 'Inviter au VIP'}</button>`}</div>`).join('') || '<p class="mut">Aucun membre trouvé.</p>';
      on('[data-invite]', 'click', async (_, el) => {
        if (!confirm(`Inviter ${el.dataset.name} au VIP Club ?`)) return;
        await rpc('admin_vip_invite', { target: el.dataset.invite });
        toast('Invitation envoyée'); views.account();
      });
    });
    on('#cast', 'submit', async (e, f) => {
      e.preventDefault();
      const d = Object.fromEntries(new FormData(f)); d.city = d.city.trim(); d.title = d.title.trim(); d.body = d.body.trim();
      if (!confirm('Envoyer ce message aux membres ?')) return;
      const { error } = await sb.from('broadcasts').insert(d);
      if (error) return toast(error.message, 'help');
      toast('Message envoyé'); views.account();
    });
    on('[data-uncast]', 'click', async (_, el) => {
      if (!confirm('Retirer ce message ?')) return;
      await sb.from('broadcasts').delete().eq('id', Number(el.dataset.uncast)); views.account();
    });
    on('#push', 'click', async () => { if (pushOn()) await disablePush(); else await enablePush(); views.account(); });
    on('#hideon', 'change', async (_, el) => {
      const { error } = await sb.from('profiles').update({ hide_online: el.checked }).eq('id', me.id);
      if (error) return toast(error.message, 'help');
      me.hide_online = el.checked; toast(el.checked ? 'Statut masqué' : 'Statut visible');
    });
    const search = async (q) => {
      const found = await rpc('owner_find', { q });
      $('#directlist').innerHTML = found.map((m) => `<div class="box req"><b>${esc(m.name)}, ${m.age}${m.certified ? certBadge : ''}${m.vip ? vipBadge : ''}</b><small>${esc(m.city)}</small>
        <button class="btn sm ${m.certified ? '' : 'main'}" data-direct="${m.id}" data-yes="${m.certified ? 0 : 1}" data-name="${esc(m.name)}">${m.certified ? 'Retirer la certification' : 'Certifier'}</button> <button class="btn sm" data-write="${m.id}" data-name="${esc(m.name)}">Écrire</button></div>`).join('') || '<p class="mut">Aucun membre trouvé.</p>';
      on('[data-write]', 'click', (_, el) => chat(el.dataset.write, el.dataset.name));
      on('[data-direct]', 'click', async (_, el) => {
        const yes = el.dataset.yes === '1';
        if (!confirm(yes ? `Certifier ${el.dataset.name} ?` : `Retirer la certification de ${el.dataset.name} ?`)) return;
        const selfie = await rpc('owner_certify', { target: el.dataset.direct, yes });
        if (selfie) await sb.storage.from('certif').remove([selfie]);
        toast(yes ? 'Profil certifié' : 'Certification retirée'); search(q);
      });
    };
    on('#direct', 'submit', (e, f) => { e.preventDefault(); search(f.q.value); });
    on('#texts', 'submit', async (e, f) => {
      e.preventDefault();
      await saveContent([...new FormData(f)].map(([key, val]) => ({ key, value: val.trim() })));
      toast('Accueil mis à jour'); views.account();
    });
    on('[data-img]', 'change', async (_, el) => {
      if (!el.files[0]) return;
      toast('Envoi en cours…', 'clock');
      const isLogo = el.dataset.img === 'logo';
      let blob;
      try { blob = await (isLogo ? trimLogo(el.files[0]) : shrink(el.files[0], 1600, 380000)); } catch { return toast('Image illisible', 'help'); }
      const path = `${crypto.randomUUID()}.${blob.type.split('/')[1].replace('jpeg', 'jpg')}`;
      const up = await sb.storage.from('site').upload(path, blob, { contentType: blob.type, cacheControl: '31536000' });
      if (up.error) return toast(up.error.message, 'help');
      await saveContent([{ key: el.dataset.img, value: sb.storage.from('site').getPublicUrl(path).data.publicUrl }]);
      toast('Photo remplacée'); views.account();
    });
    on('[data-reset]', 'click', async (_, el) => {
      const { error } = await sb.from('site_content').delete().eq('key', el.dataset.reset);
      if (error) return toast(error.message, 'help');
      await loadContent(); views.account();
    });
    if (accTab === 'reports') bindMore(posts);
    on('[data-r]', 'click', async (_, el) => { await rpc('admin_resolve', { report: Number(el.dataset.r), ban: el.dataset.ban === '1' }); views.account(); });
  },
};

// Compte de gestion : tableau de bord et membres
const WEEK = 7 * 864e5;
const isNew = (m) => Date.now() - new Date(m.created_at) < WEEK;
const statBox = (i, n, label) => `<div class="kpi">${ic(i)}<b>${n}</b><small>${label}</small></div>`;
const kpis = (list) => `<div class="kpis">${statBox('user', list.length, 'Membres inscrits')}${statBox('zap', list.filter((m) => m.online).length, 'En ligne maintenant')}${statBox('userPlus', list.filter(isNew).length, 'Nouveaux (7 jours)')}${statBox('crown', list.filter((m) => m.vip).length, 'VIP actifs')}</div>`;
const SWITCHES = [
  ['Messages', [['voice', 'mic', 'Notes vocales', 'Bouton grisé quand c’est désactivé'], ['photos', 'image', 'Photos dans les messages', 'Envoi de photos entre membres'],
    ['typing', 'message', '« Écrit… »', 'Les trois points pendant la saisie'], ['receipts', 'check', 'Reçu et lu', 'Coches de réception et heure de lecture']]],
  ['Communauté', [['posts', 'pencil', 'Publications', '« Exprimez-vous » et le mur'], ['newcomers', 'userPlus', 'Nouveaux sur KISORA', 'Les nouveaux inscrits sur l’accueil'],
    ['presence', 'eye', 'Statut en ligne', 'Le point vert'], ['search', 'search', 'Recherche par pseudo', 'Trouver un membre'],
    ['anonymous', 'mail', 'Messages anonymes', 'Lien personnel à partager']]],
  ['Accueil', [['ads', 'sparkles', 'Publicités « À la une »', 'Bandeau qui défile'], ['news', 'megaphone', 'Actualités KISORA', 'Vos informations']]],
  ['Accès', [['signup', 'user', 'Nouvelles inscriptions', 'Création de compte'], ['vip', 'crown', 'VIP Club', 'Rubrique, badges et invitations'], ['certif', 'badge', 'Demandes de certification', 'Les badges déjà donnés restent']]],
];
async function ownerHome() {
  const asked = turn;
  const [members, tickets, certs, reports, flags, posts, anonData] = await Promise.all([rpc('admin_members'), rpc('help_list'), rpc('admin_certifs'), rpc('admin_reports'), soft('flags_list'), soft('feed'), sb.rpc('owner_anon').then((r) => r.data)]);
  const wall = await postCards(posts);
  const state = new Map(flags.map((f) => [f.key, f.active]));
  const switches = SWITCHES.map(([title, list]) => `<h6>${title}</h6>${list.map(([k, i, label, hint]) => `<label class="box switch">${ic(i)}<span><b>${label}</b><small>${hint}</small></span><input type="checkbox" data-flag="${k}" role="switch" ${state.get(k) ? 'checked' : ''} ${state.has(k) ? '' : 'disabled'}></label>`).join('')}`).join('');
  const total = () => `${[...state.values()].filter(Boolean).length} activées sur ${SWITCHES.reduce((n, g) => n + g[1].length, 0)}`;
  const missing = SWITCHES.some(([, list]) => list.some(([k]) => !state.has(k)));
  const tile = (to, i, label, note = '') => `<button data-go="${to}">${ic(i)}<b>${label}</b><small>${note}</small></button>`;
  const group = (title, html) => `<h6>${title}</h6><div class="gtiles">${html}</div>`;
  if (asked !== turn) return;
  shell('home', `<div class="acc board"><h2>Tableau de bord</h2>${kpis(members)}
    ${group('À traiter', tile('help', 'help', 'Assistance', `${tickets.length} en attente`) + tile('certif', 'badge', 'Certifications', `${certs.length} demande(s)`) + tile('reports', 'flag', 'Signalements', `${reports.length} à traiter`) + tile('anon', 'mail', 'Messages anonymes', anonData ? `${anonData.requests.length} demande(s) de noms` : 'à activer') + tile('contract', 'pencil', 'Contrat des membres', 'Lire ou modifier'))}
    ${group('Membres et communication', tile('members', 'user', 'Membres', 'par pays et ville') + tile('cast', 'megaphone', 'Diffusion', 'message à tous ou par ville') + tile('ads', 'sparkles', 'Annonces', 'à la une') + tile('vipadm', 'crown', 'VIP Club', 'inviter'))}
    ${group('Réglages', tile('admin', 'pencil', 'Apparence', 'photos et textes') + tile('team', 'shield', 'Équipe', 'vos adjoints'))}
    ${fold('switches', 'zap', 'Options du site', total(), `${missing ? '<p class="note warn">Exécutez interrupteurs.sql puis anonymes.sql dans Supabase pour activer tous les boutons.</p>' : ''}${switches}`)}
    <section id="posts"><h3>Publications</h3>${wall || '<p class="mut">Aucune publication pour le moment.</p>'}${posts.length === 15 ? '<button class="btn full" id="moreposts">Voir plus</button>' : ''}</section></div>`, '<span></span>');
  on('[data-go]', 'click', (_, el) => go(el.dataset.go));
  bindMore(posts);
  on('[data-flag]', 'change', async (_, el) => {
    const { error } = await sb.rpc('owner_set_flag', { k: el.dataset.flag, v: el.checked });
    if (error) { el.checked = !el.checked; return toast(error.message, 'help'); }
    state.set(el.dataset.flag, el.checked);
    const note = el.closest('.fold')?.querySelector('summary small');
    if (note) note.textContent = total();
    toast(el.checked ? 'Option activée' : 'Option désactivée');
  });
}

let memFilter = 'all', memQuery = '', memOpen = null;
const ago = (d) => {
  if (!d) return 'jamais vu';
  const min = Math.max(1, Math.round((Date.now() - new Date(d)) / 60000));
  return min < 60 ? `vu il y a ${min} min` : min < 1440 ? `vu il y a ${Math.round(min / 60)} h` : `vu il y a ${Math.round(min / 1440)} j`;
};
const age = (d) => Math.floor((Date.now() - new Date(d)) / 31557600000);
const GENDERS = { femme: 'Femme', homme: 'Homme', autre: 'Autre', tous: 'Tout le monde' };
// Regroupe en ignorant les majuscules et espaces
const groupBy = (list, key, empty) => {
  const map = new Map();
  list.forEach((m) => {
    const label = (m[key] || '').trim() || empty, k = label.toLowerCase();
    if (!map.has(k)) map.set(k, { label, list: [] });
    map.get(k).list.push(m);
  });
  return [...map.values()].sort((a, b) => b.list.length - a.list.length);
};
async function membersView() {
  const asked = turn;
  if (!me.is_owner) return views.home();
  const all = await rpc('admin_members');
  const online = (l) => l.filter((m) => m.online).length;
  if (asked !== turn) return;
  shell('members', `<div class="acc members"><h2>Membres</h2>${kpis(all)}<div class="mcols"><section>
    <div class="chips">${[['all', 'Tous'], ['on', 'En ligne'], ['new', 'Nouveaux'], ['vip', 'VIP']].map(([k, l]) => `<button data-f="${k}" class="${memFilter === k ? 'on' : ''}">${l}</button>`).join('')}</div>
    <input id="msearch" type="search" placeholder="Pseudo, e-mail, numéro ou ville" value="${esc(memQuery)}"><div id="mlist"></div></section><section id="mdetail"></section></div></div>`, '<span></span>');
  const row = (m) => `<button class="mrow" data-m="${m.id}"><span class="mav ${m.online ? 'live' : ''}">${esc(m.name[0])}</span><span><b>${esc(m.name)}${m.certified ? certBadge : ''}${m.vip ? vipBadge : ''}${m.banned ? ' (banni)' : ''}</b><small>${GENDERS[m.gender] || ''} · ${age(m.birthdate)} ans · ${m.online ? 'en ligne' : ago(m.last_seen)}</small></span>${ic('right')}</button>`;
  const draw = () => {
    const q = memQuery.trim().toLowerCase();
    const list = all.filter((m) => (memFilter === 'on' ? m.online : memFilter === 'new' ? isNew(m) : memFilter === 'vip' ? m.vip : true)
      && (!q || `${m.name} ${m.email} ${m.phone || ''} ${m.city} ${m.country || ''}`.toLowerCase().includes(q)));
    $('#mlist').innerHTML = groupBy(list, 'country', 'Pays non renseigné').map((c) => `<div class="country"><span>${esc(c.label)}</span><small>${c.list.length} membre(s) · ${online(c.list)} en ligne</small></div>
      ${groupBy(c.list, 'city', 'Ville non renseignée').map((v) => `<div class="city"><span>${ic('pin')} ${esc(v.label)}</span><small>${v.list.length} · ${online(v.list)} en ligne</small></div>${v.list.map(row).join('')}`).join('')}`).join('') || '<p class="mut">Aucun membre.</p>';
    on('[data-m]', 'click', (_, el) => open(el.dataset.m));
  };
  const open = async (id) => {
    const m = all.find((x) => x.id === id), box = $('#mdetail');
    memOpen = id;
    if (!m) { box.innerHTML = '<div class="box pickm"><p class="mut">Choisissez un membre pour voir sa fiche.</p></div>'; return; }
    const url = await photoUrl(m.photo);
    if (memOpen !== id || !box.isConnected) return;
    const line = (k, v) => `<dt>${k}</dt><dd>${esc(v || 'Non renseigné')}</dd>`;
    box.innerHTML = `<div class="box card-m"><div class="mhead"><span class="mav big ${m.online ? 'live' : ''}" ${bg(url)}>${url ? '' : esc(m.name[0])}</span><span><b>${esc(m.name)}</b><small>${m.online ? 'en ligne' : ago(m.last_seen)}</small></span><button class="btn sm" id="mclose" aria-label="Fermer">${ic('x')}</button></div>
      <dl>${line('Pays', m.country)}${line('Ville', m.city)}${line('Naissance', new Date(m.birthdate).toLocaleDateString('fr-FR'))}${line('Âge', `${age(m.birthdate)} ans`)}${line('Genre', GENDERS[m.gender])}${line('Recherche', GENDERS[m.seeking])}${line('E-mail', m.email)}${line('Téléphone', m.phone)}${line('Inscription', new Date(m.created_at).toLocaleDateString('fr-FR'))}</dl>
      ${m.banned ? '<p class="mut">Compte banni.</p>' : `<button class="btn main" id="minvite">${ic('crown')} ${m.vip ? 'Prolonger le VIP' : 'Inviter au VIP'}</button><button class="btn" id="mwrite">${ic('message')} Écrire</button><button class="btn" id="mcert">${ic('badge')} ${m.certified ? 'Retirer la certification' : 'Certifier'}</button>`}</div>`;
    on('#mclose', 'click', () => { memOpen = null; box.innerHTML = ''; });
    on('#mwrite', 'click', () => chat(m.id, m.name));
    on('#minvite', 'click', async () => { if (!confirm(`Inviter ${m.name} au VIP Club ?`)) return; await rpc('admin_vip_invite', { target: m.id }); toast('Invitation envoyée'); });
    on('#mcert', 'click', async () => {
      if (!confirm(m.certified ? `Retirer la certification de ${m.name} ?` : `Certifier ${m.name} ?`)) return;
      const selfie = await rpc('owner_certify', { target: m.id, yes: !m.certified });
      if (selfie) await sb.storage.from('certif').remove([selfie]);
      m.certified = !m.certified; toast(m.certified ? 'Profil certifié' : 'Certification retirée'); draw(); open(id);
    });
  };
  on('.members [data-f]', 'click', (_, el) => { memFilter = el.dataset.f; el.parentElement.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b === el)); draw(); });
  on('#msearch', 'input', (_, el) => { memQuery = el.value; draw(); });
  draw(); if (memOpen) open(memOpen);
}

const isPC = () => matchMedia('(min-width:1000px) and (hover:hover) and (pointer:fine)').matches;
// Recherche par pseudo (membres)
const searchBox = () => !feature('search') ? '' : `<div class="search">${ic('search')}<input type="search" id="find" placeholder="Rechercher un pseudo" maxlength="40" autocomplete="off"></div><div id="found"></div>`;
const personRow = (p, url, bmap, extra = '') => `<div class="card item person"><button class="who-open" data-card="${p.id}"><span class="av" ${bg(url)}></span><span><b>${esc(p.name)}</b>${marks(bmap, p.id)}<br><span class="mut">${p.age} ans${p.city ? ` · ${esc(p.city)}` : ''}</span></span></button>${extra}<button class="btn sm main writeto" data-write="" data-id="${p.id}" data-name="${esc(p.name)}">Écrire</button></div>`;
const bindPeople = (root) => {
  root.querySelectorAll('[data-card]').forEach((el) => el.addEventListener('click', () => openCard(el.dataset.card)));
  root.querySelectorAll('.writeto').forEach((el) => el.addEventListener('click', () => chat(el.dataset.id, el.dataset.name)));
};
function bindSearch() {
  const input = $('#find'), out = $('#found');
  if (!input) return;
  let wait, seq = 0;
  input.addEventListener('input', () => {
    clearTimeout(wait);
    const q = input.value.trim(), mine = ++seq;
    if (q.length < 2) { out.innerHTML = ''; return; }
    wait = setTimeout(async () => {
      const { data, error } = await sb.rpc('search_members', { q });
      const list = data || [];
      const [urls, bmap] = await Promise.all([Promise.all(list.map((p) => photoUrl(p.photo))), badges(list)]);
      if (mine !== seq || !out.isConnected) return;
      out.innerHTML = list.map((p, i) => personRow(p, urls[i], bmap)).join('') || `<p class="mut">${error ? 'Recherche indisponible pour le moment.' : 'Aucun membre avec ce pseudo.'}</p>`;
      bindPeople(out);
    }, 300);
  });
}
// Afficher une actualité dans une fenêtre de lecture complète
function openNews(a) {
  if (!a) return;
  document.getElementById('sheet')?.remove();
  const el = document.createElement('div');
  el.id = 'sheet'; el.setAttribute('role', 'dialog');
  const day = a.created_at ? new Date(a.created_at).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }) : '';
  el.innerHTML = `<article><button class="close" aria-label="Fermer">${ic('x')}</button>${a.image ? `<img class="newspic" src="${esc(a.image)}" alt="">` : ''}
    <div class="txt newstxt"><small class="mut">${ic('megaphone')} Actualité KISORA${day ? ` · ${day}` : ''}</small><h2>${esc(a.title)}</h2>${a.body ? `<p>${esc(a.body)}</p>` : ''}${a.details ? `<p class="pre">${esc(a.details)}</p>` : ''}
    ${safeLink(a.link) ? `<a class="btn main full" href="${safeLink(a.link)}" target="_blank" rel="noopener noreferrer">Ouvrir le lien</a>` : ''}</div></article>`;
  app.append(el);
  el.addEventListener('click', (e) => { if (e.target === el || e.target.closest('.close')) el.remove(); });
}
// Fiche d'un membre : coup de cœur ou message
async function openCard(id) {
  const asked = turn;
  const p = (await soft('member_card', { target: id }))[0];
  if (asked !== turn) return;
  if (!p) return toast('Ce profil n\'est plus disponible', 'help');
  const [url, bmap] = await Promise.all([photoUrl(p.photo), badges([p])]);
  if (asked !== turn) return;
  document.getElementById('sheet')?.remove();
  const el = document.createElement('div');
  el.id = 'sheet'; el.setAttribute('role', 'dialog');
  el.innerHTML = `<article><button class="close" aria-label="Fermer">${ic('x')}</button><div class="pic" ${bg(url)}>${url ? '' : `<span>${esc(p.name[0])}</span>`}</div>
    <div class="txt"><h2>${esc(p.name)}, ${p.age}${marks(bmap, p.id)}</h2>${p.city ? `<p class="mut">${ic('pin')} ${esc(p.city)}</p>` : ''}${p.bio ? `<p>${esc(p.bio)}</p>` : ''}
    ${p.matched ? '<span class="tag">Match</span>' : ''}${p.casual ? `<span class="tag">${ic('sparkles')} Sans prise de tête</span>` : ''}
    <div class="row"><button class="btn like" ${p.liked ? 'disabled' : ''}>${ic('heart')} ${p.liked ? 'Aimé' : 'Coup de cœur'}</button><button class="btn main write" data-write="">${ic('message')} Écrire</button></div></div></article>`;
  app.append(el);
  el.addEventListener('click', (e) => { if (e.target === el || e.target.closest('.close')) el.remove(); });
  el.querySelector('.write').addEventListener('click', () => chat(p.id, p.name));
  el.querySelector('.like').addEventListener('click', async (e) => {
    const b = e.currentTarget;
    b.disabled = true;
    const { data, error } = await sb.rpc('swipe', { target: p.id, is_like: true });
    if (error) { b.disabled = false; return toast(error.message, 'help'); }
    b.innerHTML = `${ic('heart')} Aimé`;
    toast(data ? `C'est un match avec ${p.name} !` : 'Coup de cœur envoyé', 'heart');
  });
}
// ---------- Publications ----------
const since = (d) => {
  const m = Math.floor((Date.now() - new Date(d)) / 60000);
  return m < 1 ? "à l'instant" : m < 60 ? `il y a ${m} min` : m < 1440 ? `il y a ${Math.floor(m / 60)} h` : new Date(d).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
};
async function postCards(list) {
  const [avatars, images, bmap] = await Promise.all([
    Promise.all(list.map((x) => photoUrl(x.avatar))),
    Promise.all(list.map((x) => (x.photo ? fileUrl('posts', x.photo) : ''))),
    badges(list.map((x) => ({ id: x.author }))),
  ]);
  return list.map((x, i) => {
    const own = x.mine === true || String(x.author) === String(me.id);
    const canDelete = own || Boolean(me.is_admin);
    return `<article class="post" data-post="${x.id}">
      <div class="post-head">
        ${canDelete || !own ? `<div class="post-menu-wrap">
          <button type="button" class="post-menu-toggle" aria-label="Options de la publication" aria-haspopup="menu" aria-expanded="false">⋮</button>
          <div class="post-menu" role="menu" hidden>${own ? '' : '<button type="button" class="flag" role="menuitem">Signaler</button>'}${canDelete ? '<button type="button" class="del" role="menuitem">Supprimer</button>' : ''}</div>
        </div>` : ''}
        <button class="by" ${own ? 'disabled' : `data-author="${x.author}"`}><span class="av" ${bg(avatars[i])}></span><span><b>${esc(x.name)}</b>${marks(bmap, x.author)}<small>${since(x.at)}</small></span></button>
      </div>
      ${x.body ? `<p class="pre">${esc(x.body)}</p>` : ''}${images[i] ? `<img src="${esc(images[i])}" alt="Photo publiée par ${esc(x.name)}" loading="lazy">` : ''}
      <div class="acts">
        <button class="plike ${x.liked ? 'on' : ''}" aria-label="J'aime">${ic('heart')}<span>${x.likes || ''}</span></button>
        ${own ? '' : `<button type="button" class="write-post" data-chat-to="${esc(x.author)}" data-chat-name="${esc(x.name)}">${ic('message')}<span>Écrire</span></button>`}
      </div>
    </article>`;
  }).join('');
}
function bindPosts(root) {
  root.querySelectorAll('.post:not([data-bound])').forEach((card) => {
    card.dataset.bound = '1';
    const post = Number(card.dataset.post);
    card.querySelector('[data-author]')?.addEventListener('click', (e) => openCard(e.currentTarget.dataset.author));
    card.querySelector('img')?.addEventListener('click', (e) => viewer(e.currentTarget.src));
    card.querySelector('.post-menu-toggle')?.addEventListener('click', (e) => {
      e.stopPropagation();
      const toggle = e.currentTarget, menu = card.querySelector('.post-menu');
      const opening = menu.hidden;
      root.querySelectorAll('.post-menu').forEach((other) => {
        other.hidden = true;
        other.previousElementSibling?.setAttribute('aria-expanded', 'false');
      });
      menu.hidden = !opening;
      toggle.setAttribute('aria-expanded', String(opening));
    });
    card.addEventListener('click', (e) => {
      if (e.target.closest('.post-menu-wrap')) return;
      const menu = card.querySelector('.post-menu'), toggle = card.querySelector('.post-menu-toggle');
      if (menu && !menu.hidden) {
        menu.hidden = true;
        toggle?.setAttribute('aria-expanded', 'false');
      }
    });
    card.querySelector('.plike').addEventListener('click', async (e) => {
      const b = e.currentTarget, count = b.querySelector('span');
      b.disabled = true;
      const { data, error } = await sb.rpc('like_post', { post });
      b.disabled = false;
      if (error) return toast(error.message, 'help');
      b.classList.toggle('on', data);
      count.textContent = Math.max(0, Number(count.textContent || 0) + (data ? 1 : -1)) || '';
    });
    card.querySelector('.write-post')?.addEventListener('click', (e) => {
      const button = e.currentTarget;
      chat(button.dataset.chatTo, button.dataset.chatName);
    });
    card.querySelector('.del')?.addEventListener('click', async () => {
      if (!confirm('Supprimer cette publication ?')) return;
      const { data, error } = await sb.rpc('delete_post', { post });
      if (error) return toast(error.message, 'help');
      if (data) await sb.storage.from('posts').remove([data]);
      card.remove(); toast('Publication supprimée');
    });
    card.querySelector('.flag')?.addEventListener('click', async () => {
      card.querySelector('.post-menu').hidden = true;
      card.querySelector('.post-menu-toggle').setAttribute('aria-expanded', 'false');
      const why = prompt('Motif (ex. : demande d’argent, contenu choquant, faux profil)');
      if (!why || why.length < 3) return;
      const { error } = await sb.rpc('report_post', { post, why });
      toast(error ? error.message : 'Signalement envoyé', error ? 'help' : 'check');
    });
  });
}
// Liste avec « Voir plus »
function bindMore(list) {
  let last = list.at(-1)?.id;
  const more = $('#moreposts');
  more?.addEventListener('click', async () => {
    more.disabled = true;
    const older = await soft('feed', { before: last });
    const html = await postCards(older);
    if (!more.isConnected) return;
    more.insertAdjacentHTML('beforebegin', html);
    bindPosts(app);
    last = older.at(-1)?.id;
    if (older.length < 15) more.remove(); else more.disabled = false;
  });
  bindPosts(app);
}
// Fenêtre d'écriture
const draft = { txt: '', blob: null, url: '' };
const Dictation = window.SpeechRecognition || window.webkitSpeechRecognition;
const composeBar = () =>
  '<div class="composebar"><div class="say">' +
  '<button type="button" class="plus" aria-label="Ajouter une photo">' + ic('plus') + '</button>' +
  '<textarea rows="1" maxlength="500" placeholder="Exprimez-vous…" aria-label="Exprimez-vous"></textarea>' +
  '<button type="button" class="publish" aria-label="Publier" hidden>' + ic('send') + '</button>' +
  (Dictation ? '<button type="button" class="dictate" aria-label="Dicter">' + ic('mic') + '</button>' : '') +
  '</div><div class="pshot" hidden><img alt="Aperçu"><button class="link" type="button">Retirer la photo</button></div><input type="file" accept="image/*" hidden></div>';
function bindComposer() {
  const box = $('.composebar');
  if (!box) return;
  const text = box.querySelector('textarea'), file = box.querySelector('input');
  const shot = box.querySelector('.pshot'), send = box.querySelector('.publish');
  const mic = box.querySelector('.dictate');
  let listening = null, sending = false;
  const refresh = () => {
    text.style.height = 'auto';
    text.style.height = Math.min(text.scrollHeight, 120) + 'px';
    send.hidden = !text.value.trim() && !draft.blob;
    shot.hidden = !draft.blob;
    if (draft.blob) shot.querySelector('img').src = draft.url;
  };
  const drop = () => {
    if (draft.url) URL.revokeObjectURL(draft.url);
    draft.blob = null; draft.url = ''; file.value = '';
  };
  text.value = draft.txt;
  text.addEventListener('input', () => { draft.txt = text.value; refresh(); });
  box.querySelector('.plus').addEventListener('click', () => file.click());
  shot.querySelector('button').addEventListener('click', () => { drop(); refresh(); });
  file.addEventListener('change', async () => {
    const chosen = file.files[0];
    if (!chosen) return;
    let small;
    try { small = await shrink(chosen); }
    catch { file.value = ''; return toast('Image illisible', 'help'); }
    drop();
    draft.blob = small; draft.url = URL.createObjectURL(small);
    if (box.isConnected) refresh();
  });
  mic?.addEventListener('click', () => {
    if (listening) return listening.stop();
    const rec = new Dictation(), before = text.value.trim();
    rec.lang = 'fr-FR'; rec.interimResults = true; rec.continuous = false;
    rec.onresult = (e) => {
      if (!box.isConnected) return rec.abort();
      const said = [...e.results].map((r) => r[0].transcript).join('');
      text.value = (before + ' ' + said).trim().slice(0, 500);
      draft.txt = text.value; refresh();
    };
    rec.onerror = (e) => {
      if (e.error !== 'aborted' && e.error !== 'no-speech')
        toast(e.error === 'not-allowed' ? 'Autorisez le micro pour dicter' : 'Dictée indisponible : utilisez le micro du clavier', 'help');
    };
    rec.onend = () => { listening = null; mic.classList.remove('on'); };
    try {
      rec.start(); listening = rec; mic.classList.add('on');
      toast('Parlez, je vous écoute', 'clock');
    } catch { toast('Dictée indisponible : utilisez le micro du clavier', 'help'); }
  });
  send.addEventListener('click', async () => {
    const txt = text.value.trim();
    if (sending || (!txt && !draft.blob)) return;
    sending = true; send.disabled = true;
    listening?.abort();
    const blob = draft.blob;
    let path = null;
    const fail = (message) => {
      sending = false; send.disabled = false;
      toast(message, 'help');
    };
    if (blob) {
      path = me.id + '/' + crypto.randomUUID() + '.' + (blob.type === 'image/webp' ? 'webp' : 'jpg');
      const up = await sb.storage.from('posts').upload(path, blob, { contentType: blob.type, cacheControl: '31536000' });
      if (up.error) return fail('Envoi impossible. Vérifiez votre connexion.');
    }
    const { error } = await sb.rpc('create_post', { txt, path });
    if (error) {
      if (path) await sb.storage.from('posts').remove([path]);
      return fail(error.message);
    }
    drop(); draft.txt = ''; toast('Publication partagée');
    sending = false;
    if (shown === 'home') {
      await views.home();
      $('#posts')?.scrollIntoView({ behavior: 'smooth' });
    }
  });
  refresh();
}

// ---------- Note vocale ----------

/* ---------- Notes vocales ---------- */
const clockText = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const BARS = 34;
const audioContext = () => new (window.AudioContext || window.webkitAudioContext)();

// Un appui sur ce bouton agit tout de suite, sans replier le clavier ni perdre l'appui
function tap(button, action) {
  button.addEventListener('mousedown', (e) => e.preventDefault());
  button.addEventListener('touchend', (e) => {
    e.preventDefault();
    const t = e.changedTouches[0], box = button.getBoundingClientRect();
    if (t.clientX >= box.left - 12 && t.clientX <= box.right + 12 && t.clientY >= box.top - 12 && t.clientY <= box.bottom + 12) action();
  }, { passive: false });
  button.addEventListener('click', action);
}

/* Lecture : chaque note est téléchargée une fois, sa durée et son spectre sont mesurés ici */
const notes = new Map(), player = new Audio();
let playing = '';
function loadNote(path) {
  let hit = notes.get(path);
  if (hit) return hit;
  hit = (async () => {
    const link = await fileUrl('voice', path);
    if (!link) throw new Error('lien');
    const stop = new AbortController(), limit = setTimeout(() => stop.abort(), 20000);
    let data;
    try {
      const r = await fetch(link, { signal: stop.signal });
      if (!r.ok) throw new Error('fichier');
      data = await r.blob();
    } finally { clearTimeout(limit); }
    const type = { m4a: 'audio/mp4', ogg: 'audio/ogg' }[path.split('.').pop()] || 'audio/webm';
    const note = { url: URL.createObjectURL(new Blob([data], { type })), seconds: 0, peaks: null };
    try {
      const Offline = window.OfflineAudioContext || window.webkitOfflineAudioContext;
      const bytes = await data.arrayBuffer();
      const sound = await new Promise((ok, no) => new Offline(1, 1, 44100).decodeAudioData(bytes, ok, no));
      const wave = sound.getChannelData(0), step = Math.max(1, Math.floor(wave.length / BARS));
      const raw = Array.from({ length: BARS }, (_, i) => {
        let sum = 0, n = 0;
        for (let k = i * step; k < (i + 1) * step && k < wave.length; k += 16, n++) sum += wave[k] * wave[k];
        return Math.sqrt(sum / (n || 1));
      });
      const top = Math.max(...raw, 0.01);
      note.peaks = raw.map((v) => Math.max(0.1, v / top));
      note.seconds = sound.duration;
    } catch { /* format non mesurable ici : la lecture reste possible */ }
    return note;
  })();
  notes.set(path, hit);
  hit.catch(() => { notes.delete(path); signed.delete(`voice:${path}`); });
  return hit;
}
const noteMarkup = (path) => `<div class="vnote" data-path="${esc(path)}"><button type="button" class="vplay" aria-label="Écouter la note vocale">${ic('play')}</button><span class="vbars">${'<i></i>'.repeat(BARS)}</span><small class="vtime">…</small></div>`;
function paintNote(el, note) {
  const mine = playing === el.dataset.path, done = mine && note.seconds ? player.currentTime / note.seconds : 0;
  el.querySelectorAll('.vbars i').forEach((bar, i) => {
    bar.style.height = `${Math.round((note.peaks?.[i] ?? 0.3) * 100)}%`;
    bar.classList.toggle('on', i / BARS < done);
  });
  const state = mine && !player.paused ? 'pause' : 'play', button = el.querySelector('.vplay');
  if (button.dataset.state !== state) { button.dataset.state = state; button.innerHTML = ic(state); }
  el.querySelector('.vtime').textContent = mine && (player.currentTime > 0 || !note.seconds) ? clockText(player.currentTime) : note.seconds ? clockText(note.seconds) : '';
}
function paintPlaying() {
  app.querySelectorAll('.vnote').forEach((el) => notes.get(el.dataset.path)?.then((note) => paintNote(el, note), () => {}));
}
['play', 'pause', 'timeupdate'].forEach((e) => player.addEventListener(e, paintPlaying));
player.addEventListener('ended', () => { playing = ''; paintPlaying(); });
function hydrateNote(el) {
  const button = el.querySelector('.vplay'), time = el.querySelector('.vtime'), path = el.dataset.path;
  let failed = false;
  const fetchIt = () => {
    failed = false; el.classList.add('busy'); time.textContent = '…';
    return loadNote(path).then((note) => { el.classList.remove('busy'); paintNote(el, note); return note; }, () => {
      failed = true; el.classList.remove('busy'); button.innerHTML = ic('retry'); button.dataset.state = 'retry'; time.textContent = 'Réessayer';
    });
  };
  button.addEventListener('click', async () => {
    if (failed) return fetchIt();
    const note = await loadNote(path).catch(() => null);
    if (!note) return fetchIt();
    if (playing === path && !player.paused) return player.pause();
    if (playing !== path) { playing = path; player.src = note.url; }
    player.play().catch(() => toast('Lecture impossible sur cet appareil', 'help'));
    paintPlaying();
  });
  fetchIt();
}

/* Enregistrement : dans le cadran « Votre message » */
function voiceRecorder(peer, canTalk, sent) {
  const mic = $('#mic'), composer = $('.chat-composer');
  let enabled = false, take = null, starting = false;
  const state = (v) => { enabled = v; mic.classList.toggle('off', !v); mic.title = v ? 'Note vocale' : 'Bientôt disponible'; };

  const close = () => {
    const t = take;
    if (!t) return;
    take = null;
    clearInterval(t.clock);
    t.rec.onstop = null;
    if (t.rec.state !== 'inactive') t.rec.stop();
    t.stream.getTracks().forEach((track) => track.stop());
    t.context.close().catch(() => {});
    t.preview?.pause();
    if (t.url) URL.revokeObjectURL(t.url);
    t.panel.remove();
    composer.classList.remove('rec');
  };
  const elapsed = (t) => (t.ms + (t.since ? Date.now() - t.since : 0)) / 1000;
  const draw = (t, progress = null) => {
    const canvas = t.canvas, ratio = window.devicePixelRatio || 1;
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w) return;
    if (canvas.width !== Math.round(w * ratio)) { canvas.width = Math.round(w * ratio); canvas.height = Math.round(h * ratio); }
    const g = canvas.getContext('2d');
    g.setTransform(ratio, 0, 0, ratio, 0, 0);
    g.clearRect(0, 0, w, h);
    const count = Math.floor(w / 4);
    // en direct : les derniers sons défilent ; à la réécoute : toute la note
    const shown = progress === null ? t.levels.slice(-count) : Array.from({ length: Math.min(count, t.levels.length) }, (_, i) => t.levels[Math.floor(i * t.levels.length / Math.min(count, t.levels.length))]);
    shown.forEach((v, i) => {
      const size = Math.max(2, v * h), x = progress === null ? w - (shown.length - i) * 4 : i * 4;
      g.fillStyle = progress === null || i / shown.length < progress ? '#ff5c93' : '#bca9cc88';
      g.beginPath();
      if (g.roundRect) g.roundRect(x, (h - size) / 2, 2, size, 1); else g.rect(x, (h - size) / 2, 2, size);
      g.fill();
    });
  };
  const blobOf = (t) => new Blob(t.chunks, { type: (t.rec.mimeType || t.chunks[0]?.type || 'audio/webm').split(';')[0] });

  const upload = async (t) => {
    const blob = blobOf(t), type = blob.type;
    const path = `${me.id}/${peer}/${crypto.randomUUID()}.${{ 'audio/mp4': 'm4a', 'audio/ogg': 'ogg' }[type] || 'webm'}`;
    const up = await sb.storage.from('voice').upload(path, blob, { contentType: type, cacheControl: '31536000' });
    if (up.error) return 'Envoi impossible pour le moment';
    const { error } = await sb.rpc('send_voice', { target: peer, path });
    if (error) { await sb.storage.from('voice').remove([path]); return error.message; }
    return '';
  };
  const send = async () => {
    const t = take;
    if (!t || t.sending) return;
    t.sending = true;
    t.panel.classList.add('sending');
    t.preview?.pause();
    if (t.rec.state !== 'inactive') {
      t.ms = elapsed(t) * 1000; t.since = 0;
      await new Promise((done) => { t.rec.onstop = done; t.rec.stop(); });
    }
    clearInterval(t.clock);
    t.stream.getTracks().forEach((track) => track.stop());
    if (t.ms < 700) { close(); return toast('Note trop courte', 'help'); }
    const problem = await upload(t).catch(() => 'Envoi impossible pour le moment');
    if (problem) {   // la note est gardée : on peut réessayer
      t.sending = false;
      t.panel.classList.remove('sending');
      pausedLook(t);
      return toast(problem, 'help');
    }
    close();
    sent();
  };
  const pausedLook = (t) => {
    t.panel.classList.add('paused');
    t.panel.querySelector('.rpause').innerHTML = ic(t.rec.state === 'inactive' ? 'play' : 'mic');
    t.panel.querySelector('.rpause').hidden = t.rec.state === 'inactive';
    t.panel.querySelector('.rlisten').hidden = false;
    draw(t, 0);
  };
  const pause = async () => {
    const t = take;
    if (!t || t.sending || t.rec.state === 'inactive') return;
    if (t.rec.state === 'paused') {   // reprendre l'enregistrement
      t.preview?.pause();
      t.panel.classList.remove('paused');
      t.panel.querySelector('.rlisten').hidden = true;
      t.panel.querySelector('.rpause').innerHTML = ic('pause');
      t.since = Date.now();
      t.rec.resume();
      return;
    }
    t.ms = elapsed(t) * 1000; t.since = 0;
    t.rec.pause();
    await new Promise((done) => { t.got = done; t.rec.requestData(); });
    if (take !== t) return;
    if (t.url) URL.revokeObjectURL(t.url);
    t.url = URL.createObjectURL(blobOf(t));
    t.preview = new Audio(t.url);
    const icon = () => { const b = t.panel.querySelector('.rlisten'); b.innerHTML = ic(t.preview.paused ? 'play' : 'pause'); };
    t.preview.onplay = t.preview.onpause = icon;
    t.preview.ontimeupdate = () => draw(t, Math.min(1, t.preview.currentTime / (t.ms / 1000)));
    t.preview.onended = () => { icon(); draw(t, 0); };
    pausedLook(t);
    icon();
  };

  const start = async () => {
    if (!enabled) return toast('Notes vocales : bientôt disponible', 'clock');
    if (!canTalk()) return toast('Possible après sa réponse ou un match', 'help');
    if (take || starting) return;
    starting = true;
    player.pause();
    let context, stream, rec;
    try {
      context = audioContext();   // créé pendant l'appui (exigé par iPhone)
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    } catch { context?.close().catch(() => {}); starting = false; return toast('Autorisez le micro pour enregistrer', 'help'); }
    starting = false;
    const give = () => { stream.getTracks().forEach((track) => track.stop()); context.close().catch(() => {}); };
    if (!mic.isConnected) return give();
    // AAC (lu partout, iPhone compris) quand le téléphone sait le faire
    const mimeType = ['audio/mp4;codecs=mp4a.40.2', 'audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg'].find((m) => MediaRecorder.isTypeSupported?.(m));
    try { rec = new MediaRecorder(stream, { audioBitsPerSecond: 32000, ...(mimeType ? { mimeType } : {}) }); } catch { give(); return toast('Enregistrement non pris en charge sur cet appareil', 'help'); }
    const panel = document.createElement('div');
    panel.className = 'recorder';
    panel.innerHTML = `<button type="button" class="chat-action rtrash" aria-label="Supprimer">${ic('trash')}</button><button type="button" class="chat-action rlisten" aria-label="Réécouter" hidden>${ic('play')}</button><i class="rdot"></i><span class="rtime">0:00</span><canvas></canvas><button type="button" class="chat-action rpause" aria-label="Pause ou reprise">${ic('pause')}</button><button type="button" class="chat-action rsend" aria-label="Envoyer la note vocale">${ic('send')}</button>`;
    composer.append(panel);
    composer.classList.add('rec');
    const analyser = context.createAnalyser();
    analyser.fftSize = 512;
    context.createMediaStreamSource(stream).connect(analyser);
    context.resume?.().catch(() => {});
    const samples = new Uint8Array(analyser.fftSize);
    const t = take = { rec, stream, context, panel, canvas: panel.querySelector('canvas'), chunks: [], levels: [], ms: 0, since: Date.now() };
    rec.ondataavailable = (e) => { if (e.data.size) t.chunks.push(e.data); t.got?.(); t.got = null; };
    t.clock = setInterval(() => {
      if (!mic.isConnected) return close();   // on a quitté la discussion : le micro s'éteint
      if (!t.since) return;
      analyser.getByteTimeDomainData(samples);
      let sum = 0;
      for (const v of samples) sum += ((v - 128) / 128) ** 2;
      t.levels.push(Math.min(1, Math.sqrt(sum / samples.length) * 4.5));
      draw(t);
      const seconds = elapsed(t);
      panel.querySelector('.rtime').textContent = clockText(seconds);
      if (seconds >= 60) pause();
    }, 90);
    rec.start(1000);
    tap(panel.querySelector('.rtrash'), close);
    tap(panel.querySelector('.rpause'), pause);
    tap(panel.querySelector('.rsend'), send);
    panel.querySelector('.rlisten').addEventListener('click', () => (t.preview.paused ? t.preview.play() : t.preview.pause()));
  };
  tap(mic, start);
  state(false);
  return state;
}

const convItems = (list, urls, current, bmap) => list.map((p, i) => `<button class="card item ${p.id === current ? 'sel' : ''}" data-i="${i}" data-peer="${p.id}"><span class="av" ${bg(urls[i])}></span><span><b>${esc(p.name)}</b>${marks(bmap, p.id)} ${p.urgent ? '<span class="tag">Urgent</span>' : ''}<br><span class="mut">${esc((p.last || 'Nouveau match, dites bonjour').slice(0, 60))}</span></span></button>`).join('') || '<p class="mut">Aucune conversation pour le moment.</p>';
const openOnClick = (list) => on('[data-i]', 'click', (_, el) => { const p = list[el.dataset.i]; chat(p.id, p.name); });
async function sideList(box, current) {
  const list = await rpc('conversations');
  const [urls, bmap] = await Promise.all([Promise.all(list.map((p) => photoUrl(p.photo))), badges(list)]);
  if (!box.isConnected) return;
  box.innerHTML = `<h2>Messages</h2>${convItems(list, urls, current, bmap)}`;
  openOnClick(list);
}

// Fichiers privés : lien gardé 50 minutes pour ne pas retélécharger
function fileUrl(bucket, path) {
  const key = `${bucket}:${path}`;
  let hit = signed.get(key);
  if (!hit || Date.now() - hit.at > 3000000) {
    hit = { at: Date.now(), url: sb.storage.from(bucket).createSignedUrl(path, 3600).then(({ data }) => data?.signedUrl || '') };
    signed.set(key, hit);
    hit.url.then((u) => { if (!u) signed.delete(key); }, () => signed.delete(key));
  }
  return hit.url;
}
function viewer(src) {
  const el = document.createElement('button');
  el.type = 'button'; el.id = 'viewer'; el.setAttribute('aria-label', 'Fermer la photo');
  const img = document.createElement('img'); img.src = src; img.alt = 'Photo';
  el.append(img); el.onclick = () => el.remove();
  app.append(el);
}
// Rappel affiché une seule fois par compte sur cet appareil.
const quotaText = () => `${free ? `Sans match : un seul message tant que la personne ne répond pas, ${isVip() ? 10 : 3} par jour.` : 'Sans match, votre premier message coûte 1 jeton.'} N'envoyez jamais d'argent à un membre.`;
const hintedAccounts = new Set();
function firstHint() {
  const key = `kisora-hint-${me.id}`;
  try {
    if (localStorage.getItem(key)) return false;
    localStorage.setItem(key, '1');
  } catch {
    if (hintedAccounts.has(key)) return false;
    hintedAccounts.add(key);
  }
  return true;
}
const preview = (m) => (m.photo ? 'Photo' : m.audio ? 'Note vocale' : String(m.body).slice(0, 90));
const TICKS = { wait: ['clock', 'Envoi en cours'], sent: ['check', 'Envoyé'], got: ['checks', 'Reçu'], read: ['checks', 'Lu'] };
const hm = (d) => new Date(d).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
function dayName(d) {
  const date = new Date(d), today = new Date(), before = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
  if (date.toDateString() === today.toDateString()) return 'Aujourd’hui';
  if (date.toDateString() === before.toDateString()) return 'Hier';
  return date.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', ...(date.getFullYear() === today.getFullYear() ? {} : { year: 'numeric' }) });
}
function paintTicks(el, state) {
  let mark = el.querySelector(':scope > .ticks');
  if (!mark) { mark = document.createElement('span'); el.append(mark); }
  mark.className = `ticks ${state}`;
  mark.title = TICKS[state][1];
  mark.setAttribute('aria-label', TICKS[state][1]);
  mark.innerHTML = ic(TICKS[state][0]);
}
async function chat(id, name) {
  const pc = isPC();
  peers.set(id, name);
  shell('chats', `${pc ? '<div class="inbox"><aside></aside><section>' : ''}<div class="row chat-peer-row"><button class="btn sm" id="back" aria-label="Retour">${ic('back')}</button><h3 style="flex:1" id="peer">${esc(name)}</h3></div>
  <div class="chat"></div>
  <div class="typing-indicator" id="typing-indicator" hidden aria-live="polite"><span class="typing-bubble"><i></i><i></i><i></i></span><span class="typing-label">${esc(name)} écrit…</span></div>
  <div class="shotbar" hidden><img alt="Aperçu"><span></span><button type="button" class="btn sm" id="nophoto">Annuler</button><button type="button" class="btn sm main" id="okphoto">Envoyer</button></div>
  <p class="note" hidden></p>
  <div class="replybar" hidden><span><b></b><small></small></span><button type="button" aria-label="Annuler la réponse">${ic('x')}</button></div>
  <form class="send"><div class="chat-composer"><button type="button" class="chat-action" id="pic" aria-label="Joindre une photo" ${feature('photos') ? '' : 'hidden'}>${ic('plus')}</button><input type="file" id="file" accept="image/*" hidden><input name="t" class="chat-text" placeholder="Votre message…" maxlength="1000" required autocomplete="off"><button type="button" class="chat-action off" id="mic" aria-label="Enregistrer une note vocale">${ic('mic')}</button><button type="submit" class="chat-action chat-submit" id="sendmsg" aria-label="Envoyer le message" hidden>${ic('send')}</button></div></form>
${pc ? '</section></div>' : ''}`, undefined, `chat:${id}`);
  if (pc) sideList($('.inbox aside'), id);
  // actifs tout de suite, même si les messages tardent à arriver
  on('#back', 'click', () => (trail.length > 1 ? history.back() : views.chats()));
  on('form.send', 'submit', (e) => e.preventDefault());
  let announce = () => {};
  const peer = $('#peer');
  badges([{ id }]).then((map) => {
    if (!peer.isConnected) return;
    peer.insertAdjacentHTML('beforeend', marks(map, id));
    // On ne signale ni ne bloque l'équipe KISORA
    if (map.get(id)?.support) app.querySelector('.chat-menu-wrap')?.remove();
  });
  const box = $('.chat'), replybar = $('.replybar'), typingIndicator = $('#typing-indicator');
  let first = true, photoOk = false, replyTo = null, dragging = null, lastFromPeer = 0, asked = 0;
  let byId = new Map();
  const voiceState = voiceRecorder(id, () => photoOk, () => { announce(); load(); });
  const atBottom = () => box.scrollHeight - box.scrollTop - box.clientHeight < 90;
  const bottom = () => { box.scrollTop = box.scrollHeight; };
  const hideTyping = () => { typingIndicator.hidden = true; };
  box.addEventListener('click', (e) => {
    const el = !e.target.closest('button, img, a') && e.target.closest('.msg');
    if (el) el.classList.toggle('open');
  });
  const author = (m) => (m.from_id === me.id ? 'Vous' : name);
  const quote = (m) => {
    if (!m.reply_to) return '';
    const q = byId.get(m.reply_to);
    return `<button type="button" class="quote" data-q="${m.reply_to}"><b>${q ? esc(author(q)) : ''}</b><span>${esc(q ? preview(q) : 'Message précédent')}</span></button>`;
  };
  const load = async () => {
    const ticket = ++asked;
    voiceState((await soft('flags_list')).some((f) => f.key === 'voice' && f.active));
    const { data: msgs, error } = await sb.rpc('thread', { other: id });
    if (error || !msgs) return;   // connexion coupée : on réessaie au passage suivant, sans alerte répétée
    const theirs = msgs.filter((m) => m.from_id === id);
    if (!document.hidden && box.isConnected && theirs.some((m) => m.read_at === null)) sb.rpc('mark_read', { other: id }).then(() => refreshUnread());
    if (theirs.length) photoOk = true;
    const urls = await Promise.all(msgs.map((m) => (m.photo ? fileUrl('chat', m.photo) : '')));
    if (ticket !== asked || !box.isConnected) return;
    const newest = theirs.at(-1)?.id || 0;
    if (newest > lastFromPeer) { if (lastFromPeer) hideTyping(); lastFromPeer = newest; }
    byId = new Map(msgs.map((m) => [m.id, m]));
    if (dragging) return;   // on ne coupe pas un balayage
    const follow = first || atBottom(), at = box.scrollTop;
    const drawn = new Map([...box.children].map((el) => [el.dataset.key, el]));
    const receipts = feature('receipts');
    const lastRead = receipts ? [...msgs].reverse().find((m) => m.from_id === me.id && m.read_at)?.id : null;
    const rows = [];
    let day = '';
    msgs.forEach((m, i) => {
      const when = m.created_at ? dayName(m.created_at) : '';
      if (when !== day) rows.push({ key: `d${when}`, html: `<div class="day">${esc(when)}</div>` });
      day = when;
      rows.push({ key: `m${m.id}`, m, html: `<div class="msg ${m.from_id === me.id ? 'me' : ''}${m.photo ? ' img' : ''}${m.audio ? ' voice' : ''}" data-id="${m.id}">${quote(m)}${m.urgent ? ic('zap') + ' ' : ''}${m.photo
        ? (urls[i] ? `<img src="${esc(urls[i])}" alt="Photo">` : 'Photo indisponible') : m.audio ? noteMarkup(m.audio) : esc(m.body)}<span class="meta"><time>${m.created_at ? hm(m.created_at) : ''}</time></span></div>` });
      if (m.id === lastRead) rows.push({ key: 'seen', html: `<div class="seen">Lu à ${hm(m.read_at)}${dayName(m.read_at) === when ? '' : ` · ${esc(dayName(m.read_at))}`}</div>` });
    });
    let changed = false;
    rows.forEach(({ key, html, m }, i) => {
      let el = drawn.get(key);
      if (!el || el.source !== html) {
        const holder = document.createElement('template');
        holder.innerHTML = html;
        const fresh = holder.content.firstElementChild;
        fresh.source = html;
        fresh.dataset.key = key;
        if (el?.classList.contains('open')) fresh.classList.add('open');
        el?.replaceWith(fresh);
        el = fresh;
        changed = true;
        el.querySelectorAll('img').forEach((img) => {
          img.addEventListener('load', () => { if (follow) bottom(); }, { once: true });
          img.addEventListener('click', () => viewer(img.src));
        });
        const voice = el.querySelector('.vnote');
        if (voice) hydrateNote(voice);
      }
      if (box.children[i] !== el) { box.insertBefore(el, box.children[i] || null); changed = true; }
      if (!m) return;
      const mine = m.from_id === me.id;
      if (mine && receipts) paintTicks(el.querySelector('.meta'), m.read_at ? 'read' : m.delivered_at ? 'got' : 'sent');
      let info = el.querySelector(':scope > .when');
      if (!info) { info = document.createElement('small'); info.className = 'when'; el.append(info); }
      const atTime = (label, d) => (d ? `${label} ${hm(d)}` : '');
      const text = [atTime('Envoyé', m.created_at), mine && receipts ? atTime('Reçu', m.delivered_at) : '', mine && receipts ? atTime('Lu', m.read_at) : ''].filter(Boolean).join(' · ');
      if (info.textContent !== text) info.textContent = text;
    });
    while (box.children.length > rows.length) { box.lastElementChild.remove(); changed = true; }
    first = false;
    if (!changed) return;
    if (follow) bottom(); else box.scrollTop = at;
  };

  // Répondre à un message précis : balayer celui de l'autre de gauche à droite, le sien de droite à gauche
  const stopReply = () => { replyTo = null; replybar.hidden = true; };
  const startReply = (el) => {
    const m = byId.get(Number(el.dataset.id));
    if (!m) return;
    replyTo = m.id;
    replybar.querySelector('b').textContent = m.from_id === me.id ? 'Réponse à vous-même' : `Réponse à ${name}`;
    replybar.querySelector('small').textContent = preview(m);
    replybar.hidden = false;
    $('input[name=t]').focus();
  };
  replybar.querySelector('button').addEventListener('click', stopReply);
  box.addEventListener('touchstart', (e) => {
    const el = e.target.closest('.msg'), t = e.touches[0];
    dragging = el && e.touches.length === 1 && !e.target.closest('.vplay')
      ? { el, x: t.clientX, y: t.clientY, dir: el.classList.contains('me') ? -1 : 1, move: 0, side: false } : null;
  }, { passive: true });
  box.addEventListener('touchmove', (e) => {
    if (!dragging) return;
    const t = e.touches[0], dx = t.clientX - dragging.x, dy = t.clientY - dragging.y;
    if (!dragging.side) {
      if (Math.abs(dy) > 12 && Math.abs(dy) > Math.abs(dx)) { dragging = null; return; }   // c'est un défilement
      if (Math.abs(dx) < 12) return;
      dragging.side = true;
    }
    dragging.move = Math.max(0, Math.min(72, dx * dragging.dir));
    dragging.el.style.transform = `translateX(${dragging.move * dragging.dir}px)`;
    dragging.el.classList.toggle('ready', dragging.move >= 45);
  }, { passive: true });
  const release = (go) => {
    const d = dragging;
    dragging = null;
    if (!d) return;
    d.el.style.transform = '';
    d.el.classList.remove('ready');
    if (go && d.move >= 45) startReply(d.el);
  };
  box.addEventListener('touchend', () => release(true));
  box.addEventListener('touchcancel', () => release(false));
  box.addEventListener('dblclick', (e) => { const el = !e.target.closest('.vplay') && e.target.closest('.msg'); if (el) startReply(el); });   // ordinateur
  box.addEventListener('click', (e) => {
    const q = e.target.closest('.quote');
    const target = q && box.querySelector(`.msg[data-id="${q.dataset.q}"]`);
    if (!target) return;
    target.scrollIntoView({ block: 'center', behavior: 'smooth' });
    target.classList.add('flash');
    setTimeout(() => target.classList.remove('flash'), 1400);
  });
  const bar = $('.shotbar'), file = $('#file');
  const drop = () => { if (ready) URL.revokeObjectURL(ready.url); ready = null; bar.hidden = true; file.value = ''; };
  on('#pic', 'click', () => (photoOk ? file.click() : toast('Photos possibles après sa réponse ou un match', 'help')));
  on('#file', 'change', async () => {
    const chosen = file.files[0];
    if (!chosen) return;
    let blob;
    try { blob = await shrink(chosen); } catch { drop(); return toast('Image illisible', 'help'); }
    drop();
    ready = { blob, url: URL.createObjectURL(blob) };
    bar.querySelector('img').src = ready.url;
    const weight = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1).replace('.', ',')} Mo` : `${Math.max(1, Math.round(n / 1024))} Ko`);
    bar.querySelector('span').textContent = `${weight(chosen.size)} → ${weight(blob.size)}`;
    bar.hidden = false;
  });
  on('#nophoto', 'click', drop);
  on('#okphoto', 'click', async (_, el) => {
    if (!ready) return;
    el.disabled = true;
    toast('Envoi en cours…', 'clock');
    const path = `${me.id}/${id}/${crypto.randomUUID()}.${ready.blob.type === 'image/webp' ? 'webp' : 'jpg'}`;
    const up = await sb.storage.from('chat').upload(path, ready.blob, { contentType: ready.blob.type, cacheControl: '31536000' });
    if (up.error) { el.disabled = false; return toast('Envoi impossible. Vérifiez votre connexion.', 'help'); }
    const { error } = await sb.rpc('send_photo', { target: id, path });
    el.disabled = false;
    if (error) { await sb.storage.from('chat').remove([path]); return toast(error.message, 'help'); }
    toast('Photo envoyée'); drop(); announce(); load();
  });
  sb.rpc('can_photo', { target: id }).then((r) => { if (r.data === true) photoOk = true; });
  await load();
  if (!box.isConnected) return;
  timer = setInterval(() => { if (!document.hidden) load(); }, 5000);
  const messageField = $('input[name=t]'), sendMessageButton = $('#sendmsg'), voiceButton = $('#mic');
  if (!me.is_owner && firstHint()) { const note = $('.note'); note.textContent = quotaText(); note.hidden = false; }

  // « … écrit » : signalé à l'autre tant que l'on tape, éteint dès que l'on s'arrête
  let channel = null, peerTimer = null, idleTimer = null, lastSignal = 0;
  const signal = (event, payload) => {
    if (!channel || channel !== typingChannel || channel.state !== 'joined') return false;
    channel.send({ type: 'broadcast', event, payload: { from: me.id, ...payload } });
    return true;
  };
  const stopTyping = () => {
    clearTimeout(idleTimer);
    if (lastSignal) { lastSignal = 0; signal('typing', { typing: false }); }
  };
  channelGone.then(() => {
    if (!box.isConnected) return;
    dropTyping();
    channel = typingChannel = sb.channel(`kisora-typing:${[me.id, id].sort().join(':')}`, { config: { broadcast: { self: false } } });
    channel.on('broadcast', { event: 'typing' }, ({ payload }) => {
      if (payload?.from !== id || !box.isConnected || !feature('typing')) return;
      clearTimeout(peerTimer);
      const follow = atBottom();
      typingIndicator.hidden = payload.typing !== true;
      if (follow) bottom();
      if (payload.typing === true) peerTimer = setTimeout(hideTyping, 4000);
    });
    // Un message vient de partir de l'autre côté : on l'affiche sans attendre
    channel.on('broadcast', { event: 'sent' }, ({ payload }) => {
      if (payload?.from !== id || !box.isConnected) return;
      clearTimeout(peerTimer); hideTyping(); wipe(); load();
    });
    channel.subscribe();
  });

  announce = () => signal('sent', {});
  const syncChatComposer = () => {
    const writing = Boolean(messageField.value.trim());
    sendMessageButton.hidden = !writing;
    voiceButton.hidden = writing;
  };
  messageField.addEventListener('input', () => {
    syncChatComposer();
    if (!messageField.value.trim()) return stopTyping();
    const now = Date.now();
    if (now - lastSignal > 1500 && signal('typing', { typing: true })) lastSignal = now;
    clearTimeout(idleTimer);
    idleTimer = setTimeout(stopTyping, 2500);
  });
  messageField.addEventListener('blur', stopTyping);
  tap(sendMessageButton, (e) => { e?.preventDefault(); $('form.send').requestSubmit(); });   // le clavier reste ouvert
  syncChatComposer();
  let sending = false;
  on('form.send', 'submit', async (e, f) => {
    e.preventDefault();
    const txt = f.t.value.trim();
    if (!txt || sending) return;
    sending = true;
    const reply = replyTo;
    const pending = document.createElement('div');
    pending.className = 'msg me';
    pending.textContent = txt;
    paintTicks(pending, 'wait');
    box.append(pending); bottom();
    let { error } = await (reply ? sb.rpc('send_reply', { target: id, txt, reply }) : sb.rpc('send_message', { target: id, txt }));
    if (error && reply && (error.code === 'PGRST202' || /send_reply/.test(error.message))) {
      ({ error } = await sb.rpc('send_message', { target: id, txt }));
      if (!error) toast('Message envoyé sans la citation', 'help');
    }
    sending = false;
    if (error) pending.remove();
    else paintTicks(pending, 'sent');
    if (error) {
      const note = $('.note');
      if (note && /(attendez.*réponse|limite.*message|quota|jeton|sans match)/i.test(error.message)) {
        note.textContent = `${error.message}. ${me.is_owner ? '' : quotaText()}`;
        note.hidden = false;
        note.classList.add('warn');
        return;
      }
      return toast(error.message, 'help');
    }
    stopTyping(); stopReply();
    announce();
    f.reset(); syncChatComposer(); load(); reload();
  });
  on('#chat-menu-toggle', 'click', (_, el) => {
    const menu = $('#chat-menu');
    menu.hidden = !menu.hidden;
    el.setAttribute('aria-expanded', String(!menu.hidden));
  });
  on('[data-chat-action="report"]', 'click', async () => {
    $('#chat-menu').hidden = true;
    $('#chat-menu-toggle')?.setAttribute('aria-expanded', 'false');
    const why = prompt('Motif (ex. : demande d’argent, faux profil, harcèlement, mineur)');
    if (why && why.trim().length > 2) {
      await rpc('report_user', { target: id, why: why.trim() });
      toast('Signalement envoyé');
    }
  });
  on('[data-chat-action="block"]', 'click', async () => {
    $('#chat-menu').hidden = true;
    $('#chat-menu-toggle')?.setAttribute('aria-expanded', 'false');
    if (confirm(`Bloquer ${name} ?`)) {
      await rpc('block_user', { target: id });
      views.chats();
    }
  });
}

async function buy(el) {
  el.disabled = true;
  const { data: { session } } = await sb.auth.getSession();
  const r = await fetch('/api/pay', { method: 'POST', headers: { authorization: `Bearer ${session.access_token}`, 'content-type': 'application/json' }, body: JSON.stringify({ product: el.dataset.buy }) });
  const d = await r.json().catch(() => ({}));
  if (d.url) location.href = d.url;
  else { toast(d.error || 'Paiement indisponible'); el.disabled = false; }
}

async function start() {
  clearInterval(timer);
  if (!sb || cfg.SUPABASE_URL.includes('VOTRE-PROJET')) { landing(); return; }
  const saved = savedSite();
  if (saved) { content = saved.content || {}; free = saved.free === true; }
  const before = JSON.stringify([content, free]);
  const fresh = Promise.all([sb.rpc('free_mode'), loadContent()]).then(([r]) => { if (!r.error) { free = r.data === true; keepSite(); } });
  if (!saved) await fresh.catch(() => {});
  // déjà vu : on affiche tout de suite, puis on actualise si quelque chose a changé
  else fresh.then(() => { if (!me && shown === 'landing' && JSON.stringify([content, free]) !== before) landing(); }).catch(() => {});
  const { data: { session } } = await sb.auth.getSession();
  const q = new URLSearchParams(location.search);
  if (recovering) return newPassword();
  const linked = anonFromUrl(q);
  if (linked) { anonKeep(linked); history.replaceState(history.state, '', '/'); }
  else anonCode = anonCode || anonPending();
  if (!session) return anonCode ? anonInvite() : q.get('inscription') ? signup() : landing();
  await reload();
  if (!me || me.banned) { await sb.auth.signOut(); toast('Compte suspendu'); return landing(); }
  if (!me.is_owner) {
    // si contrat.sql n'est pas encore exécuté, le site reste accessible
    const { data: contract } = await sb.rpc('contract_status');
    if (contract && !contract.accepted_at) return contractGate(contract);
  }
  startPing();
  if (pushOn()) subscribePush().catch(() => {});
  const fromNotice = q.has('messages');
  if (fromNotice) history.replaceState(history.state, '', '/');
  if (q.get('paiement')) {
    const id = q.get('id');
    const res = id ? await fetch(`/api/verify?id=${encodeURIComponent(id)}`).then((r) => r.json()).catch(() => ({})) : {};
    history.replaceState(history.state, '', '/');
    toast(res.status === 'paid' ? 'Paiement confirmé, merci !' : 'Paiement non confirmé pour le moment.');
    return views.offers();
  }
  shell('home', me.is_owner ? '<div class="acc board"><h2>Tableau de bord</h2><div class="skel"></div><div class="skel tall"></div></div>'
    : `<div class="home"><header class="hello compose"><span class="av"></span><span class="say">Exprimez-vous…</span></header><div class="skel"></div><div class="skel tall"></div></div>`, me.is_owner ? '<span></span>' : undefined);
  if (anonCode && !me.is_owner) return anonWrite();
  if (fromNotice) views.chats(); else views.home();
}
let lastY = 0;
addEventListener('scroll', () => {
  const nav = app.querySelector(':scope > nav'), y = Math.max(0, scrollY);
  if (!nav || isPC()) { lastY = y; return; }
  if (y < 60 || y < lastY - 6) nav.classList.remove('away');
  else if (y > lastY + 6) nav.classList.add('away');
  else return;   // petit mouvement : on attend qu'il se confirme
  lastY = y;
}, { passive: true });
let swipe = null;
const sideways = (el) => {
  for (; el && el !== app; el = el.parentElement) {
    if (el.matches('#sheet, .replybar, .composebar, input, textarea, select, .car, .fresh, .chat, .send, nav, aside')) return true;
    if (el.scrollWidth > el.clientWidth + 2 && /auto|scroll/.test(getComputedStyle(el).overflowX)) return true;
  }
  return false;
};
app.addEventListener('touchstart', (e) => {
  const t = e.touches[0];
  // les bords de l'écran restent au geste « retour » du téléphone
  swipe = e.touches.length === 1 && me && !shown.startsWith('chat:') && t.clientX > 24 && t.clientX < innerWidth - 24 && !sideways(e.target)
    ? { x: t.clientX, y: t.clientY, at: Date.now() } : null;
}, { passive: true });
app.addEventListener('touchmove', (e) => { if (e.touches.length > 1) swipe = null; }, { passive: true });
app.addEventListener('touchcancel', () => { swipe = null; }, { passive: true });
app.addEventListener('touchend', (e) => {
  if (!swipe || isPC()) return;
  const t = e.changedTouches[0], dx = t.clientX - swipe.x, dy = t.clientY - swipe.y, quick = Date.now() - swipe.at < 700;
  swipe = null;
  if (!quick || Math.abs(dx) < 70 || Math.abs(dx) < Math.abs(dy) * 1.8) return;
  const tabs = [...app.querySelectorAll('nav [data-tab]')];
  const next = tabs[tabs.findIndex((b) => b.classList.contains('on')) + (dx < 0 ? 1 : -1)];
  if (next && tabs.some((b) => b.classList.contains('on'))) next.click();
}, { passive: true });
if (sb) sb.auth.onAuthStateChange((event) => { if (event === 'PASSWORD_RECOVERY') { recovering = true; setTimeout(newPassword, 0); } });
start();
