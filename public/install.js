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