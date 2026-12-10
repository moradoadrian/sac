<script setup lang="ts">
import { onMounted, ref } from 'vue';
import Button from 'primevue/button';
import Skeleton from 'primevue/skeleton';
import Tag from 'primevue/tag';
import type { DashboardMetrics } from '@sac/shared-types';
import { dashboardService } from '@/services/dashboard.service';
import { useAuthStore } from '@/stores/auth.store';
import { useNotifications } from '@/composables/useNotifications';
import { formatDateTime, formatRelativeTime } from '@/utils/formatters';
import PageHeader from '@/components/PageHeader.vue';
import StatCard from '@/components/StatCard.vue';

const auth = useAuthStore();
const notify = useNotifications();

const loading = ref(true);
const metrics = ref<DashboardMetrics | null>(null);

async function loadMetrics() {
  loading.value = true;
  try {
    metrics.value = await dashboardService.getSummary();
  } catch (err) {
    notify.error(err, 'No se pudieron cargar las métricas del dashboard');
  } finally {
    loading.value = false;
  }
}

onMounted(loadMetrics);
</script>

<template>
  <div>
    <PageHeader
      title="Panel de control"
      :subtitle="`Resumen operativo en tiempo real · ${auth.activeResidentialName}`"
    >
      <template #actions>
        <Button
          label="Actualizar"
          icon="pi pi-refresh"
          severity="secondary"
          outlined
          size="small"
          :loading="loading"
          @click="loadMetrics"
        />
      </template>
    </PageHeader>

    <!-- KPI Grid -->
    <div v-if="loading" class="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
      <Skeleton v-for="i in 6" :key="i" height="7.5rem" border-radius="0.75rem" />
    </div>

    <div v-else-if="metrics" class="space-y-6">
      <div class="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <StatCard
          v-if="metrics.totalResidentials !== undefined"
          label="Residenciales activos"
          :value="metrics.totalResidentials"
          subtext="Tenants activos en la plataforma"
          icon="pi pi-building"
          accent="navy"
        />
        <StatCard
          label="Total de viviendas"
          :value="metrics.totalProperties"
          subtext="Unidades activas registradas"
          icon="pi pi-home"
          accent="blue"
        />
        <StatCard
          label="Residentes registrados"
          :value="metrics.registeredResidents"
          subtext="Asociaciones activas a viviendas"
          icon="pi pi-users"
          accent="navy"
        />
        <StatCard
          label="Invitaciones activas"
          :value="metrics.activeInvitations"
          subtext="Vigentes y disponibles para acceso"
          icon="pi pi-qrcode"
          accent="blue"
        />
        <StatCard
          label="Visitas del día"
          :value="metrics.todayVisits"
          subtext="Ingresos registrados hoy"
          icon="pi pi-calendar"
          accent="amber"
        />
        <StatCard
          label="Entradas registradas"
          :value="metrics.registeredEntries"
          subtext="Histórico de accesos de entrada"
          icon="pi pi-sign-in"
          accent="green"
        />
        <StatCard
          label="Salidas registradas"
          :value="metrics.registeredExits"
          subtext="Histórico de registros de salida"
          icon="pi pi-sign-out"
          accent="slate"
        />
      </div>

      <!-- Recent Activity -->
      <section class="rounded-xl border border-slate-200 bg-white">
        <div
          class="flex items-center justify-between border-b border-slate-100 px-5 py-4"
        >
          <div>
            <h2 class="text-base font-semibold text-slate-900">Actividad reciente</h2>
            <p class="text-xs text-slate-500">
              Últimos eventos auditados del contexto seleccionado
            </p>
          </div>
          <Tag
            :value="metrics.scope === 'platform' ? 'Alcance global' : 'Alcance residencial'"
            severity="secondary"
          />
        </div>

        <div v-if="metrics.recentActivity.length === 0" class="px-5 py-10 text-center">
          <p class="text-sm text-slate-500">Aún no hay actividad registrada.</p>
        </div>

        <ul v-else class="divide-y divide-slate-100">
          <li
            v-for="item in metrics.recentActivity"
            :key="item.id"
            class="flex flex-col gap-1 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between"
          >
            <div class="flex items-start gap-3">
              <span
                class="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-600"
              >
                <i class="pi pi-history text-xs" />
              </span>
              <div>
                <p class="text-sm font-medium text-slate-900">{{ item.description }}</p>
                <p class="text-xs text-slate-500">
                  {{ item.actorName }} · <span class="font-mono">{{ item.entityType }}</span>
                </p>
              </div>
            </div>
            <div class="pl-11 sm:pl-0 sm:text-right">
              <p class="text-xs font-medium text-slate-700">
                {{ formatRelativeTime(item.createdAt) }}
              </p>
              <p class="text-[11px] text-slate-400">
                {{ formatDateTime(item.createdAt) }}
              </p>
            </div>
          </li>
        </ul>
      </section>
    </div>
  </div>
</template>
