# Informe Forense de Incidente — Despliegue Fallido de SAC en Railway Production

- **Fecha de auditoría:** 2026-12-11 (UTC `2026-12-12T04:12Z`)
- **Repositorio:** `moradoadrian/sac`
- **Proyecto Railway:** `amused-radiance` (`b8da9253-7bd2-436f-97b3-236bbefbd545`)
- **Servicio auditado:** `@sac/api` (`c59f1c4a-4b6b-4177-a0ef-978c5002e714`)
- **Deployment incidente:** `7f116277-c399-4fa8-8211-a285e5ee610b` (commit `6cdf3b2`, estado `CRASHED`)
- **Modalidad de auditoría:** Solo lectura (sin despliegues, rollbacks, cambios de variables, triggers ni acceso a datos de producción).

---

## 1. Resumen ejecutivo

La auditoría forense comprobó **dos causas raíz independientes** y **un hallazgo crítico de enrutamiento entre Vercel y Railway**:

1. **Por qué llegó el commit `6cdf3b2` (de `staging`) a Railway `production`:** el `2026-12-11T22:25:38.803Z`, durante la configuración previa de `staging`, se ejecutó el comando `railway service source connect -e staging -s "@sac/api" --repo moradoadrian/sac --branch staging`. En Railway CLI, el parámetro `-e` solo sirve para resolver el ID del servicio, pero la mutación `serviceConnect` **actualiza el trigger de rama de ese servicio en todos los entornos simultáneamente** (`production`, `staging` y `development`). Eso disparó el despliegue del commit `6cdf3b2` en los tres entornos en el mismo milisegundo (`22:25:38.803Z`). Posteriormente, el trigger de `production` fue corregido individualmente vía GraphQL (`deploymentTriggerUpdate`) de vuelta a `main` con `checkSuites: true`, lo que explica la discrepancia aparente entre la captura del incidente y la configuración actual.
2. **Por qué falló (`CRASHED`) el deployment `7f116277` (`6cdf3b2`):** el build de Docker (`apps/api/Dockerfile`) **finalizó con éxito** y generó exactamente la misma imagen que corre sin errores en `staging` (`daf33e36`). El contenedor falló inmediatamente en el arranque de NestJS (`env.schema.ts` → `validateEnv`) con:
   ```text
   ERROR [ExceptionHandler] Error: Invalid environment configuration: DATABASE_URL: Required; JWT_SECRET: Required
   ```
   **Causa comprobada:** el servicio `@sac/api` en Railway `production` tiene **cero variables de aplicación configuradas** (`0` variables de usuario; solo las `11` variables internas `RAILWAY_*`). De hecho, **los tres despliegues históricos de `@sac/api` en `production` (`2f0ed33e`, `3499fb1a` y `7f116277`) fallaron exactamente por el mismo motivo**.
3. **Estado real de Production hoy (hallazgo crítico):**
   - `https://sacapi-production.up.railway.app/api/v1/health` devuelve **HTTP `404`** (sin contenedor activo atendiendo tráfico). El deployment previo `3499fb1a` (`79c8d05`, `main`) **tampoco arrancó nunca** (falló con el mismo error de `DATABASE_URL` y `JWT_SECRET` y hoy figura como `REMOVED`). El único servicio con `79c8d05` en estado `Active` / `SUCCESS` dentro de Railway `production` es el servicio legacy `@sac/web` (`a2f42a84`), que no sirve tráfico público.
   - Paralelamente, el frontend publicado en **Vercel Production** (`https://sac-web-ebon.vercel.app`) tiene compilada la variable `VITE_API_URL=https://sacapi-development.up.railway.app/api/v1` (apuntando a Railway **`development`**, base Neon `ep-wild-unit-bebq7aaw`), cuyo trigger en Railway **`development`** (`066672c9-2f0e-46e6-963d-deb81c0a1276`) **sigue conectado a la rama `staging` con `checkSuites: false`**.

> **Conclusión ejecutiva:** **Railway `production` (`sacapi-production.up.railway.app`) NO está operando con un despliegue previo exitoso — está caído (HTTP 404) porque nunca se le configuraron variables de entorno.** Lo que actualmente responde a los usuarios de `https://sac-web-ebon.vercel.app` es Railway **`development`**, el cual sí presenta un **riesgo activo de interrupción o cambios no aprobados** cada vez que se integre código API en `staging`, porque su trigger sigue en `branch: staging` sin `checkSuites`.

---

## 2. Cronología comprobada de los deployments

### 2.1. Railway `production` — `@sac/api` (`3baddbe7-89ed-408e-b73a-edad4932e7d5`)

