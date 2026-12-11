import * as fs from 'node:fs';
import * as path from 'node:path';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import cookieParser from 'cookie-parser';
import { PropertyType, ResidentRelationship, RoleCode } from '@sac/shared-types';
import { PrismaService } from '../src/common/prisma/prisma.service';
import { PasswordService } from '../src/auth/password.service';
import { EmailService } from '../src/auth/email.service';
import { AllExceptionsFilter } from '../src/common/filters/http-exception.filter';

// Cargar SAC/apps/api/.env explícitamente (solo rama development de Neon)
function loadLocalEnv(): void {
  const envPath = path.resolve(__dirname, '..', '.env');
  if (!fs.existsSync(envPath)) {
    throw new Error('SAC/apps/api/.env es requerido para ejecutar pruebas E2E contra Neon development');
  }
  const raw = fs.readFileSync(envPath, 'utf8');
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const idx = trimmed.indexOf('=');
    if (idx === -1) continue;
    const key = trimmed.slice(0, idx).trim();
    let val = trimmed.slice(idx + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (!process.env[key]) {
      process.env[key] = val;
    }
  }
}

loadLocalEnv();

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { AppModule } = require('../src/app.module');

interface AuthSessionCookies {
  cookieHeader: string;
  csrfToken: string;
  rawSetCookies: string[];
  refreshCookiePair: string;
}

function extractCookies(res: request.Response): AuthSessionCookies {
  const rawSetCookies = (res.headers['set-cookie'] as unknown as string[]) ?? [];
  const pairs = rawSetCookies.map((c) => c.split(';')[0]);
  const refreshCookiePair = pairs.find((p) => p.startsWith('sac_refresh_token=')) ?? '';
  return {
    cookieHeader: pairs.join('; '),
    csrfToken: res.body?.csrfToken ?? '',
    rawSetCookies,
    refreshCookiePair,
  };
}

