import * as fs from 'node:fs';
import * as path from 'node:path';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import cookieParser from 'cookie-parser';
import { PropertyType, ResidentRelationship, RoleCode } from '@sac/shared-types';
import { PrismaService } from '../src/common/prisma/prisma.service';
import { PasswordService } from '../src/auth/password.service';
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

describe('SAC Residentials, Properties, Residents & Authorized Contacts E2E (Neon development)', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  const runId = Date.now().toString(36);
  const createdUserIds = new Set<string>();
  const createdResidentialIds = new Set<string>();
  const pass = 'SacMgmt#2026';

  const superEmail = `mgmt.super.${runId}@sac-e2e.local`;
  const adminAEmail = `mgmt.admin.a.${runId}@sac-e2e.local`;
  const adminBEmail = `mgmt.admin.b.${runId}@sac-e2e.local`;
  const ownerAEmail = `mgmt.owner.a.${runId}@sac-e2e.local`;
  const tenantAEmail = `mgmt.tenant.a.${runId}@sac-e2e.local`;
  const familyAEmail = `mgmt.family.a.${runId}@sac-e2e.local`;
  const guardAEmail = `mgmt.guard.a.${runId}@sac-e2e.local`;

  let superSession: AuthSession;
  let adminASession: AuthSession;
  let adminBSession: AuthSession;
  let ownerASession: AuthSession;
  let guardASession: AuthSession;

  let resAId: string;
  let resBId: string;
  let propA1Id: string;
  let propA2Id: string;
  let propB1Id: string;
  let ownerAId: string;
  let tenantAId: string;
  let familyAId: string;
  let residentLinkId: string;
  let contactAId: string;
  let contactBId: string;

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

    // Crear SUPERADMIN de prueba aislado sin tocar usuarios existentes en development
    const passwordService = app.get(PasswordService);
    const superUser = await prisma.user.create({
      data: {
        email: superEmail,
        passwordHash: await passwordService.hash(pass),
        firstName: 'Super',
        lastName: 'Mgmt',
        isActive: true,
        platformAdmin: { create: { isActive: true, notes: 'E2E isolated superadmin' } },
      },
    });
    createdUserIds.add(superUser.id);

    const loginSuper = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: superEmail, password: pass })
      .expect(200);
    superSession = extractSession(loginSuper);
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
          await prisma.authorizedContact.deleteMany({ where: { residentialId: { in: resIds } } });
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

  it('1. CRUD de residenciales, duplicados, filtros booleanos/paginación y baja lógica', async () => {
    const resA = await request(app.getHttpServer())
      .post('/api/v1/residentials')
      .set('Cookie', superSession.cookieHeader)
      .set('X-CSRF-Token', superSession.csrfToken)
      .send({
        name: `Cumbres Norte ${runId}`,
        city: 'Monterrey',
        state: 'Nuevo León',
        initialAdmin: {
          email: adminAEmail,
          firstName: 'Admin',
          lastName: 'Alpha',
          password: pass,
        },
      })
      .expect(201);
    resAId = resA.body.id;
    createdResidentialIds.add(resAId);

    // Bloqueo de nombre duplicado (case-insensitive)
    await request(app.getHttpServer())
      .post('/api/v1/residentials')
      .set('Cookie', superSession.cookieHeader)
      .set('X-CSRF-Token', superSession.csrfToken)
      .send({ name: `cumbres norte ${runId}` })
      .expect(409);

    const resB = await request(app.getHttpServer())
      .post('/api/v1/residentials')
      .set('Cookie', superSession.cookieHeader)
      .set('X-CSRF-Token', superSession.csrfToken)
      .send({
        name: `Jardines Sur ${runId}`,
        city: 'Guadalajara',
        state: 'Jalisco',
        initialAdmin: {
          email: adminBEmail,
          firstName: 'Admin',
          lastName: 'Beta',
          password: pass,
        },
      })
      .expect(201);
    resBId = resB.body.id;
    createdResidentialIds.add(resBId);

    // Paginación y filtro por ciudad
    const pageRes = await request(app.getHttpServer())
      .get('/api/v1/residentials')
      .query({ page: 1, limit: 1, isActive: 'true' })
      .set('Cookie', superSession.cookieHeader)
      .expect(200);
    expect(pageRes.body.items).toHaveLength(1);
    expect(pageRes.body.total).toBeGreaterThanOrEqual(2);

    const cityFilter = await request(app.getHttpServer())
      .get('/api/v1/residentials')
      .query({ city: 'Monterrey' })
      .set('Cookie', superSession.cookieHeader)
      .expect(200);
    expect(cityFilter.body.items.some((r: { id: string }) => r.id === resAId)).toBe(true);

    // Baja lógica y reactivación con filtro isActive=false verificado
    await request(app.getHttpServer())
      .delete(`/api/v1/residentials/${resBId}`)
      .set('Cookie', superSession.cookieHeader)
      .set('X-CSRF-Token', superSession.csrfToken)
      .expect(200);

    const inactiveRes = await request(app.getHttpServer())
      .get('/api/v1/residentials')
      .query({ isActive: 'false' })
      .set('Cookie', superSession.cookieHeader)
      .expect(200);
    expect(inactiveRes.body.items.some((r: { id: string }) => r.id === resBId)).toBe(true);

    // Reactivar Residencial B para pruebas siguientes
    await request(app.getHttpServer())
      .patch(`/api/v1/residentials/${resBId}/status`)
      .set('Cookie', superSession.cookieHeader)
      .set('X-CSRF-Token', superSession.csrfToken)
      .send({ isActive: true })
      .expect(200);

    // Login de ADMIN A y ADMIN B
    const loginA = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: adminAEmail, password: pass })
      .expect(200);
    adminASession = extractSession(loginA);
    createdUserIds.add(loginA.body.user.id);

    const loginB = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: adminBEmail, password: pass })
      .expect(200);
    adminBSession = extractSession(loginB);
    createdUserIds.add(loginB.body.user.id);

    // ADMIN A solo ve su residencial, NO el B, y no puede eliminar residenciales
    const adminAList = await request(app.getHttpServer())
      .get('/api/v1/residentials')
      .set('Cookie', adminASession.cookieHeader)
      .expect(200);
    expect(adminAList.body.items.map((r: { id: string }) => r.id)).toEqual([resAId]);

    await request(app.getHttpServer())
      .get(`/api/v1/residentials/${resBId}`)
      .set('Cookie', adminASession.cookieHeader)
      .expect(403);

    await request(app.getHttpServer())
      .delete(`/api/v1/residentials/${resAId}`)
      .set('Cookie', adminASession.cookieHeader)
      .set('X-CSRF-Token', adminASession.csrfToken)
      .expect(403);
  });

  it('2. CRUD de viviendas, duplicados por residencial (case-insensitive), filtros y baja lógica', async () => {
    const p1 = await request(app.getHttpServer())
      .post('/api/v1/properties')
      .set('Cookie', adminASession.cookieHeader)
      .set('X-CSRF-Token', adminASession.csrfToken)
      .send({ identifier: 'Casa 101', type: PropertyType.HOUSE, street: 'Cedro' })
      .expect(201);
    propA1Id = p1.body.id;

    // Duplicado case-insensitive dentro del mismo residencial -> 409
    await request(app.getHttpServer())
      .post('/api/v1/properties')
      .set('Cookie', adminASession.cookieHeader)
      .set('X-CSRF-Token', adminASession.csrfToken)
      .send({ identifier: 'casa 101', type: PropertyType.HOUSE })
      .expect(409);

    // Mismo identificador EN OTRO residencial (B) -> permitido (201)
    const pb1 = await request(app.getHttpServer())
      .post('/api/v1/properties')
      .set('Cookie', adminBSession.cookieHeader)
      .set('X-CSRF-Token', adminBSession.csrfToken)
      .send({ identifier: 'Casa 101', type: PropertyType.HOUSE, street: 'Nogal' })
      .expect(201);
    propB1Id = pb1.body.id;

    const p2 = await request(app.getHttpServer())
      .post('/api/v1/properties')
      .set('Cookie', adminASession.cookieHeader)
      .set('X-CSRF-Token', adminASession.csrfToken)
      .send({ identifier: 'Depto 202', type: PropertyType.APARTMENT, building: 'Torre 1' })
      .expect(201);
    propA2Id = p2.body.id;

    // Baja lógica de Depto 202 y filtro isActive=false
    await request(app.getHttpServer())
      .delete(`/api/v1/properties/${propA2Id}`)
      .set('Cookie', adminASession.cookieHeader)
      .set('X-CSRF-Token', adminASession.csrfToken)
      .expect(200);

    const onlyInactive = await request(app.getHttpServer())
      .get('/api/v1/properties')
      .query({ isActive: 'false' })
      .set('Cookie', adminASession.cookieHeader)
      .expect(200);
    expect(onlyInactive.body.items.map((p: { id: string }) => p.id)).toEqual([propA2Id]);

    // Reactivar Depto 202
    await request(app.getHttpServer())
      .patch(`/api/v1/properties/${propA2Id}/status`)
      .set('Cookie', adminASession.cookieHeader)
      .set('X-CSRF-Token', adminASession.csrfToken)
      .send({ isActive: true })
      .expect(200);
  });

  it('3. Residentes (propietario, inquilino con vigencia, familiar), duplicados y baja lógica', async () => {
    const createUser = async (email: string, first: string, roles: RoleCode[]) => {
      const res = await request(app.getHttpServer())
        .post('/api/v1/users')
        .set('Cookie', adminASession.cookieHeader)
        .set('X-CSRF-Token', adminASession.csrfToken)
        .send({ email, password: pass, firstName: first, lastName: 'Alpha', roles })
        .expect(201);
      createdUserIds.add(res.body.id);
      return res.body.id as string;
    };

    ownerAId = await createUser(ownerAEmail, 'Propietario', [RoleCode.RESIDENT]);
    tenantAId = await createUser(tenantAEmail, 'Inquilino', [RoleCode.RESIDENT]);
    familyAId = await createUser(familyAEmail, 'Familiar', [RoleCode.RESIDENT]);
    await createUser(guardAEmail, 'Vigilante', [RoleCode.GUARD]);

    // Propietario principal en Casa 101
    const ownerLink = await request(app.getHttpServer())
      .post('/api/v1/residents')
      .set('Cookie', adminASession.cookieHeader)
      .set('X-CSRF-Token', adminASession.csrfToken)
      .send({
        propertyId: propA1Id,
        userId: ownerAId,
        relationship: ResidentRelationship.OWNER,
        isPrimary: true,
      })
      .expect(201);
    residentLinkId = ownerLink.body.id;

    // Rango de vigencia inválido -> 400
    await request(app.getHttpServer())
      .post('/api/v1/residents')
      .set('Cookie', adminASession.cookieHeader)
      .set('X-CSRF-Token', adminASession.csrfToken)
      .send({
        propertyId: propA1Id,
        userId: tenantAId,
        relationship: ResidentRelationship.TENANT,
        validFrom: '2026-12-01T00:00:00.000Z',
        validUntil: '2026-01-01T00:00:00.000Z',
      })
      .expect(400);

    // Inquilino con vigencia activa válida -> 201
    const tenantLink = await request(app.getHttpServer())
      .post('/api/v1/residents')
      .set('Cookie', adminASession.cookieHeader)
      .set('X-CSRF-Token', adminASession.csrfToken)
      .send({
        propertyId: propA1Id,
        userId: tenantAId,
        relationship: ResidentRelationship.TENANT,
        validFrom: '2025-01-01T00:00:00.000Z',
        validUntil: '2099-01-01T00:00:00.000Z',
      })
      .expect(201);
    expect(tenantLink.body.validFrom).toContain('2025-01-01');
    expect(tenantLink.body.validUntil).toContain('2099-01-01');

    // Familiar con vigencia vencida
    await request(app.getHttpServer())
      .post('/api/v1/residents')
      .set('Cookie', adminASession.cookieHeader)
      .set('X-CSRF-Token', adminASession.csrfToken)
      .send({
        propertyId: propA1Id,
        userId: familyAId,
        relationship: ResidentRelationship.FAMILY,
        validFrom: '2020-01-01T00:00:00.000Z',
        validUntil: '2021-01-01T00:00:00.000Z',
      })
      .expect(201);

    // Duplicado en misma vivienda -> 409
    await request(app.getHttpServer())
      .post('/api/v1/residents')
      .set('Cookie', adminASession.cookieHeader)
      .set('X-CSRF-Token', adminASession.csrfToken)
      .send({
        propertyId: propA1Id,
        userId: ownerAId,
        relationship: ResidentRelationship.OWNER,
      })
      .expect(409);

    // Filtro onlyCurrentlyValid=true excluye al familiar vencido
    const validOnly = await request(app.getHttpServer())
      .get('/api/v1/residents')
      .query({ propertyId: propA1Id, onlyCurrentlyValid: 'true' })
      .set('Cookie', adminASession.cookieHeader)
      .expect(200);
    expect(validOnly.body.items.map((r: { userId: string }) => r.userId)).toEqual(
      expect.arrayContaining([ownerAId, tenantAId]),
    );
    expect(validOnly.body.items.map((r: { userId: string }) => r.userId)).not.toContain(familyAId);

    // Baja lógica de residente preserva el registro (isActive=false) y permite reactivación
    await request(app.getHttpServer())
      .delete(`/api/v1/residents/${tenantLink.body.id}`)
      .set('Cookie', adminASession.cookieHeader)
      .set('X-CSRF-Token', adminASession.csrfToken)
      .expect(200);

    const inactiveResidents = await request(app.getHttpServer())
      .get('/api/v1/residents')
      .query({ isActive: 'false' })
      .set('Cookie', adminASession.cookieHeader)
      .expect(200);
    expect(inactiveResidents.body.items.some((r: { id: string }) => r.id === tenantLink.body.id)).toBe(
      true,
    );

    await request(app.getHttpServer())
      .patch(`/api/v1/residents/${tenantLink.body.id}/status`)
      .set('Cookie', adminASession.cookieHeader)
      .set('X-CSRF-Token', adminASession.csrfToken)
      .send({ isActive: true })
      .expect(200);
    expect(residentLinkId).toBeTruthy();
  });

  it('4. Contactos autorizados, permisos por rol y aislamiento multi-tenant estricto', async () => {
    const loginOwner = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: ownerAEmail, password: pass })
      .expect(200);
    ownerASession = extractSession(loginOwner);

    const loginGuard = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: guardAEmail, password: pass })
      .expect(200);
    guardASession = extractSession(loginGuard);

    // RESIDENT A crea contacto autorizado en SU vivienda (Casa 101) -> 201
    const cA = await request(app.getHttpServer())
      .post('/api/v1/authorized-contacts')
      .set('Cookie', ownerASession.cookieHeader)
      .set('X-CSRF-Token', ownerASession.csrfToken)
      .send({
        propertyId: propA1Id,
        fullName: 'Elena Ramírez',
        phone: '+52 81 1000 2000',
        relationship: 'Emergencia',
        validFrom: '2025-01-01T00:00:00.000Z',
        validUntil: '2099-01-01T00:00:00.000Z',
      })
      .expect(201);
    contactAId = cA.body.id;

    // Teléfono duplicado en la misma vivienda -> 409
    await request(app.getHttpServer())
      .post('/api/v1/authorized-contacts')
      .set('Cookie', ownerASession.cookieHeader)
      .set('X-CSRF-Token', ownerASession.csrfToken)
      .send({
        propertyId: propA1Id,
        fullName: 'Otro Nombre',
        phone: '+52 81 1000 2000',
        relationship: 'Familiar',
      })
      .expect(409);

    // RESIDENT A NO puede registrar contactos en otra vivienda del mismo residencial (Depto 202) -> 403
    await request(app.getHttpServer())
      .post('/api/v1/authorized-contacts')
      .set('Cookie', ownerASession.cookieHeader)
      .set('X-CSRF-Token', ownerASession.csrfToken)
      .send({
        propertyId: propA2Id,
        fullName: 'Intruso Vecino',
        phone: '+52 81 3000 4000',
        relationship: 'Familiar',
      })
      .expect(403);

    // GUARD A puede consultar contactos autorizados del residencial (200), pero NO crearlos (403)
    const guardList = await request(app.getHttpServer())
      .get('/api/v1/authorized-contacts')
      .set('Cookie', guardASession.cookieHeader)
      .expect(200);
    expect(guardList.body.items.some((c: { id: string }) => c.id === contactAId)).toBe(true);

    await request(app.getHttpServer())
      .post('/api/v1/authorized-contacts')
      .set('Cookie', guardASession.cookieHeader)
      .set('X-CSRF-Token', guardASession.csrfToken)
      .send({
        propertyId: propA1Id,
        fullName: 'Guard Blocked',
        phone: '+52 81 5555 6666',
        relationship: 'Servicio',
      })
      .expect(403);

    // ADMIN B crea contacto autorizado en Residencial B (mismo teléfono permitido en otro residencial)
    const cB = await request(app.getHttpServer())
      .post('/api/v1/authorized-contacts')
      .set('Cookie', adminBSession.cookieHeader)
      .set('X-CSRF-Token', adminBSession.csrfToken)
      .send({
        propertyId: propB1Id,
        fullName: 'Contacto Beta',
        phone: '+52 81 1000 2000',
        relationship: 'Familiar',
      })
      .expect(201);
    contactBId = cB.body.id;

    // Aislamiento multi-tenant: ADMIN A NO puede ver, editar ni desactivar contacto de B -> 404
    await request(app.getHttpServer())
      .get(`/api/v1/authorized-contacts/${contactBId}`)
      .set('Cookie', adminASession.cookieHeader)
      .expect(404);

    await request(app.getHttpServer())
      .patch(`/api/v1/authorized-contacts/${contactBId}`)
      .set('Cookie', adminASession.cookieHeader)
      .set('X-CSRF-Token', adminASession.csrfToken)
      .send({ fullName: 'Cross-Tenant Edit' })
      .expect(404);

    await request(app.getHttpServer())
      .delete(`/api/v1/authorized-contacts/${contactBId}`)
      .set('Cookie', adminASession.cookieHeader)
      .set('X-CSRF-Token', adminASession.csrfToken)
      .expect(404);

    // Baja lógica del contacto en A
    await request(app.getHttpServer())
      .delete(`/api/v1/authorized-contacts/${contactAId}`)
      .set('Cookie', ownerASession.cookieHeader)
      .set('X-CSRF-Token', ownerASession.csrfToken)
      .expect(200);

    const afterSoftDelete = await request(app.getHttpServer())
      .get(`/api/v1/authorized-contacts/${contactAId}`)
      .set('Cookie', ownerASession.cookieHeader)
      .expect(200);
    expect(afterSoftDelete.body.isActive).toBe(false);
  });
});
