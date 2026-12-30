import { CONFIG } from './config.js';
import { crearDB } from './db.js';
import { FERIADOS } from './feriados.js';
import { REDES, CANALES_DIFUSION, REDES_MUNICIPALES } from './redes.js';

// ---------------------------------------------------------------------
// Constantes y utilidades
// ---------------------------------------------------------------------
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio',
  'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const DIAS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
const ROLES = { pendiente: 'Pendiente', lector: 'Lector', editor: 'Editor', admin: 'Administrador' };
const ESTADOS = {
  planificada: 'Planificada', realizada: 'Realizada', publicada: 'Publicada',
  suspendida: 'Suspendida', cancelada: 'Cancelada',
};
// "canal" se guarda como texto con varias redes separadas por coma.
const canalesDe = (a) => (a.canal ? a.canal.split(',').map((c) => c.trim()).filter(Boolean) : []);
const enlacesDe = (a) => [
  ...CONFIG.ENLACES.filter((e) => a[e.campo]).map((e) => ({ red: e.red, url: a[e.campo] })),
  ...(a.enlace ? [{ red: 'Enlace', url: a.enlace }] : []),
];
const TIPOS = { actividad: 'Actividad', contenido: 'Contenido' };
// Una actividad pendiente se llama "Programada"; un contenido, "Planificada".
const estadosDe = (tipo) => (tipo === 'actividad' ? { ...ESTADOS, planificada: 'Programada' } : ESTADOS);
const estadoTag = (a) => `<span class="estado ${a.tipo === 'actividad' ? 'estado-caja ' : ''}estado-${a.estado}">${estadosDe(a.tipo)[a.estado]}</span>`;
// El responsable de una actividad es un departamento o un externo. Los registros
// antiguos con el nombre de un funcionario de comunicaciones se muestran sin responsable.
const responsableDe = (a) => (a.tipo === 'actividad' && CONFIG.TURNOS.some((t) => t.nombre === a.responsable) ? '' : a.responsable || '');
const TURNOS = Object.fromEntries(CONFIG.TURNOS.map((t) => [t.id, t]));
const DESTINOS = { redes: 'Redes Mario Meza', prensa: 'Prensa', municipalidad: 'Municipalidad de Linares' };
const AMBITOS = { local: 'Local', regional: 'Regional', nacional: 'Nacional', internacional: 'Internacional' };

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const opciones = (obj, sel) => Object.entries(obj)
  .map(([v, t]) => `<option value="${v}" ${v === sel ? 'selected' : ''}>${esc(t)}</option>`).join('');

const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const parse = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const hoy = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };
const sumar = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const diasEntre = (a, b) => Math.round((parse(b) - parse(a)) / 86400000) + 1;
const lunes = (d) => sumar(d, -((d.getDay() + 6) % 7));
const fechaLarga = (s) => cap(parse(s).toLocaleDateString('es-CL', { weekday: 'long', day: 'numeric', month: 'long' }));
const fechaCorta = (s) => parse(s).toLocaleDateString('es-CL', { day: '2-digit', month: 'short', year: 'numeric' });
const hora = (h) => (h ? h.slice(0, 5) : '');

// ---------------------------------------------------------------------
// Búsqueda por palabras clave (Contenidos Mario Meza y Contenidos Municipales)
// ---------------------------------------------------------------------
// Algunas publicaciones usan letras Unicode en negrita o cursiva (𝗺𝗮𝘀𝗰𝗼𝘁𝗮𝘀): aquí todo pasa a letra simple,
// en minúscula y sin tildes. La ñ se conserva, para no confundir «año» con «ano».
const letras = new Map();
function letraSimple(c) {
  let l = letras.get(c);
  if (!l) {
    const base = c.normalize('NFKD').replace(/(?!\u0303)\p{M}/gu, '');
    l = { t: base.toLowerCase(), letra: /[\p{L}\p{N}\p{M}]/u.test(base), mayus: base !== base.toLowerCase() };
    letras.set(c, l);
  }
  return l;
}
// { t: texto simple, pos: lugar de cada letra en el original, ini: 1 si ahí empieza una palabra }.
// En #LinaresDeportes también empieza una palabra en la D.
const simples = new Map();
function simplificar(texto) {
  let s = simples.get(texto);
  if (s) return s;
  let t = '';
  const pos = [];
  const ini = [];
  let previa = { letra: false, mayus: false };
  let i = 0;
  for (const c of texto) {
    const l = letraSimple(c);
    for (let k = 0; k < l.t.length; k++) {
      pos.push(i);
      ini.push(k === 0 && l.letra && (!previa.letra || (l.mayus && !previa.mayus)) ? 1 : 0);
    }
    t += l.t;
    if (l.t) previa = l;
    i += c.length;
  }
  s = { t, pos: Uint32Array.from([...pos, texto.length]), ini: Uint8Array.from(ini) };
  simples.set(texto, s);
  return s;
}
// Lo escrito en el buscador: [[palabras que deben estar todas], [otra opción, separada por coma]].
const palabrasDe = (q) => q.split(',')
  .map((g) => simplificar(g).t.split(/[^\p{L}\p{N}\p{M}]+/u).filter(Boolean)).filter((g) => g.length);
// Lugar de una palabra desde "desde", o -1. Calza al inicio de una palabra: «deporte» encuentra «deportes», y «arte» no encuentra «martes».
function lugarDe(s, palabra, desde = 0) {
  let i = s.t.indexOf(palabra, desde);
  while (i >= 0 && !s.ini[i]) i = s.t.indexOf(palabra, i + 1);
  return i;
}
const menciona = (textos, grupos) => {
  const ss = textos.filter(Boolean).map(simplificar);
  return grupos.some((g) => g.every((p) => ss.some((s) => lugarDe(s, p) >= 0)));
};
// Tramos [inicio, fin] del texto original que calzan. Las palabras muy cortas («de», «la») no se marcan si hay otras.
function tramos(texto, grupos) {
  const s = simplificar(texto);
  const res = [];
  for (const g of grupos) {
    const largas = g.filter((p) => p.length > 3);
    for (const p of largas.length ? largas : g) {
      for (let i = lugarDe(s, p); i >= 0; i = lugarDe(s, p, i + p.length)) res.push([s.pos[i], s.pos[i + p.length]]);
    }
  }
  return res.sort((a, b) => a[0] - b[0] || b[1] - a[1]);
}
// HTML del texto con las palabras encontradas en <mark>. "desde": dónde empezar a mostrar.
function marcar(texto, grupos = [], desde = 0) {
  let html = '';
  let i = desde;
  for (const [a, b] of tramos(texto, grupos)) {
    if (a < i) continue;
    html += `${esc(texto.slice(i, a))}<mark>${esc(texto.slice(a, b))}</mark>`;
    i = b;
  }
  return html + esc(texto.slice(i));
}
// Para las fichas: si la palabra está lejos del inicio, el texto parte un poco antes de ella.
function fragmento(texto, grupos) {
  const primero = tramos(texto, grupos)[0]?.[0] ?? 0;
  if (primero < 60) return marcar(texto, grupos);
  const desde = texto.slice(0, primero - 24).search(/\S+$/);
  return `… ${marcar(texto, grupos, desde < 0 ? primero : desde)}`;
}
const BUSCA_MAX = 60; // fichas que se muestran de una vez en los resultados
const BUSCA_AYUDA = 'Con varias palabras se buscan las publicaciones que las tengan todas. Sepáralas con comas para encontrar cualquiera de ellas';

// ---------------------------------------------------------------------
// Estado
// ---------------------------------------------------------------------
const app = $('#app');
const state = {
  db: null,
  uid: undefined,
  perfil: null,
  real: null, // mientras el Administrador mira como otro rol: { perfil, db } verdaderos (ver verComo)
  efemerides: [],
  cache: new Map(),
  dest: { vista: 'gantt', q: '', red: '', anio: '', mes: '' }, // Actividades destacadas
  hist: {
    actividad: { q: '', categoria: '', estado: '', periodo: 'semana', desde: '', hasta: '', vista: 'calendario', mes: null },
    contenido: { q: '', categoria: '', estado: '', canal: '', desde: '', hasta: '', vista: 'calendario', mes: null },
  },
  muni: { ver: 'mes', mes: null, anio: null, q: '', todo: null }, // Contenidos Municipales (ver FILTROS_MUNI)
  inicioPeriodo: 'semana', // filtro de tiempo del Dashboard (ver PERIODOS_DASH)
  metricasPeriodo: 'semana', // filtro de tiempo de Métricas (ver PERIODOS_MET)
  efeMes: new Date().getMonth() + 1,
  turnos: new Map(),
  turnosNombre: new Map(), // nombre libre de los turnos 'otro' (personas fuera de la lista)
  turnoAnio: new Date().getFullYear(),
  feriadosLegales: [],
};
const puedeEditar = () => ['editor', 'admin'].includes(state.perfil?.rol);
const esAdmin = () => state.perfil?.rol === 'admin';
// El Lector no ve el material en Drive ni los feriados legales, y no exporta a CSV.
// Las mismas reglas están en RLS (supabase/permisos_por_rol.sql).
const veMaterial = () => puedeEditar();
const veFeriadosLegales = () => puedeEditar();
// Un editor crea, edita y elimina contenidos. Las actividades solo las gestiona un administrador.
const puedeEditarTipo = (tipo) => esAdmin() || (puedeEditar() && tipo === 'contenido');
const cargarTurnos = async (desde, hasta) => {
  try {
    const lista = await state.db.listarTurnos({ desde, hasta });
    lista.forEach((t) => {
      state.turnos.set(t.fecha, t.funcionario);
      if (t.nombre) state.turnosNombre.set(t.fecha, t.nombre); else state.turnosNombre.delete(t.fecha);
    });
  } catch { /* si la tabla aún no existe, la plataforma sigue funcionando sin turnos */ }
};
const cargarFeriadosLegales = async (desde, hasta) => {
  if (!veFeriadosLegales()) { state.feriadosLegales = []; return; }
  try { state.feriadosLegales = await state.db.listarFeriadosLegales({ desde, hasta }); } catch { state.feriadosLegales = []; }
};
// Funcionarios (objetos de CONFIG.TURNOS) con feriado legal ese día.
const enFeriadoLegal = (fechaISO) => CONFIG.TURNOS.filter((t) =>
  state.feriadosLegales.some((p) => p.funcionario === t.id && p.desde <= fechaISO && fechaISO <= p.hasta));
const feriadoDe = (fechaISO) => FERIADOS[fechaISO] || null;
const feriadoTitulo = (f) => `Feriado: ${f.nombre}${f.irrenunciable ? ' (irrenunciable)' : ''}`;
const turnoDe = (fechaISO) => {
  const id = state.turnos.get(fechaISO);
  if (id === 'otro') {
    const n = state.turnosNombre.get(fechaISO) || 'Otro';
    return { id: 'otro', nombre: n, corto: n, color: 'gris' };
  }
  return TURNOS[id] || null;
};
const quitarColorTurno = (clases) => clases.replace(/\bturno-(azul|amarillo|verde|gris)\b/g, '').trim();
// Una actividad se da por realizada cuando pasan más de 2 horas de su inicio.
// Sin hora registrada, cuando termina el día.
const HORAS_REALIZADA = 2;
const yaPaso = (fechaISO, h) => {
  if (!fechaISO) return false;
  if (!h) return fechaISO < iso(hoy());
  const limite = parse(fechaISO);
  const [hh, mm] = h.split(':').map(Number);
  limite.setHours(hh + HORAS_REALIZADA, mm);
  return new Date() > limite;
};
// Guarda en memoria lo leído y pone al día el estado de las actividades programadas.
const cachear = (lista) => lista.forEach((a) => {
  if (a.tipo === 'actividad' && a.estado === 'planificada' && yaPaso(a.fecha, a.hora)) a.estado = 'realizada';
  state.cache.set(a.id, a);
});

function toast(msg, tipo = 'ok') {
  const t = $('#toast');
  t.textContent = msg;
  t.className = `toast toast-${tipo}`;
  t.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { t.hidden = true; }, 3500);
}

// ---------------------------------------------------------------------
// Arranque y sesión
// ---------------------------------------------------------------------
async function iniciar() {
  document.title = CONFIG.TITULO;
  try {
    state.db = await crearDB(CONFIG);
  } catch (e) {
    app.innerHTML = `<div class="centro"><div class="alerta error">No se pudo iniciar: ${esc(e.message)}</div></div>`;
    return;
  }
  state.db.onCambioSesion((s) => {
    const uid = s?.user?.id ?? null;
    if (uid !== state.uid) cargarSesion();
  });
  window.addEventListener('hashchange', router);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') cerrarModal(); });
  await cargarSesion();
}

async function cargarSesion() {
  if (state.real) { state.db = state.real.db; state.real = null; } // recargar la sesión termina la vista como otro rol
  const s = await state.db.sesion();
  state.uid = s?.user?.id ?? null;
  if (!s) { state.perfil = null; return vistaLogin(); }
  state.errorPerfil = null;
  try { state.perfil = await state.db.miPerfil(); } catch (e) { state.perfil = null; state.errorPerfil = e.message; }
  if (!state.perfil || state.perfil.rol === 'pendiente') return vistaPendiente();
  try { state.efemerides = await state.db.listarEfemerides(); } catch { state.efemerides = []; }
  renderShell();
  router();
}

// Vista por rol: el Administrador mira la plataforma como otro rol, con las mismas reglas de la interfaz.
// La sesión sigue siendo la suya, así que mientras tanto se bloquea todo lo que escribe. Con rol vacío, vuelve a la suya.
const ESCRIBE = /^(guardar|eliminar|destacar|nombrar|actualizar|buscarMiniaturas|miniaturas|municipales|drive)/;
function verComo(rol) {
  if (actualizacion.activa) { toast('Espera a que termine la actualización en curso.', 'error'); return; }
  const real = state.real || { perfil: state.perfil, db: state.db };
  if (real.perfil.rol !== 'admin') return;
  cerrarModal();
  state.real = rol ? real : null;
  state.perfil = rol ? { ...real.perfil, rol } : real.perfil;
  state.db = rol ? new Proxy(real.db, {
    get: (db, metodo) => (typeof db[metodo] === 'function' && ESCRIBE.test(metodo)
      ? async () => { throw new Error(`Estás viendo como ${ROLES[rol]}: no se guardan cambios.`); }
      : db[metodo]),
  }) : real.db;
  history.replaceState(null, '', rol ? '#/inicio' : '#/roles');
  if (rol === 'pendiente') vistaPendiente();
  else { renderShell(); router(); }
  if (rol) bandaRol(rol);
  window.scrollTo(0, 0);
}
function bandaRol(rol) {
  const b = document.createElement('div');
  b.className = 'banda-rol';
  b.setAttribute('role', 'status');
  b.innerHTML = `<span>Estás viendo la plataforma como <b>${ROLES[rol]}</b>. No se guardan cambios</span><button class="btn" type="button">Volver a Administrador</button>`;
  b.querySelector('button').onclick = () => verComo('');
  app.append(b);
}

function vistaLogin(modo = 'entrar') {
  const demo = state.db.modo === 'demo';
  app.innerHTML = `
  <div class="centro">
    <div class="login">
      <div class="login-marca">
        <div class="logo">${esc(CONFIG.TITULO.charAt(0))}</div>
        <h1>${esc(CONFIG.TITULO)}</h1>
        <p>${esc(CONFIG.SUBTITULO)}</p>
      </div>
      ${demo ? `
        <div class="alerta info">
          <b>Modo demo.</b> No hay base de datos conectada: los datos se guardan solo en este navegador.
          Para usar la plataforma real, configura Supabase en <code>js/config.js</code>.
        </div>
        <p class="etiqueta">Entrar como</p>
        <div class="demo-roles">
          <button class="btn" data-demo="admin">Administrador</button>
          <button class="btn btn-sec" data-demo="editor">Editor</button>
          <button class="btn btn-sec" data-demo="lector">Lector</button>
        </div>` : `
        <form id="form-login" class="form">
          ${modo === 'registro' ? '<label>Nombre<input name="nombre" required autocomplete="name"></label>' : ''}
          <label>Correo<input name="email" type="email" required autocomplete="email"></label>
          ${modo !== 'recuperar' ? `<label>Contraseña<input name="password" type="password" minlength="6" required autocomplete="${modo === 'registro' ? 'new-password' : 'current-password'}"></label>` : ''}
          <button class="btn btn-bloque" type="submit">${{ entrar: 'Entrar', registro: 'Crear cuenta', recuperar: 'Enviar enlace' }[modo]}</button>
        </form>
        <div class="login-links">
          ${modo !== 'entrar' ? '<a href="#" data-modo="entrar">Ya tengo cuenta</a>' : '<a href="#" data-modo="registro">Solicitar acceso</a>'}
          ${modo === 'entrar' ? '<a href="#" data-modo="recuperar">Olvidé mi contraseña</a>' : ''}
        </div>`}
    </div>
  </div>`;

  $$('[data-demo]').forEach((b) => b.addEventListener('click', () => state.db.entrarDemo(b.dataset.demo)));
  $$('[data-modo]').forEach((a) => a.addEventListener('click', (e) => { e.preventDefault(); vistaLogin(a.dataset.modo); }));
  $('#form-login')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.target));
    const btn = e.target.querySelector('button');
    btn.disabled = true;
    try {
      if (modo === 'entrar') {
        await state.db.entrar(f.email, f.password);
      } else if (modo === 'registro') {
        const r = await state.db.registrar(f.email, f.password, f.nombre);
        toast(r.requiereConfirmacion
          ? 'Cuenta creada. Revisa tu correo para confirmarla.'
          : 'Cuenta creada. Un administrador debe aprobar tu acceso.');
        if (r.requiereConfirmacion) vistaLogin('entrar');
      } else {
        await state.db.recuperar(f.email);
        toast('Si el correo existe, recibirás un enlace para restablecer la contraseña.');
        vistaLogin('entrar');
      }
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      btn.disabled = false;
    }
  });
}

function vistaPendiente() {
  app.innerHTML = `
  <div class="centro">
    <div class="login">
      <div class="login-marca"><div class="logo">${esc(CONFIG.TITULO.charAt(0))}</div><h1>Acceso pendiente</h1></div>
      <p>Tu cuenta${state.perfil ? ` (<b>${esc(state.perfil.email)}</b>)` : ''} fue creada, pero un administrador debe asignarte un rol antes de que puedas ver la plataforma.</p>
      ${state.errorPerfil ? `<div class="alerta error">No se pudo leer tu perfil: ${esc(state.errorPerfil)}</div>` : ''}
      ${!state.perfil && !state.errorPerfil ? '<div class="alerta error">Tu cuenta no tiene perfil en la base de datos. Un administrador debe crearlo.</div>' : ''}
      <div class="demo-roles">
        <button class="btn" id="btn-reintentar">Volver a comprobar</button>
        <button class="btn btn-sec" id="btn-salir">Cerrar sesión</button>
      </div>
    </div>
  </div>`;
  $('#btn-reintentar').onclick = cargarSesion;
  $('#btn-salir').onclick = () => state.db.salir();
}

// Íconos de línea (trazos de Lucide, licencia ISC). Toman el color del texto.
const ICONOS = {
  contenido: '<rect width="18" height="18" x="3" y="3" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21"/>',
  carpeta: '<path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/>',
  subir: '<path d="M12 3v12"/><path d="m17 8-5-5-5 5"/><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>',
  abrir: '<path d="M7 7h10v10"/><path d="M7 17 17 7"/>',
  prensa: '<path d="M15 18h-5"/><path d="M18 14h-8"/><path d="M4 22h16a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2H8a2 2 0 0 0-2 2v16a2 2 0 0 1-4 0v-9a2 2 0 0 1 2-2h2"/><rect width="8" height="4" x="10" y="6" rx="1"/>',
  actualizar: '<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/>',
  menu: '<path d="M4 6h16"/><path d="M4 12h16"/><path d="M4 18h16"/>',
};
const icono = (n) => `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true">${ICONOS[n]}</svg>`;

// ---------------------------------------------------------------------
// Estructura principal y navegación
// ---------------------------------------------------------------------
function renderShell() {
  const links = [
    ['inicio', 'Dashboard'],
    ['turnos', 'Turnos'],
    ['actividades', 'Actividades'],
    ['contenidos', 'Contenidos Mario Meza'],
    ['municipales', 'Contenidos Municipales'],
    ['destacadas', 'Actividades destacadas'],
    ['efemerides', 'Efemérides'],
    ['redes', 'Redes'],
    ['metricas', 'Métricas'],
  ];
  links.push(['usuarios', 'Usuarios y permisos']);
  if (esAdmin()) links.push(['roles', 'Vista por rol']);
  const demo = state.db.modo === 'demo';

  app.innerHTML = `
  <div class="layout">
    <aside class="sidebar">
      <div class="marca">
        <div class="logo">${esc(CONFIG.TITULO.charAt(0))}</div>
        <div><div class="marca-titulo">${esc(CONFIG.TITULO)}</div><div class="marca-sub">${esc(CONFIG.SUBTITULO)}</div></div>
        <button class="btn-menu" id="btn-menu" aria-label="Menú" aria-expanded="false" aria-controls="menu">${icono('menu')}</button>
      </div>
      <nav id="menu">${links.map(([r, t]) => `<a href="#/${r}" data-ruta="${r}">${t}</a>`).join('')}</nav>
      <div class="usuario">
        <div class="usuario-nombre">${esc(state.perfil.nombre || state.perfil.email)}</div>
        ${demo
          ? `<select id="rol-demo" title="Probar permisos" aria-label="Rol de prueba">${opciones({ admin: 'Administrador', editor: 'Editor', lector: 'Lector' }, state.perfil.rol)}</select>`
          : `<span class="badge rol-${state.perfil.rol}">${ROLES[state.perfil.rol]}</span>`}
        <button class="btn-link" id="btn-salir">Cerrar sesión</button>
      </div>
    </aside>
    <div class="principal">
      ${demo ? '<div class="banda-demo">Modo demo: los datos se guardan solo en este navegador. <button class="btn-link" id="btn-reset">Reiniciar datos</button></div>' : ''}
      <main id="vista" class="vista"></main>
    </div>
  </div>`;

  $('#btn-salir').onclick = () => state.db.salir();
  // Menú desplegable en teléfono: se cierra al elegir una sección.
  const abrirMenu = (abierto) => {
    $('.sidebar').classList.toggle('abierto', abierto);
    $('#btn-menu').setAttribute('aria-expanded', String(abierto));
  };
  $('#btn-menu').onclick = () => abrirMenu(!$('.sidebar').classList.contains('abierto'));
  $('#menu').addEventListener('click', (e) => { if (e.target.closest('a')) abrirMenu(false); });
  $('#btn-reset')?.addEventListener('click', async () => {
    if (!confirm('¿Borrar los datos de demo y volver a los de ejemplo?')) return;
    await state.db.reiniciarDemo();
    location.reload();
  });
  $('#rol-demo')?.addEventListener('change', async (e) => {
    await state.db.cambiarRolDemo(e.target.value);
    await cargarSesion();
    toast(`Ahora ves la plataforma como ${ROLES[e.target.value]}.`);
  });

  // Delegación de clics para abrir fichas
  $('#vista').addEventListener('click', (e) => {
    const act = e.target.closest('[data-act]');
    if (act) return abrirActividad(state.cache.get(act.dataset.act), null, null, Boolean(act.closest('[data-consulta]')));
    const nuevo = e.target.closest('[data-nuevo]');
    if (nuevo) return abrirActividad(null, nuevo.dataset.nuevo || iso(hoy()), nuevo.dataset.tipo);
    const efe = e.target.closest('[data-efe]');
    if (efe) return abrirEfemeride(state.efemerides.find((x) => x.id === efe.dataset.efe));
    if (e.target.closest('[data-efe-nueva]')) return abrirEfemeride(null);
  });
}

