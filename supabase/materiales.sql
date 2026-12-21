-- =====================================================================
-- MATERIALES: lo que se sube al repositorio de Google Drive por actividad.
--   destino: 'redes' (Redes Mario Meza), 'prensa' (paquete para medios)
--            o 'municipalidad' (Municipalidad de Linares).
--   archivos: lista de archivos subidos [{id, nombre, tipo, tamano, url}].
--   Ver: lector, editor y admin. Subir: editor y admin. Borrar: admin.
-- Ejecutar en: Supabase > SQL Editor > New query > Run
-- Se puede ejecutar más de una vez sin problema.
-- =====================================================================
create table if not exists public.materiales (
  id            uuid primary key default gen_random_uuid(),
  actividad_id  uuid not null references public.actividades(id) on delete cascade,
  destino       text not null check (destino in ('redes', 'prensa', 'municipalidad')),
  copy          text,
  carpeta_id    text,
  carpeta_url   text,
  archivos      jsonb not null default '[]'::jsonb,
  subido_por    text,
  creado_por    uuid default auth.uid() references auth.users(id) on delete set null,
  creado_en     timestamptz not null default now()
);

create index if not exists materiales_actividad_idx on public.materiales (actividad_id);

alter table public.materiales enable row level security;

drop policy if exists materiales_ver on public.materiales;
create policy materiales_ver on public.materiales
  for select to authenticated
  using (public.mi_rol() in ('lector', 'editor', 'admin'));

drop policy if exists materiales_crear on public.materiales;
create policy materiales_crear on public.materiales
  for insert to authenticated
  with check (public.mi_rol() in ('editor', 'admin'));

drop policy if exists materiales_editar on public.materiales;
create policy materiales_editar on public.materiales
  for update to authenticated
  using (public.mi_rol() in ('editor', 'admin'))
  with check (public.mi_rol() in ('editor', 'admin'));

drop policy if exists materiales_borrar on public.materiales;
create policy materiales_borrar on public.materiales
  for delete to authenticated
  using (public.mi_rol() = 'admin');

grant select, insert, update, delete on public.materiales to authenticated;

-- La función "drive" lee el rol del usuario con la clave de servicio.
-- En este proyecto las tablas no traen permisos por defecto, así que se otorgan aquí.
grant usage on schema public to service_role;
grant select on public.perfiles to service_role;
