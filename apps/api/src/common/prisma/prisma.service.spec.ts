import { BadRequestException } from '@nestjs/common';
import { DEFAULT_RLS_RUNTIME_ROLE, PrismaService } from './prisma.service';

describe('PrismaService — runWithTenantContext (RLS runtime)', () => {
  let service: PrismaService;
  const txMock = {
    $executeRawUnsafe: jest.fn(),
    $executeRaw: jest.fn(),
  };

  beforeEach(() => {
    jest.clearAllMocks();
    service = new PrismaService();
    (service as unknown as { $transaction: jest.Mock }).$transaction = jest.fn(
      async (cb: (tx: typeof txMock) => Promise<unknown>) => cb(txMock),
    );
  });

  it('usa sac_app_runtime por defecto', () => {
    expect(service.getRlsRuntimeRole()).toBe(DEFAULT_RLS_RUNTIME_ROLE);
  });

  it('fija SET LOCAL ROLE y GUCs transaccionales dentro de $transaction', async () => {
    const rid = '11111111-1111-4111-8111-111111111111';
    const result = await service.runWithTenantContext(
      { residentialId: rid, isPlatformAdmin: false },
      async () => 'ok',
    );

    expect(result).toBe('ok');
    expect(txMock.$executeRawUnsafe).toHaveBeenCalledWith('SET LOCAL ROLE "sac_app_runtime"');
    expect(txMock.$executeRaw).toHaveBeenCalledTimes(1);
  });

  it('rechaza residentialId con formato distinto a UUID', async () => {
    await expect(
      service.runWithTenantContext(
        { residentialId: 'not-a-uuid', isPlatformAdmin: false },
        async () => 'fail',
      ),
    ).rejects.toThrow(BadRequestException);
    expect(txMock.$executeRawUnsafe).not.toHaveBeenCalled();
  });

  it('rechaza contexto sin residentialId cuando isPlatformAdmin es false', async () => {
    await expect(
      service.runWithTenantContext(
        { residentialId: null, isPlatformAdmin: false },
        async () => 'fail',
      ),
    ).rejects.toThrow(BadRequestException);
    expect(txMock.$executeRawUnsafe).not.toHaveBeenCalled();
  });

  it('permite excepción explícita de SUPERADMIN sin residentialId y mantiene SET LOCAL ROLE', async () => {
    const result = await service.runWithTenantContext(
      {
        residentialId: null,
        isPlatformAdmin: true,
        actorUserId: '22222222-2222-4222-8222-222222222222',
        reason: 'platform_audit',
      },
      async () => 'admin-ok',
    );

    expect(result).toBe('admin-ok');
    expect(txMock.$executeRawUnsafe).toHaveBeenCalledWith('SET LOCAL ROLE "sac_app_runtime"');
    expect(txMock.$executeRaw).toHaveBeenCalledTimes(1);
  });
});
