<script setup lang="ts">
import { onMounted, reactive, ref } from 'vue';
import DataTable from 'primevue/datatable';
import Column from 'primevue/column';
import InputText from 'primevue/inputtext';
import Select from 'primevue/select';
import MultiSelect from 'primevue/multiselect';
import Password from 'primevue/password';
import Button from 'primevue/button';
import Dialog from 'primevue/dialog';
import Tag from 'primevue/tag';
import { useConfirm } from 'primevue/useconfirm';
import { PermissionCode, RoleCode, type UserSummaryDto } from '@sac/shared-types';
import { usersService } from '@/services/users.service';
import { useAuthStore } from '@/stores/auth.store';
import { usePermissions } from '@/composables/usePermissions';
import { useNotifications } from '@/composables/useNotifications';
import { ROLE_LABELS } from '@/utils/formatters';
import PageHeader from '@/components/PageHeader.vue';

const auth = useAuthStore();
const { can, isPlatformAdmin } = usePermissions();
const notify = useNotifications();
const confirm = useConfirm();

const loading = ref(false);
const saving = ref(false);
const items = ref<UserSummaryDto[]>([]);
const total = ref(0);
const search = ref('');
const roleFilter = ref<RoleCode | null>(null);

const roleOptions = [
  { label: 'Administrador', value: RoleCode.ADMIN },
  { label: 'Residente', value: RoleCode.RESIDENT },
  { label: 'Vigilante', value: RoleCode.GUARD },
];

const createDialogVisible = ref(false);
const editDialogVisible = ref(false);
const membershipDialogVisible = ref(false);
const selectedUser = ref<UserSummaryDto | null>(null);

const createForm = reactive({
  firstName: '',
  lastName: '',
  email: '',
  phone: '',
  password: '',
  residentialId: '' as string,
  roles: [RoleCode.RESIDENT] as RoleCode[],
});

const editForm = reactive({
  firstName: '',
  lastName: '',
  phone: '',
});

const membershipForm = reactive({
  residentialId: '' as string,
  roles: [RoleCode.RESIDENT] as RoleCode[],
});

async function fetchUsers() {
  loading.value = true;
  try {
    const res = await usersService.list({
      search: search.value.trim() || undefined,
      role: roleFilter.value ?? undefined,
      limit: 50,
    });
    items.value = res.items;
    total.value = res.total;
  } catch (err) {
    notify.error(err, 'No se pudieron cargar los usuarios');
  } finally {
    loading.value = false;
  }
}

function openCreateDialog() {
  Object.assign(createForm, {
    firstName: '',
    lastName: '',
    email: '',
    phone: '',
    password: '',
    residentialId: auth.activeResidentialId ?? '',
    roles: [RoleCode.RESIDENT],
  });
  createDialogVisible.value = true;
}

function openEditDialog(user: UserSummaryDto) {
  selectedUser.value = user;
  Object.assign(editForm, {
    firstName: user.firstName,
    lastName: user.lastName,
    phone: user.phone ?? '',
  });
  editDialogVisible.value = true;
}

function openMembershipDialog(user: UserSummaryDto) {
  selectedUser.value = user;
  const currentMembership = user.memberships.find(
    (m) => m.residentialId === auth.activeResidentialId,
  );
  membershipForm.residentialId = auth.activeResidentialId ?? auth.availableResidentials[0]?.id ?? '';
  membershipForm.roles = currentMembership?.roles?.length
    ? [...currentMembership.roles]
    : [RoleCode.RESIDENT];
  membershipDialogVisible.value = true;
}

async function submitCreate() {
  saving.value = true;
  try {
    await usersService.create({
      email: createForm.email.trim(),
      password: createForm.password,
      firstName: createForm.firstName.trim(),
      lastName: createForm.lastName.trim(),
      phone: createForm.phone.trim() || undefined,
      residentialId: createForm.residentialId || undefined,
      roles: createForm.roles,
    });
    notify.success('Usuario creado correctamente');
    createDialogVisible.value = false;
    await fetchUsers();
  } catch (err) {
    notify.error(err, 'No se pudo crear el usuario');
  } finally {
    saving.value = false;
  }
}

async function submitEdit() {
  if (!selectedUser.value) return;
  saving.value = true;
  try {
    await usersService.update(selectedUser.value.id, {
      firstName: editForm.firstName.trim(),
      lastName: editForm.lastName.trim(),
      phone: editForm.phone.trim() || undefined,
    });
    notify.success('Perfil actualizado');
    editDialogVisible.value = false;
    await fetchUsers();
  } catch (err) {
    notify.error(err, 'No se pudo actualizar el usuario');
  } finally {
    saving.value = false;
  }
}

