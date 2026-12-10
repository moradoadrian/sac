import { useToast } from 'primevue/usetoast';
import { extractApiError } from '@/services/http';

export function useNotifications() {
  const toast = useToast();

  function success(detail: string, summary = 'Operación exitosa') {
    toast.add({ severity: 'success', summary, detail, life: 3500 });
  }

  function error(err: unknown, fallback = 'No se pudo completar la operación') {
    toast.add({
      severity: 'error',
      summary: 'Error',
      detail: extractApiError(err, fallback),
      life: 5000,
    });
  }

  function info(detail: string, summary = 'Información') {
    toast.add({ severity: 'info', summary, detail, life: 3500 });
  }

  return { success, error, info };
}
