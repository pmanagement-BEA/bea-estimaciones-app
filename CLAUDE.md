# BEApp: guía para Claude

La BEApp es la app interna de **BEA (Bioconstrucción y Energía Alternativa)**, consultora mexicana de Commissioning (Cx), LEED y modelación energética. La usa el PMO y todo el equipo para estimaciones mensuales de cobro, aditivas, proyecciones, indicadores, horas (Track), checador, vacaciones y LEED v5.

**Está en producción con datos reales.** Cada cambio que llega a `main` se publica solo en unos minutos en https://app.bioconstruccion.com.mx/ y lo ve toda la empresa.

- Responde y escribe todo en **español de México**: textos de la app, commits, PRs, comentarios del código.
- El dueño funcional es **Héctor González** (PMO). Las decisiones de negocio son suyas; si algo no está claro, pregúntale antes de inventar una regla.
- Repositorio: `pmanagement-BEA/bea-estimaciones-app` (cuenta de BEA). Base de datos: Supabase, proyecto `bea-estimaciones`, ref `klpqrnxaeyajutzllsyq`, organización BEA.

---

## 1. Antes de tocar nada: trabajo simultáneo (obligatorio)

**Hay más de un Claude cambiando esta app al mismo tiempo**: uno en la Mac de Héctor y otro en la cuenta de BEA (Claude Code en la web). Comparten el mismo repositorio y la **misma base de datos de producción**. Para no pisarse:

1. **Sincroniza primero.** `git fetch origin && git switch main && git pull --ff-only`. Nunca empieces sobre un `main` viejo.
2. **Mira qué está en curso.** `gh pr list --state open` y `git branch -r --sort=-committerdate | head`. Lee el título y los archivos de cada PR abierto (`gh pr view <n> --json files`). Si alguno toca los mismos archivos, la misma tabla o la misma pantalla que tu cambio, **detente y avísale a Héctor** antes de seguir.
3. **Una rama por cambio**, con nombre corto en español que diga qué es: `indicadores-columna-total`, `leed-v5-sedes`, `fix-cobranza-vencidas`. Nunca hagas commit directo a `main`. Nunca `git push --force` a `main`.
4. **Cambios chicos y enfocados.** Un PR = una cosa. No reformatees ni "limpies" archivos que no tienen que ver: eso genera conflictos con el otro Claude.
5. **Antes de fusionar**, vuelve a traer `main` (`git fetch && git rebase origin/main`), resuelve conflictos conservando el trabajo de ambos, y corre `npm run build` otra vez.
6. **Migraciones de base de datos: una a la vez.** La base es una sola. Antes de escribir una migración revisa `supabase/` en `main` y en los PRs abiertos para no repetir nombre ni chocar con otra. Ver la sección 4.
7. **Deja rastro.** En la descripción del PR pon qué cambió, qué archivos toca, si lleva migración (y si ya se aplicó) y cómo se probó. Es lo que el otro Claude va a leer.
8. Si encuentras en `main` un cambio que no entiendes o que parece romper algo, **no lo reviertas por tu cuenta**: pregúntale a Héctor. Puede ser trabajo reciente del otro Claude.

---

## 2. Cómo se publica un cambio

```
rama → commits → push → PR → (revisión) → merge a main → GitHub Actions compila y publica en Pages
```

