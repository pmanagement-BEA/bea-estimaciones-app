import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { toast } from '../Toast'
import { diaIso, textoDia, diasBea, TEMPORADAS } from '../../lib/checador'
import { ESTADOS, textoEstado, diasLaborables, textoDias, saldo, cargarAusencias, temporadasDe, elegirTemporada, problemaDocumento, subirComprobante, ligaComprobante, hayJefes, jefeDe, MAX_DOC_MB } from '../../lib/ausencias'
import { Anillo, CalendarioAnual } from './Calendarios'

const fechaCorta = f => `${textoDia(f)} ${f.slice(0, 4)}`
export const Periodo = ({ a }) => <>{a.inicio === a.fin ? fechaCorta(a.inicio) : <>{fechaCorta(a.inicio)} → {fechaCorta(a.fin)}</>}</>
export const ChipMotivo = ({ m }) => <span className="chip-motivo"><span className="pt" style={{ background: m?.color || '#94A3B8' }} />{m?.nombre || 'Motivo'}</span>
export const ChipEstado = ({ a }) => <span className={`chip-estado ${ESTADOS[a.estado]?.clase || ''}`}>{textoEstado(a)}</span>

/** Saldo de un motivo con días (Vacaciones): disponibles grande, el resto abajo. */
export function TarjetaSaldo({ motivo, s }) {
  return (
    <div className="saldo-rh">
      <div className="titulo"><ChipMotivo m={motivo} /></div>
      <div className={`disp ${s.disponibles < 0 ? 'neg' : ''}`}>{textoDias(s.disponibles)}<span>disponibles</span></div>
      <div className="desglose">
        <span><b>{+s.asignados}</b> asignados</span><span><b>{+s.dispuestos}</b> disfrutados o aprobados</span>{s.pendientes > 0 && <span><b>{+s.pendientes}</b> por aprobar</span>}
      </div>
    </div>
  )
}

/**
 * Formulario de solicitud. Para un administrador con `personas`, puede registrarla a nombre de otra persona (queda aprobada).
 */
