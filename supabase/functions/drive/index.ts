// =====================================================================
// Función "drive" (Supabase Edge Function)
// Sube material al Google Drive del repositorio sin que cada usuario
// tenga que iniciar sesión en Google. Usa la cuenta configurada en los
// secretos GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET y GOOGLE_REFRESH_TOKEN.
//
// Solo atiende a usuarios con rol editor o admin en la plataforma.
// Los archivos viajan directo del navegador a Google (subida reanudable):
// la función solo prepara las carpetas y abre la sesión de subida.
//
// Acciones (POST JSON):
//   { accion: 'preparar', destino, fecha, titulo }
//       -> { carpeta: {id, url}, subcarpetas: {video, audio, fotos} }
//   { accion: 'iniciar_subida', carpeta_id, nombre, tipo, tamano }
//       -> { upload_url }
//   { accion: 'guardar_copy', carpeta_id, copy, titulo?, fecha? } -> { id, url }  (Copy.docx)
// =====================================================================
import { createClient } from 'npm:@supabase/supabase-js@2';
import { Document, HeadingLevel, Packer, Paragraph, TextRun } from 'npm:docx@9';

const RAIZ = Deno.env.get('DRIVE_CARPETA_RAIZ') || 'Repositorio MM';
const DESTINOS: Record<string, string> = {
  redes: 'Redes Mario Meza',
  prensa: 'Prensa',
  municipalidad: 'Municipalidad de Linares',
};
const SUBCARPETAS_PRENSA = {
  video: 'Video bruto (horizontal)',
  audio: 'Audios declaraciones',
  fotos: 'Fotos prensa',
};
const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio',
  'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
const FOLDER = 'application/vnd.google-apps.folder';

const cors = (origin: string) => ({
  'Access-Control-Allow-Origin': origin || '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Vary': 'Origin',
});

let tokenCache: { token: string; vence: number } | null = null;
async function tokenGoogle(): Promise<string> {
  if (tokenCache && tokenCache.vence > Date.now() + 60_000) return tokenCache.token;
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: Deno.env.get('GOOGLE_CLIENT_ID')!,
      client_secret: Deno.env.get('GOOGLE_CLIENT_SECRET')!,
      refresh_token: Deno.env.get('GOOGLE_REFRESH_TOKEN')!,
      grant_type: 'refresh_token',
    }),
  });
  const j = await r.json();
  if (!r.ok) throw new Error(`Google rechazó la conexión: ${j.error_description || j.error}`);
  tokenCache = { token: j.access_token, vence: Date.now() + j.expires_in * 1000 };
  return j.access_token;
}

async function drive(path: string, init: RequestInit = {}) {
  const token = await tokenGoogle();
  const r = await fetch(`https://www.googleapis.com/drive/v3/${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...(init.headers || {}) },
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`Drive: ${j.error?.message || r.status}`);
  return j;
}

const comillas = (s: string) => s.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
const limpiarNombre = (s: string) => s.replace(/[\/\\:*?"<>|]+/g, '-').replace(/\s+/g, ' ').trim().slice(0, 120);

// Busca una carpeta por nombre dentro de "padre"; si no existe, la crea.
async function carpeta(nombre: string, padre: string | null): Promise<string> {
  const q = `name = '${comillas(nombre)}' and mimeType = '${FOLDER}' and trashed = false and ` +
    (padre ? `'${padre}' in parents` : `'root' in parents`);
  const r = await drive(`files?q=${encodeURIComponent(q)}&fields=files(id)&pageSize=1`);
  if (r.files?.length) return r.files[0].id;
  const c = await drive('files?fields=id', {
    method: 'POST',
    body: JSON.stringify({ name: nombre, mimeType: FOLDER, ...(padre ? { parents: [padre] } : {}) }),
  });
  return c.id;
}

async function preparar({ destino, fecha, titulo }: { destino: string; fecha: string; titulo: string }) {
  if (!DESTINOS[destino]) throw new Error('Destino no válido.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha || '')) throw new Error('Fecha no válida.');
  const [anio, mes] = fecha.split('-');
  const raiz = await carpeta(RAIZ, null);
  const dest = await carpeta(DESTINOS[destino], raiz);
  const a = await carpeta(anio, dest);
  const m = await carpeta(`${mes}-${MESES[Number(mes) - 1]}`, a);
  const act = await carpeta(limpiarNombre(`${fecha} ${titulo || 'Sin título'}`), m);
  const sub: Record<string, string> = {};
  if (destino === 'prensa') {
    for (const [k, n] of Object.entries(SUBCARPETAS_PRENSA)) sub[k] = await carpeta(n, act);
    // El paquete de prensa se comparte con "cualquier persona con el enlace".
    await drive(`files/${act}/permissions`, { method: 'POST', body: JSON.stringify({ role: 'reader', type: 'anyone' }) });
  }
  return { carpeta: { id: act, url: `https://drive.google.com/drive/folders/${act}` }, subcarpetas: sub };
}

async function iniciarSubida(origin: string, { carpeta_id, nombre, tipo, tamano }:
  { carpeta_id: string; nombre: string; tipo: string; tamano: number }) {
  const token = await tokenGoogle();
  const r = await fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id,name,mimeType,size', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json; charset=UTF-8',
      'X-Upload-Content-Type': tipo || 'application/octet-stream',
      ...(tamano ? { 'X-Upload-Content-Length': String(tamano) } : {}),
      // Permite que el navegador suba directo a Google desde la plataforma.
      ...(origin ? { Origin: origin } : {}),
    },
    body: JSON.stringify({ name: limpiarNombre(nombre || 'archivo'), parents: [carpeta_id] }),
  });
  if (!r.ok) throw new Error(`Drive no abrió la subida: ${(await r.text()).slice(0, 200)}`);
  return { upload_url: r.headers.get('Location') };
}

