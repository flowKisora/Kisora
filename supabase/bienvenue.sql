-- KISORA : e-mail de bienvenue à chaque nouveau membre.
-- À exécuter dans Supabase (SQL Editor > New query > Run), APRÈS avoir remplacé VOTRE_CLE_RESEND ci-dessous.
-- ATTENTION : ne mettez jamais ce fichier avec votre vraie clé sur GitHub (le dépôt est public).

do $$ begin create extension if not exists pg_net; exception when others then raise notice 'pg_net : %', sqlerrm; end $$;
create table if not exists public.app_secrets (key text primary key, value text not null);
alter table public.app_secrets enable row level security;
revoke all on public.app_secrets from anon, authenticated;

insert into public.app_secrets values
  ('resend_key', 'VOTRE_CLE_RESEND'),
  ('mail_from', 'KISORA <bienvenue@kisora.online>')
on conflict (key) do update set value = excluded.value where excluded.value <> 'VOTRE_CLE_RESEND';

create or replace function public.send_welcome() returns trigger language plpgsql security definer set search_path = public as $$
declare k text; sender text; nom text;
begin
  -- une seule fois : à l'inscription, ou au moment où l'adresse est confirmée
  if new.email is null or new.email_confirmed_at is null then return new; end if;
  if tg_op = 'UPDATE' then
    if old.email_confirmed_at is not null then return new; end if;
  end if;
  select value into k from app_secrets where key = 'resend_key';
  select value into sender from app_secrets where key = 'mail_from';
  if k is null or sender is null or k = 'VOTRE_CLE_RESEND' then return new; end if;
  nom := left(coalesce(trim(new.raw_user_meta_data->>'name'), ''), 40);
  nom := replace(replace(replace(nom, '&', '&amp;'), '<', '&lt;'), '>', '&gt;');
  perform net.http_post(
    url := 'https://api.resend.com/emails',
    headers := jsonb_build_object('Authorization', 'Bearer ' || k, 'Content-Type', 'application/json'),
    body := jsonb_build_object('from', sender, 'to', jsonb_build_array(new.email), 'subject', 'Bienvenue sur KISORA',
      'html', '<div style="font-family:Arial,sans-serif;font-size:16px;line-height:1.6;color:#222">'
        || '<h2 style="color:#ff3d77">Bienvenue sur KISORA' || case when nom <> '' then ', ' || nom else '' end || ' !</h2>'
        || '<p>Votre compte est créé. Ajoutez une belle photo, présentez-vous en quelques mots, puis partez à la découverte des autres membres.</p>'
        || '<p><a href="https://www.kisora.online" style="display:inline-block;background:#ff3d77;color:#fff;padding:12px 22px;border-radius:99px;text-decoration:none">Ouvrir KISORA</a></p>'
        || '<p style="font-size:13px;color:#777">N''envoyez jamais d''argent à un membre. Si vous n''avez pas créé ce compte, ignorez ce message.</p>'
        || '<p>Si tu me donnes un coup…<br>L''équipe KISORA</p></div>'));
  return new;
exception when others then
  return new;   -- un e-mail qui échoue ne doit jamais empêcher une inscription
end $$;
revoke all on function public.send_welcome() from public, anon, authenticated;

drop trigger if exists kisora_welcome on auth.users;
create trigger kisora_welcome after insert or update of email_confirmed_at on auth.users
  for each row execute function public.send_welcome();