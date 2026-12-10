<script setup lang="ts">
import { ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useForm } from 'vee-validate';
import { toTypedSchema } from '@vee-validate/zod';
import { z } from 'zod';
import InputText from 'primevue/inputtext';
import Password from 'primevue/password';
import Button from 'primevue/button';
import Dialog from 'primevue/dialog';
import Message from 'primevue/message';
import { useAuthStore } from '@/stores/auth.store';
import { authService } from '@/services/auth.service';
import { extractApiError } from '@/services/http';
import { useNotifications } from '@/composables/useNotifications';
import SacLogo from '@/components/SacLogo.vue';

const router = useRouter();
const route = useRoute();
const auth = useAuthStore();
const notify = useNotifications();

const serverError = ref('');
const forgotVisible = ref(false);
const forgotEmail = ref('');
const forgotLoading = ref(false);
const forgotMessage = ref('');

const loginSchema = toTypedSchema(
  z.object({
    email: z.string().min(1, 'Ingrese su correo electrónico').email('Correo inválido'),
    password: z.string().min(8, 'La contraseña debe tener al menos 8 caracteres'),
  }),
);

const { handleSubmit, defineField, errors, isSubmitting } = useForm({
  validationSchema: loginSchema,
  initialValues: {
    email: '',
    password: '',
  },
});

const [email] = defineField('email');
const [password] = defineField('password');

const onSubmit = handleSubmit(async (values) => {
  serverError.value = '';
  try {
    await auth.login({ email: values.email.trim(), password: values.password });
    const redirect = typeof route.query.redirect === 'string' ? route.query.redirect : '/';
    await router.push(redirect);
  } catch (err) {
    serverError.value = extractApiError(err, 'Credenciales inválidas');
  }
});

async function submitForgotPassword() {
  if (!forgotEmail.value.trim()) return;
  forgotLoading.value = true;
  forgotMessage.value = '';
  try {
    const res = await authService.forgotPassword(forgotEmail.value.trim());
    forgotMessage.value = res.message;
    notify.info(res.message, 'Recuperación de acceso');
  } catch (err) {
    notify.error(err, 'No se pudo procesar la solicitud');
  } finally {
    forgotLoading.value = false;
  }
}
</script>