| Fecha UTC (`createdAt`) | Deployment ID | Rama | Commit | Estado | Detalle comprobado |
|---|---|---|---|---|---|
| `2026-12-11T15:33:47Z` | `2f0ed33e-8e14-4f30-a1b8-0318861f5639` | `main` | `9d899af` | `REMOVED` *(crasheó al arrancar)* | Logs: `Error: Invalid environment configuration: DATABASE_URL: Required; JWT_SECRET: Required` |
| `2026-12-11T16:59:39Z` | `afbed1dc-993e-4205-82f3-5cfc61f31b7c` | `main` | `c5b7ea8` | `SKIPPED` | `No changes to watched files` (solo cambios web/docs) |
| `2026-12-11T19:40:23Z` | `3499fb1a-9a85-4292-9126-665b420d313d` | `main` | `79c8d05` | `REMOVED` *(reemplazado `22:26:12Z`; crasheó al arrancar)* | Logs: `Error: Invalid environment configuration: DATABASE_URL: Required; JWT_SECRET: Required` |
| `2026-12-11T22:25:38.803Z` | **`7f116277-c399-4fa8-8211-a285e5ee610b`** | **`staging`** | **`6cdf3b2`** | **`CRASHED`** *(reintentos agotados `22:27:29Z`)* | Disparado por `railway service source connect --branch staging` (afectó los 3 entornos). Build OK; fallo en arranque por falta de `DATABASE_URL` y `JWT_SECRET`. |
| `2026-12-11T22:26:35Z` | `8540bb15-eaf8-4d26-904d-193bf5d6d620` | `staging` | `5ad0a96` | `SKIPPED` | `No changes to watched files` (aún con trigger contaminado en `staging`) |
| `~2026-12-12T02:54Z` | *(cambio de trigger vía GraphQL)* | `main` | — | Trigger corregido | `deploymentTriggerUpdate` en `ac109953` → `branch: "main"`, `checkSuites: true`. Sin despliegue. |
| `2026-12-12T03:38:30Z` | *(sin evento en `production`)* | `staging` | `71c9bfa` | Aislamiento verificado | El merge del PR #1 en `staging` **no** disparó evento alguno en `production`. |

### 2.2. Correlación exacta entre los 3 entornos en el milisegundo del incidente (`22:25:38.803Z`)

| Entorno | Deployment ID | Timestamp exacto | Rama | Commit | Resultado |
|---|---|---|---|---|---|
| `production` | `7f116277-c399-4fa8-8211-a285e5ee610b` | `2026-12-11T22:25:38.803Z` | `staging` | `6cdf3b2` | **`CRASHED`** (sin variables de entorno) |
| `staging` | `daf33e36-1b49-42e4-addc-70f4a1d44d4d` | `2026-12-11T22:25:38.803Z` | `staging` | `6cdf3b2` | **`SUCCESS`** (HTTP 200 `/health` y `/health/ready`) |
| `development` | `f481a3d1-3c98-490a-92a9-5f7491aaac47` | `2026-12-11T22:25:38.803Z` | `staging` | `6cdf3b2` | **`SUCCESS`** (HTTP 200 `/health`) |

La coincidencia exacta al milisegundo (`22:25:38.803Z`) demuestra de forma concluyente que el despliegue no vino de un push a `main` ni de un merge indebido, sino del efecto global de `railway service source connect`.

---

## 3. Estado actual de Production

### 3.1. Probes HTTP en vivo (`2026-12-12T04:12Z`)

| Entorno | Endpoint | Respuesta HTTP | Estado |
|---|---|---|---|
| **Railway Production** | `https://sacapi-production.up.railway.app/api/v1/health` | **HTTP `404`** (body vacío de edge Railway) | ❌ **Caído / sin contenedor activo** |
| **Railway Production** | `https://sacapi-production.up.railway.app/api/v1/health/ready` | **HTTP `404`** (body vacío de edge Railway) | ❌ **Caído / sin contenedor activo** |
| **Railway Staging** | `https://sacapi-staging.up.railway.app/api/v1/health` | **HTTP `200`** (`status: ok`) | ✅ Saludable |
| **Railway Staging** | `https://sacapi-staging.up.railway.app/api/v1/health/ready` | **HTTP `200`** (`database: up`, `1358 ms`) | ✅ Saludable |
| **Railway Development** | `https://sacapi-development.up.railway.app/api/v1/health` | **HTTP `200`** (`status: ok`) | ✅ Saludable *(pero recibe tráfico de Vercel Production)* |

### 3.2. Aclaración sobre el `Active` de `79c8d05` visto en la captura

- En `@sac/api` (`production`), `activeDeployments` contiene únicamente `7f116277` (`CRASHED`), y el despliegue anterior `3499fb1a` (`79c8d05`) está en estado `REMOVED` y **nunca logró iniciar NestJS** (falló igualmente por ausencia de `DATABASE_URL` y `JWT_SECRET`).
- El único servicio dentro de Railway `production` donde `79c8d05` permanece en `SUCCESS` / `Active` es el servicio legacy `@sac/web` (`a2f42a84-51d4-4692-8333-683ec1d4db10`, sin dominio público, ejecutando `pnpm --filter @sac/web dev`).

---

## 4. Análisis técnico del deployment `6cdf3b2` (`7f116277`)

