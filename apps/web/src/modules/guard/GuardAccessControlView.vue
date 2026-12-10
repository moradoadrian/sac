<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import Button from 'primevue/button';
import InputText from 'primevue/inputtext';
import Textarea from 'primevue/textarea';
import Select from 'primevue/select';
import DataTable, { type DataTablePageEvent } from 'primevue/datatable';
import Column from 'primevue/column';
import Tag from 'primevue/tag';
import Dialog from 'primevue/dialog';
import Message from 'primevue/message';
import { Html5Qrcode } from 'html5-qrcode';
import {
  AccessDirection,
  AccessEventResult,
  AccessMethod,
  PermissionCode,
  VehicleType,
  type AccessControlSummaryDto,
  type AccessEventDto,
  type AccessPointDto,
  type PropertyDto,
  type QrEntryResponse,
  type VisitorDto,
} from '@sac/shared-types';
import { accessControlService } from '@/services/access-control.service';
import { propertiesService } from '@/services/properties.service';
import { visitorsService } from '@/services/visitors.service';
import { realtimeService } from '@/services/realtime.service';
import { useAuthStore } from '@/stores/auth.store';
import { useNotifications } from '@/composables/useNotifications';
import { extractApiError } from '@/services/http';
import {
  ACCESS_DIRECTION_LABELS,
  ACCESS_METHOD_LABELS,
  ACCESS_RESULT_META,
  INVITATION_TYPE_LABELS,
  VEHICLE_TYPE_LABELS,
  formatDateTime,
  formatRelativeTime,
} from '@/utils/formatters';
import PageHeader from '@/components/PageHeader.vue';
import EmptyState from '@/components/EmptyState.vue';
import AccessEventDetailModal from '@/components/AccessEventDetailModal.vue';

const auth = useAuthStore();
const notify = useNotifications();

type GuardTab = 'qr' | 'exits' | 'manual' | 'history';
const activeTab = ref<GuardTab>('qr');

const canRegisterEntry = computed(() => auth.hasPermission(PermissionCode.ACCESS_EVENTS_CREATE));
const canRegisterExit = computed(() => auth.hasPermission(PermissionCode.ACCESS_EVENTS_EXIT));
const canRegisterManual = computed(() => auth.hasPermission(PermissionCode.ACCESS_EVENTS_MANUAL));
const canInitAccessPoint = computed(() =>
  auth.hasPermission(PermissionCode.ACCESS_EVENTS_READ_ALL),
);

// Punto de acceso activo + resumen del turno
const accessPoints = ref<AccessPointDto[]>([]);
const selectedAccessPointId = ref<string | null>(null);
const initializingPoint = ref(false);
const loadingSummary = ref(false);
const summary = ref<AccessControlSummaryDto | null>(null);

// Catálogos auxiliares para acceso manual
const properties = ref<PropertyDto[]>([]);
const visitors = ref<VisitorDto[]>([]);

// === TAB 1: ENTRADA QR ===
const SCANNER_ELEMENT_ID = 'sac-access-control-qr-reader';
let scannerInstance: Html5Qrcode | null = null;
const cameraActive = ref(false);
const cameraError = ref('');
const submittingQr = ref(false);
const qrError = ref('');
const qrForm = reactive({
  token: '',
  licensePlate: '',
  notes: '',
});
const qrOutcome = ref<QrEntryResponse | null>(null);

const qrResultVisual = computed(() => {
  const res = qrOutcome.value;
  if (!res) return null;
  if (res.authorized) {
    return {
      title: 'ENTRADA AUTORIZADA Y REGISTRADA',
      containerClass: 'border-emerald-300 bg-emerald-50/70',
      badgeSeverity: 'success' as const,
      icon: 'pi pi-check-circle text-emerald-600',
    };
  }
  if (
    res.result === AccessEventResult.EXPIRED ||
    res.result === AccessEventResult.ALREADY_USED ||
    res.result === AccessEventResult.LIMIT_REACHED
  ) {
    return {
      title: 'ACCESO DENEGADO — INVITACIÓN NO DISPONIBLE',
      containerClass: 'border-amber-300 bg-amber-50/70',
      badgeSeverity: 'warn' as const,
      icon: 'pi pi-exclamation-triangle text-amber-600',
    };
  }
  return {
    title: 'ACCESO RECHAZADO',
    containerClass: 'border-red-300 bg-red-50/70',
    badgeSeverity: 'danger' as const,
    icon: 'pi pi-times-circle text-red-600',
  };
});

// === TAB 2: SALIDAS (VISITANTES DENTRO) ===
const loadingInside = ref(false);
const insideItems = ref<AccessEventDto[]>([]);
const insideTotal = ref(0);
const insidePage = ref(1);
const insideLimit = ref(10);
const insideSearch = ref('');

const exitDialogVisible = ref(false);
const exitTarget = ref<AccessEventDto | null>(null);
const exitPlate = ref('');
const exitNotes = ref('');
const submittingExit = ref(false);

