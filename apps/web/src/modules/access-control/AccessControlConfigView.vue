<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue';
import Button from 'primevue/button';
import InputText from 'primevue/inputtext';
import Textarea from 'primevue/textarea';
import Select from 'primevue/select';
import DataTable, { type DataTablePageEvent } from 'primevue/datatable';
import Column from 'primevue/column';
import Tag from 'primevue/tag';
import Dialog from 'primevue/dialog';
import Message from 'primevue/message';
import {
  AccessDeviceStatus,
  AccessDeviceType,
  AccessPointType,
  PermissionCode,
  type AccessDeviceDto,
  type AccessPointDto,
} from '@sac/shared-types';
import { accessInfrastructureService } from '@/services/access-infrastructure.service';
import { useAuthStore } from '@/stores/auth.store';
import { useNotifications } from '@/composables/useNotifications';
import { extractApiError } from '@/services/http';
import {
  ACCESS_DEVICE_STATUS_META,
  ACCESS_DEVICE_TYPE_LABELS,
  ACCESS_POINT_TYPE_LABELS,
  formatDateTime,
} from '@/utils/formatters';
import PageHeader from '@/components/PageHeader.vue';
import EmptyState from '@/components/EmptyState.vue';

const auth = useAuthStore();
const notify = useNotifications();

type ConfigTab = 'points' | 'devices';
const activeTab = ref<ConfigTab>('points');

const canCreatePoint = computed(() => auth.hasPermission(PermissionCode.ACCESS_POINTS_CREATE));
const canUpdatePoint = computed(() => auth.hasPermission(PermissionCode.ACCESS_POINTS_UPDATE));
const canManagePoint = computed(() => auth.hasPermission(PermissionCode.ACCESS_POINTS_MANAGE));

const canReadDevices = computed(() => auth.hasPermission(PermissionCode.ACCESS_DEVICES_READ));
const canCreateDevice = computed(() => auth.hasPermission(PermissionCode.ACCESS_DEVICES_CREATE));
const canUpdateDevice = computed(() => auth.hasPermission(PermissionCode.ACCESS_DEVICES_UPDATE));
const canManageDevice = computed(() => auth.hasPermission(PermissionCode.ACCESS_DEVICES_MANAGE));

// =============================================================================
// PUNTOS DE ACCESO
// =============================================================================
const loadingPoints = ref(false);
const pointsError = ref('');
const points = ref<AccessPointDto[]>([]);
const allActivePoints = ref<AccessPointDto[]>([]);

const pointFilters = reactive({
  search: '',
  type: null as AccessPointType | null,
  isActive: null as boolean | null,
});

const pointTypeOptions = Object.values(AccessPointType).map((value) => ({
  label: ACCESS_POINT_TYPE_LABELS[value],
  value,
}));

const pointTypeFilterOptions = [{ label: 'Todos los tipos', value: null }, ...pointTypeOptions];

const statusFilterOptions = [
  { label: 'Todos los estados', value: null },
  { label: 'Activos', value: true },
  { label: 'Inactivos', value: false },
];

// Modal Crear / Editar Punto de Acceso
const pointDialogVisible = ref(false);
const editingPoint = ref<AccessPointDto | null>(null);
const savingPoint = ref(false);
const pointFormError = ref('');
const pointForm = reactive({
  name: '',
  code: '',
  type: AccessPointType.MAIN_GATE as AccessPointType,
  description: '',
});

// Modal Detalle Punto de Acceso
const pointDetailVisible = ref(false);
const loadingPointDetail = ref(false);
const pointDetail = ref<AccessPointDto | null>(null);

// =============================================================================
// DISPOSITIVOS
// =============================================================================
const loadingDevices = ref(false);
const devicesError = ref('');
const devices = ref<AccessDeviceDto[]>([]);
const devicesTotal = ref(0);
const devicesPage = ref(1);
const devicesLimit = ref(15);

const deviceFilters = reactive({
  search: '',
  accessPointId: null as string | null,
  deviceType: null as AccessDeviceType | null,
  operationalStatus: null as AccessDeviceStatus | null,
  isActive: null as boolean | null,
});

const deviceTypeOptions = Object.values(AccessDeviceType).map((value) => ({
  label: ACCESS_DEVICE_TYPE_LABELS[value],
  value,
}));

const deviceTypeFilterOptions = [{ label: 'Todos los tipos', value: null }, ...deviceTypeOptions];

const deviceStatusOptions = Object.values(AccessDeviceStatus).map((value) => ({
  label: ACCESS_DEVICE_STATUS_META[value].label,
  value,
}));

const deviceStatusFilterOptions = [
  { label: 'Todos los estados operativos', value: null },
  ...deviceStatusOptions,
];

