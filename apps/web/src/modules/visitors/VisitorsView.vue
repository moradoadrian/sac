<script setup lang="ts">
import { onMounted, reactive, ref } from 'vue';
import DataTable, { type DataTablePageEvent } from 'primevue/datatable';
import Column from 'primevue/column';
import InputText from 'primevue/inputtext';
import Select from 'primevue/select';
import Textarea from 'primevue/textarea';
import Button from 'primevue/button';
import Dialog from 'primevue/dialog';
import Tag from 'primevue/tag';
import { useConfirm } from 'primevue/useconfirm';
import { InvitationStatus, PermissionCode, type VisitorDto } from '@sac/shared-types';
import { visitorsService, type VisitorDetailDto } from '@/services/visitors.service';
import { useAuthStore } from '@/stores/auth.store';
import { usePermissions } from '@/composables/usePermissions';
import { useNotifications } from '@/composables/useNotifications';
import { formatDateTime, INVITATION_STATUS_META } from '@/utils/formatters';
import PageHeader from '@/components/PageHeader.vue';
import EmptyState from '@/components/EmptyState.vue';

const auth = useAuthStore();
const { can } = usePermissions();
const notify = useNotifications();
const confirm = useConfirm();

const loading = ref(false);
const saving = ref(false);
const items = ref<VisitorDto[]>([]);
const total = ref(0);
const page = ref(1);
const rows = ref(10);

const search = ref('');
const statusFilter = ref<boolean | null>(null);

const statusOptions = [
  { label: 'Activos', value: true },
  { label: 'Inactivos', value: false },
];

const documentTypeOptions = [
  { label: 'INE / Credencial', value: 'INE' },
  { label: 'Licencia de conducir', value: 'LICENCIA' },
  { label: 'Pasaporte', value: 'PASAPORTE' },
  { label: 'Otro', value: 'OTRO' },
];

const dialogVisible = ref(false);
const editingRow = ref<VisitorDto | null>(null);
const formErrors = reactive<Record<string, string>>({});

const historyVisible = ref(false);
const historyLoading = ref(false);
const visitorDetail = ref<VisitorDetailDto | null>(null);

const form = reactive({
  fullName: '',
  phone: '',
  email: '',
  documentType: '' as string,
  documentLast4: '',
  notes: '',
});

async function fetchVisitors(resetPage = false) {
  if (!auth.activeResidentialId) return;
  if (resetPage) page.value = 1;
  loading.value = true;
  try {
    const res = await visitorsService.list({
      search: search.value.trim() || undefined,
      isActive: statusFilter.value ?? undefined,
      page: page.value,
      limit: rows.value,
    });
    items.value = res.items;
    total.value = res.total;
  } catch (err) {
    notify.error(err, 'No se pudieron cargar los visitantes');
  } finally {
    loading.value = false;
  }
}

function onPage(event: DataTablePageEvent) {
  page.value = event.page + 1;
  rows.value = event.rows;
  fetchVisitors();
}

function clearErrors() {
  Object.keys(formErrors).forEach((k) => delete formErrors[k]);
}

function validate(): boolean {
  clearErrors();
  if (form.fullName.trim().length < 2) {
    formErrors.fullName = 'El nombre completo es obligatorio (mín. 2 caracteres)';
  }
  if (form.phone.trim() && form.phone.trim().length < 7) {
    formErrors.phone = 'Teléfono demasiado corto';
  }
  if (form.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) {
    formErrors.email = 'Correo electrónico inválido';
  }
  if (form.documentLast4.trim() && !form.documentType) {
    formErrors.documentType = 'Seleccione el tipo de documento';
  }
  return Object.keys(formErrors).length === 0;
}

function openCreateDialog() {
  clearErrors();
  editingRow.value = null;
  Object.assign(form, {
    fullName: '',
    phone: '',
    email: '',
    documentType: '',
    documentLast4: '',
    notes: '',
  });
  dialogVisible.value = true;
}

function openEditDialog(row: VisitorDto) {
  clearErrors();
  editingRow.value = row;
  Object.assign(form, {
    fullName: row.fullName,
    phone: row.phone ?? '',
    email: row.email ?? '',
    documentType: row.documentType ?? '',
    documentLast4: row.documentLast4 ?? '',
    notes: row.notes ?? '',
  });
  dialogVisible.value = true;
}

