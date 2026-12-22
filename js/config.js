// =====================================================================
// CONFIGURACIÓN
// Si SUPABASE_URL y SUPABASE_ANON_KEY están vacíos, la app funciona en
// MODO DEMO (datos de ejemplo guardados solo en este navegador).
// Los valores se obtienen en Supabase > Project Settings > API.
// La "anon" / "publishable" key es pública: la seguridad la dan las
// políticas RLS de supabase/schema.sql. NUNCA pongas aquí la service_role.
// =====================================================================
export const CONFIG = {
  TITULO: 'Contenidos Mario Meza',
  SUBTITULO: 'Gestión de contenidos municipales',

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
