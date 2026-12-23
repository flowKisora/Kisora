const app = document.getElementById('app');
const cfg = window.KISORA;
const sb = window.supabase && window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const $ = (s) => app.querySelector(s);
const on = (s, ev, fn) => app.querySelectorAll(s).forEach((el) => el.addEventListener(ev, (e) => fn(e, el)));
const fcfa = (n) => n.toLocaleString('fr-FR') + ' FCFA';
let me = null, timer = null, free = false, accTab = 'me';

function toast(t) {
  const el = document.getElementById('toast');
  el.textContent = t; el.classList.add('show');
  clearTimeout(el.t); el.t = setTimeout(() => el.classList.remove('show'), 4000);
}
async function rpc(name, args) {
  const { data, error } = await sb.rpc(name, args);
  if (error) { toast(error.message); throw error; }
  return data;
}
const tier = () => (free ? 'ultra' : me.plan_until && new Date(me.plan_until) > new Date() ? me.plan : null);
async function photoUrl(path) {
  if (!path) return '';
  const { data } = await sb.storage.from('photos').createSignedUrl(path, 3600);
  return data?.signedUrl || '';
}
const bg = (url) => (url ? `style="background-image:url('${esc(url)}')"` : '');

/* ---------- Certification ---------- */
const badge = '<i class="cert" title="Profil certifié" aria-label="Profil certifié">✔</i>';
const CERT_MSG = 'Votre demande de certification a bien été reçue. Elle sera prise en compte après paiement. Le numéro de paiement vous sera communiqué par l\'équipe KISORA.';
const certMsg = () => esc(content.certif_msg || CERT_MSG);
async function certSet(list) {
  if (!list.length) return new Set();
  const { data } = await sb.rpc('certified_among', { ids: list.map((p) => p.id) });
  return new Set(data || []);
}
function popup(title, html) {
  document.getElementById('how')?.remove();
  const el = document.createElement('div'); el.id = 'how'; el.setAttribute('role', 'dialog');
  el.innerHTML = `<div><h3>${title}</h3><p class="pre">${html}</p><button class="ok">J'ai compris</button></div>`;
  el.querySelector('button').onclick = () => el.remove();
  document.body.append(el);
}


/* ---------- Pages publiques ---------- */
const PLANS = [
  ['basic', 'Basic', 5000, ['Découvrir les profils', '10 coups de cœur par jour', 'Messages avec vos matchs', '2 invitations']],
  ['premium', 'Premium', 15000, ['Coups de cœur illimités', 'Voir qui vous a aimé', 'Option « sans prise de tête »', '3 jetons par mois, 5 invitations']],
  ['ultra', 'Ultra', 25000, ['Tout Premium', 'Profil mis en avant', '10 jetons par mois', '10 invitations']],
];
let yearly = false;
const planCards = (cta) => `<div class="row"><button class="btn sm ${yearly ? '' : 'main'}" data-y="0">Mensuel</button><button class="btn sm ${yearly ? 'main' : ''}" data-y="1">Annuel · 2 mois offerts</button></div>
<div class="grid">${PLANS.map(([id, n, p, f]) => `<div class="card ${id === 'premium' ? 'hot' : ''}"><h3>${n}</h3><div class="price">${fcfa(yearly ? p * 10 : p)}</div><p class="mut">${yearly ? 'par an' : 'par mois'}</p><ul>${f.map((x) => `<li>${x}</li>`).join('')}</ul><button class="btn main" data-${cta}="${id}_${yearly ? 'y' : 'm'}">Choisir ${n}</button></div>`).join('')}</div>`;

/* ---------- Contenu modifiable par l'administrateur ---------- */
const TEXTS = [
  ['title', 'Grand titre (slogan)', 'Si tu me donnes un coup...'],
  ['intro', 'Texte sous le titre', "Le cercle de rencontres réservé aux adultes. Parrainé, discret et respectueux."],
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
async function loadContent() {
  const { data } = await sb.from('site_content').select('key,value');
  content = Object.fromEntries((data || []).map((r) => [r.key, r.value]));
}
async function saveContent(rows) {
  const { error } = await sb.from('site_content').upsert(rows);
  if (error) { toast(error.message); throw error; }
  await loadContent();
}
// Réduit la photo avant l'envoi (chargement rapide en 4G)
async function shrink(file) {
  const img = await createImageBitmap(file);
  const k = Math.min(1, 1100 / Math.max(img.width, img.height));
  const c = document.createElement('canvas');
  c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.76));
}

