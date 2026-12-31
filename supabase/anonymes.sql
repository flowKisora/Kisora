-- KISORA : messages anonymes.
-- À exécuter une fois dans Supabase (SQL Editor > New query > Run), après interrupteurs.sql.
-- Peut être relancé sans risque : les messages et vos réglages sont conservés.
--
-- Qui voit quoi : le destinataire ne reçoit jamais l'identité de l'expéditeur, sauf pour les messages
-- débloqués par l'administrateur principal. Aucune table n'est lisible directement depuis le site.

create table if not exists public.anon_links (
  user_id uuid primary key references public.profiles on delete cascade,
  code text not null unique,
  open boolean not null default true
);
-- Ancien code (lien déjà partagé avant les liens avec pseudo)
alter table public.anon_links add column if not exists alias text;
-- Toute adresse déjà attribuée reste réservée : un ancien lien ne mènera jamais à une autre personne.
create table if not exists public.anon_slugs (
  slug text primary key,
  user_id uuid references public.profiles on delete set null
);
alter table public.anon_slugs enable row level security;
revoke all on public.anon_slugs from anon, authenticated;
create table if not exists public.anon_messages (
  id bigint generated always as identity primary key,
  to_id uuid not null references public.profiles on delete cascade,
  from_id uuid references public.profiles on delete set null,
  body text not null check (char_length(body) between 2 and 500),
  created_at timestamptz not null default now(),
  seen boolean not null default false,
  hidden boolean not null default false,
  reported boolean not null default false,
  revealed boolean not null default false
);
create index if not exists anon_messages_to on public.anon_messages(to_id, created_at desc);
create index if not exists anon_messages_from on public.anon_messages(from_id, created_at desc);
create table if not exists public.anon_access (
  user_id uuid primary key references public.profiles on delete cascade,
  status text not null default 'pending' check (status in ('pending','refused','granted')),
  asked_at timestamptz not null default now()
);
-- Blocages propres à l'anonymat : le destinataire ne peut pas les lire (sinon il saurait qui c'est).
create table if not exists public.anon_blocks (
  to_id uuid references public.profiles on delete cascade,
  from_id uuid references public.profiles on delete cascade,
  primary key (to_id, from_id)
);
create table if not exists public.anon_config (id boolean primary key default true check (id), msg text not null);
insert into public.anon_config(msg) values
  ('Connaître les noms est payant. L''équipe KISORA vous communiquera le montant et le numéro de paiement.')
on conflict do nothing;

alter table public.anon_links enable row level security;
alter table public.anon_messages enable row level security;
alter table public.anon_access enable row level security;
alter table public.anon_blocks enable row level security;
alter table public.anon_config enable row level security;
revoke all on public.anon_links, public.anon_messages, public.anon_access, public.anon_blocks, public.anon_config from anon, authenticated;

insert into public.flags(key, active) values ('anonymous', true) on conflict (key) do nothing;

-- ---------- Adresse du lien : le pseudo (kisora.online/awa) ----------
create or replace function public.anon_new_slug(uid uuid) returns text language plpgsql security definer set search_path = public as $$
declare base text; s text; n int := 1;
begin
  select lower(name) into base from profiles where id = uid;
  base := replace(replace(coalesce(base, ''), 'œ', 'oe'), 'æ', 'ae');
  base := translate(base, 'àáâãäåçèéêëìíîïñòóôõöùúûüýÿ', 'aaaaaaceeeeiiiinooooouuuuyy');
  base := btrim(left(regexp_replace(base, '[^a-z0-9]+', '-', 'g'), 24), '-');
  if char_length(base) < 2 then base := 'membre'; end if;
  s := base;
  loop
    -- noms réservés aux pages du site
    if s not in ('api','cgu','img','index','sw','config','app','icons','install','style','logo','manifest','admin','assets','kisora','membre')
       and not exists(select 1 from anon_links where code = s or alias = s) then
      insert into anon_slugs values (s, uid) on conflict do nothing;
      if found then return s; end if;
    end if;
    n := n + 1; s := base || n;
  end loop;
end $$;
revoke all on function public.anon_new_slug(uuid) from public, anon, authenticated;

-- Liens créés avant ce changement : ils reçoivent le pseudo, l'ancien reste valable
do $$
declare r record;
begin
  for r in select user_id, code from anon_links l where not exists(select 1 from anon_slugs where slug = l.code) loop
    update anon_links set alias = r.code, code = anon_new_slug(r.user_id) where user_id = r.user_id;
  end loop;
