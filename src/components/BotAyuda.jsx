import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { cargarFaq, buscar, registrarConsulta, guardarFaq, consultasPendientes } from '../lib/faq'
import { toast } from './Toast'

const SUGERIDAS = ['¿Cómo pido vacaciones?', 'Se me olvidó checar', '¿A qué hora salgo?', '¿Cuántas horas registro en Track?', 'El concepto ya no tiene horas', '¿Cómo mando un anuncio?']

/** Respuesta del bot: la pregunta que encontró, la respuesta, a dónde ir y si sirvió. */
function Respuesta({ m, onOtra, onTicket, onVoto }) {
  const navigate = useNavigate()
  const f = m.faq
  return (
    <div className="bot-msg bot">
      <div className="bot-av" aria-hidden="true">B</div>
      <div className="bot-burbuja">
        <div className="bot-q">{f.pregunta}</div>
        <div className="bot-r">{f.respuesta}</div>
        {f.liga && f.liga_texto && <button className="btn btn-sm btn-primary" style={{ marginTop: 8 }} onClick={() => navigate(f.liga)}>{f.liga_texto} →</button>}
        {m.otras?.length > 0 && (
          <div className="bot-otras"><span>También puede servirte:</span>{m.otras.map(o => <button key={o.id} onClick={() => onOtra(o)}>{o.pregunta}</button>)}</div>
        )}
        <div className="bot-voto">
          {m.voto ? <span>{m.voto === 'si' ? '¡Gracias!' : 'Gracias, lo vamos a mejorar.'}</span> : <>¿Te sirvió? <button onClick={() => onVoto('si')}>👍 Sí</button><button onClick={() => onVoto('no')}>👎 No</button></>}
          {m.voto === 'no' && <button className="bot-ticket" onClick={onTicket}>Levantar un ticket</button>}
        </div>
      </div>
    </div>
  )
}

/** Alta y edición de preguntas (coordinadores y RH), y lo que la gente preguntó sin encontrar respuesta. */
function AdminFaq({ faqs, onCambio }) {
  const [editar, setEditar] = useState(null)
  const [pend, setPend] = useState([])
  useEffect(() => { consultasPendientes().then(setPend) }, [])
  async function guardar() {
    if (!editar.pregunta?.trim() || !editar.respuesta?.trim()) { toast('Pon la pregunta y la respuesta', true); return }
    try { await guardarFaq(editar); toast('Pregunta guardada ✓'); setEditar(null); onCambio() } catch (e) { toast(e.message, true) }
  }
  return (
    <details className="card bot-admin">
      <summary>⚙ Administrar preguntas ({faqs.length}){pend.length ? ` · ${pend.length} preguntas sin respuesta` : ''}</summary>
      {pend.length > 0 && (
        <div style={{ margin: '10px 0' }}>
          <div className="section-title">Lo que preguntaron y no encontró respuesta</div>
          <ul className="bot-pend">{pend.slice(0, 15).map(p => <li key={p.id}><span>“{p.pregunta}”</span><small>{p.resultado === 'no_sirvio' ? 'no le sirvió' : 'sin respuesta'} · {new Date(p.en).toLocaleDateString('es-MX', { day: 'numeric', month: 'short' })}</small><button className="btn btn-xs btn-outline" onClick={() => setEditar({ pregunta: p.pregunta, respuesta: '', categoria: 'General', palabras: '' })}>Responder</button></li>)}</ul>
        </div>
      )}
      <div style={{ display: 'flex', justifyContent: 'flex-end', margin: '8px 0' }}><button className="btn btn-sm btn-primary" onClick={() => setEditar({ pregunta: '', respuesta: '', categoria: 'General', palabras: '' })}>＋ Nueva pregunta</button></div>
      {editar && (
        <div className="bot-form">
          <input value={editar.pregunta} onChange={e => setEditar(x => ({ ...x, pregunta: e.target.value }))} placeholder="Pregunta" />
          <textarea rows={4} value={editar.respuesta} onChange={e => setEditar(x => ({ ...x, respuesta: e.target.value }))} placeholder="Respuesta" />
          <div className="dos">
            <input value={editar.categoria || ''} onChange={e => setEditar(x => ({ ...x, categoria: e.target.value }))} placeholder="Categoría (Checador, Track…)" />
            <input value={editar.palabras || ''} onChange={e => setEditar(x => ({ ...x, palabras: e.target.value }))} placeholder="Otras palabras con que la buscan" />
          </div>
          <div className="dos">
            <input value={editar.liga || ''} onChange={e => setEditar(x => ({ ...x, liga: e.target.value }))} placeholder="Liga dentro de la app (ej. /checador)" />
            <input value={editar.liga_texto || ''} onChange={e => setEditar(x => ({ ...x, liga_texto: e.target.value }))} placeholder="Texto del botón (ej. Ir al Checador)" />
          </div>
          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
            {editar.id && <label className="chk" style={{ marginRight: 'auto' }}><input type="checkbox" checked={editar.activo !== false} onChange={e => setEditar(x => ({ ...x, activo: e.target.checked }))} /> Activa</label>}
            <button className="btn btn-sm btn-outline" onClick={() => setEditar(null)}>Cancelar</button>
            <button className="btn btn-sm btn-primary" onClick={guardar}>Guardar</button>
          </div>
        </div>
      )}
      <ul className="bot-lista-admin">{faqs.map(f => <li key={f.id} className={f.activo ? '' : 'inactiva'}><span><small>{f.categoria}</small> {f.pregunta}</span><button className="btn btn-xs btn-outline" onClick={() => setEditar(f)}>Editar</button></li>)}</ul>
    </details>
  )
}

