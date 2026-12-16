import { useEffect, useMemo, useState } from 'react'
import ControlCumplimiento from '../components/ControlCumplimiento'
import ReporteChecador from '../components/ReporteChecador'
import { puedeVerReporteDiario } from '../lib/reporteDiario'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useAuth } from '../hooks/useAuth'
import { toast } from '../components/Toast'
import PanelDiaChecador from '../components/PanelDiaChecador'
import { mesIso, sumarMeses, textoMes } from '../lib/proyecciones'
import {
  ZONA, HORARIO, mayuscula, diaIso, hhmm, hora, textoDia, abierta, textoHoras, resumenDia, resumenPeriodo,
  cargarChecadas, rangoDelMes, lunesDe, sumarDias, setCalendarioBea, nombreDia, esEvento, textoDiaLargo, setMotivosAusencia, motivoAusencia, diasEntre, TEMPORADAS, temporadaDia,
  cargarConsentimiento, guardarConsentimiento, checarAhora, salidaEsperada, esSalidaComida, csvRegistro, csvJornada, descargarTexto,
} from '../lib/checador'
import AvisoChecador from '../components/AvisoChecador'
import PerfilChecador from '../components/PerfilChecador'
import { estadoDia, ESTADOS_DIA } from '../lib/reporteChecador'
import MisAusencias from '../components/rh/Ausencias'
import AdminAusencias from '../components/rh/AdminAusencias'
import Aprobaciones from '../components/rh/Aprobaciones'
import Anuncios, { anunciosSinVer } from '../components/rh/Anuncios'
import { cargarMotivos, cargarGente, tengoEquipo } from '../lib/ausencias'
import { Anillo } from '../components/rh/Calendarios'

const H = 3600000
const dos = n => String(n).padStart(2, '0')
/** 06:21:05 */
const cronometro = ms => { const t = Math.floor(ms / 1000); return `${dos(Math.floor(t / 3600))}:${dos(Math.floor(t / 60) % 60)}:${dos(t % 60)}` }

/** Se vuelve a pintar cada `ms` (reloj y horas que van corriendo). */
function useAhora(ms = 30000) {
  const [t, setT] = useState(Date.now())
  useEffect(() => { const i = setInterval(() => setT(Date.now()), ms); return () => clearInterval(i) }, [ms])
  return t
}

function SelectorMes({ mes, setMes, ayuda }) {
  const hoy = mesIso(new Date())
  const meses = Array.from({ length: 24 }, (_, i) => sumarMeses(hoy, -i))
  return (
    <div className="selector-mes">
      <button className="btn btn-sm btn-outline" disabled={mes <= meses.at(-1)} onClick={() => setMes(sumarMeses(mes, -1))} aria-label="Mes anterior">‹</button>
      <select value={mes} onChange={e => setMes(e.target.value)} aria-label="Mes">
        {meses.map(m => <option key={m} value={m}>{textoMes(m)}{m === hoy ? ' (este mes)' : ''}</option>)}
      </select>
      <button className="btn btn-sm btn-outline" disabled={mes >= hoy} onClick={() => setMes(sumarMeses(mes, 1))} aria-label="Mes siguiente">›</button>
      {ayuda && <span className="ayuda">{ayuda}</span>}
    </div>
  )
}

const Dif = ({ ms }) => <span className={`dif ${ms < -60000 ? 'neg' : ms > 60000 ? 'pos' : ''}`}>{textoHoras(ms, true)}</span>