async function router() {
  if (!state.perfil || state.perfil.rol === 'pendiente') return;
  const vista = $('#vista');
  if (!vista) return;
  // "sub": lo que sigue a la sección, como la unidad en #/municipales/seguridad.
  let [ruta, sub] = location.hash.replace(/^#\/?/, '').split('/');
  ruta ||= 'inicio';
  if (ruta === 'dashboard' || ruta === 'calendario') ruta = 'inicio'; // enlaces antiguos
  if (ruta === 'repositorio') ruta = 'contenidos'; // enlace antiguo: el material está en cada ficha
  if (ruta === 'roles' && !esAdmin()) ruta = 'inicio';
  const vistas = {
    inicio: vistaInicio, roles: vistaRoles,
    actividades: (v) => vistaHistorico(v, 'actividad'), contenidos: (v) => vistaHistorico(v, 'contenido'),
    historico: (v) => vistaHistorico(v, 'actividad'),
    efemerides: vistaEfemerides, usuarios: vistaUsuarios, turnos: vistaTurnos, redes: vistaRedes, metricas: (v) => vistaMetricas(v, sub),
    municipales: (v) => vistaMunicipales(v, sub), destacadas: vistaDestacadas,
  };
  const fn = vistas[ruta] || vistaInicio;
  $$('nav a').forEach((a) => a.classList.toggle('activo', a.dataset.ruta === (ruta === 'historico' ? 'actividades' : ruta)));
  vista.innerHTML = '<div class="cargando">Cargando…</div>';
  try {
    await fn(vista);
  } catch (e) {
    vista.innerHTML = `<div class="alerta error">Error al cargar: ${esc(e.message)}</div>`;
  }
}

// ---------------------------------------------------------------------
// Componentes
// ---------------------------------------------------------------------
function efeTag(e) {
  return `<button class="efe-tag ambito-${e.ambito}" data-efe="${e.id}" title="${esc(e.descripcion || '')}">${esc(e.titulo)}</button>`;
}

function turnoTag(t) {
  return t ? `<span class="turno-tag turno-${t.color}" title="Turno: ${esc(t.nombre)}">Turno: ${esc(t.corto)}</span>` : '';
}

// Selector de turno (solo admin). Guarda al cambiar.
function selectorTurno(fecha) {
  const actual = state.turnos.get(fecha) || '';
  const t = turnoDe(fecha);
  return `<select class="turno-select ${t ? `turno-${t.color}` : ''}" data-turno-fecha="${fecha}" aria-label="Turno del ${fecha}">
    <option value="">—</option>${actual === 'otro' ? `<option value="otro" selected>${esc(t.nombre)}</option>` : ''}${CONFIG.TURNOS.map((t) => `<option value="${t.id}" ${t.id === actual ? 'selected' : ''}>${esc(t.corto)}</option>`).join('')}
  </select>`;
}

async function cambiarTurno(sel, alTerminar) {
  const fecha = sel.dataset.turnoFecha;
  const valor = sel.value;
  if (valor === 'otro') return;
  sel.disabled = true;
  try {
    if (valor) await state.db.guardarTurno(fecha, valor);
    else await state.db.eliminarTurno(fecha);
    if (valor) state.turnos.set(fecha, valor); else state.turnos.delete(fecha);
    state.turnosNombre.delete(fecha);
    sel.querySelector('option[value="otro"]')?.remove();
    sel.className = quitarColorTurno(sel.className) + (valor ? ` turno-${TURNOS[valor].color}` : '');
    toast(valor ? `Turno del ${fechaLarga(fecha).toLowerCase()}: ${TURNOS[valor].nombre}.` : 'Turno eliminado.');
    alTerminar?.();
  } catch (e) {
    sel.value = state.turnos.get(fecha) || '';
    toast(e.message, 'error');
  } finally {
    sel.disabled = false;
  }
}

function feriadoTag(f) {
  return f ? `<span class="feriado-tag" title="${esc(feriadoTitulo(f))}">${esc(f.nombre)}</span>` : '';
}

// Encabezado de un día de la semana. El feriado va siempre al costado derecho de la fecha,
// para que los turnos queden alineados entre los días.
const cabDia = (nombre, d) => `<header><h3>${nombre} ${parse(d).getDate()}</h3>${feriadoTag(feriadoDe(d))}</header>`;
// Clases y atributos de un día de la semana. Hoy toma el color de quien está de turno (azul si no hay turno).
const attrsDia = (d) => {
  const h = iso(hoy());
  const color = d === h ? turnoDe(d)?.color : '';
  return `class="ag-dia ${feriadoDe(d) ? 'es-feriado' : ''} ${d === h ? 'es-hoy' : ''} ${color ? `turno-${color}` : ''} ${d < h ? 'pasado' : ''}" ${d === h ? 'aria-current="date"' : ''} aria-label="${d === h ? 'Hoy, ' : ''}${fechaLarga(d)}"`;
};
// Lo mismo en los calendarios por mes: nombre del feriado junto al número (en teléfono, solo la marca roja).
const feriadoCab = (f) => (f ? `<span class="cal-feriado" title="${esc(feriadoTitulo(f))}">${esc(f.nombre)}</span><span class="feriado-rect" title="${esc(feriadoTitulo(f))}"></span>` : '');

function flTags(lista) {
  return lista.map((t) => `<span class="fl-tag turno-${t.color}" title="Feriado legal: ${esc(t.nombre)}">FL ${esc(t.corto)}</span>`).join('');
}

function vacio(msg) { return `<div class="vacio">${esc(msg)}</div>`; }

// ---------------------------------------------------------------------
// DASHBOARD (ruta #/inicio): agenda de la semana, totales y métricas de redes
// ---------------------------------------------------------------------
// ---------------------------------------------------------------------
// MÉTRICAS de redes (Facebook e Instagram, vía Windsor.ai)
// ---------------------------------------------------------------------
const nf = (x) => Number(x || 0).toLocaleString('es-CL');
const fechaRango = (r) => `${parse(r.desde).toLocaleDateString('es-CL', { day: 'numeric', month: 'short' })} – ${parse(r.hasta).toLocaleDateString('es-CL', { day: 'numeric', month: 'short', year: 'numeric' })}`;

// Variación porcentual con flecha y color.
function variacion(actual, antes) {
  if (!antes) return '<span class="var var-neutra">sin datos</span>';
  const p = ((actual - antes) / antes) * 100;
  const clase = p > 0.5 ? 'var-sube' : p < -0.5 ? 'var-baja' : 'var-neutra';
  const flecha = p > 0.5 ? '▲' : p < -0.5 ? '▼' : '=';
  return `<span class="var ${clase}">${flecha} ${Math.abs(p).toLocaleString('es-CL', { maximumFractionDigits: 1 })}%</span>`;
}

function tarjetaRed(nombre, clase, d, rangos) {
  const t = d.totales;
  if (!t) {
    return `<div class="met-red ${clase}"><h3>${nombre} <small>${nf(d.publicaciones)} publicaciones</small></h3>
      <div class="item-sub">No se pudieron leer los totales de ${nombre}.</div></div>`;
  }
  const comp = (k, campo, txt) => (t[k] && t.actual
    ? `<div title="${esc(fechaRango(rangos[k]))}: ${nf(t[k][campo])}">${txt} ${variacion(t.actual[campo], t[k][campo])}</div>`
    : `<div>${txt} <span class="var var-neutra">sin datos</span></div>`);
  const fila = (campo, titulo) => `
    <div class="met-total">
      <div class="met-num">${t.actual ? nf(t.actual[campo]) : '—'}</div>
      <div class="met-tit">${titulo}</div>
      <div class="met-comp">
        ${rangos.mes_anterior ? comp('mes_anterior', campo, 'vs un mes antes') : ''}
        ${comp('anio_anterior', campo, 'vs un año antes')}
      </div>
    </div>`;
  return `
    <div class="met-red ${clase}">
      <h3>${nombre} <small>${nf(d.publicaciones)} publicaciones</small></h3>
      <div class="met-totales">${fila('vistas', 'Visualizaciones')}${fila('interacciones', 'Interacciones')}</div>
    </div>`;
}

function listaTop(titulo, lista, campo, clase) {
  const unidad = campo === 'vistas' ? 'visualizaciones' : 'interacciones';
  return `
    <div class="met-top ${clase}">
      <h3>${titulo}</h3>
      ${lista.length ? `<ol>${lista.map((p) => `
        <li>
          <a href="${esc(p.url)}" target="_blank" rel="noopener" class="met-pub">
            ${p.imagen ? `<img src="${esc(p.imagen)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">` : '<span class="met-sinimg"></span>'}
            <span class="met-pub-txt">
              <span class="met-pub-texto">${esc(p.texto || '(sin texto)')}</span>
              <span class="item-sub">${p.fecha ? fechaCorta(p.fecha.slice(0, 10)) : ''} · ${esc(p.tipo)}</span>
            </span>
            <span class="met-pub-num"><b>${nf(p[campo])}</b><small>${unidad}</small></span>
          </a>
        </li>`).join('')}</ol>` : vacio('Sin publicaciones en este período')}
    </div>`;
}

// Las unidades municipales solo tienen Facebook conectado en Windsor.ai. La versión anterior de la función
// no conoce las unidades y respondería con las cifras del Alcalde: se avisa en vez de mostrarlas.
function revisarUnidad(datos, unidad) {
  if (unidad && datos.unidad !== unidad.id) throw new Error('Falta publicar la nueva versión de la función "metricas" en Supabase.');
}

// "unidad": unidad municipal (CONFIG.MUNICIPALES); sin ella, las redes del Alcalde.
async function pintarMetricas(cont, p, unidad = null, refrescar = false) {
  if (!cont) return;
  const hasta = iso(p.fin < hoy() ? p.fin : hoy());
  const desde = iso(p.ini);
  const nombre = unidad ? unidad.nombre : 'Redes sociales';
  const titulo = `<h2>${esc(nombre)} <small>${p.sub}</small></h2>`;
  try {
    // Si Windsor.ai no responde en 2 minutos, se avisa en vez de quedar cargando.
    const m = await Promise.race([
      state.db.metricas({ desde, hasta, refrescar, unidad: unidad?.id }),
      new Promise((_, no) => setTimeout(() => no(new Error('Windsor.ai no respondió en 2 minutos. Presiona Actualizar para reintentar.')), 120000)),
    ]);
    if (!cont.isConnected) return;
    revisarUnidad(m, unidad);
    const ig = m.instagram;
    const r = m.rangos;
    if (p.tipo === 'anio') r.mes_anterior = null; // se traslapa con el año en curso
    cont.innerHTML = `
      <div class="met-cab">
        <h2>${esc(nombre)}</h2>
        <span class="item-sub">${esc(fechaRango(r.actual))} · comparado con ${r.mes_anterior ? `${esc(fechaRango(r.mes_anterior))} y ` : ''}${esc(fechaRango(r.anio_anterior))}</span>
        <button class="btn-link" id="met-refrescar" title="Volver a consultar Windsor.ai">Actualizar</button>
      </div>
      ${m.demo ? '<div class="alerta info">Modo demo: estas cifras son de ejemplo.</div>' : ''}
      ${(m.errores || []).length ? `<div class="alerta">Algunos datos no se pudieron leer: ${esc(m.errores.join(' · '))}</div>` : ''}
      <div class="met-redes ${ig ? '' : 'una'}">
        ${tarjetaRed('Facebook', 'met-fb', m.facebook, r)}
        ${ig ? tarjetaRed('Instagram', 'met-ig', ig, r) : ''}
      </div>
      <div class="met-tops">
        ${listaTop('Top 5 interacciones · Facebook', m.facebook.top_interacciones, 'interacciones', 'met-fb')}
        ${ig ? listaTop('Top 5 interacciones · Instagram', ig.top_interacciones, 'interacciones', 'met-ig') : ''}
        ${listaTop('Top 5 visualizaciones · Facebook', m.facebook.top_vistas, 'vistas', 'met-fb')}
        ${ig ? listaTop('Top 5 visualizaciones · Instagram', ig.top_vistas, 'vistas', 'met-ig') : ''}
      </div>
      <p class="item-sub met-nota">Fuente: Windsor.ai (Meta). Los Top 5 consideran las publicaciones hechas en el período. Visualizaciones de Facebook = impresiones de la página. Datos del día de hoy pueden estar incompletos. Consultado ${new Date(m.actualizado).toLocaleString('es-CL', { dateStyle: 'short', timeStyle: 'short' })}.</p>`;
    $('#met-refrescar', cont).onclick = () => {
      cont.innerHTML = `${titulo}<div class="cargando">Consultando Windsor.ai…</div>`;
      pintarMetricas(cont, p, unidad, true);
    };
  } catch (e) {
    if (!cont.isConnected) return;
    cont.innerHTML = `${titulo}<div class="alerta">No se pudieron cargar las métricas: ${esc(e.message)}</div>
      <button class="btn btn-sec" id="met-reintentar">Reintentar</button>`;
    $('#met-reintentar', cont).onclick = () => {
      cont.innerHTML = `${titulo}<div class="cargando">Consultando Windsor.ai…</div>`;
      pintarMetricas(cont, p, unidad, true);
    };
  }
}

// Períodos del Dashboard. "Esta semana" va de lunes a domingo; los demás son meses o años calendario.
const PERIODOS_DASH = { semana: 'Esta semana', mes: 'Este mes', mes_anterior: 'El mes anterior', mes_proximo: 'Próximo mes', anio: 'Este año' };
function periodoDash(tipo, h = hoy()) {
  const y = h.getFullYear();
  if (tipo === 'anio') return { tipo, ini: new Date(y, 0, 1), fin: new Date(y, 11, 31), sub: String(y) };
  const { desde, hasta } = rangoPeriodo({ periodo: tipo }, h);
  const ini = parse(desde);
  return { tipo, ini, fin: parse(hasta), sub: tipo === 'semana' ? fechaRango({ desde, hasta }) : `${cap(MESES[ini.getMonth()])} ${ini.getFullYear()}` };
}

// Agenda de la semana en siete columnas (en teléfono, una fila por día). Solo lectura.
const AGENDA_MAX = 3; // actividades visibles por día antes de "Ver más"
function agendaItem(a, oculto) {
  return `
  <button type="button" class="ag-item estado-${a.estado}" data-act="${a.id}" title="${esc(a.titulo)}" ${oculto ? 'hidden' : ''}>
    <span class="ag-titulo">${a.tipo === 'contenido' ? `${icono('contenido')} ` : ''}${a.hora ? `<time>${hora(a.hora)}</time> ` : ''}${esc(a.titulo)}</span>
    ${estadoTag(a)}
  </button>`;
}
function agendaSemana(acts, ini) {
  return `<div class="agenda">${DIAS.map((nombre, i) => {
    const d = iso(sumar(ini, i));
    const delDia = acts.filter((a) => a.fecha === d);
    const avisos = `${turnoTag(turnoDe(d))}${flTags(enFeriadoLegal(d))}`;
    return `
    <section ${attrsDia(d)}>
      ${cabDia(nombre, d)}
      <div class="ag-avisos">${avisos}</div>
      <div class="ag-lista">
        ${delDia.map((a, n) => agendaItem(a, n >= AGENDA_MAX)).join('') || '<div class="dia-vacio">Sin actividades</div>'}
        ${delDia.length > AGENDA_MAX ? `<button type="button" class="btn-link ag-mas">Ver ${delDia.length - AGENDA_MAX} más</button>` : ''}
      </div>
    </section>`;
  }).join('')}</div>`;
}

// Dashboard: pantalla de consulta. No crea ni modifica nada; las fichas se abren en solo lectura.
async function vistaInicio(v) {
  const semana = periodoDash('semana');
  const rango = { desde: iso(semana.ini), hasta: iso(semana.fin) };
  const [acts] = await Promise.all([
    state.db.listarActividades(rango), cargarTurnos(rango.desde, rango.hasta), cargarFeriadosLegales(rango.desde, rango.hasta),
  ]);
  cachear(acts);

  v.innerHTML = `
  <div data-consulta>
    <header class="vista-cab"><h1>Dashboard</h1></header>
    <section class="panel panel-agenda">
      <h2>Agenda de la semana <small>${semana.sub}</small></h2>
      ${agendaSemana(acts, semana.ini)}
    </section>
    ${periodosHTML(PERIODOS_DASH)}
  </div>`;

  $$('.ag-mas', v).forEach((b) => b.addEventListener('click', () => {
    $$('[hidden]', b.parentElement).forEach((x) => { x.hidden = false; });
    b.remove();
  }));
  conPeriodos(v, 'inicioPeriodo', pintarPeriodo);
  // Instagram solo entrega el total de hoy: se pide aquí, sin mostrarlo, para que
  // el historial de la pestaña Métricas se guarde también los días en que nadie la abre.
  state.db.seguidores({ desde: rango.desde, hasta: iso(hoy()) }).catch(() => {});
}

// Botones de período y el contenedor que cambia con ellos. "clave": dónde se recuerda el elegido en state.
const periodosHTML = (periodos) => `
    <div class="tabs" role="group" aria-label="Período">${Object.entries(periodos).map(([k, t]) =>
      `<button class="tab" data-periodo="${k}">${t}</button>`).join('')}</div>
    <div id="dash-periodo"></div>`;
function conPeriodos(v, clave, pintar) {
  const elegir = (tipo) => {
    state[clave] = tipo;
    $$('[data-periodo]', v).forEach((b) => {
      b.classList.toggle('activo', b.dataset.periodo === tipo);
      b.setAttribute('aria-pressed', String(b.dataset.periodo === tipo));
    });
    // Un contenedor nuevo por consulta: si se cambia de período, la respuesta anterior se descarta.
    const cont = document.createElement('div');
    $('#dash-periodo', v).replaceChildren(cont);
    return pintar(cont, periodoDash(tipo));
  };
  $$('[data-periodo]', v).forEach((b) => b.addEventListener('click', () => elegir(b.dataset.periodo)));
  elegir(state[clave]);
}

// Todo lo que depende del filtro de tiempo del Dashboard: totales y métricas de redes, en ese orden.
async function pintarPeriodo(cont, p) {
  const futuro = p.ini > hoy();
  cont.innerHTML = `
  <section class="stats stats-4">${['Actividades', 'Actividades realizadas', 'Contenidos', 'Contenidos publicados'].map((t) =>
    `<div class="stat"><span class="stat-n">–</span><span class="stat-t">${t}</span></div>`).join('')}</section>
  ${futuro ? `<section class="panel"><h2>Redes sociales <small>${p.sub}</small></h2>${vacio(`Aún no hay datos de redes: este período comienza el ${fechaLarga(iso(p.ini)).toLowerCase()}.`)}</section>` : `
  <section class="panel metricas" id="metricas">
    <h2>Redes sociales <small>${p.sub}</small></h2>
    <div class="cargando">Cargando métricas de Facebook e Instagram… La primera consulta puede tardar hasta un par de minutos.</div>
  </section>`}`;
  if (!futuro) pintarMetricas($('#metricas', cont), p);
  try {
    const acts = await state.db.listarActividades({ desde: iso(p.ini), hasta: iso(p.fin) });
    if (!cont.isConnected) return;
    cachear(acts);
    const n = (tipo, estado) => acts.filter((a) => a.tipo === tipo && (!estado || a.estado === estado)).length;
    const valores = [n('actividad'), n('actividad', 'realizada'), n('contenido'), n('contenido', 'publicada')];
    $$('.stat-n', cont).forEach((x, i) => { x.textContent = nf(valores[i]); });
  } catch (e) {
    if (cont.isConnected) $('.stats', cont).outerHTML = `<div class="alerta error">No se pudieron contar las actividades: ${esc(e.message)}</div>`;
  }
}

// ---------------------------------------------------------------------
// MÉTRICAS (ruta #/metricas/<unidad>): totales, Top 5 y seguidores por día del Alcalde o de una unidad municipal
// ---------------------------------------------------------------------
// Sin "Próximo mes": los seguidores solo existen hasta hoy.
const PERIODOS_MET = Object.fromEntries(Object.entries(PERIODOS_DASH).filter(([k]) => k !== 'mes_proximo'));
function vistaMetricas(v, sub) {
  const unidad = CONFIG.MUNICIPALES.find((u) => u.id === sub) || null; // sin unidad: el Alcalde
  const pestanas = [{ ...CONFIG.RED_ALCALDE, id: '' }, ...CONFIG.MUNICIPALES];
  v.innerHTML = `
  <header class="vista-cab"><div><h1>Métricas</h1><p class="sub">${unidad
    ? `Facebook de ${esc(unidad.nombre)}. Su Instagram no está conectado en Windsor.ai` : 'Facebook e Instagram del Alcalde'}</p></div></header>
  <div class="tabs" role="navigation" aria-label="Red">${pestanas.map((u) => {
    const activa = u.id === (unidad?.id || '');
    return `<a class="tab ${activa ? 'activo' : ''}" style="${muniColor(u)}" href="#/metricas${u.id && `/${u.id}`}" ${activa ? 'aria-current="page"' : ''}><span class="muni-color"></span>${esc(u.nombre)}</a>`;
  }).join('')}</div>
  ${periodosHTML(PERIODOS_MET)}`;
  conPeriodos(v, 'metricasPeriodo', (cont, p) => {
    cont.innerHTML = `
    <section class="panel metricas" id="metricas"><h2>${esc(unidad ? unidad.nombre : 'Redes sociales')} <small>${p.sub}</small></h2>
      <div class="cargando">Cargando métricas… La primera consulta puede tardar hasta un par de minutos.</div></section>
    <section class="panel metricas" id="seguidores"></section>`;
    pintarMetricas($('#metricas', cont), p, unidad);
    pintarSeguidores($('#seguidores', cont), p, unidad);
  });
}

async function pintarSeguidores(cont, p, unidad = null, refrescar = false) {
  const titulo = `<h2>Seguidores por día <small>${p.sub}</small></h2>`;
  cont.innerHTML = `${titulo}<div class="cargando">Cargando seguidores…</div>`;
  try {
    const s = await state.db.seguidores({ desde: iso(p.ini), hasta: iso(p.fin < hoy() ? p.fin : hoy()), refrescar, unidad: unidad?.id });
    if (!cont.isConnected) return;
    // La versión anterior de la función responde las métricas, sin seguidores por día.
    if (!Array.isArray(s.facebook)) throw new Error('Falta publicar la nueva versión de la función "metricas" en Supabase.');
    revisarUnidad(s, unidad);
    cont.innerHTML = `${titulo}
      ${s.demo ? '<div class="alerta info">Modo demo: estas cifras son de ejemplo.</div>' : ''}
      ${s.errores.length ? `<div class="alerta">Algunos datos no se pudieron leer: ${esc(s.errores.join(' · '))}</div>` : ''}
      <div class="seg-redes ${s.instagram ? '' : 'una'}"><div class="seg-red" id="seg-fb"></div>${s.instagram ? '<div class="seg-red" id="seg-ig"></div>' : ''}</div>
      <p class="item-sub met-nota">Fuente: Windsor.ai (Meta). El eje vertical no parte de cero, para que se note el cambio de cada día.${
        s.instagram?.some((x) => x.estimado) ? ' En Instagram, la línea punteada es un cálculo aproximado con los que llegaron y se fueron cada día.' : ''}</p>`;
    graficoSeguidores($('#seg-fb', cont), 'Facebook', s.facebook, p);
    if (s.instagram) graficoSeguidores($('#seg-ig', cont), 'Instagram', s.instagram, p);
  } catch (e) {
    if (!cont.isConnected) return;
    cont.innerHTML = `${titulo}<div class="alerta">No se pudieron cargar los seguidores: ${esc(e.message)}</div>
      <button class="btn btn-sec" id="seg-reintentar">Reintentar</button>`;
    $('#seg-reintentar', cont).onclick = () => pintarSeguidores(cont, p, unidad, true);
  }
}

// Marcas redondas para el eje Y (1, 2 o 5 × 10ⁿ), siempre en números enteros.
function marcasEje(min, max, cuantas = 4) {
  const bruto = Math.max(1, (max - min) / cuantas);
  const base = 10 ** Math.floor(Math.log10(bruto));
  const paso = [1, 2, 5, 10].map((m) => m * base).find((x) => x >= bruto);
  const lista = [];
  for (let y = Math.floor(min / paso) * paso; ; y += paso) { lista.push(y); if (y >= max) return lista; }
}

const signo = (n) => (n > 0 ? `+${nf(n)}` : n < 0 ? `−${nf(-n)}` : 'sin cambio');

function graficoSeguidores(cont, red, puntos, p) {
  if (!puntos.length) {
    cont.innerHTML = `<h3>${red}</h3>${vacio(red === 'Instagram'
      ? 'Sin datos en este período. Instagram solo entrega los últimos 30 días.' : 'Aún no hay datos en este período.')}`;
    return;
  }
  const ultimo = puntos[puntos.length - 1];
  const cambio = ultimo.total - puntos[0].total;
  const desdeTarde = puntos[0].fecha > iso(sumar(p.ini, 1));
  const aprox = (x) => (x.estimado ? '≈ ' : '');
  cont.innerHTML = `
    <h3>${red}</h3>
    <div class="seg-resumen"><b>${aprox(ultimo)}${nf(ultimo.total)}</b>
      <span>seguidores al ${fechaCorta(ultimo.fecha)}${puntos.length > 1 ? ` · ${signo(cambio)} desde el ${fechaCorta(puntos[0].fecha)}` : ''}</span></div>
    <div class="seg-lienzo" tabindex="0" role="group" aria-label="Gráfico de seguidores de ${red} por día. Usa las flechas para recorrer los días.">
      <div class="seg-globo" aria-live="polite" hidden></div></div>
    ${desdeTarde ? `<p class="item-sub">Hay datos desde el ${fechaCorta(puntos[0].fecha)}.</p>` : ''}
    <details class="seg-tabla"><summary>Ver los datos en una tabla</summary><div><table class="tabla">
      <thead><tr><th>Día</th><th>Seguidores</th><th>Cambio</th></tr></thead>
      <tbody>${puntos.map((x, i) => `<tr><td>${fechaCorta(x.fecha)}</td><td>${aprox(x)}${nf(x.total)}</td><td>${i ? signo(x.total - puntos[i - 1].total) : '–'}</td></tr>`).reverse().join('')}</tbody>
    </table></div></details>`;

  const lienzo = $('.seg-lienzo', cont);
  const globo = $('.seg-globo', cont);
  const ALTO = 240, ARRIBA = 12, ABAJO = 28, IZQ = 52, DER = 24;
  const desde = iso(p.ini);
  const dias = diasEntre(desde, iso(p.fin));
  const marcas = marcasEje(Math.min(...puntos.map((x) => x.total)), Math.max(...puntos.map((x) => x.total)));
  const [yMin, yMax] = [marcas[0], marcas[marcas.length - 1] || 1];
  let px = [];
  let sel = -1;

  const mostrar = (i) => {
    sel = i;
    const guia = $('.seg-guia', lienzo);
    if (!guia) return;
    guia.toggleAttribute('hidden', i < 0);
    globo.hidden = i < 0;
    if (i < 0) return;
    const x = puntos[i];
    const [cx, cy] = px[i];
    guia.setAttribute('transform', `translate(${cx} 0)`);
    $('circle', guia).setAttribute('cy', cy);
    globo.innerHTML = `<b>${aprox(x)}${nf(x.total)}</b> seguidores<br><span>${fechaLarga(x.fecha)}${i ? ` · ${signo(x.total - puntos[i - 1].total)}` : ''}</span>`;
    // El globo queda sobre el punto, sin salirse del gráfico; si no cabe arriba, va abajo.
    const mitad = globo.offsetWidth / 2;
    globo.style.left = `${Math.min(Math.max(cx, mitad), lienzo.clientWidth - mitad)}px`;
    globo.style.top = `${cy - globo.offsetHeight - 12 >= 0 ? cy - globo.offsetHeight - 12 : cy + 12}px`;
  };

  const dibujar = () => {
    const ancho = lienzo.clientWidth;
    if (!ancho) return;
    const x = (n) => IZQ + (dias > 1 ? n / (dias - 1) : 0) * (ancho - IZQ - DER);
    const y = (t) => ARRIBA + (1 - (t - yMin) / (yMax - yMin || 1)) * (ALTO - ARRIBA - ABAJO);
    px = puntos.map((k) => [x(diasEntre(desde, k.fecha) - 1), y(k.total)]);
    // Eje X: todos los días de la semana, cada algunos días del mes, o el inicio de cada mes del año.
    const cada = dias <= 7 ? 1 : ancho < 420 ? 7 : 3;
    const etiquetas = [...Array(dias)].map((_, n) => [n, sumar(p.ini, n)])
      .filter(([n, d]) => (p.tipo === 'anio' ? d.getDate() === 1 && (ancho >= 420 || d.getMonth() % 2 === 0) : n % cada === 0))
      .map(([n, d]) => [x(n), p.tipo === 'anio' ? cap(MESES[d.getMonth()].slice(0, 3)) : dias <= 7 ? `${ancho < 420 ? DIAS[n][0] : DIAS[n]} ${d.getDate()}` : d.getDate()]);
    // Tramos seguidos con el mismo trazo: continuo si el total es exacto, punteado si es aproximado.
    const tramos = [];
    for (let i = 1; i < puntos.length; i++) {
      const e = puntos[i - 1].estimado;
      const t = tramos[tramos.length - 1];
      if (t && t.e === e) t.d += `L${px[i]}`; else tramos.push({ e, d: `M${px[i - 1]}L${px[i]}` });
    }
    const fin = px[px.length - 1];
    $('svg', lienzo)?.remove();
    lienzo.insertAdjacentHTML('afterbegin', `
      <svg width="${ancho}" height="${ALTO}" aria-hidden="true">
        ${marcas.map((m) => `<line class="seg-malla" x1="${IZQ}" x2="${ancho - DER}" y1="${y(m)}" y2="${y(m)}"/><text x="${IZQ - 8}" y="${y(m) + 4}" text-anchor="end">${nf(m)}</text>`).join('')}
        ${etiquetas.map(([ex, t]) => `<text x="${ex}" y="${ALTO - 8}" text-anchor="middle">${t}</text>`).join('')}
        ${tramos.map((t) => `<path class="seg-linea ${t.e ? 'aprox' : ''}" d="${t.d}"/>`).join('')}
        <circle class="seg-punto" cx="${fin[0]}" cy="${fin[1]}" r="4"/>
        <g class="seg-guia" hidden><line y1="${ARRIBA}" y2="${ALTO - ABAJO}"/><circle class="seg-punto" r="5"/></g>
      </svg>`);
    if (sel >= 0) mostrar(sel);
  };

  // El cursor no necesita tocar la línea: se elige el día más cercano.
  const seguir = (e) => {
    const mx = e.clientX - lienzo.getBoundingClientRect().left;
    let i = 0;
    px.forEach(([a], n) => { if (Math.abs(a - mx) < Math.abs(px[i][0] - mx)) i = n; });
    mostrar(i);
  };
  lienzo.addEventListener('pointermove', seguir);
  lienzo.addEventListener('pointerdown', seguir);
  lienzo.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') mostrar(-1); });
  lienzo.addEventListener('blur', () => mostrar(-1));
  lienzo.addEventListener('keydown', (e) => {
    const n = puntos.length - 1;
    const a = { ArrowLeft: sel < 0 ? n : Math.max(0, sel - 1), ArrowRight: sel < 0 ? 0 : Math.min(n, sel + 1), Home: 0, End: n }[e.key];
    if (a === undefined) return;
    e.preventDefault();
    mostrar(a);
  });
  new ResizeObserver(dibujar).observe(lienzo);
  dibujar();
}

// ---------------------------------------------------------------------
// TURNOS: calendario anual de acompañamiento al Alcalde
// ---------------------------------------------------------------------
// Turnos de una semana, de lunes a domingo (ini = lunes). Solo lectura: se cambian en el calendario.
function semanaTurnos(ini) {
  return `<div class="agenda">${DIAS.map((nombre, i) => {
    const d = iso(sumar(ini, i));
    const t = turnoDe(d);
    return `
    <section ${attrsDia(d)}>
      ${cabDia(nombre, d)}
      <div class="sem-turno">
        ${t ? `<div class="sem-nombre turno-${t.color}">${esc(t.nombre)}</div>` : '<div class="dia-vacio">Sin turno</div>'}
        ${flTags(enFeriadoLegal(d))}
      </div>
    </section>`;
  }).join('')}</div>`;
}

async function vistaTurnos(v) {
  const anio = state.turnoAnio;
  // La semana parte en la actual y se mueve con las flechas, sin depender del año que se muestra.
  const lunHoy = lunes(hoy());
  let lun = lunHoy;
  const rangoSemana = (l) => ({ desde: iso(l), hasta: iso(sumar(l, 6)) });
  const leerLimites = () => state.db.limitesTurnos().catch(() => ({ primero: null, ultimo: null }));
  let limites = await leerLimites();
  const semana = rangoSemana(lun);
  const [ini, fin] = [`${anio}-01-01`, `${anio}-12-31`];
  await Promise.all([
    cargarTurnos(ini, fin), cargarTurnos(semana.desde, semana.hasta),
    // Incluye todas las semanas a las que se puede llegar con las flechas.
    cargarFeriadosLegales(
      [ini, semana.desde, limites.primero && iso(lunes(parse(limites.primero)))].filter(Boolean).sort()[0],
      [fin, semana.hasta, limites.ultimo && iso(sumar(lunes(parse(limites.ultimo)), 6))].filter(Boolean).sort().at(-1),
    ),
  ]);
  const flAnio = state.feriadosLegales.filter((p) => p.hasta >= ini && p.desde <= fin);
  const admin = esAdmin();
  const hISO = iso(hoy());
  const contar = () => {
    const c = { ...Object.fromEntries(CONFIG.TURNOS.map((t) => [t.id, 0])), otro: 0 };
    state.turnos.forEach((f, fecha) => { if (fecha.startsWith(`${anio}-`) && f in c) c[f]++; });
    return c;
  };
  const leyenda = (c) => CONFIG.TURNOS.map((t) =>
    `<span class="turno-tag turno-${t.color}">${esc(t.nombre)} · ${c[t.id]} día${c[t.id] === 1 ? '' : 's'}</span>`).join('')
    + (c.otro ? `<span class="turno-tag turno-gris">Otros · ${c.otro} día${c.otro === 1 ? '' : 's'}</span>` : '');

  const mesHTML = (m) => {
    const primero = new Date(anio, m, 1);
    const ultimo = new Date(anio, m + 1, 0);
    const blancos = (primero.getDay() + 6) % 7;
    const celdas = [];
    for (let i = 0; i < blancos; i++) celdas.push('<div class="tm-celda vacia"></div>');
    for (let d = 1; d <= ultimo.getDate(); d++) {
      const f = iso(new Date(anio, m, d));
      const t = turnoDe(f);
      const fer = feriadoDe(f);
      const fl = enFeriadoLegal(f);
      const titulo = [t ? `Turno: ${t.nombre}` : 'Sin turno', fer && feriadoTitulo(fer),
        ...fl.map((x) => `Feriado legal: ${x.nombre}`)].filter(Boolean).join('\n');
      celdas.push(`
        <div class="tm-celda ${t ? `turno-${t.color}` : ''} ${f === hISO ? 'es-hoy' : ''} ${fer ? 'es-feriado' : ''}" title="${esc(titulo)}">
          ${fer ? '<span class="feriado-rect"></span>' : ''}
          <span class="tm-num">${d}</span>
          <span class="tm-nombre">${t ? esc(t.corto) : ''}</span>
          ${fl.length ? `<span class="tm-fl">${fl.map((x) => `<i class="turno-${x.color}">FL</i>`).join('')}</span>` : ''}
          ${admin ? selectorTurno(f) : ''}
        </div>`);
    }
    return `
      <section class="tm-mes">
        <h3>${cap(MESES[m])}</h3>
        <div class="tm-grid">
          ${DIAS.map((n) => `<div class="tm-dia-nombre">${n}</div>`).join('')}
          ${celdas.join('')}
        </div>
      </section>`;
  };

  v.innerHTML = `
  <header class="vista-cab">
    <div class="cal-nav">
      <button class="btn btn-sec" id="anio-ant" aria-label="Año anterior">‹</button>
      <h1>Turnos ${anio}</h1>
      <button class="btn btn-sec" id="anio-sig" aria-label="Año siguiente">›</button>
    </div>
  </header>
  <p class="sub">Funcionario de comunicaciones que acompaña en terreno al Alcalde cada día.
    ${admin ? 'Elige el turno de cada día en su desplegable: se guarda al instante.' : 'Solo un administrador puede modificar los turnos.'}</p>
  <div class="turno-leyenda">${leyenda(contar())}</div>
  <p class="sub leyenda-marcas"><span class="feriado-rect"></span> Feriado nacional
    ${veFeriadosLegales() ? '<span class="tm-fl"><i class="turno-azul">FL</i></span> Feriado legal (con el color del funcionario)' : ''}</p>
  ${veFeriadosLegales() ? `<section class="panel fl-panel">
    <h2>Feriados legales ${anio}</h2>
    ${admin ? `
    <form id="fl-form" class="fl-form">
      <label>Funcionario<select name="funcionario" required>${CONFIG.TURNOS.map((t) => `<option value="${t.id}">${esc(t.nombre)}</option>`).join('')}</select></label>
      <label>Desde<input type="date" name="desde" required></label>
      <label>Hasta<input type="date" name="hasta" required></label>
      <button class="btn" type="submit">+ Agregar</button>
    </form>` : ''}
    ${flAnio.length ? `<ul class="fl-lista">${flAnio.map((p) => {
      const t = TURNOS[p.funcionario];
      return `<li><span class="fl-tag turno-${t?.color}">${esc(t?.nombre || p.funcionario)}</span>
        ${fechaLarga(p.desde)} al ${fechaLarga(p.hasta).toLowerCase()} <small>(${diasEntre(p.desde, p.hasta)} días)</small>
        ${admin ? `<button class="btn-link peligro" data-fl-borrar="${p.id}">Eliminar</button>` : ''}</li>`;
    }).join('')}</ul>` : vacio('No hay feriados legales registrados este año')}
  </section>` : ''}
  <section class="panel sem-panel">
    <header class="sem-cab">
      <h2 aria-live="polite"><span id="sem-titulo"></span> <small class="item-sub" id="sem-rango"></small></h2>
      <div class="sem-nav">
        <button class="btn btn-sec" id="sem-hoy">Hoy</button>
        <button class="btn btn-sec" id="sem-ant" aria-label="Semana anterior">‹</button>
        <button class="btn btn-sec" id="sem-sig" aria-label="Semana siguiente">›</button>
      </div>
    </header>
    <div id="sem-turnos"></div>
  </section>
  <div class="tm-anio">${[...Array(12)].map((_, m) => mesHTML(m)).join('')}</div>`;

  // Los topes son las semanas del primer y del último turno registrado.
  const hayAnterior = () => Boolean(limites.primero) && iso(lun) > iso(lunes(parse(limites.primero)));
  const haySiguiente = () => Boolean(limites.ultimo) && iso(lun) < iso(lunes(parse(limites.ultimo)));
  const pintarSemana = () => {
    const actual = iso(lun) === iso(lunHoy);
    $('#sem-titulo').textContent = actual ? 'Turnos de esta semana' : 'Turnos de la semana';
    $('#sem-rango').textContent = fechaRango(rangoSemana(lun));
    $('#sem-turnos').innerHTML = semanaTurnos(lun);
    $('#sem-hoy').hidden = actual;
    $('#sem-ant').disabled = !hayAnterior();
    $('#sem-sig').disabled = !haySiguiente();
  };
  const irASemana = async (destino) => {
    lun = destino;
    const { desde, hasta } = rangoSemana(destino);
    await cargarTurnos(desde, hasta);
    // Si mientras tanto se cambió de semana o de pestaña, no se pinta.
    if (lun === destino && v.contains($('#sem-turnos'))) pintarSemana();
  };
  $('#sem-ant').onclick = () => { if (hayAnterior()) irASemana(sumar(lun, -7)); };
  $('#sem-sig').onclick = () => { if (haySiguiente()) irASemana(sumar(lun, 7)); };
  $('#sem-hoy').onclick = () => irASemana(lunHoy);
  pintarSemana();

  $('.tm-anio').addEventListener('change', (e) => {
    const sel = e.target.closest('[data-turno-fecha]');
    if (!sel) return;
    cambiarTurno(sel, async () => {
      const celda = sel.closest('.tm-celda');
      const t = turnoDe(sel.dataset.turnoFecha);
      celda.className = quitarColorTurno(celda.className) + (t ? ` turno-${t.color}` : '');
      celda.title = t ? t.nombre : 'Sin turno';
      celda.querySelector('.tm-nombre').textContent = t ? t.corto : '';
      $('.turno-leyenda').innerHTML = leyenda(contar());
      pintarSemana();
      limites = await leerLimites();
      if (v.contains($('#sem-turnos'))) pintarSemana();
    });
  });
  $('#fl-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.target));
    if (f.hasta < f.desde) return toast('La fecha "hasta" debe ser igual o posterior a "desde".', 'error');
    const btn = e.target.querySelector('button');
    btn.disabled = true;
    try {
      await state.db.guardarFeriadoLegal(f);
      toast(`Feriado legal de ${TURNOS[f.funcionario].nombre} guardado.`);
      router();
    } catch (err) { toast(err.message, 'error'); btn.disabled = false; }
  });
  $$('[data-fl-borrar]').forEach((b) => b.addEventListener('click', async () => {
    if (!confirm('¿Eliminar este feriado legal?')) return;
    try {
      await state.db.eliminarFeriadoLegal(b.dataset.flBorrar);
      toast('Feriado legal eliminado.');
      router();
    } catch (err) { toast(err.message, 'error'); }
  }));
  $('#anio-ant').onclick = () => { state.turnoAnio--; router(); };
  $('#anio-sig').onclick = () => { state.turnoAnio++; router(); };
}

