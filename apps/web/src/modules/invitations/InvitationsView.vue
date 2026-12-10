<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue';
import DataTable, { type DataTablePageEvent } from 'primevue/datatable';
import Column from 'primevue/column';
import InputText from 'primevue/inputtext';
import InputNumber from 'primevue/inputnumber';
import Select from 'primevue/select';
import Textarea from 'primevue/textarea';
import Checkbox from 'primevue/checkbox';
import Button from 'primevue/button';
import Dialog from 'primevue/dialog';
import Tag from 'primevue/tag';
import Message from 'primevue/message';
import { useConfirm } from 'primevue/useconfirm';
import {
  InvitationStatus,
  InvitationType,
  PermissionCode,
  VehicleType,
  type InvitationDto,
  type InvitationQrMetaResponse,
  type PropertyDto,
  type VisitorDto,
} from '@sac/shared-types';
import { invitationsService } from '@/services/invitations.service';
import { propertiesService } from '@/services/properties.service';
import { visitorsService } from '@/services/visitors.service';
import { useAuthStore } from '@/stores/auth.store';
import { usePermissions } from '@/composables/usePermissions';
import { useNotifications } from '@/composables/useNotifications';
import {
  formatDateTime,
  INVITATION_STATUS_META,
  INVITATION_TYPE_LABELS,
} from '@/utils/formatters';
import PageHeader from '@/components/PageHeader.vue';
import EmptyState from '@/components/EmptyState.vue';
import QrCodeModal from '@/components/QrCodeModal.vue';

const auth = useAuthStore();
const { can } = usePermissions();
const notify = useNotifications();
const confirm = useConfirm();

const loading = ref(false);
const saving = ref(false);
const items = ref<InvitationDto[]>([]);
const properties = ref<PropertyDto[]>([]);
const visitors = ref<VisitorDto[]>([]);

const total = ref(0);
const page = ref(1);
const rows = ref(10);

const search = ref('');
const statusFilter = ref<InvitationStatus | null>(null);
const typeFilter = ref<InvitationType | null>(null);
const propertyFilter = ref<string | null>(null);

const typeOptions = [
  { label: 'Uso único', value: InvitationType.SINGLE_USE },
  { label: 'Múltiple uso', value: InvitationType.MULTIPLE_USE },
];

const statusOptions = [
  { label: 'Activa', value: InvitationStatus.ACTIVE },
  { label: 'Programada', value: InvitationStatus.PENDING },
  { label: 'Utilizada', value: InvitationStatus.USED },
  { label: 'Vencida', value: InvitationStatus.EXPIRED },
  { label: 'Revocada', value: InvitationStatus.REVOKED },
];

const vehicleTypeOptions = [
  { label: 'Automóvil', value: VehicleType.CAR },
  { label: 'SUV / Camioneta', value: VehicleType.SUV },
  { label: 'Pickup', value: VehicleType.PICKUP },
  { label: 'Motocicleta', value: VehicleType.MOTORCYCLE },
  { label: 'Van', value: VehicleType.VAN },
  { label: 'Otro', value: VehicleType.OTHER },
];

const createDialogVisible = ref(false);
const createNewVisitorMode = ref(false);
const includeVehicle = ref(false);
const formErrors = reactive<Record<string, string>>({});

// QR modal (token en memoria únicamente, nunca persistido)
const qrModalVisible = ref(false);
const qrModalInvitation = ref<InvitationDto | null>(null);
const qrModalToken = ref<string | null>(null);

// QR info/regenerate dialog
const qrInfoVisible = ref(false);
const qrInfoMeta = ref<InvitationQrMetaResponse | null>(null);
const qrInfoInvitation = ref<InvitationDto | null>(null);
const regenerating = ref(false);

const form = reactive({
  propertyId: '',
  visitorId: '',
  newVisitorName: '',
  newVisitorPhone: '',
  newVisitorDocumentType: '',
  newVisitorDocumentLast4: '',
  type: InvitationType.SINGLE_USE,
  validFrom: '',
  validUntil: '',
  maxEntries: 1,
  companionsCount: 0,
  purpose: '',
  notes: '',
  licensePlate: '',
  vehicleType: VehicleType.CAR,
  vehicleBrand: '',
  vehicleModel: '',
  vehicleColor: '',
});

