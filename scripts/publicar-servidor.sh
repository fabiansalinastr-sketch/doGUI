#!/usr/bin/env bash
# Publica la última versión guardada (commit) en el servidor de Hetzner y la reconstruye allí.
# Uso (Git Bash, desde la carpeta del proyecto):  bash scripts/publicar-servidor.sh
# La configuración del servidor (/opt/dogui/.env) y la base de datos no se tocan.
set -euo pipefail

SERVIDOR="${DOGUI_SERVIDOR:-root@49.13.134.206}"
LLAVE="${DOGUI_LLAVE:-$HOME/.ssh/dogui_hetzner}"
SSH=(ssh -i "$LLAVE" -o BatchMode=yes "$SERVIDOR")

cd "$(dirname "$0")/.."
if [ -n "$(git status --porcelain -- . ':!package-lock.json')" ]; then
  echo "Hay cambios sin guardar en un commit. Guárdalos antes de publicar." >&2
  exit 1
fi

echo "Enviando $(git log --oneline -1) a $SERVIDOR…"
# Se reemplaza el código, pero no .env (está fuera del archivo que envía git).
git archive --format=tar HEAD | "${SSH[@]}" 'cd /opt/dogui && find . -mindepth 1 -maxdepth 1 ! -name .env -exec rm -rf {} + && tar -x'

# Los registros de la API se pierden al recrear el contenedor: se guardan antes (últimos 30).
"${SSH[@]}" 'mkdir -p /var/log/dogui && cd /opt/dogui && docker compose logs --no-color --timestamps api > "/var/log/dogui/api-$(date +%Y%m%d-%H%M%S).log" 2>/dev/null; ls -1t /var/log/dogui/api-*.log 2>/dev/null | tail -n +31 | xargs -r rm -f'

echo "Reconstruyendo (unos minutos)…"
"${SSH[@]}" 'cd /opt/dogui && docker compose up -d --build </dev/null > /root/build.log 2>&1 || { tail -30 /root/build.log; exit 1; }'
# Cada publicación deja caché de compilación: se conservan 5 GB (builds rápidos) y se borra el resto
# para que el disco no se llene (llegó a 24 GB).
"${SSH[@]}" 'docker builder prune -f --keep-storage 5GB >/dev/null 2>&1 || true'

for _ in $(seq 1 24); do
  code=$(curl -s -o /dev/null -w '%{http_code}' https://app.doguirest.com.co/api/health || true)
  [ "$code" = 200 ] && { echo "Listo: https://app.doguirest.com.co responde."; exit 0; }
  sleep 5
done
echo "El servidor no respondió a tiempo. Revisa: ssh root@… 'cd /opt/dogui && docker compose logs api --tail 50'" >&2
exit 1
