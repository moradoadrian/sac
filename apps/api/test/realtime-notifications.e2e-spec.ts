import * as fs from 'node:fs';
import * as path from 'node:path';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { io, Socket } from 'socket.io-client';
import {
  AccessDirection,
  AccessEventResult,
  AccessMethod,
  InvitationType,
  NotificationDto,
  NotificationType,
  PropertyType,
  RealtimeAccessEventPayload,
  RealtimeNotificationsReadPayload,
  ResidentRelationship,
  RoleCode,
} from '@sac/shared-types';
import { AllExceptionsFilter } from '../src/common/filters/http-exception.filter';
import { PrismaService } from '../src/common/prisma/prisma.service';
import { PasswordService } from '../src/auth/password.service';
import { InvitationsService } from '../src/invitations/invitations.service';
import { QrTokenService } from '../src/invitations/qr-token.service';
import { NotificationsService } from '../src/notifications/notifications.service';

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

function waitForSocketEvent<T = unknown>(socket: Socket, event: string, timeoutMs = 8000): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off(event, handler);
      reject(new Error(`Timeout esperando evento WebSocket '${event}'`));
    }, timeoutMs);
    const handler = (payload: T) => {
      clearTimeout(timer);
      socket.off(event, handler);
      resolve(payload);
    };
    socket.on(event, handler);
  });
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

