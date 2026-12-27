// =====================================================================
// Capa de datos. Dos implementaciones con la misma interfaz:
//   - Supabase (producción)
//   - Demo (localStorage, sin servidor)
// =====================================================================
import { EFEMERIDES_BASE } from './efemerides-base.js';

export async function crearDB(cfg) {
  if (cfg.SUPABASE_URL && cfg.SUPABASE_ANON_KEY) return crearSupabase(cfg);
  return crearDemo();
}

// ---------------------------------------------------------------------
// SUPABASE
// ---------------------------------------------------------------------
async function crearSupabase(cfg) {
  const { createClient } = await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm');
  const sb = createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY);
  const ok = ({ data, error }) => {
    if (error) throw new Error(traducirError(error.message));
    return data;
  };

  return {
    modo: 'supabase',

    async sesion() {
      const { data } = await sb.auth.getSession();
      return data.session;
    },
    onCambioSesion(cb) {
      // setTimeout: evita bloqueos al llamar a Supabase dentro del callback.
      sb.auth.onAuthStateChange((_evento, sesion) => setTimeout(() => cb(sesion), 0));
    },
    async entrar(email, password) {
      ok(await sb.auth.signInWithPassword({ email, password }));
    },
    async registrar(email, password, nombre) {
      const data = ok(await sb.auth.signUp({
        email, password,
        options: { data: { nombre }, emailRedirectTo: location.origin + location.pathname },
      }));
      return { requiereConfirmacion: !data.session };
    },
    async recuperar(email) {
      ok(await sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname }));
    },
    async salir() {
      await sb.auth.signOut();
    },
    async miPerfil() {
      const s = await this.sesion();
      if (!s) return null;
      return ok(await sb.from('perfiles').select('*').eq('id', s.user.id).maybeSingle());
    },

    async listarActividades({ desde, hasta, orden = 'asc', destacados = false } = {}) {
      // Supabase entrega como máximo 1.000 filas por consulta: se piden por páginas.
      const PAGINA = 1000;
      const filas = [];
      for (;;) {
        let q = sb.from('actividades').select('*');
        if (desde) q = q.gte('fecha', desde);
        if (hasta) q = q.lte('fecha', hasta);
        if (destacados) q = q.eq('destacado', true);
        q = q.order('fecha', { ascending: orden === 'asc' })
             .order('hora', { ascending: true, nullsFirst: true })
             .order('id')
             .range(filas.length, filas.length + PAGINA - 1);
        const pagina = ok(await q);
        filas.push(...pagina);
        if (pagina.length < PAGINA) return filas;
      }
    },
    async guardarActividad({ id, ...campos }) {
      if (id) return ok(await sb.from('actividades').update(campos).eq('id', id).select().single());
      return ok(await sb.from('actividades').insert(campos).select().single());
    },
    async eliminarActividad(id) {
      ok(await sb.from('actividades').delete().eq('id', id));
    },
    // Marca o quita "Destacado" de un contenido (columna de supabase/destacados.sql).
    async destacarContenido(id, destacado) {
      const filas = ok(await sb.from('actividades').update({ destacado }).eq('id', id).select('id'));
      if (!filas.length) throw new Error('No tienes permiso para esta acción.');
    },

    async listarEfemerides() {
      return ok(await sb.from('efemerides').select('*').order('mes').order('dia'));
    },
    async guardarEfemeride({ id, ...campos }) {
      if (id) return ok(await sb.from('efemerides').update(campos).eq('id', id).select().single());
      return ok(await sb.from('efemerides').insert(campos).select().single());
    },
    async eliminarEfemeride(id) {
      ok(await sb.from('efemerides').delete().eq('id', id));
    },

    // Fechas del primer y del último turno registrado (null si no hay ninguno).
    async limitesTurnos() {
      const extremo = async (ascending) =>
        ok(await sb.from('turnos').select('fecha').order('fecha', { ascending }).limit(1))[0]?.fecha || null;
      const [primero, ultimo] = await Promise.all([extremo(true), extremo(false)]);
      return { primero, ultimo };
    },
    async listarTurnos({ desde, hasta } = {}) {
      let q = sb.from('turnos').select('fecha, funcionario, nombre');
      if (desde) q = q.gte('fecha', desde);
      if (hasta) q = q.lte('fecha', hasta);
      return ok(await q.order('fecha').limit(5000));
    },
    async guardarTurno(fecha, funcionario) {
      ok(await sb.from('turnos').upsert({ fecha, funcionario, nombre: null }, { onConflict: 'fecha' }));
    },
    async eliminarTurno(fecha) {
      ok(await sb.from('turnos').delete().eq('fecha', fecha));
    },

    async listarFeriadosLegales({ desde, hasta } = {}) {
      let q = sb.from('feriados_legales').select('*');
      if (desde) q = q.gte('hasta', desde);
      if (hasta) q = q.lte('desde', hasta);
      return ok(await q.order('desde'));
    },
    async guardarFeriadoLegal({ id, ...campos }) {
      if (id) return ok(await sb.from('feriados_legales').update(campos).eq('id', id).select().single());
      return ok(await sb.from('feriados_legales').insert(campos).select().single());
    },
    async eliminarFeriadoLegal(id) {
      ok(await sb.from('feriados_legales').delete().eq('id', id));
    },

    async listarMateriales({ actividad_id } = {}) {
      let q = sb.from('materiales').select('*, actividad:actividades(id, titulo, fecha, tipo)');
      if (actividad_id) q = q.eq('actividad_id', actividad_id);
      return ok(await q.order('creado_en', { ascending: false }).limit(2000));
    },
    async guardarMaterial({ id, ...campos }) {
      if (id) return ok(await sb.from('materiales').update(campos).eq('id', id).select().single());
      return ok(await sb.from('materiales').insert(campos).select().single());
    },
    async eliminarMaterial(id) {
      ok(await sb.from('materiales').delete().eq('id', id));
    },
    // Llama a la función "drive" de Supabase (prepara carpetas y subidas).
    async drive(accion, datos) {
      const { data, error } = await sb.functions.invoke('drive', { body: { accion, ...datos } });
      if (error) {
        let msg = error.message;
        try { msg = (await error.context.json()).error || msg; } catch { /* sin detalle */ }
        if (/Failed to send|NetworkError|Load failed/i.test(msg)) {
          msg = 'No se pudo conectar con el repositorio. Revisa que la función "drive" esté publicada en Supabase.';
        }
        throw new Error(msg);
      }
      return data;
    },
    // Dirección pública de una miniatura guardada en Supabase Storage.
    urlMiniatura(archivo) { return sb.storage.from('miniaturas').getPublicUrl(archivo).data.publicUrl; },
    // Busca las imágenes que falten en un período (función "miniaturas"): { miniaturas, fallidos, pendientes, errores }.
    buscarMiniaturas({ desde, hasta, omitir = [] }) { return this.miniaturas({ desde, hasta, omitir }); },
    // Registra las publicaciones que falten en un período (máximo 31 días): { nuevos, completados, dudosos: [{ fecha, titulo, enlace }] }.
    actualizarContenidos({ desde, hasta }) { return this.miniaturas({ accion: 'contenidos', desde, hasta }); },
    async miniaturas(body) {
      const { data, error } = await sb.functions.invoke('miniaturas', { body });
      if (error) {
        let msg = error.message;
        try { msg = (await error.context.json()).error || msg; } catch { /* sin detalle */ }
        if (/Failed to send|NetworkError|Load failed/i.test(msg)) {
          msg = 'Revisa que la función "miniaturas" esté publicada en Supabase.';
        }
        throw new Error(msg);
      }
      return data;
    },
    // Contenidos municipales: publicaciones de Facebook de una unidad (CONFIG.MUNICIPALES) o, sin "unidad", de todas.
    // De la más antigua a la más nueva.
    async listarMunicipales({ unidad, desde, hasta, destacados = false, soloFechas = false }) {
      const PAGINA = 1000;
      const filas = [];
      // El nombre editado solo se usa en los destacados. Sin su columna (supabase/nombres_destacados.sql) se lee igual.
      let conNombre = destacados;
      for (;;) {
        let q = sb.from('contenidos_municipales')
          .select(soloFechas ? 'fecha' : `id, unidad, fecha, hora, copy, enlace, miniatura, destacado${conNombre ? ', nombre_destacado' : ''}`);
        if (unidad) q = q.eq('unidad', unidad);
        if (desde) q = q.gte('fecha', desde);
        if (hasta) q = q.lte('fecha', hasta);
        if (destacados) q = q.eq('destacado', true);
        const res = await q.order('fecha').order('hora').order('id').range(filas.length, filas.length + PAGINA - 1);
        if (conNombre && res.error?.message.includes('nombre_destacado')) { conNombre = false; continue; }
        const pagina = ok(res);
        filas.push(...pagina);
        if (pagina.length < PAGINA) return filas;
      }
    },
    // Nombre de una actividad destacada: null vuelve al texto de la publicación, que nunca se modifica.
    async nombrarDestacada(id, nombre, municipal) {
      const { data, error } = await sb.from(municipal ? 'contenidos_municipales' : 'actividades')
        .update({ nombre_destacado: nombre }).eq('id', id).select('id');
      if (error?.message.includes('nombre_destacado')) throw new Error('Falta ejecutar supabase/nombres_destacados.sql en Supabase.');
      if (!ok({ data, error }).length) throw new Error('No tienes permiso para esta acción.');
    },
    async destacarMunicipal(id, destacado) {
      const filas = ok(await sb.from('contenidos_municipales').update({ destacado }).eq('id', id).select('id'));
      if (!filas.length) throw new Error('No tienes permiso para esta acción.');
    },
    // Trae de Facebook lo publicado por una unidad en un período (máximo 100 días): { nuevos, revisados }.
    actualizarMunicipales({ unidad, desde, hasta }) { return this.municipales({ accion: 'registrar', unidad, desde, hasta }); },
    // Copia las imágenes que falten: { miniaturas, fallidos, pendientes }.
    miniaturasMunicipales({ unidad, desde, hasta, omitir = [] }) { return this.municipales({ accion: 'miniaturas', unidad, desde, hasta, omitir }); },
    async municipales(body) {
      const { data, error } = await sb.functions.invoke('municipales', { body });
      if (error) {
        let msg = error.message;
        try { msg = (await error.context.json()).error || msg; } catch { /* sin detalle */ }
        if (/Failed to send|NetworkError|Load failed/i.test(msg)) {
          msg = 'Revisa que la función "municipales" esté publicada en Supabase.';
        }
        throw new Error(msg);
      }
      return data;
    },
    // Seguidores por día de Facebook e Instagram: { facebook: [{ fecha, total, estimado }], instagram: [...] }.
    seguidores(rango) { return this.metricas({ ...rango, accion: 'seguidores' }); },
    // Métricas de Facebook e Instagram (función "metricas", lee Windsor.ai).
    // "unidad": id de una unidad municipal (solo Facebook, instagram: null); sin ella, las redes del Alcalde.
    async metricas({ desde, hasta, refrescar = false, accion, unidad }) {
      const { data, error } = await sb.functions.invoke('metricas', { body: { accion, desde, hasta, refrescar, unidad } });
      if (error) {
        let msg = error.message;
        try { msg = (await error.context.json()).error || msg; } catch { /* sin detalle */ }
        if (/Failed to send|NetworkError|Load failed/i.test(msg)) {
          msg = 'No se pudo conectar con las métricas. Revisa que la función "metricas" esté publicada en Supabase.';
        }
        throw new Error(msg);
      }
      return data;
    },

    async listarPerfiles() {
      return ok(await sb.from('perfiles').select('*').order('creado_en', { ascending: false }));
    },
    async actualizarRol(id, rol) {
      ok(await sb.from('perfiles').update({ rol }).eq('id', id));
    },
    async eliminarPerfil(id) {
      ok(await sb.from('perfiles').delete().eq('id', id));
    },
  };
}