- El workflow es `.github/workflows/deploy.yml`: en cada push a `main` corre `npm ci && npm run build` con los secretos `VITE_SUPABASE_URL` y `VITE_SUPABASE_ANON_KEY` y publica `dist/`. Tarda ~1–2 min. Revisa que termine en verde: `gh run list --limit 3` / `gh run watch`.
- **Antes de abrir el PR**: `npm run build` sin errores y `npm run lint` (oxlint) sin errores nuevos. Si tocaste `src/utils/calculations.js`, corre también `node tests/calculos-612.mjs` (ver sección 9).
- Commits y títulos de PR en español, en una línea que diga el efecto para el usuario, con prefijo del módulo: `Indicadores: …`, `LEED v5: …`, `Estimaciones: …`, `Track: …`. Así está todo el historial.
- Solo fusiona cuando Héctor lo pida o lo apruebe. Si te pide "súbelo", eso incluye fusionar y confirmar que el deploy terminó.
- Los usuarios con la app abierta ven una barra "Hay una versión nueva → Actualizar" (`src/components/VersionNueva.jsx`); no hace falta avisarles.
- La app vive en la raíz del dominio `app.bioconstruccion.com.mx` (`base: '/'` en `vite.config.js`; dominio propio configurado en GitHub → Settings → Pages y registro CNAME `app → pmanagement-bea.github.io` en el DNS de GoDaddy). Usa siempre `import.meta.env.BASE_URL` para rutas de archivos de `public/`, nunca rutas fijas. Si cambia el dominio, también hay que actualizar la Site URL y las Redirect URLs de Supabase Auth.

**Local:** `npm install` y luego `npm run dev` (puerto 5174). Necesita `.env.local` con `VITE_SUPABASE_URL` y `VITE_SUPABASE_ANON_KEY` (ver `.env.example`; **nunca subas `.env.local`** ni pegues llaves en código, commits o PRs). Ojo: en local la app apunta a la **misma base de producción**; lo que guardes ahí es real.

---

## 3. Stack y convenciones de código

- **Vite 8 + React 19 + react-router 7 + `@supabase/supabase-js`**. JavaScript/JSX, sin TypeScript. ExcelJS y JSZip para exportar.
- **No hay backend propio.** El navegador habla directo con Supabase con la llave anónima; **la seguridad real es el RLS de la base** (sección 4). Ocultar un botón en la UI no protege nada.
- Organización:
  - `src/pages/` una página por ruta (default export).
  - `src/components/` piezas reutilizables (`rh/` para Recursos Humanos).
  - `src/lib/<tema>.js` lógica y acceso a datos de cada módulo (llaman a `supabase.from(...)` / `supabase.rpc(...)`).
  - `src/utils/` matemáticas puras (`calculations.js`, `cierre.js`, `aditivas.js`, `format.js`).
  - `src/hooks/` `useAuth`, `useAjeno`, `useVeDesempeno`.
  - `supabase/` SQL (esquema y migraciones, se aplican a mano).
- Nombres nuevos en español (`cargarX`, `guardarX`, `puedeX`, `esX`, `veX`). El código viejo tiene nombres en inglés (`Projects`, `Estimation`, `profile`); no los renombres.
- Datos: `useEffect` + función async del `lib`, con guarda `let vivo = true` en el cleanup. No hay React Query ni store global. `useAuth()` se llama en cada componente que lo necesita.
- Errores: las funciones del `lib` regresan `{ data, error }` o un valor de respaldo (`[]`, `{}`, `false`). En pantalla: `toast('mensaje', true)` o una caja roja (`var(--danger)` sobre `var(--danger-soft)`). Muchas funciones toleran que falte una tabla o columna y muestran "falta correr migration_…": respeta ese patrón al agregar columnas.
- `localStorage`/`sessionStorage`: claves con prefijo `bea_`, siempre dentro de `try { } catch { /* sin almacenamiento */ }`.
- **ExcelJS y JSZip se cargan bajo demanda** con `cargarExcelJS()` / `cargarJSZip()` de `src/lib/cargarModulo.js` (y `bajarArchivo(buffer, nombre, mime)` para descargar). Nunca los importes de forma estática: inflan la carga inicial.
- Formatos: `fmtMoney`, `fmtPct`, `fmtDate` de `src/utils/format.js` (es-MX). Toasts: `import { toast } from '../components/Toast'`. Confirmaciones simples: `src/components/Modal.jsx`.
- Comentarios: cortos, en español, explicando el porqué.

