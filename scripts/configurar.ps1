<#
.SYNOPSIS
  Prepara una instalación de doGui: crea .env con claves secretas únicas (solo la primera vez)
  y detecta la IP de este computador en la red local.
.DESCRIPTION
  - Si .env no existe, lo crea a partir de .env.example y genera claves aleatorias para la base
    de datos, los PIN y las sesiones. Nunca reemplaza claves de un .env que ya existe: hacerlo
    dejaría sin acceso a los usuarios ya creados.
  - Siempre actualiza LAN_IP con la IP actual (cámbiala si el router le asigna otra).
.EXAMPLE
  .\scripts\configurar.ps1
  .\scripts\configurar.ps1 -Ip 192.168.0.25
#>
param(
  [string]$Ip
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$envFile = Join-Path $root '.env'
$example = Join-Path $root '.env.example'

function New-Secret([int]$bytes) {
  $buffer = New-Object byte[] $bytes
  [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($buffer)
  return ([System.BitConverter]::ToString($buffer) -replace '-', '').ToLower()
}

function Set-EnvValue([string]$content, [string]$key, [string]$value) {
  $line = "$key=$value"
  if ($content -match "(?m)^$key=.*$") {
    return [regex]::Replace($content, "(?m)^$key=.*$", [System.Text.RegularExpressions.MatchEvaluator] { param($m) $line })
  }
  return $content.TrimEnd() + "`n$line`n"
}

$isNew = -not (Test-Path $envFile)
if ($isNew) {
  $content = Get-Content $example -Raw
  $dbPassword = New-Secret 18
  $content = Set-EnvValue $content 'POSTGRES_PASSWORD' $dbPassword
  $content = Set-EnvValue $content 'DATABASE_URL' "postgresql://dogui:$dbPassword@127.0.0.1:5432/dogui?schema=public"
  $content = Set-EnvValue $content 'AUTH_PIN_PEPPER' (New-Secret 32)
  $content = Set-EnvValue $content 'JWT_ACCESS_SECRET' (New-Secret 48)
  $content = Set-EnvValue $content 'SRI_CERT_KEY' (New-Secret 48)
  Write-Host "Creado .env con claves secretas únicas para esta instalación." -ForegroundColor Green
  Write-Host "Guarda una copia de .env en un lugar seguro: sin él no se pueden usar los respaldos." -ForegroundColor Yellow
} else {
  $content = Get-Content $envFile -Raw
  Write-Host ".env ya existe: se conservan sus claves." -ForegroundColor DarkGray
}

if (-not $Ip) {
  # IPv4 privada de la interfaz con puerta de enlace (la que usa la red local).
  $candidate = Get-NetIPConfiguration |
    Where-Object { $_.IPv4DefaultGateway -ne $null -and $_.NetAdapter.Status -eq 'Up' } |
    Select-Object -First 1
  if ($candidate) { $Ip = $candidate.IPv4Address.IPAddress }
}

if (-not $Ip) {
  if ($isNew) { [System.IO.File]::WriteAllText($envFile, $content, (New-Object System.Text.UTF8Encoding $false)) }
  Write-Warning "No se pudo detectar la IP local. Ejecuta: .\scripts\configurar.ps1 -Ip <tu-ip>"
  exit 1
}

$content = Set-EnvValue $content 'LAN_IP' $Ip
# UTF-8 sin BOM, para que Docker Compose lo lea bien.
[System.IO.File]::WriteAllText($envFile, $content, (New-Object System.Text.UTF8Encoding $false))

Write-Host "LAN_IP=$Ip guardado en .env" -ForegroundColor Green
Write-Host "Desde otros dispositivos de la misma red abre: https://$Ip" -ForegroundColor Cyan
