# KISORA — « Si tu me donnes un coup... »
Site statique (Cloudflare Pages) + fonctions de paiement + Supabase. Aucune compilation.

## 1. Supabase
1. Créez un projet sur supabase.com.
2. SQL Editor : collez `supabase/schema.sql`, exécutez une fois, **notez le code KIS-... affiché** (votre invitation).
3. Project Settings > API : copiez l'URL, la clé `anon` et la clé `service_role`.
4. Mettez l'URL et la clé `anon` dans `public/config.js`.

## 2. GitHub
Créez un dépôt privé et envoyez-y le contenu de ce dossier (le dossier `functions` doit être à la racine).

## 3. Cloudflare Pages
1. Workers & Pages > Create > Pages > Connect to Git.
2. Framework : None. Build command : vide. Output directory : `public`.
3. Settings > Variables and Secrets :
   - `SUPABASE_URL`
   - `SUPABASE_SERVICE_KEY` (secret, clé service_role)
   - `FEDAPAY_SECRET_KEY` (secret)
   - `FEDAPAY_ENV` = `sandbox` (puis `live`)
4. Redéployez.
5. Dans Supabase > Authentication > URL Configuration, mettez l'adresse du site en « Site URL ».

## 4. FedaPay (Mobile Money)
1. Créez un compte sur fedapay.com et prenez la clé secrète **sandbox**.
2. Webhooks : URL `https://VOTRE-SITE/api/webhook`, événement `transaction.approved`.
3. Testez un paiement en sandbox avant de passer en `live`.

## 5. Devenir administrateur
Inscrivez-vous avec votre code, puis dans SQL Editor :
    update public.profiles set is_admin = true where id = (select id from auth.users where email = 'vous@exemple.com');
L'admin crée des invitations sans limite.

## Réglages
- Prix : table `products` ; pensez aussi à `PLANS` dans `public/app.js` (affichage).
- E-mails : configurez un SMTP dans Supabase avant le lancement (l'envoi par défaut est très limité).

## Avant d'ouvrir au public
- Faire relire les conditions, ajouter vos mentions légales et contact.
- Déclarer le traitement des données auprès de l'APDP (Bénin).
- Modérer : photos, signalements, demandes d'argent.
- Les abonnements ne se renouvellent pas tout seuls.
