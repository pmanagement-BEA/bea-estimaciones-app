import { useEffect, useMemo, useState } from 'react'
import { cargarHorasSemana } from '../lib/rh'
import { diaIso, sumarDias, lunesDe, textoDia, JORNADA_MAX, TOPE_EXTRA } from '../lib/checador'

const h = n => `${Math.round(n * 10) / 10} h`

/** Horas por persona y semana contra la jornada máxima legal y el tope de horas extra (reforma LFT: 46 h y 9 h extra en 2027). */
export default function HorasExtraRH() {
  const hoy = diaIso()
  const [semanas, setSemanas] = useState(8)
  const [solo, setSolo] = useState(false)
  const [filas, setFilas] = useState(undefined)
  useEffect(() => {
    let vivo = true
    setFilas(undefined)
    cargarHorasSemana(sumarDias(lunesDe(hoy), -7 * (semanas - 1)), hoy).then(f => vivo && setFilas(f))
    return () => { vivo = false }
  }, [semanas])
  const lista = useMemo(() => (filas || []).filter(r => !solo || r.pasaJornada || r.pasaExtra || r.extra > 0), [filas, solo])
  const anio = hoy.slice(0, 4)
  if (filas === null) return <div className="card">Falta correr <code>supabase/migration_2026_12_rh_legal.sql</code>.</div>
  return (
    <div>
      <div className="card" style={{ marginBottom: 14 }}>
        <div className="section-title">Jornada máxima y horas extra por semana</div>
        <p style={{ margin: '8px 0 0', fontSize: 13.5 }}>Horas checadas de lunes a domingo. Jornada pactada de BEA: 8 h por día hábil; lo que pasa de eso es <b>extra</b>. Límites de la ley por semana: {Object.keys(JORNADA_MAX).map(a => `${a}: ${JORNADA_MAX[a]} h de jornada y ${TOPE_EXTRA[a]} h extra`).join(' · ')}. Este año: <b>{JORNADA_MAX[Math.min(2030, Math.max(2026, +anio))]} h</b> y <b>{TOPE_EXTRA[Math.min(2030, Math.max(2026, +anio))]} h extra</b>.</p>
      </div>
      <div className="flex-between" style={{ marginBottom: 10, flexWrap: 'wrap', gap: 8 }}>
        <div className="filtros-rh">{[4, 8, 13, 26].map(n => <button key={n} className={semanas === n ? 'activo' : ''} onClick={() => setSemanas(n)}>{n} semanas</button>)}</div>
        <label className="chk" style={{ fontSize: 12.5 }}><input type="checkbox" checked={solo} onChange={e => setSolo(e.target.checked)} /> Solo quien hizo horas extra o pasó un límite</label>
      </div>
      {filas === undefined ? <div className="spinner" /> : lista.length === 0 ? <div className="card muted">Sin registros en este periodo.</div> : (
        <div className="table-wrap">
          <table className="cump-tabla">
            <thead><tr><th>Semana</th><th>Persona</th><th className="num">Días</th><th className="num">Horas</th><th className="num">Pactadas</th><th className="num">Extra</th><th>Límites de la ley</th></tr></thead>
            <tbody>{lista.map(r => (
              <tr key={r.email + r.semana}>
                <td>{textoDia(r.semana)}</td><td>{r.nombre}</td><td className="num">{r.dias}</td>
                <td className={`num ${r.pasaJornada ? 'mal' : ''}`}>{h(r.horas)}</td><td className="num muted">{h(r.esperadas)}</td>
                <td className={`num ${r.pasaExtra ? 'mal' : ''}`}>{r.extra > 0 ? h(r.extra) : '—'}</td>
                <td className={r.pasaJornada || r.pasaExtra ? 'mal' : 'ok'}>{r.pasaExtra ? `Pasa el tope de ${r.tope} h extra` : r.pasaJornada ? `Pasa la jornada de ${r.max} h` : 'Dentro'}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}
      <p className="muted" style={{ fontSize: 12, marginTop: 8 }}>Las horas extra se pagan como marca la LFT y deben estar autorizadas. A RH y al jefe directo les llega un aviso en rojo cuando alguien pasa el tope semanal.</p>
    </div>
  )
}
