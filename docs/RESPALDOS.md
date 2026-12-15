# Respaldos de la BEApp

Hay dos capas de respaldo:

| Capa | Qué guarda | Dónde | Cuánto tiempo |
|---|---|---|---|
| **Supabase Pro** (ya incluido) | Toda la base, una vez al día | Supabase → *Database → Backups* | 7 días |
| **Respaldo propio nocturno** | Base (esquemas `public`, `auth`, `storage`) + todos los archivos (formatos de cliente, comprobantes, adjuntos de Help Desk), **cifrado** | GitHub → *Actions → Respaldo nocturno* → artifact | 90 días |

Además, una vez al mes conviene bajar el respaldo más reciente y guardarlo en el Drive de BEA (ver abajo).

## 1. Activar el respaldo propio (una sola vez)

Lo hace alguien con la cuenta **pmanagement-BEA** (dueña del repositorio). Son 3 secretos en GitHub → repositorio *bea-estimaciones-app* → **Settings → Secrets and variables → Actions → New repository secret**:

1. **`SUPABASE_DB_URL`**: en Supabase → proyecto *bea-estimaciones* → botón **Connect** → pestaña **Session pooler** → copia la cadena `postgresql://…` y cambia `[YOUR-PASSWORD]` por la contraseña de la base (si no la saben, se cambia en *Database → Settings → Reset database password*; la app no la usa, así que cambiarla no afecta nada).
2. **`BACKUP_PASSPHRASE`**: una contraseña larga que ustedes inventen (por ejemplo, 5 palabras al azar). **Guárdenla en un lugar seguro de BEA**: sin ella el respaldo no se puede abrir. No la manden por chat ni correo.
3. **`SUPABASE_SERVICE_ROLE_KEY`** (para respaldar también los archivos): Supabase → *Project Settings → API Keys* → la llave **service_role** (secreta). Si no la ponen, se respalda solo la base.

Nadie más tiene que capturar estos datos: quedan cifrados dentro de GitHub y ni Claude ni nadie los puede leer.

**Por qué va cifrado:** el repositorio es público y los artifacts de un repositorio público los puede descargar cualquiera con cuenta de GitHub. El archivo sale cifrado con AES-256 y sin la contraseña es ilegible.

## 2. Probarlo

GitHub → **Actions → Respaldo nocturno (base de datos y archivos) → Run workflow**. En 2–5 minutos aparece el artifact `bea-respaldo-AAAA-MM-DD.tar.gz.gpg`. Si faltan secretos, el workflow termina en verde con un aviso y no respalda nada.

## 3. Guardarlo en Drive (una vez al mes)

1. Actions → la corrida más reciente → **Artifacts** → descarga el `.gpg` (viene dentro de un .zip).
2. Súbelo a la carpeta de respaldos de BEA en Drive. Así queda una copia fuera de GitHub y de Supabase.

## 4. Restaurar (solo si algo se perdió)

```bash
# 1) Descifrar (pide la BACKUP_PASSPHRASE)
gpg --decrypt bea-respaldo-2026-12-16.tar.gz.gpg > respaldo.tar.gz
tar -xzf respaldo.tar.gz          # deja la carpeta respaldo/
# 2) Ver qué trae sin tocar nada
pg_restore --list respaldo/base.dump | head
# 3) Restaurar UNA tabla en un proyecto de prueba (nunca directo sobre producción sin revisar)
pg_restore --data-only --table=estimations --dbname "postgresql://…proyecto-de-prueba…" respaldo/base.dump
```

- `respaldo/esquema.sql`: estructura de las tablas en texto, para consulta.
- `respaldo/storage/<bucket>/…`: los archivos tal cual estaban.

Antes de restaurar sobre producción, avisar a Héctor y probar primero en un proyecto de Supabase aparte.
