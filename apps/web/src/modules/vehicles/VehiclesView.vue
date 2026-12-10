<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import DataTable, { type DataTablePageEvent } from 'primevue/datatable';
import Column from 'primevue/column';
import InputText from 'primevue/inputtext';
import InputNumber from 'primevue/inputnumber';
import Select from 'primevue/select';
import Button from 'primevue/button';
import Dialog from 'primevue/dialog';
import Tag from 'primevue/tag';
import { useConfirm } from 'primevue/useconfirm';
import {
  PermissionCode,
  RoleCode,
  VehicleType,
  type PropertyDto,
  type PropertyResidentDto,
  type VehicleDto,
} from '@sac/shared-types';
import { vehiclesService } from '@/services/vehicles.service';
import { propertiesService } from '@/services/properties.service';
import { residentsService } from '@/services/residents.service';
import { useAuthStore } from '@/stores/auth.store';
import { usePermissions } from '@/composables/usePermissions';
import { useNotifications } from '@/composables/useNotifications';
import { VEHICLE_TYPE_LABELS } from '@/utils/formatters';
import PageHeader from '@/components/PageHeader.vue';
import EmptyState from '@/components/EmptyState.vue';

const route = useRoute();
const auth = useAuthStore();
const { can, hasRole, isPlatformAdmin } = usePermissions();
const notify = useNotifications();
const confirm = useConfirm();

const isAdminActor = computed(() => isPlatformAdmin.value || hasRole(RoleCode.ADMIN));

const loading = ref(false);
const saving = ref(false);
const loadingResidents = ref(false);
const items = ref<VehicleDto[]>([]);
const properties = ref<PropertyDto[]>([]);
const propertyResidents = ref<PropertyResidentDto[]>([]);

const total = ref(0);
const page = ref(1);
const rows = ref(10);

const search = ref('');
const propertyFilter = ref<string | null>(
  typeof route.query.propertyId === 'string' ? route.query.propertyId : null,
);
const typeFilter = ref<VehicleType | null>(null);
const statusFilter = ref<boolean | null>(null);

const vehicleTypeOptions = [
  { label: 'Automóvil', value: VehicleType.CAR },
  { label: 'SUV / Camioneta', value: VehicleType.SUV },
  { label: 'Pickup', value: VehicleType.PICKUP },
  { label: 'Motocicleta', value: VehicleType.MOTORCYCLE },
  { label: 'Van', value: VehicleType.VAN },
  { label: 'Otro', value: VehicleType.OTHER },
];

const statusOptions = [
  { label: 'Activos', value: true },
  { label: 'Inactivos', value: false },
];

const dialogVisible = ref(false);
const editingRow = ref<VehicleDto | null>(null);
const formErrors = reactive<Record<string, string>>({});

const form = reactive({
  propertyId: '',
  ownerUserId: '',
  licensePlate: '',
  vehicleType: VehicleType.CAR,
  brand: '',
  model: '',
  color: '',
  year: null as number | null,
});

const ownerOptions = computed(() =>
  propertyResidents.value
    .filter((r) => r.isActive && r.user)
    .map((r) => ({
      value: r.userId,
      label: `${r.user!.firstName} ${r.user!.lastName} (${r.user!.email})`,
    })),
);

async function loadProperties() {
  if (!auth.activeResidentialId) return;
  try {
    const res = await propertiesService.list({ isActive: true, limit: 100 });
    properties.value = res.items;
  } catch {
    properties.value = [];
  }
}

async function loadResidentsForProperty(propertyId: string) {
  if (!propertyId || !isAdminActor.value) {
    propertyResidents.value = [];
    return;
  }
  loadingResidents.value = true;
  try {
    propertyResidents.value = await residentsService.listByProperty(propertyId);
  } catch {
    propertyResidents.value = [];
  } finally {
    loadingResidents.value = false;
  }
}

watch(
  () => form.propertyId,
  async (newPropId) => {
    if (!dialogVisible.value || !isAdminActor.value) return;
    await loadResidentsForProperty(newPropId);
    if (
      form.ownerUserId &&
      !ownerOptions.value.some((option) => option.value === form.ownerUserId)
    ) {
      form.ownerUserId = ownerOptions.value[0]?.value ?? '';
    } else if (!form.ownerUserId && ownerOptions.value.length > 0) {
      form.ownerUserId = ownerOptions.value[0].value;
    }
  },
);

