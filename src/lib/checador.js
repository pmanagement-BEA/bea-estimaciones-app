// Checador: franjas de entrada → salida. La fecha de cada franja es el día de la entrada en hora de Monterrey.
import { supabase } from './supabase'
import { festivos } from '../utils/cierre.js'

export const ZONA = 'America/Monterrey'
/** Jornada de referencia (horario Escalón A-NL de Woffu): lunes a viernes hábiles, 8 h con 1 h 15 de comida. */
// Horario BEA: se entra entre 08:00 y 09:00, comida de 13:45 a 15:00 (dos checadas al día) y se sale al juntar 8 h.
// Si llegas a las 08:00 sales a las 17:15; si llegas más tarde, la salida se recorre lo mismo.
export const HORARIO = {
  inicio: '08:00', entradaMax: '09:00', comida: '13:45', regreso: '15:00', fin: '17:15', horas: 8,
  bloques: 'entrada de 08:00 a 09:00 · comida de 13:45 a 15:00 · salida al cumplir 8 h', descanso: '1 h 15 min de comida',
}
const minHM = hm => { const [h, m] = hm.split(':').map(Number); return h * 60 + m }
/** Minuto del día (hora de Monterrey) de un instante. */
export const minutosDelDia = (t = Date.now()) => { const [h, m] = new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Monterrey', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(t)).split(':').map(Number); return h * 60 + m }
/**
 * Hora de salida que le toca según su primera entrada: entrada (no antes de las 08:00) + 8 h + 1 h 15 min de comida.
 * Si entra durante la comida, cuenta desde las 15:00; si entra después de la comida, entrada + 8 h (ya no hay comida).
 */
export function salidaEsperada(entrada) {
  if (!entrada) return null
  const m = minutosDelDia(entrada)
  const comida = minHM(HORARIO.comida), regreso = minHM(HORARIO.regreso), jornada = HORARIO.horas * 60
  const sale = m <= comida ? Math.max(m, minHM(HORARIO.inicio)) + jornada + (regreso - comida) : Math.max(m, regreso) + jornada
  return new Date(new Date(entrada).getTime() + (sale - m) * 60000)
}
/** ¿Esta salida es la de comida? Primera salida del día, entre 13:00 y la hora de regreso. */
export const esSalidaComida = (franjasHoy, t = Date.now()) => franjasHoy.length === 1 && minutosDelDia(t) >= 13 * 60 && minutosDelDia(t) < minHM(HORARIO.regreso)

// Días propios de BEA (tabla calendario_bea): { 'YYYY-MM-DD': { nombre, tipo: 'festivo' | 'evento' } }
let DIAS_BEA = {}
export const setCalendarioBea = filas => { DIAS_BEA = Object.fromEntries((filas || []).map(f => [f.fecha, f])) }
export const diaBea = f => DIAS_BEA[f] || null

/** Nombres de los festivos de ley (los mismos que calcula utils/cierre.js). */
function nombreFestivoLey(f) {
  const [, m, d] = f.split('-').map(Number)
  const lunes = fechaLocal(f).getDay() === 1
  if (m === 1 && d === 1) return 'Año Nuevo'
  if (m === 2 && lunes && d <= 7) return 'Día de la Constitución'
  if (m === 3 && lunes && d >= 15 && d <= 21) return 'Natalicio de Benito Juárez'
  if (m === 5 && d === 1) return 'Día del Trabajo'
  if (m === 9 && d === 16) return 'Día de la Independencia'
  if (m === 10 && d === 1) return 'Transmisión del Poder Ejecutivo'
  if (m === 11 && lunes && d >= 15 && d <= 21) return 'Aniversario de la Revolución'
  if (m === 12 && d === 25) return 'Navidad'
  return 'Festivo'
}
const H = 3600000

/** 'YYYY-MM-DD' de una fecha en hora de Monterrey. */
export const diaIso = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: ZONA, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d)
/** 'HH:MM' (24 h) de un instante en hora de Monterrey. */
export const hhmm = t => (t ? new Intl.DateTimeFormat('en-GB', { timeZone: ZONA, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(t)) : '')
export const hhmmss = t => (t ? new Intl.DateTimeFormat('en-GB', { timeZone: ZONA, hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).format(new Date(t)) : '')
export const hora = t => (t ? new Date(t).toLocaleTimeString('es-MX', { timeZone: ZONA, hour: '2-digit', minute: '2-digit' }) : '')
export const mayuscula = t => (t ? t[0].toUpperCase() + t.slice(1) : t)
const fechaLocal = f => new Date(f + 'T12:00:00')
export const textoDia = f => mayuscula(fechaLocal(f).toLocaleDateString('es-MX', { weekday: 'short', day: 'numeric', month: 'short' }).replace(/\./g, ''))
export const textoDiaLargo = f => mayuscula(fechaLocal(f).toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }))
export const fechaHora = t => new Date(t).toLocaleString('es-MX', { timeZone: ZONA, day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

/** Instante (ISO) de 'YYYY-MM-DD' + 'HH:MM' en hora de Monterrey. */
export function aInstante(fecha, hm) {
  const supuesto = new Date(`${fecha}T${hm}:00Z`)
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: ZONA, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
    .formatToParts(supuesto).map(x => [x.type, x.value]))
  const comoLocal = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute, +p.second)
  return new Date(supuesto.getTime() - (comoLocal - supuesto.getTime())).toISOString()
}

