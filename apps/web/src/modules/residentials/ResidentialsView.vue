<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue';
import DataTable, { type DataTablePageEvent } from 'primevue/datatable';
import Column from 'primevue/column';
import InputText from 'primevue/inputtext';
import Select from 'primevue/select';
import Button from 'primevue/button';
import Dialog from 'primevue/dialog';
import Tag from 'primevue/tag';
import Checkbox from 'primevue/checkbox';
import Password from 'primevue/password';
import { useConfirm } from 'primevue/useconfirm';
import { PermissionCode, type ResidentialDto } from '@sac/shared-types';
import { residentialsService } from '@/services/residentials.service';
import { useAuthStore } from '@/stores/auth.store';
import { usePermissions } from '@/composables/usePermissions';
import { useNotifications } from '@/composables/useNotifications';
import { slugifyPreview } from '@/utils/formatters';
import PageHeader from '@/components/PageHeader.vue';

const auth = useAuthStore();
const { can, isPlatformAdmin } = usePermissions();
const notify = useNotifications();
const confirm = useConfirm();

const loading = ref(false);
const saving = ref(false);
const items = ref<ResidentialDto[]>([]);
const total = ref(0);
const page = ref(1);
const rows = ref(10);
const search = ref('');
const statusFilter = ref<boolean | null>(null);

const statusOptions = [
  { label: 'Activos', value: true },
  { label: 'Inactivos', value: false },
];

const dialogVisible = ref(false);
const editingId = ref<string | null>(null);
const includeInitialAdmin = ref(true);
const formErrors = reactive<Record<string, string>>({});

const form = reactive({
  name: '',
  slug: '',
  address: '',
  city: '',
  state: '',
  country: 'MX',
  postalCode: '',
  timezone: 'America/Mexico_City',
  contactEmail: '',
  contactPhone: '',
  adminEmail: '',
  adminFirstName: '',
  adminLastName: '',
  adminPhone: '',
  adminPassword: '',
});

const autoSlug = computed(() => (form.slug.trim() ? form.slug.trim() : slugifyPreview(form.name)));

async function fetchResidentials(resetPage = false) {
  if (resetPage) page.value = 1;
  loading.value = true;
  try {
    const res = await residentialsService.list({
      search: search.value.trim() || undefined,
      isActive: statusFilter.value ?? undefined,
      page: page.value,
      limit: rows.value,
    });
    items.value = res.items;
    total.value = res.total;
  } catch (err) {
    notify.error(err, 'No se pudieron cargar los residenciales');
  } finally {
    loading.value = false;
  }
}

function onPage(event: DataTablePageEvent) {
  page.value = event.page + 1;
  rows.value = event.rows;
  fetchResidentials();
}

function clearErrors() {
  Object.keys(formErrors).forEach((k) => delete formErrors[k]);
}

function validateForm(): boolean {
  clearErrors();
  if (form.name.trim().length < 3) {
    formErrors.name = 'El nombre debe tener al menos 3 caracteres';
  }
  if (!editingId.value && form.slug.trim() && !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(form.slug.trim())) {
    formErrors.slug = 'El slug solo admite minúsculas, números y guiones';
  }
  if (form.contactEmail.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.contactEmail.trim())) {
    formErrors.contactEmail = 'Correo de contacto inválido';
  }
  if (!editingId.value && includeInitialAdmin.value && form.adminEmail.trim()) {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.adminEmail.trim())) {
      formErrors.adminEmail = 'Correo del administrador inválido';
    }
    if (form.adminFirstName.trim().length < 2) {
      formErrors.adminFirstName = 'Nombre requerido';
    }
    if (form.adminLastName.trim().length < 2) {
      formErrors.adminLastName = 'Apellido requerido';
    }
    if (
      form.adminPassword &&
      (form.adminPassword.length < 8 || !/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).+$/.test(form.adminPassword))
    ) {
      formErrors.adminPassword = 'Mínimo 8 caracteres con mayúsculas, minúsculas y un número';
    }
  }
  return Object.keys(formErrors).length === 0;
}

