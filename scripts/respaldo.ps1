<#
.SYNOPSIS
  Respalda la base de datos de doGui en la carpeta respaldos\ (un archivo por fecha y hora).
.DESCRIPTION
  Usa pg_dump dentro del contenedor de Postgres (Docker debe estar abierto). Guarda el
  respaldo en formato comprimido y borra los de más de -Dias días.
  Para programarlo todos los días, ver docs/guia-instalacion.md (Programador de tareas).
.EXAMPLE
  .\scripts\respaldo.ps1
  .\scripts\respaldo.ps1 -Carpeta D:\respaldos-dogui -Dias 60
#>
param(
  [string]$Carpeta,
  [int]$Dias = 30
)

# Los comandos externos (docker, git) informan progreso por stderr: se revisa $LASTEXITCODE.
$ErrorActionPreference = 'Continue'
$root = Split-Path -Parent $PSScriptRoot
if (-not $Carpeta) { $Carpeta = Join-Path $root 'respaldos' }
New-Item -ItemType Directory -Force $Carpeta | Out-Null

$stamp = Get-Date -Format 'yyyyMMdd-HHmm'
$file = Join-Path $Carpeta "dogui-$stamp.dump"
$tmp = '/tmp/dogui-respaldo.dump'

Push-Location $root
try {
  docker compose exec -T postgres sh -c "pg_dump -U `"`$POSTGRES_USER`" -d `"`$POSTGRES_DB`" --format=custom --no-owner -f $tmp"
  if ($LASTEXITCODE -ne 0) { throw 'pg_dump falló. ¿Está abierto Docker Desktop y corriendo doGui?' }
  docker compose cp "postgres:$tmp" $file | Out-Null
  if ($LASTEXITCODE -ne 0) { throw 'No se pudo copiar el respaldo desde el contenedor.' }
  docker compose exec -T postgres rm -f $tmp | Out-Null
} finally {
  Pop-Location
}

$size = [math]::Round((Get-Item $file).Length / 1KB)
Write-Host "Respaldo creado: $file ($size KB)" -ForegroundColor Green

# Limpieza: solo los respaldos de doGui de esta carpeta.
$old = Get-ChildItem $Carpeta -Filter 'dogui-*.dump' |
  Where-Object { $_.LastWriteTime -lt (Get-Date).AddDays(-$Dias) }
foreach ($f in $old) { Remove-Item $f.FullName }
if ($old) { Write-Host "Borrados $($old.Count) respaldo(s) de más de $Dias días." -ForegroundColor DarkGray }
