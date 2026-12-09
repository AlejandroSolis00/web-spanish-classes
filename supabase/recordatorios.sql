-- Recordatorios por correo (ver supabase/functions/recordatorios/index.ts).
-- Se ejecuta una sola vez, DESPUÉS de crear el secreto CRON_SECRET de la función.
-- Antes de ejecutar, reemplaza  PEGA_AQUI_EL_CRON_SECRET  por el mismo valor de ese secreto.

-- 1) Registro de avisos enviados: evita enviar dos veces y permite ver en la agenda a quién se avisó.
create table if not exists public.recordatorios (
  id          bigint generated always as identity primary key,
  user_id     uuid        not null references auth.users (id) on delete cascade,
  clave       text        not null,            -- alumno|fecha|hora
  alumno      text        not null,
  correo      text        not null,
  clase_fecha date        not null,
  clase_hora  text        not null,
  enviado_en  timestamptz not null default now(),
  unique (user_id, clave)
);
alter table public.recordatorios enable row level security;

drop policy if exists "rec_select_own" on public.recordatorios;
create policy "rec_select_own" on public.recordatorios for select to authenticated
  using ((select auth.uid()) = user_id);
-- Solo la función (service role) escribe; desde el navegador solo se puede leer lo propio.
revoke all on public.recordatorios from anon, authenticated;
grant select on public.recordatorios to authenticated;

-- 2) Llamar a la función cada 10 minutos.
create extension if not exists pg_cron;
create extension if not exists pg_net;

select vault.create_secret('https://zaxilrxnylasolcwdgko.supabase.co/functions/v1/recordatorios', 'recordatorios_url')
where not exists (select 1 from vault.secrets where name = 'recordatorios_url');
select vault.create_secret('PEGA_AQUI_EL_CRON_SECRET', 'recordatorios_cron_secret')
where not exists (select 1 from vault.secrets where name = 'recordatorios_cron_secret');

select cron.unschedule('recordatorios') where exists (select 1 from cron.job where jobname = 'recordatorios');
select cron.schedule('recordatorios', '*/10 * * * *', $$
  select net.http_post(
    url     := (select decrypted_secret from vault.decrypted_secrets where name = 'recordatorios_url'),
    headers := jsonb_build_object('Content-Type', 'application/json',
                 'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'recordatorios_cron_secret')),
    body    := '{}'::jsonb,
    timeout_milliseconds := 30000
  );
$$);
