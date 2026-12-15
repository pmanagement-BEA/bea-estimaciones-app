// Importar a la app lo que BEA tiene en Woffu: saldos de vacaciones, solicitudes de ausencia y fechas de ingreso.
// Woffu exporta sus informes a Excel (o CSV) y los nombres de las columnas cambian según el informe y el idioma,
// así que aquí se reconocen por palabras clave y en la pantalla del importador se pueden corregir a mano.
import { cargarExcelJS } from './cargarModulo.js'

/** Sin acentos, minúsculas, espacios simples. */
export const normal = t => String(t ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9@._ ]+/g, ' ').replace(/\s+/g, ' ').trim()

/**
 * Campos que entiende el importador y las palabras con que Woffu (u otro sistema) suele titular cada columna.
 * El orden importa: la primera palabra que coincida gana, y una columna no se usa para dos campos.
 */
export const CAMPOS = {
  email: { texto: 'Correo', claves: ['email', 'e mail', 'correo', 'mail'] },
  nombre: { texto: 'Nombre completo', claves: ['nombre completo', 'empleado', 'colaborador', 'trabajador', 'persona', 'usuario', 'full name', 'employee', 'nombre'] },
  apellidos: { texto: 'Apellidos (si vienen aparte)', claves: ['apellidos', 'apellido', 'last name', 'surname'] },
  motivo: { texto: 'Tipo de ausencia', claves: ['tipo de ausencia', 'tipo de solicitud', 'tipo de permiso', 'tipo', 'motivo', 'concepto', 'ausencia', 'categoria', 'agreement event', 'event', 'leave type'] },
  inicio: { texto: 'Fecha inicio', claves: ['fecha inicio', 'fecha de inicio', 'inicio', 'desde', 'start date', 'start', 'from'] },
  fin: { texto: 'Fecha fin', claves: ['fecha fin', 'fecha de fin', 'fecha final', 'fin', 'hasta', 'end date', 'end', 'to'] },
  dias: { texto: 'Días de la solicitud', claves: ['dias solicitados', 'num dias', 'numero de dias', 'n dias', 'duracion', 'dias', 'days', 'duration'] },
  estado: { texto: 'Estado', claves: ['estado', 'status', 'situacion'] },
  observaciones: { texto: 'Comentario', claves: ['comentario', 'observaciones', 'observacion', 'notas', 'nota', 'descripcion', 'comments'] },
  asignados: { texto: 'Días asignados / derecho', claves: ['asignados', 'asignadas', 'dias asignados', 'derecho', 'generados', 'devengados', 'total dias', 'concedidos', 'allowance', 'entitlement', 'total'] },
  disfrutados: { texto: 'Días disfrutados / consumidos', claves: ['disfrutados', 'consumidos', 'consumidas', 'disfrutadas', 'usados', 'utilizados', 'tomados', 'gastados', 'used', 'taken'] },
  pendientes: { texto: 'Días por aprobar', claves: ['pendientes', 'pendientes de aprobar', 'por aprobar', 'solicitados pendientes', 'pending'] },
  disponibles: { texto: 'Días disponibles / saldo', claves: ['disponibles', 'disponible', 'saldo', 'restantes', 'available', 'balance', 'remaining'] },
  ingreso: { texto: 'Fecha de ingreso', claves: ['fecha de ingreso', 'fecha ingreso', 'fecha de alta', 'fecha alta', 'alta', 'antiguedad', 'fecha de contratacion', 'hire date', 'start of employment', 'ingreso'] },
  // Fichajes (historial de checadas)
  entrada: { texto: 'Hora de entrada', claves: ['hora de entrada', 'hora entrada', 'entrada', 'check in', 'clock in', 'inicio jornada', 'primer fichaje'] },
  salida: { texto: 'Hora de salida', claves: ['hora de salida', 'hora salida', 'salida', 'check out', 'clock out', 'fin jornada', 'ultimo fichaje'] },
  fecha: { texto: 'Fecha del día', claves: ['fecha del fichaje', 'fecha fichaje', 'fecha', 'dia', 'jornada', 'date', 'day'] },
  hora: { texto: 'Hora del fichaje', claves: ['hora del fichaje', 'hora fichaje', 'hora', 'time'] },
  sentido: { texto: 'Entrada o salida (si viene un renglón por fichaje)', claves: ['tipo de fichaje', 'tipo fichaje', 'sentido', 'direccion', 'direction', 'in out', 'entrada salida'] },
}