/** Pregúntale a BEApp: bot de preguntas frecuentes sin IA. */
export default function BotAyuda() {
  const navigate = useNavigate()
  const [faqs, setFaqs] = useState(undefined)
  const [chat, setChat] = useState([])
  const [texto, setTexto] = useState('')
  const [edita, setEdita] = useState(false)
  const fin = useRef(null)

  useEffect(() => {
    cargarFaq().then(setFaqs)
    Promise.all([supabase.rpc('is_coordinador'), supabase.rpc('es_admin_checador')]).then(([a, b]) => setEdita(!!a.data || !!b.data))
  }, [])
  useEffect(() => { fin.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }) }, [chat])
  const porCategoria = useMemo(() => {
    const m = {}
    for (const f of (faqs || []).filter(x => x.activo)) (m[f.categoria] ||= []).push(f)
    return Object.entries(m)
  }, [faqs])

  if (faqs === null) return <div className="card">Falta correr <code>supabase/migration_2026_12_faq.sql</code> en Supabase.</div>
  if (faqs === undefined) return <div className="spinner" />

  function preguntar(q) {
    const t = q.trim(); if (!t) return
    setTexto('')
    const r = buscar(faqs, t)
    const nuevo = r.length ? { tipo: 'r', pregunta: t, faq: r[0].faq, otras: r.slice(1).map(x => x.faq) } : { tipo: 'nada', pregunta: t }
    if (!r.length) registrarConsulta(t, 'sin_respuesta').catch(() => {})
    setChat(c => [...c, { tipo: 'yo', texto: t }, nuevo])
  }
  const mostrar = f => setChat(c => [...c, { tipo: 'yo', texto: f.pregunta }, { tipo: 'r', pregunta: f.pregunta, faq: f, otras: [] }])
  const votar = (i, v) => {
    setChat(c => c.map((m, j) => (j === i ? { ...m, voto: v } : m)))
    const m = chat[i]; registrarConsulta(m.pregunta, v === 'si' ? 'sirvio' : 'no_sirvio', m.faq.id).catch(() => {})
  }
  const ticket = pregunta => { registrarConsulta(pregunta, 'ticket').catch(() => {}); navigate(`/ayuda?tab=tickets&pedir=${encodeURIComponent(pregunta.slice(0, 140))}`) }

  return (
    <div className="bot-ayuda">
      <div className="bot-chat card">
        {chat.length === 0 && (
          <div className="bot-msg bot">
            <div className="bot-av" aria-hidden="true">B</div>
            <div className="bot-burbuja">
              <div className="bot-r">Hola. Escribe tu duda con tus palabras (por ejemplo «se me olvidó checar») y te digo cómo se hace y a dónde ir. Si no lo sé, te ayudo a levantar un ticket.</div>
              <div className="bot-sug">{SUGERIDAS.map(s => <button key={s} onClick={() => preguntar(s)}>{s}</button>)}</div>
            </div>
          </div>
        )}
        {chat.map((m, i) => m.tipo === 'yo' ? (
          <div key={i} className="bot-msg yo"><div className="bot-burbuja">{m.texto}</div></div>
        ) : m.tipo === 'nada' ? (
          <div key={i} className="bot-msg bot">
            <div className="bot-av" aria-hidden="true">B</div>
            <div className="bot-burbuja">
              <div className="bot-r">No encontré una respuesta para «{m.pregunta}». Prueba con otras palabras, revisa la lista de abajo o levanta un ticket y alguien te contesta.</div>
              <button className="btn btn-sm btn-primary" style={{ marginTop: 8 }} onClick={() => ticket(m.pregunta)}>Levantar un ticket</button>
            </div>
          </div>
        ) : <Respuesta key={i} m={m} onOtra={mostrar} onTicket={() => ticket(m.pregunta)} onVoto={v => votar(i, v)} />)}
        <div ref={fin} />
      </div>
      <form className="bot-entrada" onSubmit={e => { e.preventDefault(); preguntar(texto) }}>
        <input value={texto} onChange={e => setTexto(e.target.value)} placeholder="Escribe tu pregunta…" aria-label="Tu pregunta" autoFocus />
        <button className="btn btn-primary" type="submit">Preguntar</button>
      </form>

      <div className="bot-todas">
        <div className="section-title">Todas las preguntas frecuentes</div>
        {porCategoria.map(([cat, fs]) => (
          <details key={cat}>
            <summary>{cat} <span className="muted">({fs.length})</span></summary>
            <ul>{fs.map(f => <li key={f.id}><button onClick={() => mostrar(f)}>{f.pregunta}</button></li>)}</ul>
          </details>
        ))}
      </div>
      {edita && <AdminFaq faqs={faqs} onCambio={() => cargarFaq(true).then(setFaqs)} />}
    </div>
  )
}
