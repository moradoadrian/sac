<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue';
import Button from 'primevue/button';
import InputText from 'primevue/inputtext';
import Tag from 'primevue/tag';
import Message from 'primevue/message';
import { Html5Qrcode } from 'html5-qrcode';
import {
  InvitationValidationCode,
  type ValidateInvitationResponse,
} from '@sac/shared-types';
import { invitationsService } from '@/services/invitations.service';
import { useAuthStore } from '@/stores/auth.store';
import { extractApiError } from '@/services/http';
import { formatDateTime, INVITATION_TYPE_LABELS } from '@/utils/formatters';
import PageHeader from '@/components/PageHeader.vue';
import EmptyState from '@/components/EmptyState.vue';

const auth = useAuthStore();

const SCANNER_ELEMENT_ID = 'sac-guard-qr-reader';
let scannerInstance: Html5Qrcode | null = null;

const cameraActive = ref(false);
const cameraError = ref('');
const validating = ref(false);
const networkError = ref('');
const manualToken = ref('');
const validationResult = ref<ValidateInvitationResponse | null>(null);

const resultVisual = computed(() => {
  const res = validationResult.value;
  if (!res) return null;
  if (res.valid) {
    return {
      title: 'ACCESO AUTORIZADO',
      containerClass: 'border-emerald-300 bg-emerald-50/70',
      badgeSeverity: 'success' as const,
      icon: 'pi pi-check-circle text-emerald-600',
    };
  }
  if (
    res.code === InvitationValidationCode.INVITATION_EXPIRED ||
    res.code === InvitationValidationCode.INVITATION_NOT_YET_VALID
  ) {
    return {
      title: 'INVITACIÓN FUERA DE VIGENCIA',
      containerClass: 'border-amber-300 bg-amber-50/70',
      badgeSeverity: 'warn' as const,
      icon: 'pi pi-clock text-amber-600',
    };
  }
  return {
    title: 'ACCESO RECHAZADO',
    containerClass: 'border-red-300 bg-red-50/70',
    badgeSeverity: 'danger' as const,
    icon: 'pi pi-times-circle text-red-600',
  };
});

async function startCamera() {
  cameraError.value = '';
  networkError.value = '';
  validationResult.value = null;

  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    cameraError.value =
      'Este navegador no admite acceso a cámara. Utilice la captura manual de token.';
    return;
  }

  try {
    scannerInstance = new Html5Qrcode(SCANNER_ELEMENT_ID);
    cameraActive.value = true;
    await scannerInstance.start(
      { facingMode: 'environment' },
      { fps: 10, qrbox: { width: 240, height: 240 } },
      async (decodedText) => {
        if (validating.value) return;
        await stopCamera();
        await submitToken(decodedText);
      },
      () => {
        // Ignorar frames sin QR detectado
      },
    );
  } catch {
    cameraActive.value = false;
    cameraError.value =
      'No se pudo activar la cámara (verifique permisos del navegador o HTTPS). Puede usar la validación manual.';
    await stopCamera();
  }
}

async function stopCamera() {
  if (scannerInstance) {
    try {
      if (scannerInstance.isScanning) {
        await scannerInstance.stop();
      }
      scannerInstance.clear();
    } catch {
      // Limpieza silenciosa del escáner
    } finally {
      scannerInstance = null;
    }
  }
  cameraActive.value = false;
}

async function submitToken(rawToken: string) {
  const token = rawToken.trim();
  if (token.length < 16) {
    networkError.value = 'Ingrese un token QR válido (mínimo 16 caracteres).';
    return;
  }

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    networkError.value =
      'Sin conexión a internet. SAC requiere validación en línea con el servidor para autorizar accesos.';
    return;
  }

  validating.value = true;
  networkError.value = '';
  validationResult.value = null;

  try {
    validationResult.value = await invitationsService.validateQr(token, true);
    manualToken.value = '';
  } catch (err) {
    networkError.value = extractApiError(
      err,
      'No se pudo contactar al servidor para validar el código QR. Acceso no autorizado.',
    );
  } finally {
    validating.value = false;
  }
}

function resetValidation() {
  validationResult.value = null;
  networkError.value = '';
  manualToken.value = '';
}

onBeforeUnmount(() => {
  void stopCamera();
});
</script>

