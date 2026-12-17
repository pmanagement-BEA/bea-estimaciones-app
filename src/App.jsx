import { Suspense, lazy, useState } from 'react'
import VersionNueva from './components/VersionNueva'
import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom'
import { useSecciones, ve } from './hooks/useSecciones'
import { seccionDeRuta } from './lib/permisos'
import { pideContrasena, supabase } from './lib/supabase'
import CrearContrasena from './pages/CrearContrasena'
import { useAuth } from './hooks/useAuth'
import TopBar from './components/TopBar'
import BarraLateral from './components/BarraLateral'
import Toast from './components/Toast'
import ChecadaObligatoria from './components/ChecadaObligatoria'
import AvisoSobreTope from './components/AvisoSobreTope'
import AvisoPrivacidad from './components/AvisoPrivacidad'
import GuardiaProyecto from './components/GuardiaProyecto'
import Login from './pages/Login'

// Cada sección se descarga al abrirla: la app arranca más rápido.
// Si se publicó una versión nueva mientras la app estaba abierta, el archivo viejo ya no existe: se recarga una vez.
const lazyRecarga = f => lazy(() => f().then(m => { sessionStorage.removeItem('recargaVersion'); return m }).catch(e => {
  if (!sessionStorage.getItem('recargaVersion')) { sessionStorage.setItem('recargaVersion', '1'); window.location.reload(); return new Promise(() => {}) }
  throw e
}))
const Projects = lazyRecarga(() => import('./pages/Projects'))
const Inicio = lazyRecarga(() => import('./pages/Inicio'))
const ProjectSetup = lazyRecarga(() => import('./pages/ProjectSetup'))
const Estimation = lazyRecarga(() => import('./pages/Estimation'))
const History = lazyRecarga(() => import('./pages/History'))
const Aditivas = lazyRecarga(() => import('./pages/Aditivas'))
const AditivaForm = lazyRecarga(() => import('./pages/AditivaForm'))
const Dashboard = lazyRecarga(() => import('./pages/Dashboard'))
const Directorio = lazyRecarga(() => import('./pages/Directorio'))
const Proyecciones = lazyRecarga(() => import('./pages/Proyecciones'))
const ProyeccionesProyecto = lazyRecarga(() => import('./pages/ProyeccionesProyecto'))
const Track = lazyRecarga(() => import('./pages/Track'))
const Checador = lazyRecarga(() => import('./pages/Checador'))
const Indicadores = lazyRecarga(() => import('./pages/Indicadores'))
const IndicadoresPresentacion = lazyRecarga(() => import('./pages/IndicadoresPresentacion'))
const IndicadoresIndividuales = lazyRecarga(() => import('./pages/IndicadoresIndividuales'))
const Cobranza = lazyRecarga(() => import('./pages/Cobranza'))
const Comercial = lazyRecarga(() => import('./pages/Comercial'))
const Finanzas = lazyRecarga(() => import('./pages/Finanzas'))
const ReporteCx = lazyRecarga(() => import('./pages/ReporteCx'))
const Ayuda = lazyRecarga(() => import('./pages/Ayuda'))
const AnunciosBandeja = lazyRecarga(() => import('./pages/Anuncios'))
const RH = lazyRecarga(() => import('./pages/RH'))
const IndicadoresHoras = lazyRecarga(() => import('./pages/IndicadoresHoras'))
const LeedV5 = lazyRecarga(() => import('./pages/LeedV5'))

function PrivateRoute({ children }) {
  const { session, profile, loading } = useAuth()
  const { pathname } = useLocation()
  const secciones = useSecciones(profile?.email?.toLowerCase())
  if (loading) return <div className="spinner" />
  if (!session) return <Navigate to="/login" replace />
  // Sección que la persona no ve: de regreso al Inicio, sin decir que existe
  const seccion = seccionDeRuta(pathname)
  if (seccion) {
    const puede = ve(secciones, seccion)
    if (puede === null) return <div className="spinner" />
    if (!puede) return <Navigate to="/" replace />
  }
  return children
}

