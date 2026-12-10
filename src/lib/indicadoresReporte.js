// Arma el reporte editorial de Indicadores del mes a partir de calcularIndicadores:
// mes anterior para comparar, resumen ejecutivo, lecturas, salud por área, rojos, capítulos del ciclo,
// top 10 de proyectos por índice y lo que cada área tiene que capturar y palomear.
// Solo lee; lo único que escribe es guardarSnapshot (al enviar un área).
import { supabase } from './supabase'
import { calcularIndicadores, ETAPAS, fmt, num1, pctTxt } from './indicadores'
import { sumarMeses, textoMes } from './proyecciones'

// ── Formato con la misma unidad para valor, meta, mes anterior e histórico ──
export function formato(i, v) {
  if (v == null || Number.isNaN(v)) return '—'
  if (i.tipo === 'pct') return pctTxt(v, Math.abs(v) < 10 ? 1 : 0)
  if (i.tipo === 'dinero') return fmt(v)
  if (i.tipo === 'horas') return `${num1(v)} h`
  if (i.tipo === 'sino') return v ? 'Sí' : 'No'
  return `${num1(v)}${i.unidad ? ' ' + i.unidad : ''}`
}
export function valorTxt(i) {
  if (i.tipo === 'texto') return i.texto || '—'
  return formato(i, i.valor)
}
export function metaTxt(i) {
  if (i.meta == null) return '—'
  if (i.tipo === 'sino') return 'Sí'
  const signo = i.sentido === 'menor' ? '≤ ' : i.sentido === 'mayor' ? '≥ ' : ''
  return signo + formato(i, i.meta)
}
export const TONO = { ok: 'bien', medio: 'ojo', mal: 'mal', '': 'sin dato' }
export const tonoDe = i => (i.tono || (i.valor == null ? '' : 'neutro'))

/** Dirección General (puesto en el Directorio): la única que reabre un área ya enviada. */
export const esDireccionGeneral = puesto => /direcci[oó]n general|director(a)? general|\bceo\b|\bdg\b/i.test(puesto || '')

const nombreCorto = n => n.replace(' en Edificación Sustentable', '').replace('Sistema de ', '').replace('Indicadores de negocio', 'Desempeño General')

/** Lo que cada área captura y palomea (las claves que se guardan en indicadores_mes). */
export function itemsDeCaptura(sec) {
  const items = []
  for (const i of sec.indicadores) {
    if (i.esMeta) items.push({ clave: i.id, nombre: i.nombre, tipo: 'valor', i })
    else if (i.fuente === 'manual') items.push({ clave: i.id, nombre: i.nombre, tipo: 'valor', i })
    else if (i.tono === 'mal' || i.tono === 'medio') items.push({ clave: 'nota:' + i.id, nombre: `Explica: ${i.nombre}`, tipo: 'nota', i })
  }
  items.push({ clave: 'coment:' + sec.id, nombre: 'Temas clave del área', tipo: 'texto', ayuda: 'Un tema por párrafo (deja una línea en blanco entre temas). Pasa a la lámina de temas clave.' })
  if (sec.id === 'negocio') {
    items.unshift({ clave: 'titular', nombre: 'Titular del mes (lo que dice el mes en una frase)', tipo: 'texto', corto: true })
    items.push({ clave: 'temas:mes', nombre: 'Temas clave del mes (toda la empresa)', tipo: 'temas' })
  }
  return items
}