export function FormAusencia({ motivos, email, personas = null, asignaciones = [], ausencias = [], gente = [], onListo, onCancelar }) {
  const activos = motivos.filter(m => m.activo)
  const [f, setF] = useState({ motivo: activos[0]?.id || '', inicio: '', fin: '', obs: '', email: email || '' })
  const [archivo, setArchivo] = useState(null)
  const [guardando, setGuardando] = useState(false)
  const m = activos.find(x => x.id === +f.motivo)
  const n = diasLaborables(f.inicio, f.fin || f.inicio)
  const propias = { a: asignaciones.filter(x => x.email === f.email), b: ausencias.filter(x => x.email === f.email) }
  const s = m?.con_saldo ? saldo(m.id, propias.a, propias.b) : null
  const pideDoc = !!m?.requiere_documento
  const problemaDoc = pideDoc ? problemaDocumento(archivo) : ''
  const jefe = hayJefes(gente) ? jefeDe(f.email, gente) : null
  const aRegistrar = personas && f.email && f.email !== email

  async function guardar() {
    if (!f.motivo || !f.inicio) { toast('Elige el motivo y la fecha de inicio', true); return }
    if (personas && !f.email) { toast('Elige la persona', true); return }
    if (problemaDoc) { toast(problemaDoc, true); return }
    setGuardando(true)
    try {
      const doc = pideDoc && archivo ? await subirComprobante(f.email, archivo) : null
      const args = { p_motivo: +f.motivo, p_inicio: f.inicio, p_fin: f.fin || f.inicio, p_observaciones: f.obs, p_email: personas ? f.email : null }
      if (doc) args.p_documento = doc
      const { error } = await supabase.rpc('solicitar_ausencia', args)
      if (error) throw error
    } catch (e) { setGuardando(false); toast(e.message, true); return }
    setGuardando(false)
    toast(aRegistrar ? 'Ausencia registrada (aprobada) ✓' : `Solicitud enviada ✓ ${jefe ? `Le llegó a ${jefe.nombre} para aprobarla` : 'Queda pendiente de aprobación'}`)
    window.dispatchEvent(new Event('bea:avisos'))
    onListo?.()
  }

  return (
    <div className="modal-overlay show" onClick={e => e.target === e.currentTarget && onCancelar()}>
      <div className="modal-rh" role="dialog" aria-label="Solicitar ausencia">
        <header><h2>{personas ? 'Registrar ausencia' : 'Solicitar ausencia'}</h2><button className="cerrar" onClick={onCancelar} aria-label="Cerrar">✕</button></header>
        <div className="cuerpo">
          {personas && (
            <label className="campo">Persona
              <select value={f.email} onChange={e => setF(x => ({ ...x, email: e.target.value }))}>
                <option value="">— Elige —</option>
                {personas.map(p => <option key={p.email} value={p.email}>{p.nombre}</option>)}
              </select>
              {f.email && f.email !== email && <span className="ayuda">Registrada por un administrador: queda aprobada.</span>}
            </label>
          )}
          <label className="campo">Motivo
            <select value={f.motivo} onChange={e => setF(x => ({ ...x, motivo: e.target.value }))}>
              {activos.map(x => <option key={x.id} value={x.id}>{x.nombre}{x.con_saldo ? ' (con saldo)' : ''}</option>)}
            </select>
          </label>
          {s && <TarjetaSaldo motivo={m} s={s} />}
          <div className="dos">
            <label className="campo">Fecha inicio<input type="date" value={f.inicio} onChange={e => setF(x => ({ ...x, inicio: e.target.value, fin: x.fin && x.fin < e.target.value ? e.target.value : x.fin }))} /></label>
            <label className="campo">Fecha fin<input type="date" value={f.fin} min={f.inicio || undefined} onChange={e => setF(x => ({ ...x, fin: e.target.value }))} /></label>
          </div>
          {f.inicio && (
            <div className={`resumen-dias ${n === 0 ? 'cero' : ''}`}>
              {n === 0 ? 'En esas fechas no hay días laborables.' : <>Son <b>{textoDias(n)} laborables</b> (sin fines de semana ni festivos).</>}
              {s && n > 0 && !propias.a.some(x => x.motivo_id === m.id) && <div className="aviso">Tu saldo de {m.nombre.toLowerCase()} todavía no está cargado en la app: la solicitud se envía normal y RH la revisa.</div>}
              {s && n > 0 && propias.a.some(x => x.motivo_id === m.id) && s.disponibles - n < 0 && (() => {
                const conGoce = Math.max(0, Math.min(n, s.disponibles))
                return <div className="aviso">⚠ {conGoce > 0
                  ? <>Tienes {textoDias(s.disponibles)} de {m.nombre.toLowerCase()}: <b>{textoDias(conGoce)} con goce</b> y <b>{textoDias(n - conGoce)} sin goce de sueldo</b>.</>
                  : <>No tienes días de {m.nombre.toLowerCase()} disponibles: <b>los {textoDias(n)} serán sin goce de sueldo</b>.</>}</div>
              })()}
            </div>
          )}
          {pideDoc && (
            <label className="campo comprobante-rh">Comprobante (obligatorio)
              <input type="file" accept="application/pdf,image/*" onChange={e => setArchivo(e.target.files?.[0] || null)} />
              <span className="ayuda">Sube {m.documento_tipo ? <b>{m.documento_tipo}</b> : 'el documento'} en PDF o foto (hasta {MAX_DOC_MB} MB). Quien aprueba lo revisa antes de autorizar.</span>
              {archivo && problemaDoc && <span className="ayuda error">{problemaDoc}</span>}
              {/incapacidad|enfermedad/i.test(m.nombre) && <span className="ayuda">La incapacidad del IMSS es la que respalda el pago del día; una receta o constancia justifica la falta.</span>}
            </label>
          )}
          <label className="campo">Observaciones (opcional)
            <textarea rows={3} maxLength={300} value={f.obs} placeholder="Ej. Días negociados en la contratación" onChange={e => setF(x => ({ ...x, obs: e.target.value }))} />
            <span className="contador">{f.obs.length}/300</span>
          </label>
          {!aRegistrar && hayJefes(gente) && <div className="aprueba-rh">{jefe ? <>La aprueba tu jefe directo: <b>{jefe.nombre}</b>. RH queda enterado.</> : <>No tienes jefe directo asignado: la aprueba RH.</>}</div>}
        </div>
        <footer>
          <button className="btn btn-outline btn-sm" onClick={onCancelar} disabled={guardando}>Cancelar</button>
          <button className="btn btn-primary btn-sm" onClick={guardar} disabled={guardando || !f.inicio || n === 0 || !!problemaDoc}>{guardando ? 'Guardando…' : personas ? 'Registrar' : 'Enviar solicitud'}</button>
        </footer>
      </div>
    </div>
  )
}

