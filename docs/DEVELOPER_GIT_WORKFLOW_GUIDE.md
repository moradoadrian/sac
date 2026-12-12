# SAC — Manual del desarrollador: Git, GitHub, CI/CD, Railway y Vercel

> **Para qué sirve este manual:** consultarlo cada vez que vayas a desarrollar una funcionalidad, corregir un error, atender una incidencia de producción o preparar una liberación de SAC. Cada procedimiento trae los comandos **PowerShell** exactos y explica por qué se hace así.
>
> **Referencia rápida (una página):** [`docs/GIT_WORKFLOW.md`](./GIT_WORKFLOW.md).
> **Última auditoría de configuración:** 2026-12-11 (ver [capítulo 1](#1-auditoría-de-la-configuración-real)).

---

## Índice

1. [Auditoría de la configuración real](#1-auditoría-de-la-configuración-real)
2. [Conceptos mínimos antes de empezar](#2-conceptos-mínimos-antes-de-empezar)
3. [Estrategia de ramas](#3-estrategia-de-ramas)
4. [Desde qué rama crear cada rama (y cómo integrarla)](#4-desde-qué-rama-crear-cada-rama-y-cómo-integrarla)
5. [Flujo diario: crear una nueva funcionalidad](#5-flujo-diario-crear-una-nueva-funcionalidad)
6. [Corregir un error no publicado (`fix/*`)](#6-corregir-un-error-no-publicado-fix)
7. [Error crítico en producción (`hotfix/*`) y backport](#7-error-crítico-en-producción-hotfix-y-backport)
8. [Liberación a producción (`staging` → `main`)](#8-liberación-a-producción-staging--main)
9. [Referencia de comandos Git](#9-referencia-de-comandos-git)
10. [Situaciones problemáticas y cómo resolverlas](#10-situaciones-problemáticas-y-cómo-resolverlas)
11. [Particularidades técnicas de SAC](#11-particularidades-técnicas-de-sac)
12. [Convenciones de commits](#12-convenciones-de-commits)
13. [Checklists reutilizables](#13-checklists-reutilizables)
14. [Diagramas](#14-diagramas)
15. [Ejercicios prácticos completos](#15-ejercicios-prácticos-completos)
16. [Glosario](#16-glosario)
17. [Documentación oficial](#17-documentación-oficial)

---

## 1. Auditoría de la configuración real

Todo lo que describe este manual se verificó contra el repositorio y las plataformas el **2026-12-11**, en modo solo lectura (`git`, `gh api`, `railway status --json`, la API GraphQL de Railway, `vercel project inspect` y `vercel env ls`). Si cambias alguna configuración externa, actualiza esta tabla.

### 1.1 GitHub

| Elemento | Valor real |
|---|---|
| Repositorio | `moradoadrian/sac` (público) |
| Rama predeterminada | `main` |
| Ramas permanentes en `origin` | `main`, `staging` |
| Métodos de merge habilitados | Merge commit ✅ · Squash ✅ · Rebase ✅ |
| Borrado automático de ramas tras el merge | **Desactivado** (`deleteBranchOnMerge: false`): las ramas remotas se borran a mano |
| Rulesets | Ninguno (se usa *branch protection* clásica) |

**Protección de `main` y `staging`** (idéntica en ambas):

| Regla | Valor | Qué significa para ti |
|---|---|---|
| Pull Request obligatorio | Sí, con `0` aprobaciones requeridas | No puedes hacer `git push` directo; todo entra por PR. Como trabajas solo, tú mismo integras el PR. |
| Check obligatorio | **`CI Quality Gate`** | El botón de merge queda bloqueado hasta que ese check esté en verde. |
| Rama actualizada (`strict: true`) | Sí | El PR debe contener el último commit de la rama destino. Si no, GitHub muestra *This branch is out-of-date*. |
| `enforce_admins` | Sí | Las reglas también aplican al administrador (tú). |
| Force push | Prohibido | |
| Borrar la rama | Prohibido | |
| Historial lineal obligatorio | No | Se permiten merge commits (necesarios para releases). |

### 1.2 GitHub Actions

Archivo: [`.github/workflows/ci.yml`](../.github/workflows/ci.yml), workflow `CI`.

| Disparador | Ramas |
|---|---|
| `pull_request` | PR cuyo **destino** sea `main` o `staging` |
| `push` | `main` o `staging` (es decir, después de cada merge) |

No hay filtro de rutas (`paths`): el CI corre aunque solo cambies documentación. Un push a una rama `feature/*` **sin PR abierto no ejecuta CI**. Con `concurrency` + `cancel-in-progress`, si haces un nuevo push a un PR se cancela la ejecución anterior de ese PR.

| Job (nombre exacto del check) | Pasos |
|---|---|
| `API (Typecheck, Test & Build)` | `pnpm install --frozen-lockfile` → build `@sac/shared-types` → `prisma:generate` → typecheck `shared-types` y `api` → `pnpm --filter @sac/api test` → build `api` |
| `Web (Typecheck, Test & Build)` | `pnpm install --frozen-lockfile` → build `@sac/shared-types` → typecheck `web` → `pnpm --filter @sac/web test` → build `web` (con `VITE_API_URL=https://ci.sac.local/api/v1` ficticia) |
| **`CI Quality Gate`** | Falla si cualquiera de los dos jobs anteriores no termina en `success`. **Es el único check obligatorio.** |

Entorno del CI: `ubuntu-latest`, Node 22, pnpm `10.6.5` (de `packageManager` en `package.json`).

Además del CI, en los commits aparecen checks informativos que **no son obligatorios**: `Vercel`, `Vercel Preview Comments` y `amused-radiance - @sac/api` (Railway).

### 1.3 Monorepo y scripts

```text
SAC/
├── apps/
│   ├── api/                 # @sac/api   — NestJS 11 + Prisma 6 + Socket.IO (Railway)
│   │   ├── prisma/          # schema.prisma, migrations/, seed.ts, rls-policies.sql
│   │   ├── test/            # pruebas E2E (*.e2e-spec.ts) — requieren base de datos
│   │   └── Dockerfile       # imagen usada por Railway
│   └── web/                 # @sac/web   — Vue 3 + Vite + PWA (Vercel)
│       └── vercel.json
├── packages/
│   └── shared-types/        # @sac/shared-types — tipos compartidos (ESM + CJS)
├── infrastructure/scripts/  # check-, deploy-, verify-, rollback-staging.ps1
├── docs/
├── railway.json             # configuración de Railway como código
├── pnpm-workspace.yaml      # apps/* y packages/*
└── package.json             # scripts raíz; packageManager pnpm@10.6.5; Node >= 22
```

| Script raíz (`pnpm <script>`) | Ejecuta |
|---|---|
| `dev:api` / `dev:web` | Servidor de desarrollo de la API / del frontend |
| `build` | `shared-types` → `api` → `web` |
| `build:types`, `build:api`, `build:web` | Build individual |
| `build:api:prod` | `shared-types` + `prisma:generate` + build `api` |
| `typecheck` | `pnpm -r typecheck` (los tres paquetes) |
| `test` | Tests unitarios de `api` (Jest) y `web` (Vitest) |
| `test:api`, `test:web` | Tests de un solo paquete |
| `test:api:e2e` | E2E de la API (**necesita `DATABASE_URL` de Neon development/staging**) |
| `prisma:generate` | `prisma generate` |
| `prisma:migrate` | `prisma migrate dev` — **solo desarrollo** |
| `prisma:deploy` | `prisma migrate deploy` — aplica migraciones existentes |
| `prisma:seed` | Seed RBAC (`tsx --env-file=.env prisma/seed.ts`) |
| `prisma:studio` | Prisma Studio |

### 1.4 Railway (proyecto `amused-radiance`)

| Entorno | Servicio | Rama Git conectada | Espera a los checks de GitHub (`checkSuites`) | Dominio |
|---|---|---|---|---|
| `production` | `@sac/api` | `main` | Sí | `sacapi-production.up.railway.app` |
| `production` | `@sac/web` (heredado) | `main` | No | — |
| `staging` | `@sac/api` | `staging` | Sí | `sacapi-staging.up.railway.app` |
| `staging` | `@sac/web` (heredado) | `main` | No | `sacweb-staging.up.railway.app` |
| `development` | `@sac/api` | `staging` | No | `sacapi-development.up.railway.app` |
| `development` | `@sac/web` (heredado) | `main` | No | — |

Configuración efectiva de `@sac/api` (de [`railway.json`](../railway.json), que según los metadatos de despliegue de Railway prevalece sobre los valores del panel):

- Builder `DOCKERFILE` → `apps/api/Dockerfile`; arranque `node apps/api/dist/main.js`.
- Healthcheck `/api/v1/health` (timeout 60 s); reinicio `ON_FAILURE` (máx. 5).
- **`watchPatterns`**: `apps/api/**`, `packages/shared-types/**`, `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`, `tsconfig.base.json`, `railway.json`.
- El `Dockerfile` **no ejecuta migraciones**: las migraciones de Prisma siempre son un paso manual y controlado.

### 1.5 Vercel (proyecto `sac-web`)

| Elemento | Valor real |
|---|---|
| Root Directory | `apps/web` |
| Framework | Vite |
| Install Command | `pnpm install --frozen-lockfile --filter @sac/web...` |
| Build Command | `pnpm --filter @sac/shared-types build && pnpm --filter @sac/web build` |
| Output | `dist` |
| **Production Branch** | `main` |
| Preview | Cada push a cualquier otra rama (incluidos los PR) genera un deployment Preview |
| Alias estable de staging | `https://sac-web-git-staging-adrian-morados-projects.vercel.app` |
| Node.js en Vercel | `26.x` (el CI usa Node 22) |

Variables de entorno (nombres y ámbitos; los valores no se muestran):

| Variable | Tipo | Ámbito |
|---|---|---|
| `VITE_API_URL` | Config | **Preview, solo rama `staging`** → API de staging |
| `VITE_API_URL` | Secret | **Production y Preview (todas las ramas)** |

### 1.6 Discrepancias encontradas y propuestas

No se modificó ninguna configuración externa durante esta auditoría. Estas son las diferencias detectadas, ordenadas por impacto:

| # | Hallazgo | Riesgo | Propuesta (requiere tu decisión) |
|---|---|---|---|
| 1 | El último deployment de `@sac/api` en Railway **production** es del commit `6cdf3b2` de la rama **`staging`** y está en estado **CRASHED**. Hoy el trigger de production ya apunta a `main`, pero el último intento real vino de `staging` (coincide con la advertencia del CLI de Railway documentada en `GIT_WORKFLOW.md`). | La API de producción no está sana. Se desplegó código que no pasó por `main`. | Revisar los logs (`railway logs -e production -s "@sac/api" -d`) y, cuando se haga el primer release `staging → main`, confirmar que production despliega desde `main` y queda `SUCCESS`. No volver a usar `railway service source connect --branch`. |
| 2 | La variable `VITE_API_URL` de tipo Secret está asignada a **Production y a Preview (todas las ramas)**. Solo la rama `staging` tiene su propio valor. | Los Preview de `feature/*`, `fix/*` y `hotfix/*` se compilan con el mismo valor que producción. Si ese valor es la API de producción, un Preview de una rama sin revisar hablaría con datos reales. | Restringir esa variable a **Production** y crear un `VITE_API_URL` para **Preview (todas las ramas)** que apunte a la API de staging (`https://sacapi-staging.up.railway.app/api/v1`). Requiere un redeploy de Vercel. |
| 3 | El entorno Railway **`development`** también despliega `@sac/api` desde la rama `staging`, y **sin esperar al CI** (`checkSuites: false`). No está documentado. | Cada merge a `staging` despliega dos entornos; `development` puede desplegar código con CI en rojo. | Decidir si `development` debe seguir a `staging`, desconectarse o activar `checkSuites`. Documentarlo. |
| 4 | Los servicios heredados **`@sac/web` de Railway** (en los tres entornos) siguen conectados a `main`, y también leen el `railway.json` raíz (pensado para la API). | Un merge a `main` puede lanzar despliegues innecesarios o rotos de un frontend que ya no se usa (el frontend definitivo es Vercel). | Pausar o retirar `@sac/web` en Railway (pendiente ya listado en `infrastructure/README.md` §7.5). |
| 5 | `infrastructure/README.md` §7.4 dice que Railway staging "actualmente" despliega desde `main`. | Documentación desactualizada: hoy el trigger es `staging`. | Actualizar esa línea en un PR `chore/*`. |
| 6 | `GIT_WORKFLOW.md` no indicaba que los PR de **backport** y de **sincronización tras un release** deben integrarse con **merge commit** (no squash), ni que tras cada release hay que sincronizar `main` → `staging`. | Con `strict: true`, el siguiente PR de release quedaría bloqueado (*out-of-date*) y podrían aparecer conflictos falsos. | Corregido en este manual (§4.3 y §8.8) y en la referencia rápida. |
| 7 | La documentación habla de `DIRECT_URL` para `prisma migrate deploy`, pero `schema.prisma` solo define `url = env("DATABASE_URL")`, sin `directUrl`. | La CLI de Prisma ignora `DIRECT_URL`: las migraciones usarían la conexión *pooled* si no se cambia `DATABASE_URL`. | Opción A (sin código): en la sesión de migración, asignar a `DATABASE_URL` la cadena directa (§11.8). Opción B (cambio de código, requiere PR): añadir `directUrl = env("DIRECT_URL")` al `datasource`. |
| 8 | El panel de Railway de `@sac/api` conserva valores antiguos (builder `RAILPACK`, watch `/apps/api/**`, start `pnpm --filter @sac/api start`), aunque `railway.json` los sobrescribe. | Confusión al leer el panel. | Alinear el panel con `railway.json` o dejar una nota. |
| 9 | Vercel compila con Node `26.x`; el CI usa Node 22. | Un build podría pasar en CI y fallar en Vercel (o al revés). | Fijar la misma versión mayor en ambos. |
| 10 | Borrado automático de ramas desactivado. | Se acumulan ramas remotas. | Borrarlas a mano (§5, paso 9) o activar *Automatically delete head branches* (las ramas protegidas no se borran porque tienen `allow_deletions: false`). |

---

## 2. Conceptos mínimos antes de empezar

| Concepto | En SAC |
|---|---|
| **Repositorio local** | Tu copia en `C:\Users\cesar.morado\Documents\devMorado\SAC`. |
| **Remoto `origin`** | `https://github.com/moradoadrian/sac.git`. |
| **Rama local vs. rama remota** | `staging` es tu copia local; `origin/staging` es la última versión que Git *conoce* del servidor (se actualiza con `git fetch` o `git pull`). |
| **Upstream** | La rama remota que sigue tu rama local. Se configura con `git push -u`. |
| **Pull Request (PR)** | Solicitud para integrar una rama (*head*) en otra (*base*). Es la única forma de cambiar `main` y `staging`. |
| **Check** | Resultado de un job de CI asociado a un commit. `CI Quality Gate` es el obligatorio. |
| **Deployment** | Publicación automática de código en Railway (API) o Vercel (web). |

Regla general: **Git en tu equipo es tu espacio de trabajo; GitHub es la fuente de verdad; Railway y Vercel reaccionan a lo que pasa en GitHub.**

---

## 3. Estrategia de ramas

### 3.1 `main` — producción

- Es la rama **estable de producción**. Lo que hay en `main` es lo que corre (o correrá) para residenciales reales.
- **Nunca** desarrollas aquí ni haces `git push` directo (además, la protección lo impide).
- Solo recibe:
  1. **Releases** aprobados desde `staging` mediante PR (`staging → main`).
  2. **Hotfixes** críticos mediante PR (`hotfix/* → main`).
- Un merge a `main` dispara despliegues de producción: Railway `production` (`@sac/api`, tras CI verde) y Vercel **Production** (`sac-web`).
- La usas localmente solo para: crear una rama `hotfix/*`, revisar qué hay en producción o comparar contra `staging`.

### 3.2 `staging` — integración y QA

- Rama **permanente** de integración: aquí se juntan las funcionalidades y correcciones terminadas.
- Es la **rama de origen de todo el desarrollo normal** (`feature/*`, `fix/*`, `chore/*`).
- Un merge a `staging` despliega:
  - Railway `staging` → `@sac/api` en `https://sacapi-staging.up.railway.app` (espera a CI verde).
  - Vercel Preview de la rama `staging` → `https://sac-web-git-staging-adrian-morados-projects.vercel.app`.
  - Railway `development` → `@sac/api` (ver hallazgo 3).
- Aquí validas (QA, `verify-staging.ps1`, pruebas manuales) antes de liberar a producción.

### 3.3 `feature/*` — nuevas funcionalidades

Úsala cuando agregas algo que el sistema no hacía: un módulo, una pantalla, un endpoint, un flujo.

- Origen: `staging`. Destino del PR: `staging`.
- Ejemplos: `feature/visitor-management`, `feature/qr-invitations`, `feature/resident-dashboard`, `feature/notification-center`.

### 3.4 `fix/*` — errores aún no publicados en producción

Úsala cuando el error está en `staging` (o en código que todavía no llegó a `main`), o cuando el error existe en producción pero **no es crítico** y puede esperar al siguiente release.

- Origen: `staging`. Destino del PR: `staging`.
- Ejemplos: `fix/login-validation`, `fix/notification-counter`, `fix/visitor-form`.

### 3.5 `hotfix/*` — errores críticos en producción

Úsala solo cuando un error en **producción** afecta a usuarios reales y no puede esperar al ciclo normal: autenticación caída, fuga de datos entre residenciales, vulnerabilidad de seguridad, pérdida de datos.

- Origen: **`main`**. Destino del PR: **`main`**. Después, **backport** a `staging`.
- Ejemplos: `hotfix/authentication-failure`, `hotfix/security-vulnerability`.

**¿Por qué desde `main` y no desde `staging`?** Porque `staging` normalmente contiene funcionalidades que aún no están aprobadas para producción. Si crearas el hotfix desde `staging`, al integrarlo en `main` arrastrarías también todo ese trabajo no liberado. Partiendo de `main`, el hotfix contiene exactamente *lo que hay en producción + la corrección*.

**¿Por qué hay que llevarlo después a `staging`?** Porque si no, el siguiente release `staging → main` no contendría la corrección (o generaría conflictos) y el error podría reaparecer. Ver [§7.2](#72-backport-llevar-el-hotfix-a-staging).

### 3.6 `chore/*` — mantenimiento

Para todo lo que no es funcionalidad ni corrección de comportamiento: documentación, CI, dependencias, scripts de infraestructura, configuración.

- Origen: `staging`. Destino del PR: `staging`.
- Ejemplos: `chore/update-dependencies`, `chore/improve-ci`, `chore/update-documentation`.
- Casos especiales que también usan `chore/*`: `chore/backport-<hotfix>` y `chore/sync-main-<versión>` (ver §4.3).
- La plantilla de PR también admite `docs/*` para cambios solo de documentación; ambas son válidas.

### 3.7 Reglas de nombres

| Regla | Correcto | Incorrecto |
|---|---|---|
| Prefijo de tipo + `/` | `feature/qr-invitations` | `qr-invitations`, `Feature-QR` |
| Minúsculas y guiones (`kebab-case`) | `fix/notification-counter` | `fix/NotificationCounter`, `fix/notification_counter` |
| En inglés, como el código y los commits | `feature/resident-dashboard` | `feature/panel-residente` |
| Corto y específico (2–5 palabras) | `fix/visitor-form-date` | `fix/arreglos-varios`, `feature/cambios` |
| Sin espacios, acentos ni caracteres especiales | `feature/access-log-export` | `feature/exportación de bitácora` |
| Opcional: módulo primero | `feature/invitations-bulk-revoke` | |

Una rama = un objetivo. Si en medio de una feature encuentras un error ajeno, **no lo corrijas en la misma rama**: abre una `fix/*` aparte.

---

## 4. Desde qué rama crear cada rama (y cómo integrarla)

### 4.1 Tabla principal

| Tipo de trabajo | Rama de origen | Rama nueva | PR destino | Método de merge |
|---|---|---|---|---|
| Nueva funcionalidad | `staging` | `feature/*` | `staging` | **Squash and merge** |
| Corrección normal | `staging` | `fix/*` | `staging` | **Squash and merge** |
| Mantenimiento / docs / CI | `staging` | `chore/*` | `staging` | **Squash and merge** |
| Error crítico de producción | **`main`** | `hotfix/*` | **`main`** | **Squash and merge** |
| Backport de un hotfix | `staging` (y se le une `origin/main`) | `chore/backport-*` | `staging` | **Create a merge commit** ⚠️ |
| Liberación a producción | — (se usa `staging` directamente) | — | `main` | **Create a merge commit** ⚠️ |
| Sincronización tras un release | `staging` (y se le une `origin/main`) | `chore/sync-main-*` | `staging` | **Create a merge commit** ⚠️ |

### 4.2 Por qué cada decisión

- **`feature/*`, `fix/*`, `chore/*` salen de `staging`:** `staging` es donde está todo el trabajo ya integrado. Si partes de ahí, tu rama ve el código más reciente, tus pruebas son realistas y el PR tendrá pocos o ningún conflicto.
- **Las funcionalidades NO comienzan desde `main`:** `main` va por detrás de `staging`. Una feature creada desde `main` no ve el trabajo integrado desde el último release; probarías contra código viejo y el PR hacia `staging` mostraría diferencias o conflictos que no son tuyos.
- **Los hotfixes SÍ comienzan desde `main`:** porque deben llegar a producción sin arrastrar lo no liberado de `staging` (§3.5).
- **Nunca mezcles producción y staging por accidente:** no hagas `git merge staging` dentro de un hotfix, ni `git merge main` dentro de una feature. Los únicos lugares donde se une `main` con `staging` son el PR de release y los PR de backport/sincronización.
- **No crees una rama desde otra feature:** si `feature/b` sale de `feature/a`, el PR de `b` incluirá los commits de `a`; y como `a` se integra con squash, después tendrás conflictos y commits duplicados. Excepción: dependencia explícita, escrita en la descripción del PR de `b` ("Depende de #12"), y con el PR de `b` apuntando a `staging` solo después de que `a` se haya integrado (actualiza `b` con `staging` antes, ver §10.3).

### 4.3 Por qué squash en unos PR y merge commit en otros

- **Squash and merge** convierte todos los commits del PR en **un solo commit** en `staging` (o `main`). El historial queda limpio: un commit por funcionalidad/corrección, fácil de leer y de revertir.
- **Create a merge commit** conserva los commits originales y crea un commit con **dos padres**. Es obligatorio cuando el objetivo es que **las dos ramas compartan historia**:
  - **Release `staging → main`:** si se hiciera squash, `main` tendría un commit nuevo que `staging` no contiene; en el siguiente release Git compararía mal las ramas y aparecerían conflictos con cambios que ya estaban en producción.
  - **Backport y sincronización `main → staging`:** el objetivo es que `staging` contenga *los mismos commits* de `main`. Con squash, `staging` tendría el contenido pero no los commits, y la regla *rama actualizada* (`strict: true`) bloquearía el siguiente release.

> ⚠️ En GitHub el botón de merge recuerda el último método que usaste. **Antes de pulsarlo, revisa la flecha del botón** y elige el método correcto según la tabla.

---

## 5. Flujo diario: crear una nueva funcionalidad

Ejemplo: vas a desarrollar el registro de visitantes, rama `feature/visitor-registration`. Diagrama: [§14.2](#142-flujo-de-una-nueva-funcionalidad).

Abre PowerShell y sitúate en el repositorio:

```powershell
Set-Location C:\Users\cesar.morado\Documents\devMorado\SAC
```

### Paso 1. Comprobar el estado del repositorio

```powershell
git status
git branch --show-current
```

Comprueba:

- **`nothing to commit, working tree clean`** → puedes continuar.
- Si aparecen archivos modificados o sin seguimiento (*untracked*), son de un trabajo anterior: haz commit en su rama, guárdalos con `git stash` o descártalos conscientemente ([§10.2](#102-tengo-cambios-locales-sin-commit)). **No cambies de rama con cambios a medias sin decidir qué hacer con ellos.**
- `git branch --show-current` te dice en qué rama estás. Si no es la que esperas, detente y entiende por qué.

### Paso 2. Actualizar `staging`

```powershell
git switch staging
git pull origin staging
```

- `git switch staging` cambia a tu rama local `staging`.
- `git pull origin staging` descarga los commits nuevos de GitHub (`fetch`) y los incorpora a tu `staging` local (`merge`, normalmente *fast-forward*).

**Por qué:** tu `staging` local solo se actualiza cuando tú lo pides. Si otro PR se integró ayer, tu copia no lo tiene. Partir de una versión vieja provoca conflictos, pruebas engañosas y PR con la etiqueta *out-of-date*.

> Tu `staging` local nunca debe tener commits propios. Si `git pull` dice *diverged* o pide resolver un merge, ve a [§10.9](#109-mi-rama-local-está-desactualizada-o-divergió).

### Paso 3. Crear la rama de trabajo

```powershell
git switch -c feature/visitor-registration
```

- `git switch` → cambiar de rama.
- `-c` (*create*) → crear la rama antes de cambiar a ella.
- `feature/visitor-registration` → nombre de la rama nueva. Se crea **a partir de la rama en la que estás** (por eso el paso 2 te deja en `staging`).

Verifica:

```powershell
git branch --show-current     # feature/visitor-registration
git log --oneline -1          # debe ser el mismo commit que origin/staging
```

### Paso 4. Desarrollar, probar y hacer commits

Arranca lo que necesites:

```powershell
pnpm install                 # solo si cambió pnpm-lock.yaml o es la primera vez
pnpm build:types             # si vas a usar tipos de @sac/shared-types
pnpm dev:api                 # en una terminal
pnpm dev:web                 # en otra terminal
```

Trabaja en **commits pequeños y descriptivos**: cada commit debe representar un paso coherente que compile ("agregar DTO y validación", "agregar endpoint", "agregar formulario"). Así es fácil revisar, entender y, si hace falta, revertir.

Antes de cada commit, revisa qué vas a incluir:

```powershell
git status
git diff                     # cambios aún no preparados
```

**Agregar archivos:**

```powershell
# Archivos específicos (recomendado)
git add apps/api/src/visitors/dto/create-visitor.dto.ts apps/api/src/visitors/visitors.service.ts

# Todo lo modificado en el directorio actual y subdirectorios
git add .
```

| Usa | Cuándo |
|---|---|
| `git add <archivos>` | Por defecto. Cuando el cambio afecta a pocos archivos o cuando tienes cambios mezclados de dos temas. |
| `git add -p` | Cuando un mismo archivo tiene cambios de dos temas y quieres incluir solo una parte (Git te pregunta bloque por bloque). |
| `git add .` | Solo después de revisar `git status` y confirmar que **todo** lo listado pertenece a este commit y que no hay archivos `.env`, credenciales, volcados de base de datos ni archivos temporales. |

Confirma lo preparado antes de hacer commit:

```powershell
git diff --staged
git commit -m "feat(visitors): add visitor registration"
```

Antes de subir, ejecuta las mismas validaciones que el CI (así no esperas minutos para descubrir un error):

```powershell
pnpm --filter @sac/shared-types build
pnpm --filter @sac/api prisma:generate
pnpm typecheck
pnpm --filter @sac/api test
pnpm --filter @sac/web test
pnpm --filter @sac/api build
pnpm --filter @sac/web build
```

> Si tu cambio afecta al acceso a datos, RLS o multi-tenancy, ejecuta también `pnpm test:api:e2e` contra Neon **development** (nunca production). Ver [§11.8](#118-migraciones-prisma-y-base-de-datos).

### Paso 5. Subir la rama a GitHub

```powershell
git push -u origin feature/visitor-registration
```

- `origin` → el remoto de GitHub.
- `feature/visitor-registration` → la rama que publicas (se crea en GitHub con el mismo nombre).
- `-u` (`--set-upstream`) → enlaza tu rama local con `origin/feature/visitor-registration`. A partir de ahí, `git push`, `git pull` y `git status` saben con qué rama remota compararse.

Solo se necesita `-u` **en el primer push** de esa rama. Los siguientes son simplemente:

```powershell
git push
```

### Paso 6. Crear el Pull Request

```powershell
gh pr create --base staging --head feature/visitor-registration --fill
```

- `--base staging` → **rama destino**: donde quieres que terminen los cambios.
- `--head feature/visitor-registration` → **rama origen**: la que contiene tus cambios.
- `--fill` → usa los mensajes de commit como título y descripción.

Después abre el PR en el navegador y completa la [plantilla del PR](../.github/pull_request_template.md) (tipo de cambio, pruebas, seguridad):

```powershell
gh pr view --web
```

> Si te equivocas de base (p. ej. `main` en vez de `staging`), corrígelo con `gh pr edit --base staging`.

### Paso 7. Validar el Pull Request

```powershell
gh pr checks --watch          # espera y muestra el estado de los checks en vivo
gh pr view                    # resumen del PR
```

Revisa, en este orden:

1. **GitHub Actions** — pestaña *Checks* del PR o `gh pr checks`. Deben aparecer tres checks del workflow `CI`:
   - `API (Typecheck, Test & Build)` → typecheck de `shared-types` y `api`, tests Jest y build de la API.
   - `Web (Typecheck, Test & Build)` → typecheck (`vue-tsc`), tests Vitest y build de Vite.
   - **`CI Quality Gate`** → verde solo si los dos anteriores lo están. Es el que habilita el botón de merge.
2. **Errores de compilación o pruebas** — si algo falla, abre el log: `gh run view --log-failed` (ver [§10.5](#105-github-actions-falla-o-ci-quality-gate-está-en-rojo)).
3. **Vercel Preview** — el bot de Vercel comenta en el PR con la URL del Preview. Úsala para revisar la interfaz (requiere sesión en Vercel por *Deployment Protection*). Limitación: la API solo acepta los orígenes listados en `APP_URL`, así que un Preview de rama puede no poder iniciar sesión; el flujo completo de punta a punta se valida en `staging` tras el merge.
4. **Diff completo** — pestaña *Files changed* o `gh pr diff`. Busca: archivos que no deberían estar, `console.log` olvidados, secretos.
5. **Seguridad y multi-tenancy** — revisa con atención:
   - Todo acceso a datos filtra por el residencial del usuario (contexto de tenant) y respeta RLS.
   - No se quitaron ni debilitaron guards (`JwtAuthGuard`, `CsrfGuard`, `TenantContextGuard`, `PermissionsGuard`, `ThrottlerGuard`).
   - Los endpoints nuevos tienen permisos explícitos.
   - No hay `.env`, tokens, `DATABASE_URL`, `JWT_SECRET` ni claves VAPID en el diff.

### Paso 8. Integrar los cambios (Squash and merge)

Cuando `CI Quality Gate` esté en verde y la revisión sea satisfactoria:

1. En la página del PR, si aparece *This branch is out-of-date with the base branch*, pulsa **Update branch** (o `gh pr update-branch`) y espera de nuevo a CI.
2. Abre la flecha del botón de merge y elige **Squash and merge**.
3. Ajusta el mensaje del commit final en formato Conventional Commits, p. ej. `feat(visitors): add visitor registration (#12)`.
4. Confirma.

Alternativa por CLI:

```powershell
gh pr merge --squash --delete-branch
```

> `--delete-branch` borra la rama **remota y también la local**, y te saca de ella. Si integras así, en el paso 9 solo necesitas `git switch staging` y `git pull origin staging`.

**Por qué squash para features y fixes:** los commits intermedios ("wip", "corrige typo") desaparecen; `staging` gana un único commit por cambio, con el número de PR, fácil de leer en `git log` y fácil de revertir con un solo `git revert` si algo sale mal.

Después del merge: el CI vuelve a correr sobre `staging` (evento `push`), Railway `staging` despliega la API cuando el CI está verde (si tu cambio toca alguno de los `watchPatterns`) y Vercel actualiza el Preview de `staging`. Verifica:

```powershell
.\infrastructure\scripts\verify-staging.ps1
```

### Paso 9. Limpiar la rama

Primero confirma que el PR quedó **MERGED**:

```powershell
gh pr view feature/visitor-registration --json state,mergedAt
```

Luego (si integraste desde la web de GitHub):

```powershell
git switch staging
git pull origin staging
git branch -d feature/visitor-registration
git push origin --delete feature/visitor-registration
git fetch --prune                                         # limpia referencias remotas borradas
```

Si integraste con `gh pr merge --delete-branch`, ambas ramas ya no existen: basta con `git switch staging`, `git pull origin staging` y `git fetch --prune`.

**Cuándo es seguro borrar:** cuando el PR está `MERGED` y no tienes commits locales sin subir en esa rama.

**Cuándo NO borrar:** si el PR sigue abierto, fue cerrado sin merge y quieres retomarlo, o tienes commits locales que no subiste (`git log origin/feature/visitor-registration..feature/visitor-registration` muestra algo).

> **Nota sobre squash y `git branch -d`:** con squash, los commits de tu rama no aparecen tal cual en `staging`. `git branch -d` los acepta si siguen presentes en la rama remota (`origin/feature/...`), mostrando un aviso. Si ya borraste la rama remota, Git dirá *not fully merged*. En ese caso, **solo si `gh pr view` confirma `MERGED`**, usa `git branch -D feature/visitor-registration`.

---

## 6. Corregir un error no publicado (`fix/*`)

Escenario: un usuario de QA detecta que el **contador de notificaciones no se actualiza** al marcar una notificación como leída.

```powershell
# 1. Estado y actualización de staging
Set-Location C:\Users\cesar.morado\Documents\devMorado\SAC
git status
git switch staging
git pull origin staging

# 2. Rama de corrección
git switch -c fix/notification-counter

# 3. Reproduce el error primero (idealmente con una prueba que falle)
pnpm --filter @sac/web test
pnpm dev:api
pnpm dev:web

# 4. Corrige y vuelve a ejecutar las pruebas
pnpm typecheck
pnpm --filter @sac/api test
pnpm --filter @sac/web test
pnpm --filter @sac/api build
pnpm --filter @sac/web build

# 5. Commits (prueba y corrección pueden ir juntos o separados)
git status
git add apps/web/src/stores/notifications.store.ts apps/web/src/__tests__/notifications.store.spec.ts
git commit -m "fix(notifications): refresh unread counter after marking as read"

# 6. Subir la rama
git push -u origin fix/notification-counter

# 7. PR hacia staging
gh pr create --base staging --head fix/notification-counter --fill
gh pr view --web

# 8. Esperar CI
gh pr checks --watch

# 9. Revisar el Preview de Vercel (enlace en el comentario del bot en el PR)

# 10. Integrar con Squash and merge (desde GitHub o:)
gh pr merge --squash --delete-branch

# Limpieza y verificación (--delete-branch ya borró la rama local y la remota)
git switch staging
git pull origin staging
git fetch --prune
.\infrastructure\scripts\verify-staging.ps1
```

> Los nombres de archivos son ilustrativos: usa `git status` para ver los reales.
> Buena práctica en correcciones: escribe primero una prueba que reproduzca el error, comprueba que falla, y después corrige. Así el error no vuelve.

---

## 7. Error crítico en producción (`hotfix/*`) y backport

Escenario: los usuarios de producción **no pueden iniciar sesión**. Diagrama: [§14.3](#143-flujo-de-un-hotfix).

> ⚠️ Nunca hagas push directo a `main`, aunque sea urgente. La protección lo bloquea y, además, el PR es lo que garantiza que el CI valide la corrección antes de que llegue a producción. Un PR de hotfix con CI tarda pocos minutos.

### 7.1 Corregir en `main`

```powershell
# 1. Cambiar a main (con el árbol limpio)
Set-Location C:\Users\cesar.morado\Documents\devMorado\SAC
git status
git switch main

# 2. Actualizar main desde origin
git pull origin main

# 3. Crear la rama hotfix desde main
git switch -c hotfix/authentication-failure

# 4. Aplicar la corrección MÍNIMA (solo lo necesario para resolver el incidente)
#    No incluyas refactors ni mejoras: eso va después por el flujo normal.

# 5. Ejecutar pruebas
pnpm install
pnpm --filter @sac/shared-types build
pnpm --filter @sac/api prisma:generate
pnpm typecheck
pnpm --filter @sac/api test
pnpm --filter @sac/web test
pnpm --filter @sac/api build
pnpm --filter @sac/web build

git add apps/api/src/auth/auth.service.ts apps/api/src/auth/auth.service.spec.ts
git commit -m "fix(auth): restore refresh token rotation for active sessions"

# 6. Subir la rama
git push -u origin hotfix/authentication-failure

# 7. PR hacia main
gh pr create --base main --head hotfix/authentication-failure --title "hotfix(auth): restore login for production users" --body "Incidente: los usuarios de producción no pueden iniciar sesión. Causa: ... Corrección: ... Backport a staging pendiente."

# 8. Esperar los checks obligatorios
gh pr checks --watch

# 9. Revisar la corrección: diff mínimo, sin cambios ajenos
gh pr diff

# 10. Integrar mediante PR con Squash and merge
gh pr merge --squash --delete-branch
```

Después del merge, verifica producción (los despliegues son automáticos):

```powershell
gh run list --branch main --limit 3
railway deployment list -e production -s "@sac/api" --limit 3
Invoke-RestMethod https://sacapi-production.up.railway.app/api/v1/health
Invoke-RestMethod https://sacapi-production.up.railway.app/api/v1/health/ready
```

Comprueba también el login real en el frontend de producción (Vercel Production).

### 7.2 Backport: llevar el hotfix a `staging`

Hazlo **inmediatamente** después de verificar producción. El método une `origin/main` en una rama creada desde `staging`, de modo que `staging` reciba *el mismo commit* que está en `main`:

```powershell
git fetch origin
git switch staging
git pull origin staging
git switch -c chore/backport-authentication-failure
git merge origin/main
```

- Si no hay conflictos, Git crea un merge commit (o hace *fast-forward*). Continúa.
- Si hay conflictos (porque `staging` ya cambió esos mismos archivos), resuélvelos como en [§10.4](#104-mi-pull-request-presenta-conflictos), conservando **la corrección del hotfix y los cambios de staging**. Luego `git add <archivos>` y `git commit`.

```powershell
pnpm typecheck
pnpm --filter @sac/api test
pnpm --filter @sac/web test

git push -u origin chore/backport-authentication-failure
gh pr create --base staging --head chore/backport-authentication-failure --title "chore: backport hotfix authentication-failure to staging" --body "Backport del hotfix integrado en main (#NN)."
gh pr checks --watch
```

> ⚠️ Integra el PR de backport con **Create a merge commit**, nunca con squash (§4.3):
>
> ```powershell
> gh pr merge --merge --delete-branch
> ```

**Por qué así y no con `cherry-pick`:** `cherry-pick` copia el *contenido* pero crea un commit distinto. `staging` no contendría el commit de `main`, la regla *rama actualizada* bloquearía el siguiente release y Git podría marcar conflictos con la misma corrección. Uniendo `origin/main` con merge commit, ambas ramas comparten historia.

---

## 8. Liberación a producción (`staging` → `main`)

Diagrama: [§14.4](#144-proceso-de-liberación). **Un merge a `main` despliega producción.** Un CI verde es una condición necesaria, no una orden de liberar: la liberación es siempre una decisión manual tuya.

### 8.1 Cuándo `staging` está listo

- Todas las funcionalidades y correcciones del release están integradas y **no hay PR a medias** que deban entrar.
- El último CI de `staging` está en verde (`gh run list --branch staging --limit 1`).
- Railway `staging` y Vercel Preview de `staging` tienen el último commit desplegado y sano.
- `.\infrastructure\scripts\verify-staging.ps1` pasa.
- QA manual de los flujos afectados (login, caseta, invitaciones QR, notificaciones, aislamiento entre residenciales).
- Si hay migraciones: aplicadas y probadas en Neon `staging`, revisadas como aditivas (§11.8).
- No hay hotfixes en `main` pendientes de backport (§8.3).

### 8.2 Comprobar que `staging` está actualizado

```powershell
git fetch origin
git switch staging
git pull origin staging
git status                                   # "up to date with 'origin/staging'"
gh run list --branch staging --limit 3       # último CI de staging en verde
```

### 8.3 Revisar qué incluye el release

```powershell
# Commits que entrarán en producción (staging tiene y main no)
git log --oneline --no-merges origin/main..origin/staging

# Commits que main tiene y staging no — debe estar VACÍO
git log --oneline origin/staging..origin/main

# Archivos y volumen de cambios
git diff --stat origin/main...origin/staging

# ¿Hay migraciones nuevas?
git diff --name-only origin/main...origin/staging -- apps/api/prisma/migrations
```

Si `origin/staging..origin/main` **no está vacío**, `main` tiene commits que `staging` no tiene (un hotfix sin backport o un release sin sincronizar). Haz primero el backport/sincronización (§7.2 o §8.8); si no, el PR de release aparecerá como *out-of-date* y no podrás integrarlo.

### 8.4 Migraciones antes del merge

Como Railway despliega la API en cuanto el merge llega a `main` (y el CI pasa), **el esquema de producción debe estar listo antes del merge**. Por eso las migraciones deben ser **aditivas** (el código anterior sigue funcionando con el esquema nuevo) y se aplican con el procedimiento controlado de [§11.8.4](#1184-procedimiento-controlado-para-producción) **antes** de integrar el PR de release. Si el release no incluye migraciones, sáltate este paso.

### 8.5 Crear el PR de release

```powershell
gh pr create --base main --head staging --title "release: v0.2.0" --body "Cambios validados en staging:`n- feat(visitors): ...`n- fix(notifications): ...`n`nMigraciones: ninguna / <lista>`nQA: verify-staging.ps1 OK"
```

(En PowerShell, `` `n `` dentro de comillas dobles es un salto de línea.)

### 8.6 Verificar CI y aprobar manualmente

```powershell
gh pr checks --watch
gh pr view --web
```

Revisa en GitHub la lista de commits y *Files changed* del PR de release. Confirma la checklist de release ([§13.2](#132-checklist-de-release-a-producción-staging--main)). Con `0` aprobaciones requeridas, GitHub no te pedirá una aprobación formal: **la aprobación es tu decisión consciente** de pulsar el botón. Elige un momento con poco tráfico y en el que puedas vigilar el despliegue.

### 8.7 Integrar con merge commit

En la flecha del botón elige **Create a merge commit** (no squash, no rebase). Por CLI:

```powershell
gh pr merge --merge
```

> ⚠️ **No** uses `--delete-branch` en el PR de release: borraría `staging` (la protección `allow_deletions: false` lo impide, pero no lo intentes).

**Qué sucede después del merge:**

1. GitHub Actions ejecuta el CI sobre `main` (`push`).
2. Railway `production` despliega `@sac/api` desde `main` **cuando los checks están verdes** (`checkSuites: true`) y si el release toca algún `watchPattern`.
3. Vercel construye `sac-web` en **Production** desde `main`.
4. Los servicios heredados `@sac/web` de Railway también pueden reaccionar (hallazgo 4).

Etiqueta la versión:

```powershell
git fetch origin
git tag -a v0.2.0 origin/main -m "Release v0.2.0"
git push origin v0.2.0
```

### 8.8 Sincronizar `main` → `staging` (después de cada release)

El merge commit del release existe en `main` pero no en `staging`. Con `strict: true`, el **siguiente** PR de release saldría *out-of-date* y el botón *Update branch* no podría arreglarlo (escribiría directamente en `staging`, que está protegida). Sincroniza en cuanto termines el release:

```powershell
git fetch origin
git switch staging
git pull origin staging
git switch -c chore/sync-main-v0.2.0
git merge origin/main                      # normalmente fast-forward, sin conflictos
git push -u origin chore/sync-main-v0.2.0
gh pr create --base staging --head chore/sync-main-v0.2.0 --title "chore: sync main into staging after v0.2.0" --body "Sincroniza el merge commit del release v0.2.0."
gh pr checks --watch
gh pr merge --merge --delete-branch        # SIEMPRE merge commit
```

Este PR no cambia archivos; solo alinea el historial.

### 8.9 Comprobar producción

```powershell
# CI en main
gh run list --branch main --limit 3

# Railway production
railway deployment list -e production -s "@sac/api" --limit 5
railway logs -e production -s "@sac/api" -d -n 100

# Vercel: el deployment más reciente marcado como "Production" debe estar "Ready"
vercel ls sac-web

# Salud de la API de producción
Invoke-RestMethod https://sacapi-production.up.railway.app/api/v1/health         # liveness: status "ok"
Invoke-RestMethod https://sacapi-production.up.railway.app/api/v1/health/ready   # readiness: database "up"
```

Operaciones críticas a validar manualmente: inicio y cierre de sesión, cambio de residencial/tenant, registro de visitante, generación y escaneo de invitación QR, registro de acceso en caseta, recepción de notificación en tiempo real, PWA (`/manifest.webmanifest`, `/sw.js`).

Si algo falla: rollback según [`PRODUCTION_READINESS.md`](./PRODUCTION_READINESS.md) (Vercel: promover el deployment anterior; Railway: redeploy del deployment anterior) y corrección por `hotfix/*`.

---

## 9. Referencia de comandos Git

### 9.1 Consultar

| Comando | Qué hace | Ejemplo |
|---|---|---|
| `git status` | Rama actual, cambios preparados, no preparados y sin seguimiento; si vas adelantado/atrasado respecto al remoto. | `git status` |
| `git branch` | Lista ramas **locales**; `*` marca la actual. | `git branch` |
| `git branch -a` | Lista ramas locales **y remotas** (`remotes/origin/...`). | `git branch -a` |
| `git branch --show-current` | Solo el nombre de la rama actual. | |
| `git log` | Historial de commits. | `git log --oneline --graph -15` |
| `git log A..B` | Commits que están en B y no en A. | `git log --oneline origin/main..origin/staging` |
| `git diff` | Cambios no preparados (*working tree* vs. *staging area*). | `git diff` |
| `git diff --staged` | Lo que entrará en el próximo commit. | |
| `git diff A...B` | Cambios de B desde que se separó de A. | `git diff --stat origin/staging...HEAD` |
| `git show <commit>` | Detalle de un commit. | `git show 71c9bfa --stat` |

### 9.2 Moverse entre ramas

| Comando | Qué hace |
|---|---|
| `git switch <rama>` | Cambia a una rama existente. |
| `git switch -c <rama>` | Crea una rama desde la actual y cambia a ella. |
| `git switch -c <rama> origin/staging` | Crea una rama desde la versión remota exacta (sin depender de tu `staging` local). |

> `git checkout` hace lo mismo y más (también restaura archivos), por eso es fácil equivocarse. Este manual usa `git switch` para ramas y `git restore` para archivos (Git ≥ 2.23; tienes 2.56).

### 9.3 Sincronizar con GitHub

| Comando | Qué hace |
|---|---|
| `git fetch` | Descarga commits y ramas remotas **sin tocar tus ramas ni tus archivos**. Siempre seguro. |
| `git fetch --prune` | Además elimina referencias `origin/*` de ramas borradas en GitHub. |
| `git pull origin <rama>` | `fetch` + `merge` de esa rama remota en tu rama actual. Modifica tu rama. |
| `git push` | Sube tus commits a la rama remota enlazada (upstream). |
| `git push -u origin <rama>` | Primer push: crea la rama remota y la enlaza. |
| `git push origin --delete <rama>` | Borra una rama remota. |

**`fetch` vs. `pull`:** `fetch` solo *mira* lo que hay en GitHub; `pull` lo *incorpora* a tu rama. Si dudas, `git fetch` y luego `git log`/`git status` para decidir.

### 9.4 Guardar cambios

| Comando | Qué hace |
|---|---|
| `git add <archivo>` | Prepara un archivo para el próximo commit. |
| `git add -p` | Prepara por fragmentos, de forma interactiva. |
| `git add .` | Prepara todo lo del directorio actual (revisa `git status` antes). |
| `git commit -m "<mensaje>"` | Crea un commit con lo preparado. |
| `git commit --amend` | Rehace el último commit (mensaje o contenido). ⚠️ Solo si aún no lo subiste. |
| `git stash` | Guarda temporalmente los cambios sin commit y deja el árbol limpio. |
| `git stash push -u -m "<nota>"` | Igual, incluyendo archivos sin seguimiento y con descripción. |
| `git stash list` | Lista los stashes. |
| `git stash pop` | Recupera el último stash y lo elimina de la lista (si hay conflicto, el stash no se elimina). |
| `git stash apply` | Recupera el stash pero lo conserva en la lista. |

### 9.5 Integrar

| Comando | Qué hace |
|---|---|
| `git merge <rama>` | Une otra rama en la actual. Úsalo para actualizar tu feature con `origin/staging` o en backports. |
| `git merge --abort` | Cancela un merge con conflictos y vuelve al estado anterior. |
| `git cherry-pick <commit>` | Copia un commit a la rama actual (con otro hash). |
| `git revert <commit>` | Crea un commit nuevo que deshace otro. **Seguro en ramas compartidas.** |

### 9.6 Deshacer y borrar

| Comando | Qué hace | Riesgo |
|---|---|---|
| `git restore <archivo>` | Descarta cambios **no preparados** de un archivo. | ⚠️ Los cambios descartados no se recuperan. |
| `git restore --staged <archivo>` | Quita un archivo del área de preparación (conserva tus cambios). | Seguro. |
| `git reset --soft HEAD~1` | Deshace el último commit y deja sus cambios preparados. | Seguro si no lo subiste. |
| `git reset HEAD~1` | Deshace el último commit y deja sus cambios sin preparar (`--mixed`). | Seguro si no lo subiste. |
| `git reset --hard <ref>` | Mueve la rama y **sobrescribe** tus archivos con `<ref>`. | 🛑 **Destructivo**: borra cambios sin commit. |
| `git branch -d <rama>` | Borra una rama local **ya integrada**. Git se niega si no lo está. | Seguro. |
| `git branch -D <rama>` | Borra una rama local **aunque no esté integrada**. | 🛑 Los commits no subidos se pierden (recuperables un tiempo con `git reflog`). |

### 9.7 Comandos que se parecen

| Par | Diferencia |
|---|---|
| `fetch` / `pull` | `fetch` descarga sin modificar; `pull` descarga e integra. |
| `switch` / `checkout` | `switch` solo cambia ramas; `checkout` también sobrescribe archivos. |
| `restore` / `reset` | `restore` actúa sobre **archivos**; `reset` mueve **la rama** (y según el modo, los archivos). |
| `reset` / `revert` | `reset` reescribe historial (solo local); `revert` añade un commit que deshace (sirve para lo ya subido). |
| `branch -d` / `branch -D` | `-d` verifica que esté integrada; `-D` borra sin verificar. |
| `stash pop` / `stash apply` | `pop` elimina el stash al aplicarlo; `apply` lo conserva. |
| `merge` / `rebase` | `merge` une historias con un commit de unión; `rebase` reescribe tus commits encima de otra rama (requiere force push si ya subiste). En SAC se prefiere `merge` para actualizar ramas. |

### 9.8 Comandos de GitHub CLI (`gh`) usados en el flujo

| Comando | Uso |
|---|---|
| `gh pr create --base <destino> --head <origen> --fill` | Crear PR. |
| `gh pr view [--web]` | Ver PR (en terminal o navegador). |
| `gh pr checks --watch` | Seguir los checks en vivo. |
| `gh pr diff` | Ver el diff del PR. |
| `gh pr update-branch` | Equivale al botón *Update branch*. |
| `gh pr merge --squash --delete-branch` | Integrar feature/fix/chore/hotfix. |
| `gh pr merge --merge` | Integrar release, backport o sincronización. |
| `gh pr edit --base staging` | Cambiar la rama destino de un PR. |
| `gh pr list` / `gh pr status` | PR abiertos / PR relacionados contigo. |
| `gh run list --branch <rama>` | Ejecuciones recientes del CI. |
| `gh run view <id> --log-failed` | Logs de los pasos que fallaron. |
| `gh run rerun <id> --failed` | Reintentar jobs fallidos. |

---

## 10. Situaciones problemáticas y cómo resolverlas

Regla de oro: **antes de intentar arreglar algo, ejecuta `git status` y lee lo que dice.** Git casi siempre sugiere el comando correcto.

### 10.1 Me equivoqué y creé una feature desde `main`

**Qué pasó:** tu rama no contiene lo integrado en `staging` desde el último release; el PR hacia `staging` mostraría diferencias o conflictos ajenos.

**Si aún no hiciste commits:** cámbiala de base sin perder tus archivos modificados:

```powershell
git stash push -u -m "trabajo de feature/qr-invitations"
git switch staging
git pull origin staging
git branch -D feature/qr-invitations       # la rama equivocada no tenía commits propios
git switch -c feature/qr-invitations
git stash pop
```

**Si ya hiciste commits:** crea la rama correcta y copia tus commits:

```powershell
git log --oneline origin/main..feature/qr-invitations   # anota tus commits (del más antiguo al más reciente)
git switch staging
git pull origin staging
git switch -c feature/qr-invitations-v2
git cherry-pick <commit-1> <commit-2>                   # en orden cronológico
```

Si ya habías subido la rama, abre el PR desde `feature/qr-invitations-v2`, cierra el anterior y borra la rama equivocada (`git push origin --delete feature/qr-invitations`).

### 10.2 Tengo cambios locales sin commit

**Qué pasó:** tienes modificaciones en el árbol de trabajo. Decide una de tres opciones:

```powershell
git status
git diff

# a) Pertenecen a la rama actual → commit
git add <archivos>
git commit -m "feat(visitors): ..."

# b) Son de otra cosa o quieres apartarlos → stash
git stash push -u -m "descripcion"

# c) No sirven → descartarlos (⚠️ irreversible)
git restore <archivo>          # cambios en archivos con seguimiento
git clean -n                   # SIMULA qué archivos sin seguimiento se borrarían
git clean -f                   # 🛑 los borra de verdad
```

### 10.3 Necesito actualizar mi feature con lo último de `staging`

**Qué pasó:** se integraron otros PR en `staging` desde que creaste tu rama; tu PR aparece *out-of-date* o necesitas código nuevo.

```powershell
git status                     # árbol limpio
git fetch origin
git merge origin/staging       # estando en tu feature
# resolver conflictos si los hay (§10.4)
pnpm install                   # si cambió pnpm-lock.yaml
pnpm typecheck
git push
```

Alternativa sin terminal: botón **Update branch** en el PR (luego `git pull` en local).

**Por qué `merge` y no `rebase`:** el merge no reescribe commits ya subidos, así que no necesitas `--force`. Como la feature se integrará con squash, el merge commit intermedio no aparecerá en `staging`.

### 10.4 Mi Pull Request presenta conflictos

**Qué pasó:** tu rama y `staging` modificaron las mismas líneas. Se resuelve en tu rama, nunca en `staging`:

```powershell
git switch feature/qr-invitations
git fetch origin
git merge origin/staging
git status                     # lista "both modified"
```

Abre cada archivo en conflicto. Verás:

```text
<<<<<<< HEAD
tu versión
=======
la versión de staging
>>>>>>> origin/staging
```

Deja el código correcto (a menudo una combinación de ambos), elimina los marcadores y:

```powershell
git add <archivo-resuelto>
pnpm typecheck
pnpm --filter @sac/api test
pnpm --filter @sac/web test
git commit                     # Git propone el mensaje del merge
git push
```

- **Conflicto en `pnpm-lock.yaml`:** no lo edites a mano. Toma la versión de staging y regenera: `git checkout --theirs pnpm-lock.yaml; pnpm install; git add pnpm-lock.yaml`.
- **Conflicto en migraciones Prisma:** no edites migraciones ya integradas. Si dos ramas crearon migraciones, la tuya debe tener fecha posterior; si hace falta, vuelve a generarla sobre el esquema actualizado (§11.8).
- **Para cancelar y volver al estado previo:** `git merge --abort`.

### 10.5 GitHub Actions falla o `CI Quality Gate` está en rojo

**Qué pasó:** `CI Quality Gate` solo refleja el resultado de `API (...)` y `Web (...)`. Busca cuál falló:

```powershell
gh pr checks
gh run list --branch feature/qr-invitations --limit 3
gh run view <run-id> --log-failed
```

Reprodúcelo en local con el mismo paso que falló:

| Paso que falla | Comando local |
|---|---|
| `Install dependencies` | `pnpm install --frozen-lockfile` → normalmente `pnpm-lock.yaml` no está actualizado: ejecuta `pnpm install` y haz commit del lock. |
| `Build @sac/shared-types` | `pnpm --filter @sac/shared-types build` |
| `Generate Prisma Client` | `pnpm --filter @sac/api prisma:generate` |
| `Typecheck ...` | `pnpm --filter <paquete> typecheck` |
| `Run @sac/api ... tests` | `pnpm --filter @sac/api test` |
| `Run @sac/web tests` | `pnpm --filter @sac/web test` |
| `Build @sac/api` / `Build @sac/web` | `pnpm --filter @sac/api build` / `pnpm --filter @sac/web build` |

Corrige, haz commit y `git push`: el CI se relanza solo. Si fue un fallo transitorio (red, runner): `gh run rerun <run-id> --failed`.

> Pasa en local pero falla en CI: suele deberse a un archivo sin commit, a `@sac/shared-types` sin compilar en local (en CI siempre se compila desde cero) o a diferencias de mayúsculas en rutas de importación (Windows no distingue mayúsculas; Linux sí).

### 10.6 Vercel Preview falla

```powershell
vercel ls sac-web                                  # localiza el deployment "Error"
vercel inspect <url-del-deployment> --logs         # log del build
```

Causas habituales y comprobación local:

```powershell
pnpm install --frozen-lockfile --filter @sac/web...
pnpm --filter @sac/shared-types build
pnpm --filter @sac/web build
```

- Error de `vue-tsc` → error de tipos en `apps/web`.
- El build funciona pero la app no llega a la API → `VITE_API_URL` del entorno (se incrusta al compilar; tras cambiarla hay que **redeplegar**).
- Diferencia de Node (Vercel 26.x vs. CI 22, hallazgo 9).

Vercel no es check obligatorio: un Preview roto no bloquea el merge, pero **no integres** sin entender por qué falló.

### 10.7 Railway no despliega después de un merge

```powershell
railway deployment list -e staging -s "@sac/api" --limit 5
```

| Estado | Significado | Acción |
|---|---|---|
| `SKIPPED` | Ningún archivo del commit coincide con `watchPatterns`. | Normal si solo cambiaste docs, CI o `apps/web` (§11.4). |
| No aparece aún / esperando | `checkSuites: true`: Railway espera a que el CI del commit termine en verde. | `gh run list --branch staging --limit 1`. Si el CI de `staging` falló, Railway no desplegará. |
| `FAILED` | Falló el build del Dockerfile. | `railway logs -e staging -s "@sac/api" -b` |
| `CRASHED` | Compiló pero el proceso no arranca (variables faltantes, BD inaccesible). | `railway logs -e staging -s "@sac/api" -d` |

Comprueba además que el trigger del entorno apunte a la rama correcta (tabla §1.4). Para forzar un redeploy del último deployment: `railway deployment redeploy -e staging -s "@sac/api"` (afecta a ese entorno; nunca lo hagas en `production` sin intención).

### 10.8 Hice un commit incorrecto

| Situación | Solución |
|---|---|
| Mensaje incorrecto, **no subido** | `git commit --amend -m "fix(visitors): mensaje correcto"` |
| Olvidé un archivo, **no subido** | `git add <archivo>; git commit --amend --no-edit` |
| Commit equivocado, **no subido** | `git reset --soft HEAD~1` (los cambios quedan preparados para rehacer el commit) |
| Commit en la rama equivocada, **no subido** | Anota el hash (`git log --oneline -1`), `git reset --soft HEAD~1`, `git stash`, cambia de rama, `git stash pop` y haz commit allí. |
| Ya subido a **tu** rama `feature/*` | Lo más seguro: `git revert <commit>` y `git push`. (Reescribir con `reset` + `git push --force-with-lease` solo en tu rama personal, nunca en `main`/`staging`.) |
| Ya integrado en `staging`/`main` | §10.10 |

> Commit con un secreto: no basta con revertirlo; el secreto quedó en el historial y en GitHub (repositorio **público**). **Rota el secreto inmediatamente** en la plataforma correspondiente (Neon, Railway, Resend, VAPID, JWT) y después elimínalo del código.

### 10.9 Mi rama local está desactualizada o divergió

```powershell
git fetch origin
git status
```

- *Your branch is behind ... can be fast-forwarded* → `git pull`.
- *Your branch is ahead* → tienes commits sin subir: `git push` (en `main`/`staging` locales esto no debería ocurrir).
- *have diverged* en `staging` o `main` local (hiciste commits locales por error): mueve esos commits a una rama y alinea la rama permanente con el remoto:

```powershell
git switch staging
git switch -c feature/rescate-commits       # conserva tus commits en una rama nueva
git switch staging
git reset --hard origin/staging             # 🛑 alinea staging local con GitHub
```

### 10.10 Necesito revertir un commit ya integrado

Nunca reescribas `staging` ni `main`. Crea un commit que deshaga el cambio y llévalo por PR.

**Revertir un squash en `staging`:**

```powershell
git switch staging
git pull origin staging
git log --oneline -10                       # localiza el commit, p. ej. a1b2c3d
git switch -c fix/revert-qr-invitations
git revert a1b2c3d
git push -u origin fix/revert-qr-invitations
gh pr create --base staging --head fix/revert-qr-invitations --fill
```

**Revertir un release en `main` (merge commit):** usa una rama `hotfix/*` desde `main` y `-m 1` (conserva el lado de `main`):

```powershell
git switch main
git pull origin main
git switch -c hotfix/revert-release-v0.2.0
git revert -m 1 <hash-del-merge-commit>
git push -u origin hotfix/revert-release-v0.2.0
gh pr create --base main --head hotfix/revert-release-v0.2.0 --fill
```

Después haz backport a `staging` (§7.2). ⚠️ Cuando quieras volver a liberar esos cambios, Git los considerará "ya integrados": tendrás que **revertir el revert** en `staging`.

### 10.11 Quiero abandonar una rama que ya no necesito

```powershell
gh pr close feature/old-idea --comment "Descartado: ..."   # si tenía PR abierto
git switch staging
git branch -D feature/old-idea                            # 🛑 -D porque no está integrada
git push origin --delete feature/old-idea
```

Si quizá la retomes, no la borres en remoto: queda como referencia.

### 10.12 Git dice que hay cambios sin guardar al cambiar de rama

Mensaje típico: *Your local changes to the following files would be overwritten by checkout*.

**Qué pasó:** Git protege tus cambios: cambiar de rama los sobrescribiría. Resuélvelo con §10.2 (commit, stash o descartar) y vuelve a intentarlo. No uses `git switch -f` ni `git checkout -f`: descartan los cambios.

### 10.13 Necesito cambiar de rama sin perder mi trabajo

Ejemplo: estás en `feature/qr-invitations` y debes atender un hotfix urgente.

```powershell
git stash push -u -m "WIP qr-invitations: validacion de fecha"
git switch main
git pull origin main
git switch -c hotfix/authentication-failure
# ... resolver el hotfix ...
git switch feature/qr-invitations
git stash list
git stash pop
```

Alternativa: un commit temporal en tu rama (`git commit -m "wip: ..."`) que luego desaparecerá con el squash.

---

## 11. Particularidades técnicas de SAC

### 11.1 Qué despliega cada cambio

| Cambias… | CI (en PR a `staging`/`main`) | Railway `@sac/api` | Vercel `sac-web` |
|---|---|---|---|
| `apps/api/**` | API + Web | **Despliega** | Preview / Production se construye igualmente* |
| `apps/web/**` | API + Web | `SKIPPED` | **Despliega** |
| `packages/shared-types/**` | API + Web | **Despliega** | **Despliega** |
| `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`, `tsconfig.base.json` | API + Web | **Despliega** | Despliega |
| `railway.json` | API + Web | **Despliega** | Despliega |
| `docs/**`, `.github/**`, `infrastructure/**`, `README.md` | API + Web | `SKIPPED` | Despliega |

\* Vercel no tiene *Ignored Build Step* configurado: construye en cada push de cualquier rama.

### 11.2 `apps/api`, `apps/web` y `packages/shared-types`

- **`apps/api`**: cualquier cambio redespliega la API en Railway (`staging` tras merge a `staging`; `production` tras merge a `main`). Revisa siempre guards, contexto de tenant, RLS y si el cambio necesita migración.
- **`apps/web`**: Vite incrusta las variables `VITE_*` en el build. Cambiar `VITE_API_URL` en Vercel requiere redeploy. Los cambios de PWA (`sw.js`, manifest) se cachean en el navegador: prueba en ventana privada.
- **`packages/shared-types`**: lo usan API y Web. Un cambio de tipo puede romper a ambos; por eso el CI compila `shared-types` antes de todo. Después de cambiarlo en local, ejecuta `pnpm build:types` antes de `typecheck`. Un cambio aquí despliega la API y el frontend: trátalo como cambio de contrato entre ambos.

### 11.3 Cuándo se ejecuta el CI

- Al **abrir o actualizar un PR** hacia `staging` o `main` (cada `git push` a la rama del PR).
- Tras cada **merge** a `staging` o `main` (evento `push`).
- **No** se ejecuta al subir una rama sin PR, ni en PR hacia otras ramas.

### 11.4 `watchPatterns` de Railway y deployments `SKIPPED`

Railway compara los archivos modificados del commit con los `watchPatterns` de [`railway.json`](../railway.json). Si ninguno coincide, crea el deployment con estado **`SKIPPED`** y mantiene el anterior activo.

**Un `SKIPPED` no es un error:** significa "no hay nada nuevo para la API". Ejemplo real: los merges `5ad0a96` (scripts de infraestructura) y `71c9bfa` (CI y documentación) aparecen como `SKIPPED` en Railway `staging`, mientras la API sigue sirviendo `6cdf3b2`.

Es un problema solo si esperabas un despliegue: por ejemplo, si cambiaste un archivo de la raíz que la API usa y que no está en `watchPatterns`. En ese caso, añade la ruta a `railway.json` mediante un PR `chore/*`.

### 11.5 Previews de Vercel

- Cada push a una rama distinta de `main` genera un deployment **Preview** con URL única; si la rama tiene PR, el bot de Vercel comenta el enlace.
- La rama `staging` tiene el alias estable `https://sac-web-git-staging-adrian-morados-projects.vercel.app`.
- Los Preview requieren sesión en Vercel (*Deployment Protection*), salvo que configures un *bypass*.
- Los Preview de ramas distintas de `staging` usan el `VITE_API_URL` compartido con Production (hallazgo 2).

### 11.6 Variables por entorno

| Entorno | Backend (Railway `@sac/api`) | Frontend (Vercel) | Base de datos |
|---|---|---|---|
| Local | `apps/api/.env` (no versionado) | `apps/web/.env` (no versionado) | Neon `development` |
| Staging | Variables del entorno Railway `staging` | `VITE_API_URL` — Preview (`staging`) | Neon `staging` |
| Producción | Variables del entorno Railway `production` | `VITE_API_URL` — Production | Neon `production` |

Lista de variables del backend: [`infrastructure/README.md` §3](../infrastructure/README.md). Cada entorno tiene **sus propios** `DATABASE_URL`, `JWT_SECRET`, `JWT_REFRESH_SECRET`, `RESEND_API_KEY` y par VAPID. **Nunca copies un secreto de un entorno a otro.**

### 11.7 Evitar que una variable de producción termine en Preview

- Al crear una variable en Vercel, marca **solo** el entorno al que corresponde. Una variable de producción se marca únicamente como **Production**.
- Para Preview, usa valores de staging; si una rama necesita un valor distinto, acótala con *Git Branch*.
- Revisa los ámbitos con `vercel env ls` (muestra entornos y rama, no valores).
- En el frontend solo deben existir variables **públicas** (`VITE_*` acaba en el JavaScript del navegador). Ningún secreto va en Vercel.
- Corregir el hallazgo 2 es el paso pendiente para cumplir esta regla.

### 11.8 Migraciones Prisma y base de datos

#### 11.8.1 Entornos de Neon

| Rama Neon | Uso | Quién migra |
|---|---|---|
| `development` | Desarrollo local y E2E | `prisma migrate dev` (crea migraciones) |
| `staging` | QA / Railway staging | `prisma migrate deploy` (aplica migraciones existentes) |
| `production` | Residenciales reales | `prisma migrate deploy`, solo con el procedimiento controlado |

#### 11.8.2 Crear una migración (en tu rama `feature/*`)

1. **Confirma a qué base apunta tu `.env` antes de cualquier comando Prisma.** Este comando muestra solo el host, sin la contraseña:

   ```powershell
   $line = Get-Content apps\api\.env | Where-Object { $_ -match '^DATABASE_URL=' }
   ([uri](($line -replace '^DATABASE_URL=', '').Trim('"'))).Host
   ```

   Compara el host (`ep-...`) con la rama `development` en la consola de Neon. **Si coincide con `production` o `staging`, detente.**

2. Modifica `apps/api/prisma/schema.prisma` y genera la migración:

   ```powershell
   pnpm --filter @sac/api exec prisma migrate dev --name add_visitor_vehicle_plate
   ```

3. Revisa el SQL generado en `apps/api/prisma/migrations/<fecha>_<nombre>/migration.sql`. Busca operaciones destructivas:

   ```powershell
   Select-String -Path apps\api\prisma\migrations\*\migration.sql -Pattern 'DROP|TRUNCATE|DELETE|RENAME|ALTER COLUMN|SET NOT NULL'
   ```

4. Si la tabla es multi-tenant, comprueba que las políticas RLS cubren la tabla o columna nueva (ver `apps/api/prisma/rls-policies.sql` y `test/rls-runtime.e2e-spec.ts`) y ejecuta `pnpm test:api:e2e` contra `development`.
5. Haz commit del `schema.prisma` **y** de la carpeta de migración en el mismo commit.

#### 11.8.3 Reglas

- `prisma migrate dev` (`pnpm prisma:migrate`) **solo** contra Neon `development`. Puede proponer **resetear** la base: en cualquier otro entorno sería destructivo.
- **Nunca** edites ni borres una migración ya integrada en `staging` o `main`: crea una nueva.
- Las migraciones deben ser **aditivas** (añadir tablas, columnas *nullable* o con valor por defecto, índices). Renombrar o eliminar columnas se hace en varias fases (añadir → migrar datos → dejar de usar → eliminar en un release posterior).
- Una migración destructiva requiere revisión adicional explícita, respaldo verificado y mención en el PR de release.
- El Dockerfile **no** ejecuta migraciones: nada se migra solo al desplegar.
- No compartas secretos entre entornos ni pegues cadenas de conexión en commits, PR, issues o chats.

#### 11.8.4 Procedimiento controlado para producción

Aplica solo durante un release que incluya migraciones, **antes** del merge a `main` (§8.4), y después de haberlas aplicado y validado en Neon `staging`:

1. Respaldo previo (Neon *snapshot*/PITR o `pg_dump` cifrado según [`PRODUCTION_READINESS.md`](./PRODUCTION_READINESS.md)).
2. Cargar la cadena **directa** (sin `-pooler`) de Neon `production` solo en la sesión actual de PowerShell, sin escribirla en archivos ni en el historial:

   ```powershell
   $sec = Read-Host "DIRECT_URL de Neon production" -AsSecureString
   $env:DATABASE_URL = [System.Net.NetworkCredential]::new('', $sec).Password
   ```

   (Las variables ya definidas en el proceso tienen prioridad sobre `apps/api/.env`. Ver hallazgo 7 sobre `DIRECT_URL`.)

3. Revisar y aplicar:

   ```powershell
   git switch staging
   git pull origin staging
   pnpm --filter @sac/api exec prisma migrate status      # lista las pendientes
   pnpm --filter @sac/api prisma:deploy                    # aplica solo migraciones existentes
   pnpm --filter @sac/api exec prisma migrate status      # "Database schema is up to date!"
   ```

4. Limpiar la sesión:

   ```powershell
   Remove-Item Env:DATABASE_URL
   Remove-Variable sec
   ```

5. Continuar con el PR de release (§8.5).

---

## 12. Convenciones de commits

SAC usa [Conventional Commits](https://www.conventionalcommits.org/es/v1.0.0/):

```text
<tipo>(<ámbito>): <descripción en imperativo, minúsculas, sin punto final>

[cuerpo opcional: qué y por qué]

[pie opcional: BREAKING CHANGE, referencias]
```

| Tipo | Cuándo | Ejemplo SAC |
|---|---|---|
| `feat` | Nueva funcionalidad | `feat(invitations): generate signed QR invitations for visitors` |
| `fix` | Corrección de un error | `fix(notifications): refresh unread counter after marking as read` |
| `chore` | Mantenimiento sin cambio funcional | `chore(deps): update prisma to 6.7.0` |
| `docs` | Solo documentación | `docs(git): add developer git workflow guide` |
| `refactor` | Reestructura sin cambiar el comportamiento | `refactor(visitors): extract tenant filter into repository helper` |
| `test` | Añadir o corregir pruebas | `test(access-control): cover cross-tenant exit validation` |
| `perf` | Mejora de rendimiento | `perf(access-events): add index on residential_id and created_at` |
| `build` | Sistema de build, Docker, dependencias de build | `build(api): use multi-stage Dockerfile for smaller image` |
| `ci` | Workflows de GitHub Actions | `ci: cache pnpm store in quality gate` |

**Ámbitos habituales:** `auth`, `visitors`, `invitations`, `access-control`, `notifications`, `residents`, `residentials`, `vehicles`, `properties`, `users`, `realtime`, `pwa`, `api`, `web`, `shared-types`, `prisma`, `ci`, `infra`, `deps`.

**Cómo escribir buenos mensajes:**

- Imperativo y concreto: `add`, `fix`, `remove`, `prevent`… → "qué hace el commit si se aplica".
- Describe el efecto, no el archivo: ✅ `fix(auth): prevent login with expired resident validity` · ❌ `fix: cambios en auth.service.ts`.
- Una idea por commit. Si necesitas "y" en el mensaje, probablemente son dos commits.
- Cambio incompatible (p. ej. un endpoint cambia de contrato): añade `!` y un pie:

  ```text
  feat(api)!: require residentialId in access event payload

  BREAKING CHANGE: los clientes deben enviar residentialId en POST /access-events.
  ```

- Mensaje con cuerpo desde PowerShell (cada `-m` es un párrafo):

  ```powershell
  git commit -m "fix(auth): restore refresh token rotation" -m "La rotacion invalidaba la sesion activa al renovar el token."
  ```

- El título del squash en GitHub también debe seguir el formato (es el que queda en `staging`).

---

## 13. Checklists reutilizables

### 13.1 Checklist de Pull Request (`feature/*`, `fix/*`, `chore/*` → `staging`)

```markdown
- [ ] Rama creada desde `staging` actualizado.
- [ ] Nombre de rama correcto (`feature/`, `fix/`, `chore/` + kebab-case).
- [ ] PR con base `staging`.
- [ ] Código probado localmente (dev:api / dev:web).
- [ ] `pnpm typecheck` aprobado.
- [ ] `pnpm --filter @sac/api test` y `pnpm --filter @sac/web test` aprobados.
- [ ] `pnpm --filter @sac/api build` y `pnpm --filter @sac/web build` aprobados.
- [ ] E2E contra Neon `development` si afecta datos, RLS o multi-tenancy.
- [ ] Sin secretos ni `.env` en el diff.
- [ ] Sin cambios destructivos no autorizados (migraciones, borrado de datos, guards).
- [ ] Migraciones (si hay) aditivas, revisadas y con commit junto al schema.
- [ ] `CI Quality Gate` en verde.
- [ ] Preview de Vercel revisado.
- [ ] Seguridad y aislamiento multi-tenant comprobados.
- [ ] Pull Request revisado (diff completo leído).
- [ ] Merge con **Squash and merge** hacia `staging`.
- [ ] Rama local y remota eliminadas; `verify-staging.ps1` OK.
```

### 13.2 Checklist de release a producción (`staging` → `main`)

```markdown
- [ ] `staging` local actualizado y CI de `staging` en verde.
- [ ] `git log origin/staging..origin/main` vacío (sin hotfix/sync pendientes).
- [ ] Commits del release revisados (`git log --oneline --no-merges origin/main..origin/staging`).
- [ ] Railway staging y Vercel Preview (staging) desplegados con el último commit.
- [ ] `verify-staging.ps1` OK y QA manual de flujos críticos.
- [ ] E2E contra Neon `development`/`staging` OK.
- [ ] Migraciones: ninguna / aditivas, aplicadas en Neon `staging`, respaldo de producción hecho y aplicadas en producción con el procedimiento controlado.
- [ ] Variables nuevas creadas en Railway `production` / Vercel Production (sin reutilizar secretos).
- [ ] PR `staging → main` creado con resumen y lista de cambios.
- [ ] `CI Quality Gate` en verde.
- [ ] Decisión consciente de liberar (momento adecuado, disponible para vigilar).
- [ ] Merge con **Create a merge commit**.
- [ ] CI de `main` verde; Railway production `SUCCESS`; Vercel Production `Ready`.
- [ ] `/api/v1/health` y `/api/v1/health/ready` en 200; operaciones críticas validadas.
- [ ] Tag `vX.Y.Z` creado y publicado.
- [ ] PR de sincronización `main → staging` integrado con merge commit.
```

### 13.3 Checklist de hotfix

```markdown
- [ ] Incidente confirmado en producción y crítico.
- [ ] Rama `hotfix/*` creada desde `main` actualizado.
- [ ] Corrección mínima, con prueba que reproduce el error.
- [ ] PR con base `main`; `CI Quality Gate` en verde.
- [ ] Merge con Squash and merge.
- [ ] Producción verificada (health, readiness, flujo afectado).
- [ ] Backport `chore/backport-*` → `staging` integrado con **merge commit**.
```

---

## 14. Diagramas

### 14.1 Flujo general de ramas

```mermaid
gitGraph
  commit id: "v0.1.0"
  branch staging
  checkout staging
  commit id: "base staging"
  branch feature/qr-invitations
  checkout feature/qr-invitations
  commit id: "feat: QR model"
  commit id: "feat: QR scan"
  checkout staging
  merge feature/qr-invitations id: "squash feature"
  branch fix/notification-counter
  checkout fix/notification-counter
  commit id: "fix: counter"
  checkout staging
  merge fix/notification-counter id: "squash fix"
  checkout main
  branch hotfix/authentication-failure
  checkout hotfix/authentication-failure
  commit id: "fix: auth"
  checkout main
  merge hotfix/authentication-failure id: "squash hotfix"
  checkout staging
  merge main id: "backport (merge commit)"
  checkout main
  merge staging id: "release v0.2.0" tag: "v0.2.0"
  checkout staging
  merge main id: "sync main"
```

> En el diagrama, los merges de `feature/*`, `fix/*` y `hotfix/*` se integran con **squash** (en GitHub se convierten en un único commit). Backport, release y sync usan **merge commit**.

### 14.2 Flujo de una nueva funcionalidad

```mermaid
flowchart TD
  A[git status: árbol limpio] --> B[git switch staging<br/>git pull origin staging]
  B --> C[git switch -c feature/nombre]
  C --> D[Desarrollar + commits pequeños]
  D --> E[Validación local:<br/>typecheck, test, build]
  E --> F[git push -u origin feature/nombre]
  F --> G[gh pr create --base staging]
  G --> H{CI Quality Gate}
  H -- rojo --> I[Leer log, corregir, git push]
  I --> H
  H -- verde --> J[Revisar diff, Vercel Preview,<br/>seguridad y multi-tenancy]
  J --> K{¿Out-of-date?}
  K -- sí --> L[Update branch / git merge origin/staging]
  L --> H
  K -- no --> M[Squash and merge → staging]
  M --> N[CI en staging → Railway staging<br/>+ Vercel Preview staging]
  N --> O[verify-staging.ps1]
  O --> P[Borrar rama local y remota]
```

### 14.3 Flujo de un hotfix

```mermaid
flowchart TD
  A[Incidente crítico en producción] --> B[git switch main<br/>git pull origin main]
  B --> C[git switch -c hotfix/nombre]
  C --> D[Corrección mínima + prueba]
  D --> E[git push -u origin hotfix/nombre]
  E --> F[gh pr create --base main]
  F --> G{CI Quality Gate}
  G -- rojo --> D
  G -- verde --> H[Squash and merge → main]
  H --> I[Railway production + Vercel Production]
  I --> J[Verificar health, ready y flujo afectado]
  J --> K[Desde staging: git switch -c chore/backport-nombre<br/>git merge origin/main]
  K --> L[gh pr create --base staging]
  L --> M{CI Quality Gate}
  M -- verde --> N[Create a merge commit → staging]
```

### 14.4 Proceso de liberación

```mermaid
flowchart TD
  A[staging validado: QA + verify-staging] --> B[git fetch<br/>git log origin/main..origin/staging]
  B --> C{¿origin/staging..origin/main vacío?}
  C -- no --> D[Backport / sync main → staging primero]
  D --> B
  C -- sí --> E{¿Migraciones?}
  E -- sí --> F[Respaldo + prisma migrate deploy<br/>en Neon production controlado]
  E -- no --> G
  F --> G[gh pr create --base main --head staging]
  G --> H{CI Quality Gate}
  H -- verde --> I[Decisión manual de liberar]
  I --> J[Create a merge commit → main]
  J --> K[CI main → Railway production<br/>+ Vercel Production]
  K --> L[Verificar health, ready, operaciones críticas]
  L --> M[git tag vX.Y.Z]
  M --> N[PR chore/sync-main → staging<br/>Create a merge commit]
```

---

## 15. Ejercicios prácticos completos

### Ejercicio A — Nueva funcionalidad: invitaciones QR

Objetivo: añadir la expiración configurable de invitaciones QR (API + Web + tipos compartidos).

```powershell
# 0. Abrir PowerShell y entrar al repositorio
Set-Location C:\Users\cesar.morado\Documents\devMorado\SAC

# 1. Estado
git status
git branch --show-current

# 2. Partir de staging actualizado
git switch staging
git pull origin staging

# 3. Crear la rama
git switch -c feature/qr-invitations

# 4. Preparar el entorno
pnpm install
pnpm build:types
pnpm prisma:generate

# 5. Desarrollar por capas, con commits pequeños
#    a) Tipos compartidos
git add packages/shared-types/src
git commit -m "feat(shared-types): add invitation expiration fields"
pnpm build:types

#    b) API (si hay cambio de esquema, ver §11.8.2; confirma antes el host de DATABASE_URL)
git add apps/api/src/invitations
git commit -m "feat(invitations): support configurable QR expiration"

#    c) Web
git add apps/web/src
git commit -m "feat(web): show QR invitation expiration in resident view"

# 6. Validación local completa
pnpm --filter @sac/shared-types build
pnpm --filter @sac/api prisma:generate
pnpm typecheck
pnpm --filter @sac/api test
pnpm --filter @sac/web test
pnpm --filter @sac/api build
pnpm --filter @sac/web build

# 7. Subir
git push -u origin feature/qr-invitations

# 8. PR hacia staging
gh pr create --base staging --head feature/qr-invitations --fill
gh pr view --web                      # completar la plantilla

# 9. Esperar CI
gh pr checks --watch

# 10. Revisar diff y Preview
gh pr diff

# 11. Si quedó out-of-date
gh pr update-branch
gh pr checks --watch
git pull                               # trae el merge a tu copia local

# 12. Integrar
gh pr merge --squash --delete-branch

# 13. Limpiar y verificar staging (--delete-branch ya borró la rama local y la remota)
git switch staging
git pull origin staging
git fetch --prune
railway deployment list -e staging -s "@sac/api" --limit 3
.\infrastructure\scripts\verify-staging.ps1
```

### Ejercicio B — Corrección: módulo de notificaciones

Objetivo: el contador de no leídas no baja al marcar una notificación como leída.

```powershell
Set-Location C:\Users\cesar.morado\Documents\devMorado\SAC
git status
git switch staging
git pull origin staging
git switch -c fix/notification-counter

pnpm install
pnpm build:types

# 1. Escribir la prueba que reproduce el error y verla fallar
pnpm --filter @sac/web test

# 2. Corregir y verla pasar
pnpm --filter @sac/web test
pnpm --filter @sac/api test
pnpm typecheck
pnpm --filter @sac/web build
pnpm --filter @sac/api build

git status
git add apps/web/src
git commit -m "fix(notifications): refresh unread counter after marking as read"

git push -u origin fix/notification-counter
gh pr create --base staging --head fix/notification-counter --fill
gh pr checks --watch
gh pr diff
gh pr merge --squash --delete-branch          # borra la rama local y la remota

git switch staging
git pull origin staging
git fetch --prune
.\infrastructure\scripts\verify-staging.ps1
```

Como el cambio solo toca `apps/web`, Railway marcará el deployment de la API como `SKIPPED` (esperado) y Vercel actualizará el Preview de `staging`.

### Ejercicio C — Error crítico de autenticación en producción

Objetivo: los usuarios de producción no pueden iniciar sesión.

```powershell
Set-Location C:\Users\cesar.morado\Documents\devMorado\SAC

# 0. Si estabas trabajando en otra cosa, apártala
git status
git stash push -u -m "WIP antes del hotfix de auth"

# 1. Partir de main actualizado
git switch main
git pull origin main
git switch -c hotfix/authentication-failure

# 2. Diagnóstico (solo lectura)
railway logs -e production -s "@sac/api" -d -n 200

# 3. Corrección mínima + prueba
pnpm install
pnpm --filter @sac/shared-types build
pnpm --filter @sac/api prisma:generate
pnpm --filter @sac/api test
pnpm typecheck
pnpm --filter @sac/api build
pnpm --filter @sac/web build

git add apps/api/src/auth
git commit -m "fix(auth): restore login for users with active refresh tokens"

# 4. PR hacia main
git push -u origin hotfix/authentication-failure
gh pr create --base main --head hotfix/authentication-failure --title "hotfix(auth): restore login for production users" --body "Incidente, causa y corrección. Backport a staging pendiente."
gh pr checks --watch
gh pr diff
gh pr merge --squash --delete-branch

# 5. Verificar producción
gh run list --branch main --limit 2
railway deployment list -e production -s "@sac/api" --limit 3
Invoke-RestMethod https://sacapi-production.up.railway.app/api/v1/health
Invoke-RestMethod https://sacapi-production.up.railway.app/api/v1/health/ready
#    + probar el inicio de sesión real en el frontend de producción

# 6. Backport a staging
git fetch origin
git switch staging
git pull origin staging
git switch -c chore/backport-authentication-failure
git merge origin/main
pnpm typecheck
pnpm --filter @sac/api test
git push -u origin chore/backport-authentication-failure
gh pr create --base staging --head chore/backport-authentication-failure --title "chore: backport hotfix authentication-failure to staging" --body "Backport del hotfix integrado en main."
gh pr checks --watch
gh pr merge --merge --delete-branch           # MERGE COMMIT, no squash

# 7. Limpieza (--delete-branch ya borró las ramas hotfix y backport, locales y remotas)
git switch staging
git pull origin staging
git fetch --prune

# 8. Retomar el trabajo apartado
git switch feature/qr-invitations
git stash pop
```

---

## 16. Glosario

| Término | Definición |
|---|---|
| **Backport** | Llevar una corrección integrada en `main` a `staging` (en SAC, uniendo `origin/main` con merge commit). |
| **Base / head** | En un PR, *base* es la rama destino y *head* la rama con los cambios. |
| **Branch protection** | Reglas de GitHub que impiden push directo, exigen PR y checks, etc. |
| **Check / status check** | Resultado de un job de CI asociado a un commit. |
| **Cherry-pick** | Copiar un commit concreto a otra rama (crea un commit nuevo). |
| **CI (Integración continua)** | Validación automática (typecheck, tests, build) en cada PR y merge. |
| **Commit** | Instantánea del código con mensaje, autor y padre(s). |
| **Conflicto** | Dos ramas modificaron las mismas líneas; Git no sabe cuál conservar. |
| **Deployment** | Publicación de una versión en Railway o Vercel. |
| **Fast-forward** | Merge en el que la rama solo avanza su puntero, sin commit de unión. |
| **Fetch** | Descargar información del remoto sin modificar tus ramas. |
| **Force push** | Sobrescribir una rama remota con otra historia. Prohibido en `main`/`staging`. |
| **HEAD** | El commit (y la rama) en el que estás. |
| **Merge commit** | Commit con dos padres que une dos historias. |
| **Migración** | Script SQL versionado que cambia el esquema de la base de datos (Prisma). |
| **Multi-tenant** | Varios residenciales comparten la aplicación con datos aislados (en SAC, contexto de tenant + RLS). |
| **Origin** | Nombre del remoto principal (GitHub). |
| **Preview** | Deployment de Vercel para ramas distintas de la de producción. |
| **Pull Request (PR)** | Propuesta de integrar una rama en otra, con revisión y checks. |
| **Quality Gate** | Check `CI Quality Gate`: verde solo si API y Web pasan. |
| **Rebase** | Reaplicar commits encima de otra base (reescribe historia). |
| **Release** | Liberación de `staging` a `main` (producción). |
| **Revert** | Commit que deshace los cambios de otro. |
| **RLS** | *Row Level Security* de PostgreSQL: aísla filas por tenant a nivel de base de datos. |
| **SKIPPED** | Deployment de Railway omitido porque ningún archivo coincide con `watchPatterns`. |
| **Squash and merge** | Integrar un PR como un único commit. |
| **Stash** | Almacén temporal de cambios sin commit. |
| **Staging area (índice)** | Lo preparado con `git add` para el próximo commit. (No confundir con la rama `staging`.) |
| **Strict (rama actualizada)** | Regla que exige que el PR contenga el último commit de la rama destino. |
| **Tag** | Nombre fijo para un commit (p. ej. `v0.2.0`). |
| **Upstream** | Rama remota enlazada a tu rama local (`git push -u`). |
| **watchPatterns** | Rutas que deben cambiar para que Railway despliegue. |

---

## 17. Documentación oficial

- Git — referencia de comandos: <https://git-scm.com/docs>
- Pro Git (libro, en español): <https://git-scm.com/book/es/v2>
- GitHub — métodos de merge: <https://docs.github.com/es/repositories/configuring-branches-and-merges-in-your-repository/configuring-pull-request-merges/about-merge-methods-on-github>
- GitHub — ramas protegidas: <https://docs.github.com/es/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches>
- GitHub CLI (`gh pr`): <https://cli.github.com/manual/gh_pr>
- GitHub Actions — eventos que disparan workflows: <https://docs.github.com/es/actions/writing-workflows/choosing-when-your-workflow-runs/events-that-trigger-workflows>
- Conventional Commits: <https://www.conventionalcommits.org/es/v1.0.0/>
- Railway — config as code: <https://docs.railway.com/reference/config-as-code>
- Railway — watch paths: <https://docs.railway.com/guides/build-configuration#configure-watch-paths>
- Vercel — entornos y Preview: <https://vercel.com/docs/deployments/environments>
- Vercel — variables de entorno: <https://vercel.com/docs/environment-variables>
- Prisma — migraciones en desarrollo y producción: <https://www.prisma.io/docs/orm/prisma-migrate/workflows/development-and-production>
- Neon — branching: <https://neon.com/docs/introduction/branching>
- Mermaid — gitGraph: <https://mermaid.js.org/syntax/gitgraph.html>
