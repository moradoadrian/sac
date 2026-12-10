<script setup lang="ts">
import { onMounted, reactive, ref } from 'vue';
import { useRoute } from 'vue-router';
import DataTable, { type DataTablePageEvent } from 'primevue/datatable';
import Column from 'primevue/column';
import InputText from 'primevue/inputtext';
import Select from 'primevue/select';
import Textarea from 'primevue/textarea';
import Checkbox from 'primevue/checkbox';
import Button from 'primevue/button';
import Dialog from 'primevue/dialog';
import Tag from 'primevue/tag';
import { useConfirm } from 'primevue/useconfirm';
import {
  PermissionCode,
  type AuthorizedContactDto,
  type PropertyDto,
} from '@sac/shared-types';
import { authorizedContactsService } from '@/services/authorized-contacts.service';
import { propertiesService } from '@/services/properties.service';
import { useAuthStore } from '@/stores/auth.store';
import { usePermissions } from '@/composables/usePermissions';
import { useNotifications } from '@/composables/useNotifications';
import { formatDate, getValidityBadge, toDateInputValue } from '@/utils/formatters';
import PageHeader from '@/components/PageHeader.vue';
import EmptyState from '@/components/EmptyState.vue';

const route = useRoute();
const auth = useAuthStore();
const { can } = usePermissions();
const notify = useNotifications();
const confirm = useConfirm();

const loading = ref(false);
const saving = ref(false);
const items = ref<AuthorizedContactDto[]>([]);
const properties = ref<PropertyDto[]>([]);
const total = ref(0);
const page = ref(1);
const rows = ref(10);

const search = ref('');
const propertyFilter = ref<string | null>(
  typeof route.query.propertyId === 'string' ? route.query.propertyId : null,
);
const statusFilter = ref<boolean | null>(null);
const onlyValid = ref(false);

const statusOptions = [
  { label: 'Activos', value: true },
  { label: 'Inactivos', value: false },
];

const dialogVisible = ref(false);
const editingRow = ref<AuthorizedContactDto | null>(null);
const formErrors = reactive<Record<string, string>>({});

const form = reactive({
  propertyId: '',
  fullName: '',
  phone: '',
  email: '',
  relationship: '',
  notes: '',
  validFrom: '',
  validUntil: '',
});

async function loadProperties() {
  if (!auth.activeResidentialId) return;
  try {
    const res = await propertiesService.list({ isActive: true, limit: 100 });
    properties.value = res.items;
  } catch {
    // Opcional según rol
  }
}

async function fetchContacts(resetPage = false) {
  if (!auth.activeResidentialId) return;
  if (resetPage) page.value = 1;
  loading.value = true;
  try {
    const res = await authorizedContactsService.list({
      propertyId: propertyFilter.value ?? undefined,
      search: search.value.trim() || undefined,
      isActive: statusFilter.value ?? undefined,
      onlyCurrentlyValid: onlyValid.value || undefined,
      page: page.value,
      limit: rows.value,
    });
    items.value = res.items;
    total.value = res.total;
  } catch (err) {
    notify.error(err, 'No se pudieron cargar los contactos autorizados');
  } finally {
    loading.value = false;
  }
}

function onPage(event: DataTablePageEvent) {
  page.value = event.page + 1;
  rows.value = event.rows;
  fetchContacts();
}

function clearErrors() {
  Object.keys(formErrors).forEach((k) => delete formErrors[k]);
}

function validate(): boolean {
  clearErrors();
  if (!editingRow.value && !form.propertyId) {
    formErrors.propertyId = 'Seleccione una vivienda';
  }
  if (form.fullName.trim().length < 2) {
    formErrors.fullName = 'Nombre completo requerido';
  }
  if (form.phone.trim().length < 7) {
    formErrors.phone = 'Teléfono válido requerido (mín. 7 caracteres)';
  }
  if (form.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) {
    formErrors.email = 'Correo electrónico inválido';
  }
  if (form.relationship.trim().length < 2) {
    formErrors.relationship = 'Indique el parentesco o relación';
  }
  if (form.validFrom && form.validUntil && form.validUntil <= form.validFrom) {
    formErrors.validUntil = 'La fecha fin debe ser posterior a la fecha de inicio';
  }
  return Object.keys(formErrors).length === 0;
}

