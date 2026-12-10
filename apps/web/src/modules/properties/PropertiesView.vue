<script setup lang="ts">
import { onMounted, reactive, ref } from 'vue';
import { useRouter } from 'vue-router';
import DataTable, { type DataTablePageEvent } from 'primevue/datatable';
import Column from 'primevue/column';
import InputText from 'primevue/inputtext';
import Select from 'primevue/select';
import Textarea from 'primevue/textarea';
import Button from 'primevue/button';
import Dialog from 'primevue/dialog';
import Tag from 'primevue/tag';
import { useConfirm } from 'primevue/useconfirm';
import { PermissionCode, PropertyType, type PropertyDto } from '@sac/shared-types';
import { propertiesService } from '@/services/properties.service';
import { useAuthStore } from '@/stores/auth.store';
import { usePermissions } from '@/composables/usePermissions';
import { useNotifications } from '@/composables/useNotifications';
import { PROPERTY_TYPE_LABELS } from '@/utils/formatters';
import PageHeader from '@/components/PageHeader.vue';
import EmptyState from '@/components/EmptyState.vue';

const router = useRouter();
const auth = useAuthStore();
const { can } = usePermissions();
const notify = useNotifications();
const confirm = useConfirm();

const loading = ref(false);
const saving = ref(false);
const items = ref<PropertyDto[]>([]);
const total = ref(0);
const page = ref(1);
const rows = ref(10);
const search = ref('');
const typeFilter = ref<PropertyType | null>(null);
const statusFilter = ref<boolean | null>(null);

const typeOptions = [
  { label: 'Casa', value: PropertyType.HOUSE },
  { label: 'Departamento', value: PropertyType.APARTMENT },
  { label: 'Terreno / Lote', value: PropertyType.LOT },
  { label: 'Local comercial', value: PropertyType.COMMERCIAL },
];

const statusOptions = [
  { label: 'Activas', value: true },
  { label: 'Inactivas', value: false },
];

const dialogVisible = ref(false);
const editingId = ref<string | null>(null);
const identifierError = ref('');

const form = reactive({
  identifier: '',
  type: PropertyType.HOUSE,
  street: '',
  building: '',
  floor: '',
  notes: '',
});

async function fetchProperties(resetPage = false) {
  if (!auth.activeResidentialId) return;
  if (resetPage) page.value = 1;
  loading.value = true;
  try {
    const res = await propertiesService.list({
      search: search.value.trim() || undefined,
      type: typeFilter.value ?? undefined,
      isActive: statusFilter.value ?? undefined,
      page: page.value,
      limit: rows.value,
    });
    items.value = res.items;
    total.value = res.total;
  } catch (err) {
    notify.error(err, 'No se pudieron cargar las viviendas');
  } finally {
    loading.value = false;
  }
}

function onPage(event: DataTablePageEvent) {
  page.value = event.page + 1;
  rows.value = event.rows;
  fetchProperties();
}

function openCreateDialog() {
  identifierError.value = '';
  editingId.value = null;
  Object.assign(form, {
    identifier: '',
    type: PropertyType.HOUSE,
    street: '',
    building: '',
    floor: '',
    notes: '',
  });
  dialogVisible.value = true;
}

function openEditDialog(row: PropertyDto) {
  identifierError.value = '';
  editingId.value = row.id;
  Object.assign(form, {
    identifier: row.identifier,
    type: row.type,
    street: row.street ?? '',
    building: row.building ?? '',
    floor: row.floor ?? '',
    notes: row.notes ?? '',
  });
  dialogVisible.value = true;
}

async function saveProperty() {
  identifierError.value = '';
  if (!form.identifier.trim()) {
    identifierError.value = 'El identificador o número de vivienda es obligatorio';
    return;
  }
  saving.value = true;
  try {
    const payload = {
      identifier: form.identifier.trim(),
      type: form.type,
      street: form.street.trim() || undefined,
      building: form.building.trim() || undefined,
      floor: form.floor.trim() || undefined,
      notes: form.notes.trim() || undefined,
    };

    if (editingId.value) {
      await propertiesService.update(editingId.value, payload);
      notify.success('Vivienda actualizada correctamente');
    } else {
      await propertiesService.create(payload);
      notify.success('Vivienda registrada correctamente');
    }

    dialogVisible.value = false;
    await fetchProperties();
  } catch (err) {
    notify.error(err, 'No se pudo guardar la vivienda');
  } finally {
    saving.value = false;
  }
}

function confirmToggleStatus(row: PropertyDto) {
  const nextStatus = !row.isActive;
  confirm.require({
    header: nextStatus ? 'Activar vivienda' : 'Desactivar vivienda (baja lógica)',
    message: `¿Desea ${nextStatus ? 'activar' : 'desactivar'} la vivienda "${row.identifier}"? Se conservará el historial de residentes y accesos.`,
    icon: 'pi pi-exclamation-triangle',
    acceptLabel: nextStatus ? 'Activar' : 'Desactivar',
    rejectLabel: 'Cancelar',
    acceptClass: nextStatus ? '' : 'p-button-danger',
    accept: async () => {
      try {
        await propertiesService.toggleStatus(row.id, nextStatus);
        notify.success(`Vivienda ${nextStatus ? 'activada' : 'desactivada'}`);
        await fetchProperties();
      } catch (err) {
        notify.error(err, 'No se pudo cambiar el estado');
      }
    },
  });
}

onMounted(() => fetchProperties());
</script>