async function submitMembership() {
  if (!selectedUser.value) return;
  saving.value = true;
  try {
    await usersService.assignMembership(selectedUser.value.id, {
      residentialId: membershipForm.residentialId || undefined,
      roles: membershipForm.roles,
    });
    notify.success('Membresía y roles actualizados');
    membershipDialogVisible.value = false;
    await fetchUsers();
  } catch (err) {
    notify.error(err, 'No se pudo actualizar la membresía');
  } finally {
    saving.value = false;
  }
}

function confirmToggleStatus(user: UserSummaryDto) {
  const nextStatus = !user.isActive;
  confirm.require({
    header: nextStatus ? 'Activar usuario' : 'Desactivar usuario',
    message: `¿Desea ${nextStatus ? 'activar' : 'desactivar'} a ${user.firstName} ${user.lastName}?`,
    icon: 'pi pi-exclamation-triangle',
    acceptLabel: nextStatus ? 'Activar' : 'Desactivar',
    rejectLabel: 'Cancelar',
    acceptClass: nextStatus ? '' : 'p-button-danger',
    accept: async () => {
      try {
        await usersService.toggleStatus(user.id, nextStatus);
        notify.success(`Usuario ${nextStatus ? 'activado' : 'desactivado'}`);
        await fetchUsers();
      } catch (err) {
        notify.error(err, 'No se pudo cambiar el estado');
      }
    },
  });
}

onMounted(fetchUsers);
</script>

