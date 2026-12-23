// =====================================================================
// Función "municipales" (Supabase Edge Function)
// Trae desde Windsor.ai las publicaciones de Facebook de cada unidad
// municipal y guarda una copia pequeña de su imagen en Supabase Storage
// (bucket "miniaturas", carpeta "municipales"). Los enlaces de imagen de
// Facebook caducan a los pocos días, por eso se copian.
//
// Requiere: secreto WINDSOR_API_KEY (el mismo de "metricas") y haber
// ejecutado supabase/contenidos_municipales.sql. Atiende a editor y admin.
//
// POST JSON { accion: 'registrar', unidad, desde, hasta }  (máximo 100 días)
//   -> { nuevos: n, revisados: n }
// Agrega las publicaciones que falten y actualiza el texto y el enlace de las
// que ya están. No borra nada y nunca cambia "destacado".
//
// POST JSON { accion: 'miniaturas', unidad, desde, hasta, omitir?: [id] }
//   -> { miniaturas: { [id]: archivo | '' }, fallidos: [id], pendientes: n }
// Trabaja por tandas: mientras "pendientes" sea mayor que 0, se vuelve a llamar.
// =====================================================================
import { createClient } from 'npm:@supabase/supabase-js@2';
import decodificar, { init as iniciarDec } from 'npm:@jsquash/jpeg@1.6.0/decode.js';
import codificar, { init as iniciarEnc } from 'npm:@jsquash/jpeg@1.6.0/encode.js';

const WINDSOR = 'https://connectors.windsor.ai';
const TIEMPO_MAX_MS = 120_000; // tiempo máximo por consulta a Windsor
const DIAS_MAX = 100;
const TANDA = 3; // imágenes por llamada: reducirlas usa procesador, que es limitado
const EN_PARALELO = 3;
const PESO_MAX = 5 * 1024 * 1024;
const LADO_MAX = 400; // píxeles del lado mayor de la miniatura
const EXTENSIONES: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/avif': 'avif' };

// Página de Facebook de cada unidad (id de la cuenta en Windsor.ai).
const CUENTAS: Record<string, string> = {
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
const CAMPOS = ['account_id', 'post_id', 'post_created_time', 'post_message', 'permalink_url', 'full_picture'];

const cors = (origin: string) => ({
  'Access-Control-Allow-Origin': origin || '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Vary': 'Origin',
});

type Fila = Record<string, unknown>;

async function windsor(cuenta: string, desde: string, hasta: string): Promise<Fila[]> {
  const clave = Deno.env.get('WINDSOR_API_KEY');
  if (!clave) throw new Error('Falta el secreto WINDSOR_API_KEY en Supabase.');
  const url = `${WINDSOR}/facebook_organic?` + new URLSearchParams({
    api_key: clave, date_from: desde, date_to: hasta, fields: CAMPOS.join(','), select_accounts: cuenta,
  });
  let res: Response;
  try {
    res = await fetch(url, { signal: AbortSignal.timeout(TIEMPO_MAX_MS) });
  } catch (e) {
    // El mensaje original puede traer la dirección con la clave: no se reenvía.
    throw new Error((e as Error).name === 'TimeoutError'
      ? `Windsor.ai tardó más de ${TIEMPO_MAX_MS / 1000} segundos.` : 'No se pudo conectar con Windsor.ai.');
  }
  const j = await res.json().catch(() => ({}));
  if (!res.ok || !Array.isArray(j.data)) throw new Error(`Windsor.ai respondió ${res.status}.`);
  return j.data;
}

// --- Fechas -----------------------------------------------------------
const valida = (s: unknown) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(s));
const aDias = (s: string) => Date.parse(`${s}T00:00:00Z`) / 86_400_000;
const sumarDias = (s: string, n: number) => new Date((aDias(s) + n) * 86_400_000).toISOString().slice(0, 10);
// Facebook entrega la hora en UTC; se guarda el día y la hora de Chile.
export function enChile(s: unknown): { fecha: string; hora: string } | null {
  const d = new Date(String(s || '').replace(/([+-]\d{2})(\d{2})$/, '$1:$2'));
  if (isNaN(d.getTime())) return null;
  return {
    fecha: d.toLocaleDateString('en-CA', { timeZone: 'America/Santiago' }),
    hora: d.toLocaleTimeString('en-GB', { timeZone: 'America/Santiago', hour: '2-digit', minute: '2-digit' }),
  };
}

// --- Registrar publicaciones --------------------------------------------
const enlaceSimple = (id: string) => `https://www.facebook.com/${id}`;
// Windsor puede repetir una publicación en varias filas: queda una por id.
export function aRegistros(filas: Fila[], unidad: string) {
  const porId = new Map<string, Fila>();
  for (const p of filas) {
    const id = String(p.post_id || '');
    const cuando = enChile(p.post_created_time);
    // Se exige que sea de la página pedida: sin esto, un cambio en Windsor mezclaría unidades.
    if (!cuando || !id.startsWith(`${CUENTAS[unidad]}_`)) continue;
    const enlace = /^https:\/\//.test(String(p.permalink_url || '')) ? String(p.permalink_url) : enlaceSimple(id);
    porId.set(id, { id, unidad, ...cuando, copy: String(p.post_message || '').trim(), enlace, imagen_origen: String(p.full_picture || '') });
  }
  return [...porId.values()];
}

