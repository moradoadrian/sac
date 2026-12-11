import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { InvitationStatus, InvitationType, RoleCode } from '@sac/shared-types';
import {
  computeEffectiveInvitationStatus,
  InvitationsService,
} from './invitations.service';
import { QrTokenService } from './qr-token.service';
import { TenantPolicyService } from '../common/policies/tenant-policy.service';
import { RequestUser } from '../common/interfaces/request-user.interface';

describe('QrTokenService & InvitationsService', () => {
  const qrTokenService = new QrTokenService();
  const tenantPolicy = new TenantPolicyService();

  const RES_A = '11111111-1111-4111-8111-111111111111';
  const PROP_A = '22222222-2222-4222-8222-222222222222';
  const VIS_A = '33333333-3333-4333-8333-333333333333';

  const residentA: RequestUser = {
    userId: 'resident-1',
    email: 'res@a.com',
    firstName: 'Sofía',
    lastName: 'Res',
    sessionId: 'sess-1',
    isPlatformAdmin: false,
    activeResidentialId: RES_A,
    activeRoles: [RoleCode.RESIDENT],
    activePermissions: [],
    allowedResidentialIds: [RES_A],
  };

  it('generates opaque 256-bit tokens and deterministic SHA-256 hashes with constant-time compare', () => {
    const first = qrTokenService.generate();
    const second = qrTokenService.generate();

    expect(first.rawToken.length).toBeGreaterThanOrEqual(40);
    expect(first.rawToken).not.toBe(second.rawToken);
    expect(first.tokenHash).toHaveLength(64);
    expect(first.tokenHash).not.toBe(first.rawToken);
    expect(qrTokenService.safeEqualsHash(first.tokenHash, qrTokenService.hash(first.rawToken))).toBe(
      true,
    );
    expect(qrTokenService.safeEqualsHash(first.tokenHash, second.tokenHash)).toBe(false);
  });

  it('computes effective invitation states accurately across lifecycle', () => {
    const now = new Date('2026-12-10T12:00:00.000Z');
    const past = new Date('2026-12-09T12:00:00.000Z');
    const future = new Date('2026-12-11T12:00:00.000Z');
    const farFuture = new Date('2026-12-12T12:00:00.000Z');

    expect(
      computeEffectiveInvitationStatus(
        {
          status: InvitationStatus.ACTIVE,
          type: InvitationType.SINGLE_USE,
          validFrom: future,
          validUntil: farFuture,
          maxEntries: 1,
          entriesCount: 0,
          revokedAt: null,
          cancelledAt: null,
        },
        now,
      ),
    ).toBe(InvitationStatus.PENDING);

    expect(
      computeEffectiveInvitationStatus(
        {
          status: InvitationStatus.ACTIVE,
          type: InvitationType.SINGLE_USE,
          validFrom: past,
          validUntil: future,
          maxEntries: 1,
          entriesCount: 1,
          revokedAt: null,
          cancelledAt: null,
        },
        now,
      ),
    ).toBe(InvitationStatus.USED);

    expect(
      computeEffectiveInvitationStatus(
        {
          status: InvitationStatus.ACTIVE,
          type: InvitationType.MULTIPLE_USE,
          validFrom: past,
          validUntil: past,
          maxEntries: 5,
          entriesCount: 1,
          revokedAt: null,
          cancelledAt: null,
        },
        now,
      ),
    ).toBe(InvitationStatus.EXPIRED);

    expect(
      computeEffectiveInvitationStatus(
        {
          status: InvitationStatus.REVOKED,
          type: InvitationType.SINGLE_USE,
          validFrom: past,
          validUntil: future,
          maxEntries: 1,
          entriesCount: 0,
          revokedAt: now,
          cancelledAt: null,
        },
        now,
      ),
    ).toBe(InvitationStatus.REVOKED);
  });

  it('validates dates and MULTIPLE_USE maxEntries >= 2', async () => {
    const service = new InvitationsService(
      {} as never,
      qrTokenService,
      { log: jest.fn() } as never,
      tenantPolicy,
    );

    const futureStart = new Date(Date.now() + 3_600_000).toISOString();
    const pastEnd = new Date(Date.now() - 3_600_000).toISOString();
    const futureEnd = new Date(Date.now() + 7_200_000).toISOString();

    await expect(
      service.create(
        {
          propertyId: PROP_A,
          visitorId: VIS_A,
          validFrom: futureStart,
          validUntil: pastEnd,
        },
        residentA,
      ),
    ).rejects.toThrow(BadRequestException);

    await expect(
      service.create(
        {
          propertyId: PROP_A,
          visitorId: VIS_A,
          type: InvitationType.MULTIPLE_USE,
          maxEntries: 1,
          validFrom: futureStart,
          validUntil: futureEnd,
        },
        residentA,
      ),
    ).rejects.toThrow(BadRequestException);
  });

  it('blocks RESIDENT from creating invitations on another property or without canCreateInvitations', async () => {
    const prismaMock: any = {
      property: {
        findFirst: jest.fn().mockResolvedValue({ id: PROP_A, residentialId: RES_A, isActive: true }),
      },
      propertyResident: {
        findFirst: jest
          .fn()
          .mockResolvedValueOnce(null)
          .mockResolvedValueOnce({
            id: 'pr-1',
            canCreateInvitations: false,
            validFrom: null,
            validUntil: null,
          }),
      },
    };
    prismaMock.runWithTenantContext = jest.fn(async (_ctx: unknown, cb: (tx: unknown) => Promise<unknown>) =>
      cb(prismaMock),
    );
    const service = new InvitationsService(
      prismaMock as never,
      qrTokenService,
      { log: jest.fn() } as never,
      tenantPolicy,
    );

    const validFrom = new Date(Date.now() - 60_000).toISOString();
    const validUntil = new Date(Date.now() + 3_600_000).toISOString();

    // Not resident of property -> 403
    await expect(
      service.create({ propertyId: PROP_A, visitorId: VIS_A, validFrom, validUntil }, residentA),
    ).rejects.toThrow(ForbiddenException);

    // canCreateInvitations === false -> 403
    await expect(
      service.create({ propertyId: PROP_A, visitorId: VIS_A, validFrom, validUntil }, residentA),
    ).rejects.toThrow(ForbiddenException);
  });

  it('never exposes tokenHash in getQrMetadata response', async () => {
    const prismaMock: any = {
      invitation: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'inv-1',
          residentialId: RES_A,
          createdByUserId: residentA.userId,
          status: InvitationStatus.ACTIVE,
          type: InvitationType.SINGLE_USE,
          validFrom: new Date(Date.now() - 60_000),
          validUntil: new Date(Date.now() + 3_600_000),
          maxEntries: 1,
          entriesCount: 0,
          revokedAt: null,
          cancelledAt: null,
          tokens: [{ id: 'tok-1', expiresAt: new Date(Date.now() + 3_600_000) }],
        }),
      },
    };
    prismaMock.runWithTenantContext = jest.fn(async (_ctx: unknown, cb: (tx: unknown) => Promise<unknown>) =>
      cb(prismaMock),
    );
    const service = new InvitationsService(
      prismaMock as never,
      qrTokenService,
      { log: jest.fn() } as never,
      tenantPolicy,
    );

    const meta = await service.getQrMetadata('inv-1', residentA);
    expect(meta.hasActiveToken).toBe(true);
    expect(JSON.stringify(meta)).not.toContain('tokenHash');
  });
});
