<script setup lang="ts">
import Dialog from 'primevue/dialog';
import Tag from 'primevue/tag';
import Button from 'primevue/button';
import type { AccessEventDto } from '@sac/shared-types';
import {
  ACCESS_DIRECTION_LABELS,
  ACCESS_METHOD_LABELS,
  ACCESS_RESULT_META,
  formatDateTime,
} from '@/utils/formatters';

defineProps<{
  visible: boolean;
  event: AccessEventDto | null;
}>();

const emit = defineEmits<{
  'update:visible': [value: boolean];
}>();
</script>

<template>
  <Dialog
    :visible="visible"
    modal
    header="Detalle de movimiento de acceso"
    :style="{ width: '38rem', maxWidth: '95vw' }"
    @update:visible="(val) => emit('update:visible', val)"
  >
    <div v-if="event" class="space-y-4">
      <div class="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3">
        <div class="flex items-center gap-2">
          <Tag
            :value="ACCESS_DIRECTION_LABELS[event.direction] ?? event.direction"
            :severity="event.direction === 'ENTRY' ? 'info' : 'secondary'"
          />
          <Tag
            :value="ACCESS_METHOD_LABELS[event.method] ?? event.method"
            severity="contrast"
          />
          <Tag
            :value="ACCESS_RESULT_META[event.result]?.label ?? event.result"
            :severity="ACCESS_RESULT_META[event.result]?.severity ?? 'secondary'"
          />
        </div>
        <span class="text-xs font-medium text-slate-600">
          {{ formatDateTime(event.occurredAt) }}
        </span>
      </div>

      <div class="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
        <div class="rounded-lg border border-slate-200 p-3">
          <p class="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Visitante</p>
          <p class="mt-1 font-semibold text-slate-900">
            {{ event.visitor?.fullName ?? 'No identificado (QR inválido)' }}
          </p>
          <p v-if="event.visitor?.phone" class="text-xs text-slate-500">
            Tel: {{ event.visitor.phone }}
          </p>
          <p v-if="event.visitor?.documentType" class="text-xs text-slate-500">
            Doc: {{ event.visitor.documentType }}
            {{ event.visitor.documentLast4 ? `•••• ${event.visitor.documentLast4}` : '' }}
          </p>
        </div>

        <div class="rounded-lg border border-slate-200 p-3">
          <p class="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Vivienda destino</p>
          <p class="mt-1 font-semibold text-slate-900">
            {{ event.property?.identifier ?? '—' }}
          </p>
          <p v-if="event.property?.street || event.property?.building" class="text-xs text-slate-500">
            {{ [event.property?.street, event.property?.building].filter(Boolean).join(' · ') }}
          </p>
        </div>

        <div class="rounded-lg border border-slate-200 p-3">
          <p class="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Punto de acceso</p>
          <p class="mt-1 font-medium text-slate-900">
            {{ event.accessPoint?.name ?? '—' }}
          </p>
          <p v-if="event.accessPoint?.code" class="text-xs text-slate-500">
            Código: {{ event.accessPoint.code }}
          </p>
        </div>

        <div class="rounded-lg border border-slate-200 p-3">
          <p class="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Guardia responsable</p>
          <p class="mt-1 font-medium text-slate-900">
            {{
              event.guard
                ? `${event.guard.firstName} ${event.guard.lastName}`
                : 'Superadministrador / Sistema'
            }}
          </p>
          <p v-if="event.guard?.email" class="text-xs text-slate-500">{{ event.guard.email }}</p>
        </div>
      </div>

      <div
        v-if="event.licensePlate || event.vehicle"
        class="rounded-lg border border-slate-200 bg-white p-3 text-sm"
      >
        <p class="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Vehículo</p>
        <p class="mt-1 font-mono font-semibold text-slate-900">
          {{ event.licensePlate ?? event.vehicle?.licensePlate }}
        </p>
        <p v-if="event.vehicle" class="text-xs text-slate-600">
          {{ [event.vehicle.brand, event.vehicle.model, event.vehicle.color].filter(Boolean).join(' · ') }}
        </p>
      </div>

      <div
        v-if="event.manualJustification"
        class="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm"
      >
        <p class="text-[11px] font-semibold uppercase tracking-wide text-amber-800">
          Motivo de autorización manual
        </p>
        <p class="mt-1 text-slate-800">{{ event.manualJustification }}</p>
      </div>

      <div v-if="event.notes" class="rounded-lg border border-slate-200 p-3 text-sm">
        <p class="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Observaciones</p>
        <p class="mt-1 text-slate-700">{{ event.notes }}</p>
      </div>

      <div class="flex flex-wrap gap-x-6 gap-y-1 border-t border-slate-100 pt-3 text-xs text-slate-500">
        <span v-if="event.residentialName">Residencial: {{ event.residentialName }}</span>
        <span v-if="event.relatedEntryEventId">
          Entrada vinculada: <span class="font-mono">{{ event.relatedEntryEventId.slice(0, 8) }}</span>
        </span>
        <span v-if="event.exitEventId">
          Salida registrada: <span class="font-mono">{{ event.exitEventId.slice(0, 8) }}</span>
        </span>
        <span v-if="event.invitation">
          Invitación: {{ event.invitation.entriesCount }}/{{ event.invitation.maxEntries }} usos
        </span>
      </div>
    </div>

    <template #footer>
      <Button label="Cerrar" severity="secondary" outlined @click="emit('update:visible', false)" />
    </template>
  </Dialog>
</template>
