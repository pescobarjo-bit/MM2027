// =====================================================================
// CONFIGURACIÓN
// Si SUPABASE_URL y SUPABASE_ANON_KEY están vacíos, la app funciona en
// MODO DEMO (datos de ejemplo guardados solo en este navegador).
// Los valores se obtienen en Supabase > Project Settings > API.
// La "anon" / "publishable" key es pública: la seguridad la dan las
// políticas RLS de supabase/schema.sql. NUNCA pongas aquí la service_role.
// =====================================================================
export const CONFIG = {
  TITULO: 'Comunicaciones 2027',
  SUBTITULO: 'Gestión digital municipal',

  SUPABASE_URL: 'https://nvbsrcmumrmbyhabtevl.supabase.co',
  SUPABASE_ANON_KEY: 'sb_publishable_q17hbNzLYbp_xXUFUqoEfg_9evDuMzb',

  CATEGORIAS: [
    'Terreno', 'Reunión', 'Ceremonia', 'Obras', 'Salud', 'Educación',
    'Cultura', 'Deporte', 'Social', 'Seguridad', 'Medio ambiente', 'Otro',
  ],
  // Redes donde se publica un contenido (selección múltiple).
  CANALES: ['Facebook', 'Instagram', 'YouTube', 'TikTok', 'Prensa'],

  // Departamento o unidad responsable de una actividad.
  DEPARTAMENTOS: [
    'Relaciones Públicas', 'Dideco', 'Deportes', 'Salud', 'Medioambiente',
    'Seguridad Pública', 'Cultura', 'Veterinaria', 'Turismo', 'Gabinete', 'Biblioteca', 'Externo',
  ],

  // Subpestañas de Contenidos Municipales, en orden de importancia. "id" se guarda en la base de datos:
  // para sumar una unidad, agrégala aquí, en supabase/contenidos_municipales.sql y en la función "municipales".
  // "color" es el del logo de la unidad. "color2" es el segundo color del logo: Seguridad y Salud usan el mismo azul.
  // "letra" es la del texto sobre el color, cuando no es blanca.
  MUNICIPALES: [
    { id: 'municipalidad', nombre: 'Linares Municipalidad', color: '#00A8E2', letra: '#1A1D23' },
    { id: 'seguridad',     nombre: 'Linares Seguridad',     color: '#2C4491', color2: '#FFED00', letra: '#FFED00' },
    { id: 'deportes',      nombre: 'Linares Deportes',      color: '#C20E1A' },
    { id: 'dideco',        nombre: 'Linares Dideco',        color: '#CB501C' },
    { id: 'cultura',       nombre: 'Linares Cultura',       color: '#53297F' },
    { id: 'salud',         nombre: 'Linares Salud',         color: '#2C4491' },
    { id: 'turismo',       nombre: 'Linares Turismo',       color: '#0090AB' },
    { id: 'medioambiente', nombre: 'Linares Medioambiente', color: '#289548' },
    { id: 'biblioteca',    nombre: 'Linares Biblioteca',    color: '#934217' },
    { id: 'veterinaria',   nombre: 'Linares Veterinaria',   color: '#215EAA', color2: '#B7CE02' },
  ],
  // Subpestaña que reúne las publicaciones de todas las unidades. No es una unidad: no va en la base de datos.
  MUNICIPALES_TODOS: { id: 'todos', nombre: 'Todos', color: '#0069B3' },
  MUNICIPALES_DESDE: 2025, // primer año cargado
  // Redes del Alcalde: color con que se identifican sus contenidos junto a los de las unidades.
  RED_ALCALDE: { nombre: 'Mario Meza', color: '#0069B3' },

  // Enlaces del contenido publicado (campo de la base de datos y etiqueta).
  ENLACES: [
    { campo: 'enlace_facebook', red: 'Facebook' },
    { campo: 'enlace_instagram', red: 'Instagram' },
    { campo: 'enlace_tiktok', red: 'TikTok' },
    { campo: 'enlace_youtube', red: 'YouTube' },
  ],

  // Funcionarios que acompañan en terreno al Alcalde (sección Turnos).
  // "id" se guarda en la base de datos: no lo cambies si ya hay turnos cargados.
  // Para sumar a alguien, agrégalo aquí y también en supabase/turnos.sql.
  TURNOS: [
    { id: 'pablo',    nombre: 'Pablo Escobar',    corto: 'Pablo',    color: 'azul' },
    { id: 'manuel',   nombre: 'Manuel Cerda',     corto: 'Manuel',   color: 'amarillo' },
    { id: 'mauricio', nombre: 'Mauricio Salazar', corto: 'Mauricio', color: 'verde' },
  ],
};