function traducirError(msg) {
  const mapa = {
    'Invalid login credentials': 'Correo o contraseña incorrectos.',
    'Email not confirmed': 'Debes confirmar tu correo antes de entrar.',
    'User already registered': 'Ese correo ya está registrado.',
    'Password should be at least 6 characters': 'La contraseña debe tener al menos 6 caracteres.',
  };
  for (const [en, es] of Object.entries(mapa)) if (msg.includes(en)) return es;
  if (/row-level security/i.test(msg)) return 'No tienes permiso para esta acción.';
  return msg;
}

// ---------------------------------------------------------------------
// DEMO (localStorage)
// ---------------------------------------------------------------------
function crearDemo() {
  const CLAVE = 'plataforma-contenidos-demo-v1';
  const uid = () => (crypto.randomUUID ? crypto.randomUUID() : String(Date.now() + Math.random()));
  let datos = JSON.parse(localStorage.getItem(CLAVE) || 'null');
  const guardar = () => localStorage.setItem(CLAVE, JSON.stringify(datos));
  const subs = [];
  const avisar = () => subs.forEach((cb) => cb(datos.sesion));

  if (!datos) {
    datos = {
      sesion: null,
      perfiles: [
        { id: 'demo', email: 'demo@ejemplo.cl', nombre: 'Usuario Demo', rol: 'admin', creado_en: new Date().toISOString() },
        { id: uid(), email: 'periodista@ejemplo.cl', nombre: 'Periodista', rol: 'editor', creado_en: new Date().toISOString() },
        { id: uid(), email: 'nuevo@ejemplo.cl', nombre: 'Nuevo usuario', rol: 'pendiente', creado_en: new Date().toISOString() },
      ],
      actividades: actividadesEjemplo(uid),
      efemerides: EFEMERIDES_BASE.map((e) => ({ id: uid(), idea_contenido: null, ...e })),
    };
    guardar();
  }
  if (!datos.turnos) { datos.turnos = turnosEjemplo(); guardar(); }
  if (!datos.materiales) { datos.materiales = []; guardar(); }
  if (!datos.feriadosLegales) {
    datos.feriadosLegales = [{ id: uid(), funcionario: 'pablo', desde: '2027-01-18', hasta: '2027-02-05', nota: null }];
    guardar();
  }

  if (!datos.municipales) { datos.municipales = municipalesEjemplo(); guardar(); }

  const ordenar = (lista, orden) => lista.sort((a, b) => {
    const c = a.fecha.localeCompare(b.fecha) || (a.hora || '').localeCompare(b.hora || '');
    return orden === 'asc' ? c : -c;
  });

  return {
    modo: 'demo',
    async sesion() { return datos.sesion; },
    onCambioSesion(cb) { subs.push(cb); },
    async entrarDemo(rol) {
      datos.perfiles.find((p) => p.id === 'demo').rol = rol;
      datos.sesion = { user: { id: 'demo' } };
      guardar(); avisar();
    },
    async cambiarRolDemo(rol) {
      datos.perfiles.find((p) => p.id === 'demo').rol = rol;
      guardar();
    },
    async reiniciarDemo() { localStorage.removeItem(CLAVE); },
    async entrar() { throw new Error('En modo demo usa los botones de acceso.'); },
    async registrar() { throw new Error('El registro requiere conectar Supabase.'); },
    async recuperar() { throw new Error('Requiere conectar Supabase.'); },
    async salir() { datos.sesion = null; guardar(); avisar(); },
    async miPerfil() { return datos.perfiles.find((p) => p.id === datos.sesion?.user.id) ?? null; },

    async listarActividades({ desde, hasta, orden = 'asc', destacados = false } = {}) {
      const r = datos.actividades.filter((a) => (!desde || a.fecha >= desde) && (!hasta || a.fecha <= hasta) && (!destacados || a.destacado));
      return ordenar(r.map((a) => ({ destacado: false, ...a })), orden);
    },
    async guardarActividad(a) {
      if (a.id) {
        const i = datos.actividades.findIndex((x) => x.id === a.id);
        datos.actividades[i] = { ...datos.actividades[i], ...a };
      } else {
        a = { ...a, id: uid(), creado_en: new Date().toISOString() };
        datos.actividades.push(a);
      }
      guardar(); return a;
    },
    async eliminarActividad(id) {
      datos.actividades = datos.actividades.filter((a) => a.id !== id); guardar();
    },
    async destacarContenido(id, destacado) { datos.actividades.find((a) => a.id === id).destacado = destacado; guardar(); },

    // En demo no hay función: la miniatura es una dirección de imagen o nada.
    urlMiniatura(archivo) { return archivo; },
    async buscarMiniaturas() { return { miniaturas: {}, fallidos: [], pendientes: 0, errores: [] }; },
    async actualizarContenidos() { return { nuevos: 0, completados: 0, dudosos: [] }; },

    async listarMunicipales({ unidad, desde, hasta, destacados = false, soloFechas = false }) {
      return datos.municipales
        .filter((c) => (!unidad || c.unidad === unidad) && (!desde || c.fecha >= desde) && (!hasta || c.fecha <= hasta) && (!destacados || c.destacado))
        .sort((a, b) => (a.fecha + a.hora).localeCompare(b.fecha + b.hora))
        .map((c) => (soloFechas ? { fecha: c.fecha } : { ...c }));
    },
    async nombrarDestacada(id, nombre, municipal) {
      datos[municipal ? 'municipales' : 'actividades'].find((c) => c.id === id).nombre_destacado = nombre; guardar();
    },
    async destacarMunicipal(id, destacado) { datos.municipales.find((c) => c.id === id).destacado = destacado; guardar(); },
    async actualizarMunicipales() { return { nuevos: 0, revisados: 0 }; },
    async miniaturasMunicipales() { return { miniaturas: {}, fallidos: [], pendientes: 0 }; },

    async listarEfemerides() {
      return [...datos.efemerides].sort((a, b) => a.mes - b.mes || a.dia - b.dia);
    },
    async guardarEfemeride(e) {
      if (e.id) {
        const i = datos.efemerides.findIndex((x) => x.id === e.id);
        datos.efemerides[i] = { ...datos.efemerides[i], ...e };
      } else {
        e = { ...e, id: uid() };
        datos.efemerides.push(e);
      }
      guardar(); return e;
    },
    async eliminarEfemeride(id) {
      datos.efemerides = datos.efemerides.filter((e) => e.id !== id); guardar();
    },

    async limitesTurnos() {
      const fechas = Object.keys(datos.turnos).sort();
      return { primero: fechas[0] || null, ultimo: fechas.at(-1) || null };
    },
    async listarTurnos({ desde, hasta } = {}) {
      return Object.entries(datos.turnos)
        .filter(([f]) => (!desde || f >= desde) && (!hasta || f <= hasta))
        .map(([fecha, v]) => (typeof v === 'string' ? { fecha, funcionario: v } : { fecha, ...v }));
    },
    async guardarTurno(fecha, funcionario) { datos.turnos[fecha] = funcionario; guardar(); },
    async eliminarTurno(fecha) { delete datos.turnos[fecha]; guardar(); },

    async listarFeriadosLegales({ desde, hasta } = {}) {
      return datos.feriadosLegales
        .filter((p) => (!desde || p.hasta >= desde) && (!hasta || p.desde <= hasta))
        .sort((a, b) => a.desde.localeCompare(b.desde));
    },
    async guardarFeriadoLegal(p) {
      if (p.id) {
        const i = datos.feriadosLegales.findIndex((x) => x.id === p.id);
        datos.feriadosLegales[i] = { ...datos.feriadosLegales[i], ...p };
      } else {
        p = { ...p, id: uid() };
        datos.feriadosLegales.push(p);
      }
      guardar(); return p;
    },
    async eliminarFeriadoLegal(id) {
      datos.feriadosLegales = datos.feriadosLegales.filter((p) => p.id !== id); guardar();
    },

    async listarMateriales({ actividad_id } = {}) {
      return datos.materiales
        .filter((m) => !actividad_id || m.actividad_id === actividad_id)
        .map((m) => {
          const a = datos.actividades.find((x) => x.id === m.actividad_id);
          return { ...m, actividad: a ? { id: a.id, titulo: a.titulo, fecha: a.fecha, tipo: a.tipo } : null };
        })
        .sort((a, b) => b.creado_en.localeCompare(a.creado_en));
    },
    async guardarMaterial(m) {
      if (m.id) {
        const i = datos.materiales.findIndex((x) => x.id === m.id);
        datos.materiales[i] = { ...datos.materiales[i], ...m };
      } else {
        m = { ...m, id: uid(), creado_en: new Date().toISOString() };
        datos.materiales.push(m);
      }
      guardar(); return m;
    },
    async eliminarMaterial(id) {
      datos.materiales = datos.materiales.filter((m) => m.id !== id); guardar();
    },
    // En modo demo no se sube nada: se simulan las carpetas y los archivos.
    async drive(accion, d) {
      const id = uid().slice(0, 12);
      if (accion === 'preparar') {
        return {
          carpeta: { id, url: `https://drive.google.com/drive/folders/demo-${id}` },
          subcarpetas: d.destino === 'prensa' ? { video: 'v' + id, audio: 'a' + id, fotos: 'f' + id } : {},
        };
      }
      if (accion === 'iniciar_subida') return { upload_url: null, demo: true };
      return { id };
    },
    // Seguidores de ejemplo: Facebook tiene todo el período; Instagram, solo los últimos 30 días.
    async seguidores({ desde, hasta, unidad }) {
      const DIA = 86400000;
      const hoy = Math.floor(Date.now() / DIA);
      const serie = (base, ritmo, atras) => {
        const puntos = [];
        for (let n = Math.max(Date.parse(desde) / DIA, hoy - atras); n <= Date.parse(hasta) / DIA; n++) {
          const total = Math.round(base + (n - hoy) * ritmo + Math.sin(n / 3) * ritmo * 2);
          puntos.push({ fecha: new Date(n * DIA).toISOString().slice(0, 10), total, estimado: atras < 60 && n < hoy });
        }
        return puntos;
      };
      return { unidad: unidad || 'alcalde', facebook: unidad ? serie(1000 + unidad.length * 700, 3, 3650) : serie(52000, 20, 3650), instagram: unidad ? null : serie(31000, 8, 29), actualizado: new Date().toISOString(), errores: [], demo: true };
    },
    // Métricas de ejemplo: números inventados, con la misma forma que la función real.
    async metricas({ desde, hasta, unidad }) {
      const mover = (f, m) => {
        const [y, mm, d] = f.split('-').map(Number);
        const x = new Date(y, mm - 1 + m, 1);
        const ult = new Date(x.getFullYear(), x.getMonth() + 1, 0).getDate();
        x.setDate(Math.min(d, ult));
        return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
      };
      const dias = Math.round((new Date(hasta) - new Date(desde)) / 86400000) + 1;
      const red = (base, nombre) => {
        const pubs = [...Array(8)].map((_, i) => ({
          id: `${nombre}-${i}`,
          fecha: `${desde}T1${i}:00:00+0000`,
          texto: ['Inauguración de la plaza Los Aromos', 'Operativo de salud en el sector oriente', 'Cursos de natación de verano',
            'Pórticos de seguridad con lectura de patentes', 'Concierto de Navidad en la Plaza de Armas', 'Entrega de juguetes en Villa Las Rosas',
            'Reunión con dirigentes vecinales', 'Avance de obras en avenida León Bustos'][i],
          url: 'https://www.facebook.com/mariomeza2019',
          imagen: null,
          tipo: i % 3 === 0 ? 'Reel' : 'Publicación',
          vistas: Math.round(base * 40 / (i + 1.5)),
          interacciones: Math.round(base * 1.3 / ((i * 7) % 8 + 1)),
        }));
        const tot = (f) => ({ vistas: Math.round(base * 900 * dias * f), interacciones: Math.round(base * 40 * dias * f) });
        return {
          totales: { actual: tot(1), mes_anterior: tot(0.86), anio_anterior: tot(1.12) },
          publicaciones: pubs.length,
          top_interacciones: [...pubs].sort((a, b) => b.interacciones - a.interacciones).slice(0, 5),
          top_vistas: [...pubs].sort((a, b) => b.vistas - a.vistas).slice(0, 5),
        };
      };
      return {
        rangos: {
          actual: { desde, hasta },
          mes_anterior: dias > 62 ? null : { desde: mover(desde, -1), hasta: mover(hasta, -1) },
          anio_anterior: { desde: mover(desde, -12), hasta: mover(hasta, -12) },
        },
        unidad: unidad || 'alcalde',
        facebook: red(unidad ? unidad.length : 60, 'fb'),
        instagram: unidad ? null : red(35, 'ig'),
        actualizado: new Date().toISOString(),
        demo: true,
      };
    },

    async listarPerfiles() { return datos.perfiles.map((p) => ({ ...p })); },
    async actualizarRol(id, rol) { datos.perfiles.find((p) => p.id === id).rol = rol; guardar(); },
    async eliminarPerfil(id) { datos.perfiles = datos.perfiles.filter((p) => p.id !== id); guardar(); },
  };
}

