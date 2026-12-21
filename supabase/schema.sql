-- KISORA : à exécuter UNE fois dans Supabase > SQL Editor
create table public.profiles (
  id uuid primary key references auth.users on delete cascade,
  name text not null check (char_length(name) between 2 and 40),
  birthdate date not null,
  gender text not null check (gender in ('femme','homme','autre')),
  seeking text not null default 'tous' check (seeking in ('femme','homme','tous')),
  city text not null default '' check (char_length(city) <= 60),
  bio text not null default '' check (char_length(bio) <= 500),
  photo text,
  casual boolean not null default false,
  plan text check (plan in ('basic','premium','ultra')),
  plan_until timestamptz,
  tokens int not null default 0 check (tokens >= 0),
  is_admin boolean not null default false,
  banned boolean not null default false,
  created_at timestamptz not null default now()
);
create table public.invites (
  code text primary key,
  owner uuid references public.profiles on delete cascade,
  used_by uuid references public.profiles on delete set null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);
create table public.products (
  id text primary key, label text not null, price int not null,
  kind text not null check (kind in ('sub','tokens')),
  plan text, months int, tokens int not null default 0
);
insert into public.products values
 ('basic_m','Basic · 1 mois',5000,'sub','basic',1,0),
 ('basic_y','Basic · 1 an',50000,'sub','basic',12,0),
 ('premium_m','Premium · 1 mois',15000,'sub','premium',1,3),
 ('premium_y','Premium · 1 an',150000,'sub','premium',12,36),
 ('ultra_m','Ultra · 1 mois',25000,'sub','ultra',1,10),
 ('ultra_y','Ultra · 1 an',250000,'sub','ultra',12,120),
 ('tok_5','5 jetons',1000,'tokens',null,null,5),
 ('tok_15','15 jetons',2500,'tokens',null,null,15),
 ('tok_40','40 jetons',5000,'tokens',null,null,40);
create table public.payments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles on delete cascade,
  product text not null references public.products,
  amount int not null,
  provider_id text unique,
  status text not null default 'pending' check (status in ('pending','paid')),
  created_at timestamptz not null default now()
);
create table public.likes (
  from_id uuid references public.profiles on delete cascade,
  to_id uuid references public.profiles on delete cascade,
  liked boolean not null,
  created_at timestamptz not null default now(),
  primary key (from_id,to_id), check (from_id <> to_id)
);
create table public.messages (
  id bigint generated always as identity primary key,
  from_id uuid not null references public.profiles on delete cascade,
  to_id uuid not null references public.profiles on delete cascade,
  body text not null check (char_length(body) between 1 and 1000),
  urgent boolean not null default false,
  created_at timestamptz not null default now()
);
create table public.blocks (
  from_id uuid references public.profiles on delete cascade,
  to_id uuid references public.profiles on delete cascade,
  primary key (from_id,to_id)
);
create table public.reports (
  id bigint generated always as identity primary key,
  from_id uuid references public.profiles on delete set null,
  to_id uuid references public.profiles on delete cascade,
  reason text not null check (char_length(reason) between 3 and 500),
  done boolean not null default false,
  created_at timestamptz not null default now()
);

alter table public.profiles enable row level security;
alter table public.invites  enable row level security;
alter table public.products enable row level security;
alter table public.payments enable row level security;
alter table public.likes    enable row level security;
alter table public.messages enable row level security;
alter table public.blocks   enable row level security;
alter table public.reports  enable row level security;

-- Lecture limitée à ses propres lignes. Tout le reste passe par les fonctions.
revoke all on all tables in schema public from anon, authenticated;
grant select on public.profiles, public.invites, public.products, public.payments to authenticated;
grant select on public.products to anon;
grant update (name,seeking,city,bio,photo,casual) on public.profiles to authenticated;
create policy p_sel on public.profiles for select to authenticated using (id = auth.uid());
create policy p_upd on public.profiles for update to authenticated using (id = auth.uid()) with check (id = auth.uid() and (photo is null or photo like auth.uid()::text || '/%'));
create policy i_sel on public.invites for select to authenticated using (owner = auth.uid());
create policy pr_sel on public.products for select to anon, authenticated using (true);
create policy pay_sel on public.payments for select to authenticated using (user_id = auth.uid());

-- ---------- Inscription sur invitation, 18 ans minimum ----------
create function public.new_code() returns text language sql volatile as
$$ select 'KIS-' || upper(substr(replace(gen_random_uuid()::text,'-',''),1,8)) $$;

create function public.check_invite(c text) returns boolean language sql security definer set search_path = public as
$$ select exists(select 1 from invites where code = upper(trim(c)) and used_at is null) $$;

