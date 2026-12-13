# SAC — Aislamiento Temporal de Producción Previo al Merge del PR #4

- **Fecha y hora de intervención:** 2026-12-11 `22:54` – `23:00` GMT-06:00 (UTC `2026-12-12T04:54Z` – `05:00Z`)
- **Repositorio:** `moradoadrian/sac`
- **Pull Request asociado:** PR #4 (`feat: integrate validated staging changes into main`, `staging` → `main`)
- **Proyecto Railway:** `amused-radiance` (`b8da9253-7bd2-436f-97b3-236bbefbd545`)
- **Proyecto Vercel:** `sac-web` (`prj_aiz4FxBMI0FPHOpdhc8EBUdoL1Mx`)
- **Estado del PR #4:** **`MERGED`** (`2026-12-12T05:06:51Z`, merge commit `0a4a1fde74576432d64eed0a58520e4a2cc6089a`, estrategia *Create a merge commit*; aislamiento verificado en vivo).

---

## 1. Objetivo de la intervención

Aplicar la **Opción 1** del informe de auditoría previa al PR #4 para garantizar que integrar `staging` → `main` **no provoque despliegues automáticos** en:
- Railway `production` (`@sac/api` ni `@sac/web` legacy),
- servicios legacy `@sac/web` en Railway `staging` y `development`,
- Vercel `Production` (`https://sac-web-ebon.vercel.app`),

manteniendo plenamente operativos los despliegues de `staging` (`@sac/api` en Railway y `Preview` en Vercel), preservando todos los servicios, variables, secretos, dominios y bases de datos Neon intactos.

---

## 2. Configuración anterior (previa a la intervención)

### 2.1. Railway (`amused-radiance`)

| Entorno | Environment ID | Servicio | Service ID | Trigger ID anterior | Rama | `checkSuites` |
|---|---|---|---|---|---|---|
| `production` | `3baddbe7-89ed-408e-b73a-edad4932e7d5` | `@sac/api` | `c59f1c4a-4b6b-4177-a0ef-978c5002e714` | `ac109953-1052-4ab8-8640-0e943b8668f9` | `main` | `true` |
| `production` | `3baddbe7-89ed-408e-b73a-edad4932e7d5` | `@sac/web` *(legacy)* | `e21f0929-5834-4271-8b95-c435bd6c04a9` | `edef27da-a600-4777-8cca-ee0eab9463bb` | `main` | `false` |
| `staging` | `b58e43b3-b768-423b-84d2-b41381fab3e1` | `@sac/api` | `c59f1c4a-4b6b-4177-a0ef-978c5002e714` | `96687691-bd5e-4b5e-8538-771bf97c3e3a` | `staging` | `true` |
| `staging` | `b58e43b3-b768-423b-84d2-b41381fab3e1` | `@sac/web` *(legacy)* | `e21f0929-5834-4271-8b95-c435bd6c04a9` | `a8f65c0a-1126-4f9d-b0bf-4389c279b988` | `main` | `false` |
| `development` | `f855f206-c6e1-404b-af78-714734f5dfc8` | `@sac/api` | `c59f1c4a-4b6b-4177-a0ef-978c5002e714` | `066672c9-2f0e-46e6-963d-deb81c0a1276` | `development` | `true` |
| `development` | `f855f206-c6e1-404b-af78-714734f5dfc8` | `@sac/web` *(legacy)* | `e21f0929-5834-4271-8b95-c435bd6c04a9` | `7d08cf5d-9613-49f5-af35-dd810b1a819f` | `main` | `false` |

### 2.2. Vercel (`sac-web`, `prj_aiz4FxBMI0FPHOpdhc8EBUdoL1Mx`)
- Integración GitHub conectada a `moradoadrian/sac`, `Production Branch: main`.
- `commandForIgnoringBuildStep`: sin definir (`null`/ausente) → cualquier merge a `main` disparaba un build y despliegue automático en `Production` (`sac-web-ebon.vercel.app`).

---

## 3. Cambios realizados

### 3.1. Railway — Triggers desactivados (`deploymentTriggerDelete`)

Se desactivaron únicamente los 4 triggers automáticos asociados a `main` mediante `deploymentTriggerDelete(id)`, sin eliminar servicios, sin tocar variables, dominios, Dockerfiles ni comandos de inicio:

