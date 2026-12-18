import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { avisarSobreTope, registrarMotivoHoras, fmtH, MOTIVOS_HORAS } from '../lib/topes'
import { toast } from './Toast'

/**
 * Ventana obligatoria al registrar horas en un concepto que ya pasó el 80 % de su tope: eliges el motivo de la lista
 * (queda para estadística, una vez por concepto y mes). Si ya llegó a su tope (modo aviso), además escribes por qué y se
 * le notifica a tu coordinador. Se abre con el evento 'bea:sobretope' (ver revisarSobreTope en lib/topes).
 */
export default function AvisoSobreTope() {
  const [pide, setPide] = useState(null) // { conceptId, estado, resolve, pideMotivo, pideAviso, concepto }
  const [motivo, setMotivo] = useState('')
  const [mensaje, setMensaje] = useState('')
  const [enviando, setEnviando] = useState(false)

  useEffect(() => {
    const abrir = async ev => {
      const { conceptId } = ev.detail
      const { data } = await supabase.from('concepts').select('key, description').eq('id', conceptId).maybeSingle()
      setMotivo(''); setMensaje(''); setPide({ ...ev.detail, concepto: data })
    }
    window.addEventListener('bea:sobretope', abrir)
    return () => window.removeEventListener('bea:sobretope', abrir)
  }, [])
  if (!pide) return null

  const cerrar = ok => { pide.resolve(ok); setPide(null) }
  const otro = /^Otro/.test(motivo)
  async function enviar() {
    if (!motivo) { toast('Elige el motivo de la lista', true); return }
    if (pide.pideAviso && mensaje.trim().length < 10) { toast('Explica con al menos 10 caracteres por qué vas a meter más horas', true); return }
    if (otro && mensaje.trim().length < 10) { toast('Explica el motivo (al menos 10 caracteres)', true); return }
    setEnviando(true)
    try {
      await registrarMotivoHoras(pide.conceptId, motivo, mensaje.trim())
      if (pide.pideAviso) { await avisarSobreTope(pide.conceptId, `${motivo}. ${mensaje.trim()}`); toast('Aviso enviado a tu coordinador ✓'); window.dispatchEvent(new Event('bea:avisos')) }
      else toast('Motivo registrado ✓')
      cerrar(true)
    } catch (e) { toast('No se pudo guardar: ' + e.message, true) }
    setEnviando(false)
  }
  const e = pide.estado
  return (
    <div className="modal-overlay show" role="presentation">
      <div className="modal-rh" role="alertdialog" aria-modal="true" aria-labelledby="titulo-sobretope">
        <header><h2 id="titulo-sobretope">{pide.pideAviso ? '⚠ Este concepto ya no tiene horas' : '⚠ Este concepto ya pasó el 80 % de sus horas'}</h2><button className="cerrar" onClick={() => cerrar(false)} aria-label="Cancelar">✕</button></header>
        <div className="cuerpo">
          <p style={{ marginTop: 0 }}>
            <b>{pide.concepto?.key} {pide.concepto?.description}</b> lleva <b>{fmtH(+e.usadas)}</b> de un tope de <b>{fmtH(+e.tope)}</b>{e.pct != null ? <> (<b>{Math.round(e.pct)} %</b>)</> : null}.
          </p>
          {pide.pideAviso
            ? <p><b>Se le notificará a tu coordinador</b> que vas a meter más horas a este concepto. Para seguir, elige el motivo y explica.</p>
            : <p>Para seguir, elige el motivo más cercano. Se guarda para analizar por qué se pasan las horas (solo te lo pedimos una vez al mes por concepto).</p>}
          <label className="campo">Motivo (obligatorio)
            <select value={motivo} onChange={ev => setMotivo(ev.target.value)} autoFocus>
              <option value="">— Elige el motivo —</option>
              {MOTIVOS_HORAS.map(m => <option key={m} value={m}>{m}</option>)}
            </select>
          </label>
          {(pide.pideAviso || otro || motivo) && (
            <label className="campo">{pide.pideAviso || otro ? 'Explica (obligatorio)' : 'Comentario (opcional)'}
              <textarea rows={3} value={mensaje} onChange={ev => setMensaje(ev.target.value)} maxLength={600}
                placeholder="Ej. El cliente pidió una segunda revisión del modelo; calculo 6 h más" />
            </label>
          )}
          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 12 }}>
            <button className="btn btn-outline" onClick={() => cerrar(false)}>Cancelar</button>
            <button className="btn btn-primary" onClick={enviar} disabled={enviando}>{enviando ? 'Guardando…' : pide.pideAviso ? 'Avisar y registrar' : 'Guardar y registrar'}</button>
          </div>
        </div>
      </div>
    </div>
  )
}
