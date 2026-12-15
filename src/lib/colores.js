// Color de cada proyecto: el que se elige en Configuración (projects.color) o, si no tiene, uno fijo según su id.
export const PALETA_PROYECTOS = ['#7C3AED', '#C026D3', '#DB2777', '#E11D48', '#EA580C', '#D97706', '#65A30D', '#16A34A', '#0D9488', '#0891B2', '#0284C7', '#2563EB', '#4F46E5', '#9333EA', '#B45309', '#047857']

function hash(texto) {
  let h = 0
  for (const ch of String(texto || '')) h = (h * 31 + ch.charCodeAt(0)) | 0
  return Math.abs(h)
}

/** Color de un proyecto de la app ({ id, color }). */
export const colorProyecto = p => (p?.color && /^#[0-9a-f]{6}$/i.test(p.color) ? p.color : PALETA_PROYECTOS[hash(p?.id) % PALETA_PROYECTOS.length])
