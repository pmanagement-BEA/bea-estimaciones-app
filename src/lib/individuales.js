// Indicadores individuales: cada persona con sus horas desglosadas (proyecto, actividad, directas e indirectas),
// lo que generó (su parte, por horas, de lo estimado de cada proyecto) y, solo para quien ve costos,
// lo que cuesta, su margen y su múltiplo. Mismas reglas que Desempeño y Finanzas; solo lee.
import { supabase } from './supabase'
import { cargarDesempeno, calcularDesempeno, diasHabiles, AREAS } from './desempeno'
import { cargarCostos, costoDe, puedeVerCostos } from './finanzas'
import { esIndirecto, duracionMs, mesDe, H } from './track'
import { analisisRC, rcPersona } from './rcop43'

const lower = s => String(s || '').toLowerCase().trim()

export async function cargarIndividuales(mes) {
  const [datos, permisoCostos] = await Promise.all([cargarDesempeno(mes), puedeVerCostos().catch(() => ({ ve: false }))])
  const costos = permisoCostos.ve ? await cargarCostos(mes).catch(() => null) : null
  // Nombres de las actividades de Track del periodo
  const ids = [...new Set(datos.registros.map(r => r.actividad_id).filter(Boolean))]
  let actividades = {}
  if (ids.length) {
    const { data } = await supabase.from('track_actividades').select('id, nombre').in('id', ids.slice(0, 900))
    actividades = Object.fromEntries((data || []).map(a => [String(a.id), a.nombre]))
  }
  return { mes, datos, costos, veCostos: !!permisoCostos.ve && !!costos, actividades }
}

