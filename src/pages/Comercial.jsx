// Comercial: pipeline de oportunidades y seguimientos. Alimenta los indicadores comerciales del mes.
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useAuth } from '../hooks/useAuth'
import { useVeDesempeno } from '../hooks/useVeDesempeno'
import { cargarComercial, resumenComercial, guardarOportunidad, borrarOportunidad, agregarSeguimiento, leerCsvOportunidades, probabilidad,
  ETAPAS, ABIERTAS, LINEAS, CANALES, PROB_ETAPA } from '../lib/comercial'
import { mesIso, textoMes } from '../lib/proyecciones'
import { fmt, pctTxt } from '../lib/indicadores'

const NUEVA = () => ({ clave: '', nombre: '', cliente: '', linea: 'LEED', monto: '', moneda: 'MXN', etapa: 'PTE enviada', probabilidad: '', responsable: '', fecha_creada: new Date().toISOString().slice(0, 10), fecha_envio: '', fecha_cierre: '', motivo_perdida: '', project_id: '', notas: '' })
const TONO_ETAPA = { Ganada: 'ok', 'En firma': 'ok', Perdida: 'mal', Cancelada: 'mal' }

function Editor({ op, seguimientos, gente, proyectos, alCerrar, alGuardar, alBorrar, alSeguir }) {
  const [o, setO] = useState(() => ({ ...NUEVA(), ...op, probabilidad: op.probabilidad ?? '', project_id: op.project_id || '' }))
  const [seg, setSeg] = useState({ canal: 'Correo', nota: '', fecha: new Date().toISOString().slice(0, 10) })
  const [guardando, setGuardando] = useState(false)
  const set = (k, v) => setO(x => ({ ...x, [k]: v }))
  const propios = seguimientos.filter(s => s.oportunidad_id === op.id)
  const guardar = async () => {
    if (!o.nombre.trim()) return alert('Ponle nombre a la oportunidad')
    setGuardando(true)
    try { await alGuardar(o) } catch (e) { alert(e.message || String(e)) }
    setGuardando(false)
  }
  return (
    <div className="modal-overlay show" onClick={e => e.target === e.currentTarget && alCerrar()}>
      <div className="modal com-modal" role="dialog" aria-label="Oportunidad">
        <div className="modal-title">{op.id ? 'Oportunidad' : 'Nueva oportunidad'}</div>
        <div className="com-form">
          <label>Clave<input className="input" value={o.clave} onChange={e => set('clave', e.target.value)} placeholder="261102" /></label>
          <label className="ancho">Nombre<input className="input" value={o.nombre} onChange={e => set('nombre', e.target.value)} placeholder="GRESB.CPA-Año2" /></label>
          <label>Cliente<input className="input" value={o.cliente} onChange={e => set('cliente', e.target.value)} /></label>
          <label>Línea<select className="input" value={o.linea} onChange={e => set('linea', e.target.value)}>{(LINEAS.includes(o.linea) ? LINEAS : [o.linea, ...LINEAS]).map(l => <option key={l}>{l}</option>)}</select></label>
          <label>Monto sin IVA<input className="input" inputMode="decimal" value={o.monto} onChange={e => set('monto', e.target.value)} /></label>
          <label>Moneda<select className="input" value={o.moneda} onChange={e => set('moneda', e.target.value)}><option>MXN</option><option>USD</option></select></label>
          <label>Etapa<select className="input" value={o.etapa} onChange={e => set('etapa', e.target.value)}>{ETAPAS.map(x => <option key={x}>{x}</option>)}</select></label>
          <label>Probabilidad %<input className="input" inputMode="numeric" value={o.probabilidad} placeholder={String(PROB_ETAPA[o.etapa])} onChange={e => set('probabilidad', e.target.value.replace(/\D/g, '').slice(0, 3))} /></label>
          <label>Responsable<select className="input" value={o.responsable} onChange={e => set('responsable', e.target.value)}>
            <option value="">—</option>{gente.map(g => <option key={g.email} value={g.email}>{g.nombre}</option>)}</select></label>
          <label>Creada<input type="date" className="input" value={o.fecha_creada || ''} onChange={e => set('fecha_creada', e.target.value)} /></label>
          <label>Propuesta enviada<input type="date" className="input" value={o.fecha_envio || ''} onChange={e => set('fecha_envio', e.target.value)} /></label>
          {['Ganada', 'Perdida', 'Cancelada'].includes(o.etapa) && <label>Cierre<input type="date" className="input" value={o.fecha_cierre || ''} onChange={e => set('fecha_cierre', e.target.value)} /></label>}
          {['Perdida', 'Cancelada'].includes(o.etapa) && <label className="ancho">Motivo de pérdida<input className="input" value={o.motivo_perdida} onChange={e => set('motivo_perdida', e.target.value)} placeholder="Precio, tiempo, sin respuesta, fuera de alcance…" /></label>}
          {o.etapa === 'Ganada' && <label className="ancho">Proyecto en BEApp<select className="input" value={o.project_id} onChange={e => set('project_id', e.target.value)}>
            <option value="">— sin ligar —</option>{proyectos.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>}
          <label className="ancho">Notas<textarea className="input" rows={2} value={o.notas} onChange={e => set('notas', e.target.value)} /></label>
        </div>
        {op.id && (
          <div className="com-seg">
            <div className="ind-grupo-tit">Seguimientos ({propios.length})</div>
            <div className="com-seg-nuevo">
              <input type="date" className="input" value={seg.fecha} onChange={e => setSeg(s => ({ ...s, fecha: e.target.value }))} aria-label="Fecha del seguimiento" />
              <select className="input" value={seg.canal} onChange={e => setSeg(s => ({ ...s, canal: e.target.value }))} aria-label="Canal">{CANALES.map(c => <option key={c}>{c}</option>)}</select>
              <input className="input" value={seg.nota} placeholder="Qué se habló" onChange={e => setSeg(s => ({ ...s, nota: e.target.value }))} />
              <button className="btn btn-outline btn-sm" onClick={async () => { try { await alSeguir({ ...seg, oportunidad_id: op.id }); setSeg(s => ({ ...s, nota: '' })) } catch (e) { alert(e.message || String(e)) } }}>Agregar</button>
            </div>
            <ul className="com-seg-lista">{propios.map(s => <li key={s.id}><b>{s.fecha}</b> · {s.canal}{s.nota ? ` · ${s.nota}` : ''} <span className="sub">{s.email}</span></li>)}</ul>
          </div>
        )}
        <div className="modal-actions">
          {op.id && <button className="btn btn-outline" style={{ marginRight: 'auto', color: '#d64545' }} onClick={() => confirm('¿Borrar esta oportunidad y sus seguimientos?') && alBorrar(op.id)}>Borrar</button>}
          <button className="btn btn-outline" onClick={alCerrar}>Cerrar</button>
          <button className="btn btn-primary" onClick={guardar} disabled={guardando}>{guardando ? 'Guardando…' : 'Guardar'}</button>
        </div>
      </div>
    </div>
  )
}

export default function Comercial() {
  const navigate = useNavigate()
  const { profile } = useAuth()
  const permiso = useVeDesempeno(profile?.email)
  const [datos, setDatos] = useState(null)
  const [gente, setGente] = useState([])
  const [proyectos, setProyectos] = useState([])
  const [error, setError] = useState('')
  const [mes, setMes] = useState(mesIso(new Date()))
  const [fEtapa, setFEtapa] = useState('abiertas')
  const [fTexto, setFTexto] = useState('')
  const [editando, setEditando] = useState(null)

  const cargar = useCallback(async () => {
    setError('')
    try {
      const [d, dir, pr] = await Promise.all([
        cargarComercial(),
        supabase.from('directorio').select('email, nombre, activo').order('nombre'),
        supabase.from('projects').select('id, name').order('name'),
      ])
      setDatos(d); setGente((dir.data || []).filter(g => g.activo !== false)); setProyectos(pr.data || [])
    } catch (e) { setError(e.message || String(e)) }
  }, [])
  useEffect(() => { if (permiso) cargar() }, [permiso, cargar])

  const r = useMemo(() => (datos ? resumenComercial(datos, mes) : null), [datos, mes])
  const nombre = useMemo(() => Object.fromEntries(gente.map(g => [g.email, g.nombre])), [gente])
  const ultimoSeg = useMemo(() => {
    const u = {}
    for (const s of datos?.seguimientos || []) if (!u[s.oportunidad_id] || s.fecha > u[s.oportunidad_id]) u[s.oportunidad_id] = s.fecha
    return u
  }, [datos])
  const visibles = useMemo(() => {
    const t = fTexto.trim().toLowerCase()
    return (datos?.oportunidades || []).filter(o => (fEtapa === 'todas' || (fEtapa === 'abiertas' ? ABIERTAS.includes(o.etapa) : o.etapa === fEtapa))
      && (!t || `${o.clave} ${o.nombre} ${o.cliente}`.toLowerCase().includes(t)))
  }, [datos, fEtapa, fTexto])

  async function importar(e) {
    const archivo = e.target.files?.[0]; e.target.value = ''
    if (!archivo) return
    const { filas, errores } = leerCsvOportunidades(await archivo.text())
    if (!filas.length) return alert(errores.join('\n') || 'No se encontraron oportunidades')
    if (!confirm(`Se van a agregar ${filas.length} oportunidades${errores.length ? ` (${errores.length} filas con problemas se saltan)` : ''}. ¿Seguir?`)) return
    let ok = 0
    for (const f of filas) { try { await guardarOportunidad(f); ok++ } catch (err) { alert(`${f.nombre}: ${err.message || err}`); break } }
    alert(`${ok} oportunidades agregadas`); cargar()
  }

  if (permiso == null) return <div className="main"><div className="spinner" /></div>
  if (!permiso) return <div className="main"><div className="empty-state"><h3>Comercial</h3><p>Solo lo ven coordinadores, administración, comercial, PMO y Dirección.</p></div></div>

  return (
    <div className="main dsp com">
      <div className="page-header">
        <div>
          <h1 className="page-title">Pipeline <span className="accent">comercial</span></h1>
          <div className="page-subtitle">Oportunidades, propuestas y seguimientos · {textoMes(mes)}</div>
        </div>
        <div className="flex no-print" style={{ gap: 8, alignItems: 'center' }}>
          <input type="month" className="input" value={mes} onChange={e => e.target.value && setMes(e.target.value)} aria-label="Mes" />
          <label className="btn btn-outline" title="CSV con columnas: clave, nombre, cliente, linea, monto, moneda, etapa, fecha_creada, fecha_envio, fecha_cierre, responsable, motivo_perdida, notas">
            Importar CSV<input type="file" accept=".csv,text/csv" hidden onChange={importar} disabled={datos?.sinTablas} />
          </label>
          <button className="btn btn-outline" onClick={() => navigate('/indicadores')}>Indicadores del mes</button>
          <button className="btn btn-primary" onClick={() => setEditando(NUEVA())} disabled={datos?.sinTablas}>+ Oportunidad</button>
        </div>
      </div>
      {datos?.sinTablas && <div className="card dsp-error">Falta correr en Supabase <code>supabase/migration_2026_12_indicadores_datos.sql</code> para guardar oportunidades.</div>}
      {error && <div className="card dsp-error">No se pudo cargar: {error}</div>}
      {!r ? (!error && <div className="spinner" />) : (
        <>
          <div className="kpi-row ind-resumen">
            <div className="stat-box dsp-kpi"><div className="stat-label">Oportunidades abiertas</div><div className="stat-value">{r.abiertas}</div><div className="stat-sub">{fmt(r.montoAbiertas)} · ponderado {fmt(r.ponderado)}</div></div>
            <div className="stat-box dsp-kpi ok"><div className="stat-label">Ganado en el mes</div><div className="stat-value">{fmt(r.montoGanadasMes)}</div><div className="stat-sub">{r.ganadasMes} oportunidades · {r.perdidasMes} perdidas</div></div>
            <div className="stat-box dsp-kpi"><div className="stat-label">Conversión 12 meses</div><div className="stat-value">{pctTxt(r.conversionMonto)}</div><div className="stat-sub">por monto · {pctTxt(r.conversionNum)} por número · ciclo {r.cicloDias == null ? '—' : Math.round(r.cicloDias) + ' días'}</div></div>
            <div className={`stat-box dsp-kpi ${r.frias.length ? 'medio' : 'ok'}`}><div className="stat-label">Seguimientos del mes</div><div className="stat-value">{r.seguimientosMes}</div><div className="stat-sub">{CANALES.filter(c => r.porCanal[c]).map(c => `${c} ${r.porCanal[c]}`).join(' · ') || 'sin registrar'}</div></div>
          </div>
          <div className="com-etapas">
            {r.porEtapa.map(x => <div key={x.etapa} className="com-etapa" onClick={() => setFEtapa(x.etapa)} role="button" tabIndex={0}><span>{x.etapa}</span><b>{x.n}</b><span className="sub">{fmt(x.monto)}</span></div>)}
          </div>
          {r.frias.length > 0 && (
            <section className="card dsp-seccion">
              <div className="dsp-seccion-tit"><h3>Se están enfriando</h3><span className="sub">abiertas sin seguimiento en más de 5 días hábiles</span></div>
              <div className="cob-clientes">{r.frias.slice(0, 20).map(x => <span key={x.o.id} role="button" tabIndex={0} onClick={() => setEditando(x.o)}><b>{x.o.nombre}</b> {x.dias} días</span>)}</div>
            </section>
          )}
          <section className="card dsp-seccion">
            <div className="cob-filtros no-print">
              <select className="input" value={fEtapa} onChange={e => setFEtapa(e.target.value)} aria-label="Etapa">
                <option value="abiertas">Abiertas</option>{ETAPAS.map(x => <option key={x}>{x}</option>)}<option value="todas">Todas</option>
              </select>
              <input className="input" placeholder="Buscar clave, nombre o cliente" value={fTexto} onChange={e => setFTexto(e.target.value)} />
            </div>
            <div className="dsp-tabla-wrap">
              <table className="dsp-tabla">
                <thead><tr><th>Oportunidad</th><th>Línea</th><th>Etapa</th><th className="n">Monto</th><th className="n">Prob.</th><th>Responsable</th><th>Último seguimiento</th></tr></thead>
                <tbody>
                  {visibles.map(o => (
                    <tr key={o.id} className="ind-clic" onClick={() => setEditando(o)}>
                      <td><b>{o.clave ? `${o.clave} ` : ''}{o.nombre}</b><div className="sub">{o.cliente || '—'} · creada {o.fecha_creada}</div></td>
                      <td>{o.linea}</td>
                      <td><span className={`ind-tono ${TONO_ETAPA[o.etapa] || ''}`}>{o.etapa}</span></td>
                      <td className="n">{fmt(o.monto)}{o.moneda === 'USD' ? ' USD' : ''}</td>
                      <td className="n">{probabilidad(o)}%</td>
                      <td>{nombre[o.responsable] || o.responsable || '—'}</td>
                      <td>{ultimoSeg[o.id] || <span className="sub">nunca</span>}</td>
                    </tr>
                  ))}
                  {!visibles.length && <tr><td colSpan={7} className="sub">{datos?.oportunidades.length ? 'No hay oportunidades con esos filtros.' : 'Todavía no hay oportunidades. Agrega una o importa el CSV que usan hoy.'}</td></tr>}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
      {editando && (
        <Editor key={editando.id || 'nueva'} op={editando} seguimientos={datos?.seguimientos || []} gente={gente} proyectos={proyectos}
          alCerrar={() => setEditando(null)}
          alGuardar={async o => { const g = await guardarOportunidad(o); setDatos(d => ({ ...d, oportunidades: o.id ? d.oportunidades.map(x => (x.id === g.id ? g : x)) : [g, ...d.oportunidades] })); setEditando(g) }}
          alBorrar={async id => { try { await borrarOportunidad(id); setDatos(d => ({ ...d, oportunidades: d.oportunidades.filter(x => x.id !== id) })); setEditando(null) } catch (e) { alert(e.message || String(e)) } }}
          alSeguir={async s => { const g = await agregarSeguimiento(s); setDatos(d => ({ ...d, seguimientos: [g, ...d.seguimientos] })) }} />
      )}
    </div>
  )
}