const isMultipleUse = computed(() => form.type === InvitationType.MULTIPLE_USE);

function toLocalDateTimeInput(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

async function loadCatalogs() {
  if (!auth.activeResidentialId) return;
  try {
    const [propRes, visRes] = await Promise.all([
      propertiesService.list({ isActive: true, limit: 100 }),
      can(PermissionCode.VISITORS_READ)
        ? visitorsService.list({ isActive: true, limit: 100 })
        : Promise.resolve({ items: [], total: 0, page: 1, limit: 100, totalPages: 1 }),
    ]);
    properties.value = propRes.items;
    visitors.value = visRes.items;
  } catch {
    // Catálogos opcionales según permisos
  }
}

async function fetchInvitations(resetPage = false) {
  if (!auth.activeResidentialId) return;
  if (resetPage) page.value = 1;
  loading.value = true;
  try {
    const res = await invitationsService.list({
      search: search.value.trim() || undefined,
      status: statusFilter.value ?? undefined,
      type: typeFilter.value ?? undefined,
      propertyId: propertyFilter.value ?? undefined,
      page: page.value,
      limit: rows.value,
    });
    items.value = res.items;
    total.value = res.total;
  } catch (err) {
    notify.error(err, 'No se pudieron cargar las invitaciones');
  } finally {
    loading.value = false;
  }
}

function onPage(event: DataTablePageEvent) {
  page.value = event.page + 1;
  rows.value = event.rows;
  fetchInvitations();
}

function clearErrors() {
  Object.keys(formErrors).forEach((k) => delete formErrors[k]);
}

function openCreateDialog() {
  clearErrors();
  const now = new Date();
  const plus8Hours = new Date(now.getTime() + 8 * 60 * 60 * 1000);
  createNewVisitorMode.value = visitors.value.length === 0;
  includeVehicle.value = false;
  Object.assign(form, {
    propertyId: properties.value[0]?.id ?? '',
    visitorId: visitors.value[0]?.id ?? '',
    newVisitorName: '',
    newVisitorPhone: '',
    newVisitorDocumentType: '',
    newVisitorDocumentLast4: '',
    type: InvitationType.SINGLE_USE,
    validFrom: toLocalDateTimeInput(now),
    validUntil: toLocalDateTimeInput(plus8Hours),
    maxEntries: 1,
    companionsCount: 0,
    purpose: '',
    notes: '',
    licensePlate: '',
    vehicleType: VehicleType.CAR,
    vehicleBrand: '',
    vehicleModel: '',
    vehicleColor: '',
  });
  createDialogVisible.value = true;
}

function validateCreate(): boolean {
  clearErrors();
  if (!form.propertyId) formErrors.propertyId = 'Seleccione una vivienda';
  if (createNewVisitorMode.value) {
    if (form.newVisitorName.trim().length < 2) {
      formErrors.newVisitorName = 'Nombre del visitante obligatorio';
    }
  } else if (!form.visitorId) {
    formErrors.visitorId = 'Seleccione un visitante';
  }

  const fromDate = new Date(form.validFrom);
  const untilDate = new Date(form.validUntil);
  if (!form.validFrom || Number.isNaN(fromDate.getTime())) {
    formErrors.validFrom = 'Fecha de inicio inválida';
  }
  if (!form.validUntil || Number.isNaN(untilDate.getTime())) {
    formErrors.validUntil = 'Fecha de vencimiento inválida';
  }
  if (!formErrors.validFrom && !formErrors.validUntil && untilDate <= fromDate) {
    formErrors.validUntil = 'El vencimiento debe ser posterior a la fecha de inicio';
  }
  if (form.type === InvitationType.MULTIPLE_USE && (form.maxEntries < 2 || form.maxEntries > 50)) {
    formErrors.maxEntries = 'Indique entre 2 y 50 usos permitidos';
  }
  if (includeVehicle.value && form.licensePlate.trim().length < 4) {
    formErrors.licensePlate = 'Ingrese una placa válida (mín. 4 caracteres)';
  }
  return Object.keys(formErrors).length === 0;
}

async function submitInvitation() {
  if (!validateCreate()) return;
  saving.value = true;
  try {
    const res = await invitationsService.create({
      propertyId: form.propertyId,
      ...(createNewVisitorMode.value
        ? {
            newVisitor: {
              fullName: form.newVisitorName.trim(),
              phone: form.newVisitorPhone.trim() || undefined,
              documentType: form.newVisitorDocumentType.trim() || undefined,
              documentLast4: form.newVisitorDocumentLast4.trim().slice(-4) || undefined,
            },
          }
        : { visitorId: form.visitorId }),
      type: form.type,
      validFrom: new Date(form.validFrom).toISOString(),
      validUntil: new Date(form.validUntil).toISOString(),
      maxEntries: form.type === InvitationType.SINGLE_USE ? 1 : form.maxEntries,
      companionsCount: form.companionsCount,
      purpose: form.purpose.trim() || undefined,
      notes: form.notes.trim() || undefined,
      vehicle: includeVehicle.value
        ? {
            licensePlate: form.licensePlate.trim().toUpperCase(),
            vehicleType: form.vehicleType,
            brand: form.vehicleBrand.trim() || undefined,
            model: form.vehicleModel.trim() || undefined,
            color: form.vehicleColor.trim() || undefined,
          }
        : undefined,
    });

    createDialogVisible.value = false;
    notify.success('Invitación creada y código QR generado');

    // Mostrar QR seguro únicamente en memoria tras la creación
    qrModalInvitation.value = res.invitation;
    qrModalToken.value = res.qrToken;
    qrModalVisible.value = true;

    await Promise.all([loadCatalogs(), fetchInvitations()]);
  } catch (err) {
    notify.error(err, 'No se pudo generar la invitación');
  } finally {
    saving.value = false;
  }
}

async function openQrInfo(row: InvitationDto) {
  qrInfoInvitation.value = row;
  qrInfoMeta.value = null;
  qrInfoVisible.value = true;
  try {
    qrInfoMeta.value = await invitationsService.getQrMeta(row.id);
  } catch (err) {
    notify.error(err, 'No se pudo consultar la información del QR');
    qrInfoVisible.value = false;
  }
}

async function handleRegenerateQr() {
  if (!qrInfoInvitation.value) return;
  regenerating.value = true;
  try {
    const res = await invitationsService.regenerateQr(qrInfoInvitation.value.id);
    qrInfoVisible.value = false;
    qrModalInvitation.value = res.invitation;
    qrModalToken.value = res.qrToken;
    qrModalVisible.value = true;
    notify.success('Nuevo código QR generado; el código anterior fue revocado');
  } catch (err) {
    notify.error(err, 'No se pudo regenerar el código QR');
  } finally {
    regenerating.value = false;
  }
}

function onQrModalVisibleChange(val: boolean) {
  qrModalVisible.value = val;
  if (!val) {
    // Limpiar el token de memoria al cerrar el diálogo
    qrModalToken.value = null;
    qrModalInvitation.value = null;
  }
}

function confirmRevoke(row: InvitationDto) {
  confirm.require({
    header: 'Revocar invitación QR',
    message: `¿Desea revocar la invitación de "${row.visitor?.fullName}" para ${row.property?.identifier}? El código QR dejará de funcionar de inmediato.`,
    icon: 'pi pi-exclamation-triangle',
    acceptLabel: 'Revocar',
    rejectLabel: 'Cancelar',
    acceptClass: 'p-button-danger',
    accept: async () => {
      try {
        await invitationsService.revoke(row.id);
        notify.success('Invitación revocada correctamente');
        await fetchInvitations();
      } catch (err) {
        notify.error(err, 'No se pudo revocar la invitación');
      }
    },
  });
}

function canRevokeRow(row: InvitationDto): boolean {
  return (
    can(PermissionCode.INVITATIONS_REVOKE) &&
    (row.effectiveStatus === InvitationStatus.ACTIVE ||
      row.effectiveStatus === InvitationStatus.PENDING)
  );
}

onMounted(async () => {
  await Promise.all([loadCatalogs(), fetchInvitations()]);
});
</script>

<template>
  <div>
    <PageHeader
      title="Invitaciones QR"
      :subtitle="`Autorización de visitantes con códigos QR seguros · ${auth.activeResidentialName}`"
    >
      <template #actions>
        <Button
          v-if="auth.activeResidentialId && can(PermissionCode.INVITATIONS_CREATE)"
          label="Nueva invitación"
          icon="pi pi-qrcode"
          size="small"
          @click="openCreateDialog"
        />
      </template>
    </PageHeader>

    <EmptyState
      v-if="!auth.activeResidentialId"
      icon="pi pi-qrcode"
      title="Selecciona un residencial activo"
      description="Para gestionar invitaciones QR debes seleccionar un residencial en el encabezado."
    />

    <div v-else class="rounded-xl border border-slate-200 bg-white">
      <div
        class="flex flex-col gap-3 border-b border-slate-100 p-4 lg:flex-row lg:items-center lg:justify-between"
      >
        <div class="flex flex-1 flex-wrap items-center gap-2">
          <InputText
            v-model="search"
            placeholder="Buscar visitante, vivienda o motivo..."
            class="w-full sm:w-56"
            size="small"
            @keyup.enter="fetchInvitations(true)"
          />
          <Select
            v-model="propertyFilter"
            :options="properties"
            option-label="identifier"
            option-value="id"
            placeholder="Vivienda"
            show-clear
            class="w-full sm:w-40"
            size="small"
            @change="fetchInvitations(true)"
          />
          <Select
            v-model="typeFilter"
            :options="typeOptions"
            option-label="label"
            option-value="value"
            placeholder="Tipo"
            show-clear
            class="w-full sm:w-36"
            size="small"
            @change="fetchInvitations(true)"
          />
          <Select
            v-model="statusFilter"
            :options="statusOptions"
            option-label="label"
            option-value="value"
            placeholder="Estado"
            show-clear
            class="w-full sm:w-36"
            size="small"
            @change="fetchInvitations(true)"
          />
        </div>
        <div class="flex items-center gap-2">
          <span class="text-xs text-slate-500">{{ total }} invitaciones</span>
          <Button
            icon="pi pi-search"
            label="Filtrar"
            severity="secondary"
            outlined
            size="small"
            @click="fetchInvitations(true)"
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
        <Column header="Visitante">
          <template #body="{ data }">
            <div>
              <p class="font-medium text-slate-900">{{ data.visitor?.fullName }}</p>
              <p v-if="data.purpose" class="text-xs text-slate-500">{{ data.purpose }}</p>
            </div>
          </template>
        </Column>
        <Column header="Vivienda">
          <template #body="{ data }">
            <div>
              <p class="font-semibold text-slate-800">{{ data.property?.identifier }}</p>
              <p v-if="data.createdBy" class="text-xs text-slate-500">
                {{ data.createdBy.firstName }} {{ data.createdBy.lastName }}
              </p>
            </div>
          </template>
        </Column>
        <Column header="Vigencia">
          <template #body="{ data }">
            <div class="text-xs text-slate-600">
              <p>{{ formatDateTime(data.validFrom) }}</p>
              <p class="text-slate-400">hasta {{ formatDateTime(data.validUntil) }}</p>
            </div>
          </template>
        </Column>
        <Column header="Tipo / Usos">
          <template #body="{ data }">
            <div class="space-y-1">
              <Tag
                :value="INVITATION_TYPE_LABELS[data.type as InvitationType] ?? data.type"
                severity="secondary"
              />
              <p class="text-xs font-medium text-slate-700">
                {{ data.entriesCount }} / {{ data.maxEntries }} usos
              </p>
            </div>
          </template>
        </Column>
        <Column header="Estado">
          <template #body="{ data }">
            <Tag
              :value="
                INVITATION_STATUS_META[data.effectiveStatus as InvitationStatus]?.label ??
                data.effectiveStatus
              "
              :severity="
                INVITATION_STATUS_META[data.effectiveStatus as InvitationStatus]?.severity ??
                'secondary'
              "
            />
          </template>
        </Column>
        <Column header="Acciones" style="width: 9rem">
          <template #body="{ data }">
            <div class="flex items-center gap-1">
              <Button
                icon="pi pi-qrcode"
                severity="info"
                text
                rounded
                size="small"
                title="Consultar / regenerar QR"
                @click="openQrInfo(data)"
              />
              <Button
                v-if="canRevokeRow(data)"
                icon="pi pi-ban"
                severity="danger"
                text
                rounded
                size="small"
                title="Revocar invitación"
                @click="confirmRevoke(data)"
              />
            </div>
          </template>
        </Column>
      </DataTable>
    </div>

    <!-- Create Invitation Dialog -->
    <Dialog
      v-model:visible="createDialogVisible"
      modal
      header="Generar invitación QR"
      :style="{ width: '38rem', maxWidth: '95vw' }"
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
            <label class="mb-1 block text-xs font-medium text-slate-700">Tipo de invitación *</label>
            <Select
              v-model="form.type"
              :options="typeOptions"
              option-label="label"
              option-value="value"
              class="w-full"
              @change="form.maxEntries = form.type === InvitationType.SINGLE_USE ? 1 : 3"
            />
          </div>
        </div>

        <!-- Visitor selection or inline creation -->
        <div class="space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-3.5">
          <div class="flex items-center justify-between">
            <span class="text-xs font-semibold uppercase tracking-wider text-slate-600">
              Visitante
            </span>
            <label class="inline-flex items-center gap-1.5 text-xs text-slate-700">
              <Checkbox v-model="createNewVisitorMode" binary />
              Registrar visitante nuevo
            </label>
          </div>

          <div v-if="!createNewVisitorMode">
            <Select
              v-model="form.visitorId"
              :options="visitors"
              :option-label="(v: VisitorDto) => `${v.fullName}${v.phone ? ` (${v.phone})` : ''}`"
              option-value="id"
              placeholder="Seleccionar visitante"
              filter
              class="w-full"
              :invalid="Boolean(formErrors.visitorId)"
            />
            <small v-if="formErrors.visitorId" class="text-xs text-red-600">
              {{ formErrors.visitorId }}
            </small>
          </div>

          <div v-else class="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div class="sm:col-span-2">
              <label class="mb-1 block text-xs font-medium text-slate-700">Nombre completo *</label>
              <InputText
                v-model="form.newVisitorName"
                class="w-full"
                :invalid="Boolean(formErrors.newVisitorName)"
              />
              <small v-if="formErrors.newVisitorName" class="text-xs text-red-600">
                {{ formErrors.newVisitorName }}
              </small>
            </div>
            <div>
              <label class="mb-1 block text-xs font-medium text-slate-700">Teléfono</label>
              <InputText v-model="form.newVisitorPhone" class="w-full" />
            </div>
            <div>
              <label class="mb-1 block text-xs font-medium text-slate-700">
                Documento (tipo / últimos 4)
              </label>
              <div class="flex gap-2">
                <InputText v-model="form.newVisitorDocumentType" placeholder="INE" class="w-1/2" />
                <InputText
                  v-model="form.newVisitorDocumentLast4"
                  maxlength="4"
                  placeholder="4821"
                  class="w-1/2 font-mono"
                />
              </div>
            </div>
          </div>
        </div>

        <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label class="mb-1 block text-xs font-medium text-slate-700">Inicio de vigencia *</label>
            <InputText
              v-model="form.validFrom"
              type="datetime-local"
              class="w-full"
              :invalid="Boolean(formErrors.validFrom)"
            />
            <small v-if="formErrors.validFrom" class="text-xs text-red-600">
              {{ formErrors.validFrom }}
            </small>
          </div>
          <div>
            <label class="mb-1 block text-xs font-medium text-slate-700">Vencimiento *</label>
            <InputText
              v-model="form.validUntil"
              type="datetime-local"
              class="w-full"
              :invalid="Boolean(formErrors.validUntil)"
            />
            <small v-if="formErrors.validUntil" class="text-xs text-red-600">
              {{ formErrors.validUntil }}
            </small>
          </div>
        </div>

        <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div v-if="isMultipleUse">
            <label class="mb-1 block text-xs font-medium text-slate-700">
              Máximo de usos (2–50) *
            </label>
            <InputNumber
              v-model="form.maxEntries"
              :min="2"
              :max="50"
              fluid
              :invalid="Boolean(formErrors.maxEntries)"
            />
            <small v-if="formErrors.maxEntries" class="text-xs text-red-600">
              {{ formErrors.maxEntries }}
            </small>
          </div>
          <div>
            <label class="mb-1 block text-xs font-medium text-slate-700">Acompañantes</label>
            <InputNumber v-model="form.companionsCount" :min="0" :max="30" fluid />
          </div>
        </div>

        <div>
          <label class="mb-1 block text-xs font-medium text-slate-700">Motivo de visita</label>
          <InputText v-model="form.purpose" class="w-full" placeholder="Visita familiar, entrega..." />
        </div>

        <div>
          <label class="mb-1 block text-xs font-medium text-slate-700">Observaciones</label>
          <Textarea v-model="form.notes" rows="2" class="w-full" />
        </div>

        <!-- Optional vehicle -->
        <div class="space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-3.5">
          <label class="inline-flex items-center gap-2 text-xs font-medium text-slate-800">
            <Checkbox v-model="includeVehicle" binary />
            Asociar vehículo del visitante (opcional)
          </label>
          <div v-if="includeVehicle" class="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label class="mb-1 block text-xs font-medium text-slate-700">Placas *</label>
              <InputText
                v-model="form.licensePlate"
                class="w-full font-mono uppercase"
                placeholder="GTO-555-Z"
                :invalid="Boolean(formErrors.licensePlate)"
              />
              <small v-if="formErrors.licensePlate" class="text-xs text-red-600">
                {{ formErrors.licensePlate }}
              </small>
            </div>
            <div>
              <label class="mb-1 block text-xs font-medium text-slate-700">Tipo</label>
              <Select
                v-model="form.vehicleType"
                :options="vehicleTypeOptions"
                option-label="label"
                option-value="value"
                class="w-full"
              />
            </div>
            <div>
              <label class="mb-1 block text-xs font-medium text-slate-700">Marca / Modelo</label>
              <InputText v-model="form.vehicleBrand" placeholder="Marca" class="w-full" />
            </div>
            <div>
              <label class="mb-1 block text-xs font-medium text-slate-700">Color</label>
              <InputText v-model="form.vehicleColor" placeholder="Color" class="w-full" />
            </div>
          </div>
        </div>
      </div>

      <template #footer>
        <Button label="Cancelar" severity="secondary" text @click="createDialogVisible = false" />
        <Button label="Generar invitación y QR" icon="pi pi-qrcode" :loading="saving" @click="submitInvitation" />
      </template>
    </Dialog>

    <!-- QR Metadata & Regenerate Dialog -->
    <Dialog
      v-model:visible="qrInfoVisible"
      modal
      header="Estado del código QR"
      :style="{ width: '28rem', maxWidth: '95vw' }"
    >
      <div v-if="qrInfoMeta" class="space-y-4">
        <Message severity="info" :closable="false">{{ qrInfoMeta.tokenNotice }}</Message>
        <div class="rounded-lg border border-slate-200 p-4 text-sm space-y-2">
          <div class="flex justify-between">
            <span class="text-slate-500">Estado:</span>
            <Tag
              :value="INVITATION_STATUS_META[qrInfoMeta.effectiveStatus]?.label ?? qrInfoMeta.effectiveStatus"
              :severity="INVITATION_STATUS_META[qrInfoMeta.effectiveStatus]?.severity ?? 'secondary'"
            />
          </div>
          <div class="flex justify-between">
            <span class="text-slate-500">Usos:</span>
            <span class="font-medium">{{ qrInfoMeta.entriesCount }} / {{ qrInfoMeta.maxEntries }}</span>
          </div>
          <div class="flex justify-between">
            <span class="text-slate-500">Token activo:</span>
            <span class="font-medium">{{ qrInfoMeta.hasActiveToken ? 'Sí' : 'No' }}</span>
          </div>
        </div>
      </div>
      <template #footer>
        <Button label="Cerrar" severity="secondary" text @click="qrInfoVisible = false" />
        <Button
          v-if="qrInfoMeta?.canRegenerate && can(PermissionCode.INVITATIONS_CREATE)"
          label="Regenerar y mostrar QR"
          icon="pi pi-refresh"
          :loading="regenerating"
          @click="handleRegenerateQr"
        />
      </template>
    </Dialog>

    <!-- Secure QR Display Modal -->
    <QrCodeModal
      :visible="qrModalVisible"
      :invitation="qrModalInvitation"
      :qr-token="qrModalToken"
      @update:visible="onQrModalVisibleChange"
    />
  </div>
</template>