async function fetchVehicles(resetPage = false) {
  if (!auth.activeResidentialId) return;
  if (resetPage) page.value = 1;
  loading.value = true;
  try {
    const res = await vehiclesService.list({
      search: search.value.trim() || undefined,
      propertyId: propertyFilter.value ?? undefined,
      vehicleType: typeFilter.value ?? undefined,
      isActive: statusFilter.value ?? undefined,
      page: page.value,
      limit: rows.value,
    });
    items.value = res.items;
    total.value = res.total;
  } catch (err) {
    notify.error(err, 'No se pudieron cargar los vehículos');
  } finally {
    loading.value = false;
  }
}

function onPage(event: DataTablePageEvent) {
  page.value = event.page + 1;
  rows.value = event.rows;
  fetchVehicles();
}

function clearErrors() {
  Object.keys(formErrors).forEach((k) => delete formErrors[k]);
}

function validate(): boolean {
  clearErrors();
  if (!form.propertyId) {
    formErrors.propertyId = 'Seleccione una vivienda';
  }
  if (isAdminActor.value && !form.ownerUserId) {
    formErrors.ownerUserId = 'Seleccione el residente propietario de la vivienda';
  }
  const normalizedPlate = form.licensePlate.trim().toUpperCase().replace(/\s+/g, '');
  if (!/^[A-Z0-9][A-Z0-9-]{2,18}[A-Z0-9]$/.test(normalizedPlate)) {
    formErrors.licensePlate = 'Placa inválida (4 a 20 caracteres alfanuméricos o guiones)';
  }
  if (form.year !== null && (form.year < 1950 || form.year > 2035)) {
    formErrors.year = 'Ingrese un año entre 1950 y 2035';
  }
  return Object.keys(formErrors).length === 0;
}

async function openCreateDialog() {
  clearErrors();
  editingRow.value = null;
  const defaultPropertyId = propertyFilter.value ?? properties.value[0]?.id ?? '';
  Object.assign(form, {
    propertyId: defaultPropertyId,
    ownerUserId: isAdminActor.value ? '' : (auth.user?.id ?? ''),
    licensePlate: '',
    vehicleType: VehicleType.CAR,
    brand: '',
    model: '',
    color: '',
    year: null,
  });
  dialogVisible.value = true;
  if (defaultPropertyId && isAdminActor.value) {
    await loadResidentsForProperty(defaultPropertyId);
    form.ownerUserId = ownerOptions.value[0]?.value ?? '';
  }
}

async function openEditDialog(row: VehicleDto) {
  clearErrors();
  editingRow.value = row;
  Object.assign(form, {
    propertyId: row.propertyId ?? '',
    ownerUserId: row.ownerUserId,
    licensePlate: row.licensePlate,
    vehicleType: row.vehicleType,
    brand: row.brand ?? '',
    model: row.model ?? '',
    color: row.color ?? '',
    year: row.year,
  });
  dialogVisible.value = true;
  if (row.propertyId && isAdminActor.value) {
    await loadResidentsForProperty(row.propertyId);
  }
}

async function saveVehicle() {
  if (!validate()) return;
  saving.value = true;
  try {
    const normalizedPlate = form.licensePlate.trim().toUpperCase().replace(/\s+/g, '');
    if (editingRow.value) {
      await vehiclesService.update(editingRow.value.id, {
        propertyId: form.propertyId || undefined,
        ownerUserId: isAdminActor.value ? form.ownerUserId || undefined : undefined,
        licensePlate: normalizedPlate,
        vehicleType: form.vehicleType,
        brand: form.brand.trim() || undefined,
        model: form.model.trim() || undefined,
        color: form.color.trim() || undefined,
        year: form.year ?? undefined,
      });
      notify.success('Vehículo actualizado correctamente');
    } else {
      await vehiclesService.create({
        propertyId: form.propertyId,
        ownerUserId: isAdminActor.value ? form.ownerUserId : undefined,
        licensePlate: normalizedPlate,
        vehicleType: form.vehicleType,
        brand: form.brand.trim() || undefined,
        model: form.model.trim() || undefined,
        color: form.color.trim() || undefined,
        year: form.year ?? undefined,
      });
      notify.success('Vehículo registrado correctamente');
    }
    dialogVisible.value = false;
    await fetchVehicles();
  } catch (err) {
    notify.error(err, 'No se pudo guardar el vehículo');
  } finally {
    saving.value = false;
  }
}

function confirmToggleStatus(row: VehicleDto) {
  const nextStatus = !row.isActive;
  confirm.require({
    header: nextStatus ? 'Reactivar vehículo' : 'Desactivar vehículo (baja lógica)',
    message: `¿Desea ${nextStatus ? 'reactivar' : 'desactivar'} el vehículo con placas "${row.licensePlate}"? El historial se conservará intacto.`,
    icon: 'pi pi-exclamation-triangle',
    acceptLabel: nextStatus ? 'Reactivar' : 'Desactivar',
    rejectLabel: 'Cancelar',
    acceptClass: nextStatus ? '' : 'p-button-danger',
    accept: async () => {
      try {
        await vehiclesService.toggleStatus(row.id, nextStatus);
        notify.success(`Vehículo ${nextStatus ? 'reactivado' : 'desactivado'}`);
        await fetchVehicles();
      } catch (err) {
        notify.error(err, 'No se pudo cambiar el estado del vehículo');
      }
    },
  });
}

