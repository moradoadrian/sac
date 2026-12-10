<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import Button from 'primevue/button';
import Tag from 'primevue/tag';
import Message from 'primevue/message';
import {
  PermissionCode,
  type PushSubscriptionDto,
  type WebPushPublicConfigDto,
} from '@sac/shared-types';
import {
  getNotificationPermission,
  isWebPushSupported,
  pushService,
} from '@/services/push.service';
import { useAuthStore } from '@/stores/auth.store';
import { useNotifications } from '@/composables/useNotifications';
import { extractApiError } from '@/services/http';
import { formatDateTime } from '@/utils/formatters';

const auth = useAuthStore();
const notify = useNotifications();

const supported = ref(isWebPushSupported());
const permission = ref<NotificationPermission | 'unsupported'>(getNotificationPermission());
const loading = ref(false);
const toggling = ref(false);
const revokingId = ref<string | null>(null);
const error = ref('');

const config = ref<WebPushPublicConfigDto>({ enabled: false, vapidPublicKey: null });
const subscriptions = ref<PushSubscriptionDto[]>([]);
const deviceSubscribed = ref(false);

const canManage = computed(
  () =>
    Boolean(auth.activeResidentialId) && auth.hasPermission(PermissionCode.NOTIFICATIONS_UPDATE),
);

const statusBadge = computed(() => {
  if (!supported.value) return { label: 'No compatible', severity: 'secondary' as const };
  if (permission.value === 'denied') return { label: 'Permiso bloqueado', severity: 'danger' as const };
  if (deviceSubscribed.value) return { label: 'Activas en este dispositivo', severity: 'success' as const };
  return { label: 'Inactivas', severity: 'warn' as const };
});

async function refreshState() {
  supported.value = isWebPushSupported();
  permission.value = getNotificationPermission();
  error.value = '';

  if (!auth.hasPermission(PermissionCode.NOTIFICATIONS_READ)) return;

  loading.value = true;
  try {
    config.value = await pushService.getPublicConfig();
    if (auth.activeResidentialId) {
      subscriptions.value = await pushService.listSubscriptions();
    } else {
      subscriptions.value = [];
    }

    if (supported.value) {
      const browserSub = await pushService.getCurrentBrowserSubscription();
      deviceSubscribed.value = Boolean(browserSub && subscriptions.value.length > 0);
    } else {
      deviceSubscribed.value = false;
    }
  } catch (err) {
    error.value = extractApiError(err, 'No se pudo consultar el estado de notificaciones Push');
  } finally {
    loading.value = false;
  }
}

async function activatePush() {
  error.value = '';
  if (!config.value.enabled || !config.value.vapidPublicKey) {
    error.value =
      'El servidor aún no tiene configuradas las claves VAPID para habilitar notificaciones Web Push.';
    return;
  }

  toggling.value = true;
  try {
    await pushService.subscribeCurrentDevice(config.value.vapidPublicKey);
    permission.value = getNotificationPermission();
    notify.success('Notificaciones Push activadas correctamente en este dispositivo');
    await refreshState();
  } catch (err) {
    permission.value = getNotificationPermission();
    error.value = extractApiError(err, 'No se pudieron activar las notificaciones Push');
  } finally {
    toggling.value = false;
  }
}

async function deactivatePush() {
  error.value = '';
  toggling.value = true;
  try {
    await pushService.unsubscribeCurrentDevice();
    deviceSubscribed.value = false;
    notify.success('Notificaciones Push desactivadas en este dispositivo');
    await refreshState();
  } catch (err) {
    error.value = extractApiError(err, 'No se pudieron desactivar las notificaciones Push');
  } finally {
    toggling.value = false;
  }
}

async function revokeDevice(id: string) {
  revokingId.value = id;
  error.value = '';
  try {
    await pushService.revokeSubscription(id);
    notify.success('Dispositivo revocado correctamente');
    await refreshState();
  } catch (err) {
    error.value = extractApiError(err, 'No se pudo revocar la suscripción seleccionada');
  } finally {
    revokingId.value = null;
  }
}

