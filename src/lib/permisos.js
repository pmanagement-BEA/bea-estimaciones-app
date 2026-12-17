// Qué secciones de la BEApp ve cada persona (dic 2026). La regla vive en la base: public.mis_secciones()
// (reglas por rol y área + excepciones que ponen coordinadores y RH en Directorio › Accesos).
// Lo que no ves no aparece en el menú, en Inicio ni en el Manual, y si abres la liga te regresa al Inicio.
// El resultado se guarda por usuario para pintar el menú sin brincos al recargar.
import { supabase } from './supabase'

export const SECCIONES_ACCESO = [
  ['proyectos', 'Estimaciones'], ['proyecciones', 'Proyecciones'], ['leed-v5', 'LEED v5'], ['track', 'Track'], ['checador', 'Checador'], ['rh', 'RH'],
  ['dashboard', 'Dashboard'], ['indicadores', 'Indicadores'], ['directorio', 'Directorio'], ['ayuda', 'Help Desk'], ['reporte-cx', 'Reporte Cx'], ['manual', 'Manual'],
]
const CLAVE = 'bea_secciones_v2' // v2: entró la sección RH (dic 2026); la lista vieja guardada no la tenía
const claveDe = email => `${CLAVE}:${String(email || '').toLowerCase()}`

export function seccionesGuardadas(email) {
  if (!email) return null
  try { const v = localStorage.getItem(claveDe(email)); return v ? new Set(JSON.parse(v)) : null } catch { return null }
}
export function borrarSeccionesGuardadas() {
  try { Object.keys(localStorage).filter(k => k.startsWith(CLAVE)).forEach(k => localStorage.removeItem(k)) } catch { /* sin almacenamiento */ }
}

/** Set con las secciones que ve. Si la migración no está, null (la app se comporta como antes). */
export async function cargarMisSecciones(email) {
  for (let intento = 0; intento < 3; intento++) {
    if (intento) await new Promise(r => setTimeout(r, 1000 * intento))
    const { data, error } = await supabase.rpc('mis_secciones')
    if (error) { if (/mis_secciones/.test(error.message || '') || error.code === 'PGRST202') return null; continue }
    if (Array.isArray(data) && data.length) {
      try { localStorage.setItem(claveDe(email), JSON.stringify(data)) } catch { /* sin almacenamiento */ }
      return new Set(data)
    }
  }
  return seccionesGuardadas(email)
}

/** Sección a la que pertenece una ruta (para la guardia). null: no se controla. */
export function seccionDeRuta(pathname) {
  const p = pathname.replace(/\/+$/, '') || '/'
  if (/^\/projects\/[^/]+\/proyecciones/.test(p) || p.startsWith('/proyecciones')) return 'proyecciones'
  if (p.startsWith('/proyectos') || p.startsWith('/projects') || p.startsWith('/aditivas')) return 'proyectos'
  if (['/indicadores', '/cobranza', '/comercial', '/finanzas', '/desempeno'].some(r => p.startsWith(r))) return 'indicadores'
  const m = p.match(/^\/([^/?#]+)/)
  return m && SECCIONES_ACCESO.some(([k]) => k === m[1]) ? m[1] : null
}

export async function cargarMatriz() {
  const { data, error } = await supabase.rpc('matriz_accesos')
  if (error) throw error
  return data || []
}
export async function fijarAcceso(email, seccion, ve) {
  const { error } = await supabase.rpc('fijar_acceso', { p_email: email, p_seccion: seccion, p_ve: ve })
  if (error) throw error
}
