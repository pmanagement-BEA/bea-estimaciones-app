// Finanzas (solo Dirección / Finanzas: public.ve_costos()): costo por persona, egresos, margen por
// proyecto, rentabilidad por persona y punto de equilibrio. Tablas nuevas; solo lee lo demás.
import { supabase } from './supabase'
import { todas } from './track'
import { diasHabiles, AREAS } from './desempeno'
import { sumarMeses } from './proyecciones'

const lower = s => String(s || '').toLowerCase().trim()
const mxn = o => (o?.MXN || 0)

export async function puedeVerCostos() {
  const { data, error } = await supabase.rpc('ve_costos')
  if (error) return { ve: false, sinFuncion: /ve_costos/.test(error.message || '') || error.code === 'PGRST202' }
  return { ve: data === true }
}

export async function cargarCostos(mes) {
  const desde = sumarMeses(mes, -11)
  const [costos, egresos] = await Promise.all([
    todas(() => supabase.from('costos_personal').select('*')),
    todas(() => supabase.from('egresos_mes').select('*').gte('mes', desde).lte('mes', mes).order('mes')),
  ])
  return { costos, egresos }
}

/** Totales de egresos (sin detalle) para quien ve Indicadores. Si la función no existe, vacío. */
export async function egresosTotales(desde, hasta) {
  const { data, error } = await supabase.rpc('egresos_totales', { p_desde: desde, p_hasta: hasta })
  return error ? [] : data || []
}

export async function guardarCosto(email, desde, costo) {
  if (costo === '' || costo == null) {
    const { error } = await supabase.from('costos_personal').delete().eq('email', lower(email)).eq('desde', desde)
    if (error) throw error
    return null
  }
  const { data, error } = await supabase.from('costos_personal').upsert({ email: lower(email), desde, costo_mensual: Number(costo) }, { onConflict: 'email,desde' }).select().single()
  if (error) throw error
  return data
}
export async function agregarEgresos(filas) {
  const { data, error } = await supabase.from('egresos_mes').insert(filas).select()
  if (error) throw error
  return data
}
export async function borrarEgreso(id) {
  const { error } = await supabase.from('egresos_mes').delete().eq('id', id)
  if (error) throw error
}

/** Costo mensual vigente de una persona en un mes (el registro más reciente con desde ≤ mes). */
export function costoDe(costos, email, mes) {
  const e = lower(email)
  let mejor = null
  for (const c of costos) if (c.email === e && c.desde <= mes && (!mejor || c.desde > mejor.desde)) mejor = c
  return mejor ? +mejor.costo_mensual : null
}

/**
 * r: resultado de calcularDesempeno. Devuelve rentabilidad por persona, margen por proyecto y empresa.
 * Ingreso de una persona = su parte (por horas) de lo estimado de cada proyecto en el mes.
 * Costo por hora = costo mensual ÷ (días hábiles × 8 h).
 */
