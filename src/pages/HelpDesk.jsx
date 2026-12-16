import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useAuth } from '../hooks/useAuth'
import { toast } from '../components/Toast'
import { supabase } from '../lib/supabase'
import {
  CATEGORIAS, PRIORIDADES, ESTADOS_TICKET, folio, cargarTickets, categoriasQueAtiendo, crearTicket, cargarMensajes,
  enviarMensaje, actualizarTicket, ligaAdjunto,
} from '../lib/helpdesk'

const cuando = t => new Date(t).toLocaleString('es-MX', { timeZone: 'America/Monterrey', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

/** Formulario para levantar un ticket. */
function NuevoTicket({ email, onListo, onCerrar, titulo = '' }) {
  const [f, setF] = useState({ titulo, descripcion: '', categoria: 'BEApp', prioridad: 'normal' })
  const [archivo, setArchivo] = useState(null)
  const [guardando, setGuardando] = useState(false)
  async function guardar() {
    if (!f.titulo.trim()) { toast('Escribe de qué se trata', true); return }
    setGuardando(true)
    try { const t = await crearTicket(f, archivo, email); toast(`Ticket ${folio(t.id)} enviado ✓ Te avisamos aquí cuando respondan`); onListo(t) } catch (e) { toast(e.message, true) }
    setGuardando(false)
  }
  return (
    <div className="modal-overlay show" onClick={e => e.target === e.currentTarget && onCerrar()}>
      <div className="modal-rh" role="dialog" aria-label="Nuevo ticket">
        <header><h2>Pedir ayuda</h2><button className="cerrar" onClick={onCerrar} aria-label="Cerrar">✕</button></header>
        <div className="cuerpo">
          <div className="hd-cats" role="radiogroup" aria-label="¿A quién le pides ayuda?">
            {CATEGORIAS.map(c => (
              <button key={c.id} type="button" role="radio" aria-checked={f.categoria === c.id} className={f.categoria === c.id ? 'sel' : ''} onClick={() => setF(x => ({ ...x, categoria: c.id }))}>
                <b>{c.texto}</b><span>{c.ayuda}</span>
              </button>
            ))}
          </div>
          <label className="campo">¿De qué se trata?<input value={f.titulo} maxLength={140} onChange={e => setF(x => ({ ...x, titulo: e.target.value }))} placeholder="Ej. No me deja enviar la estimación del 612" autoFocus /></label>
          <label className="campo">Cuéntanos más (opcional)<textarea rows={4} value={f.descripcion} onChange={e => setF(x => ({ ...x, descripcion: e.target.value }))} placeholder="Qué intentabas hacer, qué pasó, desde cuándo…" /></label>
          <div className="dos">
            <label className="campo">Prioridad<select value={f.prioridad} onChange={e => setF(x => ({ ...x, prioridad: e.target.value }))}>{PRIORIDADES.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></label>
            <label className="campo">Captura o archivo (opcional)<input type="file" onChange={e => setArchivo(e.target.files?.[0] || null)} /></label>
          </div>
        </div>
        <footer>
          <button className="btn btn-outline btn-sm" onClick={onCerrar} disabled={guardando}>Cancelar</button>
          <button className="btn btn-primary btn-sm" onClick={guardar} disabled={guardando || !f.titulo.trim()}>{guardando ? 'Enviando…' : 'Enviar'}</button>
        </footer>
      </div>
    </div>
  )
}

/** Conversación y estado de un ticket. */
function DetalleTicket({ t, email, atiendo, nombres, gente, onCambio, onCerrar }) {
  const [mensajes, setMensajes] = useState(null)
  const [texto, setTexto] = useState('')
  const [archivo, setArchivo] = useState(null)
  const [enviando, setEnviando] = useState(false)
  const cargar = () => cargarMensajes(t.id).then(setMensajes).catch(e => toast(e.message, true))
  useEffect(() => { cargar() }, [t.id])
  const esMio = t.creado_por === email
  const puedeAtender = atiendo || t.asignado_a === email

  async function enviar() {
    if (!texto.trim() && !archivo) return
    setEnviando(true)
    try {
      await enviarMensaje(t.id, texto, archivo, email)
      if (puedeAtender && !esMio && t.estado === 'abierto') await actualizarTicket(t.id, { estado: 'en_proceso', asignado_a: t.asignado_a || email })
      setTexto(''); setArchivo(null); cargar(); onCambio()
    } catch (e) { toast(e.message, true) }
    setEnviando(false)
  }
  async function cambiar(c, msg) { try { await actualizarTicket(t.id, c); toast(msg); onCambio() } catch (e) { toast(e.message, true) } }
  async function abrirAdjunto(ruta) { try { window.open(await ligaAdjunto(ruta), '_blank', 'noopener') } catch (e) { toast(e.message, true) } }

  return (
    <aside className="hd-detalle">
      <header>
        <div>
          <div className="sub">{folio(t.id)} · {CATEGORIAS.find(c => c.id === t.categoria)?.texto} · prioridad {t.prioridad}</div>
          <h2>{t.titulo}</h2>
          <div className="sub">Lo levantó {nombres[t.creado_por] || t.creado_por} · {cuando(t.creado_en)}{t.asignado_a ? ` · lo atiende ${nombres[t.asignado_a] || t.asignado_a}` : ''}</div>
        </div>
        <button className="cerrar" onClick={onCerrar} aria-label="Cerrar">✕</button>
      </header>
      <div className="hd-acciones">
        <span className={`hd-estado ${t.estado}`}>{ESTADOS_TICKET[t.estado]}</span>
        {puedeAtender && t.estado !== 'resuelto' && t.estado !== 'cerrado' && (
          <>
            {!t.asignado_a && <button className="btn btn-outline btn-sm" onClick={() => cambiar({ asignado_a: email, estado: 'en_proceso' }, 'Lo tomaste ✓')}>Lo tomo yo</button>}
            <select className="input" value={t.asignado_a || ''} onChange={e => cambiar({ asignado_a: e.target.value || null }, 'Asignado ✓')} aria-label="Asignar a">
              <option value="">— Sin asignar —</option>
              {gente.filter(g => g.activo !== false).map(g => <option key={g.email} value={g.email}>{g.nombre}</option>)}
            </select>
            <button className="btn btn-primary btn-sm" onClick={() => cambiar({ estado: 'resuelto' }, 'Marcado como resuelto ✓')}>Marcar resuelto</button>
          </>
        )}
        {esMio && t.estado === 'resuelto' && <button className="btn btn-primary btn-sm" onClick={() => cambiar({ estado: 'cerrado' }, 'Ticket cerrado ✓ Gracias')}>Sí, quedó · cerrar</button>}
        {(esMio || puedeAtender) && ['resuelto', 'cerrado'].includes(t.estado) && <button className="btn btn-outline btn-sm" onClick={() => cambiar({ estado: 'abierto' }, 'Ticket reabierto')}>Reabrir</button>}
      </div>
      <div className="hd-conversacion">
        {t.descripcion && <div className="hd-msg suyo"><div className="quien">{nombres[t.creado_por] || t.creado_por}</div><div className="txt">{t.descripcion}</div></div>}
        {(mensajes || []).map(m => (
          <div key={m.id} className={`hd-msg ${m.autor === email ? 'mio' : 'suyo'}`}>
            <div className="quien">{m.autor === email ? 'Tú' : nombres[m.autor] || m.autor} · {cuando(m.creado_en)}</div>
            {m.texto && <div className="txt">{m.texto}</div>}
            {m.adjunto && <button className="link-chk" onClick={() => abrirAdjunto(m.adjunto)}>📎 {m.adjunto.split('/').pop().replace(/^\d+-/, '')}</button>}
          </div>
        ))}
        {mensajes && !mensajes.length && !t.descripcion && <div className="vacio-chk">Sin mensajes todavía.</div>}
      </div>
      {t.estado !== 'cerrado' && (
        <div className="hd-responder">
          <textarea rows={2} value={texto} onChange={e => setTexto(e.target.value)} placeholder={esMio ? 'Agrega algo más…' : 'Responde…'} />
          <div className="fila">
            <input type="file" onChange={e => setArchivo(e.target.files?.[0] || null)} aria-label="Adjuntar archivo" />
            <button className="btn btn-primary btn-sm" onClick={enviar} disabled={enviando || (!texto.trim() && !archivo)}>{enviando ? 'Enviando…' : 'Enviar'}</button>
          </div>
        </div>
      )}
    </aside>
  )
}

export default function HelpDesk({ embebido = false }) {
  const { profile } = useAuth()
  const email = (profile?.email || '').toLowerCase()
  const [tickets, setTickets] = useState(undefined)
  const [cats, setCats] = useState([])
  const [gente, setGente] = useState([])
  const [vista, setVista] = useState('mios')
  const [filtro, setFiltro] = useState('activos')
  const [abierto, setAbierto] = useState(null)
  // Desde el bot de Ayuda: ?pedir=texto abre el formulario con la pregunta ya escrita
  const [params, setParams] = useSearchParams()
  const pedir = params.get('pedir') || ''
  const [nuevo, setNuevo] = useState(!!pedir)

  const cargar = () => cargarTickets().then(setTickets)
  useEffect(() => { cargar(); categoriasQueAtiendo().then(c => { setCats(c); if (c.length) setVista('atender') }); supabase.from('directorio').select('email, nombre, activo').then(({ data }) => setGente(data || [])) }, [])
  const nombres = useMemo(() => Object.fromEntries(gente.map(g => [g.email, g.nombre])), [gente])

  if (tickets === undefined) return <div className={embebido ? '' : 'main'}><div className="spinner" /></div>
  if (tickets === null) return <div className="main"><h1 className="page-title">Help Desk</h1><div className="card">Falta correr <code>supabase/migration_2026_12_helpdesk.sql</code> en Supabase.</div></div>

  const atiendo = cats.length > 0
  const base = vista === 'mios' ? tickets.filter(t => t.creado_por === email) : tickets.filter(t => t.creado_por !== email && (cats.includes(t.categoria) || t.asignado_a === email))
  const lista = base.filter(t => filtro === 'todos' || (filtro === 'activos' ? ['abierto', 'en_proceso'].includes(t.estado) : ['resuelto', 'cerrado'].includes(t.estado)))
  const sel = tickets.find(t => t.id === abierto)
  const porAtender = tickets.filter(t => t.creado_por !== email && t.estado === 'abierto' && (cats.includes(t.categoria) || t.asignado_a === email)).length

  return (
    <div className={embebido ? 'hd' : 'main hd'}>
      <div className="page-header">
        <div>
          {!embebido && <h1 className="page-title">Help <span className="accent">Desk</span></h1>}
          <div className="page-subtitle">Pide ayuda a BEApp y sistemas, RH o Administración y sigue tu solicitud aquí</div>
        </div>
        <button className="btn btn-primary" onClick={() => setNuevo(true)}>＋ Pedir ayuda</button>
      </div>
      {atiendo && (
        <div className="filtros-rh">
          <button className={vista === 'atender' ? 'activo' : ''} onClick={() => setVista('atender')}>Por atender{porAtender ? ` (${porAtender})` : ''}</button>
          <button className={vista === 'mios' ? 'activo' : ''} onClick={() => setVista('mios')}>Mis solicitudes</button>
          <span className="sub" style={{ marginLeft: 8 }}>Atiendes: {cats.join(', ')}</span>
        </div>
      )}
      <div className="filtros-rh">
        {[['activos', 'Activos'], ['cerrados', 'Resueltos'], ['todos', 'Todos']].map(([k, t]) => <button key={k} className={filtro === k ? 'activo' : ''} onClick={() => setFiltro(k)}>{t}</button>)}
      </div>
      <div className={`hd-cuerpo ${sel ? 'con-detalle' : ''}`}>
        <ul className="hd-lista">
          {lista.length === 0 && <li className="vacio-chk">{vista === 'mios' ? 'No tienes solicitudes. Si algo no funciona o necesitas algo, dale “Pedir ayuda”.' : 'Nada por atender. 🎉'}</li>}
          {lista.map(t => (
            <li key={t.id}>
              <button className={`hd-item ${t.id === abierto ? 'sel' : ''} pr-${t.prioridad}`} onClick={() => setAbierto(t.id)}>
                <span className="fila1"><b>{t.titulo}</b><span className={`hd-estado ${t.estado}`}>{ESTADOS_TICKET[t.estado]}</span></span>
                <span className="sub">{folio(t.id)} · {CATEGORIAS.find(c => c.id === t.categoria)?.texto}{vista === 'atender' ? ` · ${nombres[t.creado_por] || t.creado_por}` : ''} · {cuando(t.actualizado_en)}{t.prioridad !== 'normal' ? ` · ${t.prioridad}` : ''}</span>
              </button>
            </li>
          ))}
        </ul>
        {sel && <DetalleTicket key={sel.id} t={sel} email={email} atiendo={cats.includes(sel.categoria)} nombres={nombres} gente={gente} onCambio={() => { cargar(); window.dispatchEvent(new Event('bea:avisos')) }} onCerrar={() => setAbierto(null)} />}
      </div>
      {nuevo && <NuevoTicket email={email} titulo={pedir} onCerrar={() => { setNuevo(false); if (pedir) { params.delete('pedir'); setParams(params, { replace: true }) } }} onListo={t => { setNuevo(false); cargar(); setVista('mios'); setAbierto(t.id) }} />}
    </div>
  )
}
