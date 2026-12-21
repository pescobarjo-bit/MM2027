-- =====================================================================
-- ACTIVIDADES v2
--   - Nuevos estados: suspendida y publicada.
--   - Enlaces por red social para contenidos publicados.
--   - "canal" guarda varias redes separadas por coma (ej.: "Facebook, Instagram").
-- Ejecutar en: Supabase > SQL Editor > New query > Run
-- Se puede ejecutar más de una vez sin problema.
-- =====================================================================
alter table public.actividades drop constraint if exists actividades_estado_check;
alter table public.actividades add constraint actividades_estado_check
  check (estado in ('planificada', 'realizada', 'publicada', 'suspendida', 'cancelada'));

alter table public.actividades add column if not exists enlace_facebook  text;
alter table public.actividades add column if not exists enlace_instagram text;
alter table public.actividades add column if not exists enlace_tiktok    text;
alter table public.actividades add column if not exists enlace_youtube   text;
