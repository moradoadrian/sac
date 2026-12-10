import { ref } from 'vue';
import { io, type Socket } from 'socket.io-client';

export type RealtimeConnectionStatus =
  | 'disconnected'
  | 'connecting'
  | 'connected'
  | 'reconnecting';

type EventHandler<T = unknown> = (payload: T) => void;

export function resolveRealtimeUrl(): string {
  const apiUrl = import.meta.env.VITE_API_URL || 'http://localhost:3000/api/v1';
  const base = apiUrl.replace(/\/api\/v1\/?$/i, '').replace(/\/+$/, '');
  return `${base}/realtime`;
}

class RealtimeService {
  private socket: Socket | null = null;
  private readonly listeners = new Map<string, Set<EventHandler>>();
  public readonly status = ref<RealtimeConnectionStatus>('disconnected');
  public readonly lastError = ref<string | null>(null);

  connect(): void {
    if (this.socket?.connected) {
      this.status.value = 'connected';
      return;
    }

    this.disconnect();
    this.status.value = 'connecting';
    this.lastError.value = null;

    const socket = io(resolveRealtimeUrl(), {
      withCredentials: true,
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionAttempts: 10,
      reconnectionDelay: 1500,
      reconnectionDelayMax: 10_000,
    });

    this.socket = socket;

    socket.on('connect', () => {
      this.status.value = 'connected';
      this.lastError.value = null;
    });

    socket.on('disconnect', () => {
      if (this.socket === socket) {
        this.status.value = 'disconnected';
      }
    });

    socket.io.on('reconnect_attempt', () => {
      if (this.socket === socket) {
        this.status.value = 'reconnecting';
      }
    });

    socket.io.on('reconnect', () => {
      if (this.socket === socket) {
        this.status.value = 'connected';
        this.lastError.value = null;
      }
    });

    socket.on('connect_error', (err) => {
      if (this.socket === socket) {
        this.lastError.value = err?.message || 'Error de conexión en tiempo real';
      }
    });

    socket.on('auth.error', (payload: { message?: string }) => {
      this.lastError.value = payload?.message || 'Sesión no autorizada para tiempo real';
      this.disconnect();
    });

    // Adjuntar listeners ya registrados
    for (const [event, handlers] of this.listeners.entries()) {
      for (const handler of handlers) {
        socket.on(event, handler);
      }
    }
  }

  reconnect(): void {
    this.disconnect();
    this.connect();
  }

  disconnect(): void {
    if (this.socket) {
      this.socket.removeAllListeners();
      this.socket.disconnect();
      this.socket = null;
    }
    this.status.value = 'disconnected';
  }

  on<T = unknown>(event: string, handler: EventHandler<T>): () => void {
    let set = this.listeners.get(event);
    if (!set) {
      set = new Set();
      this.listeners.set(event, set);
    }
    const typedHandler = handler as EventHandler;
    set.add(typedHandler);
    this.socket?.on(event, typedHandler);

    return () => {
      set?.delete(typedHandler);
      this.socket?.off(event, typedHandler);
    };
  }
}

export const realtimeService = new RealtimeService();
