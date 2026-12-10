<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import Button from 'primevue/button';
import Select from 'primevue/select';
import DataTable, { type DataTablePageEvent } from 'primevue/datatable';
import Column from 'primevue/column';
import Tag from 'primevue/tag';
import Message from 'primevue/message';
import {
  NotificationType,
  PermissionCode,
  type NotificationDto,
} from '@sac/shared-types';
import { notificationsService } from '@/services/notifications.service';
import { realtimeService } from '@/services/realtime.service';
import { useNotificationsStore } from '@/stores/notifications.store';
import { useAuthStore } from '@/stores/auth.store';
import { useNotifications } from '@/composables/useNotifications';
import { extractApiError } from '@/services/http';
import { NOTIFICATION_TYPE_META, formatDateTime, formatRelativeTime } from '@/utils/formatters';
import PageHeader from '@/components/PageHeader.vue';
import EmptyState from '@/components/EmptyState.vue';

const router = useRouter();
const auth = useAuthStore();
const notificationsStore = useNotificationsStore();
const notify = useNotifications();

const loading = ref(false);
const error = ref('');
const items = ref<NotificationDto[]>([]);
const total = ref(0);
const page = ref(1);
const limit = ref(20);
const markingAll = ref(false);

const filters = reactive({
  unreadOnly: false,
  type: null as NotificationType | null,
});

const readFilterOptions = [
  { label: 'Todas', value: false },
  { label: 'Solo no leídas', value: true },
];

const typeFilterOptions = [
  { label: 'Todos los tipos', value: null },
  ...Object.values(NotificationType).map((value) => ({
    label: NOTIFICATION_TYPE_META[value].label,
    value,
  })),
];

const canUpdate = computed(() => auth.hasPermission(PermissionCode.NOTIFICATIONS_UPDATE));

const connectionBadge = computed(() => {
  switch (realtimeService.status.value) {
    case 'connected':
      return { label: 'Tiempo real conectado', severity: 'success' as const };
    case 'reconnecting':
    case 'connecting':
      return { label: 'Reconectando...', severity: 'warn' as const };
    default:
      return { label: 'Desconectado', severity: 'secondary' as const };
  }
});

let offCreated: (() => void) | null = null;
let offRead: (() => void) | null = null;

async function loadNotifications() {
  if (!auth.activeResidentialId) return;
  loading.value = true;
  error.value = '';
  try {
    const res = await notificationsService.list({
      page: page.value,
      limit: limit.value,
      unreadOnly: filters.unreadOnly || undefined,
      type: filters.type ?? undefined,
    });
    items.value = res.items;
    total.value = res.total;
    notificationsStore.unreadCount = res.unreadCount;
  } catch (err) {
    error.value = extractApiError(err, 'No se pudieron cargar las notificaciones');
  } finally {
    loading.value = false;
  }
}

async function handleMarkAsRead(item: NotificationDto) {
  if (item.isRead || !canUpdate.value) return;
  try {
    await notificationsStore.markAsRead(item.id);
    const local = items.value.find((n) => n.id === item.id);
    if (local) {
      local.isRead = true;
      local.readAt = new Date().toISOString();
    }
    if (filters.unreadOnly) {
      await loadNotifications();
    }
  } catch (err) {
    notify.error(err, 'No se pudo marcar la notificación como leída');
  }
}

async function handleMarkAllAsRead() {
  markingAll.value = true;
  try {
    await notificationsStore.markAllAsRead();
    notify.success('Todas las notificaciones fueron marcadas como leídas');
    await loadNotifications();
  } catch (err) {
    notify.error(err, 'No se pudieron actualizar las notificaciones');
  } finally {
    markingAll.value = false;
  }
}

async function openRelatedResource(item: NotificationDto) {
  if (!item.isRead && canUpdate.value) {
    await handleMarkAsRead(item);
  }
  if (item.accessEventId) {
    if (auth.hasPermission(PermissionCode.RESIDENT_ACCESS_HISTORY_READ)) {
      await router.push({
        path: '/my-access-history',
        query: item.propertyId ? { propertyId: item.propertyId } : undefined,
      });
    } else if (auth.hasPermission(PermissionCode.ACCESS_EVENTS_READ_ALL)) {
      await router.push('/access-control');
    } else if (auth.hasPermission(PermissionCode.ACCESS_EVENTS_CREATE)) {
      await router.push('/guard/access-control');
    }
  }
}

function canNavigateToRelated(item: NotificationDto): boolean {
  if (!item.accessEventId) return false;
  return (
    auth.hasPermission(PermissionCode.RESIDENT_ACCESS_HISTORY_READ) ||
    auth.hasPermission(PermissionCode.ACCESS_EVENTS_READ_ALL) ||
    auth.hasPermission(PermissionCode.ACCESS_EVENTS_CREATE)
  );
}

function onPage(ev: DataTablePageEvent) {
  page.value = ev.page + 1;
  limit.value = ev.rows;
  void loadNotifications();
}

