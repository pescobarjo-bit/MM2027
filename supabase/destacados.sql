-- =====================================================================
-- DESTACADO en Contenidos Mario Meza: marca manual para considerar un
-- contenido en una planificación futura.
-- No necesita permisos nuevos: lo cambia quien ya puede editar contenidos
-- (Editor y Administrador) y el Lector solo lo ve (permisos_por_rol.sql).
-- Ejecutar en: Supabase > SQL Editor > New query > Run
-- Se puede ejecutar más de una vez sin problema.
-- =====================================================================
alter table public.actividades add column if not exists destacado boolean not null default false;
