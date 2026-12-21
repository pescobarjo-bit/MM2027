# Configurar las métricas de redes (Windsor.ai)

La pantalla de **Inicio** muestra las métricas de Facebook e Instagram del Alcalde. Los datos vienen de Windsor.ai. Para que la clave de Windsor no quede visible en la página, la consulta la hace una función de Supabase llamada `metricas`.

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
2. En **Inicio** debe aparecer el panel **Redes sociales** con los totales y los TOP 5.
3. Usa los botones **Esta semana** y **Este mes** para cambiar el período.

## Qué muestra

| Dato | Facebook | Instagram |
|---|---|---|
| Visualizaciones (total) | Impresiones de la página (`page_impressions`) | Visualizaciones de la cuenta (`views`) |
| Interacciones (total) | Interacciones con publicaciones (`page_post_engagements`) | Interacciones totales (`total_interactions`) |
| TOP visualizaciones | Impresiones de cada publicación (`post_impressions`) | Visualizaciones de cada publicación (`media_views`) |
| TOP interacciones | Reacciones, comentarios y compartidos (`post_engagements`) | Me gusta, comentarios, guardados y compartidos (`media_engagement`) |

- **Período actual:** desde el lunes (semana) o desde el día 1 (mes) hasta hoy.
- **Mes anterior:** las mismas fechas, un mes antes. Por ejemplo, del 1 al 21 de diciembre se compara con el 1 al 21 de noviembre.
- **Año anterior:** las mismas fechas, un año antes.
- Los TOP 5 consideran las publicaciones hechas dentro del período.
- La función guarda el resultado por 1 hora. El botón **Actualizar** vuelve a consultar Windsor.ai.

## Si aparece un error

- **"Falta el secreto WINDSOR_API_KEY en Supabase"**: repite el paso 3.
- **"No se pudo conectar con las métricas"**: la función no está publicada o tiene otro nombre (paso 2).
- **"Sesión no válida"**: revisa que **Verify JWT** esté desactivado (paso 2.5).
- **"Windsor.ai (...) respondió 401" o "403"**: la clave es incorrecta, o el plan de Windsor.ai no incluye acceso por API.
