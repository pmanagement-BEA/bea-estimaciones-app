// Secciones de la app: las usan el Inicio (tarjetas) y la barra de arriba (nombre de la sección actual).
// Orden = orden del Inicio (en escritorio, 4 columnas: los verdes y Track arriba, los azules y Checador abajo).
// grupo: color de la tarjeta (verde oscuro · burgundy · azul marino). soloDesempeno: solo coordinación, PMO y Dirección.
export const GRUPOS = [
  { id: 'operacion', nombre: 'Operación' },
  { id: 'tiempo', nombre: 'Tiempo' },
  { id: 'gestion', nombre: 'Gestión' },
]

export const SECCIONES = [
  { ruta: '/proyectos', nombre: 'Estimaciones', desc: 'Tus proyectos, borradores e historial', grupo: 'operacion', icono: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z', activa: p => p.startsWith('/proyectos') || p.startsWith('/projects') },
  { ruta: '/proyecciones', nombre: 'Proyecciones', desc: 'Lo que se piensa cobrar mes a mes', grupo: 'operacion', icono: 'M3 17l6-6 4 4 8-8M15 7h6v6', activa: p => p.startsWith('/proyecciones') },
  { ruta: '/leed-v5', nombre: 'LEED v5', desc: 'Resiliencia, impacto humano y carbono por proyecto', grupo: 'operacion', icono: 'M12 21c-4-2-7-5.5-7-10V5l7-3 7 3v6c0 4.5-3 8-7 10zM9 12l2 2 4-4', activa: p => p.startsWith('/leed-v5') },
  { ruta: '/track', nombre: 'Track', desc: 'Registro de horas por concepto', grupo: 'tiempo', icono: 'M3 12h4l3-8 4 16 3-8h4', activa: p => p.startsWith('/track') },
  { ruta: '/dashboard', nombre: 'Dashboard', desc: 'Avance y cobro de los proyectos', grupo: 'gestion', icono: 'M4 20V10M10 20V4M16 20v-7M22 20H2', activa: p => p.startsWith('/dashboard') },
  { ruta: '/indicadores', nombre: 'Indicadores', desc: 'Indicadores del mes e individuales', grupo: 'gestion', icono: 'M12 3a9 9 0 1 1 0 18a9 9 0 1 1 0-18zM12 12l5-3', activa: p => ['/desempeno', '/indicadores', '/cobranza', '/comercial', '/finanzas'].some(r => p.startsWith(r)), soloDesempeno: true },
  { ruta: '/directorio', nombre: 'Directorio', desc: 'Equipo, áreas y permisos', grupo: 'gestion', icono: 'M9 4.5a3.5 3.5 0 1 1 0 7a3.5 3.5 0 1 1 0-7zM2.5 20c.8-3.5 3.4-5.5 6.5-5.5s5.7 2 6.5 5.5M16 4.5a3.5 3.5 0 0 1 0 7M18.5 14.8c1.6.8 2.6 2.6 3 5.2', activa: p => p.startsWith('/directorio') },
  { ruta: '/ayuda', nombre: 'Help Desk', desc: 'Pide ayuda a sistemas, RH o administración', grupo: 'gestion', icono: 'M12 3a9 9 0 1 1 0 18a9 9 0 1 1 0-18zM9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .8-1 1.5V14M12 17.5v.01', activa: p => p.startsWith('/ayuda') },
  { ruta: '/checador', nombre: 'Checador', desc: 'Entradas, salidas y ausencias', grupo: 'tiempo', icono: 'M12 5a8 8 0 1 1 0 16a8 8 0 1 1 0-16zM12 9v4l2.5 2.5M9 2h6', activa: p => p.startsWith('/checador') },
]

export const seccionDe = ruta => SECCIONES.find(s => s.activa(ruta)) || null
