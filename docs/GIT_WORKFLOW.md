# SAC — Flujo de Trabajo Git, CI/CD y Despliegues

Este documento define el flujo oficial de trabajo en Git para el repositorio `moradoadrian/sac`, las reglas de protección de ramas, el pipeline de GitHub Actions y la relación con **Railway**, **Vercel** y **Neon PostgreSQL**.

---

## 1. Estrategia de ramas

| Rama | Propósito | Rama de origen | Destino de PR | Despliegue automático |
|---|---|---|---|---|
| `main` | Producción estable y auditable (**protegida**) | — | — | Railway `production` (`@sac/api`) + Vercel `Production` (`sac-web`) |
| `staging` | Integración continua y QA (**protegida**) | `main` | PR hacia `main` (release) | Railway `staging` (`@sac/api`) + Vercel `Preview` (`sac-web`) |
| `feature/*` | Nuevas funcionalidades | `staging` | PR hacia `staging` | Vercel `Preview` (por PR) |
| `fix/*` | Correcciones no urgentes | `staging` | PR hacia `staging` | Vercel `Preview` (por PR) |
| `hotfix/*` | Correcciones críticas de producción | `main` | PR hacia `main` + backport PR hacia `staging` | Vercel `Preview` (por PR) |
| `chore/*` / `docs/*` | Infraestructura, CI y documentación | `staging` | PR hacia `staging` | Según `watchPatterns` |

### Convenciones de nombres
- `feature/modulo-descripcion-corta` (ej. `feature/invitations-bulk-revoke`)
- `fix/modulo-descripcion-corta` (ej. `fix/access-control-exit-validation`)
- `hotfix/descripcion-critica` (ej. `hotfix/csrf-cookie-samesite`)
- `chore/descripcion-corta` (ej. `chore/git-workflow-ci`)

---

## 2. Reglas de protección de ramas (`main` y `staging`)

Tanto `main` como `staging` tienen protección activa en GitHub:
- **Push directo prohibido** (incluso para administradores: `enforce_admins: true`).
- **Pull Request obligatorio** para cualquier integración.
- **Checks de CI obligatorios** en verde antes de poder hacer merge:
  - `CI Quality Gate` (valida `API (Typecheck, Test & Build)` y `Web (Typecheck, Test & Build)`).
- **Rama actualizada obligatoria** (`strict: true`): el PR debe estar al día con la rama destino antes del merge.
- **Prohibido `force push`** (`allow_force_pushes: false`) y **prohibida eliminación de rama** (`allow_deletions: false`).
- **Aprobaciones requeridas:** configurado en `0` mientras se trabaje de forma individual (mantiene PR obligatorio, CI obligatorio y bloqueo de push directo). Al incorporar un segundo desarrollador/revisor, elevar a `1`.

---

## 3. Pipeline CI (GitHub Actions)

Definido en [`.github/workflows/ci.yml`](../.github/workflows/ci.yml), se ejecuta automáticamente en cada `pull_request` y `push` hacia `main` o `staging`:

1. Instalación reproducible: Node 22 + `pnpm@10.6.5` (`pnpm install --frozen-lockfile`).
2. **`API (Typecheck, Test & Build)`**:
   - `pnpm --filter @sac/shared-types build`
   - `pnpm --filter @sac/api prisma:generate`
   - `pnpm --filter @sac/shared-types typecheck`
   - `pnpm --filter @sac/api typecheck`
   - `pnpm --filter @sac/api test -- --ci`
   - `pnpm --filter @sac/api build`
3. **`Web (Typecheck, Test & Build)`**:
   - `pnpm --filter @sac/shared-types build`
   - `pnpm --filter @sac/web typecheck`
   - `pnpm --filter @sac/web test`
   - `pnpm --filter @sac/web build`
4. **`CI Quality Gate`**: falla explícitamente si cualquiera de los dos jobs anteriores no termina en `success`.

> Las pruebas E2E (`pnpm --filter @sac/api test:e2e`) requieren conexión a Neon `development`/`staging` y se ejecutan de forma controlada antes de cada release, nunca contra Neon `production`.

---

## 4. Mapeo de despliegues (Railway, Vercel y Neon)

| Componente | `staging` | `main` (Producción) |
|---|---|---|
| **Backend Railway (`@sac/api`)** | Entorno `staging` → rama `staging` (`checkSuites: true`) | Entorno `production` → rama `main` (`checkSuites: true`) |
| **Frontend Vercel (`sac-web`)** | `Preview` (alias de rama `staging`) | `Production` (`Production Branch: main`) |
| **Base de datos Neon** | Rama `development` / `staging` | Rama `production` (migraciones controladas con `prisma migrate deploy`) |

