import { useState, useEffect, useCallback, useRef } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { PALETA_PROYECTOS, colorProyecto } from '../lib/colores'
import { supabase } from '../lib/supabase'
import { toast } from '../components/Toast'
import Modal from '../components/Modal'
import { fmtMoney, fmtPct } from '../utils/format'
import { disciplineSubtotal, projectTotals, conceptAmount, projectRates, disciplineArea, AREAS, projectPhase, estimationSummary } from '../utils/calculations'
import { fetchDirectorio, fetchProjectMembers, setProjectRole, TEAM_ROLE_AREA, isReadOnlyRole } from '../lib/directorio'
import { useAuth } from '../hooks/useAuth'
import { useAjeno, AVISO_AJENO } from '../hooks/useAjeno'
import { plantillaServicio, huellaDisciplinas } from '../lib/plantillasServicio'
import DesfasesProyecto from '../components/DesfasesProyecto'

// ── Parseo de CSV ─────────────────────────────────────────────────────────────
function parseCSVLine(line) {
  const result = []; let cur = '', inQuote = false
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]
    if (ch === '"') { if (inQuote && line[i + 1] === '"') { cur += '"'; i++ } else inQuote = !inQuote }
    else if (ch === ',' && !inQuote) { result.push(cur); cur = '' }
    else cur += ch
  }
  result.push(cur)
  return result
}

function parseEstimacionCSV(text) {
  const lines = text.replace(/^﻿/, '').split(/\r?\n/).filter(l => l.trim())
  if (lines.length < 2) throw new Error('El archivo debe tener al menos 2 filas (encabezado + 1 concepto)')
  const header = parseCSVLine(lines[0]).map(h => h.trim().toLowerCase())
  const COL = { disciplina: header.indexOf('disciplina'), clave: header.indexOf('clave'), descripcion: header.indexOf('descripcion'), entregable: header.indexOf('entregable'), monto: header.indexOf('monto'), tipo: header.indexOf('tipo') }
  const missing = ['disciplina', 'clave', 'descripcion', 'tipo'].filter(k => COL[k] === -1)
  if (missing.length > 0) throw new Error('Columnas faltantes: ' + missing.join(', '))
  const disciplines = []; let currentDisc = null
  for (let i = 1; i < lines.length; i++) {
    const cols = parseCSVLine(lines[i])
    if (cols.length < 3) continue
    const discName = (cols[COL.disciplina] || '').trim()
    const claveCsv = (cols[COL.clave]       || '').trim()
    // Excel a veces guarda la clave como número con basura de punto flotante (6.029999999999999 → 6.03)
    const clave    = /^\d+\.\d{5,}$/.test(claveCsv) ? (Math.round(Number(claveCsv) * 100) / 100).toFixed(2) : claveCsv
    const desc     = (cols[COL.descripcion] || '').trim()
    const entrega  = COL.entregable !== -1 ? (cols[COL.entregable] || '').trim() : ''
    const montoRaw = COL.monto !== -1 ? (cols[COL.monto] || '0').trim() : '0'
    const tipo     = COL.tipo !== -1 ? (cols[COL.tipo] || 'Normal').trim() : 'Normal'
    if (discName) { currentDisc = { name: discName, concepts: [] }; disciplines.push(currentDisc) }
    if (!currentDisc) { currentDisc = { name: 'Sin disciplina', concepts: [] }; disciplines.push(currentDisc) }
    if (clave || desc) {
      const monto = parseFloat(montoRaw.replace(/[^0-9.\-]/g, '')) || 0
      currentDisc.concepts.push({ key: clave, description: desc, deliverable: entrega, type: tipo.toUpperCase() === 'FINIQUITO' ? 'Finiquito' : 'Normal', _monto: monto })
    }
  }
  return disciplines
}

// Campo numérico que se ve con 2 decimales (11.764706 → 11.76) pero guarda el valor exacto
// mientras nadie lo edite: así no cambian los montos que vienen de los libros.
function Numero2({ value, onChange, ...props }) {
  const [texto, setTexto] = useState(null)
  const corto = value === null || value === undefined || value === '' ? '' : String(Math.round(Number(value) * 100) / 100)
  return (
    <input type="number" {...props} value={texto ?? corto}
      onFocus={() => setTexto(corto)}
      onChange={e => { setTexto(e.target.value); onChange(e) }}
      onBlur={() => setTexto(null)} />
  )
}

// ── Listas de opciones ──────────────────────────────────────────────────────
// Tipos de servicio según la clave del proyecto (ver migracion/CLAVES_DE_PROYECTO.md).
// Los genéricos ('LEED BD+C', 'EDGE'…) se conservan para proyectos que aún no tienen subtipo.
const SERVICE_TYPES = [
  'LEED BD+C: New Construction', 'LEED BD+C: Core & Shell', 'LEED BD+C: Warehouses & Distribution Centers',
  'LEED BD+C: Retail', 'LEED BD+C: Hospitality', 'LEED BD+C: Healthcare', 'LEED ID+C: Commercial Interiors',
  'LEED O+M: Existing Buildings', 'LEED O+M: Recertificación',
  'EDGE: Diseño', 'EDGE: Edificios existentes',
  'WELL', 'WELL for Residential',
  'Modelación Energética', 'Modelación + Auditoría Energética', 'Modelación + Commissioning',
  'Comisionamiento', 'NOM-020-ENER / Eficiencia energética', 'Manual de lineamientos LEED', 'Mixto',
  'LEED BD+C', 'LEED ID+C', 'LEED O+M', 'EDGE',
]
const TEAM_ROLES = [
  ['lider','Líder de Proyecto'],
  ['cx','Agente de Comisionamiento (CX)'],
  ['me','Consultor de Modelación Energética'],
  ['consultor','Consultor de Consultoría LEED'],
]
function getTeamMembers() {
  try { return JSON.parse(localStorage.getItem('bea_team_members') || '[]') } catch { return [] }
}
function saveTeamMemberLocally(name) {
  const arr = getTeamMembers()
  if (!arr.includes(name)) { arr.push(name); localStorage.setItem('bea_team_members', JSON.stringify(arr)) }
}

// ── Cálculo de avance por disciplina ────────────────────────────────────────
function disciplineAdvancePct(discipline, estimations) {
  const s = disciplineSubtotal(discipline)
  if (s.conDesc <= 0) return 0
  let acum = 0
  ;(estimations || []).forEach(e => {
    if (e.status !== 'Enviada') return
    ;(e.estimation_items || []).forEach(item => {
      const c = (discipline.concepts || []).find(c => c.id === item.concept_id)
      if (c && item.included) acum += parseFloat(item.amount) || 0
    })
  })
  return (acum / s.conDesc) * 100
}

