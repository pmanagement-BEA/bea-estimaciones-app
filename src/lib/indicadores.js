// Indicadores del mes (RC-DI-05). Arma el reporte mensual por área con lo que ya vive en la app
// (lo mismo que usa Desempeño: estimaciones, proyecciones, Track/Toggl, RC-OP-43, directorio) más
// aditivas y ausencias. Lo que todavía no existe en la app se captura a mano en indicadores_mes.
// Solo LEE de las tablas existentes: no modifica nada de Desempeño ni de los demás módulos.
import { supabase } from './supabase'
import { cargarDesempeno, calcularDesempeno, AREAS, diasHabiles } from './desempeno'
import { detalleProyecto, claveDe } from './desempenoDetalle'
import { esIndirecto, duracionMs, mesDe, H } from './track'
import { sumarMeses } from './proyecciones'
import { filasCobranza, resumenCobranza } from './cobranza'
import { cargarComercial, resumenComercial } from './comercial'
import { egresosTotales } from './finanzas'
import { negocio, historico } from './negocio'
import { analisisRC, indice } from './rcop43'
import { resumenPeriodo, rangoDelMes, setCalendarioBea, diaIso } from './checador'
import { cumplimiento } from './reporteChecador'
import { esDireccionGeneral } from './directorio'

const lower = s => String(s || '').toLowerCase().trim()

// ── Carga ───────────────────────────────────────────────────────────────────
export async function cargarIndicadores(mes) {
  const finMes = sumarMeses(mes, 1) + '-01'
  const ant = sumarMeses(mes, -1)
  const inicioAnt = ant + '-01'
  const [datos, aditivas, ausencias, motivos, captura, capturaAnt, envios, indices, comercial, egresos] = await Promise.all([
    cargarDesempeno(mes),
    supabase.from('aditivas').select('id, project_id, number, status, fecha, fecha_aceptada, fecha_rechazada, asunto, created_at, aditiva_alcances(monto)')
      .then(r => (r.error ? [] : r.data || [])),
    // Ausencias del mes y del anterior (para comparar contra el mes pasado)
    supabase.from('ausencias').select('email, motivo_id, inicio, fin, dias, estado').eq('estado', 'aprobada').lt('inicio', finMes).gte('fin', inicioAnt)
      .then(r => (r.error ? [] : r.data || [])),
    supabase.from('ausencia_motivos').select('id, nombre').then(r => (r.error ? [] : r.data || [])),
    cargarCaptura(mes),
    cargarCaptura(ant),
    cargarEnvios(mes),
    // Índices por proyecto guardados al enviar cada mes (para el top 10 mes a mes)
    supabase.from('indicadores_mes').select('mes, clave, valor').like('clave', 'idx:%').gte('mes', sumarMeses(mes, -5)).lte('mes', mes)
      .then(r => (r.error ? [] : r.data || [])),
    cargarComercial().catch(() => ({ sinTablas: true, oportunidades: [], seguimientos: [] })),
    egresosTotales(sumarMeses(mes, -11), mes),
  ])
  // Checador del mes (cumplimiento para RH); si la migración no está o no hay permiso, sin dato
  const checador = await supabase.rpc('checador_del_mes', { p_mes: mes }).then(r => (r.error ? null : r.data)).catch(() => null)
  // Nombres de las actividades registradas en Track en el mes y el anterior (para el desglose de horas indirectas)
  const ids = [...new Set(datos.registros.filter(r => (mesDe(r) === mes || mesDe(r) === ant) && r.actividad_id).map(r => r.actividad_id))]
  let actividades = {}
  if (ids.length) {
    const { data } = await supabase.from('track_actividades').select('id, nombre').in('id', ids)
    actividades = Object.fromEntries((data || []).map(a => [String(a.id), a.nombre]))
  }
  return { mes, datos, aditivas, ausencias, motivos, captura, capturaAnt, envios, indices, actividades, comercial, egresos, checador }
}

/** Lo capturado a mano en el mes: { clave: { valor, texto, actualizado_por, updated_at } }. Si la tabla aún no existe, vacío. */
export async function cargarCaptura(mes) {
  const { data, error } = await supabase.from('indicadores_mes').select('*').eq('mes', mes)
  if (error) return { _sinTabla: /indicadores_mes/.test(error.message || '') || error.code === '42P01' }
  return Object.fromEntries((data || []).map(r => [r.clave, r]))
}

export async function guardarCaptura(mes, clave, { valor = null, texto = '' }) {
  return guardarItem(mes, clave, { valor: valor === '' || Number.isNaN(valor) ? null : valor, texto: texto || '' })
}

/**
 * Guarda un dato de la captura (valor, texto, palomita, comentario, fecha límite) sin pisar lo demás.
 * Si queda todo vacío, se borra la fila.
 */
let fila_ = Promise.resolve()
export function guardarItem(mes, clave, cambios) {
  // En fila: dos guardados seguidos (valor y comentario al cambiar de campo) no se pisan
  const p = fila_.then(() => guardarItemYa(mes, clave, cambios))
  fila_ = p.catch(() => {})
  return p
}
async function guardarItemYa(mes, clave, cambios) {
  const limpio = { ...cambios }
  if (limpio.valor === '' || Number.isNaN(limpio.valor)) limpio.valor = null
  // El upsert solo toca las columnas que vienen; lo demás de la fila se queda como estaba
  const { data, error } = await supabase.from('indicadores_mes').upsert({ mes, clave, ...limpio }, { onConflict: 'mes,clave' }).select().single()
  if (error) throw error
  const vacio = data.valor == null && !String(data.texto || '').trim() && !data.listo && !String(data.comentario || '').trim() && !data.fecha_limite
  if (vacio) {
    const { error: e2 } = await supabase.from('indicadores_mes').delete().eq('mes', mes).eq('clave', clave)
    if (e2) throw e2
    return null
  }
  return data
}

/** Estado del envío de cada área en el mes: { area: { estado, enviado_por, enviado_at } }. */
export async function cargarEnvios(mes) {
  const { data, error } = await supabase.from('indicadores_envio').select('*').eq('mes', mes)
  if (error) return { _sinTabla: true }
  return Object.fromEntries((data || []).map(r => [r.area, r]))
}
export async function guardarEnvio(mes, area, estado) {
  const { data, error } = await supabase.from('indicadores_envio').upsert({ mes, area, estado }, { onConflict: 'mes,area' }).select().single()
  if (error) throw error
  return data
}

// ── Catálogo ────────────────────────────────────────────────────────────────
// sentido: 'mayor' (más es mejor) · 'menor' (menos es mejor) · null (solo informativo)
// tipo: pct · num · dinero · horas · sino · texto
export const SECCIONES_IND = [
  { id: 'negocio', nombre: 'Desempeño General', responsable: 'Dirección' },
  { id: 'calidad', nombre: 'Sistema de Calidad y ASG', responsable: 'Calidad' },
  { id: 'comercial', nombre: 'Comercial', responsable: 'Comercial' },
  { id: 'admin', nombre: 'Administración y Finanzas', responsable: 'Administración y Finanzas' },
  { id: 'cv', nombre: 'Consultoría en Edificación Sustentable', responsable: 'Coordinación de Consultoría', area: 'Consultoría', sufijo: 'CV' },
  { id: 'cx', nombre: 'Commissioning', responsable: 'Coordinación de Commissioning', area: 'Commissioning', sufijo: 'CX' },
  { id: 'me', nombre: 'Modelación Energética', responsable: 'Coordinación de Modelación', area: 'Modelación', sufijo: 'ME' },
  { id: 'rh', nombre: 'Recursos Humanos', responsable: 'Recursos Humanos' },
  { id: 'com', nombre: 'Comunicación e Imagen', responsable: 'Comunicación' },
]