function openCreateDialog() {
  clearErrors();
  editingId.value = null;
  includeInitialAdmin.value = true;
  Object.assign(form, {
    name: '',
    slug: '',
    address: '',
    city: '',
    state: '',
    country: 'MX',
    postalCode: '',
    timezone: 'America/Mexico_City',
    contactEmail: '',
    contactPhone: '',
    adminEmail: '',
    adminFirstName: '',
    adminLastName: '',
    adminPhone: '',
    adminPassword: '',
  });
  dialogVisible.value = true;
}

function openEditDialog(row: ResidentialDto) {
  clearErrors();
  editingId.value = row.id;
  includeInitialAdmin.value = false;
  Object.assign(form, {
    name: row.name,
    slug: row.slug,
    address: row.address ?? '',
    city: row.city ?? '',
    state: row.state ?? '',
    country: row.country ?? 'MX',
    postalCode: row.postalCode ?? '',
    timezone: row.timezone ?? 'America/Mexico_City',
    contactEmail: row.contactEmail ?? '',
    contactPhone: row.contactPhone ?? '',
  });
  dialogVisible.value = true;
}

async function saveResidential() {
  if (!validateForm()) return;
  saving.value = true;
  try {
    if (editingId.value) {
      await residentialsService.update(editingId.value, {
        name: form.name.trim(),
        address: form.address.trim() || undefined,
        city: form.city.trim() || undefined,
        state: form.state.trim() || undefined,
        country: form.country.trim() || undefined,
        postalCode: form.postalCode.trim() || undefined,
        timezone: form.timezone.trim() || undefined,
        contactEmail: form.contactEmail.trim() || undefined,
        contactPhone: form.contactPhone.trim() || undefined,
      });
      notify.success('Residencial actualizado correctamente');
    } else {
      await residentialsService.create({
        name: form.name.trim(),
        slug: form.slug.trim() || undefined,
        address: form.address.trim() || undefined,
        city: form.city.trim() || undefined,
        state: form.state.trim() || undefined,
        country: form.country.trim() || undefined,
        postalCode: form.postalCode.trim() || undefined,
        timezone: form.timezone.trim() || undefined,
        contactEmail: form.contactEmail.trim() || undefined,
        contactPhone: form.contactPhone.trim() || undefined,
        initialAdmin:
          includeInitialAdmin.value && form.adminEmail.trim()
            ? {
                email: form.adminEmail.trim(),
                firstName: form.adminFirstName.trim(),
                lastName: form.adminLastName.trim(),
                phone: form.adminPhone.trim() || undefined,
                password: form.adminPassword || undefined,
              }
            : undefined,
      });
      notify.success('Residencial creado correctamente');
      await auth.syncAvailableResidentials();
    }
    dialogVisible.value = false;
    await fetchResidentials();
  } catch (err) {
    notify.error(err, 'No se pudo guardar el residencial');
  } finally {
    saving.value = false;
  }
}

function confirmToggleStatus(row: ResidentialDto) {
  const nextStatus = !row.isActive;
  confirm.require({
    header: nextStatus ? 'Activar residencial' : 'Desactivar residencial (baja lógica)',
    message: `¿Desea ${nextStatus ? 'activar' : 'desactivar'} el residencial "${row.name}"? El historial se conservará intacto.`,
    icon: 'pi pi-exclamation-triangle',
    acceptLabel: nextStatus ? 'Activar' : 'Desactivar',
    rejectLabel: 'Cancelar',
    acceptClass: nextStatus ? '' : 'p-button-danger',
    accept: async () => {
      try {
        await residentialsService.toggleStatus(row.id, nextStatus);
        notify.success(`Residencial ${nextStatus ? 'activado' : 'desactivado'}`);
        await auth.syncAvailableResidentials();
        await fetchResidentials();
      } catch (err) {
        notify.error(err, 'No se pudo actualizar el estado');
      }
    },
  });
}

