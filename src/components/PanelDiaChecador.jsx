import { useState } from 'react'
import { supabase } from '../lib/supabase'
import { toast } from './Toast'
import { HORARIO, nombreDia, esEvento, diaIso, hhmm, hhmmss, textoDiaLargo, textoHoras, fechaHora, aInstante, sumarDias, abierta, sinSalida, TIPO_EVENTO, ORIGEN_EVENTO, ligaMapa, FALLA_SISTEMA } from '../lib/checador'

const TIPO = { laborable: 'Día laborable', descanso: 'Fin de semana', festivo: 'Día festivo' }
const textoFranjas = fs => (fs?.length ? fs.map(f => `${hhmm(f.entrada)}–${f.salida ? hhmm(f.salida) : '…'}`).join(', ') : 'sin franjas')

const ESTADO_CORR = { pendiente: 'Pendiente de aprobar', aprobada: 'Aprobada', rechazada: 'Rechazada', cancelada: 'Cancelada' }

/**
 * Detalle de un día: horario de referencia, franjas checadas, totales, registro de jornada (no editable) y correcciones.
 * modo 'propio': la persona pide una corrección (la aprueba su jefe directo).
 * modo 'rh': RH corrige directo el día de otra persona, con motivo. Todo queda en el registro.
 * eventos / correcciones: los de este día (vacíos si la migración LFT todavía no está).
 */