/** Botón para abrir el comprobante de una ausencia (liga temporal). */
export function BotonComprobante({ ruta, revisado = null }) {
  const [abriendo, setAbriendo] = useState(false)
  async function abrir() {
    setAbriendo(true)
    try { window.open(await ligaComprobante(ruta), '_blank', 'noopener') } catch (e) { toast(e.message, true) }
    setAbriendo(false)
  }
  return (
    <div className="comprobante-linea">
      <button type="button" className="link-chk" onClick={abrir} disabled={abriendo}>📎 {abriendo ? 'Abriendo…' : 'Ver comprobante'}</button>
      {revisado && <span className="sub"> · revisado por {revisado}</span>}
    </div>
  )
}

/** Lista de solicitudes con su estado, comentario de quien resolvió y botón de cancelar. */
export function ListaSolicitudes({ lista, motivosPorId, nombres = {}, mostrarPersona = false, puedeCancelar, alCancelar }) {
  if (!lista.length) return <div className="vacio-chk">No hay solicitudes.</div>
  return (
    <ul className="lista-rh">
      {lista.map(a => (
        <li key={a.id} className={a.estado}>
          <div className="izq">
            {mostrarPersona && <div className="persona">{nombres[a.email] || a.email}</div>}
            <div className="linea"><ChipMotivo m={motivosPorId[a.motivo_id]} /><span className="dias">{textoDias(a.dias)}</span>{+a.dias_sin_goce > 0 && <span className="chip-sin-goce">{textoDias(a.dias_sin_goce)} sin goce de sueldo</span>}</div>
            <div className="fechas"><Periodo a={a} /></div>
            {a.observaciones && <div className="obs">“{a.observaciones}”</div>}
            {a.documento && <BotonComprobante ruta={a.documento} revisado={a.documento_revisado_por ? (nombres[a.documento_revisado_por] || a.documento_revisado_por) : null} />}
            {a.resuelto_por && a.estado !== 'pendiente' && (
              <div className="resolucion">{textoEstado(a)} por {nombres[a.resuelto_por] || a.resuelto_por}{a.comentario ? `: ${a.comentario}` : ''}</div>
            )}
          </div>
          <div className="der">
            <ChipEstado a={a} />
            {puedeCancelar?.(a) && <button className="link-chk" onClick={() => alCancelar(a)}>Cancelar</button>}
          </div>
        </li>
      ))}
    </ul>
  )
}

/**
 * Aviso para elegir el Winter / Summer break: una opción por botón. Al elegir se manda la solicitud a RH.
 * Mientras no elija, las opciones parpadean en su calendario.
 */
