import { BadRequestException, ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { RoleCode } from '@sac/shared-types';
import { AuthService } from './auth.service';
import { PasswordService } from './password.service';
import { EmailService } from './email.service';
import { RequestUser } from '../common/interfaces/request-user.interface';

describe('AuthService (Bootstrap Concurrency, Refresh Reuse, Password Recovery)', () => {
  const passwordService = new PasswordService();
  const configService = {
    get: jest.fn((key: string, fallback?: string) => {
      if (key === 'JWT_SECRET') return 'unit-test-secret-key-at-least-32-characters-long';
      if (key === 'APP_URL') return 'http://localhost:5173';
      return fallback;
    }),
  } as unknown as ConfigService;

  const jwtService = {
    signAsync: jest.fn().mockResolvedValue('signed-jwt'),
  } as unknown as JwtService;

  const emailService = {
    sendPasswordResetEmail: jest.fn().mockResolvedValue(undefined),
  } as unknown as EmailService;

  const auditService = {
    log: jest.fn().mockResolvedValue(undefined),
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('acquires PostgreSQL advisory lock during bootstrapSuperadmin and blocks second attempt', async () => {
    let usersCount = 0;
    let adminsCount = 0;
    const executeRaw = jest.fn().mockResolvedValue(1);

    const prismaMock = {
      $transaction: jest.fn(async (cb: (tx: unknown) => Promise<unknown>) => {
        const tx = {
          $executeRaw: executeRaw,
          user: {
            count: jest.fn().mockImplementation(async () => usersCount),
            create: jest.fn().mockImplementation(async ({ data }) => {
              usersCount += 1;
              return { id: 'super-id-1', email: data.email };
            }),
          },
          platformAdmin: {
            count: jest.fn().mockImplementation(async () => adminsCount),
            create: jest.fn().mockImplementation(async () => {
              adminsCount += 1;
              return { id: 'pa-1' };
            }),
          },
        };
        return cb(tx);
      }),
    };

    const service = new AuthService(
      prismaMock as never,
      jwtService,
      configService,
      passwordService,
      emailService,
      auditService as never,
    );

    const first = await service.bootstrapSuperadmin(
      {
        email: 'first@sac.com',
        password: 'SacSecure#2026',
        firstName: 'Super',
        lastName: 'Admin',
      },
      {},
    );

    expect(first).toEqual({ id: 'super-id-1', email: 'first@sac.com', isPlatformAdmin: true });
    expect(executeRaw).toHaveBeenCalledTimes(1);

    await expect(
      service.bootstrapSuperadmin(
        {
          email: 'second@sac.com',
          password: 'SacSecure#2026',
          firstName: 'Second',
          lastName: 'Admin',
        },
        {},
      ),
    ).rejects.toThrow(ForbiddenException);
  });

  it('detects refresh token reuse and revokes all active sessions for the user', async () => {
    const updateMany = jest.fn().mockResolvedValue({ count: 2 });
    const prismaMock = {
      refreshSession: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'sess-reused',
          userId: 'user-1',
          revokedAt: new Date('2026-01-01T00:00:00Z'),
          expiresAt: new Date(Date.now() + 60_000),
          user: { isActive: true, platformAdmin: null, memberships: [] },
        }),
        updateMany,
      },
    };

    const service = new AuthService(
      prismaMock as never,
      jwtService,
      configService,
      passwordService,
      emailService,
      auditService as never,
    );

    await expect(service.refreshSession('reused-raw-token', {})).rejects.toThrow(
      UnauthorizedException,
    );
    expect(updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId: 'user-1', revokedAt: null },
      }),
    );
    expect(auditService.log).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'AUTH_REFRESH_REUSE_DETECTED' }),
    );
  });

  it('invalidates previous reset tokens on forgotPassword and enforces atomic single-use in resetPassword', async () => {
    const prismaMock = {
      user: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'user-1',
          email: 'user@sac.com',
          firstName: 'Luis',
          lastName: 'Residente',
          isActive: true,
        }),
      },
      passwordResetToken: {
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        create: jest.fn().mockResolvedValue({ id: 'prt-1' }),
        findUnique: jest.fn().mockResolvedValue({
          id: 'prt-1',
          userId: 'user-1',
          usedAt: null,
          expiresAt: new Date(Date.now() + 300_000),
          user: { id: 'user-1', isActive: true },
        }),
      },
      $transaction: jest.fn(async (arg: unknown) => {
        if (Array.isArray(arg)) return Promise.all(arg);
        const tx = {
          passwordResetToken: {
            updateMany: jest.fn().mockResolvedValue({ count: 0 }), // simulates race already consumed
          },
          user: { update: jest.fn() },
          refreshSession: { updateMany: jest.fn() },
        };
        return (arg as (tx: unknown) => Promise<unknown>)(tx);
      }),
    };

    const service = new AuthService(
      prismaMock as never,
      jwtService,
      configService,
      passwordService,
      emailService,
      auditService as never,
    );

    const forgot = await service.forgotPassword({ email: 'user@sac.com' }, {});
    expect(forgot.message).toContain('Si el correo existe');
    expect(emailService.sendPasswordResetEmail).toHaveBeenCalledTimes(1);

    // Concurrent/already-used reset token rejected
    await expect(
      service.resetPassword({ token: 'x'.repeat(64), newPassword: 'NewSecure#2026' }, {}),
    ).rejects.toThrow(BadRequestException);
  });

  it('rejects reusing the same password during changePassword', async () => {
    const hash = await passwordService.hash('CurrentPass#2026');
    const prismaMock = {
      user: {
        findUnique: jest.fn().mockResolvedValue({ id: 'u-1', passwordHash: hash }),
      },
    };
    const service = new AuthService(
      prismaMock as never,
      jwtService,
      configService,
      passwordService,
      emailService,
      auditService as never,
    );

    const actor: RequestUser = {
      userId: 'u-1',
      email: 'u@sac.com',
      firstName: 'U',
      lastName: 'One',
      sessionId: 's-1',
      isPlatformAdmin: false,
      activeResidentialId: null,
      activeRoles: [RoleCode.RESIDENT],
      activePermissions: [],
      allowedResidentialIds: [],
    };

    await expect(
      service.changePassword(
        actor,
        { currentPassword: 'CurrentPass#2026', newPassword: 'CurrentPass#2026' },
        {},
      ),
    ).rejects.toThrow(BadRequestException);
  });
});
