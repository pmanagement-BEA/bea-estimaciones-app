import { useEffect, useState } from 'react'
import { useAuth } from '../hooks/useAuth'
import { useSecciones, ve } from '../hooks/useSecciones'

// Manual de uso de BEApp (dic 2026), con un video corto por tema. Los videos viven en public/manual/.
const BASE = `${import.meta.env.BASE_URL}manual/`

const VIDEOS = {
  checador: { archivo: 'V1-Checar-y-vacaciones', titulo: 'Checar y pedir vacaciones', para: 'Todo el equipo' },
  track: { archivo: 'V2-Registrar-tiempo-en-Track', titulo: 'Registrar tiempo en Track', para: 'Todo el equipo' },
  proyectar: { archivo: 'V3-Proyectar-un-mes', titulo: 'Proyectar un mes', para: 'Líderes de proyecto' },
  revisar: { archivo: 'V4-Revisar-proyecciones-de-todos', titulo: 'Revisar las proyecciones de todos', para: 'Coordinación, PMO y Dirección' },
  desempeno: { archivo: 'V5-Leer-el-reporte-de-Desempeno', titulo: 'Leer el reporte de Desempeño', para: 'Coordinación, PMO y Dirección' },
  admin: { archivo: 'V6-Administrar-vacaciones', titulo: 'Administrar vacaciones', para: 'RH, PMO y Dirección' },
}

function Video({ id }) {
  const v = VIDEOS[id]
  return (
    <figure className="manual-video">
      <video controls preload="none" poster={`${BASE}${v.archivo}.jpg`} src={`${BASE}${v.archivo}.mp4`} aria-label={`Video: ${v.titulo}`} />
      <figcaption>🎬 <b>{v.titulo}</b> · para {v.para.toLowerCase()}</figcaption>
    </figure>
  )
}

// Cada tema del manual pertenece a una sección de la app: solo se muestra si la persona la ve
const SECCIONES = [
  ['inicio', 'Cómo usar este manual', null],
  ['proyecciones', 'Proyecciones', 'proyecciones'],
  ['desempeno', 'Desempeño', 'indicadores'],
  ['track', 'Track', 'track'],
  ['checador', 'Checador', 'checador'],
  ['videos', 'Todos los videos', null],
]
const SECCION_VIDEO = { checador: 'checador', track: 'track', proyectar: 'proyecciones', revisar: 'proyecciones', desempeno: 'indicadores', admin: 'directorio' }

