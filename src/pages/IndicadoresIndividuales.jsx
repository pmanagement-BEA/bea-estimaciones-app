// Indicadores individuales: cada persona con sus horas desglosadas, lo que generó (su parte de lo estimado,
// repartido por horas) y, solo para quien ve costos (Dirección / Finanzas), su costo, margen y múltiplo.
import { Fragment, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../hooks/useAuth'
import { useVeDesempeno } from '../hooks/useVeDesempeno'
import { cargarIndividuales, calcularIndividuales } from '../lib/individuales'
import { detalleProyecto, nombresActividades } from '../lib/desempenoDetalle'
import { fmt, num1, pctTxt } from '../lib/indicadores'
import { mesIso, sumarMeses, textoMes, conceptosEstimadosMes } from '../lib/proyecciones'
import PestanasIndicadores, { cadaCincoMinutos } from '../components/PestanasIndicadores'
import { DatosDesempeno, RecargaDesempeno, VeDinero, ProyectoDetalle } from '../components/DesempenoProyecto'

const mesAnteriorDe = () => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - 1); return mesIso(d) }
const h = v => `${num1(v || 0)} h`
const pct = v => pctTxt(v, v != null && Math.abs(v) < 10 ? 1 : 0)
const corto = m => textoMes(m).split(' ')[0].slice(0, 3)
const tonoMultiplo = m => (m == null ? '' : m >= 2.5 ? 'ok' : m >= 1.5 ? 'medio' : 'mal')
const tonoIdx = v => (v == null ? '' : v >= 95 ? 'ok' : v >= 85 ? 'medio' : 'mal')
const tonoUtil = u => (u == null ? '' : u >= 85 ? 'ok' : u >= 65 ? 'medio' : 'mal')

function Barras({ serie, campo, formato }) {
  const max = Math.max(...serie.map(x => x[campo] || 0), 1)
  return (
    <div className="ii-barras">
      {serie.map(x => (
        <div key={x.mes} className="ii-barra" title={`${textoMes(x.mes)}: ${formato(x[campo])}`}>
          <span style={{ height: `${(x[campo] || 0) / max * 100}%` }} />
          <small>{corto(x.mes)}</small>
        </div>
      ))}
    </div>
  )
}

/** Lo que se cobró en el mes en el proyecto, concepto por concepto, solo del área de la persona (sale de la estimación). */
function ConceptosCobrados({ x, area, mes, parte, onAbrir, onCerrar }) {
  const lista = conceptosEstimadosMes(x.p, mes, area)
  const total = lista.reduce((t, c) => t + c.monto, 0)
  const ests = [...new Set(lista.map(c => c.estimacion))].sort((a, b) => a - b)
  return (
    <div className="dsp-desglose">
      <div className="dsp-desglose-tit" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <b>{x.p.name}</b>
        <span className="flex" style={{ gap: 6 }}>
          <button className="btn btn-outline btn-sm" onClick={() => onAbrir(x.p)}>Estimaciones →</button>
          <button className="btn btn-outline btn-sm" onClick={onCerrar} aria-label="Cerrar">✕</button>
        </span>
      </div>
      <p className="sub" style={{ margin: '4px 0 8px' }}>Conceptos de {area} cobrados en {textoMes(mes).toLowerCase()} · estimación {ests.map(n => `#${n}`).join(', ') || '—'} · le toca el {pct(parte * 100)} por sus horas</p>
      {lista.length ? (
        <div className="dsp-tabla-wrap">
          <table className="dsp-tabla">
            <thead><tr><th>Concepto</th><th className="n">Cobrado en el mes</th><th className="n">Su parte</th></tr></thead>
            <tbody>
              {lista.map((c, k) => <tr key={k}><td><b>{c.key}</b> {c.descripcion}</td><td className="n">{fmt(c.monto)}</td><td className="n">{fmt(c.monto * parte)}</td></tr>)}
              <tr><td><b>Total</b></td><td className="n"><b>{fmt(total)}</b></td><td className="n"><b>{fmt(total * parte)}</b></td></tr>
            </tbody>
          </table>
        </div>
      ) : <p className="sub">No se cobraron conceptos de {area} en este proyecto este mes.</p>}
    </div>
  )
}

