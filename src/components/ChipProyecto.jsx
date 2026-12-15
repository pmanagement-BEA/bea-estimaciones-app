import { colorProyecto } from '../lib/colores'

/** Puntito de color del proyecto (y su nombre si se pasa `nombre`). */
export default function ChipProyecto({ proyecto, nombre = null, tam = 10 }) {
  const c = colorProyecto(proyecto)
  const punto = <span className="chip-proy-punto" style={{ background: c, width: tam, height: tam }} aria-hidden="true" />
  if (nombre == null) return punto
  return <span className="chip-proy">{punto}{nombre}</span>
}