/** Reporte completo para la página y la presentación. */
export function armarReporte(crudo, hoy = new Date()) {
  const res = calcularIndicadores(crudo, hoy)
  const ant = sumarMeses(crudo.mes, -1)
  let prev = null
  try {
    prev = calcularIndicadores({ ...crudo, mes: ant, datos: { ...crudo.datos, mes: ant }, captura: crudo.capturaAnt || {} }, hoy)
  } catch (e) { console.error(e) }
  const prevPorId = Object.fromEntries((prev?.secciones || []).flatMap(s => s.indicadores).map(i => [i.id, i]))
  const capAnt = crudo.capturaAnt || {}
  const cap = crudo.captura || {}

  const secciones = res.secciones.map(sec => ({
    ...sec,
    corto: nombreCorto(sec.nombre),
    indicadores: sec.indicadores.map(i => {
      const snap = capAnt['snap:' + i.id]?.valor
      let anterior = snap != null ? +snap : null
      if (anterior == null) {
        if (i.fuente === 'manual') anterior = capAnt[i.id]?.valor != null ? +capAnt[i.id].valor : null
        else if (!i.acumulado) anterior = prevPorId[i.id]?.valor ?? null
      }
      const comentario = i.fuente === 'manual' ? (i.capturado?.comentario || '') : (cap['nota:' + i.id]?.comentario || '')
      const fechaLimite = i.fuente === 'manual' ? i.capturado?.fecha_limite : cap['nota:' + i.id]?.fecha_limite
      return { ...i, anterior, comentario, fechaLimite: fechaLimite || null, seccion: sec.id }
    }),
  }))
  const todos = secciones.flatMap(s => s.indicadores.filter(i => !i.esMeta))
  const porId = Object.fromEntries(todos.map(i => [i.id, i]))

  // Resumen ejecutivo: ocho cifras
  const FIGS = [['com-ventas', 'Venta del mes'], ['neg-estimado', 'Estimado del mes'], ['adm-factura', 'Facturado contra proyectado'], ['adm-cobrado', 'Cobrado del mes'],
    ['adm-vencida', 'Cartera vencida'], ['adm-resultado', 'Resultado del mes'], ['neg-utilizacion', 'Horas cobrables'], ['com-pipeline', 'Pipeline abierto']]
  const cambio = i => {
    if (i.valor == null || i.anterior == null) return ''
    const d = i.valor - i.anterior
    if (Math.abs(d) < 1e-9) return `igual que ${textoMes(ant).split(' ')[0].toLowerCase()}`
    const flecha = d > 0 ? '▲' : '▼'
    if (i.tipo === 'pct') return `${flecha} ${num1(Math.abs(d))} pts contra ${textoMes(ant).split(' ')[0].toLowerCase()}`
    return i.anterior ? `${flecha} ${Math.round(Math.abs(d / i.anterior) * 100)}% contra ${textoMes(ant).split(' ')[0].toLowerCase()}` : ''
  }
  const figs = FIGS.map(([id, nombre]) => {
    const i = porId[id]
    return { id, nombre, i, valor: i ? valorTxt(i) : '—', tono: i?.tono || '', cambio: i ? cambio(i) : '', meta: i && i.meta != null ? 'meta ' + metaTxt(i) : '', serie: i?.serie || null }
  })

  // Lecturas automáticas
  const lecturas = []
  const cob = porId['com-cobertura']
  if (cob?.valor != null) lecturas.push({ t: cob.valor >= 300 ? 'El pipeline sí alcanza' : 'Falta pipeline para la meta', v: valorTxt(cob), tono: cob.tono, w: `El pipeline ponderado equivale a ${valorTxt(cob)} de la meta del mes (la regla es ${metaTxt(cob)}).` })
  const dso = porId['adm-dso']
  if (dso?.valor != null) lecturas.push({ t: dso.tono === 'ok' ? 'El cobro va en tiempo' : 'El cobro es el cuello de botella', v: valorTxt(dso), tono: dso.tono, w: `Días promedio de factura a cobro en los últimos 3 meses; la meta es ${metaTxt(dso)}.` })
  const indices = ['cv', 'cx', 'me'].map(k => porId[`${k}-a01`]).filter(i => i?.valor != null).sort((a, b) => b.valor - a.valor)
  if (indices.length) {
    const mejor = indices[0], sec = secciones.find(s => s.id === mejor.seccion)
    lecturas.push({ t: `${sec.corto} va por delante`, v: valorTxt(mejor), tono: mejor.tono, w: `Es el índice de desempeño más alto (avance contra horas consumidas): el área a replicar.` })
    if (indices.length > 1) { const peor = indices.at(-1), sp = secciones.find(s => s.id === peor.seccion); if (peor.tono === 'mal' || peor.tono === 'medio') lecturas.push({ t: `${sp.corto} consume más horas que su avance`, v: valorTxt(peor), tono: peor.tono, w: `Su índice está ${peor.tono === 'mal' ? 'fuera' : 'cerca'} de la meta (${metaTxt(peor)}).` }) }
  }
  const at = porId['adm-atiempo']
  if (at?.valor != null) lecturas.push({ t: at.valor >= 100 ? 'Se estimó en tiempo' : 'Se estima tarde', v: valorTxt(at), tono: at.tono, w: `${at.nota} estimaciones del mes se enviaron a más tardar el día 5.` })

  // Salud por área, rojos y capítulos
  const salud = secciones.map(s => ({ s, cuenta: cuenta(s.indicadores.filter(i => !i.esMeta)) }))
  const rojos = todos.filter(i => i.tono === 'mal').map(i => ({ i, sec: secciones.find(s => s.id === i.seccion) }))
  const CAPS = [
    { n: 'Capítulo 1 · Vender y contratar', e: ['vender', 'contratar'], k: 'com-ventas', claves: ['com-cumplimiento', 'com-conversion', 'neg-backlog'] },
    { n: 'Capítulo 2 · Proyectar y producir', e: ['proyectar', 'producir'], k: 'neg-utilizacion', claves: ['neg-precision', 'neg-indirectas', 'cal-a01'] },
    { n: 'Capítulo 3 · Estimar y cobrar', e: ['estimar', 'cobrar'], k: 'adm-vencida', claves: ['adm-factura', 'adm-atiempo', 'adm-dso'] },
    { n: 'Capítulo 4 · Resultado', e: ['resultado'], k: 'adm-resultado', claves: ['adm-egresos', 'adm-flujo'] },
  ]
  const capitulos = CAPS.map(c => {
    const l = todos.filter(i => c.e.includes(i.etapa))
    const k = porId[c.k]
    const partes = c.claves.map(id => porId[id]).filter(i => i && i.valor != null).map(i => `${i.nombre.split('(')[0].trim().toLowerCase()}: ${valorTxt(i)}`)
    return { ...c, lista: l, cuenta: cuenta(l), key: k, resumen: partes.length ? partes.join(' · ') : 'Sin datos suficientes este mes.' }
  })
  const etapas = ETAPAS.map(([k, n]) => ({ k, n, cuenta: cuenta(todos.filter(i => i.etapa === k)) }))

  // Top 10 de proyectos por índice (Consultoría, Commissioning, Modelación) con los meses guardados
  const AREA_SEC = { cv: 'Consultoría', cx: 'Commissioning', me: 'Modelación' }
  const meses = Array.from({ length: 6 }, (_, k) => sumarMeses(crudo.mes, k - 5))
  const guardados = {}
  for (const x of crudo.indices || []) guardados[x.clave + '|' + x.mes] = +x.valor
  const top = {}
  for (const [sec, area] of Object.entries(AREA_SEC)) {
    const filas = res.rc.filter(f => f.area === area).sort((a, b) => b.contratado - a.contratado).slice(0, 10)
    top[sec] = filas.map(f => ({ clave: f.clave, titulo: f.titulo, projectId: f.projectId, valores: meses.map(m => (m === crudo.mes ? f.desviacion * 100 : guardados[`idx:${sec}:${f.clave}|${m}`] ?? null)) }))
  }

  return { ...res, secciones, todos, porId, figs, lecturas, salud, rojos, capitulos, etapas, top, meses, ant, prev }
}

export function cuenta(l) {
  const c = { ok: 0, medio: 0, mal: 0, sin: 0, neutro: 0 }
  for (const i of l) { if (i.tono) c[i.tono]++; else if (i.valor == null && !(i.tipo === 'texto' && i.texto)) c.sin++; else c.neutro++ }
  return c
}

/** Al enviar un área se guardan sus valores del mes (para comparar el mes siguiente) y los índices del top 10. */
export async function guardarSnapshot(mes, sec, top) {
  const filas = sec.indicadores.filter(i => i.fuente === 'auto' && i.valor != null && Number.isFinite(+i.valor))
    .map(i => ({ mes, clave: 'snap:' + i.id, valor: Math.round(+i.valor * 10000) / 10000, texto: '' }))
  for (const t of top?.[sec.id] || []) {
    const v = t.valores.at(-1)
    if (v != null && Number.isFinite(v)) filas.push({ mes, clave: `idx:${sec.id}:${t.clave}`, valor: Math.round(v * 100) / 100, texto: '' })
  }
  if (!filas.length) return
  const { error } = await supabase.from('indicadores_mes').upsert(filas, { onConflict: 'mes,clave' })
  if (error) throw error
}
