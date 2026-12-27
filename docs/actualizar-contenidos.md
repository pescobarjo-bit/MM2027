# Botón «Actualizar» de cada día

Trae de las redes lo publicado en un solo día. Está en **Contenidos Mario Meza** (Facebook e Instagram) y en **Contenidos Municipales** (Facebook de cada unidad). Lo ven el Administrador y los Editores.

## Dónde está

- En el calendario, cada día hasta hoy tiene el ícono de actualizar a la derecha de la fecha.
- Al abrir un día, el botón verde **Actualizar** está al final de la ventana. En el teléfono se usa este.

Ningún botón trae varios días a la vez: si faltan publicaciones de varios días, actualiza cada uno.

## Antes de usarlo por primera vez

El botón de Contenidos Mario Meza usa la función `miniaturas`, que debe estar en su versión nueva:

1. Abre https://supabase.com/dashboard/project/nvbsrcmumrmbyhabtevl/functions/miniaturas/code
2. Borra el código, pega todo el contenido de https://raw.githubusercontent.com/pescobarjo-bit/MM2027/main/supabase/functions/miniaturas/index.ts y presiona **Deploy updates**.

No hay que ejecutar ningún SQL.

## Qué hace en Contenidos Mario Meza

- **Agrega** las publicaciones que no están, como contenido publicado, con fecha, hora, texto y enlaces. La misma publicación en Facebook e Instagram queda como un solo contenido. La categoría y el responsable quedan vacíos, porque las redes no los entregan.
- **Completa** los enlaces de Facebook o Instagram que falten en los contenidos que ya están. Si un contenido programado ya aparece en la red, pasa a publicado.
- **No borra ni reemplaza** títulos, textos, categorías ni enlaces ya escritos.
- Muestra lo que otra persona del equipo haya registrado mientras la página estaba abierta. En la ventana de un día futuro solo hace esto.

La respuesta de las redes se guarda 10 minutos. Si acabas de publicar algo y ya habías actualizado ese día, espera ese tiempo antes de presionarlo otra vez.

## Qué hace en Contenidos Municipales

Agrega las publicaciones de Facebook que falten de la unidad que estás viendo. En **Todos** revisa las 10 unidades: si una falla, sigue con las demás y el aviso dice cuál faltó. No cambia las casillas «Destacado».

## Publicaciones sin agregar

Algunos enlaces de Facebook (los que traen `pfbid`) no indican de qué publicación son. Si cerca de ese día hay una publicación del Alcalde que podría ser esa, el botón no la agrega, para no duplicarla, y la muestra en una lista. Si de verdad falta, regístrala con **+ Registrar contenido** y su enlace.

## Ten en cuenta

- Se puede cambiar de sección mientras actualiza, pero no cerrar ni recargar la página. Las imágenes nuevas aparecen poco después.
- Si eliminas un contenido que sigue publicado en la red, el botón lo vuelve a agregar.
- TikTok, YouTube y las historias no se traen.
- Si no se pudo leer una red, el aviso lo indica. Presiona **Actualizar** otra vez: lo que ya se agregó no se repite.