/** Sus horas del mes en el proyecto: directas por concepto de la estimación e indirectas (actividades que no son concepto). */
function HorasConceptos({ x, tpId, email, mes, onAbrir, onCerrar }) {
  const datos = useContext(DatosDesempeno)
  const d = useMemo(() => (datos ? detalleProyecto(datos, { tpId, email, meses: [mes] }) : null), [datos, tpId, email, mes])
  const [nombres, setNombres] = useState({})
  const ids = (d?.enTrack || []).filter(y => y.actividadId && !y.conceptoId).map(y => String(y.actividadId)).join(',')
  useEffect(() => { if (ids) nombresActividades(ids.split(',')).then(setNombres).catch(() => {}) }, [ids])
  if (!d) return null
  const cobrado = x ? Object.fromEntries(conceptosEstimadosMes(x.p, mes).map(c => [c.key, c.monto])) : {}
  const directas = d.conceptos.filter(c => c.horas > 0.01).sort((a, b) => String(a.key).localeCompare(String(b.key), 'es', { numeric: true }))
  const indirectas = [
    ...d.enTrack.filter(y => !y.conceptoId && y.actividadId).map(y => ({ k: 't' + y.k, nombre: nombres[String(y.actividadId)] || 'Actividad de Track', horas: y.horas, origen: 'Track' })),
    ...d.togglAct.map(y => ({ k: 'g' + y.actividadId, nombre: y.nombre, horas: y.horas, origen: 'Toggl' })),
  ].filter(y => y.horas > 0.01).sort((a, b) => b.horas - a.horas)
  const sinActividad = Math.max(0, d.horasTogglPeriodo - d.horasTogglAct) + d.enTrack.filter(y => !y.conceptoId && !y.actividadId).reduce((t, y) => t + y.horas, 0)
  const hD = directas.reduce((t, c) => t + c.horas, 0), hI = indirectas.reduce((t, y) => t + y.horas, 0)
  const total = hD + hI + sinActividad
  return (
    <div className="dsp-desglose">
      <div className="dsp-desglose-tit" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <b>{d.titulo}</b>
        <span className="flex" style={{ gap: 6 }}>
          {d.proyecto && <button className="btn btn-outline btn-sm" onClick={() => onAbrir(d.proyecto)}>Estimaciones →</button>}
          <button className="btn btn-outline btn-sm" onClick={onCerrar} aria-label="Cerrar">✕</button>
        </span>
      </div>
      <p className="sub" style={{ margin: '4px 0 8px' }}>Sus horas de {textoMes(mes).toLowerCase()}: {h(hD + sinActividad)} directas{sinActividad > 0.01 ? ` (${h(sinActividad)} sin concepto)` : ''} · {h(hI)} indirectas</p>
      <div className="dsp-tabla-wrap">
        <table className="dsp-tabla">
          <thead><tr><th>Concepto o actividad</th><th className="n">Sus horas</th><th className="n">% de sus horas</th><th className="n">Cobrado en el mes</th></tr></thead>
          <tbody>
            {(directas.length > 0 || sinActividad > 0.01) && <tr><td colSpan={4} className="sub"><b>Directas</b></td></tr>}
            {sinActividad > 0.01 && <tr><td>Sin concepto <span className="sub">· horas del proyecto sin actividad en Toggl</span></td><td className="n">{h(sinActividad)}</td><td className="n">{pct(total > 0 ? sinActividad / total * 100 : null)}</td><td className="n sub">—</td></tr>}
            {directas.map(c => <tr key={c.id}><td><b>{c.key}</b> {c.descripcion}{c.horasEstimadas > c.horas / 2 && <span className="sub"> · ligada desde Toggl</span>}</td><td className="n">{h(c.horas)}</td><td className="n">{pct(total > 0 ? c.horas / total * 100 : null)}</td><td className="n">{cobrado[c.key] ? fmt(cobrado[c.key]) : <span className="sub">no se cobró</span>}</td></tr>)}
            {indirectas.length > 0 && <tr><td colSpan={4} className="sub"><b>Indirectas · actividades que no son concepto</b></td></tr>}
            {indirectas.map(y => <tr key={y.k}><td>{y.nombre} <span className="sub">· {y.origen}</span></td><td className="n">{h(y.horas)}</td><td className="n">{pct(total > 0 ? y.horas / total * 100 : null)}</td><td className="n sub">—</td></tr>)}
                        <tr><td><b>Total</b></td><td className="n"><b>{h(total)}</b></td><td className="n"><b>100%</b></td><td /></tr>
          </tbody>
        </table>
      </div>
    </div>
  )
}