function openCreateDialog() {
  clearErrors();
  editingRow.value = null;
  Object.assign(form, {
    propertyId: propertyFilter.value ?? properties.value[0]?.id ?? '',
    fullName: '',
    phone: '',
    email: '',
    relationship: '',
    notes: '',
    validFrom: '',
    validUntil: '',
  });
  dialogVisible.value = true;
}

function openEditDialog(row: AuthorizedContactDto) {
  clearErrors();
  editingRow.value = row;
  Object.assign(form, {
    propertyId: row.propertyId,
    fullName: row.fullName,
    phone: row.phone,
    email: row.email ?? '',
    relationship: row.relationship,
    notes: row.notes ?? '',
    validFrom: toDateInputValue(row.validFrom),
    validUntil: toDateInputValue(row.validUntil),
  });
  dialogVisible.value = true;
}

function toIsoDate(value: string): string | null {
  if (!value.trim()) return null;
  return new Date(`${value}T00:00:00.000Z`).toISOString();
}

async function saveContact() {
  if (!validate()) return;
  saving.value = true;
  try {
    if (editingRow.value) {
      await authorizedContactsService.update(editingRow.value.id, {
        fullName: form.fullName.trim(),
        phone: form.phone.trim(),
        email: form.email.trim() || undefined,
        relationship: form.relationship.trim(),
        notes: form.notes.trim() || undefined,
        validFrom: toIsoDate(form.validFrom),
        validUntil: toIsoDate(form.validUntil),
      });
      notify.success('Contacto autorizado actualizado');
    } else {
      await authorizedContactsService.create({
        propertyId: form.propertyId,
        fullName: form.fullName.trim(),
        phone: form.phone.trim(),
        email: form.email.trim() || undefined,
        relationship: form.relationship.trim(),
        notes: form.notes.trim() || undefined,
        validFrom: toIsoDate(form.validFrom),
        validUntil: toIsoDate(form.validUntil),
      });
      notify.success('Contacto autorizado registrado');
    }
    dialogVisible.value = false;
    await fetchContacts();
  } catch (err) {
    notify.error(err, 'No se pudo guardar el contacto autorizado');
  } finally {
    saving.value = false;
  }
}

function confirmToggleStatus(row: AuthorizedContactDto) {
  const nextStatus = !row.isActive;
  confirm.require({
    header: nextStatus ? 'Reactivar contacto' : 'Desactivar contacto (baja lógica)',
    message: `¿Desea ${nextStatus ? 'reactivar' : 'desactivar'} a "${row.fullName}" para la vivienda ${row.property?.identifier}?`,
    icon: 'pi pi-exclamation-triangle',
    acceptLabel: nextStatus ? 'Reactivar' : 'Desactivar',
    rejectLabel: 'Cancelar',
    acceptClass: nextStatus ? '' : 'p-button-danger',
    accept: async () => {
      try {
        await authorizedContactsService.toggleStatus(row.id, nextStatus);
        notify.success(`Contacto ${nextStatus ? 'reactivado' : 'desactivado'}`);
        await fetchContacts();
      } catch (err) {
        notify.error(err, 'No se pudo actualizar el estado');
      }
    },
  });
}

onMounted(async () => {
  await Promise.all([loadProperties(), fetchContacts()]);
});
</script>