export function calcularFinanzas(r, datos, { costos, egresos }) {
  const mes = r.mes
  const tpProyecto = new Map(datos.tps.map(t => [String(t.id), t.project_id]))
  const porId = new Map(r.todos.map(x => [x.p.id, x]))

  const enMes = m => {
    const cap = diasHabiles(m) * 8
    // Horas por proyecto de la app en el mes (de todas las personas) para repartir el ingreso
    const horasProy = {}
    for (const g of r.personas) for (const [tp, h] of Object.entries(g.meses[m]?.porProyecto || {})) {
      const pid = tpProyecto.get(String(tp)); if (pid) horasProy[pid] = (horasProy[pid] || 0) + h
    }
    const personas = r.personas.filter(g => (g.meses[m]?.total || 0) > 0 || (g.activo && costoDe(costos, g.email, m) != null)).map(g => {
      const mm = g.meses[m] || { total: 0, indirectas: 0, porProyecto: {} }
      const costo = costoDe(costos, g.email, m)
      const costoHora = costo != null && cap > 0 ? costo / cap : null
      let ingreso = 0
      const proyectos = []
      for (const [tp, h] of Object.entries(mm.porProyecto)) {
        const pid = tpProyecto.get(String(tp)); const x = pid && porId.get(pid)
        if (!x || x.moneda !== 'MXN') continue
        const est = Object.values(x.cobradoMeses[m] || {}).reduce((a, b) => a + b, 0)
        const parte = horasProy[pid] > 0 ? est * h / horasProy[pid] : 0
        ingreso += parte
        proyectos.push({ p: x.p, h, ingreso: parte })
      }
      return {
        email: g.email, nombre: g.nombre, area: g.area, horas: mm.total, directas: mm.total - mm.indirectas, indirectas: mm.indirectas,
        costo, costoHora, ingreso, margen: costo != null ? ingreso - costo : null,
        multiplo: costo > 0 ? ingreso / costo : null, utilizacion: cap > 0 ? (mm.total - mm.indirectas) / cap * 100 : null,
        proyectos: proyectos.sort((a, b) => b.ingreso - a.ingreso),
      }
    })
    return { personas, horasProy, cap }
  }

  const actual = enMes(mes)
  // Margen por proyecto en los 12 meses: ingreso estimado − costo de las horas de cada persona (a su costo por hora de ese mes)
  const margenProyecto = {}
  for (const m of r.meses) {
    const cap = diasHabiles(m) * 8
    for (const g of r.personas) {
      const costo = costoDe(costos, g.email, m)
      const ch = costo != null && cap > 0 ? costo / cap : null
      for (const [tp, h] of Object.entries(g.meses[m]?.porProyecto || {})) {
        const pid = tpProyecto.get(String(tp)); if (!pid) continue
        const x = (margenProyecto[pid] ||= { horas: 0, costo: 0, horasSinCosto: 0 })
        x.horas += h
        if (ch != null) x.costo += h * ch; else x.horasSinCosto += h
      }
    }
  }
  const proyectos = r.todos.filter(x => x.moneda === 'MXN' && (margenProyecto[x.p.id]?.horas || 0) > 0).map(x => {
    const mp = margenProyecto[x.p.id]
    const ingreso = r.meses.reduce((s, m) => s + Object.values(x.cobradoMeses[m] || {}).reduce((a, b) => a + b, 0), 0)
    // Si ninguna de sus horas tiene costo capturado, no hay margen que mostrar
    const sinDato = mp.horasSinCosto >= mp.horas - 0.01
    return { x, ingreso, horas: mp.horas, costo: mp.costo, horasSinCosto: mp.horasSinCosto, margen: sinDato ? null : ingreso - mp.costo, pctMargen: !sinDato && ingreso > 0 ? (ingreso - mp.costo) / ingreso * 100 : null }
  }).sort((a, b) => (a.pctMargen ?? 999) - (b.pctMargen ?? 999))

  // Empresa: egresos del mes (capturados) o, si no hay, la nómina cargada como aproximación
  const egresosMes = egresos.filter(e => e.mes === mes)
  const egresoTotal = egresosMes.reduce((s, e) => s + (+e.monto || 0), 0)
  const egresoFijo = egresosMes.filter(e => e.fijo).reduce((s, e) => s + (+e.monto || 0), 0)
  const nomina = r.personas.filter(g => g.activo !== false).reduce((s, g) => s + (costoDe(costos, g.email, mes) || 0), 0)
  const estimado = mxn(r.totales.cobrado)
  const baseEgresos = egresoTotal > 0 ? egresoTotal : nomina
  const serieEgresos = r.meses.map(m => ({ mes: m, egresos: egresos.filter(e => e.mes === m).reduce((s, e) => s + (+e.monto || 0), 0), estimado: mxn(r.tendencia.find(t => t.mes === m)?.cobrado) }))
  const sinCosto = actual.personas.filter(p => p.costo == null && p.horas > 0 && AREAS.includes(p.area)).length

  return {
    mes, personas: actual.personas.sort((a, b) => (b.margen ?? -Infinity) - (a.margen ?? -Infinity)), proyectos,
    empresa: {
      estimado, egresoTotal, egresoFijo, nomina, baseEgresos, usaNomina: !(egresoTotal > 0),
      resultado: estimado - baseEgresos,
      puntoEquilibrio: baseEgresos, avancePE: baseEgresos > 0 ? estimado / baseEgresos * 100 : null,
      sinCosto,
    },
    serieEgresos, egresosMes,
  }
}

/** CSV de egresos: columnas mes (AAAA-MM), categoria, monto, fijo (sí/no), nota. */
export function leerCsvEgresos(texto, parseCsv, mesPorOmision) {
  const filas = parseCsv(texto)
  if (filas.length < 2) return []
  const norm = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim()
  const cab = filas[0].map(norm)
  const i = n => cab.indexOf(n)
  return filas.slice(1).filter(f => f.some(c => String(c).trim())).map(f => {
    const g = n => (i(n) >= 0 ? String(f[i(n)] ?? '').trim() : '')
    const mes = /^\d{4}-\d{2}$/.test(g('mes')) ? g('mes') : mesPorOmision
    return { mes, categoria: g('categoria') || 'General', monto: Number(g('monto').replace(/[$,\s]/g, '')) || 0, fijo: !/^(no|variable|0|false)$/i.test(g('fijo')), nota: g('nota') }
  }).filter(e => e.monto)
}
