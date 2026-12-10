<script setup lang="ts">
import { useRouter } from 'vue-router';
import Button from 'primevue/button';
import SacLogo from '@/components/SacLogo.vue';

const router = useRouter();
</script>

<template>
  <div class="flex min-h-screen flex-col items-center justify-center bg-slate-50 px-6 text-center">
    <SacLogo class="mb-8" />
    <div class="max-w-md rounded-2xl border border-slate-200 bg-white p-8">
      <div
        class="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-red-50 text-red-600"
      >
        <i class="pi pi-lock text-xl" />
      </div>
      <p class="mt-4 text-xs font-semibold uppercase tracking-widest text-red-600">Error 403</p>
      <h1 class="mt-1 text-2xl font-semibold text-slate-900">Acceso no autorizado</h1>
      <p class="mt-2 text-sm text-slate-500">
        No cuentas con los permisos necesarios para consultar este módulo dentro del residencial
        activo.
      </p>
      <div class="mt-6 flex justify-center gap-3">
        <Button label="Ir al Dashboard" icon="pi pi-home" size="small" @click="router.push('/')" />
        <Button
          label="Volver"
          severity="secondary"
          outlined
          size="small"
          @click="router.back()"
        />
      </div>
    </div>
  </div>
</template>
