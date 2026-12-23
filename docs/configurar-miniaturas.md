# Configurar las miniaturas de los contenidos

En **Contenidos Mario Meza**, cada publicación muestra su imagen, en el calendario y en el detalle del día. La función `miniaturas` busca la imagen en Facebook o Instagram, con la misma clave de Windsor.ai que usan las métricas, y guarda una copia en Supabase.

Haz estos pasos una sola vez y en este orden. La función `metricas` ya debe estar funcionando.

## 1. Preparar la base de datos

1. Abre https://supabase.com/dashboard/project/nvbsrcmumrmbyhabtevl/sql/new
2. Pega todo el contenido de `supabase/miniaturas.sql` y presiona **Run**.
3. Debe aparecer **Success. No rows returned**.

## 2. Publicar la función

1. Abre https://supabase.com/dashboard/project/nvbsrcmumrmbyhabtevl/functions
2. Presiona **Deploy a new function** y elige **Via Editor**.
3. Como nombre escribe exactamente `miniaturas`.
4. Borra el código de ejemplo, pega todo el contenido de `supabase/functions/miniaturas/index.ts` y presiona **Deploy function**.
5. En **Details**, desactiva **Verify JWT** y guarda. La función revisa por su cuenta que quien la usa sea Editor o Administrador.

## 3. Traer las imágenes

Abre **Contenidos Mario Meza** y entra a cada mes. La primera vez, las imágenes de ese mes aparecen poco a poco mientras la página sigue abierta. Después quedan guardadas y las ven todos los usuarios.

## Cuándo una publicación queda sin imagen

- No tiene enlace de Facebook ni de Instagram, o aún no se publica.
- Su enlace de Facebook es de los que traen `pfbid`. Ese enlace no indica el número de la publicación, así que la función busca una del mismo día cuyo texto contenga el título. Si hay dudas, la deja sin imagen.
- La publicación fue eliminada de la red.

Si corriges el enlace de un contenido, su imagen se vuelve a buscar al abrir ese mes.

## Si aparece un error

- **"Falta ejecutar supabase/miniaturas.sql"**: repite el paso 1.
- **"Revisa que la función "miniaturas" esté publicada"**: repite el paso 2.
- **"Windsor.ai (...) tardó más de 100 segundos"**: recarga la página e inténtalo de nuevo.