const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

// Arma un documento Word (.docx) con el copy: título, fecha y un párrafo por línea.
async function copyDocx(copy: string, titulo?: string, fecha?: string): Promise<Uint8Array> {
  const hijos: Paragraph[] = [];
  if (titulo) hijos.push(new Paragraph({ heading: HeadingLevel.HEADING_1, children: [new TextRun(titulo)] }));
  if (fecha) hijos.push(new Paragraph({ children: [new TextRun({ text: fecha, italics: true, color: '555555' })] }));
  if (titulo || fecha) hijos.push(new Paragraph({ children: [] }));
  for (const linea of (copy || '').split(/\r?\n/)) hijos.push(new Paragraph({ children: [new TextRun(linea)] }));
  const doc = new Document({
    styles: { default: { document: { run: { font: 'Calibri', size: 24 } } } },
    sections: [{ children: hijos }],
  });
  return new Uint8Array(await Packer.toArrayBuffer(doc));
}

async function guardarCopy({ carpeta_id, copy, titulo, fecha }:
  { carpeta_id: string; copy: string; titulo?: string; fecha?: string }) {
  if (!carpeta_id) throw new Error('Falta la carpeta del copy.');
  const token = await tokenGoogle();
  const nombre = 'Copy.docx';
  const q = `name = '${nombre}' and '${carpeta_id}' in parents and trashed = false`;
  const ex = await drive(`files?q=${encodeURIComponent(q)}&fields=files(id)&pageSize=1`);
  const existe = ex.files?.length ? ex.files[0].id : null;
  const limite = 'limite' + crypto.randomUUID();
  const meta = existe ? { name: nombre } : { name: nombre, parents: [carpeta_id], mimeType: DOCX };
  const cuerpo = new Blob([
    `--${limite}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n`,
    `--${limite}\r\nContent-Type: ${DOCX}\r\n\r\n`,
    await copyDocx(copy, titulo, fecha),
    `\r\n--${limite}--`,
  ]);
  const url = existe
    ? `https://www.googleapis.com/upload/drive/v3/files/${existe}?uploadType=multipart&fields=id,webViewLink`
    : 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,webViewLink';
  const r = await fetch(url, {
    method: existe ? 'PATCH' : 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': `multipart/related; boundary=${limite}` },
    body: cuerpo,
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`Drive no guardó el copy: ${j.error?.message || r.status}`);
  return { id: j.id, url: j.webViewLink || `https://drive.google.com/file/d/${j.id}/view` };
}

Deno.serve(async (req) => {
  const origin = req.headers.get('Origin') || '';
  const h = { ...cors(origin), 'Content-Type': 'application/json' };
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors(origin) });
  try {
    // Verifica que quien llama sea editor o administrador.
    const jwt = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
    const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
    const { data: u, error } = await admin.auth.getUser(jwt);
    if (error || !u?.user) return new Response(JSON.stringify({ error: 'Sesión no válida.' }), { status: 401, headers: h });
    const { data: perfil } = await admin.from('perfiles').select('rol').eq('id', u.user.id).maybeSingle();
    if (!perfil || !['editor', 'admin'].includes(perfil.rol)) {
      return new Response(JSON.stringify({ error: 'Solo editores y administradores pueden subir material.' }), { status: 403, headers: h });
    }

    const body = await req.json();
    let res;
    if (body.accion === 'preparar') res = await preparar(body);
    else if (body.accion === 'iniciar_subida') res = await iniciarSubida(origin, body);
    else if (body.accion === 'guardar_copy') res = await guardarCopy(body);
    else throw new Error('Acción no válida.');
    return new Response(JSON.stringify(res), { headers: h });
  } catch (e) {
    return new Response(JSON.stringify({ error: (e as Error).message }), { status: 400, headers: h });
  }
});
