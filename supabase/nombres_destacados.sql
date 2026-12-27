-- =====================================================================
-- NOMBRE de las actividades destacadas: el que escribe el equipo en la
-- pestaña "Actividades destacadas". El texto original no se modifica.
--   nombre_destacado: null = se muestra el texto de la publicación.
-- Lo cambian Editor y Administrador; el Lector solo lo ve. Ninguna carga
-- ni el botón "Actualizar" lo modifica.
-- Ejecutar en: Supabase > SQL Editor > New query > Run
-- Se puede ejecutar más de una vez sin problema.
-- Requiere: destacados.sql, contenidos_municipales.sql y permisos_por_rol.sql.
-- =====================================================================
begin;

alter table public.actividades add column if not exists nombre_destacado text;
alter table public.contenidos_municipales add column if not exists nombre_destacado text;

alter table public.actividades drop constraint if exists actividades_nombre_destacado_check;
alter table public.actividades add constraint actividades_nombre_destacado_check
  check (char_length(nombre_destacado) between 1 and 150);
alter table public.contenidos_municipales drop constraint if exists contenidos_municipales_nombre_destacado_check;
alter table public.contenidos_municipales add constraint contenidos_municipales_nombre_destacado_check
  check (char_length(nombre_destacado) between 1 and 150);

-- En contenidos_municipales los permisos son por columna. En actividades ya
-- cubren la columna nueva, con las mismas reglas por rol (RLS).
grant select (nombre_destacado), update (nombre_destacado) on public.contenidos_municipales to authenticated;

commit;