function landing() {
  const shot = (n) => `<figure class="shot s${n}" ${pic('img' + n, '--img')}><div></div><figcaption>${txt('cap' + n)}</figcaption></figure>`;
  app.innerHTML = `<div class="bgfade" ${pic('imgpublic', '--ban') || pic('imgban', '--ban')}></div><div class="top">${logo()}<button class="btn sm" id="in">Se connecter</button></div>
  <section class="hero">
    <div><span class="pill">${free ? '✨ Lancement : 100 % gratuit' : '✨ Sur invitation uniquement'}</span>
    <h1>${txt('title').replace(/(\S+\s+\S+)$/, '<em>$1</em>')}</h1>
    <p class="mut">${txt('intro')}</p>
    <div class="row"><button class="btn main big" data-go>J'ai une invitation →</button></div></div>
    <div class="deck">${shot(1)}${shot(2)}${shot(3)}<span class="heart h1">♥</span><span class="heart h2">♥</span></div>
  </section>
  <div class="ribbon" aria-hidden="true"><div>${'Rencontrer ♥ Discuter ♥ Oser ♥ Se respecter ♥ '.repeat(4)}</div></div>
  <h2 class="center">Comment ça marche</h2>
  <div class="grid">${[['💌', 'Recevez une invitation', 'Un membre vous parraine avec son code.'], ['📸', 'Créez votre profil', 'Une belle photo, quelques mots, et c\'est parti.'], ['💬', 'Faites la rencontre', 'Coup de cœur, match, puis discussion.']].map(([i, t, d]) => `<div class="card step"><span>${i}</span><h3>${t}</h3><p class="mut">${d}</p></div>`).join('')}</div>
  <section class="banner" ${pic('imgban', '--ban')}><h2>${txt('ban_title')}</h2><p>${txt('ban_text')}</p><button class="btn main big" data-go>Rejoindre KISORA</button></section>
  ${free ? '' : `<h2>Abonnements</h2>${planCards('join')}`}
  <p class="mut center">Photos d'illustration · 18 ans et plus · Toute demande d'argent entre membres est interdite · <a href="cgu.html" style="color:inherit">Conditions</a></p>`;
  on('#in', 'click', () => login());
  on('[data-go],[data-join]', 'click', () => signup());
  on('[data-y]', 'click', (_, el) => { yearly = el.dataset.y === '1'; landing(); });
}

function login() {
  app.innerHTML = `<div class="top">${logo()}<button class="btn sm" id="back">← Retour</button></div><h2 class="center">Bon retour</h2>
  <form><label>E-mail<input name="email" type="email" required></label><label>Mot de passe<input name="password" type="password" required></label><button class="btn main">Se connecter</button></form>`;
  on('#back', 'click', landing);
  on('form', 'submit', async (e, f) => {
    e.preventDefault();
    const { error } = await sb.auth.signInWithPassword(Object.fromEntries(new FormData(f)));
    if (error) return toast('Identifiants incorrects ou e-mail non confirmé');
    start();
  });
}

function signup() {
  const max = new Date(); max.setFullYear(max.getFullYear() - 18);
  app.innerHTML = `<div class="top">${logo()}<button class="btn sm" id="back">← Retour</button></div><h2 class="center">Votre invitation</h2>
  <form><label>Code d'invitation<input name="invite" required value="${esc(new URLSearchParams(location.search).get('invite') || '')}" placeholder="KIS-XXXXXXXX"></label>
  <label>Prénom ou pseudo<input name="name" required minlength="2" maxlength="40"></label>
  <label>Date de naissance<input name="birthdate" type="date" required max="${max.toISOString().slice(0, 10)}"></label>
  <label>Je suis<select name="gender"><option value="femme">Une femme</option><option value="homme">Un homme</option><option value="autre">Autre</option></select></label>
  <label>Je cherche<select name="seeking"><option value="tous">Tout le monde</option><option value="femme">Des femmes</option><option value="homme">Des hommes</option></select></label>
  <label>E-mail<input name="email" type="email" required></label><label>Mot de passe (8 caractères min.)<input name="password" type="password" minlength="8" required></label>
  <label class="check"><input type="checkbox" required> J'ai 18 ans ou plus et j'accepte les conditions</label>
  <button class="btn main">Rejoindre KISORA</button></form>`;
  on('#back', 'click', landing);
  on('form', 'submit', async (e, f) => {
    e.preventDefault();
    const { email, password, ...data } = Object.fromEntries(new FormData(f));
    if (!(await rpc('check_invite', { c: data.invite }))) return toast('Invitation invalide ou déjà utilisée');
    const res = await sb.auth.signUp({ email, password, options: { data, emailRedirectTo: location.origin } });
    if (res.error) return toast("Inscription refusée. Vérifiez vos informations.");
    if (res.data.session) return start();
    app.innerHTML = '<h2 class="center">Vérifiez votre boîte e-mail pour confirmer votre compte.</h2>';
  });
}

/* ---------- Espace membre ---------- */
const TABS = [['home', 'Accueil'], ['discover', 'Découvrir'], ['likes', 'Admirateurs'], ['chats', 'Messages'], ['offers', 'Offres'], ['account', 'Profil']];
const ICONS = { home: '🏠', discover: '🔥', likes: '💖', chats: '💬', offers: '💎', account: '👤' };
function shell(tab, html, head) {
  clearInterval(timer);
  app.innerHTML = `${head ? `<div class="brand">${logo()}</div>` + head : `<div class="top">${logo()}<span class="mut">${free ? '' : `${me.tokens} jeton(s) · ${tier() ? tier().toUpperCase() : 'sans abonnement'}`}</span></div>`}${html}
  <nav>${TABS.filter(([id]) => !free || id !== 'offers').map(([id, l]) => `<button data-tab="${id}" class="${id === tab ? 'on' : ''}"><i>${ICONS[id]}</i>${l}</button>`).join('')}</nav>`;
  on('[data-tab]', 'click', (_, el) => views[el.dataset.tab]());
}
async function reload() {
  const { data: { user } } = await sb.auth.getUser();
  const { data } = await sb.from('profiles').select('*').eq('id', user.id).single();
  me = data;
}

