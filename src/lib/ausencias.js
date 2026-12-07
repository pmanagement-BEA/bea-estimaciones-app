// Ausencias (vacaciones, permisos, incapacidades…), saldos por motivo y anuncios.
import { supabase } from './supabase'
import { tipoDia, diasEntre, diaIso, textoDia } from './checador'

export const ESTADOS = {
  pendiente: { texto: 'Pendiente', clase: 'pend' },
  aprobada: { texto: 'Aprobada', clase: 'ok' },
  rechazada: { texto: 'Rechazada', clase: 'no' },
  cancelada: { texto: 'Cancelada', clase: 'cancel' },
}
/** Aprobada que ya terminó: "Disfrutada" (Woffu le dice "Consumida"). */
export const textoEstado = a => (a.estado === 'aprobada' && a.fin < diaIso() ? 'Disfrutada' : ESTADOS[a.estado]?.texto || a.estado)

/** Días laborables entre dos fechas (misma regla que la base: sin fines de semana ni festivos de ley o de BEA). */
export const diasLaborables = (inicio, fin) => (inicio && fin && fin >= inicio ? diasEntre(inicio, fin).filter(f => tipoDia(f) === 'laborable').length : 0)

export const textoDias = n => `${+n % 1 ? (+n).toFixed(1) : +n} ${Math.abs(+n) === 1 ? 'día' : 'días'}`

/**
 * Saldo de una persona en un motivo: asignados (vigentes), dispuestos (aprobadas), pendientes y disponibles.
 * asignaciones y ausencias: solo de esa persona.
 */
export function saldo(motivoId, asignaciones, ausencias) {
  const hoy = diaIso()
  const asignados = asignaciones.filter(a => a.motivo_id === motivoId && (!a.fin || a.fin >= hoy)).reduce((s, a) => s + +a.dias, 0)
  // Lo que fue sin goce de sueldo no se descuenta del saldo
  const conGoce = a => +a.dias - (+a.dias_sin_goce || 0)
  // Lo importado de Woffu ya viene descontado en su saldo: no se resta otra vez
  const deLaApp = a => a.motivo_id === motivoId && a.origen !== 'woffu'
  const dispuestos = ausencias.filter(a => deLaApp(a) && a.estado === 'aprobada').reduce((s, a) => s + conGoce(a), 0)
  const pendientes = ausencias.filter(a => deLaApp(a) && a.estado === 'pendiente').reduce((s, a) => s + conGoce(a), 0)
  // Para mostrar: lo disfrutado este año, contando lo que vino de Woffu
  const anio = hoy.slice(0, 4)
  const disfrutadosAnio = ausencias.filter(a => a.motivo_id === motivoId && a.estado === 'aprobada' && a.inicio.slice(0, 4) === anio).reduce((s, a) => s + conGoce(a), 0)
  const woffu = asignaciones.find(a => a.motivo_id === motivoId && a.origen === 'woffu')
  return { asignados, dispuestos, pendientes, disponibles: asignados - dispuestos - pendientes, disfrutadosAnio, corteWoffu: woffu?.corte || null }
}

export async function cargarMotivos() {
  const { data, error } = await supabase.from('ausencia_motivos').select('*').order('orden').order('nombre')
  if (error) throw error
  return data || []
}

/** Ausencias y asignaciones (de una persona, o de todas si es administrador). */
export async function cargarAusencias(email = null) {
  let qa = supabase.from('ausencias').select('*').order('inicio', { ascending: false })
  let qs = supabase.from('ausencia_asignaciones').select('*').order('created_at', { ascending: false })
  if (email) { qa = qa.eq('email', email); qs = qs.eq('email', email) }
  const [a, s] = await Promise.all([qa, qs])
  if (a.error) throw a.error
  if (s.error) throw s.error
  return { ausencias: a.data || [], asignaciones: s.data || [] }
}

/** Días de vacaciones por año cumplido (LFT art. 76, reforma 2023): 12, 14, 16, 18, 20 y luego +2 cada 5 años. */
export function diasVacacionesLey(anios) {
  if (anios < 1) return 0
  if (anios <= 5) return 10 + 2 * anios
  return 22 + 2 * Math.floor((anios - 6) / 5)
}

/** Años cumplidos desde la fecha de ingreso. */
export function antiguedad(fechaIngreso, hoy = diaIso()) {
  if (!fechaIngreso) return null
  const [y1, m1, d1] = fechaIngreso.split('-').map(Number), [y2, m2, d2] = hoy.split('-').map(Number)
  return y2 - y1 - (m2 < m1 || (m2 === m1 && d2 < d1) ? 1 : 0)
}