// ── Componente principal ─────────────────────────────────────────────────────
export default function ProjectSetup() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { profile } = useAuth()
  const [project, setProject] = useState(null)
  // Secciones plegables: en todos los proyectos abren siempre plegadas
  const [vista, setVista] = useState({})
  const abierto = k => !!vista[k]
  const alternar = (k, valor) => setVista(v => ({ ...v, [k]: valor ?? !v[k] }))
  const todasDisciplinas = (valor) => setVista(v => {
    const n = { ...v }
    disciplines.forEach(d => { n['d:' + d.id] = valor })
    return n
  })
  const ajeno = useAjeno(project, profile)
  const soloLectura = isReadOnlyRole(profile) || ajeno
  const [disciplines, setDisciplines] = useState([])
  const [estimations, setEstimations] = useState([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [modal, setModal] = useState(null) // { title, body, onConfirm }
  const [csvModal, setCsvModal] = useState(false)
  const [directorio, setDirectorio] = useState({ available: false, data: [] })
  const [members, setMembers] = useState({}) // { rol: [email] }
  const saveTimer = useRef(null)
  const csvInputRef = useRef(null)
  const cargandoPlantilla = useRef(false)

  // ── Carga inicial ──────────────────────────────────────────────────────────
  useEffect(() => { fetchAll() }, [id])

  async function fetchAll() {
    setLoading(true)
    const [projRes, discRes, estRes] = await Promise.all([
      supabase.from('projects').select('*').eq('id', id).single(),
      supabase.from('disciplines').select('*, concepts(*)').eq('project_id', id).order('sort_order'),
      supabase.from('estimations').select('*, estimation_items(*)').eq('project_id', id).order('created_at'),
    ])
    if (projRes.error) { toast('Error al cargar proyecto', true); setLoading(false); return }

    // Ordenar conceptos dentro de cada disciplina
    const discs = (discRes.data || []).map(d => ({
      ...d,
      concepts: [...(d.concepts || [])].sort((a, b) => a.sort_order - b.sort_order),
    }))

    const [dir, mem] = await Promise.all([fetchDirectorio(), fetchProjectMembers(id)])

    setProject(projRes.data)
    setDisciplines(discs)
    setEstimations(estRes.data || [])
    setDirectorio(dir)
    setMembers(mem.byRol || {})
    setLoading(false)
  }

  // Asignar a una persona del directorio: queda en el equipo y el proyecto le aparece en su cuenta
  async function assignTeamRole(role, email) {
    const person = directorio.data.find(p => p.email === email)
    setMembers(prev => ({ ...prev, [role]: email ? [email] : [] }))
    setTeamField(role, person ? person.nombre : '')
    const { error } = await setProjectRole(id, role, email)
    if (error) { toast('No se pudo asignar: ' + error.message, true); return }
    toast(person ? `${person.nombre} asignado ✓ — ya lo ve en su cuenta` : 'Asignación quitada')
  }

  // ── Auto-save con debounce (600ms) ─────────────────────────────────────────
  const scheduleProjectSave = useCallback((updatedProject) => {
    clearTimeout(saveTimer.current)
    saveTimer.current = setTimeout(() => saveProject(updatedProject), 600)
  }, [])

  async function saveProject(p) {
    setSaving(true)
    const { error } = await supabase.from('projects').update({
      name: p.name, client: p.client, location: p.location,
      service_type: p.service_type, phase: p.phase, status: p.status,
      start_date: p.start_date || null, end_date: p.end_date || null,
      currency: p.currency, client_contact_name: p.client_contact_name,
      client_contact_email: p.client_contact_email,
      meses_fase2: p.meses_fase2, meses_fase3: p.meses_fase3, team: p.team,
      // Solo si la base ya tiene las columnas (migration_2026_11_correcciones.sql)
      ...('anticipo_pct' in p ? { anticipo_pct: p.anticipo_pct, finiquito_pct: p.finiquito_pct } : {}),
      // Datos del contrato, solo si la base ya tiene las columnas (migration_2026_12_indicadores_datos.sql)
      ...('fecha_firma' in p ? {
        fecha_firma: p.fecha_firma || null,
        monto_contrato: p.monto_contrato === '' || p.monto_contrato == null ? null : Number(p.monto_contrato),
        dias_credito: Number.isFinite(+p.dias_credito) ? +p.dias_credito : 30,
        motivo_pausa: p.motivo_pausa || '',
      } : {}),
      // Color del proyecto, solo si la base ya tiene la columna (migration_2026_12_proyecto_bitacora.sql)
      ...('color' in p ? { color: p.color || null } : {}),
    }).eq('id', p.id)
    setSaving(false)
    if (error) toast('Error al guardar', true)
  }

  function setProjectField(field, value) {
    setProject(prev => {
      const updated = { ...prev, [field]: value }
      scheduleProjectSave(updated)
      if (field === 'service_type' || field === 'meses_fase2' || field === 'meses_fase3') {
        if (!plantillaPrevia.current && discRef.current.length) plantillaPrevia.current = { tipo: prev.service_type, m2: prev.meses_fase2 || 8, m3: prev.meses_fase3 || 18 }
        programarPlantilla(updated, { porTipo: field === 'service_type' })
      }
      return updated
    })
  }
  function setTeamField(role, value) {
    setProject(prev => {
      const updated = { ...prev, team: { ...prev.team, [role]: value } }
      scheduleProjectSave(updated)
      return updated
    })
  }

  // ── Disciplinas ────────────────────────────────────────────────────────────
  async function addDiscipline() {
    const sortOrder = disciplines.length
    const { data, error } = await supabase.from('disciplines')
      .insert({ project_id: id, name: 'Nueva disciplina', sort_order: sortOrder })
      .select('*, concepts(*)')
      .single()
    if (error) { toast('Error al agregar disciplina', true); return }
    setDisciplines(prev => [...prev, { ...data, concepts: [] }])
  }

  // ── Plantilla por tipo de servicio ─────────────────────────────────────────
  // Al elegir el tipo de servicio (o los meses) de un proyecto sin estimaciones ni montos,
  // se cargan solas las disciplinas y conceptos de ese tipo. Si ya estaban las de otra
  // plantilla sin tocar, se reemplazan; si el líder ya las editó, se pregunta antes.
  const plantillaTimer = useRef(null)
  const plantillaPrevia = useRef(null) // { tipo, m2, m3 } con que se cargó la plantilla actual
  const discRef = useRef(disciplines)
  discRef.current = disciplines

  const sinMontos = ds => ds.every(d => !(parseFloat(d.monto_total) > 0) && !(parseFloat(d.descuento) > 0))

  function programarPlantilla(p, { porTipo = false } = {}) {
    if (soloLectura || estimations.length > 0) return
    clearTimeout(plantillaTimer.current)
    plantillaTimer.current = setTimeout(() => sincronizarPlantilla(p, porTipo), 700)
  }

  async function sincronizarPlantilla(p, porTipo) {
    if (cargandoPlantilla.current) { programarPlantilla(p, { porTipo }); return }
    const actuales = discRef.current
    if (!sinMontos(actuales)) return
    const m2 = p.meses_fase2 || 8, m3 = p.meses_fase3 || 18
    const plantilla = plantillaServicio(p.service_type, m2, m3)
    if (!plantilla) return // "Mixto": se capturan a mano
    if (actuales.length > 0) {
      const prev = plantillaPrevia.current
      const intacta = prev && huellaDisciplinas(actuales) === huellaDisciplinas(plantillaServicio(prev.tipo, prev.m2, prev.m3))
      if (huellaDisciplinas(actuales) === huellaDisciplinas(plantilla)) { plantillaPrevia.current = { tipo: p.service_type, m2, m3 }; return }
      if (!intacta) {
        if (!porTipo) return
        if (!window.confirm(`¿Reemplazar las disciplinas actuales por la plantilla de "${p.service_type}"? Aún no tienen montos ni estimaciones.`)) return
      }
    }
    await cargarPlantilla(plantilla, actuales)
    plantillaPrevia.current = { tipo: p.service_type, m2, m3 }
  }

  async function cargarPlantilla(template, anteriores = []) {
    if (cargandoPlantilla.current) return
    cargandoPlantilla.current = true
    setSaving(true)
    const fallo = msg => { toast(msg, true); setSaving(false); cargandoPlantilla.current = false }
    if (anteriores.length) {
      const { error } = await supabase.from('disciplines').delete().in('id', anteriores.map(d => d.id))
      if (error) return fallo('No se pudieron quitar las disciplinas anteriores')
    }
    const newDiscs = []
    for (let i = 0; i < template.length; i++) {
      const t = template[i]
      const { data: disc, error: dErr } = await supabase
        .from('disciplines').insert({ project_id: id, name: t.name, sort_order: i, ...(t.area ? { area: t.area } : {}) }).select().single()
      if (dErr) { setDisciplines(newDiscs); return fallo('Error al crear disciplinas') }
      let concepts = []
      if (t.concepts.length > 0) {
        const rows = t.concepts.map((c, j) => ({
          discipline_id: disc.id,
          key: c.key, description: c.description, deliverable: c.deliverable,
          pct: c.pct, month: c.month || '', type: c.type || 'Normal', sort_order: j,
        }))
        const { data: cData, error: cErr } = await supabase.from('concepts').insert(rows).select()
        if (cErr) { setDisciplines([...newDiscs, { ...disc, concepts: [] }]); return fallo('Error al crear conceptos') }
        concepts = [...(cData || [])].sort((a, b) => a.sort_order - b.sort_order)
      }
      newDiscs.push({ ...disc, concepts })
    }
    setDisciplines(newDiscs)
    setSaving(false)
    cargandoPlantilla.current = false
    toast(anteriores.length ? 'Disciplinas cambiadas a la nueva plantilla ✓' : 'Disciplinas y conceptos del servicio cargados ✓')
  }

  // Proyecto nuevo de la app, todavía vacío: carga la plantilla de su tipo de servicio al abrir
  useEffect(() => {
    if (loading || !project || soloLectura) return
    if (project.origen_datos === 'app' && disciplines.length === 0 && estimations.length === 0) programarPlantilla(project)
  }, [loading])

  async function removeDiscipline(discId) {
    const { error } = await supabase.from('disciplines').delete().eq('id', discId)
    if (error) { toast('Error al eliminar', true); return }
    setDisciplines(prev => prev.filter(d => d.id !== discId))
    toast('Disciplina eliminada')
  }

  async function saveDisciplineField(discId, field, value) {
    setDisciplines(prev => prev.map(d => d.id === discId ? { ...d, [field]: value } : d))
    clearTimeout(saveTimer.current)
    saveTimer.current = setTimeout(async () => {
      setSaving(true)
      await supabase.from('disciplines').update({ [field]: value }).eq('id', discId)
      setSaving(false)
    }, 600)
  }

  // ── Conceptos ──────────────────────────────────────────────────────────────
  async function addConcept(discId) {
    const disc = disciplines.find(d => d.id === discId)
    const sortOrder = (disc?.concepts || []).length
    const { data, error } = await supabase.from('concepts')
      .insert({ discipline_id: discId, description: 'Nuevo concepto', sort_order: sortOrder })
      .select().single()
    if (error) { toast('Error al agregar concepto', true); return }
    setDisciplines(prev => prev.map(d =>
      d.id === discId ? { ...d, concepts: [...d.concepts, data] } : d
    ))
  }

  async function removeConcept(discId, conceptId) {
    const { error } = await supabase.from('concepts').delete().eq('id', conceptId)
    if (error) { toast('Error al eliminar', true); return }
    setDisciplines(prev => prev.map(d =>
      d.id === discId ? { ...d, concepts: d.concepts.filter(c => c.id !== conceptId) } : d
    ))
  }

  async function saveConceptField(discId, conceptId, field, value) {
    setDisciplines(prev => prev.map(d =>
      d.id === discId
        ? { ...d, concepts: d.concepts.map(c => c.id === conceptId ? { ...c, [field]: value } : c) }
        : d
    ))
    clearTimeout(saveTimer.current)
    saveTimer.current = setTimeout(async () => {
      setSaving(true)
      await supabase.from('concepts').update({ [field]: value }).eq('id', conceptId)
      setSaving(false)
    }, 600)
  }

  // ── Importar desde CSV ────────────────────────────────────────────────────
  async function handleCSVFile(event) {
    const file = event.target.files[0]
    event.target.value = ''
    if (!file) return
    const text = await file.text()
    let parsed
    try { parsed = parseEstimacionCSV(text) } catch (err) { toast('Error en CSV: ' + err.message, true); return }
    if (!parsed.length) { toast('El CSV no contiene datos válidos', true); return }

    // Borrar disciplinas actuales
    if (disciplines.length > 0) {
      await supabase.from('disciplines').delete().eq('project_id', id)
    }

    // Insertar disciplinas y calcular % por monto
    const newDiscs = []
    for (let i = 0; i < parsed.length; i++) {
      const d = parsed[i]
      const totalMonto = d.concepts.reduce((s, c) => s + (c._monto || 0), 0)
      const { data: discData, error: dErr } = await supabase
        .from('disciplines')
        .insert({ project_id: id, name: d.name, monto_total: totalMonto, sort_order: i })
        .select().single()
      if (dErr) { toast('Error al crear disciplina: ' + d.name, true); continue }

      const conceptRows = d.concepts.map((c, j) => ({
        discipline_id: discData.id,
        key: c.key,
        description: c.description,
        deliverable: c.deliverable,
        pct: totalMonto > 0 ? Math.round((c._monto / totalMonto) * 1000) / 10 : 0,
        type: c.type,
        sort_order: j,
      }))
      const { data: concData } = await supabase.from('concepts').insert(conceptRows).select()
      newDiscs.push({ ...discData, concepts: concData || [] })
    }
    setDisciplines(newDiscs)
    toast(`CSV cargado: ${newDiscs.length} disciplinas, ${newDiscs.reduce((s, d) => s + d.concepts.length, 0)} conceptos`)
  }

  async function equalizePercentages(discId) {
    const disc = disciplines.find(d => d.id === discId)
    if (!disc || disc.concepts.length === 0) return
    const pct = parseFloat((100 / disc.concepts.length).toFixed(4))
    const updated = disc.concepts.map(c => ({ ...c, pct }))
    setDisciplines(prev => prev.map(d =>
      d.id === discId ? { ...d, concepts: updated } : d
    ))
    for (const c of updated) {
      await supabase.from('concepts').update({ pct }).eq('id', c.id)
    }
    toast('Porcentajes igualados')
  }

  // ── Eliminar proyecto ──────────────────────────────────────────────────────
  async function deleteProject() {
    const { error } = await supabase.from('projects').delete().eq('id', id)
    if (error) { toast('Error al eliminar', true); return }
    toast('Proyecto eliminado')
    navigate('/proyectos')
  }

  // ── Ir a estimación del mes ────────────────────────────────────────────────
  async function goToEstimation() {
    clearTimeout(saveTimer.current)
    await saveProject(project)

    // La estimación en curso: la página de la estimación busca el borrador o lo crea
    // con el periodo en turno según el patrón del proyecto (p. ej. del 11 al 10)
    navigate(`/projects/${id}/estimations/current`)
  }

  // ── UI helpers ─────────────────────────────────────────────────────────────
  if (loading) return <div className="main"><div className="spinner" /></div>
  if (!project) return <div className="main"><div className="empty-state"><h3>Proyecto no encontrado</h3></div></div>

  const rates = projectRates(project)
  const totals = projectTotals(disciplines, rates)
  // Lo estimado hasta hoy (solo estimaciones Enviadas), igual que en la pantalla de estimación
  const avance = estimationSummary(disciplines, estimations, null, null, rates)
  const porArea = AREAS.map(area => {
    const ds = disciplines.filter(d => disciplineArea(d) === area)
    const estimable = ds.reduce((n, d) => n + disciplineSubtotal(d, rates).estimable, 0)
    const estimado = ds.reduce((n, d) => n + (d.concepts || []).filter(c => c.type !== 'Finiquito').reduce((m, c) => m + (avance.acumMap[c.id] || 0), 0), 0)
    return { area, estimable, estimado, porEstimar: Math.max(0, estimable - estimado), pct: avance.areaAvance[area]?.pct ?? 0 }
  }).filter(a => a.estimable > 0.005)
  // Revisión de %: dinero que nunca se podría estimar si los conceptos no suman 100%
  const avisosPct = []
  disciplines.forEach(d => {
    const estimable = disciplineSubtotal(d, rates).estimable
    const normales = (d.concepts || []).filter(c => c.type !== 'Finiquito')
    const suma = normales.reduce((n, c) => n + (parseFloat(c.pct) || 0), 0)
    if (estimable > 0.5 && Math.abs(suma - 100) > 0.05)
      avisosPct.push(`${d.name}: los conceptos suman ${Math.round(suma * 100) / 100}% (${suma < 100 ? `faltan ${fmtMoney(estimable * (100 - suma) / 100, project.currency)} por asignar` : `${fmtMoney(estimable * (suma - 100) / 100, project.currency)} de más`})`)
  })
  if (totals.finiquito > 0.5) {
    const sumaFin = disciplines.flatMap(d => d.concepts || []).filter(c => c.type === 'Finiquito').reduce((n, c) => n + (parseFloat(c.pct) || 0), 0)
    if (Math.abs(sumaFin - 100) > 0.05)
      avisosPct.push(`Finiquito (${fmtMoney(totals.finiquito, project.currency)}): sus conceptos suman ${Math.round(sumaFin * 100) / 100}%${sumaFin === 0 ? ', no se podrá cobrar desde la estimación' : ''}. Lo usual en BEA: 45% revisión preliminar, 30% revisión final, 25% certificación.`)
  }
  const hasRateColumns = 'anticipo_pct' in project
  const sentCount = estimations.filter(e => e.status === 'Enviada').length
  const teamMembers = getTeamMembers()

  return (
    <div className="main">
      {/* Breadcrumb */}
      <div className="breadcrumb">
        <a onClick={() => navigate('/proyectos')}>Mis Proyectos</a>
        <span className="sep">›</span>
        <span className="current">{project.name}</span>
      </div>

      {project.origen_datos === 'sin_estimaciones' && sentCount === 0 && (
        <div className="readonly-banner" style={{ background: 'var(--warning-soft)', color: 'var(--warning)', borderColor: 'var(--warning)' }}>
          <span>
            ⚠ <strong>No se encontraron estimaciones</strong> de este proyecto en Drive, así que se dio de alta
            sin conceptos ni saldo. Cuando se active o reactive, captura aquí sus disciplinas y conceptos y
            después registra sus estimaciones desde <strong>Estimación del mes</strong>.
            {project.nota_migracion ? <><br /><small>{project.nota_migracion}</small></> : null}
          </span>
        </div>
      )}

      {/* Header */}
      <div className="page-header">
        <div>
          <h1 className="page-title">{project.name}</h1>
          <div style={{ fontSize: 17, fontWeight: 700, color: 'var(--green-dark)', marginTop: 4 }}>
            ⚙ Configuración del Proyecto
          </div>
          <div className="page-subtitle">{project.client || 'Sin cliente'}</div>
        </div>
        <div className="flex" style={{ flexWrap: 'wrap', gap: 8 }}>
          {project.status === 'Activo' && (
            <button className="btn btn-primary" onClick={goToEstimation}>Estimación del mes →</button>
          )}
          <button className="btn btn-outline" onClick={() => navigate(`/projects/${id}/proyecciones`)}>📈 Proyecciones</button>
          <button className="btn btn-outline" onClick={() => navigate(`/projects/${id}/aditivas`)}>📋 Aditivas</button>
          <button className="btn btn-outline" onClick={() => navigate(`/projects/${id}/history`)}>Historial</button>
          <button className="btn btn-danger" onClick={() => setModal({
            title: 'Eliminar proyecto',
            body: `¿Eliminar el proyecto <strong>${project.name}</strong> y todas sus estimaciones? Esta acción no se puede deshacer.`,
            onConfirm: deleteProject,
          })}>Eliminar</button>
        </div>
      </div>

      {/* Status pill */}
      <div style={{ marginBottom: 16, display: 'flex', gap: 8, alignItems: 'center' }}>
        <span className={`status-pill${saving ? ' dirty' : ''}`}>{saving ? 'Guardando...' : 'Guardado'}</span>
      </div>

      {/* KPIs */}
      <div className="grid grid-4 mb-md">
        <div className="stat-box">
          <div className="stat-label">Importe Total</div>
          <div className="stat-value">{fmtMoney(totals.importeTotal, project.currency)}</div>
          <div className="stat-sub">{project.currency}</div>
        </div>
        <div className="stat-box">
          <div className="stat-label">Estimable ({fmtPct(100 - rates.anticipoPct - rates.finiquitoPct)})</div>
          <div className="stat-value green">{fmtMoney(totals.estimable, project.currency)}</div>
          <div className="stat-sub">Con descuento: {fmtMoney(totals.conDescuento, project.currency)} · Anticipo: {fmtMoney(totals.anticipo, project.currency)} · Finiquito: {fmtMoney(totals.finiquito, project.currency)}</div>
        </div>
        <div className="stat-box">
          <div className="stat-label">Estimaciones</div>
          <div className="stat-value">{estimations.length}</div>
          <div className="stat-sub">{sentCount} enviadas</div>
        </div>
        <div className="stat-box">
          <div className="stat-label">Estado</div>
          <div className="stat-value" style={{ fontSize: 16 }}>
            <span className={`state-badge state-${project.status}`} style={{ position: 'static', padding: '4px 10px' }}>
              {project.status}
            </span>
          </div>
        </div>
      </div>

      {/* Por estimar y avance (lo enviado hasta hoy) */}
      {totals.estimable > 0.005 && (
        <div className="grid grid-4 mb-md">
          <div className="stat-box">
            <div className="stat-label">Por estimar</div>
            <div className="stat-value">{fmtMoney(avance.porEstimar, project.currency)}</div>
            <div className="progress" style={{ margin: '6px 0 4px' }}><div className="progress-bar" style={{ width: `${Math.min(100, avance.advanceGlobal)}%` }} /></div>
            <div className="stat-sub">Avance global <strong>{fmtPct(avance.advanceGlobal)}</strong> · Estimado {fmtMoney(avance.acumGlobal, project.currency)}</div>
          </div>
          {porArea.map(a => (
            <div className="stat-box" key={a.area}>
              <div className="stat-label">Por estimar · {a.area}</div>
              <div className="stat-value">{fmtMoney(a.porEstimar, project.currency)}</div>
              <div className="progress" style={{ margin: '6px 0 4px' }}><div className="progress-bar" style={{ width: `${Math.min(100, a.pct)}%` }} /></div>
              <div className="stat-sub">Avance <strong>{fmtPct(a.pct)}</strong> · Estimado {fmtMoney(a.estimado, project.currency)} de {fmtMoney(a.estimable, project.currency)}</div>
            </div>
          ))}
        </div>
      )}

      {soloLectura && (
        <div className="readonly-banner" style={{ marginBottom: 16 }}>👁 {ajeno ? AVISO_AJENO : 'Tienes acceso de solo lectura a este proyecto.'}</div>
      )}
      <fieldset disabled={soloLectura} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
      {/* ── Datos Generales ────────────────────────────────────── */}
      <div className="card mb-md">
        <div className="section-header"><div className="section-title">Datos Generales</div></div>
        <div className="grid grid-3 mb-md">
          <Field label="Nombre del proyecto">
            <input value={project.name} onChange={e => setProjectField('name', e.target.value)} />
          </Field>
          <Field label="Cliente">
            <input value={project.client} onChange={e => setProjectField('client', e.target.value)} />
          </Field>
          {'color' in project && (
            <Field label="Color del proyecto">
              <div className="paleta-proy" role="radiogroup" aria-label="Color del proyecto">
                {PALETA_PROYECTOS.map(c => (
                  <button key={c} type="button" role="radio" aria-checked={colorProyecto(project) === c} aria-label={c}
                    className={colorProyecto(project) === c ? 'sel' : ''} style={{ background: c }} onClick={() => setProjectField('color', c)} />
                ))}
              </div>
              <div className="sub" style={{ fontSize: 11.5, marginTop: 3 }}>Así se reconoce el proyecto en toda la BEApp (lista, estimaciones, proyecciones, Track).</div>
            </Field>
          )}
          <Field label="Ubicación">
            <input value={project.location} onChange={e => setProjectField('location', e.target.value)} placeholder="Calle, número, colonia, municipio, estado" />
            {/leed/i.test(project.service_type || '') && <div className="sub" style={{ fontSize: 11.5, marginTop: 3 }}>Para LEED v5 captura la dirección completa del predio: con ella se llenan solas las evaluaciones de resiliencia climática, impacto humano y carbono.</div>}
          </Field>
          <Field label="Tipo de servicio">
            <select value={project.service_type} onChange={e => setProjectField('service_type', e.target.value)}>
              {(SERVICE_TYPES.includes(project.service_type) ? SERVICE_TYPES : [project.service_type, ...SERVICE_TYPES])
                .map(o => <option key={o}>{o}</option>)}
            </select>
          </Field>
          <Field label="Fase actual (según estimaciones)">
            <div style={{ padding: '8px 0', fontSize: 13, color: 'var(--navy)' }}>
              {projectPhase(disciplines, estimations, projectRates(project)) || 'No aplica'}
            </div>
          </Field>
          <Field label="Estado">
            <select value={project.status} onChange={e => setProjectField('status', e.target.value)}>
              {['Activo','Pausado','Inactivo','Terminado','Cancelado'].map(o => <option key={o}>{o}</option>)}
            </select>
          </Field>
          <Field label="Fecha de inicio de Proyecto">
            <input type="date" value={project.start_date || ''} onChange={e => setProjectField('start_date', e.target.value)} />
          </Field>
          <Field label="Fecha estimada de fin de Proyecto">
            <input type="date" value={project.end_date || ''} onChange={e => setProjectField('end_date', e.target.value)} />
          </Field>
          <Field label="Moneda">
            <select value={project.currency} onChange={e => setProjectField('currency', e.target.value)}>
              {['MXN','USD'].map(o => <option key={o}>{o}</option>)}
            </select>
          </Field>
          <Field label="Meses de diseño (Fase 2)">
            <input type="number" min="1" max="60" value={project.meses_fase2}
              onChange={e => setProjectField('meses_fase2', parseInt(e.target.value) || 8)} />
          </Field>
          <Field label="Meses de construcción (Fase 3)">
            <input type="number" min="1" max="60" value={project.meses_fase3}
              onChange={e => setProjectField('meses_fase3', parseInt(e.target.value) || 18)} />
          </Field>
          <Field label="Anticipo (% del importe con descuento)">
            <Numero2 min="0" max="100" step="0.01" value={rates.anticipoPct} disabled={!hasRateColumns}
              title={hasRateColumns ? '' : 'Falta correr la migración de la base de datos'}
              onChange={e => setProjectField('anticipo_pct', parseFloat(e.target.value) || 0)} />
          </Field>
          <Field label="Finiquito (% retenido hasta certificación)">
            <Numero2 min="0" max="100" step="0.01" value={rates.finiquitoPct} disabled={!hasRateColumns}
              title={hasRateColumns ? '' : 'Falta correr la migración de la base de datos'}
              onChange={e => setProjectField('finiquito_pct', parseFloat(e.target.value) || 0)} />
          </Field>
          <Field label="Cliente responsable (nombre)">
            <input value={project.client_contact_name} onChange={e => setProjectField('client_contact_name', e.target.value)} />
          </Field>
          <Field label="Cliente responsable (email)">
            <input type="email" value={project.client_contact_email} onChange={e => setProjectField('client_contact_email', e.target.value)} />
          </Field>
        </div>
      </div>

      {/* ── Contrato y cobranza (para indicadores; solo si la base ya tiene las columnas) ── */}
      {'fecha_firma' in project && (
        <div className="card mb-md">
          <div className="section-header"><div className="section-title">Contrato y cobranza</div></div>
          <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 10 }}>
            Alimenta los indicadores de venta, cartera y días de cobro. La fecha de firma es la que cuenta como venta del mes.
          </div>
          <div className="grid grid-3">
            <Field label="Fecha de firma del contrato">
              <input type="date" value={project.fecha_firma || ''} onChange={e => setProjectField('fecha_firma', e.target.value)} />
            </Field>
            <Field label={`Monto contratado sin IVA (${project.currency})`}>
              <input type="number" min="0" step="0.01" value={project.monto_contrato ?? ''} placeholder="Si se deja vacío, el importe con descuento"
                onChange={e => setProjectField('monto_contrato', e.target.value)} />
            </Field>
            <Field label="Días de crédito para cobrar">
              <input type="number" min="0" max="365" value={project.dias_credito ?? 30} onChange={e => setProjectField('dias_credito', parseInt(e.target.value) || 0)} />
            </Field>
            {project.status === 'Pausado' && (
              <Field label="Motivo de la pausa">
                <select value={project.motivo_pausa || ''} onChange={e => setProjectField('motivo_pausa', e.target.value)}>
                  {['', 'Suspendido por el cliente', 'Suspendido por BEA (técnico)', 'Suspendido por BEA (administración)'].map(o => <option key={o} value={o}>{o || '—'}</option>)}
                </select>
              </Field>
            )}
          </div>
        </div>
      )}

      {/* ── Equipo ────────────────────────────────────────────── */}
      <div className="card mb-md">
        <div className="section-header">
          <div className="section-title">Equipo del Proyecto</div>
          {directorio.available ? (
            <button className="btn btn-outline btn-sm" onClick={() => navigate('/directorio')}>👥 Directorio</button>
          ) : (
            <button className="btn btn-outline btn-sm" onClick={() => {
              const name = prompt('Nombre del nuevo miembro del equipo:')
              if (name?.trim()) saveTeamMemberLocally(name.trim())
            }}>+ Agregar miembro</button>
          )}
        </div>
        {directorio.available && (
          <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 10 }}>
            Quien asignes aquí verá este proyecto automáticamente al entrar con su cuenta.
          </div>
        )}
        <div className="grid grid-3">
          {directorio.available && TEAM_ROLES.map(([role, label]) => {
            const current = (members[role] || [])[0] || ''
            const area = TEAM_ROLE_AREA[role]
            const activos = directorio.data.filter(p => p.activo)
            const sugeridos = area ? activos.filter(p => p.area === area) : activos
            const otros = area ? activos.filter(p => p.area !== area) : []
            const legacy = !current && (project.team || {})[role]
            return (
              <Field key={role} label={label}>
                <select value={current} onChange={e => assignTeamRole(role, e.target.value)}>
                  <option value="">{legacy ? `${legacy} (sin cuenta ligada)` : '— Seleccionar —'}</option>
                  <optgroup label={area || 'Todos'}>
                    {sugeridos.map(p => <option key={p.email} value={p.email}>{p.nombre}</option>)}
                  </optgroup>
                  {otros.length > 0 && (
                    <optgroup label="Otras áreas">
                      {otros.map(p => <option key={p.email} value={p.email}>{p.nombre} · {p.area || 'sin área'}</option>)}
                    </optgroup>
                  )}
                </select>
              </Field>
            )
          })}
          {!directorio.available && TEAM_ROLES.map(([role, label]) => (
            <Field key={role} label={label}>
              <select value={(project.team || {})[role] || ''} onChange={e => {
                const val = e.target.value
                if (val) saveTeamMemberLocally(val)
                setTeamField(role, val)
              }}>
                <option value="">— Seleccionar —</option>
                {teamMembers.map(m => <option key={m} value={m}>{m}</option>)}
              </select>
            </Field>
          ))}
        </div>
      </div>

      <DesfasesProyecto projectId={id} moneda={project.currency || 'MXN'} />

      {/* ── Disciplinas ───────────────────────────────────────── */}
      <div className="card mb-md">
        <div className={`section-header${!abierto('montos') && disciplines.length > 0 ? ' plegada' : ''}`}>
          <button type="button" className="seccion-plegable" onClick={() => alternar('montos')} aria-expanded={abierto('montos')}>
            <span className="chevron">{abierto('montos') ? '▾' : '▸'}</span>
            <span className="section-title">Montos por Disciplina</span>
            {!abierto('montos') && disciplines.length > 0 && (
              <span className="resumen-plegado">{disciplines.length} disciplinas · Estimable {fmtMoney(totals.estimable, project.currency)}</span>
            )}
          </button>
          <div className="flex gap-sm">
            <button className="btn btn-outline btn-sm" onClick={addDiscipline}>+ Disciplina</button>
          </div>
        </div>
        {!abierto('montos') && disciplines.length > 0 ? null : disciplines.length === 0 ? (
          <div style={{ color: 'var(--text-muted)', fontSize: 13, padding: '12px 0' }}>
            {saving ? `Cargando las disciplinas de ${project.service_type}…`
              : !plantillaServicio(project.service_type) ? 'Este tipo de servicio no tiene plantilla. Agrega las disciplinas con "+ Disciplina".'
              : soloLectura || estimations.length > 0 ? 'Sin disciplinas.'
              : <>Sin disciplinas. Elige el tipo de servicio y se cargan solas sus disciplinas y conceptos, o{' '}
                  <button type="button" className="btn-link" style={{ padding: 0, border: 0, background: 'none', color: 'var(--green-dark)', cursor: 'pointer', textDecoration: 'underline', font: 'inherit' }}
                    onClick={() => programarPlantilla(project, { porTipo: true })}>cárgalas ahora para {project.service_type}</button>.</>}
          </div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th style={{ minWidth: 220 }}>Disciplina</th>
                  <th>Área</th>
                  <th className="num">Monto Total</th>
                  <th className="num">Desc. %</th>
                  <th className="num">Con Descuento</th>
                  <th className="num">Estimable</th>
                  <th className="num">Tarifa HH</th>
                  <th className="num">Total HH</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {disciplines.map(d => {
                  const s = disciplineSubtotal(d, rates)
                  return (
                    <tr key={d.id}>
                      <td>
                        <textarea rows={2}
                          style={{ width: '100%', minWidth: 200, resize: 'vertical', fontSize: 13, padding: '5px 7px', border: '1px solid var(--border)', borderRadius: 4, fontFamily: 'inherit', lineHeight: 1.4, background: 'transparent' }}
                          value={d.name}
                          onChange={e => saveDisciplineField(d.id, 'name', e.target.value)} />
                      </td>
                      <td>
                        <select value={disciplineArea(d) || ''} disabled={!('area' in d)}
                          title={'area' in d ? '' : 'Falta correr la migración de la base de datos'}
                          onChange={e => saveDisciplineField(d.id, 'area', e.target.value || null)}>
                          <option value="">— (finiquito)</option>
                          {AREAS.map(a => <option key={a} value={a}>{a}</option>)}
                        </select>
                      </td>
                      <td className="num">
                        <input type="number" step="0.01" style={{ textAlign: 'right' }}
                          value={d.monto_total}
                          onChange={e => saveDisciplineField(d.id, 'monto_total', parseFloat(e.target.value) || 0)} />
                      </td>
                      <td className="num">
                        <Numero2 step="0.01"
                          value={d.descuento}
                          onChange={e => saveDisciplineField(d.id, 'descuento', parseFloat(e.target.value) || 0)} />
                      </td>
                      <td className="num">{fmtMoney(s.conDesc, project.currency)}</td>
                      <td className="num"><strong>{fmtMoney(s.estimable, project.currency)}</strong></td>
                      <td className="num">
                        <input type="number" step="0.01"
                          value={d.tarifa_hh}
                          onChange={e => saveDisciplineField(d.id, 'tarifa_hh', parseFloat(e.target.value) || 0)} />
                      </td>
                      <td className="num">{s.totalHH.toFixed(1)}</td>
                      <td>
                        <button className="btn btn-ghost btn-xs" title="Eliminar disciplina"
                          onClick={() => setModal({
                            title: 'Eliminar disciplina',
                            body: `¿Eliminar <strong>${d.name}</strong> y todos sus conceptos? Esta acción no se puede deshacer.`,
                            onConfirm: () => removeDiscipline(d.id),
                          })}>✕</button>
                      </td>
                    </tr>
                  )
                })}
                {/* Fila de totales */}
                <tr style={{ background: 'var(--surface)', fontWeight: 700 }}>
                  <td>TOTALES</td>
                  <td></td>
                  <td className="num">{fmtMoney(totals.importeTotal, project.currency)}</td>
                  <td></td>
                  <td className="num">{fmtMoney(totals.conDescuento, project.currency)}</td>
                  <td className="num" style={{ color: 'var(--green-dark)' }}>{fmtMoney(totals.estimable, project.currency)}</td>
                  <td colSpan={3}></td>
                </tr>
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* ── Conceptos por Disciplina ───────────────────────────── */}
      {disciplines.length > 0 && (
        <div className="card mb-md">
          <div className={`section-header${!abierto('conceptos') ? ' plegada' : ''}`}>
            <button type="button" className="seccion-plegable" onClick={() => alternar('conceptos')} aria-expanded={abierto('conceptos')}>
              <span className="chevron">{abierto('conceptos') ? '▾' : '▸'}</span>
              <span className="section-title">Conceptos por Disciplina</span>
              {!abierto('conceptos') && (
                <span className="resumen-plegado">{disciplines.reduce((n, d) => n + d.concepts.length, 0)} conceptos en {disciplines.length} disciplinas</span>
              )}
            </button>
            <div className="flex gap-sm">
              {abierto('conceptos') && <>
                <button className="btn btn-outline btn-sm" onClick={() => todasDisciplinas(true)}>Desplegar todo</button>
                <button className="btn btn-outline btn-sm" onClick={() => todasDisciplinas(false)}>Plegar todo</button>
              </>}
              <input ref={csvInputRef} type="file" accept=".csv" style={{ display: 'none' }} onChange={handleCSVFile} />
              <button className="btn btn-outline btn-sm"
                onClick={() => setCsvModal(true)}>
                📥 Cargar plantilla CSV
              </button>
            </div>
          </div>

          {avisosPct.length > 0 && (
            <div className="warning-banner" style={{ display: 'block' }}>
              <div style={{ marginBottom: 4 }}>⚠ Revisa los % de conceptos: así como están, parte del contrato no se podría estimar.</div>
              <ul style={{ margin: '0 0 0 18px', fontWeight: 500 }}>{avisosPct.map(t => <li key={t}>{t}</li>)}</ul>
            </div>
          )}
          {abierto('conceptos') && disciplines.map(d => {
            const s = disciplineSubtotal(d, rates)
            const abiertaD = abierto('d:' + d.id)
            const totalPct = d.concepts.reduce((sum, c) => sum + (parseFloat(c.pct) || 0), 0)
            const roundedPct = Math.round(totalPct * 10) / 10
            const advPct = disciplineAdvancePct(d, estimations)

            return (
              <div key={d.id} className="discipline-block">
                <div className="discipline-header">
                  <div style={{ flex: 1, cursor: 'pointer' }} onClick={() => alternar('d:' + d.id)} role="button" aria-expanded={abiertaD}>
                    <div className="discipline-name"><span className="chevron">{abiertaD ? '▾' : '▸'}</span> {d.name}</div>
                    <div style={{ marginTop: 6, display: 'flex', alignItems: 'center', gap: 10, fontSize: 11, color: 'var(--text-muted)' }}>
                      <span>Estimado: <strong style={{ color: 'var(--green-dark)' }}>{fmtPct(advPct)}</strong></span>
                      <div className="progress" style={{ flex: 1, maxWidth: 180 }}>
                        <div className="progress-bar" style={{ width: `${Math.min(100, advPct)}%` }} />
                      </div>
                      <span>({fmtPct(roundedPct)} % asignado)</span>
                    </div>
                  </div>
                  <div className="discipline-stats">
                    <span>Estimable: <strong>{fmtMoney(s.conDesc, project.currency)}</strong></span>
                    <span>Conceptos: <strong>{d.concepts.length}</strong></span>
                    <button className="btn btn-outline btn-sm" onClick={() => equalizePercentages(d.id)}>⟳ % iguales</button>
                    <button className="btn btn-outline btn-sm" onClick={() => { addConcept(d.id); alternar('d:' + d.id, true) }}>+ Concepto</button>
                  </div>
                </div>

                {abiertaD && <>
                <div className="table-wrap" style={{ border: 'none', borderRadius: 0 }}>
                  <table>
                    <thead>
                      <tr>
                        <th style={{ width: 80 }}>Clave</th>
                        <th>Descripción</th>
                        <th>Entregable</th>
                        <th className="num" style={{ width: 110 }}>% del monto</th>
                        <th className="num" style={{ width: 130 }}>Monto</th>
                        <th style={{ width: 120 }}>Tipo</th>
                        <th style={{ width: 30 }}></th>
                      </tr>
                    </thead>
                    <tbody>
                      {d.concepts.length === 0 ? (
                        <tr>
                          <td colSpan={7} style={{ textAlign: 'center', color: 'var(--text-muted)', padding: 18 }}>
                            Sin conceptos · agrega el primero con el botón "+ Concepto"
                          </td>
                        </tr>
                      ) : d.concepts.map(c => (
                        <tr key={c.id} className={`concept-row${c.type === 'Finiquito' ? ' finiquito' : ''}`}>
                          <td>
                            <input value={c.key || ''}
                              onChange={e => saveConceptField(d.id, c.id, 'key', e.target.value)} />
                          </td>
                          <td>
                            <textarea rows={2}
                              style={{ width: '100%', minWidth: 200, resize: 'vertical', fontSize: 12, padding: '4px 6px', border: '1px solid var(--border)', borderRadius: 4, fontFamily: 'inherit', lineHeight: 1.4 }}
                              value={c.description || ''}
                              onChange={e => saveConceptField(d.id, c.id, 'description', e.target.value)} />
                          </td>
                          <td>
                            <input value={c.deliverable || ''}
                              onChange={e => saveConceptField(d.id, c.id, 'deliverable', e.target.value)} />
                          </td>
                          <td className="num">
                            <input type="number" step="0.1" min="0" max="100"
                              value={Math.round((c.pct || 0) * 10) / 10}
                              onChange={e => saveConceptField(d.id, c.id, 'pct', parseFloat(e.target.value) || 0)} />
                          </td>
                          <td className="num">
                            <strong>{fmtMoney(conceptAmount(c, d, rates, disciplines), project.currency)}</strong>
                          </td>
                          <td>
                            <select value={c.type || 'Normal'}
                              onChange={e => saveConceptField(d.id, c.id, 'type', e.target.value)}>
                              <option>Normal</option>
                              <option>Finiquito</option>
                            </select>
                          </td>
                          <td>
                            <button className="btn btn-ghost btn-xs"
                              onClick={() => setModal({
                                title: 'Eliminar concepto',
                                body: `¿Eliminar el concepto <strong>${c.description || c.key}</strong>?`,
                                onConfirm: () => removeConcept(d.id, c.id),
                              })}>✕</button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Resumen de % */}
                <div style={{ margin: '6px 12px 10px', padding: '6px 12px', background: 'var(--surface-2)', borderRadius: 'var(--radius)', fontSize: 11, color: 'var(--text-muted)' }}>
                  {roundedPct > 100
                    ? <span style={{ color: 'var(--danger)', fontWeight: 700 }}>⚠ Suma de % supera el 100% ({roundedPct}%)</span>
                    : roundedPct > 0
                      ? <span>Suma asignada: <strong style={{ color: 'var(--navy)' }}>{roundedPct}%</strong> &nbsp;·&nbsp; Disponible: <strong style={{ color: 'var(--green-dark)' }}>{Math.round((100 - roundedPct) * 10) / 10}%</strong></span>
                      : null}
                </div>
                </>}
              </div>
            )
          })}
        </div>
      )}

      </fieldset>

      {/* ── Botón final ────────────────────────────────────────── */}
      <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 24, paddingTop: 16, borderTop: '2px solid var(--green)' }}>
        <button className="btn btn-primary" style={{ fontSize: 15, padding: '12px 28px' }} onClick={goToEstimation}>
          ✓ Configuración completada → Ir a Estimación del mes
        </button>
      </div>

      {/* Modal de confirmación */}
      {modal && (
        <Modal
          title={modal.title}
          body={modal.body}
          confirmText="Eliminar"
          onConfirm={modal.onConfirm}
          onClose={() => setModal(null)}
        />
      )}

      {/* Modal instrucciones CSV */}
      {csvModal && (
        <CsvInstructionsModal
          onClose={() => setCsvModal(false)}
          onConfirm={() => { setCsvModal(false); csvInputRef.current?.click() }}
        />
      )}
    </div>
  )
}

