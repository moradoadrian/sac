## Resumen

Describe brevemente qué resuelve este Pull Request y por qué es necesario.

## Tipo de cambio

- [ ] `feature/*` — Nueva funcionalidad (rama base: `staging`)
- [ ] `fix/*` — Corrección de error (rama base: `staging`)
- [ ] `hotfix/*` — Corrección urgente de producción (rama base: `main`, con backport posterior a `staging`)
- [ ] `chore/*` / `docs/*` — Mantenimiento, infraestructura o documentación
- [ ] Release `staging` → `main`

## Cambios principales

-

## Pruebas realizadas

- [ ] `pnpm --filter @sac/shared-types build`
- [ ] `pnpm --filter @sac/api prisma:generate`
- [ ] `pnpm -r typecheck`
- [ ] `pnpm --filter @sac/api test`
- [ ] `pnpm --filter @sac/web test`
- [ ] `pnpm --filter @sac/api build && pnpm --filter @sac/web build`
- [ ] Validación adicional en staging / E2E (cuando aplique)

## Seguridad, multi-tenancy y base de datos

- [ ] No se incluyen secretos, credenciales ni archivos `.env`.
- [ ] No se debilitaron guards (`JwtAuthGuard`, `CsrfGuard`, `TenantContextGuard`, `PermissionsGuard`, `ThrottlerGuard`) ni políticas RLS.
- [ ] Si incluye migración Prisma: es exclusivamente aditiva, probada primero en Neon `development`/`staging` y documentada.
- [ ] No se modificó ni apuntó a Neon `production`.
