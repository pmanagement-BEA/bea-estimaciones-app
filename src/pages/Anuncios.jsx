import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useAuth } from '../hooks/useAuth'
import { supabase } from '../lib/supabase'
import { cargarGente } from '../lib/ausencias'
import { cargarBandeja, enviarAnuncio, marcarLeido, archivar, borrarAnuncio, fijarAnuncio } from '../lib/anuncios'
import { toast } from '../components/Toast'

const lower = s => String(s || '').toLowerCase().trim()
const cuandoCorto = t => {
  const d = new Date(t), hoy = new Date()
  const mismoDia = d.toLocaleDateString('es-MX', { timeZone: 'America/Monterrey' }) === hoy.toLocaleDateString('es-MX', { timeZone: 'America/Monterrey' })
  return mismoDia ? d.toLocaleTimeString('es-MX', { timeZone: 'America/Monterrey', hour: '2-digit', minute: '2-digit' })
    : d.toLocaleDateString('es-MX', { timeZone: 'America/Monterrey', day: 'numeric', month: 'short' })
}
const cuandoLargo = t => new Date(t).toLocaleString('es-MX', { timeZone: 'America/Monterrey', weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })
const iniciales = n => String(n || '?').split(/\s+/).filter(Boolean).slice(0, 2).map(x => x[0]).join('').toUpperCase()

