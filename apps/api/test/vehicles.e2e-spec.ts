import * as fs from 'node:fs';
import * as path from 'node:path';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import cookieParser from 'cookie-parser';
import {
  PropertyType,
  ResidentRelationship,
  RoleCode,
  VehicleType,
} from '@sac/shared-types';
import { PrismaService } from '../src/common/prisma/prisma.service';
import { PasswordService } from '../src/auth/password.service';
import { AllExceptionsFilter } from '../src/common/filters/http-exception.filter';

function loadLocalEnv(): void {
  const envPath = path.resolve(__dirname, '..', '.env');
  if (!fs.existsSync(envPath)) {
    throw new Error('SAC/apps/api/.env es requerido para ejecutar pruebas E2E en Neon development');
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

describe('SAC Vehicles Module E2E (4 Roles, Duplicates, Filters & Multi-Tenant Isolation on Neon development)', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  const runId = Date.now().toString(36);
  const createdUserIds = new Set<string>();
  const createdResidentialIds = new Set<string>();
  const pass = 'SacVeh#2026';

  const superEmail = `veh.super.${runId}@sac-e2e.local`;
  const adminAEmail = `veh.admin.a.${runId}@sac-e2e.local`;
  const adminBEmail = `veh.admin.b.${runId}@sac-e2e.local`;
  const residentA1Email = `veh.res.a1.${runId}@sac-e2e.local`;
  const residentA2Email = `veh.res.a2.${runId}@sac-e2e.local`;
  const guardAEmail = `veh.guard.a.${runId}@sac-e2e.local`;
  const residentB1Email = `veh.res.b1.${runId}@sac-e2e.local`;

  let superSession: AuthSession;
  let adminASession: AuthSession;
  let adminBSession: AuthSession;
  let residentA1Session: AuthSession;
  let guardASession: AuthSession;

  let resAId: string;
  let resBId: string;
  let propA1Id: string;
  let propA2Id: string;
  let propB1Id: string;
  let residentA1Id: string;
  let residentA2Id: string;
  let residentB1Id: string;
  let vehicleA1Id: string;
  let vehicleA2Id: string;
  let vehicleB1Id: string;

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
        lastName: 'Vehicles',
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

    // Crear Residencial A y B con sus administradores
    const resA = await request(app.getHttpServer())
      .post('/api/v1/residentials')
      .set('Cookie', superSession.cookieHeader)
      .set('X-CSRF-Token', superSession.csrfToken)
      .send({
        name: `Parque Vehicular A ${runId}`,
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

    const resB = await request(app.getHttpServer())
      .post('/api/v1/residentials')
      .set('Cookie', superSession.cookieHeader)
      .set('X-CSRF-Token', superSession.csrfToken)
      .send({
        name: `Parque Vehicular B ${runId}`,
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

    // Login ADMIN A y ADMIN B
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

    // Crear viviendas en A y B
    const pA1 = await request(app.getHttpServer())
      .post('/api/v1/properties')
      .set('Cookie', adminASession.cookieHeader)
      .set('X-CSRF-Token', adminASession.csrfToken)
      .send({ identifier: 'Casa A-10', type: PropertyType.HOUSE })
      .expect(201);
    propA1Id = pA1.body.id;

    const pA2 = await request(app.getHttpServer())
      .post('/api/v1/properties')
      .set('Cookie', adminASession.cookieHeader)
      .set('X-CSRF-Token', adminASession.csrfToken)
      .send({ identifier: 'Casa A-20', type: PropertyType.HOUSE })
      .expect(201);
    propA2Id = pA2.body.id;

    const pB1 = await request(app.getHttpServer())
      .post('/api/v1/properties')
      .set('Cookie', adminBSession.cookieHeader)
      .set('X-CSRF-Token', adminBSession.csrfToken)
      .send({ identifier: 'Casa B-10', type: PropertyType.HOUSE })
      .expect(201);
    propB1Id = pB1.body.id;

    // Crear residentes y vigilante en A, y residente en B
    const makeUser = async (
      session: AuthSession,
      email: string,
      first: string,
      roles: RoleCode[],
    ) => {
      const r = await request(app.getHttpServer())
        .post('/api/v1/users')
        .set('Cookie', session.cookieHeader)
        .set('X-CSRF-Token', session.csrfToken)
        .send({ email, password: pass, firstName: first, lastName: 'Test', roles })
        .expect(201);
      createdUserIds.add(r.body.id);
      return r.body.id as string;
    };

    residentA1Id = await makeUser(adminASession, residentA1Email, 'Sofía', [RoleCode.RESIDENT]);
    residentA2Id = await makeUser(adminASession, residentA2Email, 'Diego', [RoleCode.RESIDENT]);
    await makeUser(adminASession, guardAEmail, 'Marco', [RoleCode.GUARD]);
    residentB1Id = await makeUser(adminBSession, residentB1Email, 'Elena', [RoleCode.RESIDENT]);

    // Asociar residentes a sus viviendas
    await request(app.getHttpServer())
      .post('/api/v1/residents')
      .set('Cookie', adminASession.cookieHeader)
      .set('X-CSRF-Token', adminASession.csrfToken)
      .send({
        propertyId: propA1Id,
        userId: residentA1Id,
        relationship: ResidentRelationship.OWNER,
        isPrimary: true,
      })
      .expect(201);

    await request(app.getHttpServer())
      .post('/api/v1/residents')
      .set('Cookie', adminASession.cookieHeader)
      .set('X-CSRF-Token', adminASession.csrfToken)
      .send({
        propertyId: propA2Id,
        userId: residentA2Id,
        relationship: ResidentRelationship.OWNER,
        isPrimary: true,
      })
      .expect(201);

    await request(app.getHttpServer())
      .post('/api/v1/residents')
      .set('Cookie', adminBSession.cookieHeader)
      .set('X-CSRF-Token', adminBSession.csrfToken)
      .send({
        propertyId: propB1Id,
        userId: residentB1Id,
        relationship: ResidentRelationship.OWNER,
        isPrimary: true,
      })
      .expect(201);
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
          await prisma.vehicle.deleteMany({ where: { residentialId: { in: resIds } } });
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

  it('1. CRUD de vehículos, normalización/duplicados por residencial y validación de vivienda/residente', async () => {
    // ADMIN A registra vehículo en Casa A-10 para residentA1
    const vA1 = await request(app.getHttpServer())
      .post('/api/v1/vehicles')
      .set('Cookie', adminASession.cookieHeader)
      .set('X-CSRF-Token', adminASession.csrfToken)
      .send({
        propertyId: propA1Id,
        ownerUserId: residentA1Id,
        licensePlate: ' gto-100-a ',
        vehicleType: VehicleType.SUV,
        brand: 'Toyota',
        model: 'RAV4',
        color: 'Plata',
        year: 2025,
      })
      .expect(201);
    vehicleA1Id = vA1.body.id;
    expect(vA1.body.licensePlate).toBe('GTO-100-A');
    expect(vA1.body.vehicleType).toBe(VehicleType.SUV);

    // Placa duplicada (case-insensitive / espacios) dentro de Residencial A -> 409
    await request(app.getHttpServer())
      .post('/api/v1/vehicles')
      .set('Cookie', adminASession.cookieHeader)
      .set('X-CSRF-Token', adminASession.csrfToken)
      .send({
        propertyId: propA2Id,
        ownerUserId: residentA2Id,
        licensePlate: 'GTO - 100 - A',
        vehicleType: VehicleType.CAR,
      })
      .expect(409);

    // Misma placa EN Residencial B -> permitida (201)
    const vB1 = await request(app.getHttpServer())
      .post('/api/v1/vehicles')
      .set('Cookie', adminBSession.cookieHeader)
      .set('X-CSRF-Token', adminBSession.csrfToken)
      .send({
        propertyId: propB1Id,
        ownerUserId: residentB1Id,
        licensePlate: 'GTO-100-A',
        vehicleType: VehicleType.CAR,
        brand: 'Nissan',
        model: 'Sentra',
      })
      .expect(201);
    vehicleB1Id = vB1.body.id;

    // Residente no perteneciente a la vivienda -> 400
    await request(app.getHttpServer())
      .post('/api/v1/vehicles')
      .set('Cookie', adminASession.cookieHeader)
      .set('X-CSRF-Token', adminASession.csrfToken)
      .send({
        propertyId: propA1Id,
        ownerUserId: residentA2Id,
        licensePlate: 'GTO-200-B',
      })
      .expect(400);

    // ADMIN A registra vehículo en Casa A-20 para residentA2
    const vA2 = await request(app.getHttpServer())
      .post('/api/v1/vehicles')
      .set('Cookie', adminASession.cookieHeader)
      .set('X-CSRF-Token', adminASession.csrfToken)
      .send({
        propertyId: propA2Id,
        ownerUserId: residentA2Id,
        licensePlate: 'GTO-200-B',
        vehicleType: VehicleType.PICKUP,
        brand: 'Ford',
        model: 'Ranger',
        year: 2024,
      })
      .expect(201);
    vehicleA2Id = vA2.body.id;

    // Búsqueda por placa/residente, filtro por tipo y paginación
    const searchRes = await request(app.getHttpServer())
      .get('/api/v1/vehicles')
      .query({ search: 'gto-100', vehicleType: VehicleType.SUV })
      .set('Cookie', adminASession.cookieHeader)
      .expect(200);
    expect(searchRes.body.items.map((v: { id: string }) => v.id)).toEqual([vehicleA1Id]);

    const pagedRes = await request(app.getHttpServer())
      .get('/api/v1/vehicles')
      .query({ page: 1, limit: 1 })
      .set('Cookie', adminASession.cookieHeader)
      .expect(200);
    expect(pagedRes.body.items).toHaveLength(1);
    expect(pagedRes.body.total).toBe(2);

    // Consulta por vivienda
    const byProp = await request(app.getHttpServer())
      .get(`/api/v1/vehicles/property/${propA1Id}`)
      .set('Cookie', adminASession.cookieHeader)
      .expect(200);
    expect(byProp.body.map((v: { id: string }) => v.id)).toEqual([vehicleA1Id]);

    // Baja lógica y reactivación
    await request(app.getHttpServer())
      .delete(`/api/v1/vehicles/${vehicleA2Id}`)
      .set('Cookie', adminASession.cookieHeader)
      .set('X-CSRF-Token', adminASession.csrfToken)
      .expect(200);

    const onlyInactive = await request(app.getHttpServer())
      .get('/api/v1/vehicles')
      .query({ isActive: 'false' })
      .set('Cookie', adminASession.cookieHeader)
      .expect(200);
    expect(onlyInactive.body.items.map((v: { id: string }) => v.id)).toEqual([vehicleA2Id]);

    await request(app.getHttpServer())
      .patch(`/api/v1/vehicles/${vehicleA2Id}/status`)
      .set('Cookie', adminASession.cookieHeader)
      .set('X-CSRF-Token', adminASession.csrfToken)
      .send({ isActive: true })
      .expect(200);
  });

  it('2. Permisos de los 4 roles (SUPERADMIN, ADMIN, RESIDENT, GUARD) y bloqueo entre viviendas', async () => {
    // SUPERADMIN cambia a Residencial A y puede actualizar un vehículo
    const switchedSuper = await request(app.getHttpServer())
      .post('/api/v1/auth/switch-residential')
      .set('Cookie', superSession.cookieHeader)
      .set('X-CSRF-Token', superSession.csrfToken)
      .send({ residentialId: resAId })
      .expect(200);
    superSession = extractSession(switchedSuper);

    await request(app.getHttpServer())
      .patch(`/api/v1/vehicles/${vehicleA1Id}`)
      .set('Cookie', superSession.cookieHeader)
      .set('X-CSRF-Token', superSession.csrfToken)
      .send({ color: 'Azul Marino' })
      .expect(200);

    // Login RESIDENT A1 (dueña de Casa A-10)
    const loginResA1 = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: residentA1Email, password: pass })
      .expect(200);
    residentA1Session = extractSession(loginResA1);

    // RESIDENT A1 solo ve vehículos de Casa A-10 (NO de Casa A-20)
    const resList = await request(app.getHttpServer())
      .get('/api/v1/vehicles')
      .set('Cookie', residentA1Session.cookieHeader)
      .expect(200);
    expect(resList.body.items.map((v: { id: string }) => v.id)).toEqual([vehicleA1Id]);

    // RESIDENT A1 registra su motocicleta en SU vivienda (Casa A-10) -> 201
    const moto = await request(app.getHttpServer())
      .post('/api/v1/vehicles')
      .set('Cookie', residentA1Session.cookieHeader)
      .set('X-CSRF-Token', residentA1Session.csrfToken)
      .send({
        propertyId: propA1Id,
        licensePlate: 'MOTO-77X',
        vehicleType: VehicleType.MOTORCYCLE,
        brand: 'Yamaha',
        model: 'MT-07',
      })
      .expect(201);
    expect(moto.body.ownerUserId).toBe(residentA1Id);

    // RESIDENT A1 intenta registrar o modificar vehículo en vivienda AJENA (Casa A-20) -> 403
    await request(app.getHttpServer())
      .post('/api/v1/vehicles')
      .set('Cookie', residentA1Session.cookieHeader)
      .set('X-CSRF-Token', residentA1Session.csrfToken)
      .send({
        propertyId: propA2Id,
        licensePlate: 'ILEGAL-01',
      })
      .expect(403);

    await request(app.getHttpServer())
      .patch(`/api/v1/vehicles/${vehicleA2Id}`)
      .set('Cookie', residentA1Session.cookieHeader)
      .set('X-CSRF-Token', residentA1Session.csrfToken)
      .send({ color: 'Hackeado' })
      .expect(403);

    await request(app.getHttpServer())
      .delete(`/api/v1/vehicles/${vehicleA2Id}`)
      .set('Cookie', residentA1Session.cookieHeader)
      .set('X-CSRF-Token', residentA1Session.csrfToken)
      .expect(403);

    await request(app.getHttpServer())
      .get(`/api/v1/vehicles/property/${propA2Id}`)
      .set('Cookie', residentA1Session.cookieHeader)
      .expect(403);

    // Login GUARD A: puede consultar vehículos autorizados (200), pero NO crear/editar/desactivar (403)
    const loginGuard = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: guardAEmail, password: pass })
      .expect(200);
    guardASession = extractSession(loginGuard);

    const guardList = await request(app.getHttpServer())
      .get('/api/v1/vehicles')
      .set('Cookie', guardASession.cookieHeader)
      .expect(200);
    expect(guardList.body.total).toBe(3);

    await request(app.getHttpServer())
      .get(`/api/v1/vehicles/${vehicleA1Id}`)
      .set('Cookie', guardASession.cookieHeader)
      .expect(200);

    await request(app.getHttpServer())
      .post('/api/v1/vehicles')
      .set('Cookie', guardASession.cookieHeader)
      .set('X-CSRF-Token', guardASession.csrfToken)
      .send({ propertyId: propA1Id, licensePlate: 'GUARD-01' })
      .expect(403);

    await request(app.getHttpServer())
      .patch(`/api/v1/vehicles/${vehicleA1Id}`)
      .set('Cookie', guardASession.cookieHeader)
      .set('X-CSRF-Token', guardASession.csrfToken)
      .send({ color: 'No Permitido' })
      .expect(403);

    await request(app.getHttpServer())
      .delete(`/api/v1/vehicles/${vehicleA1Id}`)
      .set('Cookie', guardASession.cookieHeader)
      .set('X-CSRF-Token', guardASession.csrfToken)
      .expect(403);
  });

  it('3. Aislamiento multi-tenant estricto entre Residencial A y Residencial B', async () => {
    // ADMIN A no puede consultar, editar ni desactivar vehículos ni viviendas de Residencial B
    await request(app.getHttpServer())
      .get(`/api/v1/vehicles/${vehicleB1Id}`)
      .set('Cookie', adminASession.cookieHeader)
      .expect(404);

    await request(app.getHttpServer())
      .get(`/api/v1/vehicles/property/${propB1Id}`)
      .set('Cookie', adminASession.cookieHeader)
      .expect(404);

    await request(app.getHttpServer())
      .patch(`/api/v1/vehicles/${vehicleB1Id}`)
      .set('Cookie', adminASession.cookieHeader)
      .set('X-CSRF-Token', adminASession.csrfToken)
      .send({ color: 'CrossTenant' })
      .expect(404);

    await request(app.getHttpServer())
      .patch(`/api/v1/vehicles/${vehicleB1Id}/status`)
      .set('Cookie', adminASession.cookieHeader)
      .set('X-CSRF-Token', adminASession.csrfToken)
      .send({ isActive: false })
      .expect(404);

    await request(app.getHttpServer())
      .delete(`/api/v1/vehicles/${vehicleB1Id}`)
      .set('Cookie', adminASession.cookieHeader)
      .set('X-CSRF-Token', adminASession.csrfToken)
      .expect(404);

    // Suplantación de X-Residential-Id -> 403
    await request(app.getHttpServer())
      .get('/api/v1/vehicles')
      .set('Cookie', adminASession.cookieHeader)
      .set('X-Residential-Id', resBId)
      .expect(403);
  });
});