/** Tabla del mes: un renglón por día (hasta hoy). Clic en un día abre su detalle. */
function TablaPresencia({ dias, alAbrir }) {
  if (!dias.length) return <div className="vacio-chk">Este mes todavía no empieza.</div>
  const hoy = diaIso()
  return (
    <div className="tabla-chk-wrap">
      <table className="tabla-chk presencia">
        <thead><tr><th>Día</th><th>Entrada</th><th>Salida</th><th className="num">Descansos</th><th className="num">Horas</th><th className="num">Diferencia</th><th /></tr></thead>
        <tbody>
          {dias.map(d => {
            const vacio = !d.franjas.length
            return (
              <tr key={d.fecha} className={`${d.fecha === hoy ? 'hoy' : ''} ${d.tipo !== 'laborable' ? 'no-lab' : ''}`} onClick={() => alAbrir(d.fecha)} tabIndex={0} onKeyDown={e => e.key === 'Enter' && alAbrir(d.fecha)}>
                <td className="dia">
                  {textoDia(d.fecha)}
                  {d.fecha === hoy && <span className="chip-hoy">hoy</span>}
                  {d.tipo === 'festivo' && <span className="chip-tipo" title={nombreDia(d.fecha)}>{nombreDia(d.fecha) || 'festivo'}</span>}
                  {esEvento(d.fecha) && <span className="chip-evento">{nombreDia(d.fecha)}</span>}
                  {temporadaDia(d.fecha) && <span className={`chip-temporada ${temporadaDia(d.fecha)}`} style={{ marginLeft: 6 }}>{nombreDia(d.fecha)}</span>}
                  {d.ausencia && <span className="chip-ausencia" style={{ '--c': motivoAusencia(d.ausencia.motivo_id)?.color || '#8B5CF6' }}>{motivoAusencia(d.ausencia.motivo_id)?.nombre || 'Ausencia'}</span>}
                </td>
                <td className="hm">{vacio ? (d.tipo === 'laborable' && d.fecha < hoy && !d.ausencia ? <span className="falta">sin checadas</span> : '—') : hhmm(d.entrada)}</td>
                <td className="hm">{vacio ? '' : d.salida === 'ahora' ? <span className="ahora">dentro</span> : d.salida ? hhmm(d.salida) : <span className="falta">sin salida</span>}{d.franjas.length > 1 && <span className="n-franjas" title={`${d.franjas.length} franjas`}>{d.franjas.length}</span>}</td>
                <td className="num">{d.descansos ? textoHoras(d.descansos) : ''}</td>
                <td className="num"><strong>{d.ms ? textoHoras(d.ms) : vacio ? '' : '0 min'}</strong></td>
                <td className="num">{d.esperadas || d.ms ? <Dif ms={d.diferencia} /> : ''}</td>
                <td className="marcas">
                  {d.ediciones.length > 0 && <span className="editado" title={`Editado: ${d.ediciones[0].motivo}`}>EDITADO</span>}
                  {d.sinSalida > 0 && <span className="aviso-sin" title="Se olvidó checar la salida">⚠</span>}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

/** Tarjeta de resumen (semana, mes o año). */
function Resumen({ titulo, r }) {
  const pct = r.esperadasTotal ? Math.min(100, (r.ms / r.esperadasTotal) * 100) : 0
  return (
    <div className="resumen-chk">
      <div className="titulo">{titulo}</div>
      <div className="valor">{textoHoras(r.ms)}</div>
      <div className="barra"><span style={{ width: `${pct}%` }} /></div>
      <div className="pie">
        <span>de {Math.round(r.esperadasTotal / H)} h del periodo</span>
        <span title="Contra lo esperado hasta ayer">{r.esperadasFecha ? <Dif ms={r.diferencia} /> : ''}</span>
      </div>
    </div>
  )
}

// ── Mi checador ──
function MiChecador({ email, nombre, nombrePorEmail, irA }) {
  const ahora = useAhora(1000)
  const hoy = diaIso()
  const [mes, setMes] = useState(mesIso(new Date()))
  const [datos, setDatos] = useState(null)
  const [checando, setChecando] = useState(false)
  const [abierto, setAbierto] = useState(null)
  const anio = mes.slice(0, 4)
  const desde = [`${anio}-01-01`, lunesDe(hoy)].sort()[0]
  const hasta = [`${anio}-12-31`, hoy].sort().at(-1)

  async function cargar() {
    try { setDatos(await cargarChecadas({ desde, hasta, email })) } catch (e) { toast('No se pudo cargar: ' + e.message, true); setDatos({ checadas: [], ediciones: [], ausencias: [] }) }
  }
  useEffect(() => { setDatos(null); cargar() }, [email, desde, hasta])
  useEffect(() => { const f = () => cargar(); window.addEventListener('bea:checada', f); return () => window.removeEventListener('bea:checada', f) }, [email, desde, hasta])

  const [aviso, setAviso] = useState(undefined) // undefined: cargando · null: falta aceptarlo · { ubicacion }
  const [pidiendoAviso, setPidiendoAviso] = useState(false)
  useEffect(() => { cargarConsentimiento(email).then(setAviso) }, [email])

  const [advertencia, setAdvertencia] = useState(null) // salida sin 8 h: { llevas, falta, sale }

  async function checar(acepto = aviso, confirmado = false) {
    if (!acepto) { setPidiendoAviso(true); return }
    // Salida (que no es la de comida) sin haber juntado las 8 h: primero se advierte
    const hd = resumenDia(hoy, (datos?.checadas || []).filter(c => c.fecha === hoy), datos?.ediciones || [], Date.now(), datos?.ausencias || [])
    const estaDentro = hd.franjas.some(abierta)
    const comida = estaDentro && esSalidaComida(hd.franjas)
    if (estaDentro && !comida && !confirmado && hd.esperadas > 0 && hd.ms < HORARIO.horas * H) {
      setAdvertencia({ llevas: hd.ms, falta: HORARIO.horas * H - hd.ms, sale: salidaEsperada(hd.entrada) })
      return
    }
    setAdvertencia(null)
    setChecando(true)
    try {
      const { checada: data, conUbicacion } = await checarAhora({ ubicacion: !!acepto.ubicacion })
      toast(`${data?.salida ? (comida ? `Salida a comer a las ${hora(data.salida)}. Regresa y checa a las ${HORARIO.regreso}` : `Salida a las ${hora(data.salida)}`) : `Entrada a las ${hora(data?.entrada || new Date())}`} ✓${acepto.ubicacion && !conUbicacion ? ' (sin ubicación: el navegador no la dio)' : ''}`)
    } catch (e) { toast('No se pudo checar: ' + e.message, true) }
    setChecando(false)
    window.dispatchEvent(new Event('bea:checada'))
  }
  async function aceptarAviso(ubicacion) {
    await guardarConsentimiento(email, ubicacion)
    const a = { version: 'ok', ubicacion }
    setAviso(a); setPidiendoAviso(false)
    checar(a)
  }
  function bajarMes() {
    const ev = (datos?.eventos || []).filter(e => e.fecha >= dMes && e.fecha <= hMes)
    descargarTexto(csvJornada(dias, nombre, email), `jornada-${email.split('@')[0]}-${mes}.csv`)
    if (ev.length) descargarTexto(csvRegistro(ev, nombrePorEmail), `registro-${email.split('@')[0]}-${mes}.csv`)
  }

  const ch = datos?.checadas || [], ed = datos?.ediciones || [], au = datos?.ausencias || []
  const hoyDia = resumenDia(hoy, ch.filter(c => c.fecha === hoy), ed, ahora, au)
  const dentro = hoyDia.franjas.find(abierta)
  const { desde: dMes, hasta: hMes } = rangoDelMes(mes)
  const ahoraLento = Math.floor(ahora / 15000) * 15000
  const rSemana = useMemo(() => resumenPeriodo(lunesDe(hoy), sumarDias(lunesDe(hoy), 6), ch, ed, ahoraLento, au), [datos, ahoraLento])
  const rMes = useMemo(() => resumenPeriodo(dMes, hMes, ch, ed, ahoraLento, au), [datos, ahoraLento, mes])
  const rAnio = useMemo(() => resumenPeriodo(`${anio}-01-01`, `${anio}-12-31`, ch, ed, ahoraLento, au), [datos, ahoraLento, anio])
  const pctHoy = Math.min(100, (hoyDia.ms / (HORARIO.horas * H)) * 100)
  const reloj = new Date(ahora).toLocaleTimeString('es-MX', { timeZone: ZONA, hour: '2-digit', minute: '2-digit', second: '2-digit' })
  const fechaHoy = mayuscula(new Date(ahora).toLocaleDateString('es-MX', { timeZone: ZONA, weekday: 'long', day: 'numeric', month: 'long' }))
  const dias = rMes.dias
  const iAbierto = dias.findIndex(d => d.fecha === abierto)

  // Mensaje en lenguaje simple para hoy
  const faltaMs = Math.max(0, HORARIO.horas * H - hoyDia.ms)
  const saleHoy = salidaEsperada(hoyDia.entrada)
  // Si sigue en la mañana, completa a su hora de salida (ya cuenta la comida); si ya regresó, ahora + lo que falta
  const enMañana = dentro && hoyDia.franjas.length === 1
  const finHoy = dentro && faltaMs > 0 ? (enMañana && saleHoy ? saleHoy : new Date(ahora + faltaMs)) : null
  const mensaje = hoyDia.esperadas === 0
    ? (hoyDia.ausencia ? `Hoy tienes ${motivoAusencia(hoyDia.ausencia.motivo_id)?.nombre?.toLowerCase() || 'ausencia'} aprobada. ¡Que te vaya bien!` : 'Hoy no es día laborable.')
    : dentro
      ? (faltaMs > 0 ? `Llevas ${textoHoras(hoyDia.ms)}. Te faltan ${textoHoras(faltaMs)}: ${enMañana ? `a comer de ${HORARIO.comida} a ${HORARIO.regreso} (checa tu salida y tu regreso) y ` : ''}completas tus ${HORARIO.horas} h a las ${hora(finHoy)}.` : `Ya completaste tus ${HORARIO.horas} h de hoy (${textoHoras(hoyDia.ms)}).`)
      : hoyDia.franjas.length
        ? (faltaMs > 0 ? `Estás fuera. Llevas ${textoHoras(hoyDia.ms)}; te faltan ${textoHoras(faltaMs)} para tus ${HORARIO.horas} h.${hoyDia.franjas.length === 1 ? ` Regresa de comer a las ${HORARIO.regreso} y checa tu entrada.` : ''}` : `Listo por hoy: ${textoHoras(hoyDia.ms)}.`)
        : `Entra entre las ${HORARIO.inicio} y las ${HORARIO.entradaMax}. Checa tu entrada cuando llegues.`
  // Semana actual (lunes a viernes) y pendientes por corregir
  const semana = diasEntre(lunesDe(hoy), sumarDias(lunesDe(hoy), 4)).map(f => {
    if (f > hoy) return { fecha: f, futuro: true }
    const d = resumenDia(f, ch.filter(c => c.fecha === f), ed, ahora, au)
    return { ...d, estado: estadoDia(d, hoy) }
  })
  const pendientesCorr = (datos?.correcciones || []).filter(c => c.estado === 'pendiente')
  const sinSalidaDia = dias.find(d => d.sinSalida > 0 && !pendientesCorr.some(c => c.fecha === d.fecha))

  return (
    <>
      <section className={`hoy-chk ${dentro ? 'dentro' : ''}`}>
        <div className="hora">
          <div className="fecha">{fechaHoy}</div>
          <div className="reloj">{reloj}</div>
          <span className={`estado-pill ${dentro ? 'dentro' : hoyDia.franjas.length ? 'fuera' : 'nada'}`}>
            <i />{dentro ? <>Dentro desde las {hora(dentro.entrada)}</> : hoyDia.franjas.length ? <>Saliste a las {hora(hoyDia.franjas.at(-1).salida)}</> : 'Todavía no checas hoy'}
          </span>
        </div>
        <div className="avance">
          <Anillo valor={hoyDia.ms} total={HORARIO.horas * H} centro={<span className="cronometro">{cronometro(hoyDia.ms)}</span>} pie={`de ${HORARIO.horas} h`} tam={128} grosor={11}
            color={pctHoy >= 100 ? 'var(--green-dark, #15803D)' : 'var(--green)'} />
          <div className="detalle-hoy">
            <div className="lbl">Hoy</div>
            <div className="franjas-hoy">
              {hoyDia.franjas.length === 0 ? <span className="vacio">Sin franjas</span> : hoyDia.franjas.map(f => <span key={f.id} className={abierta(f) ? 'abierta' : ''}>{hhmm(f.entrada)} → {f.salida ? hhmm(f.salida) : 'ahora'}</span>)}
            </div>
            <div className="horario">{saleHoy ? <>Tu salida hoy: <b>{hora(saleHoy)}</b> · comida {HORARIO.comida}–{HORARIO.regreso}</> : <>Horario: {HORARIO.bloques}</>}</div>
            <button className="link" onClick={() => setAbierto(hoy)}>Ver el día o pedir corrección</button>
          </div>
        </div>
        <div className="accion">
          <button className={`btn-checar ${dentro ? 'salida' : 'entrada'}`} onClick={() => checar()} disabled={checando || !datos || aviso === undefined}>
            <span className="punto" />{checando ? 'Checando…' : dentro ? 'Checar salida' : 'Checar entrada'}
          </button>
        </div>
      </section>

      <div className="mensaje-hoy" aria-live="polite">{mensaje.replace(/\.\.$/, '.')}</div>
      {advertencia && (
        <div className="modal-overlay show" role="presentation" onClick={e => e.target === e.currentTarget && setAdvertencia(null)}>
          <div className="modal-rh" role="alertdialog" aria-modal="true" aria-labelledby="titulo-adv-salida">
            <header><h2 id="titulo-adv-salida">⚠ No has cumplido tus {HORARIO.horas} horas</h2><button className="cerrar" onClick={() => setAdvertencia(null)} aria-label="Cerrar">✕</button></header>
            <div className="cuerpo">
              <p>Hoy llevas <b>{textoHoras(advertencia.llevas)}</b>; te faltan <b>{textoHoras(advertencia.falta)}</b>.{advertencia.sale ? <> Tu hora de salida es a las <b>{hora(advertencia.sale)}</b>.</> : null}</p>
              <p className="muted">Si sales ahora, el día queda con horas incompletas en tu registro y en el reporte de RH. Si tienes un permiso, pídelo en Ausencias.</p>
              <div className="acciones" style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 12 }}>
                <button className="btn btn-outline" onClick={() => setAdvertencia(null)}>Seguir trabajando</button>
                <button className="btn rojo" onClick={() => checar(aviso, true)}>Checar salida de todos modos</button>
              </div>
            </div>
          </div>
        </div>
      )}
      {sinSalidaDia && <div className="aviso-chk accion">⚠ El {textoDia(sinSalidaDia.fecha).toLowerCase()} no checaste tu salida. <button className="link" onClick={() => setAbierto(sinSalidaDia.fecha)}>Pedir corrección</button></div>}
      {pendientesCorr.length > 0 && <div className="aviso-chk info">⏳ Tienes {pendientesCorr.length} {pendientesCorr.length === 1 ? 'corrección' : 'correcciones'} esperando a tu jefe.</div>}

      <div className="semana-chk">
        {semana.map(d => d.futuro ? (
          <div key={d.fecha} className="dia-sem futuro"><span className="nom">{textoDia(d.fecha).split(' ')[0]}</span><span className="num">{+d.fecha.slice(8)}</span></div>
        ) : (
          <button key={d.fecha} className={`dia-sem ${ESTADOS_DIA[d.estado].clase} ${d.fecha === hoy ? 'es-hoy' : ''}`} onClick={() => setAbierto(d.fecha)}>
            <span className="nom">{textoDia(d.fecha).split(' ')[0]}</span><span className="num">{+d.fecha.slice(8)}</span>
            <span className="hrs">{d.ms ? textoHoras(d.ms) : d.ausencia ? motivoAusencia(d.ausencia.motivo_id)?.nombre : '—'}</span>
            <span className="est">{ESTADOS_DIA[d.estado].texto}</span>
          </button>
        ))}
      </div>

      <div className="atajos-chk">
        <button className="btn btn-outline btn-sm" onClick={() => irA('ausencias')}>🏖 Pedir vacaciones o permiso</button>
        <button className="btn btn-outline btn-sm" onClick={() => irA('perfil')}>📅 Ver mi mes completo</button>
      </div>

      <div className="resumenes-chk">
        <Resumen titulo="Esta semana" r={rSemana} />
        <Resumen titulo={textoMes(mes)} r={rMes} />
        <Resumen titulo={`Año ${anio}`} r={rAnio} />
      </div>

      <div className="section-header" style={{ marginTop: 22 }}><span className="section-title">Mi presencia</span></div>
      <div className="barra-mes-chk">
        <SelectorMes mes={mes} setMes={setMes} ayuda="Clic en un día para ver el detalle o pedir una corrección · lo ven tú, tu jefe directo y RH" />
        <button className="btn btn-outline btn-sm" onClick={bajarMes} disabled={!datos} title="Tu jornada del mes y el registro (para ti o para la autoridad)">⬇ Descargar mi registro</button>
      </div>
      {rMes.sinSalida > 0 && <div className="aviso-chk">⚠ Tienes {rMes.sinSalida} {rMes.sinSalida === 1 ? 'día' : 'días'} sin salida este mes: ábrelo y pide la corrección a tu jefe.</div>}
      {!datos ? <div className="vacio-chk">Cargando…</div> : <TablaPresencia dias={dias} alAbrir={setAbierto} />}

      {abierto && datos && (
        <PanelDiaChecador
          key={abierto}
          dia={resumenDia(abierto, ch.filter(c => c.fecha === abierto), ed, ahora, au)}
          email={email} nombre={nombre} nombrePorEmail={nombrePorEmail} modo="propio"
          eventos={(datos.eventos || []).filter(e => e.fecha === abierto)} correcciones={(datos.correcciones || []).filter(c => c.fecha === abierto)}
          onCerrar={() => setAbierto(null)} onGuardado={cargar}
          anterior={iAbierto >= 0 && iAbierto < dias.length - 1 ? () => setAbierto(dias[iAbierto + 1].fecha) : null}
          siguiente={iAbierto > 0 ? () => setAbierto(dias[iAbierto - 1].fecha) : null}
        />
      )}
      {pidiendoAviso && <AvisoChecador onAceptar={aceptarAviso} onCerrar={() => setPidiendoAviso(false)} />}
    </>
  )
}

// ── Administrador ──
function AdminChecador({ yo }) {
  const ahora = useAhora(30000)
  const hoy = diaIso()
  const [mes, setMes] = useState(mesIso(new Date()))
  const [datos, setDatos] = useState(null)
  const [deHoy, setDeHoy] = useState(null)
  const [gente, setGente] = useState([])
  const [buscar, setBuscar] = useState('')
  const [persona, setPersona] = useState(null)
  const [abierto, setAbierto] = useState(null)
  const { desde, hasta } = rangoDelMes(mes)

  useEffect(() => { cargarGente().then(setGente) }, [])
  async function cargar() {
    try {
      const [m, h] = await Promise.all([cargarChecadas({ desde, hasta }), hoy >= desde && hoy <= hasta ? null : cargarChecadas({ desde: hoy, hasta: hoy })])
      setDatos(m); setDeHoy(h || m)
    } catch (e) { toast('No se pudo cargar: ' + e.message, true); setDatos({ checadas: [], ediciones: [], ausencias: [] }); setDeHoy({ checadas: [], ediciones: [], ausencias: [] }) }
  }
  useEffect(() => { setDatos(null); cargar() }, [mes])

  const nombrePorEmail = useMemo(() => Object.fromEntries(gente.map(g => [g.email, g.nombre])), [gente])
  const personas = useMemo(() => {
    const m = new Map(gente.filter(g => g.activo !== false).map(g => [g.email, g]))
    for (const c of [...(datos?.checadas || []), ...(deHoy?.checadas || [])]) if (!m.has(c.email)) m.set(c.email, { email: c.email, nombre: c.email })
    return [...m.values()].sort((a, b) => (a.nombre || '').localeCompare(b.nombre || '', 'es'))
  }, [gente, datos, deHoy])

  const filas = useMemo(() => {
    if (!datos) return []
    const q = buscar.trim().toLowerCase()
    return personas
      .filter(p => !q || `${p.nombre} ${p.area || ''} ${p.puesto || ''}`.toLowerCase().includes(q))
      .map(p => ({ p, r: resumenPeriodo(desde, hasta, datos.checadas.filter(c => c.email === p.email), datos.ediciones.filter(e => e.email === p.email), ahora, (datos.ausencias || []).filter(a => a.email === p.email)) }))
  }, [personas, datos, buscar, ahora, desde, hasta])

  // Ahora mismo
  const estadoHoy = useMemo(() => {
    if (!deHoy) return null
    const out = { dentro: [], salieron: [], sin: [], ausentes: [] }
    for (const p of personas) {
      const fs = deHoy.checadas.filter(c => c.email === p.email && c.fecha === hoy)
      const a = fs.find(abierta)
      const aus = (deHoy.ausencias || []).find(x => x.email === p.email && x.inicio <= hoy && x.fin >= hoy)
      if (a) out.dentro.push({ p, desde: a.entrada })
      else if (fs.length) out.salieron.push({ p, desde: fs.map(f => f.salida).sort().at(-1) })
      else if (aus) out.ausentes.push({ p, motivo: motivoAusencia(aus.motivo_id)?.nombre || 'Ausencia' })
      else out.sin.push({ p })
    }
    return out
  }, [deHoy, personas])

  const tot = filas.reduce((s, f) => ({ ms: s.ms + f.r.ms, esp: s.esp + f.r.esperadasFecha, dif: s.dif + f.r.diferencia, ed: s.ed + f.r.editados, sin: s.sin + f.r.sinSalida }), { ms: 0, esp: 0, dif: 0, ed: 0, sin: 0 })
  const sel = persona && filas.find(f => f.p.email === persona)
  const diasSel = sel?.r.dias || []
  const iAbierto = diasSel.findIndex(d => d.fecha === abierto)

  return (
    <>
      {estadoHoy && (
        <section className="ahora-chk">
          <div className="titulo">Ahora · {textoDia(hoy)}</div>
          <div className="columnas">
            <div className="col dentro"><div className="cab"><span className="pt" />Dentro <b>{estadoHoy.dentro.length}</b></div>{estadoHoy.dentro.map(x => <span key={x.p.email} className="persona-chip">{x.p.nombre} <i>desde {hhmm(x.desde)}</i></span>)}</div>
            <div className="col salieron"><div className="cab"><span className="pt" />Ya salieron <b>{estadoHoy.salieron.length}</b></div>{estadoHoy.salieron.map(x => <span key={x.p.email} className="persona-chip">{x.p.nombre} <i>{hhmm(x.desde)}</i></span>)}</div>
            <div className="col sin"><div className="cab"><span className="pt" />Sin checar hoy <b>{estadoHoy.sin.length}</b></div>{estadoHoy.sin.map(x => <span key={x.p.email} className="persona-chip">{x.p.nombre}</span>)}{estadoHoy.ausentes.length > 0 && <div className="ausentes-hoy">Ausentes: {estadoHoy.ausentes.map(x => <span key={x.p.email} className="persona-chip aus">{x.p.nombre} <i>{x.motivo}</i></span>)}</div>}</div>
          </div>
        </section>
      )}

      <SelectorMes mes={mes} setMes={m => { setMes(m); setPersona(null) }} ayuda="Clic en una persona para ver sus días; clic en un día para ver el detalle o editarlo" />
      <div className="kpis-proy">
        <div className="stat-box"><div className="stat-label">Horas del equipo</div><div className="stat-value green">{textoHoras(tot.ms)}</div><div className="stat-sub">{textoMes(mes)}</div></div>
        <div className="stat-box"><div className="stat-label">Contra lo esperado</div><div className="stat-value"><Dif ms={tot.dif} /></div><div className="stat-sub">hasta ayer · {Math.round(tot.esp / H)} h esperadas</div></div>
        <div className="stat-box"><div className="stat-label">Días editados</div><div className="stat-value">{tot.ed}</div><div className="stat-sub">marcados como EDITADO</div></div>
        <div className="stat-box"><div className="stat-label">Sin salida</div><div className="stat-value" style={{ color: tot.sin ? '#9A5B00' : undefined }}>{tot.sin}</div><div className="stat-sub">franjas por corregir</div></div>
      </div>
      <div className="barra-mes-chk">
        <input className="buscar-chk" placeholder="Buscar persona, área o puesto…" value={buscar} onChange={e => setBuscar(e.target.value)} />
        <button className="btn btn-outline btn-sm" disabled={!datos?.eventos?.length} onClick={() => descargarTexto(csvRegistro(datos.eventos, nombrePorEmail), `registro-jornada-bea-${mes}.csv`)} title="Registro de jornada de todo el equipo (art. 132 fr. XXXIV LFT)">⬇ Registro del equipo ({textoMes(mes)})</button>
      </div>
      {!datos ? <div className="vacio-chk">Cargando…</div> : (
        <div className="tabla-chk-wrap" style={{ marginTop: 10 }}>
          <table className="tabla-chk admin">
            <thead><tr><th>Persona</th><th className="num">Horas</th><th className="num">Esperadas</th><th className="num">Diferencia</th><th className="num">Días</th><th>Avisos</th></tr></thead>
            <tbody>
              {filas.map(({ p, r }) => {
                const ab = persona === p.email
                return [
                  <tr key={p.email} className={`persona ${ab ? 'abierta' : ''} ${r.ms ? '' : 'sin-horas'}`} onClick={() => setPersona(ab ? null : p.email)}>
                    <td><span className="flecha">{ab ? '▾' : '▸'}</span> <strong>{p.nombre}</strong><div className="sub">{[p.area, p.puesto].filter(Boolean).join(' · ')}</div></td>
                    <td className="num"><strong>{textoHoras(r.ms)}</strong></td>
                    <td className="num">{Math.round(r.esperadasFecha / H)} h</td>
                    <td className="num"><Dif ms={r.diferencia} /></td>
                    <td className="num">{r.trabajados}</td>
                    <td className="marcas">{r.editados > 0 && <span className="editado">{r.editados} EDITADO</span>}{r.sinSalida > 0 && <span className="aviso-sin">⚠ {r.sinSalida} sin salida</span>}</td>
                  </tr>,
                  ab && <tr key={p.email + '-d'} className="detalle"><td colSpan={6}>
                    <div className="barra-persona-chk">
                      <button className="btn btn-outline btn-sm" onClick={() => {
                        const ev = (datos.eventos || []).filter(e => e.email === p.email)
                        descargarTexto(csvJornada(r.dias, p.nombre, p.email), `jornada-${p.email.split('@')[0]}-${mes}.csv`)
                        if (ev.length) descargarTexto(csvRegistro(ev, nombrePorEmail), `registro-${p.email.split('@')[0]}-${mes}.csv`)
                      }}>⬇ Registro de {p.nombre.split(' ')[0]} ({textoMes(mes)})</button>
                    </div>
                    <TablaPresencia dias={r.dias} alAbrir={setAbierto} />
                  </td></tr>,
                ]
              })}
            </tbody>
          </table>
        </div>
      )}

      {abierto && sel && (
        <PanelDiaChecador
          key={persona + abierto}
          dia={diasSel[iAbierto] || resumenDia(abierto, [], [], ahora)}
          email={sel.p.email} nombre={sel.p.nombre} nombrePorEmail={nombrePorEmail} modo={sel.p.email === yo ? 'propio' : 'rh'}
          eventos={(datos.eventos || []).filter(e => e.email === sel.p.email && e.fecha === abierto)} correcciones={(datos.correcciones || []).filter(c => c.email === sel.p.email && c.fecha === abierto)}
          onCerrar={() => setAbierto(null)} onGuardado={cargar}
          anterior={iAbierto >= 0 && iAbierto < diasSel.length - 1 ? () => setAbierto(diasSel[iAbierto + 1].fecha) : null}
          siguiente={iAbierto > 0 ? () => setAbierto(diasSel[iAbierto - 1].fecha) : null}
        />
      )}
    </>
  )
}

/** Días propios de BEA: festivos (no se trabaja), eventos y los periodos de Winter / Summer break. Solo administradores (RH, PMO, Dirección). */
function CalendarioBea({ dias, alCambiar }) {
  const vacio = { fecha: '', hasta: '', nombre: '', tipo: 'festivo' }
  const [nuevo, setNuevo] = useState(vacio)
  const [verPasados, setVerPasados] = useState(false)
  const hoy = diaIso()
  const esPeriodo = ['winter', 'summer'].includes(nuevo.tipo)
  // Días seguidos del mismo tipo y nombre se muestran como un solo periodo
  const grupos = []
  const periodos = dias.filter(d => ['winter', 'summer'].includes(d.tipo)), otros = dias.filter(d => !['winter', 'summer'].includes(d.tipo))
  for (const d of [...periodos, ...otros]) {
    const g = grupos.at(-1)
    if (g && ['winter', 'summer'].includes(d.tipo) && g.tipo === d.tipo && g.nombre === d.nombre && d.fecha <= sumarDias(g.hasta, 4)) { g.hasta = d.fecha; g.fechas.push(d.fecha) }
    else grupos.push({ ...d, hasta: d.fecha, fechas: [d.fecha] })
  }
  grupos.sort((a, b) => a.fecha.localeCompare(b.fecha))
  const lista = grupos.filter(g => verPasados || g.hasta >= hoy)
  async function agregar() {
    const nombre = nuevo.nombre.trim() || (esPeriodo ? TEMPORADAS[nuevo.tipo].nombre : '')
    if (!nuevo.fecha || !nombre) { toast('Pon la fecha y el nombre', true); return }
    const hasta = esPeriodo && nuevo.hasta ? nuevo.hasta : nuevo.fecha
    if (hasta < nuevo.fecha) { toast('La fecha final va después de la inicial', true); return }
    if (diasEntre(nuevo.fecha, hasta).length > 62) { toast('Un periodo puede durar hasta 2 meses', true); return }
    // Un periodo no pisa los festivos ni eventos que ya están marcados (p. ej. Navidad dentro del Winter break)
    const ocupados = new Set(esPeriodo ? dias.filter(d => !['winter', 'summer'].includes(d.tipo)).map(d => d.fecha) : [])
    const filas = diasEntre(nuevo.fecha, hasta).filter(fecha => !ocupados.has(fecha)).map(fecha => ({ fecha, nombre, tipo: nuevo.tipo }))
    if (!filas.length) { toast('Esos días ya están marcados como festivos o eventos', true); return }
    const { error } = await supabase.from('calendario_bea').upsert(filas)
    if (error) {
      toast(/calendario_bea_tipo_check/.test(error.message) ? 'Falta correr en Supabase la migración migration_2026_12_winter_summer.sql' : 'No se pudo guardar: ' + error.message, true)
      return
    }
    toast(filas.length > 1 ? `${filas.length} días agregados al calendario ✓` : 'Día agregado al calendario ✓'); setNuevo(vacio); alCambiar()
  }
  async function quitar(g) {
    const texto = g.fechas.length > 1 ? `del ${textoDiaLargo(g.fecha)} al ${textoDiaLargo(g.hasta)}` : textoDiaLargo(g.fecha)
    if (!window.confirm(`¿Quitar ${texto} (${g.nombre}) del calendario de BEA?`)) return
    const { error } = await supabase.from('calendario_bea').delete().in('fecha', g.fechas)
    if (error) { toast('No se pudo quitar: ' + error.message, true); return }
    alCambiar()
  }
  return (
    <section className="calendario-bea">
      <div className="section-header" style={{ marginTop: 4 }}><span className="section-title">📅 Calendario de BEA</span></div>
      <p className="ayuda" style={{ margin: '0 0 10px' }}>
        Además de los festivos de ley. <strong>Festivo</strong>: no se trabaja (no cuenta en horas esperadas). <strong>Evento</strong>: día normal, solo se marca.{' '}
        <strong>Winter / Summer break</strong>: un periodo en naranja en el calendario de todos. Para dar a elegir, agrega varios periodos con el mismo nombre
        (p. ej. 21–22 dic y 28–29 dic): a cada persona le parpadean las opciones hasta que elige una, y su elección llega a Por aprobar.
      </p>
      <div className="cal-bea-alta">
        <select value={nuevo.tipo} onChange={e => setNuevo(n => ({ ...n, tipo: e.target.value }))} aria-label="Tipo">
          <option value="festivo">Festivo</option><option value="evento">Evento</option>
          <option value="winter">❄ Winter break</option><option value="summer">☀ Summer break</option>
        </select>
        <input type="date" value={nuevo.fecha} onChange={e => setNuevo(n => ({ ...n, fecha: e.target.value }))} aria-label={esPeriodo ? 'Desde' : 'Fecha'} title={esPeriodo ? 'Desde' : 'Fecha'} />
        {esPeriodo && <input type="date" value={nuevo.hasta} min={nuevo.fecha || undefined} onChange={e => setNuevo(n => ({ ...n, hasta: e.target.value }))} aria-label="Hasta" title="Hasta" />}
        <input className="nombre" placeholder={esPeriodo ? TEMPORADAS[nuevo.tipo].nombre : 'Nombre (ej. Asueto Noche Buena)'} value={nuevo.nombre} onChange={e => setNuevo(n => ({ ...n, nombre: e.target.value }))} aria-label="Nombre" />
        <button className="btn btn-primary btn-sm" onClick={agregar}>＋ Agregar</button>
      </div>
      <ul className="cal-bea-lista">
        {lista.length === 0 && <li className="vacio">No hay días próximos.</li>}
        {lista.map(g => (
          <li key={g.fecha} className={g.hasta < hoy ? 'pasado' : ''}>
            <span className="fecha">{textoDia(g.fecha)}{g.fechas.length > 1 ? ` – ${textoDia(g.hasta)}` : ''} {g.hasta.slice(0, 4)}</span>
            <span className={g.tipo === 'festivo' ? 'chip-tipo' : TEMPORADAS[g.tipo] ? `chip-temporada ${g.tipo}` : 'chip-evento'}>{TEMPORADAS[g.tipo]?.nombre || g.tipo}</span>
            <span className="nombre">{g.nombre}{g.fechas.length > 1 ? <span className="sub"> · {g.fechas.length} días</span> : ''}{TEMPORADAS[g.tipo] && (() => {
              const ops = grupos.filter(x => x.tipo === g.tipo && x.nombre === g.nombre && x.hasta >= hoy)
              return ops.length > 1 && g.hasta >= hoy ? <span className="sub"> · opción {ops.indexOf(g) + 1} de {ops.length}</span> : null
            })()}</span>
            <button className="quitar" onClick={() => quitar(g)} aria-label={`Quitar ${g.nombre}`}>✕</button>
          </li>
        ))}
      </ul>
      <button className="link-chk" onClick={() => setVerPasados(v => !v)}>{verPasados ? 'Ocultar pasados' : 'Ver también los pasados'}</button>
    </section>
  )
}

export default function Checador() {
  const navigate = useNavigate()
  const { profile } = useAuth()
  const email = (profile?.email || '').toLowerCase()
  const [admin, setAdmin] = useState(false)
  const [veDiario, setVeDiario] = useState(false)
  const [params, setParams] = useSearchParams()
  const tab = params.get('tab') || 'mio'
  const setTab = t => setParams(t === 'mio' ? {} : { tab: t }, { replace: true })
  const [sub, setSub] = useState(() => params.get('sub') || 'presencia')
  const subPedida = params.get('sub')
  useEffect(() => { if (subPedida) setSub(subPedida) }, [subPedida, params])

  const [gente, setGente] = useState([])
  const [calendario, setCalendario] = useState(null)
  const [motivos, setMotivos] = useState(null)
  const [sinVer, setSinVer] = useState(0)
  async function cargarCalendario() {
    const { data } = await supabase.from('calendario_bea').select('*').order('fecha')
    setCalendarioBea(data || []); setCalendario(data || [])
  }
  async function recargarMotivos() {
    try { const m = await cargarMotivos(); setMotivosAusencia(m); setMotivos(m) } catch { setMotivosAusencia([]); setMotivos([]) }
  }
  const contarSinVer = () => email && anunciosSinVer(email).then(setSinVer).catch(() => {})
  useEffect(() => { cargarCalendario(); recargarMotivos() }, [])
  useEffect(() => { if (email) { supabase.rpc('es_admin_checador').then(({ data }) => setAdmin(!!data)); puedeVerReporteDiario().then(setVeDiario); contarSinVer() } }, [email])
  useEffect(() => { cargarGente().then(setGente) }, [])

  const nombres = useMemo(() => Object.fromEntries(gente.map(d => [d.email, d.nombre])), [gente])
  const personas = useMemo(() => gente.filter(g => g.activo !== false).sort((a, b) => (a.nombre || '').localeCompare(b.nombre || '', 'es')), [gente])
  const esJefe = tengoEquipo(email, gente)
  const listo = email && calendario && motivos
  const pestanas = [
    ['mio', 'Hoy'],
    ['perfil', esJefe || admin || veDiario ? 'Perfiles' : 'Mi perfil'],
    ['ausencias', 'Vacaciones y permisos'],
    ['cumplimiento', 'Cumplimiento'],
    ['anuncios', <>Anuncios{sinVer > 0 && <b className="badge-nuevo">{sinVer}</b>}</>],
    ...(veDiario ? [['reporte', 'Reporte']] : []),
    ...(!admin && esJefe ? [['equipo', 'Mi equipo']] : []),
    ...(admin ? [['admin', 'Equipo']] : []),
  ]

  let contenido = null
  if (listo) {
    if (tab === 'perfil') contenido = <PerfilChecador yo={email} gente={gente} admin={admin} veTodos={veDiario} />
    else if (tab === 'ausencias') contenido = <MisAusencias email={email} motivos={motivos} nombres={nombres} gente={gente} />
    else if (tab === 'equipo' && esJefe && !admin) contenido = <Aprobaciones yo={email} motivos={motivos} nombres={nombres} gente={gente} admin={false} />
    else if (tab === 'reporte' && veDiario) contenido = <ReporteChecador />
    else if (tab === 'cumplimiento') contenido = <ControlCumplimiento yo={email} />
    else if (tab === 'anuncios') contenido = <Anuncios email={email} admin={admin} nombres={nombres} personas={personas} alCambiarVistos={contarSinVer} />
    else if (tab === 'admin' && admin) contenido = (
      <>
        <div className="subpestanas-rh principal">
          {[['presencia', 'Presencia'], ['ausencias', 'Vacaciones y ausencias'], ['calendario', 'Calendario de BEA']].map(([k, t]) => (
            <button key={k} className={sub === k ? 'activa' : ''} onClick={() => setSub(k)}>{t}</button>
          ))}
        </div>
        {sub === 'presencia' && <AdminChecador key={calendario.length} yo={email} />}
        {sub === 'ausencias' && <AdminAusencias yo={email} motivos={motivos} recargarMotivos={recargarMotivos} nombres={nombres} personas={personas} gente={gente} />}
        {sub === 'calendario' && <CalendarioBea dias={calendario} alCambiar={cargarCalendario} />}
      </>
    )
    else contenido = <MiChecador email={email} nombre={profile?.nombre || email} nombrePorEmail={nombres} irA={setTab} />
  }

  return (
    <div className="main">
      <div className="breadcrumb">
        <a onClick={() => navigate('/proyectos')}>Mis Proyectos</a><span className="sep">›</span><span className="current">Checador</span>
      </div>
      <div className="cab-checador">
        <h1 className="page-title">Checador</h1>
        <nav className="tabs-chk" role="tablist">
          {pestanas.map(([k, t]) => <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'activa' : ''} onClick={() => setTab(k)}>{t}</button>)}
        </nav>
      </div>
      {contenido || <div className="vacio-chk">Cargando…</div>}
    </div>
  )
}
