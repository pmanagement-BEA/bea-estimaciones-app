// Pipeline comercial: oportunidades (propuestas) y sus seguimientos. Tablas nuevas, no tocan nada existente.
import { supabase } from './supabase'
import { todas } from './track'

export const ETAPAS = ['Prospecto', 'PTE enviada', 'Presentada / licitación', 'En firma', 'Ganada', 'Perdida', 'Cancelada']
export const ABIERTAS = ['Prospecto', 'PTE enviada', 'Presentada / licitación', 'En firma']
export const CERRADAS = ['Ganada', 'Perdida', 'Cancelada']
// Probabilidad por omisión de cada etapa (se puede cambiar por oportunidad)
export const PROB_ETAPA = { Prospecto: 10, 'PTE enviada': 25, 'Presentada / licitación': 40, 'En firma': 80, Ganada: 100, Perdida: 0, Cancelada: 0 }
export const LINEAS = ['LEED', 'EDGE', 'WELL', 'NOM 008', 'NOM 020', 'Commissioning', 'Modelación energética', 'GRESB', 'EarthCheck', 'BOMA', 'Servicios complementarios', 'Otro']
export const CANALES = ['Correo', 'Llamada', 'WhatsApp', 'Reunión', 'Otro']

export const probabilidad = o => (o.probabilidad != null ? +o.probabilidad : PROB_ETAPA[o.etapa] ?? 0)

/** Si las tablas no existen todavía, regresa { sinTablas: true }. */
export async function cargarComercial() {
  try {
    const [ops, segs] = await Promise.all([
      todas(() => supabase.from('oportunidades').select('*').order('fecha_creada', { ascending: false })),
      todas(() => supabase.from('oportunidad_seguimientos').select('*').order('fecha', { ascending: false })),
    ])
    return { oportunidades: ops, seguimientos: segs }
  } catch (e) {
    if (/oportunidad/.test(e.message || '') || e.code === '42P01') return { sinTablas: true, oportunidades: [], seguimientos: [] }
    throw e
  }
}

export async function guardarOportunidad(o) {
  const campos = ['clave', 'nombre', 'cliente', 'linea', 'monto', 'moneda', 'etapa', 'probabilidad', 'responsable', 'fecha_creada', 'fecha_envio', 'fecha_cierre', 'motivo_perdida', 'project_id', 'notas']
  const fila = Object.fromEntries(campos.filter(c => c in o).map(c => [c, o[c] === '' && /fecha|project_id|probabilidad/.test(c) ? null : o[c]]))
  fila.monto = Number(fila.monto) || 0
  const q = o.id ? supabase.from('oportunidades').update(fila).eq('id', o.id) : supabase.from('oportunidades').insert(fila)
  const { data, error } = await q.select().single()
  if (error) throw error
  return data
}
export async function borrarOportunidad(id) {
  const { error } = await supabase.from('oportunidades').delete().eq('id', id)
  if (error) throw error
}
export async function agregarSeguimiento(s) {
  const { data, error } = await supabase.from('oportunidad_seguimientos').insert(s).select().single()
  if (error) throw error
  return data
}

