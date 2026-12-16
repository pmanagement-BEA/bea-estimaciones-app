// Bandeja de anuncios (dic 2026): correo interno. Cualquiera manda a todos, a áreas o a personas.
// La base solo deja ver los que te tocan (public.me_toca_anuncio). Fijar es de RH.
import { supabase } from './supabase'

/** { anuncios, vistos: [{anuncio_id, email, visto_en}], archivados: Set(id) } · null si falta algo grave. */
export async function cargarBandeja(email) {
  const [a, v, ar] = await Promise.all([
    supabase.from('anuncios').select('*').order('publicado_en', { ascending: false }).limit(500),
    supabase.from('anuncios_vistos').select('*'),
    supabase.from('anuncios_archivados').select('anuncio_id').eq('email', email),
  ])
  if (a.error) return null
  return { anuncios: a.data || [], vistos: v.data || [], archivados: new Set((ar.error ? [] : ar.data || []).map(x => x.anuncio_id)), sinBandeja: !!ar.error }
}

/** Cuántos anuncios recibidos (no míos) no he leído. */
export async function anunciosSinLeer(email) {
  const [a, v] = await Promise.all([
    supabase.from('anuncios').select('id, autor_email'),
    supabase.from('anuncios_vistos').select('anuncio_id').eq('email', email),
  ])
  const vistos = new Set((v.data || []).map(x => x.anuncio_id))
  return (a.data || []).filter(x => String(x.autor_email || '').toLowerCase() !== email && !vistos.has(x.id)).length
}

export async function enviarAnuncio(f, email) {
  const fila = {
    titulo: f.titulo.trim(), cuerpo: f.cuerpo.trim(), autor_email: email, fijado: !!f.fijado,
    destino: f.destino, para_areas: f.destino === 'areas' ? f.para_areas : [], para_emails: f.destino === 'personas' ? f.para_emails : [],
    responde_a: f.responde_a || null,
  }
  const { data, error } = await supabase.from('anuncios').insert(fila).select().single()
  if (error) throw error
  await supabase.from('anuncios_vistos').insert({ anuncio_id: data.id, email })
  return data
}
export async function marcarLeido(id, email) {
  const { error } = await supabase.from('anuncios_vistos').insert({ anuncio_id: id, email })
  if (!error) window.dispatchEvent(new Event('bea:anuncios'))
}
export async function archivar(id, si) {
  const { error } = si
    ? await supabase.from('anuncios_archivados').insert({ anuncio_id: id })
    : await supabase.from('anuncios_archivados').delete().eq('anuncio_id', id)
  if (error) throw error
}
export async function borrarAnuncio(id) {
  const { error } = await supabase.from('anuncios').delete().eq('id', id)
  if (error) throw error
}
export async function fijarAnuncio(id, fijado) {
  const { error } = await supabase.from('anuncios').update({ fijado }).eq('id', id)
  if (error) throw error
}