watch(
  () => auth.activeResidentialId,
  () => {
    void refreshState();
  },
);

onMounted(() => {
  void refreshState();
});
</script>

<template>
  <section class="rounded-xl border border-slate-200 bg-white p-6">
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h3 class="text-base font-semibold text-slate-900">Notificaciones Push (PWA)</h3>
        <p class="mt-0.5 text-xs text-slate-500">
          Recibe alertas en este dispositivo cuando lleguen o salgan visitantes de tus viviendas,
          incluso cuando SAC esté en segundo plano o cerrado.
        </p>
      </div>
      <Tag :value="statusBadge.label" :severity="statusBadge.severity" />
    </div>

    <div class="mt-4 space-y-3">
      <Message v-if="!supported" severity="warn" :closable="false">
        Este navegador o contexto no admite Web Push / Service Workers (requiere HTTPS o localhost
        en un navegador moderno compatible).
      </Message>

      <Message v-else-if="permission === 'denied'" severity="error" :closable="false">
        Has bloqueado las notificaciones en la configuración de este navegador. Para activarlas,
        habilita los permisos de notificación para SAC en los ajustes del sitio y vuelve a intentar.
      </Message>

      <Message v-else-if="!loading && !config.enabled" severity="info" :closable="false">
        Las notificaciones Web Push requieren que el administrador configure las claves VAPID en el
        servidor. Mientras tanto seguirás recibiendo notificaciones en vivo dentro de la aplicación.
      </Message>

      <Message v-if="error" severity="error" :closable="false">{{ error }}</Message>

      <div
        v-if="supported && auth.activeResidentialId"
        class="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3"
      >
        <div class="text-xs text-slate-600">
          <p class="font-semibold text-slate-800">Activación voluntaria en este dispositivo</p>
          <p class="mt-0.5">
            Solo enviaremos alertas autorizadas asociadas a tus viviendas en
            <strong>{{ auth.activeResidentialName }}</strong>. Nunca solicitamos permisos sin tu
            confirmación.
          </p>
        </div>

        <div class="flex items-center gap-2">
          <Button
            v-if="!deviceSubscribed"
            label="Activar notificaciones Push"
            icon="pi pi-bell"
            size="small"
            :loading="toggling"
            :disabled="!canManage || permission === 'denied' || !config.enabled || loading"
            @click="activatePush"
          />
          <Button
            v-else
            label="Desactivar en este dispositivo"
            icon="pi pi-bell-slash"
            severity="danger"
            outlined
            size="small"
            :loading="toggling"
            :disabled="!canManage || loading"
            @click="deactivatePush"
          />
        </div>
      </div>

      <!-- Dispositivos registrados del usuario en el residencial activo -->
      <div v-if="subscriptions.length > 0" class="pt-2">
        <p class="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
          Dispositivos suscritos en este residencial ({{ subscriptions.length }})
        </p>
        <ul class="divide-y divide-slate-100 rounded-lg border border-slate-200">
          <li
            v-for="sub in subscriptions"
            :key="sub.id"
            class="flex items-center justify-between gap-2 px-3 py-2.5 text-xs"
          >
            <div class="min-w-0">
              <p class="truncate font-medium text-slate-900">
                {{ sub.endpointHost }}
              </p>
              <p class="truncate text-[11px] text-slate-500">
                Registrado: {{ formatDateTime(sub.createdAt) }}
                <span v-if="sub.lastUsedAt"> · Último envío: {{ formatDateTime(sub.lastUsedAt) }}</span>
              </p>
            </div>
            <Button
              v-if="canManage"
              icon="pi pi-trash"
              severity="danger"
              text
              rounded
              size="small"
              aria-label="Revocar dispositivo"
              :loading="revokingId === sub.id"
              @click="revokeDevice(sub.id)"
            />
          </li>
        </ul>
      </div>
    </div>
  </section>
</template>
