import ChipProyecto from './ChipProyecto'
import { COLOR_AREA } from '../lib/proyecciones'
import { fmtMoney } from '../utils/format'

export const ESTADOS_PROYECTO = ['Activo', 'Pausado', 'Inactivo', 'Terminado', 'Cancelado']

/**
 * Tarjeta de un proyecto para un mes: sus conceptos proyectados con monto (los que no tienen monto no se muestran).
 * Con `estimado` (meses pasados o el mes en curso) marca qué se estimó de verdad y el cumplimiento.
 * conceptos: [{ k, area, clave, texto, monto, quien }]; estimado: { k: $ } o null
 * plegable: la tarjeta empieza cerrada (solo el renglón del proyecto) y se abre con un clic.
 */
export default function TarjetaProyeccion({
  p, lider, equipo = [], conceptos, estimado = null, alAbrir, alAgregar = null, cerrado = false, aviso = null,
  plegable = false, abierta = true, alAlternar = null, alVerEstimacion = null, alCambiarEstado = null,
}) {
  const lista = conceptos.filter(c => c.monto > 0)
  // Lo que se estimó en el mes de conceptos que no estaban proyectados
  const fuera = estimado ? Object.entries(estimado).filter(([k]) => !lista.some(c => c.k === k)).reduce((s, [, v]) => s + v, 0) : 0
  const total = lista.reduce((s, c) => s + c.monto, 0)
  const moneda = p.currency || 'MXN'
  const est = estimado ? lista.reduce((s, c) => s + (estimado[c.k] || 0), 0) : 0
  const visible = !plegable || abierta
  const fila = c => {
    const e = estimado?.[c.k] || 0
    return (
      <li key={c.k}>
        <span className="punto" style={{ background: COLOR_AREA[c.area] }} title={c.area} />
        <span className="txt" title={c.texto}>{c.clave && <strong>{c.clave}</strong>} {c.texto || '—'}</span>
        <span className="quien">{c.quien}</span>
        <span className="monto">{fmtMoney(c.monto, moneda)}</span>
        {estimado && <span className={`est ${e > 0 ? 'si' : 'no'}`}>{e > 0 ? `✓ ${fmtMoney(e, moneda)}` : cerrado ? '✗ no se estimó' : '· por estimar'}</span>}
      </li>
    )
  }
  const parar = e => e.stopPropagation()
  return (
    <div className={`tarjeta-proy${plegable ? ' plegable' : ''}${visible ? '' : ' cerrada'}`}>
      <div className="cab" onClick={plegable ? alAlternar : undefined} role={plegable ? 'button' : undefined} tabIndex={plegable ? 0 : undefined}
        onKeyDown={plegable ? e => e.key === 'Enter' && e.target === e.currentTarget && alAlternar?.() : undefined} aria-expanded={plegable ? visible : undefined}>
        <div>
          <div className="linea-nombre">
            {plegable && <span className="flecha">{visible ? '▾' : '▸'}</span>}
            <a onClick={e => { parar(e); alAbrir?.() }} className="nombre"><ChipProyecto proyecto={p} tam={9} /> {p.name}</a>
            {alVerEstimacion && <button type="button" className="ojito" onClick={e => { parar(e); alVerEstimacion() }} title="Ver la última estimación" aria-label={`Ver la última estimación de ${p.name}`}>👁</button>}
          </div>
          <div className="sub">
            {lider ? <>Líder de proyecto: <strong>{lider}</strong></> : <span style={{ color: 'var(--text-soft)' }}>Sin líder de proyecto</span>}{moneda === 'USD' && ' · USD'}
            {' · '}
            {alCambiarEstado
              ? <select className="estado-proy" value={p.status || ''} onClick={parar} onChange={e => alCambiarEstado(e.target.value)} aria-label="Estado del proyecto" title="Estado del proyecto">
                  {!ESTADOS_PROYECTO.includes(p.status) && <option value={p.status || ''}>{p.status || 'Sin estado'}</option>}
                  {ESTADOS_PROYECTO.map(x => <option key={x} value={x}>{x}</option>)}
                </select>
              : <span className={`chip-estado ${String(p.status || '').toLowerCase()}`}>{p.status || 'Sin estado'}</span>}
          </div>
          {visible && equipo.length > 0 && <div className="sub equipo">Equipo: {equipo.join(' · ')}</div>}
        </div>
        <div className="totales">
          <div className="total">{fmtMoney(total, moneda)}</div>
          {estimado && (cerrado || est > 0)
            ? <div className="sub">estimado {fmtMoney(est, moneda)}{total > 0 ? ` · ${Math.round((est / total) * 100)}%` : ''}</div>
            : <div className="sub">{lista.length} {lista.length === 1 ? 'concepto' : 'conceptos'}</div>}
        </div>
      </div>
      {visible && (
        <>
          {aviso && <div className="aviso-estado">⚠ {aviso}</div>}
          {lista.length > 0 && <ul className="conceptos">{lista.map(fila)}</ul>}
          {alAgregar && <button className="btn-agregar" onClick={alAgregar}>＋ Agregar concepto a este mes</button>}
          {fuera > 0.5 && <div className="fuera">+ {fmtMoney(fuera, moneda)} estimado de conceptos que no estaban proyectados</div>}
        </>
      )}
    </div>
  )
}
