#!/usr/bin/env node
// Hook PostToolUse (Edit / Write / MultiEdit).
// Revisa la sintaxis del archivo recién editado:
//   - js/*.js y .claude/hooks/*.mjs -> node --input-type=module --check (por stdin)
//     (ojo: "node --check archivo.js" NO detecta errores en módulos ES en Node 22)
//   - supabase/functions/**/*.ts   -> esbuild (vía npx); si no se puede descargar, se omite
// Si hay un error, sale con código 2 y Claude ve el mensaje para corregirlo.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

let entrada = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (c) => { entrada += c; });
process.stdin.on('end', () => {
  let datos;
  try { datos = JSON.parse(entrada); } catch { process.exit(0); }
  const archivo = (datos.tool_input || {}).file_path || '';
  const ruta = archivo.replace(/\\/g, '/');

  let r = null;
  if (/\/js\/[^/]+\.m?js$/.test(ruta) || /\.claude\/hooks\/[^/]+\.mjs$/.test(ruta)) {
    let codigo;
    try { codigo = readFileSync(archivo, 'utf8'); } catch { process.exit(0); }
    r = spawnSync(process.execPath, ['--input-type=module', '--check'], { input: codigo, encoding: 'utf8' });
  } else if (/\/supabase\/functions\/.+\.ts$/.test(ruta)) {
    r = spawnSync('npx', ['--yes', 'esbuild@0.24', archivo, '--format=esm', '--log-level=error'],
      { encoding: 'utf8', timeout: 25000, shell: process.platform === 'win32' });
    // Sin red o sin npx: no bloquear el trabajo por eso.
    if (r.error || (r.status !== 0 && !/ERROR/.test(r.stderr || ''))) process.exit(0);
  }
  if (!r || r.status === 0) process.exit(0);

  const detalle = (r.stderr || r.stdout || '').trim().split('\n').slice(0, 12).join('\n');
  process.stderr.write(`Error de sintaxis en ${archivo}:\n${detalle}\n`);
  process.exit(2);
});
