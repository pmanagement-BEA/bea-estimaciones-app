import { useEffect, useState } from 'react'
import { toast } from './Toast'
import { useAuth } from '../hooks/useAuth'
import { fmtMoney } from '../utils/format'
import { textoMes } from '../lib/proyecciones'
import { estadoConcepto, agregarAProyecciones, marcarCompletoEnBorrador } from '../lib/trackConcepto'
import { cargarHorasConceptos, fmtH, semaforo, miPendiente, solicitarHoras, modoCandado } from '../lib/topes'

/**
 * Al elegir un concepto del contrato en Track: cómo va (¿cobrado? ¿proyectado? ¿en el borrador?)
 * y, si falta, botones para proyectarlo o marcarlo completo en el borrador de estimación.
 */
export default function AccionesConceptoTrack({ projectId, conceptId, onCambio }) {
  const { profile } = useAuth()
  const [st, setSt] = useState(undefined)
  const [ocupado, setOcupado] = useState(false)
  const [version, setVersion] = useState(0)
  const [horas, setHoras] = useState(null)
  const [pendiente, setPendiente] = useState(null)
  const [modo, setModo] = useState(null)
  const [pidiendo, setPidiendo] = useState(false)
  const [pedido, setPedido] = useState({ horas: '', motivo: '' })
  const email = (profile?.email || '').toLowerCase()

  useEffect(() => {
    setSt(undefined); setHoras(null)
    if (!projectId || !conceptId) return
    let vivo = true
    estadoConcepto(projectId, conceptId).then(x => vivo && setSt(x)).catch(() => vivo && setSt(null))
    return () => { vivo = false }
  }, [projectId, conceptId, version])
  // Horas del concepto: se actualizan cada minuto (con el cronómetro corriendo, "quedan" va bajando)
  useEffect(() => {
    if (!projectId || !conceptId) return
    let vivo = true
    const leer = () => {
      cargarHorasConceptos(projectId).then(m => vivo && setHoras(m?.[conceptId] || null)).catch(() => {})
      if (email) miPendiente(conceptId, email).then(x => vivo && setPendiente(x))
      modoCandado().then(x => vivo && setModo(x?.valor || null))
    }
    leer()
    const i = setInterval(leer, 60000)
    return () => { vivo = false; clearInterval(i) }
  }, [projectId, conceptId, version])

  if (!projectId || !conceptId || st === null) return null
  if (st === undefined) return <div className="acc-concepto-trk"><span className="txt">Revisando el concepto…</span></div>
  const moneda = st.project.currency || 'MXN'
  const num = st.borrador ? `#${String(st.borrador.number).padStart(3, '0')}` : ''

  async function hacer(fn, ok) {
    setOcupado(true)
    try { const r = await fn(st); toast(ok(r)); setVersion(v => v + 1); onCambio?.() } catch (e) { toast(e.message, true) }
    setOcupado(false)
  }

  return (
    <div className="acc-concepto-trk">
      <span className="txt"><b>{st.concept.key}</b> {st.concept.description}</span>
      {horas && (horas.tope > 0 ? (
        <span className="hc-grupo">
          <span className={`hc-chip ${semaforo(horas)}`} title={`${fmtH(horas.usadas)} usadas de ${fmtH(horas.tope)} (Toggl + Track)`}>
            {horas.topado ? <>🔒 En su tope ({fmtH(horas.usadas)} de {fmtH(horas.tope)}){modo === 'aviso' ? ' · puedes registrar, pero pide autorización' : ''}</> : <>⏱ Le quedan <b>{fmtH(Math.max(0, horas.restantes))}</b> de {fmtH(horas.tope)}</>}
          </span>
          {pendiente
            ? <span className="hc-chip" title={pendiente.motivo}>⏳ Pediste {fmtH(+pendiente.horas)} · esperando a tu coordinador</span>
            : (horas.topado || semaforo(horas) === 'medio') && <button className="btn btn-outline btn-sm" type="button" onClick={() => setPidiendo(true)}>Pedir más horas</button>}
        </span>
      ) : (
        <span className="hc-chip" title="Este concepto todavía no tiene tope de horas (falta su presupuesto en el RC-OP-43)">⏱ Lleva {fmtH(horas.usadas)} · sin tope</span>
      ))}
      <span className="estados">
        <span className={`chip ${st.cobrado ? 'si' : 'no'}`}>{st.cobrado ? '✓ Cobrado' : `Cobrado: falta ${fmtMoney(st.porEstimar, moneda)}`}</span>
        {!st.cobrado && <span className={`chip ${st.proyectado ? 'si' : 'no'}`}>{st.proyectado ? `✓ Proyectado ${textoMes(st.proyectado.mes)}` : 'Sin proyectar'}</span>}
        {!st.cobrado && <span className={`chip ${st.enBorrador && !st.borradorParcial ? 'si' : 'no'}`}>{st.enBorrador ? (st.borradorParcial ? `Parcial en el borrador ${num}` : `✓ En el borrador ${num}`) : 'No está en el borrador'}</span>}
      </span>
      {!st.cobrado && (!st.proyectado || !st.enBorrador || st.borradorParcial) && (
        <span className="btns">
          {!st.proyectado && (
            <button type="button" className="btn btn-outline btn-sm" disabled={ocupado}
              title={st.mes !== st.mesEnTurno ? `Las proyecciones de ${textoMes(st.mesEnTurno)} ya están congeladas` : ''}
              onClick={() => hacer(agregarAProyecciones, () => `Proyectado en ${textoMes(st.mes)} ✓`)}>
              📈 Proyectar en {textoMes(st.mes)}
            </button>
          )}
          {(!st.enBorrador || st.borradorParcial) && (
            <button type="button" className="btn btn-outline btn-sm" disabled={ocupado} title="Marca el concepto al 100% en el borrador de estimación (si no hay borrador, lo crea)"
              onClick={() => hacer(x => marcarCompletoEnBorrador(x, profile?.nombre || profile?.email || ''), r => `Completado al 100% en el borrador #${String(r.estimacion.number).padStart(3, '0')} (${fmtMoney(r.monto, moneda)}) ✓`)}>
              ✓ Completado al 100% {num ? `(borrador ${num})` : ''}
            </button>
          )}
        </span>
      )}
      {pidiendo && (
        <div className="modal-overlay show" onClick={e => e.target === e.currentTarget && setPidiendo(false)}>
          <div className="modal-rh" role="dialog" aria-label="Pedir más horas" style={{ textAlign: 'left' }}>
            <header><h2>Pedir más horas · {st.concept.key}</h2><button className="cerrar" onClick={() => setPidiendo(false)} aria-label="Cerrar">✕</button></header>
            <div className="cuerpo">
              <p className="sub" style={{ marginTop: 0 }}>Lleva {fmtH(horas?.usadas)} de {fmtH(horas?.tope)}. Le llega al coordinador del proyecto (o a tu jefe directo) para aprobarlo; queda registrado.</p>
              <label className="campo">¿Cuántas horas más necesitas?<input type="number" min="0.5" step="0.5" value={pedido.horas} onChange={e => setPedido(p => ({ ...p, horas: e.target.value }))} placeholder="Ej. 6" autoFocus /></label>
              <label className="campo">¿Para qué? (obligatorio)<textarea rows={3} maxLength={500} value={pedido.motivo} onChange={e => setPedido(p => ({ ...p, motivo: e.target.value }))} placeholder="Ej. El cliente pidió una segunda revisión del OPR" /></label>
            </div>
            <footer>
              <button className="btn btn-outline btn-sm" onClick={() => setPidiendo(false)} disabled={ocupado}>Cancelar</button>
              <button className="btn btn-primary btn-sm" disabled={ocupado || !(+pedido.horas > 0) || !pedido.motivo.trim()} onClick={async () => {
                setOcupado(true)
                try { await solicitarHoras(conceptId, pedido.horas, pedido.motivo.trim()); toast('Solicitud enviada ✓ Le llegó a tu coordinador'); setPidiendo(false); setPedido({ horas: '', motivo: '' }); setVersion(v => v + 1); window.dispatchEvent(new Event('bea:avisos')) } catch (e) { toast(e.message, true) }
                setOcupado(false)
              }}>Enviar solicitud</button>
            </footer>
          </div>
        </div>
      )}
    </div>
  )
}
