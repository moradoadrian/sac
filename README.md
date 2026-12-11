# SAC — Sistema de Acceso y Control Residencial

Plataforma SaaS multi-tenant (PWA) para la administración de residenciales, condominios y fraccionamientos: gestión de viviendas, residentes, usuarios, personal de vigilancia, invitaciones con códigos QR y control de acceso.

---

## Arquitectura

Monorepo gestionado con **pnpm workspaces**:

- **`apps/web`** (`@sac/web`): Frontend PWA en **Vue 3** (Composition API), **TypeScript**, **Vite**, **Pinia**, **Vue Router**, **PrimeVue 4**, **Tailwind CSS 4**, **Axios**, **VeeValidate + Zod** y **Vite PWA Plugin**.
- **`apps/api`** (`@sac/api`): Backend REST + WebSockets preparados en **NestJS 11**, **TypeScript**, **Prisma ORM**, **PostgreSQL 18 (Neon)**, **Argon2id**, **JWT + Refresh Token Rotation en cookies HttpOnly**, **CSRF double-submit**, **Helmet**, **Throttler** y **Swagger/OpenAPI**.
- **`packages/shared-types`** (`@sac/shared-types`): Enums, permisos RBAC, roles y contratos DTO compartidos entre frontend y backend.

---

## Estructura de carpetas

```text
SAC/
├── apps/
│   ├── web/
│   │   ├── public/                 # Iconos PWA y favicon SVG
│   │   └── src/
│   │       ├── assets/             # CSS Tailwind v4 + tokens visuales SAC
│   │       ├── components/         # SacLogo, StatCard, PageHeader, EmptyState
│   │       ├── composables/        # usePermissions, useNotifications
│   │       ├── layouts/            # AdminLayout (sidebar, selector de residencial, breadcrumbs)
│   │       ├── modules/            # auth, dashboard, residentials, users, properties, residents, profile, errors
│   │       ├── router/             # Rutas protegidas por sesión y permisos RBAC
│   │       ├── services/           # Cliente HTTP Axios tipado + servicios REST
│   │       ├── stores/             # Pinia auth.store
│   │       └── utils/              # Formateadores y catálogos en español
│   └── api/
│       ├── prisma/
│       │   ├── schema.prisma       # 22 modelos con FKs compuestas por residential_id
│       │   ├── migrations/         # Migraciones SQL versionadas
│       │   ├── rls-policies.sql    # Políticas PostgreSQL Row Level Security (capa 2)
│       │   └── seed.ts             # Semilla RBAC (4 perfiles + permisos) y Superadmin opcional
│       └── src/
│           ├── common/             # PrismaService, guards (CSRF, Tenant, Permissions), filtros, interceptores
│           ├── config/             # Validación de variables de entorno con Zod
│           ├── auth/               # Login, logout, refresh rotation, forgot/reset password, Argon2id
│           ├── roles/              # Consulta de roles y permisos
│           ├── residentials/       # CRUD de residenciales, slugs únicos y admin inicial
│           ├── memberships/        # Membresías multi-residencial y asignación de roles
│           ├── users/              # Gestión de usuarios por tenant / plataforma
│           ├── properties/         # Gestión de casas y departamentos
│           ├── residents/          # Integrantes por vivienda, titularidad y permisos
│           ├── dashboard/          # Métricas reales desde PostgreSQL y actividad reciente
│           ├── audit/              # Bitácora de auditoría con sanitización de secretos
│           ├── access-control/     # Gateway Socket.IO (/realtime) preparado para Fase 2
│           ├── visitors/           # Módulo reservado para Fase 2
│           └── invitations/        # Módulo reservado para Fase 2
├── packages/
│   └── shared-types/
├── .env.example
├── .gitignore
├── package.json
├── pnpm-workspace.yaml
└── README.md
```

---

## Requisitos

- **Node.js** `>= 22.0.0`
- **pnpm** `>= 9.0.0` (probado con `10.6.5`)
- Base de datos **Neon PostgreSQL 18** (proyecto `SAC`, rama **`development`**, base de datos `neondb`, región `us-east-2`)