### 4.1. Origen y contenido del commit `6cdf3b2`
- **SHA completo:** `6cdf3b2b44f78d680616afcd2cee58fc2fb73646`
- **Autor / fecha:** `Adrián Morado` — `2026-12-11 14:33:08 -0600` (`20:33:08Z`)
- **Mensaje:** `feat: prepare SAC staging deployment`
- **Rama de origen:** `staging` (commit directo previo a activar Branch Protection; **sin Pull Request** asociado).
- **Alcance del diff respecto a `main` (`79c8d05..6cdf3b2`):** 36 archivos (`+3398 / -2505`):
  - Integración de `PrismaService.runWithTenantContext()` (Etapa 11 RLS) en los servicios NestJS (`access-control`, `access-infrastructure`, `audit`, `authorized-contacts`, `dashboard`, `invitations`, `memberships`, `notifications`, `web-push`, `properties`, `residentials`, `residents`, `users`, `vehicles`, `visitors`) y sus pruebas unitarias.
  - Nueva prueba E2E `apps/api/test/rls-runtime.e2e-spec.ts`.
  - Ajuste menor en `apps/web/src/stores/auth.store.ts` y su spec.
  - Documentación `docs/STAGING_GUIDE.md` y actualización de `docs/PRODUCTION_READINESS.md`.
  - **No modificó** `railway.json`, `apps/api/Dockerfile`, `apps/api/package.json`, `apps/api/src/main.ts`, `apps/api/src/config/env.schema.ts` ni `prisma/schema.prisma`.
  - **No contiene código hardcodeado ni exclusivo de `staging`**; es código multi-entorno controlado por variables.

### 4.2. Comparativa técnica: `production` (`7f116277`, `CRASHED`) vs. `staging` (`daf33e36`, `SUCCESS`)

| Dimensión | `production` (`7f116277`, `CRASHED`) | `staging` (`daf33e36`, `SUCCESS`) | Conclusión |
|---|---|---|---|
| **Builder efectivo** | `apps/api/Dockerfile` (multi-stage `node:22-bookworm-slim`) | `apps/api/Dockerfile` (multi-stage `node:22-bookworm-slim`) | ✅ Build OK en ambos |
| **Compilación `@sac/shared-types` + Prisma Client + NestJS** | Exitosa (`image pushed`, `dist/main.js` generado) | Exitosa (`image pushed`, `dist/main.js` generado) | ✅ Sin problema de código, Docker ni dependencias |
| **Comando de arranque ejecutado** | `pnpm --filter @sac/api start` → `node dist/main.js` *(override de UI Railway)* | `pnpm --filter @sac/api start` → `node dist/main.js` *(override de UI Railway)* | ⚠️ Diverge de `railway.json` (`node apps/api/dist/main.js`), pero no causó el crash |
| **Variables de aplicación (`DATABASE_URL`, `JWT_SECRET`, etc.)** | **0 configuradas** (solo 11 `RAILWAY_*`) | **17 variables de aplicación configuradas** | ❌ **CAUSA RAÍZ DEL CRASH** |
| **Validación `validateEnv` (Zod)** | Lanza excepción fatal en arranque (`DATABASE_URL: Required; JWT_SECRET: Required`) | Pasa validación | ❌ Aborto inmediato en `ConfigModule.forRoot` |
| **Conexión PostgreSQL / Prisma** | No se alcanza (falla antes) | `Connected to PostgreSQL via Prisma` | — |
| **Escucha de puerto y healthcheck** | No se alcanza (`healthcheckPath: null` en override UI) | `Listening on http://0.0.0.0:8080/api/v1` | ⚠️ Override UI pisa `healthcheckPath` de `railway.json` |

---

## 5. Causas raíz comprobadas

| # | Causa raíz | Clasificación | Comprobada con evidencia |
|---|---|---|---|
| **CR-1** | `railway service source connect -e staging --branch staging` actualizó el branch trigger de `@sac/api` a nivel de servicio en **los 3 entornos** (`production`, `staging`, `development`), disparando `6cdf3b2` en `production` a las `22:25:38.803Z`. | Configuración / comportamiento de Railway CLI | **Sí** — timestamp idéntico al milisegundo en los 3 entornos + `SKIPPED` posterior de `5ad0a96` en los 3 entornos. *(Ya mitigada en `production` y `staging` vía `deploymentTriggerUpdate`, pendiente en `development`.)* |
| **CR-2** | Railway `production` (`@sac/api`) tiene **0 variables de aplicación configuradas** (`DATABASE_URL` y `JWT_SECRET` ausentes), provocando crash inmediato en `validateEnv()` en el 100 % de sus despliegues (`2f0ed33e`, `3499fb1a`, `7f116277`). | Configuración de entorno incompleta | **Sí** — logs de los 3 deployments + conteo de variables (`11` = únicamente `RAILWAY_*`). |
| **CR-3** | **Desalineación de topología Production vs. Development:** Vercel Production (`sac-web-ebon.vercel.app`) tiene embebida `VITE_API_URL=https://sacapi-development.up.railway.app/api/v1`, apuntando a Railway `development`, cuyo trigger (`066672c9`) sigue en `branch: staging` con `checkSuites: false`. | Arquitectura / aislamiento de entornos | **Sí** — inspección directa del bundle JS publicado en Vercel Production (`/assets/index-YOaMnoyd.js`) + `APP_URL` y trigger de Railway `development`. |
| **CR-4** | **Overrides manuales en la instancia de servicio `@sac/api`** en Railway (`startCommand: "pnpm --filter @sac/api start"`, `buildCommand`, `healthcheckPath: null`, `watchPatterns: ["/apps/api/**"]`) generan deriva respecto a `railway.json` (`node apps/api/dist/main.js`, `/api/v1/health`, `watchPatterns` del monorepo). | Configuración de servicio Railway | **Sí** — logs muestran `pnpm --filter @sac/api start` y GraphQL `serviceInstances` muestra los overrides. |

