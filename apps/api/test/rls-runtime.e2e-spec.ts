import { PropertyType } from '@prisma/client';
import { PrismaService } from '../src/common/prisma/prisma.service';

/**
 * Pruebas E2E reales contra Neon `development` validando PostgreSQL RLS en runtime
 * con el rol `sac_app_runtime` (NOLOGIN, NOBYPASSRLS).
 *
 * Verifica:
 * 1. Cambio de rol transaccional (`SET LOCAL ROLE sac_app_runtime`) con NOBYPASSRLS.
 * 2. Consultas directas SQL (`$queryRaw`) y consultas Prisma ORM filtran estrictamente por tenant.
 * 3. Inserciones cross-tenant son bloqueadas por PostgreSQL (`WITH CHECK`).
 * 4. Actualizaciones/eliminaciones cross-tenant afectan 0 filas.
 * 5. Cero fuga de contexto entre transacciones consecutivas y concurrentes en el pool.
 * 6. Excepción explícita de SUPERADMIN (`isPlatformAdmin: true`) funciona de forma controlada.
 */
describe('PostgreSQL RLS Runtime Enforcement (E2E — Neon development)', () => {
  const prisma = new PrismaService();
  const runSuffix = `rls-${Date.now()}-${Math.floor(Math.random() * 10000)}`;

  let residentialAId = '';
  let residentialBId = '';
  let propertyAId = '';
  let propertyBId = '';
  let visitorAId = '';
  let visitorBId = '';

  beforeAll(async () => {
    await prisma.$connect();

    const resA = await prisma.residential.create({
      data: {
        name: `RLS Tenant A ${runSuffix}`,
        slug: `rls-a-${runSuffix}`,
        isActive: true,
      },
    });
    const resB = await prisma.residential.create({
      data: {
        name: `RLS Tenant B ${runSuffix}`,
        slug: `rls-b-${runSuffix}`,
        isActive: true,
      },
    });
    residentialAId = resA.id;
    residentialBId = resB.id;

    const propA = await prisma.property.create({
      data: {
        residentialId: residentialAId,
        identifier: `A-101-${runSuffix}`,
        type: PropertyType.HOUSE,
      },
    });
    const propB = await prisma.property.create({
      data: {
        residentialId: residentialBId,
        identifier: `B-202-${runSuffix}`,
        type: PropertyType.HOUSE,
      },
    });
    propertyAId = propA.id;
    propertyBId = propB.id;

    const visA = await prisma.visitor.create({
      data: {
        residentialId: residentialAId,
        fullName: `Visitante A ${runSuffix}`,
      },
    });
    const visB = await prisma.visitor.create({
      data: {
        residentialId: residentialBId,
        fullName: `Visitante B ${runSuffix}`,
      },
    });
    visitorAId = visA.id;
    visitorBId = visB.id;
  }, 30_000);

  afterAll(async () => {
    if (residentialAId || residentialBId) {
      const ids = [residentialAId, residentialBId].filter(Boolean);
      await prisma.visitor.deleteMany({ where: { residentialId: { in: ids } } });
      await prisma.property.deleteMany({ where: { residentialId: { in: ids } } });
      await prisma.residential.deleteMany({ where: { id: { in: ids } } });
    }
    await prisma.$disconnect();
  }, 30_000);

  it('ejecuta dentro del rol sac_app_runtime sin BYPASSRLS y aísla SQL directo y Prisma ORM', async () => {
    const result = await prisma.runWithTenantContext(
      { residentialId: residentialAId, isPlatformAdmin: false },
      async (tx) => {
        const [roleRow] = await tx.$queryRaw<
          Array<{ active_role: string; bypassrls: boolean }>
        >`
          SELECT current_user AS active_role, r.rolbypassrls AS bypassrls
          FROM pg_roles r
          WHERE r.rolname = current_user
        `;

        // Consulta SQL directa intentando leer ambos residenciales
        const rawProps = await tx.$queryRaw<Array<{ id: string; residential_id: string }>>`
          SELECT id::text AS id, residential_id::text AS residential_id
          FROM properties
          WHERE id::text IN (${propertyAId}, ${propertyBId})
        `;

        // Consulta Prisma ORM sin filtro de residentialId (RLS debe filtrar igual)
        const prismaProps = await tx.property.findMany({
          where: { id: { in: [propertyAId, propertyBId] } },
          select: { id: true, residentialId: true },
        });

        const crossLookup = await tx.property.findUnique({
          where: { id: propertyBId },
        });

        const prismaVisitors = await tx.visitor.findMany({
          where: { id: { in: [visitorAId, visitorBId] } },
          select: { id: true, residentialId: true },
        });

        return { roleRow, rawProps, prismaProps, crossLookup, prismaVisitors };
      },
    );

    expect(result.roleRow.active_role).toBe('sac_app_runtime');
    expect(result.roleRow.bypassrls).toBe(false);

    expect(result.rawProps).toHaveLength(1);
    expect(result.rawProps[0].id).toBe(propertyAId);

    expect(result.prismaProps).toHaveLength(1);
    expect(result.prismaProps[0].id).toBe(propertyAId);

    expect(result.crossLookup).toBeNull();

    expect(result.prismaVisitors).toHaveLength(1);
    expect(result.prismaVisitors[0].id).toBe(visitorAId);
  });

  it('bloquea INSERT cross-tenant con error RLS de PostgreSQL y afecta 0 filas en UPDATE cross-tenant', async () => {
    // 1. UPDATE cross-tenant sobre tenant B desde contexto A -> 0 filas afectadas
    const updatedCount = await prisma.runWithTenantContext(
      { residentialId: residentialAId, isPlatformAdmin: false },
      async (tx) => {
        const res = await tx.property.updateMany({
          where: { id: propertyBId },
          data: { notes: 'hacked-cross-tenant' },
        });
        return res.count;
      },
    );
    expect(updatedCount).toBe(0);

    // 2. INSERT cross-tenant hacia tenant B desde contexto A -> PostgreSQL rechaza por WITH CHECK
    await expect(
      prisma.runWithTenantContext(
        { residentialId: residentialAId, isPlatformAdmin: false },
        async (tx) => {
          await tx.property.create({
            data: {
              residentialId: residentialBId,
              identifier: `CROSS-INJECT-${runSuffix}`,
              type: PropertyType.HOUSE,
            },
          });
        },
      ),
    ).rejects.toThrow(/row-level security policy/i);
  });

  it('garantiza cero fuga de contexto en el pool tras finalizar transacciones secuenciales y concurrentes', async () => {
    // Ejecutar dos transacciones concurrentes con distintos tenants
    const [resA, resB] = await Promise.all([
      prisma.runWithTenantContext(
        { residentialId: residentialAId, isPlatformAdmin: false },
        async (tx) => tx.property.findMany({ where: { id: { in: [propertyAId, propertyBId] } } }),
      ),
      prisma.runWithTenantContext(
        { residentialId: residentialBId, isPlatformAdmin: false },
        async (tx) => tx.property.findMany({ where: { id: { in: [propertyAId, propertyBId] } } }),
      ),
    ]);

    expect(resA.map((p) => p.id)).toEqual([propertyAId]);
    expect(resB.map((p) => p.id)).toEqual([propertyBId]);

    // Verificar fuera de transacción que rol y GUC se restauraron automáticamente
    const [afterState] = await prisma.$queryRaw<
      Array<{ active_role: string; guc_rid: string | null; guc_admin: string | null }>
    >`
      SELECT
        current_user AS active_role,
        current_setting('app.current_residential_id', true) AS guc_rid,
        current_setting('app.is_platform_admin', true) AS guc_admin
    `;

    expect(afterState.active_role).not.toBe('sac_app_runtime');
    expect(afterState.guc_rid ?? '').toBe('');
    expect(afterState.guc_admin ?? '').toBe('');
  });

  it('permite excepción controlada de SUPERADMIN (isPlatformAdmin: true) manteniendo rol sac_app_runtime', async () => {
    const result = await prisma.runWithTenantContext(
      {
        residentialId: null,
        isPlatformAdmin: true,
        actorUserId: '00000000-0000-4000-8000-000000000001',
        reason: 'e2e_rls_superadmin_check',
      },
      async (tx) => {
        const [roleRow] = await tx.$queryRaw<Array<{ active_role: string }>>`
          SELECT current_user AS active_role
        `;
        const props = await tx.property.findMany({
          where: { id: { in: [propertyAId, propertyBId] } },
          select: { id: true },
        });
        return { activeRole: roleRow.active_role, ids: props.map((p) => p.id).sort() };
      },
    );

    expect(result.activeRole).toBe('sac_app_runtime');
    expect(result.ids).toEqual([propertyAId, propertyBId].sort());
  });

  it('impide acceso a datos tenant-scoped cuando no se establece contexto residencial', async () => {
    // 1. PrismaService rechaza explícitamente abrir contexto sin residentialId si no es SUPERADMIN
    await expect(
      prisma.runWithTenantContext(
        { residentialId: null, isPlatformAdmin: false },
        async (tx) => tx.property.findMany(),
      ),
    ).rejects.toThrow(/residentialId/i);

    // 2. Incluso ejecutando SQL directo bajo sac_app_runtime sin GUC fijado, PostgreSQL RLS devuelve 0 filas
    const leaked = await prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe('SET LOCAL ROLE "sac_app_runtime"');
      await tx.$executeRaw`
        SELECT
          set_config('app.current_residential_id', '', true),
          set_config('app.is_platform_admin', 'false', true)
      `;
      const props = await tx.property.findMany({
        where: { id: { in: [propertyAId, propertyBId] } },
      });
      const visitors = await tx.visitor.findMany({
        where: { id: { in: [visitorAId, visitorBId] } },
      });
      return { propsCount: props.length, visitorsCount: visitors.length };
    });

    expect(leaked.propsCount).toBe(0);
    expect(leaked.visitorsCount).toBe(0);
  });

  it('aísla notificaciones y suscripciones Web Push por residencial en PostgreSQL RLS', async () => {
    const userA = await prisma.user.create({
      data: {
        email: `rls-user-a-${runSuffix}@sac.test`,
        passwordHash: 'not-a-login-hash',
        firstName: 'RLS',
        lastName: 'UserA',
        isActive: true,
      },
    });
    const userB = await prisma.user.create({
      data: {
        email: `rls-user-b-${runSuffix}@sac.test`,
        passwordHash: 'not-a-login-hash',
        firstName: 'RLS',
        lastName: 'UserB',
        isActive: true,
      },
    });

    try {
      await prisma.residentialMember.createMany({
        data: [
          { residentialId: residentialAId, userId: userA.id, status: 'ACTIVE' },
          { residentialId: residentialBId, userId: userB.id, status: 'ACTIVE' },
        ],
      });

      const notifA = await prisma.notification.create({
        data: {
          residentialId: residentialAId,
          userId: userA.id,
          propertyId: propertyAId,
          type: 'SYSTEM',
          title: 'Aviso A',
          message: 'Solo tenant A',
        },
      });
      const notifB = await prisma.notification.create({
        data: {
          residentialId: residentialBId,
          userId: userB.id,
          propertyId: propertyBId,
          type: 'SYSTEM',
          title: 'Aviso B',
          message: 'Solo tenant B',
        },
      });

      const pushA = await prisma.pushSubscription.create({
        data: {
          residentialId: residentialAId,
          userId: userA.id,
          endpoint: `https://push.rls-test.local/a/${runSuffix}`,
          p256dh: 'p256dh-test-a-1234567890',
          auth: 'auth-test-a-123456',
        },
      });
      const pushB = await prisma.pushSubscription.create({
        data: {
          residentialId: residentialBId,
          userId: userB.id,
          endpoint: `https://push.rls-test.local/b/${runSuffix}`,
          p256dh: 'p256dh-test-b-1234567890',
          auth: 'auth-test-b-123456',
        },
      });

      // Desde contexto tenant A: solo visibles notifA y pushA; cero acceso a tenant B
      const seenByA = await prisma.runWithTenantContext(
        { residentialId: residentialAId, isPlatformAdmin: false, actorUserId: userA.id },
        async (tx) => {
          const notifs = await tx.notification.findMany({
            where: { id: { in: [notifA.id, notifB.id] } },
            select: { id: true },
          });
          const pushes = await tx.pushSubscription.findMany({
            where: { id: { in: [pushA.id, pushB.id] } },
            select: { id: true },
          });
          return { notifs: notifs.map((n) => n.id), pushes: pushes.map((p) => p.id) };
        },
      );

      expect(seenByA.notifs).toEqual([notifA.id]);
      expect(seenByA.pushes).toEqual([pushA.id]);

      // Intento de insertar notificación para tenant B desde contexto A -> bloqueado por RLS
      await expect(
        prisma.runWithTenantContext(
          { residentialId: residentialAId, isPlatformAdmin: false, actorUserId: userA.id },
          async (tx) =>
            tx.notification.create({
              data: {
                residentialId: residentialBId,
                userId: userB.id,
                type: 'SYSTEM',
                title: 'Cross-tenant',
                message: 'Debe fallar por RLS',
              },
            }),
        ),
      ).rejects.toThrow(/row-level security policy/i);
    } finally {
      await prisma.pushSubscription.deleteMany({
        where: { userId: { in: [userA.id, userB.id] } },
      });
      await prisma.notification.deleteMany({
        where: { userId: { in: [userA.id, userB.id] } },
      });
      await prisma.residentialMember.deleteMany({
        where: { userId: { in: [userA.id, userB.id] } },
      });
      await prisma.user.deleteMany({
        where: { id: { in: [userA.id, userB.id] } },
      });
    }
  });
});
