// LEED v5 · llenado automático (sin IA): reglas fijas sobre datos públicos para que cada apartado abra ya lleno.
// - Tipo de edificio: se deduce del nombre y servicio del proyecto.
// - Modo detallado (8 preguntas): supuestos típicos por tipo de edificio.
// - IPp3: área de la huella del edificio en OpenStreetMap e intensidades típicas de consumo por tipo.
// - IPp2: textos armados con indicadores municipales (CENAPRED/INEGI/CONAPO/CONEVAL), OpenStreetMap y NASA.
// Todo queda marcado como automático; lo que el equipo edite a mano ya no se sobrescribe.
import { USOS } from './leedv5'

const num = (v, d = 0) => (v == null || Number.isNaN(+v) ? '—' : (+v).toLocaleString('es-MX', { maximumFractionDigits: d }))
const pct = (a, b) => (a && b ? (100 * a / b) : null)
const pl = (n, uno, varios) => `${num(n)} ${+n === 1 ? uno : varios}`

export const TIPOS = {
  oficina: { areaTipica: 10000, nombre: 'Oficinas / corporativo', eui: 160, gas: 0.5, frio: 0.10 },
  comercio: { areaTipica: 5000, nombre: 'Comercio / sucursal / centro comercial', eui: 220, gas: 0.5, frio: 0.12 },
  industrial: { areaTipica: 15000, nombre: 'Nave industrial / bodega', eui: 35, gas: 0, frio: 0.01 },
  hospital: { areaTipica: 20000, nombre: 'Hospital / clínica', eui: 300, gas: 8, frio: 0.15 },
  escuela: { areaTipica: 8000, nombre: 'Escuela / universidad', eui: 90, gas: 0.5, frio: 0.08 },
  hotel: { areaTipica: 12000, nombre: 'Hotel / hospitalidad', eui: 200, gas: 6, frio: 0.12 },
  vivienda: { areaTipica: 6000, nombre: 'Vivienda / residencial', eui: 70, gas: 3, frio: 0.05 },
  aeropuerto: { areaTipica: 40000, nombre: 'Aeropuerto / terminal', eui: 250, gas: 1, frio: 0.15 },
  gobierno: { areaTipica: 8000, nombre: 'Edificio de gobierno', eui: 120, gas: 0.3, frio: 0.10 },
  reunion: { areaTipica: 20000, nombre: 'Recinto de eventos / reunión', eui: 180, gas: 1, frio: 0.12 },
}

/** Tipo de edificio a partir del nombre, cliente y tipo de servicio del proyecto. */
export function tipoEdificio(p = {}) {
  const t = `${p.name || ''} ${p.client || ''} ${p.service_type || ''}`.toLowerCase()
  if (/aeropuerto|terminal|(^|[^a-z])(oma|gap)([^a-z]|$)/.test(t)) return 'aeropuerto'
  if (/hospital|imss|\bhgz\b|\bhgr\b|cl[ií]nica|tecsalud/.test(t)) return 'hospital'
  if (/escuela|aulas|campus|itesm|universidad|hub de innovaci|emcs|tecnol[oó]gico de monterrey/.test(t)) return 'escuela'
  if (/hotel|hacienda|villas|pen[ií]nsula|hos&|hospitality|resort/.test(t)) return 'hotel'
  if (/pepsi center|centro internacional|exposiciones|convenciones|auditorio|arena/.test(t)) return 'reunion'
  if (/palacio municipal|gobierno|municipio de/.test(t)) return 'gobierno'
  if (/corporativo|\btorre\b|edificio stiva|oficinas/.test(t)) return 'oficina'
  if (/nave|bodega|inventario|parque industrial|stiva|litos|trebotti|volvo|j&j|\bwdc\b|almac[eé]n|log[ií]stic|industrial|\bpic\b|\bje\d|ae\d\d|as\d\d/.test(t)) return 'industrial'
  if (/vivienda|residencial|departamentos|canto de agua|maena|condominio/.test(t)) return 'vivienda'
  if (/coppel|sucursal|tienda|plaza|patio valle|chalco|galer[ií]as|retail|mall|outlet/.test(t)) return 'comercio'
  return 'oficina'
}

