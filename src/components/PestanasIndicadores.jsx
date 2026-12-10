// Pestañas de Indicadores: el reporte del mes y los indicadores de cada persona, en una sola sección.
import { useLocation, useNavigate } from 'react-router-dom'

const PESTANAS = [['/indicadores', 'Del mes'], ['/indicadores/individuales', 'Individuales']]

export default function PestanasIndicadores() {
  const { pathname } = useLocation()
  const navigate = useNavigate()
  return (
    <div className="tabs no-print" role="tablist">
      {PESTANAS.map(([ruta, t]) => (
        <div key={ruta} className={`tab${pathname === ruta ? ' active' : ''}`} role="tab" aria-selected={pathname === ruta} tabIndex={0}
          onClick={() => navigate(ruta)} onKeyDown={e => e.key === 'Enter' && navigate(ruta)}>{t}</div>
      ))}
    </div>
  )
}

/** Vuelve a cargar cada 5 minutos mientras la página está a la vista y nadie está escribiendo. */
export function cadaCincoMinutos(cargar) {
  const t = setInterval(() => {
    const el = document.activeElement
    const escribiendo = el && ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName)
    if (document.visibilityState === 'visible' && !escribiendo) cargar(true)
  }, 5 * 60 * 1000)
  return () => clearInterval(t)
}
