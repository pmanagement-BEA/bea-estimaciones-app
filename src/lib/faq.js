// Bot de preguntas frecuentes (sin IA). Busca en la tabla faq comparando palabras: sin acentos, sin palabras de
// relleno y con coincidencia por raíz (checo / checar / checador). Lo que no encuentra se guarda en faq_consultas
// para que coordinación agregue la respuesta.
import { supabase } from './supabase'

const RELLENO = new Set('a al como con cual cuales cuando de del donde el en es esta este esto hay la las le lo los me mi mis o para pero por que se si su sus te tengo tu un una uno y ya yo hago hacer puedo debo quiero necesito sale salio algo'.split(' '))
export const normal = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9ñ:]+/g, ' ').trim()
const palabras = s => normal(s).split(' ').filter(w => w && !RELLENO.has(w))
const raiz = w => (w.length > 5 ? w.slice(0, 5) : w.length > 3 ? w.replace(/(es|s)$/, '') : w)
// ¿Se parecen dos palabras? Igual, o misma raíz de 4–5 letras
const parecido = (a, b) => a === b || (a.length >= 4 && b.length >= 4 && raiz(a) === raiz(b))

let cache = null
export async function cargarFaq(forzar = false) {
  if (cache && !forzar) return cache
  const { data, error } = await supabase.from('faq').select('*').order('orden')
  if (error) return null
  cache = (data || []).map(f => ({ ...f, _p: palabras(f.pregunta), _k: palabras(f.palabras), _r: palabras(f.respuesta) }))
  return cache
}

/** Las mejores respuestas para una pregunta: [{ faq, puntos }] (vacío si nada se parece lo suficiente). */
export function buscar(faqs, texto) {
  const q = [...new Set(palabras(texto))]
  if (!q.length) return []
  const res = faqs.filter(f => f.activo).map(f => {
    let puntos = 0, fuertes = 0
    for (const w of q) {
      const enP = f._p.some(x => parecido(w, x)), enK = f._k.some(x => parecido(w, x)), enR = f._r.some(x => parecido(w, x))
      const p = enP ? 2 : enK ? 1.6 : enR ? 0.5 : 0
      if (p >= 1.6) fuertes++
      puntos += p
    }
    return { faq: f, puntos: puntos / Math.max(2, q.length), fuertes }
  }).filter(r => r.fuertes > 0 && r.puntos >= 0.7).sort((a, b) => b.puntos - a.puntos)
  if (!res.length) return []
  return res.filter(r => r.puntos >= res[0].puntos * 0.6).slice(0, 4)
}

export async function registrarConsulta(pregunta, resultado, faqId = null) {
  await supabase.from('faq_consultas').insert({ pregunta: String(pregunta).slice(0, 500), resultado, faq_id: faqId })
}

export async function guardarFaq(f) {
  const fila = { categoria: f.categoria || 'General', pregunta: f.pregunta.trim(), respuesta: f.respuesta.trim(), palabras: f.palabras || '', liga: f.liga || null, liga_texto: f.liga_texto || null, activo: f.activo !== false, actualizado_en: new Date().toISOString() }
  const { error } = f.id ? await supabase.from('faq').update(fila).eq('id', f.id) : await supabase.from('faq').insert(fila)
  if (error) throw error
  cache = null
}

/** Preguntas que no encontraron respuesta o no sirvieron (para coordinación y RH). */
export async function consultasPendientes() {
  const { data, error } = await supabase.from('faq_consultas').select('*').in('resultado', ['sin_respuesta', 'no_sirvio']).order('en', { ascending: false }).limit(100)
  return error ? [] : data || []
}
