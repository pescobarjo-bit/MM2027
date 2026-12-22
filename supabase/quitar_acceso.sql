-- =====================================================================
-- Agrega el rol "Sin acceso", para que "Quitar acceso" se pueda revertir.
-- Ejecutar en Supabase → SQL Editor. Se puede ejecutar más de una vez.
-- No modifica el rol de ningún usuario.
-- =====================================================================
begin;
alter table public.perfiles drop constraint if exists perfiles_rol_check;
alter table public.perfiles add constraint perfiles_rol_check
  check (rol in ('pendiente', 'lector', 'editor', 'admin', 'sin_acceso'));
commit;
