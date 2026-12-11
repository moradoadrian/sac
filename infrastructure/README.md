# SAC — Infraestructura y Automatización de Despliegues (CLI)

Documentación operativa de infraestructura para el monorepo **SAC (Sistema de Acceso y Control Residencial)**, orientada exclusivamente a gestión reproducible vía CLI y scripts PowerShell en el entorno **`staging`**.

> **Regla crítica:** Ningún script en `infrastructure/scripts/` despliega ni modifica `production`, ni elimina servicios/recursos existentes, ni imprime secretos.

---

## 1. Arquitectura de Despliegue (Staging)

```text
  Frontend Staging (Vercel Preview — rama `staging`)
  https://sac-web-git-staging-adrian-morados-projects.vercel.app
                         │
                         │ HTTPS REST (/api/v1) + Cookies (Secure, SameSite=None)
                         │ + CSRF + Socket.IO (/realtime)
                         ▼
  Backend Staging (Railway — proyecto `amused-radiance`, entorno `staging`, `@sac/api`)
  https://sacapi-staging.up.railway.app
                         │
                         │ Prisma 6 + PostgreSQL RLS (`sac_app_runtime` NOBYPASSRLS)
                         ▼
  Neon PostgreSQL 18 (rama staging dedicada, AWS us-east-2)
  ep-orange-cake-bedi0gml-pooler.c-9.us-east-2.aws.neon.tech / neondb
```

---

## 2. Proveedores y Servicios Existentes

| Proveedor | Proyecto | Entorno | Servicio / Objetivo | URL Pública | Rol |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Railway** | `amused-radiance` | `staging` | `@sac/api` | `https://sacapi-staging.up.railway.app` | Backend NestJS + Socket.IO + Prisma (**activo**) |
| **Railway** | `amused-radiance` | `staging` | `@sac/web` | `https://sacweb-staging.up.railway.app` | Servicio previo (`vite preview`); conservado sin eliminar, no recomendado frente a Vercel |
| **Vercel** | `sac-web` | `Preview` (rama `staging`) | Frontend estático + PWA | `https://sac-web-git-staging-adrian-morados-projects.vercel.app` | Frontend definitivo Vue 3 + Vite + Service Worker único (**activo**) |
| **Neon** | `SAC` | `staging` | PostgreSQL 18 (`neondb`) | *(interno pooled)* | Base de datos exclusiva de staging (aislada de `development` y `production`) |

---

## 3. Variables de Entorno Necesarias por Servicio (Sin Secretos)

### Backend — Railway (`amused-radiance` / `staging` / `@sac/api`)

| Variable | Categoría | Propósito |
| :--- | :--- | :--- |
| `NODE_ENV` | Infraestructura | `production` (activa endurecimiento HTTP/cookies y deshabilita Swagger público) |
| `PORT` | Plataforma | Inyectado dinámicamente por Railway (`main.ts` escucha en `0.0.0.0:$PORT`) |
| `DATABASE_URL` | **Secreta** | Cadena pooled de Neon `staging` |
| `JWT_SECRET` | **Secreta** | Clave criptográfica ≥64 caracteres para firmar JWT de acceso |
| `APP_URL` | Infraestructura | Orígenes HTTPS permitidos para CORS, Socket.IO y enlaces de correo (`https://sac-web-git-staging-adrian-morados-projects.vercel.app,...`) |
| `COOKIE_SECURE` | Seguridad | `true` (obligatorio con HTTPS) |
| `COOKIE_SAME_SITE` | Seguridad | `none` (obligatorio para cookies cross-domain Vercel ↔ Railway) |
| `RLS_ENFORCE_ROLE` | Seguridad | `true` (activa `SET LOCAL ROLE sac_app_runtime`) |
| `RLS_RUNTIME_ROLE` | Seguridad | `sac_app_runtime` (rol PostgreSQL `NOBYPASSRLS`) |
| `JWT_ACCESS_EXPIRES_IN` | Opcional | `15m` |
| `JWT_REFRESH_EXPIRES_IN` | Opcional | `7d` |
| `EMAIL_PROVIDER` | Opcional | `console` en pruebas iniciales; `resend` al activar correo real |
| `EMAIL_FROM` | Opcional | Remitente transaccional (`SAC Staging <no-reply@...>`) |
| `RESEND_API_KEY` | **Secreta** *(opcional)* | Requerida únicamente cuando `EMAIL_PROVIDER=resend` |
| `VAPID_PUBLIC_KEY` | Pública *(opcional)* | Clave pública VAPID para habilitar Web Push |
| `VAPID_PRIVATE_KEY` | **Secreta** *(opcional)* | Clave privada VAPID (solo en backend, nunca en frontend ni Git) |
| `VAPID_SUBJECT` | Opcional | Contacto VAPID (`mailto:soporte@...`) |
| `DIRECT_URL` | **Secreta** *(opcional)* | Cadena directa Neon sin `-pooler` para `pg_dump` o migraciones directas |

