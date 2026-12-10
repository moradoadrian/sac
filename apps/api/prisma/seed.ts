import { PrismaClient } from '@prisma/client';
import * as argon2 from 'argon2';
import { PermissionCode, RoleCode } from '@sac/shared-types';

const prisma = new PrismaClient();

const PERMISSION_DEFINITIONS: Array<{
  code: PermissionCode;
  resource: string;
  action: string;
  description: string;
}> = [
  { code: PermissionCode.PLATFORM_MANAGE, resource: 'platform', action: 'manage', description: 'Administración global de la plataforma SAC' },
  { code: PermissionCode.RESIDENTIALS_CREATE, resource: 'residentials', action: 'create', description: 'Crear residenciales' },
  { code: PermissionCode.RESIDENTIALS_READ, resource: 'residentials', action: 'read', description: 'Consultar residenciales' },
  { code: PermissionCode.RESIDENTIALS_UPDATE, resource: 'residentials', action: 'update', description: 'Editar residenciales' },
  { code: PermissionCode.RESIDENTIALS_TOGGLE, resource: 'residentials', action: 'toggle', description: 'Activar o desactivar residenciales' },

  { code: PermissionCode.USERS_CREATE, resource: 'users', action: 'create', description: 'Crear usuarios' },
  { code: PermissionCode.USERS_READ, resource: 'users', action: 'read', description: 'Consultar usuarios' },
  { code: PermissionCode.USERS_UPDATE, resource: 'users', action: 'update', description: 'Editar usuarios' },
  { code: PermissionCode.USERS_TOGGLE, resource: 'users', action: 'toggle', description: 'Activar o desactivar usuarios' },
  { code: PermissionCode.MEMBERSHIPS_MANAGE, resource: 'memberships', action: 'manage', description: 'Asociar usuarios a residenciales y asignar roles' },
  { code: PermissionCode.ROLES_READ, resource: 'roles', action: 'read', description: 'Consultar catálogo de roles y permisos' },

  { code: PermissionCode.PROPERTIES_CREATE, resource: 'properties', action: 'create', description: 'Registrar viviendas' },
  { code: PermissionCode.PROPERTIES_READ, resource: 'properties', action: 'read', description: 'Consultar viviendas' },
  { code: PermissionCode.PROPERTIES_UPDATE, resource: 'properties', action: 'update', description: 'Editar viviendas' },
  { code: PermissionCode.PROPERTIES_TOGGLE, resource: 'properties', action: 'toggle', description: 'Activar o desactivar viviendas' },

  { code: PermissionCode.RESIDENTS_CREATE, resource: 'residents', action: 'create', description: 'Asociar residentes a viviendas' },
  { code: PermissionCode.RESIDENTS_READ, resource: 'residents', action: 'read', description: 'Consultar residentes' },
  { code: PermissionCode.RESIDENTS_UPDATE, resource: 'residents', action: 'update', description: 'Editar relación y permisos de residentes' },
  { code: PermissionCode.RESIDENTS_DELETE, resource: 'residents', action: 'delete', description: 'Desactivar residentes de viviendas' },

  { code: PermissionCode.AUTHORIZED_CONTACTS_CREATE, resource: 'authorized_contacts', action: 'create', description: 'Registrar contactos autorizados en viviendas' },
  { code: PermissionCode.AUTHORIZED_CONTACTS_READ, resource: 'authorized_contacts', action: 'read', description: 'Consultar contactos autorizados' },
  { code: PermissionCode.AUTHORIZED_CONTACTS_UPDATE, resource: 'authorized_contacts', action: 'update', description: 'Editar contactos autorizados y vigencias' },
  { code: PermissionCode.AUTHORIZED_CONTACTS_DELETE, resource: 'authorized_contacts', action: 'delete', description: 'Desactivar contactos autorizados' },

  { code: PermissionCode.VEHICLES_CREATE, resource: 'vehicles', action: 'create', description: 'Registrar vehículos' },
  { code: PermissionCode.VEHICLES_READ, resource: 'vehicles', action: 'read', description: 'Consultar vehículos' },
  { code: PermissionCode.VEHICLES_UPDATE, resource: 'vehicles', action: 'update', description: 'Editar vehículos' },
  { code: PermissionCode.VEHICLES_DELETE, resource: 'vehicles', action: 'delete', description: 'Desactivar vehículos' },

  { code: PermissionCode.VISITORS_CREATE, resource: 'visitors', action: 'create', description: 'Registrar visitantes' },
  { code: PermissionCode.VISITORS_READ, resource: 'visitors', action: 'read', description: 'Consultar visitantes' },
  { code: PermissionCode.VISITORS_UPDATE, resource: 'visitors', action: 'update', description: 'Editar visitantes' },
  { code: PermissionCode.VISITORS_DELETE, resource: 'visitors', action: 'delete', description: 'Desactivar visitantes' },

  { code: PermissionCode.INVITATIONS_CREATE, resource: 'invitations', action: 'create', description: 'Generar invitaciones y códigos QR' },
  { code: PermissionCode.INVITATIONS_READ, resource: 'invitations', action: 'read', description: 'Consultar invitaciones' },
  { code: PermissionCode.INVITATIONS_REVOKE, resource: 'invitations', action: 'revoke', description: 'Revocar invitaciones' },
  { code: PermissionCode.INVITATIONS_VALIDATE, resource: 'invitations', action: 'validate', description: 'Validar invitaciones y escanear QR' },

  { code: PermissionCode.ACCESS_READ, resource: 'access', action: 'read', description: 'Consultar entradas, salidas y movimientos' },
  { code: PermissionCode.ACCESS_REGISTER, resource: 'access', action: 'register', description: 'Registrar entradas y salidas' },
  { code: PermissionCode.ACCESS_MANUAL, resource: 'access', action: 'manual', description: 'Registrar accesos manuales con justificación' },

  { code: PermissionCode.ACCESS_EVENTS_CREATE, resource: 'access_events', action: 'create', description: 'Registrar eventos de entrada en caseta' },
  { code: PermissionCode.ACCESS_EVENTS_READ, resource: 'access_events', action: 'read', description: 'Consultar eventos de acceso y visitantes dentro del residencial' },
  { code: PermissionCode.ACCESS_EVENTS_MANUAL, resource: 'access_events', action: 'manual', description: 'Autorizar y registrar accesos manuales con justificación' },
  { code: PermissionCode.ACCESS_EVENTS_EXIT, resource: 'access_events', action: 'exit', description: 'Registrar salidas de visitantes vinculados a una entrada' },
  { code: PermissionCode.ACCESS_EVENTS_READ_ALL, resource: 'access_events', action: 'read:all', description: 'Supervisión administrativa del historial global de accesos' },

  { code: PermissionCode.ACCESS_POINTS_READ, resource: 'access_points', action: 'read', description: 'Consultar configuración de puntos de acceso' },
  { code: PermissionCode.ACCESS_POINTS_CREATE, resource: 'access_points', action: 'create', description: 'Crear puntos de acceso' },
  { code: PermissionCode.ACCESS_POINTS_UPDATE, resource: 'access_points', action: 'update', description: 'Editar puntos de acceso' },
  { code: PermissionCode.ACCESS_POINTS_MANAGE, resource: 'access_points', action: 'manage', description: 'Activar o desactivar puntos de acceso' },

  { code: PermissionCode.ACCESS_DEVICES_READ, resource: 'access_devices', action: 'read', description: 'Consultar dispositivos de acceso' },
  { code: PermissionCode.ACCESS_DEVICES_CREATE, resource: 'access_devices', action: 'create', description: 'Registrar dispositivos de acceso' },
  { code: PermissionCode.ACCESS_DEVICES_UPDATE, resource: 'access_devices', action: 'update', description: 'Editar dispositivos de acceso' },
  { code: PermissionCode.ACCESS_DEVICES_MANAGE, resource: 'access_devices', action: 'manage', description: 'Reasignar, activar o desactivar dispositivos de acceso' },

  { code: PermissionCode.NOTIFICATIONS_READ, resource: 'notifications', action: 'read', description: 'Consultar notificaciones propias del usuario' },
  { code: PermissionCode.NOTIFICATIONS_UPDATE, resource: 'notifications', action: 'update', description: 'Marcar notificaciones propias como leídas' },
  { code: PermissionCode.RESIDENT_ACCESS_HISTORY_READ, resource: 'resident_access_history', action: 'read', description: 'Consultar historial de accesos limitado a viviendas propias del residente' },

  { code: PermissionCode.DASHBOARD_READ, resource: 'dashboard', action: 'read', description: 'Consultar métricas del dashboard' },
  { code: PermissionCode.AUDIT_READ, resource: 'audit', action: 'read', description: 'Consultar bitácora de auditoría' },
];

