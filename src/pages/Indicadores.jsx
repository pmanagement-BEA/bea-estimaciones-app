// Indicadores del mes (RC-DI-05) como reporte: resumen ejecutivo, lo que requiere atención, el ciclo del negocio,
// los indicadores de cada área, la captura de cada responsable (con palomita y envío, como una estimación)
// y la presentación imprimible. Todo plegado; se despliega lo que se quiere ver.
// Capturan y envían solo quienes ven Desempeño (coordinadores, área administrativa y Dirección).
import { Fragment, useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../hooks/useAuth'
import { useVeDesempeno } from '../hooks/useVeDesempeno'
import { cargarIndicadores, cargarCaptura, cargarEnvios, guardarItem, guardarEnvio, SECCIONES_IND, fmt, num1, pctTxt } from '../lib/indicadores'
import { armarReporte, itemsDeCaptura, guardarSnapshot, valorTxt, metaTxt, formato, TONO, esDireccionGeneral } from '../lib/indicadoresReporte'
import { mesIso, sumarMeses, textoMes } from '../lib/proyecciones'
import { CLAVE_CIERRE, cierreDe, cierrePorOmision, estaCerrado, faltaTexto, fechaCierreTxt } from '../lib/cierreIndicadores'
import PestanasIndicadores, { cadaCincoMinutos } from '../components/PestanasIndicadores'
import { DatosDesempeno, RecargaDesempeno, VeDinero, ProyectoDetalle } from '../components/DesempenoProyecto'

const lower = s => String(s || '').toLowerCase().trim()
const AREA_A_SECCION = { 'Consultoría': 'cv', 'Commissioning': 'cx', 'Modelación': 'me' }
const mesAnteriorDe = () => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - 1); return mesIso(d) }
const mesCorto = m => textoMes(m).split(' ')[0]

// ── Piezas chicas ───────────────────────────────────────────────────────────
function Pills({ c }) {
  const orden = [['mal', 'mal'], ['medio', 'ojo'], ['ok', 'bien'], ['sin', 'sin dato']]
  return <span className="ix-pills">{orden.filter(([k]) => c[k]).map(([k, t]) => <span key={k} className={`ix-pill ${k}`}>{c[k]} {t}</span>)}</span>
}
function Barra({ c, alto }) {
  const total = (c.ok + c.medio + c.mal + c.sin + c.neutro) || 1
  return (
    <span className={`ix-stk${alto ? ' alto' : ''}`} aria-hidden="true">
      {['ok', 'medio', 'mal', 'neutro', 'sin'].filter(k => c[k]).map(k => <span key={k} className={k} style={{ width: `${c[k] / total * 100}%` }} />)}
    </span>
  )
}
function Spark({ serie, tono }) {
  const v = (serie || []).map(x => x.valor).filter(x => x != null && Number.isFinite(x))
  if (v.length < 3) return null
  const mn = Math.min(...v), mx = Math.max(...v), W = 200, H = 28
  const pts = v.map((y, k) => [k / (v.length - 1) * W, H - 3 - (y - mn) / ((mx - mn) || 1) * (H - 6)])
  return (
    <svg className="ix-spark" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true">
      <polyline points={pts.map(p => p.join(',')).join(' ')} fill="none" stroke="currentColor" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
      <circle cx={W} cy={pts.at(-1)[1]} r="3" className={`ix-sp-${tono || 'neutro'}`} />
    </svg>
  )
}
const Punto = ({ t }) => <span className={`ix-dot ${t || 'sin'}`} title={TONO[t || ''] || 'informativo'} />
const cuentaRapida = l => { const c = { ok: 0, medio: 0, mal: 0, sin: 0, neutro: 0 }; for (const i of l) { if (i.tono) c[i.tono]++; else if (i.valor == null) c.sin++; else c.neutro++ } return c }