// Cuando una unidad publica junto con otra, Facebook entrega el enlace y la imagen
// solo en una de las dos páginas. El final del id es el mismo: se copian de ahí.
// deno-lint-ignore no-explicit-any
async function completarCompartidas(db: any, filas: Fila[]) {
  const incompletas = filas.filter((p) => p.enlace === enlaceSimple(String(p.id)) && !p.imagen_origen);
  for (const p of incompletas) {
    const final = String(p.id).split('_')[1];
    const otras = Object.values(CUENTAS).map((c) => `${c}_${final}`).filter((id) => id !== p.id);
    const { data, error } = await db.from('contenidos_municipales').select('id, enlace, miniatura').in('id', otras).gt('miniatura', '');
    if (error) throw new Error(error.message);
    const original = data.find((o: { id: string; enlace: string }) => o.enlace !== enlaceSimple(o.id));
    if (!original) continue;
    const { error: e } = await db.from('contenidos_municipales')
      .update({ enlace: original.enlace, miniatura: original.miniatura, imagen_origen: null }).eq('id', p.id);
    if (e) throw new Error(e.message);
  }
}

// deno-lint-ignore no-explicit-any
async function registrar(db: any, unidad: string, desde: string, hasta: string) {
  // Un día más por lado cubre la diferencia horaria.
  const filas = aRegistros(await windsor(CUENTAS[unidad], sumarDias(desde, -1), sumarDias(hasta, 1)), unidad)
    .filter((p) => String(p.fecha) >= desde && String(p.fecha) <= hasta);
  const previas = new Map<string, string | null>();
  for (let i = 0; i < filas.length; i += 100) {
    const { data, error } = await db.from('contenidos_municipales').select('id, miniatura').in('id', filas.slice(i, i + 100).map((p) => p.id));
    if (error) throw new Error(/does not exist|schema cache/i.test(error.message) ? 'Falta ejecutar supabase/contenidos_municipales.sql en Supabase.' : error.message);
    data.forEach((x: { id: string; miniatura: string | null }) => previas.set(x.id, x.miniatura));
  }
  // La dirección de la imagen solo se renueva mientras falte su copia.
  const conImagen = filas.filter((p) => !previas.get(String(p.id)));
  const sinImagen = filas.filter((p) => previas.get(String(p.id))).map(({ imagen_origen: _, ...p }) => p);
  for (const grupo of [conImagen, sinImagen]) {
    for (let i = 0; i < grupo.length; i += 200) {
      const { error } = await db.from('contenidos_municipales').upsert(grupo.slice(i, i + 200), { onConflict: 'id' });
      if (error) throw new Error(error.message);
    }
  }
  await completarCompartidas(db, filas);
  return { nuevos: filas.filter((p) => !previas.has(String(p.id))).length, revisados: filas.length };
}

// --- Imágenes -----------------------------------------------------------
// Códec MozJPEG en WebAssembly: con uno en JavaScript, la función pasaba el límite de procesador.
const CODEC = 'https://cdn.jsdelivr.net/npm/@jsquash/jpeg@1.6.0/codec';
let codec: Promise<void> | null = null;
function prepararCodec(): Promise<void> {
  // El decodificador entrega un ImageData, que este entorno puede no tener.
  // deno-lint-ignore no-explicit-any
  (globalThis as any).ImageData ??= class { constructor(public data: Uint8ClampedArray, public width: number, public height: number) {} };
  const modulo = async (ruta: string) => {
    const res = await fetch(`${CODEC}/${ruta}`, { signal: AbortSignal.timeout(15_000) });
    if (!res.ok) throw new Error(`No se pudo leer el códec de imágenes (${res.status}).`);
    return await WebAssembly.compile(await res.arrayBuffer());
  };
  codec ??= Promise.all([modulo('dec/mozjpeg_dec.wasm'), modulo('enc/mozjpeg_enc.wasm')])
    .then(async ([d, e]) => { await iniciarDec(d); await iniciarEnc(e); })
    .catch((e) => { codec = null; throw e; });
  return codec;
}

// Reduce un JPEG promediando los píxeles de cada bloque. Otros formatos quedan como vienen.
export async function reducir(datos: Uint8Array): Promise<Uint8Array> {
  const o = await decodificar(datos.slice().buffer);
  const escala = Math.max(o.width, o.height) / LADO_MAX;
  if (escala <= 1) return datos;
  const w = Math.max(1, Math.round(o.width / escala));
  const h = Math.max(1, Math.round(o.height / escala));
  const out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    const y0 = Math.floor(y * o.height / h);
    const y1 = Math.max(y0 + 1, Math.floor((y + 1) * o.height / h));
    for (let x = 0; x < w; x++) {
      const x0 = Math.floor(x * o.width / w);
      const x1 = Math.max(x0 + 1, Math.floor((x + 1) * o.width / w));
      let r = 0, g = 0, b = 0;
      for (let j = y0; j < y1; j++) {
        for (let i = x0; i < x1; i++) {
          const k = (j * o.width + i) * 4;
          r += o.data[k]; g += o.data[k + 1]; b += o.data[k + 2];
        }
      }
      const n = (y1 - y0) * (x1 - x0);
      const k = (y * w + x) * 4;
      out[k] = r / n; out[k + 1] = g / n; out[k + 2] = b / n; out[k + 3] = 255;
    }
  }
  return new Uint8Array(await codificar({ data: out, width: w, height: h } as ImageData, {
    quality: 75, progressive: false, trellis_multipass: false, trellis_opt_zero: false, trellis_opt_table: false,
  }));
}

