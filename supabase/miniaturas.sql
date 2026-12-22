-- =====================================================================
-- MINIATURAS: imagen de cada contenido publicado, traída de Facebook o
-- Instagram por la función "miniaturas" y guardada en Supabase Storage.
--   actividades.miniatura: null = sin buscar, '' = se buscó y no se encontró,
--                          otro valor = archivo dentro del bucket "miniaturas".
-- Las imágenes son de publicaciones públicas: el bucket es de lectura pública.
-- Solo la función escribe en él (clave de servicio).
-- Ejecutar en: Supabase > SQL Editor > New query > Run
-- Se puede ejecutar más de una vez sin problema.
-- =====================================================================
begin;

alter table public.actividades add column if not exists miniatura text;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('miniaturas', 'miniaturas', true, 5242880, array['image/jpeg', 'image/png', 'image/webp', 'image/avif'])
on conflict (id) do nothing;

-- Si cambian los enlaces de un contenido, su miniatura se vuelve a buscar.
create or replace function public.reiniciar_miniatura()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if (new.enlace_facebook is distinct from old.enlace_facebook
      or new.enlace_instagram is distinct from old.enlace_instagram)
     and new.miniatura is not distinct from old.miniatura then
    new.miniatura := null;
  end if;
  return new;
end;
$$;

drop trigger if exists actividades_reiniciar_miniatura on public.actividades;
create trigger actividades_reiniciar_miniatura
  before update on public.actividades
  for each row execute function public.reiniciar_miniatura();

-- La función lee los contenidos y anota solo la miniatura.
grant usage on schema public to service_role;
grant select on public.perfiles to service_role;
grant select, update (miniatura) on public.actividades to service_role;

commit;