// Modal Crear / Editar Dispositivo
const deviceDialogVisible = ref(false);
const editingDevice = ref<AccessDeviceDto | null>(null);
const savingDevice = ref(false);
const deviceFormError = ref('');
const deviceForm = reactive({
  name: '',
  accessPointId: null as string | null,
  deviceType: AccessDeviceType.QR_SCANNER as AccessDeviceType,
  serialNumber: '',
  operationalStatus: AccessDeviceStatus.OFFLINE as AccessDeviceStatus,
});

// Modal Reasignar Dispositivo
const reassignDialogVisible = ref(false);
const reassignTarget = ref<AccessDeviceDto | null>(null);
const reassignAccessPointId = ref<string | null>(null);
const savingReassign = ref(false);
const reassignError = ref('');

// Modal Confirmar Desactivación / Activación
const confirmDialogVisible = ref(false);
const confirmLoading = ref(false);
const confirmPayload = ref<{
  kind: 'point' | 'device';
  id: string;
  name: string;
  nextActive: boolean;
} | null>(null);

const reassignPointOptions = computed(() => {
  if (!reassignTarget.value) return allActivePoints.value;
  return allActivePoints.value.filter((p) => p.id !== reassignTarget.value!.accessPointId);
});

async function loadAll() {
  if (!auth.activeResidentialId) return;
  await Promise.all([loadPoints(), loadActivePointsCatalog(), loadDevices()]);
}

async function loadActivePointsCatalog() {
  try {
    allActivePoints.value = await accessInfrastructureService.listAccessPoints({ isActive: true });
  } catch {
    allActivePoints.value = [];
  }
}

async function loadPoints() {
  loadingPoints.value = true;
  pointsError.value = '';
  try {
    points.value = await accessInfrastructureService.listAccessPoints({
      includeInactive: pointFilters.isActive === null,
      isActive: pointFilters.isActive ?? undefined,
      type: pointFilters.type ?? undefined,
      search: pointFilters.search.trim() || undefined,
    });
  } catch (err) {
    pointsError.value = extractApiError(err, 'No se pudieron cargar los puntos de acceso');
    notify.error(err, 'Error al cargar puntos de acceso');
  } finally {
    loadingPoints.value = false;
  }
}

async function loadDevices() {
  if (!canReadDevices.value) return;
  loadingDevices.value = true;
  devicesError.value = '';
  try {
    const res = await accessInfrastructureService.listAccessDevices({
      page: devicesPage.value,
      limit: devicesLimit.value,
      search: deviceFilters.search.trim() || undefined,
      accessPointId: deviceFilters.accessPointId ?? undefined,
      deviceType: deviceFilters.deviceType ?? undefined,
      operationalStatus: deviceFilters.operationalStatus ?? undefined,
      isActive: deviceFilters.isActive ?? undefined,
    });
    devices.value = res.items;
    devicesTotal.value = res.total;
  } catch (err) {
    devicesError.value = extractApiError(err, 'No se pudieron cargar los dispositivos de acceso');
    notify.error(err, 'Error al cargar dispositivos');
  } finally {
    loadingDevices.value = false;
  }
}

// === ACCIONES PUNTOS DE ACCESO ===
function openCreatePointDialog() {
  editingPoint.value = null;
  pointForm.name = '';
  pointForm.code = '';
  pointForm.type = AccessPointType.MAIN_GATE;
  pointForm.description = '';
  pointFormError.value = '';
  pointDialogVisible.value = true;
}

function openEditPointDialog(point: AccessPointDto) {
  editingPoint.value = point;
  pointForm.name = point.name;
  pointForm.code = point.code;
  pointForm.type = point.type;
  pointForm.description = point.description ?? '';
  pointFormError.value = '';
  pointDialogVisible.value = true;
}

async function savePoint() {
  pointFormError.value = '';
  if (pointForm.name.trim().length < 2) {
    pointFormError.value = 'El nombre del punto de acceso es obligatorio (mínimo 2 caracteres).';
    return;
  }
  if (pointForm.code.trim() && !/^[A-Za-z0-9_-]{2,40}$/.test(pointForm.code.trim())) {
    pointFormError.value =
      'El código solo puede contener letras, números, guiones o guiones bajos (2 a 40 caracteres).';
    return;
  }

  savingPoint.value = true;
  try {
    if (editingPoint.value) {
      await accessInfrastructureService.updateAccessPoint(editingPoint.value.id, {
        name: pointForm.name.trim(),
        code: pointForm.code.trim() ? pointForm.code.trim().toUpperCase() : undefined,
        type: pointForm.type,
        description: pointForm.description.trim() || null,
      });
      notify.success('Punto de acceso actualizado correctamente');
    } else {
      await accessInfrastructureService.createAccessPoint({
        name: pointForm.name.trim(),
        code: pointForm.code.trim() ? pointForm.code.trim().toUpperCase() : undefined,
        type: pointForm.type,
        description: pointForm.description.trim() || undefined,
      });
      notify.success('Punto de acceso creado correctamente');
    }
    pointDialogVisible.value = false;
    await Promise.all([loadPoints(), loadActivePointsCatalog(), loadDevices()]);
  } catch (err) {
    pointFormError.value = extractApiError(err, 'No se pudo guardar el punto de acceso');
  } finally {
    savingPoint.value = false;
  }
}

