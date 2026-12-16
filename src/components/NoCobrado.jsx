import { useEffect, useMemo, useState } from 'react'
import { cargarNoCobrado, justificar, DIA_REVISION } from '../lib/noCobrado'
import { textoMes } from '../lib/proyecciones'
import { cargarGente } from '../lib/ausencias'
import { fmtMoney } from '../utils/format'
import { toast } from './Toast'

const lower = s => String(s || '').toLowerCase().trim()
const cuando = t => new Date(t).toLocaleString('es-MX', { timeZone: 'America/Monterrey', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

/** Ventana para escribir (o corregir) la justificación. */
function Justificar({ item, onListo, onCerrar }) {
  const [texto, setTexto] = useState(item.justificacion?.justificacion || '')
  const [guardando, setGuardando] = useState(false)
  async function guardar() {
    if (texto.trim().length < 10) { toast('Explica con al menos 10 caracteres por qué no se cobró', true); return }
    setGuardando(true)
    try { await justificar(item, texto); toast('Justificación guardada ✓'); onListo() } catch (e) { toast('No se pudo guardar: ' + e.message, true) }
    setGuardando(false)
  }
  return (
    <div className="modal-overlay show" onClick={e => e.target === e.currentTarget && onCerrar()}>
      <div className="modal-rh" role="dialog" aria-label="Justificar concepto no cobrado">
        <header><h2>¿Por qué no se cobró?</h2><button className="cerrar" onClick={onCerrar} aria-label="Cerrar">✕</button></header>
        <div className="cuerpo">
          <p style={{ margin: '0 0 10px' }}>
            <b>{item.projectName}</b> · {item.concept ? `${item.concept.key} ${item.concept.description}` : 'Concepto'} · {textoMes(item.mes)}<br />
            Proyectado {fmtMoney(item.proyectado)} · estimado {fmtMoney(item.estimado)} · <b style={{ color: 'var(--danger)' }}>faltó {fmtMoney(item.faltante)}</b>
          </p>
          <label className="campo">Justificación (la ve tu jefe directo y Dirección)
            <textarea rows={4} value={texto} onChange={e => setTexto(e.target.value)} autoFocus
              placeholder="Ej. El cliente no aprobó el entregable a tiempo; se cobra en enero junto con 4.07" />
          </label>
          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 12 }}>
            <button className="btn btn-outline" onClick={onCerrar}>Cancelar</button>
            <button className="btn btn-primary" onClick={guardar} disabled={guardando}>{guardando ? 'Guardando…' : 'Guardar justificación'}</button>
          </div>
        </div>
      </div>
    </div>
  )
}

/**
 * Conceptos proyectados que no se cobraron en su mes. Quien los proyectó los justifica; su jefe directo
 * (y coordinación) ve el control completo con lo justificado y lo pendiente.
 */
export default function NoCobrado({ email, veTodo }) {
  const [items, setItems] = useState(undefined)
  const [gente, setGente] = useState([])
  const [ver, setVer] = useState('mios')
  const [abierto, setAbierto] = useState(null)
  const cargar = forzar => cargarNoCobrado({ forzar }).then(setItems).catch(() => setItems(null))
  useEffect(() => { cargar(false); cargarGente().then(setGente) }, [])

  const nombres = useMemo(() => Object.fromEntries(gente.map(g => [lower(g.email), g.nombre])), [gente])
  const equipo = useMemo(() => new Set(gente.filter(g => lower(g.jefe_email) === email).map(g => lower(g.email))), [gente, email])
  if (items === null) return <div className="card">Falta correr <code>supabase/migration_2026_12_proyecciones_no_cobradas.sql</code> en Supabase.</div>
  if (items === undefined) return <div className="spinner" />

  const mios = items.filter(i => i.responsables.includes(email))
  const deEquipo = items.filter(i => i.responsables.some(r => equipo.has(r)))
  const opciones = [['mios', `Lo mío (${mios.length})`], ...(equipo.size ? [['equipo', `Mi equipo (${deEquipo.length})`]] : []), ...(veTodo ? [['todo', `Todo (${items.length})`]] : [])]
  const lista = ver === 'equipo' ? deEquipo : ver === 'todo' ? items : mios
  const sinJustificar = lista.filter(i => !i.justificacion).length
  const nombre = e => nombres[e]?.split(' ').slice(0, 2).join(' ') || e.split('@')[0]

  return (
    <div>
      <p className="muted" style={{ fontSize: 12.5, margin: '0 0 12px' }}>
        Conceptos proyectados que no se estimaron (o se estimaron de menos) en las estimaciones enviadas de su mes. Cada mes se revisa
        a partir del día {DIA_REVISION} del mes siguiente. Quien lo proyectó tiene que justificar por qué; su jefe directo recibe el aviso.
      </p>
      <div className="flex-between" style={{ flexWrap: 'wrap', gap: 8, marginBottom: 10 }}>
        <div className="filtros-rh">
          {opciones.map(([k, t]) => <button key={k} className={ver === k ? 'activo' : ''} onClick={() => setVer(k)}>{t}</button>)}
        </div>
        <span className={sinJustificar ? 'mal' : 'muted'} style={{ fontSize: 13, color: sinJustificar ? 'var(--danger)' : undefined, fontWeight: 600 }}>
          {sinJustificar ? `${sinJustificar} sin justificar` : lista.length ? 'Todo justificado' : ''}
        </span>
      </div>
      {lista.length === 0 ? <div className="card muted">Nada pendiente aquí: lo proyectado se cobró.</div> : (
        <div className="table-wrap">
          <table className="cump-tabla">
            <thead><tr><th>Mes</th><th>Proyecto</th><th>Concepto</th><th>Proyectó</th><th className="num">Proyectado</th><th className="num">Estimado</th><th className="num">Faltó</th><th>Justificación</th><th></th></tr></thead>
            <tbody>
              {lista.map(i => {
                const puedo = i.responsables.includes(email) || veTodo
                return (
                  <tr key={i.id}>
                    <td>{textoMes(i.mes)}</td>
                    <td>{i.projectName}</td>
                    <td>{i.concept ? `${i.concept.key} ${i.concept.description}` : '—'}</td>
                    <td>{i.responsables.map(nombre).join(', ') || '—'}</td>
                    <td className="num">{fmtMoney(i.proyectado)}</td>
                    <td className="num">{fmtMoney(i.estimado)}</td>
                    <td className="num mal">{fmtMoney(i.faltante)}</td>
                    <td style={{ maxWidth: 320 }}>
                      {i.justificacion
                        ? <>{i.justificacion.justificacion}<div className="muted" style={{ fontSize: 11 }}>{nombre(i.justificacion.justificado_por)} · {cuando(i.justificacion.justificado_en)}</div></>
                        : <span style={{ color: 'var(--danger)', fontWeight: 600 }}>Sin justificar</span>}
                    </td>
                    <td>{puedo && <button className={`btn btn-xs ${i.justificacion ? 'btn-outline' : 'btn-primary'}`} onClick={() => setAbierto(i)}>{i.justificacion ? 'Corregir' : 'Justificar'}</button>}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
      {abierto && <Justificar item={abierto} onCerrar={() => setAbierto(null)} onListo={() => { setAbierto(null); cargar(true); window.dispatchEvent(new Event('bea:avisos')) }} />}
    </div>
  )
}
