// Indicadores del mes (RC-DI-05): el reporte mensual por área que antes se capturaba a mano.
// Lo automático sale de la app; lo que aún no existe se captura aquí mismo y queda guardado por mes.
import { Fragment, useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../hooks/useAuth'
import { useVeDesempeno } from '../hooks/useVeDesempeno'
import { cargarIndicadores, cargarCaptura, calcularIndicadores, guardarCaptura, SECCIONES_IND, fmt, num1, pctTxt } from '../lib/indicadores'
import { mesIso, textoMes } from '../lib/proyecciones'

const TONO_TXT = { ok: 'En meta', medio: 'Cerca', mal: 'Fuera de meta' }

function valorTxt(i) {
  const v = i.valor
  if (i.tipo === 'texto') return i.texto || '—'
  if (v == null || Number.isNaN(v)) return '—'
  if (i.tipo === 'pct') return pctTxt(v, v < 10 ? 1 : 0)
  if (i.tipo === 'dinero') return fmt(v)
  if (i.tipo === 'horas') return `${num1(v)} h`
  if (i.tipo === 'sino') return v ? 'Sí' : 'No'
  return num1(v)
}
function metaTxt(i) {
  if (i.meta == null) return '—'
  const signo = i.sentido === 'menor' ? '≤ ' : i.sentido === 'mayor' ? '≥ ' : ''
  if (i.tipo === 'pct') return signo + pctTxt(i.meta)
  if (i.tipo === 'dinero') return signo + fmt(i.meta)
  if (i.tipo === 'sino') return 'Sí'
  return signo + num1(i.meta)
}
function refTxt(i) {
  const r = i.ref
  if (!r) return null
  const f = v => (i.tipo === 'dinero' ? fmt(v) : i.tipo === 'pct' ? pctTxt(v, v < 10 ? 1 : 0) : num1(v))
  return { corto: f(r.promedio), largo: `Promedio de ${r.meses} meses: ${f(r.promedio)} · rango típico ${f(r.p25)}–${f(r.p75)} · mejor ${f(i.sentido === 'menor' ? r.min : r.max)} · peor ${f(i.sentido === 'menor' ? r.max : r.min)}` }
}
async function editarMeta(i, mes, alGuardar) {
  const actual = i.meta == null ? '' : String(i.meta)
  const v = prompt(`Meta de "${i.nombre}" para este mes${i.tipo === 'pct' ? ' (en %)' : ''}.\nDéjala vacía para volver a la meta por omisión.`, actual)
  if (v === null) return
  const limpio = v.replace(/[$,%\s]/g, '')
  try { await guardarCaptura(mes, 'meta:' + i.id, { valor: limpio === '' ? null : Number(limpio) }); alGuardar() } catch (e) { alert(e.message || String(e)) }
}

function Celda({ c }) {
  if (c == null || typeof c !== 'object') return <td>{c ?? '—'}</td>
  if ('pct' in c) return <td className="n">{pctTxt(c.pct, c.pct != null && c.pct < 10 ? 1 : 0)}</td>
  if ('dinero' in c) return <td className="n">{fmt(c.dinero)}{c.moneda === 'USD' ? ' USD' : ''}</td>
  if ('horas' in c) return <td className="n">{num1(c.horas)} h</td>
  if ('num' in c) return <td className="n">{num1(c.num)}</td>
  if ('indice' in c) return <td className={`n ${c.indice >= 1 ? 'ok' : c.indice >= 0.8 ? 'medio' : 'mal'}`}>{c.indice.toFixed(2)}</td>
  return <td>—</td>
}
function TablaDetalle({ columnas, filas, vacio = 'Sin datos en el mes' }) {
  if (!filas?.length) return <p className="sub">{vacio}</p>
  return (
    <div className="dsp-tabla-wrap">
      <table className="dsp-tabla">
        <thead><tr>{columnas.map((c, i) => <th key={c} className={i ? 'n' : undefined}>{c}</th>)}</tr></thead>
        <tbody>{filas.map((f, k) => <tr key={k}>{f.map((c, j) => <Celda key={j} c={c} />)}</tr>)}</tbody>
      </table>
    </div>
  )
}
function Detalle({ d }) {
  if (!d) return null
  if (d.tipo === 'grupos') return d.grupos.map(g => (
    <div key={g.titulo} className="ind-grupo"><div className="ind-grupo-tit">{g.titulo} <span className="sub">({g.filas.length})</span></div><TablaDetalle columnas={g.columnas} filas={g.filas} vacio="Ninguno" /></div>
  ))
  return <><TablaDetalle columnas={d.columnas} filas={d.filas} />{d.pie && <p className="sub">{d.pie}</p>}</>
}

/** Campo de captura: guarda al salir del campo (o al elegir sí/no). */
function Captura({ i, mes, deshabilitado, alGuardar }) {
  const inicial = i.tipo === 'sino' ? (i.texto || '') : i.capturado?.valor != null ? String(+i.capturado.valor) : ''
  const [v, setV] = useState(inicial)
  const [estado, setEstado] = useState('')
  useEffect(() => { setV(inicial) }, [inicial])
  const guardar = async nuevo => {
    if (nuevo === inicial) return
    setEstado('guardando')
    try {
      await guardarCaptura(mes, i.id, i.tipo === 'sino' ? { texto: nuevo } : { valor: nuevo === '' ? null : Number(String(nuevo).replace(/[$,\s]/g, '')) })
      setEstado('ok'); alGuardar()
    } catch (e) { setEstado('error'); alert('No se pudo guardar: ' + (e.message || e)) }
  }
  if (i.tipo === 'sino') return (
    <select className="input ind-input" value={v} disabled={deshabilitado} aria-label={i.nombre} onChange={e => { setV(e.target.value); guardar(e.target.value) }}>
      <option value="">—</option><option>Sí</option><option>No</option>
    </select>
  )
  return (
    <span className="ind-captura">
      {i.tipo === 'dinero' && <span className="sub">$</span>}
      <input className="input ind-input" inputMode="decimal" value={v} disabled={deshabilitado} placeholder="Capturar" aria-label={i.nombre}
        onChange={e => setV(e.target.value)} onBlur={() => guardar(v.trim())} onKeyDown={e => e.key === 'Enter' && e.currentTarget.blur()} />
      {i.tipo === 'pct' && <span className="sub">%</span>}
      {estado === 'guardando' && <span className="sub">…</span>}
      {estado === 'ok' && <span className="ind-ok" aria-label="Guardado">✓</span>}
    </span>
  )
}

function Comentario({ sec, mes, deshabilitado, alGuardar }) {
  const inicial = sec.comentario?.texto || ''
  const [v, setV] = useState(inicial)
  const [estado, setEstado] = useState('')
  useEffect(() => { setV(inicial) }, [inicial])
  const guardar = async () => {
    if (v === inicial) return
    setEstado('guardando')
    try { await guardarCaptura(mes, 'coment:' + sec.id, { texto: v }); setEstado('ok'); alGuardar() } catch (e) { setEstado('error'); alert('No se pudo guardar: ' + (e.message || e)) }
  }
  return (
    <div className="ind-coment">
      <label className="sub" htmlFor={'c-' + sec.id}>Temas clave del mes, especial atención y proyectos en puerta</label>
      <textarea id={'c-' + sec.id} className="input" rows={3} value={v} disabled={deshabilitado} onChange={e => setV(e.target.value)} onBlur={guardar}
        placeholder="Lo que no sale de los números: avances, riesgos, pendientes con el cliente…" />
      <span className="sub ind-sello">
        {estado === 'guardando' ? 'Guardando…' : estado === 'ok' ? 'Guardado ✓' : sec.comentario ? `Última edición: ${sec.comentario.actualizado_por} · ${new Date(sec.comentario.updated_at).toLocaleString('es-MX', { dateStyle: 'medium', timeStyle: 'short' })}` : ''}
      </span>
      <div className="ind-coment-print">{v}</div>
    </div>
  )
}

function Seccion({ sec, mes, abiertos, alternar, sinTabla, recargar }) {
  const autos = sec.indicadores.filter(i => i.fuente === 'auto').length
  return (
    <section className="card dsp-seccion ind-seccion" id={'ind-' + sec.id}>
      <div className="dsp-seccion-tit"><h3>{sec.nombre}</h3><span className="sub">{sec.responsable} · {autos} automáticos · {sec.indicadores.length - autos} de captura</span></div>
      <div className="dsp-tabla-wrap">
        <table className="dsp-tabla ind-tabla">
          <thead><tr><th>Indicador</th><th>Fuente</th><th className="n">Resultado</th><th className="n">Meta</th><th className="n" title="Promedio de los meses anteriores (pasa el cursor para ver el rango típico)">Histórico</th><th>Estado</th></tr></thead>
          <tbody>
            {sec.indicadores.map(i => {
              const abierto = abiertos.has(i.id)
              return (
                <Fragment key={i.id}>
                  <tr className={i.detalle ? 'ind-clic' : ''} onClick={i.detalle ? () => alternar(i.id) : undefined}>
                    <td>
                      {i.codigo && <span className="ind-codigo">{i.codigo}</span>}
                      <span className="ind-nombre">{i.detalle && <span className="ind-flecha no-print">{abierto ? '▾' : '▸'}</span>}{i.nombre}</span>
                      {i.nota && <div className="sub ind-nota">{i.nota}</div>}
                      {i.frecuencia && i.fuente === 'manual' && <div className="sub ind-nota">{i.frecuencia}</div>}
                    </td>
                    <td><span className={`ind-fuente ${i.fuente}`}>{i.fuente === 'auto' ? 'Automático' : 'Captura'}</span></td>
                    <td className="n" onClick={e => i.fuente === 'manual' && e.stopPropagation()}>
                      {i.fuente === 'manual'
                        ? <><span className="no-print"><Captura i={i} mes={mes} deshabilitado={sinTabla} alGuardar={recargar} /></span><span className="dsp-solo-print">{valorTxt(i)}</span></>
                        : <b>{valorTxt(i)}</b>}
                    </td>
                    <td className="n" onClick={e => e.stopPropagation()}>
                      {metaTxt(i)}
                      {(i.sentido || i.meta != null) && !sinTabla && <button className="ind-editar no-print" title="Cambiar la meta de este mes" onClick={() => editarMeta(i, mes, recargar)}>✎</button>}
                    </td>
                    <td className="n sub" title={refTxt(i)?.largo}>{refTxt(i)?.corto || '—'}</td>
                    <td>{i.tono ? <span className={`ind-tono ${i.tono}`}>{TONO_TXT[i.tono]}</span> : <span className="sub">—</span>}</td>
                  </tr>
                  {abierto && <tr className="ind-detalle"><td colSpan={6}><Detalle d={i.detalle} /></td></tr>}
                </Fragment>
              )
            })}
          </tbody>
        </table>
      </div>
      <Comentario sec={sec} mes={mes} deshabilitado={sinTabla} alGuardar={recargar} />
    </section>
  )
}

export default function Indicadores() {
  const navigate = useNavigate()
  const { profile } = useAuth()
  const permiso = useVeDesempeno(profile?.email)
  const [mes, setMes] = useState(() => {
    // Por omisión, el mes anterior (el reporte se presenta a mes vencido)
    const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - 1); return mesIso(d)
  })
  const [crudo, setCrudo] = useState(null)
  const [error, setError] = useState('')
  const [cargando, setCargando] = useState(false)
  const [abiertos, setAbiertos] = useState(() => new Set())

  const cargar = useCallback(async () => {
    setCargando(true); setError('')
    try { setCrudo(await cargarIndicadores(mes)) } catch (e) { setError(e.message || String(e)) }
    setCargando(false)
  }, [mes])
  useEffect(() => { if (permiso) cargar() }, [permiso, cargar])

  // Al guardar una captura solo se vuelve a leer lo capturado (rápido), no todo el reporte
  const recargarCaptura = useCallback(async () => {
    const captura = await cargarCaptura(mes)
    setCrudo(c => (c && c.mes === mes ? { ...c, captura } : c))
  }, [mes])

  const res = useMemo(() => {
    if (!crudo || crudo.mes !== mes) return null
    try { return calcularIndicadores(crudo) } catch (e) { console.error(e); return { error: e.message || String(e) } }
  }, [crudo, mes])
  const alternar = id => setAbiertos(s => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n })
  const sinTabla = !!crudo?.captura?._sinTabla

  if (permiso == null) return <div className="main"><div className="spinner" /></div>
  if (!permiso) return <div className="main"><div className="empty-state"><h3>Indicadores del mes</h3><p>Solo los ven coordinadores, administración, PMO y Dirección.</p></div></div>

  return (
    <div className="main dsp ind">
      <div className="page-header">
        <div>
          <h1 className="page-title">Indicadores <span className="accent">del mes</span></h1>
          <div className="page-subtitle">Reporte RC-DI-05 · {textoMes(mes)}
            <span className="dsp-solo-print"> · generado el {new Date().toLocaleString('es-MX', { dateStyle: 'medium', timeStyle: 'short' })}</span>
          </div>
        </div>
        <div className="flex no-print" style={{ gap: 8, alignItems: 'center' }}>
          <button className="btn btn-outline" onClick={() => navigate('/cobranza')}>Cobranza</button>
          <button className="btn btn-outline" onClick={() => navigate('/comercial')}>Comercial</button>
          <button className="btn btn-outline" onClick={() => navigate('/finanzas')}>Finanzas</button>
          <input type="month" className="input" value={mes} max={mesIso(new Date())} onChange={e => e.target.value && setMes(e.target.value)} aria-label="Mes del reporte" />
          <button className="btn btn-outline" onClick={cargar} disabled={cargando}>{cargando ? 'Actualizando…' : 'Actualizar'}</button>
          <button className="btn btn-primary" onClick={() => { setAbiertos(new Set(res?.secciones?.flatMap(s => s.indicadores.filter(i => i.detalle).map(i => i.id)) || [])); setTimeout(() => window.print(), 300) }} disabled={!res?.secciones}>Exportar PDF</button>
        </div>
      </div>

      {sinTabla && <div className="card dsp-error no-print">Para capturar y guardar comentarios falta correr en Supabase <code>supabase/migration_2026_12_indicadores_mes.sql</code>. Lo automático ya se ve.</div>}
      {error && <div className="card dsp-error">No se pudo cargar: {error}</div>}
      {res?.error && <div className="card dsp-error">No se pudo calcular: {res.error}</div>}

      {!res?.secciones ? (!error && <div className="spinner" />) : (
        <>
          <div className="kpi-row ind-resumen">
            <div className="stat-box dsp-kpi ok"><div className="stat-label">Se llenan solos</div><div className="stat-value">{res.resumen.automaticos} de {res.resumen.total}</div><div className="stat-sub">indicadores calculados con datos de la app</div></div>
            <div className="stat-box dsp-kpi medio"><div className="stat-label">Captura a mano</div><div className="stat-value">{res.resumen.capturados} de {res.resumen.manuales}</div><div className="stat-sub">ya capturados este mes</div></div>
            <div className={`stat-box dsp-kpi ${res.resumen.enRojo ? 'mal' : 'ok'}`}><div className="stat-label">Fuera de meta</div><div className="stat-value">{res.resumen.enRojo}</div><div className="stat-sub">indicadores en rojo</div></div>
            <div className="stat-box dsp-kpi"><div className="stat-label">Proyectos activos</div><div className="stat-value">{res.r.totales.proyectosActivos}</div><div className="stat-sub">{res.r.totales.habiles} días hábiles en el mes</div></div>
          </div>

          <nav className="ind-nav no-print" aria-label="Secciones del reporte">
            {SECCIONES_IND.map(s => <a key={s.id} href={'#ind-' + s.id} onClick={e => { e.preventDefault(); document.getElementById('ind-' + s.id)?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }}>{s.nombre}</a>)}
          </nav>

          {res.secciones.map(sec => <Seccion key={sec.id} sec={sec} mes={mes} abiertos={abiertos} alternar={alternar} sinTabla={sinTabla} recargar={recargarCaptura} />)}

          <p className="dsp-nota">
            Automático = sale de BEApp (estimaciones Enviadas, Proyecciones, horas de Toggl y Track, presupuesto H-H del RC-OP-43, Aditivas, Directorio y Checador), con las mismas reglas que Desempeño.
            Índice de desempeño = Σ(avance × H-H presupuestadas) ÷ Σ(H-H reales) de los proyectos activos con presupuesto. Captura = lo que todavía no vive en la app; se guarda por mes.
            Pica un indicador con ▸ para ver su desglose.
          </p>
        </>
      )}
    </div>
  )
}
