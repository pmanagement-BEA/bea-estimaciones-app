import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { fmtMoney } from '../utils/format'
import { textoMes, nombreCorto } from '../lib/proyecciones'

/**
 * Notas de desfase del proyecto: cuando una estimación enviada no coincidió con lo proyectado, quién la envió explicó por qué.
 * La base solo regresa las que puede ver la persona (las suyas, o todas si es de coordinador para arriba); si no hay, no se muestra.
 */
export default function DesfasesProyecto({ projectId, moneda = 'MXN' }) {
  const [lista, setLista] = useState([])
  const [nombres, setNombres] = useState({})
  useEffect(() => {
    let vivo = true
    Promise.all([
      supabase.from('estimacion_desfases').select('*, estimations(number)').eq('project_id', projectId).order('creado_en', { ascending: false }),
      supabase.from('directorio').select('email, nombre'),
    ]).then(([d, di]) => {
      if (!vivo) return
      setLista(d.error ? [] : d.data || [])
      setNombres(Object.fromEntries((di.data || []).map(x => [String(x.email).toLowerCase(), x.nombre])))
    })
    return () => { vivo = false }
  }, [projectId])
  if (!lista.length) return null
  return (
    <div className="card mb-md desfases-proy">
      <div className="section-header"><span className="section-title">Desfases de estimación contra proyección</span><span className="sub">Lo ven quien escribió la nota y de coordinador para arriba</span></div>
      {lista.map(x => {
        const dif = +x.estimado - +x.proyectado
        return (
          <details key={x.id} className="desfase-item">
            <summary>
              <b>Estimación #{String(x.estimations?.number ?? '').padStart(3, '0')}</b> · {textoMes(x.mes)}
              <span className="cifras">Proyectado {fmtMoney(+x.proyectado, moneda)} · estimado {fmtMoney(+x.estimado, moneda)} · <b className={dif < 0 ? 'menos' : 'mas'}>{dif > 0 ? '+' : ''}{fmtMoney(dif, moneda)}</b></span>
              <span className="sub">{nombreCorto(nombres[x.creado_por]) || x.creado_por} · {new Date(x.creado_en).toLocaleDateString('es-MX', { day: 'numeric', month: 'short', year: 'numeric' })}</span>
            </summary>
            <p className="nota">{x.nota}</p>
            {Array.isArray(x.detalle) && x.detalle.length > 0 && (
              <div className="table-wrap"><table style={{ fontSize: 12 }}>
                <thead><tr><th>Concepto</th><th className="num">Proyectado</th><th className="num">Estimado</th></tr></thead>
                <tbody>{x.detalle.map((d, i) => <tr key={i}><td><b>{d.key}</b> {d.descripcion}</td><td className="num">{d.proyectado ? fmtMoney(d.proyectado, moneda) : '—'}</td><td className="num">{d.estimado ? fmtMoney(d.estimado, moneda) : '—'}</td></tr>)}</tbody>
              </table></div>
            )}
          </details>
        )
      })}
    </div>
  )
}
