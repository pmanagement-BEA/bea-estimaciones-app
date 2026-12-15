// Presentación de Indicadores del mes (RC-DI-05), con el formato de la que se presentaba en junta:
// láminas 4:3 (10 × 7.5 in), portada, temas clave, resumen, lo que requiere atención y, por área,
// separador, temas clave del área, top 10 de proyectos y tabla de indicadores contra el mes anterior.
// Se imprime cuando las nueve áreas enviaron su captura o ya cerró el plazo (las que faltan salen como "No enviado a tiempo").
import { estaCerrado } from '../lib/cierreIndicadores'
import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useAuth } from '../hooks/useAuth'
import { useVeDesempeno } from '../hooks/useVeDesempeno'
import { cargarIndicadores, SECCIONES_IND, pctTxt } from '../lib/indicadores'
import { armarReporte, valorTxt, metaTxt, formato } from '../lib/indicadoresReporte'
import { mesIso, sumarMeses, textoMes } from '../lib/proyecciones'

const BASE = import.meta.env.BASE_URL
const mesAnteriorDe = () => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - 1); return mesIso(d) }
const trozos = (l, n) => Array.from({ length: Math.ceil(l.length / n) }, (_, k) => l.slice(k * n, k * n + n))
const FONDOS = ['inicio_1_oscuro', 'inicio_2_oscuro', 'inicio_3_oscuro', 'inicio_4_oscuro']

function Pie() {
  return (
    <div className="lm-pie">
      <span><img src={`${BASE}formatos/logo-bea.png`} alt="" /> Bioconstrucción y Energía Alternativa</span>
      <span>01-800-BEA-LEED · www.bioconstruccion.com.mx</span>
    </div>
  )
}
function Lamina({ titulo, children, clase = '', borrador }) {
  return (
    <div className={`lm ${clase}`}>
      {borrador && <div className="lm-borrador">Borrador</div>}
      {titulo && <div className="lm-tit">{titulo}</div>}
      <div className="lm-cuerpo">{children}</div>
      {clase !== 'lm-portada' && clase !== 'lm-sep' && <Pie />}
    </div>
  )
}
const celdaTono = t => (t === 'ok' ? 'v' : t === 'medio' ? 'a' : t === 'mal' ? 'r' : '')

function temasDe(texto) {
  return String(texto || '').split(/\n\s*\n/).map(p => p.trim()).filter(Boolean).slice(0, 6).map(p => {
    const [primera, ...resto] = p.split('\n')
    return resto.length ? { t: primera.replace(/:$/, ''), b: resto.join(' ') } : primera.length < 70 && primera.includes(':') ? { t: primera.split(':')[0], b: primera.split(':').slice(1).join(':') } : { t: '', b: primera }
  })
}

