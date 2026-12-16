// Cumplimiento diario (dic 2026): checador (8 h, dos entradas, con salida) y Track (7 h 30 con 15 min de Reporte diario).
// El cálculo vive en la base (public.cumplimiento_dias): la persona ve lo suyo, su jefe directo lo de su equipo y RH a todos.
import { supabase } from './supabase'

export const fmtMin = m => { const n = Math.max(0, Math.round(m || 0)); const h = Math.floor(n / 60), mm = n % 60; return h ? `${h} h ${String(mm).padStart(2, '0')}` : `${mm} min` }
export const fallo = r => r.falla_checador || r.falla_track || r.falla_reporte

/** Filas por persona y día hábil del rango. null si la migración no está. */
export async function cargarCumplimiento(desde, hasta) {
  const { data, error } = await supabase.rpc('cumplimiento_dias', { p_desde: desde, p_hasta: hasta })
  if (error) return null
  return data || []
}

/** Qué falló, en palabras cortas. */
export function motivos(r) {
  const m = []
  if (r.falla_checador) {
    if (r.entradas === 0) m.push('no checó')
    else {
      if (r.checador_min < 475) m.push(`checador ${fmtMin(r.checador_min)} de 8 h`)
      if (r.entradas < 2) m.push('no checó la comida')
      if (r.sin_salida) m.push('sin salida')
    }
  }
  if (r.falla_track) m.push(`Track ${fmtMin(r.track_min)} de 7 h 30`)
  if (r.falla_reporte) m.push(r.reporte_min ? `Reporte diario ${fmtMin(r.reporte_min)} de 15 min` : 'sin Reporte diario')
  return m
}

const textoFecha = f => new Date(`${f}T12:00:00`).toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric', month: 'short' })

/** Para la campana: lo mío y lo de mi equipo del día hábil anterior. */
export async function avisosCumplimiento(email) {
  const { data: fecha, error } = await supabase.rpc('dia_habil_anterior')
  if (error || !fecha) return null
  const filas = await cargarCumplimiento(fecha, fecha)
  if (!filas) return null
  const mio = filas.find(r => r.email === email && fallo(r)) || null
  const equipo = filas.filter(r => r.jefe_email === email && r.email !== email && fallo(r))
  return { fecha, texto: textoFecha(fecha), mio, equipo }
}
