import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import PestanasIndicadores from '../components/PestanasIndicadores'
import { disciplineArea } from '../utils/calculations'
import { descargarTexto } from '../lib/checador'
import { useAuth } from '../hooks/useAuth'
import { modoCandado, cambiarModoCandado } from '../lib/topes'
import { toast } from '../components/Toast'

const fmtH = n => (n == null ? '—' : `${(Math.round(n * 10) / 10).toLocaleString('es-MX')} h`)
const pctTxt = x => (x == null ? '—' : `${Math.round(x * 100)} %`)
const semaforo = r => (r == null ? '' : r >= 1 ? 'mal' : r >= 0.8 ? 'medio' : 'ok')

/**
 * Indicadores › Horas por concepto: cuántas horas van (Toggl histórico + Track) contra el tope de cada concepto
 * (RC-OP-43 repartido por monto, o el que ajustó el coordinador), proyecto por proyecto.
 */
export default function IndicadoresHoras() {
  const navigate = useNavigate()
  const [filas, setFilas] = useState(null)
  const [error, setError] = useState('')
  const [buscar, setBuscar] = useState('')
  const [area, setArea] = useState('')
  const [vista, setVista] = useState('atencion')
  const [soloActivos, setSoloActivos] = useState(true)
  const [abiertos, setAbiertos] = useState(new Set())
  const { profile } = useAuth()
  const esCoord = profile?.role === 'coordinador'
  const [modo, setModo] = useState(null)
  useEffect(() => { modoCandado().then(setModo) }, [])
  async function cambiar(m) {
    const txt = m === 'bloqueo' ? 'Track ya NO dejará registrar horas en conceptos topados hasta que el coordinador apruebe más. ¿Prender el bloqueo?' : 'Track dejará registrar en conceptos topados (queda constancia y se pide autorización). ¿Pasar a modo aviso?'
    if (!window.confirm(txt)) return
    try { await cambiarModoCandado(m); setModo(await modoCandado()); toast(m === 'bloqueo' ? 'Candado en bloqueo ✓' : 'Candado en modo aviso ✓') } catch (e) { toast(e.message, true) }
  }

  useEffect(() => {
    supabase.rpc('horas_conceptos_todos').then(({ data, error: e }) => {
      if (e) { setError(/horas_conceptos_todos/.test(e.message) ? 'Falta correr supabase/migration_2026_12_horas_conceptos_todos.sql' : e.message); setFilas([]); return }
      setFilas((data || []).map(r => {
        const usadas = (+r.previas || 0) + (+r.track || 0)
        const tope = r.tope == null ? null : +r.tope
        return { ...r, area: disciplineArea({ area: r.area, name: r.disciplina }) || 'Finiquito', usadas, tope, quedan: tope == null ? null : tope - usadas, ratio: tope > 0 ? usadas / tope : null }
      }))
    })
  }, [])

  const proyectos = useMemo(() => {
    if (!filas) return []
    const q = buscar.trim().toLowerCase()
    const vis = filas.filter(r => (!soloActivos || r.estado === 'Activo') && (!area || r.area === area) && (!q || r.proyecto.toLowerCase().includes(q))
      && (vista === 'todos' || (vista === 'topados' ? r.ratio >= 1 : r.ratio >= 0.8)))
    const m = new Map()
    for (const r of vis) {
      const p = m.get(r.project_id) || { id: r.project_id, nombre: r.proyecto, estado: r.estado, conceptos: [], usadas: 0, tope: 0, topados: 0 }
      p.conceptos.push(r); p.usadas += r.usadas; p.tope += r.tope || 0; if (r.ratio >= 1) p.topados++
      m.set(r.project_id, p)
    }
    return [...m.values()].sort((a, b) => b.topados - a.topados || (b.tope ? b.usadas / b.tope : 0) - (a.tope ? a.usadas / a.tope : 0))
  }, [filas, buscar, area, vista, soloActivos])

  const base = useMemo(() => (filas || []).filter(r => (!soloActivos || r.estado === 'Activo') && (!area || r.area === area)), [filas, soloActivos, area])
  const k = {
    conTope: base.filter(r => r.tope > 0).length,
    topados: base.filter(r => r.ratio >= 1).length,
    cerca: base.filter(r => r.ratio >= 0.8 && r.ratio < 1).length,
    usadas: base.reduce((t, r) => t + r.usadas, 0),
    tope: base.reduce((t, r) => t + (r.tope || 0), 0),
  }
  const alternar = id => setAbiertos(s => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n })

  function exportar() {
    const c = v => { const t = v == null ? '' : String(v); return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t }
    const cab = ['Proyecto', 'Estado', 'Área', 'Clave', 'Concepto', 'Horas Toggl', 'Horas Track', 'Horas usadas', 'Tope', 'Quedan', '% consumido']
    const rows = proyectos.flatMap(p => p.conceptos.map(r => [r.proyecto, r.estado, r.area, r.clave, r.descripcion, (+r.previas).toFixed(1), (+r.track).toFixed(1), r.usadas.toFixed(1), r.tope?.toFixed(1) ?? '', r.quedan?.toFixed(1) ?? '', r.ratio == null ? '' : Math.round(r.ratio * 100)]))
    descargarTexto('﻿' + [cab, ...rows].map(x => x.map(c).join(',')).join('\n'), `horas-por-concepto-${new Date().toISOString().slice(0, 10)}.csv`)
  }

  return (
    <div className="main dsp hpc">
      <div className="page-header">
        <div>
          <h1 className="page-title">Horas <span className="accent">por concepto</span></h1>
          <div className="page-subtitle">Horas usadas (Toggl histórico + Track) contra el tope de cada concepto · tope = RC-OP-43 repartido por monto o el ajustado por el coordinador</div>
        </div>
        <button className="btn btn-outline" onClick={exportar} disabled={!proyectos.length}>⬇ Excel (CSV)</button>
      </div>
      <PestanasIndicadores />
      {modo && (
        <div className={`ix-cierre ${modo.valor === 'bloqueo' ? 'cerrado' : 'urgente'}`}>
          <span className="reloj" aria-hidden="true">{modo.valor === 'bloqueo' ? '🔒' : '⚠️'}</span>
          <div>
            <b>{modo.valor === 'bloqueo' ? 'Candado en bloqueo: Track no deja registrar en conceptos topados' : 'Candado en modo aviso: Track marca los conceptos topados pero deja registrar'}</b>
            <span className="sub">Quien necesita más horas las pide en Track › Horas extra y las aprueba el coordinador del proyecto. {modo.actualizado_por ? `Último cambio: ${modo.actualizado_por}${modo.actualizado_en ? ' · ' + new Date(modo.actualizado_en).toLocaleString('es-MX', { timeZone: 'America/Monterrey', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : ''}` : ''}</span>
          </div>
          <span className="acciones">
            <button className="btn btn-outline btn-sm" onClick={() => navigate('/track?tab=solicitudes')}>Solicitudes de horas</button>
            {esCoord && (modo.valor === 'bloqueo'
              ? <button className="btn btn-outline btn-sm" onClick={() => cambiar('aviso')}>Pasar a modo aviso</button>
              : <button className="btn btn-primary btn-sm" onClick={() => cambiar('bloqueo')}>Prender bloqueo</button>)}
          </span>
        </div>
      )}

      {error && <div className="dsp-error">{error}</div>}
      {!filas ? <div className="spinner" /> : (
        <>
          <div className="kpis-proy">
            <div className="stat-box"><div className="stat-label">Conceptos con tope</div><div className="stat-value">{k.conTope.toLocaleString('es-MX')}</div><div className="stat-sub">{soloActivos ? 'proyectos activos' : 'todos los proyectos'}</div></div>
            <div className="stat-box"><div className="stat-label">Topados</div><div className="stat-value" style={{ color: k.topados ? 'var(--danger)' : undefined }}>{k.topados}</div><div className="stat-sub">{modo?.valor === 'bloqueo' ? 'Track ya no deja registrar · se piden más horas' : 'en modo aviso: se registra, pero hay que pedir autorización'}</div></div>
            <div className="stat-box"><div className="stat-label">Por topar (80–99 %)</div><div className="stat-value" style={{ color: k.cerca ? '#B45309' : undefined }}>{k.cerca}</div><div className="stat-sub">conceptos cerca de su tope</div></div>
            <div className="stat-box"><div className="stat-label">Horas usadas</div><div className="stat-value">{fmtH(k.usadas)}</div><div className="stat-sub">de {fmtH(k.tope)} de tope · {pctTxt(k.tope ? k.usadas / k.tope : null)}</div></div>
          </div>

          <div className="filtros-rh hpc-filtros">
            {[['atencion', 'Topados y por topar'], ['topados', 'Solo topados'], ['todos', 'Todos']].map(([v, t]) => <button key={v} className={vista === v ? 'activo' : ''} onClick={() => setVista(v)}>{t}</button>)}
            <select value={area} onChange={e => setArea(e.target.value)} aria-label="Área"><option value="">Todas las áreas</option>{['Consultoría', 'Commissioning', 'Modelación'].map(a => <option key={a}>{a}</option>)}</select>
            <input placeholder="Buscar proyecto…" value={buscar} onChange={e => setBuscar(e.target.value)} />
            <label className="chk"><input type="checkbox" checked={soloActivos} onChange={e => setSoloActivos(e.target.checked)} /> Solo activos</label>
            <button className="btn btn-ghost btn-sm" onClick={() => setAbiertos(a => (a.size ? new Set() : new Set(proyectos.map(p => p.id))))}>{abiertos.size ? 'Plegar todo' : 'Desplegar todo'}</button>
          </div>

          {proyectos.length === 0 ? <div className="vacio-chk">{vista === 'todos' ? 'No hay conceptos con esos filtros.' : 'Ningún concepto topado ni por topar con esos filtros. 🎉'}</div> : (
            <div className="hpc-lista">
              {proyectos.map(p => {
                const ab = abiertos.has(p.id)
                const r = p.tope ? p.usadas / p.tope : null
                return (
                  <div key={p.id} className="hpc-proy">
                    <button className="hpc-cab" onClick={() => alternar(p.id)} aria-expanded={ab}>
                      <span className="flecha">{ab ? '▾' : '▸'}</span>
                      <b className="nombre">{p.nombre}</b>
                      {p.estado !== 'Activo' && <span className="sub">{p.estado}</span>}
                      <span className="hpc-tags">{p.topados > 0 && <span className="tag mal">🔒 {p.topados} topado{p.topados === 1 ? '' : 's'}</span>}<span className="sub">{p.conceptos.length} concepto{p.conceptos.length === 1 ? '' : 's'}</span></span>
                      <span className="hpc-tot">{fmtH(p.usadas)} / {fmtH(p.tope)}</span>
                      <span className={`hpc-barra ${semaforo(r)}`}><i style={{ width: `${Math.min(100, (r || 0) * 100)}%` }} /></span>
                    </button>
                    {ab && (
                      <div className="table-wrap">
                        <table className="hpc-tabla">
                          <thead><tr><th>Clave</th><th>Concepto</th><th>Área</th><th className="num">Toggl</th><th className="num">Track</th><th className="num">Usadas</th><th className="num">Tope</th><th className="num">Quedan</th><th style={{ width: 140 }}>Consumo</th></tr></thead>
                          <tbody>
                            {p.conceptos.map(c => (
                              <tr key={c.concept_id} className={c.ratio >= 1 ? 'topado' : ''}>
                                <td><b>{c.clave}</b></td>
                                <td>{c.descripcion}{c.tope_manual != null && <span className="sub"> · tope ajustado</span>}{+c.extra > 0 && <span className="sub"> · +{fmtH(+c.extra)} liberadas</span>}</td>
                                <td className="sub">{c.area}</td>
                                <td className="num">{fmtH(+c.previas)}</td>
                                <td className="num">{fmtH(+c.track)}</td>
                                <td className="num"><b>{fmtH(c.usadas)}</b></td>
                                <td className="num">{fmtH(c.tope)}</td>
                                <td className={`num ${semaforo(c.ratio)}-txt`}>{c.tope == null ? '—' : c.quedan <= 0 ? '🔒 0 h' : fmtH(c.quedan)}</td>
                                <td><span className={`hpc-barra ${semaforo(c.ratio)}`}><i style={{ width: `${Math.min(100, (c.ratio || 0) * 100)}%` }} /></span><span className="sub"> {pctTxt(c.ratio)}</span></td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                        <div className="hpc-pie"><button className="link-chk" onClick={() => navigate(`/projects/${p.id}/history`)}>Abrir el proyecto ↗</button><span className="sub">Para liberar horas o ajustar un tope: abre la estimación del proyecto y da clic en la columna Horas del concepto (solo coordinadores).</span></div>
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          )}
        </>
      )}
    </div>
  )
}