### Estilos y tema
- **Todos los estilos globales están en `src/index.css`** (reglas de una línea agrupadas por prefijo: `tb-` topbar, `bl-` barra lateral, `inicio-`, `dsp-`, `rd-`, `-chk`, `-trk`, `-rh`). `src/App.css` no se usa.
- Usa las variables de `:root`: `--navy`, `--green`, `--bg`, `--card`, `--panel`, `--surface`, `--border`, `--text`, `--text-soft`, `--text-muted`, `--danger`, `--warning`, `--info`, `--radius`, etc. **Nunca pongas colores fijos**: el modo oscuro (`:root[data-theme=dark]`, cambia con el botón ☾/☀ de la barra superior, `src/lib/tema.js`) solo funciona con variables.
- Clases utilitarias: `.main`, `.page-title`, `.page-header`, `.card`, `.section-title`, `.grid-2/3/4`, `.flex-between`, `.muted`, `.btn` + `btn-primary|outline|ghost|danger|dark` + `btn-sm|xs`, `.field`, `.table-wrap`, `td.num`, `.spinner`, `.no-print`.
- Para algo único se vale `style={{ … }}` en línea, siempre con `var(--…)`.
- Números en tablas con `font-variant-numeric: tabular-nums` (clase `num`). Fuente del sistema, 14 px.
- Si cambias algo visual, revísalo en **modo claro y oscuro** y en pantalla angosta.

---

## 4. Base de datos (Supabase)

### Reglas de oro
1. **No hay runner de migraciones.** Cada cambio de esquema es un archivo `supabase/migration_AAAA_MM_<tema>.sql` que **alguien pega a mano en el SQL Editor** de Supabase. `arranque_*.sql` = carga inicial de datos; `datos_*.sql` = arreglos de datos de una sola vez.
2. **Idempotentes**: deben poder correrse dos veces sin romper nada. `create table if not exists`, `add column if not exists`, `create or replace function`, `drop policy if exists` antes de `create policy`, `on conflict do nothing`. Pon en el encabezado qué hace, "Se puede correr más de una vez" y "Requiere antes: …" si depende de otra.
3. **Solo aditivas.** No borres tablas, columnas ni datos existentes, ni cambies tipos, sin que Héctor lo pida explícitamente.
4. **La migración no se aplica sola al fusionar.** Escribe en el PR "Lleva migración: `supabase/migration_…sql` — PENDIENTE de aplicar" y avísale a Héctor. Si tienes el conector de Supabase con permiso de escritura, **pide confirmación antes de ejecutar** cualquier SQL que cambie esquema o datos, y nunca corras `delete`/`update` masivos ni `drop`.
5. El frontend debe seguir funcionando aunque la migración aún no esté aplicada (columna opcional, aviso "falta correr…"), porque el deploy suele llegar antes que la migración.
6. Zona horaria `America/Monterrey`. Meses como texto `'AAAA-MM'`. Correos siempre en minúsculas (`check (email = lower(email))`). Áreas siempre como `'Consultoría'`, `'Commissioning'`, `'Modelación'` (con acento). Dinero `numeric(14,2)`, porcentajes `numeric(9,6)` para cuadrar al peso con los Excel.
7. Nombres de políticas: `"<tabla>: <descripción en español>"`. Columnas de auditoría: `creado_por` / `actualizado_por default public.my_email()`.

### Una tabla nueva necesita
1. `alter table … enable row level security;`
2. Una política SELECT (normalmente `puede_ver_proyectos()` o `can_access_project(project_id)`).
3. Políticas de escritura con `using` **y** `with check`, usando el helper que corresponda.
4. Si solo se debe escribir por función: `security definer set search_path = public`, `revoke all … from public, anon; grant execute … to authenticated`.

**Sin política, el cliente no ve nada y no marca error: solo regresa vacío.** Es la causa número uno de "no aparece lo que guardé".