export default function Manual({ embebido = false }) {
  const { profile } = useAuth()
  const secs = useSecciones(profile?.email?.toLowerCase())
  const veo = clave => !clave || ve(secs, clave) === true
  const [activa, setActiva] = useState('inicio')
  useEffect(() => {
    const obs = new IntersectionObserver(es => { const e = es.filter(x => x.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0]; if (e) setActiva(e.target.id) }, { rootMargin: '-80px 0px -60% 0px' })
    SECCIONES.forEach(([id]) => { const el = document.getElementById(id); if (el) obs.observe(el) })
    return () => obs.disconnect()
  }, [])
  const ir = id => e => { e.preventDefault(); document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }

  return (
    <div className={embebido ? 'manual' : 'main manual'}>
      {!embebido && <h1 className="page-title">📖 Manual de BEApp</h1>}
      <p className="manual-intro">Cómo usar las secciones de BEApp que tienes. Cada tema trae un video corto con voz.</p>
      <nav className="manual-indice" aria-label="Índice del manual">
        {SECCIONES.filter(([, , c]) => veo(c)).map(([id, t]) => <a key={id} href={`#${id}`} onClick={ir(id)} className={activa === id ? 'activa' : ''}>{t}</a>)}
      </nav>

      <section id="inicio" className="card manual-sec">
        <h2>Cómo usar este manual</h2>
        <p>Aquí solo aparecen los temas de las secciones que tienes en tu menú. Si necesitas otra sección, pídela en la pestaña <b>Help Desk</b> de esta misma página de Ayuda.</p>
        <p className="ayuda">La app muestra pesos y dólares por separado. Los porcentajes se calculan en pesos. La 🔔 de arriba te avisa lo que tienes pendiente.</p>
      </section>

      {veo('proyecciones') && <section id="proyecciones" className="card manual-sec">
        <h2>Proyecciones</h2>
        <p>Guarda lo que cada proyecto piensa estimar, por mes de la estimación. Se factura al mes siguiente y cada mes se congela el día 15 (o el siguiente día hábil).</p>
        <h3>Pestaña Por mes</h3>
        <ol>
          <li>Elige el mes arriba. Los meses congelados llevan 🔒.</li>
          <li>Filtra por proyecto, cliente o líder de proyecto, estado y área.</li>
          <li><b>Proyectado del mes</b> da el total; <b>Se congela en</b> es la cuenta regresiva y se pone en ámbar con 3 días o menos.</li>
          <li>Coordinación, PMO y Dirección ven la lista plegada: un clic abre los conceptos del proyecto y <b>Desplegar todo</b> los abre todos. Los demás ven solo sus proyectos, ya abiertos.</li>
          <li>En la tarjeta: el 👁 abre la última estimación, el estado (Activo, Pausado, Terminado…) lo cambian los coordinadores con confirmación, y <b>Agregar concepto a este mes</b> sale mientras el mes no está congelado.</li>
        </ol>
        <p>Los conceptos proyectados <b>sin monto no aparecen</b> en ninguna vista. Para que cuenten hay que ponerles monto.</p>
        <h3>Pestaña Resumen 3 / 12 meses</h3>
        <p>Lo proyectado de los próximos 3 o 12 meses: General, Por proyecto, Por área, Por líder de proyecto y <b>Por persona</b> (todas las personas que tienen algo proyectado, no solo los líderes).</p>
        <ul>
          <li>Clic en un renglón de grupo para ver sus proyectos.</li>
          <li>Clic en el <b>nombre del proyecto</b> para desplegar ahí mismo sus conceptos, mes por mes. La ↗ abre las proyecciones del proyecto.</li>
          <li>Clic en un mes de un proyecto te lleva a ese mes en la pestaña Por mes.</li>
        </ul>
        <h3>Baúl de proyecciones</h3>
        <p>Los meses pasados tal como quedaron congelados, las versiones de un mes día por día y el historial de cada cambio. Sirve para comparar lo comprometido contra lo estimado.</p>
        <div className="manual-videos"><Video id="proyectar" /><Video id="revisar" /></div>
      </section>}

      {veo('indicadores') && <section id="desempeno" className="card manual-sec">
        <h2>Desempeño</h2>
        <p>Junta en una página lo proyectado, lo estimado, las horas y los atrasos del mes. Lo ven Coordinación, PMO y Dirección y se actualiza solo cada 5 minutos.</p>
        <ul>
          <li><b>General</b>, <b>Por área</b> e <b>Individual</b> son las vistas. Debajo está la barra de filtros: <b>Fecha</b>, <b>Proyecto</b> y <b>Líder de proyecto</b>.</li>
          <li>Al pasar el cursor por un título con ⓘ sale qué significa y cómo se calcula.</li>
          <li><b>Errores de captura</b> sale desplegado debajo de las tarjetas, agrupado por tipo. Corrígelos en su módulo para que los números cuadren.</li>
          <li><b>Conceptos con atraso</b> muestra el líder de proyecto y la causa escrita en la casilla ¿Atraso? de la estimación.</li>
          <li>Los <b>$/h</b> solo los ve Dirección General (puesto Director General, CEO o DG en el Directorio).</li>
        </ul>
        <div className="table-wrap">
          <table>
            <thead><tr><th>Tarjeta</th><th>Qué dice</th></tr></thead>
            <tbody>
              <tr><td>Estimado del mes</td><td>Estimaciones enviadas cuyo periodo cae en el mes</td></tr>
              <tr><td>% de lo proyectado ya estimado</td><td>Estimado ÷ proyectado del mes, en pesos</td></tr>
              <tr><td>Por estimar</td><td>Lo contratado que falta estimar, pesos y dólares por separado</td></tr>
              <tr><td>Proyectos con atraso</td><td>Conceptos cuya última proyección con monto ya pasó y siguen sin estimarse</td></tr>
              <tr><td>Horas del mes</td><td>Toggl + Track, con el % de indirectas</td></tr>
              <tr><td>Contrato ya estimado</td><td>Estimado acumulado ÷ contratado, en pesos</td></tr>
            </tbody>
          </table>
        </div>
        <div className="manual-videos"><Video id="desempeno" /></div>
      </section>}

      <section id="track" className="card manual-sec">
        <h2>Track</h2>
        <p>Registra en qué se va el tiempo de cada persona, por proyecto y concepto del contrato.</p>
        <ol>
          <li>En <b>Registrar</b> escribe en qué estás trabajando, elige proyecto y <b>concepto</b>, y arranca el cronómetro o captura la duración (por ejemplo 1:30).</li>
          <li>Al elegir el concepto, Track te dice si ya se cobró, si está proyectado y si está en el borrador de estimación.</li>
          <li><b>📈 Proyectar en (mes)</b> lo agrega a Proyecciones en el mes abierto. <b>✓ Completado al 100%</b> lo marca completo en el borrador de estimación (si no hay borrador, lo crea).</li>
          <li>En <b>Mi semana</b> revisas y corriges tus registros.</li>
        </ol>
        <p className="ayuda">Registrar siempre con concepto evita el error «Horas sin concepto» en Desempeño.</p>
        <div className="manual-videos"><Video id="track" /></div>
      </section>

      <section id="checador" className="card manual-sec">
        <h2>Checador</h2>
        <p>Entradas y salidas, vacaciones y permisos. Jornada de referencia: lunes a viernes, 8:00 a 17:15, con 1 h 15 min de comida.</p>
        <h3>Para todos</h3>
        <ul>
          <li><b>Hoy</b>: el botón grande para checar entrada y salida. Si se te olvidó checar, abre el día y pide la corrección: la aprueba tu jefe directo.</li>
          <li><b>Vacaciones y permisos</b>: los días que te quedan (saldo de Woffu), el calendario del año y el botón Solicitar.</li>
          <li><b>Winter y Summer break</b> salen en <span className="manual-naranja">naranja</span>. Si RH da a elegir entre fechas (por ejemplo 21–22 o 28–29 de diciembre), las opciones <b>parpadean</b> en tu calendario y sale un aviso: escoge una (en el aviso o picando el día) y tu elección le llega a RH para aprobarla.</li>
        </ul>
        {veo('directorio') && <>
        <h3>Para RH, PMO y Dirección (pestaña Equipo)</h3>
        <ol>
          <li><b>Presencia</b>: quién está dentro y sus horas.</li>
          <li><b>Vacaciones y ausencias</b>: Por aprobar, Planificador, Saldos, Todas las solicitudes y Motivos. La 🔔 avisa cuántas hay por aprobar.</li>
          <li><b>📥 Importar de Woffu</b>: en Woffu, Informes → saldos de vacaciones → todos → exportar a Excel; aquí súbelo, revisa la vista previa (lo amarillo se elige a mano) y dale Importar.</li>
          <li><b>Calendario de BEA</b>: festivos, eventos y Winter / Summer break. Para dar a elegir, agrega varios periodos con el <b>mismo nombre</b>; cada persona elige uno.</li>
        </ol>
        </>}
        <div className="manual-videos"><Video id="checador" />{veo('directorio') && <Video id="admin" />}</div>
      </section>

      <section id="videos" className="card manual-sec">
        <h2>Todos los videos</h2>
        <div className="manual-videos tres">{Object.keys(VIDEOS).filter(id => veo(SECCION_VIDEO[id])).map(id => <Video key={id} id={id} />)}</div>
      </section>
    </div>
  )
}
