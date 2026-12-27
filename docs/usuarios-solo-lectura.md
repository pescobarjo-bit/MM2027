# Usuarios y permisos en solo lectura

Un solo paso, **antes** del merge:

1. Abre el [SQL Editor de Supabase](https://supabase.com/dashboard/project/nvbsrcmumrmbyhabtevl/sql/new).
2. Copia todo el contenido de `supabase/usuarios_solo_lectura.sql`, pégalo y presiona **Run**. Debe decir «Success. No rows returned».

Solo cambia reglas de acceso: no modifica usuarios ni datos. Se puede ejecutar más de una vez.

| Rol | Ve la lista de usuarios | Cambia roles y quita accesos |
|---|---|---|
| Administrador | Sí | Sí |
| Editor | Sí | No |
| Lector | Sí | No |
| Pendiente | No, solo su propio perfil | No |
