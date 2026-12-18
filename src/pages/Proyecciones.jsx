import { Fragment, useEffect, useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useAuth } from '../hooks/useAuth'
import { fetchMyAssignments } from '../lib/directorio'
import { toast } from '../components/Toast'
import GraficaProyecciones from '../components/GraficaProyecciones'
import TarjetaProyeccion from '../components/TarjetaProyeccion'
import FormProyeccion from '../components/FormProyeccion'
import GanttProyecciones from '../components/GanttProyecciones'
import NoCobrado from '../components/NoCobrado'
import { isReadOnlyRole } from '../lib/directorio'
import { useVeDesempeno } from '../hooks/useVeDesempeno'
import { fmtMoney } from '../utils/format'
import {
  AREAS, COLOR_AREA, mesIso, sumarMeses, textoMes, textoMesCorto, rangoMeses, prepararProyecto, estimadoPorMes, estimadoPorConcepto,
  sumarProyecciones, estaCongelada, textoCongelamiento, fechaCongelamiento, quienProyecta, responsables, equipos, versionesDelMes,
  duenosProyecciones, esMiConcepto, cargarDirectorioProyecciones, exportarMesExcel,
} from '../lib/proyecciones'
import { cargarExcelJS, bajarArchivo } from '../lib/cargarModulo'

const corto = v => (v ? `$${Math.round(v).toLocaleString('es-MX')}` : '')
const Punto = ({ area }) => <span style={{ width: 8, height: 8, borderRadius: 2, background: COLOR_AREA[area], flex: 'none', display: 'inline-block' }} />
const fechaTxt = d => new Date(String(d).length <= 10 ? `${d}T12:00:00` : d).toLocaleDateString('es-MX', { day: 'numeric', month: 'short', year: 'numeric' })
const sinMonto = f => f.tbd && !(+f.monto > 0)
const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

/** Días que faltan para una fecha (0 = hoy). */
const diasPara = d => { const h = new Date(); h.setHours(0, 0, 0, 0); const x = new Date(d); x.setHours(0, 0, 0, 0); return Math.round((x - h) / 86400000) }

/**
 * Proyecciones de cobro de la empresa: por mes (con sus conceptos), resumen de 3 o 12 meses (general, por proyecto, área o líder de proyecto)
 * y el baúl (pasadas e historial). Coordinadores, PMO y Dirección ven todo (los proyectos plegados; con un clic se abre la tarjeta);
 * los demás ven solo sus proyectos.
 */