// Indicadores que se siguen capturando a mano (por ahora). meta por omisión del reporte de nov 2026.
const MANUALES = {
  calidad: [
    { id: 'cal-mejora', nombre: 'Cumplimiento de proyectos de mejora', tipo: 'pct', meta: 100, sentido: 'mayor', frecuencia: 'Mensual' },
    { id: 'cal-capacitacion', nombre: 'Capacitación efectiva en calidad', tipo: 'pct', meta: 100, sentido: 'mayor', frecuencia: 'Anual' },
    { id: 'cal-quejas', nombre: 'Quejas o no conformidades recibidas del cliente', tipo: 'num', meta: 0, sentido: 'menor', frecuencia: 'Semestral' },
    { id: 'cal-cancelados', nombre: 'Proyectos cancelados por insatisfacción del cliente', tipo: 'num', meta: 0, sentido: 'menor', frecuencia: 'Semestral' },
    { id: 'cal-satisf-interno', nombre: 'Respuestas "Excelente" o "Bueno" — satisfacción del cliente interno', tipo: 'pct', meta: 90, sentido: 'mayor', frecuencia: 'Semestral' },
    { id: 'cal-ecel', nombre: 'Cumplimiento de propuestas de mejora de la encuesta eCEL', tipo: 'pct', meta: 90, sentido: 'mayor', frecuencia: 'Semestral' },
  ],
  comercial: [
    { id: 'com-meta-mensual', nombre: 'Meta de venta del mes', tipo: 'dinero', esMeta: true },
    { id: 'com-oport-num', nombre: 'Oportunidades generadas (número)', tipo: 'num' },
    { id: 'com-oport-monto', nombre: 'Oportunidades generadas (monto cotizado)', tipo: 'dinero' },
    { id: 'com-tkt-cotizados', nombre: 'Tickets cotizados', tipo: 'num' },
    { id: 'com-tkt-ganados', nombre: 'Tickets ganados', tipo: 'num' },
    { id: 'com-abiertas', nombre: 'Oportunidades abiertas (pipeline)', tipo: 'num' },
    { id: 'com-abiertas-monto', nombre: 'Monto de oportunidades abiertas', tipo: 'dinero' },
    { id: 'com-seguimientos', nombre: 'Seguimientos realizados', tipo: 'num' },
    { id: 'com-perdidas-monto', nombre: 'Propuestas cerradas sin ganar (monto)', tipo: 'dinero' },
  ],
  admin: [
    { id: 'adm-ingreso-real', nombre: 'Ingreso real cobrado en el mes', tipo: 'dinero' },
    { id: 'adm-egresos', nombre: 'Egresos del mes', tipo: 'dinero' },
    { id: 'adm-cartera', nombre: 'Cartera total', tipo: 'dinero' },
    { id: 'adm-cartera-vencida', nombre: 'Cartera vencida', tipo: 'dinero', sentido: 'menor' },
    { id: 'adm-informe-9', nombre: 'Informe a Dirección al 9º día hábil', tipo: 'sino', meta: 1, sentido: 'mayor', frecuencia: 'Mensual' },
    { id: 'adm-fiscal', nombre: 'Obligaciones fiscales y laborales al día', tipo: 'sino', meta: 1, sentido: 'mayor', frecuencia: 'Mensual' },
  ],
  cv: [
    { id: 'cv-kickoff', nombre: 'GTO-A-05 Reuniones internas de kick-off (área comercial y técnica)', tipo: 'pct', meta: 100, sentido: 'mayor', frecuencia: 'Mensual' },
    { id: 'cv-capacitacion', nombre: 'GTO-B-01 Cumplimiento del plan estratégico de capacitación', tipo: 'pct', meta: 100, sentido: 'mayor', frecuencia: 'Semestral' },
    { id: 'cv-mejora', nombre: 'GTO-C-03 Cumplimiento de proyectos de mejora', tipo: 'pct', meta: 90, sentido: 'mayor', frecuencia: 'Trimestral' },
    { id: 'cv-foros', nombre: 'GTO-D-02 Participación en foros o congresos (acumulado)', tipo: 'num', meta: 5, sentido: 'mayor', frecuencia: 'Anual' },
    { id: 'cv-satisf-cliente', nombre: 'GTO-E-01 Calificación "Bueno" o "Excelente" del cliente', tipo: 'pct', meta: 85, sentido: 'mayor', frecuencia: 'Semestral' },
  ],
  cx: [
    { id: 'cx-kickoff', nombre: 'Reuniones internas de kick-off', tipo: 'pct', meta: 100, sentido: 'mayor', frecuencia: 'Mensual' },
    { id: 'cx-correctivas', nombre: 'Cierre efectivo de acciones correctivas', tipo: 'pct', meta: 100, sentido: 'mayor', frecuencia: 'Trimestral' },
    { id: 'cx-mejora', nombre: 'Cumplimiento de acciones de mejora', tipo: 'pct', meta: 90, sentido: 'mayor', frecuencia: 'Trimestral' },
    { id: 'cx-capacitacion', nombre: 'B01 Cumplimiento del plan de capacitación', tipo: 'pct', meta: 80, sentido: 'mayor', frecuencia: 'Semestral' },
  ],
  me: [
    { id: 'me-capacitacion', nombre: 'GTO-B-01-ME Cumplimiento del plan de capacitación', tipo: 'pct', meta: 80, sentido: 'mayor', frecuencia: 'Semestral' },
    { id: 'me-articulos', nombre: 'GTO-D-01 Publicación de artículos (acumulado)', tipo: 'num', meta: 2, sentido: 'mayor', frecuencia: 'Anual' },
    { id: 'me-satisf-interno', nombre: 'GTO-E-03 Satisfacción del cliente interno', tipo: 'pct', meta: 85, sentido: 'mayor', frecuencia: 'Semestral' },
  ],
  rh: [
    { id: 'rh-ingresos', nombre: 'Ingresos de personal en el mes', tipo: 'num' },
    { id: 'rh-bajas', nombre: 'Bajas de personal en el mes', tipo: 'num', sentido: 'menor' },
  ],
  com: [
    { id: 'com-web', nombre: 'Visitantes a la página web', tipo: 'num' },
    { id: 'com-aperturas', nombre: 'Aperturas de boletines', tipo: 'num' },
    { id: 'com-alcance', nombre: 'Personas alcanzadas en redes', tipo: 'num' },
    { id: 'com-seguidores', nombre: 'Seguidores nuevos', tipo: 'num' },
    { id: 'com-ponencias', nombre: 'Ponencias en el mes', tipo: 'num' },
    { id: 'com-gasto', nombre: 'Gasto en medios (Google Ads, Mailchimp, web)', tipo: 'dinero' },
  ],
}

// Metas por omisión de los indicadores automáticos (las del reporte de nov 2026; se pueden ajustar por mes)
const METAS = {
  'cv-a01': 95, 'cv-a02': 95, 'cv-a04': 100, 'cv-a05': 5,
  'cx-a01': 100, 'cx-a02': 95, 'cx-a05': 5, 'cx-util': 89,
  'me-a01': 100, 'me-a02': 95, 'me-a03': 5,
  'cal-a01': 90, 'adm-factura': 100,
}

// ── Utilidades ──────────────────────────────────────────────────────────────
export function tono(valor, meta, sentido) {
  if (valor == null || meta == null || !sentido || Number.isNaN(valor)) return ''
  if (sentido === 'mayor') return valor >= meta ? 'ok' : valor >= meta * 0.9 ? 'medio' : 'mal'
  if (meta === 0) return valor <= 0 ? 'ok' : 'mal'
  return valor <= meta ? 'ok' : valor <= meta * 1.5 ? 'medio' : 'mal'
}
const trimestreDe = mes => Math.floor((+mes.slice(5) - 1) / 3)
const mxn = o => (o?.MXN || 0)
const enRango = (f, desde, hasta) => !!f && String(f).slice(0, 7) >= desde && String(f).slice(0, 7) <= hasta
const montoAditiva = a => (a.aditiva_alcances || []).reduce((s, x) => s + (+x.monto || 0), 0)

/** Índice RC-OP-43 por clave de proyecto y área (lo mismo que el desglose de Desempeño, sin cambiarlo). */
export function indicesPorClave(datos) {
  const { projects, tps, presupuesto = [] } = datos
  const claves = [...new Set(presupuesto.map(x => x.codigo))]
  const filas = []
  for (const clave of claves) {
    const deLaClave = projects.filter(p => claveDe(p.name) === clave)
    // Solo proyectos vivos (activos o pausados); un portafolio cuenta si alguno sigue activo
    const vivo = deLaClave.some(p => p.status === 'Activo')
    if (!vivo) continue
    const p = deLaClave.find(x => x.status === 'Activo') || deLaClave[0]
    const tp = tps.find(t => claveDe(t.nombre) === clave)
    const d = detalleProyecto(datos, p ? { projectId: p.id } : { tpId: tp?.id })
    for (const a of d.areas) {
      if (a.desviacion == null || !(a.presupuestoHH > 0) || !(a.hh > 0)) continue
      filas.push({ clave, titulo: deLaClave.length > 1 ? `${clave} · portafolio (${deLaClave.length})` : (p?.name || d.titulo), area: a.area, desviacion: a.desviacion, avance: a.avance, consumo: a.consumo, hh: a.hh, presupuestoHH: a.presupuestoHH, contratado: a.contratado, cobrado: a.cobrado, projectId: p?.id })
    }
  }
  return filas
}