async function openHistory(row: VisitorDto) {
  historyVisible.value = true;
  historyLoading.value = true;
  visitorDetail.value = null;
  try {
    visitorDetail.value = await visitorsService.getOne(row.id);
  } catch (err) {
    notify.error(err, 'No se pudo cargar el historial del visitante');
    historyVisible.value = false;
  } finally {
    historyLoading.value = false;
  }
}

async function saveVisitor() {
  if (!validate()) return;
  saving.value = true;
  try {
    const payload = {
      fullName: form.fullName.trim(),
      phone: form.phone.trim() || undefined,
      email: form.email.trim() || undefined,
      documentType: form.documentType || undefined,
      documentLast4: form.documentLast4.trim().slice(-4) || undefined,
      notes: form.notes.trim() || undefined,
    };
    if (editingRow.value) {
      await visitorsService.update(editingRow.value.id, payload);
      notify.success('Visitante actualizado correctamente');
    } else {
      await visitorsService.create(payload);
      notify.success('Visitante registrado correctamente');
    }
    dialogVisible.value = false;
    await fetchVisitors();
  } catch (err) {
    notify.error(err, 'No se pudo guardar el visitante');
  } finally {
    saving.value = false;
  }
}

function confirmToggleStatus(row: VisitorDto) {
  const nextStatus = !row.isActive;
  confirm.require({
    header: nextStatus ? 'Reactivar visitante' : 'Desactivar visitante (baja lógica)',
    message: `¿Desea ${nextStatus ? 'reactivar' : 'desactivar'} a "${row.fullName}"? El historial de invitaciones se conservará.`,
    icon: 'pi pi-exclamation-triangle',
    acceptLabel: nextStatus ? 'Reactivar' : 'Desactivar',
    rejectLabel: 'Cancelar',
    acceptClass: nextStatus ? '' : 'p-button-danger',
    accept: async () => {
      try {
        await visitorsService.toggleStatus(row.id, nextStatus);
        notify.success(`Visitante ${nextStatus ? 'reactivado' : 'desactivado'}`);
        await fetchVisitors();
      } catch (err) {
        notify.error(err, 'No se pudo cambiar el estado');
      }
    },
  });
}

onMounted(() => fetchVisitors());
</script>

