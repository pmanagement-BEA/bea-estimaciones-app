import { useMemo, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { toast } from '../Toast'
import { diaIso, aInstante } from '../../lib/checador'
import { textoDias } from '../../lib/ausencias'
import { CAMPOS, leerArchivo, filaEncabezados, adivinarColumnas, tipoDeArchivo, interpretar, interpretarChecadas, disponiblesDe, normal } from '../../lib/woffu'

const TIPOS = {
  saldos: { texto: 'Saldos de vacaciones', campos: ['email', 'nombre', 'apellidos', 'motivo', 'disponibles', 'asignados', 'disfrutados', 'pendientes', 'ingreso'] },
  solicitudes: { texto: 'Solicitudes de ausencia', campos: ['email', 'nombre', 'apellidos', 'motivo', 'inicio', 'fin', 'dias', 'estado', 'observaciones'] },
  ingresos: { texto: 'Fechas de ingreso', campos: ['email', 'nombre', 'apellidos', 'ingreso'] },
  checadas: { texto: 'Historial de checadas (fichajes)', campos: ['email', 'nombre', 'apellidos', 'fecha', 'entrada', 'salida', 'hora', 'sentido'] },
}
const ESTADO_TXT = { aprobada: 'Aprobada', pendiente: 'Pendiente', rechazada: 'Rechazada', cancelada: 'Cancelada' }

/**
 * Importar desde Woffu: se sube el Excel/CSV que exporta Woffu, se revisa cómo se leyó y se carga.
 * Sirve para saldos de vacaciones, solicitudes (historial) y fechas de ingreso. Se puede repetir con un export más nuevo.
 */
export default function ImportarWoffu({ personas, motivos, recargarMotivos, datos, onCerrar, onListo }) {
  const [archivo, setArchivo] = useState(null)        // { nombre, hojas }
  const [hoja, setHoja] = useState(0)
  const [cols, setCols] = useState({})
  const [tipo, setTipo] = useState(null)
  const [motivoDef, setMotivoDef] = useState(motivos.find(m => m.nombre === 'Vacaciones')?.id || '')
  const [corte, setCorte] = useState(diaIso())
  const [manual, setManual] = useState({})            // { i: { persona, motivo } } elegidos a mano
  const [leyendo, setLeyendo] = useState(false)
  const [guardando, setGuardando] = useState(false)
  const [resultado, setResultado] = useState(null)

  const h = archivo?.hojas[hoja]
  const iEnc = h ? filaEncabezados(h.filas) : 0
  const encabezados = h ? h.filas[iEnc].map(v => String(v ?? '').trim()) : []
  const cuerpo = useMemo(() => (h ? h.filas.slice(iEnc + 1) : []), [h, iEnc])

  function prepararHoja(hojas, i) {
    const fs = hojas[i].filas
    const enc = fs[filaEncabezados(fs)].map(v => String(v ?? '').trim())
    const c = adivinarColumnas(enc)
    setHoja(i); setCols(c); setTipo(tipoDeArchivo(c) || 'saldos'); setManual({}); setResultado(null)
  }
  async function elegir(f) {
    if (!f) return
    setLeyendo(true)
    try {
      const hojas = await leerArchivo(f)
      setArchivo({ nombre: f.name, hojas })
      // La primera hoja que parezca de Woffu
      const i = Math.max(0, hojas.findIndex(x => tipoDeArchivo(adivinarColumnas(x.filas[filaEncabezados(x.filas)].map(v => String(v ?? '')))) != null))
      prepararHoja(hojas, i)
    } catch (e) { toast('No se pudo leer el archivo: ' + e.message, true) }
    setLeyendo(false)
  }

  const filas = useMemo(() => {
    if (!h || !tipo) return []
    if (tipo === 'checadas') return interpretarChecadas(cuerpo, cols, personas).map(r => {
      const m = manual[r.i] || {}
      const x = { ...r, persona: m.persona ?? r.persona }
      return { ...x, problemas: x.problemas.filter(p => p !== 'persona' || !x.persona) }
    })
    return interpretar(cuerpo, cols, personas, motivos, tipo === 'ingresos' ? null : +motivoDef || null).map(r => {
      const m = manual[r.i] || {}
      const x = { ...r, persona: m.persona ?? r.persona, motivo: m.motivo ?? r.motivo }
      const problemas = []
      if (!x.persona) problemas.push('persona')
      if (tipo !== 'ingresos' && !x.motivo) problemas.push('motivo')
      if (tipo === 'saldos' && disponiblesDe(x) == null && !x.ingreso) problemas.push('saldo')
      if (tipo === 'solicitudes' && (!x.inicio || !x.fin || x.fin < x.inicio)) problemas.push('fechas')
      if (tipo === 'ingresos' && !x.ingreso) problemas.push('fecha')
      return { ...x, problemas }
    })
  }, [h, cuerpo, cols, tipo, motivoDef, manual, personas, motivos])

  const listas = filas.filter(f => !f.problemas.length)
  const conProblema = filas.filter(f => f.problemas.length)
  const motivosFaltantes = [...new Set(filas.filter(f => f.problemas.includes('motivo') && f.motivoTexto).map(f => f.motivoTexto))]
  const repetidas = useMemo(() => {
    const vistos = new Map()
    for (const f of listas) { const k = tipo === 'checadas' ? `${f.persona}|${f.fecha}|${f.entrada}` : tipo === 'solicitudes' ? `${f.persona}|${f.motivo}|${f.inicio}|${f.fin}` : `${f.persona}|${f.motivo}`; vistos.set(k, (vistos.get(k) || 0) + 1) }
    return [...vistos.values()].filter(n => n > 1).length
  }, [listas, tipo])

  async function crearMotivos() {
    const { error } = await supabase.from('ausencia_motivos').insert(motivosFaltantes.map(n => ({ nombre: n, con_saldo: /vacacion/.test(normal(n)) })))
    if (error) { toast('No se pudieron crear: ' + error.message, true); return }
    toast(`${motivosFaltantes.length} ${motivosFaltantes.length === 1 ? 'motivo creado' : 'motivos creados'} ✓`)
    await recargarMotivos()
  }

  async function importar() {
    if (tipo === 'checadas') {
      const tramos = listas.map(f => ({ email: f.persona, fecha: f.fecha, entrada: aInstante(f.fecha, f.entrada), salida: f.salida ? aInstante(f.fecha, f.salida) : null }))
      setGuardando(true)
      const { data, error } = await supabase.rpc('importar_checadas_woffu', { p_tramos: tramos })
      setGuardando(false)
      if (error) { toast(/importar_checadas_woffu/.test(error.message) ? 'Falta correr en Supabase la migración supabase/migration_2026_12_woffu_checadas.sql' : error.message, true); return }
      setResultado({ checadas: data?.insertadas ?? 0, omitidas: data?.omitidas ?? 0 }); onListo?.()
      return
    }
    const saldos = [], solicitudes = [], ingresos = []
    for (const f of listas) {
      if (tipo === 'saldos' && disponiblesDe(f) != null) saldos.push({ email: f.persona, motivo_id: f.motivo, disponibles: disponiblesDe(f) })
      if (tipo === 'solicitudes') solicitudes.push({ email: f.persona, motivo_id: f.motivo, inicio: f.inicio, fin: f.fin, dias: f.dias, estado: f.estado, observaciones: f.obs })
      if (f.ingreso) ingresos.push({ email: f.persona, fecha: f.ingreso })
    }
    setGuardando(true)
    const { data, error } = await supabase.rpc('importar_woffu', { p_saldos: saldos, p_solicitudes: solicitudes, p_ingresos: ingresos, p_corte: corte })
    setGuardando(false)
    if (error) {
      toast(/importar_woffu|function/.test(error.message) ? 'Falta correr en Supabase la migración supabase/migration_2026_12_woffu_import.sql' : error.message, true)
      return
    }
    setResultado(data); onListo?.()
  }

  // En la app ya hay solicitudes de este motivo hechas aquí (no en Woffu): se avisa para que no se cuenten doble
  const yaEnApp = (email, motivo) => (datos?.ausencias || []).filter(a => a.email === email && a.motivo_id === motivo && a.origen !== 'woffu' && ['aprobada', 'pendiente'].includes(a.estado)).reduce((s, a) => s + +a.dias - (+a.dias_sin_goce || 0), 0)

  return (
    <div className="modal-overlay show" onClick={e => e.target === e.currentTarget && onCerrar()}>
      <div className="modal-rh modal-woffu" role="dialog" aria-label="Importar de Woffu">
        <header><h2>📥 Importar de Woffu</h2><button className="cerrar" onClick={onCerrar} aria-label="Cerrar">✕</button></header>
        <div className="cuerpo">
          {resultado ? (
            <div className="woffu-listo">
              <div className="ok">✓ Listo</div>
              {resultado.checadas != null
                ? <p>Se cargaron <b>{resultado.checadas}</b> franjas de checadas{resultado.omitidas ? <> y se omitieron <b>{resultado.omitidas}</b> que ya estaban o se enciman con lo checado en la app</> : null}. Quedan en el registro de jornada como “Importado de Woffu”.</p>
                : <p>Se cargaron <b>{resultado.saldos}</b> saldos, <b>{resultado.solicitudes}</b> solicitudes y <b>{resultado.ingresos}</b> fechas de ingreso.</p>}
              <p className="ayuda">Si vuelves a importar un export más nuevo, los saldos se reemplazan y las solicitudes no se duplican.</p>
            </div>
          ) : !archivo ? (
            <>
              <ol className="pasos-woffu">
                <li>En Woffu (cuenta de administrador) entra a <b>Informes</b> y abre el de <b>saldos de vacaciones</b>, el de <b>ausencias</b> o el de <b>fichajes / registro de jornada</b> (historial de checadas).</li>
                <li>Elige a todos los empleados y el año, y dale <b>Exportar → Excel</b>.</li>
                <li>Sube aquí el archivo. Puedes subir uno y luego el otro.</li>
              </ol>
              <label className={`soltar-woffu ${leyendo ? 'leyendo' : ''}`}>
                <input type="file" accept=".xlsx,.csv,.txt" onChange={e => elegir(e.target.files[0])} />
                <span className="icono">📄</span>
                <b>{leyendo ? 'Leyendo…' : 'Elegir el archivo de Woffu'}</b>
                <span>Excel (.xlsx) o CSV</span>
              </label>
            </>
          ) : (
            <>
              <div className="woffu-cab">
                <div><b>{archivo.nombre}</b> · {cuerpo.length} renglones{archivo.hojas.length > 1 && <> · hoja <select value={hoja} onChange={e => prepararHoja(archivo.hojas, +e.target.value)}>{archivo.hojas.map((x, i) => <option key={i} value={i}>{x.hoja}</option>)}</select></>}</div>
                <button className="link-chk" onClick={() => setArchivo(null)}>Cambiar archivo</button>
              </div>

              <div className="woffu-config">
                <label className="campo">¿Qué trae el archivo?
                  <select value={tipo} onChange={e => { setTipo(e.target.value); setManual({}) }}>{Object.entries(TIPOS).map(([k, t]) => <option key={k} value={k}>{t.texto}</option>)}</select>
                </label>
                {!['ingresos', 'checadas'].includes(tipo) && (
                  <label className="campo">Motivo si no viene en el archivo
                    <select value={motivoDef} onChange={e => setMotivoDef(e.target.value)}><option value="">— Ninguno —</option>{motivos.map(m => <option key={m.id} value={m.id}>{m.nombre}</option>)}</select>
                  </label>
                )}
                {tipo === 'saldos' && <label className="campo">Fecha del export<input type="date" value={corte} onChange={e => setCorte(e.target.value)} /></label>}
              </div>

              <details className="woffu-columnas">
                <summary>Columnas que se usaron ({Object.keys(cols).filter(c => TIPOS[tipo].campos.includes(c)).length}) · cámbialas si algo se leyó mal</summary>
                <div className="rejilla">
                  {TIPOS[tipo].campos.map(c => (
                    <label key={c}>{CAMPOS[c].texto}
                      <select value={cols[c] ?? ''} onChange={e => setCols(x => { const y = { ...x }; if (e.target.value === '') delete y[c]; else y[c] = +e.target.value; return y })}>
                        <option value="">— no viene —</option>
                        {encabezados.map((t, i) => <option key={i} value={i}>{t || `Columna ${i + 1}`}</option>)}
                      </select>
                    </label>
                  ))}
                </div>
              </details>

              <div className="woffu-resumen">
                <span className="ok">{listas.length} listos para importar</span>
                {conProblema.length > 0 && <span className="mal">{conProblema.length} por revisar</span>}
                {repetidas > 0 && <span className="mal">{repetidas} repetidos (se queda el último)</span>}
                {motivosFaltantes.length > 0 && <button className="btn btn-outline btn-sm" onClick={crearMotivos}>Crear motivos: {motivosFaltantes.join(', ')}</button>}
              </div>
              {tipo === 'checadas' && <p className="ayuda">Cada franja entra al checador y al registro de jornada como “Importado de Woffu”, con su hora original. Si ese día la persona ya checó en la app a esas horas, se omite. Se puede volver a importar: no se duplica.</p>}
              {tipo === 'saldos' && <p className="ayuda">El saldo de Woffu queda como el punto de partida de cada persona y <b>reemplaza</b> lo asignado a mano en la app para ese motivo. Lo que se pida en la app después de la fecha del export se descuenta de ahí.</p>}

              <div className="tabla-chk-wrap woffu-tabla">
                <table className="tabla-chk">
                  {tipo === 'checadas' ? (
                    <>
                      <thead><tr><th>En el archivo</th><th>Persona en la app</th><th>Día</th><th>Entrada</th><th>Salida</th></tr></thead>
                      <tbody>
                        {filas.slice(0, 400).map(f => (
                          <tr key={`${f.i}-${f.entrada}`} className={f.problemas.length ? 'con-problema' : ''}>
                            <td><div>{f.nombre || '—'}</div>{f.email && <div className="sub">{f.email}</div>}</td>
                            <td>
                              <select className={f.persona ? '' : 'falta'} value={f.persona || ''} onChange={e => setManual(m => ({ ...m, [f.i]: { ...m[f.i], persona: e.target.value || null } }))}>
                                <option value="">— Elegir —</option>
                                {personas.map(p => <option key={p.email} value={p.email}>{p.nombre}</option>)}
                              </select>
                            </td>
                            <td>{f.fecha || <span className="falta-txt">sin fecha</span>}</td>
                            <td>{f.entrada || <span className="falta-txt">sin hora</span>}</td>
                            <td>{f.salida || (f.problemas.includes('horas') ? <span className="falta-txt">antes de la entrada</span> : <span className="sub">sin salida</span>)}</td>
                          </tr>
                        ))}
                        {filas.length > 400 && <tr><td colSpan={5} className="sub">…y {filas.length - 400} más (se importan todas)</td></tr>}
                      </tbody>
                    </>
                  ) : <>
                  <thead><tr>
                    <th>En el archivo</th><th>Persona en la app</th>{tipo !== 'ingresos' && <th>Motivo</th>}
                    {tipo === 'saldos' && <><th className="num">Disponibles</th><th className="num">Ya pedidos en la app</th></>}
                    {tipo === 'solicitudes' && <><th>Fechas</th><th className="num">Días</th><th>Estado</th></>}
                    <th>Ingreso</th>
                  </tr></thead>
                  <tbody>
                    {filas.map(f => (
                      <tr key={f.i} className={f.problemas.length ? 'con-problema' : ''}>
                        <td><div>{f.nombre || '—'}</div>{f.email && <div className="sub">{f.email}</div>}</td>
                        <td>
                          <select className={f.persona ? '' : 'falta'} value={f.persona || ''} onChange={e => setManual(m => ({ ...m, [f.i]: { ...m[f.i], persona: e.target.value || null } }))}>
                            <option value="">— Elegir —</option>
                            {personas.map(p => <option key={p.email} value={p.email}>{p.nombre}</option>)}
                          </select>
                        </td>
                        {tipo !== 'ingresos' && (
                          <td>
                            <select className={f.motivo ? '' : 'falta'} value={f.motivo || ''} onChange={e => setManual(m => ({ ...m, [f.i]: { ...m[f.i], motivo: +e.target.value || null } }))}>
                              <option value="">{f.motivoTexto ? `“${f.motivoTexto}” — elegir` : '— Elegir —'}</option>
                              {motivos.map(m => <option key={m.id} value={m.id}>{m.nombre}</option>)}
                            </select>
                          </td>
                        )}
                        {tipo === 'saldos' && <>
                          <td className="num"><b>{disponiblesDe(f) == null ? <span className="falta-txt">sin saldo</span> : textoDias(disponiblesDe(f))}</b>{f.disponibles == null && f.asignados != null && <div className="sub">{f.asignados} − {f.disfrutados || 0}{f.pendientes ? ` − ${f.pendientes}` : ''}</div>}</td>
                          <td className="num">{f.persona && yaEnApp(f.persona, f.motivo) ? <span className="neg-txt" title="Solicitudes hechas en la app: se restan del saldo de Woffu">−{yaEnApp(f.persona, f.motivo)}</span> : ''}</td>
                        </>}
                        {tipo === 'solicitudes' && <>
                          <td style={{ whiteSpace: 'nowrap' }}>{f.inicio ? (f.inicio === f.fin ? f.inicio : `${f.inicio} → ${f.fin}`) : <span className="falta-txt">sin fecha</span>}</td>
                          <td className="num">{f.dias ?? <span className="sub">se calcula</span>}</td>
                          <td>{ESTADO_TXT[f.estado]}</td>
                        </>}
                        <td style={{ whiteSpace: 'nowrap' }}>{f.ingreso || ''}</td>
                      </tr>
                    ))}
                  </tbody>
                  </>}
                </table>
              </div>
              {tipo === 'saldos' && listas.some(f => f.persona && yaEnApp(f.persona, f.motivo)) && (
                <p className="ayuda">⚠ “Ya pedidos en la app” son solicitudes hechas aquí: se restan del saldo de Woffu. Si esas mismas ya estaban en Woffu, cancélalas en la app para no contarlas doble.</p>
              )}
            </>
          )}
        </div>
        <footer>
          {resultado ? <button className="btn btn-primary btn-sm" onClick={onCerrar}>Cerrar</button> : <>
            <button className="btn btn-outline btn-sm" onClick={onCerrar} disabled={guardando}>Cancelar</button>
            {archivo && <button className="btn btn-primary btn-sm" onClick={importar} disabled={guardando || !listas.length}>{guardando ? 'Importando…' : `Importar ${listas.length}`}</button>}
          </>}
        </footer>
      </div>
    </div>
  )
}