const rango = o => (o.inicio === o.fin ? textoDia(o.inicio) : `${textoDia(o.inicio)} – ${textoDia(o.fin)}`)
/** Pide confirmación y manda la opción elegida a RH. true si se mandó. */
export async function confirmarTemporada(t, o) {
  const n = diasLaborables(o.inicio, o.fin)
  if (!window.confirm(`¿Elegir ${t.nombre} del ${rango(o)} (${textoDias(n)})? Se manda a RH para aprobarlo.`)) return false
  try { await elegirTemporada(t, o) } catch (e) { toast(e.message, true); return false }
  toast(`${t.nombre}: elegiste ${rango(o)} ✓ RH ya lo tiene para aprobar`)
  window.dispatchEvent(new Event('bea:avisos'))
  return true
}

export function ElegirTemporadas({ temporadas, alElegir }) {
  const [enviando, setEnviando] = useState(null)
  const porElegir = temporadas.filter(t => !t.elegida)
  const elegidas = temporadas.filter(t => t.elegida)
  if (!temporadas.length) return null
  async function elegir(t, o) {
    setEnviando(o.inicio)
    if (await confirmarTemporada(t, o)) alElegir?.()
    setEnviando(null)
  }
  return (
    <>
      {porElegir.map(t => (
        <section key={t.clave} className="elegir-temporada" aria-live="polite">
          <div className="txt">
            <b>{TEMPORADAS[t.tipo]?.icono} Elige tu {t.nombre}</b>
            <span>{t.opciones.length > 1 ? `Hay ${t.opciones.length} opciones; escoge una aquí o picando un día que parpadea en tu calendario.` : 'Confirma que lo tomas aquí o picando el día que parpadea en tu calendario.'} Al elegir, le llega a RH para aprobarlo.</span>
          </div>
          <div className="opciones">
            {t.opciones.map(o => (
              <button key={o.inicio} className="btn btn-sm opcion-temp" disabled={!!enviando} onClick={() => elegir(t, o)}>
                {enviando === o.inicio ? 'Enviando…' : <>{rango(o)} <small>{textoDias(diasLaborables(o.inicio, o.fin))}</small></>}
              </button>
            ))}
          </div>
        </section>
      ))}
      {elegidas.map(t => (
        <div key={t.clave} className="temporada-elegida">
          {TEMPORADAS[t.tipo]?.icono} {t.nombre}: elegiste <b><Periodo a={t.elegida} /></b> · <ChipEstado a={t.elegida} />
        </div>
      ))}
    </>
  )
}

