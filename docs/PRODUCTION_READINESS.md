# SAC — Auditoría de Seguridad, Operación y Preparación para Staging/Producción (Etapas 10–11)

Este documento consolida la arquitectura final de seguridad, el estado real de PostgreSQL RLS, Web Push, correo transaccional, observabilidad, respaldos cifrados, entorno de Staging, resultados de pruebas verificados, riesgos conocidos y procedimientos de despliegue y reversión para **SAC (Sistema de Acceso y Control Residencial)**.

---

## 1. Arquitectura Final

- **Monorepo (`pnpm@10.6.5`, Node `>=22`):**
  - `apps/web`: Vue 3 Composition API, TypeScript, Vite 6, Pinia, Vue Router, PrimeVue 4, Tailwind CSS 4 y Vite PWA (Service Worker único `dist/sw.js` + `/push-sw-handlers.js`).
  - `apps/api`: NestJS 11, TypeScript, Prisma 6, Socket.IO (`/realtime`), Argon2id, JWT + Refresh Token Rotation + CSRF + ThrottlerGuard.
  - `packages/shared-types`: contratos DTO, roles y permisos RBAC compartidos.
- **Base de datos:** Neon PostgreSQL 18 (`neondb`, AWS `us-east-2`). Todas las migraciones y pruebas de desarrollo se ejecutan exclusivamente en `development` (o rama hija `staging`). **`production` permanece intacta.**
- **Despliegue actual:** Frontend en **Vercel** (`apps/web/vercel.json`) y Backend en **Railway** (`railway.json` + `apps/api/Dockerfile`).

---

## 2. Estado de PostgreSQL RLS en Runtime y Módulos Integrados

SAC aplica **defensa en profundidad en 3 capas**:
1. **Capa HTTP/Guards globales:** `ThrottlerGuard` → `JwtAuthGuard` → `CsrfGuard` → `TenantContextGuard` → `PermissionsGuard` + `TenantPolicyService`. El backend nunca confía en `residentialId` o `propertyId` enviados por el cliente.
2. **Integridad referencial compuesta:** claves foráneas compuestas con `residential_id` en PostgreSQL.
3. **Capa PostgreSQL RLS en Runtime (`20261211131000_enable_rls_and_runtime_role`):**
   - Rol `sac_app_runtime` con `NOLOGIN NOBYPASSRLS NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT` y sin permisos sobre `_prisma_migrations`.
   - RLS habilitado (`ENABLE ROW LEVEL SECURITY`) con políticas `FOR ALL` (`USING` + `WITH CHECK`) en las **17 tablas con ámbito de residencial**:
     `residential_members`, `member_roles`, `properties`, `property_residents`, `authorized_contacts`, `vehicles`, `visitors`, `invitations`, `invitation_tokens`, `invitation_vehicles`, `invitation_events`, `access_points`, `access_devices`, `access_events`, `notifications`, `push_subscriptions` y `audit_logs`.
   - Activación transaccional en `PrismaService.runWithTenantContext()`:
     - `SET LOCAL ROLE "sac_app_runtime"`
     - `SELECT set_config('app.current_residential_id', $1, true), set_config('app.is_platform_admin', $2, true)`
   - **Cero fuga de contexto en Neon PgBouncer:** `SET LOCAL` y `set_config(..., true)` se revierten automáticamente al hacer `COMMIT` o `ROLLBACK`.

### Módulos integrados con `PrismaService.runWithTenantContext()`

