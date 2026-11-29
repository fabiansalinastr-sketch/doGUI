#!/bin/sh
# Configura el envío de facturas por correo (Brevo) en el servidor.
# La clave llega por la entrada estándar (no queda en el historial ni en la línea de comandos):
#   $k = Read-Host 'Pega la clave de Brevo'; $k | ssh ... /opt/dogui/scripts/configurar-correo.sh facturas@doguirest.com.co
set -eu
cd "$(dirname "$0")/.."
FROM="${1:-}"
case "$FROM" in
  *@*.*) ;;
  *) echo "Indica el correo remitente, p. ej. facturas@doguirest.com.co" >&2; exit 1 ;;
esac
IFS= read -r KEY || true
KEY=$(printf %s "$KEY" | tr -d '\r\n ')
case "$KEY" in
  xkeysib-*) ;;
  *) echo "Eso no es una clave de Brevo (debe empezar con xkeysib-)." >&2; exit 1 ;;
esac
sed -i '/^BREVO_API_KEY=/d;/^MAIL_FROM=/d' .env
printf 'BREVO_API_KEY=%s\nMAIL_FROM=%s\n' "$KEY" "$FROM" >> .env
docker compose up -d api >/dev/null 2>&1
echo "Listo: correo configurado con remitente $FROM."