end $$;

-- ---------- Visiteur et expéditeur ----------
-- Lisible avant inscription : seulement le pseudo, et seulement si le lien est ouvert.
create or replace function public.anon_target(c text) returns text language sql stable security definer set search_path = public as
$$ select p.name from anon_links l join profiles p on p.id = l.user_id
    where (l.code = lower(c) or l.alias = lower(c)) and l.open and not p.banned and flag_on('anonymous') $$;

create or replace function public.anon_send(c text, txt text) returns void language plpgsql security definer set search_path = public as $$
declare me uuid := me_ok(); target uuid; t text := btrim(coalesce(txt, ''));
begin
  if not flag_on('anonymous') then raise exception 'Les messages anonymes sont désactivés pour le moment'; end if;
  if is_owner() then raise exception 'Le compte de gestion n''envoie pas de message anonyme'; end if;
  select l.user_id into target from anon_links l join profiles p on p.id = l.user_id where (l.code = lower(c) or l.alias = lower(c)) and l.open and not p.banned;
  if target is null then raise exception 'Ce lien n''est plus actif'; end if;
  if target = me then raise exception 'C''est votre propre lien'; end if;
  if char_length(t) < 2 or char_length(t) > 500 then raise exception 'Écrivez entre 2 et 500 caractères'; end if;
  if blocked(me, target) or exists(select 1 from anon_blocks where to_id = target and from_id = me) then raise exception 'Message impossible à envoyer'; end if;
  perform 1 from profiles where id = me for update;
  if (select count(*) from anon_messages where from_id = me and to_id = target and created_at > now() - interval '1 day') >= 3
     or (select count(*) from anon_messages where from_id = me and created_at > now() - interval '1 day') >= 15 then
    raise exception 'Limite atteinte : réessayez demain'; end if;
  insert into anon_messages(from_id, to_id, body) values (me, target, t);
  begin perform notify_users(array[target]); exception when others then null; end;
end $$;

-- ---------- Destinataire ----------
create or replace function public.anon_make_link(renew boolean default false) returns text language plpgsql security definer set search_path = public as $$
declare me uuid := me_ok(); c text;
begin
  if not flag_on('anonymous') then raise exception 'Les messages anonymes sont désactivés pour le moment'; end if;
  if is_owner() then raise exception 'Réservé aux membres'; end if;
  select code into c from anon_links where user_id = me;
  if c is not null and not coalesce(renew, false) then return c; end if;
  c := anon_new_slug(me);
  insert into anon_links(user_id, code) values (me, c) on conflict (user_id) do update set code = excluded.code, alias = null, open = true;
  return c;
end $$;

create or replace function public.anon_set_open(v boolean) returns void language plpgsql security definer set search_path = public as $$
declare me uuid := me_ok();
begin update anon_links set open = v where user_id = me; end $$;

create or replace function public.anon_unread() returns int language sql stable security definer set search_path = public as
$$ select count(*)::int from anon_messages where to_id = me_ok() and not seen and not hidden $$;

create or replace function public.anon_mine() returns jsonb language plpgsql security definer set search_path = public as $$
declare me uuid := me_ok(); r jsonb;
begin
  select jsonb_build_object(
    'code', (select code from anon_links where user_id = me),
    'open', coalesce((select open from anon_links where user_id = me), true),
    'access', (select status from anon_access where user_id = me),
    'pay_message', (select msg from anon_config),
    'hidden_names', (select count(*) from anon_messages where to_id = me and not hidden and not revealed),
    'messages', coalesce((select jsonb_agg(x.j order by x.id desc) from (
        select m.id, jsonb_build_object('id', m.id, 'body', m.body, 'at', m.created_at, 'new', not m.seen, 'reported', m.reported,
          'revealed', m.revealed,
          -- le nom ne quitte la base que pour un message débloqué
          'from_name', case when m.revealed then p.name end, 'from_city', case when m.revealed then p.city end) j
        from anon_messages m left join profiles p on p.id = m.from_id
        where m.to_id = me and not m.hidden order by m.id desc limit 100) x), '[]'::jsonb)
  ) into r;
  update anon_messages set seen = true where to_id = me and not seen;
  return r;
end $$;

