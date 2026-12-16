// Proyecciones no cobradas (dic 2026): concepto proyectado para un mes que no se estimó (o se estimó menos) en las
// estimaciones Enviadas de ese mes. Quien lo proyectó justifica por qué; su jefe directo se entera en la campana.
// Un mes se revisa a partir del día 10 del mes siguiente (tiempo para enviar la estimación), desde app_config 'no_cobrado_desde'.
import { supabase } from './supabase'
import { estimadoPorConcepto, prepararProyecto, sumarMeses, mesIso } from './proyecciones'

export const DIA_REVISION = 10
const lower = s => String(s || '').toLowerCase().trim()

/** Meses ya revisables: desde 'desde' hasta el último cuyo día 10 del mes siguiente ya pasó. */
export function mesesRevisables(desde, hoy = new Date()) {
  const actual = mesIso(new Date(hoy.toLocaleString('en-US', { timeZone: 'America/Monterrey' })))
  const dia = +new Date(hoy.toLocaleString('en-US', { timeZone: 'America/Monterrey' })).getDate()
  const ultimo = sumarMeses(actual, dia >= DIA_REVISION ? -1 : -2)
  const out = []
  for (let m = desde; m <= ultimo && out.length < 24; m = sumarMeses(m, 1)) out.push(m)
  return out
}

let cache = { t: 0, datos: null }

/**
 * Conceptos proyectados no cobrados de los meses revisables.
 * [{ id, mes, project, projectName, concept, area, proyectado, estimado, faltante, responsables: [email], justificacion }]
 * null si falta la migración.
 */
export async function cargarNoCobrado({ forzar = false } = {}) {
  if (!forzar && cache.datos && Date.now() - cache.t < 5 * 60000) return cache.datos
  const cfg = await supabase.from('app_config').select('valor').eq('clave', 'no_cobrado_desde').maybeSingle()
  if (cfg.error || !cfg.data?.valor) return null
  const meses = mesesRevisables(cfg.data.valor)
  if (!meses.length) { cache = { t: Date.now(), datos: [] }; return [] }
  const { data: proys, error } = await supabase.from('proyecciones')
    .select('id, project_id, mes, area, monto, tbd, concept_id, descripcion, creado_por')
    .in('mes', meses).not('concept_id', 'is', null).gt('monto', 0)
  if (error) return null
  const filas = (proys || []).filter(p => !p.tbd)
  const ids = [...new Set(filas.map(p => p.project_id))]
  if (!ids.length) { cache = { t: Date.now(), datos: [] }; return [] }
  const [projs, miembros, just] = await Promise.all([
    supabase.from('projects').select('*, disciplines (*, concepts(*)), estimations (*, estimation_items(*))').in('id', ids),
    supabase.from('project_members').select('project_id, rol, email').in('project_id', ids),
    supabase.from('proyecciones_justificaciones').select('*').in('proyeccion_id', filas.map(p => p.id)),
  ])
  if (just.error) return null
  const porId = new Map((projs.data || []).map(p => [p.id, p]))
  const estimados = new Map()
  const justPor = new Map((just.data || []).map(j => [j.proyeccion_id, j]))
  const out = []
  for (const p of filas) {
    const proj = porId.get(p.project_id); if (!proj) continue
    if (!estimados.has(proj.id)) { const prep = prepararProyecto(proj); estimados.set(proj.id, { prep, est: estimadoPorConcepto(proj, prep.disciplines, prep.estimations) }) }
    const { prep, est } = estimados.get(proj.id)
    const estimado = est[p.mes]?.[p.concept_id] || 0
    const faltante = Number(p.monto) - estimado
    if (faltante <= 0.5) continue
    let concept = null
    for (const d of prep.disciplines) { concept = (d.concepts || []).find(c => c.id === p.concept_id); if (concept) break }
    // Responsable: quien la proyectó; si vino del Excel, los líderes del proyecto
    const responsables = lower(p.creado_por).includes('@') ? [lower(p.creado_por)]
      : (miembros.data || []).filter(m => m.project_id === proj.id && m.rol === 'lider').map(m => lower(m.email))
    out.push({
      id: p.id, mes: p.mes, project: proj, projectName: proj.name, concept, area: p.area,
      proyectado: Number(p.monto), estimado, faltante, responsables, creadoPor: p.creado_por, justificacion: justPor.get(p.id) || null,
    })
  }
  out.sort((a, b) => b.mes.localeCompare(a.mes) || a.projectName.localeCompare(b.projectName, 'es', { numeric: true }))
  cache = { t: Date.now(), datos: out }
  return out
}

export async function justificar(item, texto) {
  const fila = {
    proyeccion_id: item.id, project_id: item.project.id, mes: item.mes, concept_id: item.concept?.id || null,
    proyectado: Math.round(item.proyectado * 100) / 100, estimado: Math.round(item.estimado * 100) / 100, justificacion: texto.trim(),
  }
  const { error } = item.justificacion
    ? await supabase.from('proyecciones_justificaciones').update({ justificacion: fila.justificacion, estimado: fila.estimado }).eq('proyeccion_id', item.id)
    : await supabase.from('proyecciones_justificaciones').insert(fila)
  if (error) throw error
  cache = { t: 0, datos: null }
}

/** Para la campana: lo mío sin justificar y lo de mi equipo (jefe directo). */
export async function avisosNoCobrado(email, gente = []) {
  const items = await cargarNoCobrado()
  if (!items) return null
  const equipo = new Set(gente.filter(g => lower(g.jefe_email) === email).map(g => lower(g.email)))
  const mios = items.filter(i => i.responsables.includes(email) && !i.justificacion)
  const deEquipo = items.filter(i => i.responsables.some(r => equipo.has(r)) && !i.responsables.includes(email))
  return { mios: mios.length, equipo: deEquipo.length, equipoSinJustificar: deEquipo.filter(i => !i.justificacion).length }
}