function Celda({ c, onProyecto, abierto }) {
  if (c == null || typeof c !== 'object') return <td>{c ?? '—'}</td>
  if ('proyecto' in c) return <td><span className="dsp-chev">{abierto ? '▾' : '▸'}</span><a className="dsp-link" role="button" tabIndex={0} onClick={() => onProyecto(c.proyecto)} onKeyDown={e => e.key === 'Enter' && onProyecto(c.proyecto)}>{c.texto}</a></td>
  if ('pct' in c) return <td className="n">{pctTxt(c.pct, c.pct != null && Math.abs(c.pct) < 10 ? 1 : 0)}</td>
  if ('dinero' in c) return <td className="n">{fmt(c.dinero)}{c.moneda === 'USD' ? ' USD' : ''}</td>
  if ('horas' in c) return <td className="n">{num1(c.horas)} h</td>
  if ('num' in c) return <td className="n">{num1(c.num)}</td>
  if ('indice' in c) return <td className={`n ${c.indice >= 95 ? 'ok' : c.indice >= 90 ? 'medio' : 'mal'}`}>{pctTxt(c.indice)}</td>
  return <td>—</td>
}
function TablaDetalle({ columnas, filas, vacio = 'Sin datos en el mes' }) {
  const [abierto, setAbierto] = useState(null)
  if (!filas?.length) return <p className="sub">{vacio}</p>
  const alternar = id => setAbierto(a => (a === id ? null : id))
  return (
    <div className="dsp-tabla-wrap">
      <table className="dsp-tabla">
        <thead><tr>{columnas.map((c, i) => <th key={c} className={i ? 'n' : undefined}>{c}</th>)}</tr></thead>
        <tbody>{filas.map((f, k) => {
          const pid = f[0] && typeof f[0] === 'object' && 'proyecto' in f[0] ? f[0].proyecto : null
          return (
            <Fragment key={k}>
              <tr>{f.map((c, j) => <Celda key={j} c={c} onProyecto={alternar} abierto={pid && abierto === pid} />)}</tr>
              {pid && abierto === pid && <tr className="dsp-fila-detalle"><td colSpan={columnas.length}><DetalleProyecto projectId={pid} onCerrar={() => setAbierto(null)} /></td></tr>}
            </Fragment>
          )
        })}</tbody>
      </table>
    </div>
  )
}
/** El desglose de un proyecto (concepto por concepto, horas por actividad y liga de actividades a conceptos). */
function DetalleProyecto({ projectId, onCerrar }) {
  const navigate = useNavigate()
  return <ProyectoDetalle projectId={projectId} onAbrir={p => navigate(`/projects/${p.id}/history`)} onCerrar={onCerrar} />
}
function Detalle({ d }) {
  if (!d) return null
  if (d.tipo === 'grupos') return d.grupos.map(g => (
    <div key={g.titulo} className="ind-grupo"><div className="ind-grupo-tit">{g.titulo} <span className="sub">({g.filas.length})</span></div><TablaDetalle columnas={g.columnas} filas={g.filas} vacio="Ninguno" /></div>
  ))
  return <><TablaDetalle columnas={d.columnas} filas={d.filas} />{d.pie && <p className="sub">{d.pie}</p>}</>
}

