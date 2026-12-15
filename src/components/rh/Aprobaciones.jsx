import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { toast } from '../Toast'
import { diaIso, hhmm, textoDiaLargo, fechaHora } from '../../lib/checador'
import { saldo, textoDias, cargarAusencias, apruebo, jefeDe, hayJefes } from '../../lib/ausencias'
import { ChipMotivo, Periodo, BotonComprobante, ListaSolicitudes } from './Ausencias'

/** Una solicitud pendiente con sus botones de aprobar y rechazar. Si el motivo pide comprobante, hay que revisarlo para aprobar. */
export function PorAprobar({ a, persona, motivo, s, alResolver, propia }) {
  const [rechazando, setRechazando] = useState(false)
  const [comentario, setComentario] = useState('')
  const [revisado, setRevisado] = useState(false)
  const [ocupado, setOcupado] = useState(false)
  const pideDoc = !!motivo?.requiere_documento
  const sinDoc = pideDoc && !a.documento
  async function resolver(aprobar) {
    setOcupado(true)
    const args = { p_id: a.id, p_aprobar: aprobar, p_comentario: comentario }
    if (pideDoc) args.p_documento_revisado = revisado
    const { error } = await supabase.rpc('resolver_ausencia', args)
    setOcupado(false)
    if (error) { toast(error.message, true); return }
    toast(aprobar ? 'Solicitud aprobada ✓' : 'Solicitud rechazada')
    window.dispatchEvent(new Event('bea:avisos'))
    alResolver()
  }
  return (
    <div className="por-aprobar">
      <div className="info">
        <div className="persona">{persona}</div>
        <div className="linea"><ChipMotivo m={motivo} /> <b>{textoDias(a.dias)}</b> · <Periodo a={a} />{+a.dias_sin_goce > 0 && <span className="chip-sin-goce">{textoDias(a.dias_sin_goce)} sin goce de sueldo</span>}</div>
        {a.observaciones && <div className="obs">“{a.observaciones}”</div>}
        {s && <div className={`saldo-linea ${s.disponibles < 0 ? 'neg' : ''}`}>Saldo de {motivo.nombre}: {textoDias(s.disponibles)} disponibles (ya contando esta)</div>}
        {a.documento && <BotonComprobante ruta={a.documento} />}
        {sinDoc && <div className="aviso-doc">⚠ Este motivo pide {motivo.documento_tipo || 'comprobante'} y la solicitud no lo trae (se pidió antes del cambio). Recházala pidiendo que la vuelva a mandar con el documento.</div>}
      </div>
      {propia ? <div className="sub">Tu solicitud: la aprueba tu jefe directo</div> : !rechazando ? (
        <div className="acciones">
          {pideDoc && a.documento && (
            <label className="chk revisado-doc"><input type="checkbox" checked={revisado} onChange={e => setRevisado(e.target.checked)} /> Revisé el comprobante</label>
          )}
          <button className="btn btn-outline btn-sm" onClick={() => setRechazando(true)} disabled={ocupado}>Rechazar</button>
          <button className="btn btn-primary btn-sm" onClick={() => resolver(true)} disabled={ocupado || sinDoc || (pideDoc && !revisado)}
            title={pideDoc && !revisado ? 'Abre el comprobante y marca que lo revisaste' : undefined}>Aprobar</button>
        </div>
      ) : (
        <div className="rechazo">
          <textarea rows={2} maxLength={300} placeholder="Motivo del rechazo (obligatorio)" value={comentario} onChange={e => setComentario(e.target.value)} autoFocus />
          <div className="acciones">
            <button className="btn btn-outline btn-sm" onClick={() => setRechazando(false)}>Volver</button>
            <button className="btn btn-sm rojo" onClick={() => resolver(false)} disabled={ocupado || !comentario.trim()}>Rechazar solicitud</button>
          </div>
        </div>
      )}
    </div>
  )
}

const textoFranjas = fs => (fs?.length ? fs.map(f => `${hhmm(f.entrada)}–${f.salida ? hhmm(f.salida) : '…'}`).join(', ') : 'sin franjas')