create function public.handle_new_user() returns trigger language plpgsql security definer set search_path = public as $$
declare m jsonb := new.raw_user_meta_data; c text := upper(trim(m->>'invite')); b date := (m->>'birthdate')::date;
begin
  if b is null or b > current_date - interval '18 years' then raise exception 'AGE'; end if;
  perform 1 from invites where code = c and used_at is null for update;
  if not found then raise exception 'INVITE'; end if;
  insert into profiles(id,name,birthdate,gender,seeking) values (new.id, m->>'name', b, m->>'gender', coalesce(m->>'seeking','tous'));
  update invites set used_by = new.id, used_at = now() where code = c;
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();

-- ---------- Droits ----------
create function public.tier(u uuid) returns int language sql stable security definer set search_path = public as
$$ select case when plan_until > now() then case plan when 'ultra' then 3 when 'premium' then 2 else 1 end else 0 end from profiles where id = u $$;

create function public.me_ok() returns uuid language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null or not exists(select 1 from profiles where id = auth.uid() and not banned) then raise exception 'Accès refusé'; end if;
  return auth.uid();
end $$;

create function public.blocked(a uuid, b uuid) returns boolean language sql stable security definer set search_path = public as
$$ select exists(select 1 from blocks where (from_id=a and to_id=b) or (from_id=b and to_id=a)) $$;

create function public.matched(a uuid, b uuid) returns boolean language sql stable security definer set search_path = public as
$$ select exists(select 1 from likes x join likes y on x.from_id=y.to_id and x.to_id=y.from_id where x.from_id=a and x.to_id=b and x.liked and y.liked) $$;

-- ---------- Découverte et likes ----------
-- L'envie « sans prise de tête » n'est visible qu'entre deux Premium/Ultra qui l'ont activée.
create function public.discover() returns table(id uuid, name text, age int, city text, bio text, photo text, casual boolean, ultra boolean)
language plpgsql security definer set search_path = public as $$
declare me profiles; t int;
begin
  select * into me from profiles p where p.id = me_ok(); t := tier(me.id);
  if t = 0 then return; end if;
  return query
  select p.id, p.name, extract(year from age(p.birthdate))::int, p.city, p.bio, p.photo,
         (me.casual and t >= 2 and p.casual and tier(p.id) >= 2), tier(p.id) = 3
  from profiles p
  where p.id <> me.id and not p.banned and tier(p.id) > 0
    and (me.seeking = 'tous' or p.gender = me.seeking)
    and (p.seeking = 'tous' or p.seeking = me.gender)
    and not blocked(me.id, p.id)
    and not exists(select 1 from likes l where l.from_id = me.id and l.to_id = p.id)
  order by (tier(p.id) = 3) desc, (p.city = me.city) desc, random()
  limit 20;
end $$;

create function public.swipe(target uuid, is_like boolean) returns boolean language plpgsql security definer set search_path = public as $$
declare me uuid := me_ok(); t int;
begin
  t := tier(me);
  if t = 0 then raise exception 'Abonnement requis'; end if;
  if blocked(me,target) then raise exception 'Indisponible'; end if;
  perform 1 from profiles where id = me for update;
  if is_like and t = 1 and (select count(*) from likes where from_id=me and liked and created_at > now() - interval '24 hours') >= 10
    then raise exception 'Limite Basic : 10 coups de cœur par 24 h'; end if;
  insert into likes(from_id,to_id,liked) values (me,target,is_like) on conflict do nothing;
  return is_like and matched(me,target);
end $$;

create function public.admirers() returns table(id uuid, name text, age int, city text, photo text)
language plpgsql security definer set search_path = public as $$
declare me uuid := me_ok();
begin
  if tier(me) < 2 then raise exception 'Réservé à Premium et Ultra'; end if;
  return query select p.id, p.name, extract(year from age(p.birthdate))::int, p.city, p.photo
  from likes l join profiles p on p.id = l.from_id
  where l.to_id = me and l.liked and not p.banned and not blocked(me,p.id)
    and not exists(select 1 from likes x where x.from_id=me and x.to_id=p.id);
end $$;

-- ---------- Messagerie ----------
create function public.conversations() returns table(id uuid, name text, photo text, last text, urgent boolean, at timestamptz)
language plpgsql security definer set search_path = public as $$
declare me uuid := me_ok();
begin
  return query
  with c as (
    select l.to_id as other from likes l where l.from_id = me and matched(me,l.to_id)
    union select m.from_id from messages m where m.to_id = me
    union select m.to_id from messages m where m.from_id = me
  )
  select p.id, p.name, p.photo, m.body, coalesce(m.urgent,false), m.created_at
  from c join profiles p on p.id = c.other
  left join lateral (select * from messages x where (x.from_id=me and x.to_id=p.id) or (x.from_id=p.id and x.to_id=me) order by x.id desc limit 1) m on true
  where not p.banned and not blocked(me,p.id)
  order by m.created_at desc nulls first;
end $$;

