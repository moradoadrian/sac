# SAC — Guía de Endurecimiento, Operación y Preparación para Producción (Etapa 10)

Este documento reúne los procedimientos operativos, criterios de escalabilidad, validación real de Web Push, respaldos y configuración de entorno para operar SAC sobre **Vercel (Frontend)**, **Railway (Backend)** y **Neon PostgreSQL 18**.

---

## 1. Aislamiento Multi-Tenant y PostgreSQL RLS en Runtime

SAC implementa **defensa en profundidad en 3 capas**:
1. **Capa HTTP/Guards**: `JwtAuthGuard` → `CsrfGuard` → `TenantContextGuard` → `PermissionsGuard` + `TenantPolicyService`. Nunca se confía en `residentialId` enviado por el cliente.
2. **Integridad referencial compuesta**: claves foráneas compuestas con `residential_id` en Prisma/PostgreSQL impiden asociaciones cruzadas entre residenciales.
3. **Capa PostgreSQL RLS en Runtime** (`20261211131000_enable_rls_and_runtime_role`):
   - Rol dedicado `sac_app_runtime` con atributos `NOLOGIN NOBYPASSRLS NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT`.
   - RLS habilitado (`ENABLE ROW LEVEL SECURITY`) con políticas `FOR ALL` (`USING` + `WITH CHECK`) en las **17 tablas con ámbito de residencial**:
     `residential_members`, `member_roles`, `properties`, `property_residents`, `authorized_contacts`, `vehicles`, `visitors`, `invitations`, `invitation_tokens`, `invitation_vehicles`, `invitation_events`, `access_points`, `access_devices`, `access_events`, `notifications`, `push_subscriptions` y `audit_logs`.
   - Activación transaccional mediante `PrismaService.runWithTenantContext()`:
     - `SET LOCAL ROLE "sac_app_runtime"`
     - `SELECT set_config('app.current_residential_id', $1, true)`
     - `SELECT set_config('app.is_platform_admin', $2, true)`
   - **Cero fuga de contexto en Neon PgBouncer**: `SET LOCAL` y `set_config(..., true)` se revierten automáticamente al finalizar la transacción (`COMMIT` o `ROLLBACK`).
   - **Excepciones de `SUPERADMIN`**: únicamente cuando `isPlatformAdmin: true`; toda operación global sin `residentialId` emite un evento estructurado `rls_platform_admin_bypass` con `actorUserId` y `reason`.

---

## 2. Correo Transaccional (`EmailService`)

- Abstracción desacoplada por proveedor (`EmailProvider`):
  - `EMAIL_PROVIDER=console` (predeterminado en desarrollo/pruebas): modo simulado (`console-dev`), **no envía correos reales** y nunca registra tokens ni URLs de recuperación en logs.
  - `EMAIL_PROVIDER=resend` (producción): integra la API HTTPS de Resend usando `fetch` nativo de Node 22 con reintentos con backoff ante errores transitorios `5xx`/`429`/red y fallo inmediato ante `4xx`.
- Plantillas HTML (con escape contra XSS) y texto plano para:
  - Recuperación de contraseña (`sendPasswordResetEmail`), usando tokens de un solo uso con expiración de 30 minutos y respuesta neutra contra enumeración de usuarios.
  - Confirmación de correo (`sendEmailConfirmationEmail`), lista para flujos de verificación.
- `AuthService.forgotPassword` toma siempre el primer origen configurado en `APP_URL` para construir el enlace de restablecimiento (compatible con listas separadas por coma en `APP_URL`).

---

## 3. Procedimiento de Validación Real de Web Push (Dispositivos Físicos)

> **Estado actual:** La entrega mediante proveedor controlado y la revocación ante HTTP `404/410` están verificadas en E2E. **La entrega real a navegadores físicos debe validarse manualmente sobre el despliegue HTTPS en Vercel + Railway antes del lanzamiento comercial.**

