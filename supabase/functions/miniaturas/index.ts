// =====================================================================
// Función "miniaturas" (Supabase Edge Function)
// Busca en Windsor.ai la imagen de los contenidos publicados y guarda una
// copia en Supabase Storage (bucket "miniaturas"). Los enlaces de imagen de
// Facebook e Instagram caducan a los pocos días, por eso se copian.
//
// Requiere: secreto WINDSOR_API_KEY (el mismo de "metricas") y haber
// ejecutado supabase/miniaturas.sql. Atiende a editor y admin.
//
// POST JSON { desde: 'YYYY-MM-DD', hasta: 'YYYY-MM-DD', omitir?: [id] }  (máximo 31 días)
//   -> { miniaturas: { [id]: archivo | '' }, fallidos: [id], pendientes: n, errores: [] }
// Trabaja por tandas: mientras "pendientes" sea mayor que 0, se vuelve a llamar.
// =====================================================================
import { createClient } from 'npm:@supabase/supabase-js@2';

const WINDSOR = 'https://connectors.windsor.ai';
const TIEMPO_MAX_MS = 100_000; // tiempo máximo por consulta a Windsor
const CACHE_MS = 10 * 60 * 1000;
const TANDA = 30; // imágenes por llamada
const EN_PARALELO = 6;
const PESO_MAX = 5 * 1024 * 1024;
const DIAS_ESPERA = 3; // antes de este plazo no se da por perdida una imagen
const EXTENSIONES: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/avif': 'avif' };

const cors = (origin: string) => ({
  'Access-Control-Allow-Origin': origin || '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Vary': 'Origin',
});

type Fila = Record<string, unknown>;
export type Contenido = { id: string; fecha: string; titulo: string; enlace_facebook: string | null; enlace_instagram: string | null };
export type Publicacion = { clave: string; fecha: string; texto: string; imagen: string };

const cache = new Map<string, { vence: number; filas: Fila[] }>();

async function windsor(conector: string, campos: string[], desde: string, hasta: string): Promise<Fila[]> {
  const llave = `${conector}|${desde}|${hasta}`;
  const previo = cache.get(llave);
  if (previo && previo.vence > Date.now()) return previo.filas;
  const clave = Deno.env.get('WINDSOR_API_KEY');
  if (!clave) throw new Error('Falta el secreto WINDSOR_API_KEY en Supabase.');
  const url = `${WINDSOR}/${conector}?` + new URLSearchParams({ api_key: clave, date_from: desde, date_to: hasta, fields: campos.join(',') });
  let res: Response;
  try {
    res = await fetch(url, { signal: AbortSignal.timeout(TIEMPO_MAX_MS) });
  } catch (e) {
    // El mensaje original puede traer la dirección con la clave: no se reenvía.
    throw new Error((e as Error).name === 'TimeoutError'
      ? `Windsor.ai (${conector}) tardó más de ${TIEMPO_MAX_MS / 1000} segundos.`
      : `No se pudo conectar con Windsor.ai (${conector}).`);
  }
  const j = await res.json().catch(() => ({}));
  if (!res.ok || !Array.isArray(j.data)) throw new Error(`Windsor.ai (${conector}) respondió ${res.status}.`);
  cache.set(llave, { vence: Date.now() + CACHE_MS, filas: j.data });
  return j.data;
}

// --- Fechas -----------------------------------------------------------
const valida = (s: unknown) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
const aDias = (s: string) => Date.parse(`${s}T00:00:00Z`) / 86_400_000;
const sumarDias = (s: string, n: number) => new Date((aDias(s) + n) * 86_400_000).toISOString().slice(0, 10);
// Las redes entregan la hora en UTC; los contenidos usan el día de Chile.
const diaChile = (s: unknown) => {
  const d = new Date(String(s || '').replace(/([+-]\d{2})(\d{2})$/, '$1:$2'));
  return isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-CA', { timeZone: 'America/Santiago' });
};

// --- Cruce entre contenidos y publicaciones -----------------------------
// Identificador que comparten el enlace guardado y el que entrega la red.
export function claveDe(url: unknown): string | null {
  const u = String(url || '');
  const ig = u.match(/instagram\.com\/(?:[\w.]+\/)?(?:p|reel|reels|tv)\/([\w-]+)/);
  if (ig) return `ig:${ig[1]}`;
  const fb = u.match(/\/(?:reel|videos|posts)\/(?:[^/?]*\/)?(\d{6,})/) || u.match(/[?&](?:v|story_fbid|fbid|content_id)=(\d{6,})/);
  return fb ? `fb:${fb[1]}` : null;
}

const COMUNES = new Set(['para', 'como', 'este', 'esta', 'esto', 'desde', 'hasta', 'sobre', 'entre', 'nuestro', 'nuestra',
  'nuestros', 'nuestras', 'linares', 'alcalde', 'mario', 'meza', 'publicacion', 'texto', 'todos', 'todas', 'gran']);
