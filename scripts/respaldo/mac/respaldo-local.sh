#!/bin/zsh
# Respaldo local de la BEApp (Mac de la oficina). Corre cada noche con launchd (ver instalar.sh).
# 1) Busca el respaldo nocturno más reciente que salió bien en GitHub Actions (cifrado con BACKUP_PASSPHRASE).
# 2) Lo baja y lo copia al DISCO DURO externo y a la carpeta de GOOGLE DRIVE (Drive para escritorio lo sube solo).
# 3) Borra copias de más de 12 meses en los dos lugares.
# 4) Si algo falla (no hay respaldo reciente, el disco no está, Drive no está), avisa: notificación en la Mac
#    y un issue en GitHub (que GitHub manda por correo a pmanagement). Cuando vuelve a salir bien, cierra el issue.
# No descifra nada: las copias quedan cifradas igual que en GitHub. Configuración: ~/.config/bea-respaldo.conf
set -u
export PATH="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin"

REPO="pmanagement-BEA/bea-estimaciones-app"
CONF="$HOME/.config/bea-respaldo.conf"
LOG="$HOME/Library/Logs/bea-respaldo.log"
DISCO="/Volumes/RESPALDO BEA"                      # nombre del disco duro externo
DRIVE=""                                           # carpeta de Drive; si está vacío se busca "Respaldos BEApp" en Mi unidad
MESES=12                                           # cuánto se guarda en disco y Drive
MAX_HORAS=36                                       # si el último respaldo bueno es más viejo, es alerta
[ -f "$CONF" ] && source "$CONF"

log() { print -r -- "$(date '+%Y-%m-%d %H:%M:%S') $*" >> "$LOG"; }
problemas=()

avisar_fallo() {
  local msg="${(j:; :)problemas}"
  log "FALLO: $msg"
  [ -n "${BEA_PRUEBA:-}" ] && { print -r -- "PRUEBA (sin avisos): $msg"; return; }
  osascript -e "display notification \"$msg\" with title \"⚠ Respaldo BEApp\" sound name \"Basso\"" 2>/dev/null
  local abierto=$(gh issue list --repo "$REPO" --state open --search "Respaldo local falló in:title" --json number --jq '.[0].number' 2>/dev/null)
  local cuerpo="Respaldo local (Mac de la oficina) del $(date '+%d/%m/%Y %H:%M'):

$(printf -- '- %s\n' "${problemas[@]}")

Qué hacer: ver la sección «Si llega una alerta» en docs/RESPALDOS.md. Bitácora: ~/Library/Logs/bea-respaldo.log"
  if [ -n "$abierto" ]; then gh issue comment "$abierto" --repo "$REPO" --body "$cuerpo" >/dev/null 2>&1
  else gh issue create --repo "$REPO" --title "⚠ Respaldo local falló" --body "$cuerpo" >/dev/null 2>&1; fi
}
cerrar_alerta() {
  [ -n "${BEA_PRUEBA:-}" ] && return
  local abierto=$(gh issue list --repo "$REPO" --state open --search "Respaldo local falló in:title" --json number --jq '.[0].number' 2>/dev/null)
  [ -n "$abierto" ] && gh issue close "$abierto" --repo "$REPO" --comment "Respaldo local otra vez al día ($(date '+%d/%m/%Y %H:%M')): $1" >/dev/null 2>&1
}

log "── inicio"
command -v gh >/dev/null || { problemas+=("No está instalado GitHub CLI (gh)"); avisar_fallo; exit 1; }
gh auth status >/dev/null 2>&1 || { problemas+=("GitHub CLI no tiene sesión (correr: gh auth login)"); avisar_fallo; exit 1; }