### Permisos (helpers SQL)
- Identidad: `auth.uid()` y `my_email()`. Rol: `profiles.role` ∈ `colaborador | lider | coordinador | lectura` (`is_coordinador()`, `is_lectura()`).
- Proyectos: `can_access_project(pid)` (dueño, coordinador o miembro del equipo) y `can_manage_project(pid)` (dueño, coordinador o líder). `puede_ver_proyectos()`: cualquier usuario con sesión **ve** todos los proyectos; editar solo dueño/equipo/coordinador. En la UI, `src/hooks/useAjeno.js` pone el proyecto en solo lectura si no eres del equipo.
- Banderas en `directorio` → funciones: `ve_desempeno()` (Indicadores, Cobranza, Comercial, ver todas las proyecciones), `es_admin_checador()`, `ve_reporte_diario()`, `ve_todo_track()` (cualquiera de las anteriores), `ve_costos()` (Finanzas). `es_direccion_general()` sale del `puesto` (Dirección General / CEO / DG).
- **Dar acceso a alguien = prender su bandera en `directorio`**, no meter correos fijos en SQL ni en el código.
- Alta de cuentas: el trigger `handle_new_user` **rechaza cualquier correo que no esté activo en `directorio`**. Las cuentas se crean desde /directorio (RPC `asignar_contrasena_temporal`, contraseña temporal `BEA-XXXX-XXXX` que el usuario cambia al entrar).

### Tablas principales

| Módulo | Tablas |
|---|---|
| Personas y acceso | `profiles` (1 por usuario), `directorio` (lista maestra, PK `email`, banderas), `project_members` (equipo por proyecto: `lider`, `cx`, `me`, `consultor`, `coordinador`) |
| Contratos | `projects` (`status` Activo/Pausado/Inactivo/Terminado/Cancelado; `anticipo_pct`, `finiquito_pct`, `dias_credito`, `origen_datos`, `logo_cliente`), `disciplines` (fase con `monto_total`, `descuento`, `area`), `concepts` (`key`, `pct`, `type` Normal/Finiquito) |
| Estimaciones | `estimations` (`number`, `status` Borrador/Enviada, `period_from/to`, `enviada_at`, `fecha_factura`, `folio_factura`, `fecha_cobro`), `estimation_items` (único por estimación+concepto), `estimation_area_status` (cierre por área), `report_data` (reporte mensual RC-OP-01 por área), `formatos_cliente` + bucket `formatos-cliente/<project_id>/` |
| Aditivas | `aditivas` (Borrador/Enviada/Aceptada/Negada/Negociacion, `status_history`), `aditiva_alcances` |
| Proyecciones | `proyecciones` (`mes` de ejecución, `area`, `concept_id`, `monto`; único concepto+mes), `proyecciones_historial` (solo por trigger) |
| Horas | `track_proyectos` (`clave` de 3 dígitos), `track_actividades`, `track_registros` (un cronómetro abierto por persona), `track_historico`, `track_historico_act`, `track_toggl_entradas`, `track_actividad_concepto`, `horas_presupuesto`, `horas_mes` |
| Checador y RH | `checadas` + `checadas_ediciones` (solo por RPC `checar` / `editar_dia`), `calendario_bea`, `ausencia_motivos`, `ausencia_asignaciones`, `ausencias` (solo por RPC), `rh_ingresos`, `anuncios`, `anuncios_vistos` |
| Indicadores y negocio | `indicadores_mes`, `indicadores_envio`, `oportunidades`, `oportunidad_seguimientos`, `costos_personal`, `egresos_mes` |
| Reportes | `reportes_cx` (uno por proyecto y mes) |
| LEED v5 | `leed_v5_evaluaciones` (PK `project_id`), `leed_v5_sedes` |

Relación central: `projects → disciplines → concepts → estimation_items ← estimations`. La **clave del proyecto** son los primeros 3 dígitos de `projects.name` (p. ej. "612 …") y es lo que une proyectos con Track/Toggl y `horas_presupuesto`.

---

## 5. Mapa: "si te piden X, edita Y"

