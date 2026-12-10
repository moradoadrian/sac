import { createRouter, createWebHistory, type RouteRecordRaw } from 'vue-router';
import { PermissionCode } from '@sac/shared-types';
import { useAuthStore } from '@/stores/auth.store';
import AdminLayout from '@/layouts/AdminLayout.vue';

declare module 'vue-router' {
  interface RouteMeta {
    requiresAuth?: boolean;
    guestOnly?: boolean;
    permission?: PermissionCode;
    breadcrumb?: string;
  }
}

const routes: RouteRecordRaw[] = [
  {
    path: '/login',
    name: 'login',
    component: () => import('@/modules/auth/LoginView.vue'),
    meta: { guestOnly: true },
  },
  {
    path: '/',
    component: AdminLayout,
    meta: { requiresAuth: true },
    children: [
      {
        path: '',
        name: 'dashboard',
        component: () => import('@/modules/dashboard/DashboardView.vue'),
        meta: {
          requiresAuth: true,
          permission: PermissionCode.DASHBOARD_READ,
          breadcrumb: 'Dashboard',
        },
      },
      {
        path: 'residentials',
        name: 'residentials',
        component: () => import('@/modules/residentials/ResidentialsView.vue'),
        meta: {
          requiresAuth: true,
          permission: PermissionCode.RESIDENTIALS_READ,
          breadcrumb: 'Residenciales',
        },
      },
      {
        path: 'users',
        name: 'users',
        component: () => import('@/modules/users/UsersView.vue'),
        meta: {
          requiresAuth: true,
          permission: PermissionCode.USERS_READ,
          breadcrumb: 'Usuarios',
        },
      },
      {
        path: 'properties',
        name: 'properties',
        component: () => import('@/modules/properties/PropertiesView.vue'),
        meta: {
          requiresAuth: true,
          permission: PermissionCode.PROPERTIES_READ,
          breadcrumb: 'Viviendas',
        },
      },
      {
        path: 'residents',
        name: 'residents',
        component: () => import('@/modules/residents/ResidentsView.vue'),
        meta: {
          requiresAuth: true,
          permission: PermissionCode.RESIDENTS_READ,
          breadcrumb: 'Residentes',
        },
      },
      {
        path: 'authorized-contacts',
        name: 'authorized-contacts',
        component: () => import('@/modules/authorized-contacts/AuthorizedContactsView.vue'),
        meta: {
          requiresAuth: true,
          permission: PermissionCode.AUTHORIZED_CONTACTS_READ,
          breadcrumb: 'Contactos autorizados',
        },
      },
      {
        path: 'vehicles',
        name: 'vehicles',
        component: () => import('@/modules/vehicles/VehiclesView.vue'),
        meta: {
          requiresAuth: true,
          permission: PermissionCode.VEHICLES_READ,
          breadcrumb: 'Vehículos',
        },
      },
      {
        path: 'visitors',
        name: 'visitors',
        component: () => import('@/modules/visitors/VisitorsView.vue'),
        meta: {
          requiresAuth: true,
          permission: PermissionCode.VISITORS_READ,
          breadcrumb: 'Visitantes',
        },
      },
      {
        path: 'invitations',
        name: 'invitations',
        component: () => import('@/modules/invitations/InvitationsView.vue'),
        meta: {
          requiresAuth: true,
          permission: PermissionCode.INVITATIONS_READ,
          breadcrumb: 'Invitaciones QR',
        },
      },
      {
        path: 'guard/access-control',
        name: 'guard-access-control',
        component: () => import('@/modules/guard/GuardAccessControlView.vue'),
        meta: {
          requiresAuth: true,
          permission: PermissionCode.ACCESS_EVENTS_CREATE,
          breadcrumb: 'Control de acceso (Caseta)',
        },
      },
      {
        path: 'access-control',
        name: 'access-control-admin',
        component: () => import('@/modules/access-control/AccessControlAdminView.vue'),
        meta: {
          requiresAuth: true,
          permission: PermissionCode.ACCESS_EVENTS_READ_ALL,
          breadcrumb: 'Bitácora de accesos',
        },
      },
      {
        path: 'access-control/configuration',
        name: 'access-control-configuration',
        component: () => import('@/modules/access-control/AccessControlConfigView.vue'),
        meta: {
          requiresAuth: true,
          permission: PermissionCode.ACCESS_POINTS_READ,
          breadcrumb: 'Puntos y dispositivos',
        },
      },
      {
        path: 'guard/validate',
        name: 'guard-validate',
        component: () => import('@/modules/guard/GuardValidateView.vue'),
        meta: {
          requiresAuth: true,
          permission: PermissionCode.INVITATIONS_VALIDATE,
          breadcrumb: 'Validación QR',
        },
      },
      {
        path: 'my-access-history',
        name: 'resident-access-history',
        component: () => import('@/modules/residents/ResidentAccessHistoryView.vue'),
        meta: {
          requiresAuth: true,
          permission: PermissionCode.RESIDENT_ACCESS_HISTORY_READ,
          breadcrumb: 'Mis accesos',
        },
      },
      {
        path: 'notifications',
        name: 'notifications',
        component: () => import('@/modules/notifications/NotificationsView.vue'),
        meta: {
          requiresAuth: true,
          permission: PermissionCode.NOTIFICATIONS_READ,
          breadcrumb: 'Notificaciones',
        },
      },
      {
        path: 'profile',
        name: 'profile',
        component: () => import('@/modules/profile/ProfileView.vue'),
        meta: {
          requiresAuth: true,
          breadcrumb: 'Mi perfil',
        },
      },
    ],
  },
  {
    path: '/403',
    name: 'forbidden',
    component: () => import('@/modules/errors/ForbiddenView.vue'),
  },
  {
    path: '/:pathMatch(.*)*',
    name: 'not-found',
    component: () => import('@/modules/errors/NotFoundView.vue'),
  },
];

export const router = createRouter({
  history: createWebHistory(),
  routes,
});

router.beforeEach(async (to) => {
  const auth = useAuthStore();

  if (!auth.initialized) {
    await auth.fetchMe();
  }

  if (to.meta.guestOnly && auth.isAuthenticated) {
    return { name: 'dashboard' };
  }

  if (to.meta.requiresAuth && !auth.isAuthenticated) {
    return { name: 'login', query: { redirect: to.fullPath } };
  }

  if (to.meta.permission && !auth.hasPermission(to.meta.permission)) {
    return { name: 'forbidden' };
  }

  return true;
});
