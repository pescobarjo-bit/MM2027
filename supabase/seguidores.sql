-- =====================================================================
-- SEGUIDORES: cuántos seguidores tiene cada red al final de cada día.
-- Instagram solo informa el total de hoy y los movimientos de los últimos
-- 30 días. Esta tabla guarda cada día para no perder la historia.
--   estimado = false : total leído ese mismo día.
--   estimado = true  : total calculado con los que llegaron y se fueron.
-- Solo la usa la función "metricas" (clave de servicio). Los usuarios ven
-- los datos a través de la función, no leen la tabla.
-- Ejecutar en: Supabase > SQL Editor > New query > Run
-- Se puede ejecutar más de una vez sin problema.
-- =====================================================================
create table if not exists public.seguidores_diarios (
  red             text not null check (red in ('instagram')),
  fecha           date not null,
  total           integer not null check (total >= 0),
  estimado        boolean not null default false,
  actualizado_en  timestamptz not null default now(),
  primary key (red, fecha)
);

-- Sin políticas: ningún usuario entra directo a la tabla.
alter table public.seguidores_diarios enable row level security;

grant usage on schema public to service_role;
grant select, insert, update on public.seguidores_diarios to service_role;
