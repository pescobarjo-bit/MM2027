// =====================================================================
// Función "metricas" (Supabase Edge Function)
// Entrega a la pantalla de inicio las métricas de Facebook e Instagram
// del Alcalde, leídas desde Windsor.ai. La clave de Windsor queda solo en
// el secreto WINDSOR_API_KEY: nunca llega al navegador.
//
// Atiende a cualquier usuario aprobado (lector, editor o admin).
//
// POST JSON { desde: 'YYYY-MM-DD', hasta: 'YYYY-MM-DD' }
//   -> {
//        rangos: { actual, mes_anterior, anio_anterior },   // { desde, hasta }
//        facebook:  { totales: { actual, mes_anterior, anio_anterior },  // { vistas, interacciones }
//                     top_interacciones: [...5], top_vistas: [...5] },
//        instagram: { ...igual },
//        actualizado: ISO
//      }
// Cada publicación del top: { id, fecha, texto, url, imagen, tipo, vistas, interacciones }
// =====================================================================
import { createClient } from 'npm:@supabase/supabase-js@2';

const WINDSOR = 'https://connectors.windsor.ai';
const CACHE_MS = 60 * 60 * 1000; // 1 hora
const cache = new Map<string, { vence: number; datos: unknown }>();

const cors = (origin: string) => ({
  'Access-Control-Allow-Origin': origin || '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Vary': 'Origin',
});

type Fila = Record<string, unknown>;
type Rango = { desde: string; hasta: string };

async function windsor(conector: string, campos: string[], r: Rango): Promise<Fila[]> {
  const clave = Deno.env.get('WINDSOR_API_KEY');
  if (!clave) throw new Error('Falta el secreto WINDSOR_API_KEY en Supabase.');
  const url = `${WINDSOR}/${conector}?` + new URLSearchParams({
    api_key: clave, date_from: r.desde, date_to: r.hasta, fields: campos.join(','),
  });
  const res = await fetch(url);
  const txt = await res.text();
  let j: { data?: Fila[]; error?: string; message?: string } = {};
  try { j = JSON.parse(txt); } catch { /* respuesta no JSON */ }
  if (!res.ok || !Array.isArray(j.data)) {
    const detalle = j.error || j.message || txt.slice(0, 160);
    throw new Error(`Windsor.ai (${conector}) respondió ${res.status}: ${detalle}`);
  }
  return j.data;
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
const mover = (r: Rango, meses: number): Rango => ({ desde: moverMeses(r.desde, meses), hasta: moverMeses(r.hasta, meses) });
const dentro = (f: string, r: Rango) => f >= r.desde && f <= r.hasta;
const num = (x: unknown) => Number(x) || 0;

// --- Armado -----------------------------------------------------------
function totales(filas: Fila[], rangos: Record<string, Rango>, campoVistas: string, campoInter: string) {
  const out: Record<string, { vistas: number; interacciones: number }> = {};
  for (const [k, r] of Object.entries(rangos)) {
    const sel = filas.filter((f) => dentro(String(f.date || ''), r));
    out[k] = {
      vistas: sel.reduce((t, f) => t + num(f[campoVistas]), 0),
      interacciones: sel.reduce((t, f) => t + num(f[campoInter]), 0),
    };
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

async function calcular(actual: Rango) {
  const rangos = { actual, mes_anterior: mover(actual, -1), anio_anterior: mover(actual, -12) };
  const todo = { desde: rangos.anio_anterior.desde, hasta: actual.hasta };

  const [fbDia, igDia, fbPosts, igPosts] = await Promise.all([
    windsor('facebook_organic', ['date', 'page_impressions', 'page_post_engagements'], todo),
    windsor('instagram', ['date', 'views', 'total_interactions'], todo),
    windsor('facebook_organic', ['post_id', 'post_created_time', 'post_message_oneline', 'permalink_url',
      'post_engagements', 'post_impressions', 'full_picture'], actual),
    windsor('instagram', ['media_id', 'timestamp', 'media_caption', 'media_permalink', 'media_type',
      'media_engagement', 'media_views', 'media_thumbnail_url', 'media_url'], actual),
  ]);

  const fb: Publicacion[] = fbPosts.filter((p) => p.post_id).map((p) => ({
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
  const ig: Publicacion[] = igPosts.filter((p) => p.media_id).map((p) => ({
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
    rangos,
    facebook: {
      totales: totales(fbDia, rangos, 'page_impressions', 'page_post_engagements'),
      publicaciones: fb.length,
      top_interacciones: top(fb, 'interacciones'),
      top_vistas: top(fb, 'vistas'),
    },
    instagram: {
      totales: totales(igDia, rangos, 'views', 'total_interactions'),
      publicaciones: ig.length,
      top_interacciones: top(ig, 'interacciones'),
      top_vistas: top(ig, 'vistas'),
    },
    actualizado: new Date().toISOString(),
  };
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

    const { desde, hasta, refrescar } = await req.json();
    if (!valida(desde) || !valida(hasta) || desde > hasta) throw new Error('Fechas no válidas.');
    const llave = `${desde}|${hasta}`;
    const enCache = cache.get(llave);
    if (!refrescar && enCache && enCache.vence > Date.now()) return new Response(JSON.stringify(enCache.datos), { headers: h });

    const datos = await calcular({ desde, hasta });
    cache.set(llave, { vence: Date.now() + CACHE_MS, datos });
    return new Response(JSON.stringify(datos), { headers: h });
  } catch (e) {
    return new Response(JSON.stringify({ error: (e as Error).message }), { status: 400, headers: h });
  }
});
