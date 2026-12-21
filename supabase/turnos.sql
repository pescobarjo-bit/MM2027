-- =====================================================================
-- TURNOS: funcionario de comunicaciones que acompaña en terreno al
-- Alcalde cada día. Un turno por día.
--   Ver:       lector, editor y admin
--   Modificar: solo admin
-- Ejecutar en: Supabase > SQL Editor > New query > Run
-- Se puede ejecutar más de una vez sin problema.
-- =====================================================================
create table if not exists public.turnos (
  fecha           date primary key,
  funcionario     text not null
                  check (funcionario in ('pablo', 'manuel', 'mauricio')),
  creado_por      uuid default auth.uid() references auth.users(id) on delete set null,
  actualizado_en  timestamptz not null default now()
);

drop trigger if exists turnos_actualizado on public.turnos;
create trigger turnos_actualizado
  before update on public.turnos
  for each row execute function public.tocar_actualizado();

alter table public.turnos enable row level security;

drop policy if exists turnos_ver on public.turnos;
create policy turnos_ver on public.turnos
  for select to authenticated
  using (public.mi_rol() in ('lector', 'editor', 'admin'));

drop policy if exists turnos_crear on public.turnos;
create policy turnos_crear on public.turnos
  for insert to authenticated
  with check (public.mi_rol() = 'admin');

drop policy if exists turnos_editar on public.turnos;
create policy turnos_editar on public.turnos
  for update to authenticated
  using (public.mi_rol() = 'admin')
  with check (public.mi_rol() = 'admin');

drop policy if exists turnos_borrar on public.turnos;
create policy turnos_borrar on public.turnos
  for delete to authenticated
  using (public.mi_rol() = 'admin');

grant select, insert, update, delete on public.turnos to authenticated;
