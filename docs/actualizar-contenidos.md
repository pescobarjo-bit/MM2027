# Botón «Actualizar» de Contenidos

Trae a **Contenidos** lo publicado en Facebook e Instagram en los últimos 7 días, contando hoy. Lo ven el Administrador y los Editores.

## Antes de usarlo por primera vez

El botón usa la función `miniaturas`, que debe estar en su versión nueva:

1. Abre https://supabase.com/dashboard/project/nvbsrcmumrmbyhabtevl/functions/miniaturas/code
2. Borra el código, pega todo el contenido de https://raw.githubusercontent.com/pescobarjo-bit/MM2027/main/supabase/functions/miniaturas/index.ts y presiona **Deploy updates**.

No hay que ejecutar ningún SQL.

## Qué hace

Revisa esos 7 días y:

- **Agrega** las publicaciones que no están, como contenido publicado, con fecha, hora, texto y enlaces. La misma publicación en Facebook e Instagram queda como un solo contenido. La categoría y el responsable quedan vacíos, porque las redes no los entregan.
- **Completa** los enlaces de Facebook o Instagram que falten en los contenidos que ya están. Si un contenido programado ya aparece en la red, pasa a publicado.
- **No borra ni reemplaza** títulos, textos, categorías ni enlaces ya escritos.

Puede tardar un par de minutos. Se puede cambiar de sección, pero no cerrar ni recargar la página. Las imágenes se traen después, al abrir cada mes.

## Publicaciones sin agregar

Algunos enlaces de Facebook (los que traen `pfbid`) no indican de qué publicación son. Si cerca de ese día hay una publicación que podría ser esa, el botón no la agrega, para no duplicarla, y la muestra en una lista. Si de verdad falta, regístrala con **+ Registrar contenido** y su enlace.

## Ten en cuenta

- Si eliminas un contenido que sigue publicado en la red, el botón lo vuelve a agregar.
- TikTok, YouTube y las historias no se traen.
- Si pasa más de una semana sin que nadie lo presione, lo publicado antes de esos 7 días no se trae.
- Si no se pudo leer una red, el aviso lo indica. Presiona **Actualizar** otra vez: lo que ya se agregó no se repite.
