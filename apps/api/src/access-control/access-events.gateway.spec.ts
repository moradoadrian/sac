import { UnauthorizedException } from '@nestjs/common';
import {
  AccessDirection,
  AccessEventResult,
  AccessMethod,
  PermissionCode,
  RoleCode,
} from '@sac/shared-types';
import { RequestUser } from '../common/interfaces/request-user.interface';
import { SessionRevocationService } from '../common/policies/session-revocation.service';
import { AccessEventsGateway, REALTIME_EVENTS } from './access-events.gateway';

describe('AccessEventsGateway (Unit)', () => {
  const resA = '11111111-1111-4111-8111-111111111111';
  const propA1 = '22222222-2222-4222-8222-222222222222';
  const residentUser: RequestUser = {
    userId: 'res-user-1',
    email: 'resident@sac.local',
    firstName: 'Ana',
    lastName: 'Pérez',
    sessionId: 'sess-res-1',
    isPlatformAdmin: false,
    activeResidentialId: resA,
    allowedResidentialIds: [resA],
    activeRoles: [RoleCode.RESIDENT],
    activePermissions: [
      PermissionCode.NOTIFICATIONS_READ,
      PermissionCode.RESIDENT_ACCESS_HISTORY_READ,
    ],
  };

  const guardUser: RequestUser = {
    userId: 'guard-user-1',
    email: 'guard@sac.local',
    firstName: 'Carlos',
    lastName: 'Vigilante',
    sessionId: 'sess-guard-1',
    isPlatformAdmin: false,
    activeResidentialId: resA,
    allowedResidentialIds: [resA],
    activeRoles: [RoleCode.GUARD],
    activePermissions: [
      PermissionCode.ACCESS_EVENTS_READ,
      PermissionCode.ACCESS_EVENTS_CREATE,
    ],
  };

  let jwtAuthGuard: any;
  let prisma: any;
  let sessionRevocation: SessionRevocationService;
  let gateway: AccessEventsGateway;

  beforeEach(() => {
    jwtAuthGuard = { authenticateAccessToken: jest.fn() };
    prisma = {
      propertyResident: { findMany: jest.fn().mockResolvedValue([]) },
      refreshSession: { findFirst: jest.fn(), findMany: jest.fn() },
      runWithTenantContext: jest.fn(async (_ctx: unknown, cb: (tx: unknown) => Promise<unknown>) =>
        cb(prisma),
      ),
    };
    sessionRevocation = new SessionRevocationService();
    gateway = new AccessEventsGateway(jwtAuthGuard, prisma, sessionRevocation);
  });

  it('disconnects unauthenticated or invalid token connections immediately', async () => {
    const client: any = {
      id: 'sock-unauth',
      handshake: { headers: {}, auth: {} },
      data: {},
      join: jest.fn(),
      emit: jest.fn(),
      disconnect: jest.fn(),
    };

    await gateway.handleConnection(client);
    expect(client.emit).toHaveBeenCalledWith(REALTIME_EVENTS.AUTH_ERROR, expect.any(Object));
    expect(client.disconnect).toHaveBeenCalledWith(true);

    jwtAuthGuard.authenticateAccessToken.mockRejectedValueOnce(new UnauthorizedException());
    const badClient: any = {
      id: 'sock-bad',
      handshake: { headers: { cookie: 'sac_access_token=invalid_jwt' }, auth: {} },
      data: {},
      join: jest.fn(),
      emit: jest.fn(),
      disconnect: jest.fn(),
    };
    await gateway.handleConnection(badClient);
    expect(badClient.disconnect).toHaveBeenCalledWith(true);
  });

  it('joins RESIDENT only to own property and personal rooms (never guard room)', async () => {
    jwtAuthGuard.authenticateAccessToken.mockResolvedValueOnce(residentUser);
    prisma.propertyResident.findMany.mockResolvedValueOnce([{ propertyId: propA1 }]);

    const joined: string[] = [];
    const client: any = {
      id: 'sock-res',
      handshake: { headers: { cookie: 'sac_access_token=valid_jwt' }, auth: {} },
      data: {},
      join: jest.fn(async (room: string) => joined.push(room)),
      emit: jest.fn(),
      disconnect: jest.fn(),
    };

    await gateway.handleConnection(client);
    expect(joined).toContain(`property:${resA}:${propA1}`);
    expect(joined).toContain(`user:${residentUser.userId}:residential:${resA}`);
    expect(joined).not.toContain(`guard:${resA}`);
    expect(client.emit).toHaveBeenCalledWith(REALTIME_EVENTS.CONNECTED, expect.any(Object));
  });

  it('joins GUARD to residential guard room and rejects arbitrary client room joins', async () => {
    jwtAuthGuard.authenticateAccessToken.mockResolvedValueOnce(guardUser);
    const joined: string[] = [];
    const client: any = {
      id: 'sock-guard',
      handshake: { headers: { cookie: 'sac_access_token=valid_guard' }, auth: {} },
      data: {},
      join: jest.fn(async (room: string) => joined.push(room)),
      emit: jest.fn(),
      disconnect: jest.fn(),
    };

    await gateway.handleConnection(client);
    expect(joined).toContain(`guard:${resA}`);
    expect(gateway.handleForbiddenJoin()).toEqual(expect.objectContaining({ ok: false }));
    expect(gateway.handleForbiddenSubscribe()).toEqual(expect.objectContaining({ ok: false }));
  });

  it('evicts revoked sessions before emitting realtime events', async () => {
    const validSock: any = {
      data: { user: guardUser },
      emit: jest.fn(),
      disconnect: jest.fn(),
    };
    const revokedSock: any = {
      data: { user: { ...guardUser, sessionId: 'sess-revoked' } },
      emit: jest.fn(),
      disconnect: jest.fn(),
    };

    gateway.server = {
      in: jest.fn().mockReturnValue({
        fetchSockets: jest.fn().mockResolvedValue([validSock, revokedSock]),
      }),
    } as any;

    prisma.refreshSession.findMany.mockResolvedValueOnce([{ id: guardUser.sessionId }]);

    await gateway.emitAccessEntryDenied({
      eventId: 'evt-1',
      residentialId: resA,
      propertyId: null,
      propertyIdentifier: null,
      visitorName: null,
      accessPointName: 'Acceso Principal',
      direction: AccessDirection.ENTRY,
      method: AccessMethod.QR,
      result: AccessEventResult.DENIED,
      occurredAt: new Date().toISOString(),
    });

    expect(validSock.emit).toHaveBeenCalledWith(
      REALTIME_EVENTS.ACCESS_ENTRY_DENIED,
      expect.any(Object),
    );
    expect(revokedSock.emit).toHaveBeenCalledWith(
      REALTIME_EVENTS.SESSION_REVOKED,
      expect.any(Object),
    );
    expect(revokedSock.disconnect).toHaveBeenCalledWith(true);
  });
});