### Menú, rutas y permisos
| Te piden | Dónde |
|---|---|
| Cambiar el nombre, descripción, ícono u orden de una sección del menú o de las tarjetas de Inicio | `src/lib/secciones.js` (`SECCIONES`: `nombre`, `desc`, `icono` = un path SVG 24×24, orden del arreglo) |
| Mover una sección a otro grupo (Operación / Tiempo / Gestión) | campo `grupo` en `SECCIONES`; grupos en `GRUPOS`. Revisa la cuadrícula de Inicio en `src/index.css` (4 columnas en escritorio; Checador está fijado con `.inicio-tarjeta.s-checador`) |
| Agregar una sección nueva | página en `src/pages/`, `lazyRecarga(() => import(...))` + `<Route>` con `<PrivateRoute>` en `src/App.jsx`, entrada en `SECCIONES`. Si es grupo nuevo: `GRUPOS` + colores en `index.css` (`.inicio-tarjeta.<grupo>`, `.bl-grupo.<grupo>`, claro y oscuro) |
| Ocultar una sección a ciertas personas | hoy solo existe `soloDesempeno: true` (filtra con `useVeDesempeno`). Para otra regla: bandera nueva y filtrar en `BarraLateral.jsx` **y** `Inicio.jsx`, **y** proteger la página **y** la tabla con RLS |
| Cambiar la barra superior (logo, botones, tema, salir) | `src/components/TopBar.jsx` |
| Cambiar la barra lateral | `src/components/BarraLateral.jsx` |
| Cambiar el login o el inicio con Google | `src/pages/Login.jsx` (Google solo con `@bioconstruccion.com.mx`), `docs/ACTIVAR_GOOGLE.md` |
| Cambiar la pantalla de "crea tu contraseña" | `src/pages/CrearContrasena.jsx`, `src/lib/supabase.js` (`pideContrasena`) |
| Dar o quitar permisos a una persona | No es código: bandera en la tabla `directorio` (las banderas `ve_*` y `admin_checador` no se editan desde la pantalla de Directorio; se cambian en Supabase) |
| Cambiar el manual / videos | `src/pages/Manual.jsx`, `public/manual/` |

Rutas (`src/App.jsx`, `BrowserRouter` con `basename`): `/` Inicio · `/proyectos` · `/projects/:id/setup` · `/projects/:id/estimations/:estId` · `/projects/:id/history` · `/projects/:id/aditivas` (+ `/aditivas/new`, `/aditivas/:adId/edit`) · `/projects/:id/proyecciones` · `/proyecciones` · `/leed-v5` · `/track` · `/checador` · `/dashboard` · `/indicadores` (+ `/individuales`, `/presentacion`) · `/cobranza` · `/comercial` · `/finanzas` · `/directorio` · `/reporte-cx` · `/manual`. Redirecciones: `/reporte-diario → /track?tab=diario`, `/desempeno → /indicadores`, cualquier otra → `/`. Las pestañas van por query (`?tab=…`). `/cobranza`, `/comercial`, `/finanzas` y `/reporte-cx` no tienen liga en el menú (se entra por URL).

### Proyectos y contratos
| Te piden | Dónde |
|---|---|
| Lista de proyectos, filtros, tarjetas | `src/pages/Projects.jsx` |
| Datos del proyecto, equipo, disciplinas y conceptos, importar CSV | `src/pages/ProjectSetup.jsx` (autoguarda con 600 ms de espera) |
| Conceptos por default de cada tipo de servicio (LEED, O+M, EDGE, WELL…) | `src/lib/plantillasServicio.js` (`plantillaServicio`) |
| Dashboard de avance y cobro | `src/pages/Dashboard.jsx` (el `src/Dashboard.jsx` de la raíz está muerto) |

