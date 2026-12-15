// Help Desk: tickets a BEApp/sistemas, RH, Administración u Otro. Atiende quien tenga la categoría en el Directorio
// (directorio.atiende_helpdesk); si nadie la atiende, los coordinadores. Adjuntos en el bucket privado helpdesk/<ticket>/.
import { supabase } from './supabase'

export const CATEGORIAS = [
  { id: 'BEApp', texto: 'BEApp y sistemas', ayuda: 'Algo no funciona, accesos, cuentas, equipo' },
  { id: 'RH', texto: 'Recursos Humanos', ayuda: 'Nómina, vacaciones, constancias, checador' },
  { id: 'Administración', texto: 'Administración', ayuda: 'Facturas, compras, viáticos, pagos' },
  { id: 'Otro', texto: 'Otro', ayuda: 'Cualquier otra cosa' },
]
export const PRIORIDADES = [['baja', 'Baja'], ['normal', 'Normal'], ['alta', 'Alta'], ['urgente', 'Urgente']]
export const ESTADOS_TICKET = { abierto: 'Abierto', en_proceso: 'En proceso', resuelto: 'Resuelto', cerrado: 'Cerrado' }
export const folio = id => `#${String(id).padStart(4, '0')}`

/** Todos los tickets que puedo ver (míos y los que atiendo). null si falta la migración. */
export async function cargarTickets() {
  const { data, error } = await supabase.from('tickets').select('*').order('actualizado_en', { ascending: false }).limit(500)
  if (error) return null
  return data || []
}

/** Categorías que atiendo (las mías, o todas sin responsable si soy coordinador). */
export async function categoriasQueAtiendo() {
  const r = await Promise.all(CATEGORIAS.map(c => supabase.rpc('atiende_ticket', { p_categoria: c.id }).then(x => (x.data ? c.id : null))))
  return r.filter(Boolean)
}

export async function crearTicket({ titulo, descripcion, categoria, prioridad }, archivo, email) {
  const { data, error } = await supabase.from('tickets').insert({ titulo: titulo.trim(), descripcion: descripcion.trim(), categoria, prioridad, creado_por: email }).select().single()
  if (error) throw error
  if (archivo) await enviarMensaje(data.id, '', archivo, email)
  return data
}

export async function cargarMensajes(ticketId) {
  const { data, error } = await supabase.from('ticket_mensajes').select('*').eq('ticket_id', ticketId).order('creado_en')
  if (error) throw error
  return data || []
}

export async function enviarMensaje(ticketId, texto, archivo, email) {
  let adjunto = null
  if (archivo) {
    if (archivo.size > 15 * 1024 * 1024) throw new Error('El archivo pesa más de 15 MB')
    const limpio = archivo.name.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w.-]+/g, '_').slice(-80)
    adjunto = `${ticketId}/${Date.now()}-${limpio}`
    const { error } = await supabase.storage.from('helpdesk').upload(adjunto, archivo, { contentType: archivo.type || undefined })
    if (error) throw new Error('No se pudo subir el archivo: ' + error.message)
  }
  const { error } = await supabase.from('ticket_mensajes').insert({ ticket_id: ticketId, texto: texto.trim(), adjunto, autor: email })
  if (error) throw error
}

export async function actualizarTicket(id, cambios) {
  const { error } = await supabase.from('tickets').update(cambios).eq('id', id)
  if (error) throw error
}

export async function ligaAdjunto(ruta) {
  const { data, error } = await supabase.storage.from('helpdesk').createSignedUrl(ruta, 600)
  if (error) throw error
  return data.signedUrl
}

/** Para la campana: tickets abiertos que me toca atender. */
export async function ticketsPorAtender(email) {
  const [lista, cats] = await Promise.all([cargarTickets(), categoriasQueAtiendo()])
  if (!lista) return 0
  return lista.filter(t => t.estado === 'abierto' && t.creado_por !== email && (cats.includes(t.categoria) || t.asignado_a === email)).length
}
