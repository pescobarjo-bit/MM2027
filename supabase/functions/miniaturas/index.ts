// =====================================================================
// Función "miniaturas" (Supabase Edge Function)
// 1) Imágenes. 2) Contenidos nuevos (acción "contenidos", más abajo).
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
//
// POST JSON { accion: 'contenidos', desde, hasta }  (botón "Actualizar" de Contenidos, máximo 31 días)
//   -> { nuevos: n, completados: n, dudosos: [{ fecha, titulo, enlace }] }
// Registra las publicaciones que falten y completa los enlaces vacíos de las que
// ya están. No borra nada ni cambia un dato escrito. Escribe con la sesión de
// quien presiona el botón, así que rigen los permisos (RLS) de su rol.
// =====================================================================
import { createClient } from 'npm:@supabase/supabase-js@2';

const WINDSOR = 'https://connectors.windsor.ai';
// Página de Facebook del Alcalde. Windsor.ai también tiene conectadas las páginas municipales:
// sin este filtro entregaría las publicaciones y las métricas de todas juntas. Instagram tiene
// una sola cuenta conectada, y sus filas traen otro identificador, así que no se filtra.
const PAGINA_ALCALDE = '1681373855424114';
const delAlcalde = (conector: string, filas: Fila[]) =>
  (conector === 'facebook_organic' ? filas.filter((f) => String(f.account_id) === PAGINA_ALCALDE) : filas);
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

// Las dos acciones piden los mismos campos, para compartir la memoria de consultas.
const CAMPOS_FB = ['post_id', 'post_created_time', 'post_message', 'permalink_url', 'full_picture'];
const CAMPOS_IG = ['media_id', 'timestamp', 'media_permalink', 'media_caption', 'media_thumbnail_url', 'media_url'];

const cache = new Map<string, { vence: number; filas: Fila[] }>();

