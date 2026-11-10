<#
.SYNOPSIS
  Restaura un respaldo de doGui (creado con respaldo.ps1). REEMPLAZA los datos actuales.
.DESCRIPTION
  Detiene la API, restaura la base de datos y vuelve a levantar la API. Pide confirmación
  escribiendo RESTAURAR (o -Confirmar para scripts).
  Importante: el .env debe tener el mismo AUTH_PIN_PEPPER que la instalación de donde salió el
  respaldo; si no, los PIN no funcionarán (las contraseñas sí).
.EXAMPLE
  .\scripts\restaurar.ps1 -Archivo .\respaldos\dogui-20261109-2300.dump
#>
param(
  [Parameter(Mandatory = $true)][string]$Archivo,
  # Solo para pruebas: restaurar en otra base de datos dentro del mismo Postgres.
  [string]$BaseDatos,
  [switch]$Confirmar
)

# Los comandos externos (docker, git) informan progreso por stderr: se revisa $LASTEXITCODE.
$ErrorActionPreference = 'Continue'
$root = Split-Path -Parent $PSScriptRoot
$path = Resolve-Path $Archivo
$tmp = '/tmp/dogui-restaurar.dump'

if (-not $Confirmar) {
  Write-Host "Se REEMPLAZARÁN los datos actuales de doGui con: $path" -ForegroundColor Yellow
  $answer = Read-Host 'Escribe RESTAURAR para continuar'
  if ($answer -ne 'RESTAURAR') { Write-Host 'Cancelado. No se cambió nada.'; exit 0 }
}

Push-Location $root
try {
  $db = if ($BaseDatos) { $BaseDatos } else { '$POSTGRES_DB' }
  if (-not $BaseDatos) { docker compose stop api | Out-Null }
  docker compose cp $path "postgres:$tmp" | Out-Null
  if ($BaseDatos) {
    docker compose exec -T postgres sh -c "createdb -U `"`$POSTGRES_USER`" $BaseDatos 2>/dev/null || true"
  }
  docker compose exec -T postgres sh -c "pg_restore -U `"`$POSTGRES_USER`" -d `"$db`" --clean --if-exists --no-owner $tmp"
  $code = $LASTEXITCODE
  docker compose exec -T postgres rm -f $tmp | Out-Null
  if ($code -ne 0) { throw 'pg_restore informó errores. Revisa el mensaje de arriba.' }
} finally {
  if (-not $BaseDatos) { docker compose start api | Out-Null }
  Pop-Location
}
Write-Host "Respaldo restaurado." -ForegroundColor Green
