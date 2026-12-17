import { useNavigate } from 'react-router-dom'
import { useAuth } from '../hooks/useAuth'
import { useVeDesempeno } from '../hooks/useVeDesempeno'
import { useSecciones, ve } from '../hooks/useSecciones'
import { SECCIONES, GRUPOS } from '../lib/secciones'

// Saludo según la hora de Monterrey.
function saludo() {
  const h = Number(new Date().toLocaleString('en-US', { timeZone: 'America/Monterrey', hour: 'numeric', hour12: false }))
  return h < 12 ? 'Buenos días' : h < 19 ? 'Buenas tardes' : 'Buenas noches'
}

function fechaHoy() {
  const s = new Date().toLocaleDateString('es-MX', { timeZone: 'America/Monterrey', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
  return s.charAt(0).toUpperCase() + s.slice(1)
}

/** Inicio corporativo: saludo grande sobre negro y las secciones en columnas por grupo, con líneas finas. */
export default function Inicio() {
  const navigate = useNavigate()
  const { profile } = useAuth()
  const veDesempeno = useVeDesempeno(profile?.email)
  const secciones = useSecciones(profile?.email?.toLowerCase())
  // ¿La ve? true / false / null (aún no se sabe: se deja su lugar sin mostrarla). Sin la migración, como antes.
  const veSec = s => (secciones === 'todas' && s.soloDesempeno ? veDesempeno : ve(secciones, s.ruta.slice(1)))
  const nombre = (profile?.nombre || '').trim().split(/\s+/)[0]
  const grupos = GRUPOS.map(g => ({ ...g, items: SECCIONES.filter(s => s.grupo === g.id && veSec(s) !== false) })).filter(g => g.items.length)

  return (
    <div className="inicio">
      <section className="inicio-hero">
        <div className="inicio-marca">BEApp<i>.</i> <span>Bioconstrucción y Energía Alternativa</span></div>
        <h1>{saludo()}{nombre ? `, ${nombre}` : ''}<i>.</i></h1>
        <p>{fechaHoy()}</p>
      </section>
      <nav className="inicio-grupos" aria-label="Secciones de BEApp" style={{ '--cols': grupos.length }}>
        {grupos.map(g => (
          <div key={g.id} className="inicio-grupo">
            <div className="inicio-grupo-t">{g.nombre}</div>
            {g.items.map(s => {
              const pendiente = veSec(s) == null
              return (
                <a key={s.ruta} href={`${import.meta.env.BASE_URL.replace(/\/$/, '')}${s.ruta}`} className={`inicio-fila${pendiente ? ' pendiente' : ''}`} aria-hidden={pendiente || undefined} tabIndex={pendiente ? -1 : undefined}
                  onClick={e => { if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return; e.preventDefault(); navigate(s.ruta) }}>
                  <svg className="inicio-ico" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={s.icono} /></svg>
                  <span className="inicio-txt"><b>{s.nombre}</b><small>{s.desc}</small></span>
                  <span className="inicio-flecha" aria-hidden="true">→</span>
                </a>
              )
            })}
          </div>
        ))}
      </nav>
    </div>
  )
}
