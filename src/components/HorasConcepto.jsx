import { useState } from 'react'
import { toast } from './Toast'
import { semaforo, fmtH, ajustarTope, liberarConcepto } from '../lib/topes'

/**
 * Celda de horas de un concepto: usadas / tope, barra de semáforo y candado.
 * El coordinador da clic para ajustar el tope o liberar horas extra.
 */
export function CeldaHoras({ h, concepto, esCoord, alCambiar }) {
  const [abierto, setAbierto] = useState(false)
  if (!h) return <td className="num horas-c muted">—</td>
  const sem = semaforo(h)
  const pct = h.tope > 0 ? Math.min(100, (h.usadas / h.tope) * 100) : 0
  const contenido = (
    <>
      <div className="hc-linea">{h.topado && <span title="Concepto en su tope: Track no deja registrar más">🔒 </span>}{fmtH(h.usadas)}<span className="hc-tope"> / {h.tope != null ? fmtH(h.tope) : 'sin tope'}</span></div>
      {h.tope > 0 && <div className={`hc-barra ${sem}`}><span style={{ width: `${pct}%` }} /></div>}
      {h.tope > 0 && <div className={`hc-quedan ${sem}`}>{h.topado ? 'Topado' : `quedan ${fmtH(Math.max(0, h.restantes))}`}</div>}
    </>
  )
  return (
    <td className="num horas-c">
      {esCoord ? <button className="hc-btn" onClick={() => setAbierto(true)} title="Ajustar tope o liberar horas">{contenido}</button> : contenido}
      {abierto && <AjusteTope h={h} concepto={concepto} onCerrar={() => setAbierto(false)} alCambiar={() => { setAbierto(false); alCambiar() }} />}
    </td>
  )
}

/** Ventana del coordinador: ajustar el tope (o regresarlo al automático) y liberar horas extra. */
function AjusteTope({ h, concepto, onCerrar, alCambiar }) {
  const [modo, setModo] = useState(h.topado ? 'liberar' : 'ajustar')
  const [tope, setTope] = useState(h.topeManual ?? '')
  const [horas, setHoras] = useState('')
  const [motivo, setMotivo] = useState('')
  const [guardando, setGuardando] = useState(false)
  async function guardar() {
    if (!motivo.trim()) { toast('Escribe el motivo', true); return }
    setGuardando(true)
    try {
      if (modo === 'liberar') await liberarConcepto(concepto.id, horas, motivo.trim())
      else await ajustarTope(concepto.id, tope, motivo.trim())
      toast(modo === 'liberar' ? `Se liberaron ${horas} h para ${concepto.key} ✓` : `Tope de ${concepto.key} actualizado ✓`)
      alCambiar()
    } catch (e) { toast(e.message, true) }
    setGuardando(false)
  }
  return (
    <div className="modal-overlay show" onClick={e => e.target === e.currentTarget && onCerrar()}>
      <div className="modal-rh" role="dialog" aria-label={`Horas del concepto ${concepto.key}`} style={{ textAlign: 'left' }}>
        <header><h2>Horas de {concepto.key}</h2><button className="cerrar" onClick={onCerrar} aria-label="Cerrar">✕</button></header>
        <div className="cuerpo">
          <div className="hc-resumen">
            <div><span>Usadas</span><b>{fmtH(h.usadas)}</b><small>{fmtH(h.previas)} de Toggl + {fmtH(h.track)} en Track</small></div>
            <div><span>Tope vigente</span><b>{fmtH(h.tope)}</b><small>{h.topeManual != null ? 'ajustado a mano' : 'automático'}{h.extra ? ` + ${fmtH(h.extra)} liberadas` : ''}</small></div>
            <div><span>Automático</span><b>{fmtH(h.topeAuto)}</b><small>RC-OP-43 repartido por monto</small></div>
          </div>
          <div className="filtros-rh">
            <button className={modo === 'liberar' ? 'activo' : ''} onClick={() => setModo('liberar')}>Liberar horas extra</button>
            <button className={modo === 'ajustar' ? 'activo' : ''} onClick={() => setModo('ajustar')}>Ajustar el tope</button>
          </div>
          {modo === 'liberar' ? (
            <label className="campo">Horas extra que se liberan<input type="number" min="0.5" step="0.5" value={horas} onChange={e => setHoras(e.target.value)} placeholder="Ej. 8" /></label>
          ) : (
            <label className="campo">Tope a mano (horas)<input type="number" min="0" step="0.5" value={tope} onChange={e => setTope(e.target.value)} placeholder={`Vacío = automático (${fmtH(h.topeAuto)})`} />
              <span className="ayuda">Déjalo vacío para regresar al tope automático. Las horas liberadas se suman aparte.</span></label>
          )}
          <label className="campo">Motivo (obligatorio, queda en el historial)<textarea rows={2} maxLength={300} value={motivo} onChange={e => setMotivo(e.target.value)} placeholder={modo === 'liberar' ? 'Ej. El cliente pidió una revisión adicional' : 'Ej. El concepto se subestimó en el RC-OP-43'} /></label>
        </div>
        <footer>
          <button className="btn btn-outline btn-sm" onClick={onCerrar} disabled={guardando}>Cancelar</button>
          <button className="btn btn-primary btn-sm" onClick={guardar} disabled={guardando || !motivo.trim() || (modo === 'liberar' && !(+horas > 0))}>{guardando ? 'Guardando…' : 'Guardar'}</button>
        </footer>
      </div>
    </div>
  )
}
