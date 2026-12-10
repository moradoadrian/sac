<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import Select from 'primevue/select';
import Button from 'primevue/button';
import Menu from 'primevue/menu';
import Popover from 'primevue/popover';
import Tag from 'primevue/tag';
import {
  PermissionCode,
  type NotificationDto,
  type RealtimeNotificationsReadPayload,
} from '@sac/shared-types';
import { useAuthStore } from '@/stores/auth.store';
import { useNotificationsStore } from '@/stores/notifications.store';
import { realtimeService } from '@/services/realtime.service';
import { pushService } from '@/services/push.service';
import { useNotifications } from '@/composables/useNotifications';
import { formatRelativeTime, ROLE_LABELS } from '@/utils/formatters';
import SacLogo from '@/components/SacLogo.vue';

const route = useRoute();
const router = useRouter();
const auth = useAuthStore();
const notificationsStore = useNotificationsStore();
const notify = useNotifications();

const mobileMenuOpen = ref(false);
const userMenuRef = ref();
const notificationsRef = ref();

interface NavItem {
  label: string;
  to: string;
  icon: string;
  permission?: PermissionCode;
}

const navItems = computed<NavItem[]>(() => {
  const items: NavItem[] = [
    { label: 'Dashboard', to: '/', icon: 'pi pi-th-large', permission: PermissionCode.DASHBOARD_READ },
    {
      label: 'Residenciales',
      to: '/residentials',
      icon: 'pi pi-building',
      permission: PermissionCode.RESIDENTIALS_READ,
    },
    { label: 'Usuarios', to: '/users', icon: 'pi pi-users', permission: PermissionCode.USERS_READ },
    {
      label: 'Viviendas',
      to: '/properties',
      icon: 'pi pi-home',
      permission: PermissionCode.PROPERTIES_READ,
    },
    {
      label: 'Residentes',
      to: '/residents',
      icon: 'pi pi-id-card',
      permission: PermissionCode.RESIDENTS_READ,
    },
    {
      label: 'Contactos autorizados',
      to: '/authorized-contacts',
      icon: 'pi pi-address-book',
      permission: PermissionCode.AUTHORIZED_CONTACTS_READ,
    },
    {
      label: 'Vehículos',
      to: '/vehicles',
      icon: 'pi pi-car',
      permission: PermissionCode.VEHICLES_READ,
    },
    {
      label: 'Visitantes',
      to: '/visitors',
      icon: 'pi pi-user-edit',
      permission: PermissionCode.VISITORS_READ,
    },
    {
      label: 'Invitaciones QR',
      to: '/invitations',
      icon: 'pi pi-qrcode',
      permission: PermissionCode.INVITATIONS_READ,
    },
    {
      label: 'Control de acceso (Caseta)',
      to: '/guard/access-control',
      icon: 'pi pi-shield',
      permission: PermissionCode.ACCESS_EVENTS_CREATE,
    },
    {
      label: 'Bitácora de accesos',
      to: '/access-control',
      icon: 'pi pi-list-check',
      permission: PermissionCode.ACCESS_EVENTS_READ_ALL,
    },
    {
      label: 'Puntos y dispositivos',
      to: '/access-control/configuration',
      icon: 'pi pi-cog',
      permission: PermissionCode.ACCESS_POINTS_READ,
    },
    {
      label: 'Validar QR (Solo consulta)',
      to: '/guard/validate',
      icon: 'pi pi-verified',
      permission: PermissionCode.INVITATIONS_VALIDATE,
    },
    {
      label: 'Mis accesos',
      to: '/my-access-history',
      icon: 'pi pi-history',
      permission: PermissionCode.RESIDENT_ACCESS_HISTORY_READ,
    },
    {
      label: 'Notificaciones',
      to: '/notifications',
      icon: 'pi pi-bell',
      permission: PermissionCode.NOTIFICATIONS_READ,
    },
    { label: 'Mi perfil', to: '/profile', icon: 'pi pi-user' },
  ];

  return items.filter((item) => !item.permission || auth.hasPermission(item.permission));
});

const breadcrumbs = computed(() => {
  const label = (route.meta.breadcrumb as string) || 'Panel';
  if (route.path === '/') {
    return [{ label: 'SAC' }, { label: 'Dashboard' }];
  }
  return [{ label: 'SAC', to: '/' }, { label }];
});

