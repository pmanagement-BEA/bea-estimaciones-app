import { useState, useEffect } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../hooks/useAuth'
import { toast } from '../components/Toast'
import MatrizAccesos from '../components/MatrizAccesos'
import {
  AREAS_DIRECTORIO, ROLES_APP, fetchDirectorio, normEmail, parseDirectorioPaste,
} from '../lib/directorio'
import {
  asignarContrasenaTemporal, fetchCuentas, generarTemporal, crearCuentasMasivo, mensajeBienvenida, csvCuentas,
} from '../lib/accesos'

const EMPTY = { email: '', nombre: '', area: '', puesto: '', rol_app: 'colaborador', activo: true }

export default function Directorio() {
  const { profile } = useAuth()
  const isCoord = profile?.role === 'coordinador'
  const [rows, setRows] = useState([])
  const [available, setAvailable] = useState(true)
  const [loading, setLoading] = useState(true)
  const [filter, setFilter] = useState('')
  const [areaFilter, setAreaFilter] = useState('Todas')
  const [nuevo, setNuevo] = useState(EMPTY)
  const [paste, setPaste] = useState('')
  const [preview, setPreview] = useState(null)
  const [cuentas, setCuentas] = useState({})
  // Contraseñas temporales asignadas una por una: { [email]: { valor, lista } }.
  // Se quedan todas visibles hasta que el coordinador da "Listo" o sale de la pantalla.
  const [claves, setClaves] = useState({})
  const [masivo, setMasivo] = useState(null) // { hechos, total, resultados }
  const [rh, setRh] = useState(false)
  const [verAccesos, setVerAccesos] = useState(false)
  useEffect(() => { supabase.rpc('es_admin_checador').then(({ data }) => setRh(!!data)) }, [])

  useEffect(() => { load() }, [profile?.role])

  async function load() {
    setLoading(true)
    const res = await fetchDirectorio()
    setAvailable(res.available)
    setRows(res.data)
    if (profile?.role === 'coordinador') setCuentas(await fetchCuentas())
    setLoading(false)
  }

  const ponerClave = (email, cambios) => setClaves(cs => ({ ...cs, [email]: { ...cs[email], ...cambios } }))
  const quitarClave = email => setClaves(({ [email]: _, ...resto }) => resto)

  async function guardarClave(email) {
    const { resultado, error } = await asignarContrasenaTemporal(email, claves[email].valor)
    if (error) { toast('No se pudo: ' + error.message, true); return }
    ponerClave(email, { lista: true })
    toast(resultado === 'creada' ? 'Cuenta creada ✓' : 'Contraseña temporal asignada ✓')
    setCuentas(await fetchCuentas())
  }

  const sinCuenta = rows.filter(r => r.activo && !cuentas[r.email]?.tiene_cuenta)

  async function crearTodas() {
    if (!sinCuenta.length) return
    if (!window.confirm(`Se crearán ${sinCuenta.length} cuentas con contraseña temporal. Las contraseñas solo se mostrarán ahora: descárgalas o cópialas antes de salir de esta pantalla. ¿Continuar?`)) return
    setMasivo({ hechos: 0, total: sinCuenta.length, resultados: null })
    const resultados = await crearCuentasMasivo(
      sinCuenta.map(r => ({ nombre: r.nombre, email: r.email, area: r.area })),
      (hechos, total) => setMasivo(m => ({ ...m, hechos, total })))
    setMasivo({ hechos: resultados.length, total: resultados.length, resultados })
    const ok = resultados.filter(r => r.ok).length
    toast(`${ok} cuentas creadas${ok < resultados.length ? ` · ${resultados.length - ok} con aviso` : ''} ✓`)
    setCuentas(await fetchCuentas())
  }

  function descargarCsv() {
    const blob = new Blob([csvCuentas(masivo.resultados)], { type: 'text/csv;charset=utf-8' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `cuentas-bea-${new Date().toISOString().slice(0, 10)}.csv`
    a.click()
    URL.revokeObjectURL(a.href)
  }

  async function copiar(texto, que) {
    try { await navigator.clipboard.writeText(texto); toast(`${que} copiado ✓`) } catch { toast('No se pudo copiar', true) }
  }

  async function saveRow(row) {
    const payload = { ...row, email: normEmail(row.email), area: row.area || null }
    const { error } = await supabase.from('directorio').upsert(payload)
    if (error) { toast('No se pudo guardar: ' + error.message, true); return false }
    return true
  }

  // Jefe directo: lo asignan coordinadores y RH (por función, porque RH no edita el resto del Directorio)
  async function asignarJefe(email, jefe) {
    const antes = rows
    setRows(prev => prev.map(r => r.email === email ? { ...r, jefe_email: jefe || null } : r))
    const { error } = await supabase.rpc('asignar_jefe', { p_email: email, p_jefe: jefe || null })
    if (error) { setRows(antes); toast('No se pudo asignar el jefe: ' + error.message, true); return }
    toast('Jefe directo guardado ✓')
  }

  async function updateField(email, field, value) {
    const row = rows.find(r => r.email === email)
    if (!row) return
    const updated = { ...row, [field]: value }
    setRows(prev => prev.map(r => r.email === email ? updated : r))
    if (await saveRow(updated)) toast('Guardado ✓')
  }

  async function addOne() {
    if (!normEmail(nuevo.email).includes('@')) { toast('Escribe un correo válido', true); return }
    if (!nuevo.nombre.trim()) { toast('Escribe el nombre', true); return }
    if (await saveRow(nuevo)) {
      toast('Colaborador agregado ✓')
      setNuevo(EMPTY)
      load()
    }
  }

  async function importPreview() {
    if (!preview?.rows.length) return
    const { error } = await supabase.from('directorio').upsert(preview.rows)
    if (error) { toast('Error al importar: ' + error.message, true); return }
    toast(`${preview.rows.length} colaboradores cargados ✓`)
    setPaste(''); setPreview(null)
    load()
  }

  if (loading) return <div className="main"><div className="spinner" /></div>

  if (!available) {
    return (
      <div className="main">
        <h1 className="page-title">Directorio <span className="accent">BEA</span></h1>
        <div className="card" style={{ marginTop: 16 }}>
          Falta correr <code>supabase/migration_2026_11_directorio.sql</code> en Supabase para activar el directorio.
        </div>
      </div>
    )
  }

  const conJefe = rows.some(r => 'jefe_email' in r)
  const conHD = rows.some(r => 'atiende_helpdesk' in r)
  const q = filter.trim().toLowerCase()
  const visible = rows.filter(r =>
    (areaFilter === 'Todas' || (r.area || 'Sin área') === areaFilter) &&
    (!q || r.nombre.toLowerCase().includes(q) || r.email.includes(q) || (r.puesto || '').toLowerCase().includes(q)))
  const countBy = a => rows.filter(r => r.activo && r.area === a).length

  return (
    <div className="main">
      <div className="page-header">
        <div>
          <h1 className="page-title">Directorio <span className="accent">BEA</span></h1>
          <div className="page-subtitle">
            {rows.filter(r => r.activo).length} colaboradores activos ·{' '}
            {AREAS_DIRECTORIO.map(a => `${a}: ${countBy(a)}`).join(' · ')}
          </div>
        </div>
        {(isCoord || rh) && (
          <button className={`btn ${verAccesos ? 'btn-primary' : 'btn-outline'}`} onClick={() => setVerAccesos(v => !v)}>🔐 Accesos a secciones</button>
        )}
      </div>
      {verAccesos && (isCoord || rh) && <div className="mb-md"><MatrizAccesos /></div>}

      {isCoord && (
        <div className="card mb-md">
          <div className="section-header">
            <div className="section-title">Cuentas de la app</div>
            {!masivo?.resultados && (
              <button className="btn btn-primary" disabled={!sinCuenta.length || (masivo && !masivo.resultados)} onClick={crearTodas}>
                {masivo && !masivo.resultados ? `Creando ${masivo.hechos} de ${masivo.total}…`
                  : sinCuenta.length ? `🔑 Crear cuentas para todos (${sinCuenta.length})` : 'Todos tienen cuenta ✓'}
              </button>
            )}
          </div>
          {!masivo?.resultados ? (
            <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
              {sinCuenta.length
                ? `${sinCuenta.length} colaboradores activos aún no tienen cuenta. Se crean con una contraseña temporal; al entrar, cada quien crea la suya.`
                : 'Todos los colaboradores activos tienen cuenta.'}
            </div>
          ) : (
            <>
              <div style={{ fontSize: 12, background: 'var(--warning-soft, #FFF8E6)', padding: '8px 12px', borderRadius: 'var(--radius)', marginBottom: 10 }}>
                ⚠ Estas contraseñas temporales <strong>solo se muestran ahora</strong>. Descárgalas o copia el mensaje de cada quien antes de salir.
                Si alguien la pierde, usa <strong>Restablecer</strong> en su renglón.
              </div>
              <div className="flex" style={{ gap: 8, marginBottom: 10 }}>
                <button className="btn btn-primary btn-sm" onClick={descargarCsv}>⬇ Descargar CSV</button>
                <button className="btn btn-outline btn-sm" onClick={() => copiar(masivo.resultados.filter(r => r.ok).map(mensajeBienvenida).join('\n\n———\n\n'), 'Todos los mensajes')}>Copiar todos los mensajes</button>
                <button className="btn btn-outline btn-sm" onClick={() => { if (window.confirm('¿Ya guardaste las contraseñas? Al cerrar ya no se podrán ver.')) setMasivo(null) }}>Cerrar</button>
              </div>
              <div className="table-wrap">
                <table>
                  <thead><tr><th>Nombre</th><th>Correo</th><th>Contraseña temporal</th><th>Resultado</th><th></th></tr></thead>
                  <tbody>
                    {masivo.resultados.map(r => (
                      <tr key={r.email}>
                        <td>{r.nombre}</td>
                        <td style={{ fontSize: 12 }}>{r.email}</td>
                        <td style={{ fontFamily: 'monospace' }}>{r.clave || '—'}</td>
                        <td style={{ fontSize: 12, color: r.ok ? 'var(--green-dark)' : 'var(--danger)' }}>{r.ok ? 'Creada' : r.error}</td>
                        <td>{r.ok && <button className="btn btn-sm btn-outline" onClick={() => copiar(mensajeBienvenida(r), 'Mensaje')}>Copiar mensaje</button>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      )}

      {isCoord && (
        <div className="grid grid-2 mb-md" style={{ gap: 16 }}>
          <div className="card">
            <div className="section-header"><div className="section-title">Agregar colaborador</div></div>
            <div className="grid grid-2" style={{ gap: 10 }}>
              <div className="field"><label>Nombre</label>
                <input value={nuevo.nombre} onChange={e => setNuevo({ ...nuevo, nombre: e.target.value })} /></div>
              <div className="field"><label>Correo</label>
                <input type="email" value={nuevo.email} placeholder="nombre@bioconstruccion.com.mx"
                  onChange={e => setNuevo({ ...nuevo, email: e.target.value })} /></div>
              <div className="field"><label>Área</label>
                <select value={nuevo.area} onChange={e => setNuevo({ ...nuevo, area: e.target.value })}>
                  <option value="">— Seleccionar —</option>
                  {AREAS_DIRECTORIO.map(a => <option key={a}>{a}</option>)}
                </select></div>
              <div className="field"><label>Puesto</label>
                <input value={nuevo.puesto} onChange={e => setNuevo({ ...nuevo, puesto: e.target.value })} /></div>
              <div className="field" style={{ gridColumn: '1 / -1' }}><label>Permisos en la app</label>
                <select value={nuevo.rol_app} onChange={e => setNuevo({ ...nuevo, rol_app: e.target.value })}>
                  {ROLES_APP.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </select></div>
            </div>
            <button className="btn btn-primary" style={{ marginTop: 12 }} onClick={addOne}>+ Agregar</button>
          </div>

          <div className="card">
            <div className="section-header"><div className="section-title">Cargar varios desde Excel</div></div>
            <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 8 }}>
              Copia las columnas <strong>Nombre · Correo · Área · Puesto · Rol</strong> de Excel o Sheets y pégalas aquí.
              Si el correo ya existe, se actualiza.
            </div>
            <textarea rows={6} value={paste} style={{ width: '100%', fontFamily: 'monospace', fontSize: 12 }}
              placeholder={'Ana Pérez\tapérez@bioconstruccion.com.mx\tCommissioning\tLíder Cx\tcolaborador'}
              onChange={e => { setPaste(e.target.value); setPreview(e.target.value.trim() ? parseDirectorioPaste(e.target.value) : null) }} />
            {preview && (
              <div style={{ fontSize: 12, marginTop: 8 }}>
                {preview.rows.length} filas listas
                {preview.errors.length > 0 && <span style={{ color: 'var(--danger)' }}> · {preview.errors.join(' · ')}</span>}
                {preview.rows.some(r => !r.area) && <span style={{ color: '#B7791F' }}> · algunas filas sin área reconocida</span>}
              </div>
            )}
            <button className="btn btn-primary" style={{ marginTop: 10 }} disabled={!preview?.rows.length} onClick={importPreview}>
              Importar {preview?.rows.length || ''}
            </button>
          </div>
        </div>
      )}

      <div className="card">
        <div className="flex" style={{ gap: 10, marginBottom: 12, flexWrap: 'wrap' }}>
          <input placeholder="Buscar nombre, correo o puesto…" value={filter} onChange={e => setFilter(e.target.value)} style={{ flex: 1, minWidth: 200 }} />
          <select value={areaFilter} onChange={e => setAreaFilter(e.target.value)}>
            {['Todas', ...AREAS_DIRECTORIO, 'Sin área'].map(a => <option key={a}>{a}</option>)}
          </select>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Nombre</th><th>Correo</th><th>Área</th><th>Puesto</th>{conJefe && <th title="Aprueba sus vacaciones y permisos">Jefe directo</th>}{conHD && isCoord && <th title="Categorías del Help Desk que atiende">Help Desk</th>}<th>Permisos</th><th className="center">Activo</th>{isCoord && <th>Cuenta</th>}
              </tr>
            </thead>
            <tbody>
              {visible.length === 0 ? (
                 <tr><td colSpan={(isCoord ? 7 : 6) + (conJefe ? 1 : 0) + (conHD && isCoord ? 1 : 0)} style={{ textAlign: 'center', color: 'var(--text-muted)', padding: 14 }}>
                  {rows.length === 0 ? 'El directorio está vacío.' : 'Sin resultados'}
                </td></tr>
              ) : visible.map(r => (
                <tr key={r.email} style={{ opacity: r.activo ? 1 : .5 }}>
                  <td>{isCoord
                    ? <input value={r.nombre} onChange={e => setRows(prev => prev.map(x => x.email === r.email ? { ...x, nombre: e.target.value } : x))}
                        onBlur={e => updateField(r.email, 'nombre', e.target.value)} />
                    : r.nombre}</td>
                  <td style={{ fontSize: 12 }}>{r.email}</td>
                  <td>{isCoord
                    ? <select value={r.area || ''} onChange={e => updateField(r.email, 'area', e.target.value || null)}>
                        <option value="">—</option>
                        {AREAS_DIRECTORIO.map(a => <option key={a}>{a}</option>)}
                      </select>
                    : (r.area || '—')}</td>
                  <td>{isCoord
                    ? <input value={r.puesto || ''} onChange={e => setRows(prev => prev.map(x => x.email === r.email ? { ...x, puesto: e.target.value } : x))}
                        onBlur={e => updateField(r.email, 'puesto', e.target.value)} />
                    : r.puesto}</td>
                  {conJefe && <td>{isCoord || rh
                    ? <select value={r.jefe_email || ''} onChange={e => asignarJefe(r.email, e.target.value)} aria-label={`Jefe directo de ${r.nombre}`}>
                        <option value="">— Sin jefe (aprueba RH) —</option>
                        {rows.filter(j => j.activo && j.email !== r.email).map(j => <option key={j.email} value={j.email}>{j.nombre}</option>)}
                      </select>
                    : (rows.find(j => j.email === r.jefe_email)?.nombre || '—')}</td>}
                  {conHD && isCoord && <td className="hd-dir">{['BEApp', 'RH', 'Administración', 'Otro'].map(c => {
                    const on = (r.atiende_helpdesk || []).includes(c)
                    return <button key={c} type="button" className={on ? 'on' : ''} title={`${on ? 'Quitar' : 'Atiende'} ${c}`}
                      onClick={() => updateField(r.email, 'atiende_helpdesk', on ? r.atiende_helpdesk.filter(x => x !== c) : [...(r.atiende_helpdesk || []), c])}>{c === 'Administración' ? 'Adm' : c}</button>
                  })}</td>}
                  <td>{isCoord
                    ? <select value={r.rol_app} onChange={e => updateField(r.email, 'rol_app', e.target.value)}>
                        {ROLES_APP.map(([v]) => <option key={v} value={v}>{v}</option>)}
                      </select>
                    : r.rol_app}</td>
                  <td className="center">
                    <input type="checkbox" checked={r.activo} disabled={!isCoord}
                      onChange={e => updateField(r.email, 'activo', e.target.checked)} />
                  </td>
                  {isCoord && (() => {
                    const c = cuentas[r.email]
                    const clave = claves[r.email]
                    if (clave) return (
                      <td style={{ minWidth: 230 }}>
                        {clave.lista ? (
                          <div style={{ fontSize: 12 }}>
                            Dale esta contraseña temporal a {r.nombre.split(' ')[0]}:<br />
                            <strong style={{ fontFamily: 'monospace', fontSize: 14 }}>{clave.valor}</strong><br />
                            <span style={{ color: 'var(--text-muted)' }}>Al entrar, la app le pedirá crear la suya.</span>{' '}
                            <a onClick={() => copiar(mensajeBienvenida({ nombre: r.nombre, email: r.email, clave: clave.valor }), 'Mensaje')} style={{ cursor: 'pointer' }}>Copiar mensaje</a>{' · '}
                            <a onClick={() => { if (window.confirm('¿Ya guardaste o mandaste esta contraseña? Al quitarla ya no se podrá ver.')) quitarClave(r.email) }} style={{ cursor: 'pointer' }}>Listo</a>
                          </div>
                        ) : (
                          <div style={{ display: 'flex', gap: 4 }}>
                            <input value={clave.valor} onChange={e => ponerClave(r.email, { valor: e.target.value })} style={{ fontFamily: 'monospace', width: 130 }} />
                            <button className="btn btn-sm btn-primary" onClick={() => guardarClave(r.email)}>Asignar</button>
                            <button className="btn btn-sm btn-outline" onClick={() => quitarClave(r.email)}>✕</button>
                          </div>
                        )}
                      </td>
                    )
                    return (
                      <td style={{ fontSize: 11, whiteSpace: 'nowrap' }}>
                        {!c?.tiene_cuenta ? <span style={{ color: 'var(--text-muted)' }}>Sin cuenta</span>
                          : c.debe_cambiar ? <span style={{ color: 'var(--warning)' }}>Temporal pendiente</span>
                          : <span style={{ color: 'var(--green-dark)' }}>Activa{c.ultimo_acceso ? ` · ${new Date(c.ultimo_acceso).toLocaleDateString('es-MX')}` : ''}</span>}{' '}
                        {r.activo && <button className="btn btn-sm btn-outline" style={{ marginLeft: 6 }} onClick={() => ponerClave(r.email, { valor: generarTemporal(), lista: false })}>
                          🔑 {c?.tiene_cuenta ? 'Restablecer' : 'Crear cuenta'}
                        </button>}
                      </td>
                    )
                  })()}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}
