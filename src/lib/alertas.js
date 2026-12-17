// Alertas de la campana (dic 2026). Cada una: { k, txt (texto plano), ir, rojo }.
//  1. Estimación sin enviar: pasó la fecha de corte del mes y el proyecto (con proyección ese mes) no la ha enviado.
//  2. Proyección vacía: faltan 3 días o menos para que se congele el mes y el proyecto activo no tiene proyección.
//  3. Conceptos al 80% de su tope (coordinadores).
//  4. Solicitudes sin respuesta en 48 h: ausencias y correcciones → RH; horas extra → coordinadores.
//  5. Indicadores: faltan 2 días o menos para el cierre y hay áreas sin enviar (Desempeño / Dirección).
//  6. Proyectos sin movimiento en más de 30 días (líder y coordinador del proyecto).
//  7. Aditivas enviadas hace más de 15 días sin respuesta del cliente (líder y coordinador del proyecto).
//  8. Tickets de Help Desk con más de 24 h sin respuesta (quien atiende y, como escalamiento, Dirección).
// Líder / coordinador de un proyecto = project_members con rol 'lider' o 'coordinador'.
import { supabase } from './supabase'
import { fechaCorte, mesDelPeriodo } from '../utils/cierre'
import { fechaCongelamiento, sumarMeses, textoMes } from './proyecciones'
import { cierreDe, fechaCierreTxt } from './cierreIndicadores'
import { SECCIONES_IND } from './indicadores'
import { cargarHorasSemana, puedeVerRH } from './rh'
import { diaIso, lunesDe, sumarDias } from './checador'

const DIA = 86400000
const clave = n => String(n || '').slice(0, 3)
const lista = (xs, max = 4) => xs.slice(0, max).join(', ') + (xs.length > max ? ` y ${xs.length - max} más` : '')
const mesDe = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
const hoyMty = () => new Date(new Date().toLocaleString('en-US', { timeZone: 'America/Monterrey' }))
const soloDia = d => new Date(d.getFullYear(), d.getMonth(), d.getDate())

/** Proyectos activos donde soy líder o coordinador: [{ id, name, rol }] */
async function misProyectos(email) {
  const { data } = await supabase.from('project_members').select('project_id, rol, projects(id, name, status)').eq('email', email).in('rol', ['lider', 'coordinador'])
  const m = new Map()
  for (const r of data || []) if (r.projects?.status === 'Activo') m.set(r.project_id, { id: r.project_id, name: r.projects.name })
  return [...m.values()]
}

async function estimacionesSinEnviar(proys) {
  const hoy = soloDia(hoyMty())
  // Meses cuyo corte ya pasó y todavía no llega el día 10 del mes siguiente (ahí entra "No cobrado")
  const meses = [sumarMeses(mesDe(hoy), -1), mesDe(hoy)].filter(m => {
    const [y, mm] = m.split('-').map(Number)
    return hoy >= soloDia(fechaCorte(y, mm - 1)) && hoy < new Date(y, mm, 10)
  })
  if (!meses.length || !proys.length) return []
  const ids = proys.map(p => p.id)
  const [pr, es] = await Promise.all([
    supabase.from('proyecciones').select('project_id, mes').in('project_id', ids).in('mes', meses).gt('monto', 0),
    supabase.from('estimations').select('project_id, status, period_from, period_to').in('project_id', ids).eq('status', 'Enviada'),
  ])
  const out = []
  for (const m of meses) {
    const conProy = new Set((pr.data || []).filter(x => x.mes === m).map(x => x.project_id))
    const enviada = new Set((es.data || []).filter(e => mesDelPeriodo(e.period_from, e.period_to) === m).map(e => e.project_id))
    const faltan = proys.filter(p => conProy.has(p.id) && !enviada.has(p.id))
    if (faltan.length) out.push({ k: `est-${m}`, rojo: true, ir: '/proyectos', txt: `Estimación de ${textoMes(m).toLowerCase()} sin enviar (ya pasó el corte): ${lista(faltan.map(p => clave(p.name)))}` })
  }
  return out
}

