// LEED v5 · herramientas complementarias: los prerrequisitos del Proceso Integrador de cada proyecto activo
// (IPp1 resiliencia climática, IPp2 impacto humano, IPp3 carbono) prellenados con datos públicos para México,
// más una biblioteca de recursos LEED v5. Retroactivo: se puede correr para todos los proyectos activos.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from '../lib/supabase'
import { cargarExcelJS, cargarJSZip } from '../lib/cargarModulo'
import { exportarOficiales } from '../lib/plantillasUSGBC'
import { TIPOS, llenarAutomatico } from '../lib/leedv5auto'
import {
  servicios as buscarServicios, ESCENARIOS, HORIZONTES, horizonteDe, CUESTIONARIO, USOS, MESES, brief, FESEN, IMPACTO, BIBLIOTECA, PRECISION_TXT, fueraDeMexico, ubicar, evaluarPunto, filasPeligros, sugerirPrioritarios,
  nivelTxt, carbono, cargarEvaluaciones, guardarEvaluacion, exportarExcel, cargarSedes, guardarSede, crearSede, borrarSede,
} from '../lib/leedv5'

const espera = ms => new Promise(r => setTimeout(r, ms))
const fmtT = n => (n == null || Number.isNaN(n) ? '—' : (+n).toLocaleString('es-MX', { maximumFractionDigits: 1 }))
const esLeed = p => /leed/i.test(p.service_type || '') || /-(CL|GB)\./i.test(p.name || '')
const NIV = [['', 'Auto'], [1, 'Bajo'], [2, 'Medio'], [3, 'Alto']]
const ESA = [[1, 'Baja'], [2, 'Media'], [3, 'Alta']]

const km = (a, b) => Math.hypot((a.lat - b.lat) * 111, (a.lon - b.lon) * 111 * Math.cos(a.lat * Math.PI / 180))
const GEOV = 4 // versión del buscador; al subirla se reubican una vez los proyectos que nadie ubicó a mano
const PREC = { exacta: 4, calle: 3, colonia: 2, municipio: 1 }
const precisionDe = ev => ev?.revision?._precision || (ev?.revision?._ubicacionAprox ? 'municipio' : null)
async function evaluarYGuardar(id, ev, guardar = guardarEvaluacion, p = {}) {
  const auto = await evaluarPunto(+ev.lat, +ev.lon, ev.escenario || 'SSP2-4.5', ev.horizonte || 2050)
  // Llenado automático (tipo de edificio, modo detallado, IPp2, IPp3) sin pisar lo editado a mano
  const lleno = llenarAutomatico(ev, p, auto)
  const revision = { ...lleno.revision }
  const automaticos = revision._prioAuto !== false // si el equipo no ha tocado los prioritarios, se vuelven a sugerir
  if (automaticos) {
    for (const k of Object.keys(revision)) if (revision[k]?.prioritario) revision[k] = { ...revision[k], prioritario: false }
    for (const k of sugerirPrioritarios(filasPeligros(auto, revision))) revision[k] = { ...(revision[k] || {}), prioritario: true }
    revision._prioAuto = true
  }
  return guardar(id, { automatico: auto, revision, impacto: lleno.impacto, carbono: lleno.carbono, evaluado_at: new Date().toISOString() })
}

function Texto({ valor, onGuardar, area, ...props }) {
  const [v, setV] = useState(valor ?? '')
  useEffect(() => { setV(valor ?? '') }, [valor])
  const C = area ? 'textarea' : 'input'
  return <C className="input" value={v} onChange={e => setV(e.target.value)} onBlur={() => String(v) !== String(valor ?? '') && onGuardar(v)} {...props} />
}