# 1) Último respaldo nocturno que salió bien Y trae el archivo (las corridas sin claves no traen nada)
RUN=""; CREADO=""
for linea in ${(f)"$(gh run list --repo "$REPO" --workflow respaldo.yml --status success --limit 15 --json databaseId,createdAt --jq '.[] | "\(.databaseId) \(.createdAt)"' 2>/dev/null)"}; do
  id=${linea%% *}
  n=$(gh api "repos/$REPO/actions/runs/$id/artifacts" --jq '[.artifacts[] | select(.expired == false)] | length' 2>/dev/null)
  if [ "${n:-0}" -gt 0 ]; then RUN=$id; CREADO=${linea#* }; break; fi
done
if [ -z "$RUN" ]; then
  problemas+=("No hay ningún respaldo nocturno exitoso en GitHub (¿faltan las claves SUPABASE_DB_URL / BACKUP_PASSPHRASE?)")
  avisar_fallo; exit 1
fi
EDAD=$(( ( $(date +%s) - $(date -j -u -f '%Y-%m-%dT%H:%M:%SZ' "$CREADO" +%s) ) / 3600 ))
[ "$EDAD" -gt "$MAX_HORAS" ] && problemas+=("El último respaldo nocturno bueno tiene $EDAD horas (más de $MAX_HORAS): revisar GitHub › Actions › Respaldo nocturno")

TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
if ! gh run download "$RUN" --repo "$REPO" --dir "$TMP" >/dev/null 2>&1; then
  problemas+=("No se pudo bajar el respaldo $RUN de GitHub"); avisar_fallo; exit 1
fi
ARCH=$(find "$TMP" -name 'bea-respaldo-*.tar.gz.gpg' | head -1)
if [ -z "$ARCH" ] || [ ! -s "$ARCH" ]; then problemas+=("El respaldo $RUN no trae el archivo cifrado"); avisar_fallo; exit 1; fi
NOMBRE=$(basename "$ARCH")
log "respaldo $NOMBRE ($(du -h "$ARCH" | cut -f1)), corrida $RUN, $EDAD h"

copiar() { # destino etiqueta
  local dest="$1" etiqueta="$2"
  mkdir -p "$dest" 2>/dev/null || { problemas+=("No se pudo escribir en $etiqueta ($dest)"); return 1; }
  if [ ! -f "$dest/$NOMBRE" ]; then
    cp "$ARCH" "$dest/$NOMBRE.tmp" && mv "$dest/$NOMBRE.tmp" "$dest/$NOMBRE" || { problemas+=("Falló la copia a $etiqueta"); return 1; }
    cmp -s "$ARCH" "$dest/$NOMBRE" || { problemas+=("La copia en $etiqueta no coincide con el original"); return 1; }
  fi
  find "$dest" -name 'bea-respaldo-*.tar.gz.gpg' -mtime +$(( MESES * 31 )) -delete 2>/dev/null
  print -r -- "$NOMBRE $(date '+%Y-%m-%d %H:%M')" > "$dest/ULTIMO_RESPALDO.txt"
  log "ok $etiqueta: $dest ($(ls "$dest"/bea-respaldo-*.gpg 2>/dev/null | wc -l | tr -d ' ') copias)"
}

# 2a) Disco duro externo
if [ -d "$DISCO" ]; then copiar "$DISCO/BEApp" "el disco duro"
else problemas+=("El disco duro «$(basename "$DISCO")» no está conectado"); fi

# 2b) Google Drive (Drive para escritorio)
if [ -z "$DRIVE" ]; then
  for d in "$HOME"/Library/CloudStorage/GoogleDrive-*/"Mi unidad" "$HOME"/Library/CloudStorage/GoogleDrive-*/"My Drive"; do
    [ -d "$d" ] && { DRIVE="$d/Respaldos BEApp"; break; }
  done
fi
if [ -n "$DRIVE" ] && [ -d "$(dirname "$DRIVE")" ]; then copiar "$DRIVE" "Google Drive"
else problemas+=("No se encontró Google Drive para escritorio (Mi unidad)"); fi

if [ ${#problemas[@]} -gt 0 ]; then avisar_fallo; exit 1; fi
cerrar_alerta "$NOMBRE"
log "── listo"
exit 0
