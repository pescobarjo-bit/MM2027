// =====================================================================
// Función "metricas" (Supabase Edge Function)
// Entrega al Dashboard y a la pestaña Métricas las cifras de Facebook e Instagram
// del Alcalde, y las de Facebook de cada unidad municipal, leídas desde Windsor.ai. La clave de Windsor queda solo en
// el secreto WINDSOR_API_KEY: nunca llega al navegador.
//
// Atiende a cualquier usuario aprobado (lector, editor o admin).
//
// POST JSON { desde: 'YYYY-MM-DD', hasta: 'YYYY-MM-DD', unidad }
//   unidad: 'alcalde' (si no viene) o el id de una unidad municipal (ver PAGINAS).
//   Las unidades solo tienen Facebook conectado: en ellas instagram es null.
//   -> {
//        unidad,
//        rangos: { actual, mes_anterior, anio_anterior },   // { desde, hasta }
//        facebook:  { totales: { actual, mes_anterior, anio_anterior },  // { vistas, interacciones }
//                     top_interacciones: [...5], top_vistas: [...5] },
//        instagram: { ...igual },
//        actualizado: ISO
//      }
// Si el período pasa de 62 días, no se compara con el mes anterior (mes_anterior: null).
//
// POST JSON { accion: 'seguidores', desde, hasta, unidad }
//   -> { unidad, facebook: Punto[], instagram: Punto[] | null, actualizado, errores }
//      Punto = { fecha, total, estimado }
//   Facebook entrega el total de cada día. Instagram solo entrega el total de hoy:
//   los últimos 30 días se calculan con los que llegaron y se fueron, y cada día
//   queda guardado en la tabla seguidores_diarios (supabase/seguidores.sql).
//
// Cada publicación del top: { id, fecha, texto, url, imagen, tipo, vistas, interacciones }
// =====================================================================
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2';

const WINDSOR = 'https://connectors.windsor.ai';
// Página de Facebook del Alcalde y de cada unidad municipal (los ids de CONFIG.MUNICIPALES).
// Windsor.ai las entrega todas juntas: cada consulta se filtra por página. Instagram tiene conectada
// solo la cuenta del Alcalde, y sus filas traen otro identificador, así que no se filtra ni se
// consulta para las unidades.
const ALCALDE = 'alcalde';
const PAGINAS: Record<string, string> = {
  [ALCALDE]: '1681373855424114',
  municipalidad: '269123819901031',
  seguridad: '107008185668757',
  deportes: '113166957047778',
  dideco: '100576938928079',
  cultura: '679095418616682',
  salud: '1516533591928012',
  turismo: '253405971919707',
  medioambiente: '154278963433247',
  biblioteca: '1103976676124015',
  veterinaria: '996551150212479',
};
const CACHE_MS = 60 * 60 * 1000; // 1 hora
const TIEMPO_MAX_MS = 100_000; // tiempo máximo por consulta a Windsor
const cache = new Map<string, { vence: number; datos: unknown }>();

const cors = (origin: string) => ({
  'Access-Control-Allow-Origin': origin || '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Vary': 'Origin',
});

type Fila = Record<string, unknown>;
type Rango = { desde: string; hasta: string };

async function windsor(conector: string, campos: string[], r: Rango, cuenta = ''): Promise<Fila[]> {
  const clave = Deno.env.get('WINDSOR_API_KEY');
  if (!clave) throw new Error('Falta el secreto WINDSOR_API_KEY en Supabase.');
  const url = `${WINDSOR}/${conector}?` + new URLSearchParams({
    api_key: clave, date_from: r.desde, date_to: r.hasta, fields: ['account_id', ...campos].join(','),
    ...(cuenta ? { select_accounts: cuenta } : {}),
  });
  let res: Response;
  try {
    res = await fetch(url, { signal: AbortSignal.timeout(TIEMPO_MAX_MS) });
  } catch (e) {
    if ((e as Error).name === 'TimeoutError') throw new Error(`Windsor.ai (${conector}) tardó más de ${TIEMPO_MAX_MS / 1000} segundos.`);
    // El mensaje original puede traer la dirección con la clave: no se reenvía.
    throw new Error(`No se pudo conectar con Windsor.ai (${conector}).`);
  }
  const txt = await res.text();
  let j: { data?: Fila[]; error?: string; message?: string } = {};
  try { j = JSON.parse(txt); } catch { /* respuesta no JSON */ }
  if (!res.ok || !Array.isArray(j.data)) {
    const detalle = j.error || j.message || txt.slice(0, 160);
    throw new Error(`Windsor.ai (${conector}) respondió ${res.status}: ${detalle}`);
  }
  return j.data;
}