### Requisitos previos en el despliegue HTTPS
1. Backend en Railway con variables reales configuradas:
   - `VAPID_PUBLIC_KEY` (generada con `pnpm --filter @sac/api vapid:generate`)
   - `VAPID_PRIVATE_KEY` (solo en Railway, nunca en Git ni frontend)
   - `VAPID_SUBJECT=mailto:soporte@tu-dominio.com`
   - `APP_URL=https://<tu-frontend-vercel>`
   - `COOKIE_SECURE=true` y `COOKIE_SAME_SITE=none` (cuando frontend Vercel y API Railway están en dominios distintos).
2. Frontend en Vercel sirviendo HTTPS con:
   - `/manifest.webmanifest` válido con iconos PNG `pwa-192x192.png` y `pwa-512x512.png`.
   - `/sw.js` único generado por Vite PWA que importa `/push-sw-handlers.js`.
   - `/apple-touch-icon.png` (180x180) y meta tags iOS en `index.html`.
3. Verificar en DevTools → Application → Service Workers que exista **un único Service Worker activo** en scope `/`.

### Matriz de validación por plataforma

| Plataforma | Pasos obligatorios | Criterio de verificación |
| :--- | :--- | :--- |
| **Chrome / Edge (Escritorio)** | 1. Iniciar sesión como `RESIDENT`.<br>2. Ir a `Mi perfil` → activar Web Push.<br>3. Aceptar permiso del navegador.<br>4. Desde otra sesión `GUARD`, registrar una entrada QR/manual para la vivienda del residente.<br>5. Probar con la pestaña en segundo plano y luego cerrada. | Notificación nativa con icono PNG `pwa-192x192.png`, título/cuerpo sin tokens QR ni PII sensible; al pulsar abre `/my-access-history`. |
| **Chrome (Android)** | 1. Abrir SAC en Chrome Android.<br>2. Instalar PWA ("Agregar a pantalla principal").<br>3. Abrir PWA instalada, iniciar sesión como `RESIDENT` y activar Web Push.<br>4. Bloquear pantalla o cerrar app y disparar una entrada/salida desde `GUARD`. | Alerta visible en barra de notificaciones Android con icono monocromo/badge correcto y navegación profunda a `/my-access-history`. |
| **Safari (iOS 16.4+)** | 1. Abrir SAC en Safari iOS.<br>2. Compartir → **Agregar a pantalla de inicio** (requisito obligatorio de Apple).<br>3. Abrir **desde el icono instalado en Home Screen** (nunca desde pestaña Safari).<br>4. Iniciar sesión como `RESIDENT` y activar Web Push.<br>5. Disparar entrada/salida desde `GUARD`. | Apple solicita permiso Push, la suscripción registra `endpointHost` de Apple (`web.push.apple.com`), y el dispositivo recibe la notificación en pantalla bloqueada. |
| **Firefox (Escritorio / Android)** | 1. Iniciar sesión como `RESIDENT` y activar Web Push.<br>2. Verificar en `GET /api/v1/notifications/push/subscriptions` que `endpointHost` apunta a Mozilla (`updates.push.services.mozilla.com`).<br>3. Disparar entrada/salida y luego desactivar/revocar desde `Mi perfil`. | Entrega recibida correctamente; tras revocar, una nueva entrada ya no dispara Push a ese navegador. |

---

## 4. Observabilidad, Health Checks, Respaldos y Retención

### Endpoints de salud y monitoreo
- `GET /api/v1/health` (público — **Liveness**): confirma que el proceso NestJS responde. Usado por `railway.json` (`healthcheckPath`).
- `GET /api/v1/health/ready` (público — **Readiness**): ejecuta `SELECT 1` sobre PostgreSQL y devuelve `200 OK` con `dbLatencyMs`, o `503 Service Unavailable` si la base de datos no está accesible.
- `GET /api/v1/health/metrics` (autenticado, exclusivo **`SUPERADMIN`**): devuelve snapshot operativo (uptime, conteos 2xx/3xx/4xx/5xx, latencia promedio/máxima, memoria RSS/Heap y rutas más frecuentes con UUIDs sanitizados).