// ── Lectura del archivo ─────────────────────────────────────

/** CSV con comas o punto y coma, comillas dobles y saltos de línea dentro de comillas. */
export function leerCsv(texto) {
  texto = texto.replace(/^﻿/, '')
  const primera = texto.split(/\r?\n/, 1)[0] || ''
  const sep = (primera.match(/;/g) || []).length > (primera.match(/,/g) || []).length ? ';' : (primera.includes('\t') ? '\t' : ',')
  const filas = []; let fila = []; let campo = ''; let comillas = false
  for (let i = 0; i < texto.length; i++) {
    const c = texto[i]
    if (comillas) {
      if (c === '"' && texto[i + 1] === '"') { campo += '"'; i++ }
      else if (c === '"') comillas = false
      else campo += c
    } else if (c === '"') comillas = true
    else if (c === sep) { fila.push(campo); campo = '' }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && texto[i + 1] === '\n') i++
      fila.push(campo); filas.push(fila); fila = []; campo = ''
    } else campo += c
  }
  if (campo !== '' || fila.length) { fila.push(campo); filas.push(fila) }
  return filas.filter(f => f.some(v => String(v).trim() !== ''))
}

/** Valor de una celda de ExcelJS como texto, número o Date. */
function valorCelda(v) {
  if (v == null) return ''
  if (v instanceof Date) return v
  if (typeof v === 'object') {
    if (v.richText) return v.richText.map(r => r.text).join('')
    if ('result' in v) return valorCelda(v.result)
    if (v.text != null) return String(v.text)
    if (v.hyperlink) return String(v.text || v.hyperlink)
    return ''
  }
  return v
}

/** Lee un .xlsx o .csv: [{ hoja, filas: [[valores]] }] */
export async function leerArchivo(archivo) {
  const nombre = archivo.name.toLowerCase()
  if (nombre.endsWith('.csv') || nombre.endsWith('.txt')) {
    const buf = await archivo.arrayBuffer()
    let texto = new TextDecoder('utf-8').decode(buf)
    if (texto.includes('�')) texto = new TextDecoder('windows-1252').decode(buf) // CSV de Excel en Windows
    return [{ hoja: archivo.name, filas: leerCsv(texto) }]
  }
  if (nombre.endsWith('.xls')) throw new Error('Ese archivo es .xls (Excel viejo). Ábrelo en Excel y guárdalo como .xlsx o .csv.')
  const ExcelJS = await cargarExcelJS()
  const wb = new ExcelJS.Workbook()
  await wb.xlsx.load(await archivo.arrayBuffer())
  const hojas = []
  wb.eachSheet(ws => {
    const filas = []
    ws.eachRow({ includeEmpty: false }, row => {
      const vals = []
      for (let c = 1; c <= ws.columnCount; c++) vals.push(valorCelda(row.getCell(c).value))
      if (vals.some(v => String(v).trim() !== '')) filas.push(vals)
    })
    if (filas.length) hojas.push({ hoja: ws.name, filas })
  })
  if (!hojas.length) throw new Error('El archivo no tiene datos')
  return hojas
}

// ── Encabezados y columnas ──────────────────────────────────

const coincide = (encabezado, clave) => {
  const e = normal(encabezado)
  if (!e) return false
  if (e === clave) return 2
  return (` ${e} `).includes(` ${clave} `) ? 1 : 0
}

