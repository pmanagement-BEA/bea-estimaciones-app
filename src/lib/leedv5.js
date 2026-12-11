// LEED v5 · herramientas complementarias para proyectos en México.
// Prellena los prerrequisitos del Proceso Integrador con datos públicos y deja marcado lo que el equipo revisa:
//   IPp1 Evaluación de resiliencia climática  · IPp2 Evaluación de impacto humano  · IPp3 Evaluación de carbono
// Fuentes (gratuitas, sin clave): Nominatim/OpenStreetMap (ubicación), NASA POWER (clima diario del punto, 1995–2024),
// Banco Mundial CCKP CMIP6 (cambio proyectado a 2040–2059 por escenario, nivel país) y USGS (sismos).
import { supabase } from './supabase'

export const FESEN = { valor: 0.444, unidad: 'tCO2e/MWh', fuente: 'Factor de Emisión del Sistema Eléctrico Nacional 2024 (SEMARNAT/CRE), vigente', url: 'https://www.gob.mx/cms/uploads/attachment/file/981194/aviso_fesen_2024.pdf' }
export const ESCENARIOS = { 'SSP2-4.5': 'ssp245', 'SSP5-8.5': 'ssp585' }
// Horizonte de la proyección según la vida útil del edificio (columna horizonte = año central)
export const HORIZONTES = {
  2050: { per: '2040-2059', txt: '2040–2059', vida: 'Vida útil hasta 30 años' },
  2070: { per: '2060-2079', txt: '2060–2079', vida: 'Vida útil de 30 a 50 años' },
  2090: { per: '2080-2099', txt: '2080–2099', vida: 'Vida útil de más de 50 años' },
}
export const horizonteDe = h => HORIZONTES[h] || HORIZONTES[2050]
const NIVELES = ['Bajo', 'Medio', 'Alto']
export const MESES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic']
const lvl = n => NIVELES[Math.max(0, Math.min(2, n - 1))]
const num = (v, d = 1) => (v == null || Number.isNaN(v) ? '—' : (+v).toLocaleString('es-MX', { maximumFractionDigits: d }))

// Peligros que pide IPp1 (lista del sistema de calificación LEED v5 BD+C) + sismo como "otro peligro relevante"
export const PELIGROS = [
  { id: 'sequia', nombre: 'Sequía' },
  { id: 'frio', nombre: 'Frío extremo' },
  { id: 'calor', nombre: 'Calor extremo' },
  { id: 'inundacion', nombre: 'Inundación' },
  { id: 'granizo', nombre: 'Granizo' },
  { id: 'lluvia', nombre: 'Lluvia intensa' },
  { id: 'viento', nombre: 'Vientos fuertes' },
  { id: 'deslizamiento', nombre: 'Deslizamientos de tierra' },
  { id: 'nivelmar', nombre: 'Aumento del nivel del mar' },
  { id: 'humo', nombre: 'Humo (incluye incendios forestales)' },
  { id: 'nieve', nombre: 'Nieve' },
  { id: 'marejada', nombre: 'Marea de tormenta' },
  { id: 'tornado', nombre: 'Tornados' },
  { id: 'tsunami', nombre: 'Tsunami' },
  { id: 'incendio', nombre: 'Incendio forestal y urbano' },
  { id: 'sismo', nombre: 'Sismo (otro peligro relevante)' },
]

// ── Ubicación ───────────────────────────────────────────────────────────────
// La dirección importa: define la celda de clima de NASA (~50 × 60 km, un predio en el borde puede caer en la vecina),
// la elevación del predio (nivel del mar, marejada, tsunami) y la distancia a los sismos.
const espera = ms => new Promise(r => setTimeout(r, ms))
let ultimaOSM = 0
async function osm(url) { // regla de uso de OpenStreetMap: una consulta por segundo
  const w = ultimaOSM + 1100 - Date.now(); if (w > 0) await espera(w)
  ultimaOSM = Date.now()
  const r = await fetch(url)
  if (!r.ok) throw new Error('No se pudo ubicar la dirección (OpenStreetMap)')
  return r.json()
}
const PRECISION = { exacta: 4, calle: 3, colonia: 2, municipio: 1 }
export const PRECISION_TXT = { exacta: 'exacta (el predio)', calle: 'a nivel calle', colonia: 'aproximada (por colonia)', municipio: 'aproximada (por municipio)' }
const precisionOSM = t => (['house', 'building', 'amenity', 'shop', 'office', 'tourism', 'leisure', 'industrial', 'commercial', 'retail', 'aeroway', 'aerodrome', 'healthcare'].includes(t) ? 'exacta'
  : ['road', 'highway', 'street', 'construction'].includes(t) ? 'calle'
  : ['suburb', 'neighbourhood', 'quarter', 'district', 'locality', 'hamlet', 'isolated_dwelling', 'city_block', 'residential'].includes(t) ? 'colonia' : 'municipio')
