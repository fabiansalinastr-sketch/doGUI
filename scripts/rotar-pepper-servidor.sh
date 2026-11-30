#!/usr/bin/env bash
# Cambia AUTH_PIN_PEPPER en el servidor sin que nadie tenga que volver a crear su PIN.
# Se ejecuta EN el servidor (como root), por ejemplo programado con `at`:
#   echo "bash /usr/local/sbin/dogui-rotar-pepper" | at 08:00 2026-12-01
# Pasos: respaldo de la base y del .env → recalcula los PIN con el pepper nuevo (una transacción) →
# guarda el pepper nuevo en .env → reinicia la API. Si la API no vuelve, deshace todo.
# El pepper nunca se escribe en el registro.
set -euo pipefail

DIR=/opt/dogui
STAMP=$(date +%Y%m%d-%H%M%S)
LOG=/var/log/dogui/rotar-pepper-$STAMP.log
mkdir -p /var/log/dogui /opt/dogui-respaldos
exec >>"$LOG" 2>&1
echo "== Rotación del pepper de los PIN · $(date -u)"
cd "$DIR"

OLD=$(grep '^AUTH_PIN_PEPPER=' .env | head -1 | cut -d= -f2-)
[ -n "$OLD" ] || { echo "No hay AUTH_PIN_PEPPER en .env; no se hace nada."; exit 1; }
NEW=$(openssl rand -hex 32)

echo "1/5 Respaldo de la base y del .env"
docker compose exec -T postgres sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc' </dev/null \
  > "/opt/dogui-respaldos/antes-pepper-$STAMP.dump"
cp -p .env "/opt/dogui-respaldos/env-antes-pepper-$STAMP"
chmod 600 "/opt/dogui-respaldos/env-antes-pepper-$STAMP"

echo "2/5 Recalculando los PIN con el pepper nuevo"
AUTH_PIN_PEPPER_NUEVO="$NEW" docker compose exec -T -e AUTH_PIN_PEPPER_NUEVO api \
  node dist/admin/rotar-pepper.js </dev/null

echo "3/5 Guardando el pepper nuevo en .env"
tmp=$(mktemp "$DIR/.env.XXXX")
awk -v v="$NEW" 'BEGIN{d=0} /^AUTH_PIN_PEPPER=/{if(!d){print "AUTH_PIN_PEPPER=" v; d=1}; next} {print}' .env > "$tmp"
chmod --reference=.env "$tmp"
mv "$tmp" .env

echo "4/5 Reiniciando la API"
docker compose up -d api </dev/null

echo "5/5 Comprobando que responde"
for _ in $(seq 1 36); do
  if [ "$(curl -s -o /dev/null -w '%{http_code}' https://app.doguirest.com.co/api/health || true)" = 200 ] \
     && docker compose exec -T api sh -c '[ "${#AUTH_PIN_PEPPER}" -ge 64 ]' </dev/null; then
    echo "Listo: la API responde con el pepper nuevo. $(date -u)"
    exit 0
  fi
  sleep 5
done

echo "!! La API no volvió: deshaciendo."
cp -p "/opt/dogui-respaldos/env-antes-pepper-$STAMP" .env
AUTH_PIN_PEPPER="$NEW" AUTH_PIN_PEPPER_NUEVO="$OLD" docker compose run --rm -T \
  -e AUTH_PIN_PEPPER -e AUTH_PIN_PEPPER_NUEVO api node dist/admin/rotar-pepper.js </dev/null
docker compose up -d api </dev/null
echo "Se volvió al pepper anterior. $(date -u)"
exit 1
