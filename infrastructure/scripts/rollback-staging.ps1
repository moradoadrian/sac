<#
.SYNOPSIS
  Procedimiento seguro de rollback para el entorno STAGING de SAC (Railway / Vercel).
.DESCRIPTION
  Por defecto opera en modo inspeccion (solo lista los despliegues recientes en staging/preview).
  Para ejecutar un rollback real requiere pasar explicitamente -Execute y -Target ('railway' o 'vercel')
  junto con -DeploymentId / -DeploymentUrl.
  Nunca modifica produccion ni elimina despliegues anteriores.
#>
[CmdletBinding()]
param(
  [ValidateSet('inspect', 'railway', 'vercel')]
  [string]$Target = 'inspect',
  [string]$RailwayProjectId = 'b8da9253-7bd2-436f-97b3-236bbefbd545',
  [string]$RailwayEnvironment = 'staging',
  [string]$RailwayApiService = '@sac/api',
  [string]$DeploymentId = '',
  [string]$DeploymentUrl = '',
  [string]$StagingAlias = 'sac-web-git-staging-adrian-morados-projects.vercel.app',
  [switch]$Execute
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Continue'

if ($RailwayEnvironment.ToLowerInvariant() -ne 'staging') {
  Write-Host "[FAIL] BLOQUEADO: rollback-staging.ps1 solo opera sobre 'staging'." -ForegroundColor Red
  exit 1
}

$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$WebDir = Join-Path $RepoRoot 'apps\web'

Write-Host "=== SAC — Rollback Seguro de STAGING ===" -ForegroundColor Cyan
Write-Host "Modo: $(if ($Execute) { 'EJECUCION CONTROLADA' } else { 'SOLO INSPECCION (sin cambios)' })"

# Siempre listar despliegues recientes primero (no destructivo)
Write-Host "`n--- Despliegues recientes Railway (staging / $RailwayApiService) ---" -ForegroundColor Yellow
Push-Location $RepoRoot
try {
  railway deployment list -e staging -s $RailwayApiService --limit 5 2>&1
} finally {
  Pop-Location
}

Write-Host "`n--- Despliegues recientes Vercel Preview (sac-web) ---" -ForegroundColor Yellow
Push-Location $WebDir
try {
  vercel ls sac-web --environment preview 2>&1
} finally {
  Pop-Location
}

if (-not $Execute -or $Target -eq 'inspect') {
  Write-Host "`nNo se ejecuto ningun rollback automatico." -ForegroundColor Green
  Write-Host "Para revertir Railway staging @sac/api a un deployment ID previo:"
  Write-Host "  .\infrastructure\scripts\rollback-staging.ps1 -Target railway -DeploymentId <ID> -Execute"
  Write-Host "Para reasignar el alias Preview de staging en Vercel a un deployment previo:"
  Write-Host "  .\infrastructure\scripts\rollback-staging.ps1 -Target vercel -DeploymentUrl https://<deploy>.vercel.app -Execute"
  exit 0
}

if ($Target -eq 'railway') {
  if (-not $DeploymentId) {
    Write-Host "[FAIL] Debes proporcionar -DeploymentId para revertir Railway staging." -ForegroundColor Red
    exit 1
  }
  Write-Host "`nEjecutando redeploy controlado en Railway staging (@sac/api) hacia deployment $DeploymentId..." -ForegroundColor Cyan
  Push-Location $RepoRoot
  try {
    railway deployment redeploy $DeploymentId -e staging -s $RailwayApiService --yes 2>&1
    if ($LASTEXITCODE -ne 0) {
      Write-Host "[FAIL] El rollback en Railway staging fallo." -ForegroundColor Red
      exit 1
    }
    Write-Host "[OK]   Rollback de Railway staging solicitado. Ejecutando verify-staging.ps1..." -ForegroundColor Green
  } finally {
    Pop-Location
  }
  & (Join-Path $PSScriptRoot 'verify-staging.ps1')
  exit $LASTEXITCODE
}

if ($Target -eq 'vercel') {
  if (-not $DeploymentUrl) {
    Write-Host "[FAIL] Debes proporcionar -DeploymentUrl (https://...vercel.app) para reasignar el alias Preview de staging." -ForegroundColor Red
    exit 1
  }
  if ($StagingAlias -match 'sac-web-ebon\.vercel\.app') {
    Write-Host "[FAIL] BLOQUEADO: no se permite modificar el alias de produccion." -ForegroundColor Red
    exit 1
  }
  Write-Host "`nReasignando alias Preview '$StagingAlias' hacia '$DeploymentUrl' (sin tocar produccion)..." -ForegroundColor Cyan
  Push-Location $WebDir
  try {
    vercel alias set $DeploymentUrl $StagingAlias 2>&1
    if ($LASTEXITCODE -ne 0) {
      Write-Host "[FAIL] No se pudo reasignar el alias Preview en Vercel." -ForegroundColor Red
      exit 1
    }
    Write-Host "[OK]   Alias Preview de staging actualizado hacia $DeploymentUrl" -ForegroundColor Green
  } finally {
    Pop-Location
  }
  & (Join-Path $PSScriptRoot 'verify-staging.ps1')
  exit $LASTEXITCODE
}
