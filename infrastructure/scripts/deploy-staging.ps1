<#
.SYNOPSIS
  Despliegue seguro y reproducible de SAC al entorno STAGING (Railway API + Vercel Preview Web).
.DESCRIPTION
  Ejecuta validaciones previas (repositorio, rama Git, autenticacion, entorno staging,
  typecheck, pruebas unitarias, build de API y Web) y despliega UNICAMENTE a staging/preview.
  Nunca despliega a produccion ni usa 'vercel --prod'.
#>
[CmdletBinding()]
param(
  [string]$RailwayProjectId = 'b8da9253-7bd2-436f-97b3-236bbefbd545',
  [string]$RailwayEnvironment = 'staging',
  [string]$RailwayApiService = '@sac/api',
  [switch]$SkipTests,
  [switch]$DryRun,
  [switch]$AllowDirty
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

function Write-Step([string]$Msg) { Write-Host "`n>>> $Msg" -ForegroundColor Cyan }
function Write-Ok([string]$Msg) { Write-Host "[OK]   $Msg" -ForegroundColor Green }
function Write-Err([string]$Msg) { Write-Host "[FAIL] $Msg" -ForegroundColor Red }

# Guardia absoluta contra despliegues a produccion
if ($RailwayEnvironment.ToLowerInvariant() -ne 'staging') {
  Write-Err "BLOQUEADO: deploy-staging.ps1 solo permite -RailwayEnvironment 'staging' (recibido: '$RailwayEnvironment')."
  exit 1
}

# 1. Validar repositorio
Write-Step "1. Verificando estructura del repositorio SAC"
$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$WebDir = Join-Path $RepoRoot 'apps\web'
$ApiDir = Join-Path $RepoRoot 'apps\api'

foreach ($requiredPath in @('pnpm-workspace.yaml', 'package.json', 'apps\api\package.json', 'apps\web\package.json')) {
  if (-not (Test-Path (Join-Path $RepoRoot $requiredPath))) {
    Write-Err "Repositorio invalido: falta $requiredPath en $RepoRoot"
    exit 1
  }
}
Write-Ok "Repositorio valido: $RepoRoot"

# 2. Validar rama Git y estado del arbol de trabajo
Write-Step "2. Verificando rama Git y cambios locales"
$branch = (git -C $RepoRoot rev-parse --abbrev-ref HEAD).Trim()
if ($branch -ne 'staging') {
  Write-Err "Rama Git actual es '$branch'. Cambia a la rama 'staging' antes de desplegar staging."
  exit 1
}
Write-Ok "Rama Git verificada: $branch"

$dirty = (git -C $RepoRoot status --porcelain)
if ($dirty -and -not $AllowDirty) {
  Write-Err "Hay cambios sin confirmar en el repositorio. Confirma tus cambios o pasa -AllowDirty explicitamente."
  exit 1
}
if ($dirty) {
  Write-Host "[WARN] Continuando con cambios locales sin confirmar (-AllowDirty)." -ForegroundColor Yellow
} else {
  Write-Ok "Arbol de trabajo limpio"
}

# 3. Validar autenticacion CLI
Write-Step "3. Verificando autenticacion en Railway y Vercel"
$ErrorActionPreference = 'Continue'
$rwUser = (railway whoami 2>&1 | Out-String).Trim()
if ($LASTEXITCODE -ne 0) {
  Write-Err "Railway CLI no autenticada. Ejecuta: railway login"
  exit 1
}
Write-Ok "Railway: $($rwUser -replace '[\r\n]+', ' ')"

$vcUser = (vercel whoami 2>$null | Select-Object -Last 1)
if ($LASTEXITCODE -ne 0 -or -not $vcUser) {
  Write-Err "Vercel CLI no autenticada. Ejecuta: vercel login"
  exit 1
}
Write-Ok "Vercel: $vcUser"

# 4. Verificar que los proveedores apuntan estrictamente a staging / preview
Write-Step "4. Verificando destino STAGING en Railway y Vercel"
Push-Location $RepoRoot
try {
  $statusRaw = (railway status --json 2>$null | Out-String).Trim()
  if ($LASTEXITCODE -ne 0 -or -not $statusRaw) {
    Write-Err "Railway no esta vinculado en $RepoRoot. Ejecuta: railway link -p $RailwayProjectId -e staging -s `"$RailwayApiService`""
    exit 1
  }
  $statusObj = $statusRaw | ConvertFrom-Json
  if ($statusObj.id -ne $RailwayProjectId) {
    Write-Err "Proyecto Railway vinculado ($($statusObj.id)) no coincide con staging esperado ($RailwayProjectId)."
    exit 1
  }
  $stagingEnv = $statusObj.environments.edges | Where-Object { $_.node.name -eq 'staging' } | Select-Object -First 1
  if (-not $stagingEnv) {
    Write-Err "El proyecto Railway no contiene el entorno 'staging'."
    exit 1
  }
  Write-Ok "Railway verificado: proyecto=$($statusObj.name), entorno=staging, servicio=$RailwayApiService"
} finally {
  Pop-Location
}

$vercelProjectFile = Join-Path $WebDir '.vercel\project.json'
if (-not (Test-Path $vercelProjectFile)) {
  Write-Err "apps/web no esta vinculado a Vercel. Ejecuta en apps/web: vercel link --project sac-web --yes"
  exit 1
}
$vcProj = Get-Content $vercelProjectFile -Raw | ConvertFrom-Json
Write-Ok "Vercel verificado: proyecto=$($vcProj.projectName) (despliegue exclusivo Preview, NUNCA --prod)"

# 5. Typecheck
Write-Step "5. Ejecutando typecheck completo del monorepo"
Push-Location $RepoRoot
try {
  pnpm typecheck
  if ($LASTEXITCODE -ne 0) {
    Write-Err "Typecheck fallo. Despliegue abortado."
    exit 1
  }
  Write-Ok "Typecheck completado sin errores"

  # 6. Pruebas unitarias
  if (-not $SkipTests) {
    Write-Step "6. Ejecutando pruebas unitarias (backend + frontend)"
    pnpm test
    if ($LASTEXITCODE -ne 0) {
      Write-Err "Las pruebas unitarias fallaron. Despliegue abortado."
      exit 1
    }
    Write-Ok "Pruebas unitarias aprobadas"
  } else {
    Write-Host "[WARN] Paso 6 omitido por -SkipTests." -ForegroundColor Yellow
  }

  # 7. Build API
  Write-Step "7. Compilando @sac/shared-types, Prisma Client y @sac/api"
  pnpm build:api:prod
  if ($LASTEXITCODE -ne 0) {
    Write-Err "Build de API fallo. Despliegue abortado."
    exit 1
  }
  if (-not (Test-Path (Join-Path $ApiDir 'dist\main.js'))) {
    Write-Err "No se genero apps/api/dist/main.js tras el build."
    exit 1
  }
  Write-Ok "Build de API completado (apps/api/dist/main.js verificado)"

  # 8. Build Web
  Write-Step "8. Compilando frontend @sac/web"
  pnpm build:web
  if ($LASTEXITCODE -ne 0) {
    Write-Err "Build de frontend fallo. Despliegue abortado."
    exit 1
  }
  if (-not (Test-Path (Join-Path $WebDir 'dist\index.html'))) {
    Write-Err "No se genero apps/web/dist/index.html tras el build."
    exit 1
  }
  Write-Ok "Build de frontend completado (apps/web/dist verificado)"
} finally {
  Pop-Location
}

if ($DryRun) {
  Write-Host "`n[DRY-RUN] Todas las validaciones, pruebas y builds pasaron. No se ejecuto despliegue remoto." -ForegroundColor Yellow
  exit 0
}

# 9-10. Despliegue de servicios en staging (NUNCA produccion)
Write-Step "9. Desplegando @sac/api en Railway (entorno: staging)"
Push-Location $RepoRoot
try {
  railway up --project $RailwayProjectId --environment staging --service $RailwayApiService --ci
  if ($LASTEXITCODE -ne 0) {
    Write-Err "Despliegue de @sac/api en Railway staging fallo."
    exit 1
  }
  Write-Ok "Despliegue de @sac/api en Railway staging completado"
} finally {
  Pop-Location
}

Write-Step "10. Desplegando @sac/web en Vercel (Preview — NUNCA --prod)"
$deployedWebUrl = $null
Push-Location $WebDir
try {
  $vcDeployOut = (vercel deploy --yes 2>&1 | Out-String)
  Write-Host $vcDeployOut
  if ($LASTEXITCODE -ne 0) {
    Write-Err "Despliegue de @sac/web en Vercel Preview fallo."
    exit 1
  }
  $matchUrl = [regex]::Match($vcDeployOut, 'https://[a-zA-Z0-9.-]+\.vercel\.app')
  if ($matchUrl.Success) {
    $deployedWebUrl = $matchUrl.Value
  }
  Write-Ok "Despliegue de @sac/web en Vercel Preview completado ($deployedWebUrl)"
} finally {
  Pop-Location
}

# 11. Verificacion post-despliegue
Write-Step "11. Ejecutando verificacion post-despliegue (verify-staging.ps1)"
& (Join-Path $PSScriptRoot 'verify-staging.ps1')
$verifyExit = $LASTEXITCODE

# 12. Resumen final
Write-Step "12. Resumen final de despliegue STAGING"
Write-Host "  Backend Staging:  https://sacapi-staging.up.railway.app/api/v1/health"
Write-Host "  Frontend Alias:   https://sac-web-git-staging-adrian-morados-projects.vercel.app"
if ($deployedWebUrl) {
  Write-Host "  Frontend Preview: $deployedWebUrl"
}
Write-Host "  Produccion:       INTACTA (no tocada)"

exit $verifyExit