---

## 6. Auditoría de aislamiento de entornos

### 6.1. Matriz de estado real vs. estado esperado

| Entorno | Rama Railway `@sac/api` | `checkSuites` | Host Neon configurado (redactado) | `APP_URL` configurada | Frontend Vercel que lo consume | Estado de aislamiento |
|---|---|---|---|---|---|---|
| **Production** | `main` ✅ *(corregido)* | `true` ✅ | **Ninguno (no configurado)** ❌ | **Ninguna** ❌ | Ninguno actualmente (`sac-web-ebon.vercel.app` apunta a `development` ❌) | ⚠️ **Neon Production está intacta**, pero el entorno Production de Railway no está operativo |
| **Staging** | `staging` ✅ | `true` ✅ | `ep-orange-cake-bedi0gml-pooler.c-9.us-east-2.aws.neon.tech/neondb` ✅ | `sac-web-git-staging-...vercel.app`, `sacweb-staging.up.railway.app` | Vercel Preview (`staging`) ✅ | ✅ Aislado correctamente |
| **Development** | **`staging` ❌** | **`false` ❌** | `ep-wild-unit-bebq7aaw-pooler.c-9.us-east-2.aws.neon.tech/neondb` | **`https://sac-web-ebon.vercel.app` ❌** | **Vercel Production (`sac-web-ebon.vercel.app`) y Previews genéricos (`feature/*`)** ❌ | ❌ **CRÍTICO:** mezclado con Production y escuchando `staging` sin CI |

### 6.2. Verificaciones específicas de aislamiento
- **¿Production utiliza variables de staging?** No — `production` no tiene variables de staging ni de desarrollo configuradas (`0` variables de aplicación).
- **¿Staging utiliza variables de producción?** No — `staging` usa exclusivamente su rama Neon `ep-orange-cake-bedi0gml` y `JWT_SECRET` rotado exclusivo de staging.
- **¿Algún Preview de Vercel puede modificar datos de Neon Production?** **No.** Los Previews de `staging` apuntan a `sacapi-staging` (`ep-orange-cake-bedi0gml`) y los Previews de otras ramas (`feature/*`, `fix/*`) apuntan a `sacapi-development` (`ep-wild-unit-bebq7aaw`). Ningún servicio apunta hoy a Neon Production.
- **¿Existen servicios antiguos/duplicados en Railway con ramas incorrectas?**
  - Sí: el servicio legacy `@sac/web` (`e21f0929-5834-4271-8b95-c435bd6c04a9`) sigue activo en `production`, `staging` y `development` conectado a `main` (`checkSuites: false`), ejecutando `pnpm --filter @sac/web dev` en `production`/`development` y `vite preview` en `staging` (`sacweb-staging.up.railway.app`). Aunque no afecta a Vercel ni a Neon, consume recursos y puede generar confusión en el panel de Railway.
  - Sí: `@sac/api` en `development` (`066672c9`) sigue conectado a `staging` con `checkSuites: false`.
  - Variables residuales innecesarias en backend `@sac/api`: `VITE_API_URL`, `SEED_SUPERADMIN_FIRST_NAME` y `SEED_SUPERADMIN_LAST_NAME` presentes en `staging` y `development`.

---

## 7. Riesgos actuales

| Severidad | Riesgo | Impacto |
|---|---|---|
| **CRÍTICA** | `sacapi-production.up.railway.app` devuelve HTTP 404 y no tiene variables configuradas. | No existe backend de producción real operativo en Railway `production`. |
| **CRÍTICA** | `sac-web-ebon.vercel.app` (Vercel Production) depende de `sacapi-development.up.railway.app`, cuyo trigger sigue en `branch: staging` con `checkSuites: false`. | Cualquier merge de código API a `staging` despliega automáticamente contra el backend que hoy atiende al dominio de producción de Vercel, sin esperar CI y compartiendo BD con Previews de `feature/*`. |
| **ALTA** | Despliegue automático en Railway `production` tras merge a `main` si no se agrega compuerta manual explícita. | Un merge accidental o anticipado a `main` (con CI en verde) desplegaría producción sin confirmación adicional de release. |
| **MEDIA** | Overrides manuales en Railway UI (`startCommand`, `healthcheckPath: null`, `watchPatterns: ["/apps/api/**"]`) difieren de `railway.json`. | Cambios en `packages/shared-types/**` o `pnpm-lock.yaml` pueden omitirse por el override de `watchPatterns` si no se sincroniza, y los healthchecks de zero-downtime pueden no aplicarse como define `railway.json`. |
| **BAJA** | Servicio legacy `@sac/web` en Railway y variables residuales (`VITE_API_URL`, `SEED_SUPERADMIN_*`) en `@sac/api`. | Confusión operativa en capturas/dashboard y superficie de configuración innecesaria. |

---

## 8. Configuración actual frente a configuración recomendada

