import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { toast } from './Toast'
import { cargarSolicitudes, resolverSolicitud, cancelarSolicitud, apruebaHoras, ESTADOS_SOLICITUD, fmtH, cargarAvisosSobreTope, enteradoSobreTope, cargarMotivosHoras } from '../lib/topes'
import { descargarTexto } from '../lib/checador'

const cuando = t => (t ? new Date(t).toLocaleString('es-MX', { timeZone: 'America/Monterrey', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '')

/** Una solicitud por aprobar: aprobar todas las horas o menos, o rechazar con motivo. */
function PorAprobar({ s, nombres, alResolver }) {
  const [horas, setHoras] = useState(String(+s.horas))
  const [comentario, setComentario] = useState('')
  const [rechazando, setRechazando] = useState(false)
  const [ocupado, setOcupado] = useState(false)
  async function resolver(aprobar) {
    setOcupado(true)
    try {
      await resolverSolicitud(s.id, aprobar, aprobar ? horas : null, comentario)
      toast(aprobar ? `Aprobadas ${horas} h para ${s.concepts?.key} ✓` : 'Solicitud rechazada')
      window.dispatchEvent(new Event('bea:avisos'))
      alResolver()
    } catch (e) { toast(e.message, true) }
    setOcupado(false)
  }
  return (
    <div className="por-aprobar correccion">
      <div className="info">
        <div className="persona">{nombres[s.solicitante] || s.solicitante} pide <b>{fmtH(+s.horas)}</b> más</div>
        <div className="linea"><b>{s.concepts?.key}</b> {s.concepts?.description} · <span className="sub">{s.projects?.name}</span></div>
        <div className="cambio-corr"><span>Lleva:</span> {fmtH(+s.usadas_al_pedir)} de {fmtH(s.tope_al_pedir == null ? null : +s.tope_al_pedir)} de tope</div>
        <div className="obs">“{s.motivo}” · {cuando(s.creado_en)}</div>
      </div>
      {!rechazando ? (
        <div className="acciones">
          <label className="campo-mini">Horas<input type="number" min="0.5" step="0.5" value={horas} onChange={e => setHoras(e.target.value)} aria-label="Horas que se aprueban" /></label>
          <button className="btn btn-outline btn-sm" onClick={() => setRechazando(true)} disabled={ocupado}>Rechazar</button>
          <button className="btn btn-primary btn-sm" onClick={() => resolver(true)} disabled={ocupado || !(+horas > 0)}>Aprobar</button>
        </div>
      ) : (
        <div className="rechazo">
          <textarea rows={2} maxLength={500} placeholder="Motivo del rechazo (obligatorio)" value={comentario} onChange={e => setComentario(e.target.value)} autoFocus />
          <div className="acciones">
            <button className="btn btn-outline btn-sm" onClick={() => setRechazando(false)}>Volver</button>
            <button className="btn btn-sm rojo" onClick={() => resolver(false)} disabled={ocupado || !comentario.trim()}>Rechazar solicitud</button>
          </div>
        </div>
      )}
    </div>
  )
}

/**
 * Horas extra: lo que me toca aprobar, mis solicitudes y el registro completo (quién pidió, cuánto, para qué,
 * quién decidió y cuándo). Exportable a CSV.
 */
/** Motivos de horas sobre el 80 % del tope: cuántas veces sale cada motivo, por proyecto y la lista (para análisis). */
function MotivosHoras({ nombres }) {
  const [lista, setLista] = useState(undefined)
  const [meses, setMeses] = useState(6)
  useEffect(() => { cargarMotivosHoras().then(setLista) }, [])
  const desde = new Date(); desde.setMonth(desde.getMonth() - meses)
  const filas = (lista || []).filter(m => new Date(m.creado_en) >= desde)
  const contar = f => { const c = new Map(); for (const m of filas) { const k = f(m); c.set(k, (c.get(k) || 0) + 1) } return [...c.entries()].sort((a, b) => b[1] - a[1]) }
  if (lista === undefined) return <div className="vacio-chk">Cargando…</div>
  if (lista === null) return <div className="vacio-chk">Falta correr <code>supabase/migration_2026_12_desfases_y_motivos.sql</code>.</div>
  const porMotivo = contar(m => m.motivo)
  const porProyecto = contar(m => m.projects?.name || '—').slice(0, 10)
  const max = Math.max(1, ...porMotivo.map(x => x[1]))
  const csv = () => descargarTexto(['Fecha,Persona,Proyecto,Concepto,Motivo,Comentario,Horas usadas,Tope,%'].concat(filas.map(m => [cuando(m.creado_en), nombres[m.email] || m.email, m.projects?.name, `${m.concepts?.key || ''} ${m.concepts?.description || ''}`, m.motivo, m.comentario, m.usadas, m.tope, m.pct].map(v => `"${String(v ?? '').replace(/"/g, '""')}"`).join(','))).join('\n'), 'motivos-horas.csv')
  return (
    <div className="motivos-horas">
      <div className="filtros-rh" style={{ marginBottom: 12 }}>
        {[3, 6, 12].map(n => <button key={n} className={meses === n ? 'activo' : ''} onClick={() => setMeses(n)}>Últimos {n} meses</button>)}
        <button onClick={csv} disabled={!filas.length}>⬇ CSV</button>
      </div>
      {!filas.length ? <div className="vacio-chk">Nadie ha registrado motivos en este periodo.</div> : <>
        <div className="grid-2" style={{ gap: 16, marginBottom: 16 }}>
          <div className="card"><div className="section-title" style={{ marginBottom: 10 }}>Por motivo ({filas.length})</div>
            {porMotivo.map(([k, n]) => <div key={k} className="barra-motivo"><span className="txt">{k}</span><span className="pista"><i style={{ width: `${(n / max) * 100}%` }} /></span><b>{n}</b></div>)}
          </div>
          <div className="card"><div className="section-title" style={{ marginBottom: 10 }}>Proyectos con más avisos</div>
            {porProyecto.map(([k, n]) => <div key={k} className="barra-motivo"><span className="txt">{k}</span><span /><b>{n}</b></div>)}
          </div>
        </div>
        <div className="table-wrap">
          <table className="tabla-chk">
            <thead><tr><th>Fecha</th><th>Persona</th><th>Proyecto · concepto</th><th>Motivo</th><th className="num">Usadas / tope</th></tr></thead>
            <tbody>{filas.slice(0, 300).map(m => (
              <tr key={m.id}><td>{cuando(m.creado_en)}</td><td>{nombres[m.email] || m.email}</td>
                <td><b>{m.concepts?.key}</b> {m.concepts?.description}<div className="sub">{m.projects?.name}</div></td>
                <td>{m.motivo}{m.comentario ? <div className="sub">“{m.comentario}”</div> : null}</td>
                <td className="num">{fmtH(+m.usadas)} / {fmtH(+m.tope)}{m.pct != null ? <div className="sub">{Math.round(+m.pct)} %</div> : null}</td></tr>
            ))}</tbody>
          </table>
        </div>
      </>}
    </div>
  )
}

/** Avisos de horas sobre el tope: lo que mi gente registró en conceptos sin horas y por qué. */
function SobreTope({ email, nombres }) {
  const [lista, setLista] = useState(undefined)
  const [apruebo, setApruebo] = useState({})
  const [respuesta, setRespuesta] = useState({})
  async function cargar() {
    const l = await cargarAvisosSobreTope()
    setLista(l)
    if (!l) return
    const pend = l.filter(a => !a.visto_en && a.email !== email)
    const r = await Promise.all(pend.map(a => apruebaHoras(a.project_id, a.email)))
    setApruebo(Object.fromEntries(pend.map((a, i) => [a.id, r[i]])))
  }
  useEffect(() => { cargar() }, [email])
  if (lista === undefined) return <div className="vacio-chk">Cargando…</div>
  if (lista === null) return <div className="vacio-chk">Falta correr <code>supabase/migration_2026_12_avisos_sobre_tope.sql</code>.</div>
  async function enterado(a) {
    try { await enteradoSobreTope(a.id, respuesta[a.id]); toast('Marcado como enterado ✓'); window.dispatchEvent(new Event('bea:avisos')); cargar() } catch (e) { toast(e.message, true) }
  }
  return (
    <>
      <p className="ayuda" style={{ marginTop: 0 }}>Cuando alguien registra horas en un concepto que ya llegó a su tope, tiene que escribir por qué y te llega este aviso. Por ahora no se bloquea el registro (modo aviso); el candado se prende desde Indicadores › Horas por concepto cuando los topes estén revisados.</p>
      <div className="table-wrap">
        <table className="tabla-chk">
          <thead><tr><th>Cuándo</th><th>Quién</th><th>Proyecto · concepto</th><th className="num">Llevaba / tope</th><th>Por qué</th><th>Enterado</th></tr></thead>
          <tbody>
            {lista.map(a => (
              <tr key={a.id}>
                <td>{cuando(a.creado_en)}</td>
                <td>{nombres[a.email] || a.email}</td>
                <td><b>{a.concepts?.key}</b> {a.concepts?.description}<div className="sub">{a.projects?.name}</div></td>
                <td className="num">{fmtH(+a.usadas)} / {fmtH(+a.tope)}</td>
                <td className="sub">“{a.mensaje}”</td>
                <td>
                  {a.visto_en ? <span className="sub">{nombres[a.visto_por] || a.visto_por} · {cuando(a.visto_en)}{a.respuesta ? <div>“{a.respuesta}”</div> : null}</span>
                    : apruebo[a.id] ? (
                      <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                        <input className="campo-mini" placeholder="Comentario (opcional)" value={respuesta[a.id] || ''} onChange={e => setRespuesta(r => ({ ...r, [a.id]: e.target.value }))} />
                        <button className="btn btn-xs btn-primary" onClick={() => enterado(a)}>Enterado</button>
                      </div>)
                    : <span className="sub" style={{ color: 'var(--danger)' }}>Sin ver</span>}
                </td>
              </tr>
            ))}
            {lista.length === 0 && <tr><td colSpan={6} className="vacio-chk">Nadie ha registrado horas sobre el tope.</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  )
}

export default function SolicitudesHoras({ email, gente = [] }) {
  const [lista, setLista] = useState(undefined)
  const [apruebo, setApruebo] = useState({})
  const [params] = useSearchParams()
  const [vista, setVista] = useState(() => (params.get('ver') === 'sobretope' ? 'sobretope' : 'aprobar'))
  const nombres = useMemo(() => Object.fromEntries(gente.map(g => [g.email, g.nombre])), [gente])

  async function cargar() {
    const l = await cargarSolicitudes()
    setLista(l)
    if (!l) return
    const pend = l.filter(s => s.estado === 'pendiente' && s.solicitante !== email)
    const r = await Promise.all(pend.map(s => apruebaHoras(s.project_id, s.solicitante)))
    const m = Object.fromEntries(pend.map((s, i) => [s.id, r[i]]))
    setApruebo(m)
    if (!Object.values(m).some(Boolean)) setVista(v => (v === 'aprobar' ? 'sobretope' : v))
  }
  useEffect(() => { cargar() }, [email])

  if (lista === undefined) return <div className="vacio-chk">Cargando…</div>
  if (lista === null) return <div className="vacio-chk">Falta correr <code>supabase/migration_2026_12_solicitudes_horas.sql</code>.</div>
  const porAprobar = lista.filter(s => s.estado === 'pendiente' && apruebo[s.id])
  const mias = lista.filter(s => s.solicitante === email)
  const registro = lista

  function exportar() {
    const c = v => { const t = v == null ? '' : String(v); return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t }
    const cab = ['#', 'Fecha', 'Proyecto', 'Concepto', 'Pidió', 'Horas pedidas', 'Llevaba', 'Tope', 'Motivo', 'Estado', 'Horas aprobadas', 'Decidió', 'Fecha decisión', 'Comentario']
    const rows = registro.map(s => [s.id, cuando(s.creado_en), s.projects?.name, s.concepts?.key, nombres[s.solicitante] || s.solicitante, s.horas, s.usadas_al_pedir, s.tope_al_pedir, s.motivo, ESTADOS_SOLICITUD[s.estado], s.horas_aprobadas ?? '', nombres[s.resuelto_por] || s.resuelto_por || '', cuando(s.resuelto_en), s.comentario])
    descargarTexto('﻿' + [cab, ...rows].map(x => x.map(c).join(',')).join('\n'), `solicitudes-horas-${new Date().toISOString().slice(0, 10)}.csv`)
  }

  return (
    <>
      <div className="filtros-rh">
        <button className={vista === 'aprobar' ? 'activo' : ''} onClick={() => setVista('aprobar')}>Por aprobar{porAprobar.length ? ` (${porAprobar.length})` : ''}</button>
        <button className={vista === 'mias' ? 'activo' : ''} onClick={() => setVista('mias')}>Mis solicitudes</button>
        <button className={vista === 'registro' ? 'activo' : ''} onClick={() => setVista('registro')}>Registro ({registro.length})</button>
        <button className={vista === 'sobretope' ? 'activo' : ''} onClick={() => setVista('sobretope')}>Sobre el tope</button>
        <button className={vista === 'motivos' ? 'activo' : ''} onClick={() => setVista('motivos')}>Motivos (80 %+)</button>
        <button className="btn btn-ghost btn-sm" onClick={exportar} disabled={!registro.length} style={{ marginLeft: 'auto' }}>⬇ Excel (CSV)</button>
      </div>
      <p className="ayuda" style={{ marginTop: 0 }}>Cuando un concepto llega a su tope de horas, quien lo trabaja pide más desde Registrar (botón “Pedir más horas”). Le llega al coordinador del proyecto (o a su jefe directo); al aprobar, las horas se suman al tope. Todo queda aquí y en la bitácora del proyecto.</p>

      {vista === 'sobretope' && <SobreTope email={email} nombres={nombres} />}
      {vista === 'motivos' && <MotivosHoras nombres={nombres} />}
      {vista === 'aprobar' && (porAprobar.length === 0 ? <div className="vacio-chk">No tienes solicitudes de horas por aprobar. 🎉</div>
        : porAprobar.map(s => <PorAprobar key={s.id} s={s} nombres={nombres} alResolver={cargar} />))}

      {(vista === 'mias' || vista === 'registro') && (
        <div className="table-wrap">
          <table className="tabla-chk">
            <thead><tr><th>#</th><th>Pedida</th><th>Proyecto · concepto</th>{vista === 'registro' && <th>Pidió</th>}<th className="num">Horas</th><th>Motivo</th><th>Estado</th><th>Decidió</th><th /></tr></thead>
            <tbody>
              {(vista === 'mias' ? mias : registro).map(s => (
                <tr key={s.id}>
                  <td className="sub">{s.id}</td>
                  <td>{cuando(s.creado_en)}</td>
                  <td><b>{s.concepts?.key}</b> {s.concepts?.description}<div className="sub">{s.projects?.name}</div></td>
                  {vista === 'registro' && <td>{nombres[s.solicitante] || s.solicitante}</td>}
                  <td className="num">{fmtH(+s.horas)}{s.estado === 'aprobada' && +s.horas_aprobadas !== +s.horas && <div className="sub">aprobadas {fmtH(+s.horas_aprobadas)}</div>}</td>
                  <td className="sub">{s.motivo}</td>
                  <td><span className={`chip-corr ${s.estado}`}>{ESTADOS_SOLICITUD[s.estado]}</span></td>
                  <td className="sub">{s.resuelto_por ? `${nombres[s.resuelto_por] || s.resuelto_por} · ${cuando(s.resuelto_en)}` : ''}{s.comentario ? <div>“{s.comentario}”</div> : null}</td>
                  <td>{s.estado === 'pendiente' && s.solicitante === email && <button className="link-chk" onClick={async () => { try { await cancelarSolicitud(s.id); toast('Solicitud cancelada'); cargar() } catch (e) { toast(e.message, true) } }}>Cancelar</button>}</td>
                </tr>
              ))}
              {(vista === 'mias' ? mias : registro).length === 0 && <tr><td colSpan={9} className="vacio-chk">Sin solicitudes.</td></tr>}
            </tbody>
          </table>
        </div>
      )}
    </>
  )
}