async function openPointDetail(point: AccessPointDto) {
  pointDetailVisible.value = true;
  loadingPointDetail.value = true;
  pointDetail.value = point;
  try {
    pointDetail.value = await accessInfrastructureService.getAccessPoint(point.id);
  } catch (err) {
    notify.error(err, 'No se pudo cargar el detalle del punto de acceso');
  } finally {
    loadingPointDetail.value = false;
  }
}

// === ACCIONES DISPOSITIVOS ===
function openCreateDeviceDialog() {
  editingDevice.value = null;
  deviceForm.name = '';
  deviceForm.accessPointId = allActivePoints.value[0]?.id ?? null;
  deviceForm.deviceType = AccessDeviceType.QR_SCANNER;
  deviceForm.serialNumber = '';
  deviceForm.operationalStatus = AccessDeviceStatus.OFFLINE;
  deviceFormError.value = '';
  deviceDialogVisible.value = true;
}

function openEditDeviceDialog(device: AccessDeviceDto) {
  editingDevice.value = device;
  deviceForm.name = device.name;
  deviceForm.accessPointId = device.accessPointId;
  deviceForm.deviceType = device.deviceType;
  deviceForm.serialNumber = device.serialNumber ?? '';
  deviceForm.operationalStatus = device.operationalStatus;
  deviceFormError.value = '';
  deviceDialogVisible.value = true;
}

async function saveDevice() {
  deviceFormError.value = '';
  if (deviceForm.name.trim().length < 2) {
    deviceFormError.value = 'El nombre del dispositivo es obligatorio (mínimo 2 caracteres).';
    return;
  }
  if (!editingDevice.value && !deviceForm.accessPointId) {
    deviceFormError.value = 'Debe asociar el dispositivo a un punto de acceso activo.';
    return;
  }
  if (
    deviceForm.serialNumber.trim() &&
    !/^[A-Za-z0-9._:-]{3,100}$/.test(deviceForm.serialNumber.trim())
  ) {
    deviceFormError.value =
      'El identificador/serie debe tener entre 3 y 100 caracteres válidos (letras, números, . _ : -).';
    return;
  }

  savingDevice.value = true;
  try {
    if (editingDevice.value) {
      await accessInfrastructureService.updateAccessDevice(editingDevice.value.id, {
        name: deviceForm.name.trim(),
        deviceType: deviceForm.deviceType,
        serialNumber: deviceForm.serialNumber.trim()
          ? deviceForm.serialNumber.trim().toUpperCase()
          : null,
        operationalStatus: deviceForm.operationalStatus,
      });
      notify.success('Dispositivo actualizado correctamente');
    } else {
      await accessInfrastructureService.createAccessDevice({
        name: deviceForm.name.trim(),
        accessPointId: deviceForm.accessPointId!,
        deviceType: deviceForm.deviceType,
        serialNumber: deviceForm.serialNumber.trim()
          ? deviceForm.serialNumber.trim().toUpperCase()
          : undefined,
        operationalStatus: deviceForm.operationalStatus,
      });
      notify.success('Dispositivo registrado correctamente');
    }
    deviceDialogVisible.value = false;
    await Promise.all([loadDevices(), loadPoints()]);
  } catch (err) {
    deviceFormError.value = extractApiError(err, 'No se pudo guardar el dispositivo');
  } finally {
    savingDevice.value = false;
  }
}

function openReassignDialog(device: AccessDeviceDto) {
  reassignTarget.value = device;
  reassignAccessPointId.value = null;
  reassignError.value = '';
  reassignDialogVisible.value = true;
}

async function confirmReassign() {
  if (!reassignTarget.value || !reassignAccessPointId.value) {
    reassignError.value = 'Seleccione el nuevo punto de acceso destino.';
    return;
  }
  savingReassign.value = true;
  reassignError.value = '';
  try {
    await accessInfrastructureService.reassignAccessDevice(
      reassignTarget.value.id,
      reassignAccessPointId.value,
    );
    notify.success('Dispositivo reasignado correctamente');
    reassignDialogVisible.value = false;
    await Promise.all([loadDevices(), loadPoints()]);
  } catch (err) {
    reassignError.value = extractApiError(err, 'No se pudo reasignar el dispositivo');
  } finally {
    savingReassign.value = false;
  }
}