// NFKD convierte las letras decoradas (𝐋𝐈𝐍𝐀𝐑𝐄𝐒) en letras normales.
const palabras = (s: string) => [...new Set((s.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().match(/[a-z0-9]+/g) || [])
  .filter((p) => (p.length >= 4 || /^\d{2,}$/.test(p)) && !COMUNES.has(p)))];
const parecidas = (a: string, b: string) => a === b || (Math.min(a.length, b.length) >= 5 && (a.startsWith(b) || b.startsWith(a)));

// Parte del título que aparece en el texto de la publicación (0 a 1).
export function parecido(titulo: string, texto: string): number {
  const t = palabras(titulo);
  if (!t.length) return 0;
  const p = palabras(texto);
  return t.filter((x) => p.some((y) => parecidas(x, y))).length / t.length;
}

// Devuelve, por contenido, las imágenes candidatas en orden de preferencia.
// 1) Por enlace. 2) Los enlaces "pfbid" de Facebook no traen el número de la
// publicación: se busca una del mismo día cuyo texto contenga el título.
export function cruzar(contenidos: Contenido[], publicaciones: Publicacion[]): Map<string, string[]> {
  const porClave = new Map(publicaciones.map((p) => [p.clave, p]));
  const out = new Map<string, string[]>();
  const usadas = new Set<string>();
  const faltan: Contenido[] = [];
  for (const c of contenidos) {
    const encontradas = [claveDe(c.enlace_facebook), claveDe(c.enlace_instagram)]
      .map((k) => (k ? porClave.get(k) : undefined)).filter((p): p is Publicacion => Boolean(p));
    if (encontradas.length) {
      encontradas.forEach((p) => usadas.add(p.clave));
      out.set(c.id, encontradas.map((p) => p.imagen));
    } else if (/pfbid|fb\.watch/.test(c.enlace_facebook || '')) faltan.push(c);
  }
  const libres = publicaciones.filter((p) => p.clave.startsWith('fb:') && !usadas.has(p.clave));
  const pares = faltan.flatMap((c) => {
    const mejores = libres
      .map((p) => ({ c, p, dias: Math.abs(aDias(p.fecha) - aDias(c.fecha)), nota: parecido(c.titulo, p.texto) }))
      .filter((x) => x.dias <= 1 && x.nota >= (x.dias ? 0.99 : 0.5))
      .sort((a, b) => a.dias - b.dias || b.nota - a.nota);
    if (!mejores.length) return [];
    // Empate entre publicaciones con textos distintos: mejor sin imagen que con una equivocada.
    const [m, s] = mejores;
    if (s && s.dias === m.dias && s.nota === m.nota && s.p.texto.slice(0, 80) !== m.p.texto.slice(0, 80)) return [];
    return [m];
  }).sort((a, b) => b.nota - a.nota || a.dias - b.dias);
  for (const { c, p } of pares) {
    if (usadas.has(p.clave)) continue;
    usadas.add(p.clave);
    out.set(c.id, [p.imagen]);
  }
  return out;
}

// --- Imágenes -----------------------------------------------------------
async function descargar(url: string): Promise<{ datos: ArrayBuffer; tipo: string } | null> {
  try {
    const u = new URL(url);
    if (u.protocol !== 'https:' || !/\.(fbcdn\.net|cdninstagram\.com)$/.test(u.hostname)) return null;
    const res = await fetch(u, { signal: AbortSignal.timeout(15_000), redirect: 'error' });
    const tipo = (res.headers.get('content-type') || '').split(';')[0];
    if (!res.ok || !EXTENSIONES[tipo] || Number(res.headers.get('content-length')) > PESO_MAX) {
      await res.body?.cancel();
      return null;
    }
    const datos = await res.arrayBuffer();
    return datos.byteLength && datos.byteLength <= PESO_MAX ? { datos, tipo } : null;
  } catch {
    return null;
  }
}