onMounted(() => fetchResidentials());
</script>

<template>
  <div>
    <PageHeader
      title="Residenciales"
      subtitle="Administración de condominios, fraccionamientos y configuración de tenants."
    >
      <template #actions>
        <Button
          v-if="isPlatformAdmin && can(PermissionCode.RESIDENTIALS_CREATE)"
          label="Nuevo residencial"
          icon="pi pi-plus"
          size="small"
          @click="openCreateDialog"
        />
      </template>
    </PageHeader>

    <div class="rounded-xl border border-slate-200 bg-white">
      <div
        class="flex flex-col gap-3 border-b border-slate-100 p-4 sm:flex-row sm:items-center sm:justify-between"
      >
        <div class="flex flex-1 flex-col gap-2 sm:flex-row sm:items-center">
          <InputText
            v-model="search"
            placeholder="Buscar por nombre, slug o ciudad..."
            class="w-full sm:max-w-xs"
            size="small"
            @keyup.enter="fetchResidentials(true)"
          />
          <Select
            v-model="statusFilter"
            :options="statusOptions"
            option-label="label"
            option-value="value"
            placeholder="Todos los estados"
            show-clear
            class="w-full sm:w-44"
            size="small"
            @change="fetchResidentials(true)"
          />
        </div>
        <div class="flex items-center gap-2">
          <span class="text-xs text-slate-500">{{ total }} registros</span>
          <Button
            icon="pi pi-search"
            label="Buscar"
            severity="secondary"
            outlined
            size="small"
            @click="fetchResidentials(true)"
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
        <Column field="name" header="Residencial">
          <template #body="{ data }">
            <div>
              <p class="font-medium text-slate-900">{{ data.name }}</p>
              <p class="font-mono text-xs text-slate-500">{{ data.slug }}</p>
            </div>
          </template>
        </Column>
        <Column header="Ubicación">
          <template #body="{ data }">
            <span class="text-sm text-slate-700">
              {{ [data.city, data.state].filter(Boolean).join(', ') || '—' }}
            </span>
          </template>
        </Column>
        <Column header="Viviendas">
          <template #body="{ data }">
            <span class="text-sm font-medium text-slate-800">
              {{ data._count?.properties ?? 0 }}
            </span>
          </template>
        </Column>
        <Column header="Miembros">
          <template #body="{ data }">
            <span class="text-sm font-medium text-slate-800">
              {{ data._count?.members ?? 0 }}
            </span>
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
        <Column header="Acciones" style="width: 10rem">
          <template #body="{ data }">
            <div class="flex items-center gap-1">
              <Button
                v-if="can(PermissionCode.RESIDENTIALS_UPDATE)"
                icon="pi pi-pencil"
                severity="secondary"
                text
                rounded
                size="small"
                aria-label="Editar"
                @click="openEditDialog(data)"
              />
              <Button
                v-if="isPlatformAdmin && can(PermissionCode.RESIDENTIALS_TOGGLE)"
                :icon="data.isActive ? 'pi pi-ban' : 'pi pi-check-circle'"
                :severity="data.isActive ? 'danger' : 'success'"
                text
                rounded
                size="small"
                :aria-label="data.isActive ? 'Desactivar' : 'Activar'"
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
      :header="editingId ? 'Editar residencial' : 'Nuevo residencial'"
      :style="{ width: '38rem', maxWidth: '95vw' }"
    >
      <div class="space-y-4">
        <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div class="sm:col-span-2">
            <label class="mb-1 block text-xs font-medium text-slate-700">Nombre *</label>
            <InputText
              v-model="form.name"
              class="w-full"
              :invalid="Boolean(formErrors.name)"
              placeholder="Residencial Lomas del Valle"
            />
            <small v-if="formErrors.name" class="text-xs text-red-600">{{ formErrors.name }}</small>
          </div>

          <div v-if="!editingId" class="sm:col-span-2">
            <label class="mb-1 block text-xs font-medium text-slate-700">
              Slug (opcional, se genera automáticamente)
            </label>
            <InputText
              v-model="form.slug"
              class="w-full font-mono text-sm"
              :invalid="Boolean(formErrors.slug)"
              :placeholder="autoSlug || 'lomas-del-valle'"
            />
            <small v-if="formErrors.slug" class="text-xs text-red-600">{{ formErrors.slug }}</small>
          </div>

          <div class="sm:col-span-2">
            <label class="mb-1 block text-xs font-medium text-slate-700">Dirección</label>
            <InputText v-model="form.address" class="w-full" />
          </div>

          <div>
            <label class="mb-1 block text-xs font-medium text-slate-700">Ciudad</label>
            <InputText v-model="form.city" class="w-full" />
          </div>
          <div>
            <label class="mb-1 block text-xs font-medium text-slate-700">Estado</label>
            <InputText v-model="form.state" class="w-full" />
          </div>

          <div>
            <label class="mb-1 block text-xs font-medium text-slate-700">Correo de contacto</label>
            <InputText
              v-model="form.contactEmail"
              type="email"
              class="w-full"
              :invalid="Boolean(formErrors.contactEmail)"
            />
            <small v-if="formErrors.contactEmail" class="text-xs text-red-600">
              {{ formErrors.contactEmail }}
            </small>
          </div>
          <div>
            <label class="mb-1 block text-xs font-medium text-slate-700">Teléfono de contacto</label>
            <InputText v-model="form.contactPhone" class="w-full" />
          </div>
        </div>

        <div v-if="!editingId" class="space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-4">
          <div class="flex items-center gap-2">
            <Checkbox v-model="includeInitialAdmin" input-id="include-admin" binary />
            <label for="include-admin" class="text-sm font-medium text-slate-800">
              Asociar administrador inicial
            </label>
          </div>

          <div v-if="includeInitialAdmin" class="grid grid-cols-1 gap-3 pt-1 sm:grid-cols-2">
            <div>
              <label class="mb-1 block text-xs font-medium text-slate-700">Nombre *</label>
              <InputText
                v-model="form.adminFirstName"
                class="w-full"
                :invalid="Boolean(formErrors.adminFirstName)"
              />
            </div>
            <div>
              <label class="mb-1 block text-xs font-medium text-slate-700">Apellido *</label>
              <InputText
                v-model="form.adminLastName"
                class="w-full"
                :invalid="Boolean(formErrors.adminLastName)"
              />
            </div>
            <div class="sm:col-span-2">
              <label class="mb-1 block text-xs font-medium text-slate-700">Correo electrónico *</label>
              <InputText
                v-model="form.adminEmail"
                type="email"
                class="w-full"
                :invalid="Boolean(formErrors.adminEmail)"
              />
              <small v-if="formErrors.adminEmail" class="text-xs text-red-600">
                {{ formErrors.adminEmail }}
              </small>
            </div>
            <div class="sm:col-span-2">
              <label class="mb-1 block text-xs font-medium text-slate-700">
                Contraseña inicial (requerida si el usuario es nuevo)
              </label>
              <Password
                v-model="form.adminPassword"
                toggle-mask
                fluid
                :feedback="false"
                :invalid="Boolean(formErrors.adminPassword)"
              />
              <small v-if="formErrors.adminPassword" class="text-xs text-red-600">
                {{ formErrors.adminPassword }}
              </small>
            </div>
          </div>
        </div>
      </div>

      <template #footer>
        <Button label="Cancelar" severity="secondary" text @click="dialogVisible = false" />
        <Button label="Guardar" :loading="saving" @click="saveResidential" />
      </template>
    </Dialog>
  </div>
</template>
