process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = process.env.DATABASE_URL || 'postgresql://test:test@localhost:5432/neondb';
process.env.JWT_SECRET =
  process.env.JWT_SECRET || 'sac-integration-test-secret-key-at-least-32-chars';
process.env.APP_URL = process.env.APP_URL || 'http://localhost:5173';

import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import cookieParser from 'cookie-parser';
import { MembershipStatus, PermissionCode, RoleCode } from '@sac/shared-types';
import { PrismaService } from './common/prisma/prisma.service';
import { PasswordService } from './auth/password.service';
import { AllExceptionsFilter } from './common/filters/http-exception.filter';

// Importar AppModule después de inicializar variables de entorno de prueba
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { AppModule } = require('./app.module');

describe('SAC API HTTP Integration (Auth, CSRF, RBAC, Multi-Tenant)', () => {
  let app: INestApplication;
  let prismaMock: Record<string, any>;

  const RES_A = '11111111-1111-4111-8111-111111111111';
  const RES_B = '22222222-2222-4222-8222-222222222222';
  const USER_A = 'aaaa1111-1111-4111-8111-111111111111';
  const SESSION_A = 'bbbb1111-1111-4111-8111-111111111111';

  beforeAll(async () => {
    const passwordService = new PasswordService();
    const passwordHash = await passwordService.hash('SacAdmin#2026');

    const adminUserRecord = {
      id: USER_A,
      email: 'admin@res-a.com',
      passwordHash,
      firstName: 'Laura',
      lastName: 'Admin',
      phone: null,
      isActive: true,
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
      updatedAt: new Date('2026-01-01T00:00:00.000Z'),
      platformAdmin: null,
      memberships: [
        {
          id: 'mem-a',
          residentialId: RES_A,
          userId: USER_A,
          status: MembershipStatus.ACTIVE,
          residential: {
            id: RES_A,
            name: 'Residencial Norte',
            slug: 'residencial-norte',
            isActive: true,
          },
          memberRoles: [
            {
              role: {
                code: RoleCode.ADMIN,
                rolePermissions: [
                  { permission: { code: PermissionCode.DASHBOARD_READ } },
                  { permission: { code: PermissionCode.PROPERTIES_CREATE } },
                  { permission: { code: PermissionCode.PROPERTIES_READ } },
                ],
              },
            },
          ],
        },
      ],
    };

    prismaMock = {
      $connect: jest.fn(),
      $disconnect: jest.fn(),
      user: {
        findUnique: jest.fn().mockResolvedValue(adminUserRecord),
        update: jest.fn().mockResolvedValue(adminUserRecord),
      },
      refreshSession: {
        create: jest.fn().mockResolvedValue({
          id: SESSION_A,
          userId: USER_A,
          activeResidentialId: RES_A,
          revokedAt: null,
          expiresAt: new Date(Date.now() + 3_600_000),
        }),
        findFirst: jest.fn().mockResolvedValue({
          id: SESSION_A,
          userId: USER_A,
          activeResidentialId: RES_A,
          revokedAt: null,
          expiresAt: new Date(Date.now() + 3_600_000),
        }),
      },
      property: {
        count: jest.fn().mockResolvedValue(12),
        findUnique: jest.fn().mockResolvedValue(null),
        findFirst: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockResolvedValue({
          id: 'cccc1111-1111-4111-8111-111111111111',
          residentialId: RES_A,
          identifier: 'Casa 10',
          type: 'HOUSE',
          street: 'Av. Central',
          building: null,
          floor: null,
          notes: null,
          isActive: true,
          createdAt: new Date(),
          updatedAt: new Date(),
          _count: { propertyResidents: 0 },
        }),
      },
      propertyResident: { count: jest.fn().mockResolvedValue(28) },
      invitation: { count: jest.fn().mockResolvedValue(4) },
      accessEvent: { count: jest.fn().mockResolvedValue(9) },
      auditLog: {
        create: jest.fn().mockResolvedValue({ id: 'audit-1' }),
        findMany: jest.fn().mockResolvedValue([]),
      },
      runWithTenantContext: jest.fn(async (_ctx: unknown, cb: (tx: unknown) => Promise<unknown>) =>
        cb(prismaMock),
      ),
    };

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(PrismaService)
      .useValue(prismaMock)
      .compile();

    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.use(cookieParser());
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
        transformOptions: { enableImplicitConversion: true },
      }),
    );
    app.useGlobalFilters(new AllExceptionsFilter());
    await app.init();
  });

  afterAll(async () => {
    if (app) {
      await app.close();
    }
  });

  it('GET /api/v1/health responds 200 without authentication', async () => {
    const res = await request(app.getHttpServer()).get('/api/v1/health').expect(200);
    expect(res.body.status).toBe('ok');
  });

  it('GET /api/v1/dashboard/summary rejects unauthenticated requests with 401', async () => {
    await request(app.getHttpServer()).get('/api/v1/dashboard/summary').expect(401);
  });

  it('authenticates with HttpOnly cookies, enforces CSRF, blocks cross-tenant headers and RBAC', async () => {
    // 1. Login
    const loginRes = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: 'admin@res-a.com', password: 'SacAdmin#2026' })
      .expect(200);

    const setCookies = loginRes.headers['set-cookie'] as unknown as string[];
    expect(setCookies.some((c) => c.includes('sac_access_token=') && c.includes('HttpOnly'))).toBe(
      true,
    );
    expect(setCookies.some((c) => c.includes('sac_refresh_token=') && c.includes('HttpOnly'))).toBe(
      true,
    );
    const csrfToken = loginRes.body.csrfToken as string;
    expect(csrfToken).toBeTruthy();

    const cookieHeader = setCookies.map((c) => c.split(';')[0]).join('; ');

    // 2. Dashboard summary returns real counts from Prisma
    const dashRes = await request(app.getHttpServer())
      .get('/api/v1/dashboard/summary')
      .set('Cookie', cookieHeader)
      .expect(200);

    expect(dashRes.body.totalProperties).toBe(12);
    expect(dashRes.body.registeredResidents).toBe(28);
    expect(dashRes.body.residentialId).toBe(RES_A);

    // 3. POST without CSRF token -> 403
    await request(app.getHttpServer())
      .post('/api/v1/properties')
      .set('Cookie', cookieHeader)
      .send({ identifier: 'Casa 10', type: 'HOUSE' })
      .expect(403);

    // 4. POST with valid CSRF token but forged X-Residential-Id for Residential B -> 403
    await request(app.getHttpServer())
      .post('/api/v1/properties')
      .set('Cookie', cookieHeader)
      .set('X-CSRF-Token', csrfToken)
      .set('X-Residential-Id', RES_B)
      .send({ identifier: 'Casa 10', type: 'HOUSE' })
      .expect(403);

    // 5. POST to SUPERADMIN-only route as tenant ADMIN -> 403
    await request(app.getHttpServer())
      .post('/api/v1/residentials')
      .set('Cookie', cookieHeader)
      .set('X-CSRF-Token', csrfToken)
      .send({ name: 'Residencial No Autorizado' })
      .expect(403);

    // 6. Valid POST /api/v1/properties with CSRF succeeds scoped to RES_A
    const propRes = await request(app.getHttpServer())
      .post('/api/v1/properties')
      .set('Cookie', cookieHeader)
      .set('X-CSRF-Token', csrfToken)
      .send({ identifier: 'Casa 10', type: 'HOUSE', street: 'Av. Central' })
      .expect(201);

    expect(propRes.body.residentialId).toBe(RES_A);
    expect(propRes.body.identifier).toBe('Casa 10');
  });
});