export const sumarDias = (f, n) => { const d = fechaLocal(f); d.setDate(d.getDate() + n); return diaIsoLocal(d) }
const diaIsoLocal = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
export function lunesDe(f) { const d = fechaLocal(f); const w = (d.getDay() + 6) % 7; d.setDate(d.getDate() - w); return diaIsoLocal(d) }
export function diasEntre(desde, hasta) { const out = []; for (let f = desde; f <= hasta; f = sumarDias(f, 1)) out.push(f); return out }

/** 'laborable' | 'descanso' (fin de semana) | 'festivo' */
export function tipoDia(f) {
  const d = fechaLocal(f)
  if (d.getDay() === 0 || d.getDay() === 6) return 'descanso'
  if (DIAS_BEA[f]?.tipo === 'festivo') return 'festivo'
  return festivos(d.getFullYear()).has(f) ? 'festivo' : 'laborable'
}
/** Nombre del festivo o evento del día ('' si no hay). */
export function nombreDia(f) {
  if (DIAS_BEA[f]) return DIAS_BEA[f].nombre
  return festivos(fechaLocal(f).getFullYear()).has(f) ? nombreFestivoLey(f) : ''
}
export const esEvento = f => DIAS_BEA[f]?.tipo === 'evento'
/** Winter break / Summer break del Calendario de BEA: 'winter' | 'summer' | null */
export const temporadaDia = f => (['winter', 'summer'].includes(DIAS_BEA[f]?.tipo) ? DIAS_BEA[f].tipo : null)
// Los dos en naranja (pedido de Dirección, dic 2026)
export const TEMPORADAS = { winter: { nombre: 'Winter break', color: '#F97316', icono: '❄' }, summer: { nombre: 'Summer break', color: '#F97316', icono: '☀' } }
export const diasBea = () => Object.values(DIAS_BEA)

// Motivos de ausencia { id: { nombre, color } } para pintar los días con ausencia aprobada
let MOTIVOS = {}
export const setMotivosAusencia = lista => { MOTIVOS = Object.fromEntries((lista || []).map(m => [m.id, m])) }
export const motivoAusencia = id => MOTIVOS[id] || null
const ausenciaDelDia = (f, ausencias) => ausencias.find(a => a.inicio <= f && a.fin >= f) || null
export const esperadasDia = f => (tipoDia(f) === 'laborable' ? HORARIO.horas * H : 0)

