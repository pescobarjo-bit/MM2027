# Configurar las métricas de redes (Windsor.ai)

El **Dashboard** muestra las métricas de Facebook e Instagram del Alcalde. Los datos vienen de Windsor.ai. Para que la clave de Windsor no quede visible en la página, la consulta la hace una función de Supabase llamada `metricas`.

Esta configuración se hace una sola vez y toma unos 10 minutos.

## 1. Copiar la clave de API de Windsor.ai

1. Entra a https://onboard.windsor.ai con la cuenta donde están conectadas la página de Facebook **Mario Meza** y el Instagram **mariomeza.cl**.
2. Busca la sección **API key**. Suele estar en el menú de tu cuenta o en la pantalla de previsualización de datos, en la URL de ejemplo, después de `api_key=`.
3. Copia la clave. **No la pegues en el chat, en WhatsApp ni en GitHub.** Solo va en Supabase (paso 3).

## 2. Publicar la función `metricas`

1. Abre https://supabase.com/dashboard/project/nvbsrcmumrmbyhabtevl/functions
2. Presiona **Deploy a new function** y elige **Via Editor**.
3. Como nombre de la función escribe exactamente `metricas`.
4. Borra el código de ejemplo. Pega todo el contenido de `supabase/functions/metricas/index.ts` y presiona **Deploy function**.
5. Cuando termine, entra a la función, abre **Details** (o **Settings**) y **desactiva Verify JWT**. Presiona **Save**. La función revisa por su cuenta que quien consulta sea un usuario aprobado.

## 3. Guardar la clave como secreto

1. Abre https://supabase.com/dashboard/project/nvbsrcmumrmbyhabtevl/functions/secrets
2. En **Name** escribe `WINDSOR_API_KEY`. En **Value** pega la clave del paso 1.
3. Presiona **Save**.

## 4. Probar

1. Abre la plataforma y presiona **Ctrl+F5**.
2. En el **Dashboard** debe aparecer el panel **Redes sociales** con los totales y los TOP 5.
3. Usa los botones **Esta semana**, **Este mes**, **El mes anterior**, **Próximo mes** y **Este año** para cambiar el período.

## 5. Activar los gráficos de seguidores

Haz estos dos pasos en este orden. Si la función `metricas` ya estaba publicada, no tienes que repetir los pasos 1 a 3.

**5.1. Crear la tabla que guarda el historial de Instagram**

1. Abre https://supabase.com/dashboard/project/nvbsrcmumrmbyhabtevl/sql/new
2. Pega todo el contenido de `supabase/seguidores.sql` y presiona **Run**.
3. Debe aparecer **Success. No rows returned**.

**5.2. Volver a publicar la función**

1. Abre https://supabase.com/dashboard/project/nvbsrcmumrmbyhabtevl/functions/metricas/code
2. Borra todo el código. Pega el contenido de `supabase/functions/metricas/index.ts`.
3. Presiona **Deploy updates**.
4. Revisa en **Details** que **Verify JWT** siga desactivado.

De dónde sale cada dato:

- **Facebook** entrega el total de seguidores de cada día (`page_follows`), también de meses anteriores. El último día disponible es ayer.
- **Instagram** entrega solo el total de hoy (`followers_count`) y los movimientos de los últimos 30 días. Con los que llegaron (`follower_count_1d`) y los que se fueron (`follows_and_unfollows` menos los que llegaron) la función calcula los días anteriores. Esos días se ven con línea punteada y el signo ≈.
- Los gráficos se ven en la pestaña **Métricas**. Cada vez que alguien abre el Dashboard o Métricas, la función guarda los días de Instagram en la tabla. El historial crece desde la primera consulta. Si nadie abre ninguna de las dos durante más de 28 días, los días anteriores a ese plazo quedan sin dato.

## 6. Activar las métricas de cada unidad municipal

La pestaña **Métricas** tiene una subpestaña por unidad. Para que funcionen hay que volver a publicar la función, igual que en el paso 5.2. No hay que ejecutar SQL ni agregar secretos.

- De cada unidad se ve solo **Facebook**, porque en Windsor.ai no están conectadas sus cuentas de Instagram.
- Si la función no está actualizada, las subpestañas de las unidades muestran el aviso «Falta publicar la nueva versión de la función "metricas"». Las métricas del Alcalde siguen funcionando.

## Qué muestra

| Dato | Facebook | Instagram |
|---|---|---|
| Visualizaciones (total) | Impresiones de la página (`page_impressions`) | Visualizaciones de la cuenta (`views`) |
| Interacciones (total) | Interacciones con publicaciones (`page_post_engagements`) | Interacciones totales (`total_interactions`) |
| TOP visualizaciones | Impresiones de cada publicación (`post_impressions`) | Visualizaciones de cada publicación (`media_views`) |
| TOP interacciones | Reacciones, comentarios y compartidos (`post_engagements`) | Me gusta, comentarios, guardados y compartidos (`media_engagement`) |

- **Período actual:** desde el primer día del período hasta hoy, o hasta el último día si el período ya terminó. En **Próximo mes** aún no hay datos de redes.
- **Un mes antes:** las mismas fechas, un mes antes. En **Este año** no se compara, porque los períodos se traslapan. Por ejemplo, del 1 al 21 de diciembre se compara con el 1 al 21 de noviembre.
- **Un año antes:** las mismas fechas, un año antes.
- Los TOP 5 consideran las publicaciones hechas dentro del período.
- La función guarda el resultado por 1 hora. El botón **Actualizar** vuelve a consultar Windsor.ai.

## Si aparece un error

- **"Falta el secreto WINDSOR_API_KEY en Supabase"**: repite el paso 3.
- **"No se pudo conectar con las métricas"**: la función no está publicada o tiene otro nombre (paso 2).
- **"Falta publicar la nueva versión de la función"**: repite el paso 5.2.
- **"Falta la tabla seguidores_diarios"**: repite el paso 5.1.
- **"Sesión no válida"**: revisa que **Verify JWT** esté desactivado (paso 2.5).
- **"Windsor.ai (...) respondió 401" o "403"**: la clave es incorrecta, o el plan de Windsor.ai no incluye acceso por API.
