import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../lib/supabase'
import { cargarChecadas, resumenPeriodo, csvJornada, csvRegistro, diaIso, sumarDias, hhmm, horasDelDia, incidenciasDia } from '../lib/checador'
import { cargarJSZip, cargarPDF, bajarArchivo } from '../lib/cargarModulo'
import { cargarEmpresa, cargarCurps } from '../lib/rh'
import { cargarGente } from '../lib/ausencias'
import { toast } from './Toast'

// Baúl del Checador: expediente de asistencia para una auditoría o un juicio laboral.
// LFT art. 804 fr. III: conservar los controles de asistencia el último año de la relación laboral y un año después de
// la baja (art. 805: si no se exhiben, se presume cierto lo que diga el trabajador). Art. 132 fr. XXXIV (desde el
// 1-ene-2027): registro electrónico de inicio y fin de jornada, que se entrega a la autoridad cuando lo pida.
// Nada de esto se puede borrar (candado en la base) y además se respalda cada noche.

const celda = v => { const t = v == null ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v); return /[",\n;]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t }
const aCsv = filas => {
  if (!filas.length) return '﻿sin registros\n'
  const cab = Object.keys(filas[0])
  return '﻿' + [cab.join(','), ...filas.map(f => cab.map(k => celda(f[k])).join(','))].join('\n')
}
const carpeta = n => String(n || 'sin nombre').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w .-]+/g, '').trim()
async function sha256(contenido) {
  const b = await crypto.subtle.digest('SHA-256', typeof contenido === 'string' ? new TextEncoder().encode(contenido) : contenido)
  return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('')
}
const fechaLarga = f => (f ? new Date(`${f}T12:00:00`).toLocaleDateString('es-MX', { day: 'numeric', month: 'short', year: 'numeric' }) : '—')