const showResidentialSelector = computed(
  () => auth.availableResidentials.length > 1 || auth.isPlatformAdmin,
);

const selectedResidentialId = computed({
  get: () => auth.activeResidentialId,
  set: async (newId: string | null) => {
    if (!newId || newId === auth.activeResidentialId) return;
    try {
      await auth.switchResidential(newId);
      notify.success('Contexto de residencial actualizado');
      // Forzar recarga limpia de vistas dependientes del tenant
      router.replace({ path: route.path, query: { ...route.query, _t: Date.now().toString() } });
    } catch (err) {
      notify.error(err, 'No se pudo cambiar de residencial');
    }
  },
});

const userMenuItems = computed(() => [
  {
    label: 'Mi perfil',
    icon: 'pi pi-user',
    command: () => router.push('/profile'),
  },
  { separator: true },
  {
    label: 'Cerrar sesión',
    icon: 'pi pi-sign-out',
    command: handleLogout,
  },
]);

function toggleUserMenu(event: Event) {
  userMenuRef.value?.toggle(event);
}

function toggleNotifications(event: Event) {
  notificationsRef.value?.toggle(event);
  if (auth.activeResidentialId && auth.hasPermission(PermissionCode.NOTIFICATIONS_READ)) {
    void notificationsStore.fetchRecent(8);
  }
}

async function handleNotificationClick(item: NotificationDto) {
  try {
    if (!item.isRead && auth.hasPermission(PermissionCode.NOTIFICATIONS_UPDATE)) {
      await notificationsStore.markAsRead(item.id);
    }
  } catch {
    // No bloquear navegación
  }
  notificationsRef.value?.hide();
  if (item.accessEventId && auth.hasPermission(PermissionCode.RESIDENT_ACCESS_HISTORY_READ)) {
    await router.push({
      path: '/my-access-history',
      query: item.propertyId ? { propertyId: item.propertyId } : undefined,
    });
  } else {
    await router.push('/notifications');
  }
}

async function handleMarkAllReadFromPopover() {
  try {
    await notificationsStore.markAllAsRead();
  } catch (err) {
    notify.error(err, 'No se pudieron marcar las notificaciones');
  }
}

async function handleLogout() {
  realtimeService.disconnect();
  notificationsStore.reset();
  try {
    await pushService.unsubscribeCurrentDevice();
  } catch {
    // Limpieza best-effort de suscripción Push del dispositivo
  }
  await auth.logout();
  await router.push('/login');
}

function isActiveRoute(path: string): boolean {
  if (path === '/' || path === '/access-control') return route.path === path;
  return route.path.startsWith(path);
}

let offCreated: (() => void) | null = null;
let offRead: (() => void) | null = null;

function initRealtimeAndNotifications() {
  if (!auth.isAuthenticated) return;
  realtimeService.reconnect();
  if (auth.activeResidentialId && auth.hasPermission(PermissionCode.NOTIFICATIONS_READ)) {
    void notificationsStore.fetchRecent(8);
  } else {
    notificationsStore.reset();
  }
}

watch(
  () => auth.activeResidentialId,
  () => {
    initRealtimeAndNotifications();
  },
);

onMounted(() => {
  initRealtimeAndNotifications();
  offCreated = realtimeService.on<NotificationDto>('notifications.created', (notification) => {
    notificationsStore.applyRealtimeCreated(notification);
    notify.info(`${notification.title}: ${notification.message}`);
  });
  offRead = realtimeService.on<RealtimeNotificationsReadPayload>('notifications.read', (payload) => {
    notificationsStore.applyRealtimeRead(payload);
  });
});

onBeforeUnmount(() => {
  offCreated?.();
  offRead?.();
  realtimeService.disconnect();
});
</script>

