<script setup lang="ts">
import { onMounted, reactive, ref } from 'vue';
import { useRoute } from 'vue-router';
import DataTable, { type DataTablePageEvent } from 'primevue/datatable';
import Column from 'primevue/column';
import InputText from 'primevue/inputtext';
import Select from 'primevue/select';
import Checkbox from 'primevue/checkbox';
import Button from 'primevue/button';
import Dialog from 'primevue/dialog';
import Tag from 'primevue/tag';
import { useConfirm } from 'primevue/useconfirm';
import {
  PermissionCode,
  ResidentRelationship,
  type PropertyDto,
  type PropertyResidentDto,
  type UserSummaryDto,
} from '@sac/shared-types';
import { residentsService } from '@/services/residents.service';
import { propertiesService } from '@/services/properties.service';
import { usersService } from '@/services/users.service';
import { useAuthStore } from '@/stores/auth.store';
import { usePermissions } from '@/composables/usePermissions';
import { useNotifications } from '@/composables/useNotifications';
import {
  formatDate,
  getValidityBadge,
  RELATIONSHIP_LABELS,
  toDateInputValue,
} from '@/utils/formatters';
import PageHeader from '@/components/PageHeader.vue';
import EmptyState from '@/components/EmptyState.vue';

const route = useRoute();
const auth = useAuthStore();
const { can } = usePermissions();
const notify = useNotifications();
const confirm = useConfirm();

const loading = ref(false);
const saving = ref(false);
const items = ref<PropertyResidentDto[]>([]);
const total = ref(0);
const page = ref(1);
const rows = ref(10);
const properties = ref<PropertyDto[]>([]);
const users = ref<UserSummaryDto[]>([]);

const search = ref('');
const propertyFilter = ref<string | null>(
  typeof route.query.propertyId === 'string' ? route.query.propertyId : null,
);
const relationshipFilter = ref<ResidentRelationship | null>(null);
const statusFilter = ref<boolean | null>(null);
const onlyValid = ref(false);

const relationshipOptions = [
  { label: 'Propietario', value: ResidentRelationship.OWNER },
  { label: 'Familiar', value: ResidentRelationship.FAMILY },
  { label: 'Inquilino', value: ResidentRelationship.TENANT },
];

const statusOptions = [
  { label: 'Activos', value: true },
  { label: 'Inactivos', value: false },
];

const dialogVisible = ref(false);
const editingRow = ref<PropertyResidentDto | null>(null);
const dateError = ref('');

const form = reactive({
  propertyId: '',
  userId: '',
  relationship: ResidentRelationship.OWNER,
  isPrimary: false,
  canCreateInvitations: true,
  validFrom: '',
  validUntil: '',
});

async function loadCatalogs() {
  if (!auth.activeResidentialId) return;
  try {
    const [propRes, userRes] = await Promise.all([
      propertiesService.list({ isActive: true, limit: 100 }),
      can(PermissionCode.USERS_READ)
        ? usersService.list({ isActive: true, limit: 100 })
        : Promise.resolve({ items: [], total: 0, page: 1, limit: 100, totalPages: 1 }),
    ]);
    properties.value = propRes.items;
    users.value = userRes.items;
  } catch {
    // Catálogos opcionales según permisos del rol
  }
}

async function fetchResidents(resetPage = false) {
  if (!auth.activeResidentialId) return;
  if (resetPage) page.value = 1;
  loading.value = true;
  try {
    const res = await residentsService.list({
      propertyId: propertyFilter.value ?? undefined,
      relationship: relationshipFilter.value ?? undefined,
      isActive: statusFilter.value ?? undefined,
      onlyCurrentlyValid: onlyValid.value || undefined,
      search: search.value.trim() || undefined,
      page: page.value,
      limit: rows.value,
    });
    items.value = res.items;
    total.value = res.total;
  } catch (err) {
    notify.error(err, 'No se pudieron cargar los residentes');
  } finally {
    loading.value = false;
  }
}

function onPage(event: DataTablePageEvent) {
  page.value = event.page + 1;
  rows.value = event.rows;
  fetchResidents();
}

function openCreateDialog() {
  dateError.value = '';
  editingRow.value = null;
  Object.assign(form, {
    propertyId: propertyFilter.value ?? properties.value[0]?.id ?? '',
    userId: '',
    relationship: ResidentRelationship.OWNER,
    isPrimary: false,
    canCreateInvitations: true,
    validFrom: '',
    validUntil: '',
  });
  dialogVisible.value = true;
}

function openEditDialog(row: PropertyResidentDto) {
  dateError.value = '';
  editingRow.value = row;
  Object.assign(form, {
    propertyId: row.propertyId,
    userId: row.userId,
    relationship: row.relationship,
    isPrimary: row.isPrimary,
    canCreateInvitations: row.canCreateInvitations,
    validFrom: toDateInputValue(row.validFrom),
    validUntil: toDateInputValue(row.validUntil),
  });
  dialogVisible.value = true;
}