// ---------------------------------------------------------------------
// ACTIVIDADES y CONTENIDOS por mes. Los contenidos llevan el logo de cada red; las actividades, su estado
// ---------------------------------------------------------------------
const VISTAS_MES = { calendario: 'Calendario', lista: 'Lista', destacados: 'Destacados' };
const tabsVista = (tipo, vista) => `
  <div class="tabs" role="group" aria-label="Forma de ver ${tipo === 'contenido' ? 'los contenidos' : 'las actividades'}">${Object.entries(VISTAS_MES).filter(([k]) => tipo === 'contenido' || k !== 'destacados').map(([k, t]) =>
    `<button class="tab ${vista === k ? 'activo' : ''}" data-vista-mes="${k}" aria-pressed="${vista === k}">${t}</button>`).join('')}</div>`;
const CONT_MAX = 3; // fichas visibles por día antes de "Ver más"
const nDe = (tipo, n) => `${n} ${n === 1 ? tipo : { actividad: 'actividades', contenido: 'contenidos' }[tipo]}`;
const nombreMes = (d) => `${cap(MESES[d.getMonth()])} ${d.getFullYear()}`;
// Redes de un contenido: las marcadas en "Canal" más las que tengan enlace.
const redesDe = (a) => CONFIG.CANALES.filter((c) =>
  canalesDe(a).includes(c) || CONFIG.ENLACES.some((e) => e.red === c && a[e.campo]));
function logoRed(nombre) {
  const r = REDES.find((x) => x.nombre === nombre);
  return r
    ? `<svg class="logo-red" viewBox="0 0 24 24" role="img" aria-label="${esc(nombre)}" style="fill: ${r.color}"><path d="${r.icono}"/></svg>`
    : `<span class="logo-red-otro" role="img" aria-label="${esc(nombre)}">${icono('prensa')}</span>`;
}

// Logo y nombre de una red; con enlace, si el contenido lo tiene.
function enlaceRed(a, red) {
  const url = enlacesDe(a).find((e) => e.red === red)?.url;
  return url
    ? `<a href="${esc(url)}" target="_blank" rel="noopener" aria-label="Ver en ${esc(red)}: ${esc(a.titulo)}">${logoRed(red)} ${esc(red)}</a>`
    : `<span class="muni-red">${logoRed(red)} ${esc(red)}</span>`;
}

