<script setup lang="ts">
import { onMounted, reactive, ref, watch } from 'vue';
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
  type AccessControlSummaryDto,
  type AccessEventDto,
  type AccessPointDto,
  type ResidentialDto,
} from '@sac/shared-types';
import { accessControlService } from '@/services/access-control.service';
import { residentialsService } from '@/services/residentials.service';
import { useAuthStore } from '@/stores/auth.store';
import { useNotifications } from '@/composables/useNotifications';
import {
  ACCESS_DIRECTION_LABELS,
  ACCESS_METHOD_LABELS,
  ACCESS_RESULT_META,
  formatDateTime,
} from '@/utils/formatters';
import PageHeader from '@/components/PageHeader.vue';
import AccessEventDetailModal from '@/components/AccessEventDetailModal.vue';

const auth = useAuthStore();
const notify = useNotifications();

const loading = ref(false);
const initializingPoint = ref(false);
const summary = ref<AccessControlSummaryDto | null>(null);
const accessPoints = ref<AccessPointDto[]>([]);
const residentials = ref<ResidentialDto[]>([]);

const events = ref<AccessEventDto[]>([]);
const total = ref(0);
const page = ref(1);
const limit = ref(20);

const filters = reactive({
  search: '',
  direction: null as AccessDirection | null,
  method: null as AccessMethod | null,
  result: null as AccessEventResult | null,
  residentialId: null as string | null,
  dateFrom: '',
  dateTo: '',
});

const detailVisible = ref(false);
const selectedEvent = ref<AccessEventDto | null>(null);

const directionOptions = [
  { label: 'Todos los tipos', value: null },
  { label: ACCESS_DIRECTION_LABELS[AccessDirection.ENTRY], value: AccessDirection.ENTRY },
  { label: ACCESS_DIRECTION_LABELS[AccessDirection.EXIT], value: AccessDirection.EXIT },
];

const methodOptions = [
  { label: 'Todos los métodos', value: null },
  { label: ACCESS_METHOD_LABELS[AccessMethod.QR], value: AccessMethod.QR },
  { label: ACCESS_METHOD_LABELS[AccessMethod.MANUAL], value: AccessMethod.MANUAL },
];

const resultOptions = [
  { label: 'Todos los resultados', value: null },
  ...Object.values(AccessEventResult).map((value) => ({
    label: ACCESS_RESULT_META[value].label,
    value,
  })),
];

async function loadData() {
  loading.value = true;
  try {
    const residentialFilter = auth.isPlatformAdmin ? filters.residentialId ?? undefined : undefined;
    const [sumRes, eventsRes] = await Promise.all([
      accessControlService.getAdminSummary(residentialFilter),
      accessControlService.listAdminEvents({
        page: page.value,
        limit: limit.value,
        search: filters.search.trim() || undefined,
        direction: filters.direction ?? undefined,
        method: filters.method ?? undefined,
        result: filters.result ?? undefined,
        residentialId: residentialFilter,
        dateFrom: filters.dateFrom ? new Date(filters.dateFrom).toISOString() : undefined,
        dateTo: filters.dateTo
          ? new Date(`${filters.dateTo}T23:59:59.999Z`).toISOString()
          : undefined,
      }),
    ]);

    summary.value = sumRes;
    events.value = eventsRes.items;
    total.value = eventsRes.total;

    if (auth.activeResidentialId) {
      accessPoints.value = await accessControlService.listAccessPoints(true);
    } else {
      accessPoints.value = [];
    }
  } catch (err) {
    notify.error(err, 'No se pudo cargar la bitácora de control de acceso');
  } finally {
    loading.value = false;
  }
}

async function loadResidentialsForSuperadmin() {
  if (!auth.isPlatformAdmin) return;
  try {
    const res = await residentialsService.list({ limit: 100 });
    residentials.value = res.items;
  } catch {
    // Opcional
  }
}

async function initDefaultAccessPoint() {
  initializingPoint.value = true;
  try {
    const res = await accessControlService.initDefaultAccessPoint();
    accessPoints.value = res.accessPoints;
    notify.success(
      res.created
        ? 'Acceso Principal (MAIN_GATE) inicializado correctamente'
        : 'El residencial ya cuenta con puntos de acceso configurados',
    );
  } catch (err) {
    notify.error(err, 'No se pudo inicializar el punto de acceso principal');
  } finally {
    initializingPoint.value = false;
  }
}

function onPage(ev: DataTablePageEvent) {
  page.value = ev.page + 1;
  limit.value = ev.rows;
  void loadData();
}

function applyFilters() {
  page.value = 1;
  void loadData();
}

function resetFilters() {
  filters.search = '';
  filters.direction = null;
  filters.method = null;
  filters.result = null;
  filters.residentialId = null;
  filters.dateFrom = '';
  filters.dateTo = '';
  page.value = 1;
  void loadData();
}

function openDetail(ev: AccessEventDto) {
  selectedEvent.value = ev;
  detailVisible.value = true;
}

watch(
  () => auth.activeResidentialId,
  () => {
    page.value = 1;
    void loadData();
  },
);

onMounted(() => {
  void loadResidentialsForSuperadmin();
  void loadData();
});
</script>

