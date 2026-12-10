<script setup lang="ts">
defineProps<{
  label: string;
  value: number | string;
  subtext?: string;
  icon: string;
  accent?: 'blue' | 'navy' | 'green' | 'amber' | 'slate';
}>();

const accentStyles: Record<string, string> = {
  blue: 'bg-blue-50 text-blue-600 border-blue-100',
  navy: 'bg-slate-100 text-slate-800 border-slate-200',
  green: 'bg-emerald-50 text-emerald-600 border-emerald-100',
  amber: 'bg-amber-50 text-amber-600 border-amber-100',
  slate: 'bg-slate-100 text-slate-600 border-slate-200',
};
</script>

<template>
  <div
    class="rounded-xl border border-slate-200 bg-white p-5 transition-colors hover:border-slate-300"
  >
    <div class="flex items-start justify-between gap-3">
      <div>
        <p class="text-xs font-medium uppercase tracking-wider text-slate-500">{{ label }}</p>
        <p class="mt-2 text-2xl font-semibold tracking-tight text-slate-900">{{ value }}</p>
        <p v-if="subtext" class="mt-1 text-xs text-slate-500">{{ subtext }}</p>
      </div>
      <div
        class="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border"
        :class="accentStyles[accent ?? 'blue']"
      >
        <i :class="[icon, 'text-base']" />
      </div>
    </div>
  </div>
</template>