// Filas de Facebook de una sola página.
async function facebook(unidad: string, campos: string[], r: Rango): Promise<Fila[]> {
  const filas = await windsor('facebook_organic', campos, r, PAGINAS[unidad]);
  return filas.filter((f) => String(f.account_id) === PAGINAS[unidad]);
}

// --- Fechas -----------------------------------------------------------
const valida = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s || '');
const aFecha = (s: string) => { const [y, m, d] = s.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)); };
const aTexto = (d: Date) => d.toISOString().slice(0, 10);
// Mueve una fecha N meses; si el día no existe en ese mes, usa el último día.
function moverMeses(s: string, n: number): string {
  const d = aFecha(s);
  const destino = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, 1));
  const ultimo = new Date(Date.UTC(destino.getUTCFullYear(), destino.getUTCMonth() + 1, 0)).getUTCDate();
  destino.setUTCDate(Math.min(d.getUTCDate(), ultimo));
  return aTexto(destino);
}
const sumarDias = (s: string, n: number) => aTexto(new Date(aFecha(s).getTime() + n * 86_400_000));
const mover = (r: Rango, meses: number): Rango => ({ desde: moverMeses(r.desde, meses), hasta: moverMeses(r.hasta, meses) });
const dentro = (f: string, r: Rango) => f >= r.desde && f <= r.hasta;
const num = (x: unknown) => Number(x) || 0;

// --- Armado -----------------------------------------------------------
// Suma las filas diarias de un período. Si ese período no se pudo leer, queda en null.
function totales(partes: Record<string, Fila[] | null>, campoVistas: string, campoInter: string) {
  const out: Record<string, { vistas: number; interacciones: number } | null> = {};
  for (const [k, filas] of Object.entries(partes)) {
    out[k] = filas
      ? {
        vistas: filas.reduce((t, f) => t + num(f[campoVistas]), 0),
        interacciones: filas.reduce((t, f) => t + num(f[campoInter]), 0),
      }
      : null;
  }
  return out;
}

const top = (lista: Publicacion[], campo: 'vistas' | 'interacciones') =>
  [...lista].sort((a, b) => b[campo] - a[campo]).slice(0, 5);

type Publicacion = {
  id: string; fecha: string; texto: string; url: string; imagen: string | null;
  tipo: string; vistas: number; interacciones: number;
};
const recorte = (s: unknown) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, 140);

