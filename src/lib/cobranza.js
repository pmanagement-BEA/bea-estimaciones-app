// Factura y cobro de las estimaciones Enviadas: cartera, cartera vencida, cobrado del mes y días de cobro.
// Montos sin IVA (como el resto de la app). Solo lee estimaciones; marcar factura/cobro va por la función
// public.marcar_factura_cobro (no toca nada más de la estimación).
import { supabase } from './supabase'
import { todas } from './track'
import { projectRates, itemAmount, findConcept, findDisciplineForConcept } from '../utils/calculations.js'
import { prepararProyecto } from './proyecciones.js'
import { mesDelPeriodo } from '../utils/cierre.js'

export const ESTADOS_COBRO = ['Por facturar', 'Por cobrar', 'Vencida', 'Cobrada']
const DIA = 86400000
const fecha = f => (f ? new Date(String(f).slice(0, 10) + 'T12:00:00') : null)
export const diasEntre = (a, b) => Math.round((fecha(b) - fecha(a)) / DIA)
const hoyIso = (hoy = new Date()) => `${hoy.getFullYear()}-${String(hoy.getMonth() + 1).padStart(2, '0')}-${String(hoy.getDate()).padStart(2, '0')}`

/** ¿La base ya tiene las columnas de factura/cobro? */
export const tieneColumnasCobro = projects => projects.some(p => (p.estimations || []).some(e => 'fecha_factura' in e)) || projects.some(p => 'fecha_firma' in p)

/** Monto de una estimación (solo sus conceptos incluidos, como en el Historial). */
export function montoEstimacion(p, e) {
  const { disciplines } = prepararProyecto(p)
  const rates = projectRates(p)
  let total = 0
  for (const it of e.estimation_items || []) {
    if (!it.included) continue
    const c = findConcept(disciplines, it.concept_id)
    const d = findDisciplineForConcept(disciplines, it.concept_id)
    if (c && d) total += itemAmount(it, c, d, rates, disciplines)
  }
  return total
}

export function vencimiento(e, p) {
  if (!e.fecha_factura) return null
  const d = fecha(e.fecha_factura); d.setDate(d.getDate() + (Number.isFinite(+p.dias_credito) ? +p.dias_credito : 30))
  return hoyIso(d)
}
export function estadoCobro(e, p, hoy = new Date()) {
  if (e.fecha_cobro) return 'Cobrada'
  if (!e.fecha_factura) return 'Por facturar'
  return vencimiento(e, p) < hoyIso(hoy) ? 'Vencida' : 'Por cobrar'
}

/** Todas las estimaciones Enviadas con su monto y estado. */
export function filasCobranza(projects, hoy = new Date()) {
  const out = []
  for (const p of projects) {
    const enviadas = (p.estimations || []).filter(e => e.status === 'Enviada')
    // La primera estimación de un proyecto migrado (número > 1) trae lo cobrado antes, acumulado
    const primera = enviadas.reduce((a, e) => (!a || (e.number || 0) < (a.number || 0) ? e : a), null)
    for (const e of enviadas) {
      const monto = montoEstimacion(p, e)
      if (!(monto > 0.5)) continue
      out.push({
        p, e, monto, moneda: p.currency || 'MXN', mes: mesDelPeriodo(e.period_from, e.period_to) || String(e.created_at || '').slice(0, 7),
        estado: estadoCobro(e, p, hoy), vence: vencimiento(e, p), arranque: primera && e.id === primera.id && (primera.number || 0) > 1,
        diasCobro: e.fecha_factura && e.fecha_cobro ? diasEntre(e.fecha_factura, e.fecha_cobro) : null,
        diasVencida: e.fecha_factura && !e.fecha_cobro && vencimiento(e, p) < hoyIso(hoy) ? diasEntre(vencimiento(e, p), hoyIso(hoy)) : 0,
      })
    }
  }
  return out.sort((a, b) => b.mes.localeCompare(a.mes) || a.p.name.localeCompare(b.p.name))
}

/** Indicadores de cobranza de un mes (MXN). */
export function resumenCobranza(filas, mes) {
  const mx = filas.filter(f => f.moneda === 'MXN')
  const suma = l => l.reduce((s, f) => s + f.monto, 0)
  const cobradas = mx.filter(f => f.e.fecha_cobro)
  const cobradoMes = suma(cobradas.filter(f => String(f.e.fecha_cobro).slice(0, 7) === mes))
  const facturadoMes = suma(mx.filter(f => String(f.e.fecha_factura || '').slice(0, 7) === mes))
  const cartera = mx.filter(f => f.e.fecha_factura && !f.e.fecha_cobro)
  const vencida = cartera.filter(f => f.estado === 'Vencida')
  // Días de cobro: promedio ponderado por monto de lo cobrado en los últimos 3 meses hasta el mes
  const [y, m] = mes.split('-').map(Number)
  const desde = new Date(y, m - 3, 1); const desdeIso = `${desde.getFullYear()}-${String(desde.getMonth() + 1).padStart(2, '0')}`
  const recientes = cobradas.filter(f => { const c = String(f.e.fecha_cobro).slice(0, 7); return c >= desdeIso && c <= mes && f.diasCobro != null })
  const pesos = suma(recientes)
  const porCliente = {}
  for (const f of vencida) { const k = f.p.client || f.p.name; porCliente[k] = (porCliente[k] || 0) + f.monto }
  return {
    cobradoMes, facturadoMes,
    cartera: suma(cartera), vencida: suma(vencida),
    pctVencida: suma(cartera) > 0 ? suma(vencida) / suma(cartera) * 100 : null,
    diasCobro: pesos > 0 ? recientes.reduce((s, f) => s + f.diasCobro * f.monto, 0) / pesos : null,
    porFacturar: suma(mx.filter(f => f.estado === 'Por facturar' && !f.arranque)),
    vencidaPorCliente: Object.entries(porCliente).sort((a, b) => b[1] - a[1]),
    hayDatos: mx.some(f => f.e.fecha_factura || f.e.fecha_cobro),
  }
}

export async function cargarProyectosCobranza() {
  return todas(() => supabase.from('projects').select('*, disciplines (*, concepts(*)), estimations (*, estimation_items(*))').order('name'))
}

export async function marcarFacturaCobro(estimacionId, { fechaFactura, folio, fechaCobro }) {
  const { error } = await supabase.rpc('marcar_factura_cobro', {
    p_estimacion: estimacionId, p_fecha_factura: fechaFactura || null, p_folio: folio || '', p_fecha_cobro: fechaCobro || null,
  })
  if (error) throw error
}
