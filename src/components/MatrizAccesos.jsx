import { useEffect, useMemo, useState } from 'react'
import { toast } from './Toast'
import { SECCIONES_ACCESO, cargarMatriz, fijarAcceso } from '../lib/permisos'

/**
 * Accesos a secciones: una fila por persona, una columna por sección. Arranca con la regla por rol y área;
 * cada casilla se puede prender o apagar (queda como excepción, marcada con un punto). "Regla" quita las excepciones.
 * Indicadores prende o apaga el permiso de indicadores (también abre o cierra sus datos).
 */
export default function MatrizAccesos() {
  const [filas, setFilas] = useState(null)
  const [buscar, setBuscar] = useState('')
  const [guardando, setGuardando] = useState(null)

  const cargar = () => cargarMatriz().then(setFilas).catch(e => { toast('No se pudo cargar: ' + e.message, true); setFilas(false) })
  useEffect(() => { cargar() }, [])

  const personas = useMemo(() => {
    const m = new Map()
    for (const f of filas || []) {
      const p = m.get(f.email) || { email: f.email, nombre: f.nombre, area: f.area, s: {} }
      p.s[f.seccion] = f
      m.set(f.email, p)
    }
    const q = buscar.trim().toLowerCase()
    return [...m.values()].filter(p => !q || `${p.nombre} ${p.area}`.toLowerCase().includes(q))
  }, [filas, buscar])

  async function cambiar(p, seccion) {
    const c = p.s[seccion]
    const nuevo = !c.ve
    setGuardando(p.email + seccion)
    try {
      await fijarAcceso(p.email, seccion, seccion === 'indicadores' ? nuevo : nuevo === c.por_omision ? null : nuevo)
      await cargar()
      window.dispatchEvent(new Event('bea:secciones'))
    } catch (e) { toast(e.message, true) }
    setGuardando(null)
  }
  async function aRegla(p) {
    const ex = Object.values(p.s).filter(c => c.excepcion != null)
    if (!ex.length) return
    setGuardando(p.email)
    try { for (const c of ex) await fijarAcceso(p.email, c.seccion, null); await cargar(); toast(`${p.nombre}: regresó a la regla ✓`) } catch (e) { toast(e.message, true) }
    setGuardando(null)
  }

  if (filas === false) return <div className="card">Falta correr <code>supabase/migration_2026_12_permisos_secciones.sql</code>.</div>
  if (!filas) return <div className="spinner" />
  return (
    <div className="card matriz-accesos">
      <div className="section-header"><div className="section-title">Accesos a secciones</div></div>
      <p className="sub" style={{ marginTop: 0 }}>Lo que una persona no tiene marcado no aparece en su menú y no lo puede abrir por liga. Arranca con la regla por rol y área; un punto (•) indica que se cambió a mano.</p>
      <input placeholder="Buscar persona o área…" value={buscar} onChange={e => setBuscar(e.target.value)} style={{ maxWidth: 320, marginBottom: 10 }} />
      <div className="table-wrap">
        <table>
          <thead><tr><th>Persona</th>{SECCIONES_ACCESO.map(([k, t]) => <th key={k} className="center" style={{ fontSize: 11 }}>{t}</th>)}<th /></tr></thead>
          <tbody>
            {personas.map(p => {
              const hayEx = Object.values(p.s).some(c => c.excepcion != null)
              return (
                <tr key={p.email}>
                  <td><b>{p.nombre}</b><div className="sub">{p.area || 'Sin área'}</div></td>
                  {SECCIONES_ACCESO.map(([k, t]) => {
                    const c = p.s[k]
                    if (!c) return <td key={k} />
                    return (
                      <td key={k} className="center">
                        <label className={`acc-celda ${c.excepcion != null ? 'excepcion' : ''}`} title={`${t}: ${c.ve ? 'la ve' : 'no la ve'}${c.excepcion != null ? ' (cambiado a mano; regla: ' + (c.por_omision ? 'sí' : 'no') + ')' : ' (por regla)'}`}>
                          <input type="checkbox" checked={!!c.ve} disabled={guardando === p.email + k || guardando === p.email} onChange={() => cambiar(p, k)} aria-label={`${p.nombre}: ${t}`} />
                          {c.excepcion != null && <span className="pt">•</span>}
                        </label>
                      </td>
                    )
                  })}
                  <td>{hayEx && <button className="btn btn-ghost btn-sm" onClick={() => aRegla(p)} title="Quitar los cambios a mano">↺ Regla</button>}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </div>
  )
}
