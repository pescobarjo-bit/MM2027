-- =====================================================================
-- FERIADOS LEGALES (vacaciones) de los funcionarios con turno.
-- Un registro por período: funcionario + desde + hasta (ambos incluidos).
--   Ver:       lector, editor y admin
--   Modificar: solo admin
-- Ejecutar en: Supabase > SQL Editor > New query > Run
-- Requiere haber ejecutado antes supabase/turnos.sql.
-- Se puede ejecutar más de una vez sin problema.
-- =====================================================================
create table if not exists public.feriados_legales (
  id           uuid primary key default gen_random_uuid(),
  funcionario  text not null
               check (funcionario in ('pablo', 'manuel', 'mauricio')),
  desde        date not null,
  hasta        date not null,
  nota         text,
  creado_por   uuid default auth.uid() references auth.users(id) on delete set null,
  creado_en    timestamptz not null default now(),
  check (hasta >= desde)
);

create index if not exists feriados_legales_fechas_idx on public.feriados_legales (desde, hasta);

alter table public.feriados_legales enable row level security;

drop policy if exists feriados_legales_ver on public.feriados_legales;
create policy feriados_legales_ver on public.feriados_legales
  for select to authenticated
  using (public.mi_rol() in ('lector', 'editor', 'admin'));

drop policy if exists feriados_legales_crear on public.feriados_legales;
create policy feriados_legales_crear on public.feriados_legales
  for insert to authenticated
  with check (public.mi_rol() = 'admin');

drop policy if exists feriados_legales_editar on public.feriados_legales;
create policy feriados_legales_editar on public.feriados_legales
  for update to authenticated
  using (public.mi_rol() = 'admin')
  with check (public.mi_rol() = 'admin');

drop policy if exists feriados_legales_borrar on public.feriados_legales;
create policy feriados_legales_borrar on public.feriados_legales
  for delete to authenticated
  using (public.mi_rol() = 'admin');

grant select, insert, update, delete on public.feriados_legales to authenticated;
