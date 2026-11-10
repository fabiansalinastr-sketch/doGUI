<#
.SYNOPSIS
  Copia el certificado raíz de la CA local de Caddy a docker\certs\dogui-ca.crt
  para instalarlo en celulares y tablets (y opcionalmente en este PC).
.NOTES
  Requiere que el contenedor "web" esté corriendo (pnpm docker:up).
  Instalar una CA raíz es una decisión de seguridad: hazlo solo en dispositivos de prueba.
.EXAMPLE
  .\scripts\certificado.ps1
  .\scripts\certificado.ps1 -InstalarEnWindows
#>
param(
  [switch]$InstalarEnWindows
)

# docker informa progreso por stderr: se revisa el resultado, no los mensajes.
$ErrorActionPreference = 'Continue'
$root = Split-Path -Parent $PSScriptRoot
$outDir = Join-Path $root 'docker\certs'
$outFile = Join-Path $outDir 'dogui-ca.crt'
New-Item -ItemType Directory -Force $outDir | Out-Null

Push-Location $root
try {
  docker compose cp web:/data/caddy/pki/authorities/local/root.crt $outFile
} finally {
  Pop-Location
}

if (-not (Test-Path $outFile)) {
  Write-Error "No se encontró el certificado. ¿Está corriendo el contenedor web? (pnpm docker:up)"
}
Write-Host "Certificado guardado en $outFile" -ForegroundColor Green

if ($InstalarEnWindows) {
  Import-Certificate -FilePath $outFile -CertStoreLocation Cert:\CurrentUser\Root | Out-Null
  Write-Host "Instalado en el almacén de confianza del usuario actual." -ForegroundColor Green
}

Write-Host @"

Para celulares y tablets:
  Android: Ajustes > Seguridad > Cifrado y credenciales > Instalar certificado > Certificado de CA
  iPhone/iPad: envía el .crt al equipo, instálalo en Ajustes > Perfil descargado y luego
               actívalo en Ajustes > General > Información > Ajustes de certificados.
"@
