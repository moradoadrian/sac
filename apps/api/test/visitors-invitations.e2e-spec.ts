import * as fs from 'node:fs';
import * as path from 'node:path';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import cookieParser from 'cookie-parser';
import {
  InvitationStatus,
  InvitationType,
  InvitationValidationCode,
  PropertyType,
  ResidentRelationship,
  RoleCode,
  VehicleType,
} from '@sac/shared-types';
import { PrismaService } from '../src/common/prisma/prisma.service';
import { PasswordService } from '../src/auth/password.service';
import { QrTokenService } from '../src/invitations/qr-token.service';
import { AllExceptionsFilter } from '../src/common/filters/http-exception.filter';

function loadLocalEnv(): void {
  const envPath = path.resolve(__dirname, '..', '.env');
  if (!fs.existsSync(envPath)) {
    throw new Error('SAC/apps/api/.env es requerido para ejecutar E2E en Neon development');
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

interface AuthSession {
  cookieHeader: string;
  csrfToken: string;
}

function extractSession(res: request.Response): AuthSession {
  const rawSetCookies = (res.headers['set-cookie'] as unknown as string[]) ?? [];
  return {
    cookieHeader: rawSetCookies.map((c) => c.split(';')[0]).join('; '),
    csrfToken: res.body?.csrfToken ?? '',
  };
}

describe('SAC Visitors & QR Invitations E2E (Security, Concurrency & Multi-Tenant on Neon development)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let qrTokenService: QrTokenService;

  const runId = Date.now().toString(36);
  const createdUserIds = new Set<string>();
  const createdResidentialIds = new Set<string>();
  const pass = 'SacQr#2026';

  const superEmail = `qr.super.${runId}@sac-e2e.local`;
  const adminAEmail = `qr.admin.a.${runId}@sac-e2e.local`;
  const adminBEmail = `qr.admin.b.${runId}@sac-e2e.local`;
  const resA1Email = `qr.res.a1.${runId}@sac-e2e.local`;
  const resA2Email = `qr.res.a2.${runId}@sac-e2e.local`;
  const guardAEmail = `qr.guard.a.${runId}@sac-e2e.local`;
  const resB1Email = `qr.res.b1.${runId}@sac-e2e.local`;

  let superSession: AuthSession;
  let adminASession: AuthSession;
  let adminBSession: AuthSession;
  let resA1Session: AuthSession;
  let resA2Session: AuthSession;
  let guardASession: AuthSession;

  let resAId: string;
  let resBId: string;
  let propA1Id: string;
  let propA2Id: string;
  let propB1Id: string;
  let resA1Id: string;
  let resA2Id: string;
  let resB1Id: string;
  let visitorAId: string;
  let visitorBId: string;
  let invitationBToken: string;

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
    qrTokenService = app.get(QrTokenService);
    await prisma.$connect();

    // SUPERADMIN aislado (no toca usuarios reales de development)
    const passwordService = app.get(PasswordService);
    const superUser = await prisma.user.create({
      data: {
        email: superEmail,
        passwordHash: await passwordService.hash(pass),
        firstName: 'Super',
        lastName: 'QR',
        isActive: true,
        platformAdmin: { create: { isActive: true, notes: 'E2E isolated QR superadmin' } },
      },
    });
    createdUserIds.add(superUser.id);

    const loginSuper = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: superEmail, password: pass })
      .expect(200);
    superSession = extractSession(loginSuper);

    // Residenciales A y B
    const rA = await request(app.getHttpServer())
      .post('/api/v1/residentials')
      .set('Cookie', superSession.cookieHeader)
      .set('X-CSRF-Token', superSession.csrfToken)
      .send({
        name: `QR Residencial A ${runId}`,
        initialAdmin: { email: adminAEmail, firstName: 'Admin', lastName: 'Alpha', password: pass },
      })
      .expect(201);
    resAId = rA.body.id;
    createdResidentialIds.add(resAId);

    const rB = await request(app.getHttpServer())
      .post('/api/v1/residentials')
      .set('Cookie', superSession.cookieHeader)
      .set('X-CSRF-Token', superSession.csrfToken)
      .send({
        name: `QR Residencial B ${runId}`,
        initialAdmin: { email: adminBEmail, firstName: 'Admin', lastName: 'Beta', password: pass },
      })
      .expect(201);
    resBId = rB.body.id;
    createdResidentialIds.add(resBId);

    // Login Admins
    const lA = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: adminAEmail, password: pass })
      .expect(200);
    adminASession = extractSession(lA);
    createdUserIds.add(lA.body.user.id);

    const lB = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: adminBEmail, password: pass })
      .expect(200);
    adminBSession = extractSession(lB);
    createdUserIds.add(lB.body.user.id);

    // Viviendas
    const pA1 = await request(app.getHttpServer())
      .post('/api/v1/properties')
      .set('Cookie', adminASession.cookieHeader)
      .set('X-CSRF-Token', adminASession.csrfToken)
      .send({ identifier: 'Casa QR-1', type: PropertyType.HOUSE })
      .expect(201);
    propA1Id = pA1.body.id;

    const pA2 = await request(app.getHttpServer())
      .post('/api/v1/properties')
      .set('Cookie', adminASession.cookieHeader)
      .set('X-CSRF-Token', adminASession.csrfToken)
      .send({ identifier: 'Casa QR-2', type: PropertyType.HOUSE })
      .expect(201);
    propA2Id = pA2.body.id;

    const pB1 = await request(app.getHttpServer())
      .post('/api/v1/properties')
      .set('Cookie', adminBSession.cookieHeader)
      .set('X-CSRF-Token', adminBSession.csrfToken)
      .send({ identifier: 'Casa B-1', type: PropertyType.HOUSE })
      .expect(201);
    propB1Id = pB1.body.id;

    // Usuarios y residentes
    const makeUser = async (session: AuthSession, email: string, first: string, roles: RoleCode[]) => {
      const u = await request(app.getHttpServer())
        .post('/api/v1/users')
        .set('Cookie', session.cookieHeader)
        .set('X-CSRF-Token', session.csrfToken)
        .send({ email, password: pass, firstName: first, lastName: 'Test', roles })
        .expect(201);
      createdUserIds.add(u.body.id);
      return u.body.id as string;
    };

    resA1Id = await makeUser(adminASession, resA1Email, 'Sofía', [RoleCode.RESIDENT]);
    resA2Id = await makeUser(adminASession, resA2Email, 'Diego', [RoleCode.RESIDENT]);
    await makeUser(adminASession, guardAEmail, 'Marco', [RoleCode.GUARD]);
    resB1Id = await makeUser(adminBSession, resB1Email, 'Elena', [RoleCode.RESIDENT]);

    for (const [sess, propId, userId] of [
      [adminASession, propA1Id, resA1Id],
      [adminASession, propA2Id, resA2Id],
      [adminBSession, propB1Id, resB1Id],
    ] as Array<[AuthSession, string, string]>) {
      await request(app.getHttpServer())
        .post('/api/v1/residents')
        .set('Cookie', sess.cookieHeader)
        .set('X-CSRF-Token', sess.csrfToken)
        .send({ propertyId: propId, userId, relationship: ResidentRelationship.OWNER, isPrimary: true })
        .expect(201);
    }

    // Login RESIDENT A1, RESIDENT A2, GUARD A
    resA1Session = extractSession(
      await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .send({ email: resA1Email, password: pass })
        .expect(200),
    );
    resA2Session = extractSession(
      await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .send({ email: resA2Email, password: pass })
        .expect(200),
    );
    guardASession = extractSession(
      await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .send({ email: guardAEmail, password: pass })
        .expect(200),
    );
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
          await prisma.invitationEvent.deleteMany({ where: { residentialId: { in: resIds } } });
          await prisma.invitationVehicle.deleteMany({ where: { residentialId: { in: resIds } } });
          await prisma.invitationToken.deleteMany({ where: { residentialId: { in: resIds } } });
          await prisma.invitation.deleteMany({ where: { residentialId: { in: resIds } } });
          await prisma.visitor.deleteMany({ where: { residentialId: { in: resIds } } });
          await prisma.propertyResident.deleteMany({ where: { residentialId: { in: resIds } } });
          await prisma.property.deleteMany({ where: { residentialId: { in: resIds } } });
          await prisma.memberRole.deleteMany({ where: { residentialId: { in: resIds } } });
          await prisma.residentialMember.deleteMany({ where: { residentialId: { in: resIds } } });
        }
        if (userIds.length > 0) {
          await prisma.refreshSession.deleteMany({ where: { userId: { in: userIds } } });
          await prisma.passwordResetToken.deleteMany({ where: { userId: { in: userIds } } });
          await prisma.platformAdmin.deleteMany({ where: { userId: { in: userIds } } });
          await prisma.user.deleteMany({ where: { id: { in: userIds } } });
        }
        if (resIds.length > 0) {
          await prisma.residential.deleteMany({ where: { id: { in: resIds } } });
        }
      }
    } finally {
      if (app) await app.close();
    }
  });

  it('1. CRUD de visitantes, duplicados, baja lógica y aislamiento multi-tenant', async () => {
    const vA = await request(app.getHttpServer())
      .post('/api/v1/visitors')
      .set('Cookie', resA1Session.cookieHeader)
      .set('X-CSRF-Token', resA1Session.csrfToken)
      .send({
        fullName: 'Javier Morales',
        phone: '+52 477 999 0001',
        documentType: 'INE',
        documentLast4: '4821',
        notes: 'Familiar autorizado',
      })
      .expect(201);
    visitorAId = vA.body.id;

    // Duplicado nombre+teléfono en mismo residencial -> 409
    await request(app.getHttpServer())
      .post('/api/v1/visitors')
      .set('Cookie', adminASession.cookieHeader)
      .set('X-CSRF-Token', adminASession.csrfToken)
      .send({ fullName: 'javier morales', phone: '+52 477 999 0001' })
      .expect(409);

    // Visitante en Residencial B + invitación en B (para probar aislamiento de QR entre tenants)
    const vB = await request(app.getHttpServer())
      .post('/api/v1/visitors')
      .set('Cookie', adminBSession.cookieHeader)
      .set('X-CSRF-Token', adminBSession.csrfToken)
      .send({ fullName: 'Visitante Beta', phone: '+52 33 1000 2000' })
      .expect(201);
    visitorBId = vB.body.id;

    const invB = await request(app.getHttpServer())
      .post('/api/v1/invitations')
      .set('Cookie', adminBSession.cookieHeader)
      .set('X-CSRF-Token', adminBSession.csrfToken)
      .send({
        propertyId: propB1Id,
        visitorId: visitorBId,
        residentUserId: resB1Id,
        type: InvitationType.SINGLE_USE,
        validFrom: new Date(Date.now() - 60_000).toISOString(),
        validUntil: new Date(Date.now() + 3_600_000).toISOString(),
      })
      .expect(201);
    invitationBToken = invB.body.qrToken;

    // ADMIN A no puede ver ni editar visitante de B -> 404
    await request(app.getHttpServer())
      .get(`/api/v1/visitors/${visitorBId}`)
      .set('Cookie', adminASession.cookieHeader)
      .expect(404);

    // Baja lógica + reactivación en A
    const tempV = await request(app.getHttpServer())
      .post('/api/v1/visitors')
      .set('Cookie', adminASession.cookieHeader)
      .set('X-CSRF-Token', adminASession.csrfToken)
      .send({ fullName: 'Temporal Inactivo' })
      .expect(201);

    await request(app.getHttpServer())
      .delete(`/api/v1/visitors/${tempV.body.id}`)
      .set('Cookie', adminASession.cookieHeader)
      .set('X-CSRF-Token', adminASession.csrfToken)
      .expect(200);

    const inactiveList = await request(app.getHttpServer())
      .get('/api/v1/visitors')
      .query({ isActive: 'false' })
      .set('Cookie', adminASession.cookieHeader)
      .expect(200);
    expect(inactiveList.body.items.some((v: { id: string }) => v.id === tempV.body.id)).toBe(true);
  });

  it('2. Creación segura de invitaciones QR, sin PII, hash SHA-256 en BD y control RBAC', async () => {
    const validFrom = new Date(Date.now() - 60_000).toISOString();
    const validUntil = new Date(Date.now() + 3_600_000).toISOString();

    // RESIDENT A1 crea invitación en su vivienda con vehículo
    const created = await request(app.getHttpServer())
      .post('/api/v1/invitations')
      .set('Cookie', resA1Session.cookieHeader)
      .set('X-CSRF-Token', resA1Session.csrfToken)
      .send({
        propertyId: propA1Id,
        visitorId: visitorAId,
        type: InvitationType.SINGLE_USE,
        validFrom,
        validUntil,
        companionsCount: 2,
        purpose: 'Comida familiar',
        vehicle: {
          licensePlate: 'gto-777-q',
          vehicleType: VehicleType.CAR,
          brand: 'Mazda',
          color: 'Rojo',
        },
      })
      .expect(201);

    const rawToken = created.body.qrToken as string;
    const invId = created.body.invitation.id as string;

    // El token QR es opaco y NO contiene PII ni IDs internos
    expect(rawToken.length).toBeGreaterThanOrEqual(40);
    expect(rawToken).not.toContain('Javier');
    expect(rawToken).not.toContain(invId);
    expect(rawToken).not.toContain(resAId);

    // En PostgreSQL se guarda únicamente el hash SHA-256
    const dbToken = await prisma.invitationToken.findFirst({ where: { invitationId: invId } });
    expect(dbToken?.tokenHash).toBe(qrTokenService.hash(rawToken));
    expect(dbToken?.tokenHash).not.toBe(rawToken);

    // GET /:id/qr nunca devuelve tokenHash
    const qrMeta = await request(app.getHttpServer())
      .get(`/api/v1/invitations/${invId}/qr`)
      .set('Cookie', resA1Session.cookieHeader)
      .expect(200);
    expect(qrMeta.body.hasActiveToken).toBe(true);
    expect(JSON.stringify(qrMeta.body)).not.toContain(dbToken!.tokenHash);

    // RESIDENT A1 NO puede crear invitaciones en vivienda ajena (Casa QR-2) -> 403
    await request(app.getHttpServer())
      .post('/api/v1/invitations')
      .set('Cookie', resA1Session.cookieHeader)
      .set('X-CSRF-Token', resA1Session.csrfToken)
      .send({ propertyId: propA2Id, visitorId: visitorAId, validFrom, validUntil })
      .expect(403);

    // RESIDENT A2 NO puede consultar ni revocar invitación de RESIDENT A1 -> 403
    await request(app.getHttpServer())
      .get(`/api/v1/invitations/${invId}`)
      .set('Cookie', resA2Session.cookieHeader)
      .expect(403);

    await request(app.getHttpServer())
      .post(`/api/v1/invitations/${invId}/revoke`)
      .set('Cookie', resA2Session.cookieHeader)
      .set('X-CSRF-Token', resA2Session.csrfToken)
      .send({ reason: 'Intento ajeno' })
      .expect(403);

    // GUARD A NO puede crear ni revocar invitaciones -> 403
    await request(app.getHttpServer())
      .post('/api/v1/invitations')
      .set('Cookie', guardASession.cookieHeader)
      .set('X-CSRF-Token', guardASession.csrfToken)
      .send({ propertyId: propA1Id, visitorId: visitorAId, validFrom, validUntil })
      .expect(403);

    await request(app.getHttpServer())
      .post(`/api/v1/invitations/${invId}/revoke`)
      .set('Cookie', guardASession.cookieHeader)
      .set('X-CSRF-Token', guardASession.csrfToken)
      .send({ reason: 'Guardia bloqueado' })
      .expect(403);

    // Regenerar QR invalida el token previo y emite uno nuevo
    const regen = await request(app.getHttpServer())
      .post(`/api/v1/invitations/${invId}/regenerate-qr`)
      .set('Cookie', resA1Session.cookieHeader)
      .set('X-CSRF-Token', resA1Session.csrfToken)
      .expect(200);
    expect(regen.body.qrToken).not.toBe(rawToken);

    const oldTokenCheck = await request(app.getHttpServer())
      .post('/api/v1/invitations/validate')
      .set('Cookie', guardASession.cookieHeader)
      .set('X-CSRF-Token', guardASession.csrfToken)
      .send({ token: rawToken })
      .expect(200);
    expect(oldTokenCheck.body.valid).toBe(false);
    expect(oldTokenCheck.body.code).toBe(InvitationValidationCode.INVITATION_REVOKED);

    // Revocar invitación -> token regenerado ahora también devuelve INVITATION_REVOKED
    await request(app.getHttpServer())
      .post(`/api/v1/invitations/${invId}/revoke`)
      .set('Cookie', resA1Session.cookieHeader)
      .set('X-CSRF-Token', resA1Session.csrfToken)
      .send({ reason: 'Cambio de planes' })
      .expect(200);

    const afterRevoke = await request(app.getHttpServer())
      .post('/api/v1/invitations/validate')
      .set('Cookie', guardASession.cookieHeader)
      .set('X-CSRF-Token', guardASession.csrfToken)
      .send({ token: regen.body.qrToken })
      .expect(200);
    expect(afterRevoke.body.valid).toBe(false);
    expect(afterRevoke.body.code).toBe(InvitationValidationCode.INVITATION_REVOKED);
  });

  it('3. Validación QR: inexistente, manipulado, cross-tenant, futuro, vencido y concurrencia SINGLE_USE / MULTIPLE_USE', async () => {
    // 3.1 Token inexistente o manipulado -> INVITATION_NOT_FOUND sin exponer información
    const unknown = await request(app.getHttpServer())
      .post('/api/v1/invitations/validate')
      .set('Cookie', guardASession.cookieHeader)
      .set('X-CSRF-Token', guardASession.csrfToken)
      .send({ token: 'tampered_nonexistent_token_1234567890' })
      .expect(200);
    expect(unknown.body.valid).toBe(false);
    expect(unknown.body.code).toBe(InvitationValidationCode.INVITATION_NOT_FOUND);
    expect(unknown.body.invitation).toBeUndefined();

    // 3.2 Aislamiento multi-tenant: token válido de Residencial B validado por GUARD de Residencial A -> INVITATION_NOT_FOUND
    const crossTenant = await request(app.getHttpServer())
      .post('/api/v1/invitations/validate')
      .set('Cookie', guardASession.cookieHeader)
      .set('X-CSRF-Token', guardASession.csrfToken)
      .send({ token: invitationBToken })
      .expect(200);
    expect(crossTenant.body.valid).toBe(false);
    expect(crossTenant.body.code).toBe(InvitationValidationCode.INVITATION_NOT_FOUND);

    // 3.3 Invitación futura (PENDING) -> INVITATION_NOT_YET_VALID
    const futureInv = await request(app.getHttpServer())
      .post('/api/v1/invitations')
      .set('Cookie', resA1Session.cookieHeader)
      .set('X-CSRF-Token', resA1Session.csrfToken)
      .send({
        propertyId: propA1Id,
        visitorId: visitorAId,
        validFrom: new Date(Date.now() + 3_600_000).toISOString(),
        validUntil: new Date(Date.now() + 7_200_000).toISOString(),
      })
      .expect(201);
    expect(futureInv.body.invitation.status).toBe(InvitationStatus.PENDING);

    const notYet = await request(app.getHttpServer())
      .post('/api/v1/invitations/validate')
      .set('Cookie', guardASession.cookieHeader)
      .set('X-CSRF-Token', guardASession.csrfToken)
      .send({ token: futureInv.body.qrToken })
      .expect(200);
    expect(notYet.body.valid).toBe(false);
    expect(notYet.body.code).toBe(InvitationValidationCode.INVITATION_NOT_YET_VALID);

    // 3.4 Invitación expirada -> INVITATION_EXPIRED
    const expInv = await request(app.getHttpServer())
      .post('/api/v1/invitations')
      .set('Cookie', resA1Session.cookieHeader)
      .set('X-CSRF-Token', resA1Session.csrfToken)
      .send({
        propertyId: propA1Id,
        visitorId: visitorAId,
        validFrom: new Date(Date.now() - 120_000).toISOString(),
        validUntil: new Date(Date.now() + 600_000).toISOString(),
      })
      .expect(201);

    // Simular vencimiento en BD para probar transición real a EXPIRED
    const pastTime = new Date(Date.now() - 10_000);
    await prisma.invitation.update({
      where: { id: expInv.body.invitation.id },
      data: { validUntil: pastTime },
    });

    const expiredRes = await request(app.getHttpServer())
      .post('/api/v1/invitations/validate')
      .set('Cookie', guardASession.cookieHeader)
      .set('X-CSRF-Token', guardASession.csrfToken)
      .send({ token: expInv.body.qrToken })
      .expect(200);
    expect(expiredRes.body.valid).toBe(false);
    expect(expiredRes.body.code).toBe(InvitationValidationCode.INVITATION_EXPIRED);

    // 3.5 CONCURRENCIA REAL: 2 validaciones simultáneas de una invitación SINGLE_USE
    const singleInv = await request(app.getHttpServer())
      .post('/api/v1/invitations')
      .set('Cookie', resA1Session.cookieHeader)
      .set('X-CSRF-Token', resA1Session.csrfToken)
      .send({
        propertyId: propA1Id,
        visitorId: visitorAId,
        type: InvitationType.SINGLE_USE,
        validFrom: new Date(Date.now() - 60_000).toISOString(),
        validUntil: new Date(Date.now() + 3_600_000).toISOString(),
      })
      .expect(201);

    const singleRace = await Promise.all([
      request(app.getHttpServer())
        .post('/api/v1/invitations/validate')
        .set('Cookie', guardASession.cookieHeader)
        .set('X-CSRF-Token', guardASession.csrfToken)
        .send({ token: singleInv.body.qrToken }),
      request(app.getHttpServer())
        .post('/api/v1/invitations/validate')
        .set('Cookie', guardASession.cookieHeader)
        .set('X-CSRF-Token', guardASession.csrfToken)
        .send({ token: singleInv.body.qrToken }),
    ]);

    const singleValid = singleRace.filter(
      (r) => r.status === 200 && r.body.code === InvitationValidationCode.INVITATION_VALID,
    );
    const singleUsed = singleRace.filter(
      (r) => r.status === 200 && r.body.code === InvitationValidationCode.INVITATION_ALREADY_USED,
    );
    expect(singleValid).toHaveLength(1);
    expect(singleUsed).toHaveLength(1);

    const dbSingle = await prisma.invitation.findUnique({
      where: { id: singleInv.body.invitation.id },
    });
    expect(dbSingle?.entriesCount).toBe(1);
    expect(dbSingle?.status).toBe(InvitationStatus.USED);

    // 3.6 CONCURRENCIA REAL: 3 validaciones simultáneas de una invitación MULTIPLE_USE (maxEntries=2)
    const multiInv = await request(app.getHttpServer())
      .post('/api/v1/invitations')
      .set('Cookie', resA1Session.cookieHeader)
      .set('X-CSRF-Token', resA1Session.csrfToken)
      .send({
        propertyId: propA1Id,
        visitorId: visitorAId,
        type: InvitationType.MULTIPLE_USE,
        maxEntries: 2,
        validFrom: new Date(Date.now() - 60_000).toISOString(),
        validUntil: new Date(Date.now() + 3_600_000).toISOString(),
      })
      .expect(201);

    const multiRace = await Promise.all([
      request(app.getHttpServer())
        .post('/api/v1/invitations/validate')
        .set('Cookie', guardASession.cookieHeader)
        .set('X-CSRF-Token', guardASession.csrfToken)
        .send({ token: multiInv.body.qrToken }),
      request(app.getHttpServer())
        .post('/api/v1/invitations/validate')
        .set('Cookie', guardASession.cookieHeader)
        .set('X-CSRF-Token', guardASession.csrfToken)
        .send({ token: multiInv.body.qrToken }),
      request(app.getHttpServer())
        .post('/api/v1/invitations/validate')
        .set('Cookie', guardASession.cookieHeader)
        .set('X-CSRF-Token', guardASession.csrfToken)
        .send({ token: multiInv.body.qrToken }),
    ]);

    const multiValid = multiRace.filter(
      (r) => r.status === 200 && r.body.code === InvitationValidationCode.INVITATION_VALID,
    );
    const multiLimit = multiRace.filter(
      (r) => r.status === 200 && r.body.code === InvitationValidationCode.INVITATION_LIMIT_REACHED,
    );
    expect(multiValid).toHaveLength(2);
    expect(multiLimit).toHaveLength(1);

    const dbMulti = await prisma.invitation.findUnique({
      where: { id: multiInv.body.invitation.id },
    });
    expect(dbMulti?.entriesCount).toBe(2);
    expect(dbMulti?.status).toBe(InvitationStatus.USED);
  });
});