onMounted(async () => {
  await Promise.all([loadProperties(), fetchVehicles()]);
});
</script>

<template>
  <div>
    <PageHeader
      title="Vehículos"
      :subtitle="`Padrón vehicular autorizado por vivienda y residente · ${auth.activeResidentialName}`"
    >
      <template #actions>
        <Button
          v-if="auth.activeResidentialId && can(PermissionCode.VEHICLES_CREATE)"
          label="Registrar vehículo"
          icon="pi pi-plus"
          size="small"
          @click="openCreateDialog"
        />
      </template>
    </PageHeader>

    <EmptyState
      v-if="!auth.activeResidentialId"
      icon="pi pi-car"
      title="Selecciona un residencial activo"
      description="Para consultar o administrar vehículos autorizados debes seleccionar un residencial en el encabezado."
    />

    <div v-else class="rounded-xl border border-slate-200 bg-white">
      <div
        class="flex flex-col gap-3 border-b border-slate-100 p-4 lg:flex-row lg:items-center lg:justify-between"
      >
        <div class="flex flex-1 flex-wrap items-center gap-2">
          <InputText
            v-model="search"
            placeholder="Buscar placa, marca, residente..."
            class="w-full sm:w-60"
            size="small"
            @keyup.enter="fetchVehicles(true)"
          />
          <Select
            v-model="propertyFilter"
            :options="properties"
            option-label="identifier"
            option-value="id"
            placeholder="Todas las viviendas"
            show-clear
            class="w-full sm:w-44"
            size="small"
            @change="fetchVehicles(true)"
          />
          <Select
            v-model="typeFilter"
            :options="vehicleTypeOptions"
            option-label="label"
            option-value="value"
            placeholder="Tipo"
            show-clear
            class="w-full sm:w-40"
            size="small"
            @change="fetchVehicles(true)"
          />
          <Select
            v-model="statusFilter"
            :options="statusOptions"
            option-label="label"
            option-value="value"
            placeholder="Estado"
            show-clear
            class="w-full sm:w-32"
            size="small"
            @change="fetchVehicles(true)"
          />
        </div>
        <div class="flex items-center gap-2">
          <span class="text-xs text-slate-500">{{ total }} vehículos</span>
          <Button
            icon="pi pi-search"
            label="Buscar"
            severity="secondary"
            outlined
            size="small"
            @click="fetchVehicles(true)"
          />
        </div>
      </div>

      <DataTable
        :value="items"
        :loading="loading"
        lazy
        paginator
        :rows="rows"
        :total-records="total"
        :rows-per-page-options="[10, 20, 50]"
        responsive-layout="scroll"
        striped-rows
        @page="onPage"
      >
        <Column header="Placa">
          <template #body="{ data }">
            <span
              class="inline-flex items-center rounded-md border border-slate-300 bg-slate-100 px-2.5 py-1 font-mono text-xs font-bold tracking-wider text-slate-900"
            >
              {{ data.licensePlate }}
            </span>
          </template>
        </Column>
        <Column header="Vehículo">
          <template #body="{ data }">
            <div>
              <p class="font-medium text-slate-900">
                {{ [data.brand, data.model, data.year].filter(Boolean).join(' ') || 'Sin especificar' }}
              </p>
              <div class="mt-0.5 flex items-center gap-2 text-xs text-slate-500">
                <Tag
                  :value="VEHICLE_TYPE_LABELS[data.vehicleType as VehicleType] ?? data.vehicleType"
                  severity="secondary"
                />
                <span v-if="data.color">{{ data.color }}</span>
              </div>
            </div>
          </template>
        </Column>
        <Column header="Vivienda">
          <template #body="{ data }">
            <span class="font-semibold text-slate-800">
              {{ data.property?.identifier ?? '—' }}
            </span>
          </template>
        </Column>
        <Column header="Residente">
          <template #body="{ data }">
            <div v-if="data.owner">
              <p class="text-sm font-medium text-slate-900">
                {{ data.owner.firstName }} {{ data.owner.lastName }}
              </p>
              <p class="text-xs text-slate-500">{{ data.owner.email }}</p>
            </div>
            <span v-else class="text-xs text-slate-400">—</span>
          </template>
        </Column>
        <Column header="Estado">
          <template #body="{ data }">
            <Tag
              :value="data.isActive ? 'Activo' : 'Inactivo'"
              :severity="data.isActive ? 'success' : 'danger'"
            />
          </template>
        </Column>
        <Column
          v-if="can(PermissionCode.VEHICLES_UPDATE) || can(PermissionCode.VEHICLES_DELETE)"
          header="Acciones"
          style="width: 9rem"
        >
          <template #body="{ data }">
            <div class="flex items-center gap-1">
              <Button
                v-if="can(PermissionCode.VEHICLES_UPDATE)"
                icon="pi pi-pencil"
                severity="secondary"
                text
                rounded
                size="small"
                aria-label="Editar vehículo"
                @click="openEditDialog(data)"
              />
              <Button
                v-if="can(PermissionCode.VEHICLES_UPDATE) || can(PermissionCode.VEHICLES_DELETE)"
                :icon="data.isActive ? 'pi pi-ban' : 'pi pi-check-circle'"
                :severity="data.isActive ? 'danger' : 'success'"
                text
                rounded
                size="small"
                :aria-label="data.isActive ? 'Desactivar vehículo' : 'Activar vehículo'"
                @click="confirmToggleStatus(data)"
              />
            </div>
          </template>
        </Column>
      </DataTable>
    </div>

    <Dialog
      v-model:visible="dialogVisible"
      modal
      :header="editingRow ? 'Editar vehículo' : 'Registrar vehículo'"
      :style="{ width: '34rem', maxWidth: '95vw' }"
    >
      <div class="space-y-4">
        <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label class="mb-1 block text-xs font-medium text-slate-700">Vivienda *</label>
            <Select
              v-model="form.propertyId"
              :options="properties"
              option-label="identifier"
              option-value="id"
              placeholder="Seleccionar vivienda"
              filter
              class="w-full"
              :invalid="Boolean(formErrors.propertyId)"
            />
            <small v-if="formErrors.propertyId" class="text-xs text-red-600">
              {{ formErrors.propertyId }}
            </small>
          </div>
          <div>
            <label class="mb-1 block text-xs font-medium text-slate-700">Tipo de vehículo *</label>
            <Select
              v-model="form.vehicleType"
              :options="vehicleTypeOptions"
              option-label="label"
              option-value="value"
              class="w-full"
            />
          </div>
        </div>

        <div v-if="isAdminActor">
          <label class="mb-1 block text-xs font-medium text-slate-700">
            Residente propietario *
          </label>
          <Select
            v-model="form.ownerUserId"
            :options="ownerOptions"
            option-label="label"
            option-value="value"
            :loading="loadingResidents"
            placeholder="Seleccionar residente activo de la vivienda"
            filter
            class="w-full"
            :invalid="Boolean(formErrors.ownerUserId)"
          />
          <small v-if="formErrors.ownerUserId" class="text-xs text-red-600">
            {{ formErrors.ownerUserId }}
          </small>
        </div>

        <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label class="mb-1 block text-xs font-medium text-slate-700">Placas *</label>
            <InputText
              v-model="form.licensePlate"
              class="w-full font-mono uppercase"
              placeholder="ABC-123-A"
              :invalid="Boolean(formErrors.licensePlate)"
            />
            <small v-if="formErrors.licensePlate" class="text-xs text-red-600">
              {{ formErrors.licensePlate }}
            </small>
          </div>
          <div>
            <label class="mb-1 block text-xs font-medium text-slate-700">Año</label>
            <InputNumber
              v-model="form.year"
              :use-grouping="false"
              :min="1950"
              :max="2035"
              fluid
              placeholder="2025"
              :invalid="Boolean(formErrors.year)"
            />
            <small v-if="formErrors.year" class="text-xs text-red-600">
              {{ formErrors.year }}
            </small>
          </div>
        </div>

        <div class="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div>
            <label class="mb-1 block text-xs font-medium text-slate-700">Marca</label>
            <InputText v-model="form.brand" class="w-full" placeholder="Toyota" />
          </div>
          <div>
            <label class="mb-1 block text-xs font-medium text-slate-700">Modelo</label>
            <InputText v-model="form.model" class="w-full" placeholder="Corolla" />
          </div>
          <div>
            <label class="mb-1 block text-xs font-medium text-slate-700">Color</label>
            <InputText v-model="form.color" class="w-full" placeholder="Blanco" />
          </div>
        </div>
      </div>

      <template #footer>
        <Button label="Cancelar" severity="secondary" text @click="dialogVisible = false" />
        <Button label="Guardar" :loading="saving" @click="saveVehicle" />
      </template>
    </Dialog>
  </div>
</template>
