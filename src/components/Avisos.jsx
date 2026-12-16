import { useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { cargarAvisos } from '../lib/ausencias'
import { TEMPORADAS } from '../lib/checador'

/** Campana de avisos en la barra de arriba: Winter / Summer break por elegir, solicitudes que me toca aprobar como jefe directo y, para RH, las que están en curso. */
export default function Avisos({ email }) {
  const [avisos, setAvisos] = useState(null)
  const [abierto, setAbierto] = useState(false)
  const navigate = useNavigate()
  const { pathname, search } = useLocation()
  const caja = useRef(null)
  const correo = (email || '').toLowerCase()

  useEffect(() => {
    if (!correo) return
    let vivo = true
    const cargar = () => cargarAvisos(correo).then(a => vivo && setAvisos(a)).catch(() => {})
    cargar()
    const i = setInterval(cargar, 5 * 60000)
    window.addEventListener('bea:avisos', cargar)
    return () => { vivo = false; clearInterval(i); window.removeEventListener('bea:avisos', cargar) }
  }, [correo, pathname, search])
  useEffect(() => {
    if (!abierto) return
    const fuera = e => { if (caja.current && !caja.current.contains(e.target)) setAbierto(false) }
    document.addEventListener('mousedown', fuera)
    return () => document.removeEventListener('mousedown', fuera)
  }, [abierto])

  const items = []
  for (const t of avisos?.porElegir || []) {
    items.push({ k: t.clave, txt: <>{TEMPORADAS[t.tipo]?.icono} Elige tu <b>{t.nombre}</b>{t.opciones.length > 1 ? ` (${t.opciones.length} opciones)` : ''}</>, ir: '/checador?tab=ausencias' })
  }
  const irAprobar = avisos?.admin ? '/checador?tab=admin&sub=ausencias' : '/checador?tab=equipo'
  if (avisos?.porAprobar) items.push({ k: 'aprobar', txt: <><b>{avisos.porAprobar}</b> {avisos.porAprobar === 1 ? 'solicitud' : 'solicitudes'} por aprobar (ausencias o correcciones)</>, ir: irAprobar })
  if (avisos?.conJefes) items.push({ k: 'conjefes', txt: <><b>{avisos.conJefes}</b> {avisos.conJefes === 1 ? 'solicitud' : 'solicitudes'} en curso con sus jefes</>, ir: '/checador?tab=admin&sub=ausencias' })
  if (avisos?.vencidas) items.push({ k: 'vencidas', txt: <><b>{avisos.vencidas}</b> {avisos.vencidas === 1 ? 'factura vencida' : 'facturas vencidas'} sin cobrar</>, ir: '/cobranza' })
  if (avisos?.horas) items.push({ k: 'horas', txt: <><b>{avisos.horas}</b> {avisos.horas === 1 ? 'solicitud' : 'solicitudes'} de horas extra por aprobar</>, ir: '/track?tab=solicitudes' })
  if (avisos?.tickets) items.push({ k: 'tickets', txt: <><b>{avisos.tickets}</b> {avisos.tickets === 1 ? 'ticket' : 'tickets'} de Help Desk por atender</>, ir: '/ayuda?tab=tickets' })
  if (!items.length) return null

  return (
    <div className="tb-avisos" ref={caja}>
      <button className="tb-btn tb-redondo tb-campana" onClick={() => setAbierto(a => !a)} aria-expanded={abierto} aria-label={`${items.length} ${items.length === 1 ? 'aviso' : 'avisos'}`} title="Avisos">
        🔔<b className="tb-num">{items.length}</b>
      </button>
      {abierto && (
        <div className="tb-avisos-lista" role="menu">
          {items.map(x => (
            <button key={x.k} role="menuitem" onClick={() => { setAbierto(false); navigate(x.ir) }}>{x.txt}<span className="ir">›</span></button>
          ))}
        </div>
      )}
    </div>
  )
}
