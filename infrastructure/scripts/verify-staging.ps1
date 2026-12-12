<#
.SYNOPSIS
  Verifica el estado en vivo del entorno STAGING de SAC (API, BD, CORS, Socket.IO y Frontend).
.DESCRIPTION
  Valida endpoints publicos de salud/readiness, cabeceras CORS y Socket.IO desde el origen
  de staging, disponibilidad del frontend, estado de Swagger y bloqueo 401 en metricas privadas.
  No prueba endpoints privados con credenciales ni expone secretos.
#>
[CmdletBinding()]
param(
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

Write-Host "=== SAC — Verificacion de Entorno STAGING ===" -ForegroundColor Cyan
Write-Host "API:      $ApiBaseUrl"
Write-Host "Frontend: $WebStagingUrl"
Write-Host ""

# 1. API Health (Liveness)
try {
  $healthRes = Invoke-WebRequest -Uri "$ApiBaseUrl/api/v1/health" -UseBasicParsing -TimeoutSec 15
  $healthJson = $healthRes.Content | ConvertFrom-Json
  if ($healthRes.StatusCode -eq 200 -and $healthJson.status -eq 'ok' -and $healthJson.service -eq 'sac-api') {
    $reqId = $healthRes.Headers['X-Request-Id']
    Write-Pass "GET /api/v1/health -> HTTP 200 (status=ok, service=sac-api, X-Request-Id=$reqId)"
  } else {
    Write-Fail "GET /api/v1/health devolvio respuesta inesperada: $($healthRes.Content)"
  }
} catch {
  Write-Fail "GET /api/v1/health fallo: $($_.Exception.Message)"
}

# 2. API Readiness (PostgreSQL Neon staging)
try {
  $readyRes = Invoke-WebRequest -Uri "$ApiBaseUrl/api/v1/health/ready" -UseBasicParsing -TimeoutSec 15
  $readyJson = $readyRes.Content | ConvertFrom-Json
  if ($readyRes.StatusCode -eq 200 -and $readyJson.status -eq 'ready' -and $readyJson.database -eq 'up') {
    Write-Pass "GET /api/v1/health/ready -> HTTP 200 (database=up, dbLatencyMs=$($readyJson.dbLatencyMs)ms)"
  } else {
    Write-Fail "GET /api/v1/health/ready devolvio respuesta inesperada: $($readyRes.Content)"
  }
} catch {
  Write-Fail "GET /api/v1/health/ready fallo: $($_.Exception.Message)"
}

# 3. Proteccion de endpoints privados (sin credenciales -> debe responder 401)
try {
  $metricsRes = Invoke-WebRequest -Uri "$ApiBaseUrl/api/v1/health/metrics" -UseBasicParsing -TimeoutSec 15
  Write-Fail "GET /api/v1/health/metrics respondio HTTP $($metricsRes.StatusCode) sin autenticacion (esperado 401)"
} catch {
  $code = $null
  if ($_.Exception.Response) {
    $code = [int]$_.Exception.Response.StatusCode
  }
  if ($code -eq 401) {
    Write-Pass "GET /api/v1/health/metrics sin sesion -> HTTP 401 (guards activos)"
  } else {
    Write-Fail "GET /api/v1/health/metrics devolvio estado inesperado: $code"
  }
}

# 4. Swagger (/api/docs)
try {
  $docsRes = Invoke-WebRequest -Uri "$ApiBaseUrl/api/docs" -UseBasicParsing -TimeoutSec 10
  Write-Pass "GET /api/docs (Swagger) -> HTTP $($docsRes.StatusCode) (habilitado)"
} catch {
  $code = $null
  if ($_.Exception.Response) {
    $code = [int]$_.Exception.Response.StatusCode
  }
  if ($code -eq 404) {
    Write-Pass "GET /api/docs (Swagger) -> HTTP 404 (deshabilitado correctamente con NODE_ENV=production)"
  } else {
    Write-Warn "GET /api/docs devolvio HTTP $code"
  }
}

# 5. CORS preflight desde origen Frontend Staging
try {
  $corsHeaders = @{
    Origin = $WebStagingUrl
    'Access-Control-Request-Method' = 'POST'
    'Access-Control-Request-Headers' = 'Content-Type,X-CSRF-Token,X-Residential-Id'
  }
  $corsRes = Invoke-WebRequest -Uri "$ApiBaseUrl/api/v1/health" -Method Options -Headers $corsHeaders -UseBasicParsing -TimeoutSec 15
  $acao = [string]$corsRes.Headers['Access-Control-Allow-Origin']
  $acac = [string]$corsRes.Headers['Access-Control-Allow-Credentials']
  if ($acao -eq $WebStagingUrl -and $acac.ToLowerInvariant() -eq 'true') {
    Write-Pass "CORS preflight -> HTTP $($corsRes.StatusCode) (ACAO=$acao, ACAC=true)"
  } else {
    Write-Fail "CORS preflight invalido para $WebStagingUrl (ACAO='$acao', ACAC='$acac')"
  }
} catch {
  Write-Fail "CORS preflight fallo: $($_.Exception.Message)"
}

# 6. Socket.IO handshake + CORS
try {
  $sioRes = Invoke-WebRequest -Uri "$ApiBaseUrl/socket.io/?EIO=4&transport=polling" -Headers @{ Origin = $WebStagingUrl } -UseBasicParsing -TimeoutSec 15
  $sioAcao = [string]$sioRes.Headers['Access-Control-Allow-Origin']
  if ($sioRes.StatusCode -eq 200 -and $sioRes.Content -match '"upgrades":\["websocket"\]' -and $sioAcao -eq $WebStagingUrl) {
    Write-Pass "Socket.IO handshake -> HTTP 200 (upgrades=websocket, ACAO=$sioAcao)"
  } else {
    Write-Fail "Socket.IO handshake incompleto (HTTP=$($sioRes.StatusCode), ACAO='$sioAcao')"
  }
} catch {
  Write-Fail "Socket.IO handshake fallo: $($_.Exception.Message)"
}

# 7. Disponibilidad del Frontend Staging (Vercel Preview)
try {
  $webRes = Invoke-WebRequest -Uri $WebStagingUrl -UseBasicParsing -TimeoutSec 15
  if ($webRes.Content -match 'VERCEL_AUTH|/_next/static/immutable|Vercel Authentication') {
    Write-Warn "Frontend Staging responde HTTP $($webRes.StatusCode), pero Vercel Deployment Protection (SSO) esta activa para peticiones sin sesion Vercel"
  } elseif ($webRes.StatusCode -eq 200 -and $webRes.Content -match 'SAC') {
    Write-Pass "Frontend Staging accesible publicamente -> HTTP 200 (HTML SAC)"
    try {
      $manRes = Invoke-WebRequest -Uri "$WebStagingUrl/manifest.webmanifest" -UseBasicParsing -TimeoutSec 10
      $swRes = Invoke-WebRequest -Uri "$WebStagingUrl/sw.js" -UseBasicParsing -TimeoutSec 10
      Write-Pass "PWA Staging -> manifest.webmanifest HTTP $($manRes.StatusCode), sw.js HTTP $($swRes.StatusCode)"
    } catch {
      Write-Warn "No se pudieron comprobar manifest.webmanifest o sw.js: $($_.Exception.Message)"
    }
  } else {
    Write-Warn "Frontend Staging respondio HTTP $($webRes.StatusCode)"
  }
} catch {
  $code = $null
  if ($_.Exception.Response) {
    $code = [int]$_.Exception.Response.StatusCode
  }
  if ($code -eq 401 -or $code -eq 403) {
    Write-Warn "Frontend Staging protegido por Vercel Authentication (HTTP $code). Inicia sesion en Vercel o ajusta Deployment Protection solo para Preview si necesitas acceso publico de pruebas."
  } else {
    Write-Fail "Frontend Staging inaccesible en $WebStagingUrl : $($_.Exception.Message)"
  }
}

Write-Host ""
Write-Host "=== Resultado verify-staging ===" -ForegroundColor Cyan
Write-Host "Fallos: $script:Failures | Advertencias: $script:Warnings"
if ($script:Failures -gt 0) {
  exit 1
}
exit 0
