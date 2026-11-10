<#
.SYNOPSIS
  Crea un .zip con el programa doGui para llevarlo a otro computador.
.DESCRIPTION
  Incluye solo el código guardado en git (sin node_modules, sin .env y sin datos). En el otro
  computador se descomprime y se sigue docs/guia-instalacion.md.
.EXAMPLE
  .\scripts\empaquetar.ps1
  .\scripts\empaquetar.ps1 -Destino D:\
#>
param(
  [string]$Destino
)

# Los comandos externos (docker, git) informan progreso por stderr: se revisa $LASTEXITCODE.
$ErrorActionPreference = 'Continue'
$root = Split-Path -Parent $PSScriptRoot
if (-not $Destino) { $Destino = [Environment]::GetFolderPath('Desktop') }

Push-Location $root
try {
  $pending = git status --porcelain --untracked-files=no
  if ($pending) {
    Write-Warning 'Hay cambios sin guardar en git: el .zip incluye solo lo último guardado (commit).'
  }
  $commit = (git rev-parse --short HEAD).Trim()
  $file = Join-Path $Destino "dogui-$(Get-Date -Format 'yyyyMMdd')-$commit.zip"
  git archive --format=zip --prefix=dogui/ -o $file HEAD
  if ($LASTEXITCODE -ne 0) { throw 'No se pudo crear el .zip.' }
} finally {
  Pop-Location
}
$size = [math]::Round((Get-Item $file).Length / 1MB, 1)
Write-Host "Programa empaquetado: $file ($size MB)" -ForegroundColor Green
Write-Host 'Cópialo a la otra PC (USB, Drive, etc.) y sigue docs\guia-instalacion.md' -ForegroundColor Cyan
