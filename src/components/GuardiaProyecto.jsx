import { useEffect, useState } from 'react'
import { Navigate, useParams } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useAuth } from '../hooks/useAuth'
import { permisosProyecto } from '../lib/cierre'

/**
 * Colaboradores y líderes (fuera de Dirección / PMO) solo abren los proyectos donde están asignados:
 * si abren la liga de otro, regresan a Estimaciones. Los demás pasan directo.
 */
export default function GuardiaProyecto({ children }) {
  const { id } = useParams()
  const { profile } = useAuth()
  const soloSuyos = ['colaborador', 'lider'].includes(profile?.role) && profile?.area !== 'Dirección / PMO'
  const [ok, setOk] = useState(soloSuyos ? null : true)
  useEffect(() => {
    if (!soloSuyos || !id || !profile?.id) { setOk(true); return }
    let vivo = true
    supabase.from('projects').select('id, user_id').eq('id', id).maybeSingle().then(async ({ data }) => {
      if (!data) { if (vivo) setOk(true); return }  // no existe: que la página diga "no encontrado"
      const p = await permisosProyecto(data, profile)
      if (vivo) setOk(p.todo || p.roles.length > 0)
    })
    return () => { vivo = false }
  }, [id, profile?.id, soloSuyos])
  if (ok === null) return <div className="spinner" />
  if (!ok) return <Navigate to="/proyectos" replace />
  return children
}