---

## Instalación

```bash
cd SAC
pnpm install
```

---

## Configuración de variables de entorno

Nunca almacene credenciales reales en el repositorio. Copie `.env.example` hacia los entornos locales ignorados por Git:

### 1. Backend (`apps/api/.env`)

```env
NODE_ENV=development
PORT=3000
DATABASE_URL=postgresql://<user>:<password>@<endpoint>.us-east-2.aws.neon.tech/neondb?sslmode=require
JWT_SECRET=<cadena_aleatoria_minimo_64_caracteres>
JWT_ACCESS_EXPIRES_IN=15m
JWT_REFRESH_EXPIRES_IN=7d
APP_URL=http://localhost:5173
COOKIE_SECURE=false
COOKIE_SAME_SITE=lax

# Opcional para sembrar el Superadmin inicial en development
SEED_SUPERADMIN_EMAIL=superadmin@tu-dominio.com
SEED_SUPERADMIN_PASSWORD=<contraseña_segura>
```

### 2. Frontend (`apps/web/.env`)

```env
VITE_API_URL=http://localhost:3000/api/v1
```

---

## Configuración de Neon PostgreSQL y Migraciones

> **Regla crítica de seguridad**: Durante desarrollo utilice **exclusivamente** la rama **`development`** de Neon (`neondb`). Nunca apunte `.env` local a `production`.

1. Verifique que la URL en `apps/api/.env` corresponda al endpoint de la rama `development` de Neon.
2. Ejecute las migraciones versionadas (no use `db push` en entornos compartidos):

```bash
pnpm prisma:generate
pnpm prisma:deploy
```

Para crear nuevas migraciones durante el desarrollo:

```bash
pnpm prisma:migrate
```

3. Ejecute la semilla de roles y permisos RBAC (`SUPERADMIN`, `ADMIN`, `RESIDENT`, `GUARD`):

```bash
pnpm prisma:seed
```

4. *(Opcional — segunda capa RLS)*: El archivo `apps/api/prisma/rls-policies.sql` contiene las políticas PostgreSQL Row Level Security compatibles con `PrismaService.runWithTenantContext(...)` (`SET LOCAL app.current_residential_id`).

---

## Comandos de desarrollo

```bash
# Levantar API NestJS en modo watch (http://localhost:3000/api/v1)
pnpm dev:api

# Levantar Frontend Vue 3 + PWA (http://localhost:5173)
pnpm dev:web

# Compilar todo el monorepo (shared-types -> api -> web)
pnpm build

# Abrir Prisma Studio
pnpm prisma:studio
```

Documentación interactiva **Swagger/OpenAPI**:
`http://localhost:3000/api/docs`

---

## Estrategia Multi-Tenant y Seguridad

SAC aplica **defensa en profundidad en 3 capas**:

1. **Capa de aplicación y sesión**:
   - Autenticación con contraseñas **Argon2id** y cookies **`HttpOnly` + `SameSite` + `Secure`** (`sac_access_token`, `sac_refresh_token`), con rotación de refresh tokens y detección de reutilización.
   - Protección **CSRF** (`sac_csrf_token` + `X-CSRF-Token`) para peticiones mutables con cookies.
   - El `activeResidentialId` se valida en backend contra `refresh_sessions` y `residential_members` en cada petición; nunca se confía en un `residential_id` enviado por el frontend. `TenantContextGuard` bloquea intentos de suplantación de header `X-Residential-Id`.
   - Control de acceso **RBAC** (`PermissionsGuard`) para los 4 perfiles (`SUPERADMIN`, `ADMIN`, `RESIDENT`, `GUARD`) y soporte multi-residencial por usuario.
2. **Integridad referencial compuesta en PostgreSQL**:
   - Todas las tablas pertenecientes a un residencial incluyen `residential_id` y **claves foráneas compuestas** (`(property_id, residential_id) -> properties(id, residential_id)`), haciendo imposible a nivel de base de datos asociar una invitación, residente, vehículo o evento de un residencial a otro.
