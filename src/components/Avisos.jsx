import { useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { cargarAvisos } from '../lib/ausencias'
import { TEMPORADAS } from '../lib/checador'
import { motivos } from '../lib/cumplimiento'
import { anunciosNoLeidos } from '../lib/anuncios'

/** Campana de avisos en la barra de arriba: Winter / Summer break por elegir, solicitudes que me toca aprobar como jefe directo y, para RH, las que están en curso. */
export default function Avisos({ email }) {
  const [avisos, setAvisos] = useState(null)
  const [abierto, setAbierto] = useState(false)
  const [anuncios, setAnuncios] = useState([])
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
    // Anuncios sin leer (la bandeja vive en /anuncios; aquí solo se avisa)
    const cargarAnuncios = () => anunciosNoLeidos(correo).then(a => vivo && setAnuncios(a)).catch(() => {})
    cargarAnuncios()
    const j = setInterval(cargarAnuncios, 5 * 60000)
    window.addEventListener('bea:avisos', cargar)
    window.addEventListener('bea:anuncios', cargarAnuncios)
    return () => { vivo = false; clearInterval(i); clearInterval(j); window.removeEventListener('bea:avisos', cargar); window.removeEventListener('bea:anuncios', cargarAnuncios) }
  }, [correo, pathname, search])
  useEffect(() => {
    if (!abierto) return
    const fuera = e => { if (caja.current && !caja.current.contains(e.target)) setAbierto(false) }
    document.addEventListener('mousedown', fuera)
    return () => document.removeEventListener('mousedown', fuera)
  }, [abierto])

  const items = []
  // Incumplimiento del día hábil anterior: en rojo, primero
  const cu = avisos?.cumplimiento
  if (cu?.mio) items.push({ k: 'cumpli-mio', rojo: true, txt: <>El <b>{cu.texto}</b> no cumpliste: {motivos(cu.mio).join(' · ')}. Tu jefe ya está enterado.</>, ir: '/checador?tab=cumplimiento' })
  const nc = avisos?.noCobrado
  if (nc?.mios) items.push({ k: 'nocobrado-mio', rojo: true, txt: <><b>{nc.mios}</b> {nc.mios === 1 ? 'concepto que proyectaste no se cobró' : 'conceptos que proyectaste no se cobraron'}: justifica por qué</>, ir: '/proyecciones?tab=nocobrado' })
  if (nc?.equipo) items.push({ k: 'nocobrado-equipo', rojo: nc.equipoSinJustificar > 0, txt: <><b>{nc.equipo}</b> {nc.equipo === 1 ? 'concepto proyectado por tu equipo no se cobró' : 'conceptos proyectados por tu equipo no se cobraron'}{nc.equipoSinJustificar ? ` (${nc.equipoSinJustificar} sin justificar)` : ''}</>, ir: '/proyecciones?tab=nocobrado' })
  if (cu?.equipo?.length) items.push({ k: 'cumpli-equipo', rojo: true, txt: <><b>{cu.equipo.length}</b> de tu equipo no {cu.equipo.length === 1 ? 'cumplió' : 'cumplieron'} el {cu.texto}: {cu.equipo.map(r => (r.nombre || r.email).split(' ')[0]).join(', ')}</>, ir: '/checador?tab=cumplimiento' })
  for (const t of avisos?.porElegir || []) {
    items.push({ k: t.clave, txt: <>{TEMPORADAS[t.tipo]?.icono} Elige tu <b>{t.nombre}</b>{t.opciones.length > 1 ? ` (${t.opciones.length} opciones)` : ''}</>, ir: '/checador?tab=ausencias' })
  }
  const irAprobar = avisos?.admin ? '/checador?tab=admin&sub=ausencias' : '/checador?tab=equipo'
  if (avisos?.porAprobar) items.push({ k: 'aprobar', txt: <><b>{avisos.porAprobar}</b> {avisos.porAprobar === 1 ? 'solicitud' : 'solicitudes'} por aprobar (ausencias o correcciones)</>, ir: irAprobar })
  if (avisos?.conJefes) items.push({ k: 'conjefes', txt: <><b>{avisos.conJefes}</b> {avisos.conJefes === 1 ? 'solicitud' : 'solicitudes'} en curso con sus jefes</>, ir: '/checador?tab=admin&sub=ausencias' })
  if (avisos?.vencidas) items.push({ k: 'vencidas', txt: <><b>{avisos.vencidas}</b> {avisos.vencidas === 1 ? 'factura vencida' : 'facturas vencidas'} sin cobrar</>, ir: '/cobranza' })
  if (avisos?.horas) items.push({ k: 'horas', txt: <><b>{avisos.horas}</b> {avisos.horas === 1 ? 'solicitud' : 'solicitudes'} de horas extra por aprobar</>, ir: '/track?tab=solicitudes' })
  if (avisos?.sobreTope) items.push({ k: 'sobretope', rojo: true, txt: <><b>{avisos.sobreTope}</b> {avisos.sobreTope === 1 ? 'aviso' : 'avisos'} de horas sobre el tope: tu equipo metió horas a conceptos sin horas</>, ir: '/track?tab=solicitudes&ver=sobretope' })
  for (const a of avisos?.alertas || []) items.push(a)
  if (avisos?.tickets) items.push({ k: 'tickets', txt: <><b>{avisos.tickets}</b> {avisos.tickets === 1 ? 'ticket' : 'tickets'} de Help Desk por atender</>, ir: '/ayuda?tab=tickets' })
  // Anuncios sin leer: los 3 más nuevos uno por uno, el resto agrupado
  for (const a of anuncios.slice(0, 3)) items.push({ k: `anuncio-${a.id}`, anuncio: true, txt: <>✉ <b>{a.de}</b>: {a.titulo}</>, ir: `/anuncios?id=${a.id}` })
  if (anuncios.length > 3) items.push({ k: 'anuncios-mas', anuncio: true, txt: <>✉ <b>{anuncios.length - 3}</b> anuncios más sin leer</>, ir: '/anuncios' })

  return (
    <div className="tb-avisos" ref={caja}>
      <button className={`tb-btn tb-redondo tb-campana${items.some(x => x.rojo) ? ' rojo' : ''}`} onClick={() => setAbierto(a => !a)} aria-expanded={abierto} aria-label={`${items.length} ${items.length === 1 ? 'aviso' : 'avisos'}`} title="Avisos">
        <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M10 5a2 2 0 1 1 4 0a7 7 0 0 1 4 6v3a4 4 0 0 0 2 3H4a4 4 0 0 0 2-3v-3a7 7 0 0 1 4-6M9 17v1a3 3 0 0 0 6 0v-1" /></svg>{items.length > 0 && <b className="tb-num">{items.length}</b>}
      </button>
      {abierto && (
        <div className="tb-avisos-lista" role="menu">
          {items.length === 0 && <div className="tb-avisos-vacio">Estás al día: no tienes avisos.</div>}
          {items.map(x => (
            <button key={x.k} role="menuitem" className={x.rojo ? 'rojo' : x.anuncio ? 'anuncio' : undefined} onClick={() => { setAbierto(false); navigate(x.ir) }}>{x.txt}<span className="ir">›</span></button>
          ))}
          <button role="menuitem" className="tb-avisos-pie" onClick={() => { setAbierto(false); navigate('/anuncios') }}>✉ Bandeja de anuncios · redactar<span className="ir">›</span></button>
        </div>
      )}
    </div>
  )
}