watch(
  () => auth.activeResidentialId,
  () => {
    page.value = 1;
    void loadNotifications();
  },
);

onMounted(() => {
  void loadNotifications();
  offCreated = realtimeService.on<NotificationDto>('notifications.created', () => {
    if (page.value === 1) {
      void loadNotifications();
    }
  });
  offRead = realtimeService.on('notifications.read', () => {
    void loadNotifications();
  });
});

onBeforeUnmount(() => {
  offCreated?.();
  offRead?.();
});
</script>

<template>
  <div class="space-y-6">
    <PageHeader
      title="Centro de notificaciones"
      subtitle="Alertas persistentes y en tiempo real de llegadas y salidas asociadas a tus viviendas."
    >
      <template #actions>
        <div class="flex flex-wrap items-center gap-2">
          <Tag :value="connectionBadge.label" :severity="connectionBadge.severity" />
          <Button
            v-if="realtimeService.status.value === 'disconnected'"
            label="Reconectar"
            icon="pi pi-bolt"
            severity="secondary"
            outlined
            size="small"
            @click="realtimeService.reconnect()"
          />
          <Button
            v-if="canUpdate && notificationsStore.unreadCount > 0"
            label="Marcar todas como leídas"
            icon="pi pi-check-square"
            size="small"
            :loading="markingAll"
            @click="handleMarkAllAsRead"
          />
          <Button
            label="Actualizar"
            icon="pi pi-refresh"
            severity="secondary"
            outlined
            size="small"
            :loading="loading"
            @click="loadNotifications"
          />
        </div>
      </template>
    </PageHeader>

    <EmptyState
      v-if="!auth.activeResidentialId"
      icon="pi pi-bell"
      title="Seleccione un residencial activo"
      description="Las notificaciones están aisladas por residencial."
    />

    <div v-else class="space-y-4 rounded-xl border border-slate-200 bg-white p-5">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div class="flex flex-wrap gap-2">
          <Select
            v-model="filters.unreadOnly"
            :options="readFilterOptions"
            option-label="label"
            option-value="value"
            class="w-44"
            @change="
              page = 1;
              loadNotifications();
            "
          />
          <Select
            v-model="filters.type"
            :options="typeFilterOptions"
            option-label="label"
            option-value="value"
            class="w-56"
            @change="
              page = 1;
              loadNotifications();
            "
          />
        </div>
        <span class="text-xs font-medium text-slate-500">
          No leídas: <strong class="text-slate-900">{{ notificationsStore.unreadCount }}</strong>
        </span>
      </div>

      <Message v-if="error" severity="error" :closable="false">{{ error }}</Message>

      <DataTable
        :value="items"
        :loading="loading"
        lazy
        paginator
        :rows="limit"
        :total-records="total"
        responsive-layout="scroll"
        @page="onPage"
      >
        <template #empty>
          <div class="py-10 text-center text-sm text-slate-500">
            No tienes notificaciones registradas con los filtros seleccionados.
          </div>
        </template>
        <Column header="Estado" style="width: 7rem">
          <template #body="{ data }">
            <Tag
              :value="data.isRead ? 'Leída' : 'Nueva'"
              :severity="data.isRead ? 'secondary' : 'info'"
            />
          </template>
        </Column>
        <Column header="Tipo" style="width: 12rem">
          <template #body="{ data }">
            <Tag
              :value="NOTIFICATION_TYPE_META[data.type as NotificationType]?.label ?? data.type"
              :severity="
                NOTIFICATION_TYPE_META[data.type as NotificationType]?.severity ?? 'secondary'
              "
            />
          </template>
        </Column>
        <Column header="Mensaje">
          <template #body="{ data }">
            <p class="text-sm font-semibold text-slate-900">{{ data.title }}</p>
            <p class="mt-0.5 text-xs text-slate-600">{{ data.message }}</p>
          </template>
        </Column>
        <Column header="Vivienda" style="width: 9rem">
          <template #body="{ data }">
            <span class="text-xs font-medium text-slate-700">
              {{ data.property?.identifier ?? '—' }}
            </span>
          </template>
        </Column>
        <Column header="Fecha" style="width: 11rem">
          <template #body="{ data }">
            <p class="text-xs text-slate-700">{{ formatDateTime(data.createdAt) }}</p>
            <p class="text-[11px] text-slate-400">{{ formatRelativeTime(data.createdAt) }}</p>
          </template>
        </Column>
        <Column header="Acciones" style="width: 10rem">
          <template #body="{ data }">
            <div class="flex items-center gap-1">
              <Button
                v-if="!data.isRead && canUpdate"
                icon="pi pi-check"
                severity="success"
                text
                rounded
                aria-label="Marcar como leída"
                @click="handleMarkAsRead(data)"
              />
              <Button
                v-if="canNavigateToRelated(data)"
                icon="pi pi-external-link"
                severity="secondary"
                text
                rounded
                aria-label="Ir al detalle relacionado"
                @click="openRelatedResource(data)"
              />
            </div>
          </template>
        </Column>
      </DataTable>
    </div>
  </div>
</template>