<template>
  <div class="space-y-6">
    <PageHeader
      title="Bitácora de accesos"
      subtitle="Supervisión administrativa de entradas, salidas, accesos manuales y rechazos de seguridad."
    >
      <template #actions>
        <Button
          label="Actualizar"
          icon="pi pi-refresh"
          severity="secondary"
          outlined
          size="small"
          :loading="loading"
          @click="loadData"
        />
      </template>
    </PageHeader>

    <Message
      v-if="auth.activeResidentialId && accessPoints.length === 0 && !loading"
      severity="info"
      :closable="false"
    >
      <div class="flex flex-wrap items-center justify-between gap-3">
        <span class="text-sm">
          Este residencial todavía no tiene un punto de acceso configurado para la caseta de
          vigilancia.
        </span>
        <Button
          label="Inicializar Acceso Principal (MAIN_GATE)"
          icon="pi pi-plus-circle"
          size="small"
          :loading="initializingPoint"
          @click="initDefaultAccessPoint"
        />
      </div>
    </Message>

    <!-- Estadísticas -->
    <div class="grid grid-cols-2 gap-4 lg:grid-cols-5">
      <div class="rounded-xl border border-slate-200 bg-white p-4">
        <p class="text-xs font-medium uppercase text-slate-500">Entradas hoy</p>
        <p class="mt-2 text-2xl font-bold text-slate-900">{{ summary?.todayEntries ?? 0 }}</p>
      </div>
      <div class="rounded-xl border border-slate-200 bg-white p-4">
        <p class="text-xs font-medium uppercase text-slate-500">Salidas hoy</p>
        <p class="mt-2 text-2xl font-bold text-slate-900">{{ summary?.todayExits ?? 0 }}</p>
      </div>
      <div class="rounded-xl border border-slate-200 bg-white p-4">
        <p class="text-xs font-medium uppercase text-slate-500">Visitantes dentro</p>
        <p class="mt-2 text-2xl font-bold text-indigo-700">{{ summary?.visitorsInside ?? 0 }}</p>
      </div>
      <div class="rounded-xl border border-slate-200 bg-white p-4">
        <p class="text-xs font-medium uppercase text-slate-500">Manuales hoy</p>
        <p class="mt-2 text-2xl font-bold text-amber-700">{{ summary?.todayManualEntries ?? 0 }}</p>
      </div>
      <div class="rounded-xl border border-slate-200 bg-white p-4">
        <p class="text-xs font-medium uppercase text-slate-500">Rechazos hoy</p>
        <p class="mt-2 text-2xl font-bold text-red-700">{{ summary?.todayDenied ?? 0 }}</p>
      </div>
    </div>

    <!-- Filtros y tabla -->
    <div class="space-y-4 rounded-xl border border-slate-200 bg-white p-5">
      <div class="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6">
        <InputText
          v-model="filters.search"
          placeholder="Buscar visitante, vivienda, placas o motivo..."
          class="lg:col-span-2"
          @keyup.enter="applyFilters"
        />
        <Select
          v-if="auth.isPlatformAdmin && !auth.activeResidentialId"
          v-model="filters.residentialId"
          :options="residentials"
          option-label="name"
          option-value="id"
          show-clear
          placeholder="Todos los residenciales"
        />
        <Select
          v-model="filters.direction"
          :options="directionOptions"
          option-label="label"
          option-value="value"
          placeholder="Tipo"
        />
        <Select
          v-model="filters.method"
          :options="methodOptions"
          option-label="label"
          option-value="value"
          placeholder="Método"
        />
        <Select
          v-model="filters.result"
          :options="resultOptions"
          option-label="label"
          option-value="value"
          placeholder="Resultado"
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
          <Button label="Aplicar filtros" icon="pi pi-search" size="small" @click="applyFilters" />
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
          <div class="py-8 text-center text-sm text-slate-500">
            No hay movimientos de acceso registrados con los criterios seleccionados.
          </div>
        </template>
        <Column header="Fecha y hora">
          <template #body="{ data }">
            <span class="text-xs text-slate-700">{{ formatDateTime(data.occurredAt) }}</span>
          </template>
        </Column>
        <Column v-if="auth.isPlatformAdmin && !auth.activeResidentialId" header="Residencial">
          <template #body="{ data }">
            <span class="text-xs font-medium text-slate-800">{{ data.residentialName ?? '—' }}</span>
          </template>
        </Column>
        <Column header="Tipo">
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
        <Column header="Visitante">
          <template #body="{ data }">
            <p class="text-sm font-medium text-slate-900">
              {{ data.visitor?.fullName ?? 'No identificado' }}
            </p>
            <p v-if="data.licensePlate" class="font-mono text-[11px] text-slate-500">
              {{ data.licensePlate }}
            </p>
          </template>
        </Column>
        <Column header="Vivienda">
          <template #body="{ data }">
            <span class="text-sm text-slate-700">{{ data.property?.identifier ?? '—' }}</span>
          </template>
        </Column>
        <Column header="Punto / Guardia">
          <template #body="{ data }">
            <p class="text-xs font-medium text-slate-800">{{ data.accessPoint?.name ?? '—' }}</p>
            <p class="text-[11px] text-slate-500">
              {{ data.guard ? `${data.guard.firstName} ${data.guard.lastName}` : 'Superadmin' }}
            </p>
          </template>
        </Column>
        <Column header="Resultado">
          <template #body="{ data }">
            <Tag
              :value="ACCESS_RESULT_META[data.result as AccessEventResult]?.label ?? data.result"
              :severity="
                ACCESS_RESULT_META[data.result as AccessEventResult]?.severity ?? 'secondary'
              "
            />
          </template>
        </Column>
        <Column header="Detalle" style="width: 5rem">
          <template #body="{ data }">
            <Button
              icon="pi pi-eye"
              severity="secondary"
              text
              rounded
              aria-label="Ver detalle"
              @click="openDetail(data)"
            />
          </template>
        </Column>
      </DataTable>
    </div>

    <AccessEventDetailModal v-model:visible="detailVisible" :event="selectedEvent" />
  </div>
</template>