// === TAB 3: ACCESO MANUAL ===
const manualVisitorMode = ref<'existing' | 'new'>('new');
const submittingManual = ref(false);
const manualError = ref('');
const manualForm = reactive({
  propertyId: null as string | null,
  visitorId: null as string | null,
  newVisitorFullName: '',
  newVisitorPhone: '',
  newVisitorDocumentType: '',
  newVisitorDocumentLast4: '',
  manualJustification: '',
  licensePlate: '',
  vehicleType: null as VehicleType | null,
  vehicleBrand: '',
  vehicleModel: '',
  vehicleColor: '',
  notes: '',
});

const vehicleTypeOptions = Object.values(VehicleType).map((value) => ({
  label: VEHICLE_TYPE_LABELS[value],
  value,
}));

// === TAB 4: HISTORIAL ===
const loadingHistory = ref(false);
const historyItems = ref<AccessEventDto[]>([]);
const historyTotal = ref(0);
const historyPage = ref(1);
const historyLimit = ref(15);
const historyFilters = reactive({
  search: '',
  direction: null as AccessDirection | null,
  method: null as AccessMethod | null,
  result: null as AccessEventResult | null,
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

async function loadInitialData() {
  if (!auth.activeResidentialId) return;
  await Promise.all([loadAccessPoints(), loadSummary(), loadInside(), loadHistory(), loadCatalogs()]);
}

async function loadAccessPoints() {
  try {
    accessPoints.value = await accessControlService.listAccessPoints();
    if (
      accessPoints.value.length > 0 &&
      !accessPoints.value.some((p) => p.id === selectedAccessPointId.value)
    ) {
      selectedAccessPointId.value = accessPoints.value[0].id;
    }
  } catch (err) {
    notify.error(err, 'No se pudieron cargar los puntos de acceso');
  }
}

async function handleInitDefaultPoint() {
  initializingPoint.value = true;
  try {
    const res = await accessControlService.initDefaultAccessPoint();
    accessPoints.value = res.accessPoints;
    if (res.accessPoints.length > 0) {
      selectedAccessPointId.value = res.accessPoints[0].id;
    }
    notify.success(
      res.created
        ? 'Acceso Principal (MAIN_GATE) inicializado correctamente'
        : 'Puntos de acceso cargados',
    );
  } catch (err) {
    notify.error(err, 'No se pudo inicializar el punto de acceso principal');
  } finally {
    initializingPoint.value = false;
  }
}

async function loadSummary() {
  loadingSummary.value = true;
  try {
    summary.value = await accessControlService.getGuardSummary();
  } catch (err) {
    notify.error(err, 'No se pudo cargar el resumen de caseta');
  } finally {
    loadingSummary.value = false;
  }
}

async function loadCatalogs() {
  try {
    const [propsRes, visRes] = await Promise.all([
      propertiesService.list({ limit: 100, isActive: true }),
      visitorsService.list({ limit: 100, isActive: true }),
    ]);
    properties.value = propsRes.items;
    visitors.value = visRes.items;
  } catch {
    // Catálogos opcionales según permisos
  }
}

async function loadInside() {
  loadingInside.value = true;
  try {
    const res = await accessControlService.listInside({
      page: insidePage.value,
      limit: insideLimit.value,
      search: insideSearch.value.trim() || undefined,
    });
    insideItems.value = res.items;
    insideTotal.value = res.total;
  } catch (err) {
    notify.error(err, 'No se pudo consultar la lista de visitantes dentro');
  } finally {
    loadingInside.value = false;
  }
}

async function loadHistory() {
  loadingHistory.value = true;
  try {
    const res = await accessControlService.listEvents({
      page: historyPage.value,
      limit: historyLimit.value,
      search: historyFilters.search.trim() || undefined,
      direction: historyFilters.direction ?? undefined,
      method: historyFilters.method ?? undefined,
      result: historyFilters.result ?? undefined,
      dateFrom: historyFilters.dateFrom ? new Date(historyFilters.dateFrom).toISOString() : undefined,
      dateTo: historyFilters.dateTo
        ? new Date(`${historyFilters.dateTo}T23:59:59.999Z`).toISOString()
        : undefined,
    });
    historyItems.value = res.items;
    historyTotal.value = res.total;
  } catch (err) {
    notify.error(err, 'No se pudo consultar el historial de accesos');
  } finally {
    loadingHistory.value = false;
  }
}

// === CÁMARA QR ===
async function startCamera() {
  cameraError.value = '';
  qrError.value = '';
  qrOutcome.value = null;

  if (!selectedAccessPointId.value) {
    qrError.value = 'Seleccione un punto de acceso antes de escanear.';
    return;
  }

  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    cameraError.value =
      'Este navegador no admite acceso a cámara. Utilice la captura manual de token.';
    return;
  }

  try {
    scannerInstance = new Html5Qrcode(SCANNER_ELEMENT_ID);
    cameraActive.value = true;
    await scannerInstance.start(
      { facingMode: 'environment' },
      { fps: 10, qrbox: { width: 240, height: 240 } },
      async (decodedText) => {
        if (submittingQr.value) return;
        await stopCamera();
        await submitQrEntry(decodedText);
      },
      () => {
        // Ignorar frames sin QR
      },
    );
  } catch {
    cameraActive.value = false;
    cameraError.value =
      'No se pudo activar la cámara (verifique permisos del navegador o HTTPS). Puede usar la captura manual.';
    await stopCamera();
  }
}

async function stopCamera() {
  if (scannerInstance) {
    try {
      if (scannerInstance.isScanning) {
        await scannerInstance.stop();
      }
      scannerInstance.clear();
    } catch {
      // Limpieza silenciosa
    } finally {
      scannerInstance = null;
    }
  }
  cameraActive.value = false;
}

async function submitQrEntry(rawToken?: string) {
  const token = (rawToken ?? qrForm.token).trim();
  qrError.value = '';
  qrOutcome.value = null;

  if (!selectedAccessPointId.value) {
    qrError.value = 'Seleccione un punto de acceso para registrar la entrada.';
    return;
  }
  if (token.length < 16) {
    qrError.value = 'Ingrese un token QR válido (mínimo 16 caracteres).';
    return;
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    qrError.value =
      'Sin conexión a internet. SAC requiere validación en línea con el servidor para autorizar accesos.';
    return;
  }

  submittingQr.value = true;
  try {
    const res = await accessControlService.registerQrEntry({
      token,
      accessPointId: selectedAccessPointId.value,
      licensePlate: qrForm.licensePlate.trim() || undefined,
      notes: qrForm.notes.trim() || undefined,
    });
    qrOutcome.value = res;
    qrForm.token = '';
    qrForm.licensePlate = '';
    qrForm.notes = '';
    await Promise.all([loadSummary(), loadInside(), loadHistory()]);
  } catch (err) {
    qrError.value = extractApiError(
      err,
      'No se pudo procesar la entrada QR en el servidor. Acceso no autorizado.',
    );
  } finally {
    submittingQr.value = false;
  }
}

// === SALIDA ===
function openExitDialog(entry: AccessEventDto) {
  exitTarget.value = entry;
  exitPlate.value = entry.licensePlate ?? '';
  exitNotes.value = '';
  exitDialogVisible.value = true;
}

async function confirmExit() {
  if (!exitTarget.value || !selectedAccessPointId.value) return;
  submittingExit.value = true;
  try {
    await accessControlService.registerExit({
      entryEventId: exitTarget.value.id,
      accessPointId: selectedAccessPointId.value,
      licensePlate: exitPlate.value.trim() || undefined,
      notes: exitNotes.value.trim() || undefined,
    });
    notify.success('Salida registrada correctamente');
    exitDialogVisible.value = false;
    exitTarget.value = null;
    await Promise.all([loadSummary(), loadInside(), loadHistory()]);
  } catch (err) {
    notify.error(err, 'No se pudo registrar la salida');
  } finally {
    submittingExit.value = false;
  }
}

// === ACCESO MANUAL ===
async function submitManualEntry() {
  manualError.value = '';

  if (!selectedAccessPointId.value) {
    manualError.value = 'Seleccione un punto de acceso activo.';
    return;
  }
  if (!manualForm.propertyId) {
    manualError.value = 'Seleccione la vivienda de destino.';
    return;
  }
  if (manualForm.manualJustification.trim().length < 5) {
    manualError.value = 'El motivo de la autorización manual es obligatorio (mínimo 5 caracteres).';
    return;
  }
  if (manualVisitorMode.value === 'existing' && !manualForm.visitorId) {
    manualError.value = 'Seleccione un visitante existente o cambie a "Visitante nuevo".';
    return;
  }
  if (manualVisitorMode.value === 'new' && manualForm.newVisitorFullName.trim().length < 2) {
    manualError.value = 'Capture el nombre completo del visitante.';
    return;
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    manualError.value = 'Sin conexión con el servidor. No se permiten autorizaciones offline.';
    return;
  }

  submittingManual.value = true;
  try {
    await accessControlService.registerManualEntry({
      accessPointId: selectedAccessPointId.value,
      propertyId: manualForm.propertyId,
      ...(manualVisitorMode.value === 'existing'
        ? { visitorId: manualForm.visitorId! }
        : {
            newVisitor: {
              fullName: manualForm.newVisitorFullName.trim(),
              phone: manualForm.newVisitorPhone.trim() || undefined,
              documentType: manualForm.newVisitorDocumentType.trim() || undefined,
              documentLast4: manualForm.newVisitorDocumentLast4.trim() || undefined,
            },
          }),
      manualJustification: manualForm.manualJustification.trim(),
      licensePlate: manualForm.licensePlate.trim() || undefined,
      vehicleType: manualForm.vehicleType ?? undefined,
      vehicleBrand: manualForm.vehicleBrand.trim() || undefined,
      vehicleModel: manualForm.vehicleModel.trim() || undefined,
      vehicleColor: manualForm.vehicleColor.trim() || undefined,
      notes: manualForm.notes.trim() || undefined,
    });

    notify.success('Acceso manual autorizado y registrado en bitácora');
    manualForm.visitorId = null;
    manualForm.newVisitorFullName = '';
    manualForm.newVisitorPhone = '';
    manualForm.newVisitorDocumentType = '';
    manualForm.newVisitorDocumentLast4 = '';
    manualForm.manualJustification = '';
    manualForm.licensePlate = '';
    manualForm.vehicleType = null;
    manualForm.vehicleBrand = '';
    manualForm.vehicleModel = '';
    manualForm.vehicleColor = '';
    manualForm.notes = '';

    await Promise.all([loadSummary(), loadInside(), loadHistory(), loadCatalogs()]);
    activeTab.value = 'exits';
  } catch (err) {
    manualError.value = extractApiError(err, 'No se pudo registrar el acceso manual');
  } finally {
    submittingManual.value = false;
  }
}

function onInsidePage(ev: DataTablePageEvent) {
  insidePage.value = ev.page + 1;
  insideLimit.value = ev.rows;
  void loadInside();
}

function onHistoryPage(ev: DataTablePageEvent) {
  historyPage.value = ev.page + 1;
  historyLimit.value = ev.rows;
  void loadHistory();
}

function applyHistoryFilters() {
  historyPage.value = 1;
  void loadHistory();
}

function resetHistoryFilters() {
  historyFilters.search = '';
  historyFilters.direction = null;
  historyFilters.method = null;
  historyFilters.result = null;
  historyFilters.dateFrom = '';
  historyFilters.dateTo = '';
  historyPage.value = 1;
  void loadHistory();
}

function openDetail(ev: AccessEventDto) {
  selectedEvent.value = ev;
  detailVisible.value = true;
}

watch(activeTab, (tab) => {
  if (tab !== 'qr' && cameraActive.value) {
    void stopCamera();
  }
});

watch(
  () => auth.activeResidentialId,
  () => {
    void loadInitialData();
  },
);

let offRealtimeEntry: (() => void) | null = null;
let offRealtimeExit: (() => void) | null = null;
let offRealtimeDenied: (() => void) | null = null;

onMounted(() => {
  void loadInitialData();
  const refreshShift = () => {
    if (!auth.activeResidentialId) return;
    void Promise.all([loadSummary(), loadInside(), loadHistory()]);
  };
  offRealtimeEntry = realtimeService.on('access.entry.authorized', refreshShift);
  offRealtimeExit = realtimeService.on('access.exit.registered', refreshShift);
  offRealtimeDenied = realtimeService.on('access.entry.denied', refreshShift);
});

onBeforeUnmount(() => {
  offRealtimeEntry?.();
  offRealtimeExit?.();
  offRealtimeDenied?.();
  void stopCamera();
});
</script>

<template>
  <div class="space-y-6">
    <PageHeader
      title="Control de acceso — Caseta"
      subtitle="Registro atómico de entradas QR, salidas de visitantes, accesos manuales justificados e historial del turno."
    >
      <template #actions>
        <div class="flex flex-wrap items-center gap-2">
          <Select
            v-if="accessPoints.length > 0"
            v-model="selectedAccessPointId"
            :options="accessPoints"
            option-label="name"
            option-value="id"
            placeholder="Punto de acceso"
            class="w-56"
          />
          <Button
            label="Actualizar"
            icon="pi pi-refresh"
            severity="secondary"
            outlined
            size="small"
            :loading="loadingSummary"
            @click="loadInitialData"
          />
        </div>
      </template>
    </PageHeader>

    <EmptyState
      v-if="!auth.activeResidentialId"
      icon="pi pi-building"
      title="Seleccione un residencial activo"
      description="El control de acceso requiere operar sobre un residencial específico para garantizar el aislamiento multi-tenant."
    />

    <template v-else>
      <!-- Aviso si no existen puntos de acceso configurados -->
      <Message v-if="accessPoints.length === 0" severity="warn" :closable="false">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <span class="text-sm">
            No hay puntos de acceso configurados para este residencial. Se requiere al menos un punto
            de acceso activo para registrar entradas y salidas.
          </span>
          <Button
            v-if="canInitAccessPoint"
            label="Inicializar Acceso Principal"
            icon="pi pi-plus-circle"
            size="small"
            :loading="initializingPoint"
            @click="handleInitDefaultPoint"
          />
        </div>
      </Message>

      <!-- KPIs del turno -->
      <div class="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <div class="rounded-xl border border-slate-200 bg-white p-4">
          <div class="flex items-center justify-between">
            <span class="text-xs font-medium uppercase tracking-wide text-slate-500">
              Entradas hoy
            </span>
            <i class="pi pi-sign-in text-emerald-600" />
          </div>
          <p class="mt-2 text-2xl font-bold text-slate-900">{{ summary?.todayEntries ?? 0 }}</p>
          <p class="mt-1 text-xs text-slate-500">
            Manuales hoy: {{ summary?.todayManualEntries ?? 0 }}
          </p>
        </div>

        <div class="rounded-xl border border-slate-200 bg-white p-4">
          <div class="flex items-center justify-between">
            <span class="text-xs font-medium uppercase tracking-wide text-slate-500">
              Salidas hoy
            </span>
            <i class="pi pi-sign-out text-blue-600" />
          </div>
          <p class="mt-2 text-2xl font-bold text-slate-900">{{ summary?.todayExits ?? 0 }}</p>
          <p class="mt-1 text-xs text-slate-500">Movimientos cerrados</p>
        </div>

        <div class="rounded-xl border border-slate-200 bg-white p-4">
          <div class="flex items-center justify-between">
            <span class="text-xs font-medium uppercase tracking-wide text-slate-500">
              Visitantes dentro
            </span>
            <i class="pi pi-users text-indigo-600" />
          </div>
          <p class="mt-2 text-2xl font-bold text-indigo-700">{{ summary?.visitorsInside ?? 0 }}</p>
          <p class="mt-1 text-xs text-slate-500">Pendientes de salida</p>
        </div>

        <div class="rounded-xl border border-slate-200 bg-white p-4">
          <div class="flex items-center justify-between">
            <span class="text-xs font-medium uppercase tracking-wide text-slate-500">
              Rechazos hoy
            </span>
            <i class="pi pi-ban text-red-600" />
          </div>
          <p class="mt-2 text-2xl font-bold text-red-700">{{ summary?.todayDenied ?? 0 }}</p>
          <p class="mt-1 text-xs text-slate-500">Intentos denegados</p>
        </div>
      </div>

      <!-- Barra de pestañas optimizada para tablet/móvil -->
      <div class="flex flex-wrap gap-2 rounded-xl border border-slate-200 bg-white p-2">
        <Button
          label="Entrada QR"
          icon="pi pi-qrcode"
          :severity="activeTab === 'qr' ? undefined : 'secondary'"
          :text="activeTab !== 'qr'"
          @click="activeTab = 'qr'"
        />
        <Button
          :label="`Registrar salida (${summary?.visitorsInside ?? insideTotal})`"
          icon="pi pi-sign-out"
          :severity="activeTab === 'exits' ? undefined : 'secondary'"
          :text="activeTab !== 'exits'"
          @click="activeTab = 'exits'"
        />
        <Button
          v-if="canRegisterManual"
          label="Acceso manual"
          icon="pi pi-shield"
          :severity="activeTab === 'manual' ? undefined : 'secondary'"
          :text="activeTab !== 'manual'"
          @click="activeTab = 'manual'"
        />
        <Button
          label="Historial del turno"
          icon="pi pi-history"
          :severity="activeTab === 'history' ? undefined : 'secondary'"
          :text="activeTab !== 'history'"
          @click="activeTab = 'history'"
        />
      </div>

      <!-- ==================== TAB 1: ENTRADA QR ==================== -->
      <div v-if="activeTab === 'qr'" class="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div class="space-y-5 rounded-xl border border-slate-200 bg-white p-5">
          <div>
            <h2 class="text-base font-semibold text-slate-900">Escaneo QR y registro de entrada</h2>
            <p class="mt-1 text-xs text-slate-500">
              Valida la invitación y registra el evento de entrada dentro de la misma transacción en
              el servidor.
            </p>
          </div>

          <div
            :id="SCANNER_ELEMENT_ID"
            class="overflow-hidden rounded-xl border border-dashed border-slate-300 bg-slate-950/95"
            :class="cameraActive ? 'min-h-[260px]' : 'flex min-h-[140px] items-center justify-center'"
          >
            <div v-if="!cameraActive" class="px-4 py-6 text-center text-slate-400">
              <i class="pi pi-camera text-2xl" />
              <p class="mt-2 text-xs">Cámara inactiva</p>
            </div>
          </div>

          <Message v-if="cameraError" severity="warn" :closable="false">{{ cameraError }}</Message>

          <div class="flex flex-wrap gap-2">
            <Button
              v-if="!cameraActive"
              label="Activar cámara"
              icon="pi pi-camera"
              :disabled="!canRegisterEntry || !selectedAccessPointId"
              @click="startCamera"
            />
            <Button
              v-else
              label="Detener cámara"
              icon="pi pi-stop-circle"
              severity="danger"
              outlined
              @click="stopCamera"
            />
          </div>

          <div class="space-y-3 border-t border-slate-100 pt-4">
            <label class="block text-xs font-semibold uppercase tracking-wide text-slate-600">
              Captura manual del token QR
            </label>
            <InputText
              v-model="qrForm.token"
              placeholder="Pegue o capture el token QR"
              class="w-full font-mono text-sm"
              autocomplete="off"
              @keyup.enter="submitQrEntry()"
            />
            <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <InputText
                v-model="qrForm.licensePlate"
                placeholder="Placas observadas (opcional)"
                class="w-full"
              />
              <InputText
                v-model="qrForm.notes"
                placeholder="Observaciones (opcional)"
                class="w-full"
              />
            </div>
            <Button
              label="Validar y registrar entrada"
              icon="pi pi-check-circle"
              class="w-full"
              :loading="submittingQr"
              :disabled="!canRegisterEntry || !selectedAccessPointId || !qrForm.token.trim()"
              @click="submitQrEntry()"
            />
          </div>

          <Message v-if="qrError" severity="error" :closable="false">{{ qrError }}</Message>
        </div>

        <!-- Panel de resultado + últimos movimientos -->
        <div class="space-y-5">
          <div class="rounded-xl border border-slate-200 bg-white p-5">
            <h2 class="text-base font-semibold text-slate-900">Resultado de la operación</h2>

            <div
              v-if="!qrOutcome"
              class="mt-4 flex min-h-[200px] flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 p-6 text-center text-slate-400"
            >
              <i class="pi pi-shield text-3xl" />
              <p class="mt-2 text-sm font-medium text-slate-600">Esperando escaneo QR</p>
              <p class="mt-1 text-xs">
                Los rechazos también quedan registrados automáticamente en el historial sin consumir
                invitaciones.
              </p>
            </div>

            <div
              v-else-if="qrResultVisual"
              class="mt-4 space-y-4 rounded-xl border p-5"
              :class="qrResultVisual.containerClass"
            >
              <div class="flex items-start justify-between gap-3">
                <div class="flex items-center gap-3">
                  <i :class="[qrResultVisual.icon, 'text-2xl']" />
                  <div>
                    <p class="text-sm font-bold tracking-wide text-slate-900">
                      {{ qrResultVisual.title }}
                    </p>
                    <p class="mt-0.5 text-sm text-slate-700">{{ qrOutcome.message }}</p>
                  </div>
                </div>
                <Tag
                  :value="ACCESS_RESULT_META[qrOutcome.result]?.label ?? qrOutcome.result"
                  :severity="qrResultVisual.badgeSeverity"
                />
              </div>

              <div
                v-if="qrOutcome.authorized && qrOutcome.invitation"
                class="grid grid-cols-1 gap-3 rounded-lg border border-white/80 bg-white/90 p-4 text-sm sm:grid-cols-2"
              >
                <div>
                  <p class="text-[11px] font-semibold uppercase text-slate-500">Visitante</p>
                  <p class="mt-0.5 font-semibold text-slate-900">
                    {{ qrOutcome.invitation.visitor.fullName }}
                  </p>
                </div>
                <div>
                  <p class="text-[11px] font-semibold uppercase text-slate-500">Vivienda destino</p>
                  <p class="mt-0.5 font-semibold text-slate-900">
                    {{ qrOutcome.invitation.property.identifier }}
                  </p>
                </div>
                <div>
                  <p class="text-[11px] font-semibold uppercase text-slate-500">Invitación</p>
                  <p class="mt-0.5 text-slate-800">
                    {{ INVITATION_TYPE_LABELS[qrOutcome.invitation.type] }} ·
                    {{ qrOutcome.invitation.entriesCount }}/{{ qrOutcome.invitation.maxEntries }}
                    usos
                  </p>
                </div>
                <div>
                  <p class="text-[11px] font-semibold uppercase text-slate-500">Acompañantes</p>
                  <p class="mt-0.5 text-slate-800">{{ qrOutcome.invitation.companionsCount }}</p>
                </div>
              </div>
            </div>
          </div>

          <!-- Últimos movimientos rápidos -->
          <div class="rounded-xl border border-slate-200 bg-white p-5">
            <h3 class="text-sm font-semibold text-slate-900">Últimos movimientos en caseta</h3>
            <div
              v-if="!summary || summary.recentEvents.length === 0"
              class="mt-3 text-xs text-slate-500"
            >
              Aún no hay movimientos registrados en este residencial.
            </div>
            <ul v-else class="mt-3 divide-y divide-slate-100">
              <li
                v-for="ev in summary.recentEvents.slice(0, 5)"
                :key="ev.id"
                class="flex items-center justify-between gap-2 py-2.5 text-xs"
              >
                <div class="min-w-0">
                  <p class="truncate font-medium text-slate-900">
                    {{ ev.visitor?.fullName ?? 'QR inválido' }}
                    <span v-if="ev.property" class="text-slate-500">
                      · {{ ev.property.identifier }}
                    </span>
                  </p>
                  <p class="text-slate-500">
                    {{ ACCESS_DIRECTION_LABELS[ev.direction] }} ({{
                      ACCESS_METHOD_LABELS[ev.method]
                    }}) · {{ formatRelativeTime(ev.occurredAt) }}
                  </p>
                </div>
                <Tag
                  :value="ACCESS_RESULT_META[ev.result]?.label ?? ev.result"
                  :severity="ACCESS_RESULT_META[ev.result]?.severity ?? 'secondary'"
                />
              </li>
            </ul>
          </div>
        </div>
      </div>

      <!-- ==================== TAB 2: REGISTRAR SALIDA ==================== -->
      <div
        v-else-if="activeTab === 'exits'"
        class="space-y-4 rounded-xl border border-slate-200 bg-white p-5"
      >
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 class="text-base font-semibold text-slate-900">
              Visitantes dentro del residencial
            </h2>
            <p class="text-xs text-slate-500">
              Entradas autorizadas pendientes de salida. Cada salida se vincula de forma única a su
              entrada.
            </p>
          </div>
          <div class="flex items-center gap-2">
            <InputText
              v-model="insideSearch"
              placeholder="Buscar por visitante, vivienda o placas"
              class="w-64"
              @keyup.enter="
                insidePage = 1;
                loadInside();
              "
            />
            <Button
              icon="pi pi-search"
              severity="secondary"
              outlined
              @click="
                insidePage = 1;
                loadInside();
              "
            />
          </div>
        </div>

        <DataTable
          :value="insideItems"
          :loading="loadingInside"
          lazy
          paginator
          :rows="insideLimit"
          :total-records="insideTotal"
          responsive-layout="scroll"
          @page="onInsidePage"
        >
          <template #empty>
            <div class="py-8 text-center text-sm text-slate-500">
              No hay visitantes con entrada pendiente de salida.
            </div>
          </template>
          <Column header="Visitante">
            <template #body="{ data }">
              <p class="font-medium text-slate-900">{{ data.visitor?.fullName ?? '—' }}</p>
              <p v-if="data.licensePlate" class="font-mono text-xs text-slate-500">
                Placas: {{ data.licensePlate }}
              </p>
            </template>
          </Column>
          <Column header="Vivienda">
            <template #body="{ data }">
              <span class="font-medium text-slate-800">{{ data.property?.identifier ?? '—' }}</span>
            </template>
          </Column>
          <Column header="Método">
            <template #body="{ data }">
              <Tag
                :value="ACCESS_METHOD_LABELS[data.method as AccessMethod] ?? data.method"
                :severity="data.method === 'MANUAL' ? 'warn' : 'info'"
              />
            </template>
          </Column>
          <Column header="Ingreso">
            <template #body="{ data }">
              <span class="text-sm text-slate-700">{{ formatDateTime(data.occurredAt) }}</span>
            </template>
          </Column>
          <Column header="Acciones" style="width: 11rem">
            <template #body="{ data }">
              <Button
                label="Registrar salida"
                icon="pi pi-sign-out"
                size="small"
                severity="success"
                :disabled="!canRegisterExit || !selectedAccessPointId"
                @click="openExitDialog(data)"
              />
            </template>
          </Column>
        </DataTable>
      </div>

      <!-- ==================== TAB 3: ACCESO MANUAL ==================== -->
      <div
        v-else-if="activeTab === 'manual'"
        class="mx-auto max-w-3xl space-y-5 rounded-xl border border-slate-200 bg-white p-6"
      >
        <div>
          <h2 class="text-base font-semibold text-slate-900">
            Autorización de acceso manual (con justificación obligatoria)
          </h2>
          <p class="mt-1 text-xs text-slate-500">
            Registra un ingreso manual auditado sin crear invitaciones QR ficticias.
          </p>
        </div>

        <Message v-if="manualError" severity="error" :closable="false">{{ manualError }}</Message>

        <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div class="sm:col-span-2">
            <label class="mb-1.5 block text-xs font-semibold text-slate-700">
              Vivienda de destino *
            </label>
            <Select
              v-model="manualForm.propertyId"
              :options="properties"
              option-label="identifier"
              option-value="id"
              filter
              placeholder="Seleccione vivienda activa"
              class="w-full"
            />
          </div>

          <div class="sm:col-span-2 flex gap-2">
            <Button
              label="Visitante nuevo"
              size="small"
              :severity="manualVisitorMode === 'new' ? undefined : 'secondary'"
              :outlined="manualVisitorMode !== 'new'"
              @click="manualVisitorMode = 'new'"
            />
            <Button
              label="Visitante existente"
              size="small"
              :severity="manualVisitorMode === 'existing' ? undefined : 'secondary'"
              :outlined="manualVisitorMode !== 'existing'"
              @click="manualVisitorMode = 'existing'"
            />
          </div>

          <template v-if="manualVisitorMode === 'existing'">
            <div class="sm:col-span-2">
              <label class="mb-1.5 block text-xs font-semibold text-slate-700">Visitante *</label>
              <Select
                v-model="manualForm.visitorId"
                :options="visitors"
                option-label="fullName"
                option-value="id"
                filter
                placeholder="Buscar visitante registrado"
                class="w-full"
              />
            </div>
          </template>

          <template v-else>
            <div>
              <label class="mb-1.5 block text-xs font-semibold text-slate-700">
                Nombre completo del visitante *
              </label>
              <InputText
                v-model="manualForm.newVisitorFullName"
                placeholder="Ej. Carlos Mendoza"
                class="w-full"
              />
            </div>
            <div>
              <label class="mb-1.5 block text-xs font-semibold text-slate-700">
                Teléfono (opcional)
              </label>
              <InputText
                v-model="manualForm.newVisitorPhone"
                placeholder="Ej. 8112345678"
                class="w-full"
              />
            </div>
            <div>
              <label class="mb-1.5 block text-xs font-semibold text-slate-700">
                Tipo de identificación (opcional)
              </label>
              <InputText
                v-model="manualForm.newVisitorDocumentType"
                placeholder="INE / Licencia"
                class="w-full"
              />
            </div>
            <div>
              <label class="mb-1.5 block text-xs font-semibold text-slate-700">
                Últimos 4 dígitos (opcional)
              </label>
              <InputText
                v-model="manualForm.newVisitorDocumentLast4"
                maxlength="4"
                placeholder="1234"
                class="w-full"
              />
            </div>
          </template>

          <div class="sm:col-span-2">
            <label class="mb-1.5 block text-xs font-semibold text-slate-700">
              Motivo / justificación de la autorización *
            </label>
            <Textarea
              v-model="manualForm.manualJustification"
              rows="3"
              placeholder="Ej. Confirmación telefónica con el propietario de la vivienda"
              class="w-full"
            />
          </div>

          <div>
            <label class="mb-1.5 block text-xs font-semibold text-slate-700">
              Placas del vehículo (opcional)
            </label>
            <InputText v-model="manualForm.licensePlate" placeholder="ABC-123-D" class="w-full" />
          </div>
          <div>
            <label class="mb-1.5 block text-xs font-semibold text-slate-700">
              Tipo de vehículo (opcional)
            </label>
            <Select
              v-model="manualForm.vehicleType"
              :options="vehicleTypeOptions"
              option-label="label"
              option-value="value"
              show-clear
              placeholder="Tipo"
              class="w-full"
            />
          </div>
          <div>
            <label class="mb-1.5 block text-xs font-semibold text-slate-700">Marca</label>
            <InputText v-model="manualForm.vehicleBrand" placeholder="Opcional" class="w-full" />
          </div>
          <div>
            <label class="mb-1.5 block text-xs font-semibold text-slate-700">Modelo / Color</label>
            <div class="flex gap-2">
              <InputText v-model="manualForm.vehicleModel" placeholder="Modelo" class="w-full" />
              <InputText v-model="manualForm.vehicleColor" placeholder="Color" class="w-full" />
            </div>
          </div>

          <div class="sm:col-span-2">
            <label class="mb-1.5 block text-xs font-semibold text-slate-700">Observaciones</label>
            <InputText v-model="manualForm.notes" placeholder="Opcional" class="w-full" />
          </div>
        </div>

        <div class="flex justify-end gap-2 border-t border-slate-100 pt-4">
          <Button
            label="Autorizar entrada manual"
            icon="pi pi-check"
            :loading="submittingManual"
            :disabled="!selectedAccessPointId"
            @click="submitManualEntry"
          />
        </div>
      </div>

      <!-- ==================== TAB 4: HISTORIAL DEL TURNO ==================== -->
      <div
        v-else-if="activeTab === 'history'"
        class="space-y-4 rounded-xl border border-slate-200 bg-white p-5"
      >
        <div class="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6">
          <InputText
            v-model="historyFilters.search"
            placeholder="Visitante, vivienda, placas..."
            class="lg:col-span-2"
            @keyup.enter="applyHistoryFilters"
          />
          <Select
            v-model="historyFilters.direction"
            :options="directionOptions"
            option-label="label"
            option-value="value"
            placeholder="Tipo"
          />
          <Select
            v-model="historyFilters.method"
            :options="methodOptions"
            option-label="label"
            option-value="value"
            placeholder="Método"
          />
          <Select
            v-model="historyFilters.result"
            :options="resultOptions"
            option-label="label"
            option-value="value"
            placeholder="Resultado"
          />
          <div class="flex gap-2">
            <Button label="Filtrar" icon="pi pi-search" size="small" @click="applyHistoryFilters" />
            <Button
              icon="pi pi-filter-slash"
              severity="secondary"
              outlined
              size="small"
              aria-label="Limpiar filtros"
              @click="resetHistoryFilters"
            />
          </div>
        </div>

        <DataTable
          :value="historyItems"
          :loading="loadingHistory"
          lazy
          paginator
          :rows="historyLimit"
          :total-records="historyTotal"
          responsive-layout="scroll"
          @page="onHistoryPage"
        >
          <template #empty>
            <div class="py-8 text-center text-sm text-slate-500">
              No se encontraron movimientos con los filtros aplicados.
            </div>
          </template>
          <Column header="Fecha y hora">
            <template #body="{ data }">
              <span class="text-xs text-slate-700">{{ formatDateTime(data.occurredAt) }}</span>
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
              <span class="text-xs font-medium text-slate-700">
                {{ ACCESS_METHOD_LABELS[data.method as AccessMethod] ?? data.method }}
              </span>
            </template>
          </Column>
          <Column header="Visitante">
            <template #body="{ data }">
              <span class="text-sm font-medium text-slate-900">
                {{ data.visitor?.fullName ?? 'No identificado' }}
              </span>
            </template>
          </Column>
          <Column header="Vivienda">
            <template #body="{ data }">
              <span class="text-sm text-slate-700">{{ data.property?.identifier ?? '—' }}</span>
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
          <Column header="Detalle" style="width: 6rem">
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
    </template>

    <!-- Diálogo de confirmación de salida -->
    <Dialog
      v-model:visible="exitDialogVisible"
      modal
      header="Confirmar registro de salida"
      :style="{ width: '28rem', maxWidth: '95vw' }"
    >
      <div v-if="exitTarget" class="space-y-4">
        <div class="rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm">
          <p class="font-semibold text-slate-900">{{ exitTarget.visitor?.fullName ?? 'Visitante' }}</p>
          <p class="text-xs text-slate-600">
            Vivienda: {{ exitTarget.property?.identifier ?? '—' }} · Ingreso:
            {{ formatDateTime(exitTarget.occurredAt) }}
          </p>
        </div>

        <div>
          <label class="mb-1 block text-xs font-semibold text-slate-700">Placas (opcional)</label>
          <InputText v-model="exitPlate" placeholder="Placas de salida" class="w-full" />
        </div>

        <div>
          <label class="mb-1 block text-xs font-semibold text-slate-700">
            Observaciones (opcional)
          </label>
          <InputText v-model="exitNotes" placeholder="Sin novedades" class="w-full" />
        </div>
      </div>

      <template #footer>
        <Button label="Cancelar" severity="secondary" outlined @click="exitDialogVisible = false" />
        <Button
          label="Confirmar salida"
          icon="pi pi-check"
          severity="success"
          :loading="submittingExit"
          @click="confirmExit"
        />
      </template>
    </Dialog>

    <AccessEventDetailModal v-model:visible="detailVisible" :event="selectedEvent" />
  </div>
</template>