const deOSM = x => ({
  lat: +x.lat, lon: +x.lon, nombre: x.display_name,
  municipio: x.address?.borough || x.address?.city_district || x.address?.city || x.address?.town || x.address?.municipality || x.address?.county || x.address?.village || '',
  estado: x.address?.state || '',
  precision: x.address?.house_number ? 'exacta' : x.category === 'highway' ? 'calle' : precisionOSM(x.addresstype || x.type),
})
/** Abreviaturas comunes en direcciones de México que OpenStreetMap no entiende. */
export function normalizarDireccion(t) {
  return String(t || '')
    .replace(/\bC\.?\s?P\.?\s*\d{5}\b/gi, '').replace(/\b\d{5}\b(?=\s*,|\s*$)/g, '')
    .replace(/\bAv(e|da)?\.?\s/gi, 'Avenida ').replace(/\bBlvd?\.?\s/gi, 'Boulevard ').replace(/\bCalz\.?\s/gi, 'Calzada ')
    .replace(/\bCarr\.?\s/gi, 'Carretera ').replace(/\bProl\.?\s/gi, 'Prolongación ').replace(/\bPriv\.?\s/gi, 'Privada ')
    .replace(/\bGral\.?\s/gi, 'General ').replace(/\bLic\.?\s/gi, 'Licenciado ').replace(/\bIng\.?\s/gi, 'Ingeniero ')
    .replace(/\bCol(onia)?\.?\s/gi, '').replace(/\bFracc(ionamiento)?\.?\s/gi, '').replace(/\b(No|Núm|Num)\.?\s*(?=\d)/gi, '').replace(/#\s*/g, '')
    .replace(/\b(\d+)\s*(y|,)\s*\d+\b(?=\s*,)/g, '$1').replace(/\b(Alcald[ií]a|Delegaci[oó]n|Municipio de)\s+/gi, '').replace(/,\s*M[eé]xico\s*$/i, '').replace(/\bS\/?N\b/gi, '').replace(/\bN\.?\s?L\.?$/i, 'Nuevo León').replace(/\bEdo\.?\s?(de\s)?Méx(ico)?\.?/gi, 'Estado de México').replace(/\bCDMX\b/gi, 'Ciudad de México')
    .replace(/\s{2,}/g, ' ').replace(/\s*,\s*(,\s*)*/g, ', ').replace(/^[\s,]+|[\s,]+$/g, '')
}
/** La dirección trae calle (número o palabra de vialidad); si no, solo se puede ubicar el municipio. */
export const tieneCalle = t => /\d/.test(String(t || '').replace(/\b\d{5}\b/g, '')) || /\b(av|avenida|calle|blvd|boulevard|bulevar|calz|calzada|carr|carretera|km|kil[oó]metro|privada|prolongaci[oó]n|circuito|paseo|perif[eé]rico|libramiento|lote|manzana|andador|cerrada|eje)\b/i.test(String(t || ''))
/** Proyectos fuera de México: aquí no aplican las fuentes de México (para EUA, Site Signal de Green Badger). */
export const fueraDeMexico = t => /\b(texas|tx|(?<!baja\s)california|arizona|florida|estados unidos|usa|eua|ee\.?\s?uu\.?|u\.s\.a?\.?)\b/i.test(String(t || '')) || /,\s*CA\b/.test(String(t || ''))
/** Varias sedes en un solo proyecto ("Culiacán, Sinaloa y Saltillo, Coahuila"): se evalúa la primera. */
export const primeraSede = t => (tieneCalle(t) ? null : (String(t || '').split(/\s+y\s+/i).length > 1 ? String(t).split(/\s+y\s+/i)[0].trim() : null))
const sinAcentos = x => String(x || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()

/** Coordenadas pegadas ("25.67, -100.34") o una liga de Google Maps (…/@25.67,-100.34,… o ?q=25.67,-100.34). */
export function coordenadasDe(t) {
  const m = String(t || '').match(/@(-?\d{1,2}\.\d+),\s*(-?\d{1,3}\.\d+)/) || String(t || '').match(/(?:^|[=\s(])(-?\d{1,2}\.\d{3,})\s*,\s*(-?\d{1,3}\.\d{3,})/)
  if (!m) return null
  const lat = +m[1], lon = +m[2]
  return Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? { lat, lon } : null
}
async function buscarOSM(q) {
  return (await osm(`https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&limit=5&countrycodes=mx&accept-language=es&q=${encodeURIComponent(q)}`)).map(deOSM)
}
async function buscarPhoton(q) { // segundo buscador (también OpenStreetMap, otro motor): encuentra números que Nominatim no
  try {
    const r = await fetch(`https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&limit=5`)
    if (!r.ok) return []
    const d = await r.json()
    return (d.features || []).filter(f => f.properties?.countrycode === 'MX').map(f => {
      const x = f.properties
      return {
        lat: f.geometry.coordinates[1], lon: f.geometry.coordinates[0],
        nombre: [x.name, [x.street, x.housenumber].filter(Boolean).join(' '), x.district, x.city, x.state].filter(Boolean).join(', '),
        municipio: x.county || x.city || '', estado: x.state || '',
        precision: x.housenumber || x.type === 'house' ? 'exacta' : x.type === 'street' || x.osm_key === 'highway' ? 'calle' : ['district', 'locality'].includes(x.type) ? 'colonia' : 'municipio',
      }
    })
  } catch { return [] }
}
async function inversa(lat, lon) {
  try { const x = await osm(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&addressdetails=1&accept-language=es&lat=${lat}&lon=${lon}`); return x?.address ? deOSM({ ...x, lat, lon }) : null } catch { return null }
}
/**
 * Busca la dirección con varias formas (tal cual, sin abreviaturas, sin colonia) y dos buscadores;
 * si nada da con la calle, cae a colonia o municipio y lo marca como aproximado.
 * También acepta coordenadas o una liga de Google Maps (lo más preciso).
 */
export async function ubicar(direccion) {
  const marca = l => l.map(o => ({ ...o, aprox: PRECISION[o.precision] < 3 }))
  const c = coordenadasDe(direccion)
  if (c) { const r = await inversa(c.lat, c.lon); return marca([{ ...(r || {}), ...c, nombre: r?.nombre || `${c.lat}, ${c.lon}`, precision: 'exacta' }]) }
  if (fueraDeMexico(direccion)) return []
  const partes = s => s.split(',').map(x => x.trim()).filter(Boolean)
  const sede = primeraSede(direccion)
  if (sede || !tieneCalle(direccion)) {
    // Solo trae ciudad/municipio: se ubica el centro del municipio (no un comercio que se llame igual)
    let q = normalizarDireccion(sede || direccion)
    const buscaMun = x => osm(`https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&limit=5&countrycodes=mx&accept-language=es&featureType=settlement&q=${encodeURIComponent(x)}`).then(r => r.map(deOSM))
    let l = await buscaMun(q)
    if (!l.length && partes(q).length > 2) { q = partes(q).slice(-2).join(', '); l = await buscaMun(q) } // "Pocket Park, Ciénega de Flores, N.L." → el municipio
    if (!l.length) {
      // municipios que no son localidad (Los Cabos) o lugares con nombre (Aeropuerto de Guadalajara, un parque industrial)
      const g = await buscarOSM(normalizarDireccion(sede || direccion))
      const mun = g.filter(o => o.precision === 'municipio')
      if (mun.length && !g.some(o => PRECISION[o.precision] > 1)) l = mun
      else return marca(g.map(o => ({ ...o, multisede: !!sede })))
    }
    const primera = sinAcentos(partes(q)[0])
    l.sort((a, b) => (sinAcentos(b.nombre).startsWith(primera) ? 1 : 0) - (sinAcentos(a.nombre).startsWith(primera) ? 1 : 0))
    return marca(l.map(o => ({ ...o, precision: 'municipio', multisede: !!sede })))
  }
  const norm = normalizarDireccion(direccion)
  const np = partes(norm)
  const variantes = [...new Set([direccion.trim(), norm, np.length >= 4 ? [np[0], ...np.slice(-2)].join(', ') : ''].filter(Boolean))]
  let todas = []
  const buenas = () => todas.filter(o => PRECISION[o.precision] >= 3)
  for (const v of variantes) { todas.push(...await buscarOSM(v)); if (buenas().length) break }
  if (!buenas().length) todas.push(...await buscarPhoton(norm))
  if (!buenas().length && !todas.length) {
    for (const n of [3, 2]) {
      if (np.length <= n - 1) continue
      const l = await buscarOSM(np.slice(-n).join(', '))
      if (l.length) { todas.push(...l.map(o => ({ ...o, precision: PRECISION[o.precision] > 2 ? 'colonia' : o.precision }))); break }
    }
  }
  // únicas (a menos de ~50 m son la misma) y de la más precisa a la menos
  const vistas = []
  const claves = np.slice(1).map(sinAcentos).filter(x => x.length > 3)
  const coincide = o => claves.filter(k => sinAcentos(o.nombre).includes(k)).length
  for (const o of todas.sort((a, b) => coincide(b) - coincide(a) || PRECISION[b.precision] - PRECISION[a.precision])) if (!vistas.some(v => Math.abs(v.lat - o.lat) < 0.0005 && Math.abs(v.lon - o.lon) < 0.0005)) vistas.push(o)
  return marca(vistas.slice(0, 6))
}

/** Elevación del predio (modelo de terreno SRTM ~30 m). La de NASA es el promedio de su celda y puede errar cientos de metros. */
async function elevacionSitio(lat, lon) {
  try {
    const r = await fetch(`https://api.open-elevation.com/api/v1/lookup?locations=${lat},${lon}`, { signal: AbortSignal.timeout(10000) })
    if (!r.ok) return null
    const v = (await r.json())?.results?.[0]?.elevation
    return v == null ? null : Math.round(v)
  } catch { return null }
}

// ── Datos públicos ──────────────────────────────────────────────────────────
async function clima(lat, lon, dTx = 0, dTn = 0) {
  const url = `https://power.larc.nasa.gov/api/temporal/daily/point?parameters=T2M_MAX,T2M_MIN,PRECTOTCORR,WS10M_MAX,TOA_SW_DWN&community=RE&longitude=${lon}&latitude=${lat}&start=19950101&end=20241231&format=JSON`
  const r = await fetch(url)
  if (!r.ok) throw new Error('NASA POWER no respondió')
  const d = await r.json()
  const p = d.properties.parameter
  const dias = Object.keys(p.T2M_MAX)
  const años = {}
  const mes = Array.from({ length: 12 }, () => ({ lluvia: 0, eto: 0, dias: 0, dlluvia: 0 }))
  for (const k of dias) {
    const a = k.slice(0, 4)
    const tx = p.T2M_MAX[k], tn = p.T2M_MIN[k], pr = p.PRECTOTCORR[k], ws = p.WS10M_MAX[k]
    if ([tx, tn, pr, ws].some(v => v == null || v <= -900)) continue
    // Agua: lluvia y evapotranspiración de referencia (Hargreaves; radiación extraterrestre de NASA en kWh/m²/día)
    const ra = p.TOA_SW_DWN?.[k], m = mes[+k.slice(4, 6) - 1]
    m.dias++; m.lluvia += pr; if (pr >= 1) m.dlluvia++
    if (ra != null && ra > -900) m.eto += 0.0023 * ra * 3.6 * 0.408 * ((tx + tn) / 2 + 17.8) * Math.sqrt(Math.max(0, tx - tn))
    const y = (años[a] ||= { hd35: 0, fd: 0, prec: 0, rx1day: 0, r50: 0, viento: 0, nieve: 0, seco: 0, cdd: 0, txx: -99, hd35f: 0, fdf: 0 })
    if (tx >= 35) y.hd35++
    if (tn < 0) y.fd++
    // Futuro: la misma serie diaria del sitio con el calentamiento proyectado (método de cambio delta)
    if (tx + dTx >= 35) y.hd35f++
    if (tn + dTn < 0) y.fdf++
    y.prec += pr
    y.rx1day = Math.max(y.rx1day, pr)
    if (pr >= 50) y.r50++
    if (ws >= 17) y.viento++
    if (pr >= 1 && tx < 2) y.nieve++
    y.seco = pr < 1 ? y.seco + 1 : 0
    y.cdd = Math.max(y.cdd, y.seco)
    y.txx = Math.max(y.txx, tx)
  }
  const lista = Object.values(años)
  const prom = k => lista.reduce((s, y) => s + y[k], 0) / (lista.length || 1)
  return {
    periodo: '1995–2024', años: lista.length, elevacion: d.geometry?.coordinates?.[2] ?? null,
    hd35: prom('hd35'), fd: prom('fd'), prec: prom('prec'), rx1day: prom('rx1day'), r50: prom('r50'),
    viento: prom('viento'), nieve: prom('nieve'), cdd: prom('cdd'), txx: prom('txx'),
    futuro: { hd35: prom('hd35f'), fd: prom('fdf'), dTx, dTn },
    agua: (() => {
      const n = lista.length || 1
      const meses = mes.map(x => ({ lluvia: x.lluvia / n, eto: x.eto / n, diasLluvia: x.dlluvia / n }))
      return { meses, lluviaAnual: meses.reduce((t, x) => t + x.lluvia, 0), etoAnual: meses.reduce((t, x) => t + x.eto, 0), diasLluvia: meses.reduce((t, x) => t + x.diasLluvia, 0) }
    })(),
  }
}

// Cambio proyectado (Banco Mundial CCKP, CMIP6, mediana del ensamble, nivel país): 2040–2059 contra 1995–2014
const cacheCambio = {}
async function cambio(escenario, horizonte = 2050) {
  const ssp = ESCENARIOS[escenario] || 'ssp245'
  const per = horizonteDe(horizonte).per
  const clave = `${ssp}|${per}`
  if (cacheCambio[clave]) return cacheCambio[clave]
  const base = 'https://cckpapi.worldbank.org/cckp/v1/cmip6-x0.25_climatology'
  const traer = async (v, per) => {
    const r = await fetch(`${base}_${v}_climatology_annual_${per}_ensemble_all_mean/MEX?_format=json`)
    const d = await r.json()
    const x = d?.data?.MEX
    return x ? Object.values(x)[0] : null
  }
  const vars = ['hd35', 'fd', 'txx', 'tnn', 'cdd', 'rx1day', 'r50mm']
  const out = {}
  await Promise.all(vars.map(async v => {
    const [h, f] = await Promise.all([traer(v, '1995-2014_median_historical'), traer(v, `${per}_median_${ssp}`)])
    out[v] = h != null && f != null ? { hist: h, fut: f, delta: f - h, razon: h ? f / h : null } : null
  }))
  cacheCambio[clave] = out
  return out
}

async function sismos(lat, lon) {
  const r = await fetch(`https://earthquake.usgs.gov/fdsnws/event/1/count?format=geojson&latitude=${lat}&longitude=${lon}&maxradiuskm=150&minmagnitude=5&starttime=1970-01-01`)
  if (!r.ok) return null
  return (await r.json()).count
}

// ── Servicios y transporte cercanos (OpenStreetMap, Overpass) ──────────────────
// Clasificados en los tipos de uso de LEED (usos diversos) y paradas de transporte. Distancia en línea recta: es un tamizado.
export const USOS = [
  { id: 'alimentos', nombre: 'Abasto de alimentos', t: x => ['supermarket', 'convenience', 'greengrocer', 'bakery', 'butcher'].includes(x.shop) || x.amenity === 'marketplace' },
  { id: 'comercio', nombre: 'Comercio de servicio a la comunidad', t: x => !!x.shop || x.amenity === 'pharmacy' },
  { id: 'servicios', nombre: 'Servicios', t: x => ['bank', 'atm', 'restaurant', 'cafe', 'fast_food', 'bar', 'post_office', 'fuel', 'car_wash', 'veterinary'].includes(x.amenity) },
  { id: 'civicos', nombre: 'Cívicos y comunitarios', t: x => ['townhall', 'community_centre', 'police', 'fire_station', 'library', 'place_of_worship', 'social_facility', 'clinic', 'hospital', 'doctors', 'dentist', 'kindergarten', 'childcare', 'courthouse'].includes(x.amenity) },
  { id: 'recreacion', nombre: 'Recreación, educación y salud', t: x => ['park', 'fitness_centre', 'sports_centre', 'playground'].includes(x.leisure) || ['school', 'university', 'college', 'theatre', 'cinema'].includes(x.amenity) },
]
const esTransporte = x => x.highway === 'bus_stop' || ['platform', 'station', 'stop_position'].includes(x.public_transport) || ['station', 'tram_stop', 'halt', 'subway_entrance'].includes(x.railway)
const metros = (a, b, c, d) => Math.round(Math.hypot((a - c) * 111320, (b - d) * 111320 * Math.cos(a * Math.PI / 180)))
export async function servicios(lat, lon) {
  const q = `[out:json][timeout:40];(nwr(around:800,${lat},${lon})[amenity];nwr(around:800,${lat},${lon})[shop];nwr(around:800,${lat},${lon})[leisure~"park|fitness_centre|sports_centre|playground"];nwr(around:800,${lat},${lon})[highway=bus_stop];nwr(around:800,${lat},${lon})[public_transport];nwr(around:800,${lat},${lon})[railway~"station|tram_stop|halt|subway_entrance"];way(around:200,${lat},${lon})[highway~"^(motorway|trunk|primary)$"];nwr(around:1000,${lat},${lon})[natural~"^(wood|scrub|heath)$"];nwr(around:1000,${lat},${lon})[landuse=forest];nwr(around:400,${lat},${lon})[historic];);out center tags;way(around:100,${lat},${lon})[building];out tags geom;`
  for (const srv of ['https://maps.mail.ru/osm/tools/overpass/api/interpreter', 'https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter']) {
    try {
      const r = await fetch(srv, { method: 'POST', body: 'data=' + encodeURIComponent(q), signal: AbortSignal.timeout(60000) })
      if (!r.ok) continue
      const d = await r.json()
      const lugares = [], transporte = [], vias = new Set(), historicos = new Set(), edificios = []
      let vegetacion = 0
      for (const e of d.elements || []) {
        const x = e.tags || {}
        if (e.geometry && x.building) { edificios.push(e); continue }
        if (/^(motorway|trunk|primary)$/.test(x.highway || '')) { vias.add(x.name || x.ref || 'vialidad primaria'); continue }
        if (/^(wood|scrub|heath)$/.test(x.natural || '') || x.landuse === 'forest') { vegetacion++; continue }
        if (x.historic) { if (x.name) historicos.add(x.name); continue }
        const la = e.lat ?? e.center?.lat, lo = e.lon ?? e.center?.lon
        if (la == null) continue
        const dist = metros(lat, lon, la, lo)
        if (esTransporte(x)) { transporte.push({ nombre: x.name || (x.railway ? 'Estación' : 'Parada'), tipo: x.railway || x.highway || x.public_transport, dist }); continue }
        const u = USOS.find(k => k.t(x))
        if (u && x.name) lugares.push({ nombre: x.name, uso: u.id, tipo: x.shop || x.amenity || x.leisure, dist })
      }
      // un lugar por nombre y uso (los edificios y sus nodos repiten)
      const unicos = Object.values(Object.fromEntries(lugares.sort((a, b) => b.dist - a.dist).map(l => [`${l.uso}|${l.nombre.toLowerCase()}`, l]))).sort((a, b) => a.dist - b.dist)
      const paradas = Object.values(Object.fromEntries(transporte.sort((a, b) => b.dist - a.dist).map(l => [l.nombre.toLowerCase(), l]))).sort((a, b) => a.dist - b.dist)
      const porUso = Object.fromEntries(USOS.map(u => [u.id, unicos.filter(l => l.uso === u.id).length]))
      return { radio: 800, fecha: new Date().toISOString(), porUso, usosConLugar: USOS.filter(u => porUso[u.id] > 0).length, lugares: unicos.slice(0, 80), total: unicos.length,
        paradas: paradas.slice(0, 40), paradas400: paradas.filter(x => x.dist <= 400).length, rieles800: paradas.filter(x => /station|tram|halt|subway/.test(x.tipo)).length,
        vias: [...vias], vegetacion, historicos: [...historicos], edificio: huella(edificios, lat, lon) }
    } catch { /* siguiente servidor */ }
  }
  return null
}

// Huella del edificio que contiene el punto (o el más cercano a menos de 100 m), en m²
function huella(edificios, lat, lon) {
  const k = 111320, kx = k * Math.cos(lat * Math.PI / 180)
  let mejor = null
  for (const e of edificios) {
    const pts = e.geometry.map(g => [(g.lon - lon) * kx, (g.lat - lat) * k])
    let area = 0, dentro = false, cx = 0, cy = 0
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      area += pts[j][0] * pts[i][1] - pts[i][0] * pts[j][1]
      if ((pts[i][1] > 0) !== (pts[j][1] > 0) && 0 < (pts[j][0] - pts[i][0]) * (0 - pts[i][1]) / (pts[j][1] - pts[i][1]) + pts[i][0]) dentro = !dentro
      cx += pts[i][0]; cy += pts[i][1]
    }
    area = Math.abs(area) / 2
    const dist = dentro ? 0 : Math.hypot(cx / pts.length, cy / pts.length)
    if (area < 50) continue
    if (!mejor || dist < mejor.dist || (dist === mejor.dist && area > mejor.area)) mejor = { area: Math.round(area), dist: Math.round(dist), niveles: +e.tags['building:levels'] || null, tipo: e.tags.building, nombre: e.tags.name || '' }
  }
  return mejor
}

// Indicadores municipales del Atlas Nacional de Riesgos (CENAPRED): grados de peligro oficiales por municipio,
// más marginación, pobreza, población e infraestructura. Población 2020 del catálogo de INEGI.
const CAMPOS_MUN = 'CLAVE_MU_1,NOM_MUN,NOM_ENT_,POBTOT_,POBFEM_,TVIVHAB_,BANCOS,GASOLINERA,HOTELES,SUPERMERCA,AEROPUERTO,GVS_ISE10,SEP,HOSPITALES,BIBLIOTECA,GP_ONDASCA,GP_CICLNES,GP_BAJASTE,GP_NEVADAS,GP_GRANIZO,GP_TORMELE,GP_SEQUIA2,G_RESILIEN,G_MARGINAC,G_REZAGOSO,GP_SUSTOX,GP_SUSINFL,G_SUSCELAD,GP_SISMICO,GP_TSUNAMI,GP_INUNDAC,DECLARATOR,POP2030,V_CC,ATLAS_MUN,TOTAL_NINO,TOTAL_ADOL,Porc_2015,FAM_LINGUI,NOMAGRUP,JALES_MINA,PRESAS'
export async function riesgosMunicipio(lat, lon) {
  try {
    const u = `https://rmgir.proyectomesoamerica.org/server/rest/services/Aplicativos/MuniAPPInfo/MapServer/0/query?geometry=${lon},${lat}&geometryType=esriGeometryPoint&inSR=4326&spatialRel=esriSpatialRelIntersects&outFields=${CAMPOS_MUN}&returnGeometry=false&f=json`
    const r = await fetch(u, { signal: AbortSignal.timeout(30000) })
    if (!r.ok) return null
    const m = (await r.json())?.features?.[0]?.attributes
    if (!m) return null
    const cve = String(m.CLAVE_MU_1 || '').padStart(5, '0')
    try {
      const g = await fetch(`https://gaia.inegi.org.mx/wscatgeo/v2/mgem/${cve.slice(0, 2)}/${cve.slice(2)}`, { signal: AbortSignal.timeout(15000) })
      const x = (await g.json())?.datos?.[0]
      if (x) Object.assign(m, { pob2020: +x.pob_total, fem2020: +x.pob_femenina, viv2020: +x.total_viviendas_habitadas })
    } catch { /* sin INEGI: queda el dato de CENAPRED */ }
    return { ...m, fuente: 'CENAPRED, indicadores municipales del Atlas Nacional de Riesgos', fecha: new Date().toISOString() }
  } catch { return null }
}

/** Corre la evaluación automática de un punto. */
export async function evaluarPunto(lat, lon, escenario = 'SSP2-4.5', horizonte = 2050) {
  const [cam, s, elev, serv, mun] = await Promise.all([cambio(escenario, horizonte).catch(() => ({})), sismos(lat, lon).catch(() => null), elevacionSitio(lat, lon), servicios(lat, lon).catch(() => null), riesgosMunicipio(lat, lon)])
  const c = await clima(lat, lon, cam.txx?.delta || 0, cam.tnn?.delta || 0)
  c.elevacionCelda = c.elevacion
  if (elev != null) { c.elevacion = elev; c.elevacionFuente = 'predio' }
  return { clima: c, cambio: cam, sismos150km: s, servicios: serv, municipio: mun, escenario, horizonte: +horizonte || 2050, fecha: new Date().toISOString() }
}

// ── Modo detallado: 8 preguntas del edificio → exposición, sensibilidad y capacidad adaptativa por peligro ──
// Todas opcionales; si no se contestan se usa el valor por defecto (Media) y queda marcado como supuesto.
export const CUESTIONARIO = [
  { id: 'equipos', txt: 'Ubicación de equipos críticos (eléctricos y mecánicos)', op: [[3, 'Sótano'], [2, 'Planta baja'], [1, 'Azotea o nivel elevado']] },
  { id: 'piso', txt: 'Nivel de piso terminado respecto a la calle', op: [[3, 'Debajo del nivel de calle'], [2, 'Al nivel de calle'], [1, 'Elevado más de 50 cm']] },
  { id: 'energia', txt: 'Respaldo eléctrico', op: [[1, 'Ninguno'], [2, 'Planta parcial (cargas críticas)'], [3, 'Planta al 100% o más de 72 h']] },
  { id: 'aguaRes', txt: 'Reserva de agua (cisterna)', op: [[1, 'Menos de 1 día'], [2, 'De 1 a 3 días'], [3, 'Más de 3 días']] },
  { id: 'ocupacion', txt: 'Tipo de ocupación', op: [[1, 'Baja (bodega, industria)'], [2, 'Media (oficina, comercio)'], [3, 'Alta o vulnerable (hospital, escuela, vivienda, hotel)']] },
  { id: 'envolvente', txt: 'Envolvente', op: [[3, 'Ligera, sin aislamiento'], [2, 'Estándar'], [1, 'Alto desempeño (aislada, vidrio de control solar)']] },
  { id: 'estructura', txt: 'Diseño estructural', op: [[3, 'Reglamento anterior o sin memoria'], [2, 'Reglamento vigente'], [1, 'Con margen sobre el reglamento (sismo y viento)']] },
  { id: 'pasiva', txt: 'Supervivencia pasiva (ventilación natural, sombreado, luz natural)', op: [[1, 'No'], [2, 'Parcial'], [3, 'Sí']] },
]
const prom2 = (...v) => { const x = v.filter(n => n != null); return x.length ? Math.round(x.reduce((a, b) => a + b, 0) / x.length) : null }
// Para cada peligro: qué preguntas definen exposición (E), sensibilidad (S) y capacidad adaptativa (A)
const RUBRICA = {
  calor: { S: ['envolvente', 'ocupacion'], A: ['energia', 'pasiva'] },
  frio: { S: ['envolvente', 'ocupacion'], A: ['energia', 'pasiva'] },
  sequia: { S: ['ocupacion'], A: ['aguaRes'] },
  inundacion: { E: ['piso', 'equipos'], S: ['ocupacion'], A: ['energia', 'aguaRes'] },
  lluvia: { E: ['piso', 'equipos'], S: ['envolvente'], A: ['energia'] },
  nivelmar: { E: ['piso', 'equipos'], S: ['ocupacion'], A: ['energia'] },
  marejada: { E: ['piso', 'equipos'], S: ['ocupacion'], A: ['energia'] },
  tsunami: { E: ['piso', 'equipos'], S: ['ocupacion'], A: ['energia'] },
  viento: { S: ['estructura', 'envolvente'], A: ['energia'] },
  tornado: { S: ['estructura', 'envolvente'], A: ['energia'] },
  granizo: { S: ['envolvente'], A: ['energia'] },
  nieve: { S: ['estructura'], A: ['energia'] },
  sismo: { S: ['estructura', 'ocupacion'], A: ['energia', 'aguaRes'] },
  deslizamiento: { S: ['estructura'], A: ['energia'] },
  humo: { S: ['ocupacion', 'envolvente'], A: ['pasiva'] },
  incendio: { S: ['ocupacion', 'estructura'], A: ['aguaRes', 'energia'] },
}
function derivar(id, resp = {}) {
  const r = RUBRICA[id] || {}, out = {}, notas = []
  for (const k of ['E', 'S', 'A']) {
    const ps = (r[k] || []).filter(q => resp[q])
    const v = prom2(...ps.map(q => +resp[q]))
    if (v != null) { out[k] = v; notas.push(`${k === 'E' ? 'Exposición' : k === 'S' ? 'Sensibilidad' : 'Capacidad'} por ${ps.map(q => CUESTIONARIO.find(c => c.id === q).txt.split(' (')[0].toLowerCase()).join(' y ')}`) }
  }
  return { ...out, nota: notas.join('; ') }
}

// ── Peligros: nivel automático (o "revisar") con su dato observado y proyectado ──
/** Devuelve las filas de IPp1 con lo automático y lo revisado por el equipo. */
export function filasPeligros(auto, revision = {}) {
  const c = auto?.clima, cam = auto?.cambio || {}
  const futuro = (k, obs) => (cam[k] && obs != null ? Math.max(0, obs + cam[k].delta) : null)
  const elevBaja = c?.elevacion != null && c.elevacion < 50
  const cambioRel = (obs, fut) => (fut == null || obs == null ? 0 : (fut - obs) / Math.max(obs, 1)) // cuánto empeora a futuro
  const reglas = {
    calor: () => { const f = c.futuro?.dTx ? c.futuro.hd35 : null; return { obs: `${num(c.hd35)} días/año ≥ 35 °C · máx. anual ${num(c.txx)} °C`, proy: f != null ? `${num(f)} días/año ≥ 35 °C · máx. anual ${num(c.txx + c.futuro.dTx)} °C (+${num(c.futuro.dTx)} °C)` : '—', nivel: Math.max(c.hd35, f ?? 0) >= 30 ? 3 : Math.max(c.hd35, f ?? 0) >= 5 ? 2 : 1, tend: cambioRel(c.hd35, f) } },
    frio: () => { const f = c.futuro?.dTn ? c.futuro.fd : null; return { obs: `${num(c.fd)} días/año con mínima < 0 °C`, proy: f != null ? `${num(f)} días/año (+${num(c.futuro.dTn)} °C en la mínima)` : '—', nivel: c.fd >= 20 ? 3 : c.fd >= 3 ? 2 : 1, tend: cambioRel(c.fd, f) } },
    sequia: () => { const f = futuro('cdd', c.cdd); return { obs: `${num(c.prec, 0)} mm/año · ${num(c.cdd, 0)} días secos seguidos (máx. anual)`, proy: f != null ? `${num(f, 0)} días secos seguidos` : '—', nivel: c.prec < 500 || c.cdd >= 90 ? 3 : c.prec < 800 || c.cdd >= 60 ? 2 : 1, tend: cambioRel(c.cdd, f) } },
    lluvia: () => { const f = cam.rx1day ? c.rx1day * (cam.rx1day.razon || 1) : null; return { obs: `${num(c.rx1day, 0)} mm máx. en un día (promedio anual) · ${num(c.r50)} días/año ≥ 50 mm`, proy: f != null ? `${num(f, 0)} mm máx. en un día` : '—', nivel: c.r50 >= 2 || c.rx1day >= 80 ? 3 : c.r50 >= 0.5 || c.rx1day >= 50 ? 2 : 1, tend: cambioRel(c.rx1day, f) } },
    inundacion: () => { const l = reglas.lluvia(); return { obs: `Por lluvia: ${l.obs}`, proy: l.proy, nivel: l.nivel, tend: l.tend, revisar: 'Confirmar con el Atlas Nacional de Riesgos (zonas inundables) y la topografía del predio' } },
    viento: () => ({ obs: `${num(c.viento)} días/año con viento ≥ 17 m/s (promedio de la celda, subestima ráfagas)`, proy: 'Sin proyección confiable', nivel: c.viento >= 5 ? 3 : c.viento >= 1 ? 2 : 1, revisar: 'Revisar zona de huracanes y la NTC/CFE de viento del sitio' }),
    nieve: () => ({ obs: `${num(c.nieve)} días/año con precipitación y máxima < 2 °C`, proy: 'Tiende a bajar con el calentamiento', nivel: c.nieve >= 5 ? 3 : c.nieve >= 1 ? 2 : 1 }),
    nivelmar: () => (elevBaja ? { obs: `Elevación ${num(c.elevacion, 0)} m`, proy: '—', nivel: null, revisar: 'Zona baja: verificar distancia a la costa y escenarios de aumento del nivel del mar' } : { obs: `Elevación ${num(c.elevacion, 0)} m (más de 50 m)`, proy: '—', nivel: 1 }),
    marejada: () => (elevBaja ? { obs: `Elevación ${num(c.elevacion, 0)} m`, proy: '—', nivel: null, revisar: 'Zona baja: verificar si está en zona costera expuesta a marea de tormenta' } : { obs: `Elevación ${num(c.elevacion, 0)} m (más de 50 m)`, proy: '—', nivel: 1 }),
    tsunami: () => (elevBaja ? { obs: `Elevación ${num(c.elevacion, 0)} m`, proy: '—', nivel: null, revisar: 'Zona baja: verificar con el Atlas de Riesgos si es costa del Pacífico expuesta' } : { obs: `Elevación ${num(c.elevacion, 0)} m (más de 50 m)`, proy: '—', nivel: 1 }),
    sismo: () => (auto.sismos150km == null ? { obs: '—', proy: '—', nivel: null, revisar: 'Consultar la regionalización sísmica (CFE/Atlas de Riesgos)' } : { obs: `${auto.sismos150km} sismos M ≥ 5 a menos de 150 km desde 1970 (USGS)`, proy: 'No aplica', nivel: auto.sismos150km >= 10 ? 3 : auto.sismos150km >= 2 ? 2 : 1 }),
    granizo: () => ({ obs: '—', proy: '—', nivel: null, revisar: 'Consultar el Atlas Nacional de Riesgos (granizo)' }),
    deslizamiento: () => ({ obs: '—', proy: '—', nivel: null, revisar: 'Revisar pendientes del predio y el Atlas de Riesgos (inestabilidad de laderas)' }),
    humo: () => ({ obs: '—', proy: '—', nivel: null, revisar: 'Revisar incendios cercanos (CONAFOR / NASA FIRMS) y calidad del aire local' }),
    tornado: () => ({ obs: '—', proy: '—', nivel: null, revisar: 'Revisar registros locales (en México son poco frecuentes y poco documentados)' }),
    incendio: () => ({ obs: '—', proy: '—', nivel: null, revisar: 'Revisar vegetación colindante y el Atlas de Riesgos (incendios forestales)' }),
  }
  // Grado oficial de CENAPRED por municipio: completa lo que NASA no mide y sube el nivel si el oficial es mayor
  const m = auto?.municipio
  const G = { 'Sin peligro': 1, 'Muy bajo': 1, 'Bajo': 1, 'Medio': 2, 'Alto': 3, 'Muy alto': 3 }
  const g = k => (m && m[k] ? G[m[k]] || null : null)
  const CEN = { sequia: ['GP_SEQUIA2', 'sequía'], frio: ['GP_BAJASTE', 'bajas temperaturas'], calor: ['GP_ONDASCA', 'ondas de calor'], inundacion: ['GP_INUNDAC', 'inundaciones'], granizo: ['GP_GRANIZO', 'granizo'], viento: ['GP_CICLNES', 'ciclones tropicales'], deslizamiento: ['G_SUSCELAD', 'susceptibilidad de laderas'], nieve: ['GP_NEVADAS', 'nevadas'], sismo: ['GP_SISMICO', 'peligro sísmico'] }
  const ajustar = (id, a) => {
    if (!m) return a
    const veg = auto?.servicios?.vegetacion
    if (CEN[id] && g(CEN[id][0])) {
      const [k, t] = CEN[id]
      const nivel = a.nivel == null ? g(k) : Math.max(a.nivel, g(k))
      return { ...a, obs: `${a.obs === '—' ? '' : a.obs + ' · '}CENAPRED (${t}, municipio): ${m[k]}`, nivel, revisar: a.nivel == null ? '' : a.revisar }
    }
    if (id === 'lluvia' && g('GP_TORMELE')) return { ...a, obs: `${a.obs} · CENAPRED tormentas eléctricas: ${m.GP_TORMELE}` }
    if (id === 'tsunami') return elevBaja ? { obs: `Elevación ${num(c?.elevacion, 0)} m · CENAPRED tsunami: ${m.GP_TSUNAMI}`, proy: '—', nivel: g('GP_TSUNAMI') || 1, revisar: '' } : a
    if (id === 'marejada') return elevBaja ? { obs: `Elevación ${num(c?.elevacion, 0)} m · CENAPRED ciclones: ${m.GP_CICLNES}`, proy: 'Aumenta con el nivel del mar', nivel: Math.max(2, g('GP_CICLNES') || 1), revisar: '' } : a
    if (id === 'nivelmar') return elevBaja ? { obs: `Elevación ${num(c?.elevacion, 0)} m sobre el nivel del mar`, proy: 'Aumento proyectado del nivel del mar en la costa', nivel: (g('GP_TSUNAMI') > 1 || g('GP_CICLNES') > 1) ? (c.elevacion < 10 ? 3 : 2) : 1, revisar: '' } : a
    if (id === 'tornado') return { obs: `Sin índice municipal de tornados; tormentas eléctricas (CENAPRED): ${m.GP_TORMELE || '—'}`, proy: '—', nivel: g('GP_TORMELE') >= 3 ? 2 : 1, revisar: '' }
    if (id === 'humo' || id === 'incendio') {
      const sq = g('GP_SEQUIA2') || 1
      const nivel = veg == null ? (sq >= 3 ? 2 : 1) : (veg >= 15 && sq >= 2 ? 3 : veg >= 5 || sq >= 3 ? 2 : 1)
      return { obs: `${veg == null ? 'Sin dato de vegetación' : `${veg} zonas de vegetación o arbolado a menos de 1 km (OpenStreetMap)`} · sequía CENAPRED: ${m.GP_SEQUIA2 || '—'}`, proy: 'Aumenta con más días secos', nivel, revisar: '' }
    }
    return a
  }
  return PELIGROS.map(p => {
    const a = ajustar(p.id, c ? (reglas[p.id] ? reglas[p.id]() : { obs: '—', proy: '—', nivel: null }) : { obs: '—', proy: '—', nivel: null })
    const r = revision[p.id] || {}
    const nivel = r.nivel || a.nivel || null
    const d = derivar(p.id, revision._cuestionario)
    const E = r.exposicion || d.E || 2, S = r.sensibilidad || d.S || 2, A = r.capacidad || d.A || 2
    const vulnScore = E + S - A // -1..5
    const vuln = vulnScore >= 4 ? 3 : vulnScore >= 2 ? 2 : 1
    const riesgo = nivel ? nivel * vuln : null
    return {
      ...p, observado: a.obs, proyectado: a.proy, nivelAuto: a.nivel, nivel, revisar: a.revisar || '',
      exposicion: E, sensibilidad: S, capacidad: A, vulnerabilidad: vuln,
      riesgo, riesgoTxt: riesgo == null ? 'Por revisar' : riesgo >= 6 ? 'Alto' : riesgo >= 3 ? 'Medio' : 'Bajo',
      tendencia: a.tend || 0, derivacion: d.nota, esaSupuesto: !(r.exposicion || d.E) || !(r.sensibilidad || d.S) || !(r.capacidad || d.A), prioritario: !!r.prioritario, nota: r.nota || '', ajustado: !!r.nivel,
    }
  })
}
export const nivelTxt = n => (n ? lvl(n) : 'Por revisar')

/** Los dos de mayor riesgo, como sugerencia de peligros prioritarios; en empate, el que más empeora a futuro. */
export function sugerirPrioritarios(filas) {
  return [...filas].filter(f => f.riesgo != null).sort((a, b) => b.riesgo - a.riesgo || b.tendencia - a.tendencia || (b.nivel || 0) - (a.nivel || 0)).slice(0, 2).map(f => f.id)
}

// ── IPp3: carbono operativo indicativo (la proyección oficial a 25 años la entrega USGBC) ──
export function carbono(cb = {}) {
  const kwh = +cb.kwh || 0, gas = +cb.gasM3 || 0, refKg = +cb.refrigeranteKg || 0, gwp = +cb.gwp || 0, fuga = (+cb.fugaPct || 2) / 100
  const elec = kwh / 1000 * FESEN.valor              // tCO2e/año
  const comb = gas * 0.00189                         // tCO2e/año por m³ de gas natural (aprox. 1.89 kgCO2e/m³)
  const refr = refKg * fuga * gwp / 1000             // tCO2e/año por fugas
  const anual = elec + comb + refr
  return { elec, comb, refr, anual, veinticinco: anual * 25 }
}

// ── Brief de metodología y revisión: de dónde salió cada dato, qué se supuso y qué falta revisar ──
export function brief(ev) {
  const a = ev?.automatico, c = a?.clima, hz = horizonteDe(a?.horizonte || ev?.horizonte)
  if (!a?.clima) return null
  const filas = filasPeligros(a, ev.revision)
  const prec = ev.revision?._precision
  const fuentes = [
    ['Clima observado', `NASA POWER, serie diaria ${c.periodo} del punto (celda de ~50 × 60 km)`],
    ['Proyección', `Banco Mundial CCKP, CMIP6 mediana del ensamble, ${a.escenario}, ${hz.txt} contra 1995–2014, a nivel país`],
    ['Elevación', c.elevacionFuente === 'predio' ? 'Modelo de terreno SRTM (Open-Elevation) en el punto' : 'Promedio de la celda de NASA (no se obtuvo la del predio)'],
    ['Sismos', 'USGS, sismos M ≥ 5 a menos de 150 km desde 1970'],
    ['Servicios y transporte', a.servicios ? `OpenStreetMap (Overpass), ${a.servicios.radio} m en línea recta, consultado ${new Date(a.servicios.fecha).toLocaleDateString('es-MX')}` : 'No disponible en esta evaluación'],
    ['Agua', 'NASA POWER: lluvia diaria y evapotranspiración de referencia (Hargreaves)'],
    ['Factor de la red', `${FESEN.valor} ${FESEN.unidad}, ${FESEN.fuente}`],
    ['Peligros municipales y demografía', a.municipio ? `CENAPRED, indicadores municipales del Atlas Nacional de Riesgos (${a.municipio.NOM_MUN}); población 2020 del catálogo de INEGI` : 'No disponible en esta evaluación'],
  ]
  const supuestos = [
    `Ubicación ${PRECISION_TXT[prec] || 'sin precisión registrada'}${ev.revision?._multisede ? '; proyecto con varias sedes, se evaluó la primera' : ''}`,
    `Proyección ${hz.txt} (${hz.vida.toLowerCase()}); el cambio del país se suma a la serie diaria del sitio (método delta)`,
    'Niveles automáticos con umbrales de BEA (p. ej. calor: 5 días/año ≥ 35 °C = Medio, 30 = Alto)',
    filas.some(f => f.esaSupuesto) ? `Exposición, sensibilidad o capacidad adaptativa en "Media" por defecto en ${filas.filter(f => f.esaSupuesto).length} peligros (contestar el cuestionario del edificio)` : 'Exposición, sensibilidad y capacidad adaptativa del cuestionario del edificio o del equipo',
    'Viento y lluvia promedian la celda: subestiman ráfagas, huracanes y tormentas locales',
    ev.revision?._tipo ? `Tipo de edificio: ${ev.revision._tipo}${ev.revision._tipoManual ? '' : ' (deducido del nombre del proyecto)'}; respuestas del modo detallado y consumos de IPp3 estimados con valores típicos de ese tipo donde nadie capturó` : '',
    ev.carbono?._areaFuente ? `Área: ${ev.carbono._areaFuente}` : '',
  ].filter(Boolean)
  const pendientes = [
    ...filas.filter(f => f.nivel == null).map(f => `${f.nombre}: ${f.revisar || 'sin dato automático'}`),
    ...(PRECISION[prec] < 3 ? ['Capturar la dirección exacta o las coordenadas del predio'] : []),
    ...(!filas.some(f => f.prioritario) ? ['Elegir al menos 2 peligros prioritarios'] : []),
    ...IMPACTO.filter(k => !ev.impacto?.[k.id] && k.id !== 'otros').map(k => `IPp2 · ${k.nombre}: sin hallazgos capturados`),
    ...(!(+ev.carbono?.kwh) ? ['IPp3: capturar consumos estimados de energía'] : []),
    ...(Object.values(ev.impacto?._auto || {}).some(Boolean) ? ['IPp2: los textos se armaron solos con datos públicos; complementar con información del cliente y la visita'] : []),
    ...(ev.carbono?._auto?.kwh ? ['IPp3: consumos típicos por tipo de edificio; sustituir por la simulación energética cuando exista'] : []),
  ]
  return { fuentes, supuestos, pendientes }
}

// ── Guardado ────────────────────────────────────────────────────────────────
export async function cargarEvaluaciones() {
  const { data, error } = await supabase.from('leed_v5_evaluaciones').select('*')
  if (error) return { _sinTabla: true }
  return Object.fromEntries((data || []).map(x => [x.project_id, x]))
}
// Sedes: proyectos con varias ubicaciones (portafolios, sucursales, aeropuertos); cada sede tiene su evaluación
export async function cargarSedes() {
  const { data, error } = await supabase.from('leed_v5_sedes').select('*').order('orden').order('nombre')
  if (error) return {}
  const out = {}
  for (const x of data || []) (out[x.project_id] ||= []).push(x)
  return out
}
export async function guardarSede(id, cambios) {
  const { data, error } = await supabase.from('leed_v5_sedes').update(cambios).eq('id', id).select().single()
  if (error) throw error
  return data
}
export async function crearSede(project_id, nombre, direccion, orden = 0) {
  const { data, error } = await supabase.from('leed_v5_sedes').insert({ project_id, nombre, direccion, orden }).select().single()
  if (error) throw error
  return data
}
export async function borrarSede(id) {
  const { error } = await supabase.from('leed_v5_sedes').delete().eq('id', id)
  if (error) throw error
}
export async function guardarEvaluacion(project_id, cambios) {
  const { data, error } = await supabase.from('leed_v5_evaluaciones').upsert({ project_id, ...cambios }, { onConflict: 'project_id' }).select().single()
  if (error) throw error
  return data
}

// ── Exportar a Excel ────────────────────────────────────────────────────────
export async function exportarExcel(proyecto, ev, cargarExcelJS) {
  const ExcelJS = await cargarExcelJS()
  const wb = new ExcelJS.Workbook()
  const filas = filasPeligros(ev.automatico, ev.revision)
  const cab = (ws, cols) => { ws.addRow(cols); ws.getRow(ws.rowCount).font = { bold: true, color: { argb: 'FFFFFFFF' } }; ws.getRow(ws.rowCount).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF2E8B3E' } } }

  const r = wb.addWorksheet('Resumen')
  r.columns = [{ width: 34 }, { width: 70 }]
  ;[['Proyecto', proyecto.name], ['Dirección', ev.direccion], ['Municipio / estado', `${ev.municipio}, ${ev.estado}`], ['Coordenadas', `${ev.lat}, ${ev.lon}`],
    ['Escenario de emisiones (IPCC)', ev.escenario], ['Vida útil / horizonte', `${horizonteDe(ev.horizonte).vida} · ${horizonteDe(ev.horizonte).txt}`], ['Evaluado', ev.evaluado_at ? new Date(ev.evaluado_at).toLocaleString('es-MX') : '—'],
    ['Peligros prioritarios', filas.filter(f => f.prioritario).map(f => f.nombre).join(', ') || '—'],
    ['Nota', 'Prellenado con datos públicos por BEApp. Todo lo marcado "Por revisar" lo debe confirmar el equipo antes de subirlo a LEED Online.'],
  ].forEach(x => r.addRow(x))
  r.getColumn(1).font = { bold: true }

  const p = wb.addWorksheet('IPp1 Resiliencia climática')
  p.columns = [{ width: 32 }, { width: 50 }, { width: 30 }, { width: 13 }, { width: 12 }, { width: 12 }, { width: 12 }, { width: 13 }, { width: 13 }, { width: 11 }, { width: 50 }]
  cab(p, ['Peligro', `Observado (${ev.automatico?.clima?.periodo || '—'})`, `Proyectado ${horizonteDe(ev.automatico?.horizonte || ev.horizonte).txt} (${ev.escenario})`, 'Nivel de peligro', 'Exposición', 'Sensibilidad', 'Capacidad adaptativa', 'Vulnerabilidad', 'Riesgo', 'Prioritario', 'Qué revisar / notas'])
  for (const f of filas) p.addRow([f.nombre, f.observado, f.proyectado, nivelTxt(f.nivel), lvl(f.exposicion), lvl(f.sensibilidad), lvl(f.capacidad), lvl(f.vulnerabilidad), f.riesgoTxt, f.prioritario ? 'Sí' : '', [f.revisar, f.derivacion, f.nota].filter(Boolean).join(' · ')])

  const h = wb.addWorksheet('IPp2 Impacto humano')
  h.columns = [{ width: 34 }, { width: 100 }]
  cab(h, ['Categoría', 'Hallazgos'])
  for (const c of IMPACTO) h.addRow([c.nombre, ev.impacto?.[c.id] || ''])

  const cb = carbono(ev.carbono)
  const k = wb.addWorksheet('IPp3 Carbono')
  k.columns = [{ width: 44 }, { width: 22 }, { width: 60 }]
  cab(k, ['Concepto', 'Valor', 'Supuesto / fuente'])
  ;[['Electricidad anual (kWh)', +ev.carbono?.kwh || 0, 'Captura del equipo'], ['Factor de emisión de la red', FESEN.valor, `${FESEN.unidad} · ${FESEN.fuente}`],
    ['Emisiones por electricidad (tCO2e/año)', +cb.elec.toFixed(2), ''], ['Gas natural (m³/año)', +ev.carbono?.gasM3 || 0, 'Factor aprox. 1.89 kgCO2e/m³'],
    ['Emisiones por combustión (tCO2e/año)', +cb.comb.toFixed(2), ''], ['Refrigerante (kg) · GWP · fuga anual %', `${ev.carbono?.refrigeranteKg || 0} · ${ev.carbono?.gwp || 0} · ${ev.carbono?.fugaPct || 2}%`, 'Captura del equipo'],
    ['Emisiones por refrigerantes (tCO2e/año)', +cb.refr.toFixed(2), ''], ['Total operativo (tCO2e/año)', +cb.anual.toFixed(2), 'Indicativo; red sin descarbonización'],
    ['Total a 25 años (tCO2e)', +cb.veinticinco.toFixed(1), 'La proyección oficial a 25 años la entrega USGBC con EAp1, EAp5 y MRp2'],
  ].forEach(x => k.addRow(x))

  const ag = ev.automatico?.clima?.agua
  if (ag) {
    const w = wb.addWorksheet('Agua del sitio')
    w.columns = [{ width: 14 }, { width: 16 }, { width: 22 }, { width: 16 }]
    cab(w, ['Mes', 'Lluvia (mm)', 'Evapotranspiración (mm)', 'Días con lluvia'])
    MESES.forEach((m, i) => w.addRow([m, +ag.meses[i].lluvia.toFixed(1), +ag.meses[i].eto.toFixed(1), +ag.meses[i].diasLluvia.toFixed(1)]))
    w.addRow(['Año', +ag.lluviaAnual.toFixed(0), +ag.etoAnual.toFixed(0), +ag.diasLluvia.toFixed(0)]).font = { bold: true }
    const az = +ev.impacto?._azoteaM2 || 0
    if (az) w.addRow(['Captación potencial de lluvia', `${(az * ag.lluviaAnual / 1000 * 0.8).toFixed(0)} m³/año`, `azotea ${az} m² × coeficiente 0.8`])
  }
  const sv = ev.automatico?.servicios
  if (sv) {
    const w = wb.addWorksheet('Servicios y transporte')
    w.columns = [{ width: 44 }, { width: 34 }, { width: 18 }, { width: 12 }]
    cab(w, ['Lugar', 'Tipo de uso LEED', 'Tipo OSM', 'Distancia (m)'])
    for (const l of sv.lugares) w.addRow([l.nombre, USOS.find(u => u.id === l.uso)?.nombre, l.tipo, l.dist])
    w.addRow([])
    cab(w, ['Parada o estación', 'Tipo', '', 'Distancia (m)'])
    for (const t of sv.paradas) w.addRow([t.nombre, t.tipo, '', t.dist])
  }
  const bf = brief(ev)
  if (bf) {
    const w = wb.addWorksheet('Brief de revisión')
    w.columns = [{ width: 26 }, { width: 110 }]
    cab(w, ['Fuentes', ''])
    bf.fuentes.forEach(x => w.addRow(x))
    cab(w, ['Supuestos', ''])
    bf.supuestos.forEach(x => w.addRow(['', x]))
    cab(w, ['Pendientes de revisión', ''])
    bf.pendientes.forEach(x => w.addRow(['', x]))
  }

  const f = wb.addWorksheet('Fuentes')
  f.columns = [{ width: 40 }, { width: 90 }]
  cab(f, ['Fuente', 'Uso'])
  ;[['NASA POWER (diario, 1995–2024)', 'Temperaturas, lluvia y viento del punto; elevación de la celda'], ['Banco Mundial CCKP, CMIP6 (mediana del ensamble)', 'Calentamiento 2040–2059 contra 1995–2014 (nivel país) sumado a la serie diaria del sitio; lluvia y sequía por cambio relativo'],
    ['USGS Earthquake Catalog', 'Sismos M ≥ 5 a menos de 150 km desde 1970'], ['OpenStreetMap (Nominatim)', 'Ubicación, municipio y estado'], ['SEMARNAT/CRE FESEN 2024', `${FESEN.valor} ${FESEN.unidad}`]].forEach(x => f.addRow(x))

  const buf = await wb.xlsx.writeBuffer()
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }))
  a.download = `LEED v5 IP - ${proyecto.name}.xlsx`
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 2000)
}

