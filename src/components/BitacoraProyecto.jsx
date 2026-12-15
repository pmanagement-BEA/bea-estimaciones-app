import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { toast } from './Toast'

const ICONO = { alta: '🆕', estado: '🔁', pausa: '⏸', estimacion: '🧾', aditiva: '📋', equipo: '👥', nota: '📝', horas: '⏱' }
const fechaLarga = t => new Date(t).toLocaleDateString('es-MX', { timeZone: 'America/Monterrey', day: 'numeric', month: 'short', year: 'numeric' })
const horaCorta = t => new Date(t).toLocaleTimeString('es-MX', { timeZone: 'America/Monterrey', hour: '2-digit', minute: '2-digit' })
const mesDe = t => new Date(t).toLocaleDateString('es-MX', { timeZone: 'America/Monterrey', month: 'long', year: 'numeric' })

/** Línea de tiempo del proyecto: lo que le ha pasado (solo) y notas del equipo. */
export default function BitacoraProyecto({ projectId, puedeEscribir, nombres = {}, yo }) {
  const [filas, setFilas] = useState(null)
  const [nota, setNota] = useState('')
  const [guardando, setGuardando] = useState(false)
  const [filtro, setFiltro] = useState('todo')

  async function cargar() {
    const { data, error } = await supabase.from('proyecto_bitacora').select('*').eq('project_id', projectId).order('hecho_en', { ascending: false }).limit(500)
    setFilas(error ? false : data || [])
  }
  useEffect(() => { cargar() }, [projectId])

  async function agregar() {
    if (!nota.trim()) return
    setGuardando(true)
    const { error } = await supabase.from('proyecto_bitacora').insert({ project_id: projectId, tipo: 'nota', titulo: nota.trim().slice(0, 500), hecho_por: yo })
    setGuardando(false)
    if (error) { toast('No se guardó la nota: ' + error.message, true); return }
    setNota(''); toast('Nota agregada a la bitácora ✓'); cargar()
  }

  if (filas === false) return <div className="vacio-chk">La bitácora se activa al correr <code>migration_2026_12_proyecto_bitacora.sql</code>.</div>
  if (!filas) return <div className="vacio-chk">Cargando…</div>
  const vis = filas.filter(f => filtro === 'todo' || (filtro === 'notas' ? f.tipo === 'nota' : f.tipo !== 'nota'))
  const ultima = filas.find(f => f.tipo !== 'alta')
  const dias = ultima ? Math.floor((Date.now() - new Date(ultima.hecho_en)) / 86400000) : null
  let mesPrevio = null

  return (
    <div className="bitacora">
      {dias != null && dias > 30 && <div className="aviso-chk">⚠ Sin movimiento en la bitácora desde hace {dias} días. Si el proyecto sigue, deja una nota de cómo va; si se detuvo, cambia su estado en Configuración.</div>}
      {puedeEscribir && (
        <div className="bitacora-nota">
          <textarea rows={2} maxLength={500} value={nota} onChange={e => setNota(e.target.value)} placeholder="Agrega una nota: acuerdos con el cliente, por qué se detuvo, qué sigue…" />
          <button className="btn btn-primary btn-sm" onClick={agregar} disabled={guardando || !nota.trim()}>{guardando ? 'Guardando…' : 'Agregar nota'}</button>
        </div>
      )}
      <div className="filtros-rh">
        {[['todo', 'Todo'], ['eventos', 'Movimientos'], ['notas', 'Notas']].map(([k, t]) => <button key={k} className={filtro === k ? 'activo' : ''} onClick={() => setFiltro(k)}>{t}</button>)}
      </div>
      {vis.length === 0 ? <div className="vacio-chk">Nada por aquí todavía.</div> : (
        <ol className="bitacora-lista">
          {vis.map(f => {
            const mes = mesDe(f.hecho_en)
            const cab = mes !== mesPrevio ? (mesPrevio = mes) : null
            return [
              cab && <li key={'m' + f.id} className="bitacora-mes">{cab}</li>,
              <li key={f.id} className={`bitacora-item ${f.tipo}`}>
                <span className="ico" aria-hidden="true">{ICONO[f.tipo] || '•'}</span>
                <div className="txt">
                  <div className="titulo">{f.titulo}</div>
                  {f.detalle?.motivo && f.tipo !== 'nota' && <div className="sub">Motivo: {f.detalle.motivo}</div>}
                  <div className="sub">{fechaLarga(f.hecho_en)} · {horaCorta(f.hecho_en)}{f.hecho_por && !['historial', 'sistema'].includes(f.hecho_por) ? ` · ${nombres[f.hecho_por] || f.hecho_por}` : f.detalle?.historico ? ' · historial' : ''}</div>
                </div>
              </li>,
            ]
          })}
        </ol>
      )}
    </div>
  )
}
