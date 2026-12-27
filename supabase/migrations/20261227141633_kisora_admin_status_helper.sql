-- KISORA : contrôle fiable du rôle administrateur pour les publications et le stockage.
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = ''
as 'select exists (select 1 from public.profiles where id = auth.uid() and (is_admin or is_owner) and not banned)';
revoke all on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated;