async function calcular(actual: Rango, unidad: string) {
  const conInstagram = unidad === ALCALDE;
  // En un período largo, "el mes anterior" se traslapa con el actual: no se compara ni se consulta.
  const largo = sumarDias(actual.desde, 62) < actual.hasta;
  const rangos: Record<string, Rango> = {
    actual,
    ...(largo ? {} : { mes_anterior: mover(actual, -1) }),
    anio_anterior: mover(actual, -12),
  };
  const errores: string[] = [];
  const seguro = async (p: Promise<Fila[]>) => {
    try { return await p; } catch (e) { errores.push((e as Error).message); return null; }
  };
  // Un pedido por período: consultas más chicas y más rápidas.
  const diario = async (leer: (r: Rango) => Promise<Fila[]>) => {
    const claves = Object.keys(rangos);
    const partes = await Promise.all(claves.map((k) => seguro(leer(rangos[k]))));
    if (partes.every((x) => x === null)) return null;
    return Object.fromEntries(claves.map((k, i) => [k, partes[i]])) as Record<string, Fila[] | null>;
  };

  const [fbDia, igDia, fbPosts, igPosts] = await Promise.all([
    diario((r) => facebook(unidad, ['date', 'page_impressions', 'page_post_engagements'], r)),
    conInstagram ? diario((r) => windsor('instagram', ['date', 'views', 'total_interactions'], r)) : null,
    seguro(facebook(unidad, ['post_id', 'post_created_time', 'post_message_oneline', 'permalink_url',
      'post_engagements', 'post_impressions', 'full_picture'], actual)),
    conInstagram ? seguro(windsor('instagram', ['media_id', 'timestamp', 'media_caption', 'media_permalink', 'media_type',
      'media_engagement', 'media_views', 'media_thumbnail_url', 'media_url'], actual)) : null,
  ]);
  if (!fbDia && !igDia && !fbPosts && !igPosts) throw new Error(errores[0] || 'Windsor.ai no entregó datos.');

  const fb: Publicacion[] = (fbPosts || []).filter((p) => p.post_id).map((p) => ({
    id: String(p.post_id),
    fecha: String(p.post_created_time || ''),
    texto: recorte(p.post_message_oneline),
    url: String(p.permalink_url || ''),
    imagen: (p.full_picture as string) || null,
    tipo: String(p.permalink_url || '').includes('/reel/') ? 'Reel' : 'Publicación',
    vistas: num(p.post_impressions),
    interacciones: num(p.post_engagements),
  }));
  const TIPOS_IG: Record<string, string> = { REELS: 'Reel', CAROUSEL_ALBUM: 'Carrusel', IMAGE: 'Imagen', VIDEO: 'Video' };
  const ig: Publicacion[] = (igPosts || []).filter((p) => p.media_id).map((p) => ({
    id: String(p.media_id),
    fecha: String(p.timestamp || ''),
    texto: recorte(p.media_caption),
    url: String(p.media_permalink || ''),
    imagen: (p.media_thumbnail_url as string) || (p.media_url as string) || null,
    tipo: TIPOS_IG[String(p.media_type)] || String(p.media_type || ''),
    vistas: num(p.media_views),
    interacciones: num(p.media_engagement),
  }));

  return {
    unidad,
    rangos: { mes_anterior: null, ...rangos },
    facebook: {
      totales: fbDia ? totales(fbDia, 'page_impressions', 'page_post_engagements') : null,
      publicaciones: fb.length,
      top_interacciones: top(fb, 'interacciones'),
      top_vistas: top(fb, 'vistas'),
    },
    instagram: conInstagram ? {
      totales: igDia ? totales(igDia, 'views', 'total_interactions') : null,
      publicaciones: ig.length,
      top_interacciones: top(ig, 'interacciones'),
      top_vistas: top(ig, 'vistas'),
    } : null,
    actualizado: new Date().toISOString(),
    errores,
  };
}

// --- Seguidores por día ------------------------------------------------
type Punto = { fecha: string; total: number; estimado: boolean };

async function seguidoresFacebook(r: Rango, unidad: string): Promise<Punto[]> {
  const filas = await facebook(unidad, ['date', 'page_follows'], r);
  return filas.filter((f) => num(f.page_follows) > 0)
    .map((f) => ({ fecha: String(f.date), total: num(f.page_follows), estimado: false }));
}

