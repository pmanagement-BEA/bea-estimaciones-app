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

const lower = s => String(s || '').toLowerCase().trim()

// ── Carga ───────────────────────────────────────────────────────────────────
export async function cargarIndicadores(mes) {
  const finMes = sumarMeses(mes, 1) + '-01'
  const inicioMes = mes + '-01'
  const [datos, aditivas, ausencias, motivos, captura, comercial, egresos] = await Promise.all([
    cargarDesempeno(mes),
    supabase.from('aditivas').select('id, project_id, number, status, fecha, fecha_aceptada, fecha_rechazada, asunto, created_at, aditiva_alcances(monto)')
      .then(r => (r.error ? [] : r.data || [])),
    supabase.from('ausencias').select('email, motivo_id, inicio, fin, dias, estado').eq('estado', 'aprobada').lt('inicio', finMes).gte('fin', inicioMes)
      .then(r => (r.error ? [] : r.data || [])),
    supabase.from('ausencia_motivos').select('id, nombre').then(r => (r.error ? [] : r.data || [])),
    cargarCaptura(mes),
    cargarComercial().catch(() => ({ sinTablas: true, oportunidades: [], seguimientos: [] })),
    egresosTotales(sumarMeses(mes, -11), mes),
  ])
  // Nombres de las actividades registradas en Track en el mes (para el desglose de horas indirectas)
  const ids = [...new Set(datos.registros.filter(r => mesDe(r) === mes && r.actividad_id).map(r => r.actividad_id))]
  let actividades = {}
  if (ids.length) {
    const { data } = await supabase.from('track_actividades').select('id, nombre').in('id', ids)
    actividades = Object.fromEntries((data || []).map(a => [String(a.id), a.nombre]))
  }
  return { mes, datos, aditivas, ausencias, motivos, captura, actividades, comercial, egresos }
}

/** Lo capturado a mano en el mes: { clave: { valor, texto, actualizado_por, updated_at } }. Si la tabla aún no existe, vacío. */
export async function cargarCaptura(mes) {
  const { data, error } = await supabase.from('indicadores_mes').select('*').eq('mes', mes)
  if (error) return { _sinTabla: /indicadores_mes/.test(error.message || '') || error.code === '42P01' }
  return Object.fromEntries((data || []).map(r => [r.clave, r]))
}

export async function guardarCaptura(mes, clave, { valor = null, texto = '' }) {
  if ((valor === null || valor === '' || Number.isNaN(valor)) && !String(texto || '').trim()) {
    const { error } = await supabase.from('indicadores_mes').delete().eq('mes', mes).eq('clave', clave)
    if (error) throw error
    return null
  }
  const { data, error } = await supabase.from('indicadores_mes')
    .upsert({ mes, clave, valor: valor === '' ? null : valor, texto: texto || '' }, { onConflict: 'mes,clave' }).select().single()
  if (error) throw error
  return data
}

