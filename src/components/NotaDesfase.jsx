import { useState } from 'react'
import { fmtMoney } from '../utils/format'
import { textoMes } from '../lib/proyecciones'

const MIN_PALABRAS_DESFASE = 50
const contarPalabras = t => String(t || '').trim().split(/\s+/).filter(Boolean).length

/**
 * Ventana obligatoria al enviar una estimación que no coincide con lo proyectado para su mes: muestra la diferencia
 * (total y por concepto) y pide una nota de al menos 50 palabras. desfase: { mes, proyectado, estimado, detalle: [...] }.
 * alGuardar(nota) guarda y envía; alCancelar() no envía nada.
 */
export default function NotaDesfase({ desfase, moneda = 'MXN', alGuardar, alCancelar }) {
  const [nota, setNota] = useState('')
  const [guardando, setGuardando] = useState(false)
  const palabras = contarPalabras(nota)
  const falta = Math.max(0, MIN_PALABRAS_DESFASE - palabras)
  const dif = desfase.estimado - desfase.proyectado
  async function guardar() {
    if (falta > 0) return
    setGuardando(true)
    try { await alGuardar(nota.trim()) } finally { setGuardando(false) }
  }
  return (
    <div className="modal-overlay show" role="presentation">
      <div className="modal-rh nota-desfase" role="alertdialog" aria-modal="true" aria-labelledby="titulo-desfase">
        <header><h2 id="titulo-desfase">⚠ La estimación no coincide con lo proyectado</h2><button className="cerrar" onClick={alCancelar} aria-label="Cancelar">✕</button></header>
        <div className="cuerpo">
          <div className="desfase-cifras">
            <div><span>Proyectado {textoMes(desfase.mes)}</span><b>{fmtMoney(desfase.proyectado, moneda)}</b></div>
            <div><span>Esta estimación</span><b>{fmtMoney(desfase.estimado, moneda)}</b></div>
            <div className={dif < 0 ? 'menos' : 'mas'}><span>Diferencia</span><b>{dif > 0 ? '+' : ''}{fmtMoney(dif, moneda)}</b></div>
          </div>
          {desfase.detalle.length > 0 && (
            <div className="table-wrap" style={{ maxHeight: 200, overflowY: 'auto', marginBottom: 12 }}>
              <table style={{ fontSize: 12 }}>
                <thead><tr><th>Concepto</th><th className="num">Proyectado</th><th className="num">Estimado</th></tr></thead>
                <tbody>{desfase.detalle.map((d, i) => (
                  <tr key={i}><td><b>{d.key}</b> {d.descripcion}</td><td className="num">{d.proyectado ? fmtMoney(d.proyectado, moneda) : '—'}</td><td className="num">{d.estimado ? fmtMoney(d.estimado, moneda) : '—'}</td></tr>
                ))}</tbody>
              </table>
            </div>
          )}
          <label className="campo">Explica por qué no coincide (mínimo {MIN_PALABRAS_DESFASE} palabras)
            <textarea rows={6} value={nota} onChange={e => setNota(e.target.value)} autoFocus maxLength={4000}
              placeholder="Qué se dejó de cobrar o se adelantó, por qué (cliente, obra, entregables, revisión…) y cuándo se espera cobrar lo que falta." />
          </label>
          <div className={`contador-palabras${falta > 0 ? ' falta' : ''}`}>{palabras} palabras{falta > 0 ? ` · faltan ${falta}` : ' ✓'}</div>
          <p className="sub" style={{ margin: '6px 0 0' }}>La nota queda en el proyecto. La ven quien la escribe y de coordinador para arriba.</p>
          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 12 }}>
            <button className="btn btn-outline" onClick={alCancelar}>Cancelar</button>
            <button className="btn btn-primary" onClick={guardar} disabled={falta > 0 || guardando}>{guardando ? 'Enviando…' : 'Guardar nota y enviar'}</button>
          </div>
        </div>
      </div>
    </div>
  )
}
