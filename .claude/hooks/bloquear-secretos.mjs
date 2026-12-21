#!/usr/bin/env node
// Hook PreToolUse (Edit / Write / MultiEdit).
// El repositorio y el sitio son PÚBLICOS: bloquea cualquier edición que
// escriba el VALOR de una clave secreta. Los nombres de variables
// (por ejemplo SUPABASE_SERVICE_ROLE_KEY o WINDSOR_API_KEY) sí se permiten;
// lo que se bloquea es la clave misma. Las claves van solo en
// Supabase > Edge Functions > Secrets.
//
// Código de salida 2 = bloquear; el mensaje de stderr se le muestra a Claude.

const PATRONES = [
  [/sb_secret_[A-Za-z0-9_-]{10,}/, 'clave secreta de Supabase (sb_secret_…)'],
  [/eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/, 'token JWT (posible service_role de Supabase)'],
  [/GOCSPX-[A-Za-z0-9_-]{10,}/, 'secreto de cliente de Google (GOCSPX-…)'],
  [/\b1\/\/0[A-Za-z0-9_-]{20,}/, 'refresh token de Google (1//0…)'],
  [/ya29\.[A-Za-z0-9_-]{20,}/, 'access token de Google (ya29.…)'],
  [/api_key=[A-Za-z0-9]{16,}/, 'clave de API escrita en una URL (api_key=…)'],
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, 'clave privada'],
];

let entrada = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (c) => { entrada += c; });
process.stdin.on('end', () => {
  let datos;
  try { datos = JSON.parse(entrada); } catch { process.exit(0); }
  const t = datos.tool_input || {};
  const textos = [t.content, t.new_string, ...(Array.isArray(t.edits) ? t.edits.map((e) => e.new_string) : [])]
    .filter((x) => typeof x === 'string');
  for (const texto of textos) {
    for (const [re, nombre] of PATRONES) {
      if (re.test(texto)) {
        process.stderr.write(
          `Edición bloqueada en ${t.file_path || 'el archivo'}: contiene una ${nombre}.\n` +
          'El repositorio es público. Las claves van solo en Supabase > Edge Functions > Secrets ' +
          'y se leen con Deno.env.get(...). Quita el valor y usa el nombre del secreto.\n');
        process.exit(2);
      }
    }
  }
  process.exit(0);
});
