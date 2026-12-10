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
        class="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-slate-100 text-slate-700"
      >
        <i class="pi pi-compass text-xl" />
      </div>
      <p class="mt-4 text-xs font-semibold uppercase tracking-widest text-blue-600">Error 404</p>
      <h1 class="mt-1 text-2xl font-semibold text-slate-900">Página no encontrada</h1>
      <p class="mt-2 text-sm text-slate-500">
        La ruta que intentas abrir no existe o fue movida dentro de la plataforma SAC.
      </p>
      <div class="mt-6 flex justify-center gap-3">
        <Button label="Ir al Dashboard" icon="pi pi-home" size="small" @click="router.push('/')" />
      </div>
    </div>
  </div>
</template>