<template>
  <div>
    <PageHeader
      title="Panel de vigilancia · Validación QR"
      :subtitle="`Verificación en línea de invitaciones · ${auth.activeResidentialName}`"
    />

    <EmptyState
      v-if="!auth.activeResidentialId"
      icon="pi pi-shield"
      title="Selecciona un residencial activo"
      description="Debe contar con un residencial activo en sesión para validar códigos QR en caseta."
    />

    <div v-else class="grid grid-cols-1 gap-6 lg:grid-cols-12">
      <!-- Scanner & Manual input -->
      <section class="space-y-5 rounded-xl border border-slate-200 bg-white p-6 lg:col-span-6">
        <div class="flex items-center justify-between">
          <div>
            <h2 class="text-base font-semibold text-slate-900">Escáner de cámara</h2>
            <p class="text-xs text-slate-500">
              Validación en línea obligatoria contra el servidor SAC.
            </p>
          </div>
          <Button
            v-if="!cameraActive"
            label="Activar cámara"
            icon="pi pi-camera"
            size="small"
            :disabled="validating"
            @click="startCamera"
          />
          <Button
            v-else
            label="Detener"
            icon="pi pi-stop-circle"
            severity="danger"
            outlined
            size="small"
            @click="stopCamera"
          />
        </div>

        <Message v-if="cameraError" severity="warn" :closable="false">
          {{ cameraError }}
        </Message>

        <div
          class="flex min-h-64 flex-col items-center justify-center overflow-hidden rounded-xl border border-dashed border-slate-300 bg-slate-950/95 p-3"
        >
          <div :id="SCANNER_ELEMENT_ID" class="w-full max-w-sm" />
          <div v-if="!cameraActive" class="py-10 text-center text-slate-300">
            <i class="pi pi-qrcode text-3xl text-blue-400" />
            <p class="mt-3 text-sm font-medium">Cámara en espera</p>
            <p class="mt-1 text-xs text-slate-400">
              Presione «Activar cámara» para escanear el QR del visitante.
            </p>
          </div>
        </div>

        <!-- Manual token fallback -->
        <div class="border-t border-slate-100 pt-4">
          <label for="manual-token" class="mb-1.5 block text-xs font-medium text-slate-700">
            Captura manual de código (alternativa)
          </label>
          <form class="flex gap-2" @submit.prevent="submitToken(manualToken)">
            <InputText
              id="manual-token"
              v-model="manualToken"
              placeholder="Pegue o capture el token de invitación..."
              class="w-full font-mono text-sm"
              autocomplete="off"
              :disabled="validating"
            />
            <Button
              type="submit"
              label="Validar"
              icon="pi pi-check"
              size="small"
              :loading="validating"
            />
          </form>
        </div>

        <Message v-if="networkError" severity="error" :closable="false">
          {{ networkError }}
        </Message>
      </section>

      <!-- Validation Result Panel -->
      <section class="rounded-xl border border-slate-200 bg-white p-6 lg:col-span-6">
        <div class="mb-4 flex items-center justify-between">
          <h2 class="text-base font-semibold text-slate-900">Resultado de validación</h2>
          <Button
            v-if="validationResult"
            label="Nueva validación"
            icon="pi pi-refresh"
            severity="secondary"
            text
            size="small"
            @click="resetValidation"
          />
        </div>

        <div
          v-if="!validationResult"
          class="flex min-h-72 flex-col items-center justify-center rounded-xl border border-slate-100 bg-slate-50 px-6 text-center"
        >
          <i class="pi pi-verified text-3xl text-slate-400" />
          <p class="mt-3 text-sm font-medium text-slate-700">Sin validación reciente</p>
          <p class="mt-1 max-w-xs text-xs text-slate-500">
            Escanee un código QR o capture un token manualmente para verificar la autorización en
            tiempo real.
          </p>
        </div>

        <div
          v-else-if="resultVisual"
          class="space-y-5 rounded-xl border-2 p-5"
          :class="resultVisual.containerClass"
        >
          <div class="flex items-start justify-between gap-3">
            <div class="flex items-center gap-3">
              <i :class="[resultVisual.icon, 'text-2xl']" />
              <div>
                <p class="text-base font-bold tracking-tight text-slate-900">
                  {{ resultVisual.title }}
                </p>
                <p class="text-sm text-slate-700">{{ validationResult.message }}</p>
              </div>
            </div>
            <Tag :value="validationResult.code" :severity="resultVisual.badgeSeverity" />
          </div>

          <div
            v-if="validationResult.valid && validationResult.invitation"
            class="space-y-3 rounded-lg border border-emerald-200 bg-white p-4 text-sm"
          >
            <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <p class="text-xs uppercase text-slate-400">Visitante</p>
                <p class="font-semibold text-slate-900">
                  {{ validationResult.invitation.visitor.fullName }}
                </p>
                <p
                  v-if="validationResult.invitation.visitor.documentType"
                  class="text-xs text-slate-500"
                >
                  {{ validationResult.invitation.visitor.documentType }}
                  <span v-if="validationResult.invitation.visitor.documentLast4">
                    ····{{ validationResult.invitation.visitor.documentLast4 }}
                  </span>
                </p>
              </div>
              <div>
                <p class="text-xs uppercase text-slate-400">Destino</p>
                <p class="font-semibold text-slate-900">
                  Vivienda {{ validationResult.invitation.property.identifier }}
                </p>
                <p class="text-xs text-slate-500">
                  Autoriza: {{ validationResult.invitation.resident.firstName }}
                  {{ validationResult.invitation.resident.lastName }}
                </p>
              </div>
              <div>
                <p class="text-xs uppercase text-slate-400">Tipo / Usos</p>
                <p class="font-medium text-slate-800">
                  {{ INVITATION_TYPE_LABELS[validationResult.invitation.type] }} ·
                  {{ validationResult.invitation.entriesCount }}/{{
                    validationResult.invitation.maxEntries
                  }}
                </p>
              </div>
              <div>
                <p class="text-xs uppercase text-slate-400">Acompañantes</p>
                <p class="font-medium text-slate-800">
                  {{ validationResult.invitation.companionsCount }}
                </p>
              </div>
            </div>

            <div
              v-if="validationResult.invitation.vehicles.length > 0"
              class="border-t border-slate-100 pt-3"
            >
              <p class="text-xs uppercase text-slate-400">Vehículo autorizado</p>
              <div
                v-for="veh in validationResult.invitation.vehicles"
                :key="veh.id"
                class="mt-1 flex items-center gap-2"
              >
                <span
                  class="rounded border border-slate-300 bg-slate-100 px-2 py-0.5 font-mono text-xs font-bold"
                >
                  {{ veh.licensePlate }}
                </span>
                <span class="text-xs text-slate-600">
                  {{ [veh.brand, veh.model, veh.color].filter(Boolean).join(' · ') }}
                </span>
              </div>
            </div>

            <div class="border-t border-slate-100 pt-2 text-xs text-slate-500">
              Vigencia: {{ formatDateTime(validationResult.invitation.validFrom) }} →
              {{ formatDateTime(validationResult.invitation.validUntil) }}
            </div>
          </div>
        </div>
      </section>
    </div>
  </div>
</template>
