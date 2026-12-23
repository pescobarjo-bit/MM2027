-- =====================================================================
-- CARGA DEL HISTORIAL de Contenidos Municipales (temporal)
-- Permite que la base de datos llame a la función "municipales" para traer
-- las publicaciones desde 2025. La clave se genera aquí mismo, queda cifrada
-- en Vault y no se muestra. Al terminar la carga se borra (última línea).
-- Ejecutar después de supabase/contenidos_municipales.sql.
-- =====================================================================
create extension if not exists pg_net;

do $$
begin
  if not exists (select 1 from vault.secrets where name = 'carga_municipales') then
    perform vault.create_secret(gen_random_uuid()::text || gen_random_uuid()::text, 'carga_municipales');
  end if;
end;
$$;

-- Al terminar:  delete from vault.secrets where name = 'carga_municipales'; drop extension if exists pg_net;