async function windsor(conector: string, campos: string[], desde: string, hasta: string): Promise<Fila[]> {
  const llave = `${conector}|${desde}|${hasta}`;
  const previo = cache.get(llave);
  if (previo && previo.vence > Date.now()) return previo.filas;
  const clave = Deno.env.get('WINDSOR_API_KEY');
  if (!clave) throw new Error('Falta el secreto WINDSOR_API_KEY en Supabase.');
  const url = `${WINDSOR}/${conector}?` + new URLSearchParams({ api_key: clave, date_from: desde, date_to: hasta, fields: ['account_id', ...campos].join(',') });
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
  const filas = delAlcalde(conector, j.data);
  cache.set(llave, { vence: Date.now() + CACHE_MS, filas });
  return filas;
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

// --- Contenidos nuevos (acción "contenidos") ----------------------------
type Registrado = Contenido & { canal: string | null; estado: string };
type Red = 'fb' | 'ig';
export type Pub = { red: Red; clave: string; fecha: string; hora: string; ms: number; texto: string; enlace: string };
// Una publicación compartida en las dos redes, o repetida en una, es un solo contenido.
export type Grupo = { pubs: Pub[]; fecha: string; ms: number };

const HORA = 3_600_000;
const letras = (s: string) => (s.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().match(/[a-z0-9]+/g) || []).join('');
const mismoTexto = (a: string, b: string) => {
  const [x, y] = [letras(a).slice(0, 60), letras(b).slice(0, 60)];
  return x.length >= 12 && x === y;
};
const enlaceDe = (g: Grupo, red: Red) => g.pubs.find((p) => p.red === red)?.enlace || null;

export function agrupar(pubs: Pub[]): Grupo[] {
  const grupos: Grupo[] = [];
  for (const p of [...pubs].sort((a, b) => a.ms - b.ms)) {
    const g = grupos.find((x) => x.pubs.some((q) => {
      const dif = p.ms - q.ms;
      if (dif <= 24 * HORA && mismoTexto(p.texto, q.texto)) return true;
      // Con el texto cambiado o sin texto: la misma pieza sale en ambas redes casi al mismo tiempo.
      return p.red !== q.red && !x.pubs.some((o) => o.red === p.red) && dif <= HORA / 20
        && ((!letras(p.texto) && !letras(q.texto)) || parecido(p.texto, q.texto) >= 0.5);
    }));
    if (g) g.pubs.push(p);
    else grupos.push({ pubs: [p], fecha: p.fecha, ms: p.ms });
  }
  return grupos;
}

// Reparte los grupos entre los contenidos que ya existen. "dudosos": publicaciones que
// podrían ser un contenido ya registrado cuyo enlace no indica cuál es.
export function repartir(contenidos: Contenido[], grupos: Grupo[]) {
  const porClave = new Map<string, Contenido>();
  for (const c of contenidos) {
    for (const k of [claveDe(c.enlace_facebook), claveDe(c.enlace_instagram)]) if (k && !porClave.has(k)) porClave.set(k, c);
  }
  const pares: { c: Contenido; g: Grupo }[] = [];
  const conFb = new Set<string>(); // contenidos cuya publicación de Facebook ya se identificó
  const conIg = new Set<string>();
  const anotar = (c: Contenido, g: Grupo) => {
    pares.push({ c, g });
    if (enlaceDe(g, 'fb')) conFb.add(c.id);
    if (enlaceDe(g, 'ig')) conIg.add(c.id);
  };
  let libres: Grupo[] = [];
  for (const g of grupos) {
    const suyos = new Set(g.pubs.map((p) => porClave.get(p.clave)).filter((c): c is Contenido => Boolean(c)));
    if (suyos.size) suyos.forEach((c) => anotar(c, g));
    else libres.push(g);
  }

  // Sin enlace en común: se compara el título con el texto de la publicación.
  const admite = (c: Contenido, g: Grupo) =>
    (!enlaceDe(g, 'fb') || (!conFb.has(c.id) && !claveDe(c.enlace_facebook)))
    && (!enlaceDe(g, 'ig') || (!conIg.has(c.id) && !claveDe(c.enlace_instagram)));
  const opciones = libres.flatMap((g) => contenidos.filter((c) => admite(c, g)).map((c) => {
    const sinEnlaces = !c.enlace_facebook && !c.enlace_instagram;
    const dias = Math.abs(aDias(g.fecha) - aDias(c.fecha));
    const nota = Math.max(...g.pubs.map((p) => parecido(c.titulo, p.texto)));
    // Un contenido sin enlaces (programado, por ejemplo) exige que esté todo el título, con dos palabras o más.
    const sirve = dias <= 1 && nota >= (dias || sinEnlaces ? 0.99 : 0.5) && (!sinEnlaces || palabras(c.titulo).length >= 2);
    return sirve ? { c, g, dias, nota } : null;
  })).filter((x) => x !== null).sort((a, b) => a.dias - b.dias || b.nota - a.nota);
  const tomados = new Set<Grupo>();
  const vistos = new Set<string>();
  for (const { c, g } of opciones) {
    if (tomados.has(g) || vistos.has(c.id)) continue;
    tomados.add(g);
    vistos.add(c.id);
    anotar(c, g);
  }
  libres = libres.filter((g) => !tomados.has(g));

  // Contenidos con un enlace de Facebook que no se pudo identificar: una publicación suelta
  // de esos días puede ser la suya. Se informa en vez de registrarla dos veces.
  const resueltos = new Set(contenidos.filter((c) => conFb.has(c.id)).map((c) => c.enlace_facebook));
  const inciertos = contenidos.filter((c) => c.enlace_facebook && !claveDe(c.enlace_facebook) && !resueltos.has(c.enlace_facebook));
  const esDudoso = (g: Grupo) => inciertos.some((c) => Math.abs(aDias(c.fecha) - aDias(g.fecha)) <= 1);
  return { pares, nuevos: libres.filter((g) => !esDudoso(g)), dudosos: libres.filter(esDudoso) };
}

// Un título en mayúsculas pasa a minúsculas. Los nombres propios se reconocen porque
// en el resto del texto aparecen solo con mayúscula inicial.
function sinGritar(titulo: string, texto: string): string {
  if (/\p{Ll}/u.test(titulo)) return titulo;
  const resto = new Set(texto.match(/\p{L}+/gu) || []);
  const t = titulo.toLowerCase().replace(/\p{L}+/gu, (p) => {
    const nombre = p[0].toUpperCase() + p.slice(1);
    return p === 'linares' || (p.length > 3 && resto.has(nombre) && !resto.has(p)) ? nombre : p;
  });
  return t.replace(/\p{L}/u, (l) => l.toUpperCase());
}

// Título: primera frase del texto, sin letras decoradas, íconos ni almohadillas.
export function tituloDe(texto: string): string {
  const lineas = texto.normalize('NFKC').replace(/[^\p{L}\p{N}\p{P}\p{Zs}\n$+°]/gu, '').split('\n')
    .map((l) => l.replace(/#/g, '').replace(/\s+/g, ' ').replace(/^[^\p{L}\p{N}¡¿«"(]+/u, '').trim());
  const linea = lineas.find((l) => /\p{L}{2}/u.test(l));
  if (!linea) return 'Publicación sin texto';
  const frase = linea.match(/^.{12,}?[.!?](?=\s|$)/u)?.[0] || linea;
  const corta = frase.length <= 90 ? frase : `${frase.slice(0, 90).replace(/\s+\S*$/, '')}…`;
  return sinGritar(corta.replace(/[\s.,:;|-]+$/u, ''), texto.normalize('NFKC'));
}

// Identificador fijo por publicación: dos personas que actualizan a la vez no la registran dos veces.
async function idDe(clave: string): Promise<string> {
  const b = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`mm2027:${clave}`))).slice(0, 16);
  b[6] = (b[6] & 0x0f) | 0x80;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

const aPub = (red: Red, enlace: unknown, cuando: unknown, texto: unknown, respaldo = ''): Pub => {
  const ms = Date.parse(String(cuando || '').replace(/([+-]\d{2})(\d{2})$/, '$1:$2'));
  const hora = isNaN(ms) ? '' : new Date(ms).toLocaleTimeString('en-GB', { timeZone: 'America/Santiago', hour: '2-digit', minute: '2-digit' });
  const url = String(enlace || '');
  return { red, clave: claveDe(url) || respaldo, fecha: diaChile(cuando), hora, ms, texto: String(texto || '').trim(), enlace: url };
};

async function actualizarContenidos(req: Request, jwt: string, desde: string, hasta: string) {
  const d = sumarDias(desde, -1);
  const h = sumarDias(hasta, 1);
  const db = createClient(Deno.env.get('SUPABASE_URL')!, req.headers.get('apikey') || Deno.env.get('SUPABASE_ANON_KEY')!,
    { global: { headers: { Authorization: `Bearer ${jwt}` } }, auth: { persistSession: false } });
  // Si falla una red no se sigue: sin las dos no se sabe qué publicaciones son la misma.
  const [fb, ig, { data, error }] = await Promise.all([
    windsor('facebook_organic', CAMPOS_FB, d, h),
    windsor('instagram', CAMPOS_IG, d, h),
    db.from('actividades').select('id, fecha, titulo, canal, estado, enlace_facebook, enlace_instagram')
      .eq('tipo', 'contenido').gte('fecha', sumarDias(d, -1)).lte('fecha', sumarDias(h, 1)).order('fecha').order('id'),
  ]);
  if (error) throw new Error(error.message);
  const contenidos = data as Registrado[];
  if (contenidos.some((c) => c.enlace_facebook && c.fecha >= desde && c.fecha <= hasta) && !fb.length) {
    throw new Error('Windsor.ai no entregó publicaciones de Facebook.');
  }

  const pubs = [
    ...fb.map((p) => aPub('fb', p.permalink_url, p.post_created_time, p.post_message, `fb:${String(p.post_id || '').split('_').pop()}`)),
    ...ig.map((p) => aPub('ig', p.media_permalink, p.timestamp, p.media_caption)),
  ].filter((p) => p.clave && p.fecha && p.enlace);
  const { pares, nuevos, dudosos } = repartir(contenidos, agrupar(pubs));
  const enPeriodo = (x: { fecha: string }) => x.fecha >= desde && x.fecha <= hasta;

  // Completar: solo campos vacíos. Un contenido programado que ya está en la red pasa a publicado.
  const cambios = new Map<string, Record<string, string>>();
  for (const { c, g } of pares) {
    if (!enPeriodo(c)) continue;
    const r = c as Registrado;
    const cambio: Record<string, string> = cambios.get(c.id) || {};
    const canales = (cambio.canal ?? r.canal ?? '').split(',').map((x) => x.trim()).filter(Boolean);
    for (const [red, campo, nombre] of [['fb', 'enlace_facebook', 'Facebook'], ['ig', 'enlace_instagram', 'Instagram']] as const) {
      const enlace = enlaceDe(g, red);
      if (!enlace || r[campo] || cambio[campo]) continue;
      cambio[campo] = enlace;
      if (!canales.includes(nombre)) canales.push(nombre);
      cambio.canal = canales.join(', ');
    }
    if (r.estado === 'planificada') cambio.estado = 'publicada';
    if (Object.keys(cambio).length) cambios.set(c.id, cambio);
  }
  const lista = [...cambios];
  for (let i = 0; i < lista.length; i += EN_PARALELO) {
    const res = await Promise.all(lista.slice(i, i + EN_PARALELO).map(([id, cambio]) => db.from('actividades').update(cambio).eq('id', id)));
    const mala = res.find((x) => x.error);
    if (mala) throw new Error(mala.error!.message);
  }

  const filas = await Promise.all(nuevos.filter(enPeriodo).map(async (g) => {
    const enlaces = { enlace_facebook: enlaceDe(g, 'fb'), enlace_instagram: enlaceDe(g, 'ig') };
    const texto = g.pubs.find((p) => p.texto)?.texto || '';
    return {
      id: await idDe(g.pubs[0].clave), tipo: 'contenido', estado: 'publicada', fecha: g.fecha, hora: g.pubs[0].hora,
      titulo: tituloDe(texto), descripcion: texto || null, ...enlaces,
      canal: [enlaces.enlace_facebook && 'Facebook', enlaces.enlace_instagram && 'Instagram'].filter(Boolean).join(', '),
    };
  }));
  let creados = 0;
  if (filas.length) {
    const r = await db.from('actividades').upsert(filas, { onConflict: 'id', ignoreDuplicates: true }).select('id');
    if (r.error) throw new Error(r.error.message);
    creados = r.data.length;
  }
  return {
    nuevos: creados, completados: cambios.size,
    dudosos: dudosos.filter(enPeriodo).map((g) => ({
      fecha: g.fecha, titulo: tituloDe(g.pubs.find((p) => p.texto)?.texto || ''), enlace: g.pubs[0].enlace,
    })),
  };
}

async function atender(req: Request): Promise<{ estado: number; cuerpo: unknown }> {
  const jwt = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  const { data: u, error } = await db.auth.getUser(jwt);
  if (error || !u?.user) return { estado: 401, cuerpo: { error: 'Sesión no válida.' } };
  const { data: perfil } = await db.from('perfiles').select('rol').eq('id', u.user.id).maybeSingle();
  if (!perfil || !['editor', 'admin'].includes(perfil.rol)) {
    return { estado: 403, cuerpo: { error: 'Tu cuenta no puede actualizar los contenidos.' } };
  }

  const { accion, desde, hasta, omitir } = await req.json();
  if (!valida(desde) || !valida(hasta) || desde > hasta || aDias(hasta) - aDias(desde) > 31) throw new Error('Fechas no válidas.');
  if (accion === 'contenidos') return { estado: 200, cuerpo: await actualizarContenidos(req, jwt, desde, hasta) };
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
      windsor('facebook_organic', CAMPOS_FB, d, h)),
    seguro(lista.some((c) => c.enlace_instagram), () =>
      windsor('instagram', CAMPOS_IG, d, h)),
  ]);
  if (errores.length && !fb.length && !ig.length) throw new Error(errores[0]);

  const publicaciones: Publicacion[] = [
    ...fb.map((p) => ({
      clave: claveDe(p.permalink_url) || `fb:${String(p.post_id || '').split('_').pop()}`,
      fecha: diaChile(p.post_created_time), texto: String(p.post_message || ''), imagen: String(p.full_picture || ''),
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