| Componente | Configuración actual | Configuración recomendada |
|---|---|---|
| **Railway `production` / `@sac/api`** | Rama `main`, `checkSuites: true`, **0 variables de app**, `healthcheckPath: null`, `startCommand` override `pnpm` | Rama `main`, variables exclusivas de producción (Neon `production`, secretos nuevos independientes, `APP_URL=https://sac-web-ebon.vercel.app`, `RLS_ENFORCE_ROLE=true`), delegar build/start/healthcheck a `railway.json` (`node apps/api/dist/main.js`, `/api/v1/health`) y control manual de despliegue (ver §9.3). |
| **Railway `staging` / `@sac/api`** | Rama `staging`, `checkSuites: true`, Neon `ep-orange-cake-bedi0gml`, overrides UI | Mantener rama `staging` + `checkSuites: true`, limpiar overrides UI para heredar `railway.json` y retirar `VITE_API_URL` / `SEED_SUPERADMIN_*` residuales. |
| **Railway `development` / `@sac/api`** | Rama **`staging`**, `checkSuites: false`, `APP_URL=https://sac-web-ebon.vercel.app` | Desacoplar de `staging` (o desconectar auto-deploy si solo es entorno auxiliar) y cambiar `APP_URL` para que no apunte a Vercel Production. |
| **Vercel `sac-web` (`Production`)** | `VITE_API_URL=https://sacapi-development.up.railway.app/api/v1` (compartida con `Preview`) | `VITE_API_URL=https://sacapi-production.up.railway.app/api/v1` exclusiva para `Production` (una vez que Railway `production` esté aprovisionado y verificado). |
| **Vercel `sac-web` (`Preview`)** | `Preview (staging)` → `sacapi-staging`; resto de `Preview` → `sacapi-development` | `Preview` (todas las ramas no-`main`) apuntando a `https://sacapi-staging.up.railway.app/api/v1` o `development` según política, **nunca** compartiendo variable con `Production`. |
| **Railway `@sac/web` *(legacy)*** | Activo en los 3 entornos en rama `main` | Desconectar triggers o retirar tras autorización explícita (Vercel es el proveedor oficial de frontend). |

---

## 9. Plan de corrección paso a paso (pendiente de autorización)

> **Importante:** ninguno de estos pasos se ha ejecutado durante esta auditoría. Deben ejecutarse solo cuando autorices expresamente cada fase.

### Fase A — Cortar el acoplamiento riesgoso inmediato (sin tocar Neon Production)
1. **Aislar Railway `development` (`066672c9-2f0e-46e6-963d-deb81c0a1276`):**
   - Definir su papel: si `development` sigue sirviendo temporalmente a `sac-web-ebon.vercel.app` mientras se habilita Production real, cambiar su trigger vía `deploymentTriggerUpdate` a **`branch: "main"`** con **`checkSuites: true`** para impedir que cambios de `staging` se publiquen en la URL que hoy consume `sac-web-ebon.vercel.app`.
2. **Alinear overrides de UI con `railway.json` en `@sac/api` (`staging` primero, luego `production`):**
   - Limpiar overrides manuales (`startCommand`, `buildCommand`, `healthcheckPath`, `watchPatterns`) en la instancia de servicio para que `railway.json` sea la única fuente de verdad (`node apps/api/dist/main.js`, `/api/v1/health`, `watchPatterns` del monorepo).

### Fase B — Habilitar Railway `production` real (cuando decidas abrir Producción)
3. **Verificar esquema y rol RLS en Neon `production` (operación controlada y con respaldo previo):**
   - Tomar respaldo/snapshot en Neon antes de cualquier cambio.
   - Ejecutar `pnpm --filter @sac/api prisma:deploy` y seed RBAC idempotente sobre Neon `production`, verificando que las 9 migraciones (incluyendo RLS y rol `sac_app_runtime` con `NOBYPASSRLS`) estén aplicadas.
4. **Configurar variables exclusivas de Railway `production` (`@sac/api`):**
   - `NODE_ENV=production`
   - `DATABASE_URL` (pooled Neon `production`) y `DIRECT_URL` (directa Neon `production`)
   - `JWT_SECRET` y `JWT_REFRESH_SECRET` nuevos (>= 64 bytes hex, exclusivos de producción, ingresados vía `--stdin` sin logs)
   - `APP_URL=https://sac-web-ebon.vercel.app` (o dominio propio de producción)
   - `COOKIE_SECURE=true`, `COOKIE_SAME_SITE=none`
   - `RLS_RUNTIME_ROLE=sac_app_runtime`, `RLS_ENFORCE_ROLE=true`
   - `EMAIL_PROVIDER=resend`, `EMAIL_FROM`, `RESEND_API_KEY` (dominio verificado)
   - `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` (par exclusivo de producción)
5. **Desplegar `main` en Railway `production` y validar:**
   - Confirmar `/api/v1/health` → `200`, `/api/v1/health/ready` → `200` (`database: up`), `/api/docs` → `404`, `/api/v1/health/metrics` sin sesión → `401`.