// ── Catálogo ────────────────────────────────────────────────────────────────
// sentido: 'mayor' (más es mejor) · 'menor' (menos es mejor) · null (solo informativo)
// tipo: pct · num · dinero · horas · sino · texto
export const SECCIONES_IND = [
  { id: 'negocio', nombre: 'Indicadores de negocio', responsable: 'Dirección' },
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
function indicesPorClave(datos) {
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
function indiceGlobal(filas) {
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
export function calcularIndicadores({ mes, datos, aditivas, ausencias, motivos, captura, actividades, comercial = { oportunidades: [], seguimientos: [] }, egresos = [] }, hoy = new Date()) {
  const r = calcularDesempeno(datos, hoy)
  const neg = negocio(r)
  const cob = resumenCobranza(filasCobranza(datos.projects, hoy), mes, hoy)
  const com = resumenComercial(comercial, mes, hoy)
  const egresoMes = egresos.find(e => e.mes === mes)
  const cap = captura || {}
  const metaDe = (id, def) => (cap['meta:' + id]?.valor != null ? +cap['meta:' + id].valor : def)
  const año = mes.slice(0, 4)
  const q = trimestreDe(mes)
  const mesesAño = r.tendencia.filter(t => t.mes.slice(0, 4) === año && t.mes <= mes)
  const mesesQ = mesesAño.filter(t => trimestreDe(t.mes) === q)
  const sumaT = (lista, k) => lista.reduce((s, t) => s + mxn(t[k]), 0)

  const auto = (id, codigo, nombre, valor, { tipo = 'pct', sentido = 'mayor', meta, frecuencia = 'Mensual', nota = '', detalle = null, serie = null } = {}) => {
    const m = cap['meta:' + id]?.valor != null ? +cap['meta:' + id].valor : meta === undefined ? (METAS[id] ?? null) : meta
    return { id, codigo, nombre, fuente: 'auto', tipo, valor, meta: m, sentido, tono: tono(valor, m, sentido), frecuencia, nota, detalle, ref: serie ? historico(serie, mes) : null }
  }
  const manual = (def) => {
    const c = cap[def.id]
    const valor = def.tipo === 'sino' ? (c ? (lower(c.texto) === 'sí' || lower(c.texto) === 'si' ? 1 : lower(c.texto) === 'no' ? 0 : null) : null) : (c?.valor != null ? +c.valor : null)
    const m = def.esMeta ? null : metaDe(def.id, def.meta ?? null)
    return { ...def, codigo: def.codigo || '', fuente: 'manual', valor, texto: c?.texto || '', meta: m, tono: tono(valor, m, def.sentido), capturado: c || null }
  }

  // RC-OP-43 por proyecto y área
  const rc = indicesPorClave(datos)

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
    const fila = f => [f.titulo, { pct: f.avance * 100 }, { pct: f.consumo * 100 }, { indice: f.desviacion }]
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
      ]
    } else if (sec.id === 'calidad') {
      lista = [auto('cal-a01', 'Calidad', 'Índice de desempeño del trabajo ejecutado — toda la empresa', indiceGlobal(rc), {
        nota: `${rc.length} combinaciones proyecto-área con presupuesto H-H`,
        detalle: { tipo: 'tabla', columnas: ['Área', 'Índice'], filas: AREAS.map(a => [a, { pct: indiceGlobal(rc.filter(f => f.area === a)) }]) },
      })]
    } else if (sec.id === 'comercial') {
      const meta = cap['com-meta-mensual']?.valor != null ? +cap['com-meta-mensual'].valor : null
      const ventasMes = contratado(nuevosMes)
      lista = [
        auto('com-ventas', 'Venta', 'Proyectos contratados en el mes (por fecha de firma)', ventasMes, {
          tipo: 'dinero', sentido: meta ? 'mayor' : null, meta,
          nota: `${nuevosMes.length} proyectos · año: ${fmt(contratado(nuevos))} en ${nuevos.length} proyectos${sinFirma ? ` · ${sinFirma} sin fecha de firma (se usó la fecha de alta en BEApp)` : ''}`,
          detalle: { tipo: 'tabla', columnas: ['Proyecto', 'Cliente', 'Firma', 'Contratado'], filas: [...nuevos].sort((x, y) => fechaVenta(y).localeCompare(fechaVenta(x))).map(x => [x.p.name, x.p.client || '—', x.p.fecha_firma ? fechaVenta(x) : `${fechaVenta(x)} (alta)`, { dinero: montoVenta(x), moneda: x.moneda }]) },
        }),
        auto('com-cumplimiento', 'Meta', 'Cumplimiento de la meta de venta del mes', meta ? ventasMes / meta * 100 : null, { meta: 100, nota: meta ? '' : 'Captura abajo la meta del mes para calcularlo' }),
      ]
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
        auto('adm-porestimar', 'Por facturar', 'Contratado pendiente de facturar (proyectos activos)', mxn(r.totales.porEstimar), { tipo: 'dinero', sentido: null, meta: null }),
      ]
    } else if (sec.id === 'rh') {
      lista = [
        auto('rh-plantilla', 'Plantilla', 'Personas activas en el Directorio', activos.length, {
          tipo: 'num', sentido: null, meta: null, nota: plantilla.map(([a, n]) => `${a}: ${n}`).join(' · '),
        }),
        auto('rh-ausencias', 'Ausencias', 'Días de ausencia aprobados en el mes', ausencias.reduce((s, x) => s + (+x.dias || 0), 0), {
          tipo: 'num', sentido: null, meta: null,
          detalle: { tipo: 'tabla', columnas: ['Motivo', 'Días'], filas: Object.entries(porMotivo).sort((a, b) => b[1] - a[1]).map(([m, d]) => [m, { num: d }]) },
        }),
        auto('rh-capacitacion', 'Capacitación', 'Horas de capacitación registradas en el mes', horasCap, { tipo: 'horas', sentido: null, meta: null, nota: 'Actividades de Toggl/Track que dicen "CAP" o "capacitación"' }),
      ]
    }
    // Lo que ya sale solo deja de pedirse a mano
    const yaAuto = new Set([
      ...(com.hayDatos ? ['com-oport-num', 'com-oport-monto', 'com-tkt-cotizados', 'com-tkt-ganados', 'com-abiertas', 'com-abiertas-monto', 'com-seguimientos', 'com-perdidas-monto'] : []),
      ...(cob.hayDatos ? ['adm-ingreso-real', 'adm-cartera', 'adm-cartera-vencida'] : []),
      ...(egresoMes ? ['adm-egresos'] : []),
    ])
    const manuales = (MANUALES[sec.id] || []).filter(d => !yaAuto.has(d.id)).map(manual)
    return { ...sec, indicadores: [...lista, ...manuales], comentario: cap['coment:' + sec.id] || null }
  })

  const todos = secciones.flatMap(s => s.indicadores.filter(i => !i.esMeta))
  const autos = todos.filter(i => i.fuente === 'auto')
  const resumen = {
    total: todos.length, automaticos: autos.length,
    capturados: todos.filter(i => i.fuente === 'manual' && i.capturado).length,
    manuales: todos.filter(i => i.fuente === 'manual').length,
    enRojo: todos.filter(i => i.tono === 'mal').length,
  }
  return { r, secciones, resumen }
}

// Formatos compartidos con la página
export const fmt = n => (n == null || Number.isNaN(n) ? '—' : (n < -0.5 ? '-$' : '$') + Math.abs(Math.round(n)).toLocaleString('es-MX'))
export const num1 = n => (n ?? 0).toLocaleString('es-MX', { maximumFractionDigits: 1 })
export const pctTxt = (n, dec = 0) => (n == null || Number.isNaN(n) ? '—' : `${(+n).toLocaleString('es-MX', { maximumFractionDigits: dec })}%`)