/** Corrección de checadas pedida por alguien del equipo: aprobar la aplica; lo original queda en el registro. */
function CorreccionPorAprobar({ c, persona, alResolver }) {
  const [rechazando, setRechazando] = useState(false)
  const [comentario, setComentario] = useState('')
  const [ocupado, setOcupado] = useState(false)
  async function resolver(aprobar) {
    setOcupado(true)
    const { error } = await supabase.rpc('resolver_correccion', { p_id: c.id, p_aprobar: aprobar, p_comentario: comentario })
    setOcupado(false)
    if (error) { toast(error.message, true); return }
    toast(aprobar ? 'Corrección aprobada ✓ Ya se aplicó' : 'Corrección rechazada')
    window.dispatchEvent(new Event('bea:avisos'))
    alResolver()
  }
  return (
    <div className="por-aprobar correccion">
      <div className="info">
        <div className="persona">{persona}</div>
        <div className="linea"><span className="chip-motivo"><span className="pt" style={{ background: '#0EA5E9' }} />Corrección de checadas</span> <b>{textoDiaLargo(c.fecha)}</b></div>
        <div className="cambio-corr"><span>Checó:</span> {textoFranjas(c.antes)}</div>
        <div className="cambio-corr"><span>Pide:</span> <b>{textoFranjas(c.tramos)}</b></div>
        <div className="obs">“{c.motivo}” · {fechaHora(c.solicitado_en)}</div>
      </div>
      {!rechazando ? (
        <div className="acciones">
          <button className="btn btn-outline btn-sm" onClick={() => setRechazando(true)} disabled={ocupado}>Rechazar</button>
          <button className="btn btn-primary btn-sm" onClick={() => resolver(true)} disabled={ocupado}>Aprobar</button>
        </div>
      ) : (
        <div className="rechazo">
          <textarea rows={2} maxLength={300} placeholder="Motivo del rechazo (obligatorio)" value={comentario} onChange={e => setComentario(e.target.value)} autoFocus />
          <div className="acciones">
            <button className="btn btn-outline btn-sm" onClick={() => setRechazando(false)}>Volver</button>
            <button className="btn btn-sm rojo" onClick={() => resolver(false)} disabled={ocupado || !comentario.trim()}>Rechazar corrección</button>
          </div>
        </div>
      )}
    </div>
  )
}

/** Correcciones de checadas pendientes que se pueden ver (si la migración LFT no está, ninguna). */
export async function cargarCorreccionesPendientes() {
  const { data, error } = await supabase.from('checadas_correcciones').select('*').eq('estado', 'pendiente').order('fecha')
  return error ? [] : data || []
}

/**
 * Solicitudes por aprobar: las que me tocan como jefe directo (o como RH, si la persona no tiene jefe).
 * A RH además le muestra las que están en curso con sus jefes, solo para que esté al tanto.
 * datos: { ausencias, asignaciones } ya cargados (RH); si no se pasa, se cargan aquí (jefe).
 */
