# Activar los permisos por rol

Hazlo **antes** del merge. Toma unos 2 minutos y no modifica datos.

1. Abre el código: https://raw.githubusercontent.com/pescobarjo-bit/MM2027/claude/permisos-por-rol/supabase/permisos_por_rol.sql
2. Selecciona todo (**Ctrl+A**) y cópialo (**Ctrl+C**).
3. Abre el editor de Supabase: https://supabase.com/dashboard/project/nvbsrcmumrmbyhabtevl/sql/new
4. Pega el código (**Ctrl+V**) y presiona **Run**.
5. Debe aparecer **Success. No rows returned**. Si aparece un error, no hagas el merge y copia el mensaje en el chat.
6. Haz el merge del Pull Request, espera unos 2 minutos y presiona **Ctrl+F5** en la plataforma.

## Qué cambia

| Tarea | Lector | Editor | Administrador |
| --- | --- | --- | --- |
| Ver los feriados legales de los funcionarios | No | Sí | Sí |
| Ver el Repositorio, su material y sus carpetas | No | Sí | Sí |
| Enviar material por WhatsApp, copiar el copy o el enlace para medios | No | Sí | Sí |
| Exportar a CSV | No | Sí | Sí |
| Crear, editar y eliminar actividades | No | No | Sí |
| Crear, editar y eliminar efemérides | No | No | Sí |

El Editor sigue creando, editando y eliminando contenidos, y sigue subiendo material a actividades y contenidos.
