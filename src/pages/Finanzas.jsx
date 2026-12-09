// Finanzas (solo Dirección / Finanzas): cuánto cuesta y cuánto genera cada persona, margen por proyecto,
// egresos y punto de equilibrio. Los costos solo los ve quien tiene public.ve_costos().
import { Fragment, useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { cargarDesempeno, calcularDesempeno, AREAS } from '../lib/desempeno'
import { puedeVerCostos, cargarCostos, calcularFinanzas, guardarCosto, agregarEgresos, borrarEgreso, costoDe, leerCsvEgresos } from '../lib/finanzas'
import { negocio } from '../lib/negocio'
import { parseCsv } from '../lib/comercial'
import { mesIso, textoMes } from '../lib/proyecciones'
import { fmt, num1, pctTxt } from '../lib/indicadores'

const VISTAS = [['resumen', 'Resumen'], ['personas', 'Por persona'], ['proyectos', 'Por proyecto'], ['costos', 'Costo por persona'], ['egresos', 'Egresos']]
const tonoMargen = v => (v == null ? '' : v >= 30 ? 'ok' : v >= 10 ? 'medio' : 'mal')
const tonoMultiplo = v => (v == null ? '' : v >= 2 ? 'ok' : v >= 1 ? 'medio' : 'mal')

function Kpi({ etiqueta, valor, sub, tono }) {
  return <div className={`stat-box dsp-kpi ${tono || ''}`}><div className="stat-label">{etiqueta}</div><div className="stat-value">{valor}</div>{sub && <div className="stat-sub">{sub}</div>}</div>
}

function CostoInput({ g, mes, costos, alGuardar }) {
  const vigente = costoDe(costos, g.email, mes)
  const propio = costos.find(c => c.email === String(g.email).toLowerCase() && c.desde === mes)
  const [v, setV] = useState(propio ? String(+propio.costo_mensual) : '')
  const [ok, setOk] = useState('')
  const guardar = async () => {
    const limpio = v.replace(/[$,\s]/g, '')
    if (limpio === (propio ? String(+propio.costo_mensual) : '')) return
    try { await guardarCosto(g.email, mes, limpio === '' ? null : limpio); setOk('✓'); alGuardar() } catch (e) { alert(e.message || String(e)) }
  }
  return (
    <span className="ind-captura">
      <span className="sub">$</span>
      <input className="input ind-input" inputMode="decimal" value={v} placeholder={vigente != null ? String(Math.round(vigente)) : 'Capturar'} onChange={e => setV(e.target.value)} onBlur={guardar} onKeyDown={e => e.key === 'Enter' && e.currentTarget.blur()} aria-label={`Costo mensual de ${g.nombre}`} />
      <span className="ind-ok">{ok}</span>
    </span>
  )
}

export default function Finanzas() {
  const navigate = useNavigate()
  const [acceso, setAcceso] = useState(null)
  const [mes, setMes] = useState(() => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - 1); return mesIso(d) })
  const [vista, setVista] = useState('resumen')
  const [datos, setDatos] = useState(null)
  const [cf, setCf] = useState(null)
  const [error, setError] = useState('')
  const [abierta, setAbierta] = useState(null)
  const [nuevo, setNuevo] = useState({ categoria: '', monto: '', fijo: true, nota: '' })

  useEffect(() => { puedeVerCostos().then(setAcceso) }, [])
  const cargar = useCallback(async () => {
    setError('')
    try { const [d, c] = await Promise.all([cargarDesempeno(mes), cargarCostos(mes)]); setDatos(d); setCf(c) } catch (e) { setError(e.message || String(e)) }
  }, [mes])
  useEffect(() => { if (acceso?.ve) cargar() }, [acceso, cargar])
  const recargarCostos = useCallback(async () => { setCf(await cargarCostos(mes)) }, [mes])

  const r = useMemo(() => (datos && datos.mes === mes ? calcularDesempeno(datos) : null), [datos, mes])
  const f = useMemo(() => (r && cf ? calcularFinanzas(r, datos, cf) : null), [r, datos, cf])
  const n = useMemo(() => (r ? negocio(r) : null), [r])

  async function importarEgresos(e) {
    const archivo = e.target.files?.[0]; e.target.value = ''
    if (!archivo) return
    const filas = leerCsvEgresos(await archivo.text(), parseCsv, mes)
    if (!filas.length) return alert('No se encontraron egresos. Columnas: mes (AAAA-MM), categoria, monto, fijo (sí/no), nota')
    const total = filas.reduce((s, x) => s + x.monto, 0)
    if (!confirm(`Se agregan ${filas.length} egresos por ${fmt(total)}. ¿Seguir?`)) return
    try { await agregarEgresos(filas); recargarCostos() } catch (err) { alert(err.message || String(err)) }
  }

  if (acceso == null) return <div className="main"><div className="spinner" /></div>
  if (!acceso.ve) return (
    <div className="main"><div className="empty-state"><h3>Finanzas</h3>
      <p>{acceso.sinFuncion ? 'Falta correr en Supabase supabase/migration_2026_12_indicadores_datos.sql.' : 'Solo la ve Dirección General y quien tenga permiso de costos en el Directorio.'}</p></div></div>
  )

  const e = f?.empresa
  return (
    <div className="main dsp fin">
      <div className="page-header">
        <div>
          <h1 className="page-title">Finanzas <span className="accent">y rentabilidad</span></h1>
          <div className="page-subtitle">{textoMes(mes)} · montos sin IVA · solo Dirección y Finanzas</div>
        </div>
        <div className="flex no-print" style={{ gap: 8, alignItems: 'center' }}>
          <input type="month" className="input" value={mes} max={mesIso(new Date())} onChange={ev => ev.target.value && setMes(ev.target.value)} aria-label="Mes" />
          <button className="btn btn-outline" onClick={() => navigate('/indicadores')}>Indicadores del mes</button>
          <button className="btn btn-outline" onClick={cargar}>Actualizar</button>
        </div>
      </div>
      <div className="tabs no-print dsp-tabs">{VISTAS.map(([v, t]) => <div key={v} className={`tab${vista === v ? ' active' : ''}`} onClick={() => setVista(v)} role="tab" aria-selected={vista === v}>{t}</div>)}</div>
      {error && <div className="card dsp-error">No se pudo cargar: {error}</div>}
      {!f ? (!error && <div className="spinner" />) : (
        <>
          {e.sinCosto > 0 && vista !== 'costos' && <div className="card dsp-error no-print">{e.sinCosto} personas con horas en el mes no tienen costo capturado: su margen sale incompleto. <button className="btn btn-outline btn-sm" onClick={() => setVista('costos')}>Capturar costos</button></div>}

          {vista === 'resumen' && (
            <>
              <div className="kpi-row ind-resumen">
                <Kpi etiqueta="Estimado (facturado) del mes" valor={fmt(e.estimado)} sub={`${n.personasOperativas} personas operativas · ${fmt(n.ingresoPorPersona)} por persona`} />
                <Kpi etiqueta={e.usaNomina ? 'Nómina cargada (sin egresos capturados)' : 'Egresos del mes'} valor={fmt(e.baseEgresos)} sub={e.usaNomina ? 'captura los egresos para el dato completo' : `fijos ${fmt(e.egresoFijo)} · nómina cargada ${fmt(e.nomina)}`} />
                <Kpi etiqueta="Resultado del mes" valor={fmt(e.resultado)} tono={e.resultado >= 0 ? 'ok' : 'mal'} sub="estimado − egresos" />
                <Kpi etiqueta="Punto de equilibrio" valor={pctTxt(e.avancePE)} tono={e.avancePE >= 100 ? 'ok' : e.avancePE >= 85 ? 'medio' : 'mal'} sub={`hay que facturar ${fmt(e.puntoEquilibrio)} al mes`} />
              </div>
              <div className="kpi-row ind-resumen">
                <Kpi etiqueta="Trabajo contratado pendiente" valor={n.backlogMeses == null ? '—' : `${num1(n.backlogMeses)} meses`} sub={`${fmt(r.totales.porEstimar.MXN)} por estimar ÷ ${fmt(n.prom3)} promedio mensual`} tono={n.backlogMeses >= 6 ? 'ok' : n.backlogMeses >= 3 ? 'medio' : 'mal'} />
                <Kpi etiqueta="Horas cobrables" valor={pctTxt(n.utilizacionFacturable)} sub="horas a proyectos ÷ capacidad" tono={n.utilizacionFacturable >= 70 ? 'ok' : n.utilizacionFacturable >= 55 ? 'medio' : 'mal'} />
                <Kpi etiqueta="Tarifa real contra cotizada" valor={pctTxt(n.tarifaRatio)} sub={`${fmt(n.tarifaReal)}/h cobrado contra ${fmt(n.tarifaCotizada)}/h cotizado`} tono={n.tarifaRatio >= 95 ? 'ok' : n.tarifaRatio >= 80 ? 'medio' : 'mal'} />
                <Kpi etiqueta="Precisión de proyecciones" valor={pctTxt(n.precision)} sub="qué tanto se parece lo proyectado a lo estimado" tono={n.precision >= 90 ? 'ok' : n.precision >= 75 ? 'medio' : 'mal'} />
              </div>
              <section className="card dsp-seccion">
                <div className="dsp-seccion-tit"><h3>Estimado contra egresos</h3><span className="sub">últimos 12 meses</span></div>
                <div className="dsp-tabla-wrap"><table className="dsp-tabla">
                  <thead><tr><th>Mes</th><th className="n">Estimado</th><th className="n">Egresos</th><th className="n">Resultado</th></tr></thead>
                  <tbody>{f.serieEgresos.map(x => <tr key={x.mes}><td>{textoMes(x.mes)}</td><td className="n">{fmt(x.estimado)}</td><td className="n">{x.egresos ? fmt(x.egresos) : '—'}</td><td className={`n ${x.egresos ? (x.estimado - x.egresos >= 0 ? 'ok' : 'mal') : ''}`}>{x.egresos ? fmt(x.estimado - x.egresos) : '—'}</td></tr>)}</tbody>
                </table></div>
              </section>
            </>
          )}

          {vista === 'personas' && (
            <section className="card dsp-seccion">
              <div className="dsp-seccion-tit"><h3>Lo que genera contra lo que cuesta cada persona</h3><span className="sub">ingreso = su parte (por horas) de lo estimado en cada proyecto del mes</span></div>
              <div className="dsp-tabla-wrap"><table className="dsp-tabla">
                <thead><tr><th>Persona</th><th>Área</th><th className="n">Horas a proyecto</th><th className="n">Horas cobrables</th><th className="n">Costo</th><th className="n">Costo/h</th><th className="n">Genera</th><th className="n">Margen</th><th className="n">Genera ÷ cuesta</th></tr></thead>
                <tbody>{f.personas.map(p => (
                  <Fragment key={p.email || p.nombre}>
                    <tr className="ind-clic" onClick={() => setAbierta(abierta === p.email ? null : p.email)}>
                      <td><b>{p.nombre}</b></td><td>{p.area || '—'}</td>
                      <td className="n">{num1(p.directas)} h</td><td className="n">{pctTxt(p.utilizacion)}</td>
                      <td className="n">{p.costo == null ? <span className="sub">sin costo</span> : fmt(p.costo)}</td>
                      <td className="n">{p.costoHora == null ? '—' : fmt(p.costoHora)}</td>
                      <td className="n">{fmt(p.ingreso)}</td>
                      <td className={`n ${p.margen == null ? '' : p.margen >= 0 ? 'ok' : 'mal'}`}>{p.margen == null ? '—' : fmt(p.margen)}</td>
                      <td className={`n ${tonoMultiplo(p.multiplo)}`}>{p.multiplo == null ? '—' : `${num1(p.multiplo)}×`}</td>
                    </tr>
                    {abierta === p.email && <tr className="ind-detalle"><td colSpan={9}>{p.proyectos.length ? p.proyectos.map(x => <div key={x.p.id}>{x.p.name}: {num1(x.h)} h → {fmt(x.ingreso)}</div>) : <span className="sub">Sin horas en proyectos con estimación este mes.</span>}</td></tr>}
                  </Fragment>
                ))}</tbody>
              </table></div>
              <p className="dsp-nota">Costo/h = costo mensual ÷ ({r.totales.habiles} días hábiles × 8 h). Genera ÷ cuesta: ≥ 2× verde, 1–2× amarillo, &lt; 1× rojo (referencia de despachos de consultoría: entre 2.5× y 3×). Lo que se estima en un mes puede venir de trabajo de meses anteriores: compáralo también en varios meses.</p>
            </section>
          )}

          {vista === 'proyectos' && (
            <section className="card dsp-seccion">
              <div className="dsp-seccion-tit"><h3>Margen por proyecto</h3><span className="sub">últimos 12 meses · estimado − horas × costo por hora de cada persona · MXN</span></div>
              <div className="dsp-tabla-wrap"><table className="dsp-tabla">
                <thead><tr><th>Proyecto</th><th className="n">Horas</th><th className="n">Estimado</th><th className="n">Costo de horas</th><th className="n">Margen</th><th className="n">% margen</th></tr></thead>
                <tbody>{f.proyectos.map(x => (
                  <tr key={x.x.p.id}>
                    <td><b>{x.x.p.name}</b>{x.horasSinCosto > 0 && <div className="sub">{num1(x.horasSinCosto)} h de personas sin costo capturado</div>}</td>
                    <td className="n">{num1(x.horas)} h</td><td className="n">{fmt(x.ingreso)}</td><td className="n">{fmt(x.costo)}</td>
                    <td className={`n ${x.margen == null ? '' : x.margen >= 0 ? 'ok' : 'mal'}`}>{x.margen == null ? <span className="sub">sin costos</span> : fmt(x.margen)}</td><td className={`n ${tonoMargen(x.pctMargen)}`}>{pctTxt(x.pctMargen)}</td>
                  </tr>
                ))}</tbody>
              </table></div>
              <p className="dsp-nota">Ordenado de menor a mayor margen. Solo costo de horas (sin gastos indirectos ni viáticos). % margen: ≥ 30% verde, 10–30% amarillo, &lt; 10% rojo.</p>
            </section>
          )}

          {vista === 'costos' && (
            <section className="card dsp-seccion">
              <div className="dsp-seccion-tit"><h3>Costo mensual por persona</h3><span className="sub">sueldo + prestaciones + cargas sociales · vigente desde {textoMes(mes)}</span></div>
              <div className="dsp-tabla-wrap"><table className="dsp-tabla">
                <thead><tr><th>Persona</th><th>Área</th><th className="n">Vigente en {textoMes(mes)}</th><th className="n">Nuevo desde {textoMes(mes)}</th></tr></thead>
                <tbody>{[...AREAS, 'Dirección / PMO', null].flatMap(a => r.personas.filter(g => g.activo !== false && (a === null ? ![...AREAS, 'Dirección / PMO'].includes(g.area) : g.area === a)).map(g => (
                  <tr key={g.clave}><td><b>{g.nombre}</b></td><td>{g.area || '—'}</td><td className="n">{costoDe(cf.costos, g.email, mes) == null ? '—' : fmt(costoDe(cf.costos, g.email, mes))}</td>
                    <td className="n">{g.email ? <CostoInput key={g.email + mes} g={g} mes={mes} costos={cf.costos} alGuardar={recargarCostos} /> : <span className="sub">sin correo</span>}</td></tr>
                )))}</tbody>
              </table></div>
              <p className="dsp-nota">Un costo vale desde su mes hasta que se capture otro. Para un aumento, cambia el mes arriba al mes en que aplica y captura el nuevo. Solo lo ve quien tiene permiso de costos.</p>
            </section>
          )}

          {vista === 'egresos' && (
            <section className="card dsp-seccion">
              <div className="dsp-seccion-tit"><h3>Egresos de {textoMes(mes)}</h3><span className="sub">de contabilidad · {fmt(e.egresoTotal)} en total</span>
                <label className="btn btn-outline btn-sm no-print" style={{ marginLeft: 'auto' }} title="Columnas: mes (AAAA-MM), categoria, monto, fijo (sí/no), nota">Importar CSV<input type="file" accept=".csv,text/csv" hidden onChange={importarEgresos} /></label></div>
              <div className="cob-filtros no-print">
                <input className="input" placeholder="Categoría (Nómina, Renta, Software…)" value={nuevo.categoria} onChange={ev => setNuevo(x => ({ ...x, categoria: ev.target.value }))} />
                <input className="input" inputMode="decimal" placeholder="Monto" value={nuevo.monto} onChange={ev => setNuevo(x => ({ ...x, monto: ev.target.value }))} />
                <select className="input" value={nuevo.fijo ? 'fijo' : 'variable'} onChange={ev => setNuevo(x => ({ ...x, fijo: ev.target.value === 'fijo' }))}><option value="fijo">Fijo</option><option value="variable">Variable</option></select>
                <input className="input" placeholder="Nota" value={nuevo.nota} onChange={ev => setNuevo(x => ({ ...x, nota: ev.target.value }))} />
                <button className="btn btn-primary btn-sm" onClick={async () => {
                  const monto = Number(String(nuevo.monto).replace(/[$,\s]/g, ''))
                  if (!monto) return alert('Captura el monto')
                  try { await agregarEgresos([{ mes, categoria: nuevo.categoria || 'General', monto, fijo: nuevo.fijo, nota: nuevo.nota }]); setNuevo({ categoria: '', monto: '', fijo: true, nota: '' }); recargarCostos() } catch (err) { alert(err.message || String(err)) }
                }}>Agregar</button>
              </div>
              <div className="dsp-tabla-wrap"><table className="dsp-tabla">
                <thead><tr><th>Categoría</th><th>Tipo</th><th className="n">Monto</th><th>Nota</th><th /></tr></thead>
                <tbody>{f.egresosMes.map(x => <tr key={x.id}><td>{x.categoria}</td><td>{x.fijo ? 'Fijo' : 'Variable'}</td><td className="n">{fmt(+x.monto)}</td><td className="sub">{x.nota}</td>
                  <td><button className="btn btn-outline btn-sm" onClick={async () => { if (confirm('¿Borrar este egreso?')) { try { await borrarEgreso(x.id); recargarCostos() } catch (err) { alert(err.message || String(err)) } } }}>Borrar</button></td></tr>)}
                  {!f.egresosMes.length && <tr><td colSpan={5} className="sub">Sin egresos capturados en el mes.</td></tr>}</tbody>
              </table></div>
            </section>
          )}
        </>
      )}
    </div>
  )
}
