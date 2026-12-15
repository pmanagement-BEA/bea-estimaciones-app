import { useNavigate } from 'react-router-dom'
import { useAuth } from '../hooks/useAuth'
import { useVeDesempeno } from '../hooks/useVeDesempeno'
import { useSecciones, ve } from '../hooks/useSecciones'
import { SECCIONES } from '../lib/secciones'

/** Inicio: una tarjeta por sección (ícono, nombre y descripción), en el color de su grupo. */
export default function Inicio() {
  const navigate = useNavigate()
  const { profile } = useAuth()
  const veDesempeno = useVeDesempeno(profile?.email)
  const secciones = useSecciones(profile?.email?.toLowerCase())
  // ¿La ve? true / false / null (aún no se sabe: se deja su lugar sin mostrarla). Sin la migración, como antes.
  const veSec = s => (secciones === 'todas' && s.soloDesempeno ? veDesempeno : ve(secciones, s.ruta.slice(1)))
  const visibles = SECCIONES.filter(s => veSec(s) !== false)

  return (
    <div className="inicio">
      <div className="inicio-fondo" aria-hidden="true">
        {[1, 2, 3, 4].map(n => <span key={n} className={`capa c${n}`} />)}
      </div>
      <div className="inicio-cab">
        <h1>¿Qué quieres abrir?</h1>
        <p>Elige una herramienta para empezar.</p>
      </div>
      <nav className="inicio-grid" aria-label="Secciones de BEApp">
        {visibles.map(s => (
          <a key={s.ruta} href={`${import.meta.env.BASE_URL.replace(/\/$/, '')}${s.ruta}`} className={`inicio-tarjeta ${s.grupo} s${s.ruta.replace('/', '-')}${veSec(s) == null ? ' pendiente' : ''}`} aria-hidden={veSec(s) == null ? true : undefined} tabIndex={veSec(s) == null ? -1 : undefined}
            onClick={e => { if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return; e.preventDefault(); navigate(s.ruta) }}>
            <span className="inicio-icono">
              <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={s.icono} /></svg>
            </span>
            <span className="inicio-nombre">{s.nombre}</span>
            <span className="inicio-desc">{s.desc}</span>
          </a>
        ))}
      </nav>
    </div>
  )
}