/** Vista de la persona: saldos, solicitar y sus solicitudes. */
export default function MisAusencias({ email, motivos, nombres, gente = [] }) {
  const [datos, setDatos] = useState(null)
  const [nueva, setNueva] = useState(false)
  const [filtro, setFiltro] = useState('vigentes')
  const motivosPorId = useMemo(() => Object.fromEntries(motivos.map(m => [m.id, m])), [motivos])
  const hoy = diaIso()

  async function cargar() {
    try { setDatos(await cargarAusencias(email)) } catch (e) { toast('No se pudo cargar: ' + e.message, true); setDatos({ ausencias: [], asignaciones: [] }) }
  }
  useEffect(() => { cargar() }, [email])

  async function cancelar(a) {
    if (!window.confirm('¿Cancelar esta solicitud?')) return
    const { error } = await supabase.rpc('cancelar_ausencia', { p_id: a.id })
    if (error) { toast(error.message, true); return }
    toast('Solicitud cancelada'); cargar()
  }

  if (!datos) return <div className="vacio-chk">Cargando…</div>
  const temporadas = temporadasDe(diasBea(), datos.ausencias, motivos, hoy)
  const opcionesPorDia = {}
  for (const t of temporadas.filter(x => !x.elegida)) for (const o of t.opciones) for (const f of o.fechas) opcionesPorDia[f] = { t, o }
  const conSaldo = motivos.filter(m => m.con_saldo)
  const lista = datos.ausencias.filter(a => filtro === 'todas' || (filtro === 'vigentes' ? ['pendiente', 'aprobada'].includes(a.estado) && a.fin >= hoy : a.estado === filtro || (filtro === 'pasadas' && a.fin < hoy)))
  const proximas = datos.ausencias.filter(a => a.estado === 'aprobada' && a.fin >= hoy).sort((x, y) => x.inicio.localeCompare(y.inicio))

  const principal = conSaldo.find(m => m.nombre === 'Vacaciones') || conSaldo[0]
  const sP = principal ? saldo(principal.id, datos.asignaciones, datos.ausencias) : null
  const fechaCorte = f => f.split('-').reverse().join('/')

  return (
    <>
      <section className="vac-hero">
        {principal && sP && (
          <Anillo valor={Math.max(0, sP.disponibles)} total={Math.max(sP.asignados, sP.disponibles, 1)}
            color={sP.disponibles < 0 ? '#DC2626' : principal.color || 'var(--green)'}
            centro={+sP.disponibles % 1 ? (+sP.disponibles).toFixed(1) : +sP.disponibles} pie={`días de ${principal.nombre.toLowerCase()}`} tam={150} grosor={14} />
        )}
        <div className="vac-datos">
          <h2>{principal ? (sP.asignados ? <>Te quedan <b>{textoDias(sP.disponibles)}</b> de {principal.nombre.toLowerCase()}</> : <>Tus días de {principal.nombre.toLowerCase()} todavía no están cargados</>) : 'Vacaciones y permisos'}</h2>
          {sP && (
            <div className="vac-cifras">
              <div><span>{sP.corteWoffu ? `Saldo de Woffu al ${fechaCorte(sP.corteWoffu)}` : 'Asignados'}</span><b>{+sP.asignados}</b></div>
              <div><span>Disfrutados en {hoy.slice(0, 4)}</span><b>{+sP.disfrutadosAnio}</b></div>
              <div><span>Por aprobar</span><b className={sP.pendientes ? 'pend' : ''}>{+sP.pendientes}</b></div>
              <div><span>Próxima ausencia</span><b className="sm">{proximas[0] ? <Periodo a={proximas[0]} /> : '—'}</b></div>
            </div>
          )}
          {conSaldo.filter(m => m !== principal).map(m => { const s2 = saldo(m.id, datos.asignaciones, datos.ausencias); return <div key={m.id} className="vac-otro"><ChipMotivo m={m} /> {textoDias(s2.disponibles)} disponibles</div> })}
          {principal && !sP.asignados && <div className="ayuda">RH los carga desde Woffu. Mientras, puedes solicitar normal.</div>}
        </div>
        <button className="btn btn-primary vac-pedir" onClick={() => setNueva(true)}>＋ Solicitar ausencia</button>
      </section>

      <ElegirTemporadas temporadas={temporadas} alElegir={cargar} />

      <CalendarioAnual ausencias={datos.ausencias} motivosPorId={motivosPorId} opciones={opcionesPorDia}
        alElegirDia={async f => { const x = opcionesPorDia[f]; if (x && await confirmarTemporada(x.t, x.o)) cargar() }} />

      <div className="section-header" style={{ marginTop: 18 }}><span className="section-title">Mis solicitudes</span></div>
      <div className="filtros-rh">
        {[['vigentes', 'Vigentes'], ['pendiente', 'Pendientes'], ['pasadas', 'Pasadas'], ['rechazada', 'Rechazadas'], ['todas', 'Todas']].map(([k, t]) => (
          <button key={k} className={filtro === k ? 'activo' : ''} onClick={() => setFiltro(k)}>{t}</button>
        ))}
      </div>
      <ListaSolicitudes lista={lista} motivosPorId={motivosPorId} nombres={nombres}
        puedeCancelar={a => a.estado === 'pendiente' || (a.estado === 'aprobada' && a.inicio > hoy)} alCancelar={cancelar} />

      {nueva && <FormAusencia motivos={motivos} email={email} gente={gente} asignaciones={datos.asignaciones} ausencias={datos.ausencias} onCancelar={() => setNueva(false)} onListo={() => { setNueva(false); cargar() }} />}
    </>
  )
}
