import { useEffect, useState } from 'react'
import { anunciosSinLeer } from '../lib/anuncios'
import { aplicarTema, temaGuardado } from '../lib/tema'
import { useLocation, useNavigate } from 'react-router-dom'
import { seccionDe } from '../lib/secciones'
import Avisos from './Avisos'

// Barra de arriba sencilla: marca (lleva al Inicio), sección actual, botón de Inicio, tema y usuario.
// Las secciones se abren desde el Inicio (tarjetas).
const Icono = ({ d, size = 16 }) => (
  <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
)
const ICONO_INICIO = 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z'
const ICONO_SALIR = 'M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 16l4-4-4-4M14 12H4'

export default function TopBar({ profile, onSignOut }) {
  const [tema, setTema] = useState(temaGuardado())
  const cambiarTema = () => { const t = tema === 'dark' ? 'light' : 'dark'; aplicarTema(t); setTema(t) }
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const ruta = pathname || '/'
  const enInicio = ruta === '/'
  const seccion = enInicio ? null : seccionDe(ruta)
  // Anuncios sin leer (sobre junto a la campana)
  const correo = (profile?.email || '').toLowerCase()
  const [sinLeer, setSinLeer] = useState(0)
  useEffect(() => {
    if (!correo) return
    let vivo = true
    const contar = () => anunciosSinLeer(correo).then(n => vivo && setSinLeer(n)).catch(() => {})
    contar()
    const i = setInterval(contar, 5 * 60000)
    window.addEventListener('bea:anuncios', contar)
    return () => { vivo = false; clearInterval(i); window.removeEventListener('bea:anuncios', contar) }
  }, [correo, ruta])
  const iniciales = (profile?.nombre || profile?.email || '?').split(/\s+/).filter(Boolean).slice(0, 2).map(x => x[0]).join('').toUpperCase()
  return (
    <header className="topbar tb">
      <button className="tb-marca" onClick={() => navigate('/')} aria-label="Ir al inicio de BEApp">
        <img className="tb-logo tb-logo-claro" src={`${import.meta.env.BASE_URL}beapp_logo.png`} alt="BEApp · Bioconstrucción y Energía Alternativa" />
        <img className="tb-logo tb-logo-oscuro" src={`${import.meta.env.BASE_URL}beapp_logo_blanco.png`} alt="BEApp · Bioconstrucción y Energía Alternativa" />
      </button>
      {seccion && (
        <span className="tb-seccion" aria-current="page"><Icono d={seccion.icono} />{seccion.nombre}</span>
      )}
      <span className="tb-espacio" />
      {!enInicio && (
        <button className="tb-btn tb-inicio" onClick={() => navigate('/')} title="Inicio" aria-label="Ir al inicio">
          <Icono d={ICONO_INICIO} /><span>Inicio</span>
        </button>
      )}
      {profile?.email && (
        <button className={`tb-btn tb-redondo tb-campana tb-sobre${ruta === '/anuncios' ? ' activo' : ''}`} onClick={() => navigate('/anuncios')} title="Anuncios" aria-label={sinLeer ? `Anuncios: ${sinLeer} sin leer` : 'Anuncios'}>
          ✉{sinLeer > 0 && <b className="tb-num">{sinLeer}</b>}
        </button>
      )}
      {profile?.email && <Avisos email={profile.email} />}
      <button className={`tb-btn tb-ayuda${ruta === '/ayuda' ? ' activo' : ''}`} onClick={() => navigate('/ayuda')} title="Manual y Help Desk" aria-label="Abrir Ayuda: manual y Help Desk">AYUDA</button>
      <button className="tb-btn tb-redondo" onClick={cambiarTema} title={tema === 'dark' ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'} aria-label={tema === 'dark' ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'}>{tema === 'dark' ? '☀' : '☾'}</button>
      {profile && (
        <span className="tb-usuario" title={profile.email}>
          <span className="tb-avatar">{iniciales}</span>
          <span className="tb-datos"><span className="tb-nombre">{profile.nombre || profile.email}</span><span className="tb-rol">{profile.role}</span></span>
        </span>
      )}
      <button className="tb-btn" onClick={onSignOut} title="Cerrar sesión"><Icono d={ICONO_SALIR} /><span className="tb-ocultable">Salir</span></button>
    </header>
  )
}