6. **Cambiar `VITE_API_URL` en Vercel `Production`:**
   - Separar la variable `VITE_API_URL` en Vercel:
     - `Production` → `https://sacapi-production.up.railway.app/api/v1`
     - `Preview` → `https://sacapi-staging.up.railway.app/api/v1` (nunca compartida con `Production`).
   - Reconstruir Vercel `Production` y verificar en el bundle `/assets/index-*.js` que apunte exclusivamente a `sacapi-production.up.railway.app/api/v1`.

### Fase C — Garantizar que el despliegue a Production sea siempre una decisión manual
7. **Elegir el nivel de control manual deseado para Production:**
   - **Opción recomendada (dos compuertas: PR protegido + aprobación manual de despliegue):**
     - Desconectar el trigger automático de GitHub en Railway `production` (dejando solo `staging` automático).
     - Crear un **GitHub Environment `production`** con *Required reviewers* (tu usuario `moradoadrian`) y un workflow `.github/workflows/deploy-production.yml` (`workflow_dispatch` restringido a `main`) que valide `CI Quality Gate` y ejecute el despliegue controlado en Railway `production` solo tras aprobación explícita.
   - **Opción alternativa (una compuerta: PR de release manual `staging → main`):**
     - Mantener el trigger de Railway `production` en `main` con `checkSuites: true`, donde `main` permanece protegida (sin push directo, PR + `CI Quality Gate` obligatorios) y el merge manual del PR de release es la autorización de despliegue.
8. **Higiene posterior (baja prioridad):**
   - Retirar o desconectar los triggers del servicio legacy `@sac/web` en Railway.
   - Eliminar variables residuales (`VITE_API_URL`, `SEED_SUPERADMIN_FIRST_NAME`, `SEED_SUPERADMIN_LAST_NAME`) de `@sac/api` en `staging` y `development`.
   - Documentar de forma permanente la prohibición de usar `railway service source connect` en proyectos multi-entorno (ya registrada en `docs/GIT_WORKFLOW.md`).

---

## 10. Plan de rollback

### Escenario 1 — Falla un despliegue en Railway `production` tras Fase B
1. **No ejecutar migraciones destructivas ni borrar datos en Neon.**
2. **Rollback inmediato del backend en Railway:**
   - Identificar el último deployment `SUCCESS` conocido de `main` en Railway `production` y ejecutar rollback desde Railway Dashboard (*Deployments → Rollback*) o vía API `deploymentRollback(id)` hacia ese deployment estable.
3. **Rollback del frontend en Vercel (si el problema ocurrió al conmutar `VITE_API_URL`):**
   - Promover instantáneamente el deployment previo estable (`vercel promote <deployment-url>`) en Vercel `Production`.
4. **Si el incidente incluye una migración de esquema:**
   - Como todas las migraciones de SAC son estrictamente aditivas, el código anterior de `main` mantiene compatibilidad hacia atrás con columnas/tablas nuevas mientras se corrige con un `hotfix/*`.
   - Solo en caso extremo de corrupción de datos, restaurar mediante *Point-in-Time Recovery (PITR)* en una nueva rama de Neon `production`.

---

## 11. Checklist de verificación post-corrección

- [ ] Railway `production` / `@sac/api` tiene trigger en `main` (o despliegue manual vía GitHub Environment `production`) y `checkSuites: true`.
- [ ] Railway `staging` / `@sac/api` tiene trigger en `staging` y `checkSuites: true`.
- [ ] Railway `development` / `@sac/api` ya no escucha `staging` sin CI ni atiende al dominio de Vercel Production.
- [ ] `https://sacapi-production.up.railway.app/api/v1/health` responde HTTP `200`.
- [ ] `https://sacapi-production.up.railway.app/api/v1/health/ready` responde HTTP `200` con `database: "up"` conectado al host de **Neon Production**.
- [ ] `https://sacapi-production.up.railway.app/api/docs` responde HTTP `404` y `/api/v1/health/metrics` sin sesión responde HTTP `401`.
- [ ] El bundle JS de `https://sac-web-ebon.vercel.app` contiene exclusivamente `https://sacapi-production.up.railway.app/api/v1`.
- [ ] El bundle JS de Vercel Preview (`staging`) contiene exclusivamente `https://sacapi-staging.up.railway.app/api/v1`.
- [ ] Un push a `staging` dispara despliegue únicamente en `staging` y **cero** eventos en `production`.
- [ ] `main` y `staging` mantienen Branch Protection activa (`CI Quality Gate`, PR obligatorio, sin push directo, sin force push, sin eliminación).
- [ ] Ninguna variable secreta fue expuesta en logs, commits ni respuestas de API.


---

## 12. Ejecución y resultados reales — Fase A (Aislamiento de Development y alineación con `railway.json`)

- **Fecha de ejecución:** 2026-12-11 (UTC `2026-12-12T04:19Z` – `04:24Z`)
- **Alcance:** Exclusivamente Railway `development` y `staging` (`@sac/api`). **Cero cambios en `production`, Vercel, Neon, variables de entorno o código funcional.**

### 12.1. Estado inicial capturado (previo a Fase A)