> **Regla crítica de Railway CLI:** nunca usar `railway service source connect --branch <rama>` para cambiar un solo entorno, ya que actualiza la rama en todos los entornos del servicio. Para ajustes por entorno usar la mutación GraphQL `deploymentTriggerUpdate` con el ID de trigger del entorno específico.

---

## 5. Flujo de trabajo diario

### A. Desarrollar una funcionalidad (`feature/*`) o corrección (`fix/*`)

```powershell
# 1. Actualizar staging localmente
git checkout staging
git pull origin staging

# 2. Crear rama de trabajo desde staging
git checkout -b feature/nombre-corto

# 3. Implementar cambios y validar localmente antes de subir
pnpm --filter @sac/shared-types build
pnpm --filter @sac/api prisma:generate
pnpm -r typecheck
pnpm --filter @sac/api test
pnpm --filter @sac/web test
pnpm --filter @sac/api build
pnpm --filter @sac/web build

# 4. Confirmar y subir
git status
git add <archivos>
git commit -m "feat(modulo): descripcion clara del cambio"
git push -u origin feature/nombre-corto

# 5. Abrir Pull Request hacia staging
gh pr create --base staging --head feature/nombre-corto --fill
```

Una vez que **`CI Quality Gate`** esté en verde:
1. Revisar el diff y el Preview de Vercel del PR.
2. Hacer merge del PR hacia `staging` (preferir *Squash and merge* para features/fixes).
3. Esperar a que Railway `staging` y Vercel `Preview` completen el despliegue.
4. Ejecutar verificación en staging (`infrastructure/scripts/verify-staging.ps1`).
5. Eliminar la rama de trabajo local y remota.

---

### B. Release a producción (`staging` → `main`)

Realizar un release únicamente después de validar QA y verificaciones en `staging`:

```powershell
# 1. Verificar estado de staging
git checkout staging
git pull origin staging

# 2. Abrir PR de release de staging hacia main
gh pr create --base main --head staging --title "release: vX.Y.Z" --body "Resumen de cambios validados en staging"
```

Reglas para releases:
- Usar **Create a merge commit** (NO squash) al integrar `staging` en `main`, para preservar la historia compartida entre ambas ramas y evitar conflictos falsos en siguientes releases.
- Confirmar que **`CI Quality Gate`** pase en verde antes del merge.
- Si el release incluye migraciones Prisma aditivas, aplicar `prisma migrate deploy` de manera controlada y respaldada siguiendo [`docs/PRODUCTION_READINESS.md`](./PRODUCTION_READINESS.md).
- Etiquetar la versión tras el merge (`git tag -a vX.Y.Z -m "Release vX.Y.Z"` y `git push origin vX.Y.Z`).

---

### C. Hotfix urgente de producción (`hotfix/*`)

Usar únicamente para incidencias críticas en producción que no pueden esperar al ciclo normal de `staging`:

```powershell
# 1. Crear rama desde main actualizado
git checkout main
git pull origin main
git checkout -b hotfix/descripcion-critica

# 2. Aplicar corrección mínima, probar localmente y subir
git commit -m "fix(modulo): correccion critica en produccion"
git push -u origin hotfix/descripcion-critica

# 3. Abrir PR urgente hacia main
gh pr create --base main --head hotfix/descripcion-critica --title "hotfix: descripcion critica"
```

Inmediatamente después de mergear el hotfix a `main` y verificar producción, **propagar el cambio a `staging`** (backport) para evitar regresiones:

```powershell
git checkout staging
git pull origin staging
git checkout -b chore/backport-hotfix-descripcion
git merge origin/main
git push -u origin chore/backport-hotfix-descripcion
gh pr create --base staging --head chore/backport-hotfix-descripcion --title "chore: backport hotfix a staging"
```

---

## 6. Reglas operativas permanentes

1. Nunca hacer push directo ni `force push` a `main` o `staging`.
2. Nunca commitear archivos `.env`, tokens, claves VAPID, `JWT_SECRET` ni cadenas `DATABASE_URL`.
3. Nunca ejecutar `prisma migrate dev` ni migraciones destructivas contra `staging` o `production`.
4. Nunca apuntar pruebas locales o scripts de QA a Neon `production`.
5. Mantener secretos estrictamente aislados por entorno (desarrollo ≠ staging ≠ producción).
