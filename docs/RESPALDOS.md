# Respaldos de la BEApp

Regla 3-2-1: **3 copias, en lugares distintos, al menos una fuera de la nube principal**, y todo **automático**.

| # | Copia | Qué guarda | Dónde | Cuánto tiempo | Quién la hace |
|---|---|---|---|---|---|
| 1 | **Supabase Pro** | Toda la base, una vez al día | Supabase → *Database → Backups* | 7 días | Supabase (incluido en el plan) |
| 2 | **Respaldo nocturno cifrado** (3:00 a. m.) | Base completa (`pg_dump`), estructura en texto, **todas las tablas en CSV** (se abren en Excel), archivos de Storage y `resumen.txt` con renglones por tabla | GitHub → *Actions → Respaldo nocturno* → artifact | 90 días | GitHub Actions (`.github/workflows/respaldo.yml`) |
| 3 | **Disco duro externo** (4:00 a. m.) | El mismo archivo cifrado de la copia 2 | Disco «RESPALDO BEA» conectado a la Mac de la oficina, carpeta `BEApp/` | 12 meses | Mac de la oficina (`scripts/respaldo/mac/`) |
| 4 | **Google Drive** (4:00 a. m.) | El mismo archivo cifrado | Drive de BEA → *Mi unidad → Respaldos BEApp* | 12 meses | Mac de la oficina, vía Drive para escritorio |

Además: el **código** vive en GitHub con todo su historial (cualquier versión se puede volver a publicar), y las tablas sensibles tienen historiales que no se borran (checador, bitácora de proyectos, historial de proyecciones y topes).

**Alertas automáticas:**
- Si el respaldo nocturno no puede correr (faltan claves, falla la base, falta una tabla principal), el workflow termina **en rojo**.
- Si la Mac de la oficina no encuentra un respaldo reciente (más de 36 h), o el disco o Drive no están, avisa con una notificación en la Mac y abre un **issue «⚠ Respaldo local falló»** en GitHub, que llega por correo a la cuenta pmanagement. Cuando vuelve a salir bien, lo cierra solo.

---

## Instructivo de instalación (una sola vez, en la Mac de la oficina con la cuenta pmanagement)

Tiempo: ~30 minutos. Se necesita: la Mac de la oficina, un disco duro externo, la sesión de **pmanagement-BEA** en GitHub y en Supabase, y Drive para escritorio con la cuenta de BEA.

### Paso 1. Claves del respaldo nocturno (GitHub, 10 min)
GitHub → repositorio *bea-estimaciones-app* → **Settings → Secrets and variables → Actions → New repository secret**:

1. **`SUPABASE_DB_URL`**: Supabase → proyecto *bea-estimaciones* → botón **Connect** → pestaña **Session pooler** → copiar la cadena `postgresql://…` y cambiar `[YOUR-PASSWORD]` por la contraseña de la base. Si nadie la sabe: *Project Settings → Database → Reset database password* (la app no la usa; cambiarla no afecta nada).
2. **`BACKUP_PASSPHRASE`**: una frase larga inventada (por ejemplo 5 palabras al azar). **Guardarla en un lugar seguro de BEA y entregarla en sobre a Dirección.** Sin ella ningún respaldo se puede abrir. No mandarla por chat ni correo.
3. **`SUPABASE_SERVICE_ROLE_KEY`**: Supabase → *Project Settings → API Keys* → llave **service_role**. Sirve para respaldar también los archivos (formatos, comprobantes, adjuntos).

Nadie más captura estos datos: quedan cifrados dentro de GitHub.

### Paso 2. Probar el respaldo nocturno (5 min)
GitHub → **Actions → Respaldo nocturno → Run workflow**. En 3–6 minutos debe terminar en **verde** con un artifact `bea-respaldo-AAAA-MM-DD.tar.gz.gpg`. Si termina en rojo, el mensaje dice qué falta.

### Paso 3. Disco duro externo (5 min)
1. Conectar el disco a la Mac de la oficina.
2. En Finder, renombrarlo exactamente **`RESPALDO BEA`** (o poner el nombre real en `~/.config/bea-respaldo.conf`).
3. Dejarlo **siempre conectado**.