- **Frontend `https://sac-web-ebon.vercel.app`:** bundle `/assets/index-YOaMnoyd.js` consumiendo `https://sacapi-development.up.railway.app/api/v1` (`HTTP 200`).
- **Triggers `@sac/api` (`c59f1c4a-4b6b-4177-a0ef-978c5002e714`):**
  - `production` (`3baddbe7-89ed-408e-b73a-edad4932e7d5`): trigger `ac109953-1052-4ab8-8640-0e943b8668f9` → `branch: "main"`, `checkSuites: true`.
  - `staging` (`b58e43b3-b768-423b-84d2-b41381fab3e1`): trigger `96687691-bd5e-4b5e-8538-771bf97c3e3a` → `branch: "staging"`, `checkSuites: true`.
  - `development` (`f855f206-c6e1-404b-af78-714734f5dfc8`): trigger `066672c9-2f0e-46e6-963d-deb81c0a1276` → **`branch: "staging"`, `checkSuites: false`**.
- **Overrides manuales en `@sac/api` (`staging` y `development`):**
  - `build.builder`: `"RAILPACK"`
  - `build.buildCommand`: `"pnpm --filter @sac/api build"`
  - `build.watchPatterns`: `["/apps/api/**"]`
  - `deploy.startCommand`: `"pnpm --filter @sac/api start"`
  - `deploy.healthcheckPath`: `null` (`healthcheckTimeout: null`)
  - `deploy.restartPolicyMaxRetries`: `10`
- **Conteo de variables (sin secretos):** `production = 11`, `staging = 28`, `development = 23`.
- **Hallazgo de seguridad previo en GraphQL:** `serviceInstanceUpdate` especifica en su esquema oficial que, en entornos que no son forks efímeros (`isEphemeral: false`), propaga cambios a **todos los entornos no-fork (incluyendo `production`)**. Por ello se descartó por completo `serviceInstanceUpdate` y se utilizó únicamente `deploymentTriggerUpdate` (por ID de trigger) y `environmentPatchCommit` (por `environmentId` individual con `skipDeploys: true`).

### 12.2. Cambios realizados

1. **Aislamiento del trigger de `development` por ID individual (`deploymentTriggerUpdate`):**
   - Trigger `066672c9-2f0e-46e6-963d-deb81c0a1276` actualizado a `branch: "development"` y `checkSuites: true`.
   - Al no existir ninguna rama `development` en `moradoadrian/sac` (solo existen `main` y `staging`), `development` deja de recibir despliegues automáticos desde `staging` (o `main`/`feature/*`) sin conectarlo a `main`, sin desconectar el servicio y sin interrumpir el contenedor activo que hoy atiende a `sac-web-ebon.vercel.app`.
2. **Alineación de overrides con `railway.json` en `staging` y `development` (`environmentPatchCommit` con `skipDeploys: true`):**
   - Se eliminó `buildCommand` (`null`) y se alinearon exactamente `builder: "DOCKERFILE"`, `dockerfilePath: "apps/api/Dockerfile"`, `watchPatterns` (los 7 patrones del monorepo definidos en `railway.json`), `startCommand: "node apps/api/dist/main.js"`, `healthcheckPath: "/api/v1/health"`, `healthcheckTimeout: 60`, `restartPolicyType: "ON_FAILURE"` y `restartPolicyMaxRetries: 5`.

### 12.3. IDs exactos de recursos modificados

| Recurso | ID | Entorno | Operación / Commit Patch ID |
|---|---|---|---|
| Proyecto Railway (`amused-radiance`) | `b8da9253-7bd2-436f-97b3-236bbefbd545` | — | Referencia |
| Servicio `@sac/api` | `c59f1c4a-4b6b-4177-a0ef-978c5002e714` | `staging`, `development` | Referencia |
| Deployment Trigger (`development`) | `066672c9-2f0e-46e6-963d-deb81c0a1276` | `development` (`f855f206-c6e1-404b-af78-714734f5dfc8`) | `deploymentTriggerUpdate` → `branch: "development"`, `checkSuites: true` |
| Config de entorno (`staging`) | `b58e43b3-b768-423b-84d2-b41381fab3e1` | `staging` | `environmentPatchCommit` (`skipDeploys: true`) → `commitChanges/b58e43b3-b768-423b-84d2-b41381fab3e1/ca9a8242-6511-4154-aa04-0f95cf949719` |
| Config de entorno (`development`) | `f855f206-c6e1-404b-af78-714734f5dfc8` | `development` | `environmentPatchCommit` (`skipDeploys: true`) → `commitChanges/f855f206-c6e1-404b-af78-714734f5dfc8/1c88ce38-600e-41b1-891e-d61abaa302e1` |

### 12.4. Estado final comparado de los tres entornos (`@sac/api`)

| Entorno | Trigger ID | Rama final | `checkSuites` | `startCommand` | `healthcheckPath` | `watchPatterns` | `latestDeployment` | `varCount` |
|---|---|---|---|---|---|---|---|---|
| **`production`** *(intacto)* | `ac109953` | `main` | `true` | `pnpm --filter @sac/api start` *(sin tocar)* | `null` *(sin tocar)* | `["/apps/api/**"]` *(sin tocar)* | `7f116277` (`CRASHED`, `22:25:38Z`) | `11` |
| **`staging`** | `96687691` | `staging` | `true` | `node apps/api/dist/main.js` | `/api/v1/health` (`60s`) | 7 rutas de `railway.json` | `daf33e36` (`SUCCESS`, `22:25:38Z`) | `28` |
| **`development`** | `066672c9` | **`development`** | **`true`** | `node apps/api/dist/main.js` | `/api/v1/health` (`60s`) | 7 rutas de `railway.json` | `f481a3d1` (`SUCCESS`, `22:25:38Z`) | `23` |