export default function IndicadoresPresentacion() {
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const mes = params.get('mes') || mesAnteriorDe()
  const { profile } = useAuth()
  const permiso = useVeDesempeno(profile?.email)
  const [crudo, setCrudo] = useState(null)
  const [error, setError] = useState('')
  useEffect(() => { if (permiso) cargarIndicadores(mes).then(setCrudo).catch(e => setError(e.message || String(e))) }, [permiso, mes])
  const rep = useMemo(() => { try { return crudo ? armarReporte(crudo) : null } catch (e) { return { error: e.message } } }, [crudo])

  if (permiso == null) return <div className="main"><div className="spinner" /></div>
  if (!permiso) return <div className="main"><div className="empty-state"><h3>Presentación de indicadores</h3><p>Solo la ven coordinadores, área administrativa y Dirección.</p></div></div>
  if (error || rep?.error) return <div className="main"><div className="card dsp-error">No se pudo armar: {error || rep.error}</div></div>
  if (!rep) return <div className="main"><div className="spinner" /></div>

  const envios = crudo.envios && !crudo.envios._sinTabla ? crudo.envios : {}
  const enviadas = SECCIONES_IND.filter(s => envios[s.id]?.estado === 'enviada').length
  const cerrado = estaCerrado(crudo.captura, mes)
  const lista = enviadas === SECCIONES_IND.length || cerrado
  const borrador = !lista
  const ant = textoMes(rep.ant).split(' ')[0]
  const act = textoMes(mes).split(' ')[0]
  let temas = []
  try { temas = JSON.parse(crudo.captura?.['temas:mes']?.texto || '[]').filter(t => t.titulo || t.texto) } catch { temas = [] }
  const imprimir = () => {
    document.body.classList.add('imprimiendo-pres')
    const fin = () => { document.body.classList.remove('imprimiendo-pres'); window.removeEventListener('afterprint', fin) }
    window.addEventListener('afterprint', fin)
    setTimeout(() => window.print(), 200)
  }

  const laminas = []
  laminas.push(
    <Lamina key="portada" clase="lm-portada" borrador={borrador}>
      <img className="lm-logo" src={`${BASE}formatos/logo-bea.png`} alt="BEA Bioconstrucción y Energía Alternativa" />
      <div className="lm-p1">Reporte de indicadores</div>
      <div className="lm-p2">{textoMes(mes)}</div>
      <div className="lm-p3">(presentados en {textoMes(sumarMeses(mes, 1))})</div>
      <div className="lm-p4">RC-DI-05 Rev. 0-07/19</div>
    </Lamina>,
  )
  laminas.push(
    <Lamina key="temas" titulo={`Temas clave del mes · ${act}`} borrador={borrador}>
      {crudo.captura?.titular?.texto && <p className="lm-titular">{crudo.captura.titular.texto}</p>}
      {temas.length ? <ul className="lm-temas">{temas.map((t, k) => <li key={k}><div><b>{t.titulo}</b><span>{t.texto}</span></div>{t.estado && <em>{t.estado}</em>}</li>)}</ul> : <p className="lm-vacio">Dirección aún no captura los temas clave del mes.</p>}
    </Lamina>,
  )
  laminas.push(
    <Lamina key="resumen" titulo="Resumen ejecutivo" borrador={borrador}>
      <div className="lm-figs">
        {rep.figs.map(f => <div key={f.id} className={`lm-fig ${f.tono}`}><span>{f.nombre}</span><b>{f.valor}</b><small>{[f.cambio, f.meta].filter(Boolean).join(' · ')}</small></div>)}
      </div>
      <div className="lm-lect">{rep.lecturas.slice(0, 4).map(l => <div key={l.t}><b>{l.t}</b> <span className={l.tono}>{l.v}</span><p>{l.w}</p></div>)}</div>
    </Lamina>,
  )
  trozos(rep.rojos, 7).forEach((g, k) => laminas.push(
    <Lamina key={'rojos' + k} titulo={`Requiere atención${k ? ' (cont.)' : ''}`} borrador={borrador}>
      <table className="lm-tabla"><thead><tr><th>Indicador</th><th>Área</th><th>{ant}</th><th>{act}</th><th>Meta</th><th>Responsable y causa</th></tr></thead>
        <tbody>{g.map(({ i, sec }) => <tr key={i.id}><td className="lm-ind">{i.nombre}</td><td>{sec.corto}</td><td className="c">{formato(i, i.anterior)}</td><td className="c r">{valorTxt(i)}</td><td className="c">{metaTxt(i)}</td><td><b>{sec.responsable}:</b> {i.comentario || 'Sin causa capturada'}</td></tr>)}</tbody></table>
    </Lamina>,
  ))

  rep.secciones.forEach((s, k) => {
    laminas.push(
      <Lamina key={s.id + '-sep'} clase="lm-sep" borrador={borrador}>
        <img className="lm-fondo" src={`${BASE}fondos/${FONDOS[k % FONDOS.length]}.webp`} alt="" />
        <div className="lm-sep-t">{s.nombre}</div>
        {cerrado && envios[s.id]?.estado !== 'enviada' && <div className="lm-noenviado">No enviado a tiempo · los datos automáticos sí se incluyen</div>}
        <div className="lm-sep-pie"><img src={`${BASE}bea_logo_blanco.png`} alt="" /><span>01-800-BEA-LEED · www.bioconstruccion.com.mx</span></div>
      </Lamina>,
    )
    const tm = temasDe(s.comentario?.texto)
    if (tm.length) laminas.push(
      <Lamina key={s.id + '-temas'} titulo={`Temas clave del mes: ${s.corto}`} borrador={borrador}>
        <div className={`lm-cards n${tm.length}`}>{tm.map((t, j) => <div key={j} className="lm-card"><h4>{j + 1}. {t.t || 'Tema'}</h4><p>{t.b}</p></div>)}</div>
      </Lamina>,
    )
    const top = rep.top[s.id]
    if (top?.length) laminas.push(
      <Lamina key={s.id + '-top'} titulo={`GTO-A-01-${s.sufijo || s.id.toUpperCase()} · Proyectos top ${top.length}`} borrador={borrador}>
        <table className="lm-tabla lm-top"><thead><tr><th>#</th><th>Proyecto</th>{rep.meses.map(m => <th key={m}>{s.sufijo} ({textoMes(m).slice(0, 3).toUpperCase()})</th>)}</tr></thead>
          <tbody>{top.map((f, j) => <tr key={f.clave}><td className="c">{j + 1}</td><td>{f.titulo}</td>{f.valores.map((v, q) => <td key={q} className={`c ${v == null ? '' : v >= 95 ? 'tv' : v >= 90 ? 'ta' : 'tr'}`}>{v == null ? '—' : pctTxt(v, 2)}</td>)}</tr>)}</tbody></table>
      </Lamina>,
    )
    const inds = s.indicadores.filter(i => !i.esMeta)
    trozos(inds, 6).forEach((g, j) => laminas.push(
      <Lamina key={s.id + '-ind' + j} titulo={`Indicadores ${s.corto}${j ? ' (cont.)' : ''}`} borrador={borrador}>
        <table className="lm-tabla lm-ind-t">
          <thead><tr><th>Indicador</th><th>Monitoreo</th><th>Serie</th><th>{ant}</th><th>{act}</th><th>Comentarios</th><th>Fecha límite</th></tr></thead>
          <tbody>{g.map(i => [
            <tr key={i.id + 'a'}><td rowSpan={2} className="lm-ind">{/^[A-Z]{2,}-/.test(i.codigo || '') ? `${i.codigo} ` : ''}{i.nombre}</td><td rowSpan={2} className="c">{(i.frecuencia || 'Mensual').toUpperCase()}</td><td className="c">Actual</td><td className="c">{formato(i, i.anterior)}</td><td className={`c ${celdaTono(i.tono)}`}>{valorTxt(i)}</td><td rowSpan={2}>{i.comentario || (i.fuente === 'auto' ? i.nota : '')}</td><td rowSpan={2} className="c">{i.fechaLimite || ''}</td></tr>,
            <tr key={i.id + 'b'}><td className="c">Objetivo</td><td className="c" colSpan={2}>{metaTxt(i)}</td></tr>,
          ])}</tbody>
        </table>
      </Lamina>,
    ))
  })

  return (
    <div className="main pres">
      <div className="page-header no-print">
        <div>
          <h1 className="page-title">Presentación <span className="accent">de indicadores</span></h1>
          <div className="page-subtitle">{textoMes(mes)} · {laminas.length} láminas · {lista ? (enviadas < SECCIONES_IND.length ? `lista: ${enviadas} de ${SECCIONES_IND.length} áreas a tiempo` : 'lista para imprimir') : `borrador: van ${enviadas} de ${SECCIONES_IND.length} áreas enviadas`}</div>
        </div>
        <div className="flex" style={{ gap: 8 }}>
          <button className="btn btn-outline" onClick={() => navigate('/indicadores')}>Volver</button>
          <button className="btn btn-primary" onClick={imprimir} disabled={!lista} title={lista ? 'Imprimir o guardar como PDF' : 'Se libera cuando las nueve áreas envían o cierra la captura'}>Imprimir / PDF</button>
        </div>
      </div>
      <div className="pres-laminas">{laminas}</div>
    </div>
  )
}
