<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import Dialog from 'primevue/dialog';
import Button from 'primevue/button';
import Tag from 'primevue/tag';
import Message from 'primevue/message';
import QRCode from 'qrcode';
import type { InvitationDto } from '@sac/shared-types';
import { useNotifications } from '@/composables/useNotifications';
import { formatDateTime, INVITATION_TYPE_LABELS } from '@/utils/formatters';

const props = defineProps<{
  visible: boolean;
  invitation: InvitationDto | null;
  qrToken: string | null;
}>();

const emit = defineEmits<{
  (e: 'update:visible', value: boolean): void;
}>();

const notify = useNotifications();
const qrDataUrl = ref('');
const generating = ref(false);

const canNativeShare = computed(
  () => typeof navigator !== 'undefined' && typeof navigator.share === 'function',
);

const shareText = computed(() => {
  if (!props.invitation || !props.qrToken) return '';
  return [
    `Invitación SAC — ${props.invitation.property?.identifier ?? 'Acceso residencial'}`,
    `Visitante: ${props.invitation.visitor?.fullName ?? ''}`,
    `Vigencia: ${formatDateTime(props.invitation.validFrom)} a ${formatDateTime(props.invitation.validUntil)}`,
    `Código de acceso: ${props.qrToken}`,
  ].join('\n');
});

watch(
  () => [props.visible, props.qrToken] as const,
  async ([isVisible, token]) => {
    if (!isVisible || !token) {
      qrDataUrl.value = '';
      return;
    }
    generating.value = true;
    try {
      qrDataUrl.value = await QRCode.toDataURL(token, {
        width: 260,
        margin: 2,
        errorCorrectionLevel: 'M',
        color: {
          dark: '#0F172A',
          light: '#FFFFFF',
        },
      });
    } catch {
      notify.error('No se pudo renderizar la imagen del código QR');
    } finally {
      generating.value = false;
    }
  },
  { immediate: true },
);

async function copyInvitation() {
  if (!shareText.value) return;
  try {
    await navigator.clipboard.writeText(shareText.value);
    notify.success('Código e instrucciones copiados al portapapeles');
  } catch {
    notify.error('No se pudo copiar al portapapeles');
  }
}

async function shareInvitation() {
  if (!canNativeShare.value || !shareText.value) {
    await copyInvitation();
    return;
  }
  try {
    await navigator.share({
      title: 'Invitación de acceso SAC',
      text: shareText.value,
    });
  } catch {
    // El usuario canceló el diálogo nativo de compartir
  }
}

function downloadQrImage() {
  if (!qrDataUrl.value || !props.invitation) return;
  const link = document.createElement('a');
  link.href = qrDataUrl.value;
  link.download = `sac-qr-${props.invitation.property?.identifier ?? 'invitacion'}.png`;
  link.click();
}
</script>

<template>
  <Dialog
    :visible="visible"
    modal
    header="Código QR de invitación"
    :style="{ width: '28rem', maxWidth: '95vw' }"
    @update:visible="emit('update:visible', $event)"
  >
    <div v-if="invitation && qrToken" class="space-y-4">
      <Message severity="info" :closable="false">
        Por seguridad, este código QR solo contiene un token opaco y únicamente se muestra en este
        momento. No se almacena en el navegador.
      </Message>

      <div class="flex flex-col items-center rounded-xl border border-slate-200 bg-slate-50 p-5">
        <img
          v-if="qrDataUrl"
          :src="qrDataUrl"
          alt="Código QR de acceso SAC"
          class="h-56 w-56 rounded-lg border border-slate-200 bg-white p-2"
        />
        <div
          v-else
          class="flex h-56 w-56 items-center justify-center rounded-lg border border-slate-200 bg-white text-xs text-slate-500"
        >
          {{ generating ? 'Generando código QR...' : 'Sin QR disponible' }}
        </div>

        <p class="mt-3 text-base font-semibold text-slate-900">
          {{ invitation.visitor?.fullName }}
        </p>
        <p class="text-xs text-slate-500">
          Vivienda {{ invitation.property?.identifier }} ·
          {{ INVITATION_TYPE_LABELS[invitation.type] }} ({{ invitation.maxEntries }}
          {{ invitation.maxEntries === 1 ? 'uso' : 'usos' }})
        </p>
        <div class="mt-2 flex flex-wrap justify-center gap-1.5">
          <Tag
            :value="`Desde: ${formatDateTime(invitation.validFrom)}`"
            severity="secondary"
          />
          <Tag
            :value="`Hasta: ${formatDateTime(invitation.validUntil)}`"
            severity="secondary"
          />
        </div>
      </div>

      <div class="grid grid-cols-1 gap-2 sm:grid-cols-3">
        <Button
          v-if="canNativeShare"
          label="Compartir"
          icon="pi pi-share-alt"
          size="small"
          @click="shareInvitation"
        />
        <Button
          label="Copiar"
          icon="pi pi-copy"
          severity="secondary"
          outlined
          size="small"
          @click="copyInvitation"
        />
        <Button
          label="Descargar"
          icon="pi pi-download"
          severity="secondary"
          outlined
          size="small"
          :disabled="!qrDataUrl"
          @click="downloadQrImage"
        />
      </div>
    </div>

    <template #footer>
      <Button label="Cerrar" @click="emit('update:visible', false)" />
    </template>
  </Dialog>
</template>