const today = () => new Date().toLocaleDateString('en-CA');
const live = (a) => a.active && (!a.ends_on || a.ends_on >= today());
const safeLink = (u) => (String(u || '').startsWith('https://') ? esc(u) : '');
const siteImg = (u) => (String(u || '').startsWith(`${cfg.SUPABASE_URL}/storage/v1/object/public/site/`) ? `style="--ad:url('${esc(u)}')"` : '');
async function annonces() {
  const { data } = await sb.from('annonces').select('*').order('created_at', { ascending: false });
  return data || [];
}

const views = {
  async home() {
    const [all, admirers, convs, inv, mine] = await Promise.all([
      annonces(),
      tier() === 'premium' || tier() === 'ultra' ? rpc('admirers') : [],
      rpc('conversations'),
      sb.from('invites').select('code,used_at').then((r) => r.data || []),
      photoUrl(me.photo),
    ]);
    const ads = all.filter((a) => a.kind === 'ad' && live(a)).slice(0, 3);
    const news = all.filter((a) => a.kind === 'news' && live(a)).slice(0, 5);
    const hour = new Date().getHours();
    const stat = (to, icon, n, label) => `<button data-go="${to}"><i>${icon}</i><b>${n}</b><small>${label}</small></button>`;
    const link = (a, cls, inner, attrs = '') => (safeLink(a.link) ? `<a class="${cls}" href="${safeLink(a.link)}" target="_blank" rel="noopener noreferrer sponsored" ${attrs}>${inner}</a>` : `<div class="${cls}" ${attrs}>${inner}</div>`);
    shell('home', `<div class="bgfade" ${pic('imghome', '--ban') || pic('imgban', '--ban')}></div><div class="home"><header class="hello"><span class="av" ${bg(mine)}></span><span><small>${hour >= 18 || hour < 5 ? 'Bonsoir' : 'Bonjour'} 👋</small><b>${esc(me.name)}</b></span>${free ? '' : `<em>⚡ ${me.tokens}</em>`}</header>
      <div class="stats">${stat('likes', '💖', admirers.length, 'Admirateurs')}${stat('chats', '💬', convs.length, 'Conversations')}${stat('inv', '💌', inv.filter((c) => !c.used_at).length, 'Invitations libres')}</div>
      ${ads.length ? `<div class="une"><h3>À la une</h3>${ads.length > 1 ? '<span><button data-step="-1" aria-label="Publicité précédente">‹</button><button data-step="1" aria-label="Publicité suivante">›</button></span>' : ''}</div><div class="car ${ads.length > 1 ? 'flow' : ''}"><div class="track">${(ads.length > 1 ? [0, 1] : [0]).map((copy) => ads.map((a) => link(a, copy ? 'ad copy' : 'ad', `<em>Publicité</em><b>${esc(a.title)}</b><p>${esc(a.body)}</p>${safeLink(a.link) ? '<span>En savoir plus</span>' : ''}`, `${siteImg(a.image)}${copy ? ' aria-hidden="true" tabindex="-1"' : ''}`)).join('')).join('')}</div></div>` : ''}
      <button class="btn main full" data-go="discover">🔥 Découvrir des profils</button>
      <h3>Actualités KISORA</h3><div class="box">${news.map((a) => link(a, 'newsline', `<span>📣</span><div><b>${esc(a.title)}</b><small>${esc(a.body)}</small></div>`)).join('') || '<div class="newsline"><span>🛡️</span><div><b>Conseil sécurité</b><small>Premier rendez-vous dans un lieu public. N\'envoyez jamais d\'argent.</small></div></div>'}</div></div>`, '<span></span>');
    on('[data-go]', 'click', (_, el) => {
      if (el.dataset.go === 'inv') { accTab = 'inv'; return views.account(); }
      views[el.dataset.go]();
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
    if (!tier()) return views.offers();
    let list = await rpc('discover');
    const certs = await certSet(list);
    const mark = (x) => (certs.has(x.id) ? badge : '');
    const mine = await photoUrl(me.photo);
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
      <header class="hello"><span class="av" ${bg(mine)}></span><span><small>${hello} ${esc(me.name)} 👋</small><b>${hour >= 18 ? 'Qui vous plaira ce soir ?' : "Qui vous plaira aujourd'hui ?"}</b></span>${free ? '' : `<em>⚡ ${me.tokens}</em>`}</header>
      <div class="chips"><button class="${cityOnly ? '' : 'on'}" data-f="0">Tous</button><button class="${cityOnly ? 'on' : ''}" data-f="1">📍 Ma ville</button></div>`;
      const body = !p
        ? `<div class="empty"><div>💞</div><h3>Plus de profils pour le moment</h3><p class="mut">Invitez vos proches pour agrandir le cercle.</p><button class="btn main" id="more">Inviter quelqu'un</button></div>`
        : `<div class="float"><article class="hcard" ${bg(url)}>${url ? '' : `<span class="letter">${esc(p.name[0])}</span>`}
        <div class="info"><h2>${esc(p.name)}, ${p.age}${mark(p)}</h2>${p.city ? `<small>📍 ${esc(p.city)}</small>` : ''}<p>${esc(p.bio)}</p>
        ${p.ultra && !free ? '<span class="tag">Ultra</span>' : ''}${p.casual ? '<span class="tag">✨ Sans prise de tête</span>' : ''}</div></article></div>
        <div class="pcinfo"><h2>${esc(p.name)}, ${p.age}${mark(p)}</h2>${p.city ? `<p class="mut">📍 ${esc(p.city)}</p>` : ''}<p>${esc(p.bio)}</p>${p.casual ? '<span class="tag">✨ Sans prise de tête</span>' : ''}</div>
        <div class="rounds"><button id="no" aria-label="Passer">✕</button><button id="yes" class="love" aria-label="Coup de cœur">♥</button><button id="urg" aria-label="Message urgent">⚡</button></div>
        ${soon.length ? `<h4>À découvrir ensuite</h4><div class="soon">${soon.map((x, k) => `<button data-s="${x.id}"><span ${bg(urls[k])}>${urls[k] ? '' : esc(x.name[0])}</span>${esc(x.name)}</button>`).join('')}</div>` : ''}`;
      shell('discover', body, head);
      on('[data-f]', 'click', (_, el) => {
        if (el.dataset.f === '1' && !city(me.city)) return toast('Ajoutez votre ville dans Profil');
        cityOnly = el.dataset.f === '1'; next();
      });
      on('#more', 'click', () => { accTab = 'inv'; views.account(); });
      on('[data-s]', 'click', (_, el) => { const x = list.find((y) => y.id === el.dataset.s); list = [x, ...list.filter((y) => y !== x)]; next(); });
      const act = async (like) => {
        app.querySelectorAll('.rounds button').forEach((x) => (x.disabled = true));
        try {
          if (await rpc('swipe', { target: p.id, is_like: like })) toast(`C'est un match avec ${p.name} !`);
          list = list.filter((x) => x !== p);
        } finally { next(); }
      };
      on('#no', 'click', () => act(false));
      on('#yes', 'click', () => act(true));
      on('#urg', 'click', () => chat(p.id, p.name));
    };
    await next();
  },

  async likes() {
    if (tier() !== 'premium' && tier() !== 'ultra') return shell('likes', '<p class="center">Passez à Premium pour voir qui vous a aimé.</p>');
    const list = await rpc('admirers');
    const [urls, certs] = await Promise.all([Promise.all(list.map((p) => photoUrl(p.photo))), certSet(list)]);
    shell('likes', `<h2>Ils vous ont aimé</h2>${list.map((p, i) => `<div class="card item"><span class="av" ${bg(urls[i])}></span><span style="flex:1">${esc(p.name)}${certs.has(p.id) ? badge : ''}, ${p.age} · ${esc(p.city)}</span><button class="btn sm main" data-like="${p.id}">♥</button></div>`).join('') || '<p class="mut">Personne pour le moment.</p>'}`);
    on('[data-like]', 'click', async (_, el) => { await rpc('swipe', { target: el.dataset.like, is_like: true }); toast("C'est un match !"); views.chats(); });
  },

  async chats() {
    const list = await rpc('conversations');
    const [urls, certs] = await Promise.all([Promise.all(list.map((p) => photoUrl(p.photo))), certSet(list)]);
    const items = convItems(list, urls, null, certs);
    shell('chats', isPC() ? `<div class="inbox"><aside><h2>Messages</h2>${items}</aside><section class="pick"><div>💬</div><p class="mut">Choisissez une conversation.</p></section></div>` : `<h2>Messages</h2>${items}`);
    openOnClick(list);
  },

  async offers() {
    await reload();
    const { data: packs } = await sb.from('products').select('*').eq('kind', 'tokens').order('price');
    const { data: hist } = await sb.from('payments').select('amount,status,created_at').order('created_at', { ascending: false }).limit(5);
    shell('offers', `<h2>Abonnements</h2>${tier() ? `<p class="mut">Actif jusqu'au ${new Date(me.plan_until).toLocaleDateString('fr-FR')}. Changer de niveau remplace le temps restant.</p>` : '<p>Choisissez un abonnement pour découvrir les membres.</p>'}
    ${planCards('buy')}<h2>Recharger des jetons</h2><div class="row">${(packs || []).map((p) => `<button class="btn" data-buy="${p.id}">${esc(p.label)} · ${fcfa(p.price)}</button>`).join('')}</div>
    <h2>Derniers paiements</h2>${(hist || []).map((h) => `<p class="mut">${new Date(h.created_at).toLocaleDateString('fr-FR')} · ${fcfa(h.amount)} · ${h.status === 'paid' ? 'payé' : 'en attente'}</p>`).join('') || '<p class="mut">Aucun.</p>'}`);
    on('[data-y]', 'click', (_, el) => { yearly = el.dataset.y === '1'; views.offers(); });
    on('[data-buy]', 'click', (_, el) => buy(el));
  },

  async account() {
    await reload();
    const url = await photoUrl(me.photo);
    const { data: inv } = await sb.from('invites').select('code,used_at').order('created_at', { ascending: false });
    const reports = me.is_admin ? await rpc('admin_reports') : [];
    if (['admin', 'ads', 'certif'].includes(accTab) && !me.is_admin) accTab = 'me';
    if (accTab === 'team' && !me.is_owner) accTab = 'me';
    const hasCert = me.certified !== undefined;
    const tabs = [['me', 'Profil'], ['inv', 'Invitations'], ...(me.is_admin ? [['admin', 'Accueil'], ['ads', 'Annonces']] : []), ...(me.is_admin && hasCert ? [['certif', 'Certif.']] : []), ...(me.is_owner ? [['team', 'Équipe']] : [])];
    const myReq = hasCert && accTab === 'me' && !me.certified ? (await sb.from('certif_requests').select('status,gesture').eq('user_id', me.id).maybeSingle()).data : null;
    const gesture = hasCert && accTab === 'me' && !me.certified && myReq?.status !== 'pending' ? await rpc('certif_gesture') : '';
    const requests = accTab === 'certif' ? await rpc('admin_certifs') : [];
    const reqPhotos = await Promise.all(requests.map((r) => photoUrl(r.photo)));
    const reqSelfies = await Promise.all(requests.map(async (r) => (r.selfie ? (await sb.storage.from('certif').createSignedUrl(r.selfie, 3600)).data?.signedUrl || '' : '')));
    const team = accTab === 'team' ? await rpc('owner_members', { q: '' }) : [];
    const person = (m) => `<div class="code"><span><b>${esc(m.name)}</b><small>${m.age} ans${m.city ? ` · ${esc(m.city)}` : ''}${m.is_admin ? ' · Admin adjoint' : ''}</small></span><button class="btn sm ${m.is_admin ? '' : 'main'}" data-adm="${m.id}" data-make="${m.is_admin ? 0 : 1}" data-name="${esc(m.name)}">${m.is_admin ? 'Retirer' : 'Nommer admin'}</button></div>`;
    const certBox = () => {
      if (!hasCert) return '';
      if (me.certified) return `<div class="box certbox"><b>${badge} Profil certifié</b><small>Changer de photo de profil retire le badge.</small></div>`;
      if (myReq?.status === 'pending') return `<div class="box certbox"><b>⏳ Certification en attente</b><p class="pre">${certMsg()}</p></div>`;
      return `<div class="box certbox"><b>Certification du profil (payante)</b>${myReq ? '<p>Votre précédente demande a été refusée. Vous pouvez recommencer.</p>' : ''}
        <small>Prenez un selfie avec <u>${esc(gesture)}</u>. Il n'est vu que par les administrateurs et supprimé après leur décision.</small>
        <label>Mon selfie<input type="file" id="selfie" accept="image/*" capture="user"></label>
        <button type="button" class="btn main" id="ask">Demander la certification</button></div>`;
    };
    const list = me.is_admin && accTab === 'ads' ? await annonces() : [];
    const tile = (k, l) => `<div class="tile ${k === 'imgban' || k === 'imghome' || k === 'imgpublic' ? 'wide' : ''}${k === 'logo' ? 'wide logotile' : ''}"><label class="thumb" ${content[k] ? `style="background-image:url('${esc(content[k])}')"` : k === 'logo' ? 'style="background-image:url(logo.png)"' : ''}><i>✎</i><input type="file" data-img="${k}" accept="image/jpeg,image/png,image/webp" aria-label="Changer : ${l}"></label><small>${l}${content[k] ? ` · <button data-reset="${k}">Retirer</button>` : ''}</small></div>`;

    const value = (k) => content[k] || TEXTS.find((t) => t[0] === k)[2];
    const group = (title, keys) => `<details class="ln"><summary><small>${title}</small><span>${keys.map((k) => esc(value(k))).join(' · ')}</span></summary>${keys.map((k) => { const l = TEXTS.find((t) => t[0] === k)[1]; return `<label>${l}<input name="${k}" maxlength="200" value="${esc(value(k))}"></label>`; }).join('')}</details>`;

    const panels = {
      me: () => `${certBox()}<h3>Mes informations</h3><form id="info"><div class="box">
        <label class="field">Pseudo<input name="name" value="${esc(me.name)}" required minlength="2" maxlength="40"></label>
        <label class="field">Ville<input name="city" value="${esc(me.city)}" maxlength="60" placeholder="Votre ville"></label>
        <label class="field">À propos<textarea name="bio" rows="3" maxlength="500" placeholder="Quelques mots sur vous">${esc(me.bio)}</textarea></label>
        <label class="field">Je cherche<select name="seeking">${[['tous', 'Tout le monde'], ['femme', 'Des femmes'], ['homme', 'Des hommes']].map(([v, l]) => `<option value="${v}" ${me.seeking === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label></div>
        <label class="box switch"><span>Sans prise de tête<small>Visible de ceux qui l'ont aussi activé</small></span><input type="checkbox" name="casual" ${me.casual ? 'checked' : ''}></label>
        <button class="btn main">Enregistrer</button></form>`,
      inv: () => `<h3>Mes invitations</h3><div class="box">${(inv || []).map((c) => `<div class="code"><span><b>${esc(c.code)}</b><small class="${c.used_at ? '' : 'ok'}">${c.used_at ? 'Utilisée' : 'Disponible'}</small></span>${c.used_at ? '' : `<button class="btn sm" data-copy="${esc(c.code)}">Copier</button>`}</div>`).join('') || '<p class="mut">Aucune invitation pour le moment.</p>'}</div>
        <button class="btn main full" id="inv">Créer une invitation</button>`,
      ads: () => `<h3>Nouvelle annonce</h3><form id="ad"><div class="box">
        <label class="field">Type<select name="kind"><option value="ad">Publicité (À la une)</option><option value="news">Actualité KISORA</option></select></label>
        <label class="field">Titre<input name="title" required maxlength="60" placeholder="Nom ou titre"></label>
        <label class="field">Texte<input name="body" maxlength="140" placeholder="Une courte phrase"></label>
        <label class="field">Lien (facultatif)<input name="link" type="url" pattern="https://.*" maxlength="300" placeholder="https://..."></label>
        <label class="field">Dernier jour d'affichage (facultatif)<input name="ends_on" type="date" min="${today()}"></label>
        <label class="field">Image (publicité)<input name="file" type="file" accept="image/jpeg,image/png,image/webp"></label></div>
        <button class="btn main">Publier</button></form>
        <h3>Mes annonces</h3><div class="box">${list.map((a) => `<div class="code"><span><b>${esc(a.title)}</b><small>${a.kind === 'ad' ? 'Publicité' : 'Actualité'} · ${!a.active ? 'Masquée' : !live(a) ? 'Expirée' : a.ends_on ? `Jusqu'au ${new Date(a.ends_on).toLocaleDateString('fr-FR')}` : 'Affichée'}</small></span><span class="tools"><button class="btn sm" data-toggle="${a.id}">${a.active ? 'Masquer' : 'Afficher'}</button><button class="btn sm" data-del="${a.id}" aria-label="Supprimer">🗑</button></span></div>`).join('') || '<p class="mut">Aucune annonce.</p>'}</div>
        <p class="mut">Les 3 publicités et les 5 actualités les plus récentes sont affichées.</p>`,
      certif: () => `<div class="cols"><section><h3>Message de paiement</h3><form id="cmsg"><div class="box">
        <label class="field">Envoyé à chaque membre qui demande la certification (montant et numéro de paiement)<textarea name="msg" rows="5" maxlength="500" required>${esc(content.certif_msg || CERT_MSG)}</textarea></label></div>
        <button class="btn main">Enregistrer le message</button></form></section>
        <section><h3>Demandes en attente (${requests.length})</h3>${requests.map((r, i) => `<div class="box req"><b>${esc(r.name)}, ${r.age}</b><small>${r.city ? `${esc(r.city)} · ` : ''}Demande du ${new Date(r.at).toLocaleDateString('fr-FR')} · Geste demandé : ${esc(r.gesture)}</small>
        <div class="pair"><figure><a href="${esc(reqPhotos[i])}" target="_blank" rel="noopener"><span ${bg(reqPhotos[i])}></span></a><figcaption>Photo de profil</figcaption></figure><figure><a href="${esc(reqSelfies[i])}" target="_blank" rel="noopener"><span ${bg(reqSelfies[i])}></span></a><figcaption>Selfie</figcaption></figure></div>
        <button class="btn sm main" data-cert="${i}" data-ok="1">Paiement reçu : certifier</button> <button class="btn sm" data-cert="${i}" data-ok="0">Refuser</button></div>`).join('') || '<p class="mut">Aucune demande.</p>'}</section></div>`,
      team: () => `<div class="cols"><section><h3>Administrateurs adjoints (${team.length}/3)</h3><div class="box">${team.map(person).join('') || '<p class="mut">Aucun adjoint pour le moment.</p>'}</div></section>
        <section><h3>Nommer un membre</h3><form id="find"><div class="box"><label class="field">Pseudo du membre<input name="q" required minlength="2" maxlength="40" placeholder="Tapez un pseudo"></label></div><button class="btn main">Chercher</button></form>
        <div id="found"></div>
        <p class="mut">Les adjoints gèrent le site, les annonces, les signalements et les certifications. Seul vous pouvez nommer ou retirer un admin.</p></section></div>`,
      admin: () => `<h3>Photos de l'accueil</h3><div class="box tiles">${IMAGES.slice(0, 3).map(([k, l]) => tile(k, l)).join('')}${tile('imgban', 'Bannière')}${tile('imghome', "Fond de l'accueil membre")}${tile('imgpublic', 'Fond avant connexion')}${tile('logo', 'Logo du site')}</div>
        <h3>Textes de l'accueil</h3><form id="texts"><div class="box">${group('Slogan', ['title'])}${group('Sous-titre', ['intro'])}${group('Légendes des photos', ['cap1', 'cap2', 'cap3'])}${group('Bannière', ['ban_title', 'ban_text'])}</div><button class="btn main">Publier les textes</button></form>
        <div class="box"><details class="ln"><summary><small>🚩 Signalements</small><span>${reports.length ? `${reports.length} à traiter` : 'Aucun à traiter'}</span></summary>${reports.map((r) => `<div class="report"><b>${esc(r.name)}</b><p>${esc(r.reason)}</p><button class="btn sm" data-r="${r.id}" data-ban="0">Classer</button> <button class="btn sm main" data-r="${r.id}" data-ban="1">Bannir</button></div>`).join('')}</details></div>`,
    };

    shell('account', `<div class="acc"><div class="who"><label class="ava" ${bg(url)}>${url ? '' : esc(me.name[0])}<i>📷</i><input type="file" id="file" accept="image/jpeg,image/png,image/webp" aria-label="Changer ma photo"></label>
      <div><b>${esc(me.name)}${me.certified ? badge : ''}</b><small>${me.city ? `📍 ${esc(me.city)}` : 'Ville non renseignée'}${me.is_owner ? ' · Administrateur principal' : me.is_admin ? ' · Administrateur' : ''}</small></div><button id="out" aria-label="Se déconnecter" title="Se déconnecter">⎋</button></div>
      <div class="seg">${tabs.map(([k, l]) => `<button class="${accTab === k ? 'on' : ''}" data-t="${k}">${l}</button>`).join('')}</div>${panels[accTab]()}</div>`, '<span></span>');

    on('#ask', 'click', async (_, el) => {
      const file = $('#selfie').files[0];
      if (!me.photo) return toast("Ajoutez d'abord une photo de profil");
      if (!file) return toast('Prenez d’abord votre selfie');
      el.disabled = true; toast('Envoi en cours…');
      let blob;
      try { blob = await shrink(file); } catch { el.disabled = false; return toast('Image illisible'); }
      const path = `${me.id}/${crypto.randomUUID()}.jpg`;
      const up = await sb.storage.from('certif').upload(path, blob, { contentType: 'image/jpeg' });
      if (up.error) { el.disabled = false; return toast(up.error.message); }
      const { error } = await sb.rpc('request_certif', { path });
      if (error) { await sb.storage.from('certif').remove([path]); el.disabled = false; return toast(error.message); }
      await loadContent(); await views.account();
      popup('Demande reçue ✅', certMsg());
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
      if (file && file.size) {
        let blob;
        try { blob = await shrink(file); } catch { btn.disabled = false; return toast('Image illisible'); }
        const path = `${crypto.randomUUID()}.jpg`;
        const up = await sb.storage.from('site').upload(path, blob, { contentType: 'image/jpeg', cacheControl: '31536000' });
        if (up.error) { btn.disabled = false; return toast(up.error.message); }
        d.image = sb.storage.from('site').getPublicUrl(path).data.publicUrl;
      }
      const { error } = await sb.from('annonces').insert(d);
      if (error) { btn.disabled = false; return toast(error.message); }
      toast('Annonce publiée'); views.account();
    });
    on('[data-toggle]', 'click', async (_, el) => {
      const a = list.find((x) => String(x.id) === el.dataset.toggle);
      const { error } = await sb.from('annonces').update({ active: !a.active }).eq('id', a.id);
      if (error) return toast(error.message);
      views.account();
    });
    on('[data-del]', 'click', async (_, el) => {
      if (!confirm('Supprimer cette annonce ?')) return;
      const { error } = await sb.from('annonces').delete().eq('id', el.dataset.del);
      if (error) return toast(error.message);
      views.account();
    });
    on('[data-t]', 'click', (_, el) => { accTab = el.dataset.t; views.account(); });
    on('#out', 'click', async () => { await sb.auth.signOut(); me = null; accTab = 'me'; landing(); });
    on('#file', 'change', async (_, el) => {
      if (!el.files[0]) return;
      toast('Envoi en cours…');
      let blob;
      try { blob = await shrink(el.files[0]); } catch { return toast('Image illisible'); }
      const path = `${me.id}/${crypto.randomUUID()}`;
      const up = await sb.storage.from('photos').upload(path, blob, { contentType: 'image/jpeg', cacheControl: '31536000' });
      if (up.error) return toast(up.error.message);
      const { error } = await sb.from('profiles').update({ photo: path }).eq('id', me.id);
      if (error) return toast(error.message);
      views.account();
    });
    on('#info', 'submit', async (e, f) => {
      e.preventDefault();
      const d = Object.fromEntries(new FormData(f)); d.casual = 'casual' in d;
      const { error } = await sb.from('profiles').update(d).eq('id', me.id);
      if (error) return toast(error.message);
      toast('Profil enregistré'); views.account();
    });
    on('#inv', 'click', async () => { await rpc('create_invite'); views.account(); });
    on('[data-copy]', 'click', (_, el) => { navigator.clipboard.writeText(`${location.origin}/?invite=${el.dataset.copy}`); toast('Lien copié'); });
    on('#texts', 'submit', async (e, f) => {
      e.preventDefault();
      await saveContent([...new FormData(f)].map(([key, val]) => ({ key, value: val.trim() })));
      toast('Accueil mis à jour'); views.account();
    });
    on('[data-img]', 'change', async (_, el) => {
      if (!el.files[0]) return;
      toast('Envoi en cours…');
      const isLogo = el.dataset.img === 'logo';
      let blob;
      try { blob = await (isLogo ? trimLogo : shrink)(el.files[0]); } catch { return toast('Image illisible'); }
      const path = `${crypto.randomUUID()}.${isLogo ? 'png' : 'jpg'}`;
      const up = await sb.storage.from('site').upload(path, blob, { contentType: blob.type, cacheControl: '31536000' });
      if (up.error) return toast(up.error.message);
      await saveContent([{ key: el.dataset.img, value: sb.storage.from('site').getPublicUrl(path).data.publicUrl }]);
      toast('Photo remplacée'); views.account();
    });
    on('[data-reset]', 'click', async (_, el) => {
      const { error } = await sb.from('site_content').delete().eq('key', el.dataset.reset);
      if (error) return toast(error.message);
      await loadContent(); views.account();
    });
    on('[data-r]', 'click', async (_, el) => { await rpc('admin_resolve', { report: Number(el.dataset.r), ban: el.dataset.ban === '1' }); views.account(); });
  },
};

const isPC = () => matchMedia('(min-width:1000px) and (hover:hover) and (pointer:fine)').matches;
const convItems = (list, urls, current, certs) => list.map((p, i) => `<button class="card item ${p.id === current ? 'sel' : ''}" data-i="${i}"><span class="av" ${bg(urls[i])}></span><span><b>${esc(p.name)}</b>${certs?.has(p.id) ? badge : ''} ${p.urgent ? '<span class="tag">Urgent</span>' : ''}<br><span class="mut">${esc((p.last || 'Nouveau match, dites bonjour').slice(0, 60))}</span></span></button>`).join('') || '<p class="mut">Aucune conversation pour le moment.</p>';
const openOnClick = (list) => on('[data-i]', 'click', (_, el) => { const p = list[el.dataset.i]; chat(p.id, p.name); });
async function sideList(box, current) {
  const list = await rpc('conversations');
  const [urls, certs] = await Promise.all([Promise.all(list.map((p) => photoUrl(p.photo))), certSet(list)]);
  if (!box.isConnected) return;
  box.innerHTML = `<h2>Messages</h2>${convItems(list, urls, current, certs)}`;
  openOnClick(list);
}


async function chat(id, name) {
  const pc = isPC();
  shell('chats', `${pc ? '<div class="inbox"><aside></aside><section>' : ''}<div class="row"><button class="btn sm" id="back">←</button><h3 style="flex:1" id="peer">${esc(name)}</h3><button class="btn sm" id="rep">Signaler</button><button class="btn sm" id="blk">Bloquer</button></div>
  <div class="chat"></div><form class="send"><input name="t" placeholder="Votre message" maxlength="1000" required autocomplete="off"><button class="btn main">Envoyer</button></form>
  <p class="mut">${free ? 'Sans match : un seul message tant que la personne ne répond pas, 3 par jour.' : 'Sans match, votre premier message coûte 1 jeton.'} N'envoyez jamais d'argent à un membre.</p>${pc ? '</section></div>' : ''}`);
  if (pc) sideList($('.inbox aside'), id);
  const peer = $('#peer');
  certSet([{ id }]).then((c) => { if (c.has(id) && peer.isConnected) peer.insertAdjacentHTML('beforeend', badge); });
  const box = $('.chat');
  let last = '';
  const load = async () => {
    const msgs = await rpc('thread', { other: id });
    const html = msgs.map((m) => `<div class="msg ${m.from_id === me.id ? 'me' : ''}">${m.urgent ? '⚡ ' : ''}${esc(m.body)}</div>`).join('');
    if (html !== last) { box.innerHTML = last = html; box.scrollTop = box.scrollHeight; }
  };
  await load();
  timer = setInterval(load, 5000);
  on('#back', 'click', () => views.chats());
  on('form', 'submit', async (e, f) => {
    e.preventDefault();
    await rpc('send_message', { target: id, txt: f.t.value });
    f.reset(); await reload(); load();
  });
  on('#rep', 'click', async () => { const why = prompt('Motif (ex. : demande d’argent, faux profil, harcèlement, mineur)'); if (why && why.length > 2) { await rpc('report_user', { target: id, why }); toast('Signalement envoyé'); } });
  on('#blk', 'click', async () => { if (confirm(`Bloquer ${name} ?`)) { await rpc('block_user', { target: id }); views.chats(); } });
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
  free = (await sb.rpc('free_mode')).data === true;
  await loadContent();
  const { data: { session } } = await sb.auth.getSession();
  const q = new URLSearchParams(location.search);
  if (!session) return q.get('invite') ? signup() : landing();
  await reload();
  if (!me || me.banned) { await sb.auth.signOut(); toast('Compte suspendu'); return landing(); }
  if (q.get('paiement')) {
    const id = q.get('id');
    const res = id ? await fetch(`/api/verify?id=${encodeURIComponent(id)}`).then((r) => r.json()).catch(() => ({})) : {};
    history.replaceState(null, '', '/');
    toast(res.status === 'paid' ? 'Paiement confirmé, merci !' : 'Paiement non confirmé pour le moment.');
    return views.offers();
  }
  views.home();
}
start();
