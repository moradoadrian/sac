<script setup lang="ts">
defineProps<{
  icon: string;
  title: string;
  description: string;
}>();
</script>

<template>
  <div
    class="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 bg-white px-6 py-14 text-center"
  >
    <div
      class="flex h-12 w-12 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-500"
    >
      <i :class="[icon, 'text-xl']" />
    </div>
    <h3 class="mt-4 text-base font-semibold text-slate-900">{{ title }}</h3>
    <p class="mt-1.5 max-w-md text-sm text-slate-500">{{ description }}</p>
    <div class="mt-5">
      <slot />
    </div>
  </div>
</template>