describe('SAC Auth, RBAC (4 Roles) & Multi-Tenant Isolation E2E (Neon development)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let emailSpy: jest.SpyInstance;
  let lastResetUrl: string | null = null;

  const runId = Date.now().toString(36);
  const createdUserIds = new Set<string>();
  const createdResidentialIds = new Set<string>();

  const superEmail = `super.${runId}@sac-e2e.local`;
  const adminAlphaEmail = `admin.alpha.${runId}@sac-e2e.local`;
  const adminBetaEmail = `admin.beta.${runId}@sac-e2e.local`;
  const residentAlphaEmail = `resident.alpha.${runId}@sac-e2e.local`;
  const guardAlphaEmail = `guard.alpha.${runId}@sac-e2e.local`;
  const residentBetaEmail = `resident.beta.${runId}@sac-e2e.local`;

  const initialPassword = 'SacE2e#2026';

  let superSession: AuthSessionCookies;
  let adminAlphaSession: AuthSessionCookies;
  let adminBetaSession: AuthSessionCookies;
  let residentAlphaSession: AuthSessionCookies;
  let guardAlphaSession: AuthSessionCookies;

  let resAlphaId: string;
  let resBetaId: string;
  let propAlpha1Id: string;
  let propAlpha2Id: string;
  let propBeta1Id: string;
  let residentAlphaId: string;
  let guardAlphaId: string;
  let residentBetaId: string;
  let membershipBetaId: string;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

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

    prisma = app.get(PrismaService);
    await prisma.$connect();

    const emailService = app.get(EmailService);
    emailSpy = jest.spyOn(emailService, 'sendPasswordResetEmail').mockImplementation(async (p) => {
      lastResetUrl = p.resetUrl;
      return { provider: 'e2e-spy', messageId: 'e2e-msg-1', simulated: true };
    });
  });

  afterAll(async () => {
    try {
      if (prisma) {
        const resIds = Array.from(createdResidentialIds);
        const userIds = Array.from(createdUserIds);

        if (resIds.length > 0 || userIds.length > 0) {
          await prisma.auditLog.deleteMany({
            where: {
              OR: [
                ...(resIds.length > 0 ? [{ residentialId: { in: resIds } }] : []),
                ...(userIds.length > 0 ? [{ actorUserId: { in: userIds } }] : []),
              ],
            },
          });
        }

        if (resIds.length > 0) {
          await prisma.propertyResident.deleteMany({
            where: { residentialId: { in: resIds } },
          });
          await prisma.property.deleteMany({
            where: { residentialId: { in: resIds } },
          });
          await prisma.memberRole.deleteMany({
            where: { residentialId: { in: resIds } },
          });
          await prisma.residentialMember.deleteMany({
            where: { residentialId: { in: resIds } },
          });
        }

        if (userIds.length > 0) {
          await prisma.refreshSession.deleteMany({
            where: { userId: { in: userIds } },
          });
          await prisma.passwordResetToken.deleteMany({
            where: { userId: { in: userIds } },
          });
          await prisma.platformAdmin.deleteMany({
            where: { userId: { in: userIds } },
          });
          await prisma.user.deleteMany({
            where: { id: { in: userIds } },
          });
        }

        if (resIds.length > 0) {
          await prisma.residential.deleteMany({
            where: { id: { in: resIds } },
          });
        }
      }
    } finally {
      emailSpy?.mockRestore();
      if (app) {
        await app.close();
      }
    }
  });

  it('1. Bootstrap seguro concurrente del primer SUPERADMIN (pg_advisory_xact_lock)', async () => {
    const existingUsers = await prisma.user.count();
    const statusBefore = await request(app.getHttpServer())
      .get('/api/v1/auth/bootstrap-status')
      .expect(200);
    expect(statusBefore.body.requiresBootstrap).toBe(existingUsers === 0);

    // 3 solicitudes concurrentes simultáneas
    const attempts = await Promise.all([
      request(app.getHttpServer()).post('/api/v1/auth/bootstrap-superadmin').send({
        email: superEmail,
        password: initialPassword,
        firstName: 'Super',
        lastName: 'One',
      }),
      request(app.getHttpServer()).post('/api/v1/auth/bootstrap-superadmin').send({
        email: `race2.${runId}@sac-e2e.local`,
        password: initialPassword,
        firstName: 'Super',
        lastName: 'Two',
      }),
      request(app.getHttpServer()).post('/api/v1/auth/bootstrap-superadmin').send({
        email: `race3.${runId}@sac-e2e.local`,
        password: initialPassword,
        firstName: 'Super',
        lastName: 'Three',
      }),
    ]);

    let winningSuperId: string;
    let winningSuperEmail: string;

    if (existingUsers === 0) {
      const successes = attempts.filter((r) => r.status === 201);
      const rejections = attempts.filter((r) => r.status === 403);
      expect(successes).toHaveLength(1);
      expect(rejections).toHaveLength(2);
      expect(successes[0].body.isPlatformAdmin).toBe(true);
      winningSuperId = successes[0].body.id as string;
      winningSuperEmail = successes[0].body.email as string;
    } else {
      // Si el entorno development ya tiene usuarios reales, todas las llamadas de bootstrap deben bloquearse con 403
      expect(attempts.every((r) => r.status === 403)).toBe(true);
      const passwordService = app.get(PasswordService);
      const isolatedSuper = await prisma.user.create({
        data: {
          email: superEmail,
          passwordHash: await passwordService.hash(initialPassword),
          firstName: 'Super',
          lastName: 'Isolated',
          isActive: true,
          platformAdmin: { create: { isActive: true, notes: 'E2E isolated superadmin' } },
        },
      });
      winningSuperId = isolatedSuper.id;
      winningSuperEmail = isolatedSuper.email;
    }
    createdUserIds.add(winningSuperId);

    const statusAfter = await request(app.getHttpServer())
      .get('/api/v1/auth/bootstrap-status')
      .expect(200);
    expect(statusAfter.body.requiresBootstrap).toBe(false);

    // Registro público deshabilitado una vez inicializado
    await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        email: `public.${runId}@sac-e2e.local`,
        password: initialPassword,
        firstName: 'Public',
        lastName: 'Blocked',
      })
      .expect(403);

    // Verificar que la contraseña NO se guardó en texto plano
    const dbUser = await prisma.user.findUnique({ where: { id: winningSuperId } });
    expect(dbUser?.passwordHash.startsWith('$argon2id$')).toBe(true);
    expect(dbUser?.passwordHash).not.toContain(initialPassword);

    // Login del SUPERADMIN ganador
    const loginRes = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: winningSuperEmail, password: initialPassword })
      .expect(200);

    superSession = extractCookies(loginRes);
    expect(
      superSession.rawSetCookies.some(
        (c) => c.includes('sac_access_token=') && c.includes('HttpOnly'),
      ),
    ).toBe(true);
    expect(
      superSession.rawSetCookies.some(
        (c) => c.includes('sac_refresh_token=') && c.includes('HttpOnly'),
      ),
    ).toBe(true);
    expect(loginRes.body.user.isPlatformAdmin).toBe(true);

    // 2. CSRF bloquea mutaciones sin header X-CSRF-Token
    await request(app.getHttpServer())
      .post('/api/v1/residentials')
      .set('Cookie', superSession.cookieHeader)
      .send({ name: 'Should Fail Without CSRF' })
      .expect(403);

    // 3. Refresh token rotation y detección de reutilización
    const sessionsRes = await request(app.getHttpServer())
      .get('/api/v1/auth/sessions')
      .set('Cookie', superSession.cookieHeader)
      .expect(200);
    expect(sessionsRes.body.length).toBeGreaterThanOrEqual(1);
    expect(sessionsRes.body[0].tokenHash).toBeUndefined();

    const oldRefreshCookie = superSession.refreshCookiePair;
    const refreshRes = await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .set('Cookie', oldRefreshCookie)
      .expect(200);
    const rotatedSession = extractCookies(refreshRes);
    expect(rotatedSession.refreshCookiePair).not.toBe(oldRefreshCookie);

    // Reutilizar el refresh token anterior -> 401 y revoca todas las sesiones del usuario
    await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .set('Cookie', oldRefreshCookie)
      .expect(401);

    // La sesión rotada también debe haber quedado revocada tras detección de reuso
    await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Cookie', rotatedSession.cookieHeader)
      .expect(401);

    // Re-login limpio como SUPERADMIN
    const relogin = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: winningSuperEmail, password: initialPassword })
      .expect(200);
    superSession = extractCookies(relogin);
  });

  it('2. Crea dos residenciales y usuarios de los 4 roles (incluyendo multi-residencial con roles distintos)', async () => {
    // SUPERADMIN crea Residencial Alpha + ADMIN Alpha
    const alphaRes = await request(app.getHttpServer())
      .post('/api/v1/residentials')
      .set('Cookie', superSession.cookieHeader)
      .set('X-CSRF-Token', superSession.csrfToken)
      .send({
        name: `Residencial Alpha ${runId}`,
        city: 'León',
        initialAdmin: {
          email: adminAlphaEmail,
          firstName: 'Admin',
          lastName: 'Alpha',
          password: initialPassword,
        },
      })
      .expect(201);
    resAlphaId = alphaRes.body.id;
    createdResidentialIds.add(resAlphaId);

    // SUPERADMIN crea Residencial Beta + ADMIN Beta
    const betaRes = await request(app.getHttpServer())
      .post('/api/v1/residentials')
      .set('Cookie', superSession.cookieHeader)
      .set('X-CSRF-Token', superSession.csrfToken)
      .send({
        name: `Residencial Beta ${runId}`,
        city: 'Querétaro',
        initialAdmin: {
          email: adminBetaEmail,
          firstName: 'Admin',
          lastName: 'Beta',
          password: initialPassword,
        },
      })
      .expect(201);
    resBetaId = betaRes.body.id;
    createdResidentialIds.add(resBetaId);

    // SUPERADMIN dashboard global incluye ambos residenciales
    const globalDash = await request(app.getHttpServer())
      .get('/api/v1/dashboard/summary')
      .set('Cookie', superSession.cookieHeader)
      .expect(200);
    expect(globalDash.body.scope).toBe('platform');
    expect(globalDash.body.totalResidentials).toBeGreaterThanOrEqual(2);

    // Login ADMIN Alpha
    const loginAlpha = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: adminAlphaEmail, password: initialPassword })
      .expect(200);
    adminAlphaSession = extractCookies(loginAlpha);
    createdUserIds.add(loginAlpha.body.user.id);
    expect(loginAlpha.body.user.activeResidentialId).toBe(resAlphaId);
    expect(loginAlpha.body.user.activeRoles).toContain(RoleCode.ADMIN);

    // Login ADMIN Beta
    const loginBeta = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: adminBetaEmail, password: initialPassword })
      .expect(200);
    adminBetaSession = extractCookies(loginBeta);
    createdUserIds.add(loginBeta.body.user.id);
    expect(loginBeta.body.user.activeResidentialId).toBe(resBetaId);

    // ADMIN Alpha crea 2 viviendas, 1 RESIDENT (en Casa A-1) y 1 GUARD
    const p1 = await request(app.getHttpServer())
      .post('/api/v1/properties')
      .set('Cookie', adminAlphaSession.cookieHeader)
      .set('X-CSRF-Token', adminAlphaSession.csrfToken)
      .send({ identifier: 'Casa A-1', type: PropertyType.HOUSE, street: 'Roble' })
      .expect(201);
    propAlpha1Id = p1.body.id;

    const p2 = await request(app.getHttpServer())
      .post('/api/v1/properties')
      .set('Cookie', adminAlphaSession.cookieHeader)
      .set('X-CSRF-Token', adminAlphaSession.csrfToken)
      .send({ identifier: 'Casa A-2', type: PropertyType.HOUSE, street: 'Pino' })
      .expect(201);
    propAlpha2Id = p2.body.id;

    const resUserAlpha = await request(app.getHttpServer())
      .post('/api/v1/users')
      .set('Cookie', adminAlphaSession.cookieHeader)
      .set('X-CSRF-Token', adminAlphaSession.csrfToken)
      .send({
        email: residentAlphaEmail,
        password: initialPassword,
        firstName: 'Residente',
        lastName: 'Alpha',
        roles: [RoleCode.RESIDENT],
      })
      .expect(201);
    residentAlphaId = resUserAlpha.body.id;
    createdUserIds.add(residentAlphaId);

    await request(app.getHttpServer())
      .post('/api/v1/residents')
      .set('Cookie', adminAlphaSession.cookieHeader)
      .set('X-CSRF-Token', adminAlphaSession.csrfToken)
      .send({
        propertyId: propAlpha1Id,
        userId: residentAlphaId,
        relationship: ResidentRelationship.OWNER,
        isPrimary: true,
      })
      .expect(201);

    const guardUserAlpha = await request(app.getHttpServer())
      .post('/api/v1/users')
      .set('Cookie', adminAlphaSession.cookieHeader)
      .set('X-CSRF-Token', adminAlphaSession.csrfToken)
      .send({
        email: guardAlphaEmail,
        password: initialPassword,
        firstName: 'Vigilante',
        lastName: 'Alpha',
        roles: [RoleCode.GUARD],
      })
      .expect(201);
    guardAlphaId = guardUserAlpha.body.id;
    createdUserIds.add(guardAlphaId);

    // ADMIN Beta crea 1 vivienda y 1 RESIDENT en Beta
    const pb1 = await request(app.getHttpServer())
      .post('/api/v1/properties')
      .set('Cookie', adminBetaSession.cookieHeader)
      .set('X-CSRF-Token', adminBetaSession.csrfToken)
      .send({ identifier: 'Depto B-1', type: PropertyType.APARTMENT, building: 'Torre B' })
      .expect(201);
    propBeta1Id = pb1.body.id;

    const resUserBeta = await request(app.getHttpServer())
      .post('/api/v1/users')
      .set('Cookie', adminBetaSession.cookieHeader)
      .set('X-CSRF-Token', adminBetaSession.csrfToken)
      .send({
        email: residentBetaEmail,
        password: initialPassword,
        firstName: 'Residente',
        lastName: 'Beta',
        roles: [RoleCode.RESIDENT],
      })
      .expect(201);
    residentBetaId = resUserBeta.body.id;
    createdUserIds.add(residentBetaId);

    // Multi-residencial con roles distintos:
    // ADMIN Beta asocia por correo a adminAlpha (ADMIN en Alpha) como RESIDENT en Beta
    const crossMembership = await request(app.getHttpServer())
      .post('/api/v1/memberships')
      .set('Cookie', adminBetaSession.cookieHeader)
      .set('X-CSRF-Token', adminBetaSession.csrfToken)
      .send({
        email: adminAlphaEmail,
        roles: [RoleCode.RESIDENT],
      })
      .expect(201);
    membershipBetaId = crossMembership.body.id;
    expect(crossMembership.body.residentialId).toBe(resBetaId);
    expect(crossMembership.body.roles).toEqual([RoleCode.RESIDENT]);
  });

  it('3. Valida RBAC estricto para ADMIN, RESIDENT y GUARD y cambio de rol al cambiar de residencial', async () => {
    // ADMIN Alpha NO puede crear residenciales (solo SUPERADMIN)
    await request(app.getHttpServer())
      .post('/api/v1/residentials')
      .set('Cookie', adminAlphaSession.cookieHeader)
      .set('X-CSRF-Token', adminAlphaSession.csrfToken)
      .send({ name: 'No Autorizado' })
      .expect(403);

    // Login RESIDENT Alpha
    const loginRes = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: residentAlphaEmail, password: initialPassword })
      .expect(200);
    residentAlphaSession = extractCookies(loginRes);
    expect(loginRes.body.user.activeRoles).toEqual([RoleCode.RESIDENT]);

    // RESIDENT solo ve su propia vivienda (Casa A-1), NO Casa A-2
    const resProps = await request(app.getHttpServer())
      .get('/api/v1/properties')
      .set('Cookie', residentAlphaSession.cookieHeader)
      .expect(200);
    expect(resProps.body.items.map((p: { id: string }) => p.id)).toEqual([propAlpha1Id]);
    expect(resProps.body.items.map((p: { id: string }) => p.id)).not.toContain(propAlpha2Id);

    // RESIDENT bloqueado en rutas administrativas (403)
    await request(app.getHttpServer())
      .get('/api/v1/users')
      .set('Cookie', residentAlphaSession.cookieHeader)
      .expect(403);
    await request(app.getHttpServer())
      .post('/api/v1/properties')
      .set('Cookie', residentAlphaSession.cookieHeader)
      .set('X-CSRF-Token', residentAlphaSession.csrfToken)
      .send({ identifier: 'Ilegal', type: PropertyType.HOUSE })
      .expect(403);

    // Login GUARD Alpha
    const loginGuard = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: guardAlphaEmail, password: initialPassword })
      .expect(200);
    guardAlphaSession = extractCookies(loginGuard);
    expect(loginGuard.body.user.activeRoles).toEqual([RoleCode.GUARD]);

    // GUARD puede consultar viviendas de Alpha y dashboard, pero NO crear/modificar viviendas ni ver usuarios
    const guardProps = await request(app.getHttpServer())
      .get('/api/v1/properties')
      .set('Cookie', guardAlphaSession.cookieHeader)
      .expect(200);
    expect(guardProps.body.items).toHaveLength(2);

    await request(app.getHttpServer())
      .get('/api/v1/dashboard/summary')
      .set('Cookie', guardAlphaSession.cookieHeader)
      .expect(200);

    await request(app.getHttpServer())
      .post('/api/v1/properties')
      .set('Cookie', guardAlphaSession.cookieHeader)
      .set('X-CSRF-Token', guardAlphaSession.csrfToken)
      .send({ identifier: 'No Permitida', type: PropertyType.HOUSE })
      .expect(403);

    await request(app.getHttpServer())
      .get('/api/v1/users')
      .set('Cookie', guardAlphaSession.cookieHeader)
      .expect(403);

    await request(app.getHttpServer())
      .get('/api/v1/memberships')
      .set('Cookie', guardAlphaSession.cookieHeader)
      .expect(403);

    // Multi-residencial: adminAlpha cambia de Alpha (ADMIN) -> Beta (RESIDENT)
    const switchedToBeta = await request(app.getHttpServer())
      .post('/api/v1/auth/switch-residential')
      .set('Cookie', adminAlphaSession.cookieHeader)
      .set('X-CSRF-Token', adminAlphaSession.csrfToken)
      .send({ residentialId: resBetaId })
      .expect(200);
    expect(switchedToBeta.body.user.activeResidentialId).toBe(resBetaId);
    expect(switchedToBeta.body.user.activeRoles).toEqual([RoleCode.RESIDENT]);

    const adminAsBetaResident = extractCookies(switchedToBeta);

    // Como RESIDENT en Beta pierde permisos de ADMIN (403 en /users y POST /properties)
    await request(app.getHttpServer())
      .get('/api/v1/users')
      .set('Cookie', adminAsBetaResident.cookieHeader)
      .expect(403);
    await request(app.getHttpServer())
      .post('/api/v1/properties')
      .set('Cookie', adminAsBetaResident.cookieHeader)
      .set('X-CSRF-Token', adminAsBetaResident.csrfToken)
      .send({ identifier: 'Intruso Beta', type: PropertyType.HOUSE })
      .expect(403);

    // Regresa a Alpha y recupera rol ADMIN
    const switchedBack = await request(app.getHttpServer())
      .post('/api/v1/auth/switch-residential')
      .set('Cookie', adminAsBetaResident.cookieHeader)
      .set('X-CSRF-Token', adminAsBetaResident.csrfToken)
      .send({ residentialId: resAlphaId })
      .expect(200);
    expect(switchedBack.body.user.activeRoles).toContain(RoleCode.ADMIN);
    adminAlphaSession = extractCookies(switchedBack);
  });

  it('4. Aislamiento multi-tenant estricto: un usuario de Alpha NO puede consultar ni modificar datos de Beta', async () => {
    // 4.1 Consultar / modificar vivienda de Beta desde sesión de Alpha -> 404
    await request(app.getHttpServer())
      .get(`/api/v1/properties/${propBeta1Id}`)
      .set('Cookie', adminAlphaSession.cookieHeader)
      .expect(404);

    await request(app.getHttpServer())
      .patch(`/api/v1/properties/${propBeta1Id}`)
      .set('Cookie', adminAlphaSession.cookieHeader)
      .set('X-CSRF-Token', adminAlphaSession.csrfToken)
      .send({ identifier: 'Modificada Cross-Tenant' })
      .expect(404);

    await request(app.getHttpServer())
      .patch(`/api/v1/properties/${propBeta1Id}/status`)
      .set('Cookie', adminAlphaSession.cookieHeader)
      .set('X-CSRF-Token', adminAlphaSession.csrfToken)
      .send({ isActive: false })
      .expect(404);

    // 4.2 Consultar / editar usuario de Beta desde Alpha -> 403 y listado no lo expone
    const alphaUsers = await request(app.getHttpServer())
      .get('/api/v1/users')
      .set('Cookie', adminAlphaSession.cookieHeader)
      .expect(200);
    expect(alphaUsers.body.items.map((u: { id: string }) => u.id)).not.toContain(residentBetaId);

    await request(app.getHttpServer())
      .get(`/api/v1/users/${residentBetaId}`)
      .set('Cookie', adminAlphaSession.cookieHeader)
      .expect(403);

    await request(app.getHttpServer())
      .patch(`/api/v1/users/${residentBetaId}`)
      .set('Cookie', adminAlphaSession.cookieHeader)
      .set('X-CSRF-Token', adminAlphaSession.csrfToken)
      .send({ firstName: 'Hackeado' })
      .expect(403);

    // 4.3 Asociar residente de Alpha a vivienda de Beta -> 404
    await request(app.getHttpServer())
      .post('/api/v1/residents')
      .set('Cookie', adminAlphaSession.cookieHeader)
      .set('X-CSRF-Token', adminAlphaSession.csrfToken)
      .send({
        propertyId: propBeta1Id,
        userId: residentAlphaId,
        relationship: ResidentRelationship.TENANT,
      })
      .expect(404);

    // 4.4 Editar residencial Beta o membresía de Beta desde Alpha -> 403 / 404
    await request(app.getHttpServer())
      .patch(`/api/v1/residentials/${resBetaId}`)
      .set('Cookie', adminAlphaSession.cookieHeader)
      .set('X-CSRF-Token', adminAlphaSession.csrfToken)
      .send({ name: 'Hijacked Beta' })
      .expect(403);

    await request(app.getHttpServer())
      .patch(`/api/v1/memberships/${membershipBetaId}`)
      .set('Cookie', adminAlphaSession.cookieHeader)
      .set('X-CSRF-Token', adminAlphaSession.csrfToken)
      .send({ roles: [RoleCode.ADMIN] })
      .expect(404);

    // 4.5 Suplantación de tenant en header X-Residential-Id o body residentialId -> 403
    await request(app.getHttpServer())
      .get('/api/v1/properties')
      .set('Cookie', adminAlphaSession.cookieHeader)
      .set('X-Residential-Id', resBetaId)
      .expect(403);

    await request(app.getHttpServer())
      .post('/api/v1/users')
      .set('Cookie', adminAlphaSession.cookieHeader)
      .set('X-CSRF-Token', adminAlphaSession.csrfToken)
      .send({
        email: `spoof.${runId}@sac-e2e.local`,
        password: initialPassword,
        firstName: 'Spoof',
        lastName: 'Attempt',
        residentialId: resBetaId,
        roles: [RoleCode.ADMIN],
      })
      .expect(403);

    // 4.6 GUARD de Alpha NO puede cambiar a Beta (no tiene membresía allí) -> 403
    await request(app.getHttpServer())
      .post('/api/v1/auth/switch-residential')
      .set('Cookie', guardAlphaSession.cookieHeader)
      .set('X-CSRF-Token', guardAlphaSession.csrfToken)
      .send({ residentialId: resBetaId })
      .expect(403);

    // 4.7 ADMIN Beta NO puede desactivar globalmente a adminAlpha porque pertenece también a Alpha -> 403
    const alphaAdminUser = await prisma.user.findUnique({ where: { email: adminAlphaEmail } });
    await request(app.getHttpServer())
      .patch(`/api/v1/users/${alphaAdminUser!.id}/status`)
      .set('Cookie', adminBetaSession.cookieHeader)
      .set('X-CSRF-Token', adminBetaSession.csrfToken)
      .send({ isActive: false })
      .expect(403);
  });

  it('5. Cambio de contraseña, recuperación con token de un solo uso y cierre de sesión', async () => {
    // 5.1 Change password rechaza repetir misma contraseña y acepta una nueva
    await request(app.getHttpServer())
      .patch('/api/v1/auth/change-password')
      .set('Cookie', guardAlphaSession.cookieHeader)
      .set('X-CSRF-Token', guardAlphaSession.csrfToken)
      .send({ currentPassword: initialPassword, newPassword: initialPassword })
      .expect(400);

    const changedPass = 'GuardNew#2026';
    await request(app.getHttpServer())
      .patch('/api/v1/auth/change-password')
      .set('Cookie', guardAlphaSession.cookieHeader)
      .set('X-CSRF-Token', guardAlphaSession.csrfToken)
      .send({ currentPassword: initialPassword, newPassword: changedPass })
      .expect(200);

    // 5.2 Forgot password devuelve respuesta neutra tanto para correo real como inexistente
    await request(app.getHttpServer())
      .post('/api/v1/auth/forgot-password')
      .send({ email: 'does-not-exist@sac-e2e.local' })
      .expect(200);

    lastResetUrl = null;
    await request(app.getHttpServer())
      .post('/api/v1/auth/forgot-password')
      .send({ email: guardAlphaEmail })
      .expect(200);

    expect(lastResetUrl).toBeTruthy();
    const resetToken = new URL(lastResetUrl!).searchParams.get('token')!;
    expect(resetToken).toBeTruthy();

    const recoveredPass = 'GuardRecovered#2026';
    await request(app.getHttpServer())
      .post('/api/v1/auth/reset-password')
      .send({ token: resetToken, newPassword: recoveredPass })
      .expect(200);

    // Reutilizar el mismo token de recuperación falla (400)
    await request(app.getHttpServer())
      .post('/api/v1/auth/reset-password')
      .send({ token: resetToken, newPassword: 'AnotherPass#2026' })
      .expect(400);

    // La sesión previa del vigilante quedó revocada tras el reset -> 401
    await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Cookie', guardAlphaSession.cookieHeader)
      .expect(401);

    // Contraseña anterior ya no sirve (401), nueva contraseña sí (200)
    await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: guardAlphaEmail, password: changedPass })
      .expect(401);

    const reloginGuard = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: guardAlphaEmail, password: recoveredPass })
      .expect(200);
    const freshGuardSession = extractCookies(reloginGuard);

    // 5.3 Logout revoca sesión en BD y bloquea uso posterior de la cookie
    await request(app.getHttpServer())
      .post('/api/v1/auth/logout')
      .set('Cookie', freshGuardSession.cookieHeader)
      .set('X-CSRF-Token', freshGuardSession.csrfToken)
      .expect(200);

    await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Cookie', freshGuardSession.cookieHeader)
      .expect(401);
  });
});
