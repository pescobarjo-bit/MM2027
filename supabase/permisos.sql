-- =====================================================================
-- Permisos de acceso a las tablas para usuarios conectados.
-- Necesario en proyectos Supabase que no exponen tablas automáticamente.
-- Las reglas finas (quién ve o edita qué) siguen en las políticas RLS.
-- =====================================================================
grant usage on schema public to authenticated;
grant select, insert, update, delete on public.actividades to authenticated;
grant select, insert, update, delete on public.efemerides  to authenticated;
grant select, update, delete         on public.perfiles    to authenticated;
grant execute on function public.mi_rol() to authenticated;