<template>
  <div class="flex min-h-screen bg-slate-50 text-slate-900">
    <!-- Mobile backdrop -->
    <div
      v-if="mobileMenuOpen"
      class="fixed inset-0 z-30 bg-slate-950/50 lg:hidden"
      @click="mobileMenuOpen = false"
    />

    <!-- Sidebar -->
    <aside
      class="fixed inset-y-0 left-0 z-40 flex w-64 flex-col bg-slate-900 text-slate-200 transition-transform duration-200 lg:static lg:translate-x-0"
      :class="mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'"
    >
      <div class="flex h-16 items-center justify-between border-b border-slate-800 px-5">
        <SacLogo dark />
        <button
          type="button"
          class="rounded-md p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white lg:hidden"
          aria-label="Cerrar menú"
          @click="mobileMenuOpen = false"
        >
          <i class="pi pi-times text-sm" />
        </button>
      </div>

      <!-- Active tenant badge -->
      <div class="border-b border-slate-800 px-4 py-3.5">
        <p class="text-[11px] font-medium uppercase tracking-wider text-slate-400">
          Contexto activo
        </p>
        <p class="mt-1 truncate text-sm font-medium text-white">
          {{ auth.activeResidentialName }}
        </p>
        <div class="mt-2 flex flex-wrap gap-1">
          <Tag
            v-for="role in auth.user?.activeRoles ?? []"
            :key="role"
            :value="ROLE_LABELS[role] ?? role"
            severity="info"
            class="!text-[11px] !py-0.5 !px-2 !bg-slate-800 !text-blue-300 !border !border-slate-700"
          />
        </div>
      </div>

      <!-- Navigation -->
      <nav class="flex-1 space-y-1 overflow-y-auto px-3 py-4">
        <RouterLink
          v-for="item in navItems"
          :key="item.to"
          :to="item.to"
          class="flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors"
          :class="
            isActiveRoute(item.to)
              ? 'bg-blue-600 text-white'
              : 'text-slate-300 hover:bg-slate-800 hover:text-white'
          "
          @click="mobileMenuOpen = false"
        >
          <i :class="[item.icon, 'text-sm']" />
          <span>{{ item.label }}</span>
        </RouterLink>
      </nav>

      <!-- Footer version -->
      <div class="border-t border-slate-800 px-5 py-3 text-xs text-slate-400">
        <p class="font-medium text-slate-300">SAC Plataforma SaaS</p>
        <p class="mt-0.5 text-[11px] text-slate-500">Fase 1 · Multi-tenant RBAC</p>
      </div>
    </aside>

    <!-- Main area -->
    <div class="flex min-w-0 flex-1 flex-col">
      <!-- Top Header -->
      <header
        class="sticky top-0 z-20 flex h-16 items-center justify-between gap-4 border-b border-slate-200 bg-white px-4 sm:px-6"
      >
        <div class="flex items-center gap-3 min-w-0">
          <button
            type="button"
            class="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100 lg:hidden"
            aria-label="Abrir navegación"
            @click="mobileMenuOpen = true"
          >
            <i class="pi pi-bars text-sm" />
          </button>

          <!-- Breadcrumbs -->
          <nav aria-label="Breadcrumb" class="flex items-center gap-2 text-sm min-w-0">
            <template v-for="(crumb, idx) in breadcrumbs" :key="idx">
              <span v-if="idx > 0" class="text-slate-300">/</span>
              <RouterLink
                v-if="crumb.to"
                :to="crumb.to"
                class="font-medium text-slate-500 hover:text-slate-900"
              >
                {{ crumb.label }}
              </RouterLink>
              <span v-else class="truncate font-semibold text-slate-900">
                {{ crumb.label }}
              </span>
            </template>
          </nav>
        </div>

        <div class="flex items-center gap-2.5 sm:gap-3">
          <!-- Residential selector -->
          <div v-if="showResidentialSelector" class="hidden sm:block w-60">
            <Select
              v-model="selectedResidentialId"
              :options="auth.availableResidentials"
              option-label="name"
              option-value="id"
              placeholder="Seleccionar residencial"
              class="w-full !text-sm"
              size="small"
            />
          </div>

          <!-- Notifications -->
          <div class="relative">
            <Button
              icon="pi pi-bell"
              severity="secondary"
              text
              rounded
              aria-label="Notificaciones"
              @click="toggleNotifications"
            />
            <span
              v-if="notificationsStore.unreadCount > 0"
              class="pointer-events-none absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-600 px-1 text-[10px] font-bold text-white"
            >
              {{ notificationsStore.unreadCount > 99 ? '99+' : notificationsStore.unreadCount }}
            </span>
          </div>
          <Popover ref="notificationsRef">
            <div class="w-80 p-1">
              <div class="flex items-center justify-between border-b border-slate-100 pb-2">
                <div class="flex items-center gap-2">
                  <span class="text-sm font-semibold text-slate-900">Notificaciones</span>
                  <span
                    class="h-2 w-2 rounded-full"
                    :class="
                      realtimeService.status.value === 'connected'
                        ? 'bg-emerald-500'
                        : 'bg-amber-400'
                    "
                    :title="
                      realtimeService.status.value === 'connected'
                        ? 'Conectado en tiempo real'
                        : 'Reconectando...'
                    "
                  />
                </div>
                <button
                  v-if="
                    notificationsStore.unreadCount > 0 &&
                    auth.hasPermission(PermissionCode.NOTIFICATIONS_UPDATE)
                  "
                  type="button"
                  class="text-[11px] font-medium text-blue-600 hover:text-blue-800"
                  @click="handleMarkAllReadFromPopover"
                >
                  Marcar todas
                </button>
              </div>

              <div v-if="notificationsStore.loading" class="py-5 text-center text-xs text-slate-400">
                Cargando alertas...
              </div>
              <p
                v-else-if="notificationsStore.recentItems.length === 0"
                class="py-6 text-center text-xs text-slate-500"
              >
                No hay alertas recientes en este residencial.
              </p>
              <ul v-else class="max-h-72 divide-y divide-slate-100 overflow-y-auto">
                <li
                  v-for="item in notificationsStore.recentItems.slice(0, 6)"
                  :key="item.id"
                >
                  <button
                    type="button"
                    class="flex w-full items-start gap-2.5 px-2 py-2.5 text-left transition-colors hover:bg-slate-50"
                    :class="item.isRead ? 'opacity-75' : 'bg-blue-50/40'"
                    @click="handleNotificationClick(item)"
                  >
                    <span
                      class="mt-1.5 h-2 w-2 shrink-0 rounded-full"
                      :class="item.isRead ? 'bg-slate-300' : 'bg-blue-600'"
                    />
                    <div class="min-w-0 flex-1">
                      <p class="truncate text-xs font-semibold text-slate-900">{{ item.title }}</p>
                      <p class="mt-0.5 line-clamp-2 text-[11px] text-slate-600">
                        {{ item.message }}
                      </p>
                      <p class="mt-1 text-[10px] text-slate-400">
                        {{ formatRelativeTime(item.createdAt) }}
                      </p>
                    </div>
                  </button>
                </li>
              </ul>

              <div class="mt-1 border-t border-slate-100 pt-2 text-center">
                <RouterLink
                  to="/notifications"
                  class="text-xs font-medium text-blue-600 hover:text-blue-800"
                  @click="notificationsRef?.hide()"
                >
                  Ver todas las notificaciones
                </RouterLink>
              </div>
            </div>
          </Popover>

          <!-- Profile button -->
          <button
            type="button"
            class="flex items-center gap-2.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-left hover:bg-slate-50"
            @click="toggleUserMenu"
          >
            <span
              class="flex h-7 w-7 items-center justify-center rounded-md bg-slate-900 text-xs font-semibold text-white"
            >
              {{ auth.initials }}
            </span>
            <div class="hidden md:block leading-tight">
              <p class="max-w-36 truncate text-xs font-semibold text-slate-900">
                {{ auth.fullName }}
              </p>
              <p class="max-w-36 truncate text-[11px] text-slate-500">
                {{ auth.user?.email }}
              </p>
            </div>
            <i class="pi pi-chevron-down text-[10px] text-slate-400" />
          </button>
          <Menu ref="userMenuRef" :model="userMenuItems" popup />
        </div>
      </header>

      <!-- Mobile residential selector -->
      <div
        v-if="showResidentialSelector"
        class="border-b border-slate-200 bg-white px-4 py-2.5 sm:hidden"
      >
        <Select
          v-model="selectedResidentialId"
          :options="auth.availableResidentials"
          option-label="name"
          option-value="id"
          placeholder="Seleccionar residencial"
          class="w-full"
          size="small"
        />
      </div>

      <!-- Content -->
      <main class="flex-1 p-4 sm:p-6 lg:p-8">
        <div class="mx-auto max-w-7xl">
          <RouterView :key="route.fullPath" />
        </div>
      </main>
    </div>
  </div>
</template>
