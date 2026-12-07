import { useMemo, useState } from 'react'
import { diaIso, tipoDia, nombreDia, diasEntre, textoDiaLargo, temporadaDia, TEMPORADAS } from '../../lib/checador'
import { textoDias } from '../../lib/ausencias'
import { mesIso, sumarMeses, textoMes } from '../../lib/proyecciones'

const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre']
const LETRAS = ['L', 'M', 'M', 'J', 'V', 'S', 'D']
const ultimoDia = mes => { const [y, m] = mes.split('-').map(Number); return `${mes}-${String(new Date(y, m, 0).getDate()).padStart(2, '0')}` }
const diaSemana = f => (new Date(f + 'T12:00:00').getDay() + 6) % 7 // 0 = lunes

/** Anillo de avance (SVG). valor y total en la misma unidad; centro y pie son texto. */
export function Anillo({ valor, total, centro, pie, color = 'var(--green)', tam = 132, grosor = 12 }) {
  const r = (tam - grosor) / 2, c = 2 * Math.PI * r
  const pct = total > 0 ? Math.max(0, Math.min(1, valor / total)) : 0
  return (
    <div className="anillo-rh" style={{ width: tam, height: tam }}>
      <svg width={tam} height={tam} viewBox={`0 0 ${tam} ${tam}`} aria-hidden="true">
        <circle cx={tam / 2} cy={tam / 2} r={r} fill="none" stroke="var(--panel)" strokeWidth={grosor} />
        <circle cx={tam / 2} cy={tam / 2} r={r} fill="none" stroke={color} strokeWidth={grosor} strokeLinecap="round"
          strokeDasharray={`${c * pct} ${c}`} transform={`rotate(-90 ${tam / 2} ${tam / 2})`} style={{ transition: 'stroke-dasharray .5s' }} />
      </svg>
      <div className="centro"><div className="valor">{centro}</div>{pie && <div className="pie">{pie}</div>}</div>
    </div>
  )
}

/** Winter / Summer break que caen en una lista de días (para la leyenda). */
const temporadasEn = dias => [...new Set(dias.map(temporadaDia).filter(Boolean))]
const LeyendaTemporadas = ({ dias }) => temporadasEn(dias).map(t => <span key={t}><i className={`temp ${t}`} />{TEMPORADAS[t].nombre}</span>)

/** Ausencia (aprobada o pendiente) de un día, si hay. */
const ausenciaDel = (ausencias, f) => ausencias.find(a => ['aprobada', 'pendiente'].includes(a.estado) && a.inicio <= f && a.fin >= f)

/** Calendario del año de una persona (como el de Woffu): ausencias en su color, festivos y fines de semana. */
export function CalendarioAnual({ ausencias, motivosPorId, opciones = {}, alElegirDia = null }) {
  const hoy = diaIso()
  const [anio, setAnio] = useState(+hoy.slice(0, 4))
  const usados = [...new Set(ausencias.filter(a => ['aprobada', 'pendiente'].includes(a.estado) && (a.inicio.startsWith(anio) || a.fin.startsWith(anio))).map(a => a.motivo_id))]
  return (
    <section className="cal-anual">
      <div className="cal-anual-cab">
        <button className="btn btn-sm btn-outline" onClick={() => setAnio(a => a - 1)} aria-label="Año anterior">‹</button>
        <b>{anio}</b>
        <button className="btn btn-sm btn-outline" onClick={() => setAnio(a => a + 1)} aria-label="Año siguiente">›</button>
        <div className="leyenda">
          {usados.map(id => <span key={id}><i style={{ background: motivosPorId[id]?.color }} />{motivosPorId[id]?.nombre}</span>)}
          <span><i className="pend" />Por aprobar</span><span><i className="fest" />Festivo</span>
          <LeyendaTemporadas dias={diasEntre(`${anio}-01-01`, `${anio}-12-31`)} />
        </div>
      </div>
      <div className="meses">
        {MESES.map((nombre, m) => {
          const mes = `${anio}-${String(m + 1).padStart(2, '0')}`
          const dias = diasEntre(`${mes}-01`, ultimoDia(mes))
          return (
            <div key={mes} className="mes">
              <div className="nombre">{nombre}</div>
              <div className="rejilla">
                {LETRAS.map((l, i) => <span key={'l' + i} className="letra">{l}</span>)}
                {Array.from({ length: diaSemana(dias[0]) }, (_, i) => <span key={'v' + i} />)}
                {dias.map(f => {
                  const a = ausenciaDel(ausencias, f), t = tipoDia(f), mo = a && motivosPorId[a.motivo_id]
                  const cuenta = a && t === 'laborable'
                  const temp = temporadaDia(f)
                  const op = !a && opciones[f]
                  const titulo = [textoDiaLargo(f), t === 'festivo' || temp ? nombreDia(f) : '', mo ? `${mo.nombre}${a.estado === 'pendiente' ? ' (por aprobar)' : ''}` : '', op ? 'Opción por elegir: pica para elegirla' : ''].filter(Boolean).join(' · ')
                  return (
                    <span key={f} title={titulo} {...(op && alElegirDia ? { role: 'button', tabIndex: 0, onClick: () => alElegirDia(f), onKeyDown: e => e.key === 'Enter' && alElegirDia(f) } : {})}
                      className={`d ${t} ${temp ? `temp ${temp}` : ''} ${op ? 'opcion' : ''} ${f === hoy ? 'hoy' : ''} ${cuenta ? 'aus' : ''} ${cuenta && a.estado === 'pendiente' ? 'pend' : ''}`}
                      style={cuenta ? { '--c': mo?.color || '#8B5CF6' } : undefined}>{+f.slice(8)}</span>
                  )
                })}
              </div>
            </div>
          )
        })}
      </div>
    </section>
  )
}