const enMes = (f, mes) => String(f || '').slice(0, 7) === mes
const sumarMesesIso = (mes, n) => { const [y, m] = mes.split('-').map(Number); const d = new Date(y, m - 1 + n, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}` }
const diasHabilesDesde = (f, hoy) => {
  let n = 0; const d = new Date(String(f).slice(0, 10) + 'T12:00:00'); const fin = new Date(hoy); fin.setHours(12)
  while (d < fin) { d.setDate(d.getDate() + 1); const w = d.getDay(); if (w && w < 6) n++ }
  return n
}

/** Indicadores comerciales del mes (MXN; lo USD se reporta aparte en las listas). */
export function resumenComercial({ oportunidades, seguimientos }, mes, hoy = new Date()) {
  const mx = oportunidades.filter(o => o.moneda !== 'USD')
  const suma = l => l.reduce((s, o) => s + (+o.monto || 0), 0)
  const abiertas = mx.filter(o => ABIERTAS.includes(o.etapa))
  const creadasMes = mx.filter(o => enMes(o.fecha_creada, mes))
  const enviadasMes = mx.filter(o => enMes(o.fecha_envio, mes))
  const ganadasMes = mx.filter(o => o.etapa === 'Ganada' && enMes(o.fecha_cierre, mes))
  const perdidasMes = mx.filter(o => (o.etapa === 'Perdida' || o.etapa === 'Cancelada') && enMes(o.fecha_cierre, mes))
  // Conversión de los últimos 12 meses (por monto y por número), de lo que ya se cerró
  const desde = sumarMesesIso(mes, -11)
  const cerradas12 = mx.filter(o => CERRADAS.includes(o.etapa) && o.fecha_cierre && String(o.fecha_cierre).slice(0, 7) >= desde && String(o.fecha_cierre).slice(0, 7) <= mes)
  const ganadas12 = cerradas12.filter(o => o.etapa === 'Ganada')
  const ciclos = ganadas12.filter(o => o.fecha_creada && o.fecha_cierre).map(o => (new Date(o.fecha_cierre) - new Date(o.fecha_creada)) / 86400000)
  const segMes = seguimientos.filter(s => enMes(s.fecha, mes))
  const porCanal = Object.fromEntries(CANALES.map(c => [c, segMes.filter(s => s.canal === c).length]))
  // Oportunidades abiertas sin seguimiento en más de 5 días hábiles
  const ultimo = {}
  for (const s of seguimientos) if (!ultimo[s.oportunidad_id] || s.fecha > ultimo[s.oportunidad_id]) ultimo[s.oportunidad_id] = s.fecha
  const frias = oportunidades.filter(o => ABIERTAS.includes(o.etapa)).map(o => ({ o, desde: ultimo[o.id] || o.fecha_envio || o.fecha_creada }))
    .map(x => ({ ...x, dias: diasHabilesDesde(x.desde, hoy) })).filter(x => x.dias > 5).sort((a, b) => b.dias - a.dias)
  const porLinea = {}
  for (const o of abiertas) porLinea[o.linea || 'Otro'] = (porLinea[o.linea || 'Otro'] || 0) + 1
  return {
    abiertas: abiertas.length, montoAbiertas: suma(abiertas),
    ponderado: abiertas.reduce((s, o) => s + (+o.monto || 0) * probabilidad(o) / 100, 0),
    porEtapa: ABIERTAS.map(e => ({ etapa: e, n: abiertas.filter(o => o.etapa === e).length, monto: suma(abiertas.filter(o => o.etapa === e)) })),
    creadasMes: creadasMes.length, montoCreadasMes: suma(creadasMes),
    enviadasMes: enviadasMes.length, montoEnviadasMes: suma(enviadasMes),
    ganadasMes: ganadasMes.length, montoGanadasMes: suma(ganadasMes),
    perdidasMes: perdidasMes.length, montoPerdidasMes: suma(perdidasMes),
    conversionMonto: suma(cerradas12) > 0 ? suma(ganadas12) / suma(cerradas12) * 100 : null,
    conversionNum: cerradas12.length ? ganadas12.length / cerradas12.length * 100 : null,
    cicloDias: ciclos.length ? ciclos.reduce((a, b) => a + b, 0) / ciclos.length : null,
    seguimientosMes: segMes.length, porCanal, frias, porLinea,
    hayDatos: oportunidades.length > 0,
  }
}

/** CSV → oportunidades. Encabezados aceptados (cualquier orden, sin acentos ni mayúsculas): clave, nombre, cliente,
 *  linea, monto, moneda, etapa, fecha_creada, fecha_envio, fecha_cierre, responsable, motivo_perdida, notas. */
export function leerCsvOportunidades(texto) {
  const filas = parseCsv(texto)
  if (filas.length < 2) return { filas: [], errores: ['El archivo no tiene filas'] }
  const norm = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim().replace(/\s+/g, '_')
  const cab = filas[0].map(norm)
  const idx = n => cab.indexOf(n)
  const errores = []
  const etapaDe = v => ETAPAS.find(e => norm(e) === norm(v)) || (norm(v).includes('pte') ? 'PTE enviada' : norm(v).includes('firma') ? 'En firma' : norm(v).includes('gana') ? 'Ganada' : norm(v).includes('perd') ? 'Perdida' : norm(v).includes('cancel') ? 'Cancelada' : norm(v).includes('licit') || norm(v).includes('present') ? 'Presentada / licitación' : 'Prospecto')
  const fechaDe = v => { const t = String(v || '').trim(); if (!t) return null; const m = t.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/); if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`; return /^\d{4}-\d{2}-\d{2}/.test(t) ? t.slice(0, 10) : null }
  if (idx('nombre') < 0) return { filas: [], errores: ['Falta la columna "nombre"'] }
  const out = filas.slice(1).filter(f => f.some(c => String(c).trim())).map((f, i) => {
    const g = n => (idx(n) >= 0 ? String(f[idx(n)] ?? '').trim() : '')
    const monto = Number(g('monto').replace(/[$,\s]/g, '')) || 0
    if (!g('nombre')) errores.push(`Fila ${i + 2}: sin nombre`)
    return {
      clave: g('clave'), nombre: g('nombre'), cliente: g('cliente'), linea: g('linea') || 'Otro', monto, moneda: g('moneda').toUpperCase() === 'USD' ? 'USD' : 'MXN',
      etapa: etapaDe(g('etapa')), fecha_creada: fechaDe(g('fecha_creada')) || new Date().toISOString().slice(0, 10), fecha_envio: fechaDe(g('fecha_envio')), fecha_cierre: fechaDe(g('fecha_cierre')),
      responsable: g('responsable').toLowerCase(), motivo_perdida: g('motivo_perdida'), notas: g('notas'),
    }
  }).filter(o => o.nombre)
  return { filas: out, errores }
}

export function parseCsv(texto) {
  const sep = (texto.split('\n')[0].match(/;/g) || []).length > (texto.split('\n')[0].match(/,/g) || []).length ? ';' : ','
  const filas = []; let fila = [], campo = '', comillas = false
  for (let i = 0; i < texto.length; i++) {
    const c = texto[i]
    if (comillas) { if (c === '"' && texto[i + 1] === '"') { campo += '"'; i++ } else if (c === '"') comillas = false; else campo += c }
    else if (c === '"') comillas = true
    else if (c === sep) { fila.push(campo); campo = '' }
    else if (c === '\n' || c === '\r') { if (c === '\r' && texto[i + 1] === '\n') i++; fila.push(campo); filas.push(fila); fila = []; campo = '' }
    else campo += c
  }
  if (campo || fila.length) { fila.push(campo); filas.push(fila) }
  return filas
}
