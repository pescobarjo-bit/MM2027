-- =====================================================================
-- Plataforma de Contenidos — Esquema de base de datos (Supabase)
-- Ejecutar completo en: Supabase > SQL Editor > New query > Run
-- =====================================================================

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------
-- PERFILES (un perfil por usuario de Supabase Auth)
-- Roles:
--   pendiente : se registró, espera aprobación. No ve nada.
--   lector    : consulta, no edita.
--   editor    : consulta y gestiona contenidos y material.
--   admin     : todo lo anterior + actividades, efemérides, turnos, usuarios y roles.
--   sin_acceso: un administrador le quitó el acceso. No ve nada y se puede revertir.
-- ---------------------------------------------------------------------
create table if not exists public.perfiles (
  id         uuid primary key references auth.users(id) on delete cascade,
  email      text not null,
  nombre     text,
  rol        text not null default 'pendiente'
             check (rol in ('pendiente', 'lector', 'editor', 'admin', 'sin_acceso')),
  creado_en  timestamptz not null default now()
);

-- Rol del usuario conectado (security definer evita recursión en RLS)
create or replace function public.mi_rol()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select rol from public.perfiles where id = auth.uid()
$$;

-- Crea el perfil al registrarse. El PRIMER usuario queda como admin.
create or replace function public.crear_perfil()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.perfiles (id, email, nombre, rol)
  values (
    new.id,
    new.email,
    coalesce(nullif(new.raw_user_meta_data->>'nombre', ''), split_part(new.email, '@', 1)),
    case when exists (select 1 from public.perfiles) then 'pendiente' else 'admin' end
  );
  return new;
end;
$$;

drop trigger if exists al_crear_usuario on auth.users;
create trigger al_crear_usuario
  after insert on auth.users
  for each row execute function public.crear_perfil();

-- ---------------------------------------------------------------------
-- ACTIVIDADES Y CONTENIDOS
-- tipo = 'actividad' (agenda/terreno) o 'contenido' (publicación/pieza)
-- ---------------------------------------------------------------------
create table if not exists public.actividades (
  id              uuid primary key default gen_random_uuid(),
  titulo          text not null,
  descripcion     text,
  fecha           date not null,
  hora            time,
  lugar           text,
  tipo            text not null default 'actividad'
                  check (tipo in ('actividad', 'contenido')),
  categoria       text,
  canal           text,
  estado          text not null default 'planificada'
                  check (estado in ('planificada', 'realizada', 'publicada', 'suspendida', 'cancelada')),
  responsable     text,
  enlace          text,
  enlace_facebook  text,
  enlace_instagram text,
  enlace_tiktok    text,
  enlace_youtube   text,
  creado_por      uuid default auth.uid() references auth.users(id) on delete set null,
  creado_en       timestamptz not null default now(),
  actualizado_en  timestamptz not null default now()
);

create index if not exists actividades_fecha_idx on public.actividades (fecha);

create or replace function public.tocar_actualizado()
returns trigger
language plpgsql
as $$
begin
  new.actualizado_en := now();
  return new;
end;
$$;

drop trigger if exists actividades_actualizado on public.actividades;
create trigger actividades_actualizado
  before update on public.actividades
  for each row execute function public.tocar_actualizado();

-- ---------------------------------------------------------------------
-- EFEMÉRIDES (se repiten cada año: día + mes)
-- ---------------------------------------------------------------------
create table if not exists public.efemerides (
  id              uuid primary key default gen_random_uuid(),
  dia             smallint not null check (dia between 1 and 31),
  mes             smallint not null check (mes between 1 and 12),
  titulo          text not null,
  descripcion     text,
  ambito          text not null default 'nacional'
                  check (ambito in ('local', 'regional', 'nacional', 'internacional')),
  idea_contenido  text,
  creado_en       timestamptz not null default now()
);

create index if not exists efemerides_fecha_idx on public.efemerides (mes, dia);

-- ---------------------------------------------------------------------
-- SEGURIDAD (Row Level Security)
-- ---------------------------------------------------------------------
alter table public.perfiles    enable row level security;
alter table public.actividades enable row level security;
alter table public.efemerides  enable row level security;

-- Perfiles: cada uno ve el suyo; admin ve y gestiona todos.
drop policy if exists perfiles_ver on public.perfiles;
create policy perfiles_ver on public.perfiles
  for select to authenticated
  using (id = auth.uid() or public.mi_rol() = 'admin');

drop policy if exists perfiles_admin_editar on public.perfiles;
create policy perfiles_admin_editar on public.perfiles
  for update to authenticated
  using (public.mi_rol() = 'admin')
  with check (public.mi_rol() = 'admin');

drop policy if exists perfiles_admin_borrar on public.perfiles;
create policy perfiles_admin_borrar on public.perfiles
  for delete to authenticated
  using (public.mi_rol() = 'admin');

-- Actividades: lector/editor/admin ven; editor/admin escriben.
drop policy if exists actividades_ver on public.actividades;
create policy actividades_ver on public.actividades
  for select to authenticated
  using (public.mi_rol() in ('lector', 'editor', 'admin'));

drop policy if exists actividades_crear on public.actividades;
create policy actividades_crear on public.actividades
  for insert to authenticated
  with check (public.mi_rol() = 'admin' or (public.mi_rol() = 'editor' and tipo = 'contenido'));

drop policy if exists actividades_editar on public.actividades;
create policy actividades_editar on public.actividades
  for update to authenticated
  using (public.mi_rol() = 'admin' or (public.mi_rol() = 'editor' and tipo = 'contenido'))
  with check (public.mi_rol() = 'admin' or (public.mi_rol() = 'editor' and tipo = 'contenido'));

drop policy if exists actividades_borrar on public.actividades;
create policy actividades_borrar on public.actividades
  for delete to authenticated
  using (public.mi_rol() = 'admin' or (public.mi_rol() = 'editor' and tipo = 'contenido'));

-- Efemérides: mismas reglas.
drop policy if exists efemerides_ver on public.efemerides;
create policy efemerides_ver on public.efemerides
  for select to authenticated
  using (public.mi_rol() in ('lector', 'editor', 'admin'));

drop policy if exists efemerides_crear on public.efemerides;
create policy efemerides_crear on public.efemerides
  for insert to authenticated
  with check (public.mi_rol() = 'admin');

drop policy if exists efemerides_editar on public.efemerides;
create policy efemerides_editar on public.efemerides
  for update to authenticated
  using (public.mi_rol() = 'admin')
  with check (public.mi_rol() = 'admin');

drop policy if exists efemerides_borrar on public.efemerides;
create policy efemerides_borrar on public.efemerides
  for delete to authenticated
  using (public.mi_rol() = 'admin');


-- ---------------------------------------------------------------------
-- PERMISOS DE TABLA (proyectos sin exposición automática de tablas)
-- ---------------------------------------------------------------------
-- =====================================================================
grant usage on schema public to authenticated;
grant select, insert, update, delete on public.actividades to authenticated;
grant select, insert, update, delete on public.efemerides  to authenticated;
grant select, update, delete         on public.perfiles    to authenticated;
grant execute on function public.mi_rol() to authenticated;

-- ---------------------------------------------------------------------
-- TURNOS y FERIADOS LEGALES: ver supabase/turnos.sql y supabase/feriados_legales.sql
-- (ejecutarlos después de este archivo, en ese orden)
-- ---------------------------------------------------------------------