// IPp2: categorías que pide el prerrequisito, con lo que hay que buscar en México
export const IMPACTO = [
  { id: 'demografia', nombre: 'Demografía', guia: 'Edad, género, ingreso, empleo, densidad de población, escolaridad, tipos de hogar y poblaciones vulnerables cercanas (Censo 2020 de INEGI por municipio y AGEB; índice de marginación de CONAPO).' },
  { id: 'infraestructura', nombre: 'Infraestructura local y uso de suelo', guia: 'Transporte y banquetas colindantes, usos diversos cercanos, metas de sustentabilidad locales o estatales, normas de accesibilidad aplicables (DENUE, plan de desarrollo urbano municipal).' },
  { id: 'salud', nombre: 'Uso humano e impactos en la salud', guia: 'Vivienda asequible y disponible, acceso a servicios sociales (salud, educación, apoyo social), seguridad y grupos comunitarios, protección de la mano de obra y cadena de suministro.' },
  { id: 'ocupantes', nombre: 'Experiencia de los ocupantes', guia: 'Luz natural, vistas y ventanas operables; condiciones del aire y el agua; ruido, iluminación y vientos del entorno (microclima, asoleamiento, edificios vecinos).' },
  { id: 'otros', nombre: 'Otros', guia: 'Cualquier otro tema relevante del proyecto.' },
]