### Estimaciones (el corazón)
| Te piden | Dónde |
|---|---|
| Cómo se calcula cualquier monto, avance, acumulado, finiquito o anticipo | `src/utils/calculations.js` (`estimationSummary`, `projectRates`, `itemAmount`, `disciplineArea`) |
| Fechas de corte, periodos, días hábiles, festivos | `src/utils/cierre.js` (`periodoBorrador`, `periodoSiguiente`, `mesDelPeriodo`, `fechaCorte`, `festivos`) |
| La pantalla de la estimación (conceptos, parciales, enviar, reporte mensual, hoja del cliente) | `src/pages/Estimation.jsx` |
| "Listo por área" / cierre de mes | `src/lib/cierre.js` (`marcarAreaLista`, `permisosProyecto`, `ROL_AREA`) |
| Historial, revertir a borrador, borrar estimación | `src/pages/History.jsx` |
| Hoja para el cliente (RC-OP-11) en pantalla/impresión | `src/lib/hoja.js` (`armarHoja`, modelo único de todos los documentos) + `src/components/HojaCliente.jsx` |
| Excel BEA de la estimación | `src/lib/estimacionExcel.js` |
| Versión breve | `src/lib/estimacionBreve.js`, `src/components/EstimacionBreve.jsx`, `src/lib/estimacionBreveExcel.js` |
| Formatos propios del cliente (TEC, STIVA, Nemesis, GAP) | `src/components/FormatosCliente.jsx`, `src/lib/formatosCliente.js` (`detectarFormato`, `generarFormatoCliente`), `src/lib/xlsxCeldas.js` (edita el XML del xlsx para no romper el formato del cliente) |
| Logo del cliente | `src/components/LogoCliente.jsx` |
| Excel del reporte mensual RC-OP-01 | `src/lib/reporteExcel.js` |

### Aditivas
`src/pages/Aditivas.jsx` (lista y estados), `src/pages/AditivaForm.jsx` (alta/edición; solo editable si no está Aceptada o Negada), `src/utils/aditivas.js` (`incorporarAditivaAlContrato`: al aceptarse crea la disciplina "Aditiva #NNN — asunto" con conceptos `ADNNN.XX`; es idempotente).

### Proyecciones y cobranza
| Te piden | Dónde |
|---|---|
| Proyecciones de todos / por mes / año | `src/pages/Proyecciones.jsx`, `src/components/FormProyeccion.jsx`, `TarjetaProyeccion.jsx`, `GraficaProyecciones.jsx` |
| Proyecciones de un proyecto | `src/pages/ProyeccionesProyecto.jsx` |
| Reglas de proyecciones (mes de factura, congelamiento, colores por área) | `src/lib/proyecciones.js` |
| Cobranza (por facturar / por cobrar / vencida) | `src/pages/Cobranza.jsx`, `src/lib/cobranza.js` (escribe solo por RPC `marcar_factura_cobro`) |
| Finanzas (costo por hora, egresos) | `src/pages/Finanzas.jsx`, `src/lib/finanzas.js` (requiere `ve_costos`) |
| Comercial (oportunidades) | `src/pages/Comercial.jsx`, `src/lib/comercial.js` |
| KPIs de negocio | `src/lib/negocio.js` |

### Indicadores y desempeño
| Te piden | Dónde |
|---|---|
| Indicadores del mes (RC-DI-05), captura por área, enviar | `src/pages/Indicadores.jsx`, `src/lib/indicadores.js` (`SECCIONES_IND` = 9 áreas, catálogo de indicadores y metas, `calcularIndicadores`) |
| Pestañas Del mes / Individuales | `src/components/PestanasIndicadores.jsx` |
| Presentación (diapositivas) | `src/pages/IndicadoresPresentacion.jsx`, `src/lib/indicadoresReporte.js` |
| Indicadores por persona | `src/pages/IndicadoresIndividuales.jsx`, `src/lib/individuales.js` |
| RC-OP-43 (avance contra horas) | `src/lib/rcop43.js` |
| Detalle de desempeño de un proyecto | `src/components/DesempenoProyecto.jsx`, `src/lib/desempeno.js`, `src/lib/desempenoDetalle.js`, `src/lib/mapeoActividades.js` (actividades de Toggl → conceptos) |

