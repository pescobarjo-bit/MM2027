# Conectar el Repositorio con Google Drive

Esta guía se sigue una sola vez. Usa la cuenta **pescobarjo@gmail.com**. Todo el material quedará en el Drive de esa cuenta, en la carpeta **Repositorio MM**:

```
Repositorio MM/
├── Redes Mario Meza/        2027/01-Enero/2027-01-15 Inauguración plaza/
├── Prensa/                  2027/01-Enero/2027-01-15 Inauguración plaza/
│                              ├── Video bruto (horizontal)/
│                              ├── Audios declaraciones/
│                              ├── Fotos prensa/
│                              └── Comunicado.pdf, copy.txt
└── Municipalidad de Linares/ 2027/01-Enero/...
```

> **Importante:** el *Client Secret* y el *Refresh token* son como una contraseña de tu Drive. Pégalos **solo** en los Secrets de Supabase (parte B). No los envíes por chat, correo ni GitHub.

---

## A. Google Cloud: crear la conexión con Drive (unos 10 minutos)

1. Entra a https://console.cloud.google.com con **pescobarjo@gmail.com**.
2. Arriba, en el selector de proyectos, haz clic en **Nuevo proyecto**. Llámalo `Plataforma MM` y presiona **Crear**. Asegúrate de que quede seleccionado.
3. Activa la API de Drive. Abre https://console.cloud.google.com/apis/library/drive.googleapis.com y presiona **Habilitar**.
4. Configura la pantalla de consentimiento. Abre https://console.cloud.google.com/auth/overview y presiona **Comenzar**.
   - Nombre de la app: `Plataforma MM`. Correo de asistencia: el tuyo.
   - Público: **Externo**.
   - Información de contacto: tu correo. Acepta y presiona **Crear**.
5. Agrega el permiso. En el menú izquierdo entra a **Acceso a los datos** y presiona **Agregar o quitar permisos**. Busca `.../auth/drive.file`, márcalo y presiona **Actualizar** y luego **Guardar**.
   - Este permiso solo deja a la plataforma ver los archivos que ella misma crea. No puede ver el resto de tu Drive.
6. Publica la app. Primero entra a **Desarrollo de la marca** y completa el nombre de la app (`Plataforma MM`), el correo de asistencia y el correo de contacto del desarrollador. No subas un logo, porque exige verificación. Presiona **Guardar**. Luego entra a **Público** y presiona **Publicar app** y luego **Confirmar**. Si no la publicas, la conexión se corta a los 7 días.
7. Crea las credenciales. Entra a **Clientes**, presiona **Crear cliente** y completa:
   - Tipo de aplicación: **Aplicación web**. Nombre: `Plataforma MM`.
   - En **URIs de redireccionamiento autorizados**, agrega `https://developers.google.com/oauthplayground`.
   - Presiona **Crear**. Copia el **ID de cliente** y el **Secreto del cliente** en un lugar seguro.
8. Obtén el *Refresh token*:
   1. Abre https://developers.google.com/oauthplayground
   2. Haz clic en el engranaje ⚙ (arriba a la derecha) y marca **Use your own OAuth credentials**. Pega el **ID de cliente** y el **Secreto del cliente**.
   3. A la izquierda, en *Step 1*, escribe `https://www.googleapis.com/auth/drive.file` en el recuadro de abajo y presiona **Authorize APIs**.
   4. Entra con **pescobarjo@gmail.com**. Si Google advierte que la app no está verificada, presiona **Avanzado** y luego **Ir a Plataforma MM**. Es tu propia app. Después presiona **Continuar**.
   5. En *Step 2*, presiona **Exchange authorization code for tokens**. Copia el valor de **Refresh token**.

---

## B. Supabase: crear la tabla, la función y los secretos

1. **Crear la tabla.** Abre el [SQL Editor](https://supabase.com/dashboard/project/nvbsrcmumrmbyhabtevl/sql/new), pega el contenido de `supabase/materiales.sql` y presiona **Run**.
2. **Crear la función "drive".**
   1. Abre https://supabase.com/dashboard/project/nvbsrcmumrmbyhabtevl/functions
   2. Presiona **Deploy a new function** y elige **Via Editor**.
   3. Nombre de la función: `drive`, exactamente así.
   4. Borra el código de ejemplo. Pega todo el contenido de `supabase/functions/drive/index.ts` y presiona **Deploy function**.
   5. Dentro de la función, entra a **Details** (o **Settings**). Desactiva **Verify JWT with legacy secret** (también puede llamarse *Enforce JWT verification*) y guarda. La función ya revisa por su cuenta que quien sube sea editor o administrador.
3. **Agregar los secretos.** Abre https://supabase.com/dashboard/project/nvbsrcmumrmbyhabtevl/functions/secrets y agrega:

   | Nombre | Valor |
   |---|---|
   | `GOOGLE_CLIENT_ID` | El ID de cliente del paso A.7 |
   | `GOOGLE_CLIENT_SECRET` | El secreto del cliente del paso A.7 |
   | `GOOGLE_REFRESH_TOKEN` | El refresh token del paso A.8 |

   Presiona **Save**.

---

## C. Probar

1. Haz merge del PR y presiona **Ctrl + F5** en la plataforma.
2. Abre una actividad en **Actividades**, presiona **Editar** y presiona **⬆ Subir material**.
3. Elige el destino, adjunta una foto pequeña, escribe un copy y presiona **Subir a Drive**.
4. Revisa que en tu Drive aparezca **Repositorio MM**, con la carpeta de la actividad.

**Compartir con el equipo.** En Drive, comparte la carpeta **Repositorio MM** con las cuentas de Manuel y Mauricio, como *Lector* o *Editor*. Así pueden abrir los enlaces de Redes y de Municipalidad. Las carpetas de **Prensa** se comparten solas con "cualquier persona con el enlace".

## Si algo falla

- **"No se pudo conectar con el repositorio"**: la función `drive` no está publicada o tiene otro nombre (parte B.2).
- **"Sesión no válida"**: revisa que esté desactivado *Verify JWT* (B.2.5).
- **"Google rechazó la conexión: invalid_grant"**: el refresh token venció o es incorrecto. Revisa que la app esté publicada (A.6) y repite A.8.
- **Error al subir un archivo grande**: envíame el mensaje exacto que aparece en pantalla.