function openToggleConfirm(kind: 'point' | 'device', id: string, name: string, nextActive: boolean) {
  confirmPayload.value = { kind, id, name, nextActive };
  confirmDialogVisible.value = true;
}

async function executeToggleConfirm() {
  if (!confirmPayload.value) return;
  confirmLoading.value = true;
  try {
    const { kind, id, nextActive } = confirmPayload.value;
    if (kind === 'point') {
      await accessInfrastructureService.toggleAccessPointStatus(id, nextActive);
      notify.success(
        nextActive ? 'Punto de acceso reactivado' : 'Punto de acceso desactivado correctamente',
      );
    } else {
      await accessInfrastructureService.toggleAccessDeviceStatus(id, nextActive);
      notify.success(
        nextActive ? 'Dispositivo reactivado' : 'Dispositivo desactivado correctamente',
      );
    }
    confirmDialogVisible.value = false;
    await Promise.all([loadPoints(), loadActivePointsCatalog(), loadDevices()]);
  } catch (err) {
    notify.error(err, 'No se pudo cambiar el estado');
  } finally {
    confirmLoading.value = false;
  }
}

function onDevicesPage(ev: DataTablePageEvent) {
  devicesPage.value = ev.page + 1;
  devicesLimit.value = ev.rows;
  void loadDevices();
}

function resetPointFilters() {
  pointFilters.search = '';
  pointFilters.type = null;
  pointFilters.isActive = null;
  void loadPoints();
}

function resetDeviceFilters() {
  deviceFilters.search = '';
  deviceFilters.accessPointId = null;
  deviceFilters.deviceType = null;
  deviceFilters.operationalStatus = null;
  deviceFilters.isActive = null;
  devicesPage.value = 1;
  void loadDevices();
}

watch(
  () => auth.activeResidentialId,
  () => {
    devicesPage.value = 1;
    void loadAll();
  },
);

onMounted(() => {
  void loadAll();
});
</script>