### Logs estructurados y Correlation ID
- Cada petición HTTP recibe o propaga `X-Request-Id` (`CorrelationIdMiddleware`), devuelto al cliente en la cabecera `X-Request-Id` e incluido en:
  - Logs JSON de `LoggingInterceptor` (`event: http_request`, `correlationId`, `method`, `path` sin query string, `statusCode`, `durationMs`, `userId`, `residentialId`).
  - Logs de error y respuestas JSON de `AllExceptionsFilter` (`correlationId` para soporte).
- **Política estricta de redacción:** nunca se registran `Authorization`, cookies, JWT, refresh tokens, tokens QR originales, hashes, `VAPID_PRIVATE_KEY`, `RESEND_API_KEY`, query strings ni contraseñas.

### Procedimiento de respaldo y restauración (Neon PostgreSQL)
1. **Respaldos continuos (PITR / Branching de Neon):**
   - Neon mantiene historial de cambios (Point-In-Time Restore según plan).
   - Para pruebas de restauración sin afectar producción: crear una rama temporal desde `production` en un timestamp previo en consola Neon, validar datos e integridad y eliminar la rama temporal al concluir.
2. **Respaldo lógico programado (`pg_dump`):**
   - Ejecutar semanalmente (y antes de cada migración mayor) contra `DIRECT_URL` (conexión directa sin pooler):
     ```bash
     pg_dump --format=custom --no-owner --no-privileges "$DIRECT_URL" -f "sac_backup_$(date +%Y%m%d_%H%M).dump"
     ```
   - Cifrar el archivo de respaldo en reposo (ej. KMS/S3 privado con retención mínima de 30 días).
3. **Restauración verificada (`pg_restore`):**
   - Restaurar siempre primero en una rama nueva de prueba en Neon:
     ```bash
     pg_restore --clean --if-exists --no-owner --no-privileges --dbname="$TARGET_DIRECT_URL" sac_backup.dump
     ```
   - Verificar `prisma migrate status`, políticas RLS (`pg_policies`) y conteo de tablas críticas (`users`, `residentials`, `access_events`, `audit_logs`).

### Retención y alertas críticas recomendadas
- **Retención sugerida:**
  - `access_events` y `audit_logs`: conservar mínimo **12–24 meses** (inmutables, sin borrado físico).
  - `notifications`: purga/archivado opcional a los **90–180 días** (solo leídas).
  - `push_subscriptions` revocadas (`revoked_at IS NOT NULL`): limpiar periódicamente con `WebPushService.purgeRevokedSubscriptions(30)`.
  - `refresh_sessions` expiradas/revocadas y `password_reset_tokens` usados: purga segura >30 días.
- **Alertas mínimas en Railway / monitoreo externo (UptimeRobot / BetterStack / Grafana):**
  - `GET /api/v1/health/ready` ≠ `200` durante >60s → alerta crítica P1.
  - Tasa de HTTP `5xx` > 2% en ventana de 5 min → alerta P1.
  - P95 / latencia promedio en `/api/v1/access-control/entry/qr` > 1000 ms → alerta P2.
  - Fallos consecutivos de `transactional_email_attempt_failed` → alerta P2.
  - Memoria RSS > 80% del límite del contenedor Railway → alerta P2.

---

## 5. Evaluación Honesta de Escalabilidad (Cuándo activar Redis / Outbox / BullMQ)

**Decisión arquitectónica actual:** **NO incorporar Redis ni BullMQ todavía.** En un despliegue de instancia única en Railway con tráfico inicial/medio (decenas de residenciales), agregar Redis y workers externos introduce complejidad operativa, costo y nuevos puntos de fallo sin beneficio inmediato.

