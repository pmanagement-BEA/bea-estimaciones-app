import { useEffect, useMemo, useState } from 'react'
import { toast } from './Toast'
import { cargarSolicitudes, resolverSolicitud, cancelarSolicitud, apruebaHoras, ESTADOS_SOLICITUD, fmtH } from '../lib/topes'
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
export default function SolicitudesHoras({ email, gente = [] }) {
  const [lista, setLista] = useState(undefined)
  const [apruebo, setApruebo] = useState({})
  const [vista, setVista] = useState('aprobar')
  const nombres = useMemo(() => Object.fromEntries(gente.map(g => [g.email, g.nombre])), [gente])

  async function cargar() {
    const l = await cargarSolicitudes()
    setLista(l)
    if (!l) return
    const pend = l.filter(s => s.estado === 'pendiente' && s.solicitante !== email)
    const r = await Promise.all(pend.map(s => apruebaHoras(s.project_id, s.solicitante)))
    const m = Object.fromEntries(pend.map((s, i) => [s.id, r[i]]))
    setApruebo(m)
    if (!Object.values(m).some(Boolean)) setVista(v => (v === 'aprobar' ? 'mias' : v))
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
        <button className="btn btn-ghost btn-sm" onClick={exportar} disabled={!registro.length} style={{ marginLeft: 'auto' }}>⬇ Excel (CSV)</button>
      </div>
      <p className="ayuda" style={{ marginTop: 0 }}>Cuando un concepto llega a su tope de horas, quien lo trabaja pide más desde Registrar (botón “Pedir más horas”). Le llega al coordinador del proyecto (o a su jefe directo); al aprobar, las horas se suman al tope. Todo queda aquí y en la bitácora del proyecto.</p>

      {vista === 'aprobar' && (porAprobar.length === 0 ? <div className="vacio-chk">No tienes solicitudes de horas por aprobar. 🎉</div>
        : porAprobar.map(s => <PorAprobar key={s.id} s={s} nombres={nombres} alResolver={cargar} />))}

      {vista !== 'aprobar' && (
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