function Persona({ p, equipo, veCostos, mes, vista = 'general' }) {
  const ver = (...v) => vista === 'general' || v.includes(vista)
  const navigate = useNavigate()
  const onAbrir = x => navigate(`/projects/${x.id}/history`)
  const [tpSel, setTpSel] = useState(null)
  const [liderSel, setLiderSel] = useState(null)
  const a = p.actual
  const kpis = [
    ['Horas del mes', h(a.horas), `equipo: ${h(equipo.horas)} en promedio`, '', ['horas', 'utilizacion']],
    ['Utilización', pct(a.utilizacion), `horas ÷ ${h(a.cap)} de capacidad · equipo ${pct(equipo.utilizacion)}`, tonoUtil(a.utilizacion), ['utilizacion']],
    ['Horas directas', pct(a.horas > 0 ? a.directas / a.horas * 100 : null), `${h(a.directas)} a proyectos · ${h(a.indirectas)} indirectas`, '', ['horas', 'utilizacion']],
    ['Generado en el mes', fmt(a.generado), `su parte de lo estimado de su área · equipo ${fmt(equipo.generado)}`, '', ['generado']],
    ['Generado por hora', a.porHora != null ? fmt(a.porHora) : '—', `equipo ${equipo.porHora != null ? fmt(equipo.porHora) : '—'}`, '', ['generado']],
    ...(veCostos ? [
      ['Costo del mes', a.costo != null ? fmt(a.costo) : 'sin capturar', a.costoHora != null ? `${fmt(a.costoHora)} por hora` : 'captúralo en Finanzas', '', ['generado']],
      ['Margen', a.margen != null ? fmt(a.margen) : '—', 'generado − costo', a.margen == null ? '' : a.margen >= 0 ? 'ok' : 'mal', ['generado']],
      ['Múltiplo', a.multiplo != null ? `${num1(a.multiplo)}×` : '—', 'generado ÷ costo (sano ≥ 2.5×)', tonoMultiplo(a.multiplo), ['generado']],
    ] : []),
  ].filter(k => ver(...k[4]))
  const conGenerado = a.proyectos.filter(x => x.x && x.estimadoProyecto > 0)
  return (
    <div className="ix-body">
      <div className="ix-figs ii-figs">
        {kpis.map(([k, v, s, t]) => <div key={k} className={`ix-fig ${t || ''}`}><div className="ix-fig-k">{k}</div><div className="ix-fig-n">{v}</div><div className="sub">{s}</div></div>)}
      </div>

      <details className="ix-sub" open>
        <summary><span>Últimos 12 meses</span><span className="sub">{vista === 'generado' ? 'generado por mes' : vista === 'horas' ? 'horas por mes' : vista === 'utilizacion' ? 'utilización por mes' : 'horas y generado por mes'}</span></summary>
        <div className={vista === 'general' ? 'ii-dos' : ''}>
          {ver('horas') && <div><b className="ii-t">Horas</b><Barras serie={p.porMes} campo="horas" formato={h} /></div>}
          {ver('generado') && <div><b className="ii-t">Generado</b><Barras serie={p.porMes} campo="generado" formato={fmt} /></div>}
          {vista === 'utilizacion' && <div><b className="ii-t">Utilización</b><Barras serie={p.porMes} campo="utilizacion" formato={pct} /></div>}
        </div>
        <div className="dsp-tabla-wrap">
          <table className="dsp-tabla">
            <thead><tr><th>Mes</th>
              {ver('horas', 'utilizacion') && <th className="n">Horas</th>}{ver('horas') && <th className="n">Indirectas</th>}{ver('utilizacion') && <th className="n">Utilización</th>}
              {ver('generado') && <><th className="n">Generado</th><th className="n">$/h</th>{veCostos && <><th className="n">Costo</th><th className="n">Margen</th><th className="n">Múltiplo</th></>}</>}</tr></thead>
            <tbody>{[...p.porMes].reverse().filter(x => x.horas > 0 || x.generado > 0).map(x => (
              <tr key={x.mes}><td>{textoMes(x.mes)}</td>
                {ver('horas', 'utilizacion') && <td className="n">{h(x.horas)}</td>}{ver('horas') && <td className="n">{h(x.indirectas)}</td>}{ver('utilizacion') && <td className={`n ${vista === 'utilizacion' ? tonoUtil(x.utilizacion) : ''}`}>{pct(x.utilizacion)}</td>}
                {ver('generado') && <><td className="n">{fmt(x.generado)}</td><td className="n">{x.porHora != null ? fmt(x.porHora) : '—'}</td>
                {veCostos && <><td className="n">{x.costo != null ? fmt(x.costo) : '—'}</td><td className={`n ${x.margen == null ? '' : x.margen >= 0 ? 'ok' : 'mal'}`}>{x.margen != null ? fmt(x.margen) : '—'}</td><td className={`n ${tonoMultiplo(x.multiplo)}`}>{x.multiplo != null ? `${num1(x.multiplo)}×` : '—'}</td></>}</>}</tr>
            ))}</tbody>
          </table>
        </div>
      </details>

      {ver('horas', 'generado') && <details className="ix-sub" open={vista !== 'general'}>
        <summary><span>{vista === 'generado' ? 'Generado por proyecto' : 'Horas por proyecto'} · {textoMes(mes)}</span><span className="sub">{(vista === 'generado' ? conGenerado : a.proyectos).length} proyectos</span></summary>
        <div className="dsp-tabla-wrap">
          <table className="dsp-tabla">
            <thead><tr><th>Proyecto</th>{ver('horas') && <><th className="n">Horas</th><th className="n">% de sus horas</th></>}{ver('generado') && <><th className="n">% de las horas de su área en el proyecto</th><th className="n">Estimado de su área</th><th className="n">Su parte</th></>}</tr></thead>
            <tbody>{(vista === 'generado' ? conGenerado : a.proyectos).map((x, k) => (
              <Fragment key={k}>
              <tr><td>{x.tp ? <><span className="dsp-chev">{tpSel === x.tp.id ? '▾' : '▸'}</span><a className="dsp-link" role="button" tabIndex={0} title={vista === 'horas' || !(x.x && x.estimadoProyecto > 0) ? 'Ver en qué conceptos puso sus horas' : 'Ver qué conceptos de su área se cobraron este mes'} onClick={() => setTpSel(s => (s === x.tp.id ? null : x.tp.id))}>{x.nombre}</a></> : x.nombre}{x.indirecto && <span className="sub"> · indirecto</span>}</td>{ver('horas') && <><td className="n">{h(x.h)}</td><td className="n">{pct(a.horas > 0 ? x.h / a.horas * 100 : null)}</td></>}{ver('generado') && <><td className="n">{x.pctHorasProyecto != null ? pct(x.pctHorasProyecto) : '—'}</td><td className="n">{x.x ? fmt(x.estimadoProyecto) : '—'}</td><td className="n"><b>{x.x ? fmt(x.generado) : '—'}</b></td></>}</tr>
              {x.tp && tpSel === x.tp.id && <tr className="dsp-fila-detalle"><td colSpan={vista === 'general' ? 6 : vista === 'horas' ? 3 : 4}>{vista !== 'horas' && x.x && x.estimadoProyecto > 0
                ? <ConceptosCobrados x={x.x} area={p.area} mes={mes} parte={(x.pctHorasProyecto || 0) / 100} onAbrir={onAbrir} onCerrar={() => setTpSel(null)} />
                : <HorasConceptos x={x.x} tpId={x.tp.id} email={p.email} mes={mes} onAbrir={onAbrir} onCerrar={() => setTpSel(null)} />}</td></tr>}
              </Fragment>
            ))}</tbody>
          </table>
        </div>
      </details>}

      {ver('horas') && <details className="ix-sub">
        <summary><span>Horas por actividad · {textoMes(mes)}</span><span className="sub">{p.actividades.length} actividades</span></summary>
        <div className="dsp-tabla-wrap">
          <table className="dsp-tabla">
            <thead><tr><th>Actividad</th><th>Proyecto</th><th className="n">Horas</th><th className="n">% de sus horas</th></tr></thead>
            <tbody>{p.actividades.slice(0, 40).map((x, k) => <tr key={k}><td>{x.nombre}{x.indirecta && <span className="sub"> · indirecta</span>}</td><td>{x.proyecto}</td><td className="n">{h(x.h)}</td><td className="n">{pct(a.horas > 0 ? x.h / a.horas * 100 : null)}</td></tr>)}</tbody>
          </table>
        </div>
        {p.sinConcepto > 0 && <p className="sub">{p.sinConcepto} registros del mes sin concepto del contrato.</p>}
      </details>}

      {ver('generado') && p.lider.length > 0 && (
        <details className="ix-sub">
          <summary><span>Proyectos que lidera</span><span className="sub">{p.lider.length} proyectos · {p.atrasos.length} conceptos atrasados</span></summary>
          <div className="dsp-tabla-wrap">
            <table className="dsp-tabla">
              <thead><tr><th>Proyecto</th><th className="n">Proyectado del mes</th><th className="n">Estimado del mes</th><th className="n">Contrato estimado</th><th className="n">Horas reales / est.</th><th className="n">Eficiencia</th></tr></thead>
              <tbody>{p.lider.map(l => (
                <Fragment key={l.x.p.id}>
                <tr><td><span className="dsp-chev">{liderSel === l.x.p.id ? '▾' : '▸'}</span><a className="dsp-link" role="button" tabIndex={0} title="Concepto por concepto, horas por actividad y liga de actividades" onClick={() => setLiderSel(s => (s === l.x.p.id ? null : l.x.p.id))}>{l.x.p.name}</a></td><td className="n">{fmt(l.proyectadoMes)}</td><td className={`n ${l.proyectadoMes > 0 ? (l.estimadoMes >= l.proyectadoMes * 0.95 ? 'ok' : 'mal') : ''}`}>{fmt(l.estimadoMes)}</td><td className="n">{pct(l.avance)}</td><td className="n">{h(l.horasReales)} / {l.horasEstimadas ? h(l.horasEstimadas) : '—'}</td><td className="n">{l.eficiencia != null ? pct(l.eficiencia * 100) : '—'}</td></tr>
                {liderSel === l.x.p.id && <tr className="dsp-fila-detalle"><td colSpan={6}><ProyectoDetalle projectId={l.x.p.id} onAbrir={onAbrir} onCerrar={() => setLiderSel(null)} /></td></tr>}
                </Fragment>
              ))}</tbody>
            </table>
          </div>
        </details>
      )}

      {ver('horas') && p.rc && (p.rc.proyectos.length > 0 || p.rc.lider.length > 0) && (
        <details className="ix-sub">
          <summary><span>Avance contra horas (RC-OP-43)</span><span className="sub">su parte del avance contra sus horas · {textoMes(mes)}</span></summary>
          <div className="ix-figs ii-figs">
            <div className={`ix-fig ${tonoIdx(p.rc.indiceMes)}`}><div className="ix-fig-k">Su índice del mes</div><div className="ix-fig-n">{pct(p.rc.indiceMes)}</div><div className="sub">horas ganadas ÷ sus horas</div></div>
            <div className="ix-fig"><div className="ix-fig-k">Horas por punto de avance</div><div className="ix-fig-n">{p.rc.hpp != null ? h(p.rc.hpp) : '—'}</div><div className="sub">sus horas ÷ puntos de avance que le tocan</div></div>
            <div className={`ix-fig ${p.rc.pctBien == null ? '' : p.rc.pctBien >= 70 ? 'ok' : p.rc.pctBien >= 40 ? 'medio' : 'mal'}`}><div className="ix-fig-k">Horas en proyectos sanos</div><div className="ix-fig-n">{pct(p.rc.pctBien)}</div><div className="sub">proyectos con índice ≥ 95%</div></div>
            {p.rc.lider.length > 0 && <div className={`ix-fig ${tonoIdx(p.rc.indiceLider)}`}><div className="ix-fig-k">Índice de sus proyectos</div><div className="ix-fig-n">{pct(p.rc.indiceLider)}</div><div className="sub">{p.rc.liderBajo} de {p.rc.lider.length} abajo de 95%</div></div>}
            {p.rc.lider.length > 0 && <div className={`ix-fig ${p.rc.horasDeMas > 0.5 ? 'mal' : 'ok'}`}><div className="ix-fig-k">Horas de más en sus proyectos</div><div className="ix-fig-n">{h(p.rc.horasDeMas)}</div><div className="sub">horas reales − horas ganadas</div></div>}
          </div>
          {p.rc.proyectos.length > 0 && (
            <div className="dsp-tabla-wrap">
              <table className="dsp-tabla">
                <thead><tr><th>Proyecto</th><th className="n">Sus horas</th><th className="n">% del área</th><th className="n">Horas usadas</th><th className="n">Avance</th><th className="n">Índice</th></tr></thead>
                <tbody>{p.rc.proyectos.map(x => (
                  <tr key={x.f.clave}><td>{x.f.titulo}</td><td className="n">{h(x.h)}</td><td className="n">{pct(x.parte * 100)}</td><td className="n">{pct(x.f.pctHoras)}</td><td className="n">{pct(x.f.pctAvance)}</td><td className={`n ${tonoIdx(x.f.desviacion * 100)}`}>{pct(x.f.desviacion * 100)}</td></tr>
                ))}</tbody>
              </table>
            </div>
          )}
        </details>
      )}
    </div>
  )
}