/** El renglón de encabezados: el que más palabras clave reconoce entre los primeros 15. */
export function filaEncabezados(filas) {
  let mejor = 0, puntos = -1
  filas.slice(0, 15).forEach((f, i) => {
    const p = f.filter(v => typeof v === 'string' && Object.values(CAMPOS).some(c => c.claves.some(k => coincide(v, k)))).length
    if (p > puntos) { puntos = p; mejor = i }
  })
  return mejor
}

/** { campo: índice de columna } adivinado por los encabezados. */
export function adivinarColumnas(encabezados) {
  const usadas = new Set(), out = {}
  // Primero los campos más específicos (fechas y saldos) para que "fecha inicio" no se lo lleve "inicio" de otro lado
  const orden = ['email', 'ingreso', 'inicio', 'fin', 'sentido', 'entrada', 'salida', 'fecha', 'hora', 'disponibles', 'disfrutados', 'pendientes', 'asignados', 'apellidos', 'nombre', 'motivo', 'estado', 'observaciones', 'dias']
  for (const campo of orden) {
    let mejor = -1, mejorP = 0
    for (const clave of CAMPOS[campo].claves) {
      encabezados.forEach((h, i) => {
        if (usadas.has(i)) return
        const p = coincide(h, clave)
        if (p > mejorP) { mejorP = p; mejor = i }
      })
      if (mejor >= 0) break
    }
    if (mejor >= 0) { out[campo] = mejor; usadas.add(mejor) }
  }
  return out
}

/** 'saldos' si trae disponibles/asignados, 'solicitudes' si trae fechas de inicio y fin, o null. */
export function tipoDeArchivo(cols) {
  if (cols.fecha != null && (cols.entrada != null || cols.hora != null)) return 'checadas'
  if (cols.inicio != null && cols.fin != null) return 'solicitudes'
  if (cols.disponibles != null || cols.asignados != null) return 'saldos'
  if (cols.ingreso != null) return 'ingresos'
  return null
}

// ── Valores ─────────────────────────────────────────────────

const iso = (y, m, d) => (y > 1900 && m >= 1 && m <= 12 && d >= 1 && d <= 31 ? `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}` : null)
const MESES = { ene: 1, jan: 1, feb: 2, mar: 3, abr: 4, apr: 4, may: 5, jun: 6, jul: 7, ago: 8, aug: 8, sep: 9, set: 9, oct: 10, nov: 11, dic: 12, dec: 12 }

/** 'YYYY-MM-DD' de una fecha de Excel (Date o número de serie) o texto dd/mm/aaaa, aaaa-mm-dd, "3 dic 2026"… */
export function aFecha(v) {
  if (v == null || v === '') return null
  if (v instanceof Date && !isNaN(v)) return iso(v.getUTCFullYear(), v.getUTCMonth() + 1, v.getUTCDate())
  if (typeof v === 'number' && v > 20000 && v < 80000) { const d = new Date(Math.round((v - 25569) * 86400000)); return iso(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate()) }
  const t = String(v).trim()
  let m = t.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/)
  if (m) return iso(+m[1], +m[2], +m[3])
  m = t.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/)
  if (m) { const y = +m[3] < 100 ? 2000 + +m[3] : +m[3]; return iso(y, +m[2], +m[1]) } // México: día/mes/año
  m = normal(t).match(/^(\d{1,2}) (?:de )?([a-z]{3})[a-z]* (?:de )?(\d{4})/)
  if (m && MESES[m[2]]) return iso(+m[3], MESES[m[2]], +m[1])
  return null
}

/** Número de "12", "12,5", "12.5 días", "-1". */
export function aNumero(v) {
  if (v == null || v === '') return null
  if (typeof v === 'number') return v
  const m = String(v).replace(',', '.').match(/-?\d+(\.\d+)?/)
  return m ? +m[0] : null
}

