<#
.SYNOPSIS
  Publica doGui en tu dominio (https://app.tudominio.com) con un túnel de Cloudflare.
.DESCRIPTION
  Pide el dominio y el token del túnel (Cloudflare Zero Trust → Networks → Tunnels), los guarda
  en .env y arranca el túnel. Con el túnel:
  - celulares y clientes entran por el dominio, sin aviso de "conexión no segura";
  - la carta QR funciona también con datos móviles (4G), no solo en el Wi-Fi del local;
  - la IP del computador deja de importar (los QR usan el dominio).
  El computador necesita internet. Sigue funcionando también por https://<IP> en el Wi-Fi.
.EXAMPLE
  .\scripts\configurar-tunel.ps1
  .\scripts\configurar-tunel.ps1 -Quitar     # vuelve a funcionar solo en la red local
#>
param(
  [switch]$Quitar
)

$ErrorActionPreference = 'Continue'
$root = Split-Path -Parent $PSScriptRoot
$envFile = Join-Path $root '.env'
if (-not (Test-Path $envFile)) {
  Write-Warning 'No existe .env: primero ejecuta .\scripts\configurar.ps1'
  exit 1
}

function Set-EnvValue([string]$content, [string]$key, [string]$value) {
  $line = "$key=$value"
  if ($content -match "(?m)^$key=.*$") {
    return [regex]::Replace($content, "(?m)^$key=.*$", [System.Text.RegularExpressions.MatchEvaluator] { param($m) $line })
  }
  return $content.TrimEnd() + "`n$line`n"
}

function Save-Env([string]$content) {
  # UTF-8 sin BOM, para que Docker Compose lo lea bien.
  [System.IO.File]::WriteAllText($envFile, $content, (New-Object System.Text.UTF8Encoding $false))
}

$content = Get-Content $envFile -Raw
Push-Location $root
try {
  if ($Quitar) {
    foreach ($k in 'PUBLIC_DOMAIN', 'PUBLIC_URL', 'TUNNEL_TOKEN', 'COMPOSE_PROFILES') {
      $content = Set-EnvValue $content $k ''
    }
    Save-Env $content
    docker compose stop tunel 2>$null | Out-Null
    docker compose up -d --build web api
    Write-Host 'Túnel quitado: doGui vuelve a funcionar solo en la red local (https://<IP>).' -ForegroundColor Yellow
    Write-Host 'Vuelve a imprimir los carteles QR (ahora usan la IP).' -ForegroundColor Yellow
    return
  }

  $domain = (Read-Host 'Dirección completa (ej.: app.tudominio.com)').Trim().ToLower()
  $domain = $domain -replace '^https?://', '' -replace '/.*$', ''
  if ($domain -notmatch '^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$') {
    Write-Warning "«$domain» no parece un dominio válido."
    exit 1
  }

  Write-Host 'Pega el token del túnel (el texto largo después de --token). No se muestra en pantalla.'
  $secure = Read-Host 'Token' -AsSecureString
  $token = [System.Runtime.InteropServices.Marshal]::PtrToStringAuto(
    [System.Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)).Trim()
  # Si pegaron el comando completo, se toma solo lo que va después de --token.
  if ($token -match '--token\s+(\S+)') { $token = $Matches[1] }
  if ($token.Length -lt 50) {
    Write-Warning 'El token parece incompleto. Cópialo de nuevo desde Cloudflare.'
    exit 1
  }

  $content = Set-EnvValue $content 'PUBLIC_DOMAIN' $domain
  $content = Set-EnvValue $content 'PUBLIC_URL' "https://$domain"
  $content = Set-EnvValue $content 'TUNNEL_TOKEN' $token
  $content = Set-EnvValue $content 'COMPOSE_PROFILES' 'tunel'
  Save-Env $content
  Write-Host 'Guardado en .env (no compartas ese archivo: contiene el token).' -ForegroundColor Green

  docker compose up -d --build web api tunel
  if ($LASTEXITCODE -ne 0) { throw 'No se pudo arrancar doGui con el túnel.' }

  Write-Host ''
  Write-Host 'Comprobando el túnel (puede tardar hasta un minuto)...'
  $ok = $false
  for ($i = 0; $i -lt 20; $i++) {
    Start-Sleep -Seconds 3
    try {
      $r = Invoke-WebRequest -Uri "https://$domain/api/health" -UseBasicParsing -TimeoutSec 8
      if ($r.StatusCode -eq 200) { $ok = $true; break }
    } catch { }
  }
  if ($ok) {
    Write-Host "Listo: doGui está en https://$domain" -ForegroundColor Green
    Write-Host 'Ahora vuelve a imprimir los carteles QR (Administrar > Mesas > Carteles QR).' -ForegroundColor Cyan
  } else {
    Write-Warning "El túnel arrancó pero https://$domain aún no responde."
    Write-Host 'Revisa en Cloudflare que el Public Hostname apunte a HTTP  web:80, y mira:'
    Write-Host '  docker compose logs tunel --tail 30'
  }
} finally {
  Pop-Location
}
