<script setup lang="ts">
import { reactive, ref } from 'vue';
import InputText from 'primevue/inputtext';
import Password from 'primevue/password';
import Button from 'primevue/button';
import Tag from 'primevue/tag';
import { useAuthStore } from '@/stores/auth.store';
import { authService } from '@/services/auth.service';
import { useNotifications } from '@/composables/useNotifications';
import { formatDateTime, ROLE_LABELS } from '@/utils/formatters';
import PageHeader from '@/components/PageHeader.vue';
import PushNotificationsCard from '@/components/PushNotificationsCard.vue';

const auth = useAuthStore();
const notify = useNotifications();

const savingProfile = ref(false);
const savingPassword = ref(false);

const profileForm = reactive({
  firstName: auth.user?.firstName ?? '',
  lastName: auth.user?.lastName ?? '',
  phone: auth.user?.phone ?? '',
});

const passwordForm = reactive({
  currentPassword: '',
  newPassword: '',
  confirmPassword: '',
});

async function saveProfile() {
  savingProfile.value = true;
  try {
    await auth.updateProfile({
      firstName: profileForm.firstName.trim(),
      lastName: profileForm.lastName.trim(),
      phone: profileForm.phone.trim(),
    });
    notify.success('Perfil actualizado correctamente');
  } catch (err) {
    notify.error(err, 'No se pudo actualizar el perfil');
  } finally {
    savingProfile.value = false;
  }
}

async function submitPasswordChange() {
  if (passwordForm.newPassword !== passwordForm.confirmPassword) {
    notify.error('La confirmación de contraseña no coincide');
    return;
  }
  savingPassword.value = true;
  try {
    await authService.changePassword({
      currentPassword: passwordForm.currentPassword,
      newPassword: passwordForm.newPassword,
    });
    passwordForm.currentPassword = '';
    passwordForm.newPassword = '';
    passwordForm.confirmPassword = '';
    notify.success('Contraseña actualizada correctamente');
  } catch (err) {
    notify.error(err, 'No se pudo actualizar la contraseña');
  } finally {
    savingPassword.value = false;
  }
}
</script>

<template>
  <div>
    <PageHeader
      title="Mi perfil"
      subtitle="Administra tu información personal, seguridad y membresías activas."
    />

    <div class="grid grid-cols-1 gap-6 lg:grid-cols-3">
      <!-- Summary & Memberships -->
      <div class="space-y-6">
        <div class="rounded-xl border border-slate-200 bg-white p-6">
          <div class="flex items-center gap-4">
            <div
              class="flex h-14 w-14 items-center justify-center rounded-xl bg-slate-900 text-lg font-semibold text-white"
            >
              {{ auth.initials }}
            </div>
            <div class="min-w-0">
              <h2 class="truncate text-base font-semibold text-slate-900">{{ auth.fullName }}</h2>
              <p class="truncate text-sm text-slate-500">{{ auth.user?.email }}</p>
              <p class="mt-1 text-xs text-slate-400">
                Miembro desde {{ formatDateTime(auth.user?.createdAt) }}
              </p>
            </div>
          </div>

          <div class="mt-5 border-t border-slate-100 pt-4">
            <p class="text-xs font-medium uppercase tracking-wider text-slate-500">
              Residenciales y roles
            </p>
            <div class="mt-3 space-y-2.5">
              <div
                v-if="auth.isPlatformAdmin"
                class="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-3 py-2"
              >
                <span class="text-xs font-medium text-slate-800">Plataforma SAC</span>
                <Tag value="Superadmin" severity="contrast" />
              </div>

              <div
                v-for="m in auth.user?.memberships ?? []"
                :key="m.membershipId"
                class="rounded-lg border border-slate-200 px-3 py-2.5"
              >
                <p class="text-xs font-semibold text-slate-900">{{ m.residentialName }}</p>
                <div class="mt-1.5 flex flex-wrap gap-1">
                  <Tag
                    v-for="role in m.roles"
                    :key="role"
                    :value="ROLE_LABELS[role] ?? role"
                    severity="info"
                  />
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- Forms -->
      <div class="space-y-6 lg:col-span-2">
        <section class="rounded-xl border border-slate-200 bg-white p-6">
          <h3 class="text-base font-semibold text-slate-900">Datos personales</h3>
          <p class="mt-0.5 text-xs text-slate-500">
            Información visible para administradores del residencial.
          </p>

          <form class="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2" @submit.prevent="saveProfile">
            <div>
              <label class="mb-1 block text-xs font-medium text-slate-700">Nombre</label>
              <InputText v-model="profileForm.firstName" class="w-full" />
            </div>
            <div>
              <label class="mb-1 block text-xs font-medium text-slate-700">Apellido</label>
              <InputText v-model="profileForm.lastName" class="w-full" />
            </div>
            <div class="sm:col-span-2">
              <label class="mb-1 block text-xs font-medium text-slate-700">Teléfono</label>
              <InputText v-model="profileForm.phone" class="w-full" />
            </div>
            <div class="sm:col-span-2 flex justify-end">
              <Button type="submit" label="Guardar cambios" size="small" :loading="savingProfile" />
            </div>
          </form>
        </section>

        <section class="rounded-xl border border-slate-200 bg-white p-6">
          <h3 class="text-base font-semibold text-slate-900">Seguridad y contraseña</h3>
          <p class="mt-0.5 text-xs text-slate-500">
            Al cambiar tu contraseña, se cerrarán tus demás sesiones activas.
          </p>

          <form class="mt-5 space-y-4" @submit.prevent="submitPasswordChange">
            <div>
              <label class="mb-1 block text-xs font-medium text-slate-700">
                Contraseña actual
              </label>
              <Password
                v-model="passwordForm.currentPassword"
                :feedback="false"
                toggle-mask
                fluid
              />
            </div>
            <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label class="mb-1 block text-xs font-medium text-slate-700">
                  Nueva contraseña
                </label>
                <Password
                  v-model="passwordForm.newPassword"
                  :feedback="false"
                  toggle-mask
                  fluid
                />
              </div>
              <div>
                <label class="mb-1 block text-xs font-medium text-slate-700">
                  Confirmar nueva contraseña
                </label>
                <Password
                  v-model="passwordForm.confirmPassword"
                  :feedback="false"
                  toggle-mask
                  fluid
                />
              </div>
            </div>
            <div class="flex justify-end">
              <Button
                type="submit"
                label="Actualizar contraseña"
                severity="secondary"
                size="small"
                :loading="savingPassword"
              />
            </div>
          </form>
        </section>

        <PushNotificationsCard />
      </div>
    </div>
  </div>
</template>
