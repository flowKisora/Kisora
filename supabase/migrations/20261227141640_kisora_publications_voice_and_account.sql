-- KISORA : publications, notes vocales (désactivées au départ), compte « KISORA ».
-- À exécuter dans Supabase > SQL Editor APRÈS coeurs.sql. Peut être réexécuté sans risque.

-- ---------- Interrupteurs réservés à l'administrateur principal ---------
create table if not exists public.flags (key text primary key, active boolean not null default false);
insert into public.flags values ('voice', false) on conflict do nothing;
alter table public.flags enable row level security;
revoke all on public.flags from anon, authenticated;
create or replace function public.flags_list() returns table(key text, active boolean) language sql stable security definer set search_path = public as
$$ select f.key, f.active from flags f where me_ok() is not null $$;
create or replace function public.owner_set_flag(k text, v boolean) returns void language plpgsql security definer set search_path = public as $$
begin
  if not is_owner() then raise exception 'Accès refusé'; end if;
  update flags set active = v where key = k;
end $$;

-- ---------- Publications ----------
create table if not exists public.posts (
  id bigint generated always as identity primary key,
  author uuid not null references public.profiles on delete cascade,
  body text not null default '' check (char_length(body) <= 500),
  photo text unique,
  created_at timestamptz not null default now(),
  check (body <> '' or photo is not null)
);
create table if not exists public.post_likes (
  post_id bigint references public.posts on delete cascade,
  user_id uuid references public.profiles on delete cascade,
  primary key (post_id, user_id)
);
alter table public.posts enable row level security;
alter table public.post_likes enable row level security;
revoke all on public.posts, public.post_likes from anon, authenticated;

create or replace function public.create_post(txt text, path text) returns void language plpgsql security definer set search_path = public as $$
declare me uuid := me_ok(); t text := trim(coalesce(txt, ''));
begin
  if tier(me) = 0 then raise exception 'Abonnement requis'; end if;
  if t = '' and path is null then raise exception 'Publication vide'; end if;
  if char_length(t) > 500 then raise exception '500 caractères au maximum'; end if;
  if path is not null and (path !~ ('^' || me || '/[0-9a-f-]{36}\.(webp|jpg)$')
     or not exists(select 1 from storage.objects where bucket_id = 'posts' and name = path)) then raise exception 'Photo introuvable'; end if;
  perform 1 from profiles where id = me for update;
  if not is_admin() and (select count(*) from posts where author = me and created_at > now() - interval '24 hours') >= 5 then
    raise exception 'Limite de 5 publications par jour atteinte';
  end if;
  insert into posts(author, body, photo) values (me, t, path);
end $$;

create or replace function public.feed(before bigint default null) returns table(id bigint, author uuid, name text, avatar text, body text, photo text, at timestamptz, likes int, liked boolean, mine boolean)
language plpgsql stable security definer set search_path = public as $$
declare me uuid := me_ok();
begin
  return query select x.id, p.id, p.name, p.photo, x.body, x.photo, x.created_at,
      (select count(*)::int from post_likes l where l.post_id = x.id),
      exists(select 1 from post_likes l where l.post_id = x.id and l.user_id = me), x.author = me
    from posts x join profiles p on p.id = x.author
    where (before is null or x.id < before) and not p.banned and not blocked(me, p.id)
    order by x.id desc limit 15;
end $$;

create or replace function public.like_post(post bigint) returns boolean language plpgsql security definer set search_path = public as $$
declare me uuid := me_ok();
begin
  if not exists(select 1 from posts x where x.id = post and not blocked(me, x.author)) then raise exception 'Publication indisponible'; end if;
  delete from post_likes where post_id = post and user_id = me;
  if found then return false; end if;
  insert into post_likes values (post, me) on conflict do nothing;
  return true;
end $$;

-- L'auteur ou un administrateur ; renvoie le fichier photo à effacer
create or replace function public.delete_post(post bigint) returns text language plpgsql security definer set search_path = public as $$
declare me uuid := me_ok(); f text;
begin
  delete from posts where id = post and (author = me or is_admin()) returning photo into f;
  if not found then raise exception 'Publication indisponible'; end if;
  return f;
end $$;

create or replace function public.report_post(post bigint, why text) returns void language plpgsql security definer set search_path = public as $$
declare me uuid := me_ok(); x posts;
begin
  select * into x from posts where id = post;
  if x.id is null then raise exception 'Publication indisponible'; end if;
  insert into reports(from_id, to_id, reason) values (me, x.author,
    left('[Publication n°' || x.id || '] ' || left(trim(why), 200) || ' : « ' || left(x.body, 200) || ' »', 500));
end $$;

create or replace function public.post_photo(path text) returns boolean language sql stable security definer set search_path = public as
$$ select exists(select 1 from posts x join profiles p on p.id = x.author
   where x.photo = path and not p.banned and not blocked(auth.uid(), p.id)) $$;

insert into storage.buckets (id, name, public) values ('posts', 'posts', false) on conflict (id) do nothing;
update storage.buckets set public = false, file_size_limit = 524288, allowed_mime_types = array['image/jpeg','image/webp'] where id = 'posts';
drop policy if exists po_add on storage.objects;
drop policy if exists po_read on storage.objects;
drop policy if exists po_del on storage.objects;
create policy po_add on storage.objects for insert to authenticated
  with check (bucket_id = 'posts' and (storage.foldername(name))[1] = auth.uid()::text);
