<script setup lang="ts">
import { onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import Button from 'primevue/button';
import InputText from 'primevue/inputtext';
import Select from 'primevue/select';
import DataTable, { type DataTablePageEvent } from 'primevue/datatable';
import Column from 'primevue/column';
import Tag from 'primevue/tag';
import Message from 'primevue/message';
import {
  AccessDirection,
  AccessEventResult,
  AccessMethod,
  type AccessEventDto,
  type PropertyDto,
} from '@sac/shared-types';
import { accessControlService } from '@/services/access-control.service';
import { propertiesService } from '@/services/properties.service';
import { realtimeService } from '@/services/realtime.service';
import { useAuthStore } from '@/stores/auth.store';
import { extractApiError } from '@/services/http';
import {
  ACCESS_DIRECTION_LABELS,
  ACCESS_METHOD_LABELS,
  ACCESS_RESULT_META,
  formatDateTime,
} from '@/utils/formatters';
import PageHeader from '@/components/PageHeader.vue';
import EmptyState from '@/components/EmptyState.vue';

const route = useRoute();
const auth = useAuthStore();

const loading = ref(false);
const error = ref('');
const events = ref<AccessEventDto[]>([]);
const total = ref(0);
const page = ref(1);
const limit = ref(20);
const myProperties = ref<PropertyDto[]>([]);

const filters = reactive({
  search: '',
  propertyId: (typeof route.query.propertyId === 'string' ? route.query.propertyId : null) as
    | string
    | null,
  direction: null as AccessDirection | null,
  method: null as AccessMethod | null,
  dateFrom: '',
  dateTo: '',
});

const directionOptions = [
  { label: 'Entradas y salidas', value: null },
  { label: ACCESS_DIRECTION_LABELS[AccessDirection.ENTRY], value: AccessDirection.ENTRY },
  { label: ACCESS_DIRECTION_LABELS[AccessDirection.EXIT], value: AccessDirection.EXIT },
];

const methodOptions = [
  { label: 'Todos los métodos', value: null },
  { label: ACCESS_METHOD_LABELS[AccessMethod.QR], value: AccessMethod.QR },
  { label: ACCESS_METHOD_LABELS[AccessMethod.MANUAL], value: AccessMethod.MANUAL },
];

let offEntry: (() => void) | null = null;
let offExit: (() => void) | null = null;

async function loadMyProperties() {
  if (!auth.activeResidentialId) return;
  try {
    const res = await propertiesService.list({ limit: 100, isActive: true });
    myProperties.value = res.items;
  } catch {
    myProperties.value = [];
  }
}

async function loadHistory() {
  if (!auth.activeResidentialId) return;
  loading.value = true;
  error.value = '';
  try {
    const res = await accessControlService.listMyHistory({
      page: page.value,
      limit: limit.value,
      search: filters.search.trim() || undefined,
      propertyId: filters.propertyId ?? undefined,
      direction: filters.direction ?? undefined,
      method: filters.method ?? undefined,
      dateFrom: filters.dateFrom ? new Date(filters.dateFrom).toISOString() : undefined,
      dateTo: filters.dateTo
        ? new Date(`${filters.dateTo}T23:59:59.999Z`).toISOString()
        : undefined,
    });
    events.value = res.items;
    total.value = res.total;
  } catch (err) {
    error.value = extractApiError(err, 'No se pudo consultar el historial de accesos');
  } finally {
    loading.value = false;
  }
}

function applyFilters() {
  page.value = 1;
  void loadHistory();
}

function resetFilters() {
  filters.search = '';
  filters.propertyId = null;
  filters.direction = null;
  filters.method = null;
  filters.dateFrom = '';
  filters.dateTo = '';
  page.value = 1;
  void loadHistory();
}

function onPage(ev: DataTablePageEvent) {
  page.value = ev.page + 1;
  limit.value = ev.rows;
  void loadHistory();
}

watch(
  () => auth.activeResidentialId,
  () => {
    page.value = 1;
    void loadMyProperties();
    void loadHistory();
  },
);

onMounted(() => {
  void loadMyProperties();
  void loadHistory();
  offEntry = realtimeService.on('access.entry.authorized', () => {
    if (page.value === 1) void loadHistory();
  });
  offExit = realtimeService.on('access.exit.registered', () => {
    if (page.value === 1) void loadHistory();
  });
});

onBeforeUnmount(() => {
  offEntry?.();
  offExit?.();
});
</script>

<template>
  <div class="space-y-6">
    <PageHeader
      title="Historial de accesos de mis viviendas"
      subtitle="Consulta exclusivamente las entradas y salidas autorizadas asociadas a tus viviendas asignadas."
    >
      <template #actions>
        <Button
          label="Actualizar"
          icon="pi pi-refresh"
          severity="secondary"
          outlined
          size="small"
          :loading="loading"
          @click="loadHistory"
        />
      </template>
    </PageHeader>

    <EmptyState
      v-if="!auth.activeResidentialId"
      icon="pi pi-home"
      title="Seleccione un residencial activo"
      description="Seleccione el residencial para consultar los accesos de sus viviendas."
    />

    <div v-else class="space-y-4 rounded-xl border border-slate-200 bg-white p-5">
      <div class="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <InputText
          v-model="filters.search"
          placeholder="Buscar por visitante o placas..."
          class="lg:col-span-2"
          @keyup.enter="applyFilters"
        />
        <Select
          v-model="filters.propertyId"
          :options="[{ id: null, identifier: 'Todas mis viviendas' }, ...myProperties]"
          option-label="identifier"
          option-value="id"
          placeholder="Vivienda"
        />
        <Select
          v-model="filters.direction"
          :options="directionOptions"
          option-label="label"
          option-value="value"
          placeholder="Movimiento"
        />
        <Select
          v-model="filters.method"
          :options="methodOptions"
          option-label="label"
          option-value="value"
          placeholder="Método"
        />
      </div>

      <div class="flex flex-wrap items-center justify-between gap-3">
        <div class="flex flex-wrap items-center gap-2 text-xs text-slate-600">
          <span>Desde:</span>
          <input
            v-model="filters.dateFrom"
            type="date"
            class="rounded-md border border-slate-300 px-2.5 py-1.5 text-xs"
          />
          <span>Hasta:</span>
          <input
            v-model="filters.dateTo"
            type="date"
            class="rounded-md border border-slate-300 px-2.5 py-1.5 text-xs"
          />
        </div>
        <div class="flex gap-2">
          <Button label="Filtrar" icon="pi pi-search" size="small" @click="applyFilters" />
          <Button
            label="Limpiar"
            icon="pi pi-filter-slash"
            severity="secondary"
            outlined
            size="small"
            @click="resetFilters"
          />
        </div>
      </div>

      <Message v-if="error" severity="error" :closable="false">{{ error }}</Message>

      <DataTable
        :value="events"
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
            No se registran accesos autorizados para tus viviendas con los filtros seleccionados.
          </div>
        </template>
        <Column header="Fecha y hora">
          <template #body="{ data }">
            <span class="text-xs text-slate-700">{{ formatDateTime(data.occurredAt) }}</span>
          </template>
        </Column>
        <Column header="Visitante">
          <template #body="{ data }">
            <p class="text-sm font-medium text-slate-900">{{ data.visitor?.fullName ?? '—' }}</p>
            <p v-if="data.licensePlate" class="font-mono text-[11px] text-slate-500">
              Placas: {{ data.licensePlate }}
            </p>
          </template>
        </Column>
        <Column header="Vivienda">
          <template #body="{ data }">
            <span class="text-sm font-medium text-slate-800">
              {{ data.property?.identifier ?? '—' }}
            </span>
          </template>
        </Column>
        <Column header="Movimiento">
          <template #body="{ data }">
            <Tag
              :value="ACCESS_DIRECTION_LABELS[data.direction as AccessDirection] ?? data.direction"
              :severity="data.direction === 'ENTRY' ? 'info' : 'secondary'"
            />
          </template>
        </Column>
        <Column header="Método">
          <template #body="{ data }">
            <Tag
              :value="ACCESS_METHOD_LABELS[data.method as AccessMethod] ?? data.method"
              :severity="data.method === 'MANUAL' ? 'warn' : 'contrast'"
            />
          </template>
        </Column>
        <Column header="Estado">
          <template #body="{ data }">
            <Tag
              :value="ACCESS_RESULT_META[data.result as AccessEventResult]?.label ?? data.result"
              :severity="
                ACCESS_RESULT_META[data.result as AccessEventResult]?.severity ?? 'success'
              "
            />
          </template>
        </Column>
      </DataTable>
    </div>
  </div>
</template>