/** Milisegundos de una franja; abierta de hoy cuenta hasta ahora, abierta de otro día no cuenta. */
export function duracion(c, ahora = Date.now()) {
  if (c.salida) return new Date(c.salida) - new Date(c.entrada)
  return c.fecha === diaIso() ? Math.max(0, ahora - new Date(c.entrada)) : 0
}
export const sinSalida = c => !c.salida && c.fecha !== diaIso()
export const abierta = c => !c.salida && c.fecha === diaIso()

/** 7 h 05 min · con signo: +0 h 21 min / −1 h 10 min */
export function textoHoras(ms, signo = false) {
  const neg = ms < 0
  const min = Math.round(Math.abs(ms) / 60000)
  const h = Math.floor(min / 60), m = min % 60
  const t = h ? `${h} h ${String(m).padStart(2, '0')} min` : `${m} min`
  return signo ? `${neg ? '−' : min ? '+' : ''}${t}` : (neg ? '−' : '') + t
}

/** Resumen de un día: franjas ordenadas, primera entrada, última salida, descansos, horas, esperadas y diferencia. */
export function resumenDia(fecha, franjas = [], ediciones = [], ahora = Date.now(), ausencias = []) {
  const fs = [...franjas].sort((a, b) => String(a.entrada).localeCompare(String(b.entrada)))
  const ms = fs.reduce((s, c) => s + duracion(c, ahora), 0)
  let descansos = 0
  for (let i = 1; i < fs.length; i++) if (fs[i - 1].salida) descansos += Math.max(0, new Date(fs[i].entrada) - new Date(fs[i - 1].salida))
  const ultima = fs.at(-1)
  const ausencia = esperadasDia(fecha) ? ausenciaDelDia(fecha, ausencias) : null
  const esperadas = ausencia ? 0 : esperadasDia(fecha)
  const hoy = diaIso()
  return {
    fecha, franjas: fs, ms, descansos, esperadas, tipo: tipoDia(fecha), ausencia,
    entrada: fs[0]?.entrada || null,
    salida: ultima ? (ultima.salida || (abierta(ultima) ? 'ahora' : null)) : null,
    // Hoy no se cuenta como faltante hasta que termine el día
    diferencia: fecha === hoy ? (ms > esperadas ? ms - esperadas : 0) : ms - esperadas,
    sinSalida: fs.filter(sinSalida).length,
    ediciones: ediciones.filter(e => e.fecha === fecha).sort((a, b) => String(b.hecho_en).localeCompare(String(a.hecho_en))),
  }
}

/** Días de un rango (hasta hoy como máximo), del más reciente al más viejo, con su resumen. */
export function diasDelRango(desde, hasta, checadas, ediciones = [], ahora = Date.now(), ausencias = []) {
  const tope = hasta < diaIso() ? hasta : diaIso()
  if (tope < desde) return []
  const porFecha = new Map()
  for (const c of checadas) { if (!porFecha.has(c.fecha)) porFecha.set(c.fecha, []); porFecha.get(c.fecha).push(c) }
  return diasEntre(desde, tope).reverse().map(f => resumenDia(f, porFecha.get(f) || [], ediciones, ahora, ausencias))
}

/** Total de un periodo: horas hechas, esperadas a la fecha y en todo el periodo, días trabajados, sin salida, editados. */
export function resumenPeriodo(desde, hasta, checadas, ediciones = [], ahora = Date.now(), ausencias = []) {
  const dentro = checadas.filter(c => c.fecha >= desde && c.fecha <= hasta)
  const dias = diasDelRango(desde, hasta, dentro, ediciones.filter(e => e.fecha >= desde && e.fecha <= hasta), ahora, ausencias)
  const hoy = diaIso()
  const esperadasFecha = dias.reduce((s, d) => s + (d.fecha < hoy ? d.esperadas : 0), 0)
  const esperadasTotal = diasEntre(desde, hasta).reduce((s, f) => s + (ausenciaDelDia(f, ausencias) ? 0 : esperadasDia(f)), 0)
  const ms = dias.reduce((s, d) => s + d.ms, 0)
  const msAntesDeHoy = dias.reduce((s, d) => s + (d.fecha < hoy ? d.ms : 0), 0)
  const trabajados = dias.filter(d => d.ms > 0).length
  return {
    ms, esperadasFecha, esperadasTotal, trabajados,
    diferencia: msAntesDeHoy - esperadasFecha,
    promedio: trabajados ? ms / trabajados : 0,
    sinSalida: dias.reduce((s, d) => s + d.sinSalida, 0),
    editados: dias.filter(d => d.ediciones.length).length,
    diasAusencia: dias.filter(d => d.ausencia).length,
    dias,
  }
}

