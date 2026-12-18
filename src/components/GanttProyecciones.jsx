import { Fragment, useMemo, useState } from 'react'
import { supabase } from '../lib/supabase'
import { toast } from './Toast'
import { fmtMoney } from '../utils/format'
import { disciplineArea, conceptAmount, projectRates } from '../utils/calculations.js'
import {
  AREAS, COLOR_AREA, mesIso, sumarMeses, textoMes, textoMesCorto, rangoMeses, estaCongelada, estimadoPorConcepto, conceptosPorEstimar,
  quienProyecta, puedeCambiar, duenoDe, esMiConcepto, AREA_ROL,
} from '../lib/proyecciones'

const corto = v => `$${Math.round(v).toLocaleString('es-MX')}`
const sinMonto = f => f.tbd && !(+f.monto > 0)
const mensaje = e => (/proyecciones_concepto_mes/.test(e.message) ? 'Ese concepto ya está proyectado en ese mes'
  : /congeladas/.test(e.message) ? e.message
  : /row-level security|permission/i.test(e.message) ? 'Solo quien la proyectó, el de su área o el líder del proyecto la pueden cambiar' : e.message)

/**
 * Gantt de proyecciones de un proyecto: un renglón por concepto y una columna por mes.
 * Clic en un mes vacío para proyectar el concepto; arrastra tu proyección a otro mes para moverla; clic en ella para
 * cambiar el monto o quitarla. Lo que no te toca se ve rayado y no se puede tocar: cambia una proyección quien la proyectó, quien tiene
 * su área en el equipo (Cx → Commissioning…) o el líder del proyecto.
 */