// Biblioteca de recursos LEED v5 (oficiales, complementarias y fuentes de México)
export const BIBLIOTECA = [
  { grupo: 'Oficiales USGBC', items: [
    ['LEED v5', 'Sistemas de calificación, guías y recursos de la versión 5', 'https://www.usgbc.org/leed/v5'],
    ['Recursos USGBC', 'Biblioteca de documentos, calculadoras y plantillas', 'https://www.usgbc.org/resources'],
    ['LEEDuser · IPp1 (NC v5)', 'Texto del prerrequisito y discusión de la comunidad', 'https://leeduser.buildinggreen.com/credit/NC-v5/IPp1'],
    ['Plantilla oficial · Climate Resilience Assessment (IPp1)', 'BEApp la llena por proyecto con el botón "Formatos oficiales USGBC"', 'https://www.usgbc.org/resources/leed-v5-climate-resilience-assessment-template'],
    ['Plantilla oficial · Human Impact Assessment (IPp2)', 'BEApp la llena por proyecto con el botón "Formatos oficiales USGBC"', 'https://www.usgbc.org/resources/leed-v5-human-impact-assessment-template'],
    ['Calculadora oficial · Carbon Assessment (IPp3)', 'BEApp la llena con el factor FESEN como factor personalizado', 'https://www.usgbc.org/resources/leed-v5-carbon-assessment-calculator'],
    ['Calculadoras oficiales de agua (WE)', 'Muebles y accesorios, agua exterior y agua de todo el proyecto', 'https://www.usgbc.org/resources/leed-v5-fixture-and-fittings-water-use-calculator'],
  ] },
  { grupo: 'Herramientas complementarias', items: [
    ['Green Badger Site Signal y Water Signal', 'Gratis; prellenan los formatos de planeación de LEED v5 para direcciones en EUA (no aplica a México)', 'https://getgreenbadger.com/resource/signals/'],
    ['EC3 (Building Transparency)', 'Gratis; EPD y carbono incorporado de materiales (MRp2)', 'https://buildingtransparency.org/ec3'],
    ['World Bank Climate Change Knowledge Portal', 'Proyecciones CMIP6 por país y escenario', 'https://climateknowledgeportal.worldbank.org/'],
    ['NASA POWER', 'Datos climáticos diarios por coordenada', 'https://power.larc.nasa.gov/'],
  ] },
  { grupo: 'Fuentes de México', items: [
    ['Atlas Nacional de Riesgos (CENAPRED)', 'Inundación, granizo, laderas, incendios, sismo, tsunami', 'http://www.atlasnacionalderiesgos.gob.mx/'],
    ['Atlas Nacional de Vulnerabilidad al Cambio Climático (INECC)', 'Vulnerabilidad por municipio', 'https://atlasvulnerabilidad.inecc.gob.mx/'],
    ['Información climatológica por estado (SMN/CONAGUA)', 'Normales climatológicas de estaciones', 'https://smn.conagua.gob.mx/es/informacion-climatologica-por-estado'],
    ['Censo de Población y Vivienda 2020 (INEGI)', 'Demografía por municipio y AGEB (IPp2)', 'https://www.inegi.org.mx/programas/ccpv/2020/'],
    ['DENUE (INEGI)', 'Servicios y comercios cercanos al predio (IPp2)', 'https://www.inegi.org.mx/app/mapa/denue/'],
    ['Índices de marginación 2020 (CONAPO)', 'Marginación por municipio y localidad (IPp2)', 'https://www.gob.mx/conapo/documentos/indices-de-marginacion-2020-284372'],
    ['Factor de emisión del Sistema Eléctrico Nacional 2024', '0.444 tCO2e/MWh (IPp3, EAp1)', FESEN.url],
  ] },
]
