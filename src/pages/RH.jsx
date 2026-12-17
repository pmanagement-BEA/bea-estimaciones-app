import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useAuth } from '../hooks/useAuth'
import { supabase } from '../lib/supabase'
import { setCalendarioBea, setMotivosAusencia } from '../lib/checador'
import { cargarMotivos, cargarGente } from '../lib/ausencias'
import { AdminChecador, CalendarioBea } from './Checador'
import AdminAusencias from '../components/rh/AdminAusencias'
import ReporteChecador from '../components/ReporteChecador'
import BaulChecador from '../components/BaulChecador'
import HorasExtraRH from '../components/HorasExtraRH'
import CumplimientoLegal from '../components/CumplimientoLegal'

// RH (bajo Tiempo): solo coordinadores, Dirección General y RH (regla en la base: public.puede_ver_rh y la sección 'rh').
// Aquí vive lo que antes estaba como administración dentro del Checador, más el cumplimiento legal del registro de jornada.
const PESTANAS = [
  ['legal', 'Cumplimiento legal'],
  ['presencia', 'Presencia'],
  ['ausencias', 'Vacaciones y ausencias'],
  ['horas', 'Horas extra'],
  ['reporte', 'Reporte'],
  ['baul', 'Baúl'],
  ['calendario', 'Calendario de BEA'],
]

export default function RH() {
  const { profile } = useAuth()
  const yo = (profile?.email || '').toLowerCase()
  const [params, setParams] = useSearchParams()
  const tab = PESTANAS.some(([k]) => k === params.get('tab')) ? params.get('tab') : 'legal'
  const [gente, setGente] = useState([])
  const [calendario, setCalendario] = useState(null)
  const [motivos, setMotivos] = useState(null)
  async function cargarCalendario() {
    const { data } = await supabase.from('calendario_bea').select('*').order('fecha')
    setCalendarioBea(data || []); setCalendario(data || [])
  }
  async function recargarMotivos() {
    try { const m = await cargarMotivos(); setMotivosAusencia(m); setMotivos(m) } catch { setMotivosAusencia([]); setMotivos([]) }
  }
  useEffect(() => { cargarCalendario(); recargarMotivos(); cargarGente().then(setGente) }, [])
  const nombres = useMemo(() => Object.fromEntries(gente.map(d => [d.email, d.nombre])), [gente])
  const personas = useMemo(() => gente.filter(g => g.activo !== false).sort((a, b) => (a.nombre || '').localeCompare(b.nombre || '', 'es')), [gente])
  const listo = calendario && motivos

  let contenido = <div className="spinner" />
  if (listo) {
    if (tab === 'legal') contenido = <CumplimientoLegal yo={yo} gente={gente} />
    else if (tab === 'presencia') contenido = <AdminChecador key={calendario.length} yo={yo} />
    else if (tab === 'ausencias') contenido = <AdminAusencias yo={yo} motivos={motivos} recargarMotivos={recargarMotivos} nombres={nombres} personas={personas} gente={gente} />
    else if (tab === 'horas') contenido = <HorasExtraRH />
    else if (tab === 'reporte') contenido = <ReporteChecador />
    else if (tab === 'baul') contenido = <BaulChecador yo={yo} />
    else if (tab === 'calendario') contenido = <CalendarioBea dias={calendario} alCambiar={cargarCalendario} />
  }
  return (
    <div className="main">
      <div className="cab-checador">
        <h1 className="page-title">RH<span className="accent">.</span></h1>
        <nav className="tabs-chk" role="tablist">
          {PESTANAS.map(([k, t]) => <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'activa' : ''} onClick={() => setParams({ tab: k }, { replace: true })}>{t}</button>)}
        </nav>
      </div>
      {contenido}
    </div>
  )
}