### Paso 4. Google Drive para escritorio (2 min)
Debe estar abierto con la cuenta de BEA. El programa crea solo la carpeta **Mi unidad → Respaldos BEApp**.

### Paso 5. Instalar la tarea nocturna (5 min)
En **Terminal**, dentro de la carpeta del repositorio (`git pull` antes):
```bash
gh auth status                      # debe decir pmanagement-BEA
zsh scripts/respaldo/mac/instalar.sh
zsh "$HOME/Library/Application Support/BEApp/respaldo-local.sh" && tail -5 ~/Library/Logs/bea-respaldo.log
```
La primera vez macOS puede preguntar si permite acceso al disco externo o a Drive: **Permitir**. Si la bitácora dice «Operation not permitted», dar acceso en *Configuración del Sistema → Privacidad y seguridad → Acceso total al disco* a **Terminal** y a **/bin/zsh**.

Debe terminar con `ok el disco duro`, `ok Google Drive` y `── listo`.

### Paso 6. Que la Mac despierte sola (2 min)
*Configuración del Sistema → Batería* (o *Energía*) → **Opciones** → activar «Evitar reposo automático cuando la pantalla esté apagada» si es posible. Además, en Terminal:
```bash
sudo pmset repeat wakeorpoweron MTWRFSU 03:50:00
```
(pide la contraseña de la Mac; la escribe quien la tenga). Si la Mac estaba dormida a las 4:00, el respaldo corre en cuanto despierta.

### Paso 7. Confirmar al día siguiente
- El disco y Drive deben tener un archivo nuevo y `ULTIMO_RESPALDO.txt` con la fecha de hoy.
- GitHub → Actions → la corrida de la noche en verde.

---

## Si llega una alerta

| Alerta | Qué hacer |
|---|---|
| Workflow en rojo «Faltan los secretos» | Paso 1 de este instructivo |
| Workflow en rojo por otra causa | Abrir la corrida, leer el error; si es de conexión a la base, revisar que `SUPABASE_DB_URL` siga vigente (¿cambió la contraseña?) |
| Issue «⚠ Respaldo local falló: El disco duro no está conectado» | Conectar el disco; al día siguiente se cierra solo |
| «No se encontró Google Drive para escritorio» | Abrir Drive para escritorio en la Mac de la oficina |
| «El último respaldo nocturno bueno tiene N horas» | El respaldo de GitHub dejó de salir: revisar Actions |
| «GitHub CLI no tiene sesión» | En la Mac de la oficina: `gh auth login` con pmanagement |

## Restaurar (solo si algo se perdió)

```bash
# 1) Descifrar (pide la BACKUP_PASSPHRASE)
gpg --decrypt bea-respaldo-2026-12-17.tar.gz.gpg > respaldo.tar.gz
tar -xzf respaldo.tar.gz          # deja la carpeta respaldo/
# 2) Consultar sin tocar nada: respaldo/csv/*.csv se abren en Excel; respaldo/resumen.txt dice cuántos renglones trae cada tabla
# 3) Restaurar en un proyecto de PRUEBA de Supabase (nunca directo sobre producción sin revisar)
pg_restore --no-owner --no-privileges --dbname "postgresql://…proyecto-de-prueba…" respaldo/base.dump
# 4) Restaurar UNA tabla
pg_restore --data-only --table=estimations --dbname "postgresql://…" respaldo/base.dump
```
- `respaldo/esquema.sql`: estructura en texto. `respaldo/storage/<bucket>/…`: archivos tal cual.
- Pérdida reciente (menos de 7 días): lo más rápido es **Supabase → Database → Backups → Restore**.
- Antes de restaurar sobre producción: avisar a Héctor y probar primero en un proyecto aparte.

## Simulacro trimestral (enero, abril, julio, octubre)
1. Bajar el respaldo más reciente del disco duro.
2. Descifrarlo y abrir `resumen.txt` y 2–3 CSV en Excel (proyectos, estimaciones).
3. Restaurarlo en un proyecto de prueba de Supabase y contar renglones de 3 tablas contra producción.
4. Anotar fecha, quién lo hizo y resultado en la bitácora de calidad. Un respaldo que no se ha probado no cuenta.