| Módulo / Archivo | Operaciones bajo RLS (`isPlatformAdmin: false` en ámbito residencial) | Excepciones globales auditadas (`isPlatformAdmin: true`) |
| :--- | :--- | :--- |
| **Dashboard** (`dashboard.service.ts`) | `getSummary` con residencial activo | `getSummary` en vista global `SUPERADMIN` (`dashboard_platform_summary`) |
| **Viviendas** (`properties.service.ts`) | `create`, `findAll`, `findOne`, `update`, `toggleStatus`, `softDelete` | Ninguna |
| **Residentes** (`residents.service.ts`) | `create`, `findAll`, `findByProperty`, `update`, `toggleStatus`, `remove` | Ninguna |
| **Contactos autorizados** (`authorized-contacts.service.ts`) | `create`, `findAll`, `findOne`, `update`, `toggleStatus`, `softDelete` | Ninguna |
| **Vehículos** (`vehicles.service.ts`) | `create`, `findAll`, `findByProperty`, `findOne`, `update`, `toggleStatus`, `softDelete` | Ninguna |
| **Visitantes** (`visitors.service.ts`) | `create`, `findAll`, `findOne`, `update`, `toggleStatus`, `softDelete` | Ninguna |
| **Invitaciones QR** (`invitations.service.ts`) | `create`, `findAll`, `findOne`, `getQrMetadata`, `revoke`, `regenerateQr`, `validateQr` (`validateAndOptionallyConsumeInTx` hereda la transacción RLS) | Ninguna |
| **Control de acceso** (`access-control.service.ts`) | `listAccessPoints`, `initializeDefaultAccessPoint`, `registerQrEntry`, `registerExit`, `registerManualEntry`, `listVisitorsInside`, `listResidentAccessHistory`, `getGuardSummary`, `listEvents`, `findOneEvent` | `getAdminSummary`, `listAdminEvents`, `findOneEvent` cuando `SUPERADMIN` opera en vista global (`residentialId = null`) |
| **Puntos y dispositivos** (`access-infrastructure.service.ts`) | CRUD completo, reasignación, baja lógica y listado de puntos y dispositivos | Ninguna |
| **Notificaciones** (`notifications.service.ts`) | `listForUser`, `getUnreadCount`, `markAsRead`, `markAllAsRead` (`createForAccessEventInTx` hereda la transacción atómica RLS de `AccessControlService`) | Ninguna |
| **Web Push** (`web-push.service.ts`) | `registerSubscription`, `listUserSubscriptions`, `revokeSubscription`, `revokeByEndpoint`, `dispatchNotification` | `revokeAllForUser` (`push_revoke_all_user_sessions`) y `purgeRevokedSubscriptions` (`push_purge_revoked_subscriptions`) |
| **Tiempo real WS** (`access-events.gateway.ts`) | `resolveAuthorizedRooms` (`propertyResident.findMany`) | Verificación de `refresh_sessions` (tabla global de sesión) |
| **Membresías** (`memberships.service.ts`) | `findAll`, `upsertMembership`, `update`, `deactivate` | Ninguna |
| **Usuarios** (`users.service.ts`) | `findAll`, `findOne` (con residencial activo) | Vista global `SUPERADMIN` (`users_list_platform_scope`, `users_find_one_platform_scope`) y verificación interna de membresías multi-tenant antes de desactivar cuenta global (`check_cross_tenant_user_memberships_before_global_toggle`) |
| **Residenciales** (`residentials.service.ts`) | Tabla `residentials` es catálogo global protegido por `TenantPolicyService` | `create` con `initialAdmin` (`residential_create_with_initial_admin`) |
| **Auditoría** (`audit.service.ts`) | `log` con `residentialId` usa contexto de residencial | Eventos globales sin residencial (`audit_global_*`, p. ej. `AUTH_LOGIN_SUCCESS`) |

### Excepciones documentadas fuera de `runWithTenantContext()`
- **`AuthService` y `JwtAuthGuard`**: operan sobre tablas globales de identidad y sesión (`users`, `refresh_sessions`, `password_reset_tokens`, `platform_admins`, `roles`, `permissions`, `role_permissions`) y resuelven las membresías iniciales del usuario antes de fijar el `activeResidentialId` de la sesión.
- **`RolesController`**: consulta el catálogo global inmutable `roles` / `permissions`.
- **`HealthController`**: ejecuta únicamente `SELECT 1` en `/health/ready`.

---

## 3. Estado de Web Push y Matriz de Validación Física

### Validaciones confirmadas en código y pruebas automatizadas (transporte controlado)
- Generación de claves VAPID mediante `pnpm --filter @sac/api vapid:generate`; clave privada solo en variables de entorno, nunca expuesta en API ni frontend.
- Soporte multi-dispositivo por usuario (`push_subscriptions` con `UNIQUE(endpoint)` y manejo `409 Conflict` ante colisiones incluso cross-tenant).
- Revocación al cerrar sesión individual (`auth.store.ts` ejecuta `pushService.unsubscribeCurrentDevice()` antes de `authService.logout()`) y revocación global en `POST /api/v1/auth/logout-all` (esperada de forma síncrona mediante `await sessionRevocation.notifyUserSessionsRevoked()`).
- Revocación automática ante endpoints expirados HTTP `404`/`410`, reintento acotado y aislamiento de errores `500`/red (nunca revierten un `access_event` ya confirmado).
- Aislamiento multi-tenant y por usuario reforzado por PostgreSQL RLS en `WebPushService.dispatchNotification()`.
- **Service Worker único** (`dist/sw.js` generado por Vite PWA con `importScripts: ['/push-sw-handlers.js']`, sin registros duplicados) y solicitud voluntaria de permiso desde `PushNotificationsCard.vue`.