export default function PanelDiaChecador({ dia, email, nombre, nombrePorEmail = {}, modo = null, eventos = [], correcciones = [], onCerrar, onGuardado, anterior, siguiente }) {
  const puedeEditar = !!modo
  const pendiente = correcciones.find(c => c.estado === 'pendiente')
  const [editando, setEditando] = useState(false)
  const [filas, setFilas] = useState([])
  const [motivo, setMotivo] = useState('')
  const [falla, setFalla] = useState(false)
  const [guardando, setGuardando] = useState(false)
  const hoy = diaIso()
  // Disposiciones STPS: la persona pide corrección dentro de los 15 días siguientes; después, solo RH
  const vencido = modo === 'propio' && dia.fecha < sumarDias(hoy, -15)

  function empezar() {
    setFilas(dia.franjas.map(f => ({ entrada: hhmm(f.entrada), salida: f.salida ? hhmm(f.salida) : '', orig: f })))
    setMotivo(''); setFalla(false)
    setEditando(true)
  }
  const cambiar = (i, k, v) => setFilas(fs => fs.map((f, j) => (j === i ? { ...f, [k]: v } : f)))
  const agregar = () => setFilas(fs => [...fs, { entrada: fs.length ? fs.at(-1).salida || '' : HORARIO.inicio, salida: '', orig: null }])
  const quitar = i => setFilas(fs => fs.filter((_, j) => j !== i))

  async function guardar() {
    if (!motivo.trim()) { toast('Escribe el motivo de la edición', true); return }
    if (filas.some(f => !f.entrada)) { toast('Cada franja necesita su hora de entrada', true); return }
    if (filas.some(f => f.salida && f.salida === f.entrada)) { toast('La salida no puede ser igual a la entrada', true); return }
    const tramos = filas.map(f => {
      const entrada = f.orig && hhmm(f.orig.entrada) === f.entrada ? f.orig.entrada : aInstante(dia.fecha, f.entrada)
      let salida = null
      if (f.salida) {
        if (f.orig?.salida && hhmm(f.orig.salida) === f.salida) salida = f.orig.salida
        else salida = aInstante(f.salida <= f.entrada ? sumarDias(dia.fecha, 1) : dia.fecha, f.salida) // salida después de medianoche
      }
      return { entrada, salida }
    })
    setGuardando(true)
    // Falla del sistema (sin internet o luz): queda marcado en el motivo y sale como incidencia en el registro
    const motivoFinal = (falla ? `${FALLA_SISTEMA} ` : '') + motivo.trim()
    let { error } = modo === 'propio'
      ? await supabase.rpc('solicitar_correccion', { p_fecha: dia.fecha, p_tramos: tramos, p_motivo: motivoFinal })
      : await supabase.rpc('editar_dia', { p_email: email, p_fecha: dia.fecha, p_tramos: tramos, p_motivo: motivoFinal })
    // Sin la migración LFT todavía: la persona edita como antes
    if (error && modo === 'propio' && /solicitar_correccion/.test(error.message)) ({ error } = await supabase.rpc('editar_dia', { p_email: email, p_fecha: dia.fecha, p_tramos: tramos, p_motivo: motivoFinal }))
    setGuardando(false)
    if (error) { toast(error.message, true); return }
    toast(modo === 'propio' ? 'Corrección enviada ✓ Le llegó a tu jefe para aprobarla' : 'Día corregido ✓ (queda en el registro)')
    window.dispatchEvent(new Event('bea:avisos'))
    setEditando(false)
    onGuardado?.()
  }

  async function cancelarPendiente() {
    if (!window.confirm('¿Cancelar la corrección que pediste?')) return
    const { error } = await supabase.rpc('cancelar_correccion', { p_id: pendiente.id })
    if (error) { toast(error.message, true); return }
    toast('Corrección cancelada'); onGuardado?.()
  }

  const quien = e => nombrePorEmail[e] || (e === email ? nombre : e)

  return (
    <div className="modal-overlay show" onClick={e => { if (e.target === e.currentTarget && !editando) onCerrar() }}>
      <aside className="panel-dia" role="dialog" aria-label={`Detalle del ${textoDiaLargo(dia.fecha)}`}>
        <header>
          <div>
            <div className="quien">{nombre}</div>
            <h2>{textoDiaLargo(dia.fecha)}</h2>
            <div className="etiquetas">
              <span className={`tipo-dia ${dia.tipo}`}>{dia.tipo === 'festivo' && nombreDia(dia.fecha) ? `Festivo · ${nombreDia(dia.fecha)}` : TIPO[dia.tipo]}</span>
              {esEvento(dia.fecha) && <span className="tipo-dia evento">{nombreDia(dia.fecha)}</span>}
              {dia.ediciones.length > 0 && <span className="editado">EDITADO</span>}
            </div>
          </div>
          <button className="cerrar" onClick={onCerrar} aria-label="Cerrar">✕</button>
        </header>

        <div className="cuerpo">
          <div className="bloque referencia">
            <div><span className="lbl">Horario de referencia</span>{dia.tipo === 'laborable' ? `${HORARIO.bloques} · ${HORARIO.horas} h (${HORARIO.descanso})` : 'No laborable'}</div>
          </div>

          {!editando ? (
            <>
              <div className="bloque">
                <div className="lbl">Franjas checadas</div>
                {dia.franjas.length === 0 ? <div className="vacio">Sin checadas este día.</div> : (
                  <ul className="franjas">
                    {dia.franjas.map(f => (
                      <li key={f.id} className={sinSalida(f) ? 'sin' : abierta(f) ? 'abierta' : ''}>
                        <span className="hm">{hhmmss(f.entrada)}</span><span className="flecha">→</span>
                        <span className="hm">{f.salida ? hhmmss(f.salida) : abierta(f) ? 'ahora' : 'sin salida'}</span>
                        <span className="dur">{f.salida || abierta(f) ? textoHoras((f.salida ? new Date(f.salida) : Date.now()) - new Date(f.entrada)) : '—'}</span>
                        {f.origen === 'manual' && <span className="manual" title="Capturada al editar el día">editada</span>}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <div className="bloque totales">
                <div><span className="lbl">Horas</span><strong>{textoHoras(dia.ms)}</strong></div>
                <div><span className="lbl">Descansos</span>{textoHoras(dia.descansos)}</div>
                <div><span className="lbl">Diferencia</span><span className={dia.diferencia < 0 ? 'neg' : dia.diferencia > 0 ? 'pos' : ''}>{textoHoras(dia.diferencia, true)}</span></div>
              </div>
            </>
          ) : (
            <div className="bloque edicion">
              <div className="lbl">Franjas (hora de Monterrey)</div>
              {filas.length === 0 && <div className="vacio">Sin franjas: el día quedará vacío.</div>}
              {filas.map((f, i) => (
                <div className="fila-edicion" key={i}>
                  <label>Entrada<input type="time" value={f.entrada} onChange={e => cambiar(i, 'entrada', e.target.value)} /></label>
                  <label>Salida<input type="time" value={f.salida} onChange={e => cambiar(i, 'salida', e.target.value)} /></label>
                  <button type="button" className="quitar" onClick={() => quitar(i)} aria-label="Quitar franja">🗑</button>
                </div>
              ))}
              <button type="button" className="btn-agregar" onClick={agregar}>＋ Agregar franja</button>
              <div className="nota">Salida vacía solo en la última franja de hoy. Una salida menor que la entrada cuenta al día siguiente.</div>
              <div className="nota">{modo === 'propio' ? 'Tu jefe directo recibe la corrección y, al aprobarla, se aplica. Lo que checaste originalmente queda en el registro.' : 'Corrección de RH: se aplica de inmediato y queda en el registro con tu nombre y el motivo.'}</div>
              <label className="motivo">Motivo <span>(obligatorio, queda en el registro)</span>
                <textarea rows={2} maxLength={300} value={motivo} placeholder="Ej. Olvidé checar la salida" onChange={e => setMotivo(e.target.value)} />
              </label>
              <label className="chk" style={{ fontSize: 12.5, marginTop: 6 }}><input type="checkbox" checked={falla} onChange={e => setFalla(e.target.checked)} /> Fue por falla del sistema (sin internet, sin luz o la BEApp no respondía)</label>
            </div>
          )}

          {correcciones.length > 0 && (
            <div className="bloque correcciones-dia">
              <div className="lbl">Correcciones pedidas</div>
              {correcciones.map(c => (
                <div key={c.id} className={`correccion-item ${c.estado}`}>
                  <div><span className={`chip-corr ${c.estado}`}>{ESTADO_CORR[c.estado] || c.estado}</span> · pedida {fechaHora(c.solicitado_en)}{c.resuelto_por && c.estado !== 'cancelada' ? <> · por {quien(c.resuelto_por)}</> : null}</div>
                  <div className="motivo-txt">“{c.motivo}”</div>
                  <div className="cambio"><span>Antes:</span> {textoFranjas(c.antes)}</div>
                  <div className="cambio"><span>Pide:</span> {textoFranjas(c.tramos)}</div>
                  {c.comentario && <div className="cambio"><span>Respuesta:</span> {c.comentario}</div>}
                </div>
              ))}
            </div>
          )}

          {eventos.length > 0 && (
            <div className="bloque registro-dia">
              <div className="lbl">Registro de jornada <span className="sub">(no se puede cambiar ni borrar)</span></div>
              <ul className="eventos">
                {eventos.map(e => (
                  <li key={e.id}>
                    <span className="hm">{e.tipo === 'correccion' ? '✎' : hhmmss(e.momento)}</span>
                    <span className="tipo">{TIPO_EVENTO[e.tipo] || e.tipo}</span>
                    <span className="origen">{ORIGEN_EVENTO[e.origen] || e.origen}{e.tipo === 'correccion' ? ` · ${fechaHora(e.momento)} · ${quien(e.registrado_por)}` : ''}</span>
                    {ligaMapa(e) ? <a className="mapa" href={ligaMapa(e)} target="_blank" rel="noreferrer" title={`Precisión ±${Math.round(e.precision_m || 0)} m`}>📍 ubicación</a> : e.origen === 'reloj' ? <span className="sin-ubic">sin ubicación</span> : null}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {dia.ediciones.length > 0 && (
            <div className="bloque historial">
              <div className="lbl">Historial de ediciones</div>
              {dia.ediciones.map(e => (
                <div key={e.id} className="edicion-item">
                  <div><span className="editado">EDITADO</span> por <strong>{quien(e.hecho_por)}</strong> · {fechaHora(e.hecho_en)}</div>
                  <div className="motivo-txt">“{e.motivo}”</div>
                  <div className="cambio"><span>Antes:</span> {textoFranjas(e.antes)}</div>
                  <div className="cambio"><span>Después:</span> {textoFranjas(e.despues)}</div>
                </div>
              ))}
            </div>
          )}
        </div>

        <footer>
          {!editando ? (
            <>
              <div className="nav">
                <button className="btn btn-outline btn-sm" disabled={!anterior} onClick={anterior} aria-label="Día anterior">‹</button>
                <button className="btn btn-outline btn-sm" disabled={!siguiente} onClick={siguiente} aria-label="Día siguiente">›</button>
              </div>
              {puedeEditar && dia.fecha <= hoy && (modo === 'propio' && pendiente
                ? <button className="btn btn-outline btn-sm" onClick={cancelarPendiente}>Cancelar corrección pedida</button>
                : vencido ? <span className="nota">Pasaron más de 15 días: la corrección de este día la hace RH.</span>
                : <button className="btn btn-primary btn-sm" onClick={empezar}>{modo === 'propio' ? '✎ Pedir corrección' : '✎ Corregir día (RH)'}</button>)}
            </>
          ) : (
            <>
              <button className="btn btn-outline btn-sm" onClick={() => setEditando(false)} disabled={guardando}>Cancelar</button>
              <button className="btn btn-primary btn-sm" onClick={guardar} disabled={guardando}>{guardando ? 'Enviando…' : modo === 'propio' ? 'Enviar a mi jefe' : 'Guardar corrección'}</button>
            </>
          )}
        </footer>
      </aside>
    </div>
  )
}
