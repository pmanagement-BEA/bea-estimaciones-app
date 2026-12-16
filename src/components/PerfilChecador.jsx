import { useEffect, useMemo, useState } from 'react'
import { toast } from './Toast'
import PanelDiaChecador from './PanelDiaChecador'
import { mesIso, sumarMeses, textoMes } from '../lib/proyecciones'
import {
  cargarChecadas, rangoDelMes, resumenPeriodo, resumenDia, diasEntre, diaIso, hhmm, textoHoras, motivoAusencia, nombreDia, HORARIO,
  csvJornada, csvRegistro, descargarTexto,
} from '../lib/checador'
import { estadoDia, cumplimiento, ESTADOS_DIA } from '../lib/reporteChecador'

const DIAS_SEMANA = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom']
const pct = x => (x == null ? '—' : `${Math.round(x * 100)} %`)

/**
 * Perfil de checador de una persona: a qué hora llega y sale cada día del mes, si cumple o no, y su cumplimiento.
 * Lo ve la propia persona, su jefe directo (su equipo) y RH (todos).
 */
export default function PerfilChecador({ yo, gente, admin, veTodos }) {
  const equipo = useMemo(() => {
    const activos = gente.filter(g => g.activo !== false)
    const lista = admin || veTodos ? activos : activos.filter(g => g.email === yo || g.jefe_email === yo)
    return lista.sort((a, b) => (a.email === yo ? -1 : b.email === yo ? 1 : (a.nombre || '').localeCompare(b.nombre || '', 'es')))
  }, [gente, yo, admin, veTodos])
  const [email, setEmail] = useState(yo)
  const [mes, setMes] = useState(mesIso(new Date()))
  const [datos, setDatos] = useState(null)
  const [abierto, setAbierto] = useState(null)
  const persona = gente.find(g => g.email === email) || { email, nombre: email }
  const jefe = persona.jefe_email && gente.find(g => g.email === persona.jefe_email)
  const { desde, hasta } = rangoDelMes(mes)
  const hoy = diaIso()

  async function cargar() {
    try { setDatos(await cargarChecadas({ desde, hasta, email })) } catch (e) { toast('No se pudo cargar: ' + e.message, true); setDatos({ checadas: [], ediciones: [], ausencias: [], eventos: [], correcciones: [] }) }
  }
  useEffect(() => { setDatos(null); cargar() }, [email, mes])

  const r = useMemo(() => (datos ? resumenPeriodo(desde, hasta, datos.checadas, datos.ediciones, Date.now(), datos.ausencias) : null), [datos])
  const porFecha = useMemo(() => Object.fromEntries((r?.dias || []).map(d => [d.fecha, d])), [r])
  const c = r ? cumplimiento(r.dias, hoy) : null

  // Semanas del mes (lunes a domingo); los fines de semana solo se muestran si se trabajó
  const semanas = useMemo(() => {
    const out = []
    let sem = []
    for (const f of diasEntre(desde, hasta)) {
      const w = (new Date(`${f}T12:00:00`).getDay() + 6) % 7
      if (w === 0 && sem.length) { out.push(sem); sem = [] }
      sem[w] = f
    }
    if (sem.length) out.push(sem)
    return out
  }, [desde, hasta])
  const conFinde = (r?.dias || []).some(d => d.tipo === 'descanso' && d.ms > 0)
  const columnas = conFinde ? 7 : 5

  const mesesOpc = Array.from({ length: 24 }, (_, i) => sumarMeses(mesIso(new Date()), -i))
  const correccionesMes = (datos?.correcciones || [])
  const ausenciasMes = [...new Map((r?.dias || []).filter(d => d.ausencia).map(d => [d.ausencia.id, d.ausencia])).values()]
  const diasOrden = r?.dias || []
  const iAbierto = diasOrden.findIndex(d => d.fecha === abierto)

  return (
    <div className="perfil-chk">
      <div className="perfil-cab">
        <div>
          {equipo.length > 1 ? (
            <select className="perfil-persona" value={email} onChange={e => { setEmail(e.target.value); setAbierto(null) }} aria-label="Persona">
              {equipo.map(g => <option key={g.email} value={g.email}>{g.email === yo ? `${g.nombre} (yo)` : g.nombre}</option>)}
            </select>
          ) : <h2 className="perfil-nombre">{persona.nombre}</h2>}
          <div className="sub">{[persona.area, persona.puesto].filter(Boolean).join(' · ')}{jefe ? ` · Jefe directo: ${jefe.nombre}` : ''}</div>
        </div>
        <div className="selector-mes">
          <button className="btn btn-sm btn-outline" disabled={mes <= mesesOpc.at(-1)} onClick={() => setMes(sumarMeses(mes, -1))} aria-label="Mes anterior">‹</button>
          <select value={mes} onChange={e => setMes(e.target.value)} aria-label="Mes">{mesesOpc.map(m => <option key={m} value={m}>{textoMes(m)}</option>)}</select>
          <button className="btn btn-sm btn-outline" disabled={mes >= mesesOpc[0]} onClick={() => setMes(sumarMeses(mes, 1))} aria-label="Mes siguiente">›</button>
          <button className="btn btn-outline btn-sm" disabled={!r} onClick={() => {
            descargarTexto(csvJornada(r.dias, persona.nombre, email), `jornada-${email.split('@')[0]}-${mes}.csv`)
            const ev = datos.eventos || []
            if (ev.length) descargarTexto(csvRegistro(ev, Object.fromEntries(gente.map(g => [g.email, g.nombre]))), `registro-${email.split('@')[0]}-${mes}.csv`)
          }}>⬇ Descargar</button>
        </div>
      </div>

      {!r ? <div className="vacio-chk">Cargando…</div> : (
        <>
          <div className="perfil-kpis">
            <div className={`kpi grande ${c.pct == null ? '' : c.pct >= 0.9 ? 'ok' : c.pct >= 0.75 ? 'medio' : 'mal'}`}>
              <span className="lbl">Cumplimiento</span><b>{pct(c.pct)}</b><span className="sub">{c.cumple} de {c.habiles} días hábiles</span>
            </div>
            <div className="kpi"><span className="lbl">Retardos</span><b>{c.retardo + c.ambos}</b><span className="sub">después de las {HORARIO.entradaMax}</span></div>
            <div className="kpi"><span className="lbl">Salió antes</span><b>{c.temprana + c.ambos}</b><span className="sub">antes de su hora de salida</span></div>
            <div className="kpi"><span className="lbl">No checó comida</span><b>{c.sincomida}</b><span className="sub">una sola entrada en el día</span></div>
            <div className="kpi"><span className="lbl">Faltas</span><b>{c.falta}</b><span className="sub">sin checadas ni permiso</span></div>
            <div className="kpi"><span className="lbl">Horas</span><b>{textoHoras(r.ms)}</b><span className="sub">de {Math.round(r.esperadasFecha / 3600000)} h esperadas a la fecha</span></div>
          </div>

          <div className="perfil-cal" style={{ '--cols': columnas }}>
            {DIAS_SEMANA.slice(0, columnas).map(d => <div key={d} className="cab-dia">{d}</div>)}
            {semanas.map((sem, i) => Array.from({ length: columnas }, (_, w) => {
              const f = sem[w]
              if (!f) return <div key={`${i}-${w}`} className="celda vacia" />
              if (f > hoy) return <div key={f} className="celda futura"><span className="num">{+f.slice(8)}</span></div>
              const d = porFecha[f] || resumenDia(f, [], [], Date.now(), datos.ausencias)
              const e = estadoDia(d, hoy)
              const est = ESTADOS_DIA[e]
              return (
                <button key={f} className={`celda ${est.clase} ${f === hoy ? 'es-hoy' : ''}`} onClick={() => setAbierto(f)} title={est.texto}>
                  <span className="num">{+f.slice(8)}</span>
                  {d.entrada ? <span className="horas">{hhmm(d.entrada)} – {d.salida === 'ahora' ? 'dentro' : d.salida ? hhmm(d.salida) : '¿?'}</span>
                    : e === 'justificada' ? <span className="horas">{motivoAusencia(d.ausencia.motivo_id)?.nombre || 'Ausencia'}</span>
                    : e === 'libre' && nombreDia(f) ? <span className="horas">{nombreDia(f)}</span> : null}
                  <span className="estado">{est.texto}</span>
                  {d.ediciones.length > 0 && <span className="corr" title="Día corregido">✎</span>}
                </button>
              )
            }))}
          </div>
          <div className="leyenda-perfil">
            {['cumple', 'retardo', 'temprana', 'falta', 'justificada'].map(k => <span key={k} className={`ley ${ESTADOS_DIA[k].clase}`}><i />{ESTADOS_DIA[k].texto}</span>)}
          </div>

          {(ausenciasMes.length > 0 || correccionesMes.length > 0) && (
            <div className="perfil-listas">
              {ausenciasMes.length > 0 && (
                <div><div className="section-title">Ausencias del mes</div>
                  <ul>{ausenciasMes.map(a => <li key={a.id}>{motivoAusencia(a.motivo_id)?.nombre || 'Ausencia'} · {a.inicio === a.fin ? a.inicio.slice(8) : `${a.inicio.slice(8)} al ${a.fin.slice(8)}`}</li>)}</ul>
                </div>
              )}
              {correccionesMes.length > 0 && (
                <div><div className="section-title">Correcciones pedidas</div>
                  <ul>{correccionesMes.map(x => <li key={x.id}>Día {x.fecha.slice(8)} · {x.estado} · “{x.motivo}”</li>)}</ul>
                </div>
              )}
            </div>
          )}
        </>
      )}

      {abierto && datos && (
        <PanelDiaChecador
          key={email + abierto}
          dia={porFecha[abierto] || resumenDia(abierto, [], [], Date.now(), datos.ausencias)}
          email={email} nombre={persona.nombre} nombrePorEmail={Object.fromEntries(gente.map(g => [g.email, g.nombre]))}
          modo={email === yo ? 'propio' : admin ? 'rh' : null}
          eventos={(datos.eventos || []).filter(e => e.fecha === abierto)} correcciones={(datos.correcciones || []).filter(x => x.fecha === abierto)}
          onCerrar={() => setAbierto(null)} onGuardado={cargar}
          anterior={iAbierto >= 0 && iAbierto < diasOrden.length - 1 ? () => setAbierto(diasOrden[iAbierto + 1].fecha) : null}
          siguiente={iAbierto > 0 ? () => setAbierto(diasOrden[iAbierto - 1].fecha) : null}
        />
      )}
    </div>
  )
}