-- action : delete (masquer), report (signaler), block (ne plus rien recevoir de cette personne)
create or replace function public.anon_act(msg bigint, action text) returns void language plpgsql security definer set search_path = public as $$
declare me uuid := me_ok(); m anon_messages;
begin
  select * into m from anon_messages where id = msg and to_id = me;
  if m.id is null then raise exception 'Message introuvable'; end if;
  if action = 'delete' then update anon_messages set hidden = true where id = msg;
  elsif action = 'report' then update anon_messages set reported = true where id = msg;
  elsif action = 'block' then
    if m.from_id is not null then insert into anon_blocks values (me, m.from_id) on conflict do nothing; end if;
    update anon_messages set hidden = true where id = msg;
  else raise exception 'Action inconnue'; end if;
end $$;

create or replace function public.anon_ask() returns void language plpgsql security definer set search_path = public as $$
declare me uuid := me_ok();
begin
  if not flag_on('anonymous') then raise exception 'Les messages anonymes sont désactivés pour le moment'; end if;
  if not exists(select 1 from anon_messages where to_id = me and not hidden and not revealed) then
    raise exception 'Aucun nom à débloquer'; end if;
  if exists(select 1 from anon_access where user_id = me and status = 'pending') then raise exception 'Demande déjà en attente'; end if;
  insert into anon_access(user_id) values (me) on conflict (user_id) do update set status = 'pending', asked_at = now();
end $$;

-- ---------- Administrateur principal uniquement ----------
create or replace function public.owner_anon() returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not is_owner() then raise exception 'Accès refusé'; end if;
  return jsonb_build_object(
    'pay_message', (select msg from anon_config),
    'requests', coalesce((select jsonb_agg(jsonb_build_object('user_id', p.id, 'name', p.name, 'city', p.city, 'at', a.asked_at,
        'count', (select count(*) from anon_messages m where m.to_id = p.id and not m.revealed and m.created_at <= a.asked_at)) order by a.asked_at)
      from anon_access a join profiles p on p.id = a.user_id where a.status = 'pending' and not p.banned), '[]'::jsonb),
    'messages', coalesce((select jsonb_agg(x.j order by x.reported desc, x.id desc) from (
        select m.id, m.reported, jsonb_build_object('id', m.id, 'body', m.body, 'at', m.created_at, 'reported', m.reported,
          'hidden', m.hidden, 'revealed', m.revealed, 'from_name', f.name, 'to_name', t.name) j
        from anon_messages m join profiles t on t.id = m.to_id left join profiles f on f.id = m.from_id
        order by m.reported desc, m.id desc limit 150) x), '[]'::jsonb));
end $$;

-- Paiement reçu : les noms des messages arrivés jusqu'à la demande deviennent visibles.
create or replace function public.owner_anon_grant(target uuid, accept boolean) returns void language plpgsql security definer set search_path = public as $$
declare a anon_access;
begin
  if not is_owner() then raise exception 'Accès refusé'; end if;
  select * into a from anon_access where user_id = target and status = 'pending' for update;
  if a.user_id is null then raise exception 'Demande déjà traitée'; end if;
  if accept then
    update anon_messages set revealed = true where to_id = target and created_at <= a.asked_at;
    update anon_access set status = 'granted' where user_id = target;
    begin perform notify_users(array[target]); exception when others then null; end;
  else
    update anon_access set status = 'refused' where user_id = target;
  end if;
end $$;

create or replace function public.owner_anon_message(txt text) returns void language plpgsql security definer set search_path = public as $$
begin
  if not is_owner() then raise exception 'Accès refusé'; end if;
  update anon_config set msg = left(btrim(txt), 500) where btrim(txt) <> '';
end $$;

create or replace function public.owner_anon_delete(msg bigint) returns void language plpgsql security definer set search_path = public as $$
begin
  if not is_owner() then raise exception 'Accès refusé'; end if;
  delete from anon_messages where id = msg;
end $$;

revoke all on function public.anon_target(text), public.anon_send(text,text), public.anon_make_link(boolean), public.anon_set_open(boolean),
  public.anon_unread(), public.anon_mine(), public.anon_act(bigint,text), public.anon_ask(), public.owner_anon(),
  public.owner_anon_grant(uuid,boolean), public.owner_anon_message(text), public.owner_anon_delete(bigint) from public, anon, authenticated;
grant execute on function public.anon_target(text) to anon, authenticated;
grant execute on function public.anon_send(text,text), public.anon_make_link(boolean), public.anon_set_open(boolean),
  public.anon_unread(), public.anon_mine(), public.anon_act(bigint,text), public.anon_ask(), public.owner_anon(),
  public.owner_anon_grant(uuid,boolean), public.owner_anon_message(text), public.owner_anon_delete(bigint) to authenticated;
notify pgrst, 'reload schema';