/** Planificador del equipo (vista de Woffu): una fila por persona, una columna por día del mes. */
export function Planificador({ personas, ausencias, motivosPorId }) {
  const hoy = diaIso()
  const [mes, setMes] = useState(mesIso(new Date()))
  const [soloConAusencias, setSoloConAusencias] = useState(false)
  const dias = diasEntre(`${mes}-01`, ultimoDia(mes))
  const delMes = useMemo(() => ausencias.filter(a => ['aprobada', 'pendiente'].includes(a.estado) && a.inicio <= ultimoDia(mes) && a.fin >= `${mes}-01`), [ausencias, mes])
  const filas = personas.map(p => ({ p, aus: delMes.filter(a => a.email === p.email) })).filter(x => !soloConAusencias || x.aus.length)
  const porDia = dias.map(f => delMes.filter(a => a.inicio <= f && a.fin >= f && tipoDia(f) === 'laborable').length)
  const usados = [...new Set(delMes.map(a => a.motivo_id))]
  return (
    <section className="planificador">
      <div className="barra-rh">
        <div className="selector-mes" style={{ margin: 0 }}>
          <button className="btn btn-sm btn-outline" onClick={() => setMes(sumarMeses(mes, -1))} aria-label="Mes anterior">‹</button>
          <b className="mes-txt">{textoMes(mes)}</b>
          <button className="btn btn-sm btn-outline" onClick={() => setMes(sumarMeses(mes, 1))} aria-label="Mes siguiente">›</button>
        </div>
        <label className="chk"><input type="checkbox" checked={soloConAusencias} onChange={e => setSoloConAusencias(e.target.checked)} /> Solo quien tiene ausencias</label>
        <div className="leyenda">
          {usados.map(id => <span key={id}><i style={{ background: motivosPorId[id]?.color }} />{motivosPorId[id]?.nombre}</span>)}
          <span><i className="pend" />Por aprobar</span>
          <LeyendaTemporadas dias={dias} />
        </div>
      </div>
      <div className="plan-wrap">
        <table className="plan">
          <thead>
            <tr><th className="quien">Persona</th>{dias.map(f => <th key={f} className={`${tipoDia(f)} ${temporadaDia(f) ? `temp ${temporadaDia(f)}` : ''} ${f === hoy ? 'hoy' : ''}`} title={tipoDia(f) === 'festivo' || temporadaDia(f) ? nombreDia(f) : undefined}><span>{LETRAS[diaSemana(f)]}</span>{+f.slice(8)}</th>)}<th className="tot">Días</th></tr>
          </thead>
          <tbody>
            {filas.map(({ p, aus }) => {
              const total = aus.reduce((s, a) => s + dias.filter(f => a.inicio <= f && a.fin >= f && tipoDia(f) === 'laborable').length, 0)
              return (
                <tr key={p.email}>
                  <td className="quien">{p.nombre}</td>
                  {dias.map(f => {
                    const a = aus.find(x => x.inicio <= f && x.fin >= f), t = tipoDia(f), mo = a && motivosPorId[a.motivo_id]
                    const cuenta = a && t === 'laborable'
                    return <td key={f} className={`${t} ${temporadaDia(f) ? `temp ${temporadaDia(f)}` : ''} ${f === hoy ? 'hoy' : ''} ${cuenta ? 'aus' : ''} ${cuenta && a.estado === 'pendiente' ? 'pend' : ''}`}
                      style={cuenta ? { '--c': mo?.color || '#8B5CF6' } : undefined}
                      title={cuenta ? `${p.nombre} · ${mo?.nombre}${a.estado === 'pendiente' ? ' (por aprobar)' : ''} · ${textoDiaLargo(f)}` : undefined} />
                  })}
                  <td className="tot">{total || ''}</td>
                </tr>
              )
            })}
            <tr className="suma"><td className="quien">Fuera ese día</td>{porDia.map((n, i) => <td key={i} className={tipoDia(dias[i])}>{n || ''}</td>)}<td className="tot">{textoDias(porDia.reduce((s, n) => s + n, 0))}</td></tr>
          </tbody>
        </table>
      </div>
    </section>
  )
}
