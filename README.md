# Comunicaciones 2027: plataforma municipal

Plataforma web para el equipo de comunicaciones: efemérides, contenidos de la semana, calendario mensual, registro de actividades anteriores y gestión de usuarios con permisos.

**Costo: $0.** Frontend estático (GitHub Pages, Netlify o Cloudflare Pages) + Supabase plan gratuito (base de datos PostgreSQL + login).

## Qué incluye

| Sección | Qué hace |
|---|---|
| Inicio | Selector Esta semana / Este mes: agenda, contadores, próximas efemérides (30 días) y métricas de Facebook e Instagram vía Windsor.ai (totales comparados con el mes y el año anterior, TOP 5 de interacciones y visualizaciones). Configuración: docs/configurar-metricas.md. |
| Calendario | Vista mensual con actividades, contenidos y efemérides. Clic en un día para ver el detalle. |
| Actividades | Actividades registradas, con búsqueda, filtros (categoría, estado, fechas) y exportación a CSV (Excel). |
| Contenidos | Publicaciones con sus enlaces por red y la carpeta de Drive del material; filtros por red, categoría, estado y fechas; CSV. |
| Efemérides | Fechas anuales por mes, con descripción e idea de contenido. |
| Usuarios y permisos | Solo administradores: aprobar solicitudes y asignar roles. |

### Roles

| Rol | Ver | Crear / editar / eliminar | Gestionar usuarios |
|---|---|---|---|
| Administrador | Sí | Sí | Sí |
| Editor | Sí | Sí | No |
| Lector | Sí | No | No |
| Pendiente | No | No | No |

Los permisos se aplican en la base de datos (Row Level Security), no solo en la pantalla.

## Estructura

```
index.html                    Página única
css/styles.css                Estilos
js/config.js                  Título, claves de Supabase, categorías y canales
js/app.js                     Interfaz y vistas
js/db.js                      Acceso a datos (Supabase o modo demo)
js/efemerides-base.js         Efemérides iniciales (modo demo)
supabase/schema.sql           Tablas, roles y seguridad
supabase/seed_efemerides.sql  Efemérides iniciales (producción)
```

## 1. Probar en modo demo (sin configurar nada)

Con `js/config.js` sin claves, la app funciona con datos de ejemplo guardados en el navegador. Hay que abrirla con un servidor local (no con doble clic, porque usa módulos JavaScript):

```bash
python3 -m http.server 8000
```

Abrir `http://localhost:8000`, entrar como Administrador, Editor o Lector y probar.

## 2. Crear la base de datos en Supabase (gratis)

1. Crear cuenta en https://supabase.com y luego **New project**. Región sugerida: *South America (São Paulo)*. Guardar la contraseña de la base de datos.
2. Ir a **SQL Editor → New query**, pegar el contenido de `supabase/schema.sql` y presionar **Run**.
3. Nueva consulta con `supabase/seed_efemerides.sql` y **Run**.
   Si ejecutaste una versión anterior de `schema.sql`, ejecuta también `supabase/permisos.sql`.
4. Ir a **Project Settings → API** (o **API Keys**) y copiar:
   - **Project URL**
   - **anon public key** (o **publishable key**)
5. Pegarlos en `js/config.js`:

```js
SUPABASE_URL: 'https://xxxxxxxx.supabase.co',
SUPABASE_ANON_KEY: 'eyJ...',   // o 'sb_publishable_...'
```

> La clave *anon/publishable* es pública por diseño. **Nunca** uses la clave `service_role` / `secret` en este archivo.

## 3. Publicar gratis

**Opción A: GitHub Pages**
1. Subir esta carpeta a un repositorio de GitHub.
2. Repositorio → **Settings → Pages** → *Deploy from a branch* → rama `main`, carpeta `/ (root)`.
3. La URL queda como `https://USUARIO.github.io/REPOSITORIO/`.

**Opción B: Netlify**: arrastrar la carpeta en https://app.netlify.com/drop.

Luego, en Supabase → **Authentication → URL Configuration**, poner esa URL en **Site URL** y en **Redirect URLs** (necesario para los correos de confirmación y de recuperación de contraseña).

## 4. Primer administrador y nuevos usuarios

- **La primera cuenta que se registre queda como Administrador automáticamente.** Regístrate tú primero apenas publiques.
- Las siguientes cuentas quedan como **Pendiente**. Entran con “Solicitar acceso” y el administrador les asigna rol en *Usuarios y permisos*.
- “Quitar acceso” elimina el perfil: la persona ya no ve nada. Para borrar la cuenta por completo: Supabase → **Authentication → Users**.

Si necesitas cambiar un rol manualmente (por ejemplo, si te quedaste sin administrador), en el SQL Editor:

```sql
update public.perfiles set rol = 'admin' where email = 'correo@ejemplo.cl';
```

## Límites del plan gratuito (a considerar)

- **Pausa por inactividad:** Supabase pausa los proyectos gratuitos sin uso durante 1 semana. Se reactivan desde el panel. Con uso semanal normal no ocurre.
- **Correos:** el servicio de correo incluido tiene un límite bajo por hora. Como el administrador aprueba cada cuenta, se puede desactivar la confirmación de correo en **Authentication → Sign In / Providers → Email → Confirm email**.
- 500 MB de base de datos: suficiente para decenas de miles de actividades.

## Personalizar

- Título, subtítulo, categorías y canales: `js/config.js`.
- Colores: variables al inicio de `css/styles.css`.
- Efemérides locales de la comuna: agregarlas desde la sección *Efemérides* (ámbito “Local”).