### Frontend — Vercel (`sac-web` / `Preview (staging)`)

| Variable | Categoría | Propósito |
| :--- | :--- | :--- |
| `VITE_API_URL` | **Pública (Config)** | `https://sacapi-staging.up.railway.app/api/v1` (Axios no añade `/api/v1` automáticamente; Socket.IO lo recorta y agrega `/realtime`) |

---

## 4. Cómo Iniciar Sesión en las CLI

```powershell
railway login
vercel login
```

Verificación rápida:

```powershell
railway whoami
vercel whoami
```

Vinculación local (solo si aún no está vinculada tu copia de trabajo):

```powershell
# En la raíz SAC/ (estrictamente entorno staging)
railway link -p b8da9253-7bd2-436f-97b3-236bbefbd545 -e staging -s "@sac/api"

# En SAC/apps/web/
Push-Location apps\web
vercel link --project sac-web --yes
Pop-Location
```

---

## 5. Uso de los Scripts de Automatización

Ejecutar siempre desde la raíz `C:\Users\cesar.morado\Documents\devMorado\SAC`:

### 1. Auditar infraestructura (solo lectura)
```powershell
.\infrastructure\scripts\check-infrastructure.ps1
```

### 2. Desplegar a STAGING (validaciones + typecheck + tests + builds + deploy + verificación)
```powershell
# Simulación completa sin subir a la nube:
.\infrastructure\scripts\deploy-staging.ps1 -DryRun

# Despliegue real a STAGING (requiere rama Git `staging` y árbol limpio):
.\infrastructure\scripts\deploy-staging.ps1
```

### 3. Verificar STAGING en vivo
```powershell
.\infrastructure\scripts\verify-staging.ps1
```

### 4. Rollback seguro de STAGING
```powershell
# Paso 1: Listar despliegues recientes sin modificar nada
.\infrastructure\scripts\rollback-staging.ps1

# Paso 2 (opcional): Revertir Railway staging @sac/api a un deployment previo
.\infrastructure\scripts\rollback-staging.ps1 -Target railway -DeploymentId <DEPLOYMENT_ID> -Execute

# Paso 2 (opcional): Reasignar el alias Preview de staging en Vercel
.\infrastructure\scripts\rollback-staging.ps1 -Target vercel -DeploymentUrl https://<deploy>.vercel.app -Execute
```

---

## 6. Cómo Configurar un Nuevo Entorno

1. Crear una rama aislada en Neon (desde `development`, nunca desde `production`).
2. Crear un nuevo entorno en Railway dentro del proyecto `amused-radiance` (sin duplicar el proyecto).
3. Cargar variables propias del nuevo entorno (`DATABASE_URL`, `JWT_SECRET` nuevo, `APP_URL`, `COOKIE_SECURE=true`, `COOKIE_SAME_SITE=none`, `RLS_ENFORCE_ROLE=true`, `RLS_RUNTIME_ROLE=sac_app_runtime`).
4. Ejecutar migraciones versionadas controladas (`prisma migrate deploy`) y seed RBAC (`prisma:seed`) apuntando únicamente a la nueva rama Neon.
5. Agregar en Vercel una variable `VITE_API_URL` (`--no-sensitive`) acotada a `--environment preview --git-branch <nueva-rama>`.

---

## 7. Pasos que Todavía Requieren Intervención Humana

1. **Claves VAPID de staging:** si deseas probar Web Push físico en staging, genera un par con `pnpm --filter @sac/api vapid:generate` y carga `VAPID_PUBLIC_KEY` y `VAPID_PRIVATE_KEY` directamente en Railway (`staging` / `@sac/api`) sin pasar secretos en el historial de PowerShell (o usando `--stdin`).
2. **Correo real (Resend):** configurar dominio remitente verificado (SPF/DKIM), `RESEND_API_KEY`, `EMAIL_PROVIDER=resend` y `EMAIL_FROM` en Railway cuando se requieran envíos reales.
3. **Vercel Deployment Protection (SSO) en Preview:** actualmente las URLs Preview de Vercel requieren sesión autenticada en Vercel; si deseas que QA o dispositivos móviles sin cuenta Vercel accedan a staging, ajusta *Deployment Protection* únicamente para Preview o usa un Bypass Token en el panel de Vercel.
4. **Rama Git conectada en Railway `staging`:** verificar en Railway Settings del servicio `@sac/api` (entorno `staging`) que el *GitHub Branch* conectado sea `staging` (actualmente el despliegue automático proviene de `main`) y configurar `healthcheckPath = /api/v1/health` si Railpack no toma `railway.json`.
5. **Limpieza opcional de `@sac/web` en Railway:** decidir si se mantiene pausado o se retira `@sac/web` en Railway dado que el frontend definitivo está servido por Vercel (`sac-web`).
