// Bouton flottant « Installer l'app » : Android et iPhone uniquement
(() => {
  const ua = navigator.userAgent, android = /Android/i.test(ua), iphone = /iPhone|iPod/i.test(ua);
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  if (!(android || iphone) || standalone) return;

  const KEY = 'kisora-installee';
  const store = (v) => { try { if (v) localStorage.setItem(KEY, '1'); else localStorage.removeItem(KEY); } catch {} };
  let done = false, prompt = null;
  try { done = localStorage.getItem(KEY) === '1'; } catch {}

  const btn = document.createElement('button');
  btn.type = 'button'; btn.id = 'install'; btn.innerHTML = `${ic('download')} Installer l'app`;
  const show = (on) => { btn.hidden = !on; document.body.classList.toggle('can-install', on); };
  const finish = () => { done = true; store(true); show(false); document.getElementById('how')?.remove(); };
  document.body.appendChild(btn);
  show(!done);

  // Android ne propose l'installation que si l'application n'est pas installée
  addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); prompt = e; done = false; store(false); show(true); });
  addEventListener('appinstalled', finish);

  // iPhone (ou navigateur sans installation directe) : on explique les étapes
  function guide() {
    show(false);
    const box = document.createElement('div');
    box.id = 'how';
    box.innerHTML = `<div><b>Installer KISORA</b><ol>${iphone
      ? `<li>Touchez le bouton <b>Partager</b> ${ic('share')}</li>` + '<li>Choisissez <b>Sur l\'écran d\'accueil</b></li><li>Touchez <b>Ajouter</b></li>'
      : '<li>Ouvrez ce site dans <b>Chrome</b></li><li>Touchez le menu <b>' + ic('more') + '</b></li><li>Choisissez <b>Installer l\'application</b> ou <b>Ajouter à l\'écran d\'accueil</b></li>'}</ol>
      <button type="button" class="ok">C'est installé</button><button type="button" class="later">Plus tard</button></div>`;
    document.body.appendChild(box);
    box.querySelector('.ok').onclick = finish;
    box.querySelector('.later').onclick = () => { box.remove(); show(true); };
  }

  btn.onclick = async () => {
    if (!prompt) return guide();
    const p = prompt; prompt = null;
    show(false);
    p.prompt();
    const { outcome } = await p.userChoice;
    if (outcome === 'accepted') finish(); else show(true);
  };
})();

// Application installée : animation de bienvenue, puis présentation au tout premier lancement
(() => {
  const box = document.getElementById('welcome');
  if (!box) return;
  if (!(matchMedia('(display-mode: standalone)').matches || navigator.standalone === true)) return box.remove();
  const heart = ic('heart');
  [[8, 26, 0], [24, 16, 0.6], [43, 20, 1.1], [62, 30, 0.3], [78, 18, 1.4], [90, 24, 0.8]].forEach(([x, size, delay]) => {
    const h = document.createElement('span'); h.innerHTML = heart;
    h.style.cssText = `--x:${x}%;--s:${size}px;--d:${delay}s`;
    box.appendChild(h);
  });
  const born = Date.now();
  let gone = false;
  function intro() {
    try { if (localStorage.getItem('kisora-intro')) return; } catch { return; }
    const slides = [['flame', 'Découvrir', 'Parcourez les profils près de chez vous.'], ['heart', 'Matcher', 'Un coup de cœur partagé, et c\'est un match.'], ['message', 'Discuter', 'Faites connaissance, à votre rythme et avec respect.']];
    let n = 0, x = null;
    const el = document.createElement('div'); el.id = 'intro'; el.setAttribute('role', 'dialog');
    const end = () => { try { localStorage.setItem('kisora-intro', '1'); } catch {} el.remove(); };
    const draw = () => {
      const [icon, title, text] = slides[n];
      el.innerHTML = `<button class="link skip">Passer</button><div class="slide"><span>${ic(icon)}</span><h2>${title}</h2><p>${text}</p></div>
        <div class="dots">${slides.map((_, i) => `<i class="${i === n ? 'on' : ''}"></i>`).join('')}</div><button class="btn main go">${n === slides.length - 1 ? 'Commencer' : 'Suivant'}</button>`;
      el.querySelector('.skip').onclick = end;
      el.querySelector('.go').onclick = () => move(1);
    };
    const move = (d) => { if (n + d >= slides.length) return end(); n = Math.max(0, n + d); draw(); };
    el.addEventListener('touchstart', (e) => { x = e.touches[0].clientX; }, { passive: true });
    el.addEventListener('touchend', (e) => { const dx = e.changedTouches[0].clientX - x; if (Math.abs(dx) > 60) move(dx < 0 ? 1 : -1); }, { passive: true });
    draw(); document.body.appendChild(el);
  }
  function close() {
    if (gone) return;
    gone = true;
    try { sessionStorage.setItem('kisora-vu', '1'); } catch {}
    intro();
    box.classList.add('out');
    setTimeout(() => box.remove(), 450);
  }
  box.onclick = close;
  // au moins 2 secondes, puis dès que la page est prête (7 secondes au plus)
  const wait = () => {
    if (gone) return;
    const t = Date.now() - born;
    if ((t >= 2000 && !document.getElementById('boot')) || t >= 7000) return close();
    setTimeout(wait, 150);
  };
  wait();
})();
