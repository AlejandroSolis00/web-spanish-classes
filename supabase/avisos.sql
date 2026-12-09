-- Avisos push al maestro antes de cada clase (ver supabase/functions/avisos/index.ts).
-- Se ejecuta una sola vez en Supabase → SQL Editor, DESPUÉS de crear el secreto CRON_SECRET de las funciones.
-- Antes de ejecutar, reemplaza  PEGA_AQUI_EL_CRON_SECRET  por ese mismo valor. Se guarda en Vault como
-- 'recordatorios_cron_secret', el mismo nombre que usa supabase/recordatorios.sql (que entonces no lo vuelve a crear).

-- 1) Suscripciones push: una por dispositivo (navegador o app instalada).
create table if not exists public.push_subs (
  endpoint  text        primary key check (endpoint ~ '^https://' and length(endpoint) < 1000),
  user_id   uuid        not null references auth.users (id) on delete cascade,
  p256dh    text        not null check (length(p256dh) < 200),
  auth      text        not null check (length(auth) < 100),
  agente    text,
  creado_en timestamptz not null default now(),
  visto_en  timestamptz not null default now(),
  fallos    integer     not null default 0
);
create index if not exists push_subs_user_idx on public.push_subs (user_id);
alter table public.push_subs enable row level security;

drop policy if exists "push_select_own" on public.push_subs;
create policy "push_select_own" on public.push_subs for select to authenticated
  using ((select auth.uid()) = user_id);
revoke all on public.push_subs from anon, authenticated;
grant select on public.push_subs to authenticated;

-- Guardar / borrar la suscripción de este dispositivo. Si el dispositivo cambia de cuenta, pasa a la nueva.
create or replace function public.push_guardar(p_endpoint text, p_p256dh text, p_auth text, p_agente text default null)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null then raise exception 'sin sesión'; end if;
  insert into public.push_subs (endpoint, user_id, p256dh, auth, agente)
  values (p_endpoint, (select auth.uid()), p_p256dh, p_auth, left(p_agente, 200))
  on conflict (endpoint) do update
    set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth,
        agente = excluded.agente, visto_en = now(), fallos = 0;
end $$;

create or replace function public.push_borrar(p_endpoint text)
returns void language sql security definer set search_path = '' as $$
  delete from public.push_subs where endpoint = p_endpoint and user_id = (select auth.uid());
$$;

revoke execute on function public.push_guardar(text, text, text, text) from public, anon;
revoke execute on function public.push_borrar(text) from public, anon;
grant execute on function public.push_guardar(text, text, text, text) to authenticated;
grant execute on function public.push_borrar(text) to authenticated;

-- 2) Avisos ya enviados: evita repetir el mismo aviso. Solo lo usa la función (service role).
create table if not exists public.avisos_push (
  id         bigint generated always as identity primary key,
  user_id    uuid        not null references auth.users (id) on delete cascade,
  clave      text        not null,            -- alumno|fecha|hora
  enviado_en timestamptz not null default now(),
  unique (user_id, clave)
);
alter table public.avisos_push enable row level security;
revoke all on public.avisos_push from anon, authenticated;
-- La función usa el rol de servicio: en proyectos nuevos no recibe permisos automáticamente
grant select, insert, update, delete on public.push_subs, public.avisos_push to service_role;
grant select on public.agenda to service_role;

-- 3) Llamar a la función cada 5 minutos.
create extension if not exists pg_cron;
create extension if not exists pg_net;

select vault.create_secret('https://zaxilrxnylasolcwdgko.supabase.co/functions/v1/avisos', 'avisos_url')
where not exists (select 1 from vault.secrets where name = 'avisos_url');
select vault.create_secret('PEGA_AQUI_EL_CRON_SECRET', 'recordatorios_cron_secret')
where not exists (select 1 from vault.secrets where name = 'recordatorios_cron_secret');

select cron.unschedule('avisos') where exists (select 1 from cron.job where jobname = 'avisos');
select cron.schedule('avisos', '*/5 * * * *', $$
  select net.http_post(
    url     := (select decrypted_secret from vault.decrypted_secrets where name = 'avisos_url'),
    headers := jsonb_build_object('Content-Type', 'application/json',
                 'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'recordatorios_cron_secret')),
    body    := '{}'::jsonb,
    timeout_milliseconds := 30000
  );
$$);

-- Limpieza semanal de avisos viejos
select cron.unschedule('avisos_limpieza') where exists (select 1 from cron.job where jobname = 'avisos_limpieza');
select cron.schedule('avisos_limpieza', '17 3 * * 0', $$ delete from public.avisos_push where enviado_en < now() - interval '30 days' $$);
