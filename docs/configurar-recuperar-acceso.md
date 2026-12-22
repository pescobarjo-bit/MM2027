# Contraseña olvidada y «Quitar acceso»

## Paso 1. Antes del merge: agregar el rol «Sin acceso» (1 minuto)

1. Abre el código, selecciónalo todo (**Ctrl+A**) y cópialo: https://raw.githubusercontent.com/pescobarjo-bit/MM2027/claude/recuperar-acceso/supabase/quitar_acceso.sql
2. Pégalo en https://supabase.com/dashboard/project/nvbsrcmumrmbyhabtevl/sql/new y presiona **Run**.
3. Debe aparecer **Success. No rows returned**. Después haz el merge.

Desde entonces, «Quitar acceso» deja a la persona en la lista como **Sin acceso**. Para devolverle el acceso, elige otro rol en su fila.

## Paso 2. Enviar los correos desde Gmail (10 minutos)

Mientras no se configure un servicio propio, Supabase envía correos solo a los miembros del equipo de la cuenta de Supabase. Al resto les rechaza el envío, y no reciben el enlace para recuperar la contraseña. Este paso no bloquea el merge.

**En Google** (con la cuenta que enviará los correos):

1. Activa la verificación en dos pasos, si no la tienes: https://myaccount.google.com/signinoptions/two-step-verification
2. Entra a https://myaccount.google.com/apppasswords, escribe el nombre `Supabase` y presiona **Crear**.
3. Google muestra una clave de 16 letras. Cópiala. No la pegues en el chat ni en el repositorio.

**En Supabase**:

4. Abre https://supabase.com/dashboard/project/nvbsrcmumrmbyhabtevl/auth/smtp y activa **Enable custom SMTP**.
5. Completa los campos:

| Campo | Valor |
| --- | --- |
| Sender email | La dirección de Gmail del paso 1 |
| Sender name | Comunicaciones 2027 |
| Host | `smtp.gmail.com` |
| Port number | `465` |
| Username | La misma dirección de Gmail |
| Password | La clave de 16 letras, sin espacios |

6. Presiona **Save changes**.

Referencia: https://supabase.com/docs/guides/troubleshooting/using-google-smtp-with-supabase-custom-smtp-ZZzU4Y

## Paso 3. Probar

1. Abre la plataforma en una ventana de incógnito y presiona **Olvidé mi contraseña**.
2. Escribe tu correo y presiona **Enviar enlace**. Revisa también la carpeta de spam.
3. Abre el enlace del correo. Debe aparecer la pantalla **Contraseña nueva**.
4. Escribe la contraseña dos veces y presiona **Guardar contraseña**. Entrarás a la plataforma.

Si el enlace venció o ya se usó, la plataforma lo avisa y hay que pedir otro.