<template>
  <div>
    <PageHeader
      title="Usuarios y accesos"
      subtitle="Administra cuentas, pertenencia a residenciales y roles asignados."
    >
      <template #actions>
        <Button
          v-if="can(PermissionCode.USERS_CREATE)"
          label="Nuevo usuario"
          icon="pi pi-user-plus"
          size="small"
          @click="openCreateDialog"
        />
      </template>
    </PageHeader>

    <div class="rounded-xl border border-slate-200 bg-white">
      <div class="flex flex-col gap-3 border-b border-slate-100 p-4 sm:flex-row sm:items-center sm:justify-between">
        <div class="flex flex-1 flex-col gap-2 sm:flex-row sm:items-center">
          <InputText
            v-model="search"
            placeholder="Buscar por nombre o correo..."
            class="w-full sm:max-w-xs"
            size="small"
            @keyup.enter="fetchUsers"
          />
          <Select
            v-model="roleFilter"
            :options="roleOptions"
            option-label="label"
            option-value="value"
            placeholder="Todos los roles"
            show-clear
            class="w-full sm:w-48"
            size="small"
            @change="fetchUsers"
          />
        </div>
        <div class="flex items-center gap-2">
          <span class="text-xs text-slate-500">{{ total }} usuarios</span>
          <Button
            icon="pi pi-search"
            label="Filtrar"
            severity="secondary"
            outlined
            size="small"
            @click="fetchUsers"
          />
        </div>
      </div>

      <DataTable :value="items" :loading="loading" responsive-layout="scroll" striped-rows>
        <Column header="Usuario">
          <template #body="{ data }">
            <div>
              <p class="font-medium text-slate-900">
                {{ data.firstName }} {{ data.lastName }}
              </p>
              <p class="text-xs text-slate-500">{{ data.email }}</p>
            </div>
          </template>
        </Column>
        <Column header="Membresías y roles">
          <template #body="{ data }">
            <div class="flex flex-wrap gap-1.5">
              <Tag v-if="data.isPlatformAdmin" value="Superadmin" severity="contrast" />
              <template v-for="m in data.memberships" :key="m.id">
                <Tag
                  v-for="role in m.roles"
                  :key="`${m.id}-${role}`"
                  :value="`${ROLE_LABELS[role as RoleCode] ?? role} · ${m.residentialName}`"
                  severity="info"
                />
              </template>
              <span
                v-if="!data.isPlatformAdmin && data.memberships.length === 0"
                class="text-xs text-slate-400"
              >
                Sin membresías
              </span>
            </div>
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
        <Column header="Acciones" style="width: 11rem">
          <template #body="{ data }">
            <div class="flex items-center gap-1">
              <Button
                v-if="can(PermissionCode.USERS_UPDATE)"
                icon="pi pi-pencil"
                severity="secondary"
                text
                rounded
                size="small"
                title="Editar perfil"
                @click="openEditDialog(data)"
              />
              <Button
                v-if="can(PermissionCode.MEMBERSHIPS_MANAGE)"
                icon="pi pi-key"
                severity="info"
                text
                rounded
                size="small"
                title="Asignar roles y residencial"
                @click="openMembershipDialog(data)"
              />
              <Button
                v-if="can(PermissionCode.USERS_TOGGLE)"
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

    <!-- Create User Dialog -->
    <Dialog
      v-model:visible="createDialogVisible"
      modal
      header="Registrar usuario"
      :style="{ width: '32rem', maxWidth: '95vw' }"
    >
      <div class="space-y-4">
        <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label class="mb-1 block text-xs font-medium text-slate-700">Nombre *</label>
            <InputText v-model="createForm.firstName" class="w-full" />
          </div>
          <div>
            <label class="mb-1 block text-xs font-medium text-slate-700">Apellido *</label>
            <InputText v-model="createForm.lastName" class="w-full" />
          </div>
        </div>
        <div>
          <label class="mb-1 block text-xs font-medium text-slate-700">Correo electrónico *</label>
          <InputText v-model="createForm.email" type="email" class="w-full" />
        </div>
        <div>
          <label class="mb-1 block text-xs font-medium text-slate-700">Teléfono</label>
          <InputText v-model="createForm.phone" class="w-full" />
        </div>
        <div>
          <label class="mb-1 block text-xs font-medium text-slate-700">Contraseña *</label>
          <Password v-model="createForm.password" toggle-mask fluid :feedback="false" />
        </div>
        <div v-if="isPlatformAdmin">
          <label class="mb-1 block text-xs font-medium text-slate-700">Residencial</label>
          <Select
            v-model="createForm.residentialId"
            :options="auth.availableResidentials"
            option-label="name"
            option-value="id"
            placeholder="Seleccionar residencial"
            class="w-full"
          />
        </div>
        <div>
          <label class="mb-1 block text-xs font-medium text-slate-700">Roles en el residencial</label>
          <MultiSelect
            v-model="createForm.roles"
            :options="roleOptions"
            option-label="label"
            option-value="value"
            placeholder="Seleccionar roles"
            class="w-full"
          />
        </div>
      </div>
      <template #footer>
        <Button label="Cancelar" severity="secondary" text @click="createDialogVisible = false" />
        <Button label="Crear usuario" :loading="saving" @click="submitCreate" />
      </template>
    </Dialog>

    <!-- Edit User Dialog -->
    <Dialog
      v-model:visible="editDialogVisible"
      modal
      header="Editar perfil de usuario"
      :style="{ width: '28rem', maxWidth: '95vw' }"
    >
      <div class="space-y-4">
        <div>
          <label class="mb-1 block text-xs font-medium text-slate-700">Nombre *</label>
          <InputText v-model="editForm.firstName" class="w-full" />
        </div>
        <div>
          <label class="mb-1 block text-xs font-medium text-slate-700">Apellido *</label>
          <InputText v-model="editForm.lastName" class="w-full" />
        </div>
        <div>
          <label class="mb-1 block text-xs font-medium text-slate-700">Teléfono</label>
          <InputText v-model="editForm.phone" class="w-full" />
        </div>
      </div>
      <template #footer>
        <Button label="Cancelar" severity="secondary" text @click="editDialogVisible = false" />
        <Button label="Guardar cambios" :loading="saving" @click="submitEdit" />
      </template>
    </Dialog>

    <!-- Membership & Roles Dialog -->
    <Dialog
      v-model:visible="membershipDialogVisible"
      modal
      header="Asociar a residencial y roles"
      :style="{ width: '28rem', maxWidth: '95vw' }"
    >
      <div class="space-y-4">
        <p class="text-sm text-slate-600">
          Usuario: <strong>{{ selectedUser?.firstName }} {{ selectedUser?.lastName }}</strong>
        </p>
        <div v-if="isPlatformAdmin">
          <label class="mb-1 block text-xs font-medium text-slate-700">Residencial *</label>
          <Select
            v-model="membershipForm.residentialId"
            :options="auth.availableResidentials"
            option-label="name"
            option-value="id"
            placeholder="Seleccionar residencial"
            class="w-full"
          />
        </div>
        <div>
          <label class="mb-1 block text-xs font-medium text-slate-700">Roles asignados *</label>
          <MultiSelect
            v-model="membershipForm.roles"
            :options="roleOptions"
            option-label="label"
            option-value="value"
            placeholder="Seleccionar roles"
            class="w-full"
          />
        </div>
      </div>
      <template #footer>
        <Button
          label="Cancelar"
          severity="secondary"
          text
          @click="membershipDialogVisible = false"
        />
        <Button label="Guardar roles" :loading="saving" @click="submitMembership" />
      </template>
    </Dialog>
  </div>
</template>