create function public.thread(other uuid) returns setof public.messages language sql security definer set search_path = public as $$
  select * from (select * from messages where ((from_id=me_ok() and to_id=other) or (from_id=other and to_id=me_ok()))
    and not blocked(me_ok(),other) order by id desc limit 200) t order by id $$;

-- Sans match : un jeton = UN message urgent. La discussion libre commence après une réponse ou un match.
create function public.send_message(target uuid, txt text) returns void language plpgsql security definer set search_path = public as $$
declare me uuid := me_ok(); free boolean;
begin
  if tier(me) = 0 then raise exception 'Abonnement requis'; end if;
  if target = me or blocked(me,target) or not exists(select 1 from profiles where id=target and not banned) then raise exception 'Indisponible'; end if;
  perform 1 from profiles where id = me for update;
  free := matched(me,target) or exists(select 1 from messages where from_id=target and to_id=me);
  if not free then
    if exists(select 1 from messages where from_id=me and to_id=target) then raise exception 'Attendez sa réponse avant d''écrire à nouveau'; end if;
    update profiles set tokens = tokens - 1 where id = me and tokens > 0;
    if not found then raise exception 'Plus de jetons : rechargez'; end if;
  end if;
  insert into messages(from_id,to_id,body,urgent) values (me,target,trim(txt),not free);
end $$;

-- ---------- Invitations, sécurité, admin ----------
create function public.create_invite() returns text language plpgsql security definer set search_path = public as $$
declare me uuid := me_ok(); c text := new_code(); quota int; adm boolean;
begin
  select is_admin into adm from profiles where id = me for update;
  quota := case tier(me) when 3 then 10 when 2 then 5 when 1 then 2 else 0 end;
  if not adm and (select count(*) from invites where owner = me) >= quota then raise exception 'Quota d''invitations atteint'; end if;
  insert into invites(code,owner) values (c,me); return c;
end $$;

create function public.block_user(target uuid) returns void language sql security definer set search_path = public as
$$ insert into blocks values (me_ok(), target) on conflict do nothing $$;

create function public.report_user(target uuid, why text) returns void language sql security definer set search_path = public as
$$ insert into reports(from_id,to_id,reason) values (me_ok(), target, why) $$;

create function public.admin_reports() returns table(id bigint, target uuid, name text, reason text, at timestamptz)
language plpgsql security definer set search_path = public as $$
begin
  if not exists(select 1 from profiles p where p.id = me_ok() and p.is_admin) then raise exception 'Accès refusé'; end if;
  return query select r.id, p.id, p.name, r.reason, r.created_at from reports r join profiles p on p.id=r.to_id where not r.done order by r.id;
end $$;

create function public.admin_resolve(report bigint, ban boolean) returns void language plpgsql security definer set search_path = public as $$
begin
  if not exists(select 1 from profiles where id = me_ok() and is_admin) then raise exception 'Accès refusé'; end if;
  if ban then update profiles set banned = true where id = (select to_id from reports where id = report); end if;
  update reports set done = true where id = report;
end $$;

-- ---------- Paiement (appelé uniquement par le serveur) ----------
create function public.apply_payment(pid uuid) returns void language plpgsql security definer set search_path = public as $$
declare pay payments; pr products; rank_new int;
begin
  update payments set status='paid' where id = pid and status='pending' returning * into pay;
  if not found then return; end if;           -- déjà crédité
  select * into pr from products where id = pay.product;
  if pr.kind = 'sub' then
    rank_new := case pr.plan when 'ultra' then 3 when 'premium' then 2 else 1 end;
    -- même niveau : on prolonge ; autre niveau : la nouvelle période démarre aujourd'hui
    update profiles set
      plan_until = (case when tier(id) = rank_new then plan_until else now() end) + make_interval(months => pr.months),
      plan = pr.plan, tokens = tokens + pr.tokens where id = pay.user_id;
  else
    update profiles set tokens = tokens + pr.tokens where id = pay.user_id;
  end if;
end $$;

revoke execute on all functions in schema public from public, anon, authenticated;
grant execute on function public.check_invite(text) to anon, authenticated;
grant execute on function public.discover(), public.swipe(uuid,boolean), public.admirers(), public.conversations(),
  public.thread(uuid), public.send_message(uuid,text), public.create_invite(), public.block_user(uuid),
  public.report_user(uuid,text), public.admin_reports(), public.admin_resolve(bigint,boolean) to authenticated;
grant execute on function public.apply_payment(uuid) to service_role;
grant all on all tables in schema public to service_role;

-- ---------- Photos (privées) ----------
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('photos','photos',false,3145728,array['image/jpeg','image/png','image/webp']);
create policy ph_read on storage.objects for select to authenticated using (bucket_id='photos');
create policy ph_add  on storage.objects for insert to authenticated with check (bucket_id='photos' and (storage.foldername(name))[1] = auth.uid()::text);

-- Première invitation (la vôtre) : notez le code affiché
insert into public.invites(code) values (public.new_code()) returning code;