async function proyeccionVacia(proys, email) {
  const hoy = soloDia(hoyMty())
  const m = mesDe(hoy)
  const congela = soloDia(fechaCongelamiento(m))
  const dias = Math.round((congela - hoy) / DIA)
  if (dias < 0 || dias > 3 || !proys.length) return []
  const lideres = await supabase.from('project_members').select('project_id').eq('email', email).eq('rol', 'lider')
  const mios = new Set((lideres.data || []).map(r => r.project_id))
  const candidatos = proys.filter(p => mios.has(p.id))
  if (!candidatos.length) return []
  const { data } = await supabase.from('proyecciones').select('project_id').in('project_id', candidatos.map(p => p.id)).eq('mes', m)
  const con = new Set((data || []).map(r => r.project_id))
  const sin = candidatos.filter(p => !con.has(p.id))
  if (!sin.length) return []
  return [{ k: `proy-${m}`, rojo: dias <= 1, ir: '/proyecciones', txt: `${dias === 0 ? 'Hoy' : `En ${dias} ${dias === 1 ? 'día' : 'días'}`} se congela ${textoMes(m).toLowerCase()} y no tiene proyección: ${lista(sin.map(p => clave(p.name)))}` }]
}

async function cercaDelTope() {
  const { data, error } = await supabase.rpc('conceptos_cerca_tope')
  if (error || !data?.length) return []
  const proys = [...new Set(data.map(r => clave(r.proyecto)))]
  return [{ k: 'cerca-tope', rojo: false, ir: '/track?tab=proyectos', txt: `${data.length} ${data.length === 1 ? 'concepto está' : 'conceptos están'} entre el 80% y el 100% de su tope de horas: ${lista(proys)}` }]
}

async function solicitudesViejas({ admin, coordinador }) {
  const limite = new Date(Date.now() - 2 * DIA).toISOString()
  const out = []
  if (admin) {
    const [a, c] = await Promise.all([
      supabase.from('ausencias').select('id', { count: 'exact', head: true }).eq('estado', 'pendiente').lt('solicitado_en', limite),
      supabase.from('checadas_correcciones').select('id', { count: 'exact', head: true }).eq('estado', 'pendiente').lt('solicitado_en', limite),
    ])
    const n = (a.count || 0) + (c.error ? 0 : c.count || 0)
    if (n) out.push({ k: 'aus-48', rojo: true, ir: '/rh?tab=ausencias', txt: `${n} ${n === 1 ? 'solicitud lleva' : 'solicitudes llevan'} más de 48 h sin respuesta de su jefe (ausencias o correcciones)` })
  }
  if (coordinador) {
    const h = await supabase.from('solicitudes_horas').select('id', { count: 'exact', head: true }).eq('estado', 'pendiente').lt('creado_en', limite)
    if (!h.error && h.count) out.push({ k: 'horas-48', rojo: true, ir: '/track?tab=solicitudes', txt: `${h.count} ${h.count === 1 ? 'solicitud de horas extra lleva' : 'solicitudes de horas extra llevan'} más de 48 h sin respuesta` })
  }
  return out
}

async function indicadoresSinEnviar() {
  const mes = sumarMeses(mesDe(hoyMty()), -1)
  const [cap, env] = await Promise.all([
    supabase.from('indicadores_mes').select('clave, texto').eq('mes', mes).eq('clave', 'cierre'),
    supabase.from('indicadores_envio').select('area, estado').eq('mes', mes),
  ])
  if (env.error) return []
  const cierre = cierreDe(Object.fromEntries((cap.data || []).map(r => [r.clave, r])), mes)
  const falta = new Date(cierre).getTime() - Date.now()
  if (falta <= 0 || falta > 2 * DIA) return []
  const enviadas = new Set((env.data || []).filter(r => r.estado === 'enviada').map(r => r.area))
  const sin = SECCIONES_IND.filter(s => !enviadas.has(s.id))
  if (!sin.length) return []
  return [{ k: `ind-${mes}`, rojo: true, ir: '/indicadores', txt: `Indicadores de ${textoMes(mes).toLowerCase()}: ${sin.length} ${sin.length === 1 ? 'área' : 'áreas'} sin enviar y cierra el ${fechaCierreTxt(cierre)} (${lista(sin.map(s => s.responsable), 3)})` }]
}