// Casilla "Destacado" de un contenido. Si la base de datos aún no tiene la columna (undefined), no se muestra.
const contCheck = (a) => (a.destacado === undefined ? '' : muniCheck(a));
// Ficha pequeña de un contenido, igual a la de Contenidos Municipales: imagen, texto, enlaces y casilla.
const contFicha = (a, conFecha = false, grupos = []) => `
  <article class="muni-item ${a.destacado ? 'destacado' : ''}" data-cont="${a.id}">
    <button type="button" class="muni-abrir" title="${esc(a.titulo)}">
      <span data-mini-cont="${a.id}">${muniImagen(a)}</span>
      ${conFecha ? `<span class="muni-fecha">${fechaCorta(a.fecha)}</span>` : ''}
      <span class="muni-copy">${marcar(a.titulo, grupos)}</span>
      ${grupos.length && a.descripcion && !tramos(a.titulo, grupos).length && tramos(a.descripcion, grupos).length ? `<span class="muni-copy muni-frag">${fragmento(a.descripcion, grupos)}</span>` : ''}
    </button>
    <div class="muni-pie">${redesDe(a).map((r) => enlaceRed(a, r)).join('')}${a.estado === 'publicada' ? '' : `<span class="muni-estado">${a.hora ? `<time>${hora(a.hora)}</time>` : ''}${estadoTag(a)}</span>`}${contCheck(a)}</div>
  </article>`;

// Contenidos destacados, agrupados por mes. "lista" viene del más reciente al más antiguo.
function contDestacados(lista) {
  const grupos = new Map();
  for (const a of lista) grupos.set(a.fecha.slice(0, 7), [...(grupos.get(a.fecha.slice(0, 7)) || []), a]);
  return `
    <p class="sub muni-total">${cuantos(lista.length, 'contenido destacado', 'contenidos destacados')}</p>
    ${[...grupos].map(([m, del]) => `<section class="muni-mes"><h2>${nombreMes(parse(`${m}-01`))}</h2>
      <div class="muni-grilla">${del.map((a) => contFicha(a, true)).join('')}</div></section>`).join('')
      || vacio('No hay contenidos destacados con estos filtros. Marca la casilla «Destacado» de un contenido para verlo aquí')}`;
}

// Contenidos destacados del Alcalde y de las unidades municipales con una misma forma, para el calendario de Actividades.
// titulo: el nombre que escribió el equipo (nombre_destacado) o, si no hay, el texto de la publicación (original).
function unirDestacados(contenidos, municipales) {
  return [
    ...contenidos.filter((a) => a.tipo === 'contenido' && a.destacado).map((a) => ({
      id: a.id, fecha: a.fecha, hora: a.hora, titulo: a.nombre_destacado || a.titulo, nombre: a.nombre_destacado || '', original: a.titulo, texto: a.nombre_destacado ? a.titulo : '', miniatura: a.miniatura, red: CONFIG.RED_ALCALDE, enlaces: enlacesDe(a),
    })),
    ...CONFIG.MUNICIPALES.flatMap((u) => municipales.filter((c) => c.unidad === u.id).map((c) => ({
      id: c.id, fecha: c.fecha, hora: c.hora, titulo: c.nombre_destacado || c.copy || 'Publicación sin texto', nombre: c.nombre_destacado || '', original: c.copy, texto: c.copy, miniatura: c.miniatura, red: u, municipal: true,
      enlaces: [{ red: 'Facebook', url: c.enlace }],
    }))),
  ];
}
// Dos partes: el nombre de la red sobre blanco y el contenido sobre el color de la red.
const destFicha = (c) => `
  <button class="cont-item dest-item" data-cont="${esc(c.id)}" style="${muniColor(c.red)}" title="${esc(`Destacado de ${c.red.nombre}: ${c.titulo}`)}">
    <span class="dest-red">${esc(c.red.nombre)}</span>
    <span class="dest-cuerpo"><span class="cont-titulo">${esc(c.titulo)}</span></span>
  </button>`;
// Destacados de un día, en la ventana de Actividades.
const destDia = (c, elegido, nombrar) => `
  <article class="dia-cont ${c.id === elegido ? 'elegido' : ''}" style="${muniColor(c.red)}">
    <div class="dia-cuerpo">
      <div class="dia-info">
        <div class="item-meta"><span class="tag dest-tag">${esc(c.red.nombre)}</span>${c.hora ? `<time>${hora(c.hora)}</time>` : ''}</div>
        ${c.nombre || !c.texto ? `<h4>${esc(c.titulo)}</h4>` : ''}${c.texto ? `<p class="dia-texto">${esc(c.texto)}</p>` : ''}
      </div>
      <div class="dia-mini">${muniImagen(c)}</div>
    </div>
    <div class="dia-acciones">${c.enlaces.map((e) => `<a class="btn btn-sec" href="${esc(e.url)}" target="_blank" rel="noopener">${e.red === 'Enlace' ? 'Abrir enlace' : `${logoRed(e.red)} Ver en ${esc(e.red)}`}</a>`).join('')}${nombrar ? `<button type="button" class="btn-link" data-nombrar="${esc(c.id)}">Cambiar nombre</button>` : ''}</div>
  </article>`;

// Flechas al final del calendario, con el nombre del mes al que llevan. ant y sig: primer día de ese mes, o '' si no hay.
// atributo: el que ya escucha cada vista para cambiar de mes.
const navAbajo = (ant, sig, atributo) => `
  <div class="mes-abajo" role="group" aria-label="Cambiar de mes">${[[ant, 'ant', (n) => `‹ ${n}`], [sig, 'sig', (n) => `${n} ›`]].map(([m, foco, texto]) => (m
    ? `<button class="btn btn-sec" ${atributo}="${m}" data-foco="${foco}" data-abajo aria-label="${foco === 'ant' ? 'Mes anterior' : 'Mes siguiente'}: ${nombreMes(parse(m))}">${texto(nombreMes(parse(m)))}</button>` : '<span></span>')).join('')}</div>`;
// Tras usar esas flechas se vuelve arriba, para ver el mes nuevo desde su inicio.
const alInicioMes = () => $('.cont-cab')?.scrollIntoView({ block: 'start' });

// lista: actividades o contenidos (tipo) ya filtrados del año de "mes".
// destacados: contenidos que se suman a las actividades de cada día (unirDestacados).
function calendarioMes(lista, mes, tipo, destacados = []) {
  const esCont = tipo === 'contenido';
  const anio = mes.getFullYear();
  const porDia = new Map();
  const porMes = Array(12).fill(0);
  for (const a of lista) {
    if (parse(a.fecha).getFullYear() !== anio) continue;
    porMes[parse(a.fecha).getMonth()] += 1;
    porDia.set(a.fecha, [...(porDia.get(a.fecha) || []), a]);
  }
  const delMes = lista.filter((a) => a.fecha.startsWith(iso(mes).slice(0, 7)));
  const destMes = destacados.filter((c) => c.fecha.startsWith(iso(mes).slice(0, 7)));
  // Resumen del mes: contenidos por red, actividades por estado.
  const resumen = (esCont
    ? CONFIG.CANALES.map((c) => [logoRed(c), delMes.filter((a) => redesDe(a).includes(c)).length])
    : Object.entries(estadosDe(tipo)).map(([k, t]) => [`${t}s`, delMes.filter((a) => a.estado === k).length])).filter(([, n]) => n);
  const ini = lunes(mes);
  const fin = sumar(lunes(new Date(anio, mes.getMonth() + 1, 0)), 6);
  const hISO = iso(hoy());

  const item = (a) => (esCont ? contFicha(a) : `
    <button class="cont-item dest-item tipo-${a.tipo} estado-${a.estado}" data-cont="${a.id}" style="${muniColor(CONFIG.RED_ALCALDE)}" title="${esc(`${CONFIG.RED_ALCALDE.nombre}: ${a.titulo}`)}">
      <span class="dest-red">${esc(CONFIG.RED_ALCALDE.nombre)}${a.hora ? `<time>${hora(a.hora)}</time>` : ''}</span>
      <span class="dest-cuerpo"><span class="cont-titulo">${esc(a.titulo)}</span>${estadoTag(a)}</span>
    </button>`);
  const celda = (d) => {
    const f = iso(d);
    if (d.getMonth() !== mes.getMonth()) return '<div class="cont-dia fuera"></div>';
    const del = porDia.get(f) || [];
    const dest = destMes.filter((c) => c.fecha === f);
    const fer = feriadoDe(f);
    const turno = esCont ? turnoDe(f) : null; // en Contenidos, el fondo del día es el color de quien está de turno
    // Si sobra uno solo, se muestra en vez de "Ver 1 más".
    const max = del.length <= CONT_MAX + 1 ? del.length : CONT_MAX;
    const maxDest = dest.length <= CONT_MAX + 1 ? dest.length : CONT_MAX;
    const resto = del.length - max + dest.length - maxDest;
    return `
    <div class="cont-dia ${fer ? 'es-feriado' : ''} ${turno ? `con-turno turno-${turno.color}` : ''} ${f === hISO ? 'es-hoy' : ''} ${del.length || dest.length ? 'con-contenido' : ''}" data-dia-cont="${f}">
      <div class="cal-cab"><button class="cal-num" data-ver-dia ${turno ? `title="De turno: ${esc(turno.nombre)}"` : ''} aria-label="${esc(fechaLarga(f))}${turno ? `, de turno ${esc(turno.nombre)}` : ''}: ${nDe(tipo, del.length)}${dest.length ? ` y ${cuantos(dest.length, 'contenido destacado', 'contenidos destacados')}` : ''}">${d.getDate()}</button>${feriadoCab(fer)}${esCont ? botonActDia(f) : ''}</div>
      <div class="cont-lista">${del.slice(0, max).map(item).join('')}${dest.slice(0, maxDest).map(destFicha).join('')}
        ${resto ? `<button class="btn-link cont-mas" data-ver-dia>Ver ${resto} más</button>` : ''}</div>
      ${del.length ? `<span class="cont-total" aria-hidden="true">${del.length}</span>` : ''}
      ${dest.length ? `<span class="dest-puntos" aria-hidden="true">${[...new Set(dest.map((c) => c.red))].map((r) => `<span class="muni-color" style="${muniColor(r)}"></span>`).join('')}</span>` : ''}
    </div>`;
  };
  const celdas = [];
  // Se comparan fechas y no horas: al cambiar la hora en Chile se perdía el último día.
  for (let d = ini; iso(d) <= iso(fin); d = sumar(d, 1)) celdas.push(celda(d));

  return `
  <section class="cont-cal">
    <div class="cont-cab">
      <div class="cal-nav">
        <button class="btn btn-sec" data-ir-mes="${iso(new Date(anio, mes.getMonth() - 1, 1))}" data-foco="ant" aria-label="Mes anterior">‹</button>
        <h2 aria-live="polite">${nombreMes(mes)}</h2>
        <button class="btn btn-sec" data-ir-mes="${iso(new Date(anio, mes.getMonth() + 1, 1))}" data-foco="sig" aria-label="Mes siguiente">›</button>
        <button class="btn btn-sec" data-ir-mes="${hISO.slice(0, 7)}-01" data-foco="hoy">Hoy</button>
      </div>
      <p class="cont-resumen"><b>${nDe(tipo, delMes.length)}</b>${[...resumen, ...(destMes.length ? [['Contenidos destacados', destMes.length]] : [])].map(([t, n]) => `<span>${t} ${n}</span>`).join('')}</p>
    </div>
    <div class="cont-meses" role="group" aria-label="Meses de ${anio}">${MESES.map((m, i) => `
      <button class="cont-mes ${i === mes.getMonth() ? 'activo' : ''}" data-ir-mes="${iso(new Date(anio, i, 1))}" data-foco="m${i}" aria-pressed="${i === mes.getMonth()}" aria-label="${cap(m)}: ${nDe(tipo, porMes[i])}"><span>${cap(m.slice(0, 3))}</span><small>${porMes[i]}</small></button>`).join('')}</div>
    ${delMes.length || destMes.length ? '' : `<p class="sub cont-sin">No hay ${esCont ? 'contenidos' : 'actividades'} en ${MESES[mes.getMonth()]} con estos filtros</p>`}
    <div class="cal">${DIAS.map((d) => `<div class="cal-dia-nombre">${d}</div>`).join('')}${celdas.join('')}</div>
    ${esCont ? navAbajo(iso(new Date(anio, mes.getMonth() - 1, 1)), iso(new Date(anio, mes.getMonth() + 1, 1)), 'data-ir-mes') : ''}
  </section>`;
}

// Miniatura cuadrada de un contenido. Sin imagen queda un recuadro gris, para que las fichas se alineen.
// Si la base de datos aún no tiene la columna "miniatura" (undefined), no se muestra nada.
function miniaturaHTML(a) {
  if (a.miniatura === undefined) return '';
  const vacia = `<span class="mini mini-vacia">${icono('contenido')}</span>`;
  if (!a.miniatura) return vacia;
  const img = `<img class="mini" src="${esc(state.db.urlMiniatura(a.miniatura))}" alt="" width="128" height="128" loading="lazy">`;
  const enlace = enlacesDe(a)[0];
  return enlace
    ? `<a href="${esc(enlace.url)}" target="_blank" rel="noopener" aria-label="Ver publicación: ${esc(a.titulo)}">${img}</a>` : img;
}

// Trae las miniaturas que falten entre dos fechas: un mes, al abrirlo (una vez por visita), o el día recién actualizado.
const mesesBuscados = new Set();
function completarMes(mes, lista) {
  if (mesesBuscados.has(mes)) return;
  const [y, m] = mes.split('-').map(Number);
  if (completarMiniaturas(`${mes}-01`, iso(new Date(y, m, 0)), lista)) mesesBuscados.add(mes);
}
// Solo si puede editar. Devuelve false si no hay nada que buscar.
function completarMiniaturas(desde, hasta, lista) {
  const falta = lista.some((a) => a.tipo === 'contenido' && a.fecha >= desde && a.fecha <= hasta && a.miniatura === null && (a.enlace_facebook || a.enlace_instagram));
  if (!puedeEditar() || state.real || !falta) return false; // state.real: mirando como otro rol no se escribe
  buscarMiniaturas(desde, hasta);
  return true;
}
async function buscarMiniaturas(desde, hasta) {
  const omitir = [];
  try {
    for (let pendientes = 1; pendientes > 0;) {
      const res = await state.db.buscarMiniaturas({ desde, hasta, omitir });
      omitir.push(...res.fallidos);
      pendientes = res.pendientes;
      for (const [id, archivo] of Object.entries(res.miniaturas)) {
        const a = state.cache.get(id);
        if (!a) continue;
        a.miniatura = archivo;
        // La imagen aparece en el calendario y, si está abierta, en la ventana del día.
        const enCalendario = $(`[data-mini-cont="${id}"]`);
        if (enCalendario) enCalendario.innerHTML = muniImagen(a);
        const enVentana = $(`[data-mini="${id}"]`);
        if (enVentana) enVentana.innerHTML = miniaturaHTML(a);
      }
    }
  } catch (e) {
    if (esAdmin()) toast(`No se pudieron traer las miniaturas. ${e.message}`, 'error');
  }
}

// Botón "Actualizar" de cada día, en Contenidos Mario Meza y en Contenidos Municipales: trae de las redes solo lo
// publicado ese día. Está en el calendario y en la ventana del día. Sigue aunque se cambie de sección.
// "seccion": 'contenidos' o el id de la unidad municipal ('todos' incluido).
const actualizacion = { activa: false, seccion: '', dia: '', texto: '', detalle: '', error: false };
let mostrarDia = null; // vuelve a abrir la ventana de un día con los datos ya leídos por la vista
const cuantos = (x, uno, varios) => `${x} ${x === 1 ? uno : varios}`;
const SIN_NUEVOS = 'Todo está al día.';

// Botón pequeño en el día del calendario. Un día futuro aún no tiene publicaciones en las redes.
const botonActDia = (dia) => (puedeEditar() && dia <= iso(hoy())
  ? `<button type="button" class="act-btn" data-act-dia="${dia}" title="Actualizar este día" aria-label="Actualizar el ${esc(fechaLarga(dia).toLowerCase())}">${icono('actualizar')}</button>` : '');
const botonActVentana = (dia, redes) => `
  <button type="button" class="btn btn-verde btn-bloque" id="btn-actualizar-dia" title="Traer lo publicado este día en ${redes}">Actualizar</button>
  <div class="act-resultado act-dia" id="act-dia" data-fecha="${dia}" role="status" hidden></div>`;

function pintarActualizacion() {
  const { activa, seccion, dia, texto, detalle, error } = actualizacion;
  const cajaPagina = $('#act-resultado');
  const cajaDia = $('#act-dia');
  const aqui = cajaPagina?.dataset.seccion === seccion;
  $$('[data-act-dia]').forEach((b) => {
    b.disabled = activa;
    b.classList.toggle('activa', activa && aqui && b.dataset.actDia === dia);
  });
  const btn = $('#btn-actualizar-dia');
  if (btn) { btn.disabled = activa; btn.textContent = activa ? 'Actualizando' : 'Actualizar'; }
  [cajaPagina, cajaDia].forEach((x) => { if (x) x.hidden = true; });
  if (!aqui || !texto) return;
  // Con una ventana abierta, el aviso va en ella solo si es la de ese día.
  const caja = cajaDia ? (cajaDia.dataset.fecha === dia ? cajaDia : null) : cajaPagina;
  if (!caja) return;
  caja.hidden = false;
  caja.innerHTML = `<p class="${error ? 'act-falla' : ''}">${activa ? '' : `<b>${fechaCorta(dia)}:</b> `}${esc(texto)}</p>${detalle}`;
}

// El aviso de una actualización anterior no se repite al abrir un día.
function olvidarActualizacion() {
  if (!actualizacion.activa) Object.assign(actualizacion, { seccion: '', dia: '', texto: '', detalle: '', error: false });
  pintarActualizacion();
}

// Facebook e Instagram del Alcalde.
async function leerDiaAlcalde(dia) {
  const r = await state.db.actualizarContenidos({ desde: dia, hasta: dia });
  return {
    texto: r.nuevos || r.completados
      ? `${cuantos(r.nuevos, 'contenido nuevo', 'contenidos nuevos')} y ${cuantos(r.completados, 'completado', 'completados')}.` : SIN_NUEVOS,
    detalle: r.dudosos.length ? `<details><summary>${cuantos(r.dudosos.length, 'publicación sin agregar porque podría estar', 'publicaciones sin agregar porque podrían estar')} con otro título</summary>
      <ul>${r.dudosos.map((x) => `<li>${fechaCorta(x.fecha)} · <a href="${esc(x.enlace)}" target="_blank" rel="noopener">${esc(x.titulo)}</a></li>`).join('')}</ul></details>` : '',
  };
}

// Facebook de una unidad municipal o, en «Todos», de todas: van de a tres y, si una falla, siguen las demás.
const MUNI_A_LA_VEZ = 3;
async function leerDiaMuni(seccion, dia) {
  const unidades = CONFIG.MUNICIPALES.filter((u) => seccion === CONFIG.MUNICIPALES_TODOS.id || u.id === seccion);
  const fallas = [];
  let nuevos = 0;
  for (let i = 0; i < unidades.length; i += MUNI_A_LA_VEZ) {
    await Promise.all(unidades.slice(i, i + MUNI_A_LA_VEZ).map(async (u) => {
      try {
        const r = await state.db.actualizarMunicipales({ unidad: u.id, desde: dia, hasta: dia });
        nuevos += r.nuevos;
        if (r.nuevos) muniBuscadas.delete(`${u.id}|${dia.slice(0, 7)}`); // las nuevas aún no tienen imagen
      } catch (e) {
        fallas.push({ nombre: u.nombre, mensaje: e.message });
      }
    }));
  }
  const agregadas = nuevos ? `${nPub(nuevos)} ${nuevos === 1 ? 'agregada' : 'agregadas'}.` : '';
  if (!fallas.length) return { texto: agregadas || SIN_NUEVOS };
  const quienes = unidades.length > 1 ? ` ${fallas.map((x) => x.nombre).join(', ')}` : '';
  return { error: true, texto: `${agregadas} No se pudo actualizar${quienes}. ${fallas[0].mensaje} Presiona Actualizar para intentarlo de nuevo.`.trim() };
}

async function actualizarDia(seccion, dia) {
  if (actualizacion.activa || !puedeEditar()) return;
  const esCont = seccion === 'contenidos';
  Object.assign(actualizacion, { activa: true, seccion, dia, detalle: '', error: false,
    texto: `Buscando lo publicado el ${fechaCorta(dia)} en ${esCont ? 'Facebook e Instagram' : 'Facebook'}. Puede tardar un poco: no cierres ni recargues la página.` });
  pintarActualizacion();
  let r;
  try {
    // En un día futuro solo se vuelven a leer los contenidos registrados.
    r = dia > iso(hoy()) ? { texto: SIN_NUEVOS } : esCont ? await leerDiaAlcalde(dia) : await leerDiaMuni(seccion, dia);
  } catch (e) {
    r = { error: true, texto: `No se pudo actualizar. ${e.message} Presiona Actualizar para intentarlo de nuevo.` };
  }
  Object.assign(actualizacion, r, { activa: false });
  state.muni.todo = null; // el buscador vuelve a leer las publicaciones
  const aqui = () => $('#act-resultado')?.dataset.seccion === seccion;
  const diaAbierto = () => aqui() && $('#act-dia')?.dataset.fecha === dia;
  const enVentana = diaAbierto();
  if (!enVentana) toast(`${fechaCorta(dia)}: ${actualizacion.texto}`, actualizacion.error ? 'error' : 'ok');
  // Si hay otra ventana abierta no se redibuja, para no perder lo que se está escribiendo.
  if (!aqui() || !($('#modal').hidden || enVentana)) {
    if (esCont) mesesBuscados.delete(dia.slice(0, 7)); // las imágenes nuevas se buscan al volver a abrir el mes
    pintarActualizacion();
    return;
  }
  if (esCont) mesesBuscados.add(dia.slice(0, 7)); // el mes no se vuelve a buscar: solo este día
  const alto = window.scrollY;
  await router();
  window.scrollTo(0, alto);
  if (esCont) completarMiniaturas(dia, dia, [...state.cache.values()]);
  if (enVentana && diaAbierto() && mostrarDia) {
    mostrarDia(dia);
    $('#btn-actualizar-dia')?.focus();
    $('#act-dia')?.scrollIntoView({ block: 'nearest' });
  } else if ($('#modal').hidden) $(`[data-act-dia="${dia}"]`)?.focus({ preventScroll: true });
}