function turnosEjemplo() {
  const ids = ['pablo', 'manuel', 'mauricio'];
  const turnos = {};
  const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - 20);
  for (let i = 0; i < 50; i++, d.setDate(d.getDate() + 1)) {
    const f = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    turnos[f] = ids[Math.floor(i / 7) % 3];
  }
  return turnos;
}

// Publicaciones de ejemplo de las unidades municipales: la primera publica más que las otras.
function municipalesEjemplo() {
  const textos = [
    'Operativo veterinario en terreno\n\nEsta semana estaremos en distintas juntas de vecinos con vacunación y desparasitación gratuita para perros y gatos.\n\nLunes: Los Robles\nMartes: Carlos Camus 2\nMiércoles: Nemesio Antúnez\n\nRecuerda llevar a tu mascota con correa o en un transportador.',
    'Pago de patentes comerciales: el plazo vence el 31 de enero.',
    'Cine en verano llega a Villa Parque del Sol. Trae tu manta y disfruta en familia desde las 20:30 horas.',
    'Inscripciones abiertas para los talleres deportivos de la temporada.',
    '',
    'Conoce los nuevos recorridos de recolección de residuos en la precordillera.',
  ];
  const colores = ['0069B3', '187A4F', 'FF6A4D', '565D69'];
  const unidades = ['municipalidad', 'seguridad', 'deportes', 'dideco', 'cultura', 'salud', 'turismo', 'medioambiente', 'biblioteca'];
  const lista = [];
  const d = new Date(); d.setHours(0, 0, 0, 0);
  for (let n = 0; n < 420; n++, d.setDate(d.getDate() - 1)) {
    const fecha = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    unidades.forEach((unidad, u) => {
      const cuantas = u ? Number((n + u) % 4 === 0) : [1, 2, 0, 6, 1, 3, 0][n % 7];
      for (let i = 0; i < cuantas; i++) {
        const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300"><rect width="400" height="300" fill="#${colores[(n + i) % 4]}"/></svg>`;
        lista.push({
          id: `demo_${unidad}_${n}_${i}`, unidad, fecha, hora: `${String(9 + i).padStart(2, '0')}:30`, copy: textos[(n + i + u) % textos.length],
          enlace: 'https://www.facebook.com/', miniatura: (n + i) % 9 === 4 ? '' : `data:image/svg+xml,${encodeURIComponent(svg)}`, destacado: n % 25 === 3 && i === 0,
        });
      }
    });
  }
  return lista;
}