/** Respuestas típicas del modo detallado por tipo de edificio (supuestos documentados). */
export function cuestionarioAuto(tipo, existente = false) {
  const r = { equipos: 2, piso: 2, energia: 2, aguaRes: 2, ocupacion: 2, envolvente: 2, estructura: existente ? 3 : 2, pasiva: 2 }
  if (['hospital', 'escuela', 'hotel', 'vivienda'].includes(tipo)) r.ocupacion = 3
  if (tipo === 'industrial') Object.assign(r, { ocupacion: 1, energia: 1, envolvente: 3, pasiva: 2 })
  if (['hospital', 'aeropuerto'].includes(tipo)) Object.assign(r, { energia: 3, aguaRes: 3 })
  if (tipo === 'hotel') r.aguaRes = 3
  if (['oficina', 'gobierno', 'reunion'].includes(tipo)) r.equipos = 3 // cuartos eléctricos y de máquinas en sótano, típico en edificios urbanos
  return r
}

/** Consumos indicativos para IPp3 a partir del área y del tipo. */
export function carbonoAuto(tipo, area) {
  const t = TIPOS[tipo] || TIPOS.oficina
  if (!area) return {}
  const frioKw = area * t.frio
  return {
    areaM2: Math.round(area),
    kwh: Math.round(area * t.eui),
    gasM3: Math.round(area * t.gas),
    refrigeranteKg: Math.round(frioKw * 0.3),
    gwp: frioKw > 0 ? 2088 : '',
    fugaPct: 2,
  }
}

const solMedio = lat => ({ verano: 90 - Math.abs(lat - 23.44), invierno: 90 - Math.abs(lat + 23.44) })

