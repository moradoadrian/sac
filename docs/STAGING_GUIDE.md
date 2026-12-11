# SAC — Guía de Preparación y Despliegue de Entorno STAGING

Esta guía define cómo levantar un entorno **STAGING independiente** para validar SAC (RLS, Web Push físico, correo transaccional Resend, PWA instalable y flujos de caseta/residente) con datos ficticios antes de abrir el sistema a residenciales reales.

> **Regla crítica:** Staging debe operar exclusivamente sobre una rama derivada de **Neon `development`** (por ejemplo `staging`), con secretos propios e independientes. **Nunca conectar ni modificar Neon `production`, ni reutilizar secretos de producción.**

---

## 1. Arquitectura de Separación por Ambiente

| Componente | Desarrollo local | Staging (Piloto técnico) | Producción (Futuro) |
| :--- | :--- | :--- | :--- |
| **Base de datos Neon** | Rama `development` | Rama `staging` (creada desde `development`) | Rama `production` (intacta) |
| **Backend Railway** | Local (`localhost:3000`) | Servicio independiente `sac-api-staging` (rama Git `staging` o PR) | Servicio `sac-api-production` |
| **Frontend Vercel** | Local (`localhost:5173`) | Proyecto/Environment Preview `sac-web-staging` (URL HTTPS propia) | Proyecto producción |
| **Correo (`EMAIL_PROVIDER`)** | `console` (simulado) | `resend` (dominio/sandbox de pruebas) | `resend` (dominio verificado SPF/DKIM) |
| **Web Push VAPID** | Opcional | Par de claves VAPID exclusivo de Staging | Par de claves VAPID exclusivo de Producción |
| **Datos** | Datos sintéticos de pruebas | Datos sintéticos de pruebas (sin PII real) | Residentes reales |

---

## 2. Paso 1 — Crear Rama Aislada en Neon (Desde `development`)

1. En la consola de **Neon** (proyecto `SAC`, región `AWS us-east-2`):
   - Seleccionar la rama **`development`** como origen (**nunca `production`**).
   - Crear una rama hija llamada `staging`.
2. Obtener las dos cadenas de conexión de la rama `staging` (sin guardarlas en Git):
   - **`DATABASE_URL`**: conexión **pooled** (`-pooler...neon.tech/neondb?sslmode=require`).
   - **`DIRECT_URL`**: conexión **directa** (sin `-pooler`, para `prisma migrate deploy` y `pg_dump`).
3. Aplicar migraciones versionadas y seed RBAC sobre `staging`:
   ```bash
   # Ejecutar con DATABASE_URL y DIRECT_URL apuntando EXCLUSIVAMENTE a la rama Neon `staging`
   pnpm --filter @sac/api prisma:deploy
   pnpm --filter @sac/api prisma:seed
   ```
4. Verificar que la migración RLS (`20261211131000_enable_rls_and_runtime_role`) quedó aplicada y `sac_app_runtime` existe con `NOBYPASSRLS`.

---

## 3. Paso 2 — Generar Secretos Exclusivos de Staging

Generar secretos **nuevos e independientes** (nunca reutilizar los de desarrollo ni producción):

```bash
# JWT_SECRET y JWT_REFRESH_SECRET (>= 64 caracteres hexadecimales)
node -e "console.log('JWT_SECRET=' + require('node:crypto').randomBytes(48).toString('hex'))"
node -e "console.log('JWT_REFRESH_SECRET=' + require('node:crypto').randomBytes(48).toString('hex'))"

# Par de claves VAPID exclusivo de Staging
pnpm --filter @sac/api vapid:generate
```

---

## 4. Paso 3 — Configurar Servicio `sac-api-staging` en Railway

Sin modificar el servicio actual activo en Railway, crear un ambiente/servicio separado `staging` apuntando a la raíz del monorepo (`SAC/`):

- **Builder:** `Dockerfile` (`apps/api/Dockerfile`, definido en `railway.json`).
- **Start Command:** `node apps/api/dist/main.js`
- **Healthcheck Path:** `/api/v1/health` (y monitoreo externo contra `/api/v1/health/ready`).
- **Variables de entorno en Railway Staging:**