async function atender(req: Request): Promise<{ estado: number; cuerpo: unknown }> {
  const jwt = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  const { data: u, error } = await db.auth.getUser(jwt);
  if (error || !u?.user) return { estado: 401, cuerpo: { error: 'Sesión no válida.' } };
  const { data: perfil } = await db.from('perfiles').select('rol').eq('id', u.user.id).maybeSingle();
  if (!perfil || !['editor', 'admin'].includes(perfil.rol)) {
    return { estado: 403, cuerpo: { error: 'Tu cuenta no puede buscar miniaturas.' } };
  }

  const { desde, hasta, omitir } = await req.json();
  if (!valida(desde) || !valida(hasta) || desde > hasta || aDias(hasta) - aDias(desde) > 31) throw new Error('Fechas no válidas.');
  const saltar = new Set(Array.isArray(omitir) ? omitir.map(String) : []);

  const { data, error: errorLista } = await db.from('actividades')
    .select('id, fecha, titulo, enlace_facebook, enlace_instagram, miniatura')
    .eq('tipo', 'contenido')
    .or('enlace_facebook.not.is.null,enlace_instagram.not.is.null')
    .gte('fecha', desde).lte('fecha', hasta).order('fecha').order('id');
  if (errorLista) {
    throw new Error(/miniatura|permission/i.test(errorLista.message) ? 'Falta ejecutar supabase/miniaturas.sql en Supabase.' : errorLista.message);
  }
  const todos = data as (Contenido & { miniatura: string | null })[];
  const lista = todos.filter((c) => c.miniatura === null && !saltar.has(c.id));
  if (!lista.length) return { estado: 200, cuerpo: { miniaturas: {}, fallidos: [], pendientes: 0, errores: [] } };

  // Un día más por lado: cubre la diferencia horaria y las fechas anotadas con un día de desfase.
  const d = sumarDias(desde, -1);
  const h = sumarDias(hasta, 1);
  const errores: string[] = [];
  const seguro = async (hace: boolean, p: () => Promise<Fila[]>) => {
    if (!hace) return [];
    try { return await p(); } catch (e) { errores.push((e as Error).message); return []; }
  };
  const [fb, ig] = await Promise.all([
    seguro(lista.some((c) => c.enlace_facebook), () =>
      windsor('facebook_organic', ['post_id', 'post_created_time', 'post_message_oneline', 'permalink_url', 'full_picture'], d, h)),
    seguro(lista.some((c) => c.enlace_instagram), () =>
      windsor('instagram', ['media_id', 'timestamp', 'media_permalink', 'media_thumbnail_url', 'media_url'], d, h)),
  ]);
  if (errores.length && !fb.length && !ig.length) throw new Error(errores[0]);

  const publicaciones: Publicacion[] = [
    ...fb.map((p) => ({
      clave: claveDe(p.permalink_url) || `fb:${String(p.post_id || '').split('_').pop()}`,
      fecha: diaChile(p.post_created_time), texto: String(p.post_message_oneline || ''), imagen: String(p.full_picture || ''),
    })),
    ...ig.map((p) => ({
      clave: claveDe(p.media_permalink) || '', fecha: diaChile(p.timestamp), texto: '',
      imagen: String(p.media_thumbnail_url || p.media_url || ''),
    })),
  ].filter((p) => p.clave && p.imagen && p.fecha);

  // El cruce usa todos los contenidos del período, para no repetir una publicación ya asignada.
  const candidatas = cruzar(todos, publicaciones);
  const tanda = lista.slice(0, TANDA);
  const limite = sumarDias(new Date().toISOString().slice(0, 10), -DIAS_ESPERA);
  const miniaturas: Record<string, string> = {};
  const fallidos: string[] = [];

  const procesar = async (c: Contenido) => {
    let archivo: string | null = null;
    const urls = candidatas.get(c.id) || [];
    for (const url of urls) {
      const img = await descargar(url);
      if (!img) continue;
      // El nombre cambia en cada búsqueda para que el navegador no muestre una imagen antigua.
      const nombre = `${c.fecha.slice(0, 4)}/${c.id}-${Date.now().toString(36)}.${EXTENSIONES[img.tipo]}`;
      const { error: e } = await db.storage.from('miniaturas').upload(nombre, img.datos, { contentType: img.tipo, cacheControl: '31536000' });
      if (e) { errores.push(`No se pudo guardar una imagen: ${e.message}`); break; }
      archivo = nombre;
      break;
    }
    // Sin publicación que coincida y con ambas redes leídas: no se vuelve a buscar.
    if (!archivo && !urls.length && !errores.length && publicaciones.length && c.fecha <= limite) archivo = '';
    if (archivo === null) { fallidos.push(c.id); return; }
    const { error: e } = await db.from('actividades').update({ miniatura: archivo }).eq('id', c.id);
    if (e) { errores.push(e.message); fallidos.push(c.id); return; }
    miniaturas[c.id] = archivo;
  };
  for (let i = 0; i < tanda.length; i += EN_PARALELO) await Promise.all(tanda.slice(i, i + EN_PARALELO).map(procesar));

  return { estado: 200, cuerpo: { miniaturas, fallidos, pendientes: lista.length - tanda.length, errores: [...new Set(errores)] } };
}

Deno.serve(async (req) => {
  const origin = req.headers.get('Origin') || '';
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors(origin) });
  const h = { ...cors(origin), 'Content-Type': 'application/json' };
  try {
    const { estado, cuerpo } = await atender(req);
    return new Response(JSON.stringify(cuerpo), { status: estado, headers: h });
  } catch (e) {
    return new Response(JSON.stringify({ error: (e as Error).message }), { status: 400, headers: h });
  }
});
