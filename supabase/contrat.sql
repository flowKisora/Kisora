-- KISORA : contrat à accepter avant d'accéder à son compte.
-- À exécuter une fois dans Supabase (SQL Editor > New query > Run).
-- Peut être relancé sans risque : votre texte et les réponses déjà enregistrées sont conservés.

create table if not exists public.contract (
  id boolean primary key default true check (id),
  version int not null default 1,
  body text not null,
  updated_at timestamptz not null default now()
);
-- Historique des réponses : qui a répondu quoi, à quelle version, et quand.
create table if not exists public.contract_answers (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles on delete cascade,
  version int not null,
  accepted boolean not null,
  at timestamptz not null default now()
);
create index if not exists contract_answers_user on public.contract_answers(user_id, version, id desc);
-- Le texte de chaque version publiée est conservé (preuve de ce qui a été accepté).
create table if not exists public.contract_versions (
  version int primary key,
  body text not null,
  at timestamptz not null default now()
);
alter table public.contract enable row level security;
alter table public.contract_answers enable row level security;
alter table public.contract_versions enable row level security;
revoke all on public.contract, public.contract_answers, public.contract_versions from anon, authenticated;

insert into public.contract(body) values (
$contrat$En créant un compte KISORA, vous vous engagez à respecter les règles suivantes.

1. ÂGE ET COMPTE
J'ai au moins 18 ans. Les informations et les photos de mon profil sont les miennes et sont vraies. Je n'ai qu'un seul compte et je garde mon mot de passe secret.

2. RESPECT
Je traite les autres membres avec respect. Le harcèlement, les insultes, les menaces, la discrimination et le chantage sont interdits. Un refus doit être respecté.

3. ARGENT ET SERVICES SEXUELS
Je ne demande et ne propose jamais d'argent ni d'avantage contre un rendez-vous ou un acte sexuel. Le proxénétisme et les arnaques sont interdits. Aucune demande d'argent entre membres n'est autorisée. Les paiements à KISORA (certification, VIP, noms des messages anonymes) ne se font qu'aux coordonnées communiquées par KISORA dans l'application.

4. PHOTOS ET CONTENUS
Je ne publie et n'envoie aucune photo à caractère sexuel, ni la photo d'une autre personne sans son accord. Je ne diffuse pas hors de KISORA les messages ou les photos d'un membre sans son consentement. KISORA peut supprimer un contenu contraire à ce contrat.

5. MESSAGES ANONYMES
Le destinataire d'un message anonyme ne voit pas mon nom au départ, mais KISORA le connaît. Le destinataire peut demander, contre paiement, à connaître le nom des personnes qui lui ont écrit. En envoyant un tel message, je l'accepte.

6. DONNÉES PERSONNELLES
KISORA enregistre les informations nécessaires au service (e-mail, téléphone facultatif, profil, photos, messages, paiements, demandes d'assistance). L'administration peut consulter les informations d'inscription et les contenus signalés. Je peux demander à consulter ou à supprimer mes données auprès de l'assistance.

7. SÉCURITÉ ET RESPONSABILITÉ
KISORA met les membres en relation mais ne garantit ni leur identité ni leur comportement, y compris pour les profils certifiés. Je reste prudent : premier rendez-vous dans un lieu public, un proche prévenu, jamais d'envoi d'argent.

8. SANCTIONS
Un manquement à ce contrat peut entraîner la suppression de contenus ou le bannissement, sans remboursement. Les autorités peuvent être saisies.

9. MODIFICATIONS
Si ce contrat change, il me sera de nouveau demandé de l'accepter.$contrat$)
on conflict do nothing;
insert into public.contract_versions(version, body) select version, body from public.contract on conflict do nothing;

create or replace function public.contract_status() returns jsonb language sql stable security definer set search_path = public as
$$ select jsonb_build_object('version', c.version, 'body', c.body,
     'accepted_at', (select a.at from (select accepted, at from contract_answers where user_id = me_ok() and version = c.version order by id desc limit 1) a where a.accepted))
   from contract c $$;

create or replace function public.contract_answer(v int, accept boolean) returns void language plpgsql security definer set search_path = public as $$
declare me uuid := me_ok();
begin
  if v is distinct from (select version from contract) then raise exception 'Le contrat vient d''être mis à jour : relisez-le'; end if;
  insert into contract_answers(user_id, version, accepted) values (me, v, accept);
end $$;

create or replace function public.owner_contract() returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not is_owner() then raise exception 'Accès refusé'; end if;
  return (with last as (select distinct on (a.user_id) a.user_id, a.accepted, a.at from contract_answers a, contract c
                        where a.version = c.version order by a.user_id, a.id desc)
    select jsonb_build_object('version', c.version, 'body', c.body,
      'accepted', (select count(*) from last where accepted),
      'refused', coalesce((select jsonb_agg(jsonb_build_object('name', p.name, 'at', l.at) order by l.at desc)
                  from last l join profiles p on p.id = l.user_id where not l.accepted), '[]'::jsonb))
    from contract c);
end $$;

-- Un texte modifié devient une nouvelle version : chaque membre devra l'accepter à nouveau.
create or replace function public.owner_contract_save(txt text) returns void language plpgsql security definer set search_path = public as $$
declare t text := btrim(coalesce(txt, ''));
begin
  if not is_owner() then raise exception 'Accès refusé'; end if;
  if char_length(t) < 50 or char_length(t) > 20000 then raise exception 'Le contrat doit contenir entre 50 et 20 000 caractères'; end if;
  if t = (select body from contract) then return; end if;
  update contract set body = t, version = version + 1, updated_at = now() where id;
  insert into contract_versions(version, body) select version, body from contract;
end $$;

revoke all on function public.contract_status(), public.contract_answer(int,boolean), public.owner_contract(), public.owner_contract_save(text) from public, anon, authenticated;
grant execute on function public.contract_status(), public.contract_answer(int,boolean), public.owner_contract(), public.owner_contract_save(text) to authenticated;
notify pgrst, 'reload schema';