| Variable | Valor en Staging | Tipo |
| :--- | :--- | :--- |
| `NODE_ENV` | `production` (activa helmet estricto, cookies seguras, deshabilita Swagger público) | Configuración |
| `PORT` | *(inyectado por Railway)* | Plataforma |
| `DATABASE_URL` | Cadena pooled de Neon rama `staging` | Secreto |
| `DIRECT_URL` | Cadena directa de Neon rama `staging` | Secreto |
| `JWT_SECRET` | Secreto único de Staging (≥64 chars) | Secreto |
| `JWT_REFRESH_SECRET` | Secreto único de Staging (≥64 chars) | Secreto |
| `JWT_ACCESS_EXPIRES_IN` | `15m` | Configuración |
| `JWT_REFRESH_EXPIRES_IN` | `7d` | Configuración |
| `APP_URL` | `https://<tu-frontend-staging>.vercel.app` *(exacto, sin `/` final)* | Configuración |
| `COOKIE_SECURE` | `true` | Seguridad |
| `COOKIE_SAME_SITE` | `none` *(obligatorio si Vercel y Railway usan dominios distintos)* | Seguridad |
| `RLS_RUNTIME_ROLE` | `sac_app_runtime` | Seguridad |
| `RLS_ENFORCE_ROLE` | `true` | Seguridad |
| `EMAIL_PROVIDER` | `resend` *(o `console` mientras se configura el dominio)* | Configuración |
| `EMAIL_FROM` | `SAC Staging <no-reply@staging.tu-dominio.com>` | Configuración |
| `RESEND_API_KEY` | Clave API de Resend dedicada a Staging | Secreto |
| `VAPID_PUBLIC_KEY` | Clave pública VAPID de Staging | Pública |
| `VAPID_PRIVATE_KEY` | Clave privada VAPID de Staging *(nunca en Vercel ni Git)* | Secreto |
| `VAPID_SUBJECT` | `mailto:soporte@tu-dominio.com` | Configuración |

---

## 5. Paso 4 — Configurar Frontend `sac-web-staging` en Vercel

Sin modificar los dominios ni variables del entorno activo:

- **Root Directory:** `apps/web`
- **Install Command:** `pnpm install --frozen-lockfile --filter @sac/web...`
- **Build Command:** `pnpm --filter @sac/shared-types build && pnpm --filter @sac/web build`
- **Output Directory:** `dist`
- **Variable de entorno (solo ámbito Preview / Staging):**
  - `VITE_API_URL=https://<tu-api-staging>.up.railway.app/api/v1`

> **Importante:** Al cambiar `VITE_API_URL`, siempre disparar un **redeploy** en Vercel porque Vite incrusta las variables `VITE_*` en tiempo de compilación.

---

## 6. Paso 5 — Lista de Verificación Post-Despliegue en Staging

1. **Salud y conectividad:**
   - `GET https://<api-staging>/api/v1/health` → `200 OK` (`status: "ok"`) + cabecera `X-Request-Id`.
   - `GET https://<api-staging>/api/v1/health/ready` → `200 OK` (`database: "up"`, `dbLatencyMs`).
   - `GET https://<api-staging>/api/v1/health/metrics` sin sesión → `401 Unauthorized` con `correlationId`; con `ADMIN`/`RESIDENT`/`GUARD` → `403 Forbidden`; con `SUPERADMIN` → `200 OK`.
2. **Cookies, CORS y WebSockets cross-domain:**
   - Iniciar sesión desde `https://<web-staging>` y comprobar cookies `HttpOnly; Secure; SameSite=None` y CSRF funcional en `POST/PATCH/DELETE`.
   - Comprobar conexión persistente Socket.IO en `/realtime`.
3. **Aislamiento multi-tenant (datos sintéticos):**
   - Crear `Residencial Demo A` y `Residencial Demo B` con usuarios sintéticos (sin datos reales) y verificar aislamiento completo.
4. **Correo transaccional (si Resend configurado):**
   - Probar `POST /api/v1/auth/forgot-password` con una cuenta de prueba y verificar entrega HTML + enlace de un solo uso apuntando a `https://<web-staging>/reset-password?token=...`.
5. **Web Push físico:**
   - Ejecutar la matriz completa de dispositivos físicos documentada en [PRODUCTION_READINESS.md](./PRODUCTION_READINESS.md) (Chrome Android, Chrome Desktop, Edge Desktop, Safari iOS PWA instalada y Firefox).
6. **PWA e iconos:**
   - Verificar `https://<web-staging>/manifest.webmanifest`, `/sw.js` (Service Worker único), `/pwa-192x192.png`, `/pwa-512x512.png` y `/apple-touch-icon.png`.
