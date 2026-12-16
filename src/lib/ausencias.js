// Ausencias (vacaciones, permisos, incapacidades…), saldos por motivo y anuncios.
import { supabase } from './supabase'
import { avisosCumplimiento } from './cumplimiento'
import { avisosNoCobrado } from './noCobrado'
import { cargarAlertas } from './alertas'
import { tipoDia, diasEntre, diaIso, textoDia } from './checador'
import { ticketsPorAtender } from './helpdesk'
import { solicitudesPorAprobar, avisosSobreTopePorVer } from './topes'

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

// ── Jefe directo: quién aprueba ──
// Las ausencias las aprueba el jefe directo de la persona (directorio.jefe_email). RH (administradores del checador)
// solo las ve, salvo que la persona no tenga jefe activo: entonces aprueba RH. Misma regla que public.aprueba_ausencias_de.

/** Directorio con jefe: [{ email, nombre, area, puesto, activo, jefe_email }]. Si la migración de jefes no está, jefe_email = null. */
export async function cargarGente() {
  const con = await supabase.from('directorio').select('email, nombre, area, puesto, activo, jefe_email')
  if (!con.error) return con.data || []
  const sin = await supabase.from('directorio').select('email, nombre, area, puesto, activo')
  return (sin.data || []).map(g => ({ ...g, jefe_email: null }))
}

/** Hay jefes cargados (la migración ya está y alguien tiene jefe). Si no, aprueba RH como antes. */
export const hayJefes = gente => gente.some(g => g.jefe_email)

/** Jefe activo de una persona, o null. */
export function jefeDe(email, gente) {
  const p = gente.find(g => g.email === email)
  const j = p?.jefe_email && gente.find(g => g.email === p.jefe_email && g.activo !== false)
  return j || null
}

/** ¿Me toca aprobar las ausencias de esta persona? */
export function apruebo(yo, email, gente, admin) {
  if (email === yo) return false
  if (!hayJefes(gente)) return admin
  const j = jefeDe(email, gente)
  return j ? j.email === yo : admin
}

/** ¿Soy jefe directo de alguien activo? */
export const tengoEquipo = (yo, gente) => gente.some(g => g.jefe_email === yo && g.activo !== false)

// ── Comprobantes (bucket privado ausencias-docs: <email>/<archivo>) ──
const BUCKET_DOCS = 'ausencias-docs'
const TIPOS_DOC = ['application/pdf', 'image/jpeg', 'image/png', 'image/heic', 'image/heif', 'image/webp']
export const MAX_DOC_MB = 10

/** Revisa el archivo antes de subirlo: PDF o foto, hasta 10 MB. Regresa el texto del problema o ''. */
export function problemaDocumento(archivo) {
  if (!archivo) return 'Sube el comprobante'
  if (archivo.size > MAX_DOC_MB * 1024 * 1024) return `El archivo pesa más de ${MAX_DOC_MB} MB`
  if (archivo.type && !TIPOS_DOC.includes(archivo.type)) return 'Sube un PDF o una foto (JPG, PNG o HEIC)'
  return ''
}

/** Sube el comprobante a la carpeta de la persona y regresa su ruta. */
export async function subirComprobante(email, archivo) {
  const p = problemaDocumento(archivo)
  if (p) throw new Error(p)
  const limpio = archivo.name.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w.-]+/g, '_').slice(-80)
  const ruta = `${email}/${Date.now()}-${limpio}`
  const { error } = await supabase.storage.from(BUCKET_DOCS).upload(ruta, archivo, { contentType: archivo.type || undefined })
  if (error) throw new Error('No se pudo subir el comprobante: ' + error.message)
  return ruta
}

/** Liga temporal (10 min) para ver un comprobante. */
export async function ligaComprobante(ruta) {
  const { data, error } = await supabase.storage.from(BUCKET_DOCS).createSignedUrl(ruta, 600)
  if (error) throw new Error('No se pudo abrir el comprobante: ' + error.message)
  return data.signedUrl
}

/**
 * Avisos para la campana de arriba: temporadas por elegir (todos), solicitudes que me toca aprobar (jefe directo, o RH si
 * la persona no tiene jefe) y, para RH, las que están en curso con sus jefes (solo para que esté al tanto).
 */
export async function cargarAvisos(email) {
  const [cal, mot, aus, adm, gente, corr] = await Promise.all([
    supabase.from('calendario_bea').select('fecha, nombre, tipo').in('tipo', ['winter', 'summer']).gte('fecha', diaIso()),
    supabase.from('ausencia_motivos').select('id, nombre'),
    supabase.from('ausencias').select('id, email, motivo_id, inicio, fin, estado').in('estado', ['pendiente', 'aprobada']).gte('fin', diaIso()),
    supabase.rpc('es_admin_checador'),
    cargarGente(),
    supabase.from('checadas_correcciones').select('id, email').eq('estado', 'pendiente'),
  ])
  const admin = !!adm.data
  const todas = aus.data || []
  const mias = todas.filter(a => a.email === email)
  const porElegir = temporadasDe(cal.data || [], mias, mot.data || []).filter(t => !t.elegida)
  const pendientes = todas.filter(a => a.estado === 'pendiente' && a.email !== email)
  const correcciones = (corr.error ? [] : corr.data || []).filter(c => c.email !== email)
  const porAprobar = pendientes.filter(a => apruebo(email, a.email, gente, admin)).length + correcciones.filter(c => apruebo(email, c.email, gente, admin)).length
  const conJefes = admin && hayJefes(gente) ? pendientes.filter(a => !apruebo(email, a.email, gente, admin)).length : 0
  return { porElegir, porAprobar, conJefes, admin, jefe: tengoEquipo(email, gente), vencidas: await facturasVencidas(), cumplimiento: await avisosCumplimiento(email).catch(() => null), noCobrado: await avisosNoCobrado(email, gente).catch(() => null), tickets: await ticketsPorAtender(email).catch(() => 0), horas: await solicitudesPorAprobar(email).catch(() => 0), sobreTope: await avisosSobreTopePorVer(email).catch(() => 0), alertas: await alertasDe(email, admin) }
}

/** Alertas generales (lib/alertas): con mi rol y si veo Desempeño. */
async function alertasDe(email, admin) {
  try {
    const [perfil, ve] = await Promise.all([supabase.from('profiles').select('role').eq('email', email).maybeSingle(), supabase.rpc('ve_desempeno')])
    return await cargarAlertas(email, { admin, rol: perfil.data?.role || '', veDesempeno: !!ve.data })
  } catch { return [] }
}

/** Facturas vencidas (facturadas, sin cobrar y pasados los días de crédito), solo para quien ve Cobranza. */
async function facturasVencidas() {
  const { data: ve } = await supabase.rpc('ve_desempeno')
  if (!ve) return 0
  const { data, error } = await supabase.from('estimations').select('fecha_factura, fecha_cobro, projects(dias_credito)')
    .eq('status', 'Enviada').not('fecha_factura', 'is', null).is('fecha_cobro', null)
  if (error) return 0
  const hoy = diaIso()
  return (data || []).filter(e => {
    const d = new Date(`${e.fecha_factura}T12:00:00`); const dc = e.projects?.dias_credito; d.setDate(d.getDate() + (dc != null && Number.isFinite(+dc) ? +dc : 30))
    return d.toISOString().slice(0, 10) < hoy
  }).length
}