function toIsoDate(value: string): string | null {
  if (!value.trim()) return null;
  return new Date(`${value}T00:00:00.000Z`).toISOString();
}

async function saveResident() {
  dateError.value = '';
  if (form.validFrom && form.validUntil && form.validUntil <= form.validFrom) {
    dateError.value = 'La fecha fin de vigencia debe ser posterior a la fecha de inicio';
    return;
  }

  saving.value = true;
  try {
    if (editingRow.value) {
      await residentsService.update(editingRow.value.id, {
        relationship: form.relationship,
        isPrimary: form.isPrimary,
        canCreateInvitations: form.canCreateInvitations,
        validFrom: toIsoDate(form.validFrom),
        validUntil: toIsoDate(form.validUntil),
      });
      notify.success('Residente actualizado correctamente');
    } else {
      if (!form.propertyId || !form.userId) {
        notify.error('Debe seleccionar una vivienda y un usuario');
        return;
      }
      await residentsService.create({
        propertyId: form.propertyId,
        userId: form.userId,
        relationship: form.relationship,
        isPrimary: form.isPrimary,
        canCreateInvitations: form.canCreateInvitations,
        validFrom: toIsoDate(form.validFrom),
        validUntil: toIsoDate(form.validUntil),
      });
      notify.success('Residente asociado a la vivienda');
    }
    dialogVisible.value = false;
    await fetchResidents();
  } catch (err) {
    notify.error(err, 'No se pudo guardar la asociación');
  } finally {
    saving.value = false;
  }
}

function confirmToggleStatus(row: PropertyResidentDto) {
  const nextStatus = !row.isActive;
  confirm.require({
    header: nextStatus ? 'Reactivar residente' : 'Desactivar residente (baja lógica)',
    message: `¿Desea ${nextStatus ? 'reactivar' : 'desactivar'} a ${row.user?.firstName} ${row.user?.lastName} en la vivienda ${row.property?.identifier}?`,
    icon: 'pi pi-exclamation-triangle',
    acceptLabel: nextStatus ? 'Reactivar' : 'Desactivar',
    rejectLabel: 'Cancelar',
    acceptClass: nextStatus ? '' : 'p-button-danger',
    accept: async () => {
      try {
        await residentsService.toggleStatus(row.id, nextStatus);
        notify.success(`Residente ${nextStatus ? 'reactivado' : 'desactivado'}`);
        await fetchResidents();
      } catch (err) {
        notify.error(err, 'No se pudo cambiar el estado del residente');
      }
    },
  });
}

onMounted(async () => {
  await Promise.all([loadCatalogs(), fetchResidents()]);
});
</script>

