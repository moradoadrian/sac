import * as fs from 'node:fs';
import * as path from 'node:path';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import {
  InvitationType,
  NotificationType,
  PropertyType,
  ResidentRelationship,
  RoleCode,
} from '@sac/shared-types';
import { AllExceptionsFilter } from '../src/common/filters/http-exception.filter';
import { PrismaService } from '../src/common/prisma/prisma.service';
import { PasswordService } from '../src/auth/password.service';
import {
  WebPushDeliveryTarget,
  WebPushPayload,
  WebPushService,
} from '../src/notifications/web-push.service';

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

describe('SAC Web Push & PWA Subscriptions E2E (Controlled Delivery Provider on Neon development)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let webPushService: WebPushService;

  const deliveredPushes: Array<{ target: WebPushDeliveryTarget; payload: WebPushPayload }> = [];
  let forceMode: 'ok' | 'expire-device-2' | 'provider-500' = 'ok';

  const runId = Date.now().toString(36);
  const createdUserIds = new Set<string>();
  const createdResidentialIds = new Set<string>();
  const pass = 'SacPush#2026';

  const superEmail = `push.super.${runId}@sac-e2e.local`;
  const adminAEmail = `push.admin.a.${runId}@sac-e2e.local`;
  const adminBEmail = `push.admin.b.${runId}@sac-e2e.local`;
  const resA1Email = `push.res.a1.${runId}@sac-e2e.local`;
  const resA2Email = `push.res.a2.${runId}@sac-e2e.local`;
  const resB1Email = `push.res.b1.${runId}@sac-e2e.local`;
  const guardAEmail = `push.guard.a.${runId}@sac-e2e.local`;

  const validKeys = {
    p256dh:
      'BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8U',
    auth: 'tBHItJI5svbpez7KI4CCXg',
  };

  let superSession: AuthSession;
  let adminASession: AuthSession;
  let adminBSession: AuthSession;
  let resA1Session: AuthSession;
  let resA2Session: AuthSession;
  let resB1Session: AuthSession;
  let guardASession: AuthSession;

  let resAId: string;
  let resBId: string;
  let propA1Id: string;
  let propA2Id: string;
  let propB1Id: string;
  let apAId: string;
  let visitorAId: string;

  let subA1Dev1Id: string;
  let subA1Dev2Id: string;
  const endpointA1Dev1 = `https://push.sac-test.local/dev1-${runId}`;
  const endpointA1Dev2 = `https://push.sac-test.local/dev2-${runId}`;
  const endpointA2Dev1 = `https://push.sac-test.local/a2-${runId}`;
  const endpointB1Dev1 = `https://push.sac-test.local/b1-${runId}`;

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
    webPushService = app.get(WebPushService);
    await prisma.$connect();

    // Proveedor de pruebas controlado para verificar entregas reales desde el flujo E2E sin llamar FCM/APNs
    webPushService.setTransportForTesting({
      isReady: () => true,
      send: async (target, serialized) => {
        if (forceMode === 'provider-500') {
          throw { statusCode: 500, message: 'Simulated push provider outage' };
        }
        if (forceMode === 'expire-device-2' && target.endpoint === endpointA1Dev2) {
          throw { statusCode: 410, message: 'Gone' };
        }
        deliveredPushes.push({
          target,
          payload: JSON.parse(serialized) as WebPushPayload,
        });
        return { statusCode: 201 };
      },
    });

    // SUPERADMIN aislado
    const passwordService = app.get(PasswordService);
    const superUser = await prisma.user.create({
      data: {
        email: superEmail,
        passwordHash: await passwordService.hash(pass),
        firstName: 'Super',
        lastName: 'Push',
        isActive: true,
        platformAdmin: { create: { isActive: true, notes: 'E2E isolated push superadmin' } },
      },
    });
    createdUserIds.add(superUser.id);

    superSession = extractSession(
      await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .send({ email: superEmail, password: pass })
        .expect(200),
    );

    // Residenciales A y B
    const rA = await request(app.getHttpServer())
      .post('/api/v1/residentials')
      .set('Cookie', superSession.cookieHeader)
      .set('X-CSRF-Token', superSession.csrfToken)
      .send({
        name: `Push Residencial A ${runId}`,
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
        name: `Push Residencial B ${runId}`,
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

    const initA = await request(app.getHttpServer())
      .post('/api/v1/access-control/access-points/init-default')
      .set('Cookie', adminASession.cookieHeader)
      .set('X-CSRF-Token', adminASession.csrfToken)
      .send({})
      .expect(201);
    apAId = initA.body.accessPoints[0].id;

    // Viviendas A1, A2 y B1
    propA1Id = (
      await request(app.getHttpServer())
        .post('/api/v1/properties')
        .set('Cookie', adminASession.cookieHeader)
        .set('X-CSRF-Token', adminASession.csrfToken)
        .send({ identifier: 'Casa PUSH-A1', type: PropertyType.HOUSE })
        .expect(201)
    ).body.id;

    propA2Id = (
      await request(app.getHttpServer())
        .post('/api/v1/properties')
        .set('Cookie', adminASession.cookieHeader)
        .set('X-CSRF-Token', adminASession.csrfToken)
        .send({ identifier: 'Casa PUSH-A2', type: PropertyType.HOUSE })
        .expect(201)
    ).body.id;

    propB1Id = (
      await request(app.getHttpServer())
        .post('/api/v1/properties')
        .set('Cookie', adminBSession.cookieHeader)
        .set('X-CSRF-Token', adminBSession.csrfToken)
        .send({ identifier: 'Casa PUSH-B1', type: PropertyType.HOUSE })
        .expect(201)
    ).body.id;

    // Usuarios RESIDENT A1, A2, B1 y GUARD A
    const uResA1 = (
      await request(app.getHttpServer())
        .post('/api/v1/users')
        .set('Cookie', adminASession.cookieHeader)
        .set('X-CSRF-Token', adminASession.csrfToken)
        .send({
          email: resA1Email,
          firstName: 'Residente',
          lastName: 'PushA1',
          password: pass,
          roles: [RoleCode.RESIDENT],
        })
        .expect(201)
    ).body.id;
    createdUserIds.add(uResA1);

    await request(app.getHttpServer())
      .post('/api/v1/residents')
      .set('Cookie', adminASession.cookieHeader)
      .set('X-CSRF-Token', adminASession.csrfToken)
      .send({
        propertyId: propA1Id,
        userId: uResA1,
        relationship: ResidentRelationship.OWNER,
        isPrimary: true,
        canCreateInvitations: true,
      })
      .expect(201);

    const uResA2 = (
      await request(app.getHttpServer())
        .post('/api/v1/users')
        .set('Cookie', adminASession.cookieHeader)
        .set('X-CSRF-Token', adminASession.csrfToken)
        .send({
          email: resA2Email,
          firstName: 'Residente',
          lastName: 'PushA2',
          password: pass,
          roles: [RoleCode.RESIDENT],
        })
        .expect(201)
    ).body.id;
    createdUserIds.add(uResA2);

    await request(app.getHttpServer())
      .post('/api/v1/residents')
      .set('Cookie', adminASession.cookieHeader)
      .set('X-CSRF-Token', adminASession.csrfToken)
      .send({
        propertyId: propA2Id,
        userId: uResA2,
        relationship: ResidentRelationship.OWNER,
        isPrimary: true,
        canCreateInvitations: true,
      })
      .expect(201);

    const uResB1 = (
      await request(app.getHttpServer())
        .post('/api/v1/users')
        .set('Cookie', adminBSession.cookieHeader)
        .set('X-CSRF-Token', adminBSession.csrfToken)
        .send({
          email: resB1Email,
          firstName: 'Residente',
          lastName: 'PushB1',
          password: pass,
          roles: [RoleCode.RESIDENT],
        })
        .expect(201)
    ).body.id;
    createdUserIds.add(uResB1);

    await request(app.getHttpServer())
      .post('/api/v1/residents')
      .set('Cookie', adminBSession.cookieHeader)
      .set('X-CSRF-Token', adminBSession.csrfToken)
      .send({
        propertyId: propB1Id,
        userId: uResB1,
        relationship: ResidentRelationship.OWNER,
        isPrimary: true,
        canCreateInvitations: true,
      })
      .expect(201);

    const uGuardA = (
      await request(app.getHttpServer())
        .post('/api/v1/users')
        .set('Cookie', adminASession.cookieHeader)
        .set('X-CSRF-Token', adminASession.csrfToken)
        .send({
          email: guardAEmail,
          firstName: 'Guardia',
          lastName: 'PushA',
          password: pass,
          roles: [RoleCode.GUARD],
        })
        .expect(201)
    ).body.id;
    createdUserIds.add(uGuardA);

    visitorAId = (
      await request(app.getHttpServer())
        .post('/api/v1/visitors')
        .set('Cookie', adminASession.cookieHeader)
        .set('X-CSRF-Token', adminASession.csrfToken)
        .send({ fullName: 'Visitante Push', phone: '8119990000' })
        .expect(201)
    ).body.id;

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
    resB1Session = extractSession(
      await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .send({ email: resB1Email, password: pass })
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
          await prisma.pushSubscription.deleteMany({ where: { residentialId: { in: resIds } } });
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

  it('1. Registro multi-dispositivo, configuración pública sin clave privada y aislamiento entre usuarios', async () => {
    const cfg = await request(app.getHttpServer())
      .get('/api/v1/push/config')
      .set('Cookie', resA1Session.cookieHeader)
      .expect(200);
    expect(cfg.body).not.toHaveProperty('vapidPrivateKey');
    expect(cfg.body).not.toHaveProperty('privateKey');

    // Residente A1 registra 2 dispositivos
    const d1 = await request(app.getHttpServer())
      .post('/api/v1/push/subscriptions')
      .set('Cookie', resA1Session.cookieHeader)
      .set('X-CSRF-Token', resA1Session.csrfToken)
      .send({ endpoint: endpointA1Dev1, keys: validKeys })
      .expect(201);
    subA1Dev1Id = d1.body.id;
    expect(d1.body.p256dh).toBeUndefined();
    expect(d1.body.auth).toBeUndefined();

    // Idempotencia al re-registrar el mismo endpoint para el mismo usuario
    const d1Again = await request(app.getHttpServer())
      .post('/api/v1/push/subscriptions')
      .set('Cookie', resA1Session.cookieHeader)
      .set('X-CSRF-Token', resA1Session.csrfToken)
      .send({ endpoint: endpointA1Dev1, keys: validKeys })
      .expect(201);
    expect(d1Again.body.id).toBe(subA1Dev1Id);

    const d2 = await request(app.getHttpServer())
      .post('/api/v1/push/subscriptions')
      .set('Cookie', resA1Session.cookieHeader)
      .set('X-CSRF-Token', resA1Session.csrfToken)
      .send({ endpoint: endpointA1Dev2, keys: validKeys })
      .expect(201);
    subA1Dev2Id = d2.body.id;

    // Residente A2 no puede registrar el endpoint activo de A1 (409) ni revocarlo (404)
    await request(app.getHttpServer())
      .post('/api/v1/push/subscriptions')
      .set('Cookie', resA2Session.cookieHeader)
      .set('X-CSRF-Token', resA2Session.csrfToken)
      .send({ endpoint: endpointA1Dev1, keys: validKeys })
      .expect(409);

    await request(app.getHttpServer())
      .delete(`/api/v1/push/subscriptions/${subA1Dev1Id}`)
      .set('Cookie', resA2Session.cookieHeader)
      .set('X-CSRF-Token', resA2Session.csrfToken)
      .expect(404);

    // Residente A2 y Residente B1 registran sus propios dispositivos
    await request(app.getHttpServer())
      .post('/api/v1/push/subscriptions')
      .set('Cookie', resA2Session.cookieHeader)
      .set('X-CSRF-Token', resA2Session.csrfToken)
      .send({ endpoint: endpointA2Dev1, keys: validKeys })
      .expect(201);

    await request(app.getHttpServer())
      .post('/api/v1/push/subscriptions')
      .set('Cookie', resB1Session.cookieHeader)
      .set('X-CSRF-Token', resB1Session.csrfToken)
      .send({ endpoint: endpointB1Dev1, keys: validKeys })
      .expect(201);
  });

  it('2. Entrada QR entrega Push solo al residente destinatario, 410 revoca dispositivo expirado y falla 500 no afecta el acceso', async () => {
    deliveredPushes.length = 0;
    forceMode = 'ok';

    const now = Date.now();
    const inv1 = await request(app.getHttpServer())
      .post('/api/v1/invitations')
      .set('Cookie', resA1Session.cookieHeader)
      .set('X-CSRF-Token', resA1Session.csrfToken)
      .send({
        propertyId: propA1Id,
        visitorId: visitorAId,
        type: InvitationType.SINGLE_USE,
        validFrom: new Date(now - 60_000).toISOString(),
        validUntil: new Date(now + 3600_000).toISOString(),
      })
      .expect(201);

    // Entrada QR autorizada -> entrega Push a los 2 dispositivos de A1 y 0 a A2/B1
    const entry1 = await request(app.getHttpServer())
      .post('/api/v1/access-control/entries/qr')
      .set('Cookie', guardASession.cookieHeader)
      .set('X-CSRF-Token', guardASession.csrfToken)
      .send({ token: inv1.body.qrToken, accessPointId: apAId })
      .expect(200);
    expect(entry1.body.authorized).toBe(true);

    expect(deliveredPushes).toHaveLength(2);
    const deliveredEndpoints = deliveredPushes.map((d) => d.target.endpoint).sort();
    expect(deliveredEndpoints).toEqual([endpointA1Dev1, endpointA1Dev2].sort());
    expect(deliveredPushes[0].payload.type).toBe(NotificationType.VISITOR_ARRIVED);
    expect(JSON.stringify(deliveredPushes)).not.toContain(inv1.body.qrToken);

    // Verificar actualización de lastUsedAt en Neon PostgreSQL
    const dbSub1 = await prisma.pushSubscription.findUniqueOrThrow({ where: { id: subA1Dev1Id } });
    expect(dbSub1.lastUsedAt).not.toBeNull();

    // Salida con dispositivo 2 expirado (410 Gone) -> dispositivo 1 recibe Push y dispositivo 2 se revoca automáticamente
    deliveredPushes.length = 0;
    forceMode = 'expire-device-2';

    await request(app.getHttpServer())
      .post('/api/v1/access-control/exits')
      .set('Cookie', guardASession.cookieHeader)
      .set('X-CSRF-Token', guardASession.csrfToken)
      .send({ entryEventId: entry1.body.event.id, accessPointId: apAId })
      .expect(201);

    expect(deliveredPushes).toHaveLength(1);
    expect(deliveredPushes[0].target.endpoint).toBe(endpointA1Dev1);
    expect(deliveredPushes[0].payload.type).toBe(NotificationType.VISITOR_LEFT);

    const dbSub2 = await prisma.pushSubscription.findUniqueOrThrow({ where: { id: subA1Dev2Id } });
    expect(dbSub2.revokedAt).not.toBeNull();

    // Falla 500 del proveedor Push -> la nueva entrada QR sigue autorizándose y persistiendo con éxito
    forceMode = 'provider-500';
    const inv2 = await request(app.getHttpServer())
      .post('/api/v1/invitations')
      .set('Cookie', resA1Session.cookieHeader)
      .set('X-CSRF-Token', resA1Session.csrfToken)
      .send({
        propertyId: propA1Id,
        visitorId: visitorAId,
        type: InvitationType.SINGLE_USE,
        validFrom: new Date(now - 60_000).toISOString(),
        validUntil: new Date(now + 3600_000).toISOString(),
      })
      .expect(201);

    const entry2 = await request(app.getHttpServer())
      .post('/api/v1/access-control/entries/qr')
      .set('Cookie', guardASession.cookieHeader)
      .set('X-CSRF-Token', guardASession.csrfToken)
      .send({ token: inv2.body.qrToken, accessPointId: apAId })
      .expect(200);
    expect(entry2.body.authorized).toBe(true);

    // La notificación persistente sigue siendo la fuente de verdad en PostgreSQL
    const persistedNotif = await prisma.notification.findFirst({
      where: { residentialId: resAId, accessEventId: entry2.body.event.id },
    });
    expect(persistedNotif).not.toBeNull();

    // Revocación manual y revocación global al cerrar todas las sesiones
    forceMode = 'ok';
    await request(app.getHttpServer())
      .delete(`/api/v1/push/subscriptions/${subA1Dev1Id}`)
      .set('Cookie', resA1Session.cookieHeader)
      .set('X-CSRF-Token', resA1Session.csrfToken)
      .expect(200);

    const listAfterRevoke = await request(app.getHttpServer())
      .get('/api/v1/push/subscriptions')
      .set('Cookie', resA1Session.cookieHeader)
      .expect(200);
    expect(listAfterRevoke.body).toHaveLength(0);

    // logout-all en Residente A2 revoca automáticamente su suscripción Push activa
    await request(app.getHttpServer())
      .post('/api/v1/auth/logout-all')
      .set('Cookie', resA2Session.cookieHeader)
      .set('X-CSRF-Token', resA2Session.csrfToken)
      .send({})
      .expect(200);

    const subA2AfterLogout = await prisma.pushSubscription.findUniqueOrThrow({
      where: { endpoint: endpointA2Dev1 },
    });
    expect(subA2AfterLogout.revokedAt).not.toBeNull();
  });
});
