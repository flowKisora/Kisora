-- KISORA : état des messages (envoyé, reçu, lu)
-- Idempotent : peut être exécuté plusieurs fois.
do $$ begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'messages' and column_name = 'delivered_at') then
    alter table public.messages add column delivered_at timestamptz;
    update public.messages set delivered_at = read_at where read_at is not null;
  end if;
end $$;
create index if not exists messages_undelivered on public.messages (to_id) where delivered_at is null;

create or replace function public.mark_delivered() returns void
language sql security definer set search_path = public as $$
  update messages set delivered_at = now()
   where to_id = auth.uid() and delivered_at is null and not blocked(auth.uid(), from_id)
$$;

create or replace function public.mark_read(other uuid) returns void
language sql security definer set search_path = public as $$
  update messages set read_at = now(), delivered_at = coalesce(delivered_at, now())
   where to_id = auth.uid() and from_id = other and read_at is null
$$;

create or replace function public.push_unread(sub text) returns integer
language plpgsql volatile security definer set search_path = public as $$
declare who uuid; n integer;
begin
  select s.user_id into who
    from push_subs s join profiles p on p.id = s.user_id and not p.banned
   where s.endpoint = sub;
  if who is null then return null; end if;
  update messages set delivered_at = now()
   where to_id = who and delivered_at is null and not blocked(who, from_id);
  select count(*)::int into n
    from messages m where m.to_id = who and m.read_at is null and not blocked(who, m.from_id);
  return n;
end $$;

revoke all on function public.mark_delivered(), public.mark_read(uuid), public.push_unread(text) from public, anon, authenticated;
grant execute on function public.mark_delivered(), public.mark_read(uuid) to authenticated;
grant execute on function public.push_unread(text) to anon, authenticated;
notify pgrst, 'reload schema';