// Ventana de lectura con las actividades o los contenidos (tipo) de un día. "elegido": id del que se presionó.
// "destacados": contenidos destacados de ese día, que en Actividades van bajo las actividades.
function abrirDia(tipo, fecha, lista, elegido, drive, destacados = [], grupos = []) {
  const esCont = tipo === 'contenido';
  const puede = puedeEditarTipo(tipo);
  const ficha = (a) => {
    // "Sección: X" al inicio de la descripción (planilla 2026) se muestra como etiqueta.
    const [, seccion, texto] = (a.descripcion || '').trim().match(/^(?:Sección: ([^\r\n]*)\s*)?([\s\S]*)$/);
    const largo = !grupos.length && (texto.length > 260 || texto.split('\n').length > 5);
    return `
    <article class="dia-cont ${a.id === elegido ? 'elegido' : ''}" data-ficha="${a.id}">
      <div class="dia-cuerpo">
      <div class="dia-info">
      <div class="item-meta">${esCont ? redesDe(a).map(logoRed).join('') : `<span class="tag dest-tag" style="${muniColor(CONFIG.RED_ALCALDE)}">${esc(CONFIG.RED_ALCALDE.nombre)}</span>`}${a.hora ? `<time>${hora(a.hora)}</time>` : ''}
        ${a.categoria ? `<span class="tag">${esc(a.categoria)}</span>` : ''}${seccion && seccion !== a.categoria ? `<span class="tag">${esc(seccion)}</span>` : ''}${responsableDe(a) ? `<span class="tag">${esc(responsableDe(a))}</span>` : ''}${estadoTag(a)}</div>
      <h4>${marcar(a.titulo, grupos)}</h4>
      ${!esCont && a.lugar ? `<p class="item-sub">${esc(a.lugar)}</p>` : ''}
      ${texto ? `<p class="dia-texto ${largo ? 'corto' : ''}">${marcar(texto, grupos)}</p>${largo ? '<button type="button" class="btn-link" data-texto aria-expanded="false">Ver texto completo</button>' : ''}` : ''}
      </div>
      ${esCont ? `<div class="dia-mini" data-mini="${a.id}">${miniaturaHTML(a)}</div>` : ''}
      </div>
      <div class="dia-acciones">
        ${enlacesDe(a).map((e) => `<a class="btn btn-sec" href="${esc(e.url)}" target="_blank" rel="noopener">${e.red === 'Enlace' ? 'Abrir enlace' : `${logoRed(e.red)} Ver en ${esc(e.red)}`}</a>`).join('')}
        ${drive(a)}
        <button type="button" class="btn-link" data-abrir-ficha="${a.id}">${puede ? 'Editar' : 'Ver ficha'}</button>
        ${esCont ? contCheck(a) : ''}
      </div>
    </article>`;
  };
  const fer = feriadoDe(fecha);
  abrirModal({
    titulo: `${fechaLarga(fecha)}${grupos.length ? ` de ${fecha.slice(0, 4)}` : ''}`, // los resultados son de varios años
    soloLectura: true,
    cuerpo: `
      ${fer ? `<div class="aviso-feriado"><span class="feriado-rect"></span><b>${esc(feriadoTitulo(fer))}</b></div>` : ''}
      ${lista.length ? lista.map(ficha).join('') : vacio(`Sin ${esCont ? 'contenidos' : 'actividades'} este día`)}
      ${destacados.length ? `<h3 class="dest-tit">Contenidos destacados</h3>${destacados.map((c) => destDia(c, elegido, puedeEditar())).join('')}` : ''}
      ${puede && !grupos.length ? `<button type="button" class="btn btn-bloque" data-nuevo-dia>+ Agregar ${tipo} en este día</button>` : ''}
      ${puede && esCont && !grupos.length ? botonActVentana(fecha, 'Facebook e Instagram') : ''}`,
  });
  pintarActualizacion();
  const form = $('#modal-form');
  $('#btn-actualizar-dia')?.addEventListener('click', () => actualizarDia('contenidos', fecha));
  // La ventana de solo lectura desactiva todos los campos: la casilla sí se puede usar.
  $$('[data-destacar]', form).forEach((x) => { x.disabled = !puede; });
  form.addEventListener('change', (e) => { if (e.target.dataset.destacar) destacarContenido(e.target); });
  form.addEventListener('click', (e) => {
    const t = e.target.closest('[data-texto]');
    if (t) {
      const corto = t.previousElementSibling.classList.toggle('corto');
      t.textContent = corto ? 'Ver texto completo' : 'Ver menos';
      t.setAttribute('aria-expanded', String(!corto));
      return;
    }
    const b = e.target.closest('[data-abrir-ficha]');
    const n = e.target.closest('[data-nombrar]');
    if (b) abrirActividad(state.cache.get(b.dataset.abrirFicha));
    else if (n) abrirDestacada(destacados.find((c) => String(c.id) === n.dataset.nombrar));
    else if (e.target.closest('[data-nuevo-dia]')) abrirActividad(null, fecha, tipo);
  });
  $('#modal .cerrar').focus();
  if (elegido && lista.length + destacados.length > 1) $('.dia-cont.elegido', form)?.scrollIntoView({ block: 'center' });
}

// ---------------------------------------------------------------------
// CONTENIDOS MUNICIPALES (ruta #/municipales/<unidad>): publicaciones de Facebook de cada unidad
// ---------------------------------------------------------------------
const FILTROS_MUNI = { mes: 'Este mes', mes_anterior: 'Mes anterior', anio: 'Todo el año', destacados: 'Destacados' };
const nPub = (n) => `${nf(n)} ${n === 1 ? 'publicación' : 'publicaciones'}`;
const muniBuscadas = new Set(); // unidad y mes cuyas imágenes ya se intentó traer en esta visita

// Colores de la unidad como variables CSS.
const muniColor = (u) => `--unidad:${u.color};--unidad-2:${u.color2 || u.color};--unidad-letra:${u.letra || '#fff'};--unidad-nombre:${u.letra || u.color}`;
// En «Todos», cada publicación lleva sobre la imagen el nombre de su unidad, en un rectángulo de su color.
const muniUnidad = (c) => CONFIG.MUNICIPALES.find((u) => u.id === c.unidad);
const muniVars = (todos, c) => (todos ? `style="${muniColor(muniUnidad(c))}"` : '');
const muniDe = (todos, c) => (todos ? `<span class="muni-de">${esc(muniUnidad(c).nombre.replace(/^Linares /, ''))}</span>` : '');
const muniImagen = (c) => (c.miniatura
  ? `<img class="mini" src="${esc(state.db.urlMiniatura(c.miniatura))}" alt="" loading="lazy">`
  : `<span class="mini mini-vacia">${icono('contenido')}</span>`);
const muniCheck = (c) => `<label class="muni-check"><input type="checkbox" data-destacar="${esc(c.id)}" ${c.destacado ? 'checked' : ''} ${puedeEditar() ? '' : 'disabled'}> Destacado</label>`;
const muniEnlace = (c, texto) => `<a href="${esc(c.enlace)}" target="_blank" rel="noopener" aria-label="Ver la publicación en Facebook">${logoRed('Facebook')} ${texto}</a>`;

// Ficha pequeña de una publicación, para el calendario y para los destacados.
const muniFicha = (c, todos, conFecha = false, grupos = []) => `
  <article class="muni-item ${todos ? 'con-unidad' : ''} ${c.destacado ? 'destacado' : ''}" data-muni="${esc(c.id)}" ${muniVars(todos, c)}>
    <button type="button" class="muni-abrir" data-ver-muni="${esc(c.id)}">
      <span class="muni-foto"><span data-mini-muni="${esc(c.id)}">${muniImagen(c)}</span>${muniDe(todos, c)}</span>
      ${conFecha ? `<span class="muni-fecha">${fechaCorta(c.fecha)}</span>` : ''}
      <span class="muni-copy">${c.copy ? fragmento(c.copy, grupos) : 'Publicación sin texto'}</span>
    </button>
    <div class="muni-pie">${muniEnlace(c, 'Ver enlace')}${muniCheck(c)}</div>
  </article>`;

// En «Todos» se ven todas las publicaciones de cada día, sin «Ver más».
function muniCalendario(porDia, mes, todos) {
  const hISO = iso(hoy());
  const fin = sumar(lunes(new Date(mes.getFullYear(), mes.getMonth() + 1, 0)), 6);
  const celdas = [];
  for (let d = lunes(mes); iso(d) <= iso(fin); d = sumar(d, 1)) {
    if (d.getMonth() !== mes.getMonth()) { celdas.push('<div class="cont-dia fuera"></div>'); continue; }
    const f = iso(d);
    const del = porDia.get(f) || [];
    const fer = feriadoDe(f);
    const visibles = todos || del.length <= CONT_MAX + 1 ? del : del.slice(0, CONT_MAX);
    celdas.push(`
    <div class="cont-dia ${fer ? 'es-feriado' : ''} ${f === hISO ? 'es-hoy' : ''} ${del.length ? 'con-contenido' : ''}" data-dia-muni="${f}">
      <div class="cal-cab"><button class="cal-num" data-ver-dia aria-label="${esc(fechaLarga(f))}: ${nPub(del.length)}">${d.getDate()}</button>${feriadoCab(fer)}${botonActDia(f)}</div>
      <div class="cont-lista">${visibles.map((c) => muniFicha(c, todos)).join('')}
        ${del.length > visibles.length ? `<button class="btn-link cont-mas" data-ver-dia>Ver ${del.length - visibles.length} más</button>` : ''}</div>
      ${del.length ? `<span class="cont-total" aria-hidden="true">${del.length}</span>` : ''}
    </div>`);
  }
  return `<div class="cal">${DIAS.map((d) => `<div class="cal-dia-nombre">${d}</div>`).join('')}${celdas.join('')}</div>`;
}

// Marca o quita "Destacado". Si no se puede guardar, la casilla vuelve a como estaba.
// "item": la publicación en memoria. "guardar": método de db.js que recibe el id y el valor.
async function destacar(caja, item, guardar) {
  const id = caja.dataset.destacar;
  const valor = caja.checked;
  const mostrar = (x) => {
    item.destacado = x;
    $$('[data-destacar]').filter((b) => b.dataset.destacar === id).forEach((b) => {
      b.checked = x;
      b.closest('.muni-item, .dia-cont').classList.toggle('destacado', x);
    });
  };
  caja.disabled = true;
  mostrar(valor);
  try {
    await guardar(id, valor);
  } catch (e) {
    mostrar(!valor);
    toast(`No se pudo guardar. ${e.message}`, 'error');
  }
  caja.disabled = false;
}
const destacarMuni = (caja, porId) => destacar(caja, porId.get(caja.dataset.destacar), (id, x) => state.db.destacarMunicipal(id, x));
const destacarContenido = (caja) => destacar(caja, state.cache.get(caja.dataset.destacar), (id, x) => state.db.destacarContenido(id, x));

// Ventana con las publicaciones de un día: imagen, texto completo, enlace y casilla.
// "actualizable": con el botón que trae lo publicado ese día. "grupos": palabras buscadas, para marcarlas.
function abrirDiaMuni(unidad, fecha, lista, porId, elegido, actualizable, grupos = []) {
  const todos = unidad === CONFIG.MUNICIPALES_TODOS;
  abrirModal({
    titulo: `${todos ? 'Todas las unidades' : unidad.nombre} · ${fechaLarga(fecha)}${grupos.length ? ` de ${fecha.slice(0, 4)}` : ''}`,
    soloLectura: true,
    cuerpo: (lista.length ? lista.map((c) => `
      <article class="dia-cont muni-dia ${todos ? 'con-unidad' : ''} ${c.destacado ? 'destacado' : ''}" data-muni="${esc(c.id)}" ${muniVars(todos, c)}>
        <div class="dia-cuerpo">
          <div class="dia-info">
            <div class="item-meta">${c.hora ? `<time>${hora(c.hora)}</time>` : ''}</div>
            <p class="dia-texto">${marcar(c.copy || 'Publicación sin texto', grupos)}</p>
          </div>
          <div class="dia-mini muni-foto"><span data-mini-muni="${esc(c.id)}">${muniImagen(c)}</span>${muniDe(todos, c)}</div>
        </div>
        <div class="dia-acciones">${muniEnlace(c, 'Ver en Facebook').replace('<a ', '<a class="btn btn-sec" ')}${muniCheck(c)}</div>
      </article>`).join('') : vacio('Sin publicaciones este día')) + (actualizable ? botonActVentana(fecha, 'Facebook') : ''),
  });
  // La ventana de solo lectura desactiva todos los campos: la casilla sí se puede usar.
  const form = $('#modal-form');
  form.style.cssText = muniColor(unidad);
  pintarActualizacion();
  $('#btn-actualizar-dia')?.addEventListener('click', () => actualizarDia(unidad.id, fecha));
  $$('[data-destacar]', form).forEach((x) => { x.disabled = !puedeEditar(); });
  form.addEventListener('change', (e) => { if (e.target.dataset.destacar) destacarMuni(e.target, porId); });
  $('#modal .cerrar').focus();
  if (elegido && lista.length > 1) $$('[data-muni]', form).find((x) => x.dataset.muni === elegido)?.scrollIntoView({ block: 'center' });
}

// Copia las imágenes que falten en un mes. Se intenta una vez por visita y solo si puede editar.
async function completarMuni(unidad, mes, porId) {
  if (unidad === CONFIG.MUNICIPALES_TODOS) {
    for (const u of CONFIG.MUNICIPALES) await completarMuni(u, mes, porId);
    return;
  }
  const clave = `${unidad.id}|${mes}`;
  if (!puedeEditar() || state.real || muniBuscadas.has(clave) || ![...porId.values()].some((c) => c.unidad === unidad.id && c.miniatura === null)) return;
  muniBuscadas.add(clave);
  const [y, m] = mes.split('-').map(Number);
  const omitir = [];
  try {
    for (let pendientes = 1; pendientes > 0;) {
      const res = await state.db.miniaturasMunicipales({ unidad: unidad.id, desde: `${mes}-01`, hasta: iso(new Date(y, m, 0)), omitir });
      omitir.push(...res.fallidos);
      pendientes = res.pendientes;
      for (const [id, archivo] of Object.entries(res.miniaturas)) {
        const c = porId.get(id);
        if (!c) continue;
        c.miniatura = archivo;
        $$('[data-mini-muni]').filter((x) => x.dataset.miniMuni === id).forEach((x) => { x.innerHTML = muniImagen(c); });
      }
    }
  } catch (e) {
    if (esAdmin()) toast(`No se pudieron traer las imágenes. ${e.message}`, 'error');
  }
}

// Todas las publicaciones municipales, de la más reciente a la más antigua, para el buscador. Se releen cada 5 minutos.
async function leerTodoMuni() {
  const f = state.muni;
  if (!f.todo || Date.now() - f.todo.leido > 300000) f.todo = { leido: Date.now(), lista: (await state.db.listarMunicipales({})).reverse() };
  return f.todo.lista;
}

// Resultados del buscador. En «Todos» van agrupados por unidad; en una unidad, solo los suyos.
function muniResultados(unidad, porUnidad, q, grupos, max) {
  const todos = unidad === CONFIG.MUNICIPALES_TODOS;
  const total = [...porUnidad.values()].reduce((n, l) => n + l.length, 0);
  const que = `que ${total === 1 ? 'menciona' : 'mencionan'} «${esc(q.trim())}»`;
  const grilla = (l) => `<div class="muni-grilla">${l.map((c) => muniFicha(c, false, true, grupos)).join('')}</div>`;
  if (todos) {
    const sin = CONFIG.MUNICIPALES.filter((u) => !porUnidad.get(u.id).length);
    if (!total) return vacio(`Ninguna unidad tiene publicaciones que mencionen «${q.trim()}»`);
    return `<p class="sub muni-total">${nPub(total)} ${que}</p>
      ${CONFIG.MUNICIPALES.filter((u) => porUnidad.get(u.id).length).map((u) => {
        const l = porUnidad.get(u.id);
        return `<section class="muni-mes" style="${muniColor(u)}"><h2 class="busca-unidad"><span class="muni-color"></span>${esc(u.nombre)} <small>${nPub(l.length)}</small></h2>
          ${grilla(l.slice(0, 8))}${l.length > 8 ? `<p class="busca-mas"><a href="#/municipales/${u.id}">Ver las ${nf(l.length)} de ${esc(u.nombre)}</a></p>` : ''}</section>`;
      }).join('')}
      ${sin.length ? `<p class="sub muni-mes">Sin resultados en ${sin.map((u) => esc(u.nombre)).join(', ')}</p>` : ''}`;
  }
  const l = porUnidad.get(unidad.id);
  const enOtras = total > l.length ? `<a href="#/municipales/todos">Ver ${total === 1 ? 'la única' : `las ${nf(total)}`} de todas las unidades</a>` : '';
  return `<p class="sub muni-total">${l.length ? `${nPub(l.length)} de ${esc(unidad.nombre)} que ${l.length === 1 ? 'menciona' : 'mencionan'} «${esc(q.trim())}»` : `${esc(unidad.nombre)} no tiene publicaciones que mencionen «${esc(q.trim())}»`}${enOtras ? `. ${enOtras}` : ''}</p>
    ${l.length ? `<div class="muni-mes">${grilla(l.slice(0, max))}</div>` : ''}
    ${l.length > max ? '<p class="busca-mas"><button type="button" class="btn btn-sec" data-busca-mas>Ver más resultados</button></p>' : ''}`;
}

async function vistaMunicipales(v, sub) {
  const pestanas = [CONFIG.MUNICIPALES_TODOS, ...CONFIG.MUNICIPALES];
  const unidad = pestanas.find((u) => u.id === sub) || CONFIG.MUNICIPALES[0];
  const todos = unidad === CONFIG.MUNICIPALES_TODOS;
  const deUnidad = todos ? undefined : unidad.id; // sin unidad, se leen todas
  const f = state.muni;
  const h = hoy();
  const mesDe = (n) => iso(new Date(h.getFullYear(), h.getMonth() + n, 1));
  f.mes ||= mesDe(0);
  f.anio ||= h.getFullYear();
  const primero = `${CONFIG.MUNICIPALES_DESDE}-01-01`;
  const enMes = f.ver === 'mes';
  const mes = parse(f.mes);
  const anio = enMes ? mes.getFullYear() : f.anio;
  const finMes = iso(new Date(mes.getFullYear(), mes.getMonth() + 1, 0));

  const activo = enMes ? (f.mes === mesDe(0) ? 'mes' : f.mes === mesDe(-1) ? 'mes_anterior' : '') : f.ver;
  let porId = new Map();
  let porDia = new Map();
  let grupos = palabrasDe(f.q); // con palabras se muestran los resultados; sin ellas, el calendario

  // Lee las publicaciones del filtro elegido y devuelve su HTML.
  const calendario = async () => {
    const [lista, fechas] = await Promise.all([
      state.db.listarMunicipales({
        unidad: deUnidad,
        ...(enMes ? { desde: f.mes, hasta: finMes } : f.ver === 'anio' ? { desde: `${anio}-01-01`, hasta: `${anio}-12-31` } : { destacados: true }),
      }),
      // Solo para contar las publicaciones de cada mes del año.
      enMes ? state.db.listarMunicipales({ unidad: deUnidad, desde: `${anio}-01-01`, hasta: `${anio}-12-31`, soloFechas: true }) : [],
    ]);
    porId = new Map(lista.map((c) => [c.id, c]));
    porDia = new Map();
    for (const c of lista) porDia.set(c.fecha, [...(porDia.get(c.fecha) || []), c]);
    const nav = (ant, sig, titulo, extra = '') => `
      <div class="cal-nav">
        <button class="btn btn-sec" data-ir="${ant}" aria-label="Anterior" ${ant ? '' : 'disabled'}>‹</button>
        <h2 aria-live="polite">${titulo}</h2>
        <button class="btn btn-sec" data-ir="${sig}" aria-label="Siguiente" ${sig ? '' : 'disabled'}>›</button>${extra}
      </div>`;

    let cuerpo;
    if (enMes) {
      const porMes = Array(12).fill(0);
      fechas.forEach((x) => { porMes[Number(x.fecha.slice(5, 7)) - 1] += 1; });
      const mover = (n) => { const x = iso(new Date(mes.getFullYear(), mes.getMonth() + n, 1)); return x >= primero && x <= mesDe(0) ? x : ''; };
      cuerpo = `
        <div class="cont-cab">${nav(mover(-1), mover(1), nombreMes(mes))}
          <p class="cont-resumen"><b>${nPub(lista.length)}</b></p></div>
        <div class="cont-meses" role="group" aria-label="Meses de ${anio}">${MESES.map((m, i) => {
          const x = iso(new Date(anio, i, 1));
          return `<button class="cont-mes ${x === f.mes ? 'activo' : ''}" data-ir="${x}" aria-pressed="${x === f.mes}" aria-label="${cap(m)}: ${nPub(porMes[i])}" ${x > mesDe(0) ? 'disabled' : ''}><span>${cap(m.slice(0, 3))}</span><small>${porMes[i]}</small></button>`;
        }).join('')}</div>
        ${lista.length ? '' : `<p class="sub cont-sin">No hay publicaciones registradas en ${MESES[mes.getMonth()]}</p>`}
        ${muniCalendario(porDia, mes, todos)}
        ${navAbajo(mover(-1), mover(1), 'data-ir')}`;
    } else if (f.ver === 'anio') {
      const meses = MESES.map((_, i) => new Date(anio, i, 1)).filter((m) => lista.some((c) => c.fecha.startsWith(iso(m).slice(0, 7))));
      cuerpo = `
        <div class="cont-cab">${nav(anio > CONFIG.MUNICIPALES_DESDE ? anio - 1 : '', anio < h.getFullYear() ? anio + 1 : '', anio)}
          <p class="cont-resumen"><b>${nPub(lista.length)}</b></p></div>
        ${meses.map((m) => `<section class="muni-mes"><h2>${nombreMes(m)}</h2>${muniCalendario(porDia, m, todos)}</section>`).join('')
          || vacio(`No hay publicaciones registradas en ${anio}`)}`;
    } else {
      // Lo más reciente primero, agrupado por mes.
      const grupos = new Map();
      for (const c of [...lista].reverse()) grupos.set(c.fecha.slice(0, 7), [...(grupos.get(c.fecha.slice(0, 7)) || []), c]);
      cuerpo = `
        <p class="sub muni-total">${cuantos(lista.length, 'contenido destacado', 'contenidos destacados')}</p>
        ${[...grupos].map(([m, del]) => `<section class="muni-mes"><h2>${nombreMes(parse(`${m}-01`))}</h2>
          <div class="muni-grilla">${del.map((c) => muniFicha(c, todos, true)).join('')}</div></section>`).join('')
          || vacio('Aún no hay contenidos destacados. Marca la casilla «Destacado» de una publicación para verla aquí')}`;
    }
    return cuerpo;
  };
  const inicial = grupos.length ? '' : await calendario();

  v.innerHTML = `
  <header class="vista-cab">
    <div><h1>Contenidos Municipales</h1><p class="sub">Publicaciones de Facebook de cada unidad municipal desde ${CONFIG.MUNICIPALES_DESDE}</p></div>
  </header>
  <div class="buscador">
    <input type="search" id="m-q" placeholder="Buscar palabras clave en las publicaciones de todas las unidades" aria-label="Buscar palabras clave" aria-describedby="m-ayuda" autocomplete="off" value="${esc(f.q)}">
    <p class="sub" id="m-ayuda">${BUSCA_AYUDA}</p>
  </div>
  <div class="tabs" role="navigation" aria-label="Unidad municipal">${pestanas.map((u) =>
    `<a class="tab ${u.id === unidad.id ? 'activo' : ''}" style="${muniColor(u)}" href="#/municipales/${u.id}" ${u.id === unidad.id ? 'aria-current="page"' : ''}><span class="muni-color"></span>${esc(u.nombre)}<span class="tab-n" data-busca-n="${u.id}" hidden></span></a>`).join('')}</div>
  <div class="tabs" role="group" aria-label="Filtro">${Object.entries(FILTROS_MUNI).map(([k, t]) =>
    `<button class="tab ${activo === k ? 'activo' : ''}" data-filtro-muni="${k}" aria-pressed="${activo === k}">${t}</button>`).join('')}</div>
  <div class="act-resultado" id="act-resultado" data-seccion="${unidad.id}" role="status" hidden></div>
  <div id="muni-res" style="${muniColor(unidad)}">${inicial}</div>`;

  pintarActualizacion();
  const res = $('#muni-res');
  const completar = () => { if (enMes) completarMuni(unidad, f.mes.slice(0, 7), porId); };
  if (!grupos.length) completar();
  // En «Todo el año» solo se buscan las imágenes del mes que se acaba de actualizar.
  if (!grupos.length && f.ver === 'anio' && actualizacion.seccion === unidad.id && actualizacion.dia.startsWith(`${anio}-`)) completarMuni(unidad, actualizacion.dia.slice(0, 7), porId);

  let turno = 0; // si se sigue escribiendo mientras se lee, solo vale la última búsqueda
  let max = BUSCA_MAX;
  const buscar = async () => {
    const mio = ++turno;
    const antes = grupos.length;
    grupos = palabrasDe(f.q);
    if (!grupos.length && !antes) return;
    $$('[data-filtro-muni]', v).forEach((b) => {
      const si = !grupos.length && b.dataset.filtroMuni === activo;
      b.classList.toggle('activo', si);
      b.setAttribute('aria-pressed', si);
    });
    if (!grupos.length) $$('[data-busca-n]', v).forEach((n) => { n.hidden = true; });
    if (!antes || !grupos.length || !res.innerHTML) res.innerHTML = '<div class="cargando">Cargando…</div>';
    try {
      if (!grupos.length) {
        const html = await calendario();
        if (mio !== turno) return;
        res.innerHTML = html;
        completar();
        return;
      }
      const lista = await leerTodoMuni();
      if (mio !== turno || !res.isConnected) return;
      const hallados = lista.filter((c) => menciona([c.copy], grupos));
      porId = new Map(hallados.map((c) => [c.id, c]));
      const porUnidad = new Map(CONFIG.MUNICIPALES.map((u) => [u.id, hallados.filter((c) => c.unidad === u.id)]));
      $$('[data-busca-n]', v).forEach((n) => {
        n.hidden = false;
        n.textContent = nf(porUnidad.get(n.dataset.buscaN)?.length ?? hallados.length);
      });
      res.innerHTML = muniResultados(unidad, porUnidad, f.q, grupos, max);
    } catch (e) {
      if (mio === turno) res.innerHTML = `<div class="alerta error">No se pudo buscar. ${esc(e.message)}</div>`;
    }
  };
  let espera;
  $('#m-q').addEventListener('input', (e) => {
    f.q = e.target.value;
    max = BUSCA_MAX;
    clearTimeout(espera);
    espera = setTimeout(() => { if (res.isConnected) buscar(); }, 250);
  });
  if (grupos.length) buscar();

  mostrarDia = (fecha, id) => {
    if (grupos.length) {
      const c = porId.get(id);
      return c && abrirDiaMuni(muniUnidad(c), fecha, [c], porId, id, false, grupos);
    }
    const delDia = f.ver === 'destacados' ? [porId.get(id)] : porDia.get(fecha) || [];
    abrirDiaMuni(unidad, fecha, delDia, porId, id, puedeEditar() && f.ver !== 'destacados' && fecha <= iso(hoy()));
  };
  $$('[data-filtro-muni]', v).forEach((b) => b.addEventListener('click', () => {
    const k = b.dataset.filtroMuni;
    f.q = '';
    f.ver = k === 'mes_anterior' ? 'mes' : k;
    if (k === 'mes') f.mes = mesDe(0);
    if (k === 'mes_anterior') f.mes = mesDe(-1);
    if (k === 'anio') f.anio = h.getFullYear();
    router();
  }));
  res.addEventListener('change', (e) => { if (e.target.dataset.destacar) destacarMuni(e.target, porId); });
  res.addEventListener('click', (e) => {
    const ir = e.target.closest('[data-ir]')?.dataset.ir;
    if (ir) {
      if (enMes) f.mes = ir; else f.anio = Number(ir);
      return e.target.closest('[data-abajo]') ? router().then(alInicioMes) : router();
    }
    if (e.target.closest('[data-busca-mas]')) { max += BUSCA_MAX; return buscar(); }
    const act = e.target.closest('[data-act-dia]');
    if (act) return actualizarDia(unidad.id, act.dataset.actDia);
    if (e.target.closest('a, label')) return;
    const id = e.target.closest('[data-muni]')?.dataset.muni;
    const fecha = e.target.closest('[data-dia-muni]')?.dataset.diaMuni || (id && porId.get(id).fecha);
    if (!fecha) return;
    olvidarActualizacion();
    mostrarDia(fecha, id);
  });
}

