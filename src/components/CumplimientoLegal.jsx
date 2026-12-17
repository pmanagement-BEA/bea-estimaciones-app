import { useEffect, useMemo, useState } from 'react'
import { toast } from './Toast'
import {
  CLAVES_EMPRESA, cargarEmpresa, guardarEmpresa, cargarCurps, guardarCurp, CURP_OK, cargarAvisos, guardarAviso, publicarAviso,
  cargarConstancias, registrarConstancia, quitarConstancia, cargarPendientes, guardarPendiente, ESTADOS_PENDIENTE,
} from '../lib/rh'
import { diaIso } from '../lib/checador'

const lower = s => String(s || '').toLowerCase()

/** Pendientes legales de RH con su estado. */
function Pendientes({ yo }) {
  const [lista, setLista] = useState(undefined)
  const cargar = () => cargarPendientes().then(setLista)
  useEffect(() => { cargar() }, [])
  if (lista === undefined) return <div className="spinner" />
  if (lista === null) return <div className="card">Falta correr <code>supabase/migration_2026_12_rh_legal.sql</code>.</div>
  const listos = lista.filter(p => p.estado === 'listo').length
  async function cambiar(p, cambios) { try { await guardarPendiente(p.clave, cambios, yo); cargar() } catch (e) { toast(e.message, true) } }
  return (
    <section className="card legal-sec">
      <div className="flex-between"><div className="section-title">Pendientes legales del registro de jornada</div><span className={listos === lista.length ? 'ok' : 'muted'} style={{ fontSize: 13 }}>{listos} de {lista.length} listos</span></div>
      <div className="table-wrap" style={{ marginTop: 8 }}>
        <table className="cump-tabla">
          <thead><tr><th>Pendiente</th><th>Estado</th><th>Nota</th></tr></thead>
          <tbody>{lista.map(p => (
            <tr key={p.clave}>
              <td><b>{p.titulo}</b><div className="muted" style={{ fontSize: 12 }}>{p.detalle}</div></td>
              <td><select value={p.estado} onChange={e => cambiar(p, { estado: e.target.value })} className={`estado-legal ${p.estado}`}>{ESTADOS_PENDIENTE.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></td>
              <td><input className="campo-mini" defaultValue={p.nota} placeholder="Nota" onBlur={e => e.target.value !== p.nota && cambiar(p, { nota: e.target.value })} /></td>
            </tr>
          ))}</tbody>
        </table>
      </div>
    </section>
  )
}

/** Razón social, RFC y registro patronal: van en cada registro y en el expediente para la autoridad. */
function DatosPatron() {
  const [datos, setDatos] = useState(null)
  useEffect(() => { cargarEmpresa().then(setDatos) }, [])
  if (!datos) return null
  async function guardar(clave, valor) {
    if (valor === datos[clave]) return
    try { await guardarEmpresa(clave, valor); setDatos(d => ({ ...d, [clave]: valor })); toast('Guardado ✓') } catch (e) { toast(e.message, true) }
  }
  return (
    <section className="card legal-sec">
      <div className="section-title">Datos del patrón</div>
      <p className="muted" style={{ fontSize: 12.5, margin: '6px 0 10px' }}>Las disposiciones de la STPS piden identificar al patrón en el registro: van en el encabezado de cada expediente del Baúl.</p>
      <div className="legal-grid">
        {CLAVES_EMPRESA.map(([k, t]) => (
          <label key={k} className="campo">{t}<input defaultValue={datos[k]} onBlur={e => guardar(k, e.target.value.trim())} placeholder={k === 'empresa_rfc' ? 'ABC123456XY1' : ''} /></label>
        ))}
      </div>
    </section>
  )
}

/** Personal: puesto, CURP, constancia de capacitación y si ya aceptó el aviso de privacidad vigente. */
function Personal({ gente, avisos }) {
  const [curps, setCurps] = useState(undefined)
  const [const_, setConst] = useState({})
  useEffect(() => { cargarCurps().then(setCurps); cargarConstancias().then(c => setConst(c || {})) }, [])
  const vigente = avisos?.avisos.find(a => a.estado === 'publicado')
  const aceptaron = new Set((avisos?.aceptados || []).filter(a => vigente && a.version === vigente.version).map(a => lower(a.email)))
  const activos = gente.filter(g => g.activo !== false).sort((a, b) => (a.nombre || '').localeCompare(b.nombre || '', 'es'))
  if (curps === undefined) return <div className="spinner" />
  async function curp(email, valor) {
    const v = valor.trim().toUpperCase()
    if (v === (curps?.[email] || '')) return
    try { await guardarCurp(email, v); setCurps(c => ({ ...c, [email]: v })); toast('CURP guardada ✓') } catch (e) { toast(e.message, true) }
  }
  async function constancia(email, si) {
    try { if (si) await registrarConstancia(email, diaIso(), ''); else await quitarConstancia(email); cargarConstancias().then(c => setConst(c || {})) } catch (e) { toast(e.message, true) }
  }
  const conCurp = activos.filter(g => CURP_OK.test(curps?.[lower(g.email)] || '')).length
  const capacitados = activos.filter(g => const_[lower(g.email)]).length
  return (
    <section className="card legal-sec">
      <div className="flex-between"><div className="section-title">Personal: CURP, capacitación y aviso</div>
        <span className="muted" style={{ fontSize: 12.5 }}>CURP {conCurp}/{activos.length} · capacitados {capacitados}/{activos.length}{vigente ? ` · aviso v${vigente.version} aceptado ${activos.filter(g => aceptaron.has(lower(g.email))).length}/${activos.length}` : ' · aviso sin publicar'}</span></div>
      <div className="table-wrap" style={{ marginTop: 8 }}>
        <table className="cump-tabla">
          <thead><tr><th>Persona</th><th>Puesto</th><th>CURP</th><th>Capacitación en el registro</th><th>Aviso de privacidad</th></tr></thead>
          <tbody>{activos.map(g => {
            const e = lower(g.email), c = curps?.[e] || '', k = const_[e]
            return (
              <tr key={e}>
                <td>{g.nombre}</td>
                <td className="muted">{g.puesto || '—'}</td>
                <td><input className={`campo-mini curp ${c && !CURP_OK.test(c) ? 'mal' : ''}`} defaultValue={c} maxLength={18} placeholder="18 caracteres" onBlur={ev => curp(e, ev.target.value)} /></td>
                <td><label className="chk" style={{ fontSize: 12.5 }}><input type="checkbox" checked={!!k} onChange={ev => constancia(e, ev.target.checked)} /> {k ? `Sí, ${k.fecha}` : 'Pendiente'}</label></td>
                <td className={vigente ? (aceptaron.has(e) ? 'ok' : 'mal') : 'muted'}>{vigente ? (aceptaron.has(e) ? 'Aceptado' : 'Pendiente') : '—'}</td>
              </tr>
            )
          })}</tbody>
        </table>
      </div>
    </section>
  )
}

/** Aviso de privacidad: editar el borrador, publicarlo y ver quién lo aceptó. */
function AvisoPrivacidadRH({ yo, avisos, alCambiar }) {
  const ultimo = avisos?.avisos[0]
  const [edit, setEdit] = useState(null)
  useEffect(() => { if (ultimo) setEdit({ ...ultimo }) }, [ultimo?.version, ultimo?.editado_en])
  if (!avisos || !edit) return null
  const vigente = avisos.avisos.find(a => a.estado === 'publicado')
  async function guardar() { try { await guardarAviso(edit); toast('Aviso guardado ✓'); alCambiar() } catch (e) { toast(e.message, true) } }
  async function nueva() { setEdit({ version: (ultimo?.version || 0) + 1, titulo: ultimo?.titulo || 'Aviso de privacidad para el personal de BEA', texto: ultimo?.texto || '', estado: 'borrador' }) }
  async function publicar() {
    if (/BORRADOR/i.test(edit.texto) || /\[[^\]]+\]/.test(edit.texto)) { toast('Quita la palabra BORRADOR y llena los datos entre corchetes antes de publicar', true); return }
    if (!window.confirm(`¿Publicar la versión ${edit.version}? Desde ese momento la BEApp se la pide leer y aceptar a todo el personal.`)) return
    try { await guardarAviso(edit); await publicarAviso(edit.version, yo); toast('Aviso publicado ✓'); alCambiar() } catch (e) { toast(e.message, true) }
  }
  const editable = edit.estado !== 'publicado' && edit.estado !== 'retirado'
  return (
    <section className="card legal-sec">
      <div className="flex-between"><div className="section-title">Aviso de privacidad (nueva LFPDPPP 2025)</div>
        <span className="muted" style={{ fontSize: 12.5 }}>{vigente ? `Vigente: versión ${vigente.version}, publicada ${new Date(vigente.publicado_en).toLocaleDateString('es-MX')}` : 'Ninguna versión publicada'}</span></div>
      <p className="muted" style={{ fontSize: 12.5, margin: '6px 0 10px' }}>Las disposiciones de la STPS piden actualizar el aviso de privacidad por el registro de jornada (hora, dispositivo y ubicación opcional). El texto inicial es un borrador: lo revisa el abogado y se publica; luego cada persona lo lee y lo acepta al entrar a la BEApp.</p>
      <div className="legal-grid"><label className="campo">Versión {edit.version} · {edit.estado}<input value={edit.titulo} disabled={!editable} onChange={e => setEdit(x => ({ ...x, titulo: e.target.value }))} /></label></div>
      <textarea className="aviso-texto" rows={14} value={edit.texto} disabled={!editable} onChange={e => setEdit(x => ({ ...x, texto: e.target.value }))} />
      <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 8 }}>
        {editable ? <>
          <button className="btn btn-outline btn-sm" onClick={guardar}>Guardar borrador</button>
          <button className="btn btn-primary btn-sm" onClick={publicar}>Publicar esta versión</button>
        </> : <button className="btn btn-outline btn-sm" onClick={nueva}>Hacer una versión nueva</button>}
      </div>
    </section>
  )
}