function Proyecto({ p, ev, onCambio, guardarFn = guardarEvaluacion, esSede = false }) {
  const [dir, setDir] = useState(ev?.direccion || p.location || '')
  const [opciones, setOpciones] = useState(null)
  const [estado, setEstado] = useState('')
  const [error, setError] = useState('')
  const guardar = async cambios => {
    setError('')
    try { onCambio(await guardarFn(p.id, cambios)) } catch (e) { setError('No se pudo guardar: ' + (e.message || e)) }
  }
  const buscar = async () => {
    setError(''); setEstado('Buscando…')
    try { const l = await ubicar(dir); setOpciones(l); if (!l.length) setError('No encontré esa dirección; prueba con calle, colonia y ciudad.') } catch (e) { setError(e.message) }
    setEstado('')
  }
  const elegir = async o => {
    setOpciones(null); setError(''); setEstado('Evaluando con la nueva ubicación…')
    try {
      const nuevo = await guardarFn(p.id, { direccion: dir, lat: o.lat, lon: o.lon, municipio: o.municipio, estado: o.estado, revision: { ...(ev?.revision || {}), _ubicacionAprox: !!o.aprox, _precision: o.precision, _manual: true, _geoV: 2 } })
      onCambio(await evaluarYGuardar(p.id, nuevo, guardarFn, p))
    } catch (e) { setError('No se pudo guardar: ' + (e.message || e)) }
    setEstado('')
  }
  const cambiarYEvaluar = async cambios => {
    setError(''); setEstado('Reevaluando…')
    try { const nuevo = await guardarFn(p.id, cambios); onCambio(nuevo.lat != null ? await evaluarYGuardar(p.id, nuevo, guardarFn, p) : nuevo) } catch (e) { setError('No se pudo evaluar: ' + (e.message || e)) }
    setEstado('')
  }
  const correr = async () => {
    if (ev?.lat == null) { setError('Primero ubica el proyecto.'); return }
    setError(''); setEstado('Consultando NASA, Banco Mundial y USGS…')
    try {
      onCambio(await evaluarYGuardar(p.id, ev, guardarFn, p))
    } catch (e) { setError('No se pudo evaluar: ' + (e.message || e)) }
    setEstado('')
  }
  const filas = ev?.automatico?.clima ? filasPeligros(ev.automatico, ev.revision) : null
  const setRev = (id, campo, valor) => guardar({ revision: { ...(ev.revision || {}), ...(campo === 'prioritario' ? { _prioAuto: false } : {}), [id]: { ...(ev.revision?.[id] || {}), [campo]: valor } } })
  const prec = precisionDe(ev)
  const resp = ev?.revision?._cuestionario || {}
  const setResp = (k, v) => guardar({ revision: { ...(ev.revision || {}), _cuestionario: { ...resp, [k]: v ? +v : null }, _cuestAuto: { ...(ev.revision?._cuestAuto || {}), [k]: false } } })
  const cuAuto = ev?.revision?._cuestAuto || {}
  const impAuto = ev?.impacto?._auto || {}
  const cbAuto = ev?.carbono?._auto || {}
  const tipo = ev?.revision?._tipo
  const cambiarTipo = t => { const base = { ...ev, revision: { ...(ev.revision || {}), _tipo: t, _tipoManual: true }, carbono: { ...(ev.carbono || {}), _auto: Object.fromEntries(Object.entries(ev.carbono?._auto || {}).map(([k, v]) => [k, v])) } }; const l = llenarAutomatico(base, p, ev.automatico); guardar({ revision: l.revision, carbono: l.carbono }) }
  const hz = horizonteDe(ev?.automatico?.horizonte || ev?.horizonte)
  const sv = ev?.automatico?.servicios
  const ag = ev?.automatico?.clima?.agua
  const bf = brief(ev)
  const azotea = +ev?.impacto?._azoteaM2 || 0
  const cb = carbono(ev?.carbono)
  const setCb = (campo, valor) => guardar({ carbono: { ...(ev?.carbono || {}), [campo]: valor, _auto: { ...(ev?.carbono?._auto || {}), [campo]: false } } })
  const mapa = ev?.lat != null ? `https://www.google.com/maps?q=${ev.lat},${ev.lon}` : null

  return (
    <div className="ix-body lv">
      {error && <div className="dsp-error">{error}</div>}
      <div className="lv-ubica">
        <label className="lv-lab" htmlFor={'dir-' + p.id}>{esSede ? 'Dirección de la sede' : 'Dirección del predio'}</label>
        <div className="lv-fila">
          <input id={'dir-' + p.id} className="input" value={dir} onChange={e => setDir(e.target.value)} placeholder="Calle y número, colonia, ciudad, estado · o coordenadas · o liga de Google Maps" />
          <button className="btn btn-outline" type="button" onClick={buscar} disabled={!dir.trim()}>Ubicar</button>
          <select className="input" aria-label="Escenario de emisiones" value={ev?.escenario || 'SSP2-4.5'} onChange={e => cambiarYEvaluar({ escenario: e.target.value })}>{Object.keys(ESCENARIOS).map(s => <option key={s}>{s}</option>)}</select>
          <select className="input" aria-label="Vida útil del edificio" value={ev?.horizonte || 2050} onChange={e => cambiarYEvaluar({ horizonte: +e.target.value })}>{Object.entries(HORIZONTES).map(([k, h]) => <option key={k} value={k}>{h.vida} ({h.txt})</option>)}</select>
          <button className="btn btn-primary" type="button" onClick={correr} disabled={ev?.lat == null || !!estado}>{ev?.evaluado_at ? 'Volver a evaluar' : 'Evaluar'}</button>
        </div>
        {opciones && opciones.length > 0 && <ul className="lv-opciones">{opciones.map((o, k) => <li key={k}><button type="button" className="dsp-link" onClick={() => elegir(o)}>{o.nombre}</button><span className={'sub' + (o.aprox ? ' lv-aprox' : '')}> · {PRECISION_TXT[o.precision]}</span></li>)}</ul>}
        <p className="sub">{ev?.lat != null ? <>Ubicado{prec ? <span className={PREC[prec] < 3 ? 'lv-aprox' : ''}> · {PRECISION_TXT[prec]}</span> : ''} en {ev.municipio || '—'}, {ev.estado || '—'} ({(+ev.lat).toFixed(4)}, {(+ev.lon).toFixed(4)}) · <a href={mapa} target="_blank" rel="noreferrer">ver en el mapa</a></> : 'Sin ubicar todavía.'}{estado && ` · ${estado}`}{ev?.evaluado_at && ` · evaluado ${new Date(ev.evaluado_at).toLocaleString('es-MX', { dateStyle: 'medium', timeStyle: 'short' })}`}</p>
        {fueraDeMexico(dir) && <p className="sub lv-aprox">Proyecto fuera de México: las fuentes de esta sección son de México. Para EUA usa Site Signal de Green Badger (gratis, pestaña Biblioteca).</p>}
        {!esSede && ev?.revision?._multisede && <p className="sub lv-aprox">Proyecto con varias sedes: esta evaluación es de la primera. Cada sede tiene la suya en el apartado "Sedes" de este proyecto (y en la pestaña Multisede).</p>}
        {ev?.lat != null && PREC[prec] < 3 && <p className="sub lv-aprox">La ubicación es aproximada (el proyecto solo tiene la ciudad capturada): puede tomar la celda de clima vecina y la elevación equivocada. Para que sea exacta, en Google Maps da clic derecho sobre el predio, copia las coordenadas y pégalas arriba (o pega la liga), y dale Ubicar.</p>}
      </div>

      <details className="ix-sub" open>
        <summary><span>IPp1 · Evaluación de resiliencia climática</span><span className="sub">{filas ? `${filas.filter(f => f.prioritario).length} prioritarios · ${filas.filter(f => f.nivel == null).length} por revisar` : 'sin evaluar'}</span></summary>
        {!filas ? <p className="sub">Ubica el proyecto y dale Evaluar: la app trae 30 años de clima del punto, la proyección del escenario y la vida útil elegidos, los sismos, el agua del sitio y los servicios cercanos.</p> : (
          <>
            <p className="sub">Clima observado {ev.automatico.clima.periodo} (NASA POWER) · proyección {hz.txt} {ev.automatico.escenario} (Banco Mundial CMIP6, cambio a nivel país aplicado al sitio) · elevación {ev.automatico.clima.elevacionFuente === 'predio' ? 'del predio' : 'de la celda'} {fmtT(ev.automatico.clima.elevacion)} m. En empate de riesgo se sugiere el peligro que más empeora a futuro. LEED pide al menos 2 peligros prioritarios.</p>
            <div className="dsp-tabla-wrap">
              <table className="dsp-tabla lv-tabla">
                <thead><tr><th>Peligro</th><th>Observado</th><th>Proyectado</th><th>Nivel</th><th>Exposición</th><th>Sensibilidad</th><th>Capacidad adaptativa</th><th>Riesgo</th><th>Prioritario</th><th>Notas</th></tr></thead>
                <tbody>{filas.map(f => (
                  <tr key={f.id} className={f.prioritario ? 'lv-prio' : ''}>
                    <td><b>{f.nombre}</b>{f.revisar && <div className="sub lv-rev">Revisar: {f.revisar}</div>}</td>
                    <td className="sub">{f.observado}</td>
                    <td className="sub">{f.proyectado}</td>
                    <td><select className="input lv-sel" value={ev.revision?.[f.id]?.nivel || ''} onChange={e => setRev(f.id, 'nivel', e.target.value ? +e.target.value : null)} aria-label={`Nivel de ${f.nombre}`}>
                      {NIV.map(([v, t]) => <option key={t} value={v}>{v === '' ? `Auto: ${nivelTxt(f.nivelAuto)}` : t}</option>)}</select></td>
                    {['exposicion', 'sensibilidad', 'capacidad'].map(c => (
                      <td key={c}><select className="input lv-sel" value={f[c]} onChange={e => setRev(f.id, c, +e.target.value)} aria-label={`${c} de ${f.nombre}`}>{ESA.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></td>
                    ))}
                    <td><span className={`lv-riesgo ${f.riesgoTxt === 'Alto' ? 'mal' : f.riesgoTxt === 'Medio' ? 'medio' : f.riesgoTxt === 'Bajo' ? 'ok' : ''}`}>{f.riesgoTxt}</span></td>
                    <td className="c"><input type="checkbox" checked={f.prioritario} onChange={e => setRev(f.id, 'prioritario', e.target.checked)} aria-label={`Prioritario: ${f.nombre}`} /></td>
                    <td><Texto valor={f.nota} onGuardar={v => setRev(f.id, 'nota', v)} placeholder="Estrategia o fuente" aria-label={`Notas de ${f.nombre}`} />{f.derivacion && <div className="sub lv-rev">{f.derivacion}</div>}</td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
            <details className="lv-cuest">
              <summary>Modo detallado · datos del edificio ({CUESTIONARIO.filter(q => resp[q.id]).length} de {CUESTIONARIO.length} contestadas{CUESTIONARIO.some(q => cuAuto[q.id]) ? ` · ${CUESTIONARIO.filter(q => cuAuto[q.id]).length} con valor típico de ${TIPOS[tipo]?.nombre || 'su tipo'}` : ''})</summary>
              <label className="lv-cb-c" style={{ maxWidth: 360 }}><span className="lv-lab">Tipo de edificio{ev?.revision?._tipoManual ? '' : ' · deducido del nombre'}</span>
                <select className="input" value={tipo || ''} onChange={e => cambiarTipo(e.target.value)}>{!tipo && <option value="">—</option>}{Object.entries(TIPOS).map(([k, t]) => <option key={k} value={k}>{t.nombre}</option>)}</select></label>
              <p className="sub">Con estas respuestas la app calcula exposición, sensibilidad y capacidad adaptativa de cada peligro y anota de dónde salió cada valor. Todas son opcionales: lo que no se conteste queda en "Media" y aparece como supuesto en el brief. Lo que el equipo cambie a mano en la tabla manda.</p>
              <div className="lv-cb">{CUESTIONARIO.map(q => (
                <label key={q.id} className="lv-cb-c"><span className="lv-lab">{q.txt}{cuAuto[q.id] && <span className="sub lv-auto"> · típico</span>}</span>
                  <select className="input" value={resp[q.id] || ''} onChange={e => setResp(q.id, e.target.value)}><option value="">Sin contestar</option>{q.op.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></label>
              ))}</div>
            </details>
            <p className="sub">Riesgo = nivel de peligro × vulnerabilidad (exposición + sensibilidad − capacidad adaptativa). Lo marcado "Por revisar" no tiene dato público automático: hay que confirmarlo con el Atlas Nacional de Riesgos.</p>
          </>
        )}
      </details>

      <details className="ix-sub">
        <summary><span>IPp2 · Evaluación de impacto humano</span><span className="sub">{IMPACTO.filter(c => ev?.impacto?.[c.id]).length} de {IMPACTO.length} categorías con hallazgos</span></summary>
        <p className="sub">Municipio: <b>{ev?.municipio || '—'}</b>, {ev?.estado || '—'}. Fuentes: <a href="https://www.inegi.org.mx/programas/ccpv/2020/" target="_blank" rel="noreferrer">Censo 2020</a> · <a href="https://www.inegi.org.mx/app/mapa/denue/" target="_blank" rel="noreferrer">DENUE</a> · <a href="https://www.gob.mx/conapo/documentos/indices-de-marginacion-2020-284372" target="_blank" rel="noreferrer">Marginación CONAPO</a> · <a href="https://atlasvulnerabilidad.inecc.gob.mx/" target="_blank" rel="noreferrer">Vulnerabilidad INECC</a>{mapa && <> · <a href={mapa} target="_blank" rel="noreferrer">entorno en el mapa</a></>}</p>
        {IMPACTO.map(c => (
          <div key={c.id} className="lv-imp">
            <label className="lv-lab" htmlFor={`imp-${p.id}-${c.id}`}>{c.nombre}{impAuto[c.id] && <span className="sub lv-auto"> · automático (puedes editarlo)</span>}</label>
            {c.id === 'infraestructura' && sv && <p className="sub">Automático: en {sv.radio} m hay {sv.total} lugares con nombre ({USOS.map(u => `${sv.porUso[u.id]} ${u.nombre.toLowerCase()}`).join(', ')}) y {sv.paradas400} paradas de transporte a menos de 400 m{sv.rieles800 ? `, ${sv.rieles800} estaciones de riel a menos de 800 m` : ''}. Detalle en "Ubicación y transporte".</p>}
            <Texto area id={`imp-${p.id}-${c.id}`} rows={3} valor={ev?.impacto?.[c.id]} placeholder={c.guia} onGuardar={v => guardar({ impacto: { ...(ev?.impacto || {}), [c.id]: v, _auto: { ...impAuto, [c.id]: false } } })} />
          </div>
        ))}
      </details>

      <details className="ix-sub">
        <summary><span>IPp3 · Evaluación de carbono</span><span className="sub">{cb.anual > 0 ? `${fmtT(cb.anual)} tCO2e/año operativas` : 'sin consumos'}</span></summary>
        {Object.values(cbAuto).some(Boolean) && <p className="sub lv-auto">Valores automáticos: consumos típicos de {TIPOS[tipo]?.nombre || 'este tipo de edificio'}{ev?.carbono?._areaFuente ? `; área de la ${ev.carbono._areaFuente.charAt(0).toLowerCase()}${ev.carbono._areaFuente.slice(1)}` : ''}. Sustitúyelos por la simulación energética cuando exista.</p>}
        <p className="sub">La proyección oficial a 25 años la entrega USGBC con EAp1, EAp5 y MRp2; esto es un cálculo indicativo para planear. Factor de la red: <a href={FESEN.url} target="_blank" rel="noreferrer">{FESEN.valor} {FESEN.unidad}</a> ({FESEN.fuente}).</p>
        <div className="lv-cb">
          {[['areaM2', 'Área del proyecto (m²)'], ['kwh', 'Electricidad (kWh/año)'], ['gasM3', 'Gas natural (m³/año)'], ['refrigeranteKg', 'Carga de refrigerante (kg)'], ['gwp', 'GWP del refrigerante'], ['fugaPct', 'Fuga anual (%)']].map(([k, t]) => (
            <label key={k} className="lv-cb-c"><span className="lv-lab">{t}{cbAuto[k] && <span className="sub lv-auto"> · estimado</span>}</span><Texto valor={ev?.carbono?.[k]} inputMode="decimal" placeholder={k === 'fugaPct' ? '2' : '0'} onGuardar={v => setCb(k, v)} /></label>
          ))}
        </div>
        <div className="ix-figs lv-figs">
          {[['Electricidad', cb.elec], ['Combustión', cb.comb], ['Refrigerantes', cb.refr], ['Total por año', cb.anual], ['Total 25 años', cb.veinticinco]].map(([t, v]) => <div key={t} className="ix-fig"><div className="ix-fig-k">{t}</div><div className="ix-fig-n">{fmtT(v)}</div><div className="sub">tCO2e</div></div>)}
        </div>
      </details>

      <details className="ix-sub">
        <summary><span>Ubicación y transporte · servicios cercanos</span><span className="sub">{sv ? `${sv.usosConLugar} de ${USOS.length} tipos de uso · ${sv.total} lugares · ${sv.paradas400} paradas a 400 m` : ev?.automatico ? 'sin datos de OpenStreetMap' : 'sin evaluar'}</span></summary>
        {!sv ? <p className="sub">Se llena solo al evaluar, con OpenStreetMap. Si dice "sin datos", el servidor no respondió: vuelve a evaluar más tarde.</p> : (
          <>
            <p className="sub">Tamizado para usos diversos y acceso a transporte (créditos de ubicación y transporte) y para IPp2. Lugares con nombre en {sv.radio} m a la redonda, distancia en línea recta, clasificados en los tipos de uso de LEED. Es un primer filtro: LEED pide distancia caminando y que el equipo confirme cada lugar. Consultado {new Date(sv.fecha).toLocaleDateString('es-MX')}{PREC[prec] < 3 ? '. Ojo: la ubicación es aproximada, así que estos lugares son del centro del municipio, no del predio' : ''}.</p>
            <div className="ix-figs lv-figs">{USOS.map(u => <div key={u.id} className="ix-fig"><div className="ix-fig-k">{u.nombre}</div><div className="ix-fig-n">{sv.porUso[u.id]}</div></div>)}<div className="ix-fig"><div className="ix-fig-k">Paradas a 400 m</div><div className="ix-fig-n">{sv.paradas400}</div></div></div>
            <div className="dsp-tabla-wrap"><table className="dsp-tabla"><thead><tr><th>Lugar</th><th>Tipo de uso</th><th className="r">Distancia</th></tr></thead>
              <tbody>{sv.lugares.slice(0, 30).map((l, i) => <tr key={i}><td>{l.nombre}</td><td className="sub">{USOS.find(u => u.id === l.uso)?.nombre}</td><td className="r">{l.dist} m</td></tr>)}
                {sv.paradas.slice(0, 10).map((t, i) => <tr key={'t' + i}><td>{t.nombre}</td><td className="sub">Transporte ({t.tipo})</td><td className="r">{t.dist} m</td></tr>)}</tbody></table></div>
            {sv.lugares.length > 30 && <p className="sub">Mostrando 30 de {sv.lugares.length}; la lista completa sale en el Excel.</p>}
          </>
        )}
      </details>

      <details className="ix-sub">
        <summary><span>Agua del sitio · lluvia y riego</span><span className="sub">{ag ? `${fmtT(ag.lluviaAnual)} mm de lluvia · ${fmtT(ag.etoAnual)} mm de evapotranspiración al año` : 'sin evaluar'}</span></summary>
        {ag && (
          <>
            <p className="sub">Para los cálculos de agua exterior y de captación pluvial (las calculadoras oficiales de USGBC piden estos datos del sitio). Promedio {ev.automatico.clima.periodo} del punto, NASA POWER; evapotranspiración de referencia por Hargreaves.</p>
            <div className="dsp-tabla-wrap"><table className="dsp-tabla"><thead><tr><th>Mes</th>{MESES.map(m => <th key={m} className="r">{m}</th>)}<th className="r">Año</th></tr></thead>
              <tbody>
                <tr><td>Lluvia (mm)</td>{ag.meses.map((m, i) => <td key={i} className="r">{fmtT(m.lluvia)}</td>)}<td className="r"><b>{fmtT(ag.lluviaAnual)}</b></td></tr>
                <tr><td>Evapotranspiración (mm)</td>{ag.meses.map((m, i) => <td key={i} className="r">{fmtT(m.eto)}</td>)}<td className="r"><b>{fmtT(ag.etoAnual)}</b></td></tr>
                <tr><td>Días con lluvia</td>{ag.meses.map((m, i) => <td key={i} className="r">{fmtT(m.diasLluvia)}</td>)}<td className="r"><b>{fmtT(ag.diasLluvia)}</b></td></tr>
              </tbody></table></div>
            <div className="lv-cb"><label className="lv-cb-c"><span className="lv-lab">Área de azotea para captar lluvia (m²)</span><Texto valor={ev?.impacto?._azoteaM2} inputMode="decimal" placeholder="0" onGuardar={v => guardar({ impacto: { ...(ev?.impacto || {}), _azoteaM2: v } })} /></label></div>
            {azotea > 0 && <p className="sub">Captación potencial: <b>{fmtT(azotea * ag.lluviaAnual / 1000 * 0.8)} m³/año</b> (azotea × lluvia × 0.8). Déficit de lluvia frente a evapotranspiración: {fmtT(Math.max(0, ag.etoAnual - ag.lluviaAnual))} mm/año, lo que el riego tendría que cubrir en pasto.</p>}
          </>
        )}
      </details>

      {bf && (
        <details className="ix-sub">
          <summary><span>Brief de metodología y revisión</span><span className="sub">{bf.pendientes.length} pendientes</span></summary>
          <p className="sub">De dónde salió cada dato, qué se supuso y qué falta revisar. Va en el Excel para el equipo y el revisor.</p>
          <div className="lv-brief">
            <div><b>Fuentes</b><ul>{bf.fuentes.map(([k, v]) => <li key={k}><b>{k}:</b> {v}</li>)}</ul></div>
            <div><b>Supuestos</b><ul>{bf.supuestos.map((x, i) => <li key={i}>{x}</li>)}</ul></div>
            <div><b>Pendientes de revisión</b><ul>{bf.pendientes.map((x, i) => <li key={i}>{x}</li>)}</ul></div>
          </div>
        </details>
      )}

      <div className="ix-tools" style={{ justifyContent: 'flex-start', marginTop: 10 }}>
        <button className="btn btn-primary" type="button" disabled={!ev?.automatico?.clima || !!estado} onClick={async () => { setEstado('Llenando los formatos oficiales…'); try { await exportarOficiales(p, ev, cargarJSZip) } catch (e) { setError(e.message) } setEstado('') }}>Formatos oficiales USGBC</button>
        <button className="btn btn-outline" type="button" disabled={!ev} onClick={() => exportarExcel(p, ev, cargarExcelJS).catch(e => setError(e.message))}>Exportar a Excel (formato BEA)</button>
      </div>
    </div>
  )
}

function Sedes({ p, sedes, onSede, onQuitar, onNueva }) {
  const [nombre, setNombre] = useState('')
  const [dir, setDir] = useState('')
  const [estado, setEstado] = useState('')
  const [error, setError] = useState('')
  const agregar = async () => {
    setError(''); setEstado('Agregando y ubicando la sede…')
    try {
      let s = await crearSede(p.id, nombre.trim(), dir.trim(), sedes.length)
      onNueva(s)
      const [o] = await ubicar(dir.trim())
      if (!o) { setError('Sede agregada, pero no encontré la dirección: ábrela y pega coordenadas o una liga de Google Maps.'); setEstado(''); setNombre(''); setDir(''); return }
      s = await guardarSede(s.id, { lat: o.lat, lon: o.lon, municipio: o.municipio, estado: o.estado, revision: { _precision: o.precision, _ubicacionAprox: !!o.aprox, _manual: true, _geoV: GEOV } })
      onSede(s)
      setEstado('Evaluando la sede…')
      onSede(await evaluarYGuardar(s.id, s, guardarSede, { ...p, name: `${p.name} · ${s.nombre}` }))
      setNombre(''); setDir('')
    } catch (e) { setError('No se pudo agregar: ' + (e.message || e)) }
    setEstado('')
  }
  const quitar = async s => {
    if (!window.confirm(`¿Quitar la sede "${s.nombre}" y su evaluación? No se puede deshacer.`)) return
    try { await borrarSede(s.id); onQuitar(s) } catch (e) { setError('No se pudo quitar: ' + (e.message || e)) }
  }
  return (
    <div className="lv-sedes">
      {error && <div className="dsp-error">{error}</div>}
      {sedes.map(s => {
        const filas = s.automatico?.clima ? filasPeligros(s.automatico, s.revision) : null
        const prio = filas ? filas.filter(f => f.prioritario).map(f => f.nombre.split(' (')[0]).join(', ') : ''
        return (
          <details key={s.id} className="ix-det lv-sede">
            <summary>
              <span><b>{s.nombre || 'Sede'}</b> <span className="sub">· {s.municipio ? `${s.municipio}, ${s.estado}` : s.direccion || 'sin ubicación'}</span></span>
              <span className={`ix-pill ${s.evaluado_at ? 'ok' : 'sin'}`}>{s.evaluado_at ? `Prioritarios: ${prio || '—'}` : 'Sin evaluar'}</span>
            </summary>
            <Proyecto p={{ ...p, id: s.id, name: `${p.name} · ${s.nombre}`, location: s.direccion }} ev={s} onCambio={onSede} guardarFn={guardarSede} esSede />
            <div className="ix-tools" style={{ justifyContent: 'flex-start' }}><button className="btn btn-outline" type="button" onClick={() => quitar(s)}>Quitar esta sede</button></div>
          </details>
        )
      })}
      <div className="lv-sede-nueva">
        <span className="lv-lab">Agregar sede</span>
        <div className="lv-fila">
          <input className="input" value={nombre} onChange={e => setNombre(e.target.value)} placeholder="Nombre (p. ej. Aeropuerto de Mazatlán, Sucursal Las Torres)" aria-label="Nombre de la sede" />
          <input className="input" value={dir} onChange={e => setDir(e.target.value)} placeholder="Dirección, coordenadas o liga de Google Maps" aria-label="Dirección de la sede" />
          <button className="btn btn-primary" type="button" disabled={!nombre.trim() || !dir.trim() || !!estado} onClick={agregar}>Agregar y evaluar</button>
        </div>
        {estado && <p className="sub">{estado}</p>}
      </div>
    </div>
  )
}

export default function LeedV5() {
  const [tab, setTab] = useState('proyectos')
  const [proyectos, setProyectos] = useState(null)
  const [evs, setEvs] = useState({})
  const [sedes, setSedes] = useState({})
  const [soloLeed, setSoloLeed] = useState(true)
  const [busca, setBusca] = useState('')
  const [lote, setLote] = useState('')
  const [error, setError] = useState('')

  const cargar = useCallback(async () => {
    const [{ data, error: e }, ev, sd] = await Promise.all([
      supabase.from('projects').select('id, name, client, location, status, service_type').order('name'),
      cargarEvaluaciones(),
      cargarSedes(),
    ])
    if (e) { setError(e.message); return }
    setProyectos((data || []).filter(p => p.status === 'Activo'))
    setEvs(ev)
    setSedes(sd)
  }, [])
  useEffect(() => { cargar() }, [cargar])

  const lista = useMemo(() => (proyectos || []).filter(p => (!soloLeed || esLeed(p)) && (!busca || `${p.name} ${p.client} ${p.location}`.toLowerCase().includes(busca.toLowerCase()))), [proyectos, soloLeed, busca])
  const actualizar = ev => setEvs(s => ({ ...s, [ev.project_id]: ev }))
  const actualizarSede = sd => setSedes(m => ({ ...m, [sd.project_id]: (m[sd.project_id] || []).some(x => x.id === sd.id) ? m[sd.project_id].map(x => (x.id === sd.id ? sd : x)) : [...(m[sd.project_id] || []), sd] }))
  const quitarSede = sd => setSedes(m => ({ ...m, [sd.project_id]: (m[sd.project_id] || []).filter(x => x.id !== sd.id) }))
  const esMultisede = p => (sedes[p.id] || []).length > 0 || !!evs[p.id]?.revision?._multisede
  const sedesRef = useRef(sedes)
  useEffect(() => { sedesRef.current = sedes }, [sedes])
  // Sedes: se ubican (una vez) y se evalúan solas igual que los proyectos
  const evaluarSedes = async () => {
    const todas = lista.flatMap(p => sedesRef.current[p.id] || [])
    const pend = todas.filter(s => (s.lat != null && (!s.evaluado_at || s.automatico?.clima?.agua === undefined || s.automatico?.municipio === undefined)) || (s.lat == null && s.direccion?.trim() && s.revision?._geoV !== GEOV))
    let ok = 0
    for (const [k, s0] of pend.entries()) {
      setLote(`Sedes ${k + 1} de ${pend.length}: ${s0.nombre}`)
      try {
        let s = s0
        if (s.lat == null) {
          const [o] = await ubicar(s.direccion)
          s = await guardarSede(s.id, o ? { lat: o.lat, lon: o.lon, municipio: o.municipio, estado: o.estado, revision: { ...(s.revision || {}), _precision: o.precision, _ubicacionAprox: !!o.aprox, _geoV: GEOV } } : { revision: { ...(s.revision || {}), _geoV: GEOV } })
          actualizarSede(s)
          if (!o) continue
        }
        const padre = lista.find(x => x.id === s.project_id) || {}
        actualizarSede(await evaluarYGuardar(s.id, s, guardarSede, { ...padre, name: `${padre.name || ''} · ${s.nombre}` }))
        ok++
      } catch (e) { console.error(s0.nombre, e) }
    }
    if (pend.length) setLote(`Listo: ${ok} de ${pend.length} sedes evaluadas.`)
  }

  // Pendiente: sin evaluar, evaluado antes de la elevación del predio, o ubicado con el buscador anterior
  const necesita = p => {
    const ev = evs[p.id]
    if (!(ev?.lat != null || p.location?.trim())) return false
    if (ev?.lat != null && fueraDeMexico(p.location)) return true // quedó mal ubicado en México: se limpia
    if (!ev?.revision?._manual && ev?.revision?._geoV !== GEOV && p.location?.trim()) return true
    if (ev?.lat == null && ev?.revision?._geoV === GEOV) return false // ya se intentó con este buscador y no se pudo ubicar
    return !ev?.evaluado_at || ev.automatico?.clima?.elevacionCelda === undefined || ev.automatico?.clima?.agua === undefined || ev.automatico?.municipio === undefined
  }
  // Retroactivo: ubica (con la ubicación capturada en el proyecto) y evalúa todos los que falten
  const evaluarTodos = async () => {
    const pendientes = lista.filter(p => necesita(p))
    let ok = 0, sinUbicar = 0, mejorados = 0
    for (const [k, p] of pendientes.entries()) {
      setLote(`Evaluando ${k + 1} de ${pendientes.length}: ${p.name}`)
      try {
        let ev = evs[p.id]
        const yaUbicado = ev?.lat != null
        if (!yaUbicado || (yaUbicado && fueraDeMexico(p.location)) || (!ev.revision?._manual && ev.revision?._geoV !== GEOV && p.location?.trim())) {
          const [o] = p.location?.trim() ? await ubicar(p.location) : []
          if (!o) {
            // fuera de México: se quita lo que hubiera quedado mal ubicado; en México se conserva la ubicación anterior
            if (yaUbicado && !fueraDeMexico(p.location)) { ev = await guardarEvaluacion(p.id, { revision: { ...(ev.revision || {}), _geoV: GEOV } }); actualizar(ev) }
            else if (yaUbicado) actualizar(await guardarEvaluacion(p.id, { lat: null, lon: null, municipio: '', estado: '', automatico: {}, evaluado_at: null, revision: { ...(ev.revision || {}), _geoV: GEOV } }))
            if (!(yaUbicado && !fueraDeMexico(p.location))) { sinUbicar++; continue }
          }
          if (o && yaUbicado && km(o, ev) > 1) mejorados++
          if (o) ev = await guardarEvaluacion(p.id, { direccion: p.location, lat: o.lat, lon: o.lon, municipio: o.municipio, estado: o.estado, revision: { ...(ev?.revision || {}), _ubicacionAprox: !!o.aprox, _precision: o.precision, _multisede: !!o.multisede, _geoV: GEOV } })
        }
        actualizar(await evaluarYGuardar(p.id, ev, guardarEvaluacion, p))
        ok++
      } catch (e) { console.error(p.name, e) }
    }
    setLote(`Listo: ${ok} evaluados${mejorados ? ` (${mejorados} reubicados)` : ''}${sinUbicar ? `, ${sinUbicar} sin ubicar o fuera de México` : ''}.`)
  }

  const evsRef = useRef(evs)
  useEffect(() => { evsRef.current = evs }, [evs])
  // Servicios cercanos que no se pudieron traer (el servidor de OpenStreetMap a veces está saturado): se reintentan solos cada 6 h
  const completarServicios = async () => {
    const evs = evsRef.current // lo más reciente: evaluarTodos acaba de actualizar
    const faltan = lista.filter(p => { const a = evs[p.id]?.automatico; return a && evs[p.id]?.lat != null && !a.servicios && (!a.serviciosIntento || Date.now() - new Date(a.serviciosIntento) > 6 * 3600e3) })
    let ok = 0
    for (const [k, p] of faltan.entries()) {
      setLote(`Servicios cercanos ${k + 1} de ${faltan.length}: ${p.name}`)
      const ev = evs[p.id]
      const sv = await buscarServicios(+ev.lat, +ev.lon).catch(() => null)
      if (sv) ok++
      try { actualizar(await guardarEvaluacion(p.id, { automatico: { ...ev.automatico, servicios: sv, serviciosIntento: new Date().toISOString() } })) } catch (e) { console.error(e) }
      await espera(2000)
    }
    const sfaltan = lista.flatMap(p => sedesRef.current[p.id] || []).filter(s => s.automatico?.clima && s.lat != null && !s.automatico.servicios && (!s.automatico.serviciosIntento || Date.now() - new Date(s.automatico.serviciosIntento) > 6 * 3600e3))
    for (const [k, s] of sfaltan.entries()) {
      setLote(`Servicios cercanos (sedes) ${k + 1} de ${sfaltan.length}: ${s.nombre}`)
      const sv = await buscarServicios(+s.lat, +s.lon).catch(() => null)
      if (sv) ok++
      try { actualizarSede(await guardarSede(s.id, { automatico: { ...s.automatico, servicios: sv, serviciosIntento: new Date().toISOString() } })) } catch (e) { console.error(e) }
      await espera(2000)
    }
    const total = faltan.length + sfaltan.length
    if (total) setLote(`Listo: servicios cercanos de ${ok} de ${total}${ok < total ? ' (los demás se reintentan solos más tarde)' : ''}.`)
  }

  // Automático: al abrir la sección se evalúan solos los proyectos activos que todavía no tienen evaluación
  const [autoHecho, setAutoHecho] = useState(false)
  useEffect(() => {
    if (autoHecho || !proyectos || evs._sinTabla) return
    setAutoHecho(true)
    ;(async () => { if (lista.some(necesita)) await evaluarTodos(); await espera(800); await evaluarSedes(); await espera(800); await completarServicios() })()
  }, [proyectos, evs, lista, autoHecho]) // eslint-disable-line react-hooks/exhaustive-deps

  const conUbicacion = lista.filter(p => evs[p.id]?.lat != null || p.location?.trim()).length
  const evaluados = lista.filter(p => evs[p.id]?.evaluado_at).length

  return (
    <div className="main dsp ix">
      <div className="page-header">
        <div>
          <h1 className="page-title">LEED <span className="accent">v5</span></h1>
          <div className="page-subtitle">Herramientas complementarias: los prerrequisitos del Proceso Integrador prellenados con datos públicos de México</div>
        </div>
      </div>
      <div className="tabs" role="tablist">
        {[['proyectos', 'Proyectos'], ['multisede', `Multisede${proyectos ? ` (${lista.filter(esMultisede).length})` : ''}`], ['biblioteca', 'Biblioteca LEED v5']].map(([k, t]) => <div key={k} role="tab" tabIndex={0} aria-selected={tab === k} className={`tab${tab === k ? ' active' : ''}`} onClick={() => setTab(k)} onKeyDown={e => e.key === 'Enter' && setTab(k)}>{t}</div>)}
      </div>
      {error && <div className="card dsp-error">{error}</div>}
      {evs._sinTabla && <div className="card dsp-error">Falta correr en Supabase <code>supabase/migration_2026_12_leed_v5.sql</code>.</div>}

      {tab === 'biblioteca' ? (
        <section className="card ix-sec">
          <p className="sub" style={{ marginTop: 0 }}>Complementan las plantillas y calculadoras oficiales del USGBC. Las herramientas de Green Badger solo funcionan con direcciones de EUA; para México usa la pestaña Proyectos.</p>
          {BIBLIOTECA.map(g => (
            <details key={g.grupo} className="ix-det" open>
              <summary><span><b>{g.grupo}</b> <span className="sub">· {g.items.length}</span></span></summary>
              <ul className="lv-bib">{g.items.map(([n, d, u]) => <li key={u}><a href={u} target="_blank" rel="noreferrer"><b>{n}</b></a><span className="sub"> · {d}</span></li>)}</ul>
            </details>
          ))}
        </section>
      ) : !proyectos ? <div className="spinner" /> : (
        <>
          <div className="card ix-portada">
            <h2>{evaluados} de {lista.length} proyectos activos{soloLeed ? ' LEED' : ''} con evaluación LEED v5</h2>
            <p>Por proyecto: IPp1 (16 peligros con dato observado, proyección 2040–2059 y riesgo), IPp2 (5 categorías con guía y fuentes de México) e IPp3 (carbono operativo con el factor oficial de la red). Todo se exporta a Excel. {conUbicacion} tienen dirección. Los proyectos nuevos se evalúan solos al abrir esta sección.</p>
          </div>
          <div className="ii-filtros">
            <input className="input" placeholder="Buscar proyecto, cliente o ciudad" value={busca} onChange={e => setBusca(e.target.value)} aria-label="Buscar proyecto" />
            <label className="lv-check"><input type="checkbox" checked={soloLeed} onChange={e => setSoloLeed(e.target.checked)} /> Solo proyectos LEED</label>
            <button className="btn btn-outline" type="button" onClick={evaluarTodos} disabled={!!lote && !lote.startsWith('Listo')}>Evaluar pendientes</button>
            {lote && <span className="sub">{lote}</span>}
          </div>
          {tab === 'multisede' && <p className="sub">Proyectos con varias ubicaciones (portafolios, sucursales, aeropuertos). Cada sede tiene su propia evaluación, que se hace sola al agregarla. Para marcar otro proyecto como multisede, ábrelo en la pestaña Proyectos y agrégale sedes.</p>}
          <section className="card ix-sec">
            {(tab === 'multisede' ? lista.filter(esMultisede) : lista).map(p => {
              const ev = evs[p.id]
              const filas = ev?.automatico?.clima ? filasPeligros(ev.automatico, ev.revision) : null
              const prio = filas ? filas.filter(f => f.prioritario).map(f => f.nombre.split(' (')[0]).join(', ') : ''
              return (
                <details key={p.id} className="ix-det">
                  <summary>
                    <span><b>{p.name}</b> <span className="sub">· {p.client || '—'} · {ev?.municipio || p.location || 'sin ubicación'}</span></span>
                    {(sedes[p.id] || []).length
                      ? <span className="ix-pill ok">{sedes[p.id].length} sedes · {sedes[p.id].filter(s => s.evaluado_at).length} evaluadas</span>
                      : <span className={`ix-pill ${ev?.evaluado_at ? 'ok' : 'sin'}`}>{ev?.evaluado_at ? `Prioritarios: ${prio || '—'}` : 'Sin evaluar'}</span>}
                  </summary>
                  {(sedes[p.id] || []).length > 0 ? (
                    <div className="ix-body">
                      <p className="sub">Proyecto con {sedes[p.id].length} sedes: cada una tiene su propia evaluación y sus formatos oficiales.</p>
                      <Sedes p={p} sedes={sedes[p.id]} onSede={actualizarSede} onQuitar={quitarSede} onNueva={actualizarSede} />
                      <details className="ix-sub"><summary><span>Evaluación con la ubicación capturada en Estimaciones</span><span className="sub">{ev?.municipio || p.location || '—'}</span></summary><Proyecto p={p} ev={ev} onCambio={actualizar} /></details>
                    </div>
                  ) : (
                    <>
                      <Proyecto p={p} ev={ev} onCambio={actualizar} />
                      <div className="ix-body"><details className="ix-sub" open={tab === 'multisede'}><summary><span>Sedes · si el proyecto tiene varias ubicaciones</span><span className="sub">ninguna</span></summary><Sedes p={p} sedes={[]} onSede={actualizarSede} onQuitar={quitarSede} onNueva={actualizarSede} /></details></div>
                    </>
                  )}
                </details>
              )
            })}
            {!(tab === 'multisede' ? lista.filter(esMultisede) : lista).length && <p className="sub">No hay proyectos con ese filtro.</p>}
          </section>
          <p className="dsp-nota">Datos: NASA POWER (clima diario 1995–2024 del punto), Banco Mundial CCKP CMIP6 (cambio por escenario y vida útil, nivel país), OpenStreetMap (ubicación, servicios y transporte), Open-Elevation (elevación del predio), USGS (sismos), SEMARNAT/CRE (FESEN 2024). Es un prellenado: el equipo revisa y ajusta antes de subirlo a LEED Online. Lista de peligros según IPp1 de LEED v5 BD+C.</p>
        </>
      )}
    </div>
  )
}