function actividadesEjemplo(uid) {
  const hoy = new Date(); hoy.setHours(0, 0, 0, 0);
  const f = (n) => {
    const d = new Date(hoy); d.setDate(d.getDate() + n);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };
  const base = [
    [-40, '10:00', 'actividad', 'Inauguración de plaza activa', 'Obras', null, 'realizada', 'Sector norte'],
    [-33, '09:30', 'actividad', 'Operativo de salud en sector rural', 'Salud', null, 'realizada', 'Posta rural'],
    [-26, '18:00', 'actividad', 'Cuenta a juntas de vecinos', 'Reunión', null, 'realizada', 'Salón municipal'],
    [-20, '11:00', 'contenido', 'Video resumen operativo de salud', 'Salud', 'Instagram', 'realizada', null],
    [-12, '12:00', 'actividad', 'Entrega de becas municipales', 'Educación', null, 'realizada', 'Teatro municipal'],
    [-8,  '16:00', 'actividad', 'Visita a obras de pavimentación', 'Obras', null, 'realizada', 'Villa centro'],
    [-5,  null,    'contenido', 'Cápsula: avance de obras', 'Obras', 'Facebook', 'realizada', null],
    [-2,  '19:00', 'actividad', 'Concierto en la plaza', 'Cultura', null, 'realizada', 'Plaza de Armas'],
    [0,   '09:00', 'actividad', 'Reunión de equipo de comunicaciones', 'Reunión', null, 'planificada', 'Alcaldía'],
    [0,   null,    'contenido', 'Post efeméride del día', 'Otro', 'Instagram', 'planificada', null],
    [1,   '11:00', 'actividad', 'Recorrido por talleres deportivos', 'Deporte', null, 'planificada', 'Estadio municipal'],
    [2,   null,    'contenido', 'Reel: talleres de verano', 'Deporte', 'TikTok', 'planificada', null],
    [3,   '10:30', 'actividad', 'Firma de convenio con universidad', 'Ceremonia', null, 'planificada', 'Alcaldía'],
    [4,   null,    'contenido', 'Nota web: convenio universitario', 'Educación', 'Web', 'planificada', null],
    [9,   '17:00', 'actividad', 'Cabildo ciudadano', 'Social', null, 'planificada', 'Gimnasio municipal'],
    [15,  '10:00', 'actividad', 'Lanzamiento programa medioambiental', 'Medio ambiente', null, 'planificada', 'Parque comunal'],
  ];
  return base.map(([n, hora, tipo, titulo, categoria, canal, estado, lugar]) => ({
    id: uid(), fecha: f(n), hora, tipo, titulo, categoria, canal, estado, lugar,
    descripcion: null, responsable: null, enlace: null, creado_en: new Date().toISOString(),
  }));
}