export default function IndicadoresIndividuales() {
  const { profile } = useAuth()
  const permiso = useVeDesempeno(profile?.email)
  const automatico = mesAnteriorDe()
  const [mes, setMes] = useState(automatico)
  const [crudo, setCrudo] = useState(null)
  const [error, setError] = useState('')
  const [area, setArea] = useState('')
  const [busca, setBusca] = useState('')
  const [orden, setOrden] = useState('general')
  const cargar = useCallback((silencioso = false) => {
    if (!silencioso) setCrudo(null)
    return cargarIndividuales(mes).then(setCrudo).catch(e => setError(e.message || String(e)))
  }, [mes])
  useEffect(() => { if (permiso) cargar() }, [permiso, cargar])
  useEffect(() => (permiso ? cadaCincoMinutos(cargar) : undefined), [permiso, cargar])
  const res = useMemo(() => { try { return crudo ? calcularIndividuales(crudo) : null } catch (e) { console.error(e); return { error: e.message } } }, [crudo])
  const opciones = useMemo(() => Array.from({ length: 24 }, (_, k) => sumarMeses(automatico, 1 - k)), [automatico])

  if (permiso == null) return <div className="main"><div className="spinner" /></div>
  if (!permiso) return <div className="main"><div className="empty-state"><h3>Indicadores individuales</h3><p>Solo los ven coordinadores, área administrativa y Dirección.</p></div></div>

  const areas = res?.personas ? [...new Set(res.personas.map(p => p.area))].sort() : []
  const ORDEN = { general: p => -p.actual.generado, generado: p => -p.actual.generado, horas: p => -p.actual.horas, utilizacion: p => -(p.actual.utilizacion || 0) }
  const lista = (res?.personas || [])
    .filter(p => (!area || p.area === area) && (!busca || p.nombre.toLowerCase().includes(busca.toLowerCase())) && (p.actual.horas > 0 || p.activo))
    .sort((a, b) => { const fa = ORDEN[orden](a), fb = ORDEN[orden](b); return typeof fa === 'string' ? fa.localeCompare(fb) : fa - fb })

  return (
    <div className="main dsp ix">
      <div className="page-header">
        <div>
          <h1 className="page-title">Indicadores <span className="accent">individuales</span></h1>
          <div className="page-subtitle">Cada persona: horas, lo que generó{res?.veCostos ? ', costo y margen' : ''} · {textoMes(mes)}</div>
        </div>
        <div className="flex" style={{ gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <select className="input" value={mes} onChange={e => setMes(e.target.value)} aria-label="Mes">
            {opciones.map(m => <option key={m} value={m}>{textoMes(m)}{m === automatico ? ' (mes a reportar)' : m === opciones[0] ? ' (en curso)' : ''}</option>)}
          </select>
        </div>
      </div>

      <PestanasIndicadores />
      {error && <div className="card dsp-error">No se pudo cargar: {error}</div>}
      {res?.error && <div className="card dsp-error">No se pudo calcular: {res.error}</div>}
      {!res?.personas ? (!error && <div className="spinner" />) : (
        <RecargaDesempeno.Provider value={cargar}><VeDinero.Provider value={false}><DatosDesempeno.Provider value={crudo.datos}>
          <div className="card ix-portada">
            <h2>{res.equipo.personas} personas operativas con horas en {textoMes(mes).split(' ')[0].toLowerCase()}</h2>
            <p>Promedio por persona: {h(res.equipo.horas)}, utilización {pct(res.equipo.utilizacion)}, generado {fmt(res.equipo.generado)} ({res.equipo.porHora != null ? fmt(res.equipo.porHora) : '—'} por hora).
              {' '}<b>Generado</b> = lo estimado en el mes por el área de la persona en cada proyecto, repartido entre las horas de esa área en ese proyecto.
              {res.veCostos ? ' El costo sale de Finanzas; múltiplo = generado ÷ costo.' : ' Costo y margen solo los ven Dirección y Finanzas.'}</p>
          </div>

          <div className="ii-filtros">
            <input className="input" placeholder="Buscar persona" value={busca} onChange={e => setBusca(e.target.value)} aria-label="Buscar persona" />
            <select className="input" value={area} onChange={e => setArea(e.target.value)} aria-label="Área"><option value="">Todas las áreas</option>{areas.map(a => <option key={a}>{a}</option>)}</select>
            <select className="input" value={orden} onChange={e => setOrden(e.target.value)} aria-label="Qué ver">
              <option value="general">General</option><option value="generado">Más generado</option><option value="horas">Más horas</option><option value="utilizacion">Más utilización</option>
            </select>
          </div>

          <section className="card ix-sec">
            <div className="ii-cab"><span>Persona</span><span className="n">Horas</span><span className="n">Utilización</span><span className="n">Generado</span><span className="n">$/h</span>{res.veCostos && <><span className="n">Costo</span><span className="n">Múltiplo</span></>}</div>
            {lista.map(p => {
              const a = p.actual
              return (
                <details key={p.clave} className="ix-det ii-p">
                  <summary>
                    <span className={`ii-fila${res.veCostos ? ' costos' : ''}`}>
                      <span><b>{p.nombre}</b> <span className="sub">· {p.area}</span></span>
                      <span className="n">{h(a.horas)}</span>
                      <span className={`n ${tonoUtil(a.utilizacion)}`}>{pct(a.utilizacion)}</span>
                      <span className="n"><b>{fmt(a.generado)}</b></span>
                      <span className="n sub">{a.porHora != null ? fmt(a.porHora) : '—'}</span>
                      {res.veCostos && <><span className="n sub">{a.costo != null ? fmt(a.costo) : '—'}</span><span className={`n ${tonoMultiplo(a.multiplo)}`}>{a.multiplo != null ? `${num1(a.multiplo)}×` : '—'}</span></>}
                    </span>
                  </summary>
                  <Persona p={p} equipo={res.equipo} veCostos={res.veCostos} mes={mes} vista={orden} />
                </details>
              )
            })}
          </section>
        </DatosDesempeno.Provider></VeDinero.Provider></RecargaDesempeno.Provider>
      )}
    </div>
  )
}