/** Ventana para redactar (o responder). */
function Redactar({ email, gente, admin, inicial, onListo, onCerrar }) {
  const [f, setF] = useState({ titulo: '', cuerpo: '', destino: 'todos', para_areas: [], para_emails: [], fijado: false, ...inicial })
  const [buscar, setBuscar] = useState('')
  const [enviando, setEnviando] = useState(false)
  const activos = gente.filter(g => g.activo !== false && lower(g.email) !== email)
  const AREAS = [...new Set(gente.filter(g => g.activo !== false).map(g => g.area).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es'))
  const sugerencias = buscar.trim() ? activos.filter(g => `${g.nombre} ${g.email}`.toLowerCase().includes(buscar.toLowerCase()) && !f.para_emails.includes(lower(g.email))).slice(0, 6) : []
  const nombre = e => gente.find(g => lower(g.email) === e)?.nombre || e
  const alternarArea = a => setF(x => ({ ...x, para_areas: x.para_areas.includes(a) ? x.para_areas.filter(y => y !== a) : [...x.para_areas, a] }))
  async function enviar() {
    if (!f.titulo.trim()) { toast('Escribe el asunto', true); return }
    if (!f.cuerpo.trim()) { toast('Escribe el mensaje', true); return }
    if (f.destino === 'areas' && !f.para_areas.length) { toast('Elige al menos un área', true); return }
    if (f.destino === 'personas' && !f.para_emails.length) { toast('Agrega al menos una persona', true); return }
    setEnviando(true)
    try { const a = await enviarAnuncio(f, email); toast('Anuncio enviado ✓'); onListo(a) } catch (e) { toast('No se pudo enviar: ' + e.message, true) }
    setEnviando(false)
  }
  return (
    <div className="modal-overlay show" onClick={e => e.target === e.currentTarget && onCerrar()}>
      <div className="modal-rh bdj-redactar" role="dialog" aria-label="Nuevo anuncio">
        <header><h2>{inicial?.responde_a ? 'Responder' : 'Nuevo anuncio'}</h2><button className="cerrar" onClick={onCerrar} aria-label="Cerrar">✕</button></header>
        <div className="cuerpo">
          <div className="bdj-para">
            <span className="lbl">Para</span>
            {[['todos', 'Todo BEA'], ['areas', 'Áreas'], ['personas', 'Personas']].map(([k, t]) => (
              <button key={k} type="button" className={f.destino === k ? 'sel' : ''} onClick={() => setF(x => ({ ...x, destino: k }))}>{t}</button>
            ))}
          </div>
          {f.destino === 'areas' && (
            <div className="bdj-chips">{AREAS.map(a => <button key={a} type="button" className={f.para_areas.includes(a) ? 'sel' : ''} onClick={() => alternarArea(a)}>{a}</button>)}</div>
          )}
          {f.destino === 'personas' && (
            <div className="bdj-personas">
              <div className="bdj-chips">
                {f.para_emails.map(e => <span key={e} className="chip">{nombre(e)}<button type="button" aria-label={`Quitar a ${nombre(e)}`} onClick={() => setF(x => ({ ...x, para_emails: x.para_emails.filter(y => y !== e) }))}>✕</button></span>)}
              </div>
              <input value={buscar} onChange={e => setBuscar(e.target.value)} placeholder="Escribe un nombre…" aria-label="Buscar persona" />
              {sugerencias.length > 0 && (
                <ul className="bdj-sug">{sugerencias.map(g => <li key={g.email}><button type="button" onClick={() => { setF(x => ({ ...x, para_emails: [...x.para_emails, lower(g.email)] })); setBuscar('') }}>{g.nombre} <span>{g.area}</span></button></li>)}</ul>
              )}
            </div>
          )}
          <input className="bdj-asunto" value={f.titulo} maxLength={140} onChange={e => setF(x => ({ ...x, titulo: e.target.value }))} placeholder="Asunto" aria-label="Asunto" autoFocus={!inicial?.titulo} />
          <textarea className="bdj-texto" rows={9} value={f.cuerpo} maxLength={6000} onChange={e => setF(x => ({ ...x, cuerpo: e.target.value }))} placeholder="Escribe tu anuncio…" aria-label="Mensaje" autoFocus={!!inicial?.titulo} />
          <div className="bdj-pie">
            {admin ? <label className="chk"><input type="checkbox" checked={f.fijado} onChange={e => setF(x => ({ ...x, fijado: e.target.checked }))} /> 📌 Fijar arriba</label> : <span />}
            <div style={{ display: 'flex', gap: 8 }}>
              <button className="btn btn-outline" onClick={onCerrar}>Descartar</button>
              <button className="btn btn-primary" onClick={enviar} disabled={enviando}>{enviando ? 'Enviando…' : 'Enviar'}</button>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

/** Bandeja de anuncios: carpetas, lista y lectura, como un correo. */
export default function Anuncios() {
  const { profile } = useAuth()
  const email = lower(profile?.email)
  const [datos, setDatos] = useState(undefined)
  const [gente, setGente] = useState([])
  const [admin, setAdmin] = useState(false)
  const [carpeta, setCarpeta] = useState('recibidos')
  const [sel, setSel] = useState(null)
  const [buscar, setBuscar] = useState('')
  const [redactar, setRedactar] = useState(null) // {} nuevo · { ...inicial } responder
  // Desde la campana: ?id=123 abre ese anuncio
  const [params] = useSearchParams()
  const pedido = Number(params.get('id')) || null

  const cargar = () => cargarBandeja(email).then(setDatos)
  useEffect(() => {
    if (!email) return
    cargar(); cargarGente().then(setGente)
    supabase.rpc('es_admin_checador').then(({ data }) => setAdmin(!!data))
  }, [email])

  // Abrir el anuncio que se pidió desde la campana (y marcarlo como leído)
  useEffect(() => {
    if (!pedido || !datos?.anuncios) return
    const a = datos.anuncios.find(x => x.id === pedido)
    if (!a) return
    setCarpeta(datos.archivados.has(a.id) ? 'archivados' : lower(a.autor_email) === email ? 'enviados' : 'recibidos')
    setSel(a.id)
    if (!datos.vistos.some(v => v.anuncio_id === a.id && lower(v.email) === email)) {
      marcarLeido(a.id, email).then(() => setDatos(d => ({ ...d, vistos: [...d.vistos, { anuncio_id: a.id, email, visto_en: new Date().toISOString() }] })))
    }
  }, [pedido, !!datos])

  const nombres = useMemo(() => Object.fromEntries(gente.map(g => [lower(g.email), g.nombre])), [gente])
  const nombre = e => nombres[lower(e)] || (e ? String(e).split('@')[0] : 'BEA')
  const vistoPorMi = id => datos?.vistos.some(v => v.anuncio_id === id && lower(v.email) === email)
  const esMio = a => lower(a.autor_email) === email

  const listas = useMemo(() => {
    if (!datos) return {}
    const todos = datos.anuncios
    const arch = datos.archivados
    return {
      recibidos: todos.filter(a => !esMio(a) && !arch.has(a.id)),
      fijados: todos.filter(a => a.fijado && !arch.has(a.id)),
      enviados: todos.filter(esMio),
      archivados: todos.filter(a => arch.has(a.id)),
    }
  }, [datos, email])
  const sinLeer = (listas.recibidos || []).filter(a => !vistoPorMi(a.id)).length

  if (datos === null) return <div className="main"><div className="card">No se pudieron cargar los anuncios.</div></div>
  if (datos === undefined) return <div className="main"><div className="spinner" /></div>

  const q = buscar.trim().toLowerCase()
  const lista = (listas[carpeta] || []).filter(a => !q || `${a.titulo} ${a.cuerpo} ${nombre(a.autor_email)}`.toLowerCase().includes(q))
    .sort((a, b) => (carpeta === 'recibidos' ? b.fijado - a.fijado : 0) || String(b.publicado_en).localeCompare(String(a.publicado_en)))
  const actual = datos.anuncios.find(a => a.id === sel)

  const paraTexto = a => a.destino === 'areas' ? a.para_areas.join(', ') : a.destino === 'personas' ? a.para_emails.map(nombre).join(', ') : 'Todo BEA'
  const destinatarios = a => {
    const activos = gente.filter(g => g.activo !== false && lower(g.email) !== lower(a.autor_email))
    if (a.destino === 'areas') return activos.filter(g => a.para_areas.includes(g.area)).map(g => lower(g.email))
    if (a.destino === 'personas') return a.para_emails
    return activos.map(g => lower(g.email))
  }
  async function abrir(a) {
    setSel(a.id)
    if (!vistoPorMi(a.id)) { await marcarLeido(a.id, email); setDatos(d => ({ ...d, vistos: [...d.vistos, { anuncio_id: a.id, email, visto_en: new Date().toISOString() }] })) }
  }
  async function hacer(fn, ok) { try { await fn(); if (ok) toast(ok); await cargar() } catch (e) { toast(e.message, true) } }

  const carpetas = [['recibidos', '📥 Recibidos', sinLeer], ['fijados', '📌 Fijados', 0], ['enviados', '📤 Enviados', 0], ['archivados', '🗄 Archivados', 0]]
  return (
    <div className="main bdj">
      <div className="bdj-cab">
        <h1 className="page-title">Anuncios<span className="accent">.</span></h1>
        <button className="btn btn-primary" onClick={() => setRedactar({})}>✎ Redactar</button>
      </div>
      {datos.sinBandeja && <div className="dsp-error">Falta correr <code>supabase/migration_2026_12_anuncios_bandeja.sql</code> para mandar a áreas o personas y archivar.</div>}
      <div className={`bdj-marco${actual ? ' leyendo' : ''}`}>
        <nav className="bdj-carpetas" aria-label="Carpetas">
          {carpetas.map(([k, t, n]) => (
            <button key={k} className={carpeta === k ? 'sel' : ''} onClick={() => { setCarpeta(k); setSel(null) }}>
              <span>{t}</span>{n > 0 && <b>{n}</b>}
            </button>
          ))}
        </nav>
        <section className="bdj-lista">
          <input className="bdj-buscar" placeholder="Buscar en anuncios…" value={buscar} onChange={e => setBuscar(e.target.value)} aria-label="Buscar" />
          {lista.length === 0 && <div className="bdj-vacio">{q ? 'Nada coincide.' : carpeta === 'recibidos' ? 'No tienes anuncios.' : 'Vacío.'}</div>}
          <ul>
            {lista.map(a => {
              const nuevo = !esMio(a) && !vistoPorMi(a.id)
              return (
                <li key={a.id} className={`${sel === a.id ? 'sel' : ''}${nuevo ? ' nuevo' : ''}`} onClick={() => abrir(a)} tabIndex={0} onKeyDown={e => e.key === 'Enter' && abrir(a)}>
                  <span className="av" aria-hidden="true">{iniciales(carpeta === 'enviados' ? paraTexto(a) : nombre(a.autor_email))}</span>
                  <div className="txt">
                    <div className="fila1"><span className="de">{carpeta === 'enviados' ? `Para: ${paraTexto(a)}` : nombre(a.autor_email)}</span><span className="cuando">{cuandoCorto(a.publicado_en)}</span></div>
                    <div className="asunto">{a.fijado && '📌 '}{a.titulo}</div>
                    <div className="extracto">{a.cuerpo}</div>
                  </div>
                </li>
              )
            })}
          </ul>
        </section>
        <article className="bdj-lectura">
          {!actual ? <div className="bdj-vacio grande"><div className="icono">✉</div>Elige un anuncio para leerlo</div> : (() => {
            const leidos = datos.vistos.filter(v => v.anuncio_id === actual.id && lower(v.email) !== lower(actual.autor_email))
            const total = destinatarios(actual).length
            const archivado = datos.archivados.has(actual.id)
            const puedoBorrar = esMio(actual) || admin
            return (
              <>
                <button className="link bdj-volver" onClick={() => setSel(null)}>‹ Volver</button>
                <h2>{actual.fijado && '📌 '}{actual.titulo}</h2>
                <div className="bdj-meta">
                  <span className="av grande" aria-hidden="true">{iniciales(nombre(actual.autor_email))}</span>
                  <div>
                    <b>{nombre(actual.autor_email)}</b>
                    <div className="sub">Para: {paraTexto(actual)} · {cuandoLargo(actual.publicado_en)}{actual.editado_en ? ' · editado' : ''}</div>
                  </div>
                </div>
                <div className="bdj-cuerpo">{actual.cuerpo}</div>
                <div className="bdj-acciones">
                  {!esMio(actual) && actual.autor_email && <button className="btn btn-outline btn-sm" onClick={() => setRedactar({ destino: 'personas', para_emails: [lower(actual.autor_email)], titulo: actual.titulo.startsWith('Re: ') ? actual.titulo : `Re: ${actual.titulo}`, responde_a: actual.id })}>↩ Responder</button>}
                  <button className="btn btn-outline btn-sm" onClick={() => hacer(() => archivar(actual.id, !archivado), archivado ? 'Regresó a Recibidos' : 'Archivado')}>{archivado ? 'Sacar del archivo' : '🗄 Archivar'}</button>
                  {admin && <button className="btn btn-outline btn-sm" onClick={() => hacer(() => fijarAnuncio(actual.id, !actual.fijado), actual.fijado ? 'Ya no está fijado' : 'Fijado arriba')}>{actual.fijado ? 'Desfijar' : '📌 Fijar'}</button>}
                  {puedoBorrar && <button className="btn btn-outline btn-sm" onClick={() => window.confirm(`¿Borrar “${actual.titulo}” para todos? No se puede deshacer.`) && hacer(async () => { await borrarAnuncio(actual.id); setSel(null) }, 'Anuncio borrado')}>Borrar</button>}
                </div>
                {(esMio(actual) || admin) && (
                  <div className="bdj-leidos">👁 Leído por <b>{leidos.length}</b> de {total}{leidos.length > 0 && <>: {leidos.map(v => nombre(v.email)).join(', ')}</>}</div>
                )}
              </>
            )
          })()}
        </article>
      </div>
      {redactar && <Redactar email={email} gente={gente} admin={admin} inicial={redactar} onCerrar={() => setRedactar(null)}
        onListo={a => { setRedactar(null); setCarpeta('enviados'); setSel(a.id); cargar() }} />}
    </div>
  )
}