/** Qué hacer si no hay internet o luz (disposiciones STPS: mecanismo alterno que se integra al sistema después). */
function ProtocoloFalla() {
  return (
    <section className="card legal-sec">
      <div className="section-title">Protocolo de falla del sistema</div>
      <ol className="protocolo">
        <li>Si no hay internet, luz o la BEApp no responde, cada persona anota su hora de entrada, salida a comer, regreso y salida (en papel o en un mensaje a RH).</li>
        <li>Al regresar el sistema, cada quien abre ese día en Checador y pide la corrección marcando <b>«Fue por falla del sistema»</b>, dentro de los 15 días siguientes.</li>
        <li>Su jefe directo la aprueba. El día queda con la incidencia «Falla del sistema» en el registro y en el expediente.</li>
        <li>Si pasaron más de 15 días, la captura la hace RH directamente desde Presencia, con el motivo.</li>
      </ol>
    </section>
  )
}

/** Cumplimiento legal del registro de jornada: todo lo que toca a RH en un lugar. */
export default function CumplimientoLegal({ yo, gente }) {
  const [avisos, setAvisos] = useState(undefined)
  const cargarAv = () => cargarAvisos().then(setAvisos)
  useEffect(() => { cargarAv() }, [])
  const pers = useMemo(() => gente, [gente])
  return (
    <div className="legal">
      <Pendientes yo={yo} />
      <DatosPatron />
      <Personal gente={pers} avisos={avisos} />
      <AvisoPrivacidadRH yo={yo} avisos={avisos} alCambiar={cargarAv} />
      <ProtocoloFalla />
    </div>
  )
}
