<script setup lang="ts">
defineProps<{
  dark?: boolean;
  compact?: boolean;
}>();
</script>

<template>
  <div class="inline-flex items-center gap-2.5 select-none">
    <div
      class="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border"
      :class="
        dark
          ? 'bg-blue-600/15 border-blue-500/30 text-blue-400'
          : 'bg-slate-900 border-slate-800 text-blue-400'
      "
    >
      <svg class="h-5 w-5" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path
          d="M12 2.5L19.5 5.6V11.4C19.5 16.3 16.2 20.4 12 21.5C7.8 20.4 4.5 16.3 4.5 11.4V5.6L12 2.5Z"
          stroke="currentColor"
          stroke-width="1.8"
          stroke-linejoin="round"
        />
        <path
          d="M9 12.2L11.1 14.3L15.4 9.8"
          stroke="#FFFFFF"
          stroke-width="1.9"
          stroke-linecap="round"
          stroke-linejoin="round"
        />
      </svg>
    </div>
    <div v-if="!compact" class="flex flex-col leading-tight">
      <span
        class="text-base font-bold tracking-tight"
        :class="dark ? 'text-white' : 'text-slate-900'"
      >
        SAC
      </span>
      <span
        class="text-[11px] font-medium tracking-wide uppercase"
        :class="dark ? 'text-slate-400' : 'text-slate-500'"
      >
        Control Residencial
      </span>
    </div>
  </div>
</template>