async function descargar(url: string): Promise<{ datos: Uint8Array; tipo: string } | null> {
  try {
    const u = new URL(url.replaceAll('&amp;', '&'));
    if (u.protocol !== 'https:' || !/\.fbcdn\.net$/.test(u.hostname)) return null;
    const res = await fetch(u, { signal: AbortSignal.timeout(15_000), redirect: 'error' });
    const tipo = (res.headers.get('content-type') || '').split(';')[0];
    if (!res.ok || !EXTENSIONES[tipo] || Number(res.headers.get('content-length')) > PESO_MAX) {
      await res.body?.cancel();
      return null;
    }
    const datos = new Uint8Array(await res.arrayBuffer());
    if (!datos.byteLength || datos.byteLength > PESO_MAX) return null;
    if (tipo !== 'image/jpeg') return { datos, tipo };
    await prepararCodec();
    try {
      return { datos: await reducir(datos), tipo };
    } catch {
      return { datos, tipo };
    }
  } catch {
    return null;
  }
}

// deno-lint-ignore no-explicit-any
async function miniaturas(db: any, unidad: string, desde: string, hasta: string, omitir: string[]) {
  const { data, error } = await db.from('contenidos_municipales').select('id, fecha, imagen_origen')
    .eq('unidad', unidad).is('miniatura', null).gte('fecha', desde).lte('fecha', hasta).order('fecha', { ascending: false }).order('id').limit(1000);
  if (error) throw new Error(error.message);
  const saltar = new Set(omitir);
  const lista = (data as { id: string; fecha: string; imagen_origen: string | null }[]).filter((c) => !saltar.has(c.id));
  const tanda = lista.slice(0, TANDA);
  const hechas: Record<string, string> = {};
  const fallidos: string[] = [];
  const procesar = async (c: typeof tanda[number]) => {
    let archivo = '';
    if (c.imagen_origen) {
      const img = await descargar(c.imagen_origen);
      if (!img) { fallidos.push(c.id); return; }
      archivo = `municipales/${unidad}/${c.fecha.slice(0, 4)}/${c.id}.${EXTENSIONES[img.tipo]}`;
      const { error: e } = await db.storage.from('miniaturas').upload(archivo, img.datos, { contentType: img.tipo, cacheControl: '31536000', upsert: true });
      if (e) { fallidos.push(c.id); return; }
    }
    const { error: e } = await db.from('contenidos_municipales').update({ miniatura: archivo, imagen_origen: null }).eq('id', c.id);
    if (e) { fallidos.push(c.id); return; }
    hechas[c.id] = archivo;
  };
  for (let i = 0; i < tanda.length; i += EN_PARALELO) await Promise.all(tanda.slice(i, i + EN_PARALELO).map(procesar));
  return { miniaturas: hechas, fallidos, pendientes: lista.length - tanda.length };
}

async function atender(req: Request): Promise<{ estado: number; cuerpo: unknown }> {
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  const claveCarga = req.headers.get('x-clave-carga');
  if (claveCarga) {
    const { data: vale } = await db.rpc('clave_carga_municipales', { clave: claveCarga });
    if (vale !== true) return { estado: 401, cuerpo: { error: 'Clave de carga no válida.' } };
  } else {
    const jwt = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
    const { data: u, error } = await db.auth.getUser(jwt);
    if (error || !u?.user) return { estado: 401, cuerpo: { error: 'Sesión no válida.' } };
    const { data: perfil } = await db.from('perfiles').select('rol').eq('id', u.user.id).maybeSingle();
    if (!perfil || !['editor', 'admin'].includes(perfil.rol)) {
      return { estado: 403, cuerpo: { error: 'Tu cuenta no puede actualizar los contenidos municipales.' } };
    }
  }

  const { accion, unidad, desde, hasta, omitir } = await req.json();
  if (!Object.hasOwn(CUENTAS, String(unidad))) throw new Error('Unidad municipal no válida.');
  if (!valida(desde) || !valida(hasta) || desde > hasta || aDias(hasta) - aDias(desde) > DIAS_MAX) throw new Error('Fechas no válidas.');
  if (accion === 'registrar') return { estado: 200, cuerpo: await registrar(db, unidad, desde, hasta) };
  if (accion === 'miniaturas') {
    return { estado: 200, cuerpo: await miniaturas(db, unidad, desde, hasta, Array.isArray(omitir) ? omitir.map(String) : []) };
  }
  throw new Error('Acción no válida.');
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