async function sinMovimiento(proys) {
  if (!proys.length) return []
  const { data, error } = await supabase.rpc('ultimo_movimiento')
  if (error) return []
  const ult = new Map((data || []).map(r => [r.project_id, r.ultimo]))
  const viejos = proys.filter(p => ult.get(p.id) && Date.now() - new Date(ult.get(p.id)) > 30 * DIA)
  if (!viejos.length) return []
  return [{ k: 'sin-mov', rojo: false, ir: '/proyectos', txt: `${viejos.length} ${viejos.length === 1 ? 'proyecto activo lleva' : 'proyectos activos llevan'} más de 30 días sin movimiento: ${lista(viejos.map(p => clave(p.name)))}` }]
}

async function aditivasSinRespuesta(proys) {
  if (!proys.length) return []
  const { data } = await supabase.from('aditivas').select('id, project_id, number, fecha, status, status_history').in('project_id', proys.map(p => p.id)).eq('status', 'Enviada')
  const viejas = (data || []).filter(a => {
    const env = [...(a.status_history || [])].reverse().find(h => h.status === 'Enviada')
    const desde = env?.date || a.fecha
    return desde && Date.now() - new Date(desde) > 15 * DIA
  })
  if (!viejas.length) return []
  const nombre = id => clave(proys.find(p => p.id === id)?.name)
  return [{ k: 'aditivas-15', rojo: false, ir: `/projects/${viejas[0].project_id}/aditivas`, txt: `${viejas.length} ${viejas.length === 1 ? 'aditiva lleva' : 'aditivas llevan'} más de 15 días enviada sin respuesta del cliente: ${lista(viejas.map(a => `${nombre(a.project_id)} #${String(a.number).padStart(3, '0')}`))}` }]
}

async function ticketsViejos() {
  const { data, error } = await supabase.rpc('tickets_sin_respuesta')
  if (error || !data) return []
  return [{ k: 'tickets-24', rojo: true, ir: '/ayuda?tab=tickets', txt: `${data} ${data === 1 ? 'ticket de Help Desk lleva' : 'tickets de Help Desk llevan'} más de 24 h sin respuesta` }]
}

// 9. Tope semanal (reforma LFT): la semana pasada alguien pasó la jornada máxima o el tope de horas extra.
//    A RH, coordinadores y Dirección (todos) y al jefe directo (su equipo); a la persona, lo suyo.
async function topeSemanal(email) {
  const lunes = sumarDias(lunesDe(diaIso()), -7)
  const filas = await cargarHorasSemana(lunes, sumarDias(lunes, 6))
  if (!filas?.length) return []
  const pasan = filas.filter(r => r.pasaExtra || r.pasaJornada)
  const out = []
  const mia = pasan.find(r => String(r.email).toLowerCase() === email)
  if (mia) out.push({ k: 'tope-mio', rojo: true, ir: '/checador', txt: `La semana pasada checaste ${Math.round(mia.horas)} h: ${mia.pasaExtra ? `más de ${mia.tope} h extra` : `más de la jornada máxima de ${mia.max} h`}. Las horas extra deben estar autorizadas por tu jefe.` })
  const otros = pasan.filter(r => String(r.email).toLowerCase() !== email)
  const rh = otros.length ? await puedeVerRH() : false
  if (otros.length) out.push({ k: 'tope-equipo', rojo: true, ir: rh ? '/rh?tab=horas' : '/checador?tab=perfil', txt: `${otros.length} ${otros.length === 1 ? 'persona pasó' : 'personas pasaron'} el tope semanal de horas la semana pasada: ${lista(otros.map(r => String(r.nombre || '').split(' ')[0]))}` })
  return out
}

/** Todas las alertas que me tocan. Cada una se calcula por separado: si una falla, las demás siguen. */
export async function cargarAlertas(email, { admin = false, rol = '', veDesempeno = false } = {}) {
  const proys = await misProyectos(email).catch(() => [])
  const coordinador = rol === 'coordinador'
  const partes = await Promise.all([
    estimacionesSinEnviar(proys),
    proyeccionVacia(proys, email),
    cercaDelTope(),
    solicitudesViejas({ admin, coordinador }),
    veDesempeno ? indicadoresSinEnviar() : [],
    sinMovimiento(proys),
    aditivasSinRespuesta(proys),
    ticketsViejos(),
    topeSemanal(email),
  ].map(p => Promise.resolve(p).catch(() => [])))
  return partes.flat()
}