### Matriz de pruebas físicas pendientes en dispositivos reales (Staging HTTPS)

> **Importante:** Las pruebas automatizadas E2E validan el flujo completo usando un proveedor controlado. **La entrega real a navegadores físicos sigue pendiente de firma manual sobre Staging HTTPS con claves VAPID reales.**

| Plataforma | Requisitos y pasos de prueba física | Estado actual |
| :--- | :--- | :--- |
| **Chrome Android** | Abrir URL HTTPS Staging → instalar PWA → iniciar sesión `RESIDENT` → activar Push en `Mi perfil` → bloquear pantalla → registrar entrada desde `GUARD`. Verificar alerta nativa con icono PNG `pwa-192x192.png` y apertura de `/my-access-history`. | **Pendiente de prueba física** |
| **Chrome Escritorio** | Iniciar sesión `RESIDENT` en HTTPS → activar Push → minimizar/cerrar pestaña → disparar entrada/salida desde `GUARD`. Verificar notificación nativa sin PII sensible ni tokens QR y revocación al hacer logout. | **Pendiente de prueba física** |
| **Edge Escritorio** | Repetir flujo completo en Microsoft Edge (Windows/macOS) verificando registro de endpoint WNS/FCM, recepción en segundo plano y desactivación voluntaria. | **Pendiente de prueba física** |
| **Safari iOS (PWA instalada)** | Safari iOS 16.4+ → Compartir → **Agregar a pantalla de inicio** → abrir **desde Home Screen** → iniciar sesión `RESIDENT` → activar Push (`web.push.apple.com`) → verificar entrega en pantalla bloqueada. | **Pendiente de prueba física** |
| **Firefox (Escritorio / Android)** | Iniciar sesión `RESIDENT` → activar Push (`updates.push.services.mozilla.com`) → verificar entrega y confirmar que tras revocar el dispositivo no llegan nuevas alertas. | **Pendiente de prueba física** |

---

## 4. Estado del Correo Transaccional (`EmailService`)

- **`ConsoleEmailProvider` (`EMAIL_PROVIDER=console`):** activo por defecto en desarrollo/pruebas; no envía correos reales y nunca registra tokens ni URLs sensibles.
- **`ResendEmailProvider` (`EMAIL_PROVIDER=resend`):** implementado con `fetch` nativo de Node 22, reintentos con backoff (hasta 3 intentos ante `5xx`/`429`/red, sin reintento en `4xx`), plantillas HTML con escape anti-XSS y texto plano para:
  - Recuperación de contraseña (`sendPasswordResetEmail`, token de un solo uso con expiración de 30 min, anti-enumeración y selección del primer origen válido de `APP_URL`).
  - Confirmación de correo (`sendEmailConfirmationEmail`, listo para flujos de verificación).
- **Variables requeridas:** `EMAIL_PROVIDER`, `EMAIL_FROM`, `RESEND_API_KEY`.
- **Pendiente externo:** alta de dominio verificado (SPF/DKIM) y carga de `RESEND_API_KEY` real en Staging/Producción.

---

## 5. Observabilidad, Monitoreo y Respaldos Cifrados

### Endpoints y trazabilidad verificados
- `GET /api/v1/health` (público — **Liveness**): respuesta rápida para Railway `healthcheckPath`.
- `GET /api/v1/health/ready` (público — **Readiness**): valida PostgreSQL con `SELECT 1`, devuelve `200` + `dbLatencyMs` o `503` si falla.
- `GET /api/v1/health/metrics` (exclusivo **`SUPERADMIN`**, protegido por `@PlatformAdminOnly()`): expone uptime, conteos 2xx/3xx/4xx/5xx, latencia promedio/máxima, memoria RSS/Heap y rutas más frecuentes con UUIDs sanitizados.
- **Correlation ID (`X-Request-Id`):** generado/propagado por `CorrelationIdMiddleware`, devuelto en cabeceras HTTP, expuesto por CORS e incluido en `LoggingInterceptor` y `AllExceptionsFilter`. Query strings, cookies, tokens JWT/QR, contraseñas y claves VAPID/Resend nunca se escriben en logs.

