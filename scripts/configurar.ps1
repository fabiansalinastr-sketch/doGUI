<#
.SYNOPSIS
  Prepara el entorno local de Dogui: crea .env (si no existe) y detecta la IP de la red local.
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

if (-not (Test-Path $envFile)) {
  Copy-Item $example $envFile
  Write-Host "Creado .env a partir de .env.example" -ForegroundColor Green
}

if (-not $Ip) {
  # IPv4 privada de la interfaz con puerta de enlace (la que usa la red local).
  $candidate = Get-NetIPConfiguration |
    Where-Object { $_.IPv4DefaultGateway -ne $null -and $_.NetAdapter.Status -eq 'Up' } |
    Select-Object -First 1
  if ($candidate) { $Ip = $candidate.IPv4Address.IPAddress }
}

if (-not $Ip) {
  Write-Warning "No se pudo detectar la IP local. Ejecuta: .\scripts\configurar.ps1 -Ip <tu-ip>"
  exit 1
}

$content = Get-Content $envFile -Raw
if ($content -match '(?m)^LAN_IP=.*$') {
  $content = $content -replace '(?m)^LAN_IP=.*$', "LAN_IP=$Ip"
} else {
  $content = $content.TrimEnd() + "`nLAN_IP=$Ip`n"
}
# UTF-8 sin BOM, para que Docker Compose lo lea bien.
[System.IO.File]::WriteAllText($envFile, $content, (New-Object System.Text.UTF8Encoding $false))

Write-Host "LAN_IP=$Ip guardado en .env" -ForegroundColor Green
Write-Host "Desde otros dispositivos de la misma red abre: https://$Ip" -ForegroundColor Cyan