3. **PostgreSQL Row Level Security (RLS)**:
   - Políticas preparadas en `apps/api/prisma/rls-policies.sql` junto con `PrismaService.runWithTenantContext(...)` mediante variables transaccionales (`SET LOCAL`).

---

## Endpoints iniciales (`/api/v1`)

| Módulo | Endpoints principales |
| --- | --- |
| **Health** | `GET /health` |
| **Auth** | `GET /auth/bootstrap-status`, `POST /auth/bootstrap-superadmin` *(protegido con advisory lock)*, `POST /auth/login`, `POST /auth/register`, `POST /auth/refresh`, `POST /auth/logout`, `POST /auth/logout-all`, `GET /auth/sessions`, `GET /auth/me`, `POST /auth/switch-residential`, `POST /auth/forgot-password`, `POST /auth/reset-password`, `PATCH /auth/profile`, `PATCH /auth/change-password` |
| **Memberships** | `GET /memberships`, `POST /memberships`, `PATCH /memberships/:id`, `DELETE /memberships/:id` |
| **Roles** | `GET /roles` |
| **Residentials** | `POST /residentials`, `GET /residentials`, `GET /residentials/:id`, `PATCH /residentials/:id`, `PATCH /residentials/:id/status`, `DELETE /residentials/:id` *(baja lógica)* |
| **Users** | `POST /users`, `GET /users`, `GET /users/:id`, `PATCH /users/:id`, `PATCH /users/:id/status`, `PUT /users/:id/memberships` |
| **Properties** | `POST /properties`, `GET /properties`, `GET /properties/:id`, `PATCH /properties/:id`, `PATCH /properties/:id/status`, `DELETE /properties/:id` *(baja lógica)* |
| **Residents** | `POST /residents`, `GET /residents`, `GET /residents/property/:propertyId`, `PATCH /residents/:id`, `PATCH /residents/:id/status`, `DELETE /residents/:id` *(baja lógica)* |
| **Authorized Contacts** | `POST /authorized-contacts`, `GET /authorized-contacts`, `GET /authorized-contacts/:id`, `PATCH /authorized-contacts/:id`, `PATCH /authorized-contacts/:id/status`, `DELETE /authorized-contacts/:id` *(baja lógica)* |
| **Vehicles** | `POST /vehicles`, `GET /vehicles`, `GET /vehicles/property/:propertyId`, `GET /vehicles/:id`, `PATCH /vehicles/:id`, `PATCH /vehicles/:id/status`, `DELETE /vehicles/:id` *(baja lógica)* |
| **Visitors** | `POST /visitors`, `GET /visitors`, `GET /visitors/:id`, `PATCH /visitors/:id`, `PATCH /visitors/:id/status`, `DELETE /visitors/:id` *(baja lógica)* |
| **Invitations (QR)** | `POST /invitations`, `GET /invitations`, `GET /invitations/:id`, `GET /invitations/:id/qr`, `POST /invitations/:id/revoke`, `POST /invitations/:id/regenerate-qr`, `POST /invitations/validate` *(atómica + rate-limited)* |
| **Access Control** | `GET /access-control/summary`, `GET /access-control/inside`, `POST /access-control/entries/qr` *(atómica + rate-limited)*, `POST /access-control/entries/manual`, `POST /access-control/exits` *(atómica + `FOR UPDATE` + `UNIQUE`)*, `GET /access-control/events`, `GET /access-control/events/:id`, `GET /access-control/admin/summary`, `GET /access-control/admin/events`, `GET /access-control/my-history` *(acotado al residente)* |
| **Access Points & Devices** | `GET/POST /access-control/access-points`, `POST /access-control/access-points/init-default`, `GET/PATCH/DELETE /access-control/access-points/:id`, `PATCH /access-control/access-points/:id/status`, `GET /access-control/access-points/:id/devices`, `GET/POST /access-control/access-devices`, `GET/PATCH/DELETE /access-control/access-devices/:id`, `PATCH /access-control/access-devices/:id/reassign`, `PATCH /access-control/access-devices/:id/status` |
| **Notifications** | `GET /notifications`, `GET /notifications/unread-count`, `PATCH /notifications/:id/read`, `PATCH /notifications/read-all` |
| **Web Push (PWA)** | `GET /push/config` *(solo clave pública VAPID)*, `GET /push/subscriptions`, `POST /push/subscriptions`, `POST /push/subscriptions/revoke-endpoint`, `DELETE /push/subscriptions/:id` |
| **WebSocket (`/realtime`)** | Socket.IO autenticado con cookie `sac_access_token` + `RefreshSession` activa; salas resueltas en servidor (`guard:<residentialId>`, `property:<residentialId>:<propertyId>`, `user:<userId>:residential:<residentialId>`, `session:<sessionId>`); eventos `access.entry.authorized`, `access.exit.registered`, `access.entry.denied`, `notifications.created`, `notifications.read` |
| **Dashboard** | `GET /dashboard/summary` |