/** Índice global = horas ganadas ÷ horas reales = Σ(avance × H-H presupuesto) ÷ Σ(H-H reales). */
export function indiceGlobal(filas) {
  const ganado = filas.reduce((s, f) => s + (f.avance || 0) * f.presupuestoHH, 0)
  const real = filas.reduce((s, f) => s + f.hh, 0)
  return real > 0 ? ganado / real * 100 : null
}

/** Horas indirectas del mes de la gente de un área, por actividad (Toggl histórico + Track). */
function indirectasPorActividad(datos, actividades, gente) {
  const { mes, historicoAct = [], registros, tps } = datos
  const tpPorId = new Map(tps.map(t => [String(t.id), t]))
  const emails = new Set(gente.map(g => lower(g.email)).filter(Boolean))
  const out = {}
  const sumar = (nombre, h) => { if (h > 0) out[nombre] = (out[nombre] || 0) + h }
  for (const r of historicoAct) {
    if (r.mes !== mes || !emails.has(lower(r.email))) continue
    const tp = tpPorId.get(String(r.track_actividades?.proyecto_id))
    if (!esIndirecto(tp)) continue
    sumar(r.track_actividades?.nombre || tp?.nombre || 'Sin actividad', (+r.segundos || 0) / 3600)
  }
  for (const r of registros) {
    if (mesDe(r) !== mes || !emails.has(lower(r.email))) continue
    const tp = tpPorId.get(String(r.proyecto_id))
    if (!esIndirecto(tp)) continue
    sumar(actividades[String(r.actividad_id)] || (r.descripcion || '').trim() || tp?.nombre || 'Sin actividad', duracionMs(r) / H)
  }
  return Object.entries(out).map(([nombre, h]) => ({ nombre, h })).sort((a, b) => b.h - a.h)
}

// ── Cálculo ─────────────────────────────────────────────────────────────────
/**
 * Devuelve { r, secciones: [{ ...seccion, indicadores: [...] }], resumen }
 * Cada indicador: { id, codigo, nombre, fuente: 'auto'|'manual', tipo, valor, meta, sentido, tono, frecuencia, nota, detalle }
 */