/** Primer y último día de un mes 'YYYY-MM'. */
export function rangoDelMes(mes) {
  const [y, m] = mes.split('-').map(Number)
  return { desde: `${mes}-01`, hasta: `${mes}-${String(new Date(y, m, 0).getDate()).padStart(2, '0')}` }
}

async function todas(tabla, armar) {
  const out = []
  for (let i = 0; ; i += 1000) {
    const { data, error } = await armar(supabase.from(tabla).select('*')).range(i, i + 999)
    if (error) throw error
    out.push(...(data || []))
    if (!data || data.length < 1000) return out
  }
}

/** Franjas vigentes (sin las borradas) y ediciones de un rango; de una persona o de todas (solo admin). */
export async function cargarChecadas({ desde, hasta, email = null }) {
  const [checadas, ediciones, ausencias, eventos, correcciones] = await Promise.all([
    todas('checadas', q => { q = q.gte('fecha', desde).lte('fecha', hasta).eq('borrada', false); return (email ? q.eq('email', email) : q).order('entrada', { ascending: true }) }),
    todas('checadas_ediciones', q => { q = q.gte('fecha', desde).lte('fecha', hasta); return (email ? q.eq('email', email) : q).order('hecho_en', { ascending: false }) }),
    // Ausencias aprobadas que tocan el rango (si la tabla todavía no existe, sin ausencias)
    todas('ausencias', q => { q = q.eq('estado', 'aprobada').lte('inicio', hasta).gte('fin', desde); return (email ? q.eq('email', email) : q).order('inicio') }).catch(() => []),
    // Registro de jornada (LFT) y correcciones pedidas; si la migración todavía no está, vacío
    todas('checadas_eventos', q => { q = q.gte('fecha', desde).lte('fecha', hasta); return (email ? q.eq('email', email) : q).order('id', { ascending: true }) }).catch(() => []),
    todas('checadas_correcciones', q => { q = q.gte('fecha', desde).lte('fecha', hasta); return (email ? q.eq('email', email) : q).order('solicitado_en', { ascending: false }) }).catch(() => []),
  ])
  return { checadas, ediciones, ausencias, eventos, correcciones }
}

// ── Registro de jornada conforme a la LFT (art. 132 fr. XXXIV) ──
// Cada checada deja un evento en checadas_eventos: hora del servidor, ubicación (si la persona la permite), dispositivo y
// un sello encadenado. La bitácora no se puede cambiar ni borrar; las correcciones las aprueba el jefe directo.

export const VERSION_AVISO = 'checador-v1-2026-12'
const CLAVE_AVISO = e => `bea_aviso_checador:${e}`

/** Aviso de privacidad aceptado: { version, ubicacion } o null. */
export async function cargarConsentimiento(email) {
  const { data, error } = await supabase.from('checador_consentimiento').select('version, ubicacion').eq('email', email).maybeSingle()
  if (!error) return data?.version === VERSION_AVISO ? data : null
  try { const x = JSON.parse(localStorage.getItem(CLAVE_AVISO(email)) || 'null'); return x?.version === VERSION_AVISO ? x : null } catch { return null }
}