### Horas, checador y RH
| Te piden | Dónde |
|---|---|
| Track (cronómetro, registro manual, semana, reportes) | `src/pages/Track.jsx`, `src/components/CalendarioTrack.jsx`, `TrackCampos.jsx`, `AccionesConceptoTrack.jsx`, `src/lib/track.js`, `src/lib/trackConcepto.js` |
| Reporte diario de horas | `src/components/ReporteTrackDiario.jsx`, `src/lib/reporteDiario.js` |
| Checador (entradas/salidas, horario) | `src/pages/Checador.jsx`, `src/components/PanelDiaChecador.jsx`, `src/lib/checador.js` (`HORARIO`, `TEMPORADAS`) |
| Reporte de retardos y faltas | `src/components/ReporteChecador.jsx`, `src/lib/reporteChecador.js` (`TOLERANCIA_MIN`) |
| Vacaciones, permisos, saldos | `src/components/rh/Ausencias.jsx`, `AdminAusencias.jsx`, `Calendarios.jsx`, `src/lib/ausencias.js` (`diasVacacionesLey`, LFT 2023) |
| Anuncios | `src/components/rh/Anuncios.jsx` |
| Importar de Woffu | `src/components/rh/ImportarWoffu.jsx`, `src/lib/woffu.js` |
| Directorio, alta de cuentas | `src/pages/Directorio.jsx`, `src/lib/directorio.js`, `src/lib/accesos.js` |
| Campanita de avisos | `src/components/Avisos.jsx` (se refresca con `window.dispatchEvent(new Event('bea:avisos'))`) |

### Reportes y LEED v5
| Te piden | Dónde |
|---|---|
| Reporte mensual de Cx | `src/pages/ReporteCx.jsx`, `src/lib/reporteCx.js` |
| LEED v5 (IPp1 resiliencia, IPp2 impacto humano, IPp3 carbono) | `src/pages/LeedV5.jsx`, `src/lib/leedv5.js` (fuentes públicas: Nominatim/Photon, NASA POWER, Banco Mundial CCKP, USGS, Overpass, Open-Elevation, CENAPRED; factor FESEN 0.444 tCO2e/MWh) |
| Llenado automático de LEED v5 | `src/lib/leedv5auto.js` (`llenarAutomatico`, `tipoEdificio`) |
| Formatos oficiales USGBC | `src/lib/plantillasUSGBC.js` + `public/plantillas/usgbc/*.xlsx` |

---

## 6. Reglas de negocio que no se rompen

1. **Montos sin IVA** en toda la app.
2. **Solo las estimaciones "Enviada" cuentan** para acumulados, proyecciones, cobranza, indicadores y desempeño. Un "Borrador" no existe para los totales.
3. **Fórmulas de la estimación** (verificadas al peso contra el Excel real del proyecto 612):
   - con descuento = monto × (1 − descuento)
   - estimable = con descuento × (1 − anticipo − finiquito)
   - concepto normal = pct × estimable de su disciplina
   - concepto tipo Finiquito = pct × finiquito total del proyecto
   - Proyectos sin `anticipo_pct`/`finiquito_pct` usan **`LEGACY_RATES` (0 % / 10 %)**, no `DEFAULT_RATES` (10 % / 5 %). No cambies ese respaldo: movería montos históricos.
   - `estimation_items.amount` es una foto; la app recalcula siempre.
4. **El periodo de una estimación** conserva el patrón de días del proyecto (p. ej. del 11 al 10), nunca se encima con una Enviada y su mes es el del punto medio (`mesDelPeriodo`).
5. **Proyecciones congeladas**: el mes se congela el día 15 (o el siguiente hábil). La regla vive **dos veces**: `src/lib/proyecciones.js` (`fechaCongelamiento`) y SQL `public.fecha_congelamiento`. Igual los festivos (`src/utils/cierre.js` y `es_festivo`). **Si cambias una, cambia la otra.**
6. **Un proyecto con varias ubicaciones es UN solo proyecto** en estimaciones, cobranza y proyecciones. Las sedes existen **solo en LEED v5** (`leed_v5_sedes`). No crees proyectos por sede ni toques `projects.location` ni conceptos para eso.
7. En LEED v5, lo que alguien editó a mano queda marcado y **el llenado automático nunca lo pisa**. `municipio`, `estado` y `automatico` son NOT NULL en `leed_v5_evaluaciones`. Las plantillas USGBC se llenan editando su XML: **no las abras ni guardes con ExcelJS** (rompe ~16 mil validaciones).
8. **Abrir `/projects/:id/estimations/current` CREA un borrador** si el proyecto no tiene uno. Para solo leer, usa Historial o la estimación por su id.
9. Enviar una estimación vacía ($0) está bloqueado a propósito; no quites esos candados de `Estimation.jsx` (`markSent`).
10. Las áreas válidas son exactamente `Consultoría`, `Commissioning`, `Modelación`. Una disciplina con `area` NULL es de finiquito y no cuenta para ningún área.
11. Antes de dar por bueno un cambio en cálculos, los números deben **cuadrar al peso** con el Excel o con lo que ya muestra la app.