/** Devuelve { r, personas: [...], meses } con todo lo de cada persona. */
export function calcularIndividuales({ mes, datos, costos, veCostos, actividades }, hoy = new Date()) {
  const r = calcularDesempeno(datos, hoy)
  const tpPorId = new Map(datos.tps.map(t => [String(t.id), t]))
  const proyPorId = new Map(r.todos.map(x => [x.p.id, x]))
  const meses = r.meses
  const listaCostos = costos?.costos || []
  let rc = null
  try { rc = analisisRC(datos, r) } catch (e) { console.error(e) }

  // Horas de cada área por proyecto de la app y mes: lo estimado de un área se reparte solo entre las horas de esa área
  const horasArea = {}
  for (const g of r.personas) {
    if (!AREAS.includes(g.area)) continue
    for (const m of meses) for (const [tp, h] of Object.entries(g.meses[m]?.porProyecto || {})) {
      const pid = tpPorId.get(String(tp))?.project_id
      if (pid) { const k = `${m}|${pid}|${g.area}`; horasArea[k] = (horasArea[k] || 0) + h }
    }
  }
  const estimadoProyMes = (x, m) => Object.values(x.cobradoMeses[m] || {}).reduce((a, b) => a + b, 0)
  const estimadoArea = (x, m, area) => x.cobradoMeses[m]?.[area] || 0

  // Actividades del mes por persona: Toggl (histórico por actividad) + Track
  const actsDe = {}
  const sumarAct = (email, nombre, tp, h) => {
    if (!(h > 0)) return
    const k = lower(email); const o = (actsDe[k] ||= {})
    const clave = nombre || 'Sin actividad'
    const x = (o[clave] ||= { nombre: clave, proyecto: tp?.nombre || '', indirecta: esIndirecto(tp), h: 0 })
    x.h += h
  }
  for (const a of datos.historicoAct || []) if (a.mes === mes) {
    const tp = tpPorId.get(String(a.track_actividades?.proyecto_id))
    sumarAct(a.email, a.track_actividades?.nombre, tp, (+a.segundos || 0) / 3600)
  }
  for (const reg of datos.registros || []) if (mesDe(reg) === mes) {
    const tp = tpPorId.get(String(reg.proyecto_id))
    sumarAct(reg.email, actividades[String(reg.actividad_id)] || (reg.descripcion || '').trim() || tp?.nombre, tp, duracionMs(reg) / H)
  }

  const personas = r.personas.filter(g => g.activo || meses.some(m => g.meses[m]?.total > 0)).map(g => {
    const porMes = meses.map(m => {
      const mm = g.meses[m] || { total: 0, indirectas: 0, porProyecto: {} }
      const cap = diasHabiles(m, hoy) * 8
      let generado = 0
      const proyectos = []
      for (const [tp, h] of Object.entries(mm.porProyecto || {})) {
        const t = tpPorId.get(String(tp))
        const x = t?.project_id && proyPorId.get(t.project_id)
        const deArea = AREAS.includes(g.area)
        const est = x && x.moneda === 'MXN' && deArea ? estimadoArea(x, m, g.area) : 0
        const hArea = x && deArea ? horasArea[`${m}|${x.p.id}|${g.area}`] || 0 : 0
        const parte = hArea > 0 ? est * h / hArea : 0
        generado += parte
        proyectos.push({ tp: t, x, nombre: x?.p.name || t?.nombre || 'Proyecto de Track', h, generado: parte, estimadoProyecto: est, pctHorasProyecto: hArea > 0 ? h / hArea * 100 : null, indirecto: esIndirecto(t) })
      }
      const costo = veCostos ? costoDe(listaCostos, g.email, m) : null
      return {
        mes: m, horas: mm.total, indirectas: mm.indirectas, directas: mm.total - mm.indirectas,
        utilizacion: cap > 0 ? mm.total / cap * 100 : null, cap,
        generado, porHora: mm.total > 0 ? generado / mm.total : null,
        costo, costoHora: costo != null && cap > 0 ? costo / cap : null,
        margen: costo != null ? generado - costo : null, multiplo: costo > 0 ? generado / costo : null,
        proyectos: proyectos.sort((a, b) => b.h - a.h),
      }
    })
    const actual = porMes.at(-1)
    const ult3 = porMes.slice(-3)
    const suma = (l, k) => l.reduce((s, x) => s + (x[k] || 0), 0)
    const lider = (g.proyectosLider || []).map(x => ({
      x, estimadoMes: estimadoProyMes(x, mes), proyectadoMes: Object.values(x.proyectadoMeses[mes] || {}).reduce((a, b) => a + b, 0),
      avance: x.conDescuento > 0 ? x.acumulado / x.conDescuento * 100 : null, eficiencia: x.eficiencia, horasReales: x.horasReales, horasEstimadas: x.horasEstimadas,
    }))
    const atrasos = r.atrasos.filter(a => (g.proyectosLider || []).some(x => x.p.id === a.proyecto.id))
    return {
      clave: g.clave, email: g.email, nombre: g.nombre, area: g.area || 'Sin área', activo: g.activo,
      actual, porMes,
      tres: { horas: suma(ult3, 'horas'), generado: suma(ult3, 'generado'), costo: ult3.every(x => x.costo != null) ? suma(ult3, 'costo') : null },
      actividades: Object.values(actsDe[lower(g.email)] || {}).sort((a, b) => b.h - a.h),
      sinConcepto: g.sinConcepto || 0,
      lider, atrasos,
      rc: rc ? rcPersona(rc, r, datos, g) : null,
    }
  }).sort((a, b) => b.actual.generado - a.actual.generado || b.actual.horas - a.actual.horas)

  // Promedios del equipo operativo para comparar a cada quien
  const operativas = personas.filter(p => AREAS.includes(p.area) && p.actual.horas > 0)
  const prom = k => (operativas.length ? operativas.reduce((s, p) => s + (p.actual[k] || 0), 0) / operativas.length : null)
  const equipo = { horas: prom('horas'), utilizacion: prom('utilizacion'), generado: prom('generado'), porHora: prom('porHora'), personas: operativas.length }
  return { r, personas, meses, equipo, veCostos }
}