// ---------------------------------------------------------------------
// HISTÓRICO: actividades anteriores
// ---------------------------------------------------------------------
// Períodos de la pestaña Actividades.
const PERIODOS = { semana: 'Esta semana', mes: 'Este mes', mes_anterior: 'El mes anterior', mes_proximo: 'Próximo mes', fechas: 'Elegir fechas' };
function rangoPeriodo(f, h = hoy()) {
  // Mes calendario completo, contado desde el actual (-1 = anterior, 1 = próximo).
  const mes = (n) => ({
    desde: iso(new Date(h.getFullYear(), h.getMonth() + n, 1)),
    hasta: iso(new Date(h.getFullYear(), h.getMonth() + n + 1, 0)),
    orden: 'asc',
  });
  if (f.periodo === 'semana') return { desde: iso(lunes(h)), hasta: iso(sumar(lunes(h), 6)), orden: 'asc' };
  if (f.periodo === 'mes') return mes(0);
  if (f.periodo === 'mes_anterior') return mes(-1);
  if (f.periodo === 'mes_proximo') return mes(1);
  return { desde: f.desde || undefined, hasta: f.hasta || undefined, orden: 'desc' };
}

// Carta Gantt por meses: 12 columnas, de enero a diciembre, sin separar por años (así la pidió Pablo).
// Una fila por destacada, en orden de mes y día; el año va dentro de la barra.
// Con `mes` muestra los días de ese mes. `anios` son los años incluidos. Sin hora: Pablo pidió quitarla.
function ganttDest(lista, mes, anios) {
  const nMes = Number(mes) - 1;
  const columnas = mes
    ? Array.from({ length: Math.max(...anios.map((a) => new Date(a, nMes + 1, 0).getDate())) }, (_, i) => {
      if (anios.length > 1) return { texto: `${i + 1}`, clase: '', titulo: `${i + 1} de ${MESES[nMes]}` };
      // Los fines de semana y feriados dependen del año: se marcan solo cuando hay uno elegido.
      const f = new Date(anios[0], nMes, i + 1);
      const fer = feriadoDe(iso(f));
      return { texto: `${i + 1}`, clase: fer ? 'feriado' : [0, 6].includes(f.getDay()) ? 'finde' : '', titulo: `${fechaLarga(iso(f))}${fer ? `. ${feriadoTitulo(fer)}` : ''}` };
    })
    : MESES.map((m, i) => ({ texto: cap(m.slice(0, 3)), mes: String(i + 1).padStart(2, '0'), clase: '', titulo: `Ver ${m} por día` }));
  const total = columnas.length;
  const cols = `grid-template-columns:repeat(${total}, minmax(0, 1fr))`;
  const barra = (c) => {
    const f = parse(c.fecha);
    const n = mes ? f.getDate() - 1 : f.getMonth();
    const lugar = `left:${(n / total) * 100}%;width:${100 / total}%`;
    if (!mes) return `<span class="gantt-barra" style="${lugar}">${f.getFullYear()}</span>`;
    // La columna de un día es más angosta que el año: va al costado de la barra, hacia adentro del mes.
    const lado = n > total - 4 ? `right:${100 - (n / total) * 100}%` : `left:${((n + 1) / total) * 100}%`;
    return `<span class="gantt-barra" style="${lugar}"></span><span class="gantt-anio" style="${lado}">${f.getFullYear()}</span>`;
  };
  const porMes = new Map();
  for (const c of [...lista].sort((a, b) => `${a.fecha.slice(5)}${a.fecha}`.localeCompare(`${b.fecha.slice(5)}${b.fecha}`))) {
    const m = c.fecha.slice(5, 7);
    porMes.set(m, [...(porMes.get(m) || []), c]);
  }
  const periodo = mes ? cap(MESES[nMes]) : 'Enero a diciembre';
  let diaPrevio = '';
  return `
  <div class="gantt" tabindex="0" role="region" aria-label="Carta Gantt de actividades destacadas, ${periodo}"><div class="gantt-int">
    <div class="gantt-cab"><span class="gantt-nom">${periodo}</span>
      <div class="gantt-cols" style="${cols}">${columnas.map((c) => (c.mes
        ? `<button type="button" data-gantt-mes="${c.mes}" title="${c.titulo}">${c.texto}</button>`
        : `<span class="${c.clase}" title="${esc(c.titulo)}">${c.texto}</span>`)).join('')}</div></div>
    <div class="gantt-cuerpo">
      <div class="gantt-cols gantt-fondo" style="${cols}" aria-hidden="true">${columnas.map((c) => `<span class="${c.clase}"></span>`).join('')}</div>
      ${[...porMes].map(([m, suyas]) => `<section>
        ${mes ? '' : `<h2 class="gantt-mes"><span class="gantt-nom">${cap(MESES[Number(m) - 1])} <small>${suyas.length}</small></span></h2>`}
        ${suyas.map((c) => {
          // El día se escribe una vez, en la primera de sus destacadas.
          const repetido = c.fecha === diaPrevio;
          diaPrevio = c.fecha;
          return `<button type="button" class="gantt-fila ${repetido ? 'mismo-dia' : ''}" data-dest="${esc(c.id)}" style="${muniColor(c.red)}" title="${esc(`${fechaLarga(c.fecha)} de ${c.fecha.slice(0, 4)}. ${c.red.nombre}: ${c.titulo.slice(0, 200)}`)}">
            <span class="gantt-nom"><span class="gantt-dia">${repetido ? '' : cap(parse(c.fecha).toLocaleDateString('es-CL', { weekday: 'short', day: 'numeric' }))}</span><span class="gantt-tit">${esc(c.titulo)}</span><span class="tag dest-tag">${esc(c.red.nombre.replace(/^Linares /, ''))}</span></span><span class="gantt-pista">${barra(c)}</span>
          </button>`;
        }).join('')}
      </section>`).join('')}
    </div>
  </div></div>`;
}

// Ventana de una destacada. Editor y Administrador pueden cambiar su nombre; vacío, vuelve al texto de la publicación.
const NOMBRE_MAX = 150; // el mismo límite de supabase/nombres_destacados.sql
function abrirDestacada(c) {
  const puede = puedeEditar();
  const propuesto = c.nombre || c.original.trim().split('\n')[0].slice(0, NOMBRE_MAX).trim();
  abrirModal({
    titulo: `${fechaLarga(c.fecha)} de ${c.fecha.slice(0, 4)}`,
    soloLectura: !puede,
    cuerpo: `${puede ? `<label>Nombre de la actividad<input name="nombre" maxlength="${NOMBRE_MAX}" autocomplete="off" placeholder="Texto de la publicación" value="${esc(propuesto)}"></label>` : ''}${destDia(c)}`,
    onGuardar: async ({ nombre }) => {
      const nuevo = nombre.trim();
      state.dest.scroll = $('.gantt')?.scrollTop || 0; // al volver a dibujar, la carta queda donde estaba
      // Guardar sin cambios no convierte el texto de la publicación en un nombre.
      if (nuevo !== propuesto) await state.db.nombrarDestacada(c.id, nuevo || null, c.municipal);
    },
  });
}

// Actividades destacadas: los contenidos marcados «Destacado» (Alcalde y unidades) en carta Gantt por meses o en lista.
async function vistaDestacadas(v) {
  const f = state.dest;
  const gantt = f.vista === 'gantt';
  const [contenidos, municipales] = await Promise.all([
    state.db.listarActividades({ destacados: true }),
    state.db.listarMunicipales({ destacados: true }),
  ]);
  const todas = unirDestacados(contenidos, municipales).sort((a, b) => `${b.fecha}${b.hora || ''}`.localeCompare(`${a.fecha}${a.hora || ''}`));
  const porId = new Map(todas.map((c) => [String(c.id), c]));
  const anios = [...new Set(todas.map((c) => c.fecha.slice(0, 4)))];
  // Si se quitó la última marca de un año, su filtro ya no existe.
  if (f.anio && !anios.includes(f.anio)) f.anio = '';
  const redes = [CONFIG.RED_ALCALDE, ...CONFIG.MUNICIPALES].map((r) => r.nombre);
  // Sin un año elegido, la carta Gantt muestra los dos últimos: el más reciente con destacadas y el anterior.
  const ultimo = Number(anios[0] || hoy().getFullYear());
  const aniosGantt = () => (f.anio ? [Number(f.anio)] : [ultimo - 1, ultimo]);

  v.innerHTML = `
  <header class="vista-cab">
    <div><h1>Actividades destacadas</h1><p class="sub">Lo marcado como «Destacado» en Contenidos. La fecha es la de la publicación${puedeEditar() ? '. Presiona una actividad para cambiar su nombre' : ''}</p></div>
    <div class="cab-acciones">${puedeEditar() ? '<button class="btn btn-sec" id="btn-csv">Exportar CSV</button>' : ''}</div>
  </header>
  <div class="tabs" role="group" aria-label="Forma de ver las destacadas">${Object.entries({ gantt: 'Carta Gantt', lista: 'Lista' }).map(([k, t]) =>
    `<button class="tab ${f.vista === k ? 'activo' : ''}" data-vista-dest="${k}" aria-pressed="${f.vista === k}">${t}</button>`).join('')}</div>
  <div class="filtros">
    <input type="search" id="d-q" placeholder="Buscar en el texto" aria-label="Buscar" value="${esc(f.q)}">
    <select id="d-red" aria-label="Unidad"><option value="">Todas las unidades</option>${opciones(Object.fromEntries(redes.map((n) => [n, n])), f.red)}</select>
    <select id="d-mes" aria-label="Mes"><option value="">Todos los meses</option>${MESES.map((n, i) => {
      const m = String(i + 1).padStart(2, '0');
      return `<option value="${m}" ${m === f.mes ? 'selected' : ''}>${cap(n)}</option>`;
    }).join('')}</select>
    <select id="d-anio" aria-label="Año"><option value="">${gantt ? `Últimos 2 años (${ultimo - 1} y ${ultimo})` : 'Todos los años'}</option>${anios.map((a) => `<option ${a === f.anio ? 'selected' : ''}>${a}</option>`).join('')}</select>
  </div>
  <div id="dest-res"></div>`;

  const filtrar = () => {
    const q = f.q.trim().toLowerCase();
    return todas.filter((c) =>
      (!f.red || c.red.nombre === f.red) &&
      (!f.mes || c.fecha.slice(5, 7) === f.mes) &&
      (gantt ? aniosGantt().includes(Number(c.fecha.slice(0, 4))) : !f.anio || c.fecha.startsWith(f.anio)) &&
      (!q || `${c.titulo} ${c.original} ${c.red.nombre}`.toLowerCase().includes(q)));
  };
  const pintar = () => {
    const res = filtrar();
    let mesActual = '';
    $('#dest-res').innerHTML = `
      <p class="sub">${cuantos(res.length, 'destacada', 'destacadas')}</p>
      ${res.length && gantt ? ganttDest(res, f.mes, aniosGantt()) : res.length ? `
      <div class="tabla-wrap"><table class="tabla dest-tabla">
        <thead><tr><th>Fecha</th><th>Unidad</th><th>Contenido</th><th>Publicación</th></tr></thead>
        <tbody>${res.map((c) => {
          const mesTxt = nombreMes(parse(c.fecha));
          const sep = mesTxt !== mesActual ? `<tr class="tabla-sep"><td colspan="4">${mesTxt}</td></tr>` : '';
          mesActual = mesTxt;
          return `${sep}<tr data-dest="${esc(c.id)}" style="${muniColor(c.red)}">
            <td class="nowrap">${fechaCorta(c.fecha)}${c.hora ? ` <small>${hora(c.hora)}</small>` : ''}</td>
            <td class="nowrap"><span class="tag dest-tag">${esc(c.red.nombre)}</span></td>
            <td><div class="dest-celda">${muniImagen(c)}<button type="button" class="dest-abrir">${esc(c.titulo)}</button></div></td>
            <td class="nowrap">${c.enlaces.map((e) => `<a href="${esc(e.url)}" target="_blank" rel="noopener">${esc(e.red)}</a>`).join(' · ')}</td>
          </tr>`;
        }).join('')}</tbody>
      </table></div>` : vacio(todas.length ? 'No hay destacadas con esos filtros' : 'Aún no hay contenidos marcados como destacados')}`;
  };
  pintar();
  if (f.scroll && $('.gantt')) $('.gantt').scrollTop = f.scroll;
  f.scroll = 0;

  for (const [id, campo] of [['#d-q', 'q'], ['#d-red', 'red'], ['#d-mes', 'mes'], ['#d-anio', 'anio']]) {
    $(id).addEventListener('input', (e) => { f[campo] = e.target.value; pintar(); });
  }
  $$('[data-vista-dest]', v).forEach((b) => b.addEventListener('click', () => { f.vista = b.dataset.vistaDest; router(); }));
  mostrarDia = null;
  $('#dest-res').addEventListener('click', (e) => {
    const m = e.target.closest('[data-gantt-mes]');
    if (m) { f.mes = m.dataset.ganttMes; $('#d-mes').value = f.mes; $('#d-mes').focus(); pintar(); return; }
    if (e.target.closest('a')) return; // el enlace no abre la ventana
    const c = porId.get(e.target.closest('[data-dest]')?.dataset.dest);
    if (c) abrirDestacada(c);
  });
  if (puedeEditar()) $('#btn-csv').onclick = () => descargarCSV(`actividades_destacadas_${iso(hoy())}`, ['fecha', 'hora', 'unidad', 'contenido', 'enlaces'],
    filtrar().map((c) => [c.fecha, hora(c.hora), c.red.nombre, c.titulo, c.enlaces.map((x) => x.url).join(' ')]));
}

