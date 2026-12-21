const app = document.getElementById('app');
const cfg = window.KISORA;
const sb = window.supabase && window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const $ = (s) => app.querySelector(s);
const on = (s, ev, fn) => app.querySelectorAll(s).forEach((el) => el.addEventListener(ev, (e) => fn(e, el)));
const fcfa = (n) => n.toLocaleString('fr-FR') + ' FCFA';
let me = null, timer = null, free = false;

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
const IMAGES = [['img1', 'Photo 1'], ['img2', 'Photo 2'], ['img3', 'Photo 3'], ['imgban', 'Bannière']];
let content = {};
const txt = (k) => esc(content[k] || TEXTS.find((t) => t[0] === k)[2]);
const pic = (k, v) => (content[k]?.startsWith(`${cfg.SUPABASE_URL}/storage/v1/object/public/site/`) ? `style="${v}:url('${esc(content[k])}')"` : '');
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
  const k = Math.min(1, 1200 / Math.max(img.width, img.height));
  const c = document.createElement('canvas');
  c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.82));
}

function landing() {
  const shot = (n) => `<figure class="shot s${n}" ${pic('img' + n, '--img')}><div></div><figcaption>${txt('cap' + n)}</figcaption></figure>`;
  app.innerHTML = `<div class="top"><span class="logo">KISORA</span><button class="btn sm" id="in">Se connecter</button></div>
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
  app.innerHTML = `<button class="btn sm" id="back">← Retour</button><h2 class="center">Bon retour</h2>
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
  app.innerHTML = `<button class="btn sm" id="back">← Retour</button><h2 class="center">Votre invitation</h2>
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
const TABS = [['discover', 'Découvrir'], ['likes', 'Admirateurs'], ['chats', 'Messages'], ['offers', 'Offres'], ['account', 'Profil']];
const ICONS = { discover: '🔥', likes: '💖', chats: '💬', offers: '💎', account: '👤' };
function shell(tab, html, head) {
  clearInterval(timer);
  app.innerHTML = `${head || `<div class="top"><span class="logo">KISORA</span><span class="mut">${free ? 'Accès gratuit' : `${me.tokens} jeton(s) · ${tier() ? tier().toUpperCase() : 'sans abonnement'}`}</span></div>`}${html}
  <nav>${TABS.filter(([id]) => !free || id !== 'offers').map(([id, l]) => `<button data-tab="${id}" class="${id === tab ? 'on' : ''}"><i>${ICONS[id]}</i>${l}</button>`).join('')}</nav>`;
  on('[data-tab]', 'click', (_, el) => views[el.dataset.tab]());
}
async function reload() {
  const { data: { user } } = await sb.auth.getUser();
  const { data } = await sb.from('profiles').select('*').eq('id', user.id).single();
  me = data;
}

const views = {
  async discover() {
    if (!tier()) return views.offers();
    let list = await rpc('discover');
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
      <header class="hello"><span class="av" ${bg(mine)}></span><span><small>${hello} ${esc(me.name)} 👋</small><b>${hour >= 18 ? 'Qui vous plaira ce soir ?' : "Qui vous plaira aujourd'hui ?"}</b></span><em>${free ? '✨ Gratuit' : `⚡ ${me.tokens}`}</em></header>
      <div class="chips"><button class="${cityOnly ? '' : 'on'}" data-f="0">Tous</button><button class="${cityOnly ? 'on' : ''}" data-f="1">📍 Ma ville</button></div>`;
      const body = !p
        ? `<div class="empty"><div>💞</div><h3>Plus de profils pour le moment</h3><p class="mut">Invitez vos proches pour agrandir le cercle.</p><button class="btn main" id="more">Inviter quelqu'un</button></div>`
        : `<div class="float"><article class="hcard" ${bg(url)}>${url ? '' : `<span class="letter">${esc(p.name[0])}</span>`}
        <div class="info"><h2>${esc(p.name)}, ${p.age}</h2>${p.city ? `<small>📍 ${esc(p.city)}</small>` : ''}<p>${esc(p.bio)}</p>
        ${p.ultra && !free ? '<span class="tag">Ultra</span>' : ''}${p.casual ? '<span class="tag">✨ Sans prise de tête</span>' : ''}</div></article></div>
        <div class="rounds"><button id="no" aria-label="Passer">✕</button><button id="yes" class="love" aria-label="Coup de cœur">♥</button><button id="urg" aria-label="Message urgent">⚡</button></div>
        ${soon.length ? `<h4>À découvrir ensuite</h4><div class="soon">${soon.map((x, k) => `<button data-s="${x.id}"><span ${bg(urls[k])}>${urls[k] ? '' : esc(x.name[0])}</span>${esc(x.name)}</button>`).join('')}</div>` : ''}`;
      shell('discover', body, head);
      on('[data-f]', 'click', (_, el) => {
        if (el.dataset.f === '1' && !city(me.city)) return toast('Ajoutez votre ville dans Profil');
        cityOnly = el.dataset.f === '1'; next();
      });
      on('#more', 'click', () => views.account());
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
    const urls = await Promise.all(list.map((p) => photoUrl(p.photo)));
    shell('likes', `<h2>Ils vous ont aimé</h2>${list.map((p, i) => `<div class="card item"><span class="av" ${bg(urls[i])}></span><span style="flex:1">${esc(p.name)}, ${p.age} · ${esc(p.city)}</span><button class="btn sm main" data-like="${p.id}">♥</button></div>`).join('') || '<p class="mut">Personne pour le moment.</p>'}`);
    on('[data-like]', 'click', async (_, el) => { await rpc('swipe', { target: el.dataset.like, is_like: true }); toast("C'est un match !"); views.chats(); });
  },

  async chats() {
    const list = await rpc('conversations');
    const urls = await Promise.all(list.map((p) => photoUrl(p.photo)));
    shell('chats', `<h2>Messages</h2>${list.map((p, i) => `<button class="card item" data-i="${i}"><span class="av" ${bg(urls[i])}></span><span><b>${esc(p.name)}</b> ${p.urgent ? '<span class="tag">Urgent</span>' : ''}<br><span class="mut">${esc((p.last || 'Nouveau match, dites bonjour').slice(0, 60))}</span></span></button>`).join('') || '<p class="mut">Aucune conversation pour le moment.</p>'}`);
    on('[data-i]', 'click', (_, el) => { const p = list[el.dataset.i]; chat(p.id, p.name); });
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
    shell('account', `<h2>Mon profil</h2><div class="row"><span class="av" ${bg(url)}></span><label>Changer la photo (3 Mo max)<input type="file" id="file" accept="image/jpeg,image/png,image/webp"></label></div>
    <form><label>Pseudo<input name="name" value="${esc(me.name)}" required minlength="2" maxlength="40"></label>
    <label>Ville<input name="city" value="${esc(me.city)}" maxlength="60"></label>
    <label>À propos<textarea name="bio" rows="3" maxlength="500">${esc(me.bio)}</textarea></label>
    <label>Je cherche<select name="seeking">${[['tous', 'Tout le monde'], ['femme', 'Des femmes'], ['homme', 'Des hommes']].map(([v, l]) => `<option value="${v}" ${me.seeking === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
    <label class="check"><input type="checkbox" name="casual" ${me.casual ? 'checked' : ''}> Ouvert(e) à une rencontre sans prise de tête (visible seulement des Premium/Ultra qui l'ont aussi activé)</label>
    <button class="btn main">Enregistrer</button></form>
    <h2>Mes invitations</h2>${(inv || []).map((c) => `<p>${esc(c.code)} <span class="mut">${c.used_at ? 'utilisée' : 'disponible'}</span> ${c.used_at ? '' : `<button class="btn sm" data-copy="${esc(c.code)}">Copier le lien</button>`}</p>`).join('')}
    <div class="row"><button class="btn" id="inv">Créer une invitation</button></div>
    ${me.is_admin ? `<h2>Page d'accueil (admin)</h2>
    ${IMAGES.map(([k, l]) => `<div class="card edit"><b>${l}</b>${content[k] ? `<img src="${esc(content[k])}" alt="">` : '<p class="mut">Image par défaut</p>'}<label>Choisir une nouvelle image<input type="file" data-img="${k}" accept="image/jpeg,image/png,image/webp"></label>${content[k] ? `<button class="btn sm" data-reset="${k}">Retirer</button>` : ''}</div>`).join('')}
    <form id="texts">${TEXTS.map(([k, l, d]) => `<label>${l}<input name="${k}" maxlength="200" value="${esc(content[k] || d)}"></label>`).join('')}<button class="btn main">Publier les textes</button></form>` : ''}
    ${me.is_admin ? `<h2>Signalements (admin)</h2>${reports.map((r) => `<div class="card"><b>${esc(r.name)}</b><p>${esc(r.reason)}</p><button class="btn sm" data-r="${r.id}" data-ban="0">Classer</button> <button class="btn sm main" data-r="${r.id}" data-ban="1">Bannir</button></div>`).join('') || '<p class="mut">Rien à traiter.</p>'}` : ''}
    <div class="row"><button class="btn" id="out">Se déconnecter</button></div>`);
    on('#texts', 'submit', async (e, f) => {
      e.preventDefault();
      await saveContent([...new FormData(f)].map(([key, value]) => ({ key, value: value.trim() })));
      toast('Accueil mis à jour');
    });
    on('[data-img]', 'change', async (_, el) => {
      if (!el.files[0]) return;
      toast('Envoi en cours…');
      let blob;
      try { blob = await shrink(el.files[0]); } catch { return toast('Image illisible'); }
      const path = `${crypto.randomUUID()}.jpg`;
      const up = await sb.storage.from('site').upload(path, blob, { contentType: 'image/jpeg' });
      if (up.error) return toast(up.error.message);
      await saveContent([{ key: el.dataset.img, value: sb.storage.from('site').getPublicUrl(path).data.publicUrl }]);
      toast('Photo remplacée'); views.account();
    });
    on('[data-reset]', 'click', async (_, el) => {
      const { error } = await sb.from('site_content').delete().eq('key', el.dataset.reset);
      if (error) return toast(error.message);
      await loadContent(); views.account();
    });
    on('form:not(#texts)', 'submit', async (e, f) => {
      e.preventDefault();
      const d = Object.fromEntries(new FormData(f)); d.casual = 'casual' in d;
      const { error } = await sb.from('profiles').update(d).eq('id', me.id);
      toast(error ? error.message : 'Profil enregistré');
    });
    on('#file', 'change', async (_, el) => {
      const file = el.files[0]; if (!file) return;
      const path = `${me.id}/${crypto.randomUUID()}`;
      const up = await sb.storage.from('photos').upload(path, file, { contentType: file.type });
      if (up.error) return toast(up.error.message);
      await sb.from('profiles').update({ photo: path }).eq('id', me.id);
      views.account();
    });
    on('#inv', 'click', async () => { await rpc('create_invite'); views.account(); });
    on('[data-copy]', 'click', (_, el) => { navigator.clipboard.writeText(`${location.origin}/?invite=${el.dataset.copy}`); toast('Lien copié'); });
    on('[data-r]', 'click', async (_, el) => { await rpc('admin_resolve', { report: Number(el.dataset.r), ban: el.dataset.ban === '1' }); views.account(); });
    on('#out', 'click', async () => { await sb.auth.signOut(); me = null; landing(); });
  },
};

async function chat(id, name) {
  shell('chats', `<div class="row"><button class="btn sm" id="back">←</button><h3 style="flex:1">${esc(name)}</h3><button class="btn sm" id="rep">Signaler</button><button class="btn sm" id="blk">Bloquer</button></div>
  <div class="chat"></div><form class="send"><input name="t" placeholder="Votre message" maxlength="1000" required autocomplete="off"><button class="btn main">Envoyer</button></form>
  <p class="mut">${free ? 'Sans match : un seul message tant que la personne ne répond pas, 3 par jour.' : 'Sans match, votre premier message coûte 1 jeton.'} N'envoyez jamais d'argent à un membre.</p>`);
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
  views.discover();
}
start();