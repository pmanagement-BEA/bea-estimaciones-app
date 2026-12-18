// Tope de horas por concepto (dic 2026).
// Tope automático = presupuesto H-H del área (RC-OP-43, horas_presupuesto) repartido según el monto del concepto,
// el mismo cálculo que el desglose de Desempeño (detalleProyecto → hhPres). Horas usadas = Toggl histórico ligado al
// concepto (previas) + lo registrado en Track. El coordinador puede ajustar el tope y liberar horas extra.
// El candado vive en la base (trigger en track_registros): esto solo calcula, guarda y muestra.
import { supabase } from './supabase'
import { claveDe, detalleProyecto } from './desempenoDetalle'

/** Horas por concepto de un proyecto: { [conceptId]: { track, previas, usadas, tope, topeAuto, topeManual, extra, restantes, topado } } o null si falta la migración. */
export async function cargarHorasConceptos(projectId) {
  const { data, error } = await supabase.rpc('horas_por_concepto', { p_project: projectId })
  if (error) return null
  const out = {}
  for (const r of data || []) {
    const track = +r.horas_track || 0, previas = +r.previas || 0
    out[r.concept_id] = {
      track, previas, usadas: track + previas,
      tope: r.tope == null ? null : +r.tope, topeAuto: r.tope_auto == null ? null : +r.tope_auto, topeManual: r.tope_manual == null ? null : +r.tope_manual,
      extra: +r.extra || 0, restantes: r.restantes == null ? null : +r.restantes, topado: !!r.topado,
    }
  }
  return out
}

async function todas(armar) {
  const out = []
  for (let i = 0; ; i += 1000) {
    const { data, error } = await armar().range(i, i + 999)
    if (error) throw error
    out.push(...(data || []))
    if (!data || data.length < 1000) return out
  }
}

/** Datos mínimos para detalleProyecto de un solo proyecto (y los de su misma clave). */
async function datosDelProyecto(project) {
  const clave = claveDe(project.name)
  const [proj, presupuesto] = await Promise.all([
    clave ? supabase.from('projects').select('*, disciplines (*, concepts(*)), estimations (*, estimation_items(*))').ilike('name', `${clave}%`)
      : supabase.from('projects').select('*, disciplines (*, concepts(*)), estimations (*, estimation_items(*))').eq('id', project.id),
    supabase.from('horas_presupuesto').select('codigo, area, presupuesto_hh, base_hh, base_mes').eq('codigo', clave),
  ])
  if (proj.error) throw proj.error
  const projects = proj.data || []
  const ids = projects.map(p => p.id)
  const tpsRes = await supabase.from('track_proyectos').select('*').or([clave && `clave.eq.${clave}`, ids.length && `project_id.in.(${ids.join(',')})`].filter(Boolean).join(','))
  const tps = tpsRes.data || []
  const tpIds = tps.map(t => t.id)
  const [historicoAct, overrides] = await Promise.all([
    tpIds.length ? todas(() => supabase.from('track_historico_act').select('mes, actividad_id, email, segundos, track_actividades!inner(proyecto_id, nombre)').in('track_actividades.proyecto_id', tpIds)).catch(() => []) : [],
    ids.length ? todas(() => supabase.from('track_actividad_concepto').select('*').in('project_id', ids)).catch(() => []) : [],
  ])
  return { mes: new Date().toISOString().slice(0, 7), projects, tps, historico: [], registros: [], directorio: [], presupuesto: presupuesto.data || [], historicoAct, overrides }
}

/** Tope automático y horas previas de Toggl por concepto de un proyecto: [{ concept_id, tope_auto, previas_hh }]. */
export async function calcularTopesAuto(project) {
  const datos = await datosDelProyecto(project)
  const det = detalleProyecto(datos, { projectId: project.id })
  return det.conceptos.filter(c => c.hhPres > 0 || c.horasToggl > 0).map(c => ({
    concept_id: c.id,
    tope_auto: c.hhPres > 0 ? Math.round(c.hhPres * 10) / 10 : null,
    previas_hh: Math.round((c.horasToggl || 0) * 10) / 10,
  }))
}

/**
 * Recalcula y guarda los topes automáticos de un proyecto. Solo quien ve todas las horas (coordinación, PMO) tiene
 * el histórico completo de Toggl: para los demás no se guarda nada (se quedan los que ya estén).
 */
export async function sincronizarTopes(project) {
  const { data: veTodo } = await supabase.rpc('ve_todo_track')
  const { data: coord } = await supabase.rpc('es_coordinador_de', { p_project: project.id })
  if (!veTodo && !coord) return false
  const filas = await calcularTopesAuto(project)
  if (!filas.length) return false
  const { error } = await supabase.rpc('guardar_topes_auto', { p_project: project.id, p_filas: filas })
  return !error
}

export async function esCoordinadorDe(projectId) {
  const { data, error } = await supabase.rpc('es_coordinador_de', { p_project: projectId })
  return !error && !!data
}

export async function ajustarTope(conceptId, tope, motivo) {
  const { error } = await supabase.rpc('ajustar_tope', { p_concept: conceptId, p_tope: tope === '' || tope == null ? null : +tope, p_motivo: motivo })
  if (error) throw error
}

export async function liberarConcepto(conceptId, horas, motivo) {
  const { error } = await supabase.rpc('liberar_concepto', { p_concept: conceptId, p_horas: +horas, p_motivo: motivo })
  if (error) throw error
}

/** Semáforo: ok (menos de 80 %), medio (80–99 %), mal (topado). */
export function semaforo(h) {
  if (!h || h.tope == null || !(h.tope > 0)) return ''
  const r = h.usadas / h.tope
  return h.topado || r >= 1 ? 'mal' : r >= 0.8 ? 'medio' : 'ok'
}
export const fmtH = n => (n == null ? '—' : `${Math.round(n * 10) / 10} h`)

// ── Modo del candado y solicitudes de horas extra ──
// 'aviso': el concepto topado se marca pero deja registrar (queda constancia); 'bloqueo': no deja hasta que se aprueben horas.

export async function modoCandado() {
  const { data, error } = await supabase.from('app_config').select('valor, actualizado_por, actualizado_en').eq('clave', 'candado_horas').maybeSingle()
  return error ? null : data || { valor: 'bloqueo' }
}
export async function cambiarModoCandado(modo) {
  const { error } = await supabase.rpc('modo_candado', { p_modo: modo })
  if (error) throw error
}

export const ESTADOS_SOLICITUD = { pendiente: 'Pendiente', aprobada: 'Aprobada', rechazada: 'Rechazada', cancelada: 'Cancelada' }

export async function solicitarHoras(conceptId, horas, motivo) {
  const { data, error } = await supabase.rpc('solicitar_horas', { p_concept: conceptId, p_horas: +horas, p_motivo: motivo })
  if (error) throw error
  return data
}
export async function resolverSolicitud(id, aprobar, horas, comentario) {
  const { error } = await supabase.rpc('resolver_solicitud_horas', { p_id: id, p_aprobar: aprobar, p_horas: horas === '' || horas == null ? null : +horas, p_comentario: comentario || '' })
  if (error) throw error
}
export async function cancelarSolicitud(id) {
  const { error } = await supabase.rpc('cancelar_solicitud_horas', { p_id: id })
  if (error) throw error
}

/** Solicitudes visibles (mías, las que apruebo, o todas si veo Indicadores) con su concepto y proyecto. null si falta la migración. */
export async function cargarSolicitudes() {
  const { data, error } = await supabase.from('solicitudes_horas')
    .select('*, concepts(key, description), projects(name)').order('creado_en', { ascending: false }).limit(500)
  if (error) return null
  return data || []
}
/** Mi solicitud pendiente de un concepto (para Track). */
export async function miPendiente(conceptId, email) {
  const { data, error } = await supabase.from('solicitudes_horas').select('*').eq('concept_id', conceptId).eq('solicitante', email).eq('estado', 'pendiente').maybeSingle()
  return error ? null : data
}
/** ¿Apruebo esta solicitud? */
export async function apruebaHoras(projectId, solicitante) {
  const { data, error } = await supabase.rpc('aprueba_horas', { p_project: projectId, p_solicitante: solicitante })
  return !error && !!data
}
/** Para la campana: solicitudes pendientes que me toca aprobar. */
export async function solicitudesPorAprobar(email) {
  const { data, error } = await supabase.from('solicitudes_horas').select('id, project_id, solicitante').eq('estado', 'pendiente').neq('solicitante', email)
  if (error || !data?.length) return 0
  const r = await Promise.all(data.map(s => apruebaHoras(s.project_id, s.solicitante)))
  return r.filter(Boolean).length
}