export default function Aprobaciones({ yo, motivos, nombres, gente, admin, datos: datosRH = null, alCambiar }) {
  const [propios, setPropios] = useState(null)
  const [correcciones, setCorrecciones] = useState([])
  const motivosPorId = useMemo(() => Object.fromEntries(motivos.map(m => [m.id, m])), [motivos])
  const hoy = diaIso()

  async function cargar() {
    window.dispatchEvent(new Event('bea:avisos'))
    cargarCorreccionesPendientes().then(setCorrecciones)
    if (datosRH) { alCambiar?.(); return }
    try { setPropios(await cargarAusencias()) } catch (e) { toast('No se pudo cargar: ' + e.message, true); setPropios({ ausencias: [], asignaciones: [] }) }
  }
  useEffect(() => { if (!datosRH) cargar(); else cargarCorreccionesPendientes().then(setCorrecciones) }, [datosRH])

  const datos = datosRH || propios
  if (!datos) return <div className="vacio-chk">Cargando…</div>
  const pendientes = datos.ausencias.filter(a => a.estado === 'pendiente').sort((x, y) => x.inicio.localeCompare(y.inicio))
  const mias = pendientes.filter(a => apruebo(yo, a.email, gente, admin))
  const corrMias = correcciones.filter(c => apruebo(yo, c.email, gente, admin))
  const corrEnCurso = admin && hayJefes(gente) ? correcciones.filter(c => c.email !== yo && !apruebo(yo, c.email, gente, admin)) : []
  const enCurso = admin && hayJefes(gente) ? pendientes.filter(a => a.email !== yo && !apruebo(yo, a.email, gente, admin)) : []
  const equipo = new Set(gente.filter(g => g.jefe_email === yo).map(g => g.email))
  const visibles = a => admin || equipo.has(a.email)
  const fuera = datos.ausencias.filter(a => a.estado === 'aprobada' && a.inicio <= hoy && a.fin >= hoy && visibles(a))
  const proximas = datos.ausencias.filter(a => a.estado === 'aprobada' && a.inicio > hoy && equipo.has(a.email)).sort((x, y) => x.inicio.localeCompare(y.inicio))

  return (
    <>
      {fuera.length > 0 && <div className="fuera-hoy">Hoy están ausentes: {fuera.map(a => <span key={a.id} className="persona-chip">{nombres[a.email] || a.email} · {motivosPorId[a.motivo_id]?.nombre}</span>)}</div>}
      <div className="section-header"><span className="section-title">Te toca aprobar</span></div>
      {corrMias.map(c => <CorreccionPorAprobar key={'c' + c.id} c={c} persona={nombres[c.email] || c.email} alResolver={cargar} />)}
      {mias.length === 0 && corrMias.length === 0 ? <div className="vacio-chk">No tienes solicitudes por aprobar. 🎉</div> : mias.map(a => {
        const m = motivosPorId[a.motivo_id]
        const s = m?.con_saldo ? saldo(m.id, datos.asignaciones.filter(x => x.email === a.email), datos.ausencias.filter(x => x.email === a.email)) : null
        return <PorAprobar key={a.id} a={a} persona={nombres[a.email] || a.email} motivo={m} s={s} alResolver={cargar} propia={a.email === yo} />
      })}

      {corrEnCurso.length > 0 && (
        <div className="fuera-hoy" style={{ marginTop: 12 }}>Correcciones de checadas en curso con sus jefes: {corrEnCurso.map(c => <span key={c.id} className="persona-chip">{nombres[c.email] || c.email} · {c.fecha.slice(5).split('-').reverse().join('/')} · la aprueba {jefeDe(c.email, gente)?.nombre || 'RH'}</span>)}</div>
      )}
      {enCurso.length > 0 && (
        <>
          <div className="section-header" style={{ marginTop: 18 }}><span className="section-title">En curso con sus jefes</span><span className="sub"> · solo para que estés al tanto</span></div>
          <ul className="lista-rh">
            {enCurso.map(a => {
              const j = jefeDe(a.email, gente)
              return (
                <li key={a.id} className="pendiente">
                  <div className="izq">
                    <div className="persona">{nombres[a.email] || a.email}</div>
                    <div className="linea"><ChipMotivo m={motivosPorId[a.motivo_id]} /><span className="dias">{textoDias(a.dias)}</span></div>
                    <div className="fechas"><Periodo a={a} /></div>
                    {a.documento && <BotonComprobante ruta={a.documento} />}
                  </div>
                  <div className="der"><span className="sub">La aprueba {j ? j.nombre : 'RH'}</span></div>
                </li>
              )
            })}
          </ul>
        </>
      )}

      {!admin && proximas.length > 0 && (
        <>
          <div className="section-header" style={{ marginTop: 18 }}><span className="section-title">Próximas ausencias de tu equipo</span></div>
          <ListaSolicitudes lista={proximas} motivosPorId={motivosPorId} nombres={nombres} mostrarPersona />
        </>
      )}
    </>
  )
}