describe('SAC Realtime WebSockets, Notifications & Resident Access History E2E (Neon development)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let invitationsService: InvitationsService;
  let qrTokenService: QrTokenService;
  let notificationsService: NotificationsService;
  let baseUrl: string;

  const openSockets: Socket[] = [];
  const runId = Date.now().toString(36);
  const createdUserIds = new Set<string>();
  const createdResidentialIds = new Set<string>();
  const pass = 'SacRt#2026';

  const superEmail = `rt.super.${runId}@sac-e2e.local`;
  const adminAEmail = `rt.admin.a.${runId}@sac-e2e.local`;
  const adminBEmail = `rt.admin.b.${runId}@sac-e2e.local`;
  const resA1Email = `rt.res.a1.${runId}@sac-e2e.local`;
  const resA2Email = `rt.res.a2.${runId}@sac-e2e.local`;
  const guardAEmail = `rt.guard.a.${runId}@sac-e2e.local`;
  const guardBEmail = `rt.guard.b.${runId}@sac-e2e.local`;

  let superSession: AuthSession;
  let adminASession: AuthSession;
  let adminBSession: AuthSession;
  let resA1Session: AuthSession;
  let resA2Session: AuthSession;
  let guardASession: AuthSession;
  let guardBSession: AuthSession;

  let resAId: string;
  let resBId: string;
  let propA1Id: string;
  let propA2Id: string;
  let apAId: string;
  let visitorAId: string;
  let guardAUserId: string;

  const connectClient = async (cookieHeader?: string): Promise<Socket> => {
    const socket = io(`${baseUrl}/realtime`, {
      transports: ['websocket'],
      reconnection: false,
      extraHeaders: cookieHeader ? { Cookie: cookieHeader } : undefined,
    });
    openSockets.push(socket);
    return socket;
  };

  const connectAuthenticatedClient = async (session: AuthSession): Promise<Socket> => {
    const socket = await connectClient(session.cookieHeader);
    await waitForSocketEvent(socket, 'realtime.connected', 8000);
    return socket;
  };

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

    // Escuchar en puerto efímero real para probar Socket.IO de extremo a extremo
    await app.listen(0);
    const addr = app.getHttpServer().address();
    const port = typeof addr === 'string' ? 3000 : addr.port;
    baseUrl = `http://127.0.0.1:${port}`;

    prisma = app.get(PrismaService);
    invitationsService = app.get(InvitationsService);
    qrTokenService = app.get(QrTokenService);
    notificationsService = app.get(NotificationsService);
    await prisma.$connect();

    // SUPERADMIN aislado (sin tocar usuarios existentes)
    const passwordService = app.get(PasswordService);
    const superUser = await prisma.user.create({
      data: {
        email: superEmail,
        passwordHash: await passwordService.hash(pass),
        firstName: 'Super',
        lastName: 'Realtime',
        isActive: true,
        platformAdmin: { create: { isActive: true, notes: 'E2E isolated realtime superadmin' } },
      },
    });
    createdUserIds.add(superUser.id);

    const lSuper = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: superEmail, password: pass })
      .expect(200);
    superSession = extractSession(lSuper);

    // Residencial A y B
    const rA = await request(app.getHttpServer())
      .post('/api/v1/residentials')
      .set('Cookie', superSession.cookieHeader)
      .set('X-CSRF-Token', superSession.csrfToken)
      .send({
        name: `RT Residencial A ${runId}`,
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
        name: `RT Residencial B ${runId}`,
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

    // Inicializar puntos de acceso
    const initA = await request(app.getHttpServer())
      .post('/api/v1/access-control/access-points/init-default')
      .set('Cookie', adminASession.cookieHeader)
      .set('X-CSRF-Token', adminASession.csrfToken)
      .send({})
      .expect(201);
    apAId = initA.body.accessPoints[0].id;

    await request(app.getHttpServer())
      .post('/api/v1/access-control/access-points/init-default')
      .set('Cookie', adminBSession.cookieHeader)
      .set('X-CSRF-Token', adminBSession.csrfToken)
      .send({})
      .expect(201);

    // Viviendas A1 y A2
    const pA1 = await request(app.getHttpServer())
      .post('/api/v1/properties')
      .set('Cookie', adminASession.cookieHeader)
      .set('X-CSRF-Token', adminASession.csrfToken)
      .send({ identifier: 'Casa RT-A1', type: PropertyType.HOUSE })
      .expect(201);
    propA1Id = pA1.body.id;

    const pA2 = await request(app.getHttpServer())
      .post('/api/v1/properties')
      .set('Cookie', adminASession.cookieHeader)
      .set('X-CSRF-Token', adminASession.csrfToken)
      .send({ identifier: 'Casa RT-A2', type: PropertyType.HOUSE })
      .expect(201);
    propA2Id = pA2.body.id;

    // Residente A1 (Casa RT-A1), Residente A2 (Casa RT-A2), Guardia A y Guardia B
    const uResA1 = await request(app.getHttpServer())
      .post('/api/v1/users')
      .set('Cookie', adminASession.cookieHeader)
      .set('X-CSRF-Token', adminASession.csrfToken)
      .send({
        email: resA1Email,
        firstName: 'Residente',
        lastName: 'Uno',
        password: pass,
        roles: [RoleCode.RESIDENT],
      })
      .expect(201);
    createdUserIds.add(uResA1.body.id);

    await request(app.getHttpServer())
      .post('/api/v1/residents')
      .set('Cookie', adminASession.cookieHeader)
      .set('X-CSRF-Token', adminASession.csrfToken)
      .send({
        propertyId: propA1Id,
        userId: uResA1.body.id,
        relationship: ResidentRelationship.OWNER,
        isPrimary: true,
        canCreateInvitations: true,
      })
      .expect(201);

    const uResA2 = await request(app.getHttpServer())
      .post('/api/v1/users')
      .set('Cookie', adminASession.cookieHeader)
      .set('X-CSRF-Token', adminASession.csrfToken)
      .send({
        email: resA2Email,
        firstName: 'Residente',
        lastName: 'Dos',
        password: pass,
        roles: [RoleCode.RESIDENT],
      })
      .expect(201);
    createdUserIds.add(uResA2.body.id);

    await request(app.getHttpServer())
      .post('/api/v1/residents')
      .set('Cookie', adminASession.cookieHeader)
      .set('X-CSRF-Token', adminASession.csrfToken)
      .send({
        propertyId: propA2Id,
        userId: uResA2.body.id,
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

    // Logins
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
    guardBSession = extractSession(
      await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .send({ email: guardBEmail, password: pass })
        .expect(200),
    );

    // Visitante en A
    const vA = await request(app.getHttpServer())
      .post('/api/v1/visitors')
      .set('Cookie', adminASession.cookieHeader)
      .set('X-CSRF-Token', adminASession.csrfToken)
      .send({ fullName: 'Visitante TiempoReal', phone: '8112223344' })
      .expect(201);
    visitorAId = vA.body.id;
  });

  afterAll(async () => {
    for (const sock of openSockets) {
      sock.disconnect();
    }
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

  it('1. WebSocket rechaza conexiones sin sesión y bloquea suscripciones arbitrarias desde el cliente', async () => {
    const anonSocket = await connectClient();
    const authErr = await waitForSocketEvent<{ message: string }>(anonSocket, 'auth.error', 5000);
    expect(authErr.message).toBeTruthy();

    const resA2Socket = await connectAuthenticatedClient(resA2Session);
    const joinResp = await new Promise<{ ok: boolean; error: string }>((resolve) => {
      resA2Socket.emit('join', { room: `guard:${resAId}` }, (ack: { ok: boolean; error: string }) => {
        resolve(ack);
      });
    });
    expect(joinResp.ok).toBe(false);
    resA2Socket.disconnect();
  });

  it('2. Entrada QR y salida emiten en vivo al residente correcto y caseta; aíslan otro residente y otro residencial', async () => {
    const resA1Sock = await connectAuthenticatedClient(resA1Session);
    const resA2Sock = await connectAuthenticatedClient(resA2Session);
    const guardASock = await connectAuthenticatedClient(guardASession);
    const guardBSock = await connectAuthenticatedClient(guardBSession);

    const leakedToResA2: unknown[] = [];
    const leakedToGuardB: unknown[] = [];

    resA2Sock.on('notifications.created', (p) => leakedToResA2.push(p));
    resA2Sock.on('access.entry.authorized', (p) => leakedToResA2.push(p));
    resA2Sock.on('access.exit.registered', (p) => leakedToResA2.push(p));

    guardBSock.on('access.entry.authorized', (p) => leakedToGuardB.push(p));
    guardBSock.on('access.exit.registered', (p) => leakedToGuardB.push(p));
    guardBSock.on('notifications.created', (p) => leakedToGuardB.push(p));

    // Residente A1 crea invitación SINGLE_USE para Casa RT-A1
    const now = Date.now();
    const invRes = await request(app.getHttpServer())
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

    // Esperar eventos en vivo ANTES de disparar entrada QR
    const resA1NotifEntryPromise = waitForSocketEvent<NotificationDto>(
      resA1Sock,
      'notifications.created',
    );
    const guardAEntryPromise = waitForSocketEvent<RealtimeAccessEventPayload>(
      guardASock,
      'access.entry.authorized',
    );

    const entryRes = await request(app.getHttpServer())
      .post('/api/v1/access-control/entries/qr')
      .set('Cookie', guardASession.cookieHeader)
      .set('X-CSRF-Token', guardASession.csrfToken)
      .send({ token: invRes.body.qrToken, accessPointId: apAId })
      .expect(200);
    expect(entryRes.body.authorized).toBe(true);

    const [entryNotif, guardEntryEvt] = await Promise.all([
      resA1NotifEntryPromise,
      guardAEntryPromise,
    ]);
    expect(entryNotif.type).toBe(NotificationType.VISITOR_ARRIVED);
    expect(entryNotif.propertyId).toBe(propA1Id);
    expect(entryNotif.accessEventId).toBe(entryRes.body.event.id);
    expect(guardEntryEvt.eventId).toBe(entryRes.body.event.id);
    expect(guardEntryEvt.direction).toBe(AccessDirection.ENTRY);
    expect(JSON.stringify(entryNotif)).not.toContain(invRes.body.qrToken);

    // Registrar salida y verificar notificación VISITOR_LEFT + evento en caseta
    const resA1NotifExitPromise = waitForSocketEvent<NotificationDto>(
      resA1Sock,
      'notifications.created',
    );
    const guardAExitPromise = waitForSocketEvent<RealtimeAccessEventPayload>(
      guardASock,
      'access.exit.registered',
    );

    const exitRes = await request(app.getHttpServer())
      .post('/api/v1/access-control/exits')
      .set('Cookie', guardASession.cookieHeader)
      .set('X-CSRF-Token', guardASession.csrfToken)
      .send({ entryEventId: entryRes.body.event.id, accessPointId: apAId })
      .expect(201);

    const [exitNotif, guardExitEvt] = await Promise.all([
      resA1NotifExitPromise,
      guardAExitPromise,
    ]);
    expect(exitNotif.type).toBe(NotificationType.VISITOR_LEFT);
    expect(exitNotif.accessEventId).toBe(exitRes.body.id);
    expect(guardExitEvt.direction).toBe(AccessDirection.EXIT);

    // Dar margen y comprobar CERO fugas hacia Residente A2 (otra casa) y Guardia B (otro residencial)
    await sleep(300);
    expect(leakedToResA2).toHaveLength(0);
    expect(leakedToGuardB).toHaveLength(0);

    // Aislamiento REST de notificaciones: Residente A2 NO puede leer ni marcar notificaciones de A1
    const resA2Notifs = await request(app.getHttpServer())
      .get('/api/v1/notifications')
      .set('Cookie', resA2Session.cookieHeader)
      .expect(200);
    expect(resA2Notifs.body.total).toBe(0);

    await request(app.getHttpServer())
      .patch(`/api/v1/notifications/${entryNotif.id}/read`)
      .set('Cookie', resA2Session.cookieHeader)
      .set('X-CSRF-Token', resA2Session.csrfToken)
      .send({})
      .expect(404);

    // Residente A1 marca como leída y recibe sincronización en vivo `notifications.read`
    const readSyncPromise = waitForSocketEvent<RealtimeNotificationsReadPayload>(
      resA1Sock,
      'notifications.read',
    );
    await request(app.getHttpServer())
      .patch(`/api/v1/notifications/${entryNotif.id}/read`)
      .set('Cookie', resA1Session.cookieHeader)
      .set('X-CSRF-Token', resA1Session.csrfToken)
      .send({})
      .expect(200);
    const readSync = await readSyncPromise;
    expect(readSync.notificationId).toBe(entryNotif.id);
    expect(readSync.unreadCount).toBe(1);

    // Historial del residente: A1 ve sus 2 movimientos; A2 ve 0 y recibe 403 al pedir propA1Id
    const historyA1 = await request(app.getHttpServer())
      .get('/api/v1/access-control/my-history')
      .set('Cookie', resA1Session.cookieHeader)
      .expect(200);
    expect(historyA1.body.total).toBe(2);

    const historyA2 = await request(app.getHttpServer())
      .get('/api/v1/access-control/my-history')
      .set('Cookie', resA2Session.cookieHeader)
      .expect(200);
    expect(historyA2.body.total).toBe(0);

    await request(app.getHttpServer())
      .get(`/api/v1/access-control/my-history?propertyId=${propA1Id}`)
      .set('Cookie', resA2Session.cookieHeader)
      .expect(403);

    resA1Sock.disconnect();
    resA2Sock.disconnect();
    guardASock.disconnect();
    guardBSock.disconnect();
  });

  it('3. Operación revertida (rollback PostgreSQL) no persiste notificación ni emite WebSocket; sesión cerrada desconecta socket', async () => {
    const resA1Sock = await connectAuthenticatedClient(resA1Session);
    const unexpectedNotifs: unknown[] = [];
    resA1Sock.on('notifications.created', (p) => unexpectedNotifs.push(p));

    const notifCountBefore = await prisma.notification.count({
      where: { residentialId: resAId },
    });

    const now = Date.now();
    const inv = await request(app.getHttpServer())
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

    const tokenHash = qrTokenService.hash(inv.body.qrToken);

    // Forzar rollback real tras crear AccessEvent + Notification dentro de la transacción
    await expect(
      prisma.$transaction(async (tx) => {
        const val = await invitationsService.validateAndOptionallyConsumeInTx(tx, {
          residentialId: resAId,
          tokenHash,
          actorUserId: guardAUserId,
          consume: true,
          now: new Date(),
          preventDuplicateOpenEntry: true,
        });
        expect(val.valid).toBe(true);

        const createdEvt = await tx.accessEvent.create({
          data: {
            residentialId: resAId,
            accessPointId: apAId,
            invitationId: val.invitationId,
            propertyId: val.propertyId,
            visitorId: val.visitorId,
            guardUserId: guardAUserId,
            direction: AccessDirection.ENTRY,
            method: AccessMethod.QR,
            result: AccessEventResult.AUTHORIZED,
          },
        });

        await notificationsService.createForAccessEventInTx(tx, {
          residentialId: resAId,
          propertyId: propA1Id,
          propertyIdentifier: 'Casa RT-A1',
          accessEventId: createdEvt.id,
          visitorName: 'Visitante TiempoReal',
          method: AccessMethod.QR,
          type: NotificationType.VISITOR_ARRIVED,
          now: new Date(),
        });

        // Fallo forzado antes de commit -> PostgreSQL revierte TODO
        throw new Error('Simulated post-notification failure forcing rollback');
      }),
    ).rejects.toThrow('Simulated post-notification failure forcing rollback');

    const notifCountAfter = await prisma.notification.count({
      where: { residentialId: resAId },
    });
    expect(notifCountAfter).toBe(notifCountBefore);
    await sleep(250);
    expect(unexpectedNotifs).toHaveLength(0);

    // Revocación de sesión: logout desconecta inmediatamente el socket activo y bloquea reconexión
    const revokedPromise = waitForSocketEvent<{ message: string }>(resA1Sock, 'session.revoked');
    const disconnectedPromise = new Promise<void>((resolve) => {
      resA1Sock.once('disconnect', () => resolve());
    });

    await request(app.getHttpServer())
      .post('/api/v1/auth/logout')
      .set('Cookie', resA1Session.cookieHeader)
      .set('X-CSRF-Token', resA1Session.csrfToken)
      .send({})
      .expect(200);

    await Promise.all([revokedPromise, disconnectedPromise]);
    expect(resA1Sock.connected).toBe(false);

    // Intentar reconectar con la cookie ya revocada -> rechazado inmediatamente con auth.error
    const retrySock = await connectClient(resA1Session.cookieHeader);
    const retryErr = await waitForSocketEvent<{ message: string }>(retrySock, 'auth.error', 5000);
    expect(retryErr.message).toBeTruthy();
    retrySock.disconnect();
  });
});