### Configuración de monitor externo y alertas críticas
- Configurar monitor externo (UptimeRobot, BetterStack o Checkly) contra `GET https://<api>/api/v1/health/ready`:
  - **Intervalo:** cada 60 segundos, timeout 10s, validación de código `200` y texto `"database":"up"`.
  - **Alerta P1 (Crítica — SMS/Telegram/PagerDuty):** 2 fallos consecutivos (>120s) de `/health/ready`, o tasa de HTTP `5xx` > 2% durante 5 minutos en logs de Railway.
  - **Alerta P2 (Preventiva — Email/Slack):** `dbLatencyMs` > 800 ms sostenido, fallos repetidos `transactional_email_attempt_failed` o memoria RSS > 80% del contenedor.

### Procedimiento de respaldo cifrado (`pg_dump`) y restauración verificada (`pg_restore`)
- **Frecuencia recomendada:**
  - Neon PITR continuo (retención automática según plan).
  - Respaldo lógico cifrado **diario a las 03:00 UTC** y **siempre antes de cada migración**.
- **Política de retención inicial:** 7 respaldos diarios + 4 semanales + 3 mensuales en almacenamiento cifrado privado (ej. S3/R2 con acceso restringido). `access_events` y `audit_logs` se conservan sin borrado físico por al menos 12–24 meses; suscripciones Push revocadas se purgan >30 días con `WebPushService.purgeRevokedSubscriptions(30)`.
- **Respaldo lógico cifrado (usar `DIRECT_URL`, nunca `-pooler`):**
  ```bash
  STAMP=$(date -u +%Y%m%d_%H%M)
  pg_dump --format=custom --no-owner --no-privileges "$DIRECT_URL" \
    | openssl enc -aes-256-cbc -salt -pbkdf2 -iter 200000 -pass env:BACKUP_ENCRYPTION_KEY \
    -out "sac_backup_${STAMP}.dump.enc"
  ```
- **Restauración de prueba en rama temporal de Neon (sin tocar `production`):**
  1. Crear una rama temporal `restore-check-YYYYMMDD` en consola Neon.
  2. Descifrar y restaurar sobre `TEMP_BRANCH_DIRECT_URL`:
     ```bash
     openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -pass env:BACKUP_ENCRYPTION_KEY \
       -in "sac_backup_${STAMP}.dump.enc" \
       | pg_restore --clean --if-exists --no-owner --no-privileges --dbname="$TEMP_BRANCH_DIRECT_URL"
     ```
  3. Verificar `prisma migrate status`, conteo de tablas críticas y políticas RLS (`SELECT count(*) FROM pg_policies WHERE schemaname='public';` = 17).
  4. Eliminar la rama temporal al concluir la validación.

---

## 6. Configuración de Entorno STAGING

Ver guía paso a paso completa en [STAGING_GUIDE.md](./STAGING_GUIDE.md):
- Base de datos: rama `staging` creada exclusivamente desde **Neon `development`** (nunca `production`).
- Secretos completamente independientes (`JWT_SECRET`, `JWT_REFRESH_SECRET`, `VAPID_*`, `RESEND_API_KEY`).
- URLs HTTPS dedicadas, `COOKIE_SECURE=true`, `COOKIE_SAME_SITE=none` para dominios separados Vercel ↔ Railway, y cero datos personales reales.

---

## 7. Evaluación de Escalabilidad (Cuándo activar Redis / Outbox / BullMQ)

Se mantiene la arquitectura liviana actual (instancia única Railway) sin añadir Redis ni BullMQ de forma prematura:
- **`@socket.io/redis-adapter`**: obligatorio al escalar Railway a **≥ 2 réplicas**.
- **Transactional Outbox (`outbox_events`)**: activar si se exige entrega garantizada ante reinicios entre commit y Push/Email o nuevos consumidores asíncronos.
- **BullMQ**: activar al superar ~500 notificaciones/correos por minuto o incorporar reportes pesados en segundo plano.

---

## 8. Resultados Exactos de Pruebas (Regresión Etapa 11)