export function calcularIndicadores({ mes, datos, aditivas, ausencias: ausenciasTodas = [], motivos, captura, actividades, comercial = { oportunidades: [], seguimientos: [] }, egresos = [], checador = null }, hoy = new Date()) {
  const finMesIso = sumarMeses(mes, 1) + '-01'
  const ausencias = ausenciasTodas.filter(a => String(a.inicio) < finMesIso && String(a.fin) >= mes + '-01')
  const r = calcularDesempeno(datos, hoy)
  const neg = negocio(r)
  const filasCob = filasCobranza(datos.projects, hoy)
  const cob = resumenCobranza(filasCob, mes, hoy)
  const com = resumenComercial(comercial, mes, hoy)
  const egresoMes = egresos.find(e => e.mes === mes)
  const cap = captura || {}
  const metaDe = (id, def) => (cap['meta:' + id]?.valor != null ? +cap['meta:' + id].valor : def)
  const año = mes.slice(0, 4)
  const q = trimestreDe(mes)
  const mesesAño = r.tendencia.filter(t => t.mes.slice(0, 4) === año && t.mes <= mes)
  const mesesQ = mesesAño.filter(t => trimestreDe(t.mes) === q)
  const sumaT = (lista, k) => lista.reduce((s, t) => s + mxn(t[k]), 0)

  const auto = (id, codigo, nombre, valor, { tipo = 'pct', sentido = 'mayor', meta, frecuencia = 'Mensual', nota = '', detalle = null, serie = null, unidad = '', acumulado = false } = {}) => {
    const m = cap['meta:' + id]?.valor != null ? +cap['meta:' + id].valor : meta === undefined ? (METAS[id] ?? null) : meta
    const c = cap['nota:' + id]
    return { id, codigo, nombre, fuente: 'auto', tipo, unidad, acumulado, valor, meta: m, sentido, tono: tono(valor, m, sentido), frecuencia, nota, detalle, ref: serie ? historico(serie, mes) : null, serie, capturado: c || null }
  }
  const manual = (def) => {
    const c = cap[def.id]
    const valor = def.tipo === 'sino' ? (c ? (lower(c.texto) === 'sí' || lower(c.texto) === 'si' ? 1 : lower(c.texto) === 'no' ? 0 : null) : null) : (c?.valor != null ? +c.valor : null)
    const m = def.esMeta ? null : metaDe(def.id, def.meta ?? null)
    return { ...def, codigo: def.codigo || '', fuente: 'manual', unidad: def.unidad || '', valor, texto: c?.texto || '', meta: m, tono: tono(valor, m, def.sentido), capturado: c || null }
  }

  // RC-OP-43 por proyecto y área
  const rc = indicesPorClave(datos)
  const rcx = analisisRC(datos, r)

  // Aditivas del año (gestiones que salieron del borrador)
  const delAño = aditivas.filter(a => a.status !== 'Borrador' && enRango(a.fecha || a.created_at, año + '-01', mes))
  const aceptadas = delAño.filter(a => a.status === 'Aceptada')
  const aceptadasMes = aditivas.filter(a => a.status === 'Aceptada' && String(a.fecha_aceptada || '').slice(0, 7) === mes)
  const negociacion = aditivas.filter(a => a.status === 'Negociacion' || a.status === 'Enviada')
  const nombreProy = Object.fromEntries(datos.projects.map(p => [p.id, p.name]))
  const indAditivas = delAño.length ? aceptadas.length / delAño.length * 100 : null
  const detalleAditivas = {
    tipo: 'tabla', columnas: ['Proyecto', 'Aditiva', 'Estatus', 'Monto'],
    filas: [...delAño].sort((a, b) => String(b.fecha || b.created_at).localeCompare(String(a.fecha || a.created_at)))
      .map(a => [nombreProy[a.project_id] || '—', `#${String(a.number).padStart(3, '0')} ${a.asunto || ''}`.trim(), a.status === 'Negociacion' ? 'En negociación' : a.status, { dinero: montoAditiva(a) }]),
    pie: `Aceptadas en el mes: ${aceptadasMes.length} · en negociación o enviadas: ${negociacion.length}`,
    totales: { aceptadoMes: aceptadasMes.reduce((s, a) => s + montoAditiva(a), 0), aceptadoAño: aceptadas.reduce((s, a) => s + montoAditiva(a), 0), negociacion: negociacion.reduce((s, a) => s + montoAditiva(a), 0) },
  }

  // Venta: proyectos con fecha de firma en el año; si no tienen, los dados de alta en la app (aproximado)
  const fechaVenta = x => (x.p.fecha_firma ? String(x.p.fecha_firma).slice(0, 10) : (x.p.origen_datos || 'app') === 'app' ? String(x.p.created_at || '').slice(0, 10) : '')
  const nuevos = r.todos.filter(x => x.p.status !== 'Cancelado' && fechaVenta(x).slice(0, 4) === año && fechaVenta(x).slice(0, 7) <= mes)
  const nuevosMes = nuevos.filter(x => fechaVenta(x).slice(0, 7) === mes)
  const sinFirma = nuevos.filter(x => !x.p.fecha_firma).length
  const montoVenta = x => (x.p.monto_contrato != null && x.p.monto_contrato !== '' ? +x.p.monto_contrato : x.conDescuento)
  const contratado = lista => lista.reduce((s, x) => s + (x.moneda === 'MXN' ? montoVenta(x) : 0), 0)

  // ── Técnico por área
  const tecnica = sec => {
    const a = r.areas.find(x => x.area === sec.area)
    const filas = rc.filter(f => f.area === sec.area)
    const pre = sec.id
    const idx = indiceGlobal(filas)
    const top = [...filas].sort((x, y) => y.contratado - x.contratado).slice(0, 10)
    const fila = f => [f.titulo, { pct: f.avance * 100 }, { pct: f.consumo * 100 }, { indice: f.desviacion * 100 }]
    const pctInd = a && a.horas > 0 ? a.indirectas / a.horas * 100 : null
    const codigoInd = sec.id === 'me' ? 'GTO-A-03-ME' : `GTO-A-05-${sec.sufijo}`
    const delArea = r.personas.filter(g => g.area === sec.area)
    const serieInd = r.meses.map(m => { const h = delArea.reduce((t, g) => t + (g.meses[m]?.total || 0), 0), i = delArea.reduce((t, g) => t + (g.meses[m]?.indirectas || 0), 0); return { mes: m, valor: h > 0 ? i / h * 100 : null } })
    const serieUtil = r.meses.map(m => { const gs = delArea.filter(g => g.activo || (g.meses[m]?.total || 0) > 0); const c = gs.length * diasHabiles(m) * 8; const h = gs.reduce((t, g) => t + (g.meses[m]?.total || 0), 0); return { mes: m, valor: c > 0 && h > 0 ? h / c * 100 : null } })
    const serieEst = r.meses.map(m => { let pr = 0, es = 0; for (const x of r.proyectos) if (x.moneda === 'MXN') { pr += x.proyectadoMeses[m]?.[sec.area] || 0; es += x.cobradoMeses[m]?.[sec.area] || 0 } return { mes: m, valor: pr > 0 ? es / pr * 100 : null } })
    const lista = [
      auto(`${pre}-a01`, `GTO-A-01-${sec.sufijo}`, 'Índice de desempeño del trabajo ejecutado (avance ÷ horas consumidas del presupuesto)', idx, {
        nota: `${filas.length} proyectos activos con presupuesto H-H · ${filas.filter(f => f.desviacion >= 1).length} con índice ≥ 1 · ${filas.filter(f => f.desviacion < 1).length} con índice < 1`,
        detalle: filas.length ? {
          tipo: 'grupos', grupos: [
            { titulo: 'Top 10 por monto contratado', columnas: ['Proyecto', 'Avance', 'Horas consumidas', 'Índice'], filas: top.map(fila) },
            { titulo: 'Con índice < 1 (se están pasando de horas)', columnas: ['Proyecto', 'Avance', 'Horas consumidas', 'Índice'], filas: filas.filter(f => f.desviacion < 1).sort((x, y) => x.desviacion - y.desviacion).map(fila) },
            { titulo: 'Con índice ≥ 1', columnas: ['Proyecto', 'Avance', 'Horas consumidas', 'Índice'], filas: filas.filter(f => f.desviacion >= 1).sort((x, y) => y.desviacion - x.desviacion).map(fila) },
          ],
        } : null,
      }),
      auto(`${pre}-a02`, `GTO-A-02-${sec.sufijo}`, 'Índice de estimación proyectada (estimado del mes ÷ proyectado del mes)', a?.cumplimiento ?? null, {
        nota: a ? `Proyectado ${fmt(mxn(a.proyectado))} · estimado ${fmt(mxn(a.cobrado))}` : '', serie: serieEst,
      }),
      auto(sec.id === 'me' ? 'me-a03' : `${pre}-a05`, codigoInd, 'Índice de horas-hombre indirectas', pctInd, {
        sentido: 'menor',
        nota: a ? `${num1(a.indirectas)} h indirectas de ${num1(a.horas)} h registradas` : '', serie: serieInd,
        detalle: a ? { tipo: 'tabla', columnas: ['Actividad', 'Horas', '% del total'], filas: indirectasPorActividad(datos, actividades, a.personas).map(x => [x.nombre, { horas: x.h }, { pct: a.horas > 0 ? x.h / a.horas * 100 : 0 }]) } : null,
      }),
      auto(`${pre}-util`, sec.id === 'cx' ? 'Balanceo RR. HH.' : 'Utilización', 'Utilización del equipo (horas registradas ÷ capacidad del mes)', a?.utilizacion ?? null, {
        sentido: sec.id === 'cx' ? 'mayor' : null, meta: sec.id === 'cx' ? metaDe('cx-util', METAS['cx-util']) : null,
        nota: `Capacidad = ${r.totales.habiles} días hábiles × 8 h por persona`, serie: serieUtil,
        detalle: a ? { tipo: 'tabla', columnas: ['Persona', 'Horas', 'Indirectas', 'Utilización'], filas: a.personas.filter(g => g.activo || g.horas).map(g => [g.nombre, { horas: g.horas }, { horas: g.indirectas }, { pct: g.utilizacion }]) } : null,
      }),
    ]
    if (sec.id === 'cv') {
      lista.splice(2, 0, auto('cv-a04', 'GTO-A-04-CV', 'Índice de gestión de aditivas (aceptadas ÷ gestionadas en el año)', indAditivas, {
        nota: `${aceptadas.length} de ${delAño.length} aceptadas · aceptado en el año ${fmt(detalleAditivas.totales.aceptadoAño)} · en negociación ${fmt(detalleAditivas.totales.negociacion)}`,
        detalle: detalleAditivas,
      }))
    }
    if (sec.id === 'cx') lista[0].codigo = 'Trabajo ejecutado'
    lista[0].acumulado = true
    // Más indicadores del área, todos con lo que ya vive en la app
    if (a) {
      const gentes = a.personas.filter(g => g.activo || g.horas > 0)
      const capH = gentes.length * r.totales.habiles * 8
      const sinConc = a.personas.reduce((t, g) => t + (g.sinConcepto || 0), 0)
      const pasados = filas.filter(f => f.desviacion < 0.95)
      lista.push(
        auto(`${pre}-horas`, '', 'Horas registradas en el mes', a.horas, { tipo: 'horas', sentido: null, meta: null, nota: `Capacidad del equipo: ${num1(capH)} h (${gentes.length} personas × ${r.totales.habiles} días hábiles × 8 h)` }),
        auto(`${pre}-directas`, '', 'Horas directas a proyectos (% de las horas registradas)', a.horas > 0 ? (a.horas - a.indirectas) / a.horas * 100 : null, { sentido: null, meta: null, nota: `${num1(a.horas - a.indirectas)} h directas` }),
        auto(`${pre}-sinconcepto`, '', 'Registros del mes sin concepto del contrato', sinConc, { tipo: 'num', sentido: 'menor', meta: 0, unidad: 'registros' }),
        auto(`${pre}-estimado`, '', 'Estimado del mes en el área', mxn(a.cobrado), { tipo: 'dinero', sentido: null, meta: null, nota: `Proyectado ${fmt(mxn(a.proyectado))}` }),
        auto(`${pre}-contrato`, '', 'Contrato ya estimado (acumulado ÷ contratado del área)', a.avance, { sentido: null, meta: null, acumulado: true, nota: `${fmt(mxn(a.acumulado))} de ${fmt(mxn(a.contratado))}` }),
        auto(`${pre}-activos`, '', 'Proyectos activos con el área', a.proyectos.length, { tipo: 'num', sentido: null, meta: null, unidad: 'proyectos', acumulado: true }),
        auto(`${pre}-pasados`, '', 'Proyectos con índice de desempeño menor a 95%', pasados.length, {
          tipo: 'num', sentido: 'menor', meta: 0, unidad: 'proyectos', acumulado: true,
          detalle: pasados.length ? { tipo: 'tabla', columnas: ['Proyecto', 'Avance', 'Horas consumidas', 'Índice'], filas: [...pasados].sort((x, y) => x.desviacion - y.desviacion).map(fila) } : null,
        }),
        auto(`${pre}-atrasados`, '', 'Conceptos proyectados en meses pasados sin estimar', a.atrasos.length, {
          tipo: 'num', sentido: 'menor', meta: 0, unidad: 'conceptos',
          detalle: a.atrasos.length ? { tipo: 'tabla', columnas: ['Proyecto', 'Concepto', 'Proyectado para', 'Causa'], filas: a.atrasos.map(x => [x.proyecto?.name || '—', x.concepto ? `${x.concepto.key} ${x.concepto.description || ''}`.trim() : '—', x.mes, x.causa || 'Sin causa capturada']) } : null,
        }),
      )
    }
    // Avance contra horas (RC-OP-43)
    const fx = rcx.filas.filter(f => f.area === sec.area)
    if (fx.length) {
      const h0 = n => Math.round(n)
      const pasaran = fx.filter(f => f.sobre != null && f.sobre > 0.5)
      const brecha = fx.filter(f => f.pctHoras != null && f.pctHoras - f.pctAvance > 10)
      const conMes = fx.filter(f => f.horasMesArea > 0)
      const sinAvance = fx.filter(f => f.horasMesArea > 0.5 && f.avanceMes <= 0)
      const sinHoras = fx.filter(f => f.avanceMes > 0 && f.horasMesArea <= 0)
      const tarde = fx.filter(f => f.fechaContrato && f.fechaProbable && f.fechaProbable > f.fechaContrato)
      const horasM = conMes.reduce((t, f) => t + f.horasMesArea, 0), ganM = conMes.reduce((t, f) => t + f.ganadasMes, 0)
      const fp = f => (f.projectId ? { proyecto: f.projectId, texto: f.titulo } : f.titulo)
      lista.push(
        auto(`${pre}-eac`, '', 'Horas de más al terminar, al ritmo actual (horas reales ÷ avance − presupuesto)', pasaran.reduce((t, f) => t + f.sobre, 0), {
          tipo: 'horas', sentido: 'menor', meta: 0, acumulado: true, nota: `${pasaran.length} de ${fx.filter(f => f.eac != null).length} proyectos con 10% de avance o más se pasarían del presupuesto H-H`,
          detalle: { tipo: 'tabla', columnas: ['Proyecto', 'Presupuesto', 'Horas reales', 'Avance', 'Horas al terminar', 'De más'], filas: [...pasaran].sort((a, b) => b.sobre - a.sobre).map(f => [fp(f), { horas: f.presupuestoHH }, { horas: f.hh }, { pct: f.pctAvance }, { horas: h0(f.eac) }, { horas: h0(f.sobre) }]) },
        }),
        auto(`${pre}-brecha`, '', 'Proyectos que llevan más % de horas que % de avance (más de 10 puntos)', brecha.length, {
          tipo: 'num', sentido: 'menor', meta: 0, unidad: 'proyectos', acumulado: true,
          detalle: brecha.length ? { tipo: 'tabla', columnas: ['Proyecto', '% de horas usadas', '% de avance', 'Diferencia (puntos)'], filas: [...brecha].sort((a, b) => (b.pctHoras - b.pctAvance) - (a.pctHoras - a.pctAvance)).map(f => [fp(f), { pct: f.pctHoras }, { pct: f.pctAvance }, { num: Math.round(f.pctHoras - f.pctAvance) }]) } : null,
        }),
        auto(`${pre}-idxmes`, '', 'Índice del mes (horas ganadas en el mes ÷ horas del mes)', horasM > 0 ? ganM / horasM * 100 : null, {
          meta: 95, nota: `${num1(horasM)} h en el mes · horas por punto de avance, mes contra acumulado, en el desglose`,
          detalle: { tipo: 'tabla', columnas: ['Proyecto', 'Horas del mes', 'Avance del mes', 'Horas por punto (mes)', 'Horas por punto (acumulado)'], filas: [...conMes].sort((a, b) => b.horasMesArea - a.horasMesArea).map(f => [fp(f), { horas: f.horasMesArea }, { pct: f.avanceMes * 100 }, f.hppMes != null ? { horas: f.hppMes } : '—', f.hppHist != null ? { horas: f.hppHist } : '—']) },
        }),
        auto(`${pre}-sinavance`, '', 'Proyectos con horas en el mes y sin avance estimado', sinAvance.length, {
          tipo: 'num', sentido: 'menor', meta: 0, unidad: 'proyectos', nota: 'O no se actualizó el avance o se trabajó sin producir entregables',
          detalle: sinAvance.length ? { tipo: 'tabla', columnas: ['Proyecto', 'Horas del mes', 'Avance acumulado'], filas: sinAvance.map(f => [fp(f), { horas: f.horasMesArea }, { pct: f.pctAvance }]) } : null,
        }),
        auto(`${pre}-sinhoras`, '', 'Proyectos con avance estimado en el mes y sin horas registradas', sinHoras.length, {
          tipo: 'num', sentido: 'menor', meta: 0, unidad: 'proyectos', nota: 'Falta registrar horas en Track',
          detalle: sinHoras.length ? { tipo: 'tabla', columnas: ['Proyecto', 'Avance del mes'], filas: sinHoras.map(f => [fp(f), { pct: f.avanceMes * 100 }]) } : null,
        }),
        auto(`${pre}-cierre`, '', 'Proyectos que al ritmo de los últimos 3 meses terminan después de su fecha de contrato', tarde.length, {
          tipo: 'num', sentido: 'menor', meta: 0, unidad: 'proyectos', acumulado: true,
          detalle: { tipo: 'tabla', columnas: ['Proyecto', 'Avance', 'Avance por mes', 'Fecha probable', 'Fecha de contrato'], filas: fx.filter(f => f.pctAvance < 99.5).sort((a, b) => String(a.fechaProbable || '9999').localeCompare(String(b.fechaProbable || '9999'))).map(f => [fp(f), { pct: f.pctAvance }, { pct: f.ritmo * 100 }, f.fechaProbable || 'sin avance reciente', f.fechaContrato || '—']) },
        }),
      )
    }
    return lista
  }

  // ── RH
  const activos = datos.directorio.filter(d => d.activo !== false)
  const plantilla = [...AREAS, 'Dirección / PMO'].map(a => [a, activos.filter(d => d.area === a).length])
  const motivoNombre = Object.fromEntries(motivos.map(m => [m.id, m.nombre]))
  const porMotivo = {}
  for (const x of ausencias) porMotivo[motivoNombre[x.motivo_id] || 'Otro'] = (porMotivo[motivoNombre[x.motivo_id] || 'Otro'] || 0) + (+x.dias || 0)
  const indirectasTodas = indirectasPorActividad(datos, actividades, r.personas)
  const horasCap = indirectasTodas.filter(x => /cap|capacita/i.test(x.nombre)).reduce((s, x) => s + x.h, 0)

  const secciones = SECCIONES_IND.map(sec => {
    let lista = []
    if (sec.area) lista = tecnica(sec)
    else if (sec.id === 'negocio') {
      lista = [
        auto('neg-backlog', 'Cartera de trabajo', 'Trabajo contratado pendiente, en meses de facturación', neg.backlogMeses, { tipo: 'num', meta: 6, nota: `${fmt(mxn(r.totales.porEstimar))} por estimar ÷ ${fmt(neg.prom3)} de promedio mensual (últimos 3 meses)` }),
        auto('neg-utilizacion', 'Horas cobrables', 'Horas a proyectos ÷ capacidad del equipo operativo', neg.utilizacionFacturable, { meta: 70, serie: neg.series.utilizacionFacturable, nota: `${neg.personasOperativas} personas · referencia de despachos de consultoría: 65–80%` }),
        auto('neg-tarifa', 'Tarifa real', 'Lo cobrado por hora trabajada contra lo cotizado por hora', neg.tarifaRatio, {
          meta: 95, nota: `${fmt(neg.tarifaReal)}/h real contra ${fmt(neg.tarifaCotizada)}/h cotizado (proyectos activos con horas)`,
          detalle: { tipo: 'tabla', columnas: ['Proyecto', '$/h real', '$/h cotizado', 'Real ÷ cotizado'], filas: neg.tarifas.slice(0, 25).map(t => [t.x.p.name, { dinero: t.real }, { dinero: t.cotizada }, { pct: t.ratio }]) },
        }),
        auto('neg-precision', 'Proyección', 'Precisión de las proyecciones (qué tanto se parece lo proyectado a lo estimado)', neg.precision, { meta: 90, serie: neg.series.precision }),
        auto('neg-ingreso-persona', 'Productividad', 'Estimado del mes por persona operativa', neg.ingresoPorPersona, { tipo: 'dinero', sentido: null, meta: null, serie: neg.series.ingresoPorPersona }),
        auto('neg-indirectas', 'Indirectas', 'Horas indirectas de toda la empresa', r.totales.pctIndirectas, { sentido: 'menor', meta: 5, serie: neg.series.indirectas }),
        auto('neg-activos', 'Proyectos', 'Proyectos activos', r.totales.proyectosActivos, { tipo: 'num', sentido: null, meta: null, unidad: 'proyectos', acumulado: true }),
        auto('neg-estimado', 'Estimado', 'Estimado del mes (toda la empresa)', mxn(r.totales.cobrado), { tipo: 'dinero', sentido: null, meta: null, serie: neg.series.estimado, nota: `Proyectado ${fmt(mxn(r.totales.proyectado))}` }),
      ]
      lista[0].unidad = 'meses'; lista[0].acumulado = true; lista[2].acumulado = true
      if (rcx.filas.length) {
        const claves = [...new Set(rcx.filas.map(f => f.clave))]
        const glob = claves.map(c => { const fs = rcx.filas.filter(f => f.clave === c); return { c, titulo: fs[0].titulo, fs, g: indice(fs) } })
        const tipos = [...new Set(rcx.filas.map(f => f.tipo))].map(t => { const fs = rcx.filas.filter(f => f.tipo === t); return { t, n: new Set(fs.map(f => f.clave)).size, g: indice(fs), h: fs.reduce((s, f) => s + f.hh, 0) } }).sort((a, b) => (a.g ?? 0) - (b.g ?? 0))
        const deArea = (fs, a) => { const f = fs.filter(x => x.area === a); return f.length ? { pct: indice(f) } : '—' }
        const sobre = rcx.filas.filter(f => f.sobre > 0.5)
        lista.push(
          auto('neg-desvglobal', 'RC-OP-43', 'Desviación global (horas ganadas ÷ horas reales, ponderada por presupuesto H-H)', indice(rcx.filas), {
            meta: 95, acumulado: true, nota: `${claves.length} proyectos con presupuesto H-H`,
            detalle: { tipo: 'tabla', columnas: ['Proyecto', 'CV', 'CX', 'ME', 'Global'], filas: glob.sort((a, b) => (a.g ?? 0) - (b.g ?? 0)).map(x => [x.titulo, deArea(x.fs, 'Consultoría'), deArea(x.fs, 'Commissioning'), deArea(x.fs, 'Modelación'), { pct: x.g }]) },
          }),
          auto('neg-tipos', 'RC-OP-43', 'Tipos de proyecto con desviación menor a 95% (NC, CI, CS, EB…)', tipos.filter(x => x.g != null && x.g < 95).length, {
            tipo: 'num', sentido: 'menor', meta: 0, unidad: 'tipos', acumulado: true, nota: 'El tipo sale del nombre del proyecto (CL.NC, CL.CI, GB.EB…)',
            detalle: { tipo: 'tabla', columnas: ['Tipo', 'Proyectos', 'Horas reales', 'Desviación'], filas: tipos.map(x => [x.t, { num: x.n }, { horas: x.h }, { pct: x.g }]) },
          }),
          auto('neg-eac', 'RC-OP-43', 'Horas de más al terminar, toda la empresa (al ritmo actual)', sobre.reduce((s, f) => s + f.sobre, 0), {
            tipo: 'horas', sentido: 'menor', meta: 0, acumulado: true, nota: `${new Set(sobre.map(f => f.clave)).size} proyectos se pasarían del presupuesto H-H en al menos un área`,
          }),
        )
      }
    } else if (sec.id === 'calidad') {
      lista = [auto('cal-a01', 'Calidad', 'Índice de desempeño del trabajo ejecutado — toda la empresa', indiceGlobal(rc), {
        nota: `${rc.length} combinaciones proyecto-área con presupuesto H-H`,
        detalle: { tipo: 'tabla', columnas: ['Área', 'Índice'], filas: AREAS.map(a => [a, { pct: indiceGlobal(rc.filter(f => f.area === a)) }]) },
        acumulado: true,
      })]
      const porTipo = {}
      for (const x of r.alertas) porTipo[x.tipo || 'Otro'] = (porTipo[x.tipo || 'Otro'] || 0) + 1
      const sinCausa = r.atrasos.filter(x => !String(x.causa || '').trim())
      lista.push(
        auto('cal-errores', 'Captura', 'Errores de captura en la app (los mismos de Desempeño)', r.alertas.length, {
          tipo: 'num', sentido: 'menor', meta: 0, unidad: 'errores',
          nota: Object.entries(porTipo).sort((a, b) => b[1] - a[1]).map(([t, n]) => `${t}: ${n}`).join(' · '),
          detalle: { tipo: 'tabla', columnas: ['Tipo de error', 'Qué pasa'], filas: [...r.alertas].sort((a, b) => String(a.tipo).localeCompare(String(b.tipo))).map(x => [x.tipo || 'Otro', x.texto]) },
        }),
        auto('cal-sincausa', 'Atrasos', 'Conceptos atrasados sin causa capturada', sinCausa.length, {
          tipo: 'num', sentido: 'menor', meta: 0, unidad: 'conceptos', nota: `${r.atrasos.length} conceptos atrasados en total`,
          detalle: sinCausa.length ? { tipo: 'tabla', columnas: ['Proyecto', 'Área', 'Proyectado para'], filas: sinCausa.map(x => [x.proyecto?.name || '—', x.area, x.mes]) } : null,
        }),
      )
    } else if (sec.id === 'comercial') {
      const meta = cap['com-meta-mensual']?.valor != null ? +cap['com-meta-mensual'].valor : null
      const ventasMes = contratado(nuevosMes)
      lista = [
        auto('com-ventas', 'Venta', 'Proyectos contratados en el mes (por fecha de firma)', ventasMes, {
          tipo: 'dinero', sentido: meta ? 'mayor' : null, meta,
          nota: `${nuevosMes.length} proyectos · año: ${fmt(contratado(nuevos))} en ${nuevos.length} proyectos${sinFirma ? ` · ${sinFirma} sin fecha de firma (se usó la fecha de alta en BEApp)` : ''}`,
          detalle: { tipo: 'tabla', columnas: ['Proyecto', 'Cliente', 'Firma', 'Contratado'], filas: [...nuevos].sort((x, y) => fechaVenta(y).localeCompare(fechaVenta(x))).map(x => [x.p.name, x.p.client || '—', x.p.fecha_firma ? fechaVenta(x) : `${fechaVenta(x)} (alta)`, { dinero: montoVenta(x), moneda: x.moneda }]) },
        }),
        auto('com-cumplimiento', 'Meta', 'Cumplimiento de la meta de venta del mes', meta ? ventasMes / meta * 100 : null, { meta: 100, nota: meta ? '' : 'Captura en tu panel la meta del mes para calcularlo' }),
      ]
      const nuevosMx = nuevos.filter(x => x.moneda === 'MXN')
      const previos = x => datos.projects.some(p => p.id !== x.p.id && p.client && lower(p.client) === lower(x.p.client) && String(p.created_at || '') < String(x.p.created_at || ''))
      lista.push(
        auto('com-ticket', 'Ticket', 'Ticket promedio de lo contratado en el año', nuevosMx.length ? contratado(nuevosMx) / nuevosMx.length : null, { tipo: 'dinero', sentido: null, meta: null, nota: `${nuevosMx.length} proyectos en MXN` }),
        auto('com-recurrentes', 'Recurrentes', 'Contratos del año con clientes que ya tenían proyectos', nuevos.length ? nuevos.filter(previos).length / nuevos.length * 100 : null, { sentido: null, meta: null, nota: `${nuevos.filter(previos).length} de ${nuevos.length}` }),
      )
      if (com.hayDatos) lista.push(
        auto('com-ciclo', 'Ciclo', 'Ciclo de venta (de propuesta enviada a ganada)', com.cicloDias, { tipo: 'num', sentido: 'menor', meta: 45, unidad: 'días' }),
        auto('com-propuestas', 'Propuestas', 'Propuestas enviadas en el mes', com.enviadasMes, { tipo: 'num', sentido: null, meta: null, unidad: 'propuestas', nota: `Por ${fmt(com.montoEnviadasMes)}` }),
      )
      if (com.hayDatos) lista.push(
        auto('com-generadas', 'Oportunidades', 'Oportunidades generadas en el mes', com.montoCreadasMes, { tipo: 'dinero', sentido: null, meta: null, nota: `${com.creadasMes} oportunidades · ${com.enviadasMes} propuestas enviadas por ${fmt(com.montoEnviadasMes)}` }),
        auto('com-ganadas', 'Ganadas', 'Oportunidades ganadas en el mes', com.montoGanadasMes, { tipo: 'dinero', sentido: null, meta: null, nota: `${com.ganadasMes} ganadas · ${com.perdidasMes} perdidas o canceladas por ${fmt(com.montoPerdidasMes)}` }),
        auto('com-conversion', 'Conversión', 'Conversión de los últimos 12 meses (por monto)', com.conversionMonto, { meta: 25, nota: `${pctTxt(com.conversionNum)} por número de propuestas · ciclo de venta ${com.cicloDias == null ? '—' : Math.round(com.cicloDias) + ' días'} · histórico 2022-2025: 21.2% por número` }),
        auto('com-pipeline', 'Pipeline', 'Oportunidades abiertas', com.montoAbiertas, {
          tipo: 'dinero', sentido: null, meta: null, nota: `${com.abiertas} abiertas · ponderado por probabilidad ${fmt(com.ponderado)}`,
          detalle: { tipo: 'tabla', columnas: ['Etapa', 'Oportunidades', 'Monto'], filas: com.porEtapa.map(x => [x.etapa, { num: x.n }, { dinero: x.monto }]) },
        }),
        auto('com-cobertura', 'Cobertura', 'Pipeline ponderado contra la meta del mes', meta ? com.ponderado / meta * 100 : null, { meta: 300, nota: 'Regla común: tener en pipeline ponderado unas 3 veces la meta' }),
        auto('com-seguimientos', 'Seguimientos', 'Seguimientos realizados en el mes', com.seguimientosMes, {
          tipo: 'num', sentido: null, meta: null, nota: Object.entries(com.porCanal).filter(([, v]) => v).map(([c, v]) => `${c} ${v}`).join(' · '),
          detalle: com.frias.length ? { tipo: 'tabla', columnas: ['Abiertas sin seguimiento en más de 5 días hábiles', 'Días'], filas: com.frias.map(x => [x.o.nombre, { num: x.dias }]) } : null,
        }),
      )
    } else if (sec.id === 'admin') {
      const proyQ = sumaT(mesesQ, 'proyectado'), estQ = sumaT(mesesQ, 'cobrado')
      const proyA = sumaT(mesesAño, 'proyectado'), estA = sumaT(mesesAño, 'cobrado')
      const ingreso = cob.hayDatos ? cob.cobradoMes : cap['adm-ingreso-real']?.valor != null ? +cap['adm-ingreso-real'].valor : null
      const pausados = datos.projects.filter(p => p.status === 'Pausado')
      lista = [
        auto('adm-factura', 'Facturación', 'Estimado (facturado) contra proyectado del mes', r.totales.cumplimiento, {
          serie: neg.series.facturacion,
          nota: `Proyectado ${fmt(mxn(r.totales.proyectado))} · estimado ${fmt(mxn(r.totales.cobrado))} · trimestre ${pctTxt(proyQ ? estQ / proyQ * 100 : null)} · año ${pctTxt(proyA ? estA / proyA * 100 : null)}`,
          detalle: { tipo: 'tabla', columnas: ['Mes', 'Proyectado', 'Estimado', '%'], filas: mesesAño.map(t => [t.mes, { dinero: mxn(t.proyectado) }, { dinero: mxn(t.cobrado) }, { pct: mxn(t.proyectado) ? mxn(t.cobrado) / mxn(t.proyectado) * 100 : null }]) },
        }),
        ...(ingreso != null ? [auto('adm-cobrado', 'Cobrado', 'Cobrado en el mes', ingreso, { tipo: 'dinero', sentido: null, meta: null })] : []),
        auto('adm-recuperacion', 'Cobranza', 'Cobranza real contra recuperación proyectada', ingreso != null && mxn(r.totales.proyectado) ? ingreso / mxn(r.totales.proyectado) * 100 : null, {
          meta: 100, nota: ingreso != null ? `Cobrado ${fmt(ingreso)} contra proyectado ${fmt(mxn(r.totales.proyectado))}${cob.hayDatos ? ' (de las estimaciones marcadas como cobradas)' : ''}` : 'Se calcula al marcar estimaciones cobradas en Cobranza (o al capturar abajo el ingreso real)',
        }),
        ...(cob.hayDatos ? [
          auto('adm-cartera', 'Cartera', 'Cartera (facturado sin cobrar)', cob.cartera, { tipo: 'dinero', sentido: null, meta: null, nota: `Por facturar: ${fmt(cob.porFacturar)}` }),
          auto('adm-vencida', 'Vencida', 'Cartera vencida (% de la cartera)', cob.pctVencida, {
            sentido: 'menor', meta: 15, nota: `${fmt(cob.vencida)} vencidos`,
            detalle: { tipo: 'tabla', columnas: ['Cliente', 'Vencido'], filas: cob.vencidaPorCliente.map(([c, m]) => [c, { dinero: m }]) },
          }),
          auto('adm-dso', 'Días de cobro', 'Días promedio de factura a cobro (últimos 3 meses)', cob.diasCobro, { tipo: 'num', sentido: 'menor', meta: 45 }),
        ] : []),
        ...(egresoMes ? [auto('adm-resultado', 'Resultado', 'Estimado del mes menos egresos', mxn(r.totales.cobrado) - +egresoMes.total, { tipo: 'dinero', sentido: 'mayor', meta: 0, nota: `Egresos ${fmt(+egresoMes.total)} (fijos ${fmt(+egresoMes.fijos || 0)})` })] : []),
        auto('adm-aditivas', 'Aditivas', 'Aditivas aceptadas en el mes', detalleAditivas.totales.aceptadoMes, { tipo: 'dinero', sentido: null, meta: null, nota: `${aceptadasMes.length} aceptadas · acumulado del año ${fmt(detalleAditivas.totales.aceptadoAño)}` }),
        auto('adm-pausados', 'Suspendidos', 'Proyectos en pausa (suspendidos)', pausados.length, {
          tipo: 'num', sentido: null, meta: null,
          detalle: { tipo: 'tabla', columnas: ['Proyecto', 'Cliente'], filas: pausados.map(p => [p.name, p.client || '—']) },
        }),
        auto('adm-porestimar', 'Por facturar', 'Contratado pendiente de facturar (proyectos activos)', mxn(r.totales.porEstimar), { tipo: 'dinero', sentido: null, meta: null, acumulado: true, nota: r.totales.porEstimar?.USD ? `Además US$${Math.round(r.totales.porEstimar.USD).toLocaleString('es-MX')} en proyectos en dólares` : 'Solo proyectos en pesos' }),
      ]
      // Estimaciones del mes enviadas a tiempo: a más tardar el día 5 del mes siguiente
      const limite = sumarMeses(mes, 1) + '-05T23:59:59'
      const delMes = datos.projects.flatMap(p => (p.estimations || []).filter(e => e.status === 'Enviada' && String(e.period_to || e.period_from || '').slice(0, 7) === mes).map(e => ({ p, e })))
      const tarde = delMes.filter(x => x.e.enviada_at && String(x.e.enviada_at) > limite)
      lista.push(auto('adm-atiempo', 'A tiempo', 'Estimaciones del mes enviadas a tiempo (a más tardar el día 5)', delMes.length ? (delMes.length - tarde.length) / delMes.length * 100 : null, {
        meta: 100, nota: `${delMes.length - tarde.length} de ${delMes.length}`,
        detalle: tarde.length ? { tipo: 'tabla', columnas: ['Proyecto', 'Estimación', 'Enviada'], filas: tarde.map(x => [x.p.name, `#${x.e.number ?? ''}`, String(x.e.enviada_at).slice(0, 10)]) } : null,
      }))
      if (cob.hayDatos) {
        const desde = sumarMeses(mes, -2)
        const cobradas = filasCob.filter(f => f.e.fecha_cobro && f.diasCobro != null && String(f.e.fecha_cobro).slice(0, 7) >= desde && String(f.e.fecha_cobro).slice(0, 7) <= mes)
        const enPlazo = cobradas.filter(f => f.diasCobro <= (Number.isFinite(+f.p.dias_credito) && f.p.dias_credito !== null ? +f.p.dias_credito : 30))
        lista.push(auto('adm-plazo', 'En plazo', 'Facturas cobradas dentro de los días de crédito (últimos 3 meses)', cobradas.length ? enPlazo.length / cobradas.length * 100 : null, { meta: 85, nota: `${enPlazo.length} de ${cobradas.length}` }))
      }
      if (egresoMes) lista.push(auto('adm-egresos', 'Egresos', 'Egresos del mes', +egresoMes.total, { tipo: 'dinero', sentido: null, meta: null }))
      const monedaDe = Object.fromEntries(r.todos.map(x => [x.p.id, x.moneda]))
      const sig = [1, 2, 3].map(k => sumarMeses(mes, k))
      const flujo = (datos.proyecciones || []).filter(f => sig.includes(f.mes) && (monedaDe[f.project_id] || 'MXN') === 'MXN').reduce((t, f) => t + (+f.monto || 0), 0)
      lista.push(auto('adm-flujo', 'Flujo', 'Proyectado a estimar en los próximos 3 meses', flujo, { tipo: 'dinero', sentido: null, meta: null, nota: sig.join(' · ') }))
      for (const i of lista) if (['adm-cartera', 'adm-vencida', 'adm-pausados'].includes(i.id)) i.acumulado = true
      const dso = lista.find(i => i.id === 'adm-dso'); if (dso) dso.unidad = 'días'
    } else if (sec.id === 'rh') {
      lista = [
        auto('rh-plantilla', 'Plantilla', 'Personas activas en el Directorio', activos.length, {
          tipo: 'num', sentido: null, meta: null, nota: plantilla.map(([a, n]) => `${a}: ${n}`).join(' · '),
        }),
        auto('rh-ausencias', 'Ausencias', 'Días de ausencia aprobados en el mes', ausencias.reduce((s, x) => s + (+x.dias || 0), 0), {
          tipo: 'num', sentido: null, meta: null,
          detalle: { tipo: 'tabla', columnas: ['Motivo', 'Días'], filas: Object.entries(porMotivo).sort((a, b) => b[1] - a[1]).map(([m, d]) => [m, { num: d }]) },
        }),
        ...(checador ? [(() => {
          // Cumplimiento del checador: días hábiles con llegada a tiempo y jornada completa ÷ días hábiles (sin justificados)
          if (checador.calendario?.length) setCalendarioBea(checador.calendario)
          const { desde, hasta } = rangoDelMes(mes)
          const fin = hasta < diaIso() ? hasta : diaIso()
          const filas = activos.filter(p => !esDireccionGeneral(p.puesto)).map(p => {
            const em = String(p.email || '').toLowerCase()
            const res = resumenPeriodo(desde, fin, checador.checadas.filter(c => c.email === em), [], Date.now(), checador.ausencias.filter(a => a.email === em))
            return { p, c: cumplimiento(res.dias) }
          }).filter(x => x.c.habiles > 0)
          const hab = filas.reduce((t, x) => t + x.c.habiles, 0), ok = filas.reduce((t, x) => t + x.c.cumple, 0)
          return auto('rh-checador', 'Checador', 'Cumplimiento del checador (llegada a tiempo y jornada completa)', hab ? (ok / hab) * 100 : null, {
            meta: 95, nota: `${ok} de ${hab} días hábiles · ${filas.length} personas · tolerancia de 10 min`,
            detalle: { tipo: 'tabla', columnas: ['Persona', 'Días hábiles', 'Cumple', 'Retardos', 'Salió antes', 'Faltas', '% cumplimiento'],
              filas: filas.sort((a, b) => (a.c.pct ?? 0) - (b.c.pct ?? 0)).map(x => [x.p.nombre, { num: x.c.habiles }, { num: x.c.cumple }, { num: x.c.retardo + x.c.ambos }, { num: x.c.temprana + x.c.ambos }, { num: x.c.falta }, { pct: (x.c.pct ?? 0) * 100 }]) },
          })
        })()] : []),
        auto('rh-capacitacion', 'Capacitación', 'Horas de capacitación registradas en el mes', horasCap, { tipo: 'horas', sentido: null, meta: null, nota: 'Actividades de Toggl/Track que dicen "CAP" o "capacitación"' }),
        auto('rh-utilizacion', 'Utilización', 'Utilización promedio por persona (horas ÷ capacidad)', r.totales.utilizacion, { meta: 85, nota: `${r.totales.habiles} días hábiles × 8 h` }),
        auto('rh-indirectas', 'Indirectas', 'Personas con más de 25% de horas indirectas', r.personas.filter(g => g.horas > 0 && g.pctIndirectas > 25).length, {
          tipo: 'num', sentido: 'menor', meta: 0, unidad: 'personas',
          detalle: { tipo: 'tabla', columnas: ['Persona', 'Horas', 'Indirectas', '% indirectas'], filas: r.personas.filter(g => g.horas > 0 && g.pctIndirectas > 25).map(g => [g.nombre, { horas: g.horas }, { horas: g.indirectas }, { pct: g.pctIndirectas }]) },
        }),
      ]
      lista[0].unidad = 'personas'; lista[0].acumulado = true; lista[1].unidad = 'días'
    }
    // Lo que ya sale solo deja de pedirse a mano
    const yaAuto = new Set([
      ...(com.hayDatos ? ['com-oport-num', 'com-oport-monto', 'com-tkt-cotizados', 'com-tkt-ganados', 'com-abiertas', 'com-abiertas-monto', 'com-seguimientos', 'com-perdidas-monto'] : []),
      ...(cob.hayDatos ? ['adm-ingreso-real', 'adm-cartera', 'adm-cartera-vencida'] : []),
      ...(egresoMes ? ['adm-egresos'] : []),
    ])
    const manuales = (MANUALES[sec.id] || []).filter(d => !yaAuto.has(d.id)).map(manual)
    const indicadores = [...lista, ...manuales].map(i => ({ ...i, ...clasificar(i, sec.id) }))
    return { ...sec, indicadores, comentario: cap['coment:' + sec.id] || null }
  })

  const todos = secciones.flatMap(s => s.indicadores.filter(i => !i.esMeta))
  const autos = todos.filter(i => i.fuente === 'auto')
  const resumen = {
    total: todos.length, automaticos: autos.length,
    capturados: todos.filter(i => i.fuente === 'manual' && i.capturado).length,
    manuales: todos.filter(i => i.fuente === 'manual').length,
    enRojo: todos.filter(i => i.tono === 'mal').length,
  }
  return { r, secciones, resumen, rc }
}

