-- =====================================================================
-- Permisos por rol acordados el 22 de diciembre de 2026.
-- Ejecutar en Supabase → SQL Editor. Se puede ejecutar más de una vez.
-- Solo cambia reglas de acceso: no modifica ni elimina datos.
-- =====================================================================
begin;

-- Feriados legales de los funcionarios: los ven Editor y Administrador.
drop policy if exists feriados_legales_ver on public.feriados_legales;
create policy feriados_legales_ver on public.feriados_legales
  for select to authenticated
  using (public.mi_rol() in ('editor', 'admin'));

-- Repositorio (material y copy): lo ven Editor y Administrador.
drop policy if exists materiales_ver on public.materiales;
create policy materiales_ver on public.materiales
  for select to authenticated
  using (public.mi_rol() in ('editor', 'admin'));

-- Actividades: todos las ven, solo el Administrador las crea, edita y elimina.
-- Contenidos: los crean, editan y eliminan Editor y Administrador.
-- La condición sobre "tipo" también impide que un editor convierta uno en otro.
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

-- Efemérides: todos las ven, solo el Administrador las crea, edita y elimina.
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

commit;
