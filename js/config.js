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
  CANALES: ['Instagram', 'Facebook', 'X', 'TikTok', 'YouTube', 'Web', 'Prensa', 'Radio'],

  // Funcionarios que acompañan en terreno al Alcalde (sección Turnos).
  // "id" se guarda en la base de datos: no lo cambies si ya hay turnos cargados.
  // Para sumar a alguien, agrégalo aquí y también en supabase/turnos.sql.
  TURNOS: [
    { id: 'pablo',    nombre: 'Pablo Escobar',    corto: 'Pablo',    color: 'azul' },
    { id: 'manuel',   nombre: 'Manuel Cerda',     corto: 'Manuel',   color: 'amarillo' },
    { id: 'mauricio', nombre: 'Mauricio Salazar', corto: 'Mauricio', color: 'verde' },
  ],
};
