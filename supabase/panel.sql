-- Panel de control: quién puede administrar las cuentas (ver supabase/functions/usuarios/index.ts).
-- Se ejecuta una sola vez en Supabase → SQL Editor.
-- Antes de ejecutar, reemplaza  PEGA_AQUI_TU_CORREO  por el correo con el que entras a la app.

create table if not exists public.admins (
  user_id   uuid        primary key references auth.users (id) on delete cascade,
  creado_en timestamptz not null default now()
);
alter table public.admins enable row level security;
-- Sin políticas: desde el navegador nadie la lee ni la cambia; solo la función «usuarios» (service role).
revoke all on public.admins from anon, authenticated;
grant all on public.admins to service_role;

-- Primer administrador
insert into public.admins (user_id)
select id from auth.users where lower(email) = lower('PEGA_AQUI_TU_CORREO')
on conflict do nothing;