- **Build completo del monorepo (`pnpm --dir SAC build`):** **EXITOSO** (`@sac/shared-types`, `@sac/api` y `@sac/web`; chunk inicial `20.77 kB` / `7.11 kB` gzip, chunk mayor `412.25 kB`, **0 advertencias >500 kB**, SW único `dist/sw.js` con 56 entradas precargadas).
- **Backend Unitarias e Integración (`pnpm --dir SAC test:api`):** **21/21 suites PASSED — 105/105 pruebas PASSED**.
- **Frontend (`pnpm --dir SAC test:web`):** **14/14 archivos PASSED — 30/30 pruebas PASSED** (incluye revocación Push al cerrar sesión en `auth.store.spec.ts`).
- **Backend E2E reales contra Neon `development` con PostgreSQL RLS (`sac_app_runtime`) activo en todos los servicios:** **10/10 suites PASSED — 38/38 pruebas PASSED**:
  - `test/rls-runtime.e2e-spec.ts` (**6/6**): rol `sac_app_runtime` (`NOBYPASSRLS`), aislamiento SQL y Prisma ORM, bloqueo `INSERT`/`UPDATE` cross-tenant, cero fuga de contexto en pool, excepción controlada `SUPERADMIN`, rechazo sin contexto residencial, y aislamiento RLS de `notifications` y `push_subscriptions`.
  - `test/observability-health.e2e-spec.ts` (**3/3**): `/health`, `/health/ready`, `X-Request-Id`, bloqueo `401` con `correlationId` en `/health/metrics`.
  - `test/auth-multitenancy.e2e-spec.ts`, `test/web-push.e2e-spec.ts`, `test/access-control.e2e-spec.ts`, `test/visitors-invitations.e2e-spec.ts`, `test/realtime-notifications.e2e-spec.ts`, `test/vehicles.e2e-spec.ts`, `test/access-infrastructure.e2e-spec.ts`, `test/residential-management.e2e-spec.ts`: **todas PASSED**.
- **Migraciones Neon `development`:** `9 migrations found`, `Database schema is up to date!`. Limpieza verificada (`moradoadrian@gmail.com` único usuario residual).

---

## 9. Variables de Entorno, Despliegue y Procedimiento de Reversión

### Variables requeridas
- **Railway (Backend):** `NODE_ENV`, `PORT`, `DATABASE_URL`, `DIRECT_URL`, `JWT_SECRET`, `JWT_REFRESH_SECRET`, `JWT_ACCESS_EXPIRES_IN`, `JWT_REFRESH_EXPIRES_IN`, `APP_URL`, `COOKIE_SECURE`, `COOKIE_SAME_SITE`, `RLS_RUNTIME_ROLE`, `RLS_ENFORCE_ROLE`, `EMAIL_PROVIDER`, `EMAIL_FROM`, `RESEND_API_KEY`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`.
- **Vercel (Frontend):** `VITE_API_URL`.

### Procedimiento de despliegue y reversión segura
1. **Despliegue:** respaldo cifrado previo → `prisma migrate deploy` (migraciones aditivas) → deploy Railway → validar `GET /api/v1/health/ready` (`200`) → deploy Vercel → validar PWA (`/manifest.webmanifest`, `/sw.js`, `/pwa-192x192.png`) y flujos críticos.
2. **Reversión (Rollback):**
   - **Frontend (Vercel):** promover instantáneamente el deployment anterior desde el historial de Vercel (sin pérdida de datos).
   - **Backend (Railway):** hacer rollback al deployment anterior de imagen Docker en Railway; gracias a que todas las migraciones son estrictamente aditivas (no eliminan columnas ni tablas), el release anterior sigue siendo compatible con el esquema.
   - **Base de datos (solo incidente grave):** restaurar desde Neon PITR o respaldo cifrado en una rama nueva, validar integridad y conmutar `DATABASE_URL` únicamente tras verificación.

---

## 10. Pendientes Externos y Riesgos Conocidos

1. **Validación física de Web Push pendiente:** requiere desplegar claves VAPID reales en Staging HTTPS y completar la matriz en Chrome Android, Chrome/Edge escritorio, Safari iOS (PWA instalada) y Firefox.
2. **Credenciales y dominio de Resend pendientes:** configurar `RESEND_API_KEY`, `EMAIL_FROM` y registros DNS (SPF/DKIM) en Staging/Producción.
3. **Monitor externo y cron de respaldo cifrado pendientes de alta en infraestructura externa:** dar de alta UptimeRobot/BetterStack sobre `/api/v1/health/ready` y programar `pg_dump` cifrado + simulacro de `pg_restore`.
4. **Entorno Staging pendiente de aprovisionamiento manual en Neon/Railway/Vercel:** seguir [STAGING_GUIDE.md](./STAGING_GUIDE.md) sin modificar los servicios actuales.
5. **Escalado horizontal futuro:** si Railway pasa a ≥2 réplicas, activar `@socket.io/redis-adapter`.