/** Textos de IPp2 por categoría, armados con reglas a partir de los datos del sitio. */
export function impactoAuto(ev, p = {}) {
  const a = ev?.automatico || {}, m = a.municipio, sv = a.servicios, c = a.clima
  const out = {}
  const lugar = m ? `${m.NOM_MUN}, ${m.NOM_ENT_}` : [ev?.municipio, ev?.estado].filter(Boolean).join(', ')
  if (m) {
    const pob = m.pob2020 || m.POBTOT_
    const crec = m.POP2030 && pob ? pct(m.POP2030 - pob, pob) : null
    out.demografia = [
      `Municipio de ${lugar}: ${num(pob)} habitantes${m.pob2020 ? ' (Censo 2020, INEGI)' : ''}, ${num(pct(m.pob2020 ? m.fem2020 : m.POBFEM_, pob), 1)} % mujeres; ${num(m.viv2020 || m.TVIVHAB_)} viviendas habitadas.`,
      `Niñas y niños de 0 a 11 años: ${num(m.TOTAL_NINO)}; adolescentes de 12 a 17: ${num(m.TOTAL_ADOL)}.`,
      crec != null ? `Población proyectada a 2030: ${num(m.POP2030)} (${crec >= 0 ? '+' : ''}${num(crec, 1)} %).` : '',
      m.Porc_2015 ? `Pobreza: ${num(m.Porc_2015, 1)} % de la población (CONEVAL 2015).` : '',
      `Grados municipales: marginación ${String(m.G_MARGINAC || '—').toLowerCase()}; rezago social ${String(m.G_REZAGOSO || '—').toLowerCase()}; vulnerabilidad social ${String(m.GVS_ISE10 || '—').toLowerCase()}.`,
      m.FAM_LINGUI > 0 && m.NOMAGRUP?.trim() ? `Presencia de población hablante de lengua indígena (${m.NOMAGRUP.trim()}).` : '',
      'Fuentes: indicadores municipales del Atlas Nacional de Riesgos (CENAPRED, con datos de INEGI, CONAPO y CONEVAL).',
    ].filter(Boolean).join(' ')
  }
  if (sv || m) {
    out.infraestructura = [
      sv ? `En ${sv.radio} m alrededor del predio hay ${sv.total} lugares con nombre: ${USOS.map(u => `${sv.porUso[u.id]} de ${u.nombre.toLowerCase()}`).join(', ')} (${sv.usosConLugar} de ${USOS.length} tipos de uso de LEED).` : '',
      sv ? `Transporte: ${pl(sv.paradas400, 'parada', 'paradas')} a menos de 400 m${sv.rieles800 ? ` y ${pl(sv.rieles800, 'estación', 'estaciones')} de riel a menos de 800 m` : ', sin estaciones de riel a menos de 800 m'}${sv.paradas?.[0] ? `; la más cercana es ${sv.paradas[0].nombre} a ${sv.paradas[0].dist} m` : ''}.` : '',
      sv?.vias?.length ? `Vialidades principales colindantes (a menos de 200 m): ${sv.vias.slice(0, 4).join(', ')}.` : sv ? 'Sin vialidades primarias a menos de 200 m.' : '',
      m ? `En el municipio: ${num(m.SUPERMERCA)} supermercados, ${num(m.BANCOS)} bancos, ${num(m.GASOLINERA)} gasolineras y ${num(m.HOTELES)} hoteles${m.AEROPUERTO > 0 ? ', y aeropuerto' : ''}.` : '',
      m?.ATLAS_MUN && m.ATLAS_MUN !== ' ' ? `Atlas de riesgos municipal: ${m.ATLAS_MUN}.` : '',
      'Fuentes: OpenStreetMap y CENAPRED. Accesibilidad: NOM-034-SCT2 y reglamento de construcción local.',
    ].filter(Boolean).join(' ')
  }
  if (m || sv) {
    const salud = sv ? sv.lugares.filter(l => ['hospital', 'clinic', 'doctors', 'dentist', 'pharmacy'].includes(l.tipo)).length : 0
    const educ = sv ? sv.lugares.filter(l => ['school', 'kindergarten', 'university', 'college', 'childcare'].includes(l.tipo)).length : 0
    const parques = sv ? sv.lugares.filter(l => l.tipo === 'park').length : 0
    out.salud = [
      sv ? `A menos de ${sv.radio} m: ${pl(salud, 'servicio', 'servicios')} de salud, ${pl(educ, 'escuela o guardería', 'escuelas o guarderías')} y ${pl(parques, 'parque', 'parques')}.` : '',
      m ? `En el municipio hay ${num(m.HOSPITALES)} hospitales, ${num(m.SEP)} escuelas y ${num(m.BIBLIOTECA)} bibliotecas públicas; ${num(m.viv2020 || m.TVIVHAB_)} viviendas habitadas.` : '',
      m ? `Grado de resiliencia municipal: ${String(m.G_RESILIEN || '—').toLowerCase()}; ${num(m.DECLARATOR)} declaratorias de emergencia o desastre registradas.` : '',
      m?.Porc_2015 ? `El ${num(m.Porc_2015, 1)} % de la población vive en pobreza (CONEVAL 2015), dato a considerar en vivienda asequible y servicios sociales.` : '',
      'Mano de obra y cadena de suministro: verificar cumplimiento de NOM-031-STPS (seguridad en construcción) y afiliación al IMSS de contratistas.',
    ].filter(Boolean).join(' ')
  }
  if (c) {
    const sol = ev?.lat != null ? solMedio(+ev.lat) : null
    out.ocupantes = [
      `Clima del sitio (NASA POWER ${c.periodo}): máxima anual promedio de ${num(c.txx, 1)} °C, ${num(c.hd35, 1)} días al año de 35 °C o más y ${num(c.fd, 1)} con mínima bajo 0 °C; ${num(c.prec)} mm de lluvia al año.`,
      sol ? `Asoleamiento: el sol alcanza ${num(sol.verano)}° de altura al mediodía en verano y ${num(sol.invierno)}° en invierno; proteger fachadas oriente y poniente y aprovechar luz natural al norte.` : '',
      c.viento > 0 ? `Vientos fuertes (≥ 17 m/s) ${num(c.viento, 1)} días al año en promedio.` : 'Vientos fuertes poco frecuentes en el promedio de la zona.',
      sv?.vias?.length ? `Ruido: hay vialidades principales a menos de 200 m (${sv.vias.slice(0, 2).join(', ')}); considerar aislamiento acústico en fachadas expuestas.` : sv ? 'Ruido: sin vialidades primarias a menos de 200 m.' : '',
      m?.GP_SUSTOX ? `Calidad del aire y entorno: susceptibilidad municipal por sustancias tóxicas ${String(m.GP_SUSTOX).toLowerCase()} e inflamables ${String(m.GP_SUSINFL || '—').toLowerCase()} (CENAPRED); filtración MERV 13 recomendada.` : '',
    ].filter(Boolean).join(' ')
  }
  const otros = []
  if (sv?.historicos?.length) otros.push(`Patrimonio cercano (a menos de 400 m): ${sv.historicos.slice(0, 4).join(', ')}.`)
  if (sv?.vegetacion > 0) otros.push(`${pl(sv.vegetacion, 'zona', 'zonas')} de vegetación o arbolado a menos de 1 km.`)
  if (m?.JALES_MINA && m.JALES_MINA !== 'Sin peligro') otros.push(`Peligro por jales mineros: ${m.JALES_MINA}.`)
  if (m?.PRESAS > 0) otros.push(`${m.PRESAS} presas en el municipio.`)
  if (m?.V_CC === 'Si' || m?.V_CC === 'Sí') otros.push('El municipio está catalogado como vulnerable al cambio climático.')
  if (p?.service_type) otros.push(`Tipo de proyecto: ${p.service_type}.`)
  if (otros.length) out.otros = otros.join(' ')
  return out
}