export default function BaulChecador({ yo }) {
  const hoy = diaIso()
  const [preset, setPreset] = useState('anio')
  const [rango, setRango] = useState({ desde: sumarDias(hoy, -365), hasta: hoy })
  const [filas, setFilas] = useState(undefined)
  const [sel, setSel] = useState(new Set())
  const [motivo, setMotivo] = useState('')
  const [armando, setArmando] = useState(false)
  const [historial, setHistorial] = useState([])

  const elegir = p => {
    setPreset(p)
    if (p === 'anio') setRango({ desde: sumarDias(hoy, -365), hasta: hoy })
    if (p === 'todo') setRango({ desde: '2020-01-01', hasta: hoy })
    if (p === 'mes') { const m = hoy.slice(0, 7); setRango({ desde: `${m}-01`, hasta: hoy }) }
  }
  const cargarHistorial = () => supabase.from('baul_descargas').select('*').order('en', { ascending: false }).limit(20).then(({ data }) => setHistorial(data || []))
  useEffect(() => {
    let vivo = true
    setFilas(undefined)
    supabase.rpc('baul_checador', { p_desde: rango.desde, p_hasta: rango.hasta }).then(({ data, error }) => {
      if (!vivo) return
      if (error) { setFilas(null); return }
      setFilas(data || []); setSel(new Set((data || []).filter(r => r.dias > 0 || r.eventos > 0).map(r => r.email)))
    })
    cargarHistorial()
    return () => { vivo = false }
  }, [rango.desde, rango.hasta])

  const totales = useMemo(() => (filas || []).reduce((t, r) => ({ dias: t.dias + r.dias, eventos: t.eventos + r.eventos, rotas: t.rotas + (r.cadena_integra === false ? 1 : 0), bajas: t.bajas + (r.activo ? 0 : 1) }), { dias: 0, eventos: 0, rotas: 0, bajas: 0 }), [filas])

  if (filas === null) return <div className="card">Falta correr <code>supabase/migration_2026_12_baul_checador.sql</code> en Supabase, o tu cuenta no es de RH ni de Dirección General.</div>

  async function descargar() {
    const elegidas = (filas || []).filter(r => sel.has(r.email))
    if (!elegidas.length) { toast('Elige al menos a una persona', true); return }
    setArmando(true)
    try {
      const [d, empresa, curps, gente, JSZip, pdf] = await Promise.all([
        cargarChecadas({ desde: rango.desde, hasta: rango.hasta }), cargarEmpresa(), cargarCurps(), cargarGente(), cargarJSZip(), cargarPDF(),
      ])
      const nombres = Object.fromEntries(filas.map(r => [r.email, r.nombre]))
      const puestos = Object.fromEntries(gente.map(g => [String(g.email).toLowerCase(), g.puesto || '']))
      const patron = { razon_social: empresa.empresa_razon_social || '', rfc: empresa.empresa_rfc || '', registro_patronal: empresa.empresa_registro_patronal || '' }
      const hH = ms => (ms / 3600000).toFixed(2)
      const zip = new JSZip()
      const archivos = []
      const poner = async (ruta, texto) => { zip.file(ruta, texto); archivos.push([ruta, await sha256(texto)]) }
      const indice = []
      for (const p of elegidas) {
        const de = x => x.email === p.email
        const dir = carpeta(p.nombre)
        const r = resumenPeriodo(rango.desde, rango.hasta, d.checadas.filter(de), d.ediciones.filter(de), Date.now(), (d.ausencias || []).filter(de))
        const trabajador = { nombre: p.nombre, curp: curps?.[p.email] || '', puesto: puestos[p.email] || '', correo: p.email, area: p.area || '', estado: p.activo ? 'Activo' : 'Baja' }
        const dias = [...r.dias].reverse().map(x => ({
          fecha: x.fecha, tipo_dia: x.tipo, entrada: x.entrada ? hhmm(x.entrada) : '', salida: x.salida && x.salida !== 'ahora' ? hhmm(x.salida) : '',
          horas: +hH(x.ms), horas_normales: +hH(horasDelDia(x).normales), horas_extra: +hH(horasDelDia(x).extra),
          franjas: x.franjas.map(f => ({ entrada: hhmm(f.entrada), salida: f.salida ? hhmm(f.salida) : '' })), incidencias: incidenciasDia(x),
        }))
        await poner(`${dir}/jornada.csv`, csvJornada(r.dias, p.nombre, p.email))
        // JSON (formato electrónico que pide la STPS) con patrón, trabajador, días, eventos, correcciones y ausencias
        await poner(`${dir}/registro_jornada.json`, JSON.stringify({ patron, trabajador, periodo: rango, generado: new Date().toISOString(), dias,
          eventos: (d.eventos || []).filter(de), correcciones: (d.correcciones || []).filter(de), ausencias: (d.ausencias || []).filter(de) }, null, 2))
        // PDF imprimible del registro de jornada
        const doc = new pdf.jsPDF({ orientation: 'landscape', unit: 'pt', format: 'letter' })
        doc.setFontSize(13); doc.text('Registro de jornada', 40, 40)
        doc.setFontSize(9)
        doc.text(`Patrón: ${patron.razon_social || '[razón social pendiente]'} · RFC: ${patron.rfc || '—'} · Registro patronal: ${patron.registro_patronal || '—'}`, 40, 58)
        doc.text(`Trabajador: ${trabajador.nombre} · CURP: ${trabajador.curp || '—'} · Puesto: ${trabajador.puesto || '—'} · ${trabajador.estado}`, 40, 72)
        doc.text(`Periodo: ${rango.desde} a ${rango.hasta} · Generado: ${new Date().toLocaleString('es-MX', { timeZone: 'America/Monterrey' })} · Fundamento: LFT art. 132 fr. XXXIV y art. 804`, 40, 86)
        pdf.autoTable(doc, {
          startY: 98, styles: { fontSize: 7.5, cellPadding: 2.5 }, headStyles: { fillColor: [17, 17, 17] },
          head: [['Fecha', 'Tipo de día', 'Entrada', 'Salida', 'Horas', 'Normales', 'Extra', 'Franjas (descansos entre ellas)', 'Incidencias']],
          body: dias.map(x => [x.fecha, x.tipo_dia, x.entrada, x.salida, x.horas.toFixed(2), x.horas_normales.toFixed(2), x.horas_extra.toFixed(2), x.franjas.map(f => `${f.entrada}-${f.salida}`).join(' '), x.incidencias.join('; ')]),
        })
        const tot = dias.reduce((t, x) => ({ h: t.h + x.horas, e: t.e + x.horas_extra }), { h: 0, e: 0 })
        doc.text(`Total: ${tot.h.toFixed(2)} h · horas extra: ${tot.e.toFixed(2)} h · ${dias.filter(x => x.horas > 0).length} días con registro`, 40, (doc.lastAutoTable?.finalY || 110) + 16)
        const bin = new Uint8Array(doc.output('arraybuffer'))
        zip.file(`${dir}/registro_jornada.pdf`, bin); archivos.push([`${dir}/registro_jornada.pdf`, await sha256(bin)])
        await poner(`${dir}/registro_eventos.csv`, csvRegistro((d.eventos || []).filter(de), nombres))
        await poner(`${dir}/correcciones.csv`, aCsv((d.correcciones || []).filter(de)))
        await poner(`${dir}/ausencias.csv`, aCsv((d.ausencias || []).filter(de)))
        indice.push({ persona: p.nombre, curp: trabajador.curp, puesto: trabajador.puesto, correo: p.email, area: p.area || '', estado: p.activo ? 'Activo' : 'Baja', dias_con_registro: p.dias, eventos: p.eventos, primer_registro: p.primer_registro || '', ultimo_registro: p.ultimo_registro || '', cadena_integra: p.cadena_integra === false ? 'NO' : 'sí', carpeta: dir })
      }
      await poner('INDICE.csv', aCsv(indice))
      const generado = new Date().toLocaleString('es-MX', { timeZone: 'America/Monterrey' })
      const leeme = [
        'EXPEDIENTE DE CONTROL DE ASISTENCIA · Bioconstrucción y Energía Alternativa (BEA)',
        `Patrón: ${patron.razon_social || '[razón social pendiente]'} · RFC: ${patron.rfc || '—'} · Registro patronal: ${patron.registro_patronal || '—'}`,
        `Periodo: ${rango.desde} a ${rango.hasta} · Personas: ${elegidas.length} · Generado: ${generado} (hora de Monterrey) por ${yo}`,
        motivo.trim() ? `Motivo: ${motivo.trim()}` : '',
        '',
        'Fundamento: Ley Federal del Trabajo art. 804 fr. III (conservación de controles de asistencia: último año de la relación laboral y un año después) y art. 132 fr. XXXIV (registro electrónico de inicio y fin de jornada, vigente desde el 1 de enero de 2027).',
        '',
        'Contenido por persona:',
        '- registro_jornada.pdf: el registro de jornada imprimible, con datos del patrón y del trabajador (nombre, CURP, puesto).',
        '- registro_jornada.json: el mismo registro en formato electrónico (JSON), para entregarlo a la autoridad.',
        '- jornada.csv: cada día con entrada, salida, horas, horas normales, horas extra, descansos (franjas) e incidencias.',
        '- registro_eventos.csv: cada entrada, salida y corrección con la hora del servidor, origen, ubicación (si la persona la autorizó), dispositivo, quién la registró y su sello (hash SHA-256 encadenado con el evento anterior).',
        '- correcciones.csv: solicitudes de corrección con su motivo y quién las aprobó o rechazó.',
        '- ausencias.csv: vacaciones, permisos e incapacidades del periodo.',
        '',
        'INDICE.csv resume a cada persona e indica si su cadena de sellos está íntegra (si un registro se hubiera alterado, la cadena no cuadra).',
        'HUELLAS.txt trae la huella SHA-256 de cada archivo de este expediente: cualquier cambio posterior al archivo cambia su huella.',
        'Los registros originales no se pueden borrar ni modificar en la BEApp y se respaldan cada noche fuera del sistema.',
      ].filter(x => x !== null).join('\n')
      await poner('LEEME.txt', leeme)
      const huellas = archivos.map(([ruta, h]) => `${h}  ${ruta}`).join('\n')
      zip.file('HUELLAS.txt', huellas)
      const huellaTotal = await sha256(huellas)
      const nombre = `expediente-asistencia-BEA_${rango.desde}_a_${rango.hasta}.zip`
      const buf = await zip.generateAsync({ type: 'arraybuffer' })
      bajarArchivo(buf, nombre, 'application/zip')
      await supabase.from('baul_descargas').insert({ desde: rango.desde, hasta: rango.hasta, personas: elegidas.length, archivo: nombre, huella: huellaTotal, motivo: motivo.trim() })
      cargarHistorial()
      toast(`Expediente listo: ${elegidas.length} ${elegidas.length === 1 ? 'persona' : 'personas'} ✓`)
    } catch (e) { toast('No se pudo armar el expediente: ' + e.message, true) }
    setArmando(false)
  }

  const todos = filas || []
  const alternar = e => setSel(s => { const n = new Set(s); if (n.has(e)) n.delete(e); else n.add(e); return n })
  return (
    <div className="baul">
      <div className="card baul-ley">
        <div className="section-title">Baúl del Checador · conservación para auditoría</div>
        <p>Aquí se guarda y se descarga el registro de asistencia de cualquier periodo, incluso de quienes ya se fueron. La ley pide conservarlo <b>el último año de la relación laboral y un año después de la baja</b> (LFT art. 804) y, desde el <b>1 de enero de 2027</b>, el registro electrónico de entrada y salida se entrega a la autoridad cuando lo pida (art. 132 fr. XXXIV; multa de 250 a 5,000 UMA).</p>
        <p className="muted">En la BEApp estos registros no se pueden borrar ni cambiar: cada evento lleva un sello encadenado y las correcciones quedan aparte con quién las aprobó. Además se respaldan cada noche.</p>
      </div>

      <div className="baul-filtros">
        <div className="filtros-rh">
          {[['anio', 'Último año (art. 804)'], ['mes', 'Este mes'], ['todo', 'Todo el historial'], ['libre', 'Elegir fechas']].map(([k, t]) => <button key={k} className={preset === k ? 'activo' : ''} onClick={() => elegir(k)}>{t}</button>)}
        </div>
        {preset === 'libre' && (
          <div className="baul-fechas">
            <label>Desde <input type="date" value={rango.desde} max={rango.hasta} onChange={e => setRango(r => ({ ...r, desde: e.target.value }))} /></label>
            <label>Hasta <input type="date" value={rango.hasta} min={rango.desde} max={hoy} onChange={e => setRango(r => ({ ...r, hasta: e.target.value }))} /></label>
          </div>
        )}
        <span className="muted" style={{ fontSize: 12.5 }}>{fechaLarga(rango.desde)} a {fechaLarga(rango.hasta)}</span>
      </div>

      {filas === undefined ? <div className="spinner" /> : (
        <>
          <div className="baul-kpis">
            <div><b>{todos.length}</b><span>personas ({totales.bajas} de baja)</span></div>
            <div><b>{totales.dias}</b><span>días con registro</span></div>
            <div><b>{totales.eventos}</b><span>eventos sellados</span></div>
            <div className={totales.rotas ? 'mal' : 'ok'}><b>{totales.rotas ? `${totales.rotas} ⚠` : '✓'}</b><span>{totales.rotas ? 'cadenas con alteración' : 'cadenas íntegras'}</span></div>
          </div>
          <div className="table-wrap">
            <table className="cump-tabla">
              <thead><tr>
                <th><input type="checkbox" aria-label="Elegir a todos" checked={sel.size === todos.length && todos.length > 0} onChange={e => setSel(e.target.checked ? new Set(todos.map(r => r.email)) : new Set())} /></th>
                <th>Persona</th><th>Área</th><th>Estado</th><th className="num">Días</th><th className="num">Eventos</th><th>Primer registro</th><th>Último registro</th><th>Cadena de sellos</th>
              </tr></thead>
              <tbody>
                {todos.map(r => (
                  <tr key={r.email}>
                    <td><input type="checkbox" aria-label={`Elegir a ${r.nombre}`} checked={sel.has(r.email)} onChange={() => alternar(r.email)} /></td>
                    <td>{r.nombre}</td>
                    <td className="muted">{r.area}</td>
                    <td>{r.activo ? 'Activo' : <span className="mal">Baja</span>}</td>
                    <td className="num">{r.dias || '—'}</td>
                    <td className="num">{r.eventos || '—'}</td>
                    <td>{fechaLarga(r.primer_registro)}</td>
                    <td>{fechaLarga(r.ultimo_registro)}</td>
                    <td className={r.cadena_integra === false ? 'mal' : 'ok'}>{r.cadena_integra === false ? '⚠ Alterada' : '✓ Íntegra'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="baul-descarga">
            <input value={motivo} onChange={e => setMotivo(e.target.value)} placeholder="Motivo (opcional): ej. requerimiento de inspección STPS, juicio laboral…" maxLength={200} />
            <button className="btn btn-primary" onClick={descargar} disabled={armando}>{armando ? 'Armando expediente…' : `⬇ Descargar expediente (${sel.size})`}</button>
          </div>
          <p className="muted" style={{ fontSize: 12 }}>El ZIP trae por persona la jornada día por día, cada evento con su sello, las correcciones y las ausencias; más un índice, un LÉEME con el fundamento legal y la huella de cada archivo. Cada descarga queda registrada abajo.</p>
        </>
      )}

      {historial.length > 0 && (
        <details className="card" style={{ marginTop: 14 }}>
          <summary className="section-title" style={{ cursor: 'pointer' }}>Expedientes descargados ({historial.length})</summary>
          <div className="table-wrap" style={{ marginTop: 8 }}>
            <table className="cump-tabla">
              <thead><tr><th>Cuándo</th><th>Quién</th><th>Periodo</th><th className="num">Personas</th><th>Motivo</th><th>Huella</th></tr></thead>
              <tbody>{historial.map(h => (
                <tr key={h.id}><td>{new Date(h.en).toLocaleString('es-MX', { timeZone: 'America/Monterrey', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}</td><td>{h.por}</td><td>{h.desde} a {h.hasta}</td><td className="num">{h.personas}</td><td className="muted">{h.motivo}</td><td className="muted" title={h.huella}>{h.huella.slice(0, 12)}…</td></tr>
              ))}</tbody>
            </table>
          </div>
        </details>
      )}
    </div>
  )
}