const ROLE_MATRIX: Record<
  RoleCode,
  { name: string; description: string; permissions: PermissionCode[] }
> = {
  [RoleCode.SUPERADMIN]: {
    name: 'Superadministrador',
    description: 'Administrador global de la plataforma SAC',
    permissions: Object.values(PermissionCode),
  },
  [RoleCode.ADMIN]: {
    name: 'Administrador de Residencial',
    description: 'Administra su residencial, viviendas, residentes, vigilantes y reportes',
    permissions: [
      PermissionCode.RESIDENTIALS_READ,
      PermissionCode.RESIDENTIALS_UPDATE,
      PermissionCode.USERS_CREATE,
      PermissionCode.USERS_READ,
      PermissionCode.USERS_UPDATE,
      PermissionCode.USERS_TOGGLE,
      PermissionCode.MEMBERSHIPS_MANAGE,
      PermissionCode.ROLES_READ,
      PermissionCode.PROPERTIES_CREATE,
      PermissionCode.PROPERTIES_READ,
      PermissionCode.PROPERTIES_UPDATE,
      PermissionCode.PROPERTIES_TOGGLE,
      PermissionCode.RESIDENTS_CREATE,
      PermissionCode.RESIDENTS_READ,
      PermissionCode.RESIDENTS_UPDATE,
      PermissionCode.RESIDENTS_DELETE,
      PermissionCode.AUTHORIZED_CONTACTS_CREATE,
      PermissionCode.AUTHORIZED_CONTACTS_READ,
      PermissionCode.AUTHORIZED_CONTACTS_UPDATE,
      PermissionCode.AUTHORIZED_CONTACTS_DELETE,
      PermissionCode.VEHICLES_CREATE,
      PermissionCode.VEHICLES_READ,
      PermissionCode.VEHICLES_UPDATE,
      PermissionCode.VEHICLES_DELETE,
      PermissionCode.VISITORS_CREATE,
      PermissionCode.VISITORS_READ,
      PermissionCode.VISITORS_UPDATE,
      PermissionCode.VISITORS_DELETE,
      PermissionCode.INVITATIONS_CREATE,
      PermissionCode.INVITATIONS_READ,
      PermissionCode.INVITATIONS_REVOKE,
      PermissionCode.INVITATIONS_VALIDATE,
      PermissionCode.ACCESS_READ,
      PermissionCode.ACCESS_EVENTS_READ,
      PermissionCode.ACCESS_EVENTS_READ_ALL,
      PermissionCode.ACCESS_POINTS_READ,
      PermissionCode.ACCESS_POINTS_CREATE,
      PermissionCode.ACCESS_POINTS_UPDATE,
      PermissionCode.ACCESS_POINTS_MANAGE,
      PermissionCode.ACCESS_DEVICES_READ,
      PermissionCode.ACCESS_DEVICES_CREATE,
      PermissionCode.ACCESS_DEVICES_UPDATE,
      PermissionCode.ACCESS_DEVICES_MANAGE,
      PermissionCode.NOTIFICATIONS_READ,
      PermissionCode.NOTIFICATIONS_UPDATE,
      PermissionCode.DASHBOARD_READ,
      PermissionCode.AUDIT_READ,
    ],
  },
  [RoleCode.RESIDENT]: {
    name: 'Residente',
    description: 'Consulta su vivienda, genera invitaciones QR, revisa visitas y registra vehículos',
    permissions: [
      PermissionCode.PROPERTIES_READ,
      PermissionCode.RESIDENTS_READ,
      PermissionCode.AUTHORIZED_CONTACTS_CREATE,
      PermissionCode.AUTHORIZED_CONTACTS_READ,
      PermissionCode.AUTHORIZED_CONTACTS_UPDATE,
      PermissionCode.AUTHORIZED_CONTACTS_DELETE,
      PermissionCode.VEHICLES_CREATE,
      PermissionCode.VEHICLES_READ,
      PermissionCode.VEHICLES_UPDATE,
      PermissionCode.VEHICLES_DELETE,
      PermissionCode.VISITORS_CREATE,
      PermissionCode.VISITORS_READ,
      PermissionCode.VISITORS_UPDATE,
      PermissionCode.INVITATIONS_CREATE,
      PermissionCode.INVITATIONS_READ,
      PermissionCode.INVITATIONS_REVOKE,
      PermissionCode.ACCESS_READ,
      PermissionCode.NOTIFICATIONS_READ,
      PermissionCode.NOTIFICATIONS_UPDATE,
      PermissionCode.RESIDENT_ACCESS_HISTORY_READ,
      PermissionCode.DASHBOARD_READ,
    ],
  },
  [RoleCode.GUARD]: {
    name: 'Vigilante',
    description: 'Escanea códigos QR, valida invitaciones y registra entradas y salidas',
    permissions: [
      PermissionCode.PROPERTIES_READ,
      PermissionCode.AUTHORIZED_CONTACTS_READ,
      PermissionCode.VEHICLES_READ,
      PermissionCode.VISITORS_READ,
      PermissionCode.INVITATIONS_READ,
      PermissionCode.INVITATIONS_VALIDATE,
      PermissionCode.ACCESS_READ,
      PermissionCode.ACCESS_REGISTER,
      PermissionCode.ACCESS_MANUAL,
      PermissionCode.ACCESS_EVENTS_CREATE,
      PermissionCode.ACCESS_EVENTS_READ,
      PermissionCode.ACCESS_EVENTS_MANUAL,
      PermissionCode.ACCESS_EVENTS_EXIT,
      PermissionCode.NOTIFICATIONS_READ,
      PermissionCode.NOTIFICATIONS_UPDATE,
      PermissionCode.DASHBOARD_READ,
    ],
  },
};

