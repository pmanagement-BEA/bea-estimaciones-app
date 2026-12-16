#!/bin/zsh
# Instala el respaldo local en la Mac de la oficina: corre todos los días a las 4:00 a. m.
# Uso (en Terminal, dentro de la carpeta del repo):  zsh scripts/respaldo/mac/instalar.sh
set -e
DEST="$HOME/Library/Application Support/BEApp"
PLIST="$HOME/Library/LaunchAgents/mx.bioconstruccion.respaldo.plist"
mkdir -p "$DEST" "$HOME/Library/LaunchAgents" "$HOME/.config" "$HOME/Library/Logs"
cp "$(dirname "$0")/respaldo-local.sh" "$DEST/respaldo-local.sh"
chmod +x "$DEST/respaldo-local.sh"
[ -f "$HOME/.config/bea-respaldo.conf" ] || cat > "$HOME/.config/bea-respaldo.conf" <<'CONF'
# Configuración del respaldo local de la BEApp
DISCO="/Volumes/RESPALDO BEA"   # nombre exacto del disco duro externo (como aparece en Finder)
DRIVE=""                        # vacío = "Mi unidad/Respaldos BEApp" de Drive para escritorio
MESES=12
CONF
cat > "$PLIST" <<PL
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>mx.bioconstruccion.respaldo</string>
  <key>ProgramArguments</key><array><string>/bin/zsh</string><string>$DEST/respaldo-local.sh</string></array>
  <key>StartCalendarInterval</key><dict><key>Hour</key><integer>4</integer><key>Minute</key><integer>0</integer></dict>
  <key>StandardOutPath</key><string>$HOME/Library/Logs/bea-respaldo.out.log</string>
  <key>StandardErrorPath</key><string>$HOME/Library/Logs/bea-respaldo.out.log</string>
</dict></plist>
PL
launchctl bootout "gui/$(id -u)/mx.bioconstruccion.respaldo" 2>/dev/null || true
launchctl bootstrap "gui/$(id -u)" "$PLIST"
echo "✓ Instalado: corre todos los días a las 4:00 a. m. (si la Mac estaba dormida, corre al despertar)."
echo "  Configuración: ~/.config/bea-respaldo.conf · Bitácora: ~/Library/Logs/bea-respaldo.log"
echo "  Probar ahora:  zsh \"$DEST/respaldo-local.sh\" && tail -5 ~/Library/Logs/bea-respaldo.log"
