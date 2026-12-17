// Sección RH (dic 2026): coordinadores, Dirección General y RH. Cumplimiento del registro de jornada
// (LFT art. 132 fr. XXXIV, disposiciones STPS del 16-dic-2026, art. 804) y de la nueva LFPDPPP (aviso de privacidad).
import { supabase } from './supabase'
import { tipoDia, diasEntre, sumarDias, jornadaMax, topeExtra, HORARIO } from './checador'

export const puedeVerRH = async () => { const { data } = await supabase.rpc('puede_ver_rh'); return !!data }

// ── Datos del patrón ──
export const CLAVES_EMPRESA = [['empresa_razon_social', 'Razón social'], ['empresa_rfc', 'RFC'], ['empresa_registro_patronal', 'Registro patronal (IMSS)']]
export async function cargarEmpresa() {
  const { data } = await supabase.from('app_config').select('clave, valor').in('clave', CLAVES_EMPRESA.map(c => c[0]))
  return Object.fromEntries((data || []).map(r => [r.clave, r.valor || '']))
}
export async function guardarEmpresa(clave, valor) {
  const { error } = await supabase.rpc('guardar_dato_empresa', { p_clave: clave, p_valor: valor })
  if (error) throw error
}

// ── CURP ──
export const CURP_OK = /^[A-Z]{4}[0-9]{6}[HMX][A-Z]{5}[A-Z0-9][0-9]$/
export async function cargarCurps() {
  const { data, error } = await supabase.from('rh_datos_personales').select('email, curp')
  return error ? null : Object.fromEntries((data || []).map(r => [r.email, r.curp || '']))
}
export async function guardarCurp(email, curp) {
  const c = String(curp || '').trim().toUpperCase()
  if (c && !CURP_OK.test(c)) throw new Error('La CURP no tiene el formato correcto (18 caracteres)')
  const { error } = await supabase.from('rh_datos_personales').upsert({ email: email.toLowerCase(), curp: c || null, actualizado_en: new Date().toISOString() })
  if (error) throw error
}

// ── Horas por semana: jornada máxima y tope de horas extra ──
/** [{ email, nombre, jefe_email, semana, horas, dias, esperadas, extra, max, tope, pasaJornada, pasaExtra }] */
export async function cargarHorasSemana(desde, hasta) {
  const { data, error } = await supabase.rpc('horas_semana', { p_desde: desde, p_hasta: hasta })
  if (error) return null
  return (data || []).map(r => {
    // Jornada pactada de BEA: 8 h por día hábil de esa semana (sin festivos ni asuetos)
    const dias = diasEntre(r.semana, sumarDias(r.semana, 6)).filter(f => tipoDia(f) === 'laborable').length
    const esperadas = dias * HORARIO.horas
    const anio = r.semana.slice(0, 4), horas = +r.horas
    const extra = Math.max(0, horas - esperadas)
    return { ...r, horas, esperadas, extra, max: jornadaMax(anio), tope: topeExtra(anio), pasaJornada: horas > jornadaMax(anio), pasaExtra: extra > topeExtra(anio) }
  })
}

// ── Aviso de privacidad ──
export async function avisoVigente() {
  const { data } = await supabase.from('avisos_privacidad').select('*').eq('estado', 'publicado').order('version', { ascending: false }).limit(1).maybeSingle()
  return data || null
}
export async function yaAcepte(version, email) {
  const { data } = await supabase.from('avisos_privacidad_aceptados').select('version').eq('version', version).eq('email', email).maybeSingle()
  return !!data
}
export async function aceptarAviso(version) {
  const { error } = await supabase.from('avisos_privacidad_aceptados').insert({ version })
  if (error && !/duplicate/i.test(error.message)) throw error
}
export async function cargarAvisos() {
  const [a, ac] = await Promise.all([
    supabase.from('avisos_privacidad').select('*').order('version', { ascending: false }),
    supabase.from('avisos_privacidad_aceptados').select('version, email, en'),
  ])
  if (a.error) return null
  return { avisos: a.data || [], aceptados: ac.data || [] }
}
export async function guardarAviso(aviso) {
  const fila = { version: aviso.version, titulo: aviso.titulo, texto: aviso.texto, editado_en: new Date().toISOString() }
  const { error } = await supabase.from('avisos_privacidad').upsert(fila)
  if (error) throw error
}
/** Publica una versión (y retira la anterior). Desde ese momento la BEApp la pide aceptar a todos. */
export async function publicarAviso(version, email) {
  await supabase.from('avisos_privacidad').update({ estado: 'retirado' }).eq('estado', 'publicado').neq('version', version)
  const { error } = await supabase.from('avisos_privacidad').update({ estado: 'publicado', publicado_en: new Date().toISOString(), publicado_por: email }).eq('version', version)
  if (error) throw error
}

// ── Constancias de capacitación y pendientes legales ──
export async function cargarConstancias() {
  const { data, error } = await supabase.from('rh_constancias').select('*').eq('tipo', 'registro_jornada')
  return error ? null : Object.fromEntries((data || []).map(r => [r.email, r]))
}
export async function registrarConstancia(email, fecha, nota) {
  const { error } = await supabase.from('rh_constancias').upsert({ email, tipo: 'registro_jornada', fecha, nota: nota || '' }, { onConflict: 'email,tipo' })
  if (error) throw error
}
export async function quitarConstancia(email) {
  const { error } = await supabase.from('rh_constancias').delete().eq('email', email).eq('tipo', 'registro_jornada')
  if (error) throw error
}
export const ESTADOS_PENDIENTE = [['pendiente', 'Pendiente'], ['en_proceso', 'En proceso'], ['listo', 'Listo']]
export async function cargarPendientes() {
  const { data, error } = await supabase.from('rh_pendientes').select('*').order('orden')
  return error ? null : data || []
}
export async function guardarPendiente(clave, cambios, email) {
  const { error } = await supabase.from('rh_pendientes').update({ ...cambios, actualizado_por: email, actualizado_en: new Date().toISOString() }).eq('clave', clave)
  if (error) throw error
}
