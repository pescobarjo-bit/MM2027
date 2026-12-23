-- =====================================================================
-- CONTENIDOS MUNICIPALES: publicaciones de Facebook de las unidades
-- municipales. Las registra la función "municipales" (Windsor.ai).
--   miniatura: null = sin buscar, '' = la publicación no tiene imagen,
--              otro valor = archivo dentro del bucket "miniaturas".
--   destacado: lo marca el equipo a mano. Ninguna carga lo modifica.
-- Las unidades son las mismas de MUNICIPALES en js/config.js.
-- Ejecutar en: Supabase > SQL Editor > New query > Run
-- Se puede ejecutar más de una vez sin problema.
-- Requiere: supabase/schema.sql y supabase/miniaturas.sql (bucket).
-- =====================================================================
begin;

create table if not exists public.contenidos_municipales (
  id             text primary key,            -- id de la publicación en Facebook
  unidad         text not null,
  fecha          date not null,               -- día de Chile
  hora           time,
  copy           text not null default '',
  enlace         text not null,
  miniatura      text,
  imagen_origen  text,                        -- dirección temporal de Facebook, solo para copiar la imagen
  destacado      boolean not null default false,
  creado_en      timestamptz not null default now()
);

alter table public.contenidos_municipales drop constraint if exists contenidos_municipales_unidad_check;
alter table public.contenidos_municipales add constraint contenidos_municipales_unidad_check check (unidad in (
  'municipalidad', 'seguridad', 'deportes', 'dideco', 'cultura',
  'salud', 'turismo', 'medioambiente', 'biblioteca', 'veterinaria'));

create index if not exists contenidos_municipales_unidad_fecha on public.contenidos_municipales (unidad, fecha);
create index if not exists contenidos_municipales_destacados on public.contenidos_municipales (unidad, fecha) where destacado;

alter table public.contenidos_municipales enable row level security;

drop policy if exists contenidos_municipales_ver on public.contenidos_municipales;
create policy contenidos_municipales_ver on public.contenidos_municipales
  for select to authenticated using ((select public.mi_rol()) in ('lector', 'editor', 'admin'));

drop policy if exists contenidos_municipales_destacar on public.contenidos_municipales;
create policy contenidos_municipales_destacar on public.contenidos_municipales
  for update to authenticated
  using ((select public.mi_rol()) in ('editor', 'admin'))
  with check ((select public.mi_rol()) in ('editor', 'admin'));

-- Las personas solo pueden cambiar "destacado". Agregar y completar lo hace la función.
revoke all on public.contenidos_municipales from anon, authenticated;
grant select (id, unidad, fecha, hora, copy, enlace, miniatura, destacado) on public.contenidos_municipales to authenticated;
grant update (destacado) on public.contenidos_municipales to authenticated;

grant usage on schema public to service_role;
grant select on public.perfiles to service_role;
grant select, insert, update on public.contenidos_municipales to service_role;

-- Carga del historial desde la propia base de datos, sin una persona conectada.
-- Solo funciona mientras exista el secreto "carga_municipales" en Vault: sin él, siempre es falso.
create or replace function public.clave_carga_municipales(clave text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(length(clave) >= 32 and exists (
    select 1 from vault.decrypted_secrets s
    where s.name = 'carga_municipales' and s.decrypted_secret = clave), false);
$$;
revoke all on function public.clave_carga_municipales(text) from public, anon, authenticated;
grant execute on function public.clave_carga_municipales(text) to service_role;

commit;
