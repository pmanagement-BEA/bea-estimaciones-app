import { useEffect, useState } from 'react'
import { cargarMisSecciones, seccionesGuardadas } from '../lib/permisos'

/**
 * Secciones que ve la persona: Set, null mientras no se sabe, o 'todas' si la migración aún no está (como antes).
 * Usa de inmediato lo guardado de ese usuario y luego lo confirma con la base. Se refresca con el evento bea:secciones.
 */
export function useSecciones(email) {
  const [s, setS] = useState(() => seccionesGuardadas(email))
  useEffect(() => {
    if (!email) return
    let vivo = true
    const leer = () => cargarMisSecciones(email).then(r => { if (vivo) setS(r === null ? 'todas' : r) })
    setS(v => v ?? seccionesGuardadas(email))
    leer()
    window.addEventListener('bea:secciones', leer)
    return () => { vivo = false; window.removeEventListener('bea:secciones', leer) }
  }, [email])
  return s
}

/** ¿Ve esta sección? true/false, o null si aún no se sabe. */
export const ve = (secciones, clave) => (secciones == null ? null : secciones === 'todas' ? true : secciones.has(clave))
