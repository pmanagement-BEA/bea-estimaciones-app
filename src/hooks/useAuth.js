import { useState, useEffect } from 'react'
import { supabase } from '../lib/supabase'
import { borrarPermisosGuardados } from '../lib/desempeno'
import { borrarSeccionesGuardadas } from '../lib/permisos'

export function useAuth() {
  const [session, setSession] = useState(null)
  const [profile, setProfile] = useState(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      setSession(session)
      if (session) fetchProfile(session.user.id)
      else setLoading(false)
    })

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      setSession(session)
      if (session) fetchProfile(session.user.id)
      else { setProfile(null); setLoading(false); borrarPermisosGuardados(); borrarSeccionesGuardadas() }
    })

    return () => subscription.unsubscribe()
  }, [])

  async function fetchProfile(userId) {
    const { data } = await supabase
      .from('profiles')
      .select('*')
      .eq('id', userId)
      .single()
    setProfile(data)
    setLoading(false)
  }

  async function signIn(email, password) {
    const { error } = await supabase.auth.signInWithPassword({ email, password })
    return { error }
  }

  async function signOut() {
    borrarPermisosGuardados(); borrarSeccionesGuardadas()
    await supabase.auth.signOut()
  }

  return { session, profile, loading, signIn, signOut }
}
