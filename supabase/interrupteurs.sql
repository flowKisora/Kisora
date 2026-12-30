-- KISORA : options activables par l'administrateur principal, et « texte complet » des actualités.
-- À exécuter une fois dans Supabase (SQL Editor > New query > Run). Peut être relancé sans risque :
-- vos réglages sont conservés.

alter table public.annonces add column if not exists details text not null default '' check (char_length(details) <= 3000);

-- Au premier passage : photos, VIP, publicités et statut en ligne en réserve. « voice » garde son réglage.
insert into public.flags(key, active) values
  ('voice', false), ('photos', false), ('typing', true), ('receipts', true),
  ('posts', true), ('newcomers', true), ('presence', false), ('search', true),
  ('ads', false), ('news', true),
  ('signup', true), ('vip', false), ('certif', true)
on conflict (key) do nothing;

create or replace function public.flag_on(k text) returns boolean language sql stable security definer set search_path = public as
$$ select coalesce((select active from flags where key = k), true) $$;

-- Lisible avant connexion : le formulaire d'inscription est-il ouvert ?
create or replace function public.signup_open() returns boolean language sql stable security definer set search_path = public as
$$ select public.flag_on('signup') $$;

-- La base refuse aussi ce qui est désactivé (l'administrateur principal n'est pas concerné)
create or replace function public.check_flags() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_table_name = 'profiles' then
    if not flag_on('signup') then raise exception 'Les inscriptions sont fermées pour le moment'; end if;
  elsif not coalesce(is_owner(), false) then
    if tg_table_name = 'messages' then
      if new.photo is not null and not flag_on('photos') then raise exception 'L''envoi de photos est désactivé pour le moment'; end if;
    elsif tg_table_name = 'posts' then
      if not flag_on('posts') then raise exception 'Les publications sont désactivées pour le moment'; end if;
    elsif tg_table_name = 'certif_requests' then
      if new.status = 'pending' and not flag_on('certif') then raise exception 'Les demandes de certification sont fermées pour le moment'; end if;
    elsif tg_table_name = 'vip_requests' then
      if not flag_on('vip') then raise exception 'Le VIP Club est désactivé. Activez-le dans les options du site.'; end if;
    end if;
  end if;
  return new;
end $$;

drop trigger if exists flags_signup on public.profiles;
create trigger flags_signup before insert on public.profiles for each row execute function public.check_flags();
drop trigger if exists flags_photo on public.messages;
create trigger flags_photo before insert on public.messages for each row execute function public.check_flags();
drop trigger if exists flags_posts on public.posts;
create trigger flags_posts before insert on public.posts for each row execute function public.check_flags();
drop trigger if exists flags_certif on public.certif_requests;
create trigger flags_certif before insert or update on public.certif_requests for each row execute function public.check_flags();
drop trigger if exists flags_vip on public.vip_requests;
create trigger flags_vip before insert on public.vip_requests for each row execute function public.check_flags();

revoke all on function public.flag_on(text), public.check_flags(), public.signup_open() from public, anon, authenticated;
grant execute on function public.signup_open() to anon, authenticated;
notify pgrst, 'reload schema';