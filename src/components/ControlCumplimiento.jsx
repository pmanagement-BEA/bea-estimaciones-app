import { useEffect, useMemo, useState } from 'react'
import { cargarCumplimiento, fallo, fmtMin, motivos } from '../lib/cumplimiento'
import { rangoDelMes, textoDia } from '../lib/checador'

const mesActual = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Monterrey' }).slice(0, 7)
const textoMes = m => { const s = new Date(`${m}-15T12:00:00`).toLocaleDateString('es-MX', { month: 'long', year: 'numeric' }); return s[0].toUpperCase() + s.slice(1) }
const moverMes = (m, n) => { const d = new Date(`${m}-15T12:00:00`); d.setMonth(d.getMonth() + n); return d.toISOString().slice(0, 7) }

/**
 * Control de cumplimiento: por persona y día hábil, checador (8 h, dos entradas, con salida) y Track (7 h 30 con
 * 15 min de Reporte diario). Cada quien ve lo suyo; su jefe, su equipo; RH y Dirección, a todos (regla en la base).
 */
export default function ControlCumplimiento({ yo }) {
  const [mes, setMes] = useState(mesActual())
  const [filas, setFilas] = useState(undefined)
  const [persona, setPersona] = useState(null)
  const [soloFallas, setSoloFallas] = useState(true)

  useEffect(() => {
    let vivo = true
    setFilas(undefined)
    const { desde, hasta } = rangoDelMes(mes)
    cargarCumplimiento(desde, hasta).then(f => vivo && setFilas(f))
    return () => { vivo = false }
  }, [mes])

  const personas = useMemo(() => {
    const m = new Map()
    for (const r of filas || []) {
      if (!m.has(r.email)) m.set(r.email, { email: r.email, nombre: r.nombre || r.email, area: r.area || '', dias: 0, ok: 0, checador: 0, track: 0, reporte: 0, filas: [] })
      const p = m.get(r.email)
      p.filas.push(r)
      if (r.ausencia) continue
      p.dias++
      if (!fallo(r)) p.ok++
      if (r.falla_checador) p.checador++
      if (r.falla_track) p.track++
      if (r.falla_reporte) p.reporte++
    }
    return [...m.values()].sort((a, b) => (a.ok / (a.dias || 1)) - (b.ok / (b.dias || 1)) || a.nombre.localeCompare(b.nombre, 'es'))
  }, [filas])

  if (filas === null) return <div className="card">Falta correr <code>supabase/migration_2026_12_cumplimiento_diario.sql</code> en Supabase.</div>
  const sel = personas.find(p => p.email === persona)
  const pct = p => (p.dias ? Math.round((p.ok / p.dias) * 100) : null)

  return (
    <div className="cump">
      <div className="flex-between" style={{ flexWrap: 'wrap', gap: 10, marginBottom: 12 }}>
        <div>
          <div className="section-title">Cumplimiento diario</div>
          <div className="muted" style={{ fontSize: 12, marginTop: 4 }}>
            Checador: 8 h con dos entradas (mañana y regreso de comida) y su salida · Track: 7 h 30 con 15 min de Reporte diario.
            Quien no cumple recibe un aviso en rojo el día hábil siguiente, y su jefe directo también.
          </div>
        </div>
        <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
          <button className="btn btn-sm btn-outline" onClick={() => setMes(moverMes(mes, -1))} aria-label="Mes anterior">‹</button>
          <strong style={{ minWidth: 130, textAlign: 'center' }}>{textoMes(mes)}</strong>
          <button className="btn btn-sm btn-outline" onClick={() => setMes(moverMes(mes, 1))} disabled={mes >= mesActual()} aria-label="Mes siguiente">›</button>
        </div>
      </div>

      {filas === undefined ? <div className="spinner" /> : personas.length === 0 ? (
        <div className="card muted">Todavía no hay días evaluados en este mes (se cuentan los días hábiles ya terminados).</div>
      ) : (
        <div className="table-wrap">
          <table className="cump-tabla">
            <thead><tr><th>Persona</th><th>Área</th><th className="num">Días</th><th className="num">Cumplió</th><th className="num">Checador</th><th className="num">Track 7:30</th><th className="num">Reporte diario</th><th></th></tr></thead>
            <tbody>
              {personas.map(p => (
                <tr key={p.email} className={persona === p.email ? 'sel' : ''}>
                  <td>{p.nombre}{p.email === yo ? ' (tú)' : ''}</td>
                  <td className="muted">{p.area}</td>
                  <td className="num">{p.dias}</td>
                  <td className={`num ${pct(p) == null ? '' : pct(p) >= 90 ? 'ok' : 'mal'}`}>{pct(p) == null ? '—' : `${pct(p)}%`}</td>
                  <td className={`num ${p.checador ? 'mal' : ''}`}>{p.checador || '—'}</td>
                  <td className={`num ${p.track ? 'mal' : ''}`}>{p.track || '—'}</td>
                  <td className={`num ${p.reporte ? 'mal' : ''}`}>{p.reporte || '—'}</td>
                  <td><button className="btn btn-xs btn-outline" onClick={() => setPersona(persona === p.email ? null : p.email)}>{persona === p.email ? 'Cerrar' : 'Ver días'}</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {sel && (
        <div className="card" style={{ marginTop: 14 }}>
          <div className="flex-between" style={{ marginBottom: 8 }}>
            <div className="section-title">{sel.nombre}</div>
            <label className="chk" style={{ fontSize: 12 }}><input type="checkbox" checked={soloFallas} onChange={e => setSoloFallas(e.target.checked)} /> Solo días que no cumplió</label>
          </div>
          <div className="table-wrap">
            <table className="cump-tabla">
              <thead><tr><th>Día</th><th className="num">Checador</th><th className="num">Entradas</th><th className="num">Track</th><th className="num">Reporte diario</th><th>Qué faltó</th></tr></thead>
              <tbody>
                {sel.filas.filter(r => !soloFallas || fallo(r)).map(r => (
                  <tr key={r.fecha}>
                    <td>{textoDia(r.fecha)}</td>
                    {r.ausencia ? <td colSpan={5} className="muted">Ausencia aprobada</td> : <>
                      <td className={`num ${r.falla_checador ? 'mal' : 'ok'}`}>{fmtMin(r.checador_min)}</td>
                      <td className={`num ${r.entradas < 2 ? 'mal' : ''}`}>{r.entradas}</td>
                      <td className={`num ${r.falla_track ? 'mal' : 'ok'}`}>{fmtMin(r.track_min)}</td>
                      <td className={`num ${r.falla_reporte ? 'mal' : 'ok'}`}>{fmtMin(r.reporte_min)}</td>
                      <td>{fallo(r) ? motivos(r).join(' · ') : 'Cumplió'}</td>
                    </>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  )
}
