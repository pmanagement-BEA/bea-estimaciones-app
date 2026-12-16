// Pestañas de Indicadores: el reporte del mes, los indicadores de cada persona, cobranza, comercial y finanzas.
// Finanzas solo aparece para quien tiene permiso de costos (ve_costos).
import { useEffect, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { puedeVerCostos } from '../lib/finanzas'

const PESTANAS = [['/indicadores', 'Del mes'], ['/indicadores/individuales', 'Individuales'], ['/indicadores/horas', 'Horas por concepto'], ['/cobranza', 'Cobranza'], ['/comercial', 'Comercial']]
let costosGuardado = null

export default function PestanasIndicadores() {
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const [costos, setCostos] = useState(costosGuardado)
  useEffect(() => { if (costosGuardado == null) puedeVerCostos().then(r => { costosGuardado = !!r.ve; setCostos(costosGuardado) }).catch(() => {}) }, [])
  const lista = costos ? [...PESTANAS, ['/finanzas', 'Finanzas']] : PESTANAS
  return (
    <div className="tabs no-print" role="tablist">
      {lista.map(([ruta, t]) => (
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