async function seguidoresInstagram(db: SupabaseClient, r: Rango, avisos: string[]): Promise<Punto[]> {
  // Instagram acepta esta consulta solo dentro de los últimos 30 días.
  const hoy = aTexto(new Date());
  const reciente = { desde: sumarDias(hoy, -28), hasta: hoy };
  const [filas, guardados] = await Promise.all([
    // follower_count_1d: los que llegaron. follows_and_unfollows: los que llegaron más los que se fueron.
    windsor('instagram', ['date', 'followers_count', 'follower_count_1d', 'follows_and_unfollows'], reciente),
    db.from('seguidores_diarios').select('fecha, total, estimado').eq('red', 'instagram')
      .gte('fecha', r.desde < reciente.desde ? r.desde : reciente.desde).order('fecha'),
  ]);
  const puntos = new Map<string, Punto>();
  if (guardados.error) avisos.push('Falta la tabla seguidores_diarios: ejecuta supabase/seguidores.sql.');
  for (const p of (guardados.data || []) as Punto[]) puntos.set(p.fecha, p);

  const porDia = new Map(filas.map((f) => [String(f.date), f]));
  const actual = filas.find((f) => num(f.followers_count) > 0);
  if (actual) {
    let fecha = String(actual.date);
    let total = num(actual.followers_count);
    const nuevos: Punto[] = [{ fecha, total, estimado: false }];
    // Hacia atrás: total de ayer = total de hoy - (llegaron - se fueron).
    while (fecha > reciente.desde) {
      const dia = porDia.get(fecha);
      const llegaron = num(dia?.follower_count_1d);
      const seFueron = Math.max(0, num(dia?.follows_and_unfollows) - llegaron);
      fecha = sumarDias(fecha, -1);
      const real = puntos.get(fecha);
      if (real && !real.estimado) { total = real.total; continue; } // un total leído ese día manda sobre el cálculo
      total -= llegaron - seFueron;
      nuevos.push({ fecha, total, estimado: true });
    }
    nuevos.forEach((p) => puntos.set(p.fecha, p));
    if (!guardados.error) {
      const { error } = await db.from('seguidores_diarios').upsert(
        nuevos.map((p) => ({ red: 'instagram', ...p, actualizado_en: new Date().toISOString() })),
      );
      if (error) avisos.push(`No se pudo guardar el historial de Instagram: ${error.message}`);
    }
  }
  return [...puntos.values()].filter((p) => dentro(p.fecha, r)).sort((a, b) => (a.fecha < b.fecha ? -1 : 1));
}

async function seguidores(db: SupabaseClient, r: Rango, unidad: string) {
  const errores: string[] = [];
  const seguro = async (p: Promise<Punto[]>) => {
    try { return await p; } catch (e) { errores.push((e as Error).message); return []; }
  };
  const [facebook, instagram] = await Promise.all([
    seguro(seguidoresFacebook(r, unidad)),
    unidad === ALCALDE ? seguro(seguidoresInstagram(db, r, errores)) : null,
  ]);
  return { unidad, facebook, instagram, actualizado: new Date().toISOString(), errores };
}

Deno.serve(async (req) => {
  const origin = req.headers.get('Origin') || '';
  const h = { ...cors(origin), 'Content-Type': 'application/json' };
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors(origin) });
  try {
    // Solo usuarios aprobados de la plataforma.
    const jwt = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
    const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
    const { data: u, error } = await admin.auth.getUser(jwt);
    if (error || !u?.user) return new Response(JSON.stringify({ error: 'Sesión no válida.' }), { status: 401, headers: h });
    const { data: perfil } = await admin.from('perfiles').select('rol').eq('id', u.user.id).maybeSingle();
    if (!perfil || !['lector', 'editor', 'admin'].includes(perfil.rol)) {
      return new Response(JSON.stringify({ error: 'Tu cuenta aún no tiene acceso a las métricas.' }), { status: 403, headers: h });
    }

    const { accion, desde, hasta, refrescar, unidad = ALCALDE } = await req.json();
    if (!valida(desde) || !valida(hasta) || desde > hasta) throw new Error('Fechas no válidas.');
    if (!Object.hasOwn(PAGINAS, unidad)) throw new Error('Unidad no válida.');
    const llave = `${accion || 'metricas'}|${unidad}|${desde}|${hasta}`;
    const enCache = cache.get(llave);
    if (!refrescar && enCache && enCache.vence > Date.now()) return new Response(JSON.stringify(enCache.datos), { headers: h });

    const datos = accion === 'seguidores'
      ? await seguidores(admin, { desde, hasta }, unidad)
      : await calcular({ desde, hasta }, unidad);
    if (!datos.errores.length) cache.set(llave, { vence: Date.now() + CACHE_MS, datos });
    return new Response(JSON.stringify(datos), { headers: h });
  } catch (e) {
    return new Response(JSON.stringify({ error: (e as Error).message }), { status: 400, headers: h });
  }
});