export default function App() {
  const { session, profile, loading, signOut } = useAuth()

  const [tipoContrasena, setTipoContrasena] = useState(pideContrasena())

  if (loading) return <div className="spinner" style={{ marginTop: 80 }} />
  const temporal = session?.user?.user_metadata?.debe_cambiar_contrasena === true
  if (session && (tipoContrasena || temporal)) {
    return <CrearContrasena tipo={tipoContrasena || 'temporal'} email={session.user?.email}
      onListo={async () => { await supabase.auth.refreshSession(); setTipoContrasena(null) }} />
  }

  return (
    <BrowserRouter basename={import.meta.env.BASE_URL}>
      {session && <TopBar profile={profile} onSignOut={signOut} />}
      <Toast />
      <VersionNueva />
      {session && <AvisoSobreTope />}
      {session && profile?.email && <AvisoPrivacidad email={profile.email.toLowerCase()} onSalir={signOut} />}
      {session && profile?.email && <ChecadaObligatoria email={profile.email.toLowerCase()} onSalir={signOut} />}
      <div className="app-cuerpo">
      {session && <BarraLateral />}
      <div className="app-contenido">
      <Suspense fallback={<div className="spinner" style={{ marginTop: 60 }} />}>
      <Routes>
        <Route path="/login" element={session ? <Navigate to="/" replace /> : <Login />} />
        <Route path="/" element={<PrivateRoute><Inicio /></PrivateRoute>} />
        <Route path="/proyectos" element={<PrivateRoute><Projects /></PrivateRoute>} />
        <Route path="/projects/:id/setup" element={<PrivateRoute><GuardiaProyecto><ProjectSetup /></GuardiaProyecto></PrivateRoute>} />
        <Route path="/projects/:id/estimations/:estId" element={<PrivateRoute><GuardiaProyecto><Estimation /></GuardiaProyecto></PrivateRoute>} />
        <Route path="/projects/:id/history" element={<PrivateRoute><GuardiaProyecto><History /></GuardiaProyecto></PrivateRoute>} />
        <Route path="/dashboard" element={<PrivateRoute><Dashboard /></PrivateRoute>} />
        <Route path="/directorio" element={<PrivateRoute><Directorio /></PrivateRoute>} />
        <Route path="/checador" element={<PrivateRoute><Checador /></PrivateRoute>} />
        <Route path="/reporte-diario" element={<Navigate to="/track?tab=diario" replace />} />
        <Route path="/reporte-cx" element={<PrivateRoute><ReporteCx /></PrivateRoute>} />
        <Route path="/leed-v5" element={<PrivateRoute><LeedV5 /></PrivateRoute>} />
        <Route path="/desempeno" element={<Navigate to="/indicadores" replace />} />
        <Route path="/indicadores" element={<PrivateRoute><Indicadores /></PrivateRoute>} />
        <Route path="/indicadores/individuales" element={<PrivateRoute><IndicadoresIndividuales /></PrivateRoute>} />
        <Route path="/indicadores/presentacion" element={<PrivateRoute><IndicadoresPresentacion /></PrivateRoute>} />
        <Route path="/indicadores/horas" element={<PrivateRoute><IndicadoresHoras /></PrivateRoute>} />
        <Route path="/cobranza" element={<PrivateRoute><Cobranza /></PrivateRoute>} />
        <Route path="/comercial" element={<PrivateRoute><Comercial /></PrivateRoute>} />
        <Route path="/finanzas" element={<PrivateRoute><Finanzas /></PrivateRoute>} />
        <Route path="/track" element={<PrivateRoute><Track /></PrivateRoute>} />
        <Route path="/proyecciones" element={<PrivateRoute><Proyecciones /></PrivateRoute>} />
        <Route path="/projects/:id/proyecciones" element={<PrivateRoute><GuardiaProyecto><ProyeccionesProyecto /></GuardiaProyecto></PrivateRoute>} />
        <Route path="/projects/:id/aditivas" element={<PrivateRoute><GuardiaProyecto><Aditivas /></GuardiaProyecto></PrivateRoute>} />
        <Route path="/projects/:id/aditivas/new" element={<PrivateRoute><GuardiaProyecto><AditivaForm /></GuardiaProyecto></PrivateRoute>} />
        <Route path="/projects/:id/aditivas/:adId/edit" element={<PrivateRoute><GuardiaProyecto><AditivaForm /></GuardiaProyecto></PrivateRoute>} />
        <Route path="/manual" element={<Navigate to="/ayuda?tab=manual" replace />} />
        <Route path="/ayuda" element={<PrivateRoute><Ayuda /></PrivateRoute>} />
        <Route path="/anuncios" element={<PrivateRoute><AnunciosBandeja /></PrivateRoute>} />
        <Route path="/rh" element={<PrivateRoute><RH /></PrivateRoute>} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      </Suspense>
      </div>
      </div>
    </BrowserRouter>
  )
}
