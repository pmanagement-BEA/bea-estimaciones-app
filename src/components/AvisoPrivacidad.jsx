import { useEffect, useState } from 'react'
import { avisoVigente, yaAcepte, aceptarAviso } from '../lib/rh'
import { toast } from './Toast'

/**
 * Aviso de privacidad del personal (nueva LFPDPPP 2025 y disposiciones STPS del registro de jornada).
 * Cuando RH publica una versión, cada persona la lee y la acepta una vez; queda registrado quién y cuándo.
 */
export default function AvisoPrivacidad({ email, onSalir }) {
  const [aviso, setAviso] = useState(null)
  const [enviando, setEnviando] = useState(false)
  useEffect(() => {
    if (!email) return
    let vivo = true
    avisoVigente().then(async a => { if (vivo && a && !(await yaAcepte(a.version, email))) setAviso(a) }).catch(() => {})
    return () => { vivo = false }
  }, [email])
  if (!aviso) return null
  async function aceptar() {
    setEnviando(true)
    try { await aceptarAviso(aviso.version); setAviso(null); toast('Aviso de privacidad aceptado ✓') } catch (e) { toast(e.message, true) }
    setEnviando(false)
  }
  return (
    <div className="modal-overlay show" role="presentation" style={{ zIndex: 120 }}>
      <div className="modal-rh aviso-priv" role="alertdialog" aria-modal="true" aria-labelledby="titulo-aviso-priv">
        <header><h2 id="titulo-aviso-priv">{aviso.titulo}</h2></header>
        <div className="cuerpo">
          <div className="aviso-priv-texto">{aviso.texto}</div>
          <div className="muted" style={{ fontSize: 12, margin: '10px 0' }}>Versión {aviso.version} · publicada el {new Date(aviso.publicado_en).toLocaleDateString('es-MX', { day: 'numeric', month: 'long', year: 'numeric' })}</div>
          <div style={{ display: 'flex', gap: 8, justifyContent: 'space-between', alignItems: 'center' }}>
            <button className="link" onClick={onSalir}>Cerrar sesión</button>
            <button className="btn btn-primary" onClick={aceptar} disabled={enviando}>{enviando ? 'Guardando…' : 'Leí el aviso y lo acepto'}</button>
          </div>
        </div>
      </div>
    </div>
  )
}
