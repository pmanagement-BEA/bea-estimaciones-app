import { useState } from 'react'

/**
 * Aviso de privacidad del checador: se muestra una vez (por versión). La persona acepta y decide si comparte su
 * ubicación al checar. Sin ubicación también puede checar: nunca se bloquea.
 */
export default function AvisoChecador({ onAceptar, onCerrar }) {
  const [ubicacion, setUbicacion] = useState(true)
  const [guardando, setGuardando] = useState(false)
  async function aceptar() {
    setGuardando(true)
    await onAceptar(ubicacion)
    setGuardando(false)
  }
  return (
    <div className="modal-overlay show" onClick={e => e.target === e.currentTarget && onCerrar()}>
      <div className="modal-rh aviso-chk-privacidad" role="dialog" aria-label="Aviso de privacidad del checador">
        <header><h2>Antes de checar</h2><button className="cerrar" onClick={onCerrar} aria-label="Cerrar">✕</button></header>
        <div className="cuerpo">
          <p>La Ley Federal del Trabajo pide que BEA lleve un <b>registro electrónico de la jornada</b> de cada persona (art. 132, fr. XXXIV). Por eso, cada vez que checas se guarda:</p>
          <ul>
            <li><b>La hora exacta</b>, tomada del servidor (no de tu equipo).</li>
            <li><b>El dispositivo</b> desde el que checas (navegador y sistema).</li>
            <li><b>Tu ubicación en ese momento</b>, solo si la permites. No se rastrea nada fuera de la checada.</li>
          </ul>
          <p>Lo ven <b>tú, tu jefe directo y RH</b>. El registro no se puede borrar ni cambiar: si algo quedó mal, pides una corrección y la aprueba tu jefe; lo original se conserva.</p>
          <label className="chk ubic-chk"><input type="checkbox" checked={ubicacion} onChange={e => setUbicacion(e.target.checked)} /> Compartir mi ubicación al checar (el navegador te lo va a pedir)</label>
          <p className="ayuda">Puedes checar aunque no compartas tu ubicación. Si cambias de opinión, avísale a RH.</p>
        </div>
        <footer>
          <button className="btn btn-outline btn-sm" onClick={onCerrar} disabled={guardando}>Ahora no</button>
          <button className="btn btn-primary btn-sm" onClick={aceptar} disabled={guardando}>{guardando ? 'Guardando…' : 'Entendido, checar'}</button>
        </footer>
      </div>
    </div>
  )
}