/** Fechas de ingreso (la propia, o todas si es administrador): { email: 'YYYY-MM-DD' } */
export async function cargarIngresos() {
  const { data, error } = await supabase.from('rh_ingresos').select('email, fecha_ingreso')
  if (error) return {}
  return Object.fromEntries((data || []).map(r => [r.email, r.fecha_ingreso]))
}

// ── Winter / Summer break con opciones a elegir ──
// RH marca en el Calendario de BEA uno o más periodos con el mismo tipo y nombre (p. ej. "Winter break" 21–22 dic y 28–29 dic).
// Son opciones: cada persona elige una y se vuelve una solicitud (motivo Winter Break / Summer Break) que aprueba RH.

/** Periodos seguidos (mismo tipo y nombre, huecos de hasta 3 días por fines de semana) a partir de los renglones de calendario_bea. */
export function periodosTemporada(dias) {
  const out = []
  for (const d of [...dias].filter(x => ['winter', 'summer'].includes(x.tipo)).sort((a, b) => a.fecha.localeCompare(b.fecha))) {
    const p = out.findLast(x => x.tipo === d.tipo && x.nombre === d.nombre)
    if (p && diasEntre(p.fin, d.fecha).length <= 4) { p.fin = d.fecha; p.fechas.push(d.fecha) }
    else out.push({ tipo: d.tipo, nombre: d.nombre, inicio: d.fecha, fin: d.fecha, fechas: [d.fecha] })
  }
  return out
}

/** Motivo de ausencia que corresponde a un tipo de temporada ('winter' → "Winter Break"). */
export const motivoTemporada = (motivos, tipo) => motivos.find(m => m.nombre.toLowerCase().replace(/\s+/g, '') === `${tipo}break`)

/**
 * Temporadas vigentes de una persona: { clave, tipo, nombre, opciones: [periodo], motivo, elegida }.
 * elegida: su solicitud (pendiente o aprobada) que cae en alguna opción, o null si todavía no elige.
 */
export function temporadasDe(dias, ausencias, motivos, hoy = diaIso()) {
  const grupos = new Map()
  for (const p of periodosTemporada(dias)) {
    if (p.fin < hoy) continue
    // Mismo tipo y nombre en la misma temporada (winter: dic y ene cuentan juntos)
    const anio = +p.inicio.slice(0, 4) - (p.tipo === 'winter' && +p.inicio.slice(5, 7) <= 2 ? 1 : 0)
    const clave = `${p.tipo}|${p.nombre}|${anio}`
    const g = grupos.get(clave) || { clave, tipo: p.tipo, nombre: p.nombre, opciones: [] }
    g.opciones.push(p)
    grupos.set(clave, g)
  }
  return [...grupos.values()].map(g => {
    const motivo = motivoTemporada(motivos, g.tipo) || null
    const elegida = ausencias.find(a => ['pendiente', 'aprobada'].includes(a.estado) && (!motivo || a.motivo_id === motivo.id)
      && g.opciones.some(o => a.inicio <= o.fin && a.fin >= o.inicio)) || null
    return { ...g, motivo, elegida }
  })
}

/** Elegir una opción: manda la solicitud a RH (queda pendiente de aprobación). */
export async function elegirTemporada(t, opcion) {
  if (!t.motivo) throw new Error(`Falta el motivo "${t.tipo === 'winter' ? 'Winter Break' : 'Summer Break'}" en Motivos`)
  const textoOpcion = opcion.inicio === opcion.fin ? textoDia(opcion.inicio) : `${textoDia(opcion.inicio)} a ${textoDia(opcion.fin)}`
  const { error } = await supabase.rpc('solicitar_ausencia', {
    p_motivo: t.motivo.id, p_inicio: opcion.inicio, p_fin: opcion.fin,
    p_observaciones: `Opción elegida de ${t.nombre}: ${textoOpcion}`, p_email: null,
  })
  if (error) throw error
}

/**
 * Avisos para la campana de arriba: temporadas por elegir (todos) y solicitudes por aprobar (administradores del checador).
 */
export async function cargarAvisos(email) {
  const [cal, mot, aus, adm] = await Promise.all([
    supabase.from('calendario_bea').select('fecha, nombre, tipo').in('tipo', ['winter', 'summer']).gte('fecha', diaIso()),
    supabase.from('ausencia_motivos').select('id, nombre'),
    supabase.from('ausencias').select('id, email, motivo_id, inicio, fin, estado').in('estado', ['pendiente', 'aprobada']).gte('fin', diaIso()),
    supabase.rpc('es_admin_checador'),
  ])
  const todas = aus.data || []
  const mias = todas.filter(a => a.email === email)
  const porElegir = temporadasDe(cal.data || [], mias, mot.data || []).filter(t => !t.elegida)
  const porAprobar = adm.data ? todas.filter(a => a.estado === 'pendiente' && a.email !== email).length : 0
  return { porElegir, porAprobar, admin: !!adm.data }
}