<template>
  <div class="space-y-6">
    <PageHeader
      title="Configuración de puntos y dispositivos de acceso"
      subtitle="Administración de casetas, accesos físicos y registro administrativo de dispositivos asociados del residencial."
    >
      <template #actions>
        <div class="flex flex-wrap items-center gap-2">
          <Button
            v-if="activeTab === 'points' && canCreatePoint && auth.activeResidentialId"
            label="Nuevo punto de acceso"
            icon="pi pi-plus"
            size="small"
            @click="openCreatePointDialog"
          />
          <Button
            v-if="activeTab === 'devices' && canCreateDevice && auth.activeResidentialId"
            label="Registrar dispositivo"
            icon="pi pi-plus"
            size="small"
            :disabled="allActivePoints.length === 0"
            @click="openCreateDeviceDialog"
          />
          <Button
            label="Actualizar"
            icon="pi pi-refresh"
            severity="secondary"
            outlined
            size="small"
            @click="loadAll"
          />
        </div>
      </template>
    </PageHeader>

    <EmptyState
      v-if="!auth.activeResidentialId"
      icon="pi pi-building"
      title="Seleccione un residencial activo"
      description="Para administrar puntos físicos de acceso y dispositivos, seleccione primero el residencial en la barra superior."
    />

    <template v-else>
      <!-- Navegación entre Puntos y Dispositivos -->
      <div class="flex flex-wrap gap-2 rounded-xl border border-slate-200 bg-white p-2">
        <Button
          :label="`Puntos de acceso (${points.length})`"
          icon="pi pi-map-marker"
          :severity="activeTab === 'points' ? undefined : 'secondary'"
          :text="activeTab !== 'points'"
          @click="activeTab = 'points'"
        />
        <Button
          v-if="canReadDevices"
          :label="`Dispositivos (${devicesTotal})`"
          icon="pi pi-desktop"
          :severity="activeTab === 'devices' ? undefined : 'secondary'"
          :text="activeTab !== 'devices'"
          @click="activeTab = 'devices'"
        />
      </div>

      <!-- ==================== SECCIÓN 1: PUNTOS DE ACCESO ==================== -->
      <div
        v-if="activeTab === 'points'"
        class="space-y-4 rounded-xl border border-slate-200 bg-white p-5"
      >
        <div class="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <InputText
            v-model="pointFilters.search"
            placeholder="Buscar por nombre, código o descripción..."
            class="lg:col-span-2"
            @keyup.enter="loadPoints"
          />
          <Select
            v-model="pointFilters.type"
            :options="pointTypeFilterOptions"
            option-label="label"
            option-value="value"
            placeholder="Tipo"
          />
          <Select
            v-model="pointFilters.isActive"
            :options="statusFilterOptions"
            option-label="label"
            option-value="value"
            placeholder="Estado"
          />
          <div class="flex gap-2">
            <Button label="Filtrar" icon="pi pi-search" size="small" @click="loadPoints" />
            <Button
              icon="pi pi-filter-slash"
              severity="secondary"
              outlined
              size="small"
              aria-label="Limpiar filtros"
              @click="resetPointFilters"
            />
          </div>
        </div>

        <Message v-if="pointsError" severity="error" :closable="false">{{ pointsError }}</Message>

        <DataTable :value="points" :loading="loadingPoints" responsive-layout="scroll">
          <template #empty>
            <div class="py-8 text-center text-sm text-slate-500">
              No hay puntos de acceso configurados con los filtros actuales.
            </div>
          </template>
          <Column header="Nombre y código">
            <template #body="{ data }">
              <p class="font-semibold text-slate-900">{{ data.name }}</p>
              <p class="font-mono text-xs text-slate-500">{{ data.code }}</p>
              <p v-if="data.description" class="mt-0.5 text-xs text-slate-500">
                {{ data.description }}
              </p>
            </template>
          </Column>
          <Column header="Tipo">
            <template #body="{ data }">
              <Tag
                :value="ACCESS_POINT_TYPE_LABELS[data.type as AccessPointType] ?? data.type"
                severity="info"
              />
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
          <Column header="Dispositivos">
            <template #body="{ data }">
              <span class="text-sm font-medium text-slate-800">
                {{ data.activeDevicesCount ?? 0 }} / {{ data.devicesCount ?? 0 }}
              </span>
              <span class="ml-1 text-xs text-slate-500">activos</span>
            </template>
          </Column>
          <Column header="Creación">
            <template #body="{ data }">
              <span class="text-xs text-slate-600">{{ formatDateTime(data.createdAt) }}</span>
            </template>
          </Column>
          <Column header="Acciones" style="width: 11rem">
            <template #body="{ data }">
              <div class="flex items-center gap-1">
                <Button
                  icon="pi pi-eye"
                  severity="secondary"
                  text
                  rounded
                  aria-label="Ver detalle del punto"
                  @click="openPointDetail(data)"
                />
                <Button
                  v-if="canUpdatePoint"
                  icon="pi pi-pencil"
                  severity="secondary"
                  text
                  rounded
                  aria-label="Editar punto"
                  @click="openEditPointDialog(data)"
                />
                <Button
                  v-if="canManagePoint"
                  :icon="data.isActive ? 'pi pi-ban' : 'pi pi-check-circle'"
                  :severity="data.isActive ? 'danger' : 'success'"
                  text
                  rounded
                  :aria-label="data.isActive ? 'Desactivar punto' : 'Activar punto'"
                  @click="openToggleConfirm('point', data.id, data.name, !data.isActive)"
                />
              </div>
            </template>
          </Column>
        </DataTable>
      </div>

      <!-- ==================== SECCIÓN 2: DISPOSITIVOS ==================== -->
      <div
        v-else-if="activeTab === 'devices'"
        class="space-y-4 rounded-xl border border-slate-200 bg-white p-5"
      >
        <Message v-if="allActivePoints.length === 0" severity="warn" :closable="false">
          Debe existir al menos un punto de acceso activo antes de registrar nuevos dispositivos.
        </Message>

        <div class="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6">
          <InputText
            v-model="deviceFilters.search"
            placeholder="Nombre, serie o punto..."
            class="lg:col-span-2"
            @keyup.enter="
              devicesPage = 1;
              loadDevices();
            "
          />
          <Select
            v-model="deviceFilters.accessPointId"
            :options="[{ id: null, name: 'Todos los puntos' }, ...points]"
            option-label="name"
            option-value="id"
            placeholder="Punto de acceso"
          />
          <Select
            v-model="deviceFilters.deviceType"
            :options="deviceTypeFilterOptions"
            option-label="label"
            option-value="value"
            placeholder="Tipo"
          />
          <Select
            v-model="deviceFilters.operationalStatus"
            :options="deviceStatusFilterOptions"
            option-label="label"
            option-value="value"
            placeholder="Estado operativo"
          />
          <div class="flex gap-2">
            <Button
              label="Filtrar"
              icon="pi pi-search"
              size="small"
              @click="
                devicesPage = 1;
                loadDevices();
              "
            />
            <Button
              icon="pi pi-filter-slash"
              severity="secondary"
              outlined
              size="small"
              aria-label="Limpiar filtros"
              @click="resetDeviceFilters"
            />
          </div>
        </div>

        <Message v-if="devicesError" severity="error" :closable="false">{{ devicesError }}</Message>

        <DataTable
          :value="devices"
          :loading="loadingDevices"
          lazy
          paginator
          :rows="devicesLimit"
          :total-records="devicesTotal"
          responsive-layout="scroll"
          @page="onDevicesPage"
        >
          <template #empty>
            <div class="py-8 text-center text-sm text-slate-500">
              No hay dispositivos registrados con los filtros seleccionados.
            </div>
          </template>
          <Column header="Dispositivo">
            <template #body="{ data }">
              <p class="font-semibold text-slate-900">{{ data.name }}</p>
              <p v-if="data.serialNumber" class="font-mono text-xs text-slate-500">
                ID: {{ data.serialNumber }}
              </p>
            </template>
          </Column>
          <Column header="Tipo">
            <template #body="{ data }">
              <Tag
                :value="
                  ACCESS_DEVICE_TYPE_LABELS[data.deviceType as AccessDeviceType] ?? data.deviceType
                "
                severity="contrast"
              />
            </template>
          </Column>
          <Column header="Punto de acceso">
            <template #body="{ data }">
              <p class="text-sm font-medium text-slate-800">{{ data.accessPoint?.name ?? '—' }}</p>
              <p v-if="data.accessPoint?.code" class="font-mono text-[11px] text-slate-500">
                {{ data.accessPoint.code }}
              </p>
            </template>
          </Column>
          <Column header="Estado">
            <template #body="{ data }">
              <div class="flex flex-wrap items-center gap-1.5">
                <Tag
                  :value="data.isActive ? 'Activo' : 'Inactivo'"
                  :severity="data.isActive ? 'success' : 'danger'"
                />
                <Tag
                  :value="
                    ACCESS_DEVICE_STATUS_META[data.operationalStatus as AccessDeviceStatus]?.label ??
                    data.operationalStatus
                  "
                  :severity="
                    ACCESS_DEVICE_STATUS_META[data.operationalStatus as AccessDeviceStatus]
                      ?.severity ?? 'secondary'
                  "
                />
              </div>
            </template>
          </Column>
          <Column header="Última actividad">
            <template #body="{ data }">
              <span class="text-xs text-slate-600">
                {{ data.lastSeenAt ? formatDateTime(data.lastSeenAt) : 'Sin registro' }}
              </span>
            </template>
          </Column>
          <Column header="Acciones" style="width: 11rem">
            <template #body="{ data }">
              <div class="flex items-center gap-1">
                <Button
                  v-if="canUpdateDevice"
                  icon="pi pi-pencil"
                  severity="secondary"
                  text
                  rounded
                  aria-label="Editar dispositivo"
                  @click="openEditDeviceDialog(data)"
                />
                <Button
                  v-if="canManageDevice"
                  icon="pi pi-arrow-right-arrow-left"
                  severity="info"
                  text
                  rounded
                  aria-label="Reasignar punto de acceso"
                  @click="openReassignDialog(data)"
                />
                <Button
                  v-if="canManageDevice"
                  :icon="data.isActive ? 'pi pi-ban' : 'pi pi-check-circle'"
                  :severity="data.isActive ? 'danger' : 'success'"
                  text
                  rounded
                  :aria-label="data.isActive ? 'Desactivar dispositivo' : 'Activar dispositivo'"
                  @click="openToggleConfirm('device', data.id, data.name, !data.isActive)"
                />
              </div>
            </template>
          </Column>
        </DataTable>
      </div>
    </template>

    <!-- ==================== MODAL CREAR/EDITAR PUNTO ==================== -->
    <Dialog
      v-model:visible="pointDialogVisible"
      modal
      :header="editingPoint ? 'Editar punto de acceso' : 'Nuevo punto de acceso'"
      :style="{ width: '32rem', maxWidth: '95vw' }"
    >
      <div class="space-y-4">
        <Message v-if="pointFormError" severity="error" :closable="false">
          {{ pointFormError }}
        </Message>

        <div>
          <label class="mb-1.5 block text-xs font-semibold text-slate-700">Nombre *</label>
          <InputText
            v-model="pointForm.name"
            placeholder="Ej. Caseta Norte"
            class="w-full"
          />
        </div>

        <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label class="mb-1.5 block text-xs font-semibold text-slate-700">
              Código (opcional)
            </label>
            <InputText
              v-model="pointForm.code"
              placeholder="Ej. NORTH_GATE"
              class="w-full font-mono uppercase"
            />
          </div>
          <div>
            <label class="mb-1.5 block text-xs font-semibold text-slate-700">Tipo *</label>
            <Select
              v-model="pointForm.type"
              :options="pointTypeOptions"
              option-label="label"
              option-value="value"
              class="w-full"
            />
          </div>
        </div>

        <div>
          <label class="mb-1.5 block text-xs font-semibold text-slate-700">
            Descripción (opcional)
          </label>
          <Textarea
            v-model="pointForm.description"
            rows="3"
            placeholder="Detalles operativos del acceso físico"
            class="w-full"
          />
        </div>
      </div>

      <template #footer>
        <Button label="Cancelar" severity="secondary" outlined @click="pointDialogVisible = false" />
        <Button
          :label="editingPoint ? 'Guardar cambios' : 'Crear punto'"
          icon="pi pi-check"
          :loading="savingPoint"
          @click="savePoint"
        />
      </template>
    </Dialog>

    <!-- ==================== MODAL DETALLE PUNTO + DISPOSITIVOS ==================== -->
    <Dialog
      v-model:visible="pointDetailVisible"
      modal
      header="Detalle de punto de acceso"
      :style="{ width: '38rem', maxWidth: '95vw' }"
    >
      <div v-if="pointDetail" class="space-y-4">
        <div class="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3">
          <div>
            <p class="font-semibold text-slate-900">{{ pointDetail.name }}</p>
            <p class="font-mono text-xs text-slate-500">{{ pointDetail.code }}</p>
          </div>
          <div class="flex gap-2">
            <Tag
              :value="ACCESS_POINT_TYPE_LABELS[pointDetail.type] ?? pointDetail.type"
              severity="info"
            />
            <Tag
              :value="pointDetail.isActive ? 'Activo' : 'Inactivo'"
              :severity="pointDetail.isActive ? 'success' : 'danger'"
            />
          </div>
        </div>

        <p v-if="pointDetail.description" class="text-sm text-slate-700">
          {{ pointDetail.description }}
        </p>

        <div class="grid grid-cols-2 gap-3 text-xs">
          <div class="rounded-lg border border-slate-200 p-3">
            <p class="text-slate-500">Eventos históricos registrados</p>
            <p class="mt-1 text-lg font-bold text-slate-900">{{ pointDetail.eventsCount ?? 0 }}</p>
          </div>
          <div class="rounded-lg border border-slate-200 p-3">
            <p class="text-slate-500">Dispositivos asociados</p>
            <p class="mt-1 text-lg font-bold text-slate-900">{{ pointDetail.devicesCount ?? 0 }}</p>
          </div>
        </div>

        <div>
          <p class="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-600">
            Dispositivos en este punto
          </p>
          <p v-if="loadingPointDetail" class="text-xs text-slate-500">Cargando dispositivos...</p>
          <p
            v-else-if="!pointDetail.devices || pointDetail.devices.length === 0"
            class="rounded-lg border border-dashed border-slate-200 p-4 text-center text-xs text-slate-500"
          >
            Sin dispositivos asociados actualmente.
          </p>
          <ul v-else class="divide-y divide-slate-100 rounded-lg border border-slate-200">
            <li
              v-for="dev in pointDetail.devices"
              :key="dev.id"
              class="flex items-center justify-between gap-2 px-3 py-2.5 text-xs"
            >
              <div>
                <p class="font-medium text-slate-900">{{ dev.name }}</p>
                <p class="text-slate-500">
                  {{ ACCESS_DEVICE_TYPE_LABELS[dev.deviceType] ?? dev.deviceType }}
                  <span v-if="dev.serialNumber" class="font-mono"> · {{ dev.serialNumber }}</span>
                </p>
              </div>
              <Tag
                :value="dev.isActive ? 'Activo' : 'Inactivo'"
                :severity="dev.isActive ? 'success' : 'danger'"
              />
            </li>
          </ul>
        </div>
      </div>

      <template #footer>
        <Button label="Cerrar" severity="secondary" outlined @click="pointDetailVisible = false" />
      </template>
    </Dialog>

    <!-- ==================== MODAL CREAR/EDITAR DISPOSITIVO ==================== -->
    <Dialog
      v-model:visible="deviceDialogVisible"
      modal
      :header="editingDevice ? 'Editar dispositivo de acceso' : 'Registrar dispositivo de acceso'"
      :style="{ width: '32rem', maxWidth: '95vw' }"
    >
      <div class="space-y-4">
        <Message v-if="deviceFormError" severity="error" :closable="false">
          {{ deviceFormError }}
        </Message>

        <div>
          <label class="mb-1.5 block text-xs font-semibold text-slate-700">Nombre *</label>
          <InputText
            v-model="deviceForm.name"
            placeholder="Ej. Escáner QR Carril 1"
            class="w-full"
          />
        </div>

        <div v-if="!editingDevice">
          <label class="mb-1.5 block text-xs font-semibold text-slate-700">
            Punto de acceso asociado *
          </label>
          <Select
            v-model="deviceForm.accessPointId"
            :options="allActivePoints"
            option-label="name"
            option-value="id"
            placeholder="Seleccione punto activo"
            class="w-full"
          />
        </div>

        <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label class="mb-1.5 block text-xs font-semibold text-slate-700">Tipo *</label>
            <Select
              v-model="deviceForm.deviceType"
              :options="deviceTypeOptions"
              option-label="label"
              option-value="value"
              class="w-full"
            />
          </div>
          <div>
            <label class="mb-1.5 block text-xs font-semibold text-slate-700">
              Estado operativo
            </label>
            <Select
              v-model="deviceForm.operationalStatus"
              :options="deviceStatusOptions"
              option-label="label"
              option-value="value"
              class="w-full"
            />
          </div>
        </div>

        <div>
          <label class="mb-1.5 block text-xs font-semibold text-slate-700">
            Identificador / Número de serie (opcional, único por residencial)
          </label>
          <InputText
            v-model="deviceForm.serialNumber"
            placeholder="Ej. DEV-QR-001"
            class="w-full font-mono uppercase"
          />
        </div>
      </div>

      <template #footer>
        <Button label="Cancelar" severity="secondary" outlined @click="deviceDialogVisible = false" />
        <Button
          :label="editingDevice ? 'Guardar cambios' : 'Registrar dispositivo'"
          icon="pi pi-check"
          :loading="savingDevice"
          @click="saveDevice"
        />
      </template>
    </Dialog>

    <!-- ==================== MODAL REASIGNAR DISPOSITIVO ==================== -->
    <Dialog
      v-model:visible="reassignDialogVisible"
      modal
      header="Reasignar dispositivo a otro punto de acceso"
      :style="{ width: '28rem', maxWidth: '95vw' }"
    >
      <div v-if="reassignTarget" class="space-y-4">
        <Message v-if="reassignError" severity="error" :closable="false">
          {{ reassignError }}
        </Message>

        <div class="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs">
          <p class="font-semibold text-slate-900">{{ reassignTarget.name }}</p>
          <p class="mt-0.5 text-slate-600">
            Punto actual: {{ reassignTarget.accessPoint?.name ?? '—' }}
          </p>
        </div>

        <div>
          <label class="mb-1.5 block text-xs font-semibold text-slate-700">
            Nuevo punto de acceso activo *
          </label>
          <Select
            v-model="reassignAccessPointId"
            :options="reassignPointOptions"
            option-label="name"
            option-value="id"
            placeholder="Seleccione punto destino"
            class="w-full"
          />
          <p v-if="reassignPointOptions.length === 0" class="mt-1 text-xs text-amber-700">
            No hay otros puntos de acceso activos disponibles en este residencial.
          </p>
        </div>
      </div>

      <template #footer>
        <Button
          label="Cancelar"
          severity="secondary"
          outlined
          @click="reassignDialogVisible = false"
        />
        <Button
          label="Confirmar reasignación"
          icon="pi pi-check"
          :loading="savingReassign"
          :disabled="!reassignAccessPointId"
          @click="confirmReassign"
        />
      </template>
    </Dialog>

    <!-- ==================== MODAL CONFIRMACIÓN ESTADO ==================== -->
    <Dialog
      v-model:visible="confirmDialogVisible"
      modal
      :header="
        confirmPayload?.nextActive ? 'Confirmar reactivación' : 'Confirmar desactivación'
      "
      :style="{ width: '26rem', maxWidth: '95vw' }"
    >
      <p v-if="confirmPayload" class="text-sm text-slate-700">
        ¿Desea
        <strong>{{ confirmPayload.nextActive ? 'activar' : 'desactivar' }}</strong>
        {{ confirmPayload.kind === 'point' ? 'el punto de acceso' : 'el dispositivo' }}
        <strong>{{ confirmPayload.name }}</strong>?
        <span v-if="!confirmPayload.nextActive && confirmPayload.kind === 'point'" class="mt-2 block text-xs text-amber-700">
          Los registros históricos se conservarán intactos, pero no podrán registrarse nuevos
          accesos en este punto mientras esté inactivo.
        </span>
      </p>

      <template #footer>
        <Button
          label="Cancelar"
          severity="secondary"
          outlined
          @click="confirmDialogVisible = false"
        />
        <Button
          :label="confirmPayload?.nextActive ? 'Activar' : 'Desactivar'"
          :severity="confirmPayload?.nextActive ? 'success' : 'danger'"
          :loading="confirmLoading"
          @click="executeToggleConfirm"
        />
      </template>
    </Dialog>
  </div>
</template>
