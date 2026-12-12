# SAC — Referencia rápida: Git, CI/CD y despliegues

Resumen de una página del flujo de trabajo de `moradoadrian/sac`.
**Manual completo, con explicaciones, solución de problemas y ejercicios:** [`docs/DEVELOPER_GIT_WORKFLOW_GUIDE.md`](./DEVELOPER_GIT_WORKFLOW_GUIDE.md).

---

## 1. Ramas

| Tipo de trabajo | Rama de origen | Rama nueva | PR destino | Método de merge |
|---|---|---|---|---|
| Nueva funcionalidad | `staging` | `feature/*` | `staging` | Squash and merge |
| Corrección normal | `staging` | `fix/*` | `staging` | Squash and merge |
| Mantenimiento / docs / CI | `staging` | `chore/*` (o `docs/*`) | `staging` | Squash and merge |
| Error crítico de producción | **`main`** | `hotfix/*` | **`main`** | Squash and merge |
| Backport de hotfix | `staging` + `git merge origin/main` | `chore/backport-*` | `staging` | **Create a merge commit** |
| Release | — | — (`staging`) | `main` | **Create a merge commit** |
| Sincronización tras release | `staging` + `git merge origin/main` | `chore/sync-main-*` | `staging` | **Create a merge commit** |

- Nombres en inglés y `kebab-case`: `feature/qr-invitations`, `fix/notification-counter`, `hotfix/authentication-failure`, `chore/update-dependencies`.
- Nunca desarrolles en `main` ni en `staging`; nunca crees una rama desde otra feature.
- Backport, release y sincronización **siempre con merge commit**: si no, `main` y `staging` dejan de compartir historia y el siguiente release queda bloqueado por la regla de rama actualizada.

Detalle: [manual §3–4](./DEVELOPER_GIT_WORKFLOW_GUIDE.md#3-estrategia-de-ramas).

---

## 2. Protección de `main` y `staging` (verificada 2026-12-11)

- PR obligatorio (0 aprobaciones requeridas mientras trabajes solo; subir a 1 con un segundo desarrollador).
- Check obligatorio: **`CI Quality Gate`**.
- Rama actualizada obligatoria (`strict: true`).
- `enforce_admins: true`; force push y borrado prohibidos.
- El borrado automático de ramas tras el merge está desactivado: bórralas tú (o usa `gh pr merge --delete-branch`).

---

## 3. CI (`.github/workflows/ci.yml`)

Se ejecuta en PR hacia `main`/`staging` y en push a `main`/`staging` (sin filtro de rutas).

| Check | Contenido |
|---|---|
| `API (Typecheck, Test & Build)` | build `shared-types` → `prisma:generate` → typecheck → `pnpm --filter @sac/api test` → build |
| `Web (Typecheck, Test & Build)` | build `shared-types` → typecheck → `pnpm --filter @sac/web test` → build |
| **`CI Quality Gate`** | Verde solo si los dos anteriores terminan en `success`. Único check obligatorio. |

Las E2E (`pnpm test:api:e2e`) no corren en CI: se ejecutan en local contra Neon `development`/`staging`, nunca contra `production`.

---

## 4. Despliegues

| Componente | Rama `staging` | Rama `main` |
|---|---|---|
| Railway `@sac/api` (proyecto `amused-radiance`) | Entorno `staging` (espera CI verde) y entorno `development` (sin esperar CI) | Entorno `production` (espera CI verde) |
| Vercel `sac-web` | Preview, alias `sac-web-git-staging-...vercel.app` | Production |
| Neon | Rama `staging` | Rama `production` (migraciones controladas, manuales) |

- Railway despliega la API solo si el commit toca sus `watchPatterns` (`railway.json`); si no, el deployment queda `SKIPPED`, lo cual es normal.
- Vercel crea un Preview en cada push de cualquier rama distinta de `main`.
- Regla de Railway CLI: no usar `railway service source connect --branch <rama>`; cambia la rama en **todos** los entornos del servicio.

Hallazgos pendientes de la auditoría (API de producción en `CRASHED`, `VITE_API_URL` compartida entre Production y Preview, etc.): [manual §1.6](./DEVELOPER_GIT_WORKFLOW_GUIDE.md#16-discrepancias-encontradas-y-propuestas).

---

## 5. Comandos del día a día (PowerShell)

### Funcionalidad o corrección

```powershell
git status
git switch staging
git pull origin staging
git switch -c feature/nombre-corto

# ... desarrollar ...
pnpm --filter @sac/shared-types build
pnpm --filter @sac/api prisma:generate
pnpm typecheck
pnpm --filter @sac/api test
pnpm --filter @sac/web test
pnpm --filter @sac/api build
pnpm --filter @sac/web build

git add <archivos>
git commit -m "feat(modulo): descripcion clara"
git push -u origin feature/nombre-corto
gh pr create --base staging --head feature/nombre-corto --fill
gh pr checks --watch
gh pr merge --squash --delete-branch

git switch staging
git pull origin staging
.\infrastructure\scripts\verify-staging.ps1
```

### Hotfix + backport

```powershell
git switch main
git pull origin main
git switch -c hotfix/descripcion-critica
# ... corrección mínima + pruebas ...
git push -u origin hotfix/descripcion-critica
gh pr create --base main --head hotfix/descripcion-critica --fill
gh pr checks --watch
gh pr merge --squash --delete-branch

# Backport inmediato
git fetch origin
git switch staging
git pull origin staging
git switch -c chore/backport-descripcion-critica
git merge origin/main
git push -u origin chore/backport-descripcion-critica
gh pr create --base staging --head chore/backport-descripcion-critica --fill
gh pr checks --watch
gh pr merge --merge --delete-branch          # merge commit
```

### Release `staging` → `main`

```powershell
git fetch origin
git log --oneline --no-merges origin/main..origin/staging   # qué se libera
git log --oneline origin/staging..origin/main               # debe estar vacío
gh pr create --base main --head staging --title "release: vX.Y.Z" --body "Resumen validado en staging"
gh pr checks --watch
gh pr merge --merge                                          # merge commit; NUNCA --delete-branch

git fetch origin
git tag -a vX.Y.Z origin/main -m "Release vX.Y.Z"
git push origin vX.Y.Z

# Sincronizar main → staging
git switch staging
git pull origin staging
git switch -c chore/sync-main-vX.Y.Z
git merge origin/main
git push -u origin chore/sync-main-vX.Y.Z
gh pr create --base staging --head chore/sync-main-vX.Y.Z --fill
gh pr merge --merge --delete-branch
```

Un merge a `main` despliega producción: libera solo por decisión explícita, nunca solo porque el CI esté verde. Si el release incluye migraciones, aplícalas en producción **antes** del merge con el procedimiento controlado ([manual §11.8.4](./DEVELOPER_GIT_WORKFLOW_GUIDE.md#1184-procedimiento-controlado-para-producción)).

---

## 6. Reglas permanentes

1. Nada de push directo ni `force push` a `main` o `staging`.
2. Nunca commitear `.env`, tokens, claves VAPID, `JWT_SECRET` ni cadenas `DATABASE_URL`. Si ocurre, **rota el secreto** (el repositorio es público).
3. `prisma migrate dev` solo contra Neon `development`; nunca migraciones destructivas sin revisión explícita.
4. Nunca apuntar pruebas locales, E2E o scripts de QA a Neon `production`.
5. Secretos aislados por entorno (development ≠ staging ≠ production); variables de producción solo en el ámbito Production de Vercel.
6. Commits con [Conventional Commits](./DEVELOPER_GIT_WORKFLOW_GUIDE.md#12-convenciones-de-commits).
