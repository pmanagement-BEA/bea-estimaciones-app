// Indicadores de negocio que sí miden producción, calculados con lo que ya vive en la app.
// Entrada: el resultado de calcularDesempeno (r) y lo cargado por cargarDesempeno (datos). Solo lee.
// Los que necesitan costos por persona viven en finanzas.js (solo Dirección / Finanzas).
import { AREAS, diasHabiles } from './desempeno'

const mxn = o => (o?.MXN || 0)
const promedio = l => (l.length ? l.reduce((a, b) => a + b, 0) / l.length : null)
const percentil = (l, p) => {
  if (!l.length) return null
  const s = [...l].sort((a, b) => a - b); const i = (s.length - 1) * p
  return s[Math.floor(i)] + (s[Math.ceil(i)] - s[Math.floor(i)]) * (i - Math.floor(i))
}

/** Referencia histórica de una serie mensual (sin el mes del reporte): promedio, rango típico (p25–p75), mejor y peor. */
export function historico(serie, mes) {
  const v = serie.filter(x => x.mes < mes && x.valor != null && Number.isFinite(x.valor)).map(x => x.valor)
  if (v.length < 3) return null
  return { meses: v.length, promedio: promedio(v), p25: percentil(v, 0.25), p75: percentil(v, 0.75), min: Math.min(...v), max: Math.max(...v) }
}

/** Personas que cuentan para capacidad: áreas operativas activas o con horas en el mes. */
const operativas = (personas, m) => personas.filter(g => (g.activo && AREAS.includes(g.area)) || (g.meses[m]?.total || 0) > 0)

/** Series mensuales (12 meses) para referencia histórica y tendencia. */
export function series(r) {
  return {
    facturacion: r.tendencia.map(t => ({ mes: t.mes, valor: mxn(t.proyectado) > 0 ? mxn(t.cobrado) / mxn(t.proyectado) * 100 : null })),
    precision: r.tendencia.map(t => ({ mes: t.mes, valor: mxn(t.proyectado) > 0 ? Math.max(0, 100 - Math.abs(mxn(t.cobrado) - mxn(t.proyectado)) / mxn(t.proyectado) * 100) : null })),
    indirectas: r.tendencia.map(t => ({ mes: t.mes, valor: t.horas > 0 ? t.indirectas / t.horas * 100 : null })),
    estimado: r.tendencia.map(t => ({ mes: t.mes, valor: mxn(t.cobrado) || null })),
    utilizacionFacturable: r.meses.map(m => {
      const gente = operativas(r.personas, m)
      const cap = diasHabiles(m) * 8 * gente.length
      const directas = gente.reduce((s, g) => s + ((g.meses[m]?.total || 0) - (g.meses[m]?.indirectas || 0)), 0)
      // Meses sin horas registradas (antes de Toggl/Track) no cuentan
      return { mes: m, valor: cap > 0 && directas > 0 ? directas / cap * 100 : null }
    }),
    ingresoPorPersona: r.tendencia.map(t => {
      const n = operativas(r.personas, t.mes).length
      return { mes: t.mes, valor: n > 0 && mxn(t.cobrado) > 0 ? mxn(t.cobrado) / n : null }
    }),
  }
}

/** Indicadores de negocio del mes. */
export function negocio(r) {
  const s = series(r)
  const mes = r.mes
  const del = k => s[k].find(x => x.mes === mes)?.valor ?? null
  // Trabajo contratado pendiente: lo que falta por estimar ÷ promedio estimado de los últimos 3 meses
  const ult3 = r.tendencia.filter(t => t.mes <= mes).slice(-3).map(t => mxn(t.cobrado))
  const prom3 = promedio(ult3.filter(v => v > 0))
  // Tarifa real contra cotizada (proyectos activos en MXN con horas y H-H de contrato)
  const conHoras = r.proyectos.filter(x => x.moneda === 'MXN' && x.horasReales > 0 && x.horasEstimadas > 0)
  const realH = conHoras.reduce((a, x) => a + x.acumulado, 0) / (conHoras.reduce((a, x) => a + x.horasReales, 0) || 1)
  const cotH = conHoras.reduce((a, x) => a + x.conDescuento, 0) / (conHoras.reduce((a, x) => a + x.horasEstimadas, 0) || 1)
  const tarifas = conHoras.map(x => ({ x, real: x.acumulado / x.horasReales, cotizada: x.conDescuento / x.horasEstimadas }))
    .map(t => ({ ...t, ratio: t.cotizada > 0 ? t.real / t.cotizada * 100 : null })).sort((a, b) => (a.ratio ?? 0) - (b.ratio ?? 0))
  const gente = operativas(r.personas, mes)
  return {
    series: s,
    backlogMeses: prom3 ? mxn(r.totales.porEstimar) / prom3 : null, prom3,
    precision: del('precision'),
    utilizacionFacturable: del('utilizacionFacturable'),
    ingresoPorPersona: del('ingresoPorPersona'), personasOperativas: gente.length,
    tarifaReal: conHoras.length ? realH : null, tarifaCotizada: conHoras.length ? cotH : null,
    tarifaRatio: conHoras.length && cotH > 0 ? realH / cotH * 100 : null, tarifas,
  }
}