// ── Avisos de horas sobre el tope (modo aviso) ──
// Antes de registrar en un concepto topado, quien no es su coordinador escribe por qué; el coordinador recibe el aviso.

export async function estadoTope(conceptId) {
  const { data, error } = await supabase.rpc('estado_tope', { p_concept: conceptId })
  return error ? null : data
}
export async function avisarSobreTope(conceptId, mensaje) {
  const { data, error } = await supabase.rpc('avisar_sobre_tope', { p_concept: conceptId, p_mensaje: mensaje })
  if (error) throw error
  return data
}
export async function enteradoSobreTope(id, respuesta) {
  const { error } = await supabase.rpc('enterado_sobre_tope', { p_id: id, p_respuesta: respuesta || null })
  if (error) throw error
}
/** Avisos visibles (míos, los de mi gente como coordinador, o todos si veo Indicadores). null si falta la migración. */
export async function cargarAvisosSobreTope() {
  const { data, error } = await supabase.from('avisos_sobre_tope')
    .select('*, concepts(key, description), projects(name)').order('creado_en', { ascending: false }).limit(500)
  if (error) return null
  return data || []
}
/** Para la campana: avisos sin marcar como enterado que me toca ver como coordinador. */
export async function avisosSobreTopePorVer(email) {
  const { data, error } = await supabase.from('avisos_sobre_tope').select('id, project_id, email').is('visto_en', null).neq('email', email)
  if (error || !data?.length) return 0
  const r = await Promise.all(data.map(a => apruebaHoras(a.project_id, a.email)))
  return r.filter(Boolean).length
}

/**
 * Revisión antes de registrar horas en un concepto. true = adelante; false = la persona canceló.
 * En modo aviso, si el concepto ya llegó a su tope (y no eres su coordinador ni avisaste hoy), pide el mensaje obligatorio.
 * En modo bloqueo no pregunta: la base rechaza el registro y se piden horas desde “Pedir más horas”.
 */
export async function revisarSobreTope(conceptId) {
  if (!conceptId) return true
  const e = await estadoTope(conceptId)
  if (!e) return true
  const pct = e.pct != null ? +e.pct : e.tope > 0 ? (+e.usadas / +e.tope) * 100 : null
  // Al pasar el 80 %: motivo de la lista una vez por concepto y mes (si ya corrió la migración que lo guarda)
  const pideMotivo = 'motivo_mes' in e && pct != null && pct >= 80 && !e.motivo_mes && !(e.topado && e.modo === 'bloqueo')
  // En su tope (modo aviso): mensaje obligatorio que le llega al coordinador, una vez al día
  const pideAviso = e.topado && !e.coordinador && !e.avisado_hoy && e.modo !== 'bloqueo'
  if (!pideMotivo && !pideAviso) return true
  return new Promise(resolve => window.dispatchEvent(new CustomEvent('bea:sobretope', { detail: { conceptId, estado: { ...e, pct }, resolve, pideMotivo, pideAviso } })))
}

// ── Motivos de horas sobre el 80 % del tope (para estadística) ──
export const MOTIVOS_HORAS = [
  'Cambios o alcance adicional pedido por el cliente',
  'Retrabajo por comentarios del cliente o del revisor (GBCI, USGBC, IFI)',
  'Información incompleta o tardía del cliente o contratista',
  'Más reuniones, visitas o llamadas de las previstas',
  'El proyecto o la obra se alargó (más meses de seguimiento)',
  'Pruebas o visitas repetidas por fallas en sitio',
  'Mayor complejidad técnica de la estimada',
  'Horas de la propuesta subestimadas',
  'Personal nuevo o curva de aprendizaje',
  'Cambio de responsable o coordinación interna',
  'Problemas con software o plataformas (LEED Online, modelación)',
  'Otro (explica)',
]
export async function registrarMotivoHoras(conceptId, motivo, comentario) {
  const { error } = await supabase.rpc('registrar_motivo_horas', { p_concept: conceptId, p_motivo: motivo, p_comentario: comentario || '' })
  if (error) throw error
}
/** Motivos registrados que puedo ver (míos, de mis proyectos como coordinador o todos si veo todo Track). null si falta la migración. */
export async function cargarMotivosHoras() {
  const { data, error } = await supabase.from('motivos_horas').select('*, concepts(key, description), projects(name)').order('creado_en', { ascending: false }).limit(2000)
  if (error) return null
  return data || []
}
