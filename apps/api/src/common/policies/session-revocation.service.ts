import { Injectable } from '@nestjs/common';

export interface SessionRevocationListener {
  onSessionRevoked(sessionId: string): void | Promise<void>;
  onUserSessionsRevoked(userId: string): void | Promise<void>;
}

/**
 * Bus liviano en memoria para desacoplar la revocación de sesiones en AuthService
 * de la desconexión inmediata de sockets activos en AccessEventsGateway sin ciclos.
 */
@Injectable()
export class SessionRevocationService {
  private readonly listeners = new Set<SessionRevocationListener>();

  register(listener: SessionRevocationListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  async notifySessionRevoked(sessionId: string): Promise<void> {
    await Promise.allSettled(
      Array.from(this.listeners).map((listener) =>
        Promise.resolve(listener.onSessionRevoked(sessionId)),
      ),
    );
  }

  async notifyUserSessionsRevoked(userId: string): Promise<void> {
    await Promise.allSettled(
      Array.from(this.listeners).map((listener) =>
        Promise.resolve(listener.onUserSessionsRevoked(userId)),
      ),
    );
  }
}