| Componente | Estado actual | Umbral real para activarlo |
| :--- | :--- | :--- |
| **`@socket.io/redis-adapter`** | No requerido (1 réplica Railway) | **Obligatorio** en el momento en que Railway escale a **≥ 2 réplicas horizontales** del backend; sin Redis Adapter, un evento emitido en la réplica A no llegará a sockets conectados a la réplica B. |
| **Tabla `outbox_events` (Transactional Outbox)** | Persistencia `Notification` ya es atómica con `access_events`; emisión WS/Push es post-commit | Activar cuando se requiera **entrega garantizada (at-least-once)** ante reinicios de contenedor entre el `COMMIT` y el envío Push/Email, o al integrar múltiples consumidores externos (webhooks, BI). |
| **BullMQ (colas con reintentos persistentes)** | Reintentos acotados en memoria (Web Push 2 intentos; Email 3 intentos) | Activar cuando el volumen supere ~500 notificaciones Push/correos por minuto, al introducir reportes pesados/exportaciones asíncronas o al requerir dead-letter queues (DLQ) con inspección manual. |
| **Idempotencia de trabajos** | Garantizada por restricciones `UNIQUE` en PostgreSQL (`notifications(access_event_id, user_id, type)`, `push_subscriptions(endpoint)`) | Al migrar a Outbox/BullMQ, usar `jobId = <eventType>:<entityId>:<recipientId>` respaldado por las mismas restricciones `UNIQUE`. |
| **Limpieza de suscripciones expiradas** | Revocación automática ante HTTP 404/410 + método `WebPushService.purgeRevokedSubscriptions(30)` listo | Conectar a un Railway Cron Job semanal (`0 4 * * 0`) cuando la tabla supere ~50k registros históricos. |

---

## 6. Matriz de Variables de Entorno y Procedimiento de Despliegue

### Backend (Railway)
- **Obligatorias:** `NODE_ENV=production`, `PORT` (inyectado por Railway), `DATABASE_URL` (Neon pooled), `DIRECT_URL` (Neon direct para migraciones), `JWT_SECRET` (≥64 chars), `JWT_REFRESH_SECRET` (≥64 chars), `APP_URL` (URL HTTPS de Vercel, sin slash final).
- **Cookies cross-site (Vercel ↔ Railway):** `COOKIE_SECURE=true`, `COOKIE_SAME_SITE=none` (o `lax` si ambos comparten el mismo dominio raíz, p. ej. `app.midominio.com` y `api.midominio.com`).
- **Correo transaccional:** `EMAIL_PROVIDER=resend`, `EMAIL_FROM=SAC <no-reply@tu-dominio.com>`, `RESEND_API_KEY` (secreto).
- **Web Push:** `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` (secreto), `VAPID_SUBJECT=mailto:soporte@tu-dominio.com`.
- **RLS Runtime:** `RLS_RUNTIME_ROLE=sac_app_runtime` (default), `RLS_ENFORCE_ROLE=true` (default).

### Frontend (Vercel)
- **Root Directory:** `apps/web`
- **Install Command:** `pnpm install --frozen-lockfile --filter @sac/web...`
- **Build Command:** `pnpm --filter @sac/shared-types build && pnpm --filter @sac/web build`
- **Output Directory:** `dist`
- **Variable requerida:** `VITE_API_URL=https://<tu-api-railway>/api/v1`

### Orden seguro de despliegue a producción (cuando se apruebe el paso a Neon `production`)
1. Crear respaldo/snapshot de Neon `production`.
2. Ejecutar migraciones versionadas exclusivamente con `prisma migrate deploy` apuntando a `production`.
3. Ejecutar seed idempotente de roles y permisos RBAC (`prisma:seed`) sin credenciales débiles.
4. Verificar `GET /api/v1/health/ready` (`200 OK`, `database: "up"`).
5. Desplegar frontend en Vercel y verificar carga de `/manifest.webmanifest`, `/sw.js` y `/pwa-192x192.png`.
6. Ejecutar bootstrap del primer `SUPERADMIN` y validar inicio de sesión, CSRF, aislamiento de tenant y Web Push en dispositivos físicos.
