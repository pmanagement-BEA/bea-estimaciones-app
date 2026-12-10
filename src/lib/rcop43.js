// Análisis de avance contra horas (RC-OP-43) con lo que ya vive en la app:
// presupuesto H-H por área (horas_presupuesto), horas reales (Toggl + Track) y avance = lo estimado ÷ lo contratado del área.
// Índice (desviación) = avance × presupuesto H-H ÷ horas reales, igual que la hoja RC-OP-43. Solo lee.
import { indicesPorClave } from './indicadores'
import { claveDe } from './desempenoDetalle'
import { sumarMeses } from './proyecciones'
import { AREAS } from './desempeno'

const suma = l => l.reduce((a, b) => a + (b || 0), 0)
/** Tipo de servicio del nombre del proyecto: 521-24-CL.NC-ITESM → NC; 294-16-GB.EC-… → EC. */
export const tipoDe = nombre => (String(nombre || '').match(/-(?:CL|GB|CX|ME|CV)\.([A-Za-z&]+)/) || [])[1]?.toUpperCase() || 'Sin tipo'

/**
 * datos: lo de cargarDesempeno; r: calcularDesempeno(datos).
 * Devuelve { filas, porClave, horasMes(clave, area, mes), avanceMes(clave, area, mes) }.
 */
export function analisisRC(datos, r) {
  const mes = r.mes
  const base = indicesPorClave(datos)
  const tpPorId = new Map(datos.tps.map(t => [String(t.id), t]))

  // Horas por clave, área (de la persona) y mes
  const hm = {}
  for (const g of r.personas) {
    if (!AREAS.includes(g.area)) continue
    for (const [m, mm] of Object.entries(g.meses || {})) for (const [tp, h] of Object.entries(mm.porProyecto || {})) {
      const c = claveDe(tpPorId.get(String(tp))?.nombre); if (!c) continue
      const k = `${c}|${g.area}|${m}`; hm[k] = (hm[k] || 0) + h
    }
  }
  const horasMes = (c, a, m) => hm[`${c}|${a}|${m}`] || 0

  // Estimado por clave, área y mes (MXN o USD, en su propia moneda: el avance es una proporción)
  const em = {}
  for (const x of r.todos) {
    const c = claveDe(x.p.name); if (!c) continue
    for (const [m, porArea] of Object.entries(x.cobradoMeses || {})) for (const [a, v] of Object.entries(porArea || {})) {
      const k = `${c}|${a}|${m}`; em[k] = (em[k] || 0) + (v || 0)
    }
  }
  const fechaFin = {}, nombres = {}
  for (const x of r.todos) { const c = claveDe(x.p.name); if (!c) continue; if (x.fechaCierre && (!fechaFin[c] || x.fechaCierre > fechaFin[c])) fechaFin[c] = x.fechaCierre; nombres[c] ||= x.p.name }

  const filas = base.map(f => {
    const ganadas = (f.avance || 0) * f.presupuestoHH
    // Horas al terminar al ritmo actual; con menos de 10% de avance la proyección no dice nada, no se calcula
    const eac = f.avance >= 0.1 ? f.hh / f.avance : null
    const avanceMes = f.contratado > 0 ? (em[`${f.clave}|${f.area}|${mes}`] || 0) / f.contratado : 0
    const hMes = horasMes(f.clave, f.area, mes)
    const ganadasMes = avanceMes * f.presupuestoHH
    const ult3 = [0, 1, 2].map(k => sumarMeses(mes, -k))
    const ritmo = f.contratado > 0 ? suma(ult3.map(m => em[`${f.clave}|${f.area}|${m}`])) / f.contratado / 3 : 0 // avance por mes
    const falta = Math.max(0, 1 - (f.avance || 0))
    const mesesFaltan = ritmo > 0 ? Math.ceil(falta / ritmo) : null
    const fechaProbable = falta <= 0.005 ? mes : mesesFaltan != null ? sumarMeses(mes, mesesFaltan) : null
    return {
      ...f, tipo: tipoDe(nombres[f.clave] || f.titulo), ganadas, eac, sobre: eac != null ? eac - f.presupuestoHH : null,
      pctHoras: f.presupuestoHH > 0 ? f.hh / f.presupuestoHH * 100 : null, pctAvance: (f.avance || 0) * 100,
      horasMesArea: hMes, avanceMes, ganadasMes,
      hppMes: avanceMes > 0 ? hMes / (avanceMes * 100) : null,          // horas por punto de avance este mes
      hppHist: f.avance > 0 ? f.hh / (f.avance * 100) : null,            // horas por punto de avance acumulado
      ritmo, fechaProbable, fechaContrato: fechaFin[f.clave] ? String(fechaFin[f.clave]).slice(0, 7) : null,
    }
  })
  return { filas, horasMes, estimadoMes: (c, a, m) => em[`${c}|${a}|${m}`] || 0 }
}

/** Índice (en %) de un conjunto de filas: horas ganadas ÷ horas reales. */
export const indice = filas => { const h = suma(filas.map(f => f.hh)); return h > 0 ? suma(filas.map(f => f.ganadas)) / h * 100 : null }

/** Lo de una persona en el mes: su índice, cómo se reparten sus horas y, si es líder, sus proyectos. */
export function rcPersona(rc, r, datos, g) {
  const mes = r.mes
  const tpPorId = new Map(datos.tps.map(t => [String(t.id), t]))
  const porClave = new Map(rc.filas.filter(f => f.area === g.area).map(f => [f.clave, f]))
  const proyectos = []
  for (const [tp, h] of Object.entries(g.meses?.[mes]?.porProyecto || {})) {
    const c = claveDe(tpPorId.get(String(tp))?.nombre)
    const f = c && porClave.get(c)
    if (!f) continue
    const delArea = rc.horasMes(c, g.area, mes)
    const parte = delArea > 0 ? h / delArea : 0
    proyectos.push({ f, h, parte, ganadas: f.ganadasMes * parte })
  }
  const h = suma(proyectos.map(p => p.h))
  const ganadas = suma(proyectos.map(p => p.ganadas))
  const avanceAport = suma(proyectos.map(p => p.f.avanceMes * 100 * p.parte))
  const bien = suma(proyectos.filter(p => p.f.desviacion >= 0.95).map(p => p.h))
  const claves = new Set((g.proyectosLider || []).map(x => claveDe(x.p.name)).filter(Boolean))
  const lider = rc.filas.filter(f => claves.has(f.clave))
  return {
    proyectos: proyectos.sort((a, b) => b.h - a.h), horas: h,
    indiceMes: h > 0 ? ganadas / h * 100 : null,
    hpp: avanceAport > 0 ? h / avanceAport : null,
    pctBien: h > 0 ? bien / h * 100 : null,
    lider, indiceLider: indice(lider), liderBajo: lider.filter(f => f.desviacion < 0.95).length,
    horasDeMas: suma(lider.map(f => Math.max(0, f.hh - f.ganadas))),
  }
}
