// Cierre de la captura de Indicadores: cada área tiene hasta la fecha límite para enviar su parte.
// Por omisión, el 5.º día hábil del mes siguiente a las 18:00 (hora de Monterrey). Dirección General la mueve o cierra
// antes. Al vencer, la presentación sale con las áreas que sí enviaron y las demás aparecen como "No enviado a tiempo".
// Se guarda en indicadores_mes, clave 'cierre' (texto = fecha y hora ISO).
import { esHabil } from '../utils/cierre'
import { sumarMeses } from './proyecciones'
import { aInstante } from './checador'

export const CLAVE_CIERRE = 'cierre'
const DIA_HABIL = 5

/** 5.º día hábil del mes siguiente al del reporte, 18:00 Monterrey (ISO). */
export function cierrePorOmision(mes) {
  const sig = sumarMeses(mes, 1)
  const [y, m] = sig.split('-').map(Number)
  let n = 0
  for (let d = 1; d <= 31; d++) {
    const f = new Date(y, m - 1, d, 12)
    if (f.getMonth() !== m - 1) break
    if (esHabil(f) && ++n === DIA_HABIL) return aInstante(`${sig}-${String(d).padStart(2, '0')}`, '18:00')
  }
  return aInstante(`${sig}-07`, '18:00')
}

/** Fecha límite vigente del mes (la que puso Dirección General o la de omisión). */
export const cierreDe = (captura, mes) => captura?.[CLAVE_CIERRE]?.texto || cierrePorOmision(mes)
export const estaCerrado = (captura, mes, ahora = Date.now()) => ahora >= new Date(cierreDe(captura, mes)).getTime()

/** "2 d 4 h", "3 h 20 min", "12 min" */
export function faltaTexto(iso, ahora = Date.now()) {
  let min = Math.max(0, Math.round((new Date(iso).getTime() - ahora) / 60000))
  const d = Math.floor(min / 1440); min -= d * 1440
  const h = Math.floor(min / 60); min -= h * 60
  return d ? `${d} d ${h} h` : h ? `${h} h ${min} min` : `${min} min`
}
export const fechaCierreTxt = iso => new Date(iso).toLocaleString('es-MX', { timeZone: 'America/Monterrey', weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
