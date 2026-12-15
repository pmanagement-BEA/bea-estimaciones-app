import { useEffect, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../hooks/useAuth'
import { useVeDesempeno } from '../hooks/useVeDesempeno'
import { useSecciones, ve } from '../hooks/useSecciones'
import { SECCIONES, GRUPOS } from '../lib/secciones'

/** Barra lateral para saltar entre secciones sin volver al Inicio. Se puede plegar (solo íconos). En el Inicio no sale. */
export default function BarraLateral() {
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const { profile } = useAuth()
  const ruta = pathname || '/'
  const veDesempeno = useVeDesempeno(profile?.email)
  const secciones = useSecciones(profile?.email?.toLowerCase())
  // ¿La ve? true / false / null (aún no se sabe: se deja su lugar sin mostrarla). Sin la migración, como antes.
  const veSec = s => (secciones === 'todas' && s.soloDesempeno ? veDesempeno : ve(secciones, s.ruta.slice(1)))
  const [plegada, setPlegada] = useState(() => { try { return localStorage.getItem('bea_barra_plegada') === '1' } catch { return false } })
  useEffect(() => { try { localStorage.setItem('bea_barra_plegada', plegada ? '1' : '0') } catch { /* sin almacenamiento */ } }, [plegada])
  if (ruta === '/' || ruta.startsWith('/login')) return null
  const visibles = SECCIONES.filter(s => veSec(s) !== false)

  return (
    <aside className={`barra-lat no-print${plegada ? ' plegada' : ''}`} aria-label="Secciones">
      <button className="bl-plegar" onClick={() => setPlegada(!plegada)} aria-label={plegada ? 'Mostrar nombres de las secciones' : 'Plegar la barra'} title={plegada ? 'Mostrar nombres' : 'Plegar'}>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={plegada ? 'M9 6l6 6-6 6' : 'M15 6l-6 6 6 6'} /></svg>
      </button>
      <nav>
        {GRUPOS.map(g => {
          const items = visibles.filter(s => s.grupo === g.id)
          if (!items.length) return null
          return (
            <div key={g.id} className={`bl-grupo ${g.id}`}>
              <div className="bl-titulo">{g.nombre}</div>
              {items.map(s => {
                const activa = s.activa(ruta)
                return (
                  <a key={s.ruta} href={`${import.meta.env.BASE_URL.replace(/\/$/, '')}${s.ruta}`} className={`bl-item${activa ? ' activa' : ''}${veSec(s) == null ? ' pendiente' : ''}`} aria-hidden={veSec(s) == null ? true : undefined} tabIndex={veSec(s) == null ? -1 : undefined} aria-current={activa ? 'page' : undefined} title={s.nombre}
                    onClick={e => { if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return; e.preventDefault(); navigate(s.ruta) }}>
                    <span className="bl-icono"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={s.icono} /></svg></span>
                    <span className="bl-nombre">{s.nombre}</span>
                  </a>
                )
              })}
            </div>
          )
        })}
      </nav>
    </aside>
  )
}
