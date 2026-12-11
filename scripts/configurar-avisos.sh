#!/bin/sh
# Activa los avisos push al celular (Web Push) en el servidor: genera el par de claves VAPID una
# sola vez y lo guarda en .env. Si ya existen, no las cambia (cambiarlas obliga a que cada
# celular vuelva a activar los avisos).
#   ssh ... /opt/dogui/scripts/configurar-avisos.sh
set -eu
cd "$(dirname "$0")/.."
if grep -q '^VAPID_PRIVATE_KEY=..*' .env 2>/dev/null; then
  echo "Los avisos ya estaban configurados; no se cambian las claves."
else
  KEYS=$(docker compose exec -T api node -e "const k=require('web-push').generateVAPIDKeys();console.log(k.publicKey+' '+k.privateKey)")
  PUB=${KEYS%% *}
  PRIV=${KEYS##* }
  sed -i '/^VAPID_PUBLIC_KEY=/d;/^VAPID_PRIVATE_KEY=/d' .env
  printf 'VAPID_PUBLIC_KEY=%s\nVAPID_PRIVATE_KEY=%s\n' "$PUB" "$PRIV" >> .env
  echo "Claves de avisos generadas."
fi
docker compose up -d api >/dev/null 2>&1
echo "Listo: avisos al celular activados."