// Separado por punto y coma y con BOM, para que Excel en español lo abra bien.
function descargarCSV(nombre, cols, filas) {
  const celda = (x) => `"${String(x ?? '').replace(/"/g, '""')}"`;
  const csv = [cols.join(';'), ...filas.map((fila) => fila.map(celda).join(';'))].join('\r\n');
  const url = URL.createObjectURL(new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' }));
  Object.assign(document.createElement('a'), { href: url, download: `${nombre}.csv` }).click();
  URL.revokeObjectURL(url);
}

async function vistaHistorico(v, tipo = 'actividad') {
  const esCont = tipo === 'contenido';
  const f = state.hist[tipo];
  // Contenidos llega hasta hoy, salvo que se elija otra fecha. Actividades usa el período elegido.
  const hasta = esCont ? f.hasta || iso(hoy()) : f.hasta;
  // Se ve por mes en el calendario (se lee el año completo) o como lista.
  const enCal = f.vista === 'calendario';
  const enDest = f.vista === 'destacados'; // los de todos los años
  if (enCal && !f.mes) f.mes = `${iso(hoy()).slice(0, 7)}-01`;
  const anioCal = enCal ? f.mes.slice(0, 4) : '';
  const rango = enCal ? { desde: `${anioCal}-01-01`, hasta: `${anioCal}-12-31`, orden: 'asc' } : enDest ? { orden: 'desc' } : esCont ? { desde: f.desde || undefined, hasta, orden: 'desc' } : rangoPeriodo(f);
  const [todasTipos, materiales, destMuni] = await Promise.all([
    state.db.listarActividades(rango),
    (esCont || enCal) && veMaterial() ? state.db.listarMateriales().catch(() => []) : Promise.resolve([]),
    // Si fallan, el calendario de Actividades se muestra igual.
    !esCont && enCal ? state.db.listarMunicipales({ desde: rango.desde, hasta: rango.hasta, destacados: true })
      .catch((e) => { toast(`No se pudieron leer los destacados municipales. ${e.message}`, 'error'); return []; }) : [],
    // Sin los turnos, el calendario de Contenidos se muestra igual, sin color.
    esCont && enCal ? cargarTurnos(rango.desde, rango.hasta) : null,
  ]);
  const todas = todasTipos.filter((a) => a.tipo === tipo && (!enDest || a.destacado));
  cachear(todas);
  const destacados = !esCont && enCal ? unirDestacados(todasTipos, destMuni) : [];
  const categorias = [...new Set([...CONFIG.CATEGORIAS, ...todas.map((a) => a.categoria).filter(Boolean)])];
  // Carpetas de Drive de cada actividad o contenido (una por destino, sin repetir).
  const carpetas = new Map();
  for (const m of materiales) {
    if (!m.carpeta_url) continue;
    const l = carpetas.get(m.actividad_id) || [];
    if (!l.some((x) => x.url === m.carpeta_url)) l.push({ url: m.carpeta_url, destino: m.destino });
    carpetas.set(m.actividad_id, l);
  }

  v.innerHTML = `
  <header class="vista-cab">
    <div><h1>${esCont ? 'Contenidos Mario Meza' : 'Actividades'}</h1><p class="sub">${esCont
      ? `Publicaciones de las redes del Alcalde, con sus enlaces${veMaterial() ? ' y su material en Drive' : ''}`
      : 'Registro de actividades de la administración'}</p></div>
    <div class="cab-acciones">
      ${puedeEditar() ? '<button class="btn btn-sec" id="btn-csv">Exportar CSV</button>' : ''}
      ${puedeEditarTipo(tipo) ? `<button class="btn" data-nuevo="${iso(hoy())}" data-tipo="${tipo}">+ Registrar ${esCont ? 'contenido' : 'actividad'}</button>` : ''}
    </div>
  </header>
  ${esCont ? '<div class="act-resultado" id="act-resultado" data-seccion="contenidos" role="status" hidden></div>' : ''}
  ${tabsVista(tipo, f.vista)}
  ${esCont || enCal ? '' : `<div class="tabs" role="group" aria-label="Período">${Object.entries(PERIODOS).map(([k, t]) =>
    `<button class="tab ${f.periodo === k ? 'activo' : ''}" data-periodo-act="${k}" aria-pressed="${f.periodo === k}">${t}</button>`).join('')}</div>`}
  <div class="filtros">
    <input type="search" id="f-q" ${esCont ? 'placeholder="Buscar palabras clave en los contenidos" aria-label="Buscar palabras clave" aria-describedby="f-ayuda" autocomplete="off"' : 'placeholder="Buscar título, lugar o descripción" aria-label="Buscar"'} value="${esc(f.q)}">
    ${esCont ? `<select id="f-canal"><option value="">Todas las redes</option>${CONFIG.CANALES.map((c) => `<option ${c === f.canal ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select>` : ''}
    <select id="f-categoria"><option value="">Todas las categorías</option>${categorias.map((c) => `<option ${c === f.categoria ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select>
    <select id="f-estado"><option value="">Todos los estados</option>${opciones(estadosDe(tipo), f.estado)}</select>
    ${!enCal && !enDest && (esCont || f.periodo === 'fechas') ? `
    <div class="f-fechas">
      <label class="f-fecha">Desde <input type="date" id="f-desde" value="${f.desde}"></label>
      <label class="f-fecha">Hasta <input type="date" id="f-hasta" value="${hasta}"></label>
    </div>` : ''}
    ${esCont ? `<p class="sub filtros-ayuda" id="f-ayuda">${BUSCA_AYUDA}</p>` : ''}
  </div>
  <div id="hist-res"></div>`;

  // En Contenidos se busca por palabras clave (palabrasDe); en Actividades, el texto tal como se escribió.
  const filtrar = (lista = todas) => {
    const q = f.q.trim().toLowerCase();
    const grupos = esCont ? palabrasDe(f.q) : [];
    return lista.filter((a) =>
      (!f.categoria || a.categoria === f.categoria) &&
      (!f.estado || a.estado === f.estado) &&
      (!esCont || !f.canal || redesDe(a).includes(f.canal)) &&
      (esCont ? !grupos.length || menciona([a.titulo, a.descripcion, a.responsable], grupos)
        : !q || [a.titulo, a.lugar, a.descripcion, responsableDe(a)].some((x) => x && x.toLowerCase().includes(q))));
  };

  // Con palabras clave, el calendario de Contenidos da paso a los resultados de todos los años.
  const buscando = () => esCont && enCal && palabrasDe(f.q).length > 0;
  let archivo = null; // contenidos de todos los años, del más reciente al más antiguo; se leen al empezar a buscar
  let max = BUSCA_MAX;
  const pintarBusqueda = async () => {
    const cont = $('#hist-res');
    if (!archivo) {
      cont.innerHTML = '<div class="cargando">Cargando…</div>';
      try {
        archivo ||= state.db.listarActividades({ orden: 'desc' });
        const leidos = await archivo;
        if (!Array.isArray(archivo)) {
          // Los del año en curso son los mismos objetos del calendario: así «Destacado» queda igual en ambos.
          const propios = new Map(todas.map((a) => [a.id, a]));
          archivo = leidos.filter((a) => a.tipo === tipo).map((a) => propios.get(a.id) || a);
          cachear(archivo);
        }
      } catch (e) {
        archivo = null;
        if (cont.isConnected && buscando()) cont.innerHTML = `<div class="alerta error">No se pudo buscar. ${esc(e.message)}</div>`;
        return;
      }
      if (cont.isConnected) pintar();
      return;
    }
    if (!Array.isArray(archivo)) return; // aún se están leyendo: al terminar se dibuja lo último que se escribió
    const grupos = palabrasDe(f.q);
    const hallados = filtrar(archivo);
    cont.innerHTML = hallados.length ? `
      <p class="sub muni-total">${nf(hallados.length)} ${hallados.length === 1 ? 'contenido' : 'contenidos'} que ${hallados.length === 1 ? 'menciona' : 'mencionan'} «${esc(f.q.trim())}»</p>
      <div class="muni-mes"><div class="muni-grilla">${hallados.slice(0, max).map((a) => contFicha(a, true, grupos)).join('')}</div></div>
      ${hallados.length > max ? '<p class="busca-mas"><button type="button" class="btn btn-sec" data-busca-mas>Ver más resultados</button></p>' : ''}`
      : vacio(`No hay contenidos que mencionen «${f.q.trim()}»${f.canal || f.categoria || f.estado ? ' con esos filtros' : ''}`);
  };

  // La búsqueda también revisa los destacados. Categoría y estado son de las actividades: al usarlos, los destacados se ocultan.
  const filtrarDest = () => {
    const q = f.q.trim().toLowerCase();
    return f.categoria || f.estado ? [] : destacados.filter((c) => !q || `${c.titulo} ${c.original} ${c.red.nombre}`.toLowerCase().includes(q));
  };

  const enlaces = (a) => enlacesDe(a).map((e) =>
    `<a href="${esc(e.url)}" target="_blank" rel="noopener" onclick="event.stopPropagation()">${esc(e.red)}</a>`).join(' · ');
  const drive = (a) => (carpetas.get(a.id) || []).map((c) =>
    `<a class="carpeta-drive" href="${esc(c.url)}" target="_blank" rel="noopener" onclick="event.stopPropagation()" title="Abrir carpeta en Drive: ${esc(DESTINOS[c.destino] || '')}">${icono('carpeta')} ${esc({ redes: 'Redes', prensa: 'Prensa', municipalidad: 'Municipalidad' }[c.destino] || 'Carpeta')}</a>`).join(' ');
  const fechaTd = (a) => `<td class="nowrap">${fechaCorta(a.fecha)}${a.hora ? ` <small>${hora(a.hora)}</small>` : ''}</td>`;
  const estadoTd = (a) => `<td>${estadoTag(a)}</td>`;

  const cab = esCont
    ? '<th>Fecha</th><th>Título</th><th>Categoría</th><th>Red</th><th>Responsable</th><th>Estado</th><th>Publicaciones</th>' + (veMaterial() ? '<th>Drive</th>' : '')
    : '<th>Fecha</th><th>Título</th><th>Categoría</th><th>Lugar</th><th>Responsable</th><th>Estado</th>';
  const ncol = esCont ? (veMaterial() ? 8 : 7) : 6;
  const fila = (a) => esCont
    ? `${fechaTd(a)}<td><b>${esc(a.titulo)}</b></td><td>${esc(a.categoria || '')}</td>
       <td>${esc(canalesDe(a).join(', '))}</td><td>${esc(a.responsable || '')}</td>${estadoTd(a)}
       <td class="nowrap">${enlaces(a)}</td>${veMaterial() ? `<td class="nowrap">${drive(a)}</td>` : ''}`
    : `${fechaTd(a)}<td><b>${esc(a.titulo)}</b></td><td>${esc(a.categoria || '')}</td>
       <td>${esc(a.lugar || '')}</td><td>${esc(responsableDe(a))}</td>${estadoTd(a)}`;

  const pintar = () => {
    if (esCont && enCal) {
      $$('[data-vista-mes="calendario"]', v).forEach((b) => { b.classList.toggle('activo', !buscando()); b.setAttribute('aria-pressed', !buscando()); });
      if (buscando()) return void pintarBusqueda();
    }
    const res = filtrar();
    if (enCal) {
      $('#hist-res').innerHTML = calendarioMes(res, parse(f.mes), tipo, filtrarDest());
      if (esCont) completarMes(f.mes.slice(0, 7), todas);
      return;
    }
    if (enDest) { $('#hist-res').innerHTML = contDestacados(res); return; }
    let mesActual = '';
    $('#hist-res').innerHTML = `
      <p class="sub">${res.length} resultado${res.length === 1 ? '' : 's'}</p>
      ${res.length ? `
      <div class="tabla-wrap"><table class="tabla">
        <thead><tr>${cab}</tr></thead>
        <tbody>${res.map((a) => {
          const d = parse(a.fecha);
          const mesTxt = `${cap(MESES[d.getMonth()])} ${d.getFullYear()}`;
          const sep = mesTxt !== mesActual ? `<tr class="tabla-sep"><td colspan="${ncol}">${mesTxt}</td></tr>` : '';
          mesActual = mesTxt;
          return `${sep}<tr data-act="${a.id}">${fila(a)}</tr>`;
        }).join('')}</tbody>
      </table></div>` : vacio(`No hay ${esCont ? 'contenidos con esos filtros' : 'actividades en este período con esos filtros'}.`)}`;
  };
  pintar();
  if (esCont) pintarActualizacion();

  const enlazar = (id, campo, recargar = false) => {
    $(id)?.addEventListener(recargar ? 'change' : 'input', (e) => {
      f[campo] = e.target.value;
      max = BUSCA_MAX;
      recargar ? router() : pintar();
    });
  };
  enlazar('#f-q', 'q');
  enlazar('#f-canal', 'canal');
  enlazar('#f-categoria', 'categoria');
  enlazar('#f-estado', 'estado');
  enlazar('#f-desde', 'desde', true);
  enlazar('#f-hasta', 'hasta', true);
  $$('[data-vista-mes]', v).forEach((b) => b.addEventListener('click', () => {
    f.vista = b.dataset.vistaMes;
    if (esCont && f.vista === 'calendario') f.q = ''; // con palabras escritas se verían los resultados y no el calendario
    router();
  }));
  mostrarDia = enCal || enDest ? (dia, elegido) => buscando() && elegido ? abrirDia(tipo, dia, [state.cache.get(elegido)], elegido, drive, [], palabrasDe(f.q)) : abrirDia(tipo, dia, filtrar().filter((a) => a.fecha === dia), elegido, drive, filtrarDest().filter((c) => c.fecha === dia)) : null;
  $('#hist-res').addEventListener('change', (e) => { if (e.target.dataset.destacar) destacarContenido(e.target); });
  if (enCal || enDest) $('#hist-res').addEventListener('click', (e) => {
    if (e.target.closest('[data-busca-mas]')) { max += BUSCA_MAX; return pintar(); }
    const ir = e.target.closest('[data-ir-mes]');
    if (ir) {
      const abajo = 'abajo' in ir.dataset;
      f.mes = ir.dataset.irMes;
      if (f.mes.slice(0, 4) !== anioCal) return abajo ? router().then(alInicioMes) : router();
      pintar();
      $(`[data-foco="${ir.dataset.foco}"]`, v)?.focus({ preventScroll: abajo });
      if (abajo) alInicioMes();
      return;
    }
    const act = e.target.closest('[data-act-dia]');
    if (act) return actualizarDia('contenidos', act.dataset.actDia);
    if (e.target.closest('a, label')) return; // el enlace y la casilla no abren el día
    const id = e.target.closest('[data-cont]')?.dataset.cont;
    const dia = e.target.closest('[data-dia-cont]')?.dataset.diaCont || (id && state.cache.get(id).fecha);
    if (!dia) return;
    olvidarActualizacion();
    mostrarDia(dia, id);
  });
  $$('[data-periodo-act]', v).forEach((b) => b.addEventListener('click', () => { f.periodo = b.dataset.periodoAct; router(); }));

  if (puedeEditar()) $('#btn-csv').onclick = () => {
    const cols = esCont
      ? ['fecha', 'hora', 'titulo', 'categoria', 'canal', 'estado', 'responsable', ...CONFIG.ENLACES.map((e) => e.campo), 'carpeta_drive', 'descripcion']
      : ['fecha', 'hora', 'titulo', 'categoria', 'lugar', 'estado', 'responsable', 'enlace', 'descripcion'];
    const valor = (a, c) => {
      if (c === 'carpeta_drive') return (carpetas.get(a.id) || []).map((x) => x.url).join(' ');
      if (c === 'responsable') return responsableDe(a);
      if (c === 'estado' && !esCont) return estadosDe(tipo)[a.estado];
      return a[c];
    };
    descargarCSV(`${esCont ? 'contenidos' : 'actividades'}_${buscando() ? 'busqueda' : enCal ? f.mes.slice(0, 7) : iso(hoy())}`, cols,
      filtrar(buscando() && Array.isArray(archivo) ? archivo : todas).filter((a) => !enCal || buscando() || a.fecha.startsWith(f.mes.slice(0, 7))).map((a) => cols.map((c) => valor(a, c))));
  };
}

// ---------------------------------------------------------------------
// EFEMÉRIDES
// ---------------------------------------------------------------------
async function vistaEfemerides(v) {
  state.efemerides = await state.db.listarEfemerides();
  const mes = state.efeMes;
  const lista = mes ? state.efemerides.filter((e) => e.mes === mes) : state.efemerides;
  const h = hoy();

  v.innerHTML = `
  <header class="vista-cab">
    <div><h1>Efemérides</h1><p class="sub">Fechas que se repiten cada año, con ideas de contenido</p></div>
    ${esAdmin() ? '<button class="btn" data-efe-nueva>+ Nueva efeméride</button>' : ''}
  </header>
  <div class="tabs">
    ${MESES.map((n, i) => `<button class="tab ${mes === i + 1 ? 'activo' : ''}" data-mes="${i + 1}">${cap(n.slice(0, 3))}</button>`).join('')}
    <button class="tab ${!mes ? 'activo' : ''}" data-mes="0">Todas</button>
  </div>
  <div class="efe-grid">
    ${lista.length ? lista.map((e) => {
      const esHoy = e.dia === h.getDate() && e.mes === h.getMonth() + 1;
      return `
      <article class="efe-card ${esHoy ? 'es-hoy' : ''}" data-efe="${e.id}" tabindex="0">
        <div class="efe-fecha"><b>${e.dia}</b><span>${MESES[e.mes - 1].slice(0, 3)}</span></div>
        <div class="efe-cuerpo">
          <div class="efe-titulo">${esc(e.titulo)} ${esHoy ? '<span class="badge-hoy">Hoy</span>' : ''}</div>
          <span class="tag ambito-${e.ambito}">${AMBITOS[e.ambito]}</span>
          ${e.descripcion ? `<p>${esc(e.descripcion)}</p>` : ''}
          ${e.idea_contenido ? `<div class="idea">Idea: ${esc(e.idea_contenido)}</div>` : ''}
        </div>
      </article>`;
    }).join('') : vacio('No hay efemérides registradas para este mes')}
  </div>`;

  $$('.tab').forEach((t) => t.addEventListener('click', () => { state.efeMes = Number(t.dataset.mes); router(); }));
}

// ---------------------------------------------------------------------
// REDES sociales del Alcalde
// ---------------------------------------------------------------------
async function vistaRedes(v) {
  const logo = (r) => `<span class="red-logo" style="--red: ${r.color}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${r.icono}"/></svg></span>`;
  const tarjetas = [...REDES, ...CANALES_DIFUSION].map((r) => `
      <a class="red-card" href="${esc(r.url)}" target="_blank" rel="noopener noreferrer">
        ${logo(r)}
        <span class="red-nombre">${esc(r.nombre)}</span>
        <span class="red-usuario">${esc(r.usuario)}</span>
      </a>`).join('');
  const [fb, ig] = ['facebook', 'instagram'].map((id) => REDES.find((r) => r.id === id));
  const enlace = (red, u, url, texto) => `
        <a class="red-muni-enlace" href="${esc(url)}" target="_blank" rel="noopener noreferrer" aria-label="${esc(`${red.nombre} de ${u.nombre}`)}">${logo(red)}<span>${esc(texto)}</span></a>`;
  const municipales = CONFIG.MUNICIPALES.map((u) => {
    const r = REDES_MUNICIPALES[u.id] || {};
    return `
      <section class="red-muni" style="${muniColor(u)}">
        <h3><span class="tag dest-tag">${esc(u.nombre)}</span></h3>
        ${r.facebook ? enlace(fb, u, `https://www.facebook.com/${r.facebook}`, 'Facebook') : ''}
        ${r.instagram ? enlace(ig, u, `https://www.instagram.com/${r.instagram}/`, `@${r.instagram}`) : ''}
      </section>`;
  }).join('');
  v.innerHTML = `
  <header class="vista-cab"><div><h1>Redes</h1><p class="sub">Redes del Alcalde Mario Meza y de las unidades municipales</p></div></header>
  <h2 class="redes-titulo">Mario Meza</h2>
  <div class="redes-fila">${tarjetas}</div>
  <h2 class="redes-titulo">Redes municipales</h2>
  <div class="redes-muni">${municipales}</div>`;
}

// ---------------------------------------------------------------------
// USUARIOS
// ---------------------------------------------------------------------
// Todos ven la lista; solo el Administrador cambia roles y quita accesos (supabase/usuarios_solo_lectura.sql).
async function vistaUsuarios(v) {
  const admin = esAdmin();
  const perfiles = await state.db.listarPerfiles();
  const pendientes = perfiles.filter((p) => p.rol === 'pendiente').length;

  v.innerHTML = `
  <header class="vista-cab"><div><h1>Usuarios y permisos</h1><p class="sub">${perfiles.length} usuarios${pendientes ? ` · <b>${pendientes} pendiente${pendientes > 1 ? 's' : ''} de aprobación</b>` : ''}</p></div></header>
  ${admin ? `<div class="alerta info">
    Para sumar a alguien: pídele que entre a la plataforma y use <b>“Solicitar acceso”</b>. Aparecerá aquí como <b>Pendiente</b> y tú le asignas un rol.
  </div>` : '<div class="alerta info">Solo el Administrador puede cambiar roles o quitar accesos.</div>'}
  <div class="roles-info">
    <div><b>Administrador</b> Todo, incluidos usuarios, actividades, turnos, feriados legales y efemérides.</div>
    <div><b>Editor</b> Ve todo. Crea, edita y elimina contenidos, y sube material. No modifica actividades, efemérides, turnos ni usuarios.</div>
    <div><b>Lector</b> Ve el Dashboard, los turnos, las actividades, los contenidos, las efemérides, las redes y los usuarios. No modifica ni exporta, y no ve el material en Drive ni los feriados legales.</div>
    <div><b>Pendiente</b> Sin acceso hasta que se le asigne un rol.</div>
  </div>
  <div class="tabla-wrap"><table class="tabla">
    <thead><tr><th>Nombre</th><th>Correo</th><th>Rol</th><th>Registro</th>${admin ? '<th></th>' : ''}</tr></thead>
    <tbody>${perfiles.map((p) => {
      const yo = p.id === state.perfil.id;
      return `<tr class="${p.rol === 'pendiente' ? 'fila-pendiente' : ''}">
        <td><b>${esc(p.nombre || '')}</b>${yo ? ' <small>(tú)</small>' : ''}</td>
        <td>${esc(p.email)}</td>
        <td>${admin ? `<select data-rol="${p.id}" ${yo ? 'disabled title="No puedes cambiar tu propio rol"' : ''}>${opciones(ROLES, p.rol)}</select>` : esc(ROLES[p.rol] || p.rol)}</td>
        <td class="nowrap">${p.creado_en ? new Date(p.creado_en).toLocaleDateString('es-CL') : ''}</td>
        ${admin ? `<td>${yo ? '' : `<button class="btn-link peligro" data-quitar="${p.id}">Quitar acceso</button>`}</td>` : ''}
      </tr>`;
    }).join('')}</tbody>
  </table></div>`;

  $$('[data-rol]').forEach((s) => s.addEventListener('change', async () => {
    try {
      await state.db.actualizarRol(s.dataset.rol, s.value);
      toast('Rol actualizado.');
      router();
    } catch (e) { toast(e.message, 'error'); }
  }));
  $$('[data-quitar]').forEach((b) => b.addEventListener('click', async () => {
    if (!confirm('¿Quitar el acceso a este usuario? Su perfil se eliminará de la plataforma.')) return;
    try {
      await state.db.eliminarPerfil(b.dataset.quitar);
      toast('Acceso quitado.');
      router();
    } catch (e) { toast(e.message, 'error'); }
  }));
}

// ---------------------------------------------------------------------
// VISTA POR ROL (ruta #/roles, solo admin): qué puede hacer cada rol y cómo ve la plataforma
// ---------------------------------------------------------------------
// Mismas reglas de RLS (supabase/*.sql) y de puedeEditar(), esAdmin(), veMaterial()… Actualizar aquí si cambian.
const PERMISOS = [ // sección, Administrador, Editor, Lector
  ['Dashboard', 'Ve', 'Ve', 'Ve'],
  ['Turnos', 'Ve y edita', 'Solo ve', 'Solo ve'],
  ['Feriados legales', 'Ve y edita', 'Solo ve', 'No ve'],
  ['Actividades', 'Ve y edita', 'Solo ve', 'Solo ve'],
  ['Contenidos Mario Meza', 'Ve y edita', 'Ve y edita', 'Solo ve'],
  ['Contenidos Municipales', 'Ve, destaca y actualiza', 'Ve, destaca y actualiza', 'Solo ve'],
  ['Actividades destacadas', 'Ve y cambia nombres', 'Ve y cambia nombres', 'Solo ve'],
  ['Material en Drive', 'Ve, sube y quita', 'Ve y sube', 'No ve'],
  ['Efemérides', 'Ve y edita', 'Solo ve', 'Solo ve'],
  ['Redes', 'Ve', 'Ve', 'Ve'],
  ['Métricas', 'Ve', 'Ve', 'Ve'],
  ['Exportar CSV', 'Sí', 'Sí', 'No'],
  ['Usuarios y permisos', 'Ve y edita', 'Solo ve', 'Solo ve'],
];
async function vistaRoles(v) {
  v.innerHTML = `
  <header class="vista-cab"><div><h1>Vista por rol</h1><p class="sub">Mira la plataforma como la ve cada rol. Mientras miras, no se guardan cambios</p></div></header>
  <div class="roles-ver">${Object.entries({
    editor: 'Trabaja los contenidos y sube material',
    lector: 'Solo consulta',
    pendiente: 'Pidió acceso y aún no tiene rol',
  }).map(([rol, t]) => `<div class="panel"><h2>${ROLES[rol]}</h2><p class="sub">${t}</p><button class="btn" data-ver-rol="${rol}">Ver como ${ROLES[rol]}</button></div>`).join('')}</div>
  <h2 class="roles-tit">Qué puede hacer cada rol</h2>
  <div class="tabla-wrap"><table class="tabla">
    <thead><tr><th>Sección</th><th>Administrador</th><th>Editor</th><th>Lector</th></tr></thead>
    <tbody>${PERMISOS.map(([sec, ...roles]) => `<tr><td><b>${sec}</b></td>${roles.map((t) => `<td class="${/^No/.test(t) ? 'rol-no' : ''}">${t}</td>`).join('')}</tr>`).join('')}</tbody>
  </table></div>
  <p class="sub">El Pendiente no ve ninguna sección hasta que le asignes un rol en «Usuarios y permisos»</p>`;
  $$('[data-ver-rol]', v).forEach((b) => { b.onclick = () => verComo(b.dataset.verRol); });
}

// ---------------------------------------------------------------------
// MODAL y formularios
// ---------------------------------------------------------------------
function cerrarModal() {
  const m = $('#modal');
  if (m.hidden) return;
  m.hidden = true;
  m.innerHTML = '';
}

function abrirModal({ titulo, cuerpo, soloLectura, onGuardar, onEliminar }) {
  const m = $('#modal');
  m.innerHTML = `
  <div class="modal-caja" role="dialog" aria-modal="true" aria-label="${esc(titulo)}">
    <header><h3>${esc(titulo)}</h3><button class="cerrar" aria-label="Cerrar">×</button></header>
    <form id="modal-form" class="form">
      ${cuerpo}
      <footer>
        ${onEliminar && !soloLectura ? '<button type="button" class="btn btn-peligro" data-eliminar>Eliminar</button>' : ''}
        <span class="sp"></span>
        <button type="button" class="btn btn-sec" data-cerrar>${soloLectura ? 'Cerrar' : 'Cancelar'}</button>
        ${soloLectura ? '' : '<button type="submit" class="btn">Guardar</button>'}
      </footer>
    </form>
  </div>`;
  m.hidden = false;
  const form = $('#modal-form');
  if (soloLectura) $$('input, select, textarea', form).forEach((x) => { x.disabled = true; });
  m.onclick = (e) => { if (e.target === m || e.target.closest('.cerrar, [data-cerrar]')) cerrarModal(); };
  form.onsubmit = async (e) => {
    e.preventDefault();
    const btn = form.querySelector('[type=submit]');
    btn.disabled = true;
    try {
      await onGuardar(Object.fromEntries(new FormData(form)));
      cerrarModal();
      toast('Guardado.');
      router();
    } catch (err) {
      toast(err.message, 'error');
      btn.disabled = false;
    }
  };
  form.querySelector('[data-eliminar]')?.addEventListener('click', async () => {
    if (!confirm('¿Eliminar definitivamente?')) return;
    try {
      await onEliminar();
      cerrarModal();
      toast('Eliminado.');
      router();
    } catch (err) { toast(err.message, 'error'); }
  });
  if (!soloLectura) form.querySelector('input, select, textarea')?.focus();
}

const limpiar = (obj) => Object.fromEntries(Object.entries(obj).map(([k, v]) => [k, typeof v === 'string' && v.trim() === '' ? null : (typeof v === 'string' ? v.trim() : v)]));

// soloConsulta: abre la ficha sin permitir cambios, aunque el usuario pueda editar (Dashboard).
function abrirActividad(a, fechaInicial, tipoInicial, soloConsulta = false) {
  const nuevo = !a;
  a = a || { tipo: tipoInicial === 'contenido' || !esAdmin() ? 'contenido' : 'actividad', estado: fechaInicial && fechaInicial < iso(hoy()) ? 'realizada' : 'planificada', fecha: fechaInicial };
  const lectura = soloConsulta || !puedeEditarTipo(a.tipo);
  // Un editor sube material también a las actividades, aunque no pueda modificarlas.
  const puedeSubir = !soloConsulta && puedeEditar();
  const canales = canalesDe(a);
  const tipos = esAdmin() ? TIPOS : { [a.tipo]: TIPOS[a.tipo] };
  // Un editor no elige el responsable de un contenido: queda él mismo
  // (o se mantiene el que ya tenía el contenido, si lo está editando).
  const miNombre = state.perfil.nombre || state.perfil.email;
  const respFijo = state.perfil.rol === 'editor' ? ((!nuevo && a.tipo === 'contenido' && a.responsable) || miNombre) : null;
  // Opciones de "Responsable" según el tipo. Conserva un valor antiguo que no esté en la lista.
  const responsables = (tipo) => {
    const lista = tipo === 'contenido' ? CONFIG.TURNOS.map((t) => t.nombre) : CONFIG.DEPARTAMENTOS;
    const actual = responsableDe(a);
    return actual && !lista.includes(actual) && tipo === a.tipo ? [actual, ...lista] : lista;
  };
  const opcionesResp = (tipo) => (respFijo && tipo === 'contenido'
    ? `<option selected>${esc(respFijo)}</option>`
    : `<option value="">Seleccionar</option>${responsables(tipo)
    .map((r) => `<option ${r === a.responsable ? 'selected' : ''}>${esc(r)}</option>`).join('')}`);

  const guardarFicha = (datos) => {
    const d = limpiar(datos);
    if (d.tipo === 'contenido') {
      if (respFijo) d.responsable = respFijo;
      d.canal = $$('#modal-form [name=canal]:checked').map((x) => x.value).join(', ') || null;
    } else {
      d.canal = null;
      CONFIG.ENLACES.forEach((e) => { d[e.campo] = null; });
    }
    return state.db.guardarActividad({ ...(nuevo ? {} : { id: a.id }), ...d });
  };

  abrirModal({
    titulo: nuevo ? (esAdmin() ? 'Nueva actividad o contenido' : 'Nuevo contenido') : (lectura ? a.titulo : 'Editar'),
    soloLectura: lectura,
    cuerpo: `
      <label>Título *<input name="titulo" required value="${esc(a.titulo)}"></label>
      <div class="fila">
        <label>Tipo<select name="tipo">${opciones(tipos, a.tipo)}</select></label>
        <label>Estado<select name="estado">${opciones(estadosDe(a.tipo), a.estado)}</select></label>
      </div>
      <div class="fila">
        <label>Fecha *<input type="date" name="fecha" required value="${esc(a.fecha)}"></label>
        <label>Hora<input type="time" name="hora" value="${hora(a.hora)}"></label>
      </div>
      <div class="fila">
        <label>Categoría<input name="categoria" list="lista-cat" value="${esc(a.categoria)}"></label>
        <label>Lugar<input name="lugar" value="${esc(a.lugar)}"></label>
      </div>
      <datalist id="lista-cat">${CONFIG.CATEGORIAS.map((c) => `<option value="${esc(c)}">`).join('')}</datalist>
      <fieldset class="solo-contenido canales">
        <legend>Canal / Red <small>(puedes marcar varias)</small></legend>
        ${CONFIG.CANALES.map((c) => `<label class="check"><input type="checkbox" name="canal" value="${esc(c)}" ${canales.includes(c) ? 'checked' : ''}> ${esc(c)}</label>`).join('')}
      </fieldset>
      <label><span id="resp-etiqueta">${a.tipo === 'contenido' ? 'Responsable (funcionario)' : 'Responsable (departamento, unidad o externo)'}</span>
        <select name="responsable">${opcionesResp(a.tipo)}</select>
        <small id="resp-nota" class="item-sub" hidden>Como editor, el contenido queda a tu nombre.</small></label>
      <label>Descripción<textarea name="descripcion" rows="4">${esc(a.descripcion)}</textarea></label>
      <fieldset class="solo-contenido enlaces">
        <legend>Contenido publicado</legend>
        ${CONFIG.ENLACES.map((e) => `
          <label>Enlace ${esc(e.red)}<input type="url" name="${e.campo}" value="${esc(a[e.campo])}" placeholder="https://"></label>
          ${lectura && a[e.campo] ? `<a class="enlace-abrir" href="${esc(a[e.campo])}" target="_blank" rel="noopener">Abrir en ${esc(e.red)}</a>` : ''}`).join('')}
        ${a.enlace ? `<p class="item-sub">Enlace anterior: <a href="${esc(a.enlace)}" target="_blank" rel="noopener">${esc(a.enlace)}</a></p>` : ''}
      </fieldset>
      ${!veMaterial() || (nuevo && !puedeSubir) ? '' : `
      <section class="materiales-ficha">
        <div class="materiales-cab"><b>Material en Drive</b>
          ${puedeSubir ? `<button type="button" class="btn btn-sec btn-mini-texto" data-subir>${icono('subir')} Subir material</button>` : ''}</div>
        <div id="act-materiales"><div class="item-sub">${nuevo ? 'Al presionar «Subir material», primero se guarda la ficha' : 'Cargando…'}</div></div>
      </section>`}`,
    onGuardar: guardarFicha,
    onEliminar: nuevo ? null : () => state.db.eliminarActividad(a.id),
  });

  // Muestra u oculta los campos según el tipo elegido.
  const form = $('#modal-form');
  const ajustarTipo = (cambio) => {
    const tipo = form.tipo.value;
    $$('.solo-contenido', form).forEach((x) => { x.hidden = tipo !== 'contenido'; });
    $('#resp-etiqueta').textContent = tipo === 'contenido' ? 'Responsable (funcionario)' : 'Responsable (departamento, unidad o externo)';
    if (cambio) {
      form.responsable.innerHTML = opcionesResp(tipo);
      form.estado.innerHTML = opciones(estadosDe(tipo), form.estado.value);
    }
    const fijo = Boolean(respFijo) && tipo === 'contenido';
    if (!lectura) form.responsable.disabled = fijo;
    $('#resp-nota').hidden = !fijo || lectura;
  };
  ajustarTipo(false);
  form.tipo.addEventListener('change', () => ajustarTipo(true));
  // Al mover la fecha u hora de una actividad, su estado pasa a Programada o Realizada según corresponda.
  [form.fecha, form.hora].forEach((c) => c.addEventListener('change', () => {
    if (form.tipo.value === 'actividad' && ['planificada', 'realizada'].includes(form.estado.value)) {
      form.estado.value = yaPaso(form.fecha.value, form.hora.value) ? 'realizada' : 'planificada';
    }
  }));

  // El material se asocia a una ficha guardada: antes de subir se crea la nueva
  // o se guardan los cambios pendientes de la que se está editando.
  const valores = () => JSON.stringify([...new FormData(form)]);
  const iniciales = valores();
  form.querySelector('[data-subir]')?.addEventListener('click', async (e) => {
    if (lectura || (!nuevo && valores() === iniciales)) return abrirSubida(a);
    if (!form.reportValidity()) return;
    const botones = [e.currentTarget, form.querySelector('[type=submit]')];
    botones.forEach((b) => { b.disabled = true; });
    try {
      const guardada = await guardarFicha(Object.fromEntries(new FormData(form)));
      toast('Guardado. Ahora puedes subir el material.');
      router();
      // Si cerró la ficha mientras se guardaba, no se abre la subida.
      if (form.isConnected) abrirSubida(guardada);
    } catch (err) {
      toast(err.message, 'error');
      botones.forEach((b) => { b.disabled = false; });
    }
  });

  if (!nuevo && veMaterial()) {
    state.db.listarMateriales({ actividad_id: a.id }).then((lista) => {
      const cont = $('#act-materiales');
      if (!cont) return;
      cont.innerHTML = lista.length ? lista.map((m) => materialHTML(m, lectura)).join('') : '<div class="item-sub">Aún no hay material subido.</div>';
      enlazarMateriales(cont, lista);
    }).catch(() => { const c = $('#act-materiales'); if (c) c.innerHTML = '<div class="item-sub">El repositorio aún no está activado.</div>'; });
  }
}

// ---------------------------------------------------------------------
// MATERIAL: subida a Google Drive, copy y envío por WhatsApp
// ---------------------------------------------------------------------
const tamanoTxt = (b) => (b > 1e9 ? `${(b / 1e9).toFixed(1)} GB` : b > 1e6 ? `${(b / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1e3))} KB`);

// Sube un archivo directo a Google con la sesión reanudable que abrió la función "drive".
function subirArchivo(url, archivo, alAvanzar) {
  if (!url) { // modo demo
    return new Promise((ok) => { let p = 0; const t = setInterval(() => { p += 25; alAvanzar(Math.min(p, 100)); if (p >= 100) { clearInterval(t); ok({ id: 'demo-' + Date.now() + Math.random().toString(36).slice(2, 6) }); } }, 80); });
  }
  return new Promise((ok, falla) => {
    const x = new XMLHttpRequest();
    x.open('PUT', url);
    x.setRequestHeader('Content-Type', archivo.type || 'application/octet-stream');
    x.upload.onprogress = (e) => { if (e.lengthComputable) alAvanzar(Math.round((e.loaded / e.total) * 100)); };
    x.onload = () => (x.status >= 200 && x.status < 300 ? ok(JSON.parse(x.responseText)) : falla(new Error(`Google rechazó "${archivo.name}" (${x.status}).`)));
    x.onerror = () => falla(new Error(`Se cortó la conexión al subir "${archivo.name}".`));
    x.send(archivo);
  });
}

// En Prensa cada archivo va a su subcarpeta según su tipo; el PDF queda en la carpeta principal.
function carpetaPrensa(archivo, prep) {
  const t = archivo.type || '';
  if (t.startsWith('video/')) return prep.subcarpetas.video;
  if (t.startsWith('audio/')) return prep.subcarpetas.audio;
  if (t.startsWith('image/')) return prep.subcarpetas.fotos;
  return prep.carpeta.id;
}

async function compartirWhatsApp({ archivos, copy, url }) {
  const texto = [copy, url].filter(Boolean).join('\n\n');
  if (archivos?.length && navigator.canShare?.({ files: archivos })) {
    try { await navigator.share({ files: archivos, text: copy || '' }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  window.open(`https://wa.me/?text=${encodeURIComponent(texto)}`, '_blank', 'noopener');
}

async function copiarTexto(t, msg) {
  try { await navigator.clipboard.writeText(t); toast(msg); } catch { prompt('Copia el texto:', t); }
}

function abrirSubida(a) {
  const destinoInicial = a.tipo === 'contenido' ? 'redes' : 'prensa';
  let subida = null;
  abrirModal({
    titulo: `Subir material · ${a.titulo}`,
    cuerpo: `
      <p class="item-sub">${fechaLarga(a.fecha)}. El material se guarda en Google Drive, en la carpeta de esta actividad.</p>
      <fieldset class="destinos">
        <legend>¿Dónde se guarda?</legend>
        ${Object.entries(DESTINOS).map(([k, n]) => `<label class="check"><input type="radio" name="destino" value="${k}" ${k === destinoInicial ? 'checked' : ''}> ${esc(n)}</label>`).join('')}
        <p class="item-sub" id="destino-ayuda"></p>
      </fieldset>
      <label>Archivos (videos, imágenes, audios, PDF)<input type="file" name="archivos" multiple accept="video/*,image/*,audio/*,application/pdf"></label>
      <label><span id="copy-etiqueta">Copy</span><textarea name="copy" rows="5" placeholder="Descripción que acompaña el material en redes sociales"></textarea></label>
      <div id="subida-progreso" class="subida-progreso"></div>`,
    onGuardar: async (datos) => {
      const form = $('#modal-form');
      const archivos = [...form.archivos.files];
      const copy = (datos.copy || '').trim();
      if (!archivos.length && !copy) throw new Error('Adjunta al menos un archivo o escribe el copy.');
      const destino = datos.destino;
      const prog = $('#subida-progreso');
      const campos = $$('input, textarea', form);
      campos.forEach((x) => { x.disabled = true; });
      prog.innerHTML = '<div class="item-sub">Preparando la carpeta en Drive…</div>';
      try {
        const prep = await state.db.drive('preparar', { destino, fecha: a.fecha, titulo: a.titulo });
        prog.innerHTML = archivos.map((f, i) => `
          <div class="subida-fila"><span>${esc(f.name)} <small>(${tamanoTxt(f.size)})</small></span>
            <span class="barra"><i id="barra-${i}"></i></span></div>`).join('');
        const subidos = [];
        for (const [i, f] of archivos.entries()) {
          const carpetaId = destino === 'prensa' ? carpetaPrensa(f, prep) : prep.carpeta.id;
          const ses = await state.db.drive('iniciar_subida', { carpeta_id: carpetaId, nombre: f.name, tipo: f.type, tamano: f.size });
          const r = await subirArchivo(ses.upload_url, f, (p) => { const b = $(`#barra-${i}`); if (b) b.style.transform = `scaleX(${p / 100})`; });
          subidos.push({ id: r.id, nombre: f.name, tipo: f.type, tamano: f.size, url: `https://drive.google.com/file/d/${r.id}/view` });
        }
        if (copy) await state.db.drive('guardar_copy', { carpeta_id: prep.carpeta.id, copy });
        await state.db.guardarMaterial({
          actividad_id: a.id, destino, copy: copy || null, carpeta_id: prep.carpeta.id, carpeta_url: prep.carpeta.url,
          archivos: subidos, subido_por: state.perfil.nombre || state.perfil.email,
        });
        subida = { archivos, copy, url: prep.carpeta.url, destino };
        setTimeout(() => abrirResultadoSubida(subida), 0);
      } catch (err) {
        // Reactiva el formulario para poder reintentar (FormData ignora los campos desactivados).
        campos.forEach((x) => { x.disabled = false; });
        prog.innerHTML = '';
        throw err;
      }
    },
  });
  const form = $('#modal-form');
  const ayuda = {
    redes: 'Videos e imágenes para las redes del Alcalde, con su copy.',
    prensa: 'Paquete para medios: video bruto horizontal, audios, fotos y comunicado PDF. Cada archivo va a su subcarpeta. La carpeta queda pública con el enlace.',
    municipalidad: 'Material que se comparte con las redes de la Municipalidad de Linares.',
  };
  const ajustar = () => {
    const d = form.destino.value;
    $('#destino-ayuda').textContent = ayuda[d];
    $('#copy-etiqueta').textContent = d === 'prensa' ? 'Texto para medios (opcional)' : 'Copy';
  };
  $$('[name=destino]', form).forEach((r) => r.addEventListener('change', ajustar));
  ajustar();
  form.querySelector('[type=submit]').textContent = 'Subir a Drive';
}

function abrirResultadoSubida(s) {
  abrirModal({
    titulo: 'Material subido',
    soloLectura: true,
    cuerpo: `
      <div class="alerta info">Quedó guardado en <b>${esc(DESTINOS[s.destino])}</b>. <a href="${esc(s.url)}" target="_blank" rel="noopener">Abrir carpeta en Drive</a></div>
      <p class="item-sub">Para enviarlo al grupo <b>Contenidos</b>: presiona el botón, elige WhatsApp y luego el grupo.</p>
      <div class="acciones-material">
        <button type="button" class="btn btn-wsp" data-wsp>Enviar al WhatsApp</button>
        ${s.copy ? '<button type="button" class="btn btn-sec" data-copiar-copy>Copiar copy</button>' : ''}
        ${s.destino === 'prensa' ? '<button type="button" class="btn btn-sec" data-copiar-medios>Copiar enlace para medios</button>' : ''}
      </div>`,
  });
  const m = $('#modal');
  m.querySelector('[data-wsp]').disabled = false;
  m.querySelector('[data-wsp]').onclick = () => compartirWhatsApp(s);
  const cc = m.querySelector('[data-copiar-copy]');
  if (cc) { cc.disabled = false; cc.onclick = () => copiarTexto(s.copy, 'Copy copiado.'); }
  const cm = m.querySelector('[data-copiar-medios]');
  if (cm) { cm.disabled = false; cm.onclick = () => copiarTexto(s.url, 'Enlace para medios copiado.'); }
}

function materialHTML(m, soloLectura = false) {
  const archivos = m.archivos || [];
  return `
  <article class="material" data-material="${m.id}">
    <div class="material-cab">
      <span class="tag destino-${m.destino}">${esc(DESTINOS[m.destino])}</span>
      ${m.actividad ? `<b>${esc(m.actividad.titulo)}</b> <span class="item-sub">${fechaCorta(m.actividad.fecha)}</span>` : ''}
      <span class="item-sub sp-izq">${m.subido_por ? `Subido por ${esc(m.subido_por)}` : ''}</span>
    </div>
    ${archivos.length ? `<ul class="material-archivos">${archivos.map((f) => `<li><a href="${esc(f.url)}" target="_blank" rel="noopener">${esc(f.nombre)}</a> <small>${f.tamano ? tamanoTxt(f.tamano) : ''}</small></li>`).join('')}</ul>` : ''}
    ${m.copy ? `<div class="material-copy">${esc(m.copy)}</div>` : ''}
    <div class="acciones-material">
      ${m.carpeta_url ? `<a class="btn btn-sec" href="${esc(m.carpeta_url)}" target="_blank" rel="noopener">Abrir carpeta</a>` : ''}
      <button type="button" class="btn btn-wsp" data-m-wsp>Enviar al WhatsApp</button>
      ${m.copy ? '<button type="button" class="btn btn-sec" data-m-copy>Copiar copy</button>' : ''}
      ${m.destino === 'prensa' && m.carpeta_url ? '<button type="button" class="btn btn-sec" data-m-medios>Copiar enlace para medios</button>' : ''}
      ${esAdmin() && !soloLectura ? '<button type="button" class="btn-link peligro" data-m-borrar>Quitar de la lista</button>' : ''}
    </div>
  </article>`;
}

function enlazarMateriales(cont, lista) {
  cont.querySelectorAll('[data-material]').forEach((el) => {
    const m = lista.find((x) => x.id === el.dataset.material);
    const archivoPrincipal = (m.archivos || []).find((f) => /^video\//.test(f.tipo)) || (m.archivos || [])[0];
    el.querySelectorAll('button, a').forEach((b) => { b.disabled = false; });
    el.querySelector('[data-m-wsp]').onclick = () => compartirWhatsApp({ copy: m.copy, url: archivoPrincipal?.url || m.carpeta_url });
    const c = el.querySelector('[data-m-copy]'); if (c) c.onclick = () => copiarTexto(m.copy, 'Copy copiado.');
    const md = el.querySelector('[data-m-medios]'); if (md) md.onclick = () => copiarTexto(m.carpeta_url, 'Enlace para medios copiado.');
    const del = el.querySelector('[data-m-borrar]');
    if (del) del.onclick = async () => {
      if (!confirm('¿Quitar este material de la lista? Los archivos se mantienen en Google Drive.')) return;
      try { await state.db.eliminarMaterial(m.id); el.remove(); toast('Quitado de la lista.'); } catch (e) { toast(e.message, 'error'); }
    };
  });
}

function abrirEfemeride(e) {
  const nuevo = !e;
  e = e || { dia: new Date().getDate(), mes: state.efeMes || new Date().getMonth() + 1, ambito: 'local' };
  const lectura = !esAdmin();
  const mesesOpc = Object.fromEntries(MESES.map((n, i) => [String(i + 1), cap(n)]));
  abrirModal({
    titulo: nuevo ? 'Nueva efeméride' : (lectura ? e.titulo : 'Editar efeméride'),
    soloLectura: lectura,
    cuerpo: `
      <label>Título *<input name="titulo" required value="${esc(e.titulo)}"></label>
      <div class="fila">
        <label>Día *<input type="number" name="dia" min="1" max="31" required value="${e.dia}"></label>
        <label>Mes *<select name="mes">${opciones(mesesOpc, String(e.mes))}</select></label>
        <label>Ámbito<select name="ambito">${opciones(AMBITOS, e.ambito)}</select></label>
      </div>
      <label>Descripción<textarea name="descripcion" rows="3">${esc(e.descripcion)}</textarea></label>
      <label>Idea de contenido<textarea name="idea_contenido" rows="3" placeholder="¿Qué publicar o hacer este día?">${esc(e.idea_contenido)}</textarea></label>`,
    onGuardar: async (datos) => {
      const d = limpiar(datos);
      d.dia = Number(d.dia);
      d.mes = Number(d.mes);
      await state.db.guardarEfemeride({ ...(nuevo ? {} : { id: e.id }), ...d });
      state.efemerides = await state.db.listarEfemerides();
    },
    onEliminar: nuevo ? null : async () => {
      await state.db.eliminarEfemeride(e.id);
      state.efemerides = await state.db.listarEfemerides();
    },
  });
}

iniciar();