/**
 * Llena lo que falte con reglas automáticas, sin pisar lo que el equipo ya editó.
 * Marca en revision._auto / impacto._auto / carbono._auto qué valores son automáticos.
 */
export function llenarAutomatico(ev, p, auto) {
  const revision = { ...(ev.revision || {}) }
  const evx = { ...ev, automatico: auto }
  // Tipo de edificio
  if (!revision._tipoManual) revision._tipo = tipoEdificio(p)
  const tipo = revision._tipo
  // Modo detallado
  const existente = /\b(eb|om|o\+m|recert|mto|mantenimiento|existente)\b/i.test(`${p?.name} ${p?.service_type}`)
  const sug = cuestionarioAuto(tipo, existente)
  const cu = { ...(revision._cuestionario || {}) }
  const cuAuto = { ...(revision._cuestAuto || {}) }
  for (const [k, v] of Object.entries(sug)) if (cu[k] == null || cuAuto[k]) { cu[k] = v; cuAuto[k] = true }
  revision._cuestionario = cu; revision._cuestAuto = cuAuto
  // IPp2
  const impacto = { ...(ev.impacto || {}) }
  const impAuto = { ...(impacto._auto || {}) }
  for (const [k, v] of Object.entries(impactoAuto(evx, p))) if (!impacto[k] || impAuto[k]) { impacto[k] = v; impAuto[k] = true }
  impacto._auto = impAuto
  // IPp3
  const carbono = { ...(ev.carbono || {}) }
  const cbAuto = { ...(carbono._auto || {}) }
  const ed = auto?.servicios?.edificio
  const usarAuto = !carbono.areaM2 || cbAuto.areaM2
  const area = usarAuto ? (ed?.area ? ed.area * (ed.niveles || 1) : (TIPOS[tipo] || TIPOS.oficina).areaTipica) : +carbono.areaM2
  for (const [k, v] of Object.entries(carbonoAuto(tipo, area))) if (carbono[k] == null || carbono[k] === '' || cbAuto[k]) { carbono[k] = v; cbAuto[k] = true }
  carbono._auto = cbAuto
  carbono._areaFuente = !cbAuto.areaM2 ? carbono._areaFuente : ed?.area ? `Huella del edificio en OpenStreetMap (${num(ed.area)} m²${ed.niveles ? ` × ${ed.niveles} niveles` : ', 1 nivel supuesto'})` : `Área típica supuesta para ${(TIPOS[tipo] || TIPOS.oficina).nombre.toLowerCase()} (no hay huella en OpenStreetMap): captura el área real`
  return { revision, impacto, carbono }
}
