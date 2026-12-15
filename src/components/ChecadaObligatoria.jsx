import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { toast } from './Toast'
import {
  cargarChecadas, resumenDia, diaIso, tipoDia, abierta, hora, textoHoras, HORARIO, ZONA,
  cargarConsentimiento, guardarConsentimiento, checarAhora,
} from '../lib/checador'
import { esDireccionGeneral } from '../lib/directorio'

const H = 3600000
const minutosAhora = () => { const [h, m] = new Intl.DateTimeFormat('en-GB', { timeZone: ZONA, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date()).split(':').map(Number); return h * 60 + m }
const minutos = hm => { const [h, m] = hm.split(':').map(Number); return h * 60 + m }
const DESDE = 6 * 60                  // desde las 6:00
const HASTA = minutos(HORARIO.fin)    // hasta la hora de salida

/**
 * ¿Le toca checar ahora? Día laborable (sin fin de semana, festivo de ley ni de BEA), sin ausencia aprobada,
 * dentro del horario, sin franja abierta y sin haber completado sus horas de hoy.
 */
async function leTocaChecar(email) {
  const hoy = diaIso()
  const min = minutosAhora()
  if (min < DESDE || min >= HASTA) return { toca: false }
  if (tipoDia(hoy) !== 'laborable') return { toca: false }
  // Dirección General no está obligada a checar para usar la app
  const yo = await supabase.from('directorio').select('puesto').eq('email', email).maybeSingle()
  if (esDireccionGeneral(yo.data?.puesto)) return { toca: false }
  const bea = await supabase.from('calendario_bea').select('tipo').eq('fecha', hoy).maybeSingle()
  if (bea.data?.tipo === 'festivo') return { toca: false }
  const d = await cargarChecadas({ desde: hoy, hasta: hoy, email })
  const dia = resumenDia(hoy, d.checadas, d.ediciones, Date.now(), d.ausencias)
  if (dia.ausencia) return { toca: false }
  if (dia.franjas.some(abierta)) return { toca: false }
  if (dia.ms >= HORARIO.horas * H) return { toca: false }
  return { toca: true, dia }
}

/**
 * Ventana que no se puede cerrar: al entrar a la BEApp en horario laboral, hay que checar la entrada.
 * Si el checador ya está corriendo, no aparece. Se vuelve a revisar cada minuto y al regresar a la pestaña.
 */
export default function ChecadaObligatoria({ email, onSalir }) {
  const [estado, setEstado] = useState(null)        // { toca, dia }
  const [aviso, setAviso] = useState(undefined)     // aviso de privacidad aceptado
  const [ubicacion, setUbicacion] = useState(true)
  const [checando, setChecando] = useState(false)

  useEffect(() => {
    if (!email) return
    let vivo = true
    const revisar = () => leTocaChecar(email).then(x => vivo && setEstado(x)).catch(() => vivo && setEstado({ toca: false }))
    revisar()
    cargarConsentimiento(email).then(a => vivo && setAviso(a))
    const i = setInterval(revisar, 60000)
    const alVolver = () => document.visibilityState === 'visible' && revisar()
    document.addEventListener('visibilitychange', alVolver)
    window.addEventListener('bea:checada', revisar)
    return () => { vivo = false; clearInterval(i); document.removeEventListener('visibilitychange', alVolver); window.removeEventListener('bea:checada', revisar) }
  }, [email])

  useEffect(() => {
    if (!estado?.toca) return
    const sinEscape = e => { if (e.key === 'Escape') e.stopPropagation() }
    document.addEventListener('keydown', sinEscape, true)
    return () => document.removeEventListener('keydown', sinEscape, true)
  }, [estado?.toca])

  if (!estado?.toca || aviso === undefined) return null

  async function checar() {
    setChecando(true)
    try {
      let conUbic = !!aviso?.ubicacion
      if (!aviso) { await guardarConsentimiento(email, ubicacion); conUbic = ubicacion; setAviso({ ubicacion }) }
      const { checada, conUbicacion } = await checarAhora({ ubicacion: conUbic })
      toast(`Entrada a las ${hora(checada?.entrada || new Date())} ✓${conUbic && !conUbicacion ? ' (sin ubicación: el navegador no la dio)' : ''}`)
      setEstado({ toca: false })
      window.dispatchEvent(new Event('bea:checada'))
    } catch (e) { toast('No se pudo checar: ' + e.message, true) }
    setChecando(false)
  }

  const yaChecoHoy = estado.dia?.franjas.length > 0
  return (
    <div className="modal-overlay show checada-obligatoria" role="presentation">
      <div className="modal-rh obligatoria" role="alertdialog" aria-modal="true" aria-labelledby="titulo-checada">
        <div className="cuerpo">
          <div className="icono-checada">⏱</div>
          <h2 id="titulo-checada">{yaChecoHoy ? '¿De regreso? Checa tu entrada' : 'Checa tu entrada para empezar'}</h2>
          <p className="sub">
            {yaChecoHoy
              ? <>Hoy llevas {textoHoras(estado.dia.ms)}. Para seguir usando la BEApp, vuelve a checar.</>
              : <>Tu horario es {HORARIO.bloques}. Para usar la BEApp primero registra tu entrada.</>}
          </p>
          {!aviso && (
            <div className="aviso-corto">
              Por ley (LFT art. 132, fr. XXXIV) se guarda la hora del servidor y tu dispositivo; lo ven tú, tu jefe directo y RH, y no se puede borrar.
              <label className="chk ubic-chk"><input type="checkbox" checked={ubicacion} onChange={e => setUbicacion(e.target.checked)} /> Compartir mi ubicación al checar</label>
            </div>
          )}
          <button className="btn-checar entrada grande" onClick={checar} disabled={checando}>
            <span className="punto" />{checando ? 'Checando…' : 'Checar entrada'}
          </button>
          <button className="link salir-obligatoria" onClick={onSalir}>No voy a trabajar ahora · cerrar sesión</button>
        </div>
      </div>
    </div>
  )
}