create policy po_read on storage.objects for select to authenticated
  using (bucket_id = 'posts' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin() or public.post_photo(name)));
create policy po_del on storage.objects for delete to authenticated
  using (bucket_id = 'posts' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin()));

-- La fiche d'un auteur s'ouvre depuis sa publication
create or replace function public.member_card(target uuid) returns table(id uuid, name text, age int, city text, bio text, photo text, casual boolean, liked boolean, matched boolean)
language plpgsql stable security definer set search_path = public as $$
declare me uuid := me_ok();
begin
  return query select p.id, p.name, extract(year from age(p.birthdate))::int, p.city, p.bio, p.photo,
      (m.casual and tier(m.id) >= 2 and p.casual and tier(p.id) >= 2),
      exists(select 1 from likes l where l.from_id = me and l.to_id = p.id and l.liked), matched(me, p.id)
    from profiles p, profiles m
    where p.id = target and m.id = me and (can_see(p.id)
      or (p.id <> me and not p.banned and not p.is_owner and not blocked(me, p.id) and exists(select 1 from posts x where x.author = p.id)));
end $$;

-- ---------- Notes vocales ----------
alter table public.messages add column if not exists audio text;
create unique index if not exists messages_audio on public.messages (audio) where audio is not null;
insert into storage.buckets (id, name, public) values ('voice', 'voice', false) on conflict (id) do nothing;
update storage.buckets set public = false, file_size_limit = 1048576, allowed_mime_types = array['audio/webm','audio/mp4','audio/ogg'] where id = 'voice';

create or replace function public.voice_on() returns boolean language sql stable security definer set search_path = public as
$$ select coalesce((select active from flags where key = 'voice'), false) $$;
create or replace function public.voice_sent(path text, only_to_me boolean) returns boolean language sql stable security definer set search_path = public as
$$ select exists(select 1 from messages where audio = path and (not only_to_me or to_id = auth.uid())) $$;

drop policy if exists vo_add on storage.objects;
drop policy if exists vo_read on storage.objects;
drop policy if exists vo_del on storage.objects;
create policy vo_add on storage.objects for insert to authenticated
  with check (bucket_id = 'voice' and public.voice_on() and (storage.foldername(name))[1] = auth.uid()::text);
create policy vo_read on storage.objects for select to authenticated
  using (bucket_id = 'voice' and ((storage.foldername(name))[1] = auth.uid()::text or public.voice_sent(name, true)));
create policy vo_del on storage.objects for delete to authenticated
  using (bucket_id = 'voice' and (storage.foldername(name))[1] = auth.uid()::text and not public.voice_sent(name, false));

create or replace function public.send_voice(target uuid, path text) returns void language plpgsql security definer set search_path = public as $$
declare me uuid := me_ok();
begin
  if not voice_on() then raise exception 'Notes vocales : bientôt disponible'; end if;
  if not can_photo(target) then raise exception 'Vous pourrez envoyer une note vocale après sa réponse ou un match'; end if;
  if path !~ ('^' || me || '/' || target || '/[0-9a-f-]{36}\.(webm|m4a|ogg)$')
     or not exists(select 1 from storage.objects where bucket_id = 'voice' and name = path) then raise exception 'Note vocale introuvable'; end if;
  perform 1 from profiles where id = me for update;
  if not is_owner() and (select count(*) from messages where from_id = me and audio is not null and created_at > now() - interval '24 hours') >= 30 then
    raise exception 'Limite de 30 notes vocales par jour atteinte';
  end if;
  insert into messages(from_id, to_id, body, audio) values (me, target, 'Note vocale', path);
end $$;

-- ---------- Le compte principal s'affiche « KISORA » ----------
create or replace function public.conversations() returns table(id uuid, name text, photo text, last text, urgent boolean, at timestamptz)
language plpgsql security definer set search_path = public as $$
declare me uuid := me_ok();
begin
  return query
  with c as (
    select l.to_id as other from likes l where l.from_id = me and matched(me,l.to_id)
    union select m.from_id from messages m where m.to_id = me
    union select m.to_id from messages m where m.from_id = me
  )
  select p.id, case when p.is_owner then 'KISORA' else p.name end,
         case when p.is_owner then null else p.photo end, m.body, coalesce(m.urgent,false), m.created_at
  from c join profiles p on p.id = c.other
  left join lateral (select * from messages x where (x.from_id=me and x.to_id=p.id) or (x.from_id=p.id and x.to_id=me) order by x.id desc limit 1) m on true
  where not p.banned and not blocked(me,p.id)
  order by is_vip(p.id) desc, m.created_at desc nulls first;
end $$;

revoke all on function public.flags_list(), public.owner_set_flag(text,boolean), public.create_post(text,text), public.feed(bigint), public.like_post(bigint),
  public.delete_post(bigint), public.report_post(bigint,text), public.post_photo(text), public.voice_on(), public.voice_sent(text,boolean), public.send_voice(uuid,text) from public, anon;
grant execute on function public.flags_list(), public.owner_set_flag(text,boolean), public.create_post(text,text), public.feed(bigint), public.like_post(bigint),
  public.delete_post(bigint), public.report_post(bigint,text), public.post_photo(text), public.voice_on(), public.voice_sent(text,boolean), public.send_voice(uuid,text) to authenticated;

select 'Script terminé' as resultat;