---

## Ejecución de pruebas

```bash
# Ejecutar todas las pruebas (API + Web)
pnpm test

# Solo pruebas unitarias e integración rápida de backend
pnpm test:api

# Pruebas E2E reales contra Neon development (4 roles, concurrencia bootstrap y aislamiento multi-tenant)
pnpm test:api:e2e

# Solo pruebas de frontend (Pinia store y utilidades)
pnpm test:web
```

---

## Despliegue del Backend en Railway (Frontend en Vercel)

La configuración oficial para Railway se encuentra en `railway.json` y `apps/api/Dockerfile`:

- **Root Directory en Railway**: `/` *(raíz del monorepo `SAC/`, nunca `apps/api`, porque `@sac/api` depende de `@sac/shared-types` y del `pnpm-lock.yaml` raíz)*.
- **Builder**: `DOCKERFILE` (`apps/api/Dockerfile`, Node 22 + `pnpm@10.6.5` + OpenSSL para Prisma 6).
- **Comando de inicio**: `node apps/api/dist/main.js` (escucha en `0.0.0.0:${PORT}` con `trust proxy = 1`).
- **Healthcheck**: `GET /api/v1/health`.
- **WebSockets / Socket.IO (`/realtime`)**: habilitado con `transports: ['websocket', 'polling']`, `pingInterval: 25000`, `pingTimeout: 20000` y CORS sincronizado con `APP_URL`.
- **Cookies cross-domain (Vercel ↔ Railway)**: configure `COOKIE_SECURE=true`, `COOKIE_SAME_SITE=none` y `APP_URL=https://<tu-frontend>.vercel.app`.
- **Migraciones en Railway**: ejecute de forma controlada `pnpm --filter @sac/api prisma:deploy` únicamente contra la rama Neon correspondiente al entorno (o configúrelo como `Pre-deploy Command` en Railway). Nunca use `prisma db push` en entornos compartidos.

---

## Despliegue del Frontend en Vercel (`apps/web`)

La configuración para Vercel se encuentra en `apps/web/vercel.json`:

- **Root Directory en Vercel**: `apps/web`
- **Framework Preset**: `Vite`
- **Install Command**: `pnpm install --frozen-lockfile --filter @sac/web...`
- **Build Command**: `pnpm --filter @sac/shared-types build && pnpm --filter @sac/web build`
- **Output Directory**: `dist` *(relativo a `apps/web`, equivalente a `apps/web/dist` en el repositorio)*
- **Variable de entorno requerida**: `VITE_API_URL=https://<tu-backend>.up.railway.app/api/v1`
- **SPA & PWA**: `apps/web/vercel.json` reescribe las rutas de Vue Router (`createWebHistory()`) hacia `/index.html` excluyendo `/assets/*`, `/sw.js`, `/registerSW.js`, `/push-sw-handlers.js`, `/workbox-*.js`, `/manifest.webmanifest`, `/favicon.svg` y `/sac-icon.svg`.