/** Estado de Woffu → estado de la app. */
export function aEstado(v) {
  const e = normal(v)
  if (!e) return 'aprobada'
  if (/rechaz|deneg|reject|denied/.test(e)) return 'rechazada'
  if (/cancel|anulad|withdraw/.test(e)) return 'cancelada'
  if (/pendiente|solicitad|pending|requested|por aprobar/.test(e)) return 'pendiente'
  return 'aprobada' // Aprobada, Consumida, Disfrutada, Approved…
}

// ── Personas y motivos ──────────────────────────────────────

const palabras = t => normal(t).split(' ').filter(w => w.length > 1 && !['de', 'del', 'la', 'las', 'los', 'y'].includes(w))

/**
 * Busca a la persona en el directorio: por correo; si no, por nombre (todas las palabras del más corto
 * dentro del más largo, sin acentos y en cualquier orden: "Valencia Maldonado, Ana María" también cuenta).
 * Devuelve el email o null. Si el nombre empata con dos personas, null (se elige a mano).
 */
export function emparejarPersona({ email, nombre }, personas) {
  const e = normal(email)
  if (e.includes('@')) { const p = personas.find(x => normal(x.email) === e); if (p) return p.email }
  const w = palabras(nombre)
  if (w.length < 2) return null
  const candidatos = personas.filter(p => {
    const pw = palabras(p.nombre)
    const [corto, largo] = w.length <= pw.length ? [w, pw] : [pw, w]
    return corto.length >= 2 && corto.every(x => largo.includes(x))
  })
  return candidatos.length === 1 ? candidatos[0].email : null
}

/** Motivo de la app por nombre (sin acentos; "Vacaciones 2026" → Vacaciones). */
export function emparejarMotivo(texto, motivos) {
  const t = normal(texto)
  if (!t) return null
  const exacto = motivos.find(m => normal(m.nombre) === t)
  if (exacto) return exacto.id
  const parcial = motivos.filter(m => t.includes(normal(m.nombre)) || normal(m.nombre).includes(t))
  if (parcial.length) return parcial.sort((a, b) => b.nombre.length - a.nombre.length)[0].id
  if (/vacacion|holiday|vacation/.test(t)) return motivos.find(m => normal(m.nombre) === 'vacaciones')?.id || null
  return null
}

/**
 * Renglones del archivo ya interpretados.
 * cols: { campo: índice }. Devuelve [{ i, nombre, email, persona, motivoTexto, motivo, inicio, fin, dias, estado, obs,
 *                                      asignados, disfrutados, pendientes, disponibles, ingreso, problemas: [] }]
 */
export function interpretar(filas, cols, personas, motivos, motivoPorDefecto = null) {
  const v = (f, c) => (cols[c] != null ? f[cols[c]] : '')
  return filas.map((f, i) => {
    const nombre = [v(f, 'nombre'), v(f, 'apellidos')].map(x => String(x ?? '').trim()).filter(Boolean).join(' ')
    const email = String(v(f, 'email') ?? '').trim().toLowerCase()
    const motivoTexto = String(v(f, 'motivo') ?? '').trim()
    const r = {
      i, nombre, email, motivoTexto,
      persona: emparejarPersona({ email, nombre }, personas),
      motivo: motivoTexto ? emparejarMotivo(motivoTexto, motivos) : motivoPorDefecto,
      inicio: aFecha(v(f, 'inicio')), fin: aFecha(v(f, 'fin')), dias: aNumero(v(f, 'dias')),
      estado: aEstado(v(f, 'estado')), obs: String(v(f, 'observaciones') ?? '').trim().slice(0, 300),
      asignados: aNumero(v(f, 'asignados')), disfrutados: aNumero(v(f, 'disfrutados')),
      pendientes: aNumero(v(f, 'pendientes')), disponibles: aNumero(v(f, 'disponibles')),
      ingreso: aFecha(v(f, 'ingreso')),
    }
    if (r.fin == null && r.inicio) r.fin = r.inicio
    return r
  }).filter(r => r.nombre || r.email)
}

