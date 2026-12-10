// Indicadores individuales: cada persona con sus horas desglosadas, lo que generó (su parte de lo estimado,
// repartido por horas) y, solo para quien ve costos (Dirección / Finanzas), su costo, margen y múltiplo.
import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../hooks/useAuth'
import { useVeDesempeno } from '../hooks/useVeDesempeno'
import { cargarIndividuales, calcularIndividuales } from '../lib/individuales'
import { fmt, num1, pctTxt } from '../lib/indicadores'
import { mesIso, sumarMeses, textoMes } from '../lib/proyecciones'

const mesAnteriorDe = () => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - 1); return mesIso(d) }
const h = v => `${num1(v || 0)} h`
const pct = v => pctTxt(v, v != null && Math.abs(v) < 10 ? 1 : 0)
const corto = m => textoMes(m).split(' ')[0].slice(0, 3)
const tonoMultiplo = m => (m == null ? '' : m >= 2.5 ? 'ok' : m >= 1.5 ? 'medio' : 'mal')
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

function Persona({ p, equipo, veCostos, mes }) {
  const a = p.actual
  const kpis = [
    ['Horas del mes', h(a.horas), `equipo: ${h(equipo.horas)} en promedio`],
    ['Utilización', pct(a.utilizacion), `horas ÷ ${h(a.cap)} de capacidad`, tonoUtil(a.utilizacion)],
    ['Horas directas', pct(a.horas > 0 ? a.directas / a.horas * 100 : null), `${h(a.directas)} a proyectos · ${h(a.indirectas)} indirectas`],
    ['Generado en el mes', fmt(a.generado), `su parte de lo estimado · equipo ${fmt(equipo.generado)}`],
    ['Generado por hora', a.porHora != null ? fmt(a.porHora) : '—', `equipo ${equipo.porHora != null ? fmt(equipo.porHora) : '—'}`],
    ...(veCostos ? [
      ['Costo del mes', a.costo != null ? fmt(a.costo) : 'sin capturar', a.costoHora != null ? `${fmt(a.costoHora)} por hora` : 'captúralo en Finanzas'],
      ['Margen', a.margen != null ? fmt(a.margen) : '—', 'generado − costo', a.margen == null ? '' : a.margen >= 0 ? 'ok' : 'mal'],
      ['Múltiplo', a.multiplo != null ? `${num1(a.multiplo)}×` : '—', 'generado ÷ costo (sano ≥ 2.5×)', tonoMultiplo(a.multiplo)],
    ] : []),
  ]
  return (
    <div className="ix-body">
      <div className="ix-figs ii-figs">
        {kpis.map(([k, v, s, t]) => <div key={k} className={`ix-fig ${t || ''}`}><div className="ix-fig-k">{k}</div><div className="ix-fig-n">{v}</div><div className="sub">{s}</div></div>)}
      </div>

      <details className="ix-sub" open>
        <summary><span>Últimos 12 meses</span><span className="sub">horas y generado por mes</span></summary>
        <div className="ii-dos">
          <div><b className="ii-t">Horas</b><Barras serie={p.porMes} campo="horas" formato={h} /></div>
          <div><b className="ii-t">Generado</b><Barras serie={p.porMes} campo="generado" formato={fmt} /></div>
        </div>
        <div className="dsp-tabla-wrap">
          <table className="dsp-tabla">
            <thead><tr><th>Mes</th><th className="n">Horas</th><th className="n">Indirectas</th><th className="n">Utilización</th><th className="n">Generado</th><th className="n">$/h</th>{veCostos && <><th className="n">Costo</th><th className="n">Margen</th><th className="n">Múltiplo</th></>}</tr></thead>
            <tbody>{[...p.porMes].reverse().filter(x => x.horas > 0 || x.generado > 0).map(x => (
              <tr key={x.mes}><td>{textoMes(x.mes)}</td><td className="n">{h(x.horas)}</td><td className="n">{h(x.indirectas)}</td><td className="n">{pct(x.utilizacion)}</td><td className="n">{fmt(x.generado)}</td><td className="n">{x.porHora != null ? fmt(x.porHora) : '—'}</td>
                {veCostos && <><td className="n">{x.costo != null ? fmt(x.costo) : '—'}</td><td className={`n ${x.margen == null ? '' : x.margen >= 0 ? 'ok' : 'mal'}`}>{x.margen != null ? fmt(x.margen) : '—'}</td><td className={`n ${tonoMultiplo(x.multiplo)}`}>{x.multiplo != null ? `${num1(x.multiplo)}×` : '—'}</td></>}</tr>
            ))}</tbody>
          </table>
        </div>
      </details>

      <details className="ix-sub">
        <summary><span>Horas por proyecto · {textoMes(mes)}</span><span className="sub">{a.proyectos.length} proyectos</span></summary>
        <div className="dsp-tabla-wrap">
          <table className="dsp-tabla">
            <thead><tr><th>Proyecto</th><th className="n">Horas</th><th className="n">% de sus horas</th><th className="n">% de las horas del proyecto</th><th className="n">Estimado del proyecto</th><th className="n">Su parte</th></tr></thead>
            <tbody>{a.proyectos.map((x, k) => (
              <tr key={k}><td>{x.nombre}{x.indirecto && <span className="sub"> · indirecto</span>}</td><td className="n">{h(x.h)}</td><td className="n">{pct(a.horas > 0 ? x.h / a.horas * 100 : null)}</td><td className="n">{x.pctHorasProyecto != null ? pct(x.pctHorasProyecto) : '—'}</td><td className="n">{x.x ? fmt(x.estimadoProyecto) : '—'}</td><td className="n"><b>{x.x ? fmt(x.generado) : '—'}</b></td></tr>
            ))}</tbody>
          </table>
        </div>
      </details>

      <details className="ix-sub">
        <summary><span>Horas por actividad · {textoMes(mes)}</span><span className="sub">{p.actividades.length} actividades</span></summary>
        <div className="dsp-tabla-wrap">
          <table className="dsp-tabla">
            <thead><tr><th>Actividad</th><th>Proyecto</th><th className="n">Horas</th><th className="n">% de sus horas</th></tr></thead>
            <tbody>{p.actividades.slice(0, 40).map((x, k) => <tr key={k}><td>{x.nombre}{x.indirecta && <span className="sub"> · indirecta</span>}</td><td>{x.proyecto}</td><td className="n">{h(x.h)}</td><td className="n">{pct(a.horas > 0 ? x.h / a.horas * 100 : null)}</td></tr>)}</tbody>
          </table>
        </div>
        {p.sinConcepto > 0 && <p className="sub">{p.sinConcepto} registros del mes sin concepto del contrato.</p>}
      </details>

      {p.lider.length > 0 && (
        <details className="ix-sub">
          <summary><span>Proyectos que lidera</span><span className="sub">{p.lider.length} proyectos · {p.atrasos.length} conceptos atrasados</span></summary>
          <div className="dsp-tabla-wrap">
            <table className="dsp-tabla">
              <thead><tr><th>Proyecto</th><th className="n">Proyectado del mes</th><th className="n">Estimado del mes</th><th className="n">Contrato estimado</th><th className="n">Horas reales / est.</th><th className="n">Eficiencia</th></tr></thead>
              <tbody>{p.lider.map(l => (
                <tr key={l.x.p.id}><td>{l.x.p.name}</td><td className="n">{fmt(l.proyectadoMes)}</td><td className={`n ${l.proyectadoMes > 0 ? (l.estimadoMes >= l.proyectadoMes * 0.95 ? 'ok' : 'mal') : ''}`}>{fmt(l.estimadoMes)}</td><td className="n">{pct(l.avance)}</td><td className="n">{h(l.horasReales)} / {l.horasEstimadas ? h(l.horasEstimadas) : '—'}</td><td className="n">{l.eficiencia != null ? pct(l.eficiencia * 100) : '—'}</td></tr>
              ))}</tbody>
            </table>
          </div>
        </details>
      )}
    </div>
  )
}