| Entorno | Servicio | Trigger ID eliminado | Rama previa | Efecto |
|---|---|---|---|---|
| `production` | `@sac/api` | `ac109953-1052-4ab8-8640-0e943b8668f9` | `main` | `production` queda con **0 triggers automáticos** |
| `production` | `@sac/web` *(legacy)* | `edef27da-a600-4777-8cca-ee0eab9463bb` | `main` | Sin auto-deploy al actualizar `main` |
| `staging` | `@sac/web` *(legacy)* | `a8f65c0a-1126-4f9d-b0bf-4389c279b988` | `main` | Sin auto-deploy al actualizar `main` |
| `development` | `@sac/web` *(legacy)* | `7d08cf5d-9613-49f5-af35-dd810b1a819f` | `main` | Sin auto-deploy al actualizar `main` |

**Triggers backend conservados intactos:**
- `staging` / `@sac/api`: `96687691-bd5e-4b5e-8538-771bf97c3e3a` (`branch: "staging"`, `checkSuites: true`).
- `development` / `@sac/api`: `066672c9-2f0e-46e6-963d-deb81c0a1276` (`branch: "development"`, `checkSuites: true`).

### 3.2. Vercel — Protección de Production (`PATCH /v9/projects/prj_aiz4FxBMI0FPHOpdhc8EBUdoL1Mx`)

Se configuró la regla oficial **Ignored Build Step** a nivel de proyecto en Vercel (sin modificar archivos del repositorio ni desconectar GitHub):

```json
{
  "commandForIgnoringBuildStep": "if [ \"$VERCEL_ENV\" = \"production\" ]; then exit 0; else exit 1; fi"
}
```

- Cuando `main` recibe un commit (`VERCEL_ENV="production"`): el comando retorna código `0`, indicando a Vercel que **omita/cancele el build** sin compilar ni publicar ninguna nueva versión en `sac-web-ebon.vercel.app`.
- Cuando `staging` o cualquier Pull Request recibe un commit (`VERCEL_ENV="preview"`): el comando retorna código `1`, ejecutando normalmente el build y despliegue de **Preview**.
- Integración GitHub (`moradoadrian/sac`, `productionBranch: main`), dominio de producción (`sac-web-ebon.vercel.app`) y variables `VITE_API_URL` permanecen intactos.

---

## 4. Verificaciones realizadas tras los cambios

### 4.1. Railway
- **`MAIN_TRIGGERS_COUNT: 0`** — comprobado vía GraphQL que no existe ningún trigger conectado a `main` en `production`, `staging` ni `development`.
- **`production`:** `TRIGGERS: []`.
- **`staging`:** único trigger activo `96687691` (`@sac/api`, `branch: staging`, `checkSuites: true`).
- **`development`:** único trigger activo `066672c9` (`@sac/api`, `branch: development`, `checkSuites: true`).
- **Servicios preservados:** `@sac/api` (`c59f1c4a`) y `@sac/web` (`e21f0929`) continúan existiendo en los 3 entornos.
- **Variables preservadas:** conteo idéntico (`production: 11`, `staging: 28`, `development: 23`).
- **Despliegues nuevos:** **0** (IDs de `latestDeployment` inalterados en todos los servicios y entornos).
- **Salud en vivo:** `https://sacapi-staging.up.railway.app/api/v1/health` → `HTTP 200`; `https://sacapi-development.up.railway.app/api/v1/health` → `HTTP 200`.

### 4.2. Vercel
- Lectura de `GET /v9/projects/prj_aiz4FxBMI0FPHOpdhc8EBUdoL1Mx`:
  - `commandForIgnoringBuildStep`: `"if [ \"$VERCEL_ENV\" = \"production\" ]; then exit 0; else exit 1; fi"` ✅
  - `link`: `type: "github"`, `repo: "sac"`, `productionBranch: "main"` ✅
  - `targetsProdAlias`: incluye `sac-web-ebon.vercel.app` ✅
- `vercel env ls`: `VITE_API_URL` sin modificaciones (`Preview (staging)` y `Production, Preview`).
- `vercel ls`: **0** deployments nuevos (último Production hace 9 h; último Preview hace 29 min).