// ── Sub-componente Field ──────────────────────────────────────────────────────
function Field({ label, children }) {
  return (
    <div className="field">
      <label>{label}</label>
      {children}
    </div>
  )
}

// ── Modal instrucciones CSV ───────────────────────────────────────────────────
function CsvInstructionsModal({ onClose, onConfirm }) {
  const example = [
    'disciplina,clave,descripcion,entregable,monto,tipo',
    '"Fase Dos: Asesoría LEED Diseño",2.b.01,"Seguimiento LEED diseño mes 1: reunión mensual","1. Reporte.",47520,Normal',
    ',2.b.02,"Seguimiento LEED diseño mes 2: reunión mensual","1. Reporte.",47520,Normal',
    ',2.09,"Reporte de Revisión de Diseño Final","1. Reporte.",7272,Normal',
    '"Fundamental Commissioning",4.18,"Seguimiento de proyecto mes 14","1. Reporte.",5486.4,Normal',
    ',4.23,"Revisión de pruebas pre-funcionales","1. Reporte.",9144,FINIQUITO',
  ].join('\n')

  const cols = [
    ['A', 'disciplina', 'Nombre de la disciplina. Déjala vacía en los conceptos que pertenecen a la misma disciplina (como celdas combinadas en Excel).', 'Sí (primera de cada grupo)'],
    ['B', 'clave', 'Clave única del concepto (ej: 2.b.01, 4.18)', 'Sí'],
    ['C', 'descripcion', 'Descripción completa del concepto', 'Sí'],
    ['D', 'entregable', 'Entregable asociado (ej: 1. Reporte.)', 'No (puede quedar vacío)'],
    ['E', 'monto', 'Monto del concepto en pesos, sin comas ni $ (ej: 47520)', 'No (puede ser 0)'],
    ['F', 'tipo', 'Normal o FINIQUITO', 'Sí'],
  ]

  return (
    <div className="modal-overlay show" onClick={e => e.target === e.currentTarget && onClose()}>
      <div className="modal" style={{ maxWidth: 700 }}>
        <div className="modal-title">📥 Cargar plantilla CSV — Requisitos</div>
        <div className="modal-body" style={{ maxHeight: '65vh', overflowY: 'auto' }}>
          <div className="warning-banner" style={{ marginBottom: 14 }}>
            ⚠ La carga del CSV reemplazará todas las disciplinas y conceptos actuales del proyecto.
          </div>
          <p style={{ fontWeight: 700, marginBottom: 8 }}>Columnas requeridas (en este orden):</p>
          <div style={{ overflowX: 'auto', marginBottom: 14 }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
              <thead>
                <tr style={{ background: 'var(--surface)' }}>
                  {['Col.', 'Nombre', 'Descripción', 'Requerida'].map(h => (
                    <th key={h} style={{ padding: '6px 10px', textAlign: 'left', border: '1px solid var(--border)', fontWeight: 700 }}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {cols.map(([col, name, desc, req]) => (
                  <tr key={col}>
                    <td style={{ padding: '5px 10px', border: '1px solid var(--border)', fontWeight: 700, color: 'var(--navy)' }}>{col}</td>
                    <td style={{ padding: '5px 10px', border: '1px solid var(--border)', fontFamily: 'monospace', color: 'var(--green-dark)' }}>{name}</td>
                    <td style={{ padding: '5px 10px', border: '1px solid var(--border)', color: 'var(--text-soft)' }}>{desc}</td>
                    <td style={{ padding: '5px 10px', border: '1px solid var(--border)', color: req.startsWith('Sí') ? 'var(--green-dark)' : 'var(--text-muted)', fontWeight: req.startsWith('Sí') ? 700 : 400 }}>{req}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p style={{ fontWeight: 700, marginBottom: 8 }}>Ejemplo del archivo:</p>
          <pre style={{ background: 'var(--surface-2)', padding: '10px 12px', borderRadius: 'var(--radius)', fontSize: 11, overflowX: 'auto', whiteSpace: 'pre', border: '1px solid var(--border)' }}>
            {example}
          </pre>
          <p style={{ marginTop: 12, fontSize: 12, color: 'var(--text-muted)' }}>
            💡 <strong>Tip:</strong> En Excel, cuando una disciplina abarca varios conceptos, deja la columna A vacía en las filas siguientes. Guarda el archivo con "CSV UTF-8" para evitar problemas con acentos.
          </p>
        </div>
        <div className="modal-actions">
          <button className="btn btn-outline" onClick={onClose}>Cancelar</button>
          <button className="btn btn-primary" onClick={onConfirm}>Entendido — seleccionar archivo CSV</button>
        </div>
      </div>
    </div>
  )
}