---

## 7. Datos reales: qué hacer y qué no

- Todo lo que haces contra Supabase pega en producción. **No crees datos de prueba** salvo que Héctor lo pida, y si los creas (p. ej. un proyecto "999 PRUEBA"), bórralos al terminar y dilo.
- Nunca borres ni actualices en masa, ni hagas `drop`, sin confirmación explícita de Héctor con el alcance exacto.
- No pegues en código, commits, PRs ni chats: llaves, contraseñas, tokens, correos personales ni datos de nómina (`costos_personal`).
- No metas correos de personas fijos en el código o en SQL para dar permisos; usa las banderas de `directorio`.
- Si necesitas leer datos para diagnosticar, prefiere consultas de solo lectura (`select … limit …`).

---

## 8. Glosario

- **Cx**: Commissioning. **ME** / Modelación: modelación energética. **Consultoría**: gestión LEED/EDGE/WELL.
- **Estimación**: cobro mensual al cliente por avance de conceptos del contrato. **Concepto**: renglón cobrable (`1.01`, `4.06`…). **Disciplina**: fase o bloque del contrato.
- **Aditiva**: orden de cambio que agrega alcance y monto al contrato.
- **Anticipo / Finiquito**: porcentajes del contrato que se cobran al inicio y al cierre.
- **Proyección**: lo que se planea cobrar por mes. **Congelada**: ya no se puede cambiar ese mes.
- **RC-OP-11** hoja de estimación, **RC-OP-01** reporte mensual, **RC-OP-43** avance contra horas, **RC-DI-05** indicadores del mes, **RC-OP-24** reporte mensual de Cx.
- **Track**: registro de horas propio (reemplaza a Toggl; el histórico de Toggl se cargó por fuera, no hay sincronización en el código).
- **LEED v5 IPp1/IPp2/IPp3**: prerrequisitos de Integrative Process (resiliencia climática, impacto humano, carbono).
- **Sede**: ubicación adicional de un proyecto multisitio, solo para LEED v5.

---

## 8.5 Respaldos

Supabase Pro guarda 7 días de respaldo diario. Además, `.github/workflows/respaldo.yml` hace cada noche un respaldo **cifrado** (base + todas las tablas en CSV + archivos de Storage) como artifact de 90 días, y la Mac de la oficina lo copia cada noche a un disco duro y a Google Drive (`scripts/respaldo/mac/`); necesita los secretos `SUPABASE_DB_URL`, `BACKUP_PASSPHRASE` y (opcional) `SUPABASE_SERVICE_ROLE_KEY`. Detalles y cómo restaurar: `docs/RESPALDOS.md`. Nunca subas un respaldo sin cifrar: el repositorio es público.

## 9. Verificar un cambio

1. `npm run build` sin errores. `npm run lint` sin errores nuevos.
2. Si tocaste cálculos: `node tests/calculos-612.mjs`. Imprime el valor real junto al esperado del Excel 612; **deben coincidir exactamente** (no tiene asserts, compáralos tú).
3. Si es visible, pruébalo en `npm run dev` con una cuenta real y en modo claro y oscuro (cuidado: es la base de producción).
4. Después del merge, confirma que el deploy terminó en verde (`gh run list --limit 1`) y, si puedes, abre la página publicada.

---

## 10. Archivos muertos (no los edites pensando que se usan)

`src/Dashboard.jsx` (el viejo; el bueno es `src/pages/Dashboard.jsx`), `src/pages/EnConstruccion.jsx`, `src/App.css`, `src/assets/*`, `README.md` (plantilla de Vite). `scripts/migracion/` son scripts de una sola vez para cargar los Excel históricos de Drive; no forman parte de la app publicada. `docs/preview/` son imágenes de referencia.