<template>
  <div>
    <PageHeader
      title="Contactos autorizados"
      :subtitle="`Personas autorizadas de confianza y emergencia por vivienda · ${auth.activeResidentialName}`"
    >
      <template #actions>
        <Button
          v-if="auth.activeResidentialId && can(PermissionCode.AUTHORIZED_CONTACTS_CREATE)"
          label="Nuevo contacto"
          icon="pi pi-plus"
          size="small"
          @click="openCreateDialog"
        />
      </template>
    </PageHeader>

    <EmptyState
      v-if="!auth.activeResidentialId"
      icon="pi pi-address-book"
      title="Selecciona un residencial activo"
      description="Para gestionar contactos autorizados debes seleccionar un residencial en el encabezado."
    />

    <div v-else class="rounded-xl border border-slate-200 bg-white">
      <div
        class="flex flex-col gap-3 border-b border-slate-100 p-4 lg:flex-row lg:items-center lg:justify-between"
      >
        <div class="flex flex-1 flex-wrap items-center gap-2">
          <InputText
            v-model="search"
            placeholder="Buscar nombre, teléfono o relación..."
            class="w-full sm:w-56"
            size="small"
            @keyup.enter="fetchContacts(true)"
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
            @change="fetchContacts(true)"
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
            @change="fetchContacts(true)"
          />
          <label class="inline-flex items-center gap-1.5 pl-1 text-xs text-slate-600">
            <Checkbox v-model="onlyValid" binary @change="fetchContacts(true)" />
            Solo vigentes
          </label>
        </div>
        <div class="flex items-center gap-2">
          <span class="text-xs text-slate-500">{{ total }} contactos</span>
          <Button
            icon="pi pi-search"
            label="Filtrar"
            severity="secondary"
            outlined
            size="small"
            @click="fetchContacts(true)"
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
        <Column header="Contacto">
          <template #body="{ data }">
            <div>
              <p class="font-medium text-slate-900">{{ data.fullName }}</p>
              <p class="text-xs text-slate-500">
                {{ data.phone }}<span v-if="data.email"> · {{ data.email }}</span>
              </p>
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
            <Tag :value="data.relationship" severity="secondary" />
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
        <Column header="Acciones" style="width: 9rem">
          <template #body="{ data }">
            <div class="flex items-center gap-1">
              <Button
                v-if="can(PermissionCode.AUTHORIZED_CONTACTS_UPDATE)"
                icon="pi pi-pencil"
                severity="secondary"
                text
                rounded
                size="small"
                @click="openEditDialog(data)"
              />
              <Button
                v-if="
                  can(PermissionCode.AUTHORIZED_CONTACTS_UPDATE) ||
                  can(PermissionCode.AUTHORIZED_CONTACTS_DELETE)
                "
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
      :header="editingRow ? 'Editar contacto autorizado' : 'Registrar contacto autorizado'"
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
            :invalid="Boolean(formErrors.propertyId)"
          />
          <small v-if="formErrors.propertyId" class="text-xs text-red-600">
            {{ formErrors.propertyId }}
          </small>
        </div>
        <div>
          <label class="mb-1 block text-xs font-medium text-slate-700">Nombre completo *</label>
          <InputText
            v-model="form.fullName"
            class="w-full"
            :invalid="Boolean(formErrors.fullName)"
          />
          <small v-if="formErrors.fullName" class="text-xs text-red-600">
            {{ formErrors.fullName }}
          </small>
        </div>
        <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label class="mb-1 block text-xs font-medium text-slate-700">Teléfono *</label>
            <InputText
              v-model="form.phone"
              class="w-full"
              :invalid="Boolean(formErrors.phone)"
              placeholder="+52 477 000 0000"
            />
            <small v-if="formErrors.phone" class="text-xs text-red-600">
              {{ formErrors.phone }}
            </small>
          </div>
          <div>
            <label class="mb-1 block text-xs font-medium text-slate-700">Relación *</label>
            <InputText
              v-model="form.relationship"
              class="w-full"
              :invalid="Boolean(formErrors.relationship)"
              placeholder="Familiar, Emergencia, Servicio..."
            />
            <small v-if="formErrors.relationship" class="text-xs text-red-600">
              {{ formErrors.relationship }}
            </small>
          </div>
        </div>
        <div>
          <label class="mb-1 block text-xs font-medium text-slate-700">Correo electrónico</label>
          <InputText
            v-model="form.email"
            type="email"
            class="w-full"
            :invalid="Boolean(formErrors.email)"
          />
          <small v-if="formErrors.email" class="text-xs text-red-600">{{ formErrors.email }}</small>
        </div>
        <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label class="mb-1 block text-xs font-medium text-slate-700">Vigente desde</label>
            <InputText v-model="form.validFrom" type="date" class="w-full" />
          </div>
          <div>
            <label class="mb-1 block text-xs font-medium text-slate-700">Vigente hasta</label>
            <InputText
              v-model="form.validUntil"
              type="date"
              class="w-full"
              :invalid="Boolean(formErrors.validUntil)"
            />
          </div>
        </div>
        <small v-if="formErrors.validUntil" class="block text-xs text-red-600">
          {{ formErrors.validUntil }}
        </small>
        <div>
          <label class="mb-1 block text-xs font-medium text-slate-700">Notas</label>
          <Textarea v-model="form.notes" rows="2" class="w-full" />
        </div>
      </div>

      <template #footer>
        <Button label="Cancelar" severity="secondary" text @click="dialogVisible = false" />
        <Button label="Guardar" :loading="saving" @click="saveContact" />
      </template>
    </Dialog>
  </div>
</template>