<template>
  <div>
    <PageHeader
      title="Viviendas"
      :subtitle="`Catálogo de casas y departamentos · ${auth.activeResidentialName}`"
    >
      <template #actions>
        <Button
          v-if="auth.activeResidentialId && can(PermissionCode.PROPERTIES_CREATE)"
          label="Nueva vivienda"
          icon="pi pi-plus"
          size="small"
          @click="openCreateDialog"
        />
      </template>
    </PageHeader>

    <EmptyState
      v-if="!auth.activeResidentialId"
      icon="pi pi-building"
      title="Selecciona un residencial activo"
      description="Para gestionar viviendas, residentes y contactos debes elegir un residencial en el selector superior."
    />

    <div v-else class="rounded-xl border border-slate-200 bg-white">
      <div
        class="flex flex-col gap-3 border-b border-slate-100 p-4 sm:flex-row sm:items-center sm:justify-between"
      >
        <div class="flex flex-1 flex-col gap-2 sm:flex-row sm:items-center">
          <InputText
            v-model="search"
            placeholder="Buscar por número, calle o torre..."
            class="w-full sm:max-w-xs"
            size="small"
            @keyup.enter="fetchProperties(true)"
          />
          <Select
            v-model="typeFilter"
            :options="typeOptions"
            option-label="label"
            option-value="value"
            placeholder="Todos los tipos"
            show-clear
            class="w-full sm:w-44"
            size="small"
            @change="fetchProperties(true)"
          />
          <Select
            v-model="statusFilter"
            :options="statusOptions"
            option-label="label"
            option-value="value"
            placeholder="Todos los estados"
            show-clear
            class="w-full sm:w-40"
            size="small"
            @change="fetchProperties(true)"
          />
        </div>
        <div class="flex items-center gap-2">
          <span class="text-xs text-slate-500">{{ total }} viviendas</span>
          <Button
            icon="pi pi-search"
            label="Buscar"
            severity="secondary"
            outlined
            size="small"
            @click="fetchProperties(true)"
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
        <Column field="identifier" header="Identificador">
          <template #body="{ data }">
            <span class="font-semibold text-slate-900">{{ data.identifier }}</span>
          </template>
        </Column>
        <Column header="Tipo">
          <template #body="{ data }">
            <Tag
              :value="PROPERTY_TYPE_LABELS[data.type as PropertyType] ?? data.type"
              severity="secondary"
            />
          </template>
        </Column>
        <Column header="Ubicación interna">
          <template #body="{ data }">
            <span class="text-sm text-slate-600">
              {{ [data.street, data.building, data.floor].filter(Boolean).join(' · ') || '—' }}
            </span>
          </template>
        </Column>
        <Column header="Residentes / Contactos">
          <template #body="{ data }">
            <div class="flex flex-wrap items-center gap-1">
              <Button
                :label="`${data.residentsCount ?? 0} res.`"
                icon="pi pi-users"
                size="small"
                text
                @click="router.push({ path: '/residents', query: { propertyId: data.id } })"
              />
              <Button
                v-if="can(PermissionCode.AUTHORIZED_CONTACTS_READ)"
                :label="`${data.authorizedContactsCount ?? 0} cont.`"
                icon="pi pi-address-book"
                severity="secondary"
                size="small"
                text
                @click="
                  router.push({ path: '/authorized-contacts', query: { propertyId: data.id } })
                "
              />
            </div>
          </template>
        </Column>
        <Column header="Estado">
          <template #body="{ data }">
            <Tag
              :value="data.isActive ? 'Activa' : 'Inactiva'"
              :severity="data.isActive ? 'success' : 'danger'"
            />
          </template>
        </Column>
        <Column header="Acciones" style="width: 9rem">
          <template #body="{ data }">
            <div class="flex items-center gap-1">
              <Button
                v-if="can(PermissionCode.PROPERTIES_UPDATE)"
                icon="pi pi-pencil"
                severity="secondary"
                text
                rounded
                size="small"
                @click="openEditDialog(data)"
              />
              <Button
                v-if="can(PermissionCode.PROPERTIES_TOGGLE)"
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
      :header="editingId ? 'Editar vivienda' : 'Registrar vivienda'"
      :style="{ width: '32rem', maxWidth: '95vw' }"
    >
      <div class="space-y-4">
        <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label class="mb-1 block text-xs font-medium text-slate-700">
              Identificador / Número *
            </label>
            <InputText
              v-model="form.identifier"
              class="w-full"
              :invalid="Boolean(identifierError)"
              placeholder="Casa 14-B / Depto 302"
            />
            <small v-if="identifierError" class="text-xs text-red-600">{{ identifierError }}</small>
          </div>
          <div>
            <label class="mb-1 block text-xs font-medium text-slate-700">Tipo *</label>
            <Select
              v-model="form.type"
              :options="typeOptions"
              option-label="label"
              option-value="value"
              class="w-full"
            />
          </div>
        </div>
        <div>
          <label class="mb-1 block text-xs font-medium text-slate-700">Calle / Circuito</label>
          <InputText v-model="form.street" class="w-full" />
        </div>
        <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label class="mb-1 block text-xs font-medium text-slate-700">Torre / Edificio</label>
            <InputText v-model="form.building" class="w-full" />
          </div>
          <div>
            <label class="mb-1 block text-xs font-medium text-slate-700">Piso / Nivel</label>
            <InputText v-model="form.floor" class="w-full" />
          </div>
        </div>
        <div>
          <label class="mb-1 block text-xs font-medium text-slate-700">Notas</label>
          <Textarea v-model="form.notes" rows="2" class="w-full" />
        </div>
      </div>
      <template #footer>
        <Button label="Cancelar" severity="secondary" text @click="dialogVisible = false" />
        <Button label="Guardar" :loading="saving" @click="saveProperty" />
      </template>
    </Dialog>
  </div>
</template>