export async function guardarConsentimiento(email, ubicacion) {
  const fila = { email, version: VERSION_AVISO, ubicacion, aceptado_en: new Date().toISOString() }
  const { error } = await supabase.from('checador_consentimiento').upsert(fila)
  try { localStorage.setItem(CLAVE_AVISO(email), JSON.stringify(fila)) } catch { /* sin almacenamiento */ }
  return !error
}

/** Ubicación del navegador para la checada: { lat, lon, precision } o null (sin permiso, sin señal o tarda más de 8 s). */
export function obtenerUbicacion() {
  if (typeof navigator === 'undefined' || !navigator.geolocation) return Promise.resolve(null)
  return new Promise(res => {
    const t = setTimeout(() => res(null), 9000)
    navigator.geolocation.getCurrentPosition(
      p => { clearTimeout(t); res({ lat: p.coords.latitude, lon: p.coords.longitude, precision: p.coords.accuracy }) },
      () => { clearTimeout(t); res(null) },
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 60000 })
  })
}

/** Texto corto del dispositivo (navegador y sistema). */
export function dispositivo() {
  const ua = typeof navigator === 'undefined' ? '' : navigator.userAgent || ''
  const so = /iPhone|iPad/.test(ua) ? 'iOS' : /Android/.test(ua) ? 'Android' : /Mac OS X/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : 'Otro'
  const nav = /Edg\//.test(ua) ? 'Edge' : /CriOS|Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : /Firefox\//.test(ua) ? 'Firefox' : 'Navegador'
  return `${nav} · ${so}${/Mobi/.test(ua) ? ' · celular' : ''}`
}

/** Checa entrada o salida. Con ubicación si la persona la permitió. Si la migración LFT no está, checa como antes. */
export async function checarAhora({ ubicacion = false } = {}) {
  const pos = ubicacion ? await obtenerUbicacion() : null
  const args = { p_nota: '', p_lat: pos?.lat ?? null, p_lon: pos?.lon ?? null, p_precision: pos?.precision ?? null, p_dispositivo: dispositivo() }
  let { data, error } = await supabase.rpc('checar', args)
  if (error && /function|parameter|argument/i.test(error.message) && /checar/i.test(error.message)) ({ data, error } = await supabase.rpc('checar'))
  if (error) throw error
  return { checada: data, conUbicacion: !!pos }
}

export const TIPO_EVENTO = { entrada: 'Entrada', salida: 'Salida', correccion: 'Corrección' }
export const ORIGEN_EVENTO = { reloj: 'Checador', correccion: 'Corrección aprobada', rh: 'Corrección de RH', woffu: 'Importado de Woffu', historico: 'Registro anterior' }
export const ligaMapa = e => (e.lat != null ? `https://www.google.com/maps?q=${e.lat},${e.lon}` : null)

