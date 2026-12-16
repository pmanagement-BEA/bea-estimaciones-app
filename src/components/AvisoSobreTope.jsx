import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { avisarSobreTope, fmtH } from '../lib/topes'
import { toast } from './Toast'

/**
 * Ventana obligatoria al registrar horas en un concepto que ya llegó a su tope (modo aviso): se le notificará a tu
 * coordinador y tienes que escribir por qué. Se abre con el evento 'bea:sobretope' (ver revisarSobreTope en lib/topes).
 */
export default function AvisoSobreTope() {
  const [pide, setPide] = useState(null) // { conceptId, estado, resolve, concepto }
  const [mensaje, setMensaje] = useState('')
  const [enviando, setEnviando] = useState(false)

  useEffect(() => {
    const abrir = async ev => {
      const { conceptId } = ev.detail
      const { data } = await supabase.from('concepts').select('key, description').eq('id', conceptId).maybeSingle()
      setMensaje(''); setPide({ ...ev.detail, concepto: data })
    }
    window.addEventListener('bea:sobretope', abrir)
    return () => window.removeEventListener('bea:sobretope', abrir)
  }, [])
  if (!pide) return null

  const cerrar = ok => { pide.resolve(ok); setPide(null) }
  async function enviar() {
    if (mensaje.trim().length < 10) { toast('Explica con al menos 10 caracteres por qué vas a meter más horas', true); return }
    setEnviando(true)
    try { await avisarSobreTope(pide.conceptId, mensaje); toast('Aviso enviado a tu coordinador ✓'); window.dispatchEvent(new Event('bea:avisos')); cerrar(true) }
    catch (e) { toast('No se pudo enviar el aviso: ' + e.message, true) }
    setEnviando(false)
  }
  const e = pide.estado
  return (
    <div className="modal-overlay show" role="presentation">
      <div className="modal-rh" role="alertdialog" aria-modal="true" aria-labelledby="titulo-sobretope">
        <header><h2 id="titulo-sobretope">⚠ Este concepto ya no tiene horas</h2><button className="cerrar" onClick={() => cerrar(false)} aria-label="Cancelar">✕</button></header>
        <div className="cuerpo">
          <p style={{ marginTop: 0 }}>
            <b>{pide.concepto?.key} {pide.concepto?.description}</b> lleva <b>{fmtH(+e.usadas)}</b> de un tope de <b>{fmtH(+e.tope)}</b>.
          </p>
          <p><b>Se le notificará a tu coordinador</b> que vas a meter más horas a este concepto. Para seguir, escribe por qué.</p>
          <label className="campo">¿Por qué necesitas más horas? (obligatorio)
            <textarea rows={3} value={mensaje} onChange={ev => setMensaje(ev.target.value)} autoFocus maxLength={600}
              placeholder="Ej. El cliente pidió una segunda revisión del modelo; calculo 6 h más" />
          </label>
          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 12 }}>
            <button className="btn btn-outline" onClick={() => cerrar(false)}>Cancelar</button>
            <button className="btn btn-primary" onClick={enviar} disabled={enviando}>{enviando ? 'Enviando…' : 'Avisar y registrar'}</button>
          </div>
        </div>
      </div>
    </div>
  )
}