<template>
  <div class="grid min-h-screen grid-cols-1 lg:grid-cols-12">
    <!-- Left corporate brand panel -->
    <section
      class="hidden lg:col-span-5 lg:flex lg:flex-col lg:justify-between bg-slate-900 p-10 text-white"
    >
      <SacLogo dark />

      <div class="max-w-md space-y-6">
        <div
          class="inline-flex items-center gap-2 rounded-full border border-slate-700 bg-slate-800/80 px-3 py-1 text-xs font-medium text-blue-300"
        >
          <span class="h-1.5 w-1.5 rounded-full bg-emerald-400" />
          Plataforma SaaS Multi-Tenant
        </div>
        <h1 class="text-3xl font-semibold leading-tight tracking-tight">
          Control de acceso residencial moderno, seguro y trazable.
        </h1>
        <p class="text-sm leading-relaxed text-slate-400">
          Administra múltiples residenciales, viviendas, residentes, personal de vigilancia e
          invitaciones con aislamiento total de información y control de permisos por rol.
        </p>

        <div class="grid grid-cols-2 gap-4 pt-2">
          <div class="rounded-lg border border-slate-800 bg-slate-800/50 p-4">
            <i class="pi pi-shield text-blue-400 text-base" />
            <p class="mt-2.5 text-sm font-medium text-white">Aislamiento por residencial</p>
            <p class="mt-1 text-xs text-slate-400">
              Validación de membresía y permisos en cada operación.
            </p>
          </div>
          <div class="rounded-lg border border-slate-800 bg-slate-800/50 p-4">
            <i class="pi pi-qrcode text-blue-400 text-base" />
            <p class="mt-2.5 text-sm font-medium text-white">Arquitectura PWA</p>
            <p class="mt-1 text-xs text-slate-400">
              Lista para escritorio, tablet en caseta y móvil.
            </p>
          </div>
        </div>
      </div>

      <p class="text-xs text-slate-500">
        © {{ new Date().getFullYear() }} SAC — Sistema de Acceso y Control Residencial
      </p>
    </section>

    <!-- Right login form -->
    <section class="flex items-center justify-center bg-slate-50 p-6 lg:col-span-7">
      <div class="w-full max-w-md">
        <div class="mb-8 flex justify-center lg:hidden">
          <SacLogo />
        </div>

        <div class="rounded-2xl border border-slate-200 bg-white p-7 sm:p-9">
          <div class="mb-6">
            <h2 class="text-xl font-semibold tracking-tight text-slate-900">Iniciar sesión</h2>
            <p class="mt-1 text-sm text-slate-500">
              Ingresa tus credenciales corporativas o de residente para continuar.
            </p>
          </div>

          <Message v-if="serverError" severity="error" :closable="false" class="mb-5">
            {{ serverError }}
          </Message>

          <form class="space-y-5" @submit.prevent="onSubmit">
            <div>
              <label for="email" class="mb-1.5 block text-sm font-medium text-slate-700">
                Correo electrónico
              </label>
              <InputText
                id="email"
                v-model="email"
                type="email"
                autocomplete="email"
                placeholder="nombre@residencial.com"
                class="w-full"
                :invalid="Boolean(errors.email)"
              />
              <small v-if="errors.email" class="mt-1 block text-xs text-red-600">
                {{ errors.email }}
              </small>
            </div>

            <div>
              <div class="mb-1.5 flex items-center justify-between">
                <label for="password" class="text-sm font-medium text-slate-700">
                  Contraseña
                </label>
                <button
                  type="button"
                  class="text-xs font-medium text-blue-600 hover:text-blue-700"
                  @click="forgotVisible = true"
                >
                  ¿Olvidaste tu contraseña?
                </button>
              </div>
              <Password
                id="password"
                v-model="password"
                :feedback="false"
                toggle-mask
                fluid
                placeholder="••••••••"
                input-class="w-full"
                :invalid="Boolean(errors.password)"
              />
              <small v-if="errors.password" class="mt-1 block text-xs text-red-600">
                {{ errors.password }}
              </small>
            </div>

            <Button
              type="submit"
              label="Ingresar a SAC"
              icon="pi pi-arrow-right"
              icon-pos="right"
              :loading="isSubmitting || auth.loading"
              class="w-full !bg-blue-600 !border-blue-600 hover:!bg-blue-700"
            />
          </form>
        </div>

        <p class="mt-6 text-center text-xs text-slate-500">
          Acceso restringido a personal y residentes autorizados.
        </p>
      </div>
    </section>

    <!-- Forgot password dialog -->
    <Dialog
      v-model:visible="forgotVisible"
      modal
      header="Recuperar contraseña"
      :style="{ width: '26rem' }"
    >
      <div class="space-y-4">
        <p class="text-sm text-slate-600">
          Ingresa tu correo electrónico registrado. Si la cuenta existe, enviaremos instrucciones de
          restablecimiento.
        </p>
        <div>
          <label for="forgot-email" class="mb-1.5 block text-sm font-medium text-slate-700">
            Correo electrónico
          </label>
          <InputText
            id="forgot-email"
            v-model="forgotEmail"
            type="email"
            class="w-full"
            placeholder="usuario@residencial.com"
          />
        </div>
        <Message v-if="forgotMessage" severity="info" :closable="false">
          {{ forgotMessage }}
        </Message>
      </div>
      <template #footer>
        <Button label="Cerrar" severity="secondary" text @click="forgotVisible = false" />
        <Button
          label="Enviar instrucciones"
          :loading="forgotLoading"
          @click="submitForgotPassword"
        />
      </template>
    </Dialog>
  </div>
</template>