export default function GanttProyecciones({ project, datos, filas, email, duenos, manejaProyecto, misRoles = [], puedeAgregar, nombrePorEmail, onCambio, soloMioInicial = false, vistaInicial = 12, sinTitulo = false }) {
  const hoy = mesIso(new Date())
  // Vista anual (12 meses) o detalle de 3 meses (celdas anchas con monto completo, quién proyectó y lo estimado)
  const [zoom, setZoom] = useState(vistaInicial)
  const inicio = z => (z === 3 ? hoy : sumarMeses(hoy, -2))
  const [desde, setDesde] = useState(() => inicio(vistaInicial))
  const meses = useMemo(() => rangoMeses(desde, sumarMeses(desde, zoom - 1)), [desde, zoom])
  const paso = zoom === 3 ? 1 : 3
  const cambiarZoom = z => { setZoom(z); setDesde(inicio(z)) }
  const [soloMio, setSoloMio] = useState(soloMioInicial)
  const [editando, setEditando] = useState(null) // { id?, concept, area, descripcion, mes, monto, tbd }
  const [arrastrando, setArrastrando] = useState(null) // proyección que se arrastra
  const [sobre, setSobre] = useState('')
  const [guardando, setGuardando] = useState(false)
  const moneda = project.currency || 'MXN'

  const estimado = useMemo(() => estimadoPorConcepto(project, datos.disciplines, datos.estimations), [project, datos])
  const porEstimar = useMemo(() => new Map(conceptosPorEstimar(project, datos.disciplines, datos.estimations).map(x => [x.concept.id, x.porEstimar])), [project, datos])
  const rates = useMemo(() => projectRates(project), [project])

  const editable = f => puedeCambiar(f, email, duenos, manejaProyecto, misRoles)
  // "Solo lo mío": los conceptos del área de mi rol en el proyecto (Cx → Commissioning…), o todos si soy líder
  const rolesTxt = misRoles.join('|') // texto estable para los memos (el arreglo cambia en cada render)
  const todoElProyecto = misRoles.includes('lider') || misRoles.includes('coordinador')
  const misAreas = misRoles.map(r => AREA_ROL[r]).filter(Boolean)
  const visibles = useMemo(() => (soloMio ? filas.filter(f => esMiConcepto(f, rolesTxt.split('|'), email, duenos)) : filas), [soloMio, filas, email, duenos, rolesTxt])

  // Renglones: conceptos del contrato (los que tienen algo por estimar, proyectado o estimado en el rango) y proyecciones libres
  const renglones = useMemo(() => {
    const out = []
    for (const d of datos.disciplines) {
      const area = disciplineArea(d) || 'Consultoría'
      for (const c of d.concepts || []) {
        const proy = visibles.filter(f => f.concept_id === c.id)
        const est = meses.some(m => estimado[m]?.[c.id] > 0.5)
        const pend = porEstimar.get(c.id) || 0
        if (soloMio && !todoElProyecto && !rolesTxt.split('|').some(r => AREA_ROL[r] === area) && !proy.length) continue
        if (!proy.length && !est && pend <= 0.5) continue
        out.push({ k: c.id, concept: c, area, disciplina: d.name, monto: conceptAmount(c, d, rates, datos.disciplines), pend, proy })
      }
    }
    const libres = new Map()
    for (const f of visibles) {
      if (f.concept_id) continue
      const k = `${f.area}|${f.descripcion}`
      const r = libres.get(k) || { k, concept: null, area: f.area, texto: f.descripcion || 'Sin descripción', proy: [] }
      r.proy.push(f); libres.set(k, r)
    }
    return [...out, ...libres.values()]
  }, [datos, visibles, meses, estimado, porEstimar, rates, soloMio, todoElProyecto, rolesTxt])

  const totalMes = m => visibles.reduce((s, f) => s + (f.mes === m && !sinMonto(f) ? +f.monto || 0 : 0), 0)
  const quien = f => quienProyecta(f.creado_por, nombrePorEmail)

  async function guardar() {
    const e = editando
    if (!e.tbd && !(+e.monto > 0)) { toast('Escribe el monto (o marca "Por definir")', true); return }
    setGuardando(true)
    const fila = { monto: +e.monto || 0, tbd: !!e.tbd, mes: e.mes, updated_at: new Date().toISOString() }
    const { error } = e.id
      ? await supabase.from('proyecciones').update(fila).eq('id', e.id)
      : await supabase.from('proyecciones').insert({ ...fila, project_id: project.id, area: e.area, concept_id: e.concept?.id || null, descripcion: e.descripcion })
    setGuardando(false)
    if (error) { toast(mensaje(error), true); return }
    toast(e.id ? 'Proyección cambiada ✓' : 'Proyección agregada ✓')
    setEditando(null); onCambio()
  }
  async function quitar() {
    if (!window.confirm(`¿Quitar la proyección de ${textoMes(editando.mes)}?`)) return
    const { error } = await supabase.from('proyecciones').delete().eq('id', editando.id)
    if (error) { toast(mensaje(error), true); return }
    toast('Proyección quitada ✓'); setEditando(null); onCambio()
  }
  async function mover(f, mes) {
    setArrastrando(null); setSobre('')
    if (f.mes === mes) return
    const { error } = await supabase.from('proyecciones').update({ mes, updated_at: new Date().toISOString() }).eq('id', f.id)
    if (error) { toast(mensaje(error), true); return }
    toast(`Movida a ${textoMes(mes)} ✓`); onCambio()
  }

  // ¿Se puede soltar la proyección que se arrastra en este renglón y mes?
  const puedeSoltar = (r, m) => arrastrando && r.proy.includes(arrastrando) && m !== arrastrando.mes && !estaCongelada(m)
    && !(r.concept && r.proy.some(f => f.mes === m && f.id !== arrastrando.id))

  function nueva(r, m) {
    // Lo que falta por proyectar del concepto: lo por estimar menos lo ya proyectado de este mes en adelante
    const ya = filas.filter(f => f.concept_id === r.concept.id && f.mes >= hoy && !sinMonto(f)).reduce((s, f) => s + (+f.monto || 0), 0)
    const sugerido = Math.max(0, Math.round((r.pend - ya) * 100) / 100) || Math.round(r.pend * 100) / 100
    setEditando({ concept: r.concept, area: r.area, descripcion: `${r.concept.key} ${r.concept.description}`.trim(), mes: m, monto: sugerido, tbd: false, nuevo: true })
  }

  const celda = (r, m) => {
    const congelada = estaCongelada(m)
    const est = r.concept ? estimado[m]?.[r.concept.id] || 0 : 0
    const aqui = r.proy.filter(f => f.mes === m)
    const k = `${r.k}|${m}`
    const vacia = !aqui.length && r.concept && !congelada && puedeAgregar && r.pend > 0.5
    return (
      <td key={m} className={`gantt-celda${m === hoy ? ' hoy' : ''}${congelada ? ' congelada' : ''}${sobre === k ? ' soltar' : ''}${vacia ? ' vacia' : ''}`}
        onClick={vacia ? () => nueva(r, m) : undefined}
        title={vacia ? `Proyectar ${r.concept.key} en ${textoMes(m)}` : undefined}
        onDragOver={puedeSoltar(r, m) ? e => { e.preventDefault(); if (sobre !== k) setSobre(k) } : undefined}
        onDragLeave={() => sobre === k && setSobre('')}
        onDrop={puedeSoltar(r, m) ? e => { e.preventDefault(); mover(arrastrando, m) } : undefined}>
        {est > 0.5 && <div className="gantt-est" title={`Estimado en ${textoMes(m)}: ${fmtMoney(est, moneda)}`}>✓ {zoom === 3 ? `Estimado ${fmtMoney(est, moneda)}` : corto(est)}</div>}
        {aqui.map(f => {
          const mia = editable(f)
          const mueve = mia && !congelada && puedeAgregar
          return (
            <div key={f.id} className={`gantt-barra${mia ? ' mia' : ' ajena'}${editando?.id === f.id ? ' activa' : ''}`}
              style={{ '--area': COLOR_AREA[f.area] }}
              draggable={mueve}
              onDragStart={mueve ? e => { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', f.id); setArrastrando(f) } : undefined}
              onDragEnd={() => { setArrastrando(null); setSobre('') }}
              onClick={e => { e.stopPropagation(); if (mueve) setEditando({ id: f.id, concept: r.concept, area: f.area, descripcion: f.descripcion, mes: f.mes, monto: f.monto, tbd: f.tbd }) }}
              title={`${sinMonto(f) ? 'Por definir' : fmtMoney(f.monto, moneda)} · proyectó ${quien(f) || '—'}${mueve ? ' · clic para cambiar, arrastra para mover de mes' : mia ? ' · mes congelado' : ' · la cambian quien la proyectó, el de su área o el líder'}${!duenoDe(f, duenos) && mia ? ' (sin dueño activo: la puede cambiar el líder)' : ''}`}>
              {sinMonto(f) ? 'Por definir' : zoom === 3 ? fmtMoney(f.monto, moneda) : corto(f.monto)}
              {zoom === 3 && <span className="quien">{quien(f) || '—'}</span>}
            </div>
          )
        })}
      </td>
    )
  }

  let disciplinaAnterior = null
  return (
    <div className="card mb-md gantt-proy">
      <div className="section-header" style={{ flexWrap: 'wrap', gap: 8 }}>
        {!sinTitulo ? <span className="section-title">Gantt de proyecciones</span> : <span />}
        <div className="gantt-controles">
          <div className="subpestanas" style={{ margin: 0 }} role="group" aria-label="Vista">
            <button className={zoom === 12 ? 'activa' : ''} onClick={() => cambiarZoom(12)}>Anual</button>
            <button className={zoom === 3 ? 'activa' : ''} onClick={() => cambiarZoom(3)}>Detalle 3 meses</button>
          </div>
          <label title="Solo los conceptos de tu área en este proyecto (si eres Cx, los de Commissioning; si eres líder, todos)"><input type="checkbox" checked={soloMio} onChange={e => setSoloMio(e.target.checked)} /> Solo mis conceptos{!todoElProyecto && misAreas.length ? ` (${misAreas.join(', ')})` : ''}</label>
          <button className="btn btn-sm btn-outline" onClick={() => setDesde(sumarMeses(desde, -paso))} aria-label="Meses anteriores">‹</button>
          <span className="ayuda">{textoMesCorto(meses[0])} – {textoMesCorto(meses.at(-1))}</span>
          <button className="btn btn-sm btn-outline" onClick={() => setDesde(sumarMeses(desde, paso))} aria-label="Meses siguientes">›</button>
          {desde !== inicio(zoom) && <button className="btn btn-sm btn-ghost" onClick={() => setDesde(inicio(zoom))}>Hoy</button>}
        </div>
      </div>
      <div className="gantt-leyenda">
        {AREAS.map(a => <span key={a}><i style={{ background: COLOR_AREA[a] }} />{a}</span>)}
        <span><i className="rayas" />De otra área o persona (solo la ves)</span>
        <span className="verde">✓ Estimado (enviado)</span>
        <span>🔒 Mes congelado</span>
        {puedeAgregar && <span className="ayuda">Clic en un mes vacío para proyectar · arrastra tu proyección para moverla de mes · clic en ella para cambiar el monto</span>}
      </div>

      {editando && (
        <div className="gantt-editor">
          <strong>{editando.concept ? `${editando.concept.key} ${editando.concept.description}` : editando.descripcion}</strong>
          <span className="ayuda">{editando.nuevo ? 'Nueva proyección' : 'Cambiar proyección'}</span>
          <select value={editando.mes} onChange={e => setEditando(x => ({ ...x, mes: e.target.value }))} aria-label="Mes">
            {rangoMeses(hoy, sumarMeses(hoy, 18)).filter(m => !estaCongelada(m)).map(m => <option key={m} value={m}>{textoMes(m)}</option>)}
          </select>
          <input type="number" min="0" step="0.01" value={editando.tbd ? '' : editando.monto} disabled={editando.tbd} onChange={e => setEditando(x => ({ ...x, monto: e.target.value }))} aria-label="Monto" style={{ width: 130 }} />
          <label><input type="checkbox" checked={editando.tbd} onChange={e => setEditando(x => ({ ...x, tbd: e.target.checked }))} /> Por definir</label>
          <button className="btn btn-sm btn-primary" disabled={guardando} onClick={guardar}>{guardando ? 'Guardando…' : 'Guardar'}</button>
          {editando.id && <button className="btn btn-sm btn-danger" onClick={quitar}>Quitar</button>}
          <button className="btn btn-sm btn-ghost" onClick={() => setEditando(null)}>Cancelar</button>
        </div>
      )}

      <div className="table-wrap gantt-wrap">
        <table className={`gantt-tabla${zoom === 3 ? ' detalle' : ''}`}>
          <thead>
            <tr>
              <th className="gantt-concepto">Concepto</th>
              {meses.map(m => <th key={m} className={`num${m === hoy ? ' hoy' : ''}`} title={estaCongelada(m) ? 'Congelado: ya no se cambia' : `Se factura en ${textoMes(sumarMeses(m, 1))}`}>{zoom === 3 ? textoMes(m) : textoMesCorto(m)}{estaCongelada(m) ? ' 🔒' : ''}{zoom === 3 && <div className="sub">factura {textoMesCorto(sumarMeses(m, 1))}</div>}</th>)}
            </tr>
          </thead>
          <tbody>
            {!renglones.length && <tr><td colSpan={meses.length + 1} className="ayuda" style={{ textAlign: 'center', padding: 18 }}>{soloMio ? 'No tienes conceptos de tu área en este proyecto' : 'No hay conceptos por estimar ni proyecciones'}</td></tr>}
            {renglones.map(r => {
              const sep = r.concept && r.disciplina !== disciplinaAnterior ? (disciplinaAnterior = r.disciplina, true) : false
              const libreSep = !r.concept && disciplinaAnterior !== '__libres' ? (disciplinaAnterior = '__libres', true) : false
              const quienes = [...new Set(r.proy.map(quien).filter(Boolean))].join(', ')
              return (
                <Fragment key={r.k}>
                  {(sep || libreSep) && <tr className="gantt-disc"><td colSpan={meses.length + 1}>{libreSep ? 'Otras proyecciones (sin concepto del contrato)' : r.disciplina}</td></tr>}
                  <tr>
                    <td className="gantt-concepto">
                      <span className="punto" style={{ background: COLOR_AREA[r.area] }} />
                      {r.concept ? <><strong>{r.concept.key}</strong> {r.concept.description}</> : r.texto}
                      <div className="sub">
                        {r.concept ? (r.pend > 0.5 ? `Por estimar ${fmtMoney(r.pend, moneda)} de ${fmtMoney(r.monto, moneda)}` : 'Estimado completo') : r.area}
                        {quienes && ` · proyecta ${quienes}`}
                      </div>
                    </td>
                    {meses.map(m => celda(r, m))}
                  </tr>
                </Fragment>
              )
            })}
          </tbody>
          {renglones.length > 0 && (
            <tfoot>
              <tr><td className="gantt-concepto"><strong>Total proyectado</strong></td>{meses.map(m => <td key={m} className="num"><strong>{totalMes(m) ? (zoom === 3 ? fmtMoney(totalMes(m), moneda) : corto(totalMes(m))) : ''}</strong></td>)}</tr>
            </tfoot>
          )}
        </table>
      </div>
    </div>
  )
}