// ── Grupo (dentro del área) y etapa del ciclo del negocio de cada indicador ──
// Etapas: vender → contratar → proyectar → producir → estimar → cobrar → resultado (que vuelve a la meta de venta)
export const ETAPAS = [['vender', 'Vender'], ['contratar', 'Contratar'], ['proyectar', 'Proyectar'], ['producir', 'Producir'], ['estimar', 'Estimar'], ['cobrar', 'Cobrar'], ['resultado', 'Resultado']]
const REGLAS = [
  // [prueba sobre el id, grupo, etapa]
  [/-(a01|horas|directas|a05|a03|util|sinconcepto)$/, 'Producción', 'producir'],
  [/^(cv|cx|me)-(a02|estimado|contrato)$/, 'Dinero', 'estimar'],
  [/^(cv|cx|me)-(activos|pasados)$/, 'Proyectos y alcance', 'producir'],
  [/^(cv|cx|me)-atrasados$/, 'Proyectos y alcance', 'proyectar'],
  [/^(cv|cx|me|neg)-(eac|brecha|idxmes|sinavance|sinhoras|desvglobal|tipos)$/, 'Avance contra horas (RC-OP-43)', 'producir'],
  [/^(cv|cx|me)-cierre$/, 'Avance contra horas (RC-OP-43)', 'resultado'],
  [/^cv-a04$/, 'Proyectos y alcance', 'contratar'],
  [/^neg-(backlog)$/, 'Dinero', 'contratar'],
  [/^neg-(tarifa|ingreso-persona|estimado)$/, 'Dinero', 'estimar'],
  [/^neg-(utilizacion|indirectas|activos)$/, 'Producción', 'producir'],
  [/^neg-precision$/, 'Producción', 'proyectar'],
  [/^cal-a01$/, 'Calidad del trabajo', 'producir'],
  [/^cal-(errores)$/, 'Calidad del trabajo', 'producir'],
  [/^cal-sincausa$/, 'Calidad del trabajo', 'proyectar'],
  [/^com-(ventas|cumplimiento|ticket|recurrentes)$/, 'Venta', 'vender'],
  [/^com-(generadas|ganadas|pipeline|cobertura)$/, 'Pipeline', 'vender'],
  [/^com-(conversion|ciclo|propuestas|seguimientos)$/, 'Eficiencia', 'vender'],
  [/^adm-(factura|atiempo|porestimar)$/, 'Facturación', 'estimar'],
  [/^adm-(aditivas|pausados)$/, 'Facturación', 'contratar'],
  [/^adm-(cobrado|recuperacion|cartera|vencida|dso|plazo)$/, 'Cobranza', 'cobrar'],
  [/^adm-(resultado|egresos|flujo)$/, 'Resultado', 'resultado'],
  [/^rh-(plantilla)$/, 'Plantilla', 'producir'],
  [/^rh-(ausencias|indirectas|checador)$/, 'Asistencia y horas', 'producir'],
  [/^rh-(capacitacion|utilizacion)$/, 'Desarrollo', 'producir'],
]
const ETAPA_SECCION = { comercial: 'vender', com: 'vender', admin: 'resultado', calidad: 'resultado', negocio: 'resultado' }
export function clasificar(i, secId) {
  if (i.fuente === 'manual') return { grupo: 'Captura a mano', etapa: i.etapa || ETAPA_SECCION[secId] || 'producir' }
  const r = REGLAS.find(([re]) => re.test(i.id))
  return { grupo: r ? r[1] : 'Otros', etapa: r ? r[2] : 'producir' }
}

// Formatos compartidos con la página
export const fmt = n => (n == null || Number.isNaN(n) ? '—' : (n < -0.5 ? '-$' : '$') + Math.abs(Math.round(n)).toLocaleString('es-MX'))
export const num1 = n => (n ?? 0).toLocaleString('es-MX', { maximumFractionDigits: 1 })
export const pctTxt = (n, dec = 0) => (n == null || Number.isNaN(n) ? '—' : `${(+n).toLocaleString('es-MX', { maximumFractionDigits: dec })}%`)
