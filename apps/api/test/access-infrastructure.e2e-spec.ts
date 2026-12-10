import * as fs from 'node:fs';
import * as path from 'node:path';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import {
  AccessDeviceStatus,
  AccessDeviceType,
  AccessPointType,
  InvitationType,
  PropertyType,
  ResidentRelationship,
  RoleCode,
} from '@sac/shared-types';
import { AllExceptionsFilter } from '../src/common/filters/http-exception.filter';
import { PrismaService } from '../src/common/prisma/prisma.service';
import { PasswordService } from '../src/auth/password.service';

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

describe('SAC Access Points & Devices Administration E2E (RBAC, Multi-Tenant & Historical Integrity on Neon development)', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  const runId = Date.now().toString(36);
  const createdUserIds = new Set<string>();
  const createdResidentialIds = new Set<string>();
  const pass = 'SacInfra#2026';

  const superEmail = `infra.super.${runId}@sac-e2e.local`;
  const adminAEmail = `infra.admin.a.${runId}@sac-e2e.local`;
  const adminBEmail = `infra.admin.b.${runId}@sac-e2e.local`;
  const guardAEmail = `infra.guard.a.${runId}@sac-e2e.local`;
  const residentAEmail = `infra.res.a.${runId}@sac-e2e.local`;

  let superSession: AuthSession;
  let adminASession: AuthSession;
  let adminBSession: AuthSession;
  let guardASession: AuthSession;
  let residentASession: AuthSession;

  let resAId: string;
  let resBId: string;
  let propAId: string;
  let visitorAId: string;
  let apA1Id: string;
  let apA2Id: string;
  let devA1Id: string;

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

    // SUPERADMIN aislado (no toca usuarios reales de development)
    const passwordService = app.get(PasswordService);
    const superUser = await prisma.user.create({
      data: {
        email: superEmail,
        passwordHash: await passwordService.hash(pass),
        firstName: 'Super',
        lastName: 'Infra',
        isActive: true,
        platformAdmin: { create: { isActive: true, notes: 'E2E isolated infra superadmin' } },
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
        name: `Infra Residencial A ${runId}`,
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
        name: `Infra Residencial B ${runId}`,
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

    // Crear vivienda, residente, visitante y guardia en Residencial A
    const pA = await request(app.getHttpServer())
      .post('/api/v1/properties')
      .set('Cookie', adminASession.cookieHeader)
      .set('X-CSRF-Token', adminASession.csrfToken)
      .send({ identifier: 'Casa INF-A1', type: PropertyType.HOUSE })
      .expect(201);
    propAId = pA.body.id;

    const uResA = await request(app.getHttpServer())
      .post('/api/v1/users')
      .set('Cookie', adminASession.cookieHeader)
      .set('X-CSRF-Token', adminASession.csrfToken)
      .send({
        email: residentAEmail,
        firstName: 'Residente',
        lastName: 'Infra',
        password: pass,
        roles: [RoleCode.RESIDENT],
      })
      .expect(201);
    createdUserIds.add(uResA.body.id);

    await request(app.getHttpServer())
      .post('/api/v1/residents')
      .set('Cookie', adminASession.cookieHeader)
      .set('X-CSRF-Token', adminASession.csrfToken)
      .send({
        propertyId: propAId,
        userId: uResA.body.id,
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
        lastName: 'Infra',
        password: pass,
        roles: [RoleCode.GUARD],
      })
      .expect(201);
    createdUserIds.add(uGuardA.body.id);

    const vA = await request(app.getHttpServer())
      .post('/api/v1/visitors')
      .set('Cookie', adminASession.cookieHeader)
      .set('X-CSRF-Token', adminASession.csrfToken)
      .send({ fullName: 'Visitante Infra A', phone: '8113334455' })
      .expect(201);
    visitorAId = vA.body.id;

    const lGuardA = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: guardAEmail, password: pass })
      .expect(200);
    guardASession = extractSession(lGuardA);

    const lResA = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: residentAEmail, password: pass })
      .expect(200);
    residentASession = extractSession(lResA);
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
          await prisma.notification.deleteMany({ where: { residentialId: { in: resIds } } });
          await prisma.accessEvent.deleteMany({
            where: { residentialId: { in: resIds }, relatedEntryEventId: { not: null } },
          });
          await prisma.accessEvent.deleteMany({ where: { residentialId: { in: resIds } } });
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

  it('1. ADMIN crea, edita, reasigna y desactiva puntos de acceso y dispositivos con validación de duplicados', async () => {
    // Crear punto 1
    const p1 = await request(app.getHttpServer())
      .post('/api/v1/access-control/access-points')
      .set('Cookie', adminASession.cookieHeader)
      .set('X-CSRF-Token', adminASession.csrfToken)
      .send({
        name: 'Caseta Norte',
        code: 'NORTH_GATE',
        type: AccessPointType.MAIN_GATE,
        description: 'Acceso vehicular principal norte',
      })
      .expect(201);
    apA1Id = p1.body.id;
    expect(p1.body.code).toBe('NORTH_GATE');

    // Nombre duplicado en mismo residencial -> 409
    await request(app.getHttpServer())
      .post('/api/v1/access-control/access-points')
      .set('Cookie', adminASession.cookieHeader)
      .set('X-CSRF-Token', adminASession.csrfToken)
      .send({ name: 'caseta norte', type: AccessPointType.SERVICE })
      .expect(409);

    // Crear punto 2
    const p2 = await request(app.getHttpServer())
      .post('/api/v1/access-control/access-points')
      .set('Cookie', adminASession.cookieHeader)
      .set('X-CSRF-Token', adminASession.csrfToken)
      .send({
        name: 'Acceso Peatonal Sur',
        type: AccessPointType.PEDESTRIAN,
      })
      .expect(201);
    apA2Id = p2.body.id;

    // Registrar dispositivo en punto 1
    const d1 = await request(app.getHttpServer())
      .post('/api/v1/access-control/access-devices')
      .set('Cookie', adminASession.cookieHeader)
      .set('X-CSRF-Token', adminASession.csrfToken)
      .send({
        name: 'Escáner QR Norte 1',
        accessPointId: apA1Id,
        deviceType: AccessDeviceType.QR_SCANNER,
        serialNumber: 'QR-N-001',
        operationalStatus: AccessDeviceStatus.ONLINE,
      })
      .expect(201);
    devA1Id = d1.body.id;
    expect(d1.body.serialNumber).toBe('QR-N-001');

    // Serial duplicado -> 409
    await request(app.getHttpServer())
      .post('/api/v1/access-control/access-devices')
      .set('Cookie', adminASession.cookieHeader)
      .set('X-CSRF-Token', adminASession.csrfToken)
      .send({
        name: 'Otro Escáner',
        accessPointId: apA1Id,
        deviceType: AccessDeviceType.QR_SCANNER,
        serialNumber: 'qr-n-001',
      })
      .expect(409);

    // Editar punto y dispositivo
    const updatedPoint = await request(app.getHttpServer())
      .patch(`/api/v1/access-control/access-points/${apA1Id}`)
      .set('Cookie', adminASession.cookieHeader)
      .set('X-CSRF-Token', adminASession.csrfToken)
      .send({ description: 'Descripción actualizada caseta norte' })
      .expect(200);
    expect(updatedPoint.body.description).toBe('Descripción actualizada caseta norte');

    const lastSeen = new Date().toISOString();
    const updatedDev = await request(app.getHttpServer())
      .patch(`/api/v1/access-control/access-devices/${devA1Id}`)
      .set('Cookie', adminASession.cookieHeader)
      .set('X-CSRF-Token', adminASession.csrfToken)
      .send({
        name: 'Escáner QR Norte Principal',
        deviceType: AccessDeviceType.ACCESS_TERMINAL,
        lastSeenAt: lastSeen,
      })
      .expect(200);
    expect(updatedDev.body.name).toBe('Escáner QR Norte Principal');
    expect(updatedDev.body.lastSeenAt).toBeTruthy();

    // Reasignar dispositivo al punto 2
    const reassigned = await request(app.getHttpServer())
      .patch(`/api/v1/access-control/access-devices/${devA1Id}/reassign`)
      .set('Cookie', adminASession.cookieHeader)
      .set('X-CSRF-Token', adminASession.csrfToken)
      .send({ accessPointId: apA2Id })
      .expect(200);
    expect(reassigned.body.accessPointId).toBe(apA2Id);

    // Consultar dispositivos asociados al punto 2
    const ap2Devices = await request(app.getHttpServer())
      .get(`/api/v1/access-control/access-points/${apA2Id}/devices`)
      .set('Cookie', adminASession.cookieHeader)
      .expect(200);
    expect(ap2Devices.body).toHaveLength(1);
    expect(ap2Devices.body[0].id).toBe(devA1Id);

    // Desactivar dispositivo
    const deactivatedDev = await request(app.getHttpServer())
      .patch(`/api/v1/access-control/access-devices/${devA1Id}/status`)
      .set('Cookie', adminASession.cookieHeader)
      .set('X-CSRF-Token', adminASession.csrfToken)
      .send({ isActive: false })
      .expect(200);
    expect(deactivatedDev.body.isActive).toBe(false);
    expect(deactivatedDev.body.operationalStatus).toBe(AccessDeviceStatus.INACTIVE);
  });

  it('2. Aislamiento multi-tenant y RBAC: ADMIN B, GUARD y RESIDENT bloqueados; SUPERADMIN autorizado', async () => {
    // ADMIN B no puede ver ni modificar recursos de Residencial A
    await request(app.getHttpServer())
      .get(`/api/v1/access-control/access-points/${apA1Id}`)
      .set('Cookie', adminBSession.cookieHeader)
      .expect(404);

    await request(app.getHttpServer())
      .patch(`/api/v1/access-control/access-points/${apA1Id}`)
      .set('Cookie', adminBSession.cookieHeader)
      .set('X-CSRF-Token', adminBSession.csrfToken)
      .send({ name: 'Intento cross-tenant' })
      .expect(404);

    await request(app.getHttpServer())
      .get(`/api/v1/access-control/access-devices/${devA1Id}`)
      .set('Cookie', adminBSession.cookieHeader)
      .expect(404);

    await request(app.getHttpServer())
      .post('/api/v1/access-control/access-devices')
      .set('Cookie', adminBSession.cookieHeader)
      .set('X-CSRF-Token', adminBSession.csrfToken)
      .send({
        name: 'Dispositivo Intruso',
        accessPointId: apA1Id,
        deviceType: AccessDeviceType.CAMERA,
      })
      .expect(404);

    // GUARD no puede gestionar puntos ni dispositivos (403), pero sigue leyendo puntos activos en GET /access-points
    const guardList = await request(app.getHttpServer())
      .get('/api/v1/access-control/access-points')
      .set('Cookie', guardASession.cookieHeader)
      .expect(200);
    expect(guardList.body.length).toBeGreaterThanOrEqual(2);

    await request(app.getHttpServer())
      .post('/api/v1/access-control/access-points')
      .set('Cookie', guardASession.cookieHeader)
      .set('X-CSRF-Token', guardASession.csrfToken)
      .send({ name: 'Caseta Guardia', type: AccessPointType.OTHER })
      .expect(403);

    await request(app.getHttpServer())
      .get('/api/v1/access-control/access-devices')
      .set('Cookie', guardASession.cookieHeader)
      .expect(403);

    // RESIDENT bloqueado en puntos y dispositivos (403)
    await request(app.getHttpServer())
      .get('/api/v1/access-control/access-points')
      .set('Cookie', residentASession.cookieHeader)
      .expect(403);

    await request(app.getHttpServer())
      .get('/api/v1/access-control/access-devices')
      .set('Cookie', residentASession.cookieHeader)
      .expect(403);

    // SUPERADMIN cambia contexto a Residencial B y crea un punto allí
    const switched = await request(app.getHttpServer())
      .post('/api/v1/auth/switch-residential')
      .set('Cookie', superSession.cookieHeader)
      .set('X-CSRF-Token', superSession.csrfToken)
      .send({ residentialId: resBId })
      .expect(200);
    superSession = extractSession(switched);

    const superPointB = await request(app.getHttpServer())
      .post('/api/v1/access-control/access-points')
      .set('Cookie', superSession.cookieHeader)
      .set('X-CSRF-Token', superSession.csrfToken)
      .send({ name: 'Caseta Principal B', type: AccessPointType.MAIN_GATE })
      .expect(201);
    expect(superPointB.body.residentialId).toBe(resBId);
  });

  it('3. Integridad histórica y compatibilidad Etapa 6: punto con eventos no se borra físicamente y punto desactivado bloquea nuevos accesos', async () => {
    const now = Date.now();
    const inv = await request(app.getHttpServer())
      .post('/api/v1/invitations')
      .set('Cookie', residentASession.cookieHeader)
      .set('X-CSRF-Token', residentASession.csrfToken)
      .send({
        propertyId: propAId,
        visitorId: visitorAId,
        type: InvitationType.SINGLE_USE,
        validFrom: new Date(now - 60_000).toISOString(),
        validUntil: new Date(now + 3600_000).toISOString(),
      })
      .expect(201);

    // Entrada QR + salida en el punto creado (Etapa 6 sigue operando normalmente)
    const entry = await request(app.getHttpServer())
      .post('/api/v1/access-control/entries/qr')
      .set('Cookie', guardASession.cookieHeader)
      .set('X-CSRF-Token', guardASession.csrfToken)
      .send({ token: inv.body.qrToken, accessPointId: apA1Id })
      .expect(200);
    expect(entry.body.authorized).toBe(true);

    await request(app.getHttpServer())
      .post('/api/v1/access-control/exits')
      .set('Cookie', guardASession.cookieHeader)
      .set('X-CSRF-Token', guardASession.csrfToken)
      .send({ entryEventId: entry.body.event.id, accessPointId: apA1Id })
      .expect(201);

    // Punto con eventos históricos NO puede eliminarse físicamente -> 409 Conflict
    await request(app.getHttpServer())
      .delete(`/api/v1/access-control/access-points/${apA1Id}`)
      .set('Cookie', adminASession.cookieHeader)
      .set('X-CSRF-Token', adminASession.csrfToken)
      .expect(409);

    // Desactivar lógicamente el punto de acceso
    const deactivatedPoint = await request(app.getHttpServer())
      .patch(`/api/v1/access-control/access-points/${apA1Id}/status`)
      .set('Cookie', adminASession.cookieHeader)
      .set('X-CSRF-Token', adminASession.csrfToken)
      .send({ isActive: false })
      .expect(200);
    expect(deactivatedPoint.body.isActive).toBe(false);

    // Un punto desactivado NO puede usarse para registrar nuevos accesos (ni QR ni manual) -> 400
    const inv2 = await request(app.getHttpServer())
      .post('/api/v1/invitations')
      .set('Cookie', residentASession.cookieHeader)
      .set('X-CSRF-Token', residentASession.csrfToken)
      .send({
        propertyId: propAId,
        visitorId: visitorAId,
        type: InvitationType.SINGLE_USE,
        validFrom: new Date(now - 60_000).toISOString(),
        validUntil: new Date(now + 3600_000).toISOString(),
      })
      .expect(201);

    await request(app.getHttpServer())
      .post('/api/v1/access-control/entries/qr')
      .set('Cookie', guardASession.cookieHeader)
      .set('X-CSRF-Token', guardASession.csrfToken)
      .send({ token: inv2.body.qrToken, accessPointId: apA1Id })
      .expect(400);

    await request(app.getHttpServer())
      .post('/api/v1/access-control/entries/manual')
      .set('Cookie', guardASession.cookieHeader)
      .set('X-CSRF-Token', guardASession.csrfToken)
      .send({
        accessPointId: apA1Id,
        propertyId: propAId,
        visitorId: visitorAId,
        manualJustification: 'Intento en punto desactivado',
      })
      .expect(400);

    // Verificar las 7 acciones de auditoría en audit_logs
    const logs = await prisma.auditLog.findMany({ where: { residentialId: resAId } });
    const actions = new Set(logs.map((l) => l.action));
    expect(actions.has('ACCESS_POINT_CREATED')).toBe(true);
    expect(actions.has('ACCESS_POINT_UPDATED')).toBe(true);
    expect(actions.has('ACCESS_POINT_DEACTIVATED')).toBe(true);
    expect(actions.has('ACCESS_DEVICE_CREATED')).toBe(true);
    expect(actions.has('ACCESS_DEVICE_UPDATED')).toBe(true);
    expect(actions.has('ACCESS_DEVICE_REASSIGNED')).toBe(true);
    expect(actions.has('ACCESS_DEVICE_DEACTIVATED')).toBe(true);
  });
});
