import * as fs from 'node:fs';
import * as path from 'node:path';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import {
  AccessDirection,
  AccessEventResult,
  AccessMethod,
  InvitationStatus,
  InvitationType,
  InvitationValidationCode,
  PropertyType,
  ResidentRelationship,
  RoleCode,
} from '@sac/shared-types';
import { AllExceptionsFilter } from '../src/common/filters/http-exception.filter';
import { PrismaService } from '../src/common/prisma/prisma.service';
import { PasswordService } from '../src/auth/password.service';
import { InvitationsService } from '../src/invitations/invitations.service';
import { QrTokenService } from '../src/invitations/qr-token.service';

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

jest.setTimeout(180_000);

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

describe('SAC Access Control E2E (QR Entry/Exit, Rollback, Concurrency, Manual & Multi-Tenant on Neon development)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let invitationsService: InvitationsService;
  let qrTokenService: QrTokenService;

  const runId = Date.now().toString(36);
  const createdUserIds = new Set<string>();
  const createdResidentialIds = new Set<string>();
  const pass = 'SacAcc#2026';

  const superEmail = `acc.super.${runId}@sac-e2e.local`;
  const adminAEmail = `acc.admin.a.${runId}@sac-e2e.local`;
  const adminBEmail = `acc.admin.b.${runId}@sac-e2e.local`;
  const resAEmail = `acc.res.a.${runId}@sac-e2e.local`;
  const guardAEmail = `acc.guard.a.${runId}@sac-e2e.local`;
  const guardBEmail = `acc.guard.b.${runId}@sac-e2e.local`;

  let superSession: AuthSession;
  let adminASession: AuthSession;
  let adminBSession: AuthSession;
  let residentASession: AuthSession;
  let guardASession: AuthSession;
  let guardBSession: AuthSession;

  let resAId: string;
  let resBId: string;
  let propAId: string;
  let propBId: string;
  let apAId: string;
  let apBId: string;
  let visitorAId: string;
  let visitorBId: string;
  let guardAUserId: string;
  let resAUserId: string;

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
    invitationsService = app.get(InvitationsService);
    qrTokenService = app.get(QrTokenService);
    await prisma.$connect();

    // SUPERADMIN aislado (no toca usuarios reales de development)
    const passwordService = app.get(PasswordService);
    const superUser = await prisma.user.create({
      data: {
        email: superEmail,
        passwordHash: await passwordService.hash(pass),
        firstName: 'Super',
        lastName: 'Access',
        isActive: true,
        platformAdmin: { create: { isActive: true, notes: 'E2E isolated access-control superadmin' } },
      },
    });
    createdUserIds.add(superUser.id);

    const loginSuper = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: superEmail, password: pass })
      .expect(200);
    superSession = extractSession(loginSuper);

    // Crear Residencial A y B con sus administradores
    const rA = await request(app.getHttpServer())
      .post('/api/v1/residentials')
      .set('Cookie', superSession.cookieHeader)
      .set('X-CSRF-Token', superSession.csrfToken)
      .send({
        name: `Acceso Residencial A ${runId}`,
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
        name: `Acceso Residencial B ${runId}`,
        initialAdmin: { email: adminBEmail, firstName: 'Admin', lastName: 'Beta', password: pass },
      })
      .expect(201);
    resBId = rB.body.id;
    createdResidentialIds.add(resBId);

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

    // Inicializar punto de acceso MAIN_GATE de forma segura e idempotente en A y B
    const initA1 = await request(app.getHttpServer())
      .post('/api/v1/access-control/access-points/init-default')
      .set('Cookie', adminASession.cookieHeader)
      .set('X-CSRF-Token', adminASession.csrfToken)
      .send({})
      .expect(201);
    expect(initA1.body.created).toBe(true);
    apAId = initA1.body.accessPoints[0].id;

    // Segunda llamada debe ser idempotente (no duplica)
    const initA2 = await request(app.getHttpServer())
      .post('/api/v1/access-control/access-points/init-default')
      .set('Cookie', adminASession.cookieHeader)
      .set('X-CSRF-Token', adminASession.csrfToken)
      .send({})
      .expect(201);
    expect(initA2.body.created).toBe(false);
    expect(initA2.body.accessPoints).toHaveLength(1);

    const initB = await request(app.getHttpServer())
      .post('/api/v1/access-control/access-points/init-default')
      .set('Cookie', adminBSession.cookieHeader)
      .set('X-CSRF-Token', adminBSession.csrfToken)
      .send({})
      .expect(201);
    apBId = initB.body.accessPoints[0].id;

    // Viviendas en A y B
    const pA = await request(app.getHttpServer())
      .post('/api/v1/properties')
      .set('Cookie', adminASession.cookieHeader)
      .set('X-CSRF-Token', adminASession.csrfToken)
      .send({ identifier: 'Casa ACC-A1', type: PropertyType.HOUSE })
      .expect(201);
    propAId = pA.body.id;

    const pB = await request(app.getHttpServer())
      .post('/api/v1/properties')
      .set('Cookie', adminBSession.cookieHeader)
      .set('X-CSRF-Token', adminBSession.csrfToken)
      .send({ identifier: 'Casa ACC-B1', type: PropertyType.HOUSE })
      .expect(201);
    propBId = pB.body.id;

    // Crear RESIDENT A, GUARD A y GUARD B
    const uResA = await request(app.getHttpServer())
      .post('/api/v1/users')
      .set('Cookie', adminASession.cookieHeader)
      .set('X-CSRF-Token', adminASession.csrfToken)
      .send({
        email: resAEmail,
        firstName: 'Residente',
        lastName: 'Alpha',
        password: pass,
        roles: [RoleCode.RESIDENT],
      })
      .expect(201);
    resAUserId = uResA.body.id;
    createdUserIds.add(resAUserId);

    await request(app.getHttpServer())
      .post('/api/v1/residents')
      .set('Cookie', adminASession.cookieHeader)
      .set('X-CSRF-Token', adminASession.csrfToken)
      .send({
        propertyId: propAId,
        userId: resAUserId,
        relationship: ResidentRelationship.OWNER,
        isPrimary: true,
        canCreateInvitations: true,
      })
      .expect(201);

    const uGuardA = await request(app.getHttpServer())
      .post('/api/v1/users')
      .set('Cookie', adminASession.cookieHeader)
      .set('X-CSRF-Token', adminASession.csrfToken)
      .send({
        email: guardAEmail,
        firstName: 'Guardia',
        lastName: 'Alpha',
        password: pass,
        roles: [RoleCode.GUARD],
      })
      .expect(201);
    guardAUserId = uGuardA.body.id;
    createdUserIds.add(guardAUserId);

    const uGuardB = await request(app.getHttpServer())
      .post('/api/v1/users')
      .set('Cookie', adminBSession.cookieHeader)
      .set('X-CSRF-Token', adminBSession.csrfToken)
      .send({
        email: guardBEmail,
        firstName: 'Guardia',
        lastName: 'Beta',
        password: pass,
        roles: [RoleCode.GUARD],
      })
      .expect(201);
    createdUserIds.add(uGuardB.body.id);

    // Login RESIDENT A, GUARD A, GUARD B
    const lResA = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: resAEmail, password: pass })
      .expect(200);
    residentASession = extractSession(lResA);

    const lGuardA = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: guardAEmail, password: pass })
      .expect(200);
    guardASession = extractSession(lGuardA);

    const lGuardB = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: guardBEmail, password: pass })
      .expect(200);
    guardBSession = extractSession(lGuardB);

    // Visitantes en A y B
    const vA = await request(app.getHttpServer())
      .post('/api/v1/visitors')
      .set('Cookie', adminASession.cookieHeader)
      .set('X-CSRF-Token', adminASession.csrfToken)
      .send({ fullName: 'Carlos Visitante A', phone: '8114445566' })
      .expect(201);
    visitorAId = vA.body.id;

    const vB = await request(app.getHttpServer())
      .post('/api/v1/visitors')
      .set('Cookie', adminBSession.cookieHeader)
      .set('X-CSRF-Token', adminBSession.csrfToken)
      .send({ fullName: 'Laura Visitante B', phone: '8117778899' })
      .expect(201);
    visitorBId = vB.body.id;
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
          // Eliminar notificaciones antes de access_events/properties/users (FK Restrict)
          await prisma.notification.deleteMany({
            where: { residentialId: { in: resIds } },
          });
          // Eliminar salidas antes que entradas por self-relation FK onDelete: Restrict
          await prisma.accessEvent.deleteMany({
            where: { residentialId: { in: resIds }, relatedEntryEventId: { not: null } },
          });
          await prisma.accessEvent.deleteMany({
            where: { residentialId: { in: resIds } },
          });
          await prisma.accessDevice.deleteMany({ where: { residentialId: { in: resIds } } });
          await prisma.accessPoint.deleteMany({ where: { residentialId: { in: resIds } } });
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

  const createInvitation = async (
    session: AuthSession,
    propertyId: string,
    visitorId: string,
    type: InvitationType,
    maxEntries?: number,
  ) => {
    const now = Date.now();
    const res = await request(app.getHttpServer())
      .post('/api/v1/invitations')
      .set('Cookie', session.cookieHeader)
      .set('X-CSRF-Token', session.csrfToken)
      .send({
        propertyId,
        visitorId,
        type,
        ...(maxEntries ? { maxEntries } : {}),
        validFrom: new Date(now - 60_000).toISOString(),
        validUntil: new Date(now + 3600_000).toISOString(),
        purpose: 'Prueba E2E control acceso',
      })
      .expect(201);
    return res.body as { invitation: { id: string }; qrToken: string };
  };

  it('1. Control RBAC: RESIDENT no registra ni consulta global, GUARD no accede a admin/events y ADMIN respeta aislamiento', async () => {
    // RESIDENT bloqueado en todos los endpoints de control de acceso
    await request(app.getHttpServer())
      .post('/api/v1/access-control/entries/qr')
      .set('Cookie', residentASession.cookieHeader)
      .set('X-CSRF-Token', residentASession.csrfToken)
      .send({ token: 'resident_forbidden_token_123456', accessPointId: apAId })
      .expect(403);

    await request(app.getHttpServer())
      .post('/api/v1/access-control/entries/manual')
      .set('Cookie', residentASession.cookieHeader)
      .set('X-CSRF-Token', residentASession.csrfToken)
      .send({
        accessPointId: apAId,
        propertyId: propAId,
        visitorId: visitorAId,
        manualJustification: 'Intento no autorizado de residente',
      })
      .expect(403);

    await request(app.getHttpServer())
      .get('/api/v1/access-control/events')
      .set('Cookie', residentASession.cookieHeader)
      .expect(403);

    await request(app.getHttpServer())
      .get('/api/v1/access-control/admin/events')
      .set('Cookie', residentASession.cookieHeader)
      .expect(403);

    // GUARD bloqueado en supervisión administrativa
    await request(app.getHttpServer())
      .get('/api/v1/access-control/admin/events')
      .set('Cookie', guardASession.cookieHeader)
      .expect(403);

    // ADMIN bloqueado al intentar consultar otro residencial por query param
    await request(app.getHttpServer())
      .get(`/api/v1/access-control/admin/events?residentialId=${resBId}`)
      .set('Cookie', adminASession.cookieHeader)
      .expect(403);

    // GUARD A intentando usar punto de acceso del residencial B -> 404
    await request(app.getHttpServer())
      .post('/api/v1/access-control/entries/qr')
      .set('Cookie', guardASession.cookieHeader)
      .set('X-CSRF-Token', guardASession.csrfToken)
      .send({ token: 'cross_tenant_ap_token_12345678', accessPointId: apBId })
      .expect(404);
  });

  it('2. Flujo completo SINGLE_USE (entrada, visitantes dentro, rechazo reutilización, salida, rechazo salida duplicada y cross-tenant)', async () => {
    const { invitation, qrToken } = await createInvitation(
      residentASession,
      propAId,
      visitorAId,
      InvitationType.SINGLE_USE,
    );

    // Entrada QR autorizada
    const entryRes = await request(app.getHttpServer())
      .post('/api/v1/access-control/entries/qr')
      .set('Cookie', guardASession.cookieHeader)
      .set('X-CSRF-Token', guardASession.csrfToken)
      .send({ token: qrToken, accessPointId: apAId, licensePlate: 'ACC-101-A' })
      .expect(200);

    expect(entryRes.body.authorized).toBe(true);
    expect(entryRes.body.result).toBe(AccessEventResult.AUTHORIZED);
    expect(entryRes.body.event.direction).toBe(AccessDirection.ENTRY);
    expect(entryRes.body.event.method).toBe(AccessMethod.QR);
    expect(entryRes.body.event.invitationId).toBe(invitation.id);
    const entryEventId = entryRes.body.event.id;

    // Visitante aparece en /inside
    const insideBefore = await request(app.getHttpServer())
      .get('/api/v1/access-control/inside')
      .set('Cookie', guardASession.cookieHeader)
      .expect(200);
    expect(insideBefore.body.items.some((e: { id: string }) => e.id === entryEventId)).toBe(true);

    // Reintento de SINGLE_USE ya consumida -> ALREADY_USED y queda registrado el rechazo
    const reuseRes = await request(app.getHttpServer())
      .post('/api/v1/access-control/entries/qr')
      .set('Cookie', guardASession.cookieHeader)
      .set('X-CSRF-Token', guardASession.csrfToken)
      .send({ token: qrToken, accessPointId: apAId })
      .expect(200);
    expect(reuseRes.body.authorized).toBe(false);
    expect(reuseRes.body.result).toBe(AccessEventResult.ALREADY_USED);

    // Guardia B (otro residencial) intenta cerrar la entrada de Residencial A -> 404
    await request(app.getHttpServer())
      .post('/api/v1/access-control/exits')
      .set('Cookie', guardBSession.cookieHeader)
      .set('X-CSRF-Token', guardBSession.csrfToken)
      .send({ entryEventId, accessPointId: apBId })
      .expect(404);

    // Salida válida por Guardia A
    const exitRes = await request(app.getHttpServer())
      .post('/api/v1/access-control/exits')
      .set('Cookie', guardASession.cookieHeader)
      .set('X-CSRF-Token', guardASession.csrfToken)
      .send({ entryEventId, accessPointId: apAId, notes: 'Salida sin novedad' })
      .expect(201);
    expect(exitRes.body.direction).toBe(AccessDirection.EXIT);
    expect(exitRes.body.relatedEntryEventId).toBe(entryEventId);

    // Intento de salida duplicada -> 409 Conflict
    await request(app.getHttpServer())
      .post('/api/v1/access-control/exits')
      .set('Cookie', guardASession.cookieHeader)
      .set('X-CSRF-Token', guardASession.csrfToken)
      .send({ entryEventId, accessPointId: apAId })
      .expect(409);

    // Visitante ya no aparece en /inside
    const insideAfter = await request(app.getHttpServer())
      .get('/api/v1/access-control/inside')
      .set('Cookie', guardASession.cookieHeader)
      .expect(200);
    expect(insideAfter.body.items.some((e: { id: string }) => e.id === entryEventId)).toBe(false);
  });

  it('3. Múltiples ciclos Entrada/Salida en invitación MULTIPLE_USE (maxEntries=2) sin desperdiciar usos por entrada abierta', async () => {
    const { invitation, qrToken } = await createInvitation(
      residentASession,
      propAId,
      visitorAId,
      InvitationType.MULTIPLE_USE,
      2,
    );

    // Ciclo 1: Entrada 1
    const e1 = await request(app.getHttpServer())
      .post('/api/v1/access-control/entries/qr')
      .set('Cookie', guardASession.cookieHeader)
      .set('X-CSRF-Token', guardASession.csrfToken)
      .send({ token: qrToken, accessPointId: apAId })
      .expect(200);
    expect(e1.body.authorized).toBe(true);
    expect(e1.body.invitation.entriesCount).toBe(1);

    // Intento de re-entrada sin haber salido -> DENIED y NO consume el 2do uso
    const dupOpen = await request(app.getHttpServer())
      .post('/api/v1/access-control/entries/qr')
      .set('Cookie', guardASession.cookieHeader)
      .set('X-CSRF-Token', guardASession.csrfToken)
      .send({ token: qrToken, accessPointId: apAId })
      .expect(200);
    expect(dupOpen.body.authorized).toBe(false);
    expect(dupOpen.body.result).toBe(AccessEventResult.DENIED);

    const invAfterDup = await prisma.invitation.findUniqueOrThrow({ where: { id: invitation.id } });
    expect(invAfterDup.entriesCount).toBe(1);

    // Salida 1
    await request(app.getHttpServer())
      .post('/api/v1/access-control/exits')
      .set('Cookie', guardASession.cookieHeader)
      .set('X-CSRF-Token', guardASession.csrfToken)
      .send({ entryEventId: e1.body.event.id, accessPointId: apAId })
      .expect(201);

    // Ciclo 2: Entrada 2 (ahora sí consume el 2do uso y marca USED)
    const e2 = await request(app.getHttpServer())
      .post('/api/v1/access-control/entries/qr')
      .set('Cookie', guardASession.cookieHeader)
      .set('X-CSRF-Token', guardASession.csrfToken)
      .send({ token: qrToken, accessPointId: apAId })
      .expect(200);
    expect(e2.body.authorized).toBe(true);
    expect(e2.body.invitation.entriesCount).toBe(2);
    expect(e2.body.invitation.status).toBe(InvitationStatus.USED);

    // Salida 2
    await request(app.getHttpServer())
      .post('/api/v1/access-control/exits')
      .set('Cookie', guardASession.cookieHeader)
      .set('X-CSRF-Token', guardASession.csrfToken)
      .send({ entryEventId: e2.body.event.id, accessPointId: apAId })
      .expect(201);

    // Ciclo 3: Excede maxEntries -> LIMIT_REACHED
    const e3 = await request(app.getHttpServer())
      .post('/api/v1/access-control/entries/qr')
      .set('Cookie', guardASession.cookieHeader)
      .set('X-CSRF-Token', guardASession.csrfToken)
      .send({ token: qrToken, accessPointId: apAId })
      .expect(200);
    expect(e3.body.authorized).toBe(false);
    expect(e3.body.result).toBe(AccessEventResult.LIMIT_REACHED);
  });

  it('4. Reversión transaccional (Rollback real en PostgreSQL) si falla la creación del AccessEvent', async () => {
    const { invitation, qrToken } = await createInvitation(
      residentASession,
      propAId,
      visitorAId,
      InvitationType.SINGLE_USE,
    );

    const tokenHash = qrTokenService.hash(qrToken);

    // Simular fallo real dentro de la misma transacción PostgreSQL DESPUÉS de consumir la invitación
    await expect(
      prisma.$transaction(async (tx) => {
        const outcome = await invitationsService.validateAndOptionallyConsumeInTx(tx, {
          residentialId: resAId,
          tokenHash,
          actorUserId: guardAUserId,
          consume: true,
          now: new Date(),
          preventDuplicateOpenEntry: true,
        });
        expect(outcome.valid).toBe(true);

        // Fallo deliberado al insertar el AccessEvent (p.ej. FK inválida a un accessPointId inexistente)
        await tx.accessEvent.create({
          data: {
            residentialId: resAId,
            accessPointId: '00000000-0000-4000-8000-000000000000',
            invitationId: outcome.invitationId,
            propertyId: outcome.propertyId,
            visitorId: outcome.visitorId,
            guardUserId: guardAUserId,
            direction: AccessDirection.ENTRY,
            method: AccessMethod.QR,
            result: AccessEventResult.AUTHORIZED,
          },
        });
      }),
    ).rejects.toThrow();

    // Verificar en Neon PostgreSQL que el consumo de la invitación y el token se revirtieron por completo
    const invAfterRollback = await prisma.invitation.findUniqueOrThrow({
      where: { id: invitation.id },
      include: { tokens: true },
    });
    expect(invAfterRollback.entriesCount).toBe(0);
    expect(invAfterRollback.status).toBe(InvitationStatus.ACTIVE);
    expect(invAfterRollback.tokens[0].usedAt).toBeNull();

    const eventsCount = await prisma.accessEvent.count({
      where: { residentialId: resAId, invitationId: invitation.id },
    });
    expect(eventsCount).toBe(0);

    // Confirmar que el mismo QR sigue funcionando normalmente tras el rollback
    const retryEntry = await request(app.getHttpServer())
      .post('/api/v1/access-control/entries/qr')
      .set('Cookie', guardASession.cookieHeader)
      .set('X-CSRF-Token', guardASession.csrfToken)
      .send({ token: qrToken, accessPointId: apAId })
      .expect(200);
    expect(retryEntry.body.authorized).toBe(true);

    // Cerrar salida para dejar limpio
    await request(app.getHttpServer())
      .post('/api/v1/access-control/exits')
      .set('Cookie', guardASession.cookieHeader)
      .set('X-CSRF-Token', guardASession.csrfToken)
      .send({ entryEventId: retryEntry.body.event.id, accessPointId: apAId })
      .expect(201);
  });

  it('5. Concurrencia real: 2 escaneos QR simultáneos y 2 solicitudes de salida simultáneas', async () => {
    const { invitation, qrToken } = await createInvitation(
      residentASession,
      propAId,
      visitorAId,
      InvitationType.SINGLE_USE,
    );

    // Dos escaneos simultáneos sobre SINGLE_USE
    const [scan1, scan2] = await Promise.all([
      request(app.getHttpServer())
        .post('/api/v1/access-control/entries/qr')
        .set('Cookie', guardASession.cookieHeader)
        .set('X-CSRF-Token', guardASession.csrfToken)
        .send({ token: qrToken, accessPointId: apAId })
        .expect(200),
      request(app.getHttpServer())
        .post('/api/v1/access-control/entries/qr')
        .set('Cookie', guardASession.cookieHeader)
        .set('X-CSRF-Token', guardASession.csrfToken)
        .send({ token: qrToken, accessPointId: apAId })
        .expect(200),
    ]);

    const authorizedScans = [scan1.body, scan2.body].filter((b) => b.authorized);
    const rejectedScans = [scan1.body, scan2.body].filter((b) => !b.authorized);
    expect(authorizedScans).toHaveLength(1);
    expect(rejectedScans).toHaveLength(1);
    expect(rejectedScans[0].result).toBe(AccessEventResult.ALREADY_USED);

    const dbInv = await prisma.invitation.findUniqueOrThrow({ where: { id: invitation.id } });
    expect(dbInv.entriesCount).toBe(1);

    const entryId = authorizedScans[0].event.id;

    // Dos solicitudes de salida simultáneas sobre la misma entrada
    const [exit1, exit2] = await Promise.all([
      request(app.getHttpServer())
        .post('/api/v1/access-control/exits')
        .set('Cookie', guardASession.cookieHeader)
        .set('X-CSRF-Token', guardASession.csrfToken)
        .send({ entryEventId: entryId, accessPointId: apAId }),
      request(app.getHttpServer())
        .post('/api/v1/access-control/exits')
        .set('Cookie', guardASession.cookieHeader)
        .set('X-CSRF-Token', guardASession.csrfToken)
        .send({ entryEventId: entryId, accessPointId: apAId }),
    ]);

    const exitStatuses = [exit1.status, exit2.status].sort((a, b) => a - b);
    expect(exitStatuses).toEqual([201, 409]);

    const exitCountInDb = await prisma.accessEvent.count({
      where: { residentialId: resAId, relatedEntryEventId: entryId },
    });
    expect(exitCountInDb).toBe(1);
  });

  it('6. Acceso manual justificado, rechazo cross-tenant sin fugas, filtros de historial y auditoría segura', async () => {
    // Acceso manual sin motivo -> 400
    await request(app.getHttpServer())
      .post('/api/v1/access-control/entries/manual')
      .set('Cookie', guardASession.cookieHeader)
      .set('X-CSRF-Token', guardASession.csrfToken)
      .send({
        accessPointId: apAId,
        propertyId: propAId,
        visitorId: visitorAId,
        manualJustification: 'no',
      })
      .expect(400);

    const invitationsBeforeManual = await prisma.invitation.count({
      where: { residentialId: resAId },
    });

    // Acceso manual válido
    const manualRes = await request(app.getHttpServer())
      .post('/api/v1/access-control/entries/manual')
      .set('Cookie', guardASession.cookieHeader)
      .set('X-CSRF-Token', guardASession.csrfToken)
      .send({
        accessPointId: apAId,
        propertyId: propAId,
        visitorId: visitorAId,
        manualJustification: 'Confirmado por llamada telefónica con propietario Casa ACC-A1',
        licensePlate: 'MAN-777-X',
      })
      .expect(201);

    expect(manualRes.body.method).toBe(AccessMethod.MANUAL);
    expect(manualRes.body.invitationId).toBeNull();
    expect(manualRes.body.result).toBe(AccessEventResult.AUTHORIZED);

    // Nunca crea invitaciones QR ficticias
    const invitationsAfterManual = await prisma.invitation.count({
      where: { residentialId: resAId },
    });
    expect(invitationsAfterManual).toBe(invitationsBeforeManual);

    // Salida de la visita manual
    await request(app.getHttpServer())
      .post('/api/v1/access-control/exits')
      .set('Cookie', guardASession.cookieHeader)
      .set('X-CSRF-Token', guardASession.csrfToken)
      .send({ entryEventId: manualRes.body.id, accessPointId: apAId })
      .expect(201);

    // Invitación válida en Residencial B escaneada por Guardia A -> DENIED / INVITATION_NOT_FOUND sin fugas
    const invB = await createInvitation(
      adminBSession,
      propBId,
      visitorBId,
      InvitationType.SINGLE_USE,
    );
    const crossTenantScan = await request(app.getHttpServer())
      .post('/api/v1/access-control/entries/qr')
      .set('Cookie', guardASession.cookieHeader)
      .set('X-CSRF-Token', guardASession.csrfToken)
      .send({ token: invB.qrToken, accessPointId: apAId })
      .expect(200);
    expect(crossTenantScan.body.authorized).toBe(false);
    expect(crossTenantScan.body.validationCode).toBe(InvitationValidationCode.INVITATION_NOT_FOUND);
    expect(crossTenantScan.body.result).toBe(AccessEventResult.DENIED);
    expect(crossTenantScan.body.event.invitationId).toBeNull();
    expect(crossTenantScan.body.event.visitorId).toBeNull();
    expect(crossTenantScan.body.invitation).toBeUndefined();

    // Historial con filtros (método MANUAL)
    const manualHistory = await request(app.getHttpServer())
      .get('/api/v1/access-control/events?method=MANUAL&direction=ENTRY')
      .set('Cookie', guardASession.cookieHeader)
      .expect(200);
    expect(manualHistory.body.total).toBeGreaterThanOrEqual(1);
    expect(
      manualHistory.body.items.every(
        (e: { method: string; direction: string }) =>
          e.method === AccessMethod.MANUAL && e.direction === AccessDirection.ENTRY,
      ),
    ).toBe(true);

    // Supervisión administrativa: ADMIN A ve solo Residencial A; ADMIN B ve 0 eventos de A
    const adminAEvents = await request(app.getHttpServer())
      .get('/api/v1/access-control/admin/events')
      .set('Cookie', adminASession.cookieHeader)
      .expect(200);
    expect(adminAEvents.body.total).toBeGreaterThan(0);
    expect(
      adminAEvents.body.items.every((e: { residentialId: string }) => e.residentialId === resAId),
    ).toBe(true);

    const adminBEvents = await request(app.getHttpServer())
      .get('/api/v1/access-control/admin/events')
      .set('Cookie', adminBSession.cookieHeader)
      .expect(200);
    expect(adminBEvents.body.total).toBe(0);

    // Resumen de caseta y auditoría sin exposición de tokens
    const guardSummary = await request(app.getHttpServer())
      .get('/api/v1/access-control/summary')
      .set('Cookie', guardASession.cookieHeader)
      .expect(200);
    expect(guardSummary.body.todayEntries).toBeGreaterThanOrEqual(5);
    expect(guardSummary.body.todayExits).toBeGreaterThanOrEqual(5);
    expect(guardSummary.body.todayManualEntries).toBeGreaterThanOrEqual(1);
    expect(guardSummary.body.todayDenied).toBeGreaterThanOrEqual(4);
    expect(guardSummary.body.visitorsInside).toBe(0);

    const auditLogs = await prisma.auditLog.findMany({
      where: { residentialId: resAId },
    });
    const actions = new Set(auditLogs.map((a) => a.action));
    expect(actions.has('ACCESS_ENTRY_AUTHORIZED')).toBe(true);
    expect(actions.has('ACCESS_EXIT_REGISTERED')).toBe(true);
    expect(actions.has('ACCESS_MANUAL_AUTHORIZED')).toBe(true);
    expect(actions.has('ACCESS_DENIED')).toBe(true);
    expect(JSON.stringify(auditLogs)).not.toContain(invB.qrToken);
  });
});