/** Tabla de indicadores: mes anterior, mes, meta e histórico, todo en la misma unidad; los que tienen desglose se abren. */
function TablaIndicadores({ lista, rep }) {
  const [abiertos, setAbiertos] = useState(() => new Set())
  const alternar = id => setAbiertos(s => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n })
  return (
    <div className="dsp-tabla-wrap">
      <table className="dsp-tabla ix-tabla">
        <thead><tr><th>Indicador</th><th className="n">{mesCorto(rep.ant)}</th><th className="n">{mesCorto(rep.r.mes)}</th><th className="n">Meta</th><th className="n" title="Promedio de los meses anteriores">Histórico</th></tr></thead>
        <tbody>
          {lista.map(i => {
            const abierto = abiertos.has(i.id)
            return (
              <Fragment key={i.id}>
                <tr className={i.detalle ? 'ind-clic' : ''} onClick={i.detalle ? () => alternar(i.id) : undefined}>
                  <td>
                    <Punto t={i.tono} />
                    {i.codigo && <span className="ind-codigo">{i.codigo}</span>}
                    <span className="ind-nombre">{i.detalle && <span className="ind-flecha">{abierto ? '▾' : '▸'}</span>}{i.nombre}</span>
                    <div className="sub ind-nota">{i.fuente === 'auto' ? 'Automático' : 'Captura a mano'}{i.nota ? ` · ${i.nota}` : ''}</div>
                    {i.comentario && <div className="ix-coment">{i.comentario}{i.fechaLimite ? ` · fecha límite ${i.fechaLimite}` : ''}</div>}
                  </td>
                  <td className="n sub">{formato(i, i.anterior)}</td>
                  <td className="n"><b>{valorTxt(i)}</b></td>
                  <td className="n sub">{metaTxt(i)}</td>
                  <td className="n sub">{i.ref ? formato(i, i.ref.promedio) : '—'}</td>
                </tr>
                {abierto && <tr className="ind-detalle"><td colSpan={5}><Detalle d={i.detalle} /></td></tr>}
              </Fragment>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
function Grupos({ sec, rep }) {
  const lista = sec.indicadores.filter(i => !i.esMeta)
  return [...new Set(lista.map(i => i.grupo))].map(g => {
    const l = lista.filter(i => i.grupo === g)
    return (
      <details key={g} className="ix-sub">
        <summary><span>{g} · {l.length}</span><Pills c={cuentaRapida(l)} /></summary>
        <TablaIndicadores lista={l} rep={rep} />
      </details>
    )
  })
}
function Top10({ filas, meses }) {
  const [abierto, setAbierto] = useState(null)
  if (!filas?.length) return null
  const clase = v => (v == null ? '' : v >= 95 ? 'ok' : v >= 90 ? 'medio' : 'mal')
  return (
    <details className="ix-sub">
      <summary><span>Top {filas.length} de proyectos por índice de desempeño</span><span className="sub">verde ≥ 95% · los meses anteriores se guardan al enviar</span></summary>
      <div className="dsp-tabla-wrap">
        <table className="dsp-tabla ix-heat">
          <thead><tr><th>Proyecto</th>{meses.map(m => <th key={m} className="n">{mesCorto(m).slice(0, 3)}</th>)}</tr></thead>
          <tbody>{filas.map(f => (
            <Fragment key={f.clave}>
              <tr><td>{f.projectId ? <><span className="dsp-chev">{abierto === f.clave ? '▾' : '▸'}</span><a className="dsp-link" role="button" tabIndex={0} onClick={() => setAbierto(a => (a === f.clave ? null : f.clave))}>{f.titulo}</a></> : f.titulo}</td>{f.valores.map((v, k) => <td key={k} className={`n ${clase(v)}`}>{v == null ? '—' : pctTxt(v, 1)}</td>)}</tr>
              {abierto === f.clave && <tr className="dsp-fila-detalle"><td colSpan={meses.length + 1}><DetalleProyecto projectId={f.projectId} onCerrar={() => setAbierto(null)} /></td></tr>}
            </Fragment>
          ))}</tbody>
        </table>
      </div>
    </details>
  )
}
function Seccion({ id, etiqueta, titulo, texto, children }) {
  return (
    <section className="card ix-sec" id={id}>
      <div className="ix-sh"><div className="ix-lab">{etiqueta}</div><div><h2>{titulo}</h2>{texto && <p className="sub">{texto}</p>}</div></div>
      {children}
    </section>
  )
}
export function TemasVista({ texto }) {
  let temas = []
  try { temas = JSON.parse(texto || '[]').filter(t => t.titulo || t.texto) } catch { temas = [] }
  if (!temas.length) return <p className="sub">Todavía no hay temas capturados.</p>
  return <div className="ix-temas">{temas.map((t, k) => <div key={k} className="ix-tema"><b>{t.titulo}</b><p>{t.texto}</p>{t.estado && <span className="ix-pill ok">{t.estado}</span>}</div>)}</div>
}

// ── Captura ─────────────────────────────────────────────────────────────────
function CampoTexto({ valor, onGuardar, deshabilitado, area, ...props }) {
  const [v, setV] = useState(valor || '')
  useEffect(() => { setV(valor || '') }, [valor])
  const C = area ? 'textarea' : 'input'
  return <C className="input" value={v} disabled={deshabilitado} onChange={e => setV(e.target.value)} onBlur={() => v !== (valor || '') && onGuardar(v)} {...props} />
}
function Temas({ fila, onGuardar, deshabilitado }) {
  let temas = []
  try { temas = JSON.parse(fila?.texto || '[]') } catch { temas = [] }
  const guardar = l => onGuardar({ texto: JSON.stringify(l) })
  const cambiar = (k, campo, v) => guardar(temas.map((t, j) => (j === k ? { ...t, [campo]: v } : t)))
  return (
    <div className="ix-temas-ed">
      {temas.map((t, k) => (
        <div key={k} className="ix-tema-ed">
          <CampoTexto valor={t.titulo} placeholder="Título" aria-label="Título del tema" deshabilitado={deshabilitado} onGuardar={v => cambiar(k, 'titulo', v)} />
          <CampoTexto valor={t.texto} placeholder="Qué pasó" aria-label="Descripción del tema" deshabilitado={deshabilitado} onGuardar={v => cambiar(k, 'texto', v)} />
          <CampoTexto valor={t.estado} placeholder="Estado (Completado, Cierra 11 dic…)" aria-label="Estado del tema" deshabilitado={deshabilitado} onGuardar={v => cambiar(k, 'estado', v)} />
          {!deshabilitado && <button className="btn btn-outline btn-sm" type="button" onClick={() => guardar(temas.filter((_, j) => j !== k))}>Quitar</button>}
        </div>
      ))}
      {!deshabilitado && temas.length < 8 && <button className="btn btn-outline btn-sm" type="button" onClick={() => guardar([...temas, { titulo: '', texto: '', estado: '' }])}>Agregar tema</button>}
    </div>
  )
}

/** Cuenta regresiva del cierre de captura. Dirección General la puede mover o cerrar ya. */
function RelojCierre({ mes, captura, esDG, setCaptura }) {
  const [ahora, setAhora] = useState(Date.now())
  useEffect(() => { const i = setInterval(() => setAhora(Date.now()), 30000); return () => clearInterval(i) }, [])
  const [editando, setEditando] = useState(false)
  const iso = cierreDe(captura, mes)
  const cerrado = estaCerrado(captura, mes, ahora)
  const local = new Date(new Date(iso).getTime() - new Date(iso).getTimezoneOffset() * 60000).toISOString().slice(0, 16)
  const guardar = async nuevo => {
    try { await guardarItem(mes, CLAVE_CIERRE, { texto: nuevo }); setCaptura(await cargarCaptura(mes)); setEditando(false) } catch (e) { alert('No se pudo guardar: ' + (e.message || e)) }
  }
  return (
    <div className={`ix-cierre ${cerrado ? 'cerrado' : ahora > new Date(iso).getTime() - 86400000 ? 'urgente' : ''}`}>
      <span className="reloj" aria-hidden="true">{cerrado ? '🔒' : '⏳'}</span>
      <div>
        <b>{cerrado ? `Captura cerrada el ${fechaCierreTxt(iso)}` : `Cierre de captura: ${fechaCierreTxt(iso)} · faltan ${faltaTexto(iso, ahora)}`}</b>
        <span className="sub">{cerrado ? 'La presentación sale con las áreas que sí enviaron; las demás aparecen como “No enviado a tiempo”.' : 'Si un área no envía antes de esa hora, la presentación sale sin ella.'}</span>
      </div>
      {esDG && (editando ? (
        <span className="acciones">
          <input type="datetime-local" className="input" defaultValue={local} onBlur={e => e.target.value && guardar(new Date(e.target.value).toISOString())} aria-label="Fecha y hora del cierre" />
          <button className="btn btn-outline btn-sm" type="button" onClick={() => guardar(cierrePorOmision(mes))}>Por omisión</button>
        </span>
      ) : (
        <span className="acciones">
          <button className="btn btn-outline btn-sm" type="button" onClick={() => setEditando(true)}>Cambiar fecha</button>
          {!cerrado && <button className="btn btn-outline btn-sm" type="button" onClick={() => window.confirm('¿Cerrar la captura ahora? Las áreas que no han enviado ya no podrán hacerlo.') && guardar(new Date().toISOString())}>Cerrar ya</button>}
          {cerrado && <button className="btn btn-outline btn-sm" type="button" onClick={() => setEditando(true)}>Reabrir plazo</button>}
        </span>
      ))}
    </div>
  )
}

function PanelCaptura({ rep, crudo, mes, email, esDG, setCaptura, setEnvios }) {
  const yo = crudo.datos.directorio.find(d => lower(d.email) === lower(email))
  const [secId, setSecId] = useState(() => (esDG ? 'negocio' : AREA_A_SECCION[yo?.area] || 'admin'))
  const [error, setError] = useState('')
  const [enviando, setEnviando] = useState(false)
  const sec = rep.secciones.find(s => s.id === secId)
  const envio = crudo.envios?.[secId]
  const enviada = envio?.estado === 'enviada'
  const items = itemsDeCaptura(sec)
  const cap = crudo.captura || {}
  const listos = items.filter(it => cap[it.clave]?.listo).length
  const sinTabla = !!crudo.envios?._sinTabla

  const guardar = async (clave, cambios) => {
    setError('')
    try { await guardarItem(mes, clave, cambios); setCaptura(await cargarCaptura(mes)) } catch (e) { setError('No se pudo guardar: ' + (e.message || e)) }
  }
  const enviar = async estado => {
    setEnviando(true); setError('')
    try {
      if (estado === 'enviada') await guardarSnapshot(mes, sec, rep.top)
      await guardarEnvio(mes, secId, estado)
      setEnvios(await cargarEnvios(mes))
    } catch (e) { setError((estado === 'enviada' ? 'No se pudo enviar: ' : 'No se pudo reabrir: ') + (e.message || e)) }
    setEnviando(false)
  }

  return (
    <div className="ix-panel">
      <div className="ix-who">
        <label htmlFor="ix-area">Área que capturas</label>
        <select id="ix-area" className="input" value={secId} onChange={e => setSecId(e.target.value)}>
          {rep.secciones.map(s => <option key={s.id} value={s.id}>{s.corto}{crudo.envios?.[s.id]?.estado === 'enviada' ? ' · enviada' : ''}</option>)}
        </select>
        <span className={`ix-estado ${enviada ? 'ok' : 'medio'}`}>{enviada ? 'Enviada' : 'Borrador'}</span>
        <span className="sub">{enviada ? `por ${envio.enviado_por} · ${new Date(envio.enviado_at).toLocaleString('es-MX', { dateStyle: 'medium', timeStyle: 'short' })}` : `${listos} de ${items.length} listos`}</span>
      </div>
      {sinTabla && <div className="dsp-error">Falta correr en Supabase <code>supabase/migration_2026_12_indicadores_captura.sql</code> para palomear y enviar.</div>}
      {error && <div className="dsp-error">{error}</div>}
      <div className="ix-ck head"><span /><span>Dato</span><span>Valor</span><span>Comentario o acción requerida</span><span>Fecha límite</span></div>
      {items.map(it => {
        const f = cap[it.clave]
        const bloq = enviada || sinTabla
        const ancho = it.tipo === 'texto' || it.tipo === 'temas'
        return (
          <div key={it.clave} className={`ix-ck${f?.listo ? ' hecho' : ''}${ancho ? ' ancho' : ''}`}>
            <input type="checkbox" id={'ck-' + it.clave} checked={!!f?.listo} disabled={bloq} aria-label={`Listo: ${it.nombre}`} onChange={e => guardar(it.clave, { listo: e.target.checked })} />
            <label htmlFor={'ck-' + it.clave}>
              {it.nombre}
              <span className="sub">{it.i ? (it.tipo === 'nota' ? `${valorTxt(it.i)} · meta ${metaTxt(it.i)}` : it.i.meta != null ? `meta ${metaTxt(it.i)}` : it.i.frecuencia || '') : it.ayuda || ''}</span>
            </label>
            {it.tipo === 'valor' && (it.i.tipo === 'sino'
              ? <select className="input" value={f?.texto || ''} disabled={bloq} aria-label={it.nombre} onChange={e => guardar(it.clave, { texto: e.target.value })}><option value="">—</option><option>Sí</option><option>No</option></select>
              : <CampoTexto valor={f?.valor != null ? String(+f.valor) : ''} inputMode="decimal" placeholder={it.i.tipo === 'pct' ? '%' : it.i.tipo === 'dinero' ? '$' : 'Valor'} aria-label={it.nombre} deshabilitado={bloq}
                  onGuardar={v => guardar(it.clave, { valor: v.trim() === '' ? null : Number(v.replace(/[$,%\s]/g, '')) })} />)}
            {it.tipo === 'nota' && <span className="sub">automático</span>}
            {it.tipo === 'texto' && <CampoTexto area={!it.corto} rows={4} valor={f?.texto} aria-label={it.nombre} deshabilitado={bloq} placeholder={it.corto ? 'Ej. Noviembre cerró con resultado positivo, pero cobró lento' : 'Desempeño operativo, highlights, aditivas, estimación…'} onGuardar={v => guardar(it.clave, { texto: v })} />}
            {it.tipo === 'temas' && <Temas fila={f} deshabilitado={bloq} onGuardar={c => guardar(it.clave, c)} />}
            {!ancho && <CampoTexto valor={f?.comentario} placeholder={it.tipo === 'nota' ? 'Causa y acción' : 'Comentario'} aria-label={'Comentario de ' + it.nombre} deshabilitado={bloq} onGuardar={v => guardar(it.clave, { comentario: v })} />}
            {!ancho && <input type="date" className="input" value={f?.fecha_limite || ''} disabled={bloq} aria-label={'Fecha límite de ' + it.nombre} onChange={e => guardar(it.clave, { fecha_limite: e.target.value || null })} />}
          </div>
        )
      })}
      <div className="ix-acciones">
        {enviada
          ? (esDG ? <button className="btn btn-outline" type="button" disabled={enviando} onClick={() => enviar('borrador')}>Reabrir</button> : <span className="sub">Ya está enviada. Solo Dirección General la puede reabrir.</span>)
          : estaCerrado(cap, mes) && !esDG
            ? <span className="sub">🔒 La captura cerró el {fechaCierreTxt(cierreDe(cap, mes))}: esta área sale en la presentación como “No enviado a tiempo”. Solo Dirección General puede reabrir el plazo.</span>
            : <><span className="sub">{listos === items.length ? 'Todo palomeado.' : `Faltan ${items.length - listos} por palomear.`}</span>
             <button className="btn btn-primary" type="button" disabled={enviando || listos < items.length || sinTabla} onClick={() => enviar('enviada')}>{enviando ? 'Enviando…' : 'Enviar mi parte'}</button></>}
      </div>
    </div>
  )
}

// ── Página ──────────────────────────────────────────────────────────────────
export default function Indicadores() {
  const navigate = useNavigate()
  const { profile } = useAuth()
  const permiso = useVeDesempeno(profile?.email)
  // Mes del reporte: por omisión el mes anterior (se presenta a mes vencido). Si nadie eligió otro,
  // avanza solo cuando cambia el mes, aunque la página se quede abierta (el día 1 pasa al mes que sigue).
  const [elegido, setElegido] = useState(null)
  const [automatico, setAutomatico] = useState(mesAnteriorDe)
  useEffect(() => {
    const t = setInterval(() => setAutomatico(m => (m === mesAnteriorDe() ? m : mesAnteriorDe())), 60000)
    return () => clearInterval(t)
  }, [])
  const mes = elegido || automatico
  const setMes = m => setElegido(m === mesAnteriorDe() ? null : m)
  const opcionesMes = useMemo(() => Array.from({ length: 24 }, (_, k) => sumarMeses(automatico, 1 - k)), [automatico])
  const [crudo, setCrudo] = useState(null)
  const [error, setError] = useState('')
  const [cargando, setCargando] = useState(false)

  const cargar = useCallback(async () => {
    setCargando(true); setError('')
    try { setCrudo(await cargarIndicadores(mes)) } catch (e) { setError(e.message || String(e)) }
    setCargando(false)
  }, [mes])
  useEffect(() => { if (permiso) cargar() }, [permiso, cargar])
  useEffect(() => (permiso ? cadaCincoMinutos(cargar) : undefined), [permiso, cargar])

  const setCaptura = useCallback(captura => setCrudo(c => (c && c.mes === mes ? { ...c, captura } : c)), [mes])
  const setEnvios = useCallback(envios => setCrudo(c => (c && c.mes === mes ? { ...c, envios } : c)), [mes])

  const rep = useMemo(() => {
    if (!crudo || crudo.mes !== mes) return null
    try { return armarReporte(crudo) } catch (e) { console.error(e); return { error: e.message || String(e) } }
  }, [crudo, mes])
  const esDG = useMemo(() => !!crudo?.datos.directorio.some(d => lower(d.email) === lower(profile?.email) && esDireccionGeneral(d.puesto)), [crudo, profile?.email])

  if (permiso == null) return <div className="main"><div className="spinner" /></div>
  if (!permiso) return <div className="main"><div className="empty-state"><h3>Indicadores del mes</h3><p>Solo los ven coordinadores, área administrativa y Dirección.</p></div></div>

  const envios = crudo?.envios && !crudo.envios._sinTabla ? crudo.envios : {}
  const enviadas = SECCIONES_IND.filter(s => envios[s.id]?.estado === 'enviada').length
  const cerrado = crudo ? estaCerrado(crudo.captura, mes) : false
  const lista = enviadas === SECCIONES_IND.length || cerrado
  const titular = crudo?.captura?.titular?.texto
  const abrirTodo = (sel, abrir) => document.querySelectorAll(`${sel} details`).forEach(d => { d.open = abrir })
  const irA = id => e => { e.preventDefault(); document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }

  return (
    <div className="main dsp ind ix">
      <div className="page-header">
        <div>
          <h1 className="page-title">Indicadores <span className="accent">del mes</span></h1>
          <div className="page-subtitle">Reporte RC-DI-05 · {textoMes(mes)}</div>
        </div>
        <div className="flex" style={{ gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <select className="input" value={mes} onChange={e => setMes(e.target.value)} aria-label="Mes del reporte">
            {opcionesMes.map(m => <option key={m} value={m}>{textoMes(m)}{m === automatico ? ' (mes a reportar)' : m === opcionesMes[0] ? ' (en curso)' : ''}</option>)}
          </select>
          <button className="btn btn-outline" onClick={cargar} disabled={cargando}>{cargando ? 'Actualizando…' : 'Actualizar'}</button>
          <button className="btn btn-primary" onClick={() => navigate(`/indicadores/presentacion?mes=${mes}`)} disabled={!rep?.secciones}>Presentación</button>
        </div>
      </div>

      <PestanasIndicadores />
      {error && <div className="card dsp-error">No se pudo cargar: {error}</div>}
      {rep?.error && <div className="card dsp-error">No se pudo calcular: {rep.error}</div>}

      {!rep?.secciones ? (!error && <div className="spinner" />) : (
        <RecargaDesempeno.Provider value={cargar}><VeDinero.Provider value={false}><DatosDesempeno.Provider value={crudo.datos}>
          <div className="card ix-portada">
            <h2>{titular || `${textoMes(mes)}: ${rep.todos.filter(i => i.tono === 'ok').length} indicadores en meta y ${rep.rojos.length} fuera de meta`}</h2>
            <p>{rep.todos.length} indicadores; {rep.resumen.automaticos} se llenan solos con BEApp. {rep.lecturas.slice(0, 2).map(l => `${l.t}: ${l.v}.`).join(' ')} {enviadas} de {SECCIONES_IND.length} áreas ya enviaron su captura.</p>
          </div>

          <nav className="ix-nav" aria-label="Secciones">
            {[['ix-resumen', 'Resumen ejecutivo'], ['ix-atencion', 'Requiere atención'], ['ix-ciclo', 'El ciclo del negocio'], ['ix-areas', 'Indicadores por área'], ['ix-captura', 'Mi captura'], ['ix-presentacion', 'Presentación']].map(([id, t]) => <a key={id} href={'#' + id} onClick={irA(id)}>{t}</a>)}
          </nav>

          <Seccion id="ix-resumen" etiqueta="Resumen ejecutivo" titulo="Ocho cifras del mes, su tendencia y los temas clave" texto={`Cada cifra trae su cambio contra ${mesCorto(rep.ant).toLowerCase()} y, cuando hay historia, la línea de los últimos 12 meses.`}>
            <div className="ix-figs">
              {rep.figs.map(f => (
                <div key={f.id} className={`ix-fig ${f.tono}`}>
                  <div className="ix-fig-k">{f.nombre}</div>
                  <div className="ix-fig-n">{f.valor}</div>
                  <div className="sub">{[f.cambio, f.meta].filter(Boolean).join(' · ') || (f.i ? '' : 'sin datos este mes')}</div>
                  <Spark serie={f.serie} tono={f.tono} />
                </div>
              ))}
            </div>
            <div className="ix-split">
              <div>
                <h3 className="ix-cap">Salud por área</h3>
                <p className="sub">Todos los indicadores de cada área según su semáforo. Despliega para ver el detalle.</p>
                <div className="ix-leg"><span><i className="ok" />Bien</span><span><i className="medio" />Ojo</span><span><i className="mal" />Mal</span><span><i className="neutro" />Informativo</span><span><i className="sin" />Sin dato</span></div>
                {rep.salud.map(({ s, cuenta }) => (
                  <details key={s.id} className="ix-det">
                    <summary><span className="ix-hb"><span className="ix-hb-n">{s.corto}</span><Barra c={cuenta} alto /><span className="sub">{s.indicadores.filter(i => !i.esMeta).length}</span></span></summary>
                    <div className="ix-body"><Grupos sec={s} rep={rep} /></div>
                  </details>
                ))}
              </div>
              <div>
                <h3 className="ix-cap">Lo que dice el mes</h3>
                <p className="sub">Lecturas que salen solas de los indicadores.</p>
                <ol className="ix-att">
                  {rep.lecturas.length ? rep.lecturas.map(l => <li key={l.t}><span className="t">{l.t}</span><span className={`v ${l.tono}`}>{l.v}</span><span className="w">{l.w}</span></li>) : <li><span className="w">Todavía no hay datos suficientes este mes.</span></li>}
                </ol>
              </div>
            </div>
            <h3 className="ix-cap" style={{ marginTop: 22 }}>Temas clave del mes</h3>
            <p className="sub">Los escribe Dirección en su captura y pasan tal cual a la presentación.</p>
            <TemasVista texto={crudo.captura?.['temas:mes']?.texto} />
          </Seccion>

          <Seccion id="ix-atencion" etiqueta="Requiere atención" titulo={rep.rojos.length ? `${rep.rojos.length} indicadores en rojo, cada uno con dueño y causa` : 'Ningún indicador en rojo este mes'} texto="Solo lo que está fuera de meta. La causa la escribe cada responsable en su captura.">
            <ol className="ix-att">
              {rep.rojos.map(({ i, sec }) => (
                <li key={i.id}>
                  <span className="t">{i.nombre}<br /><span className="sub">{sec.corto} · meta {metaTxt(i)} · {mesCorto(rep.ant).toLowerCase()} {formato(i, i.anterior)}</span></span>
                  <span className="v mal">{valorTxt(i)}</span>
                  <span className="w"><b>{sec.responsable}:</b> {i.comentario || 'Sin causa capturada todavía.'}{i.fechaLimite ? ` Fecha límite ${i.fechaLimite}.` : ''}</span>
                </li>
              ))}
            </ol>
          </Seccion>

          <Seccion id="ix-ciclo" etiqueta="El ciclo del negocio" titulo="Del pipeline al resultado: dónde se pierde el mes" texto="Cada capítulo es un tramo del ciclo. Cerrado muestra su cifra; abierto, las áreas que lo alimentan.">
            <div className="ix-cycle">
              {rep.etapas.map((e, k) => <div key={e.k} className="ix-stg"><div className="sub">Paso {k + 1}</div><div className="ix-stg-n">{e.n}</div><Barra c={e.cuenta} /></div>)}
            </div>
            <p className="sub" style={{ margin: '6px 0 12px' }}>El resultado del mes regresa al paso 1 como meta de venta del siguiente.</p>
            <div className="ix-tools"><button className="btn btn-outline btn-sm" onClick={() => abrirTodo('#ix-caps', true)}>Abrir todo</button><button className="btn btn-outline btn-sm" onClick={() => abrirTodo('#ix-caps', false)}>Cerrar todo</button></div>
            <div id="ix-caps">
              {rep.capitulos.map(c => (
                <details key={c.n} className="ix-det ix-ch">
                  <summary>
                    <span><span className="ix-cn">{c.n}</span><span className="ix-cs">{c.resumen}</span></span>
                    <span className={`ix-ck-n ${c.key?.tono || ''}`}>{c.key ? valorTxt(c.key) : '—'}<small>{c.key?.nombre?.split('(')[0] || ''}</small></span>
                  </summary>
                  <div className="ix-body">
                    {rep.secciones.filter(s => c.lista.some(i => i.seccion === s.id)).map(s => {
                      const l = c.lista.filter(i => i.seccion === s.id)
                      return <details key={s.id} className="ix-sub"><summary><span>{s.corto} · {s.responsable}</span><Pills c={cuentaRapida(l)} /></summary><TablaIndicadores lista={l} rep={rep} /></details>
                    })}
                  </div>
                </details>
              ))}
            </div>
          </Seccion>

          <Seccion id="ix-areas" etiqueta="Indicadores por área" titulo={`${rep.todos.length} indicadores del mes, cada área en su carpeta`} texto="Dentro de cada área, agrupados por tema. Consultoría, Commissioning y Modelación incluyen el top 10 de proyectos por índice.">
            <div className="ix-tools"><button className="btn btn-outline btn-sm" onClick={() => abrirTodo('#ix-lista', true)}>Abrir todo</button><button className="btn btn-outline btn-sm" onClick={() => abrirTodo('#ix-lista', false)}>Cerrar todo</button></div>
            <div id="ix-lista">
              {rep.secciones.map(s => {
                const l = s.indicadores.filter(i => !i.esMeta)
                return (
                  <details key={s.id} className="ix-det">
                    <summary><span><b>{s.nombre}</b> <span className="sub">· {l.length} indicadores, {l.filter(i => i.fuente === 'auto').length} automáticos · {s.responsable}</span></span><Pills c={cuentaRapida(l)} /></summary>
                    <div className="ix-body">
                      <Grupos sec={s} rep={rep} />
                      <Top10 filas={rep.top[s.id]} meses={rep.meses} />
                      {s.comentario?.texto && <div className="ix-temas-area"><b>Temas clave del área</b><p>{s.comentario.texto}</p></div>}
                    </div>
                  </details>
                )
              })}
            </div>
          </Seccion>

          <Seccion id="ix-captura" etiqueta="Mi captura" titulo="Cada responsable llena lo suyo, lo palomea y lo envía" texto="Como una estimación: mientras falte algo queda en borrador; al palomear todo se envía y se bloquea. Cuando las nueve áreas envían, se libera la presentación.">
            <div className="ix-avance">
              <b>{enviadas} de {SECCIONES_IND.length} áreas enviaron su captura de {textoMes(mes)}</b>
              <div className="ix-track">{SECCIONES_IND.map(s => <span key={s.id} className={envios[s.id]?.estado === 'enviada' ? 'on' : ''} title={`${s.nombre}: ${envios[s.id]?.estado || 'borrador'}`} />)}</div>
              {enviadas < SECCIONES_IND.length && <span className="sub">Faltan: {SECCIONES_IND.filter(s => envios[s.id]?.estado !== 'enviada').map(s => s.responsable).join(', ')}</span>}
            </div>
            <RelojCierre mes={mes} captura={crudo.captura} esDG={esDG} setCaptura={setCaptura} />
            <PanelCaptura rep={rep} crudo={crudo} mes={mes} email={profile?.email} esDG={esDG} setCaptura={setCaptura} setEnvios={setEnvios} />
          </Seccion>

          <Seccion id="ix-presentacion" etiqueta="Presentación" titulo={enviadas === SECCIONES_IND.length ? 'La presentación está lista para imprimir' : cerrado ? `La presentación está lista con ${enviadas} de ${SECCIONES_IND.length} áreas (cerró la captura)` : `La presentación se libera cuando las ${SECCIONES_IND.length} áreas envían o cierra la captura (van ${enviadas})`} texto="Mismo formato que la de noviembre: portada, temas clave, resumen, y por cada área su separador, sus temas clave, el top 10 y la tabla de indicadores contra el mes anterior. Se imprime a PDF tamaño carta horizontal, una lámina por página.">
            <div className="ix-tools" style={{ justifyContent: 'flex-start' }}>
              <button className="btn btn-primary" onClick={() => navigate(`/indicadores/presentacion?mes=${mes}`)}>{lista ? 'Abrir e imprimir' : 'Ver borrador'}</button>
            </div>
          </Seccion>
        </DatosDesempeno.Provider></VeDinero.Provider></RecargaDesempeno.Provider>
      )}
    </div>
  )
}
