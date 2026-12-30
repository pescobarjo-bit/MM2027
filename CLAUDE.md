# CLAUDE.md — Comunicaciones 2027

Plataforma interna del equipo de comunicaciones del Alcalde Mario Meza (Linares, Chile): actividades, contenidos, calendario, turnos, efemérides, repositorio de material en Google Drive y métricas de redes.

- Sitio: https://pescobarjo-bit.github.io/MM2027/ (GitHub Pages, rama `main`, carpeta raíz). Enlace corto del equipo: https://bit.ly/mariomeza27
- Backend: Supabase, proyecto `nvbsrcmumrmbyhabtevl`.
- Usuario principal y administrador: Pablo. **Todo lo que ve el usuario va en español**, también los mensajes de error y los commits que él lee.

## Estructura

| Ruta | Qué es |
|---|---|
| `index.html` | Única página. Carga `js/app.js` como módulo ES. |
| `js/app.js` | Toda la interfaz: rutas por hash (`#/inicio`, `#/actividades`…), vistas `vista*()`, formularios en modal (`abrirModal`). |
| `js/db.js` | Acceso a datos. **Dos implementaciones con la misma interfaz**: Supabase y Demo (`localStorage`). |
| `js/config.js` | Título, URL y clave *publishable* de Supabase, listas (categorías, canales, departamentos, turnos). |
| `js/feriados.js` | Feriados nacionales por año (lista fija). Agregar cada año nuevo aquí. |
| `js/redes.js` | Redes sociales y canales de difusión del Alcalde, y redes de las unidades municipales (enlaces e íconos SVG). |
| `css/styles.css` | Estilos. Paleta en variables CSS (`--azul` #0069B3, `--celeste` #00A7E7, `--coral` #FF6A4D). |
| `supabase/*.sql` | Esquema, permisos y cargas de datos. Pablo los ejecuta en el SQL Editor. |
| `supabase/functions/drive` | Edge Function: sube material a Google Drive (secretos `GOOGLE_*`). |
| `supabase/functions/metricas` | Edge Function: métricas y seguidores por día de Facebook e Instagram del Alcalde, y de Facebook de cada unidad municipal (`PAGINAS`), desde Windsor.ai (secreto `WINDSOR_API_KEY`). Guarda el historial de Instagram en `seguidores_diarios`. |
| `supabase/functions/miniaturas` | Edge Function: copia a Supabase Storage la imagen de cada contenido publicado (Windsor.ai, secreto `WINDSOR_API_KEY`). Con `accion: 'contenidos'` registra las publicaciones que falten (botón «Actualizar» de cada día en Contenidos). |
| `supabase/functions/municipales` | Edge Function: registra las publicaciones de Facebook de cada unidad municipal y copia sus imágenes reducidas a Storage (Windsor.ai, secreto `WINDSOR_API_KEY`). |
| `docs/` | Guías paso a paso para Pablo (Drive, métricas, miniaturas). |
| `privacidad.html` | Política de privacidad (la exige la pantalla de consentimiento de Google). |

No hay `package.json`, build ni dependencias: JavaScript puro (ES modules) servido tal cual.

## Reglas del proyecto

### Seguridad (el repositorio y el sitio son públicos)
- **Nunca** escribir en el repositorio claves secretas: `service_role`, `sb_secret_…`, secretos de Google (`GOCSPX-…`), refresh tokens, la clave de Windsor.ai (`api_key=…`). Van solo en **Supabase → Edge Functions → Secrets**.
- La clave `sb_publishable_…` de `js/config.js` es pública por diseño. La seguridad la dan las políticas RLS.
- No entregar tokens de Google ni claves de terceros al navegador. Las llamadas a servicios externos con clave pasan por una Edge Function.
- No pedir a Pablo que pegue claves en el chat.

### Base de datos (Supabase)
- Roles en `perfiles.rol`: `pendiente`, `lector`, `editor`, `admin`. Las políticas usan la función `public.mi_rol()`.
- **Las tablas no traen permisos por defecto** en este proyecto. Cada tabla nueva necesita un `grant … to authenticated`. Si la lee una Edge Function con la clave de servicio, también necesita `grant … to service_role`. (Ejemplo: `materiales.sql` da `select` sobre `perfiles` a `service_role`.)
- Todo SQL debe poder **ejecutarse más de una vez** sin romper nada: `create table if not exists`, `drop policy if exists` antes de `create policy`, `on conflict do nothing` en las cargas.
- Las cargas de datos no deben pisar lo que ya existe (por ejemplo, los turnos usan `on conflict (fecha) do nothing`).
- Antes de entregar un SQL, probarlo contra un Postgres local con un esquema `auth` simulado (`auth.users`, `auth.uid()`). Revisar que cada rol pueda hacer lo que debe y no más.

### Edge Functions
- Verify JWT **desactivado**. Cada función valida el usuario por su cuenta: `auth.getUser(jwt)` con la clave de servicio, y luego `perfiles.rol`.
- Responder siempre `{ error: 'mensaje en español' }` con su código HTTP, y CORS para el origen que llama.
- Pablo las publica copiando el código en el editor del dashboard. **Cada cambio en una función requiere que él la vuelva a publicar**: decírselo siempre, con el enlace *raw* del archivo.
- Revisar la sintaxis antes de subir: `npx -y esbuild@0.24 supabase/functions/<nombre>/index.ts --format=esm > /dev/null`.

### Interfaz (`js/`)
- Cada método nuevo de `db.js` debe existir en **las dos** implementaciones (Supabase y Demo), con la misma forma de respuesta. El modo demo se activa cuando `SUPABASE_URL` está vacío.
- Escapar todo texto que venga de datos con `esc()` antes de ponerlo en HTML.
- Fechas locales con los helpers de `app.js` (`iso`, `parse`, `hoy`, `lunes`, `sumar`). No usar `toISOString()` para fechas del calendario, porque desfasa el día por la zona horaria de Chile.
- Feriados: el día lleva un fondo rojo suave (`--feriado`) y su nombre en letras blancas sobre una etiqueta roja redondeada como la de los turnos, siempre al costado derecho de la fecha y nunca debajo, para que los turnos queden alineados (`cabDia` en las semanas, `feriadoCab` en los meses). En las semanas (Dashboard y Turnos), el día de hoy no lleva la etiqueta «Hoy»: toma el marco y el fondo del color de quien está de turno (`attrsDia`), o azul si no hay turno; en un feriado conserva el fondo rojo. Turnos: azul (Pablo Escobar), amarillo (Manuel Cerda), verde (Mauricio Salazar), gris (`otro`, con nombre libre).
- Diseño: la franja o el borde de color se usa **solo para los turnos**. Etiquetas en gris (`--neutro`), rojo solo para feriados, canceladas y errores, y azul `--azul` para acciones. Espacios en múltiplos de 4 px; letra de 12, 13, 14, 15, 16, 20 y 28 px (10 px solo dentro de las celdas de Turnos). Pesos 400 y 500; 600 solo para títulos y datos clave. Movimiento: solo color, borde, opacidad y `transform`, con la curva `--curva`. Textos cortos (etiquetas, avisos vacíos, campos de búsqueda) sin punto final ni puntos suspensivos.
- Estados de una actividad: van en recuadro. `planificada` se muestra como «Programada» (gris) y pasa sola a «Realizada» (verde, letras blancas) a las 2 horas de su inicio, o al terminar el día si no tiene hora. Se calcula al leer (`cachear`), no se escribe en la base de datos. Los contenidos no cambian solos.
- Dashboard (ruta `#/inicio`): es solo de consulta. No lleva botones para crear, y las fichas se abren en solo lectura (`data-consulta`). Primero va la agenda de la semana en curso; los filtros (`PERIODOS_DASH`) mueven lo que está debajo: totales y métricas de redes. No muestra efemérides ni gráficos de seguidores.
- Métricas (ruta `#/metricas/<unidad>`, todos los roles; sin unidad, el Alcalde): una subpestaña para Mario Meza y una por unidad municipal, con su color. En cada una, primero los totales y los Top 5 (`pintarMetricas`, el mismo panel del Dashboard) y después los seguidores por día, con sus propios filtros (`PERIODOS_MET`, sin «Próximo mes»). Las unidades solo tienen Facebook conectado en Windsor.ai: la función responde `instagram: null` y esa parte no se dibuja. La función devuelve la `unidad` que atendió y la interfaz la compara (`revisarUnidad`), para no mostrar cifras de otra página. El Dashboard sigue siendo solo del Alcalde e igual llama a `seguidores` sin mostrarlo, porque Instagram solo entrega el total del día y así se guarda el historial.
- Contenidos Mario Meza (ruta `#/contenidos`): abre en calendario por mes (`calendarioMes`), con la misma ficha que Contenidos Municipales (clases `muni-*`): imagen, título, enlace a cada red con su logo y la casilla «Destacado» (`actividades.destacado`, `supabase/destacados.sql`), que marcan Editor y Administrador; la vista «Lista» conserva la tabla y «Destacados» reúne los marcados de todos los años. El fondo de cada día es el color de quien está de turno (`con-turno`); en un feriado va dividido en diagonal, mitad rojo y mitad turno. Esto es solo de este calendario. El calendario lee el año completo para mostrar cuántos contenidos hay en cada mes. Al presionar un día o un contenido se abre `abrirDia`, de lectura, con los enlaces a cada red y una miniatura cuadrada a la derecha. Al abrir un mes, `completarMiniaturas` trae las que falten (solo editor y admin). `actividades.miniatura`: `null` sin buscar, `''` no encontrada.
- Contenidos Municipales (ruta `#/municipales/<unidad>`): una subpestaña por unidad (`CONFIG.MUNICIPALES`, en el orden de importancia que dio Pablo), tabla `contenidos_municipales`. Los ids de unidad van también en el SQL y en `CUENTAS` de la función. Calendario con imagen, copy, enlace y la casilla «Destacado», que marcan Editor y Administrador; es la única columna que una persona puede cambiar y ninguna carga la modifica. Filtros: `FILTROS_MUNI`. Se actualiza día por día (`actualizarDia`). Cada unidad lleva el color de su logo (`color`, `color2` y `letra` en `CONFIG.MUNICIPALES`, variables `--unidad*`): en su subpestaña, el mes elegido y los destacados. La letra sobre el color de una unidad es siempre blanca, en toda la plataforma, salvo Seguridad: fondo amarillo #FFED00 con letra azul #2C4491 (`letra`); sobre blanco, su nombre va en azul. Los botones siguen en `--azul`. La primera subpestaña, «Todos» (`CONFIG.MUNICIPALES_TODOS`, ruta `#/municipales/todos`), reúne por día las publicaciones de todas las unidades, sin «Ver más»: la ficha es igual a la de las otras subpestañas y suma, sobre la imagen, un rectángulo del color de la unidad con su nombre en negrita y mayúsculas (`muni-de`). El color va solo en ese rectángulo, no en el fondo de la ficha. Ahí «Actualizar» trae ese día de las 10 unidades, de a tres a la vez.
- Buscador de palabras clave (Contenidos Mario Meza y Contenidos Municipales): al escribir, los resultados de todos los años reemplazan al calendario; al borrar, el calendario vuelve. Busca en el navegador (`palabrasDe`, `menciona`), porque algunas publicaciones usan letras Unicode en negrita (𝗺𝗮𝘀𝗰𝗼𝘁𝗮) que una consulta SQL no encuentra: `simplificar` las pasa a letra simple, en minúscula y sin tildes, y conserva la ñ. Calza al inicio de cada palabra; un espacio pide todas las palabras y una coma, cualquiera. En Municipales cada subpestaña muestra cuántas publicaciones calzan y «Todos» las agrupa por unidad (`muniResultados`). En las vistas «Lista» y «Destacados» de Mario Meza, filtra lo que ya se ve.
- Contenidos Mario Meza y Contenidos Municipales llevan además flechas de mes al final del calendario (`navAbajo`), con el nombre del mes; al usarlas se vuelve al inicio del mes nuevo.
- Windsor.ai entrega todas las páginas conectadas si no se le pide una: cada consulta debe filtrar por cuenta.
- Actividades (ruta `#/actividades`): usa el mismo calendario por mes y la misma ventana del día (`calendarioMes` y `abrirDia` reciben el tipo). Cada actividad es una ficha de dos partes como la de los destacados: arriba «Mario Meza» en azul y la hora, sobre blanco; abajo el título en blanco y el estado en recuadro, sobre `CONFIG.RED_ALCALDE` (#0069B3). No lleva logos, miniaturas ni botón «Actualizar». Suma en su día de publicación los contenidos destacados del Alcalde y de las unidades municipales (`unirDestacados`), en una ficha de dos partes (`destFicha`): arriba el nombre de la red, en su color sobre fondo blanco; abajo el contenido, sobre el color de la red (`CONFIG.RED_ALCALDE`, #0069B3, o el de la unidad). No cuentan como actividades y lo único editable es su nombre: en la ventana del día, «Cambiar nombre» abre `abrirDestacada` (Editor y Administrador). La vista «Lista» conserva la tabla y los períodos (`PERIODOS`).
- Actividades destacadas (ruta `#/destacadas`, `vistaDestacadas`, todos los roles): pestaña propia: reporte histórico de los últimos 2 años, por mes, que sirve para planificar el siguiente. Reúne los contenidos marcados «Destacado» del Alcalde y de las unidades municipales. Lo único editable es el nombre (`abrirDestacada`, columna `nombre_destacado` en las dos tablas, `supabase/nombres_destacados.sql`), para Editor y Administrador: se guarda aparte, el texto de la publicación no cambia y ninguna carga lo toca. El nombre se ve también en el calendario de Actividades. Abre en carta Gantt (`ganttDest`) con 12 columnas, de enero a diciembre, sin separar por años: a Pablo le importa en qué mes se hizo cada actividad. Reúne los dos últimos años, o uno solo con el filtro. Una fila por destacada, en orden de mes y día (dentro del mismo día, el año más antiguo primero) y nunca agrupadas por unidad: los meses separan las filas, el día se escribe una vez y la unidad va en una etiqueta y en la barra, con su color. Sin la hora. La barra ocupa solo la columna de su mes y lleva el año dentro. Al presionar un mes se ven sus días, de los mismos años: la barra ocupa su día y el año va al costado. La vista «Lista» los muestra de todos los años, del más reciente al más antiguo. El día es el de la publicación, no el de la actividad.
- Botón «Actualizar» (`actualizarDia`): solo por día, en Contenidos Mario Meza y en Contenidos Municipales, para Editor y Administrador. Pablo pidió quitar los botones que traían varios días o el mes completo: no volver a ponerlos. Va como ícono en cada día del calendario hasta hoy (`botonActDia`; en el teléfono no se muestra) y como botón verde (`--verde`) en la ventana del día (`botonActVentana`). En Contenidos agrega lo que falta y completa solo campos vacíos; un programado que ya está en la red pasa a publicado. Ante la duda no agrega: devuelve la publicación en `dudosos`. Escribe con la sesión del usuario (RLS), no con la clave de servicio.
- Redes (ruta `#/redes`, `vistaRedes`): todas las redes y canales del Alcalde en una sola fila (en pantallas chicas pasa a más filas); abajo, una ficha por unidad municipal con su Facebook y su Instagram (`REDES_MUNICIPALES`).
- Gráficos: SVG propio, sin librerías (`graficoSeguidores`). Un gráfico por red, línea azul, globo al pasar el cursor y tabla con los mismos datos. Lo estimado va punteado y con ≈.
- El responsable de una actividad es un departamento o «Externo», nunca un funcionario de comunicaciones (`responsableDe`).
- Íconos: de línea, con `icono('nombre')` de `app.js`. No usar emojis. Los contenidos llevan el ícono `contenido`; las actividades no llevan ícono.
- Turnos (ruta `#/turnos`): entre los feriados legales y el calendario anual va la semana en curso, de lunes a domingo (`semanaTurnos`), solo de lectura. Parte siempre en la semana de hoy, aunque se mire otro año; sus flechas llegan hasta las semanas del primer y del último turno registrado (`limitesTurnos`), y «Hoy» vuelve a la actual. Se actualiza al cambiar un turno en el calendario.
- Pablo pidió quitar la pestaña «Repositorio»: el material se ve y se sube solo desde la ficha de cada actividad o contenido (y la columna Drive de la vista «Lista» de Contenidos). `#/repositorio` lleva a Contenidos.
- Subir material: el botón está en la ficha al crear y al editar (`abrirActividad`), para Editor y Administrador. El material necesita una ficha guardada (`actividad_id`), así que al presionarlo se crea la ficha nueva, o se guardan los cambios pendientes, y luego se abre `abrirSubida`.
- Permisos en la interfaz con `puedeEditar()` / `esAdmin()`, pero la regla real siempre está en RLS.
- Vista por rol (ruta `#/roles`, `vistaRoles`, solo Administrador): tabla de lo que puede hacer cada rol (`PERMISOS`, actualizarla cuando cambie un permiso) y botones para mirar la plataforma como Editor, Lector o Pendiente (`verComo`). Cambia solo `state.perfil.rol`: la sesión sigue siendo la del Administrador, por eso `state.db` pasa a un proxy que rechaza los métodos que escriben (`ESCRIBE`; un método nuevo que escriba debe calzar ahí). La banda de abajo vuelve a Administrador; recargar también.
- Permisos acordados con Pablo (`supabase/permisos_por_rol.sql`): el Lector no ve el material en Drive ni los feriados legales, y no exporta a CSV. El Editor crea, edita y elimina contenidos; las actividades solo las ve, pero puede subirles material. Las actividades, las efemérides, los turnos, los feriados legales y los usuarios los gestiona solo el Administrador. La pestaña «Usuarios y permisos» la ven todos los roles, pero solo el Administrador cambia roles y quita accesos (`supabase/usuarios_solo_lectura.sql`).

## Cómo probar

Revisar la sintaxis de cada archivo JS modificado (los archivos son módulos ES; `node --check archivo.js` **no** detecta sus errores en Node 22, hay que pasarlos por stdin):
```bash
for f in js/*.js; do node --input-type=module --check < "$f" || echo "ERROR en $f"; done
```

Hooks automáticos (`.claude/settings.json`):
- `bloquear-secretos.mjs` (antes de editar): rechaza ediciones que escriban el valor de una clave secreta.
- `revisar-sintaxis.mjs` (después de editar): revisa la sintaxis de `js/*.js` y de `supabase/functions/**/*.ts`.

Probar en modo demo con Playwright (ya instalado en el entorno):
```bash
mkdir -p /tmp/demo && cp -r index.html privacidad.html js css /tmp/demo/
sed -i "s|SUPABASE_URL: *'[^']*'|SUPABASE_URL: ''|" /tmp/demo/js/config.js
cd /tmp/demo && python3 -m http.server 8765
```
Abrir `http://localhost:8765/`, entrar con el botón **Administrador** (`[data-demo=admin]`), recorrer las secciones tocadas y comprobar que **no haya errores en la consola**. Probar también los roles Editor y Lector cuando el cambio toca permisos.

## Forma de trabajo

- Trabajar en una rama y abrir un Pull Request. **Pablo revisa y hace el merge** a `main`; no hacer merge por él.
- Después del merge, GitHub Pages tarda unos 2 minutos. Pablo debe presionar **Ctrl+F5** para ver los cambios.
- Si un cambio necesita pasos manuales (ejecutar un SQL, publicar una función, agregar un secreto), dejar una guía en `docs/` y decir en el PR que esos pasos van **antes** del merge.
- Pablo prefiere explicaciones precisas y paso a paso, con enlaces directos al dashboard de Supabase o de Google.
