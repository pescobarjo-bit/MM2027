-- =====================================================================
-- USUARIOS Y PERMISOS: el Administrador es el único que cambia roles y
-- quita accesos. Editor y Lector ven la lista, sin poder cambiarla.
-- Pendiente sigue viendo solo su propio perfil.
-- Ejecutar en: Supabase > SQL Editor > New query > Run
-- Se puede ejecutar más de una vez sin problema.
-- Solo cambia reglas de acceso: no modifica ni elimina datos.
-- =====================================================================
begin;

drop policy if exists perfiles_ver on public.perfiles;
create policy perfiles_ver on public.perfiles
  for select to authenticated
  using (id = auth.uid() or (select public.mi_rol()) in ('lector', 'editor', 'admin'));

drop policy if exists perfiles_admin_editar on public.perfiles;
create policy perfiles_admin_editar on public.perfiles
  for update to authenticated
  using ((select public.mi_rol()) = 'admin')
  with check ((select public.mi_rol()) = 'admin');

drop policy if exists perfiles_admin_borrar on public.perfiles;
create policy perfiles_admin_borrar on public.perfiles
  for delete to authenticated
  using ((select public.mi_rol()) = 'admin');

-- Vaciar la tabla no pasa por las reglas anteriores: se quita ese permiso, que nadie usa.
revoke truncate on public.perfiles from anon, authenticated;

commit;