### 12.5. Evidencias de lectura posterior (API de Railway y probes HTTP)

- Lectura de `environment.config` y `serviceInstances` tras Fase A (`2026-12-12T04:24Z`):
  - `production`: bit a bit idéntico al estado inicial (`varCount=11`, `latestDeployment=7f116277`, trigger `ac109953` en `main` + `checkSuites: true`, overrides sin cambios).
  - `staging`: `API_CONFIG.build.builder="DOCKERFILE"`, `dockerfilePath="apps/api/Dockerfile"`, `buildCommand=null`, `startCommand="node apps/api/dist/main.js"`, `healthcheckPath="/api/v1/health"`, `healthcheckTimeout=60`, `restartPolicyMaxRetries=5`, `watchPatterns` = 7 patrones exactos de `railway.json`, `latestDeployment=daf33e36` (sin nuevos despliegues), `varCount=28`.
  - `development`: trigger `066672c9` en `branch="development"`, `checkSuites=true`; `API_CONFIG` idéntico a `railway.json`, `latestDeployment=f481a3d1` (sin nuevos despliegues), `varCount=23`.
- Probes HTTP en vivo posteriores (confirmando continuidad sin interrupción):
  - `GET https://sacapi-development.up.railway.app/api/v1/health` → **HTTP 200** (`status: ok`, `2026-12-12T04:24:23Z`).
  - `GET https://sacapi-staging.up.railway.app/api/v1/health` → **HTTP 200** (`status: ok`, `2026-12-12T04:24:23Z`).
  - `GET https://sacapi-staging.up.railway.app/api/v1/health/ready` → **HTTP 200** (`database: up`, `dbLatencyMs: 957`, `2026-12-12T04:24:24Z`).

### 12.6. Operaciones omitidas deliberadamente

- No se modificó ningún recurso, trigger ni override de Railway **`production`** (sus overrides de `railway.json` quedan pendientes para la Fase B).
- No se ejecutó `railway service source connect` ni `serviceInstanceUpdate`.
- No se ejecutaron despliegues, redeploys ni rollbacks (ni de `7f116277` ni de ningún otro servicio).
- No se modificaron variables de entorno ni secretos en Railway ni en Vercel (`VITE_API_URL` sin cambios).
- No se modificó Neon `production`, `staging` ni `development`, ni se ejecutaron migraciones Prisma.
- No se desconectó ni eliminó el servicio legacy `@sac/web` en Railway.

### 12.7. Riesgos que siguen pendientes (para Fase B / Fase C)

1. **Railway `production` (`sacapi-production.up.railway.app`) sigue caído (HTTP 404)** por no tener variables de aplicación configuradas (0 variables de usuario) ni alineación de overrides de `railway.json` en `production`.
2. **Vercel `Production` (`sac-web-ebon.vercel.app`) sigue apuntando a `sacapi-development.up.railway.app/api/v1`** (Neon `development`), aunque ahora protegido contra despliegues automáticos no controlados desde `staging`.
3. **Compuerta manual de despliegue para `production` (Fase C):** el trigger de Railway `production` sigue habilitado en `main` (`checkSuites: true`); queda pendiente decidir si se mantiene el PR de release manual como compuerta o si se migra a despliegue manual vía GitHub Environment `production`.
4. **Servicio legacy `@sac/web` en Railway y variables residuales** (`VITE_API_URL`, `SEED_SUPERADMIN_*`) en `@sac/api` (`staging` y `development`) siguen pendientes de limpieza.

### 12.8. Procedimiento de rollback de Fase A (solo documentado, no ejecutado)

En caso de requerir revertir exactamente los cambios de Fase A sin desplegar:

1. **Revertir trigger de `development` (`066672c9-2f0e-46e6-963d-deb81c0a1276`):**
   ```graphql
   mutation {
     deploymentTriggerUpdate(
       id: "066672c9-2f0e-46e6-963d-deb81c0a1276"
       input: { branch: "staging", checkSuites: false }
     ) { id branch checkSuites }
   }
   ```
2. **Revertir overrides de `staging` (`b58e43b3-b768-423b-84d2-b41381fab3e1`) y/o `development` (`f855f206-c6e1-404b-af78-714734f5dfc8`)** con `environmentPatchCommit` (`skipDeploys: true`) restaurando:
   ```json
   {
     "services": {
       "c59f1c4a-4b6b-4177-a0ef-978c5002e714": {
         "build": {
           "builder": "RAILPACK",
           "dockerfilePath": null,
           "buildCommand": "pnpm --filter @sac/api build",
           "watchPatterns": ["/apps/api/**"]
         },
         "deploy": {
           "startCommand": "pnpm --filter @sac/api start",
           "healthcheckPath": null,
           "healthcheckTimeout": null,
           "restartPolicyMaxRetries": 10
         }
       }
     }
   }
   ```