async function main() {
  console.log('Seeding SAC RBAC roles & permissions...');

  const permissionMap = new Map<string, string>();
  for (const def of PERMISSION_DEFINITIONS) {
    const perm = await prisma.permission.upsert({
      where: { code: def.code },
      update: {
        resource: def.resource,
        action: def.action,
        description: def.description,
      },
      create: def,
    });
    permissionMap.set(perm.code, perm.id);
  }

  for (const [roleCode, config] of Object.entries(ROLE_MATRIX)) {
    const existing = await prisma.role.findFirst({
      where: { code: roleCode, residentialId: null },
    });

    const role = existing
      ? await prisma.role.update({
          where: { id: existing.id },
          data: { name: config.name, description: config.description, isSystem: true },
        })
      : await prisma.role.create({
          data: {
            code: roleCode,
            name: config.name,
            description: config.description,
            isSystem: true,
            residentialId: null,
          },
        });

    for (const permCode of config.permissions) {
      const permissionId = permissionMap.get(permCode);
      if (!permissionId) continue;

      await prisma.rolePermission.upsert({
        where: {
          roleId_permissionId: {
            roleId: role.id,
            permissionId,
          },
        },
        update: {},
        create: {
          roleId: role.id,
          permissionId,
        },
      });
    }
  }

  // Bootstrap opcional del Superadmin solo si se definen variables explícitas
  const adminEmail = process.env.SEED_SUPERADMIN_EMAIL?.trim().toLowerCase();
  const adminPassword = process.env.SEED_SUPERADMIN_PASSWORD;

  if (adminEmail && adminPassword) {
    const firstName = process.env.SEED_SUPERADMIN_FIRST_NAME?.trim() || 'Super';
    const lastName = process.env.SEED_SUPERADMIN_LAST_NAME?.trim() || 'Admin';

    const existingUser = await prisma.user.findUnique({ where: { email: adminEmail } });
    if (!existingUser) {
      const passwordHash = await argon2.hash(adminPassword, {
        type: argon2.argon2id,
        memoryCost: 65536,
        timeCost: 3,
        parallelism: 1,
      });

      const user = await prisma.user.create({
        data: {
          email: adminEmail,
          passwordHash,
          firstName,
          lastName,
          isActive: true,
          platformAdmin: {
            create: {
              isActive: true,
              notes: 'Initial platform superadmin seeded via environment variables',
            },
          },
        },
      });

      console.log(`Initial SUPERADMIN created: ${user.email}`);
    } else {
      await prisma.platformAdmin.upsert({
        where: { userId: existingUser.id },
        update: { isActive: true },
        create: { userId: existingUser.id, isActive: true },
      });
      console.log(`Existing user ensured as SUPERADMIN: ${existingUser.email}`);
    }
  } else {
    console.log(
      'Skipping initial SUPERADMIN user creation (SEED_SUPERADMIN_EMAIL / SEED_SUPERADMIN_PASSWORD not set).',
    );
  }

  console.log('SAC RBAC seed completed.');
}

main()
  .catch((err) => {
    console.error('Seed failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