### 4.3. GitHub y Neon
- Único workflow en `.github/workflows/`: `ci.yml` (solo lectura `contents: read`, sin despliegues, sin migraciones Prisma, sin seeds, sin CLI de Railway/Vercel).
- Webhooks personalizados en el repositorio (`repos/moradoadrian/sac/hooks`): **0**.
- Neon `production`, `staging` y `development`: **intactas** (0 consultas, 0 migraciones, 0 seeds).
- PR #4: integrado el `2026-12-12T05:06:51Z` (`0a4a1fde74576432d64eed0a58520e4a2cc6089a`) con CI `48934428210` en verde (`API` 38 s, `Web` 39 s, `CI Quality Gate` 2 s), **0 eventos/despliegues** en Railway `production` y build de Vercel `Production` (`dpl_6DJWvMp36FHndoTLY6dUJkYnZ71U`) **`CANCELED`** automáticamente por `Ignored Build Step` (manteniendo `/assets/index-YOaMnoyd.js` en `sac-web-ebon.vercel.app`).

---

## 5. Procedimiento exacto para restaurar los despliegues automáticos (cuando se autorice el lanzamiento a producción)

> **Prerrequisito obligatorio antes de restaurar:** completar la **Fase B** de `docs/RAILWAY_PRODUCTION_INCIDENT_REPORT.md` (migraciones + rol RLS `sac_app_runtime` en Neon `production` con respaldo previo, carga de variables y secretos exclusivos en Railway `production` `@sac/api`, alineación de overrides con `railway.json` y separación de `VITE_API_URL` en Vercel `Production` → `https://sacapi-production.up.railway.app/api/v1`).

### 5.1. Restaurar trigger de Railway Production (`@sac/api`)

```graphql
mutation RestoreProdApiTrigger {
  deploymentTriggerCreate(
    input: {
      projectId: "b8da9253-7bd2-436f-97b3-236bbefbd545"
      environmentId: "3baddbe7-89ed-408e-b73a-edad4932e7d5"
      serviceId: "c59f1c4a-4b6b-4177-a0ef-978c5002e714"
      provider: "github"
      repository: "moradoadrian/sac"
      branch: "main"
      checkSuites: true
    }
  ) {
    id
    branch
    checkSuites
    environmentId
    serviceId
  }
}
```

*(Nota: los 3 triggers legacy de `@sac/web` en Railway **no** deben restaurarse salvo decisión explícita, dado que Vercel `sac-web` es el proveedor oficial del frontend. Si alguna vez se requirieran, usar `deploymentTriggerCreate` con `serviceId: "e21f0929-5834-4271-8b95-c435bd6c04a9"` y el `environmentId` correspondiente.)*

### 5.2. Restaurar despliegues automáticos de Production en Vercel (`sac-web`)

Ejecutar `PATCH /v9/projects/prj_aiz4FxBMI0FPHOpdhc8EBUdoL1Mx` restaurando `commandForIgnoringBuildStep` a `null`:

```json
{
  "commandForIgnoringBuildStep": null
}
```

```powershell
vercel api /v9/projects/prj_aiz4FxBMI0FPHOpdhc8EBUdoL1Mx -X PATCH --input restore-vercel-prod.json
```

---

## 6. Riesgos y limitaciones pendientes

1. **Comportamiento visual en Vercel al fusionar `main`:** al recibir el webhook de GitHub en `main`, Vercel registrará un intento de deployment marcado como **`Canceled` / `Ignored`** por el Ignored Build Step; el build **no** se ejecutará y la versión en vivo de `sac-web-ebon.vercel.app` (`sac-k34fu1y25`) permanecerá inalterada.
2. **Despliegues manuales CLI/Dashboard siguen posibles:** `commandForIgnoringBuildStep` bloquea builds de producción cuando `VERCEL_ENV="production"`. Al lanzar producción en el futuro será necesario restaurar `commandForIgnoringBuildStep: null` (o ejecutar un deploy controlado tras Fase B).
3. **Railway `production` (`sacapi-production.up.railway.app`) sigue sin aprovisionar** (HTTP `404`, 0 variables de aplicación) y **Vercel `Production` (`sac-web-ebon.vercel.app`) sigue consumiendo `sacapi-development.up.railway.app/api/v1`** hasta ejecutar la Fase B.