/** Disponibles de un renglón de saldos: la columna "disponibles", o asignados − disfrutados − pendientes. */
export function disponiblesDe(r) {
  if (r.disponibles != null) return r.disponibles
  if (r.asignados != null) return r.asignados - (r.disfrutados || 0) - (r.pendientes || 0)
  return null
}

// ── Fichajes (historial de checadas de Woffu) ───────────────

/** 'HH:MM' de una hora de Excel (fracción del día o Date) o texto "8:05", "08:05:30", "2026-11-03 08:05", "8:05 a. m.". */
export function aHora(v) {
  if (v == null || v === '') return null
  const hm = (h, m) => (h >= 0 && h < 24 && m >= 0 && m < 60 ? `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}` : null)
  if (v instanceof Date && !isNaN(v)) return hm(v.getUTCHours(), v.getUTCMinutes())
  if (typeof v === 'number') { const f = v % 1; const min = Math.round(f * 1440); return hm(Math.floor(min / 60) % 24, min % 60) }
  const t = String(v).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\./g, '')
  const m = t.match(/(\d{1,2}):(\d{2})(?::\d{2})?\s*(a ?m|p ?m)?/)
  if (!m) return null
  let h = +m[1]
  if (m[3]?.startsWith('p') && h < 12) h += 12
  if (m[3]?.startsWith('a') && h === 12) h = 0
  return hm(h, +m[2])
}

/** ¿El renglón es salida? (para exports con un renglón por fichaje) */
export const esSalida = v => /salida|out|exit|fin/.test(normal(v))

/**
 * Franjas de checadas a partir de los renglones: [{ i, nombre, email, persona, fecha, entrada, salida, problemas }].
 * Sirve para los dos formatos: un renglón por día (entrada y salida en columnas) o un renglón por fichaje
 * (hora + entrada/salida, o solo hora: se emparejan en orden).
 */
export function interpretarChecadas(filas, cols, personas) {
  const v = (f, c) => (cols[c] != null ? f[cols[c]] : '')
  const base = filas.map((f, i) => {
    const nombre = [v(f, 'nombre'), v(f, 'apellidos')].map(x => String(x ?? '').trim()).filter(Boolean).join(' ')
    const email = String(v(f, 'email') ?? '').trim().toLowerCase()
    const fechaCel = v(f, 'fecha')
    return { i, nombre, email, persona: emparejarPersona({ email, nombre }, personas), fecha: aFecha(fechaCel),
      entrada: aHora(v(f, 'entrada')), salida: aHora(v(f, 'salida')), hora: aHora(v(f, 'hora') || fechaCel), sentido: String(v(f, 'sentido') ?? '') }
  }).filter(r => r.nombre || r.email)
  if (cols.entrada != null) return base.map(r => ({ ...r, problemas: [!r.persona && 'persona', (!r.fecha || !r.entrada) && 'fechas', r.salida && r.salida <= r.entrada && 'horas'].filter(Boolean) }))
  // Un renglón por fichaje: se juntan por persona y día, en orden de hora
  const grupos = new Map()
  for (const r of base) {
    const k = `${r.persona || r.nombre}|${r.fecha}`
    if (!grupos.has(k)) grupos.set(k, [])
    grupos.get(k).push(r)
  }
  const out = []
  for (const rs of grupos.values()) {
    rs.sort((a, b) => String(a.hora).localeCompare(String(b.hora)))
    let abierta = null
    for (const r of rs) {
      const salida = cols.sentido != null ? esSalida(r.sentido) : !!abierta
      if (!salida) { if (abierta) out.push(abierta); abierta = { ...r, entrada: r.hora, salida: null } }
      else if (abierta) { abierta.salida = r.hora; out.push(abierta); abierta = null }
    }
    if (abierta) out.push(abierta)
  }
  return out.map(r => ({ ...r, problemas: [!r.persona && 'persona', (!r.fecha || !r.entrada) && 'fechas', r.salida && r.salida <= r.entrada && 'horas'].filter(Boolean) }))
}
