// Cobranza: cada estimación Enviada con su factura y su cobro. Alimenta cartera, cartera vencida,
// cobrado del mes y días de cobro en Indicadores y Finanzas.
import { useCallback, useEffect, useMemo, useState } from 'react'
import ChipProyecto from '../components/ChipProyecto'
import PestanasIndicadores from '../components/PestanasIndicadores'
import { descargarTexto } from '../lib/checador'
import { useAuth } from '../hooks/useAuth'
import { useVeDesempeno } from '../hooks/useVeDesempeno'
import { cargarProyectosCobranza, filasCobranza, resumenCobranza, marcarFacturaCobro, tieneColumnasCobro, ESTADOS_COBRO } from '../lib/cobranza'
import { mesIso, textoMes } from '../lib/proyecciones'
import { fmt } from '../lib/indicadores'

const TONO = { 'Por facturar': '', 'Por cobrar': 'medio', Vencida: 'mal', Cobrada: 'ok' }

function Fila({ f, sel, alternar, sinColumnas, alGuardar }) {
  const [fac, setFac] = useState(f.e.fecha_factura || '')
  const [folio, setFolio] = useState(f.e.folio_factura || '')
  const [cob, setCob] = useState(f.e.fecha_cobro || '')
  const [estado, setEstado] = useState('')
  const guardar = async (cambios) => {
    const v = { fechaFactura: fac, folio, fechaCobro: cob, ...cambios }
    if (v.fechaFactura === (f.e.fecha_factura || '') && v.folio === (f.e.folio_factura || '') && v.fechaCobro === (f.e.fecha_cobro || '')) return
    setEstado('…')
    try { await marcarFacturaCobro(f.e.id, v); setEstado('✓'); alGuardar(f.e.id, v) } catch (e) { setEstado(''); alert(e.message || String(e)) }
  }
  return (
    <tr className={f.arranque ? 'cob-arranque' : ''}>
      <td className="no-print"><input type="checkbox" checked={sel} onChange={() => alternar(f.e.id)} aria-label="Seleccionar" /></td>
      <td><b><ChipProyecto proyecto={f.p} tam={9} /> {f.p.name}</b><div className="sub">{f.p.client || '—'} · #{String(f.e.number).padStart(3, '0')} · {textoMes(f.mes)}{f.arranque ? ' · acumulada de arranque' : ''}</div></td>
      <td className="n">{fmt(f.monto)}{f.moneda === 'USD' ? ' USD' : ''}</td>
      <td><input type="date" className="input cob-input" value={fac} disabled={sinColumnas} onChange={e => { setFac(e.target.value); guardar({ fechaFactura: e.target.value, fechaCobro: e.target.value ? cob : '' }) }} aria-label="Fecha de factura" /></td>
      <td><input className="input cob-input cob-folio" value={folio} disabled={sinColumnas} placeholder="Folio" onChange={e => setFolio(e.target.value)} onBlur={() => guardar({})} aria-label="Folio de factura" /></td>
      <td><input type="date" className="input cob-input" value={cob} disabled={sinColumnas || !fac} title={fac ? '' : 'Primero la fecha de factura'} onChange={e => { setCob(e.target.value); guardar({ fechaCobro: e.target.value }) }} aria-label="Fecha de cobro" /></td>
      <td><span className={`ind-tono ${TONO[f.estado]}`}>{f.estado}</span>{f.diasVencida > 0 && <div className="sub">{f.diasVencida} días vencida</div>}{f.diasCobro != null && <div className="sub">cobrada en {f.diasCobro} días</div>}</td>
      <td className="sub">{estado}</td>
    </tr>
  )
}