<template>
  <div>
    <PageHeader
      title="Residentes"
      :subtitle="`Propietarios, familiares e inquilinos por vivienda · ${auth.activeResidentialName}`"
    >
      <template #actions>
        <Button
          v-if="auth.activeResidentialId && can(PermissionCode.RESIDENTS_CREATE)"
          label="Asociar residente"
          icon="pi pi-user-plus"
          size="small"
          @click="openCreateDialog"
        />
      </template>
    </PageHeader>

    <EmptyState
      v-if="!auth.activeResidentialId"
      icon="pi pi-id-card"
      title="Selecciona un residencial activo"
      description="Para administrar residentes asociados a viviendas debes seleccionar un residencial en el encabezado."
    />

    <div v-else class="rounded-xl border border-slate-200 bg-white">
      <div
        class="flex flex-col gap-3 border-b border-slate-100 p-4 lg:flex-row lg:items-center lg:justify-between"
      >
        <div class="flex flex-1 flex-wrap items-center gap-2">
          <InputText
            v-model="search"
            placeholder="Buscar residente o vivienda..."
            class="w-full sm:w-56"
            size="small"
            @keyup.enter="fetchResidents(true)"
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
            @change="fetchResidents(true)"
          />
          <Select
            v-model="relationshipFilter"
            :options="relationshipOptions"
            option-label="label"
            option-value="value"
            placeholder="Relación"
            show-clear
            class="w-full sm:w-36"
            size="small"
            @change="fetchResidents(true)"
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
            @change="fetchResidents(true)"
          />
          <label class="inline-flex items-center gap-1.5 text-xs text-slate-600 pl-1">
            <Checkbox v-model="onlyValid" binary @change="fetchResidents(true)" />
            Solo vigentes
          </label>
        </div>
        <div class="flex items-center gap-2">
          <span class="text-xs text-slate-500">{{ total }} registros</span>
          <Button
            icon="pi pi-search"
            label="Filtrar"
            severity="secondary"
            outlined
            size="small"
            @click="fetchResidents(true)"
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
        <Column header="Residente">
          <template #body="{ data }">
            <div>
              <p class="font-medium text-slate-900">
                {{ data.user?.firstName }} {{ data.user?.lastName }}
              </p>
              <p class="text-xs text-slate-500">{{ data.user?.email }}</p>
            </div>
          </template>
        </Column>
        <Column header="Vivienda">
          <template #body="{ data }">
            <span class="font-semibold text-slate-800">{{ data.property?.identifier }}</span>
          </template>
        </Column>
        <Column header="Relación">
          <template #body="{ data }">
            <div class="flex flex-wrap items-center gap-1">
              <Tag
                :value="
                  RELATIONSHIP_LABELS[data.relationship as ResidentRelationship] ??
                  data.relationship
                "
                severity="info"
              />
              <Tag v-if="data.isPrimary" value="Principal" severity="success" />
            </div>
          </template>
        </Column>
        <Column header="Vigencia">
          <template #body="{ data }">
            <div class="space-y-1">
              <Tag
                :value="getValidityBadge(data.isActive, data.validFrom, data.validUntil).label"
                :severity="getValidityBadge(data.isActive, data.validFrom, data.validUntil).severity"
              />
              <p v-if="data.validFrom || data.validUntil" class="text-[11px] text-slate-500">
                {{ formatDate(data.validFrom) }} → {{ formatDate(data.validUntil) }}
              </p>
            </div>
          </template>
        </Column>
        <Column header="Invitaciones QR">
          <template #body="{ data }">
            <Tag
              :value="data.canCreateInvitations ? 'Autorizado' : 'Restringido'"
              :severity="data.canCreateInvitations ? 'success' : 'secondary'"
            />
          </template>
        </Column>
        <Column header="Acciones" style="width: 9rem">
          <template #body="{ data }">
            <div class="flex items-center gap-1">
              <Button
                v-if="can(PermissionCode.RESIDENTS_UPDATE)"
                icon="pi pi-pencil"
                severity="secondary"
                text
                rounded
                size="small"
                @click="openEditDialog(data)"
              />
              <Button
                v-if="can(PermissionCode.RESIDENTS_UPDATE) || can(PermissionCode.RESIDENTS_DELETE)"
                :icon="data.isActive ? 'pi pi-ban' : 'pi pi-check-circle'"
                :severity="data.isActive ? 'danger' : 'success'"
                text
                rounded
                size="small"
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
      :header="editingRow ? 'Editar residente en vivienda' : 'Asociar residente a vivienda'"
      :style="{ width: '32rem', maxWidth: '95vw' }"
    >
      <div class="space-y-4">
        <div v-if="!editingRow">
          <label class="mb-1 block text-xs font-medium text-slate-700">Vivienda *</label>
          <Select
            v-model="form.propertyId"
            :options="properties"
            option-label="identifier"
            option-value="id"
            placeholder="Seleccionar vivienda"
            filter
            class="w-full"
          />
        </div>
        <div v-if="!editingRow">
          <label class="mb-1 block text-xs font-medium text-slate-700">Usuario del residencial *</label>
          <Select
            v-model="form.userId"
            :options="users"
            :option-label="(u: UserSummaryDto) => `${u.firstName} ${u.lastName} (${u.email})`"
            option-value="id"
            placeholder="Seleccionar usuario"
            filter
            class="w-full"
          />
        </div>
        <div>
          <label class="mb-1 block text-xs font-medium text-slate-700">Tipo de relación *</label>
          <Select
            v-model="form.relationship"
            :options="relationshipOptions"
            option-label="label"
            option-value="value"
            class="w-full"
          />
        </div>
        <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label class="mb-1 block text-xs font-medium text-slate-700">Vigente desde</label>
            <InputText v-model="form.validFrom" type="date" class="w-full" />
          </div>
          <div>
            <label class="mb-1 block text-xs font-medium text-slate-700">Vigente hasta</label>
            <InputText v-model="form.validUntil" type="date" class="w-full" />
          </div>
        </div>
        <small v-if="dateError" class="block text-xs text-red-600">{{ dateError }}</small>

        <div class="flex items-center gap-2 pt-1">
          <Checkbox v-model="form.isPrimary" input-id="is-primary" binary />
          <label for="is-primary" class="text-sm text-slate-700">
            Establecer como residente principal de la vivienda
          </label>
        </div>
        <div class="flex items-center gap-2">
          <Checkbox v-model="form.canCreateInvitations" input-id="can-invite" binary />
          <label for="can-invite" class="text-sm text-slate-700">
            Permitir generar invitaciones y códigos QR
          </label>
        </div>
      </div>

      <template #footer>
        <Button label="Cancelar" severity="secondary" text @click="dialogVisible = false" />
        <Button label="Guardar" :loading="saving" @click="saveResident" />
      </template>
    </Dialog>
  </div>
</template>