export default function IndicadoresIndividuales() {
  const navigate = useNavigate()
  const { profile } = useAuth()
  const permiso = useVeDesempeno(profile?.email)
  const automatico = mesAnteriorDe()
  const [mes, setMes] = useState(automatico)
  const [crudo, setCrudo] = useState(null)
  const [error, setError] = useState('')
  const [area, setArea] = useState('')
  const [busca, setBusca] = useState('')
  const [orden, setOrden] = useState('generado')
  useEffect(() => { if (permiso) { setCrudo(null); cargarIndividuales(mes).then(setCrudo).catch(e => setError(e.message || String(e))) } }, [permiso, mes])
  const res = useMemo(() => { try { return crudo ? calcularIndividuales(crudo) : null } catch (e) { console.error(e); return { error: e.message } } }, [crudo])
  const opciones = useMemo(() => Array.from({ length: 24 }, (_, k) => sumarMeses(automatico, 1 - k)), [automatico])

  if (permiso == null) return <div className="main"><div className="spinner" /></div>
  if (!permiso) return <div className="main"><div className="empty-state"><h3>Indicadores individuales</h3><p>Solo los ven coordinadores, área administrativa y Dirección.</p></div></div>

  const areas = res?.personas ? [...new Set(res.personas.map(p => p.area))].sort() : []
  const ORDEN = { generado: p => -p.actual.generado, horas: p => -p.actual.horas, utilizacion: p => -(p.actual.utilizacion || 0), multiplo: p => -(p.actual.multiplo ?? -1), nombre: p => p.nombre }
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
          <button className="btn btn-outline" onClick={() => navigate('/indicadores')}>Indicadores del mes</button>
          <select className="input" value={mes} onChange={e => setMes(e.target.value)} aria-label="Mes">
            {opciones.map(m => <option key={m} value={m}>{textoMes(m)}{m === automatico ? ' (mes a reportar)' : m === opciones[0] ? ' (en curso)' : ''}</option>)}
          </select>
        </div>
      </div>

      {error && <div className="card dsp-error">No se pudo cargar: {error}</div>}
      {res?.error && <div className="card dsp-error">No se pudo calcular: {res.error}</div>}
      {!res?.personas ? (!error && <div className="spinner" />) : (
        <>
          <div className="card ix-portada">
            <h2>{res.equipo.personas} personas operativas con horas en {textoMes(mes).split(' ')[0].toLowerCase()}</h2>
            <p>Promedio por persona: {h(res.equipo.horas)}, utilización {pct(res.equipo.utilizacion)}, generado {fmt(res.equipo.generado)} ({res.equipo.porHora != null ? fmt(res.equipo.porHora) : '—'} por hora).
              {' '}<b>Generado</b> = la parte de lo estimado de cada proyecto en el mes que le toca a la persona según sus horas en ese proyecto.
              {res.veCostos ? ' El costo sale de Finanzas; múltiplo = generado ÷ costo.' : ' Costo y margen solo los ven Dirección y Finanzas.'}</p>
          </div>

          <div className="ii-filtros">
            <input className="input" placeholder="Buscar persona" value={busca} onChange={e => setBusca(e.target.value)} aria-label="Buscar persona" />
            <select className="input" value={area} onChange={e => setArea(e.target.value)} aria-label="Área"><option value="">Todas las áreas</option>{areas.map(a => <option key={a}>{a}</option>)}</select>
            <select className="input" value={orden} onChange={e => setOrden(e.target.value)} aria-label="Ordenar por">
              <option value="generado">Más generado</option><option value="horas">Más horas</option><option value="utilizacion">Más utilización</option>{res.veCostos && <option value="multiplo">Mejor múltiplo</option>}<option value="nombre">Nombre</option>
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
                  <Persona p={p} equipo={res.equipo} veCostos={res.veCostos} mes={mes} />
                </details>
              )
            })}
          </section>
        </>
      )}
    </div>
  )
}