export default function Cobranza() {
  const { profile } = useAuth()
  const permiso = useVeDesempeno(profile?.email)
  const [projects, setProjects] = useState(null)
  const [error, setError] = useState('')
  const [mes, setMes] = useState(mesIso(new Date()))
  const [fEstado, setFEstado] = useState('pendientes')
  const [fTexto, setFTexto] = useState('')
  const [desde, setDesde] = useState(() => { const d = new Date(); d.setMonth(d.getMonth() - 5); return mesIso(d) })
  const [sel, setSel] = useState(() => new Set())
  const [fechaLote, setFechaLote] = useState(new Date().toISOString().slice(0, 10))

  const cargar = useCallback(async () => {
    setError('')
    try { setProjects(await cargarProyectosCobranza()) } catch (e) { setError(e.message || String(e)) }
  }, [])
  useEffect(() => { if (permiso) cargar() }, [permiso, cargar])

  const filas = useMemo(() => (projects ? filasCobranza(projects) : []), [projects])
  const resumen = useMemo(() => resumenCobranza(filas, mes), [filas, mes])
  const sinColumnas = projects && !tieneColumnasCobro(projects)
  const visibles = useMemo(() => {
    const t = fTexto.trim().toLowerCase()
    return filas.filter(f => f.mes >= desde
      && (fEstado === 'todas' || (fEstado === 'pendientes' ? f.estado !== 'Cobrada' : f.estado === fEstado))
      && (!t || `${f.p.name} ${f.p.client}`.toLowerCase().includes(t)))
  }, [filas, desde, fEstado, fTexto])

  // Al guardar una fila se actualiza en memoria (sin recargar todo)
  const alGuardar = (id, v) => setProjects(ps => ps.map(p => ({ ...p, estimations: (p.estimations || []).map(e => e.id === id ? { ...e, fecha_factura: v.fechaFactura || null, folio_factura: v.folio || '', fecha_cobro: v.fechaCobro || null } : e) })))
  const alternar = id => setSel(s => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n })

  async function lote(tipo) {
    const lista = visibles.filter(f => sel.has(f.e.id))
    if (!lista.length || !fechaLote) return
    if (tipo === 'cobro' && lista.some(f => !f.e.fecha_factura) && !confirm('Las que no tienen fecha de factura se marcarán facturadas y cobradas el mismo día. ¿Seguir?')) return
    if (!confirm(`¿Marcar ${lista.length} estimaciones como ${tipo === 'cobro' ? 'cobradas' : 'facturadas'} el ${fechaLote}?`)) return
    for (const f of lista) {
      const v = tipo === 'cobro'
        ? { fechaFactura: f.e.fecha_factura || fechaLote, folio: f.e.folio_factura || '', fechaCobro: fechaLote }
        : { fechaFactura: fechaLote, folio: f.e.folio_factura || '', fechaCobro: f.e.fecha_cobro || '' }
      try { await marcarFacturaCobro(f.e.id, v); alGuardar(f.e.id, v) } catch (e) { alert(`${f.p.name} #${f.e.number}: ${e.message || e}`); break }
    }
    setSel(new Set())
  }

  // Exportar lo que está filtrado (para administración o contabilidad)
  function exportar() {
    const c = v => { const t = v == null ? '' : String(v); return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t }
    const cab = ['Proyecto', 'Cliente', 'Estimación', 'Mes', 'Monto sin IVA', 'Moneda', 'Fecha factura', 'Folio', 'Vence', 'Fecha cobro', 'Estado', 'Días vencida']
    const filasCsv = visibles.map(f => [f.p.name, f.p.client || '', '#' + String(f.e.number).padStart(3, '0'), f.mes, (Math.round(f.monto * 100) / 100).toFixed(2), f.moneda,
      f.e.fecha_factura || '', f.e.folio_factura || '', f.vence || '', f.e.fecha_cobro || '', f.estado, f.diasVencida || ''])
    descargarTexto('\ufeff' + [cab, ...filasCsv].map(r => r.map(c).join(',')).join('\n'), `cobranza-${new Date().toISOString().slice(0, 10)}.csv`)
  }

  if (permiso == null) return <div className="main"><div className="spinner" /></div>
  if (!permiso) return <div className="main"><div className="empty-state"><h3>Cobranza</h3><p>Solo la ven coordinadores, administración, PMO y Dirección.</p></div></div>

  return (
    <div className="main dsp cob">
      <div className="page-header">
        <div>
          <h1 className="page-title">Factura y <span className="accent">cobranza</span></h1>
          <div className="page-subtitle">Cada estimación Enviada: cuándo se facturó y cuándo se cobró · montos sin IVA</div>
        </div>
        <div className="flex no-print" style={{ gap: 8, alignItems: 'center' }}>
          <button className="btn btn-outline" onClick={exportar} disabled={!visibles.length}>⬇ Excel (CSV)</button>
          <button className="btn btn-outline" onClick={cargar}>Actualizar</button>
        </div>
      </div>
      <PestanasIndicadores />
      {sinColumnas && <div className="card dsp-error">Falta correr en Supabase <code>supabase/migration_2026_12_indicadores_datos.sql</code> para poder marcar facturas y cobros.</div>}
      {error && <div className="card dsp-error">No se pudo cargar: {error}</div>}
      {!projects ? (!error && <div className="spinner" />) : (
        <>
          <div className="card dsp-barra-filtros no-print">
            <label><span>Indicadores de</span><input type="month" className="input" value={mes} onChange={e => e.target.value && setMes(e.target.value)} /></label>
          </div>
          <div className="kpi-row ind-resumen">
            <div className="stat-box dsp-kpi ok"><div className="stat-label">Cobrado en {textoMes(mes)}</div><div className="stat-value">{fmt(resumen.cobradoMes)}</div><div className="stat-sub">facturado en el mes {fmt(resumen.facturadoMes)}</div></div>
            <div className="stat-box dsp-kpi medio"><div className="stat-label">Cartera (facturado sin cobrar)</div><div className="stat-value">{fmt(resumen.cartera)}</div><div className="stat-sub">por facturar {fmt(resumen.porFacturar)}</div></div>
            <div className={`stat-box dsp-kpi ${resumen.vencida > 0 ? 'mal' : 'ok'}`}><div className="stat-label">Cartera vencida</div><div className="stat-value">{fmt(resumen.vencida)}</div><div className="stat-sub">{resumen.pctVencida == null ? '—' : `${Math.round(resumen.pctVencida)}% de la cartera`}</div></div>
            <div className="stat-box dsp-kpi"><div className="stat-label">Días promedio de cobro</div><div className="stat-value">{resumen.diasCobro == null ? '—' : Math.round(resumen.diasCobro)}</div><div className="stat-sub">de factura a cobro, últimos 3 meses</div></div>
          </div>
          {resumen.vencidaPorCliente.length > 0 && (
            <section className="card dsp-seccion"><div className="dsp-seccion-tit"><h3>Cartera vencida por cliente</h3></div>
              <div className="cob-clientes">{resumen.vencidaPorCliente.map(([c, m]) => <span key={c}><b>{c}</b> {fmt(m)}</span>)}</div>
            </section>
          )}
          <section className="card dsp-seccion">
            <div className="cob-filtros no-print">
              <select className="input" value={fEstado} onChange={e => setFEstado(e.target.value)} aria-label="Estado">
                <option value="pendientes">Pendientes (sin cobrar)</option>
                {ESTADOS_COBRO.map(s => <option key={s}>{s}</option>)}
                <option value="todas">Todas</option>
              </select>
              <label className="sub">Periodos desde <input type="month" className="input" value={desde} onChange={e => e.target.value && setDesde(e.target.value)} /></label>
              <input className="input" placeholder="Buscar proyecto o cliente" value={fTexto} onChange={e => setFTexto(e.target.value)} />
              {sel.size > 0 && (
                <span className="cob-lote">
                  {sel.size} seleccionadas · <input type="date" className="input" value={fechaLote} onChange={e => setFechaLote(e.target.value)} aria-label="Fecha para las seleccionadas" />
                  <button className="btn btn-outline btn-sm" onClick={() => lote('factura')} disabled={sinColumnas}>Marcar facturadas</button>
                  <button className="btn btn-primary btn-sm" onClick={() => lote('cobro')} disabled={sinColumnas}>Marcar cobradas</button>
                </span>
              )}
            </div>
            <div className="dsp-tabla-wrap">
              <table className="dsp-tabla cob-tabla">
                <thead><tr>
                  <th className="no-print"><input type="checkbox" aria-label="Seleccionar todas" checked={visibles.length > 0 && visibles.every(f => sel.has(f.e.id))} onChange={e => setSel(e.target.checked ? new Set(visibles.map(f => f.e.id)) : new Set())} /></th>
                  <th>Proyecto · estimación</th><th className="n">Monto</th><th>Factura</th><th>Folio</th><th>Cobro</th><th>Estado</th><th />
                </tr></thead>
                <tbody>
                  {visibles.map(f => <Fila key={`${f.e.id}|${f.e.fecha_factura || ''}|${f.e.fecha_cobro || ''}`} f={f} sel={sel.has(f.e.id)} alternar={alternar} sinColumnas={sinColumnas} alGuardar={alGuardar} />)}
                  {!visibles.length && <tr><td colSpan={8} className="sub">No hay estimaciones con esos filtros.</td></tr>}
                </tbody>
              </table>
            </div>
            <p className="dsp-nota">
              Vence = fecha de factura + días de crédito del proyecto (30 por omisión; se cambia en el proyecto, sección "Contrato y cobranza").
              Las estimaciones viejas que ya se cobraron se pueden marcar en lote: selecciónalas, pon la fecha y "Marcar cobradas".
              La primera estimación de un proyecto migrado trae lo cobrado antes de BEApp y no cuenta como "por facturar".
            </p>
          </section>
        </>
      )}
    </div>
  )
}