<template>
  <div>
    <PageHeader
      title="Visitantes"
      :subtitle="`Directorio de visitantes frecuentes y temporales · ${auth.activeResidentialName}`"
    >
      <template #actions>
        <Button
          v-if="auth.activeResidentialId && can(PermissionCode.VISITORS_CREATE)"
          label="Nuevo visitante"
          icon="pi pi-plus"
          size="small"
          @click="openCreateDialog"
        />
      </template>
    </PageHeader>

    <EmptyState
      v-if="!auth.activeResidentialId"
      icon="pi pi-users"
      title="Selecciona un residencial activo"
      description="Para gestionar visitantes debes seleccionar un residencial en el encabezado."
    />

    <div v-else class="rounded-xl border border-slate-200 bg-white">
      <div
        class="flex flex-col gap-3 border-b border-slate-100 p-4 sm:flex-row sm:items-center sm:justify-between"
      >
        <div class="flex flex-1 flex-col gap-2 sm:flex-row sm:items-center">
          <InputText
            v-model="search"
            placeholder="Buscar por nombre o teléfono..."
            class="w-full sm:max-w-xs"
            size="small"
            @keyup.enter="fetchVisitors(true)"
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
            @change="fetchVisitors(true)"
          />
        </div>
        <div class="flex items-center gap-2">
          <span class="text-xs text-slate-500">{{ total }} visitantes</span>
          <Button
            icon="pi pi-search"
            label="Buscar"
            severity="secondary"
            outlined
            size="small"
            @click="fetchVisitors(true)"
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
              <p class="font-medium text-slate-900">{{ data.fullName }}</p>
              <p v-if="data.notes" class="max-w-xs truncate text-xs text-slate-500">
                {{ data.notes }}
              </p>
            </div>
          </template>
        </Column>
        <Column header="Contacto">
          <template #body="{ data }">
            <div class="text-sm text-slate-700">
              <p>{{ data.phone || '—' }}</p>
              <p v-if="data.email" class="text-xs text-slate-500">{{ data.email }}</p>
            </div>
          </template>
        </Column>
        <Column header="Documento">
          <template #body="{ data }">
            <span v-if="data.documentType" class="text-xs font-medium text-slate-700">
              {{ data.documentType }}
              <span v-if="data.documentLast4" class="font-mono text-slate-500">
                ····{{ data.documentLast4 }}
              </span>
            </span>
            <span v-else class="text-xs text-slate-400">—</span>
          </template>
        </Column>
        <Column header="Invitaciones">
          <template #body="{ data }">
            <Button
              :label="`${data.invitationsCount ?? 0} historial`"
              icon="pi pi-history"
              size="small"
              text
              @click="openHistory(data)"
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
        <Column header="Acciones" style="width: 10rem">
          <template #body="{ data }">
            <div class="flex items-center gap-1">
              <Button
                icon="pi pi-history"
                severity="secondary"
                text
                rounded
                size="small"
                title="Historial de invitaciones"
                @click="openHistory(data)"
              />
              <Button
                v-if="can(PermissionCode.VISITORS_UPDATE)"
                icon="pi pi-pencil"
                severity="secondary"
                text
                rounded
                size="small"
                @click="openEditDialog(data)"
              />
              <Button
                v-if="can(PermissionCode.VISITORS_DELETE)"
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

    <!-- Create / Edit Dialog -->
    <Dialog
      v-model:visible="dialogVisible"
      modal
      :header="editingRow ? 'Editar visitante' : 'Registrar visitante'"
      :style="{ width: '32rem', maxWidth: '95vw' }"
    >
      <div class="space-y-4">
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
            <label class="mb-1 block text-xs font-medium text-slate-700">Teléfono</label>
            <InputText v-model="form.phone" class="w-full" :invalid="Boolean(formErrors.phone)" />
            <small v-if="formErrors.phone" class="text-xs text-red-600">{{ formErrors.phone }}</small>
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
        </div>
        <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label class="mb-1 block text-xs font-medium text-slate-700">
              Tipo de documento (opcional)
            </label>
            <Select
              v-model="form.documentType"
              :options="documentTypeOptions"
              option-label="label"
              option-value="value"
              placeholder="Seleccionar"
              show-clear
              class="w-full"
              :invalid="Boolean(formErrors.documentType)"
            />
            <small v-if="formErrors.documentType" class="text-xs text-red-600">
              {{ formErrors.documentType }}
            </small>
          </div>
          <div>
            <label class="mb-1 block text-xs font-medium text-slate-700">
              Últimos 4 dígitos (no completo)
            </label>
            <InputText v-model="form.documentLast4" maxlength="4" class="w-full font-mono" />
          </div>
        </div>
        <div>
          <label class="mb-1 block text-xs font-medium text-slate-700">Observaciones</label>
          <Textarea v-model="form.notes" rows="2" class="w-full" />
        </div>
      </div>

      <template #footer>
        <Button label="Cancelar" severity="secondary" text @click="dialogVisible = false" />
        <Button label="Guardar" :loading="saving" @click="saveVisitor" />
      </template>
    </Dialog>

    <!-- Invitations History Dialog -->
    <Dialog
      v-model:visible="historyVisible"
      modal
      :header="`Historial de invitaciones · ${visitorDetail?.fullName ?? ''}`"
      :style="{ width: '36rem', maxWidth: '95vw' }"
    >
      <p v-if="historyLoading" class="py-6 text-center text-sm text-slate-500">
        Cargando historial...
      </p>
      <div v-else-if="visitorDetail">
        <p
          v-if="visitorDetail.invitations.length === 0"
          class="py-6 text-center text-sm text-slate-500"
        >
          Este visitante aún no tiene invitaciones registradas en tu alcance.
        </p>
        <ul v-else class="divide-y divide-slate-100">
          <li
            v-for="inv in visitorDetail.invitations"
            :key="inv.id"
            class="flex items-center justify-between gap-3 py-3"
          >
            <div>
              <p class="text-sm font-medium text-slate-900">
                Vivienda {{ inv.property.identifier }}
              </p>
              <p class="text-xs text-slate-500">
                {{ formatDateTime(inv.validFrom) }} → {{ formatDateTime(inv.validUntil) }}
              </p>
            </div>
            <div class="text-right">
              <Tag
                :value="INVITATION_STATUS_META[inv.status as InvitationStatus]?.label ?? inv.status"
                :severity="
                  INVITATION_STATUS_META[inv.status as InvitationStatus]?.severity ?? 'secondary'
                "
              />
              <p class="mt-1 text-[11px] text-slate-500">
                Usos: {{ inv.entriesCount }} / {{ inv.maxEntries }}
              </p>
            </div>
          </li>
        </ul>
      </div>
      <template #footer>
        <Button label="Cerrar" severity="secondary" @click="historyVisible = false" />
      </template>
    </Dialog>
  </div>
</template>
