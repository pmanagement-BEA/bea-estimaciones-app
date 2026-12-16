import { useSearchParams } from 'react-router-dom'
import { useAuth } from '../hooks/useAuth'
import { useSecciones, ve } from '../hooks/useSecciones'
import Manual from './Manual'
import HelpDesk from './HelpDesk'
import BotAyuda from '../components/BotAyuda'

// Ayuda: el Manual (cómo usar la app) y el Help Desk (pedir ayuda a una persona) en un solo lugar.
// Se entra desde el botón AYUDA de la barra superior; ya no es una sección del menú.
const PESTANAS = [['bot', 'Pregúntale a BEApp', 'respuestas al instante'], ['manual', 'Manual', 'cómo usar la app y videos'], ['tickets', 'Help Desk', 'pide ayuda a sistemas, RH o administración']]

export default function Ayuda() {
  const { profile } = useAuth()
  const secs = useSecciones(profile?.email?.toLowerCase())
  const [params, setParams] = useSearchParams()
  const visibles = PESTANAS.filter(([k]) => k !== 'manual' || ve(secs, 'manual') !== false)
  const tab = visibles.some(([k]) => k === params.get('tab')) ? params.get('tab') : visibles[0][0]
  return (
    <div className="main">
      <h1 className="page-title">Ayuda<span className="accent">.</span></h1>
      <div className="tabs no-print" role="tablist" style={{ marginBottom: 20 }}>
        {visibles.map(([k, t, d]) => (
          <div key={k} className={`tab${tab === k ? ' active' : ''}`} role="tab" aria-selected={tab === k} tabIndex={0}
            onClick={() => setParams({ tab: k }, { replace: true })} onKeyDown={e => (e.key === 'Enter' || e.key === ' ') && setParams({ tab: k }, { replace: true })}>
            {t} <span className="muted" style={{ fontWeight: 400, fontSize: 12 }}>· {d}</span>
          </div>
        ))}
      </div>
      {tab === 'bot' ? <BotAyuda /> : tab === 'manual' ? <Manual embebido /> : <HelpDesk embebido />}
    </div>
  )
}