const celdaCsv = v => { const t = v == null ? '' : String(v); return /[",\n;]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t }
const filaCsv = a => a.map(celdaCsv).join(',')

/** CSV del registro de jornada (bitácora) para entregar a la persona o a la autoridad. */
export function csvRegistro(eventos, nombres = {}) {
  const fechaHoraLarga = t => new Date(t).toLocaleString('es-MX', { timeZone: ZONA, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' })
  const cab = ['Persona', 'Correo', 'Día', 'Fecha y hora (Monterrey)', 'Evento', 'Origen', 'Latitud', 'Longitud', 'Precisión (m)', 'Dispositivo', 'Registrado por', 'Detalle', 'Sello']
  const filas = eventos.map(e => [
    nombres[e.email] || e.email, e.email, e.fecha, fechaHoraLarga(e.momento), TIPO_EVENTO[e.tipo] || e.tipo, ORIGEN_EVENTO[e.origen] || e.origen,
    e.lat ?? '', e.lon ?? '', e.precision_m ?? '', e.dispositivo || '', nombres[e.registrado_por] || e.registrado_por || '',
    e.tipo === 'correccion' ? `Motivo: ${e.detalle?.motivo || ''}` : '', e.hash,
  ])
  return '\ufeff' + [filaCsv(cab), ...filas.map(filaCsv)].join('\n')
}

/** CSV de la jornada por día (entrada, salida, horas) a partir de los días de resumenPeriodo. */
// ── Reglas legales de la jornada (reforma LFT 2026 y disposiciones STPS del 16-dic-2026) ──
// Jornada máxima semanal y tope de horas extra por semana, por año.
export const JORNADA_MAX = { 2026: 48, 2027: 46, 2028: 44, 2029: 42, 2030: 40 }
export const TOPE_EXTRA = { 2026: 9, 2027: 9, 2028: 10, 2029: 11, 2030: 12 }
export const jornadaMax = anio => JORNADA_MAX[Math.min(2030, Math.max(2026, +anio))]
export const topeExtra = anio => TOPE_EXTRA[Math.min(2030, Math.max(2026, +anio))]
export const FALLA_SISTEMA = '[Falla del sistema]'

/** Horas normales y extra de un día: lo que pasa de lo esperado (8 h en día hábil; todo en día no laborable) es extra. */
export function horasDelDia(d) {
  const normales = Math.min(d.ms, d.esperadas || 0)
  return { normales, extra: Math.max(0, d.ms - normales) }
}

/** Incidencias de un día para el registro de jornada (faltas, retardos, ausencias, olvido de checada, falla del sistema…). */
export function incidenciasDia(d, hoy = diaIso()) {
  const out = []
  if (d.ausencia) out.push(motivoAusencia(d.ausencia.motivo_id)?.nombre || 'Ausencia justificada')
  if (d.esperadas > 0 && !d.ausencia && d.fecha < hoy && d.ms === 0) out.push('Falta')
  if (d.entrada && d.esperadas > 0 && minutosDelDia(d.entrada) > minHM(HORARIO.entradaMax)) out.push('Retardo')
  if (d.sinSalida) out.push('Olvido de checada (sin salida)')
  if (d.esperadas > 0 && d.fecha < hoy && d.franjas.length === 1 && d.ms > 0) out.push('No checó comida')
  if (d.esperadas > 0 && d.fecha < hoy && d.ms > 0 && d.ms < d.esperadas && !d.ausencia) out.push('Jornada incompleta')
  if (d.esperadas === 0 && d.ms > 0) out.push('Trabajo en día no laborable')
  if ((d.ediciones || []).some(e => String(e.motivo || '').includes(FALLA_SISTEMA))) out.push('Falla del sistema')
  else if ((d.ediciones || []).length) out.push('Corrección aprobada')
  return out
}

export function csvJornada(dias, nombre, correo) {
  const cab = ['Persona', 'Correo', 'Día', 'Tipo de día', 'Entrada', 'Salida', 'Horas', 'Horas normales', 'Horas extra', 'Esperadas', 'Diferencia', 'Franjas (descansos entre ellas)', 'Incidencias', 'Editado']
  const h = ms => (ms / 3600000).toFixed(2)
  const filas = [...dias].reverse().map(d => [nombre, correo, d.fecha, d.tipo, d.entrada ? hhmm(d.entrada) : '', d.salida && d.salida !== 'ahora' ? hhmm(d.salida) : d.salida === 'ahora' ? 'dentro' : '',
    h(d.ms), h(horasDelDia(d).normales), h(horasDelDia(d).extra), h(d.esperadas || 0), h(d.diferencia || 0), d.franjas.map(f => `${hhmm(f.entrada)}-${f.salida ? hhmm(f.salida) : ''}`).join(' '), incidenciasDia(d).join('; '), d.ediciones.length ? 'sí' : ''])
  return '\ufeff' + [filaCsv(cab), ...filas.map(filaCsv)].join('\n')
}

/** Descarga un texto como archivo. */
export function descargarTexto(texto, nombre, tipo = 'text/csv;charset=utf-8') {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([texto], { type: tipo }))
  a.download = nombre
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}
