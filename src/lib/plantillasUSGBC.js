// Formatos oficiales de USGBC para LEED v5 D+C (IPp1, IPp2, IPp3), llenados con la evaluación de cada proyecto.
// Las plantillas originales viven en public/plantillas/usgbc/. Se editan directo en el XML del archivo (no se
// reescriben con ExcelJS) para que conserven intactas sus fórmulas, listas desplegables, formato y hojas ocultas.
import { filasPeligros, horizonteDe, FESEN, IMPACTO, USOS } from './leedv5'

const BASE = `${import.meta.env?.BASE_URL || '/'}plantillas/usgbc/`
export const PLANTILLAS = {
  clima: { archivo: 'LEED v5 D+C_Climate Resilience Assessment Template.xlsx', hoja: 'Climate Resilience Assessment' },
  humano: { archivo: 'LEED v5 D+C_Human Impact Assessment Template.xlsx', hoja: 'Assessment' },
  carbono: { archivo: 'LEED v5 D+C_Carbon Assessment Calculator.xlsx', hoja: 'Inputs' },
}

// ── Edición mínima del XML de una hoja ───────────────────────────────────────
const esc = t => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const colNum = c => [...c].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0)
const partes = a => { const m = /^([A-Z]+)(\d+)$/.exec(a); return { col: m[1], fila: +m[2] } }
function celdaXML(ref, estilo, v) {
  const s = estilo ? ` s="${estilo}"` : ''
  if (typeof v === 'number' && Number.isFinite(v)) return `<c r="${ref}"${s}><v>${v}</v></c>`
  return `<c r="${ref}"${s} t="inlineStr"><is><t xml:space="preserve">${esc(v)}</t></is></c>`
}
/** Pone valores constantes en celdas (sin tocar fórmulas). Conserva el estilo de la celda si ya existía. */
export function ponerCeldas(xml, valores) {
  for (const [ref, v] of Object.entries(valores)) {
    if (v == null || v === '') continue
    const { col, fila } = partes(ref)
    const reFila = new RegExp(`<row r="${fila}"([^>]*?)(/>|>([\\s\\S]*?)</row>)`)
    const m = reFila.exec(xml)
    if (!m) { // fila nueva, en orden
      const nueva = `<row r="${fila}">${celdaXML(ref, null, v)}</row>`
      const filas = [...xml.matchAll(/<row r="(\d+)"/g)]
      const sig = filas.find(f => +f[1] > fila)
      xml = sig ? xml.slice(0, sig.index) + nueva + xml.slice(sig.index) : xml.replace('</sheetData>', nueva + '</sheetData>')
      continue
    }
    const attrs = m[1].replace(/\sspans="[^"]*"/, '')
    let cuerpo = m[3] || ''
    const reCelda = new RegExp(`<c r="${ref}"([^>]*?)(/>|>[\\s\\S]*?</c>)`)
    const c = reCelda.exec(cuerpo)
    if (c) {
      if (/<f[\s>]/.test(c[0])) continue // nunca pisar una fórmula
      const estilo = (/\ss="(\d+)"/.exec(c[1]) || [])[1]
      cuerpo = cuerpo.replace(c[0], celdaXML(ref, estilo, v))
    } else {
      const celdas = [...cuerpo.matchAll(/<c r="([A-Z]+)\d+"/g)]
      const sig = celdas.find(x => colNum(x[1]) > colNum(col))
      const nueva = celdaXML(ref, null, v)
      cuerpo = sig ? cuerpo.slice(0, sig.index) + nueva + cuerpo.slice(sig.index) : cuerpo + nueva
    }
    xml = xml.replace(m[0], `<row r="${fila}"${attrs}>${cuerpo}</row>`)
  }
  return xml
}

