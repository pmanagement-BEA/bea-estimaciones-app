import { Fragment, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { fmtMoney } from '../utils/format'
import { puedeVerDesempeno, cargarDesempeno, calcularDesempeno, AREAS } from '../lib/desempeno'
import { COLOR_AREA, textoMes, textoMesCorto, mesIso, nombreCorto, responsables } from '../lib/proyecciones'
import { useAuth } from '../hooks/useAuth'
import { num } from '../lib/track'
import { analisisRC, rcPersona } from '../lib/rcop43'
import { DatosDesempeno, RecargaDesempeno, VeDinero, ProyectoDetalle, DesgloseConceptos } from '../components/DesempenoProyecto'

const REFRESCO_MS = 5 * 60 * 1000
const VISTAS = [['general', 'General'], ['area', 'Por área'], ['individual', 'Individual']]

// ── Formatos ────────────────────────────────────────────────────────────────
const dinero = (n, moneda = 'MXN') => fmtMoney(Math.round(n || 0), moneda).replace(/\.00$/, '')
/** { MXN, USD } → "$1,234 + USD 500" */
function mon(o = {}) {
  const partes = []
  if (o.MXN || !o.USD) partes.push(dinero(o.MXN || 0, 'MXN'))
  if (o.USD) partes.push(dinero(o.USD, 'USD'))
  return partes.join(' + ')
}
const pct = (n, dec = 0) => (n === null || n === undefined || isNaN(n) ? '—' : `${num(n, dec)}%`)
const hrs = (n, dec = 0) => `${num(n || 0, dec)} h`
const fechaLarga = f => new Date(f + 'T12:00:00').toLocaleDateString('es-MX', { day: 'numeric', month: 'short', year: 'numeric' })
/** Dirección General (puesto en el Directorio): la única que ve los $/h. */
const esDireccionGeneral = puesto => /direcci[oó]n general|director(a)? general|\bceo\b|\bdg\b/i.test(puesto || '')
const semaforo = (v, bien, regular) => (v === null || v === undefined ? '' : v >= bien ? 'ok' : v >= regular ? 'medio' : 'mal')

// ── Piezas ──────────────────────────────────────────────────────────────────
function Kpi({ etiqueta, valor, sub, tono, ayuda, onClick }) {
  return (
    <div className={`stat-box dsp-kpi ${tono || ''}${onClick ? ' clic' : ''}`} onClick={onClick} role={onClick ? 'button' : undefined} tabIndex={onClick ? 0 : undefined}
      onKeyDown={onClick ? e => e.key === 'Enter' && onClick() : undefined}>
      <div className="stat-label" title={ayuda}>{etiqueta}{ayuda && <span className="dsp-ayuda" aria-hidden="true">ⓘ</span>}</div>
      <div className="stat-value">{valor}</div>
      {sub && <div className="stat-sub">{sub}</div>}
    </div>
  )
}

/** Encabezado de columna con descripción al pasar el cursor */
const Th = ({ children, ayuda, n }) => <th className={n ? 'n' : undefined} title={ayuda}>{children}{ayuda && <span className="dsp-ayuda" aria-hidden="true">ⓘ</span>}</th>

function Barra({ valor, max = 100, color }) {
  const w = Math.max(0, Math.min(100, (valor || 0) / (max || 1) * 100))
  return <span className="dsp-barra"><span style={{ width: `${w}%`, background: color || 'var(--green)' }} /></span>
}

/** Cuadro flotante al pasar el mouse por una columna de las gráficas */
function Flotante({ x, W, titulo, lineas }) {
  if (!titulo) return null
  const izq = x / W * 100
  return (
    <div className="dsp-flot" style={izq > 60 ? { right: `${100 - izq}%` } : { left: `${izq}%` }} role="tooltip">
      <b>{titulo}</b>
      {lineas.length ? <ul>{lineas.map((l, k) => <li key={k}><span>{l[0]}</span><em>{l[1]}</em></li>)}</ul> : <div className="sub">Sin detalle</div>}
    </div>
  )
}

/** Proyectado vs estimado (MXN) por mes; al pasar el mouse dice qué proyectos lo forman */
function GraficaCobro({ tendencia, moneda = 'MXN', detalle }) {
  const [hover, setHover] = useState(null)
  const max = Math.max(1, ...tendencia.map(t => Math.max(t.cobrado[moneda] || 0, t.proyectado[moneda] || 0)))
  const W = 720, Hh = 180, pad = 26, ancho = (W - pad) / tendencia.length
  const t = hover != null ? tendencia[hover] : null
  return (
    <div className="dsp-graf" onMouseLeave={() => setHover(null)}>
      <svg className="dsp-grafica" viewBox={`0 0 ${W} ${Hh + 22}`} role="img" aria-label={`Proyectado contra estimado por mes en ${moneda}`}>
        {[0.25, 0.5, 0.75, 1].map(f => <line key={f} x1={pad} x2={W} y1={Hh - f * Hh + 4} y2={Hh - f * Hh + 4} className="dsp-guia" />)}
        {tendencia.map((t, i) => {
          const x = pad + i * ancho, bw = Math.min(16, ancho / 3)
          const hp = (t.proyectado[moneda] || 0) / max * Hh, hc = (t.cobrado[moneda] || 0) / max * Hh
          return (
            <g key={t.mes} className={hover === i ? 'hover' : ''}>
              <rect x={x + ancho / 2 - bw - 1} y={Hh - hp + 4} width={bw} height={hp} rx="2" className="dsp-b-proy" />
              <rect x={x + ancho / 2 + 1} y={Hh - hc + 4} width={bw} height={hc} rx="2" className="dsp-b-cob" />
              <text x={x + ancho / 2} y={Hh + 18} textAnchor="middle" className="dsp-eje">{textoMesCorto(t.mes)}</text>
              <rect x={x} y={0} width={ancho} height={Hh + 22} fill="transparent" onMouseEnter={() => setHover(i)} />
            </g>
          )
        })}
        <text x={pad - 4} y={12} textAnchor="end" className="dsp-eje">{num(max / 1000)}k</text>
      </svg>
      {t && <Flotante x={pad + hover * ancho + ancho / 2} W={W} titulo={`${textoMes(t.mes)} · proyectado ${dinero(t.proyectado[moneda], moneda)} · estimado ${dinero(t.cobrado[moneda], moneda)}`} lineas={detalle ? detalle(t.mes) : []} />}
    </div>
  )
}

/** Horas por mes: directas + indirectas apiladas; al pasar el mouse dice en qué se fueron */
function GraficaHoras({ tendencia, detalle }) {
  const [hover, setHover] = useState(null)
  const max = Math.max(1, ...tendencia.map(t => t.horas))
  const W = 720, Hh = 120, pad = 26, ancho = (W - pad) / tendencia.length
  const t = hover != null ? tendencia[hover] : null
  return (
    <div className="dsp-graf" onMouseLeave={() => setHover(null)}>
      <svg className="dsp-grafica" viewBox={`0 0 ${W} ${Hh + 22}`} role="img" aria-label="Horas registradas por mes y % de indirectas">
        {tendencia.map((t, i) => {
          const x = pad + i * ancho, bw = Math.min(26, ancho * 0.6)
          const hd = (t.horas - t.indirectas) / max * Hh, hi = t.indirectas / max * Hh
          return (
            <g key={t.mes} className={hover === i ? 'hover' : ''}>
              <rect x={x + (ancho - bw) / 2} y={Hh - hd - hi + 4} width={bw} height={hi} className="dsp-b-ind" />
              <rect x={x + (ancho - bw) / 2} y={Hh - hd + 4} width={bw} height={hd} className="dsp-b-dir" />
              {t.horas > 0 && <text x={x + ancho / 2} y={Math.max(9, Hh - hd - hi)} textAnchor="middle" className="dsp-eje dsp-pct">{num(t.indirectas / t.horas * 100)}%</text>}
              <text x={x + ancho / 2} y={Hh + 18} textAnchor="middle" className="dsp-eje">{textoMesCorto(t.mes)}</text>
              <rect x={x} y={0} width={ancho} height={Hh + 22} fill="transparent" onMouseEnter={() => setHover(i)} />
            </g>
          )
        })}
        <text x={pad - 4} y={12} textAnchor="end" className="dsp-eje">{num(max)}</text>
      </svg>
      {t && <Flotante x={pad + hover * ancho + ancho / 2} W={W} titulo={`${textoMes(t.mes)} · ${hrs(t.horas, 1)} (${hrs(t.indirectas, 1)} indirectas)`} lineas={detalle ? detalle(t.mes) : []} />}
    </div>
  )
}

/** En qué proyectos se fueron las horas de un grupo de personas en un mes (para el cuadro flotante) */
function useDetalleHoras(personas) {
  const datos = useContext(DatosDesempeno)
  const nombres = useMemo(() => new Map((datos?.tps || []).map(t => [String(t.id), t.nombre])), [datos])
  return mes => {
    const suma = {}
    for (const g of personas) for (const [id, h] of Object.entries(g.meses[mes]?.porProyecto || {})) suma[id] = (suma[id] || 0) + h
    const filas = Object.entries(suma).sort((a, b) => b[1] - a[1])
    const top = filas.slice(0, 8).map(([id, h]) => [nombres.get(String(id)) || 'Proyecto', hrs(h, 1)])
    const resto = filas.slice(8).reduce((a, f) => a + f[1], 0)
    return resto > 0.05 ? [...top, [`${filas.length - 8} proyectos más`, hrs(resto, 1)]] : top
  }
}

/** Qué proyectos forman lo cobrado y lo proyectado de un mes */
function detalleCobro(proyectos, area) {
  return mes => {
    const filas = proyectos.map(x => {
      const cob = area ? x.cobradoMeses[mes]?.[area] || 0 : Object.values(x.cobradoMeses[mes] || {}).reduce((a, b) => a + b, 0)
      const pro = area ? x.proyectadoMeses[mes]?.[area] || 0 : Object.values(x.proyectadoMeses[mes] || {}).reduce((a, b) => a + b, 0)
      return { x, cob, pro }
    }).filter(f => f.cob > 0.5 || f.pro > 0.5).sort((a, b) => b.cob - a.cob || b.pro - a.pro)
    return filas.slice(0, 8).map(f => [f.x.p.name.split(/[_ ]/)[0].slice(0, 28) + ' ' + (f.x.p.name.split('_').slice(1).join(' ').slice(0, 22)), `${f.cob > 0.5 ? dinero(f.cob, f.x.moneda) : '$0'} / ${dinero(f.pro, f.x.moneda)}`])
  }
}

function Leyenda({ items }) {
  return <div className="dsp-leyenda">{items.map(([c, t]) => <span key={t}><i className={c} />{t}</span>)}</div>
}

function TablaProyectos({ filas, area, onAbrir }) {
  const [abierto, setAbierto] = useState(null)
  const veDinero = useContext(VeDinero)
  const enCurso = useContext(DatosDesempeno)?.mes === mesIso(new Date())
  if (!filas.length) return <p className="dsp-vacio">Sin proyectos activos.</p>
  return (
    <div className="dsp-tabla-wrap">
      <table className="dsp-tabla">
        <thead><tr>
          <Th>Proyecto</Th><Th ayuda={area ? 'Quien lleva el área en el proyecto' : 'Líder del proyecto en el equipo de la app'}>{area ? 'Responsable del área' : 'Líder de proyecto'}</Th>
          <Th n ayuda="Lo estimado acumulado ÷ lo contratado">Contrato ya estimado</Th><Th n ayuda="Lo que se proyectó estimar este mes">Proyectado mes</Th><Th n ayuda="Lo que se estimó (enviado) este mes">Estimado mes</Th>
          <Th n ayuda="Horas registradas (Toggl + Track) contra las horas del contrato">Horas reales / est.</Th><Th n ayuda="(avance × horas estimadas) ÷ horas reales; arriba de 100% va mejor que lo planeado">Eficiencia</Th>
          {veDinero && <Th n ayuda="Lo estimado acumulado ÷ horas reales (solo Dirección General)">$/h</Th>}<Th ayuda="Fecha de fin del proyecto; si no tiene, el último mes con proyección">Fecha de cierre</Th>
        </tr></thead>
        <tbody>
          {filas.map(x => {
            const avance = area ? x.areaAvance?.[area]?.pct ?? null : x.avance
            const proy = area ? x.proyectadoMes[area] || 0 : x.proyectadoMesTotal
            const cob = area ? x.cobradoMes[area] || 0 : x.cobradoMesTotal
            const ef = x.eficiencia === null ? null : x.eficiencia * 100
            return (
              <Fragment key={x.p.id}>
              <tr className={`dsp-fila${abierto === x.p.id ? ' abierta' : ''}`} onClick={() => setAbierto(abierto === x.p.id ? null : x.p.id)} title="Ver desglose por concepto e indicadores">
                <td><span className="dsp-chev">{abierto === x.p.id ? '▾' : '▸'}</span><a className="dsp-link">{x.p.name}</a>{!x.ligado && <span className="dsp-tag" title="Sin proyecto ligado en Track">sin horas</span>}</td>
                <td className="sub">{area ? (x.responsablesArea?.[area] || []).map(r => r.nombre).join(', ') || '—' : x.lider || '—'}</td>
                <td className="n"><Barra valor={avance} /> {pct(avance)}</td>
                <td className="n">{proy ? dinero(proy, x.moneda) : '—'}</td>
                <td className={`n ${proy > 0 && !enCurso ? semaforo(cob / proy * 100, 95, 60) : ''}`}>{cob ? dinero(cob, x.moneda) : '—'}</td>
                <td className="n">{x.horasReales ? hrs(x.horasReales) : '—'}{x.horasEstimadas ? <span className="sub"> / {hrs(x.horasEstimadas)}</span> : null}</td>
                <td className={`n ${semaforo(ef, 100, 80)}`}>{pct(ef)}</td>
                {veDinero && <td className="n">{x.porHora ? dinero(x.porHora, x.moneda) : '—'}</td>}
                <td className="cierre">{x.fechaCierre ? fechaLarga(x.fechaCierre) : x.termino ? <>{textoMes(x.termino)} <span className="dsp-tag" title="Último mes con proyección">proy.</span></> : <span className="sub">{x.porEstimar > 0.5 ? 'Sin proyección' : 'Cobrado'}</span>}</td>
              </tr>
              {abierto === x.p.id && <tr className="dsp-fila-detalle"><td colSpan={veDinero ? 9 : 8}><ProyectoDetalle projectId={x.p.id} onAbrir={onAbrir} onCerrar={() => setAbierto(null)} /></td></tr>}
              </Fragment>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

function TablaAtrasos({ atrasos, onAbrir }) {
  if (!atrasos.length) return <p className="dsp-vacio">Nada atrasado: todo lo proyectado con monto en meses pasados ya se estimó.</p>
  return (
    <div className="dsp-tabla-wrap">
      <table className="dsp-tabla">
        <thead><tr><Th>Proyecto</Th><Th>Líder de proyecto</Th><Th>Concepto</Th><Th>Área</Th><Th ayuda="Mes en que se proyectó estimar el concepto (su última proyección con monto)">Proyectado para</Th><Th n ayuda="Meses que han pasado desde entonces sin estimarse">Atraso</Th><Th n>Monto proyectado</Th><Th ayuda="La causa que se escribió en la casilla ¿Atraso? de la estimación">Causa</Th></tr></thead>
        <tbody>
          {atrasos.map((a, i) => (
            <tr key={i}>
              <td><a className="dsp-link" onClick={() => onAbrir(a.proyecto)}>{a.proyecto.name}</a></td>
              <td className="sub">{a.lider || '—'}</td>
              <td><b>{a.concepto?.key}</b> <span className="sub">{a.concepto?.description}</span></td>
              <td><i className="dsp-punto" style={{ background: COLOR_AREA[a.area] }} />{a.area}</td>
              <td>{textoMes(a.mes)}</td>
              <td className={`n ${a.meses >= 3 ? 'mal' : 'medio'}`}>{a.meses} {a.meses === 1 ? 'mes' : 'meses'}</td>
              <td className="n">{dinero(a.monto, a.moneda)}</td>
              <td className={a.causa ? '' : 'sub'}>{a.causa || 'Sin causa capturada'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function Alertas({ alertas }) {
  if (!alertas.length) return <p className="dsp-vacio">Sin errores de captura.</p>
  const grupos = {}
  for (const a of alertas) (grupos[a.tipo] ||= []).push(a)
  return (
    <div className="dsp-alertas">
      {Object.entries(grupos).map(([tipo, lista]) => (
        <div key={tipo} className="dsp-alerta">
          <div><b>{tipo}</b> <span className="dsp-tag">{lista.length}</span></div>
          <ul>{lista.map((a, i) => <li key={i}>{a.texto}</li>)}</ul>
        </div>
      ))}
    </div>
  )
}

function TablaPersonas({ personas, onElegir, cobradoDe }) {
  return (
    <div className="dsp-tabla-wrap">
      <table className="dsp-tabla">
        <thead><tr><th>Persona</th><th>Área</th><th className="n">Horas</th><th className="n">Directas</th><th className="n">Indirectas</th><Th n ayuda="Horas registradas ÷ (días hábiles × 8 h)">Utilización</Th><Th n ayuda="Registros del mes en proyectos con contrato sin concepto">Sin concepto</Th>{cobradoDe && <Th n ayuda="Lo estimado este mes en el área de los proyectos donde es responsable">Estimado del mes</Th>}</tr></thead>
        <tbody>
          {personas.map(g => (
            <tr key={g.clave}>
              <td><a className="dsp-link" onClick={() => onElegir(g.clave)}>{nombreCorto(g.nombre)}</a></td>
              <td className="sub">{g.area || 'Sin área'}</td>
              <td className="n">{hrs(g.horas, 1)}</td>
              <td className="n">{hrs(g.directas, 1)}</td>
              <td className={`n ${g.horas > 0 && g.pctIndirectas > 40 ? 'mal' : ''}`}>{pct(g.pctIndirectas)}</td>
              <td className={`n ${semaforo(g.utilizacion, 85, 60)}`}><Barra valor={g.utilizacion} max={110} /> {pct(g.utilizacion)}</td>
              <td className={`n ${g.sinConcepto ? 'medio' : ''}`}>{g.sinConcepto || '—'}</td>
              {cobradoDe && (() => { const c = cobradoDe(g); return <td className="n fuerte" title={c.detalle}>{c.total > 0.5 ? dinero(c.total) : '—'}</td> })()}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function Seccion({ titulo, sub, children, id }) {
  return (
    <section className="card dsp-seccion" id={id}>
      <div className="dsp-seccion-tit"><h3>{titulo}</h3>{sub && <span className="sub">{sub}</span>}</div>
      {children}
    </section>
  )
}

function IssuesLog() {
  return (
    <Seccion titulo="Issues log" sub="Próximamente">
      <p className="dsp-vacio">Aquí se cargará el issues log de cada proyecto (abiertos, cerrados y antigüedad por responsable) para medir el seguimiento de Cx.</p>
    </Seccion>
  )
}

// ── Vistas ──────────────────────────────────────────────────────────────────
function PorEstimar({ o }) {
  return <span className="dsp-monedas"><span>{dinero(o.MXN || 0, 'MXN')}<small>MXN</small></span>{o.USD ? <span>{dinero(o.USD, 'USD')}<small>USD</small></span> : null}</span>
}

function VistaGeneral({ r, onAbrir, onPersona }) {
  const t = r.totales
  const detHorasGeneral = useDetalleHoras(r.personas)
  const [verErrores, setVerErrores] = useState(true)
  const enCurso = r.mes === mesIso(new Date())
  const irAErrores = () => { setVerErrores(true); setTimeout(() => document.getElementById('errores-captura')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 0) }
  return (
    <>
      <div className="summary-grid dsp-kpis">
        <Kpi etiqueta="Estimado del mes" valor={mon(t.cobrado)} sub={`de ${mon(t.proyectado)} proyectado${enCurso ? ' · el mes sigue abierto' : ''}`}
          ayuda="Suma de las estimaciones Enviadas cuyo periodo cae en este mes. Se compara contra lo proyectado en Proyecciones." />
        <Kpi etiqueta="% de lo proyectado ya estimado" valor={pct(t.cumplimiento)} sub="estimado ÷ proyectado (MXN)" tono={enCurso ? '' : semaforo(t.cumplimiento, 95, 60)}
          ayuda="Cuánto de lo que se prometió estimar este mes ya se estimó. 100% = se cumplió la proyección. Mientras el mes sigue abierto no se pinta en rojo." />
        <Kpi etiqueta="Por estimar" valor={<PorEstimar o={t.porEstimar} />} sub={`${t.proyectosActivos} ${t.proyectosActivos === 1 ? 'proyecto activo' : 'proyectos activos'}`}
          ayuda="Lo contratado en proyectos activos que todavía no se ha estimado. Pesos y dólares por separado." />
        <Kpi etiqueta="Proyectos con atraso" valor={t.atrasados} sub={`${r.atrasos.length} ${r.atrasos.length === 1 ? 'concepto proyectado' : 'conceptos proyectados'} en meses pasados sin estimar`} tono={t.atrasados ? 'mal' : 'ok'}
          ayuda="Automático: conceptos cuya última proyección con monto quedó en un mes que ya pasó y siguen sin estimarse. Si se reprograman a un mes futuro dejan de contar." />
        <Kpi etiqueta="Horas del mes" valor={hrs(t.horas)} sub={`${t.habiles} días hábiles · ${pct(t.pctIndirectas)} indirectas`}
          ayuda="Horas registradas este mes en Toggl y Track por todo el equipo. Indirectas = proyectos internos (000-, 002-, …)." />
        <Kpi etiqueta="Utilización del equipo" valor={pct(t.utilizacion)} sub="horas ÷ (días hábiles × 8 h × personas)" tono={enCurso ? '' : semaforo(t.utilizacion, 85, 60)}
          ayuda="Qué parte del tiempo disponible del equipo quedó registrada. 100% = cada persona registró 8 h por día hábil." />
        <Kpi etiqueta="Contrato ya estimado" valor={pct(t.avance)} sub={`${mon(t.acumulado)} de ${mon(t.contratado)}`}
          ayuda="De todo lo contratado en proyectos activos, cuánto ya se estimó (en pesos). No es el avance de obra, es cuánto del contrato ya se convirtió en estimaciones." />
        <Kpi etiqueta="Errores de captura" valor={r.alertas.length} sub={r.alertas.length ? 'clic para verlos' : 'todo capturado'} tono={r.alertas.length ? 'medio' : 'ok'} onClick={r.alertas.length ? irAErrores : undefined}
          ayuda="Datos mal capturados o incompletos que hacen que este reporte no cuadre: estimaciones vacías, proyectos sin líder, horas sin área o sin concepto, etc." />
      </div>

      {r.alertas.length > 0 && (
        <section className="card dsp-seccion dsp-errores" id="errores-captura">
          <div className="dsp-seccion-tit" role="button" tabIndex={0} onClick={() => setVerErrores(v => !v)} onKeyDown={e => e.key === 'Enter' && setVerErrores(v => !v)} style={{ cursor: 'pointer' }}>
            <h3><span className="dsp-chev">{verErrores ? '▾' : '▸'}</span>Errores de captura <span className="dsp-tag">{r.alertas.length}</span></h3>
            <span className="sub">corrígelos para que los números cuadren · {verErrores ? 'clic para ocultar' : 'clic para ver'}</span>
          </div>
          {verErrores && <Alertas alertas={r.alertas} />}
        </section>
      )}

      <div className="dsp-dos">
        <Seccion titulo="Proyectado vs estimado" sub="últimos 12 meses · MXN">
          <GraficaCobro tendencia={r.tendencia} detalle={detalleCobro(r.proyectos)} />
          <Leyenda items={[['dsp-b-proy', 'Proyectado'], ['dsp-b-cob', 'Estimado']]} />
        </Seccion>
        <Seccion titulo="Horas del equipo" sub="Toggl + Track · el % es la parte indirecta">
          <GraficaHoras tendencia={r.tendencia} detalle={detHorasGeneral} />
          <Leyenda items={[['dsp-b-dir', 'Directas'], ['dsp-b-ind', 'Indirectas']]} />
        </Seccion>
      </div>

      <Seccion titulo="Por área" sub={textoMes(r.mes)}>
        <div className="dsp-tabla-wrap">
          <table className="dsp-tabla">
            <thead><tr><Th>Área</Th><Th n ayuda="De lo contratado en proyectos activos del área, cuánto ya se estimó">Contrato ya estimado</Th><Th n ayuda="Lo que se proyectó estimar este mes">Proyectado</Th><Th n ayuda="Lo que se estimó (enviado) este mes">Estimado</Th><Th n ayuda="Estimado ÷ proyectado del mes (MXN)">% de lo proyectado</Th><Th n>Horas</Th><Th n ayuda="Horas ÷ capacidad de la gente del área">Utilización</Th><Th n ayuda="Conceptos proyectados en meses pasados que siguen sin estimarse">Con atraso</Th></tr></thead>
            <tbody>
              {r.areas.map(a => (
                <tr key={a.area}>
                  <td><i className="dsp-punto" style={{ background: COLOR_AREA[a.area] }} />{a.area}</td>
                  <td className="n"><Barra valor={a.avance} color={COLOR_AREA[a.area]} /> {pct(a.avance)}</td>
                  <td className="n">{mon(a.proyectado)}</td>
                  <td className="n">{mon(a.cobrado)}</td>
                  <td className={`n ${enCurso ? '' : semaforo(a.cumplimiento, 95, 60)}`}>{pct(a.cumplimiento)}</td>
                  <td className="n">{hrs(a.horas)}</td>
                  <td className={`n ${enCurso ? '' : semaforo(a.utilizacion, 85, 60)}`}>{pct(a.utilizacion)}</td>
                  <td className={`n ${a.atrasos.length ? 'mal' : ''}`}>{a.atrasos.length || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Seccion>

      <Seccion titulo="Proyectos activos" sub="contrato estimado, estimado del mes, horas y eficiencia · clic en un proyecto para ver su desglose">
        <TablaProyectos filas={[...r.proyectos].sort((a, b) => b.proyectadoMesTotal - a.proyectadoMesTotal || a.p.name.localeCompare(b.p.name))} onAbrir={onAbrir} />
      </Seccion>
      <Seccion titulo="Conceptos con atraso" sub="su última proyección con monto ya pasó y siguen sin estimarse"><TablaAtrasos atrasos={r.atrasos} onAbrir={onAbrir} /></Seccion>
      <Seccion titulo="Equipo" sub={textoMes(r.mes)}><TablaPersonas personas={r.personas.filter(g => g.activo || g.horas)} onElegir={onPersona} /></Seccion>
      <IssuesLog />
    </>
  )
}

function VistaArea({ r, area, onAbrir, onPersona }) {
  const enCurso = r.mes === mesIso(new Date())
  const a = r.areas.find(x => x.area === area)
  const detHoras = useDetalleHoras(a?.personas || [])
  if (!a) return null
  // Cobrado del mes por persona: lo del área en los proyectos donde es responsable
  const cobradoDe = g => {
    const mios = a.proyectos.filter(x => (x.responsablesArea?.[area] || []).some(r => r.email === String(g.email || '').toLowerCase()))
    const total = mios.reduce((s, x) => s + (x.moneda === 'MXN' ? x.cobradoMes[area] || 0 : 0), 0)
    const detalle = mios.filter(x => x.cobradoMes[area] > 0.5).map(x => `${x.p.name}: ${dinero(x.cobradoMes[area], x.moneda)}`).join('\n') || `Responsable de ${mios.length} proyectos del área`
    return { total, detalle }
  }
  const tendencia = r.tendencia.map(t => {
    const cobrado = {}, proyectado = {}
    for (const x of r.proyectos) {
      if (x.cobradoMeses[t.mes]?.[area]) cobrado[x.moneda] = (cobrado[x.moneda] || 0) + x.cobradoMeses[t.mes][area]
      if (x.proyectadoMeses[t.mes]?.[area]) proyectado[x.moneda] = (proyectado[x.moneda] || 0) + x.proyectadoMeses[t.mes][area]
    }
    const horas = a.personas.reduce((s, g) => s + (g.meses[t.mes]?.total || 0), 0)
    const indirectas = a.personas.reduce((s, g) => s + (g.meses[t.mes]?.indirectas || 0), 0)
    return { mes: t.mes, cobrado, proyectado, horas, indirectas }
  })
  return (
    <>
      <div className="summary-grid dsp-kpis">
        <Kpi etiqueta="Estimado del mes" valor={mon(a.cobrado)} sub={`de ${mon(a.proyectado)} proyectado`} ayuda="Estimaciones Enviadas del área cuyo periodo cae en este mes." />
        <Kpi etiqueta="% de lo proyectado ya estimado" valor={pct(a.cumplimiento)} sub="estimado ÷ proyectado (MXN)" tono={enCurso ? '' : semaforo(a.cumplimiento, 95, 60)} ayuda="Cuánto de lo que el área prometió estimar este mes ya se estimó." />
        <Kpi etiqueta="Contrato ya estimado" valor={pct(a.avance)} sub={`${mon(a.acumulado)} de ${mon(a.contratado)}`} ayuda="De lo contratado del área en proyectos activos, cuánto ya se estimó." />
        <Kpi etiqueta="Conceptos con atraso" valor={a.atrasos.length} sub="proyectados en meses pasados sin estimar" tono={a.atrasos.length ? 'mal' : 'ok'} ayuda="Automático, con las proyecciones con monto que ya pasaron." />
        <Kpi etiqueta="Horas del mes" valor={hrs(a.horas)} sub={`${a.personas.length} personas · ${pct(a.horas ? a.indirectas / a.horas * 100 : 0)} indirectas`} ayuda="Horas registradas en Toggl y Track por la gente del área." />
        <Kpi etiqueta="Utilización" valor={pct(a.utilizacion)} sub="horas ÷ capacidad del área" tono={enCurso ? '' : semaforo(a.utilizacion, 85, 60)} ayuda="Qué parte del tiempo disponible del área quedó registrada." />
        <Kpi etiqueta="Proyectos con el área" valor={a.proyectos.length} sub="activos" ayuda="Proyectos activos con alcance, proyección o estimación del área." />
      </div>
      <div className="dsp-dos">
        <Seccion titulo="Proyectado vs estimado" sub={`${area} · MXN`}><GraficaCobro tendencia={tendencia} detalle={detalleCobro(r.proyectos, area)} /><Leyenda items={[['dsp-b-proy', 'Proyectado'], ['dsp-b-cob', 'Estimado']]} /></Seccion>
        <Seccion titulo="Horas del área" sub="el % es la parte indirecta"><GraficaHoras tendencia={tendencia} detalle={detHoras} /><Leyenda items={[['dsp-b-dir', 'Directas'], ['dsp-b-ind', 'Indirectas']]} /></Seccion>
      </div>
      <Seccion titulo="Personas del área" sub={textoMes(r.mes)}><TablaPersonas personas={a.personas} onElegir={onPersona} cobradoDe={cobradoDe} /></Seccion>
      <Seccion titulo="Proyectos" sub="montos y contrato estimado solo de esta área"><TablaProyectos filas={a.proyectos} area={area} onAbrir={onAbrir} /></Seccion>
      <Seccion titulo="Conceptos con atraso del área"><TablaAtrasos atrasos={a.atrasos} onAbrir={onAbrir} /></Seccion>
    </>
  )
}


/** Horas de la persona contra el dinero de cada proyecto, lado a lado; el desglose se abre debajo de la fila. */
function RepartoHorasLana({ r, g, tpSel, setTpSel, onAbrir }) {
  const veDinero = useContext(VeDinero)
  const [periodo, setPeriodo] = useState('mes')
  const [todos, setTodos] = useState(false)
  const meses = periodo === 'mes' ? [r.mes] : r.meses
  const porTp = {}
  for (const m of meses) for (const [id, h] of Object.entries(g.meses[m]?.porProyecto || {})) porTp[id] = (porTp[id] || 0) + h
  const proyPorId = new Map(r.todos.map(x => [x.p.id, x]))
  const datos = useContext(DatosDesempeno)
  const tpPorId = new Map((datos?.tps || []).map(t => [String(t.id), t]))
  const filas = Object.entries(porTp).map(([id, h]) => {
    const tp = tpPorId.get(String(id))
    const x = tp?.project_id ? proyPorId.get(tp.project_id) : null
    const cobrado = x ? meses.reduce((a, m) => a + (x.cobradoPorMes[m] || 0), 0) : null
    const horasEquipo = x ? meses.reduce((a, m) => a + (x.horasPorMes[m] || 0), 0) : null
    // $/h del proyecto con todo lo cobrado ÷ todas sus horas: lo cobrado antes de la migración entró como saldo al corte
    // (no por mes), así que un $/h de solo el periodo saldría engañoso
    const porHora = x?.porHora > 0 ? x.porHora : null
    return { id, tp, x, h, cobrado, horasEquipo, porHora, suParte: porHora != null ? porHora * h : null, moneda: x?.moneda || 'MXN' }
  }).filter(f => f.h > 0.05).sort((a, b) => b.h - a.h)
  if (!filas.length) return <p className="dsp-vacio">Sin horas registradas en el periodo.</p>
  const maxH = filas[0].h, maxL = Math.max(1, ...filas.map(f => f.cobrado || 0))
  const totH = filas.reduce((a, f) => a + f.h, 0)
  const totParte = filas.reduce((a, f) => a + (f.moneda === 'MXN' ? f.suParte || 0 : 0), 0)
  const enIndirectos = filas.filter(f => !f.x).reduce((a, f) => a + f.h, 0)
  const visibles = todos ? filas : filas.slice(0, 10)
  return (
    <>
      <div className="dsp-chips">
        {[['mes', textoMes(r.mes)], ['12m', 'Últimos 12 meses']].map(([k, t]) => <button key={k} className={periodo === k ? 'activa' : ''} onClick={() => setPeriodo(k)}>{t}</button>)}
        <span className="dsp-resumen-hl"><b>{hrs(totH, 1)}</b> en {filas.length} proyectos{veDinero && <> · <b>{dinero(totParte)}</b> de valor generado</>} · {hrs(enIndirectos, 1)} en internos</span>
      </div>
      <div className="dsp-hl">
        <div className="dsp-hl-cab"><span>Proyecto</span><span>Sus horas</span><span>Estimado en el periodo</span><span title={veDinero ? 'Todo lo estimado del proyecto ÷ todas sus horas (Toggl + Track)' : undefined}>{veDinero ? '$/h proyecto' : ''}</span><span title={veDinero ? '$/h del proyecto × sus horas del periodo' : undefined}>{veDinero ? 'Su parte' : ''}</span></div>
        {visibles.map(f => (
          <Fragment key={f.id}>
            <div className={`dsp-hl-fila${tpSel === f.tp?.id ? ' abierta' : ''}`} onClick={() => f.tp && setTpSel(tpSel === f.tp.id ? null : f.tp.id)} role="button" tabIndex={0} onKeyDown={e => e.key === 'Enter' && f.tp && setTpSel(tpSel === f.tp.id ? null : f.tp.id)}>
              <span className="nombre"><span className="dsp-chev">{tpSel === f.tp?.id ? '▾' : '▸'}</span>{f.tp?.nombre || 'Proyecto'}</span>
              <span className="barra-h"><i style={{ width: `${f.h / maxH * 100}%` }} /><em>{hrs(f.h, 1)}</em></span>
              <span className="barra-l">{f.x ? <><i style={{ width: `${(f.cobrado || 0) / maxL * 100}%` }} /><em>{f.cobrado > 0.5 ? dinero(f.cobrado, f.moneda) : '$0'}</em></> : <em className="sub">{esInterno(f.tp) ? 'interno' : 'sin ligar'}</em>}</span>
              <span className="n">{!veDinero ? '' : f.porHora != null ? dinero(f.porHora, f.moneda) : '—'}</span>
              <span className="n fuerte">{!veDinero ? '' : f.suParte != null ? dinero(f.suParte, f.moneda) : '—'}</span>
            </div>
            {tpSel === f.tp?.id && <div className="dsp-hl-detalle"><DesgloseConceptos key={tpSel} tpId={tpSel} email={g.email} meses={meses} onAbrir={onAbrir} onCerrar={() => setTpSel(null)} /></div>}
          </Fragment>
        ))}
      </div>
      {filas.length > 10 && <button className="btn btn-outline btn-sm" style={{ marginTop: 8 }} onClick={() => setTodos(!todos)}>{todos ? 'Ver menos' : `Ver los ${filas.length}`}</button>}
      <p className="dsp-nota">{veDinero && 'Su parte = $/h del proyecto (todo lo estimado ÷ todas sus horas) × sus horas del periodo. '}"Estimado en el periodo" solo cuenta estimaciones capturadas por mes: lo estimado antes de la migración entró como saldo al corte{periodo === 'mes' && r.mes === mesIso(new Date()) ? ', y el mes en curso sigue abierto' : ''}.</p>
    </>
  )
}
const esInterno = tp => /^0\d\d/.test(tp?.nombre || '')

/** Avance contra horas (RC-OP-43) de una persona: su índice del mes, sus proyectos y, si es líder, los suyos. */
function AvanceContraHoras({ r, datos, g }) {
  const rc = useMemo(() => { try { return datos ? analisisRC(datos, r) : null } catch (e) { console.error(e); return null } }, [datos, r])
  if (!rc || !g) return null
  const x = rcPersona(rc, r, datos, g)
  if (!x.proyectos.length && !x.lider.length) return <p className="dsp-vacio">No tiene horas este mes en proyectos con presupuesto H-H de su área.</p>
  return (
    <>
      <div className="summary-grid dsp-kpis">
        <Kpi etiqueta="Su índice del mes" valor={pct(x.indiceMes)} sub="horas ganadas ÷ sus horas" tono={r.mes === mesIso(new Date()) ? '' : semaforo(x.indiceMes, 95, 85)} ayuda="Avance que se estimó en el mes × presupuesto H-H × su parte de las horas del área en cada proyecto, entre sus horas en esos proyectos. Igual que la desviación del RC-OP-43, pero por persona." />
        <Kpi etiqueta="Horas por punto de avance" valor={x.hpp != null ? hrs(x.hpp, 1) : '—'} sub="sus horas ÷ puntos de avance que le tocan" ayuda="Cuántas horas suyas costó cada 1% de avance este mes." />
        <Kpi etiqueta="Horas en proyectos sanos" valor={pct(x.pctBien)} sub="proyectos con índice ≥ 95%" tono={semaforo(x.pctBien, 70, 40)} ayuda="Qué parte de sus horas del mes fue a proyectos que van dentro de presupuesto; lo demás, a proyectos ya pasados." />
        {x.lider.length > 0 && <Kpi etiqueta="Índice de sus proyectos" valor={pct(x.indiceLider)} sub={`${x.liderBajo} de ${x.lider.length} abajo de 95%`} tono={semaforo(x.indiceLider, 95, 85)} ayuda="Desviación ponderada (todas las áreas) de los proyectos que lidera." />}
        {x.lider.length > 0 && <Kpi etiqueta="Horas de más en sus proyectos" valor={hrs(x.horasDeMas)} sub="horas reales − horas ganadas" tono={x.horasDeMas > 0.5 ? 'mal' : 'ok'} ayuda="En los proyectos que lidera, cuántas horas se han gastado arriba de lo que justifica su avance." />}
      </div>
      {x.proyectos.length > 0 && (
        <div className="dsp-tabla-wrap">
          <table className="dsp-tabla">
            <thead><tr><Th>Proyecto</Th><Th n ayuda="Sus horas del mes en el proyecto">Sus horas</Th><Th n ayuda="Su parte de las horas del área en el proyecto este mes">% del área</Th><Th n ayuda="Horas usadas ÷ presupuesto H-H del área">Horas usadas</Th><Th n ayuda="Lo estimado ÷ lo contratado del área">Avance</Th><Th n ayuda="Desviación del área en el proyecto (≥ 95% va bien)">Índice</Th></tr></thead>
            <tbody>{x.proyectos.map(p => (
              <tr key={p.f.clave}><td>{p.f.titulo}</td><td className="n">{hrs(p.h, 1)}</td><td className="n">{pct(p.parte * 100)}</td><td className="n">{pct(p.f.pctHoras)}</td><td className="n">{pct(p.f.pctAvance)}</td><td className={`n ${semaforo(p.f.desviacion * 100, 95, 85)}`}>{pct(p.f.desviacion * 100)}</td></tr>
            ))}</tbody>
          </table>
        </div>
      )}
    </>
  )
}

function VistaIndividual({ r, datos, clave, onAbrir }) {
  const [tpSel, setTpSel] = useState(null)
  useEffect(() => { setTpSel(null) }, [clave])
  const g = r.personas.find(x => x.clave === clave)
  const detHoras = useDetalleHoras(g ? [g] : [])
  if (!g) return <p className="dsp-vacio">Elige a una persona.</p>
  const lider = g.proyectosLider
  const cob = {}, proy = {}
  for (const x of lider) { cob[x.moneda] = (cob[x.moneda] || 0) + x.cobradoMesTotal; proy[x.moneda] = (proy[x.moneda] || 0) + x.proyectadoMesTotal }
  const cumplimiento = (proy.MXN || 0) > 0 ? (cob.MXN || 0) / proy.MXN * 100 : null
  const atrasos = r.atrasos.filter(a => lider.some(x => x.p.id === a.proyecto.id))
  const tendencia = g.tendencia.map(t => ({ ...t, cobrado: {}, proyectado: {} }))
  return (
    <>
      <div className="summary-grid dsp-kpis">
        <Kpi etiqueta="Horas del mes" valor={hrs(g.horas, 1)} sub={`${r.totales.habiles} días hábiles · capacidad ${hrs(r.totales.capacidad)}`} ayuda="Horas que registró este mes en Toggl y Track." />
        <Kpi etiqueta="Utilización" valor={pct(g.utilizacion)} sub="horas ÷ (días hábiles × 8 h)" tono={r.mes === mesIso(new Date()) ? '' : semaforo(g.utilizacion, 85, 60)} ayuda="Qué parte de su tiempo disponible quedó registrada." />
        <Kpi etiqueta="Horas indirectas" valor={pct(g.pctIndirectas)} sub={hrs(g.indirectas, 1)} tono={g.horas && g.pctIndirectas > 40 ? 'mal' : ''} ayuda="Parte de sus horas en proyectos internos (no facturables)." />
        <Kpi etiqueta="Registros sin concepto" valor={g.sinConcepto} sub="en proyectos con contrato" tono={g.sinConcepto ? 'medio' : 'ok'} ayuda="Registros del mes en proyectos con contrato que no dicen a qué concepto fueron." />
        <Kpi etiqueta="Proyectos como líder" valor={lider.length} sub={`${g.proyectosMiembro.length} en los que participa`} ayuda="Proyectos activos donde es líder de proyecto." />
        <Kpi etiqueta="Estimado de sus proyectos" valor={mon(cob)} sub={`de ${mon(proy)} proyectado`} ayuda="Lo estimado este mes en los proyectos donde es líder." />
        <Kpi etiqueta="% de lo proyectado ya estimado" valor={pct(cumplimiento)} sub="de los proyectos que lidera" tono={r.mes === mesIso(new Date()) ? '' : semaforo(cumplimiento, 95, 60)} ayuda="Estimado ÷ proyectado del mes en sus proyectos (MXN)." />
        <Kpi etiqueta="Conceptos con atraso" valor={atrasos.length} sub="en proyectos que lidera" tono={atrasos.length ? 'mal' : 'ok'} ayuda="Proyectados con monto en meses pasados y sin estimar, en sus proyectos." />
      </div>
      <Seccion titulo="Horas por mes" sub="últimos 12 meses · pasa el mouse para ver en qué"><GraficaHoras tendencia={tendencia} detalle={detHoras} /><Leyenda items={[['dsp-b-dir', 'Directas'], ['dsp-b-ind', 'Indirectas']]} /></Seccion>
      <Seccion titulo="Dónde se fueron las horas" sub="sus horas contra lo que cobra cada proyecto · pícale a uno para ver actividad por actividad">
        <RepartoHorasLana r={r} g={g} tpSel={tpSel} setTpSel={setTpSel} onAbrir={onAbrir} />
      </Seccion>
      <Seccion titulo="Avance contra horas (RC-OP-43)" sub={`${textoMes(r.mes)} · su parte del avance contra sus horas`}><AvanceContraHoras r={r} datos={datos} g={g} /></Seccion>
      <Seccion titulo="Proyectos que lidera"><TablaProyectos filas={lider} onAbrir={onAbrir} /></Seccion>
      <Seccion titulo="Atrasos en sus proyectos"><TablaAtrasos atrasos={atrasos} onAbrir={onAbrir} /></Seccion>
    </>
  )
}

// ── Página ──────────────────────────────────────────────────────────────────
export default function Desempeno() {
  const navigate = useNavigate()
  const { profile } = useAuth()
  const [permiso, setPermiso] = useState(null)
  const [fProyecto, setFProyecto] = useState('')
  const [fLider, setFLider] = useState('')
  const [mes, setMes] = useState(mesIso(new Date()))
  const [vista, setVista] = useState(() => { try { return localStorage.getItem('dsp_vista') || 'general' } catch { return 'general' } })
  const [area, setArea] = useState(AREAS[0])
  const [clave, setClave] = useState('')
  const [datos, setDatos] = useState(null)
  const [error, setError] = useState('')
  const [cargando, setCargando] = useState(false)
  const [actualizado, setActualizado] = useState(null)

  useEffect(() => { puedeVerDesempeno().then(setPermiso) }, [])
  useEffect(() => { try { localStorage.setItem('dsp_vista', vista) } catch { /* sin almacenamiento */ } }, [vista])

  const cargar = useCallback(async () => {
    setCargando(true); setError('')
    try { setDatos(await cargarDesempeno(mes)); setActualizado(new Date()) } catch (e) { setError(e.message || String(e)) }
    setCargando(false)
  }, [mes])

  // En vivo: carga al entrar, cada 5 min y al volver a la pestaña
  useEffect(() => {
    if (!permiso) return
    cargar()
    const t = setInterval(cargar, REFRESCO_MS)
    const alVolver = () => { if (document.visibilityState === 'visible') cargar() }
    document.addEventListener('visibilitychange', alVolver)
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', alVolver) }
  }, [permiso, cargar])

  // Filtros de la barra: proyecto y líder de proyecto (se aplican a los proyectos; las horas siguen siendo de todo el equipo)
  const opciones = useMemo(() => {
    if (!datos) return { proyectos: [], lideres: [], liderDe: {} }
    const nombrePorEmail = Object.fromEntries(datos.directorio.map(d => [String(d.email || '').toLowerCase(), d.nombre]))
    const liderDe = responsables(datos.projects, datos.miembros, nombrePorEmail)
    const activos = datos.projects.filter(p => p.status === 'Activo').sort((a, b) => a.name.localeCompare(b.name, 'es', { numeric: true }))
    const lideres = [...new Set(activos.flatMap(p => (liderDe[p.id] || '').split(', ').filter(Boolean)))].sort((a, b) => a.localeCompare(b, 'es'))
    return { proyectos: activos, lideres, liderDe }
  }, [datos])
  const filtrados = useMemo(() => {
    if (!datos || (!fProyecto && !fLider)) return datos
    const projects = datos.projects.filter(p => (!fProyecto || String(p.id) === fProyecto) && (!fLider || (opciones.liderDe[p.id] || '').split(', ').includes(fLider)))
    return { ...datos, projects }
  }, [datos, fProyecto, fLider, opciones])
  const r = useMemo(() => (filtrados && filtrados.mes === mes ? calcularDesempeno(filtrados) : null), [filtrados, mes])
  // $/h: solo Dirección General (por su puesto en el Directorio)
  const veDinero = useMemo(() => {
    const yo = String(profile?.email || '').toLowerCase()
    return !!datos?.directorio.some(d => String(d.email || '').toLowerCase() === yo && esDireccionGeneral(d.puesto))
  }, [datos, profile?.email])
  useEffect(() => { if (r && !clave && r.personas.length) setClave(r.personas[0].clave) }, [r, clave])
  const onAbrir = p => navigate(`/projects/${p.id}/history`)
  const onPersona = c => { setClave(c); setVista('individual'); window.scrollTo(0, 0) }

  if (permiso === null) return <div className="main"><div className="spinner" /></div>
  if (!permiso) return (
    <div className="main"><div className="empty-state"><h3>Reporte de desempeño</h3><p>Solo lo ven los coordinadores, PMO y Dirección.</p></div></div>
  )

  const persona = r?.personas.find(g => g.clave === clave)
  const tituloVista = vista === 'area' ? area : vista === 'individual' ? (persona ? persona.nombre : '') : 'General'
  return (
    <div className="main dsp">
      <div className="page-header">
        <div>
          <h1 className="page-title">Indicadores <span className="accent">en vivo</span></h1>
          <div className="page-subtitle">
            {tituloVista} · {textoMes(mes)}{fProyecto || fLider ? ` · filtrado por ${[fLider, opciones.proyectos.find(p => String(p.id) === fProyecto)?.name].filter(Boolean).join(' · ')}` : ''}
            <span className="dsp-vivo no-print"><i className={cargando ? 'cargando' : ''} />{cargando ? 'Actualizando…' : actualizado ? `En vivo · actualizado ${actualizado.toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' })}` : ''}</span>
            <span className="dsp-solo-print"> · generado el {new Date().toLocaleString('es-MX', { dateStyle: 'medium', timeStyle: 'short' })}</span>
          </div>
        </div>
        <div className="flex no-print" style={{ gap: 8, alignItems: 'center' }}>
          <button className="btn btn-outline" onClick={() => navigate('/indicadores')} title="Reporte mensual RC-DI-05 por área">Indicadores del mes</button>
          <button className="btn btn-outline" onClick={cargar} disabled={cargando}>Actualizar</button>
          <button className="btn btn-primary" onClick={() => window.print()} disabled={!r}>Exportar PDF</button>
        </div>
      </div>

      <div className="tabs no-print dsp-tabs">
        {VISTAS.map(([v, t]) => <div key={v} className={`tab${vista === v ? ' active' : ''}`} onClick={() => setVista(v)} role="tab" aria-selected={vista === v}>{t}</div>)}
        <div className="dsp-filtro">
          {vista === 'area' && (
            <select className="input" value={area} onChange={e => setArea(e.target.value)} aria-label="Área">
              {AREAS.map(a => <option key={a}>{a}</option>)}
            </select>
          )}
          {vista === 'individual' && r && (
            <select className="input" value={clave} onChange={e => setClave(e.target.value)} aria-label="Persona">
              {AREAS.concat([null]).map(a => {
                const lista = r.personas.filter(g => (g.area || null) === a || (a === null && !AREAS.includes(g.area)))
                return lista.length ? <optgroup key={a || 'otros'} label={a || 'Dirección / otros'}>{lista.map(g => <option key={g.clave} value={g.clave}>{g.nombre}</option>)}</optgroup> : null
              })}
            </select>
          )}
        </div>
      </div>

      <div className="card dsp-barra-filtros no-print">
        <label><span>Fecha</span><input type="month" className="input dsp-mes" value={mes} max={mesIso(new Date())} onChange={e => e.target.value && setMes(e.target.value)} aria-label="Mes del reporte" /></label>
        <label><span>Proyecto</span>
          <select className="input" value={fProyecto} onChange={e => setFProyecto(e.target.value)} aria-label="Proyecto">
            <option value="">Todos los proyectos activos</option>
            {opciones.proyectos.filter(p => !fLider || (opciones.liderDe[p.id] || '').split(', ').includes(fLider)).map(p => <option key={p.id} value={String(p.id)}>{p.name}</option>)}
          </select>
        </label>
        <label><span>Líder de proyecto</span>
          <select className="input" value={fLider} onChange={e => { setFLider(e.target.value); setFProyecto('') }} aria-label="Líder de proyecto">
            <option value="">Todos los líderes</option>
            {opciones.lideres.map(l => <option key={l}>{l}</option>)}
          </select>
        </label>
        {(fProyecto || fLider) && <button className="btn btn-outline btn-sm" onClick={() => { setFProyecto(''); setFLider('') }}>Quitar filtros</button>}
        {(fProyecto || fLider) && <span className="sub">Los montos y atrasos son de los proyectos filtrados; las horas, de todo el equipo.</span>}
      </div>

      {error && <div className="card dsp-error">No se pudo cargar el reporte: {error}</div>}
      <RecargaDesempeno.Provider value={cargar}>
      <VeDinero.Provider value={veDinero}>
      <DatosDesempeno.Provider value={datos}>
      {!r ? <div className="spinner" /> : (
        vista === 'area' ? <VistaArea r={r} area={area} onAbrir={onAbrir} onPersona={onPersona} />
          : vista === 'individual' ? <VistaIndividual r={r} datos={filtrados} clave={clave} onAbrir={onAbrir} />
            : <VistaGeneral r={r} onAbrir={onAbrir} onPersona={onPersona} />
      )}
      </DatosDesempeno.Provider>
      </VeDinero.Provider>
      </RecargaDesempeno.Provider>
      <p className="dsp-nota">
        Estimado = estimaciones Enviadas por el mes de su periodo · Proyectado = módulo de Proyecciones · Horas = histórico de Toggl + registros de Track ·
        Utilización = horas ÷ (días hábiles lun–vie × 8 h) · Eficiencia = (avance × horas del contrato) ÷ horas reales. Los montos en USD se muestran aparte; los % usan MXN. Pasa el cursor por un título (ⓘ) para ver qué significa.
      </p>
    </div>
  )
}