export default function Proyecciones() {
  const navigate = useNavigate()
  const { profile } = useAuth()
  const veDesempeno = useVeDesempeno(profile?.email)
  // Ven todo: coordinadores, PMO y Dirección. Los demás, solo sus proyectos
  const veTodo = profile?.role === 'coordinador' || veDesempeno === true
  const hoy = mesIso(new Date())
  const [datos, setDatos] = useState(null)
  const [params] = useSearchParams()
  const [tab, setTab] = useState(() => (['mes', 'anio', 'gantt', 'baul', 'nocobrado'].includes(params.get('tab')) ? params.get('tab') : 'mes')) // mes | anio | baul | nocobrado
  const tabPedida = params.get('tab')
  useEffect(() => { if (['mes', 'anio', 'gantt', 'baul', 'nocobrado'].includes(tabPedida)) setTab(tabPedida) }, [tabPedida])
  const [mes, setMes] = useState(hoy)
  const [estado, setEstado] = useState('Todos')
  const [area, setArea] = useState('Todas')
  const [buscar, setBuscar] = useState('')
  const [agrupar, setAgrupar] = useState(true)
  const [soloMios, setSoloMios] = useState(false)
  const [mios, setMios] = useState({})
  // Baúl
  const [seccion, setSeccion] = useState('pasados') // pasados | versiones | historial
  const [historial, setHistorial] = useState(null)
  const [mesBaul, setMesBaul] = useState(sumarMeses(hoy, -1))
  const [mesVersiones, setMesVersiones] = useState(hoy)
  const [mesHist, setMesHist] = useState('')
  const [conCarga, setConCarga] = useState(false)
  const [limite, setLimite] = useState(200)
  const [nueva, setNueva] = useState(null) // { project_id?, mes? } mientras se captura una proyección
  // Resumen
  const [horizonte, setHorizonte] = useState(12) // 3 | 12 meses
  const [verPor, setVerPor] = useState('proyecto') // general | proyecto | area | responsable (líder de proyecto) | persona (quien proyectó)
  const [tarjetasAbiertas, setTarjetasAbiertas] = useState(() => new Set())
  const alternarTarjeta = id => setTarjetasAbiertas(s => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n })
  const [abiertos, setAbiertos] = useState(() => new Set())
  const [ganttAbiertos, setGanttAbiertos] = useState(() => new Set())
  const [ganttVista, setGanttVista] = useState(12)
  const alternar = k => setAbiertos(s => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n })

  useEffect(() => {
    Promise.all([
      supabase.from('projects').select('*, disciplines (*, concepts(*)), estimations (*, estimation_items(*))'),
      supabase.from('proyecciones').select('id, project_id, mes, area, monto, tbd, concept_id, descripcion, creado_por'),
      supabase.from('project_members').select('project_id, rol, email'),
      cargarDirectorioProyecciones(supabase),
    ]).then(([p, pr, mi, di]) => {
      if (pr.error) toast('Faltan las tablas de proyecciones en la base (migration_2026_11_proyecciones.sql)', true)
      const nombrePorEmail = Object.fromEntries(di.filter(d => d.email).map(d => [d.email.toLowerCase(), d.nombre]))
      const projects = p.data || []
      const conceptos = new Map()
      for (const x of projects) for (const d of x.disciplines || []) for (const c of d.concepts || []) conceptos.set(c.id, { c, orden: (d.sort_order || 0) * 1e4 + (c.sort_order || 0) })
      setDatos({ projects, proyecciones: pr.data || [], nombrePorEmail, duenos: duenosProyecciones(di), conceptos, lideres: responsables(projects, mi.data || [], nombrePorEmail), equipos: equipos(projects, mi.data || [], nombrePorEmail) })
    })
  }, [])
  useEffect(() => { if (profile?.email) fetchMyAssignments(profile.email).then(setMios) }, [profile?.email])
  useEffect(() => {
    if (tab !== 'baul' || historial) return
    supabase.from('proyecciones_historial').select('*').order('hecho_en').then(({ data, error }) => {
      if (error) toast('Falta el historial de proyecciones en la base (migration_2026_11_proyecciones_historial.sql)', true)
      setHistorial(data || [])
    })
  }, [tab, historial])

  const areas = area === 'Todas' ? AREAS : [area]
  // Proyectos que pasan los filtros, con sus proyecciones (del área elegida) y lo estimado de verdad
  const base = useMemo(() => {
    if (!datos) return []
    const t = buscar.trim().toLowerCase()
    const out = []
    for (const p of datos.projects) {
      if (estado !== 'Todos' && p.status !== estado) continue
      // "Solo mis proyectos" también deja solo mis conceptos: los del área de mi rol en ese proyecto (si soy Cx, solo los de Cx)
      const misRoles = [...(mios[p.id] || []), ...(p.user_id === profile?.id ? ['lider'] : [])]
      const filas = datos.proyecciones.filter(f => f.project_id === p.id && areas.includes(f.area) && (!soloMios || esMiConcepto(f, misRoles, profile?.email, datos.duenos)))
      if ((soloMios || !veTodo) && !mios[p.id] && p.user_id !== profile?.id && !(soloMios && filas.length)) continue
      const lider = datos.lideres[p.id] || ''
      if (t && !`${p.name} ${p.client || ''} ${lider}`.toLowerCase().includes(t)) continue
      if (!filas.length) continue
      const d = prepararProyecto(p)
      out.push({ p, lider, filas, est: estimadoPorMes(p, d.disciplines, d.estimations), estC: estimadoPorConcepto(p, d.disciplines, d.estimations) })
    }
    return out
  }, [datos, estado, area, buscar, soloMios, mios, profile?.id, profile?.email, veTodo])

  if (!datos) return <div className="main"><div className="spinner" /></div>

  // Quién puede capturar: coordinador, dueño o alguien del equipo del proyecto (no "solo lectura")
  const puedeEditar = p => !isReadOnlyRole(profile) && (profile?.role === 'coordinador' || p.user_id === profile?.id || !!mios[p.id]?.length)
  const editables = datos.projects.filter(p => ['Activo', 'Pausado'].includes(p.status) && puedeEditar(p))
  async function recargar() {
    const { data } = await supabase.from('proyecciones').select('id, project_id, mes, area, monto, tbd, concept_id, descripcion, creado_por')
    setDatos(d => ({ ...d, proyecciones: data || d.proyecciones }))
    setHistorial(null)
  }

  const nombre = e => quienProyecta(e, datos.nombrePorEmail)
  // Conceptos de un proyecto en un mes, agrupados (un concepto o descripción libre por renglón)
  const conceptosDe = (b, m) => {
    const out = new Map()
    for (const f of b.filas) {
      if (f.mes !== m || sinMonto(f)) continue
      const k = f.concept_id || `${f.area}|${f.descripcion}`
      const info = f.concept_id && datos.conceptos.get(f.concept_id)
      const o = out.get(k) || { k, area: f.area, clave: info ? info.c.key : '', texto: info ? info.c.description : f.descripcion, orden: info ? info.orden : 1e9, monto: 0, quien: new Set() }
      o.monto += +f.monto || 0
      o.quien.add(nombre(f.creado_por))
      out.set(k, o)
    }
    return [...out.values()].filter(o => o.monto > 0).map(o => ({ ...o, quien: [...o.quien].filter(Boolean).join(', ') }))
      .sort((a, b) => AREAS.indexOf(a.area) - AREAS.indexOf(b.area) || a.orden - b.orden || String(a.clave).localeCompare(String(b.clave), 'es', { numeric: true }))
  }
  const totalDe = (b, m) => b.filas.reduce((s, f) => s + (f.mes === m && !sinMonto(f) ? +f.monto || 0 : 0), 0)
  const abrir = p => () => navigate(`/projects/${p.id}/proyecciones`)
  // Última estimación del proyecto (la de número más alto), para el ojito
  const ultimaEstimacion = p => [...(p.estimations || [])].sort((a, b) => (b.number || 0) - (a.number || 0))[0] || null
  const verEstimacion = p => { const e = ultimaEstimacion(p); return e ? () => navigate(`/projects/${p.id}/estimations/${e.id}`) : null }
  async function cambiarEstado(p, status) {
    if (status === p.status) return
    if (!window.confirm(`¿Cambiar ${p.name} de "${p.status || 'sin estado'}" a "${status}"?`)) return
    const { error } = await supabase.from('projects').update({ status }).eq('id', p.id)
    if (error) { toast('No se pudo cambiar el estado: ' + error.message, true); return }
    setDatos(d => ({ ...d, projects: d.projects.map(x => (x.id === p.id ? { ...x, status } : x)) }))
    toast(`${p.name}: ${status} ✓`)
  }

  // Excel del mes para cobranza: un renglón por concepto proyectado, con los filtros puestos
  async function exportarMes(m) {
    const filas = []
    for (const b of base) for (const f of b.filas) {
      if (f.mes !== m) continue
      const info = f.concept_id && datos.conceptos.get(f.concept_id)
      filas.push({
        proyecto: b.p.name, cliente: b.p.client || '', lider: b.lider || '', estadoProyecto: b.p.status || '', area: f.area,
        clave: info ? info.c.key : '', concepto: info ? info.c.description : f.descripcion || '', monto: +f.monto || 0, porDefinir: sinMonto(f),
        quien: nombre(f.creado_por), estimado: f.concept_id ? b.estC[m]?.[f.concept_id] || 0 : 0, orden: info ? info.orden : 1e9,
      })
    }
    if (!filas.length) { toast(`No hay proyecciones en ${textoMes(m)} con estos filtros`, true); return }
    filas.sort((a, b) => a.proyecto.localeCompare(b.proyecto, 'es', { numeric: true }) || AREAS.indexOf(a.area) - AREAS.indexOf(b.area) || a.orden - b.orden)
    try { await exportarMesExcel(m, filas, cargarExcelJS, bajarArchivo); toast('Excel listo ✓') } catch (e) { toast('No se pudo exportar: ' + (e.message || e), true) }
  }

  // Tarjetas de un mes, ordenadas de mayor a menor y (opcional) agrupadas por responsable
  const listaDelMes = (m, cerrado) => {
    const tarjetas = base.map(b => ({ b, conceptos: conceptosDe(b, m), total: totalDe(b, m) })).filter(x => x.conceptos.length).sort((a, b) => b.total - a.total)
    if (!tarjetas.length) return <div className="empty-state"><h3>Sin proyecciones para {textoMes(m)} con estos filtros</h3></div>
    const tarjeta = ({ b, conceptos }) => <TarjetaProyeccion key={b.p.id} p={b.p} lider={b.lider} equipo={datos.equipos[b.p.id]} conceptos={conceptos} estimado={m <= hoy ? b.estC[m] || {} : null} cerrado={cerrado} alAbrir={abrir(b.p)}
      plegable={veTodo} abierta={tarjetasAbiertas.has(b.p.id)} alAlternar={() => alternarTarjeta(b.p.id)} alVerEstimacion={verEstimacion(b.p)}
      alCambiarEstado={profile?.role === 'coordinador' && !isReadOnlyRole(profile) ? st => cambiarEstado(b.p, st) : null}
      aviso={b.p.status !== 'Activo' && !cerrado ? `Proyecto ${b.p.status.toLowerCase()} con proyección: corrige el estado o quita la proyección` : null}
      alAgregar={!cerrado && !estaCongelada(m) && puedeEditar(b.p) ? () => setNueva({ project_id: b.p.id, mes: m }) : null} />
    const todasAbiertas = tarjetas.every(t => tarjetasAbiertas.has(t.b.p.id))
    const barra = veTodo && (
      <div className="barra-tarjetas">
        <span>{tarjetas.length} {tarjetas.length === 1 ? 'proyecto' : 'proyectos'} · clic en un proyecto para ver sus conceptos</span>
        <button className="btn btn-sm btn-outline" onClick={() => setTarjetasAbiertas(todasAbiertas ? new Set() : new Set(tarjetas.map(t => t.b.p.id)))}>{todasAbiertas ? 'Contraer todo' : 'Desplegar todo'}</button>
      </div>
    )
    if (!agrupar) return <>{barra}<div className="tarjetas-proy">{tarjetas.map(tarjeta)}</div></>
    const grupos = new Map()
    for (const t of tarjetas) { const k = t.b.lider || 'Sin líder de proyecto'; grupos.set(k, [...(grupos.get(k) || []), t]) }
    return <>{barra}{[...grupos.entries()].map(([k, ts]) => ({ k, ts, total: ts.reduce((s, t) => s + t.total, 0) })).sort((a, b) => b.total - a.total).map(g => (
      <div key={g.k} className="grupo-proy">
        <div className="grupo-cab"><strong>{g.k}</strong><span>{g.ts.length} {g.ts.length === 1 ? 'proyecto' : 'proyectos'} · {fmtMoney(g.total)}</span></div>
        <div className="tarjetas-proy">{g.ts.map(tarjeta)}</div>
      </div>
    ))}</>
  }

  // Proyectos activos (con los mismos filtros de búsqueda y "solo mis proyectos") que no tienen nada proyectado en el mes
  const sinProyeccion = m => {
    const t = buscar.trim().toLowerCase()
    const conAlgo = new Set(datos.proyecciones.filter(f => f.mes === m).map(f => f.project_id))
    const lista = datos.projects.filter(p => p.status === 'Activo' && !conAlgo.has(p.id)
      && ((!soloMios && veTodo) || mios[p.id] || p.user_id === profile?.id)
      && (!t || `${p.name} ${p.client || ''} ${datos.lideres[p.id] || ''}`.toLowerCase().includes(t)))
      .sort((a, b) => a.name.localeCompare(b.name, 'es', { numeric: true }))
    if (!lista.length) return null
    const abierto = !estaCongelada(m)
    return (
      <details className="sin-proy" open>
        <summary>⚠ {lista.length} {lista.length === 1 ? 'proyecto activo sin' : 'proyectos activos sin'} proyección en {textoMes(m)}<span>{abierto ? 'si no se va a cobrar nada, no hay que hacer nada' : 'el mes ya está congelado'}</span></summary>
        <ul>
          {lista.map(p => (
            <li key={p.id}>
              <a onClick={abrir(p)} className="nombre">{p.name}</a>
              <span className="lider">{datos.lideres[p.id] || 'Sin líder de proyecto'}</span>
              {abierto && puedeEditar(p) ? <button className="btn btn-outline btn-sm" onClick={() => setNueva({ project_id: p.id, mes: m })}>＋ Proyectar</button> : <span />}
            </li>
          ))}
        </ul>
      </details>
    )
  }

  // Sumas por mes y área de los proyectos filtrados
  const sumas = meses => {
    const proyectado = {}, estimado = {}
    for (const b of base) {
      const s = sumarProyecciones(b.filas.filter(f => meses.includes(f.mes)))
      for (const m of meses) for (const a of areas) {
        if (s.porMes[m]?.[a]) { proyectado[m] ||= {}; proyectado[m][a] = (proyectado[m][a] || 0) + s.porMes[m][a] }
        if (b.est[m]?.[a]) { estimado[m] ||= {}; estimado[m][a] = (estimado[m][a] || 0) + b.est[m][a] }
      }
    }
    const tot = (o, m) => areas.reduce((x, a) => x + (o[m]?.[a] || 0), 0)
    return { proyectado, estimado, tot }
  }

  const doce = rangoMeses(hoy, sumarMeses(hoy, 11))
  const todosMeses = [...new Set(datos.proyecciones.map(f => f.mes))].sort()
  const pasados = todosMeses.length && todosMeses[0] < hoy ? rangoMeses(todosMeses[0], sumarMeses(hoy, -1)).reverse() : []

  const filtros = (
    <div className="card mb-md filtros-proy">
      <input type="search" placeholder="Buscar proyecto, cliente o líder de proyecto…" value={buscar} onChange={e => setBuscar(e.target.value)} style={{ fontSize: 13, minWidth: 240 }} />
      <select value={estado} onChange={e => setEstado(e.target.value)} style={{ fontSize: 13 }}>
        {['Todos', 'Activo', 'Pausado', 'Inactivo', 'Terminado', 'Cancelado'].map(s => <option key={s} value={s}>{s === 'Todos' ? 'Todos los estados' : `Proyectos ${s.toLowerCase()}s`}</option>)}
      </select>
      <select value={area} onChange={e => setArea(e.target.value)} style={{ fontSize: 13 }}>
        <option value="Todas">Todas las áreas</option>
        {AREAS.map(a => <option key={a} value={a}>{a}</option>)}
      </select>
      {veTodo
        ? <label title="Tus proyectos y, dentro de ellos, solo los conceptos de tu área (si eres Cx, los de Commissioning; si eres líder, todos)"><input type="checkbox" checked={soloMios} onChange={e => setSoloMios(e.target.checked)} /> Solo mis proyectos</label>
        : <><span className="ayuda">Ves solo tus proyectos</span><label><input type="checkbox" checked={soloMios} onChange={e => setSoloMios(e.target.checked)} /> Solo mis conceptos</label></>}
      {tab !== 'anio' && <label><input type="checkbox" checked={agrupar} onChange={e => setAgrupar(e.target.checked)} /> Agrupar por líder de proyecto</label>}
    </div>
  )

  const kpisMes = (m, conEstimado) => {
    const { proyectado, estimado, tot } = sumas([m])
    const total = tot(proyectado, m), est = tot(estimado, m)
    const nProyConMonto = base.filter(b => b.filas.some(f => f.mes === m && !sinMonto(f))).length
    const faltan = diasPara(fechaCongelamiento(m))
    return (
      <div className="kpis-proy">
        <div className="stat-box"><div className="stat-label">Proyectado {textoMes(m)}</div><div className="stat-value green">{fmtMoney(total)}</div><div className="stat-sub">{nProyConMonto} proyectos</div></div>
        {conEstimado
          ? <div className="stat-box"><div className="stat-label">Estimado (enviado)</div><div className="stat-value">{fmtMoney(est)}</div><div className="stat-sub">{total > 0 ? `${Math.round((est / total) * 100)}% de lo proyectado` : '—'}</div></div>
          : <div className={`stat-box cuenta-regresiva${!estaCongelada(m) && faltan <= 3 ? ' urge' : ''}`}><div className="stat-label">{estaCongelada(m) ? 'Congelada' : 'Se congela en'}</div><div className="stat-value">{estaCongelada(m) ? '🔒' : faltan === 0 ? 'Hoy' : `${faltan} ${faltan === 1 ? 'día' : 'días'}`}</div><div className="stat-sub">{estaCongelada(m) ? `desde el ${textoCongelamiento(m)}: ya no se cambia` : `el ${textoCongelamiento(m)} (día 15 o el siguiente hábil)`}</div></div>}
        {areas.map(a => <div key={a} className="stat-box"><div className="stat-label" style={{ display: 'flex', alignItems: 'center', gap: 6 }}><Punto area={a} />{a}</div><div className="stat-value">{fmtMoney(proyectado[m]?.[a] || 0)}</div><div className="stat-sub">{conEstimado ? `estimado ${fmtMoney(estimado[m]?.[a] || 0)}` : total > 0 ? `${Math.round(((proyectado[m]?.[a] || 0) / total) * 100)}% del mes` : '—'}</div></div>)}
      </div>
    )
  }

  // ── Por mes ──
  const vistaMes = (
    <>
      <div className="selector-mes">
        <button className="btn btn-sm btn-outline" disabled={mes <= hoy} onClick={() => setMes(sumarMeses(mes, -1))} aria-label="Mes anterior">‹</button>
        <select value={mes} onChange={e => setMes(e.target.value)} aria-label="Mes">
          {doce.map(m => <option key={m} value={m}>{textoMes(m)}{estaCongelada(m) ? ' 🔒' : ''}{m === hoy ? ' (este mes)' : ''}</option>)}
        </select>
        <button className="btn btn-sm btn-outline" disabled={mes >= doce.at(-1)} onClick={() => setMes(sumarMeses(mes, 1))} aria-label="Mes siguiente">›</button>
        <span className="ayuda">Mes de la estimación · se factura en {textoMes(sumarMeses(mes, 1))}{mes === hoy ? ' · ✓ marca lo que ya se estimó' : ''}</span>
        <button className="btn btn-sm btn-outline" style={{ marginLeft: 'auto' }} onClick={() => exportarMes(mes)} title="Excel con lo proyectado del mes, concepto por concepto (con los filtros de abajo)">⬇ Exportar mes a Excel</button>
      </div>
      {filtros}
      {kpisMes(mes, false)}
      {listaDelMes(mes, false)}
      {sinProyeccion(mes)}
    </>
  )

  // ── Gantt: un Gantt por proyecto (se despliega al abrirlo), vista anual o detalle de 3 meses ──
  const vistaGantt = (() => {
    const t = buscar.trim().toLowerCase()
    const lista = datos.projects.filter(p => (estado === 'Todos' ? ['Activo', 'Pausado'].includes(p.status) : p.status === estado)
      && ((!soloMios && veTodo) || mios[p.id] || p.user_id === profile?.id)
      && (!t || `${p.name} ${p.client || ''} ${datos.lideres[p.id] || ''}`.toLowerCase().includes(t)))
      .sort((a, b) => a.name.localeCompare(b.name, 'es', { numeric: true }))
    const email = (profile?.email || '').toLowerCase()
    const todos = lista.length > 0 && lista.every(p => ganttAbiertos.has(p.id))
    const alternarG = pid => setGanttAbiertos(s => { const n = new Set(s); if (n.has(pid)) n.delete(pid); else n.add(pid); return n })
    return (
      <>
        {filtros}
        <div className="barra-tarjetas">
          <span>{lista.length} {lista.length === 1 ? 'proyecto' : 'proyectos'} · clic en uno para ver su Gantt{estado === 'Todos' ? ' (activos y pausados)' : ''}</span>
          <span style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <span className="subpestanas" style={{ margin: 0 }} role="group" aria-label="Vista">
              <button className={ganttVista === 12 ? 'activa' : ''} onClick={() => setGanttVista(12)}>Anual</button>
              <button className={ganttVista === 3 ? 'activa' : ''} onClick={() => setGanttVista(3)}>Detalle 3 meses</button>
            </span>
            <button className="btn btn-sm btn-outline" onClick={() => setGanttAbiertos(todos ? new Set() : new Set(lista.map(p => p.id)))}>{todos ? 'Contraer todo' : 'Desplegar todo'}</button>
          </span>
        </div>
        {!lista.length && <div className="empty-state"><h3>Sin proyectos con estos filtros</h3></div>}
        {lista.map(p => {
          const filasP = datos.proyecciones.filter(f => f.project_id === p.id)
          const proximo = filasP.filter(f => f.mes >= hoy && !sinMonto(f)).reduce((x, f) => x + (+f.monto || 0), 0)
          const roles = [...(mios[p.id] || []), ...(p.user_id === profile?.id ? ['lider'] : [])]
          const abierto = ganttAbiertos.has(p.id)
          return (
            <div key={p.id} className="card mb-md gantt-lista">
              <button type="button" className="gantt-lista-cab" onClick={() => alternarG(p.id)} aria-expanded={abierto}>
                <span className="flecha">{abierto ? '▾' : '▸'}</span>
                <span className="nombre">{p.name}</span>
                <span className="sub">{datos.lideres[p.id] ? `Líder: ${datos.lideres[p.id]}` : 'Sin líder de proyecto'}</span>
                <span className="total">{proximo ? `${fmtMoney(proximo)} por cobrar` : 'Sin proyección futura'}</span>
              </button>
              {abierto && (
                <GanttProyecciones key={`${p.id}-${ganttVista}`} project={p} datos={prepararProyecto(p)} filas={filasP} email={email} duenos={datos.duenos}
                  manejaProyecto={profile?.role === 'coordinador' || roles.includes('lider')} misRoles={roles} puedeAgregar={puedeEditar(p)}
                  nombrePorEmail={datos.nombrePorEmail} onCambio={recargar} soloMioInicial={soloMios} vistaInicial={ganttVista} sinTitulo />
              )}
            </div>
          )
        })}
      </>
    )
  })()

  // ── Resumen (3 o 12 meses) ──
  const vistaAnio = (() => {
    const meses = horizonte === 3 ? doce.slice(0, 3) : doce
    const { proyectado, estimado, tot } = sumas(meses)
    const totalArea = Object.fromEntries(areas.map(a => [a, meses.reduce((x, m) => x + (proyectado[m]?.[a] || 0), 0)]))
    const total = Object.values(totalArea).reduce((x, v) => x + v, 0)
    const ir = (b, m) => { setMes(m); setBuscar(b.p.name.split(/[-_ ]/)[0]); setTab('mes'); window.scrollTo(0, 0) }

    // Renglón de un proyecto (opcional: solo un área o solo lo que proyectó una persona)
    const filaProyecto = (b, soloArea, soloPersona) => {
      const fs = b.filas.filter(f => (!soloArea || f.area === soloArea) && (!soloPersona || nombre(f.creado_por) === soloPersona))
      const porMes = Object.fromEntries(meses.map(m => [m, fs.reduce((s, f) => s + (f.mes === m && !sinMonto(f) ? +f.monto || 0 : 0), 0)]))
      const sin = Object.fromEntries(meses.map(m => [m, fs.some(f => f.mes === m && sinMonto(f))]))
      const equipo = (datos.equipos[b.p.id] || []).join(' · ')
      return { k: `${soloArea || ''}|${soloPersona || ''}|${b.p.id}`, b, fs, nombre: b.p.name, sub: [b.lider ? `Líder de proyecto: ${b.lider}` : 'Sin líder de proyecto', equipo].filter(Boolean).join(' · '), porMes, sin, total: Object.values(porMes).reduce((s, v) => s + v, 0) }
    }
    // Conceptos de un renglón de proyecto, mes por mes (los que no tienen monto no salen)
    const conceptosFila = x => {
      const out = new Map()
      for (const f of x.fs) {
        if (!meses.includes(f.mes) || sinMonto(f)) continue
        const k = f.concept_id || `${f.area}|${f.descripcion}`
        const info = f.concept_id && datos.conceptos.get(f.concept_id)
        const o = out.get(k) || { k: `${x.k}|${k}`, area: f.area, clave: info ? info.c.key : '', texto: info ? info.c.description : f.descripcion, orden: info ? info.orden : 1e9, porMes: {}, total: 0, quien: new Set() }
        o.porMes[f.mes] = (o.porMes[f.mes] || 0) + (+f.monto || 0)
        o.total += +f.monto || 0
        o.quien.add(nombre(f.creado_por))
        out.set(k, o)
      }
      return [...out.values()].filter(o => o.total > 0)
        .sort((a, b) => AREAS.indexOf(a.area) - AREAS.indexOf(b.area) || a.orden - b.orden || String(a.clave).localeCompare(String(b.clave), 'es', { numeric: true }))
    }
    const conAlgo = x => x.total > 0
    const porTotal = (a, b) => b.total - a.total
    const grupo = (k, nombre, hijos, extra = {}) => {
      const porMes = Object.fromEntries(meses.map(m => [m, hijos.reduce((s, h) => s + h.porMes[m], 0)]))
      const sin = Object.fromEntries(meses.map(m => [m, hijos.some(h => h.sin[m])]))
      return { k, nombre, hijos: hijos.sort(porTotal), porMes, sin, total: Object.values(porMes).reduce((s, v) => s + v, 0), sub: `${hijos.length} ${hijos.length === 1 ? 'proyecto' : 'proyectos'}`, ...extra }
    }

    const proyectos = base.map(b => filaProyecto(b)).filter(conAlgo).sort(porTotal)
    let filas
    if (verPor === 'area') {
      filas = areas.map(a => grupo(`area|${a}`, a, base.map(b => filaProyecto(b, a)).filter(conAlgo), { area: a })).filter(conAlgo)
    } else if (verPor === 'responsable') {
      const g = new Map()
      for (const x of proyectos) { const k = x.b.lider || 'Sin líder de proyecto'; g.set(k, [...(g.get(k) || []), x]) }
      filas = [...g.entries()].map(([k, hs]) => grupo(`resp|${k}`, k, hs)).sort(porTotal)
    } else if (verPor === 'persona') {
      // Todas las personas que tienen algo proyectado (quien capturó la proyección), no solo los líderes
      const personas = [...new Set(base.flatMap(b => b.filas.filter(f => meses.includes(f.mes) && !sinMonto(f)).map(f => nombre(f.creado_por))))]
      filas = personas.map(n => grupo(`pers|${n}`, n || 'Sin nombre', base.map(b => filaProyecto(b, null, n)).filter(conAlgo))).filter(conAlgo).sort(porTotal)
    } else if (verPor === 'general') {
      filas = areas.map(a => ({ k: `gen|${a}`, nombre: a, area: a, porMes: Object.fromEntries(meses.map(m => [m, proyectado[m]?.[a] || 0])), sin: {}, total: totalArea[a] })).filter(x => x.total > 0)
    } else filas = proyectos
    const max = Math.max(1, ...(verPor === 'general' ? filas : proyectos).flatMap(x => Object.values(x.porMes)))
    const hayGrupos = filas.some(x => x.hijos)
    const todosAbiertos = hayGrupos && filas.every(x => !x.hijos || abiertos.has(x.k))

    const celdas = (x, clic) => meses.map(m => (
      <td key={m} className="num celda" onClick={clic ? () => x.porMes[m] && ir(x.b, m) : undefined}
        style={{ background: x.porMes[m] && !x.hijos ? `rgba(42,120,214,${0.08 + 0.42 * Math.min(1, x.porMes[m] / max)})` : undefined, cursor: clic && x.porMes[m] ? 'pointer' : undefined }}
        title={clic && x.porMes[m] ? `Ver ${textoMes(m)}` : undefined}>
        {corto(x.porMes[m])}
      </td>
    ))
    // Clic en el nombre del proyecto: despliega ahí mismo sus conceptos
    const renglonProyecto = (x, hijo) => {
      const kc = `conc|${x.k}`
      const abierto = abiertos.has(kc)
      const sangria = hijo ? 26 : 10
      return (
        <Fragment key={x.k}>
          <tr className={hijo ? 'fila-hijo' : undefined}>
            <td style={{ paddingLeft: sangria }}>
              <span className="proy-desplegable" role="button" tabIndex={0} aria-expanded={abierto} title={abierto ? 'Ocultar conceptos' : 'Ver sus conceptos'}
                onClick={() => alternar(kc)} onKeyDown={e => e.key === 'Enter' && alternar(kc)}>
                <span className="flecha">{abierto ? '▾' : '▸'}</span> <span className="nombre">{x.b.p.name}</span>
              </span>
              <button type="button" className="ir-proyecto" onClick={abrir(x.b.p)} title="Abrir las proyecciones del proyecto" aria-label={`Abrir ${x.b.p.name}`}>↗</button>
              <div className="sub" style={{ paddingLeft: 16 }}>{x.sub}</div>
            </td>
            {celdas(x, true)}
            <td className="num" style={{ fontWeight: 700 }}>{corto(x.total)}</td>
          </tr>
          {abierto && conceptosFila(x).map(c => (
            <tr key={c.k} className="fila-concepto">
              <td style={{ paddingLeft: sangria + 34 }}>
                <span style={{ display: 'inline-flex', gap: 6, alignItems: 'baseline' }}><Punto area={c.area} /><span>{c.clave && <strong>{c.clave} </strong>}{c.texto || '—'}</span></span>
                {c.quien.size > 0 && <div className="sub" style={{ paddingLeft: 14 }}>{[...c.quien].filter(Boolean).join(', ')}</div>}
              </td>
              {meses.map(m => <td key={m} className="num">{corto(c.porMes[m] || 0)}</td>)}
              <td className="num">{corto(c.total)}</td>
            </tr>
          ))}
        </Fragment>
      )
    }
    const titulo = { general: 'Área', proyecto: 'Proyecto', area: 'Área / proyecto', responsable: 'Líder de proyecto / proyecto', persona: 'Persona / proyecto' }[verPor]

    return (
      <>
        <div className="card mb-md filtros-proy">
          <div className="subpestanas" style={{ margin: 0 }} role="group" aria-label="Horizonte">
            {[3, 12].map(h => <button key={h} className={horizonte === h ? 'activa' : ''} onClick={() => setHorizonte(h)}>{h} meses</button>)}
          </div>
          <div className="subpestanas" style={{ margin: 0 }} role="group" aria-label="Ver por">
            {[['general', 'General'], ['proyecto', 'Por proyecto'], ['area', 'Por área'], ['responsable', 'Por líder de proyecto'], ['persona', 'Por persona']].map(([k, t]) => <button key={k} className={verPor === k ? 'activa' : ''} onClick={() => setVerPor(k)}>{t}</button>)}
          </div>
        </div>
        {filtros}
        <div className="kpis-proy">
          <div className="stat-box"><div className="stat-label">Proyectado {textoMesCorto(meses[0])} – {textoMesCorto(meses.at(-1))}</div><div className="stat-value green">{fmtMoney(total)}</div><div className="stat-sub">{proyectos.length} proyectos · {horizonte} meses</div></div>
          {areas.map(a => <div key={a} className="stat-box"><div className="stat-label" style={{ display: 'flex', alignItems: 'center', gap: 6 }}><Punto area={a} />{a}</div><div className="stat-value">{fmtMoney(totalArea[a])}</div><div className="stat-sub">{total > 0 ? `${Math.round((totalArea[a] / total) * 100)}% del total` : '—'}</div></div>)}
        </div>
        <div className="card mb-md">
          <div className="section-header"><span className="section-title">Proyección por mes</span><span className="ayuda">🔒 Cada mes se congela el día 15 (o el siguiente día hábil)</span></div>
          <GraficaProyecciones meses={meses} proyectado={proyectado} estimado={estimado} areas={areas} hoy={hoy} />
        </div>
        <div className="card">
          <div className="section-header">
            <span className="section-title">{{ general: 'General', proyecto: 'Por proyecto', area: 'Por área', responsable: 'Por líder de proyecto', persona: 'Por persona' }[verPor]}</span>
            <span className="ayuda" style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
              {hayGrupos ? 'Clic en un renglón para ver sus proyectos y en un proyecto para ver sus conceptos' : verPor === 'proyecto' ? 'Clic en un proyecto para ver sus conceptos' : 'Suma de todos los proyectos filtrados'}
              {hayGrupos && <button className="btn btn-sm btn-outline" onClick={() => setAbiertos(todosAbiertos ? new Set() : new Set(filas.map(x => x.k)))}>{todosAbiertos ? 'Contraer todo' : 'Desplegar todo'}</button>}
            </span>
          </div>
          <div className="table-wrap">
            <table style={{ fontSize: 12 }} className="tabla-anio">
              <thead><tr><th style={{ minWidth: 260 }}>{titulo}</th>{meses.map(m => <th key={m} className="num" style={{ color: m === hoy ? 'var(--green-dark)' : undefined }}>{textoMesCorto(m)}{estaCongelada(m) ? ' 🔒' : ''}</th>)}<th className="num">Total</th></tr></thead>
              <tbody>
                {!filas.length && <tr><td colSpan={meses.length + 2} style={{ textAlign: 'center', color: 'var(--text-muted)' }}>Sin proyecciones con estos filtros</td></tr>}
                {filas.map(x => {
                  if (x.b) return renglonProyecto(x)
                  const abierto = abiertos.has(x.k)
                  return (
                    <Fragment key={x.k}>
                      <tr className={x.hijos ? 'fila-grupo' : undefined} onClick={x.hijos ? () => alternar(x.k) : undefined} style={x.hijos ? { cursor: 'pointer' } : undefined}>
                        <td>
                          <span style={{ display: 'inline-flex', gap: 6, alignItems: 'center', fontWeight: 700 }}>
                            {x.hijos && <span className="flecha">{abierto ? '▾' : '▸'}</span>}{x.area && <Punto area={x.area} />}{x.nombre}
                          </span>
                          {x.sub && <div className="sub" style={{ paddingLeft: x.hijos ? 16 : 0 }}>{x.sub}{x.hijos && verPor === 'area' ? ` · ${[...new Set(x.hijos.map(h => h.b.lider).filter(Boolean))].length} líderes de proyecto` : ''}</div>}
                        </td>
                        {celdas(x, false)}
                        <td className="num" style={{ fontWeight: 700 }}>{corto(x.total)}</td>
                      </tr>
                      {abierto && x.hijos.map(h => renglonProyecto(h, true))}
                    </Fragment>
                  )
                })}
                <tr className="fila-total"><td>Total</td>{meses.map(m => <td key={m} className="num">{corto(tot(proyectado, m))}</td>)}<td className="num">{corto(total)}</td></tr>
              </tbody>
            </table>
          </div>
        </div>
      </>
    )
  })()

  // ── Baúl ──
  const vistaBaul = (() => {
    const nombreProy = Object.fromEntries(datos.projects.map(p => [p.id, p.name]))
    const visibles = new Set(base.map(b => b.p.id))
    const hist = (historial || []).filter(h => visibles.has(h.project_id) && areas.includes(h.area))
    const textoConcepto = h => { const i = h.concept_id && datos.conceptos.get(h.concept_id); return i ? `${i.c.key} ${i.c.description || ''}` : h.descripcion || '—' }

    let cuerpo
    if (seccion === 'pasados') {
      const { proyectado, estimado, tot } = sumas([...pasados].reverse())
      const conDatos = new Set(base.flatMap(b => Object.entries(b.est).filter(([, v]) => Object.values(v).some(x => x > 0)).map(([m]) => m)))
      cuerpo = !pasados.length ? <div className="empty-state"><h3>Todavía no hay meses pasados</h3></div> : (
        <>
          <div className="card mb-md">
            <div className="section-header"><span className="section-title">Proyectado (congelado) contra estimado</span><span className="ayuda">La línea es lo que se estimó de verdad en el mes</span></div>
            <GraficaProyecciones meses={[...pasados].reverse()} proyectado={proyectado} estimado={estimado} areas={areas} hoy={hoy} />
            <div className="table-wrap" style={{ marginTop: 8 }}>
              <table style={{ fontSize: 12 }}>
                <thead><tr><th />{[...pasados].reverse().map(m => <th key={m} className="num">{textoMesCorto(m)}</th>)}</tr></thead>
                <tbody>
                  <tr><td>Proyectado</td>{[...pasados].reverse().map(m => <td key={m} className="num">{corto(tot(proyectado, m))}</td>)}</tr>
                  <tr><td>Estimado</td>{[...pasados].reverse().map(m => <td key={m} className="num" style={{ color: conDatos.has(m) ? undefined : 'var(--text-soft)' }}>{conDatos.has(m) ? corto(tot(estimado, m)) || '$0' : 'sin datos'}</td>)}</tr>
                  <tr style={{ color: 'var(--text-muted)' }}><td>Cumplimiento</td>{[...pasados].reverse().map(m => <td key={m} className="num">{conDatos.has(m) && tot(proyectado, m) > 0 ? `${Math.round((tot(estimado, m) / tot(proyectado, m)) * 100)}%` : ''}</td>)}</tr>
                </tbody>
              </table>
            </div>
            <div className="ayuda" style={{ marginTop: 6 }}>"Sin datos": meses sin estimaciones por mes en la app (la migración cargó lo cobrado acumulado). Montos en MXN y USD sumados tal cual.</div>
          </div>
          <div className="selector-mes">
            <select value={mesBaul} onChange={e => setMesBaul(e.target.value)} aria-label="Mes pasado">
              {pasados.map(m => <option key={m} value={m}>{textoMes(m)} 🔒</option>)}
            </select>
            <span className="ayuda">Congelada desde el {textoCongelamiento(mesBaul)} · por concepto: ✓ se estimó en el mes · ✗ no se estimó</span>
          </div>
          {kpisMes(mesBaul, true)}
          {listaDelMes(mesBaul, true)}
        </>
      )
    } else if (seccion === 'versiones') {
      const opciones = [...new Set([...pasados, ...doce])].sort().reverse()
      const vs = historial ? versionesDelMes(hist, mesVersiones) : []
      const congela = iso(fechaCongelamiento(mesVersiones))
      // La proyección vigente justo antes del día del congelamiento (lo del Excel 2026 se cargó después: cuenta su carga)
      const antesDe = [...vs].reverse().find(v => v.dia < congela)
      const alCongelar = estaCongelada(mesVersiones) ? antesDe || vs[0] : null
      cuerpo = (
        <>
          <div className="selector-mes">
            <select value={mesVersiones} onChange={e => setMesVersiones(e.target.value)} aria-label="Mes proyectado">
              {opciones.map(m => <option key={m} value={m}>{textoMes(m)}{estaCongelada(m) ? ' 🔒' : ''}</option>)}
            </select>
            <span className="ayuda">Cómo fue cambiando lo proyectado para este mes, día por día</span>
          </div>
          {!historial ? <div className="spinner" /> : !vs.length ? <div className="empty-state"><h3>Sin movimientos para {textoMes(mesVersiones)}</h3></div> : (
            <div className="card">
              {estaCongelada(mesVersiones) && <div className="aviso-congelado">🔒 Al congelarse ({fechaTxt(congela)}) quedaron <strong>{fmtMoney(alCongelar?.total || 0)}</strong> proyectados{alCongelar?.sinMonto ? ` y ${alCongelar.sinMonto} conceptos sin monto` : ''}{!antesDe ? ' (cargados del Excel 2026 después del congelamiento)' : ''}. Eso es lo que cuenta para los indicadores.</div>}
              <div className="table-wrap">
                <table style={{ fontSize: 12 }}>
                  <thead><tr><th>Día</th><th className="num">Proyectado ese día</th><th className="num">Cambio</th><th className="num">Sin monto</th><th>Qué pasó</th></tr></thead>
                  <tbody>
                    {[...vs].reverse().map((v, i, arr) => {
                      const antes = arr[i + 1]?.total || 0
                      const quienes = [...new Set(v.cambios.map(h => nombre(h.hecho_por)))].join(', ')
                      const n = c => v.cambios.filter(h => h.accion === c).length
                      const partes = [n('alta') && `${n('alta')} ${n('alta') === 1 ? 'alta' : 'altas'}`, n('cambio') && `${n('cambio')} ${n('cambio') === 1 ? 'cambio' : 'cambios'}`, n('baja') && `${n('baja')} ${n('baja') === 1 ? 'baja' : 'bajas'}`].filter(Boolean).join(' · ')
                      const esCongelada = v === alCongelar
                      return (
                        <tr key={v.dia} style={esCongelada ? { background: 'var(--green-soft)' } : undefined}>
                          <td style={{ whiteSpace: 'nowrap' }}>{fechaTxt(v.dia)}{esCongelada && ' 🔒'}</td>
                          <td className="num" style={{ fontWeight: 700 }}>{fmtMoney(v.total)}</td>
                          <td className="num" style={{ color: v.total - antes > 0 ? 'var(--green-dark)' : v.total - antes < 0 ? 'var(--danger)' : 'var(--text-muted)' }}>{i === arr.length - 1 ? '' : `${v.total - antes >= 0 ? '+' : '−'}${fmtMoney(Math.abs(v.total - antes))}`}</td>
                          <td className="num">{v.sinMonto || ''}</td>
                          <td style={{ fontSize: 11 }}>{partes} <span style={{ color: 'var(--text-muted)' }}>· {quienes}</span></td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )
    } else {
      const lista = hist.filter(h => (!mesHist || h.mes === mesHist || h.mes_antes === mesHist) && (conCarga || h.origen !== 'excel' || h.accion !== 'alta')).reverse()
      const opciones = [...new Set(hist.map(h => h.mes))].sort().reverse()
      const que = h => {
        const m = v => (v == null ? '' : fmtMoney(v))
        const monto = (v, t) => (t && !(+v > 0) ? 'sin monto' : m(v))
        if (h.accion === 'alta') return <>Proyectó <strong>{monto(h.monto, h.tbd)}</strong> para {textoMes(h.mes)}</>
        if (h.accion === 'baja') return <>Quitó lo proyectado para {textoMes(h.mes_antes || h.mes)} ({monto(h.monto_antes, h.tbd_antes)})</>
        const partes = []
        if (h.mes_antes && h.mes_antes !== h.mes) partes.push(<Fragment key="m">Lo movió de {textoMes(h.mes_antes)} a <strong>{textoMes(h.mes)}</strong></Fragment>)
        if (+h.monto_antes !== +h.monto || h.tbd_antes !== h.tbd) partes.push(<Fragment key="v">{partes.length ? ' · ' : ''}{monto(h.monto_antes, h.tbd_antes)} → <strong>{monto(h.monto, h.tbd)}</strong></Fragment>)
        return partes.length ? partes : 'Cambió la descripción o el área'
      }
      cuerpo = (
        <>
          <div className="selector-mes">
            <select value={mesHist} onChange={e => { setMesHist(e.target.value); setLimite(200) }} aria-label="Mes proyectado">
              <option value="">Todos los meses</option>
              {opciones.map(m => <option key={m} value={m}>{textoMes(m)}</option>)}
            </select>
            <label className="ayuda" style={{ display: 'flex', gap: 6, alignItems: 'center' }}><input type="checkbox" checked={conCarga} onChange={e => setConCarga(e.target.checked)} /> Incluir la carga inicial del Excel 2026</label>
          </div>
          {!historial ? <div className="spinner" /> : !lista.length ? <div className="empty-state"><h3>Sin cambios registrados con estos filtros</h3><p>Desde ahora, cada proyección que se agregue, cambie o quite en la app queda aquí.</p></div> : (
            <div className="card">
              <div className="table-wrap">
                <table style={{ fontSize: 12 }}>
                  <thead><tr><th>Cuándo</th><th>Quién</th><th>Proyecto</th><th>Concepto</th><th>Qué pasó</th></tr></thead>
                  <tbody>
                    {lista.slice(0, limite).map(h => (
                      <tr key={h.id}>
                        <td style={{ whiteSpace: 'nowrap' }}>{fechaTxt(h.hecho_en)}</td>
                        <td style={{ whiteSpace: 'nowrap' }}>{nombre(h.hecho_por)}</td>
                        <td style={{ maxWidth: 240 }}>{nombreProy[h.project_id]}</td>
                        <td style={{ maxWidth: 280 }}><span style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}><Punto area={h.area} />{textoConcepto(h)}</span></td>
                        <td>{que(h)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {lista.length > limite && <button className="btn btn-sm btn-outline" style={{ marginTop: 8 }} onClick={() => setLimite(l => l + 300)}>Ver más ({lista.length - limite} más)</button>}
            </div>
          )}
        </>
      )
    }
    return (
      <>
        <div className="intro-baul">
          🗂 Aquí se guarda todo lo proyectado: los <strong>meses pasados</strong> tal como quedaron congelados el día 15, y cada <strong>cambio</strong> que se hace en la app a cualquier proyección, también de meses futuros. Sirve para los indicadores: qué se comprometió, qué se estimó y cómo fue cambiando.
        </div>
        <div className="subpestanas">
          {[['pasados', 'Meses pasados'], ['versiones', 'Versiones de un mes'], ['historial', 'Historial de cambios']].map(([k, t]) => (
            <button key={k} className={seccion === k ? 'activa' : ''} onClick={() => setSeccion(k)}>{t}</button>
          ))}
        </div>
        {filtros}
        {cuerpo}
      </>
    )
  })()

  return (
    <div className="main">
      <div className="breadcrumb">
        <a onClick={() => navigate('/proyectos')}>Mis Proyectos</a><span className="sep">›</span><span className="current">Proyecciones</span>
      </div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', gap: 12, flexWrap: 'wrap', marginBottom: 14 }}>
        <div>
          <h1 className="page-title">Proyecciones <span style={{ color: 'var(--green-dark)' }}>de cobro</span></h1>
          <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>Lo que cada proyecto piensa estimar, por mes de la estimación (se factura al mes siguiente)</div>
        </div>
        {editables.length > 0 && <button className="btn btn-primary" onClick={() => setNueva({ mes: tab === 'mes' ? mes : undefined })}>＋ Agregar proyección</button>}
      </div>
      {nueva && (
        <div className="modal-overlay show" onClick={e => e.target === e.currentTarget && setNueva(null)}>
          <div className="modal-proy">
            <FormProyeccion key={`${nueva.project_id || ''}${nueva.mes || ''}`} proyectos={nueva.project_id ? datos.projects.filter(p => p.id === nueva.project_id) : editables}
              inicial={nueva} proyecciones={datos.proyecciones} titulo="Nueva proyección"
              onGuardado={() => { const m = nueva.mes; setNueva(null); recargar(); if (m && tab === 'mes') setMes(m) }} onCancelar={() => setNueva(null)} />
          </div>
        </div>
      )}
      <div className="pestanas-proy" role="tablist">
        <button role="tab" aria-selected={tab === 'mes'} className={tab === 'mes' ? 'activa' : ''} onClick={() => setTab('mes')}>Por mes<span>qué se va a estimar y sus conceptos</span></button>
        <button role="tab" aria-selected={tab === 'anio'} className={tab === 'anio' ? 'activa' : ''} onClick={() => setTab('anio')}>Resumen 3 / 12 meses<span>general, por proyecto, área o líder de proyecto</span></button>
        <button role="tab" aria-selected={tab === 'gantt'} className={tab === 'gantt' ? 'activa' : ''} onClick={() => setTab('gantt')}>Gantt<span>por proyecto: anual o detalle de 3 meses</span></button>
        <button role="tab" aria-selected={tab === 'baul'} className={tab === 'baul' ? 'activa' : ''} onClick={() => setTab('baul')}>🗂 Baúl de proyecciones<span>pasadas, versiones e historial</span></button>
        <button role="tab" aria-selected={tab === 'nocobrado'} className={tab === 'nocobrado' ? 'activa' : ''} onClick={() => setTab('nocobrado')}>No cobrado<span>lo proyectado que no se estimó y su justificación</span></button>
      </div>
      {tab === 'nocobrado' ? <NoCobrado email={(profile?.email || '').toLowerCase()} veTodo={veTodo} /> : tab === 'mes' ? vistaMes : tab === 'anio' ? vistaAnio : tab === 'gantt' ? vistaGantt : vistaBaul}
    </div>
  )
}