async function archivoDeHoja(zip, nombre) {
  const wb = await zip.file('xl/workbook.xml').async('string')
  const rid = (new RegExp(`<sheet [^>]*name="${esc(nombre)}"[^>]*r:id="([^"]+)"`).exec(wb) || [])[1]
  const rels = await zip.file('xl/_rels/workbook.xml.rels').async('string')
  const destino = (new RegExp(`Id="${rid}"[^>]*Target="([^"]+)"`).exec(rels) || new RegExp(`Target="([^"]+)"[^>]*Id="${rid}"`).exec(rels) || [])[1]
  if (!destino) throw new Error(`No encontré la hoja "${nombre}" en la plantilla de USGBC`)
  return 'xl/' + destino.replace(/^\/?xl\//, '')
}

/** Abre una plantilla (ArrayBuffer), llena las celdas y devuelve el archivo nuevo (Uint8Array). */
export async function llenarPlantilla(JSZip, buffer, hoja, valores) {
  const zip = await JSZip.loadAsync(buffer)
  const ruta = await archivoDeHoja(zip, hoja)
  zip.file(ruta, ponerCeldas(await zip.file(ruta).async('string'), valores))
  // Que Excel recalcule todas las fórmulas al abrir
  const wb = (await zip.file('xl/workbook.xml').async('string')).replace(/<calcPr([^>]*?)\s*\/>/, (t, a) => `<calcPr${a.replace(/\sfullCalcOnLoad="[^"]*"/, '')} fullCalcOnLoad="1"/>`)
  zip.file('xl/workbook.xml', wb)
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' })
}

// ── Qué va en cada celda ─────────────────────────────────────────────────────
const NIVEL_EN = { 1: 'low', 2: 'medium', 3: 'high' }
const IMPACTO_EN = { 1: 'low', 2: 'med', 3: 'high' }
const RIESGO_EN = { Alto: 'high', Medio: 'med', Bajo: 'low' }
// Orden de los renglones de la plantilla oficial (filas 19 a 34)
const FILAS_CLIMA = ['sequia', 'sismo', 'frio', 'calor', 'inundacion', 'granizo', 'lluvia', 'viento', 'deslizamiento', 'nivelmar', 'humo', 'nieve', 'marejada', 'tornado', 'tsunami', 'incendio']
const ESCENARIO_TXT = {
  'SSP2-4.5': 'SSP2-4.5 = "Middle of the Road" (intermediate emissions scenario)',
  'SSP5-8.5': 'SSP5-8.5 = "Fossil-fueled Development" (very high emissions scenario)',
}
const FUENTES_PELIGRO = {
  sismo: 'USGS Earthquake Catalog (M ≥ 5, 150 km, desde 1970); regionalización sísmica CFE / Atlas Nacional de Riesgos (CENAPRED)',
  nivelmar: 'Elevación SRTM (Open-Elevation); Atlas Nacional de Riesgos (CENAPRED)',
  marejada: 'Elevación SRTM (Open-Elevation); Atlas Nacional de Riesgos (CENAPRED)',
  tsunami: 'Elevación SRTM (Open-Elevation); Atlas Nacional de Riesgos (CENAPRED)',
  granizo: 'Atlas Nacional de Riesgos (CENAPRED), granizo',
  deslizamiento: 'Atlas Nacional de Riesgos (CENAPRED), inestabilidad de laderas',
  humo: 'CONAFOR / NASA FIRMS; calidad del aire local',
  incendio: 'Atlas Nacional de Riesgos (CENAPRED), incendios forestales',
  tornado: 'Registros locales (SMN/CONAGUA)',
}

export function celdasClima(proyecto, ev) {
  const a = ev.automatico, hz = horizonteDe(a?.horizonte || ev.horizonte)
  const fin = +hz.txt.slice(-4)
  const filas = filasPeligros(a, ev.revision)
  const porId = Object.fromEntries(filas.map(f => [f.id, f]))
  const clima = `NASA POWER ${a?.clima?.periodo || '1995–2024'} (punto ${(+ev.lat).toFixed(4)}, ${(+ev.lon).toFixed(4)}); Banco Mundial CCKP CMIP6 ${a?.escenario || ev.escenario} ${hz.txt}`
  const v = {
    D6: proyecto.name,
    D7: 'BEA · Bioconstrucción y Energía Alternativa (prellenado con BEApp)',
    D8: proyecto.phase || '',
    D9: fin - new Date().getFullYear(),
    D10: fin,
    D11: ESCENARIO_TXT[ev.escenario] || ESCENARIO_TXT['SSP2-4.5'],
  }
  FILAS_CLIMA.forEach((id, i) => {
    const f = porId[id], r = 19 + i
    if (!f) return
    v[`D${r}`] = NIVEL_EN[f.nivel] || ''
    v[`E${r}`] = [`Observado: ${f.observado}`, f.proyectado && f.proyectado !== '—' ? `Proyectado ${hz.txt}: ${f.proyectado}` : '', f.revisar ? `Por revisar: ${f.revisar}` : ''].filter(Boolean).join('. ')
    v[`F${r}`] = f.nivel ? IMPACTO_EN[f.vulnerabilidad] : ''
    v[`G${r}`] = [`Exposición ${['baja', 'media', 'alta'][f.exposicion - 1]}, sensibilidad ${['baja', 'media', 'alta'][f.sensibilidad - 1]}, capacidad adaptativa ${['baja', 'media', 'alta'][f.capacidad - 1]}`, f.derivacion, f.nota].filter(Boolean).join('. ')
    v[`H${r}`] = RIESGO_EN[f.riesgoTxt] || ''
    v[`I${r}`] = f.prioritario ? 'yes' : f.nivel ? 'no' : ''
    v[`J${r}`] = FUENTES_PELIGRO[id] || clima
  })
  const prio = filas.filter(f => f.prioritario)
  v.B41 = prio.length
    ? `Peligros prioritarios: ${prio.map(f => f.nombre.split(' (')[0]).join(' y ')}. ` + prio.map(f => `${f.nombre.split(' (')[0]}: ${f.observado}${f.proyectado && f.proyectado !== '—' ? `; a ${hz.txt} ${f.proyectado}` : ''}. Riesgo ${f.riesgoTxt.toLowerCase()}.${f.nota ? ' Estrategia: ' + f.nota + '.' : ''}`).join(' ') + ' Estrategias de diseño por definir con el equipo del proyecto.'
    : ''
  return v
}

export function celdasHumano(proyecto, ev) {
  const sv = ev.automatico?.servicios, imp = ev.impacto || {}
  const aprox = !['exacta', 'calle'].includes(ev.revision?._precision)
  const v = {
    D6: proyecto.name,
    D7: [ev.municipio, ev.estado, 'México'].filter(Boolean).join(', '),
    D8: 'No aplica (en México: AGEB del Censo 2020 de INEGI)',
    D9: [proyecto.service_type, proyecto.client].filter(Boolean).join(' · '),
    D10: aprox ? 'City data' : 'Neighborhood/census tract data',
    F29: imp.demografia || '',
    AH29: [sv ? `Datos automáticos (OpenStreetMap, ${sv.radio} m en línea recta): ${sv.total} lugares con nombre; ${USOS.map(u => `${sv.porUso[u.id]} ${u.nombre.toLowerCase()}`).join(', ')}; ${sv.paradas400} paradas de transporte a menos de 400 m${sv.rieles800 ? ` y ${sv.rieles800} estaciones de riel a menos de 800 m` : ''}.` : '', imp.infraestructura || ''].filter(Boolean).join(' '),
    AT29: imp.salud || '',
    BG29: imp.ocupantes || '',
    CD29: imp.otros || '',
  }
  if (sv) {
    const fila = aprox ? 18 : 17 // colonia/predio o ciudad
    const parques = sv.lugares.filter(l => l.tipo === 'park').length
    Object.assign(v, {
      [`AI${fila}`]: `${sv.paradas400} paradas a ≤400 m`,
      [`AJ${fila}`]: `${sv.rieles800} estaciones de riel a ≤800 m`,
      [`AN${fila}`]: `${parques} parques a ≤800 m`,
      [`AO${fila}`]: `${sv.total} lugares; ${sv.usosConLugar} de ${USOS.length} tipos de uso a ≤800 m`,
      AI23: 'OpenStreetMap (Overpass)', AJ23: 'OpenStreetMap (Overpass)', AN23: 'OpenStreetMap (Overpass)', AO23: 'OpenStreetMap (Overpass)',
      AI24: new Date(sv.fecha).getFullYear(), AJ24: new Date(sv.fecha).getFullYear(), AN24: new Date(sv.fecha).getFullYear(), AO24: new Date(sv.fecha).getFullYear(),
    })
  }
  const m = ev.automatico?.municipio
  if (m) { // datos del municipio en la fila de condado (County data)
    const pob = m.pob2020 || m.POBTOT_, fem = m.pob2020 ? m.fem2020 : m.POBFEM_
    Object.assign(v, {
      N19: pob && fem ? +(100 * (pob - fem) / pob).toFixed(1) : '', O19: pob && fem ? +(100 * fem / pob).toFixed(1) : '',
      U19: m.Porc_2015 ? +(+m.Porc_2015).toFixed(1) : '', AC19: m.GVS_ISE10 ? `Vulnerabilidad social: ${m.GVS_ISE10}` : '',
      N23: 'INEGI Censo 2020', O23: 'INEGI Censo 2020', U23: 'CONEVAL (vía CENAPRED)', AC23: 'CENAPRED, indicadores municipales',
      N24: 2020, O24: 2020, U24: 2015, AC24: 2019,
    })
  }
  const llenas = IMPACTO.filter(k => imp[k.id]).map(k => k.nombre)
  v.B35 = llenas.length ? `Hallazgos capturados por el equipo en: ${llenas.join(', ')}. Ver narrativas por categoría.` : ''
  return v
}

export function celdasCarbono(proyecto, ev) {
  const cb = ev.carbono || {}
  const kwh = +cb.kwh || 0, gas = +cb.gasM3 || 0, refKg = +cb.refrigeranteKg || 0, gwp = +cb.gwp || 0
  const fin = proyecto.end_date ? new Date(proyecto.end_date).getFullYear() : null
  const v = {
    E6: 'SI',
    E8: 'kg',
    E10: /-CS\.|core|shell/i.test(`${proyecto.name} ${proyecto.service_type}`) ? 'BD+C: Core and Shell' : 'BD+C: New Construction',
    E12: fin && fin >= 2026 && fin <= 2050 ? fin : '',
    E16: 'Mexico',
  }
  if (kwh) Object.assign(v, { D33: kwh, E33: 'kWh', G33: FESEN.valor * 1000 }) // factor personalizado FESEN en g CO2e/kWh
  // Fuera de EUA la calculadora no trae factor de combustibles: va el personalizado (gas natural, IPCC 2006: 56.1 kg CO2/GJ + CH4 y N2O ≈ 202 g CO2e/kWh)
  if (gas) Object.assign(v, { C35: 'Natural Gas', D35: Math.round(gas * 10.36), E35: 'kWh', G35: 202 }) // 37.3 MJ/m³ = 10.36 kWh/m³
  if (+cb.areaM2) v.E14 = Math.round(+cb.areaM2)
  if (refKg && gwp) Object.assign(v, { E82: Math.round(refKg * gwp / 1000), E83: 'No' })
  return v
}

/** Descarga un .zip con los tres formatos oficiales llenos. */
export async function exportarOficiales(proyecto, ev, cargarJSZip) {
  const JSZip = await cargarJSZip()
  const salida = new JSZip()
  const nombre = String(proyecto.name).replace(/[\\/:*?"<>|]/g, '-')
  for (const [k, armar] of [['clima', celdasClima], ['humano', celdasHumano], ['carbono', celdasCarbono]]) {
    const pl = PLANTILLAS[k]
    const r = await fetch(BASE + encodeURIComponent(pl.archivo))
    if (!r.ok) throw new Error(`No se pudo abrir la plantilla oficial: ${pl.archivo}`)
    const lleno = await llenarPlantilla(JSZip, await r.arrayBuffer(), pl.hoja, armar(proyecto, ev))
    salida.file(`${nombre} - ${pl.archivo.replace('LEED v5 D+C_', 'LEED v5 ')}`, lleno)
  }
  const blob = await salida.generateAsync({ type: 'blob' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = `LEED v5 formatos oficiales - ${nombre}.zip`
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 2000)
}
