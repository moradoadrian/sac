<#
.SYNOPSIS
  Audita la infraestructura de SAC para el entorno STAGING sin exponer secretos.
.DESCRIPTION
  Verifica herramientas CLI, autenticacion, proyecto/entorno Railway (bloqueando production),
  proyecto Vercel, presencia de variables requeridas (sin imprimir valores secretos) y
  disponibilidad basica de URLs de staging.
#>
[CmdletBinding()]
param(
  [string]$RailwayProjectId = 'b8da9253-7bd2-436f-97b3-236bbefbd545',
  [string]$RailwayEnvironment = 'staging',
  [string]$RailwayApiService = '@sac/api',
  [string]$VercelProjectName = 'sac-web',
  [string]$ApiBaseUrl = 'https://sacapi-staging.up.railway.app',
  [string]$WebStagingUrl = 'https://sac-web-git-staging-adrian-morados-projects.vercel.app'
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Continue'

$script:Failures = 0
$script:Warnings = 0

function Write-Pass([string]$Msg) { Write-Host "[OK]   $Msg" -ForegroundColor Green }
function Write-Warn([string]$Msg) { $script:Warnings++; Write-Host "[WARN] $Msg" -ForegroundColor Yellow }
function Write-Fail([string]$Msg) { $script:Failures++; Write-Host "[FAIL] $Msg" -ForegroundColor Red }
function Write-Section([string]$Title) {
  Write-Host ""
  Write-Host "=== $Title ===" -ForegroundColor Cyan
}

# Regla critica de seguridad: nunca operar sobre production
if ($RailwayEnvironment.ToLowerInvariant() -eq 'production' -or $RailwayEnvironment.ToLowerInvariant() -eq 'prod') {
  Write-Fail "BLOQUEADO POR SEGURIDAD: este script no puede ejecutarse contra 'production'."
  exit 1
}

$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$WebDir = Join-Path $RepoRoot 'apps\web'

Write-Host "SAC Infrastructure Audit — Entorno objetivo: $RailwayEnvironment" -ForegroundColor White
Write-Host "Repositorio: $RepoRoot"

# 1. Herramientas CLI
Write-Section "1. Herramientas CLI"
$tools = @(
  @{ Name = 'node'; Args = @('--version') },
  @{ Name = 'pnpm'; Args = @('--version') },
  @{ Name = 'git'; Args = @('--version') },
  @{ Name = 'railway'; Args = @('--version') },
  @{ Name = 'vercel'; Args = @('--version') }
)

foreach ($t in $tools) {
  $cmd = Get-Command $t.Name -ErrorAction SilentlyContinue
  if (-not $cmd) {
    Write-Fail "$($t.Name) no esta instalado en PATH"
    continue
  }
  $ver = (& $t.Name @($t.Args) 2>$null | Select-Object -First 1)
  Write-Pass "$($t.Name): $ver"
}

# 2. Autenticacion CLI
Write-Section "2. Autenticacion CLI"
$rwWho = (railway whoami 2>&1 | Out-String).Trim()
if ($LASTEXITCODE -eq 0) {
  Write-Pass "Railway autenticado: $($rwWho -replace '[\r\n]+', ' ')"
} else {
  Write-Fail "Railway no autenticado. Ejecuta: railway login"
}

$vcWho = (vercel whoami 2>$null | Select-Object -Last 1)
if ($LASTEXITCODE -eq 0 -and $vcWho) {
  Write-Pass "Vercel autenticado: $vcWho"
} else {
  Write-Fail "Vercel no autenticado. Ejecuta: vercel login"
}

# 3. Contexto Git y Railway
Write-Section "3. Repositorio Git y Railway ($RailwayEnvironment)"
$branch = (git -C $RepoRoot rev-parse --abbrev-ref HEAD 2>$null)
if ($branch -eq 'staging') {
  Write-Pass "Rama Git activa: $branch"
} elseif ($branch -eq 'main') {
  Write-Warn "Rama Git activa es 'main'. Para despliegues de staging cambia a la rama 'staging'."
} else {
  Write-Warn "Rama Git activa: $branch (esperada para staging: staging)"
}

Push-Location $RepoRoot
try {
  $statusRaw = (railway status --json 2>$null | Out-String).Trim()
  if ($LASTEXITCODE -ne 0 -or -not $statusRaw) {
    Write-Fail "Railway no esta vinculado en $RepoRoot. Ejecuta: railway link -p $RailwayProjectId -e $RailwayEnvironment -s `"$RailwayApiService`""
  } else {
    $statusObj = $statusRaw | ConvertFrom-Json
    Write-Pass "Proyecto Railway vinculado: $($statusObj.name) ($($statusObj.id))"
    if ($statusObj.id -ne $RailwayProjectId) {
      Write-Warn "El proyecto vinculado ($($statusObj.id)) difiere del esperado ($RailwayProjectId)"
    }
    $envNode = $statusObj.environments.edges | Where-Object { $_.node.name -eq $RailwayEnvironment } | Select-Object -First 1
    if (-not $envNode) {
      Write-Fail "Entorno '$RailwayEnvironment' no encontrado en proyecto Railway"
    } else {
      Write-Pass "Entorno Railway encontrado: $($envNode.node.name) ($($envNode.node.id))"
      foreach ($edge in $envNode.node.serviceInstances.edges) {
        $svc = $edge.node
        $doms = @()
        if ($svc.domains -and $svc.domains.serviceDomains) {
          $doms = @($svc.domains.serviceDomains | ForEach-Object { $_.domain })
        }
        $domText = if ($doms.Count -gt 0) { $doms -join ', ' } else { 'sin dominio' }
        $st = if ($svc.latestDeployment) { $svc.latestDeployment.status } else { 'NONE' }
        Write-Pass "Servicio Railway '$($svc.serviceName)': ultimo deploy=$st | start='$($svc.startCommand)' | dominio=$domText"
      }
    }
  }
} finally {
  Pop-Location
}

# 4. Variables de entorno Railway @sac/api (SIN IMPRIMIR SECRETOS)
Write-Section "4. Variables de entorno Railway ($RailwayEnvironment / $RailwayApiService) [Secretos ocultos]"
Push-Location $RepoRoot
try {
  $varsRaw = (railway variables -p $RailwayProjectId -e $RailwayEnvironment -s $RailwayApiService --json 2>$null | Out-String).Trim()
  if ($LASTEXITCODE -ne 0 -or -not $varsRaw) {
    Write-Fail "No se pudieron consultar variables de $RailwayApiService en $RailwayEnvironment"
  } else {
    $varsObj = $varsRaw | ConvertFrom-Json
    $varNames = @($varsObj.PSObject.Properties | ForEach-Object { $_.Name })

    $requiredVars = @('NODE_ENV', 'DATABASE_URL', 'JWT_SECRET', 'APP_URL', 'COOKIE_SECURE', 'COOKIE_SAME_SITE')
    $recommendedVars = @('RLS_ENFORCE_ROLE', 'RLS_RUNTIME_ROLE', 'EMAIL_PROVIDER', 'EMAIL_FROM', 'JWT_ACCESS_EXPIRES_IN', 'JWT_REFRESH_EXPIRES_IN')
    $optionalFeatureVars = @('VAPID_PUBLIC_KEY', 'VAPID_PRIVATE_KEY', 'VAPID_SUBJECT', 'RESEND_API_KEY', 'DIRECT_URL')
    $safePrintKeys = @('NODE_ENV', 'APP_URL', 'COOKIE_SECURE', 'COOKIE_SAME_SITE', 'RLS_ENFORCE_ROLE', 'RLS_RUNTIME_ROLE', 'EMAIL_PROVIDER', 'EMAIL_FROM', 'VAPID_SUBJECT', 'JWT_ACCESS_EXPIRES_IN', 'JWT_REFRESH_EXPIRES_IN')

    foreach ($k in $requiredVars) {
      if ($varNames -contains $k -and [string]$varsObj.$k) {
        if ($k -eq 'DATABASE_URL') {
          try {
            $u = [System.Uri]([string]$varsObj.$k)
            Write-Pass "Requerida $k presente (host=$($u.Host), db=$($u.AbsolutePath))"
          } catch {
            Write-Pass "Requerida $k presente ([REDACTED])"
          }
        } elseif ($safePrintKeys -contains $k) {
          Write-Pass "Requerida $k = $($varsObj.$k)"
        } else {
          $secretLen = ([string]$varsObj.$k).Length
          Write-Pass "Requerida $k presente ([REDACTED len=$secretLen])"
        }
      } else {
        Write-Fail "Falta variable requerida en $RailwayApiService ($RailwayEnvironment): $k"
      }
    }

    foreach ($k in $recommendedVars) {
      if ($varNames -contains $k -and [string]$varsObj.$k) {
        Write-Pass "Recomendada $k = $($varsObj.$k)"
      } else {
        Write-Warn "Recomendada ausente (usa valor por defecto): $k"
      }
    }

    foreach ($k in $optionalFeatureVars) {
      if ($varNames -contains $k -and [string]$varsObj.$k) {
        if ($safePrintKeys -contains $k) {
          Write-Pass "Opcional $k = $($varsObj.$k)"
        } else {
          Write-Pass "Opcional $k presente ([REDACTED])"
        }
      } else {
        Write-Warn "Opcional no configurada aun en staging: $k"
      }
    }

    # Validacion de seguridad de cookies y APP_URL
    $appUrlVal = [string]$varsObj.APP_URL
    if ($appUrlVal -notlike "*$WebStagingUrl*") {
      Write-Warn "APP_URL ('$appUrlVal') no incluye la URL de staging Vercel ('$WebStagingUrl')"
    } else {
      Write-Pass "APP_URL incluye el origen HTTPS de staging Vercel"
    }
    if ([string]$varsObj.COOKIE_SAME_SITE -eq 'none' -and [string]$varsObj.COOKIE_SECURE -eq 'true') {
      Write-Pass "Cookies cross-domain configuradas correctamente (COOKIE_SECURE=true, COOKIE_SAME_SITE=none)"
    } else {
      Write-Warn "Revisa COOKIE_SECURE / COOKIE_SAME_SITE para dominios distintos Vercel <-> Railway"
    }
  }
} finally {
  Pop-Location
}

# 5. Vercel Frontend (sac-web)
Write-Section "5. Vercel ($VercelProjectName — Preview / staging)"
$vercelLinkFile = Join-Path $WebDir '.vercel\project.json'
if (Test-Path $vercelLinkFile) {
  $vLink = Get-Content $vercelLinkFile -Raw | ConvertFrom-Json
  Write-Pass "apps/web vinculado a Vercel: $($vLink.projectName) ($($vLink.projectId))"
} else {
  Write-Warn "apps/web no tiene .vercel/project.json. Ejecuta en apps/web: vercel link --project $VercelProjectName --yes"
}

Push-Location $WebDir
try {
  $vcEnvOut = (vercel env ls 2>&1 | Out-String)
  if ($LASTEXITCODE -eq 0) {
    if ($vcEnvOut -match 'VITE_API_URL.*Preview \(staging\)') {
      Write-Pass "Vercel tiene VITE_API_URL dedicada para Preview (staging)"
    } elseif ($vcEnvOut -match 'VITE_API_URL.*Preview') {
      Write-Warn "Vercel tiene VITE_API_URL compartida en Preview; considera separarla por rama 'staging'"
    } else {
      Write-Fail "Falta VITE_API_URL en Vercel Preview"
    }
  } else {
    Write-Fail "No se pudo consultar 'vercel env ls' en apps/web"
  }
} finally {
  Pop-Location
}

# 6. Verificacion rapida de URLs
Write-Section "6. Comprobacion rapida de URLs de staging"
try {
  $h = Invoke-WebRequest -Uri "$ApiBaseUrl/api/v1/health" -UseBasicParsing -TimeoutSec 15
  Write-Pass "API Health: HTTP $($h.StatusCode) ($($h.Content))"
} catch {
  Write-Fail "API Health fallo en $ApiBaseUrl/api/v1/health: $($_.Exception.Message)"
}

try {
  $r = Invoke-WebRequest -Uri "$ApiBaseUrl/api/v1/health/ready" -UseBasicParsing -TimeoutSec 15
  Write-Pass "API Readiness: HTTP $($r.StatusCode) ($($r.Content))"
} catch {
  Write-Fail "API Readiness fallo en $ApiBaseUrl/api/v1/health/ready: $($_.Exception.Message)"
}

Write-Section "Resumen"
Write-Host "Fallos: $script:Failures | Advertencias: $script:Warnings"
if ($script:Failures -gt 0) {
  exit 1
}
exit 0
