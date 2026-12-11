import { Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import {
  ConnectedSocket,
  OnGatewayConnection,
  OnGatewayDisconnect,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';
import {
  NotificationDto,
  PermissionCode,
  RealtimeAccessEventPayload,
  RealtimeNotificationsReadPayload,
} from '@sac/shared-types';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { parseAllowedOrigins } from '../config/env.schema';
import { PrismaService } from '../common/prisma/prisma.service';
import { RequestUser } from '../common/interfaces/request-user.interface';
import { SessionRevocationService } from '../common/policies/session-revocation.service';

export function parseCookieHeader(cookieHeader: string | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  if (!cookieHeader) return result;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      try {
        result[key] = decodeURIComponent(val);
      } catch {
        result[key] = val;
      }
    }
  }
  return result;
}

export const REALTIME_EVENTS = {
  ACCESS_ENTRY_AUTHORIZED: 'access.entry.authorized',
  ACCESS_EXIT_REGISTERED: 'access.exit.registered',
  ACCESS_ENTRY_DENIED: 'access.entry.denied',
  NOTIFICATIONS_CREATED: 'notifications.created',
  NOTIFICATIONS_READ: 'notifications.read',
  CONNECTED: 'realtime.connected',
  AUTH_ERROR: 'auth.error',
  SESSION_REVOKED: 'session.revoked',
} as const;

/**
 * Gateway WebSocket autenticado y aislado por tenant en `/realtime`.
 *
 * Reglas de seguridad:
 * - Reutiliza JwtAuthGuard.authenticateAccessToken (JWT + RefreshSession activa + membresías DB).
 * - El servidor resuelve y asigna todas las salas; rechaza cualquier intento del cliente de unirse a salas arbitrarias.
 * - `guard:<residentialId>`: solo usuarios con permisos de vigilancia/supervisión en ese residencial.
 * - `property:<residentialId>:<propertyId>`: solo residentes con relación activa y vigente sobre esa vivienda.
 * - `user:<userId>:residential:<residentialId>`: solo notificaciones personales del usuario en su residencial activo.
 * - `session:<sessionId>`: desconexión inmediata cuando la sesión se revoca o cambia de residencial.
 */
@WebSocketGateway({
  namespace: '/realtime',
  transports: ['websocket', 'polling'],
  pingInterval: 25_000,
  pingTimeout: 20_000,
  cors: {
    origin: parseAllowedOrigins(process.env.APP_URL),
    credentials: true,
  },
})
export class AccessEventsGateway
  implements OnGatewayConnection, OnGatewayDisconnect, OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(AccessEventsGateway.name);
  private unsubscribeRevocation: (() => void) | null = null;

  @WebSocketServer()
  server!: Server;

  constructor(
    private readonly jwtAuthGuard: JwtAuthGuard,
    private readonly prisma: PrismaService,
    private readonly sessionRevocation: SessionRevocationService,
  ) {}

  onModuleInit(): void {
    this.unsubscribeRevocation = this.sessionRevocation.register({
      onSessionRevoked: (sessionId) => this.disconnectSession(sessionId),
      onUserSessionsRevoked: (userId) => this.disconnectUser(userId),
    });
  }

  onModuleDestroy(): void {
    this.unsubscribeRevocation?.();
    this.unsubscribeRevocation = null;
  }

  async handleConnection(client: Socket): Promise<void> {
    try {
      const token = this.extractTokenFromHandshake(client);
      if (!token) {
        client.emit(REALTIME_EVENTS.AUTH_ERROR, { message: 'Sesión no autenticada' });
        client.disconnect(true);
        return;
      }

      const user = await this.jwtAuthGuard.authenticateAccessToken(token);
      const rooms = await this.resolveAuthorizedRooms(user);

      client.data.user = user;
      client.data.rooms = rooms;

      for (const room of rooms) {
        await client.join(room);
      }

      client.emit(REALTIME_EVENTS.CONNECTED, {
        residentialId: user.activeResidentialId,
        roomsCount: rooms.length,
      });
    } catch {
      client.emit(REALTIME_EVENTS.AUTH_ERROR, { message: 'Sesión inválida o expirada' });
      client.disconnect(true);
    }
  }

  handleDisconnect(client: Socket): void {
    this.logger.debug(`Realtime client disconnected: ${client.id}`);
  }

  /**
   * Bloquea explícitamente cualquier intento del cliente de unirse a salas arbitrarias.
   */
  @SubscribeMessage('join')
  handleForbiddenJoin(): { ok: false; error: string } {
    return {
      ok: false,
      error: 'Las salas en tiempo real son asignadas exclusivamente por el servidor',
    };
  }

  @SubscribeMessage('subscribe')
  handleForbiddenSubscribe(): { ok: false; error: string } {
    return {
      ok: false,
      error: 'No está permitido suscribirse manualmente a salas arbitrarias',
    };
  }

  @SubscribeMessage('session.verify')
  async handleSessionVerify(@ConnectedSocket() client: Socket): Promise<{ valid: boolean }> {
    const user = client.data?.user as RequestUser | undefined;
    if (!user) {
      client.disconnect(true);
      return { valid: false };
    }
    const stillValid = await this.isSessionStillValid(user.sessionId, user.userId);
    if (!stillValid) {
      client.emit(REALTIME_EVENTS.SESSION_REVOKED, {
        message: 'La sesión ya no es válida',
      });
      client.disconnect(true);
      return { valid: false };
    }
    return { valid: true };
  }

  // ===========================================================================
  // EMISIÓN POST-COMMIT CON AISLAMIENTO POR SALA Y VERIFICACIÓN DE SESIÓN
  // ===========================================================================

  async emitAccessEntryAuthorized(payload: RealtimeAccessEventPayload): Promise<void> {
    const rooms = [this.guardRoom(payload.residentialId)];
    if (payload.propertyId) {
      rooms.push(this.propertyRoom(payload.residentialId, payload.propertyId));
    }
    await this.emitVerifiedToRooms(rooms, REALTIME_EVENTS.ACCESS_ENTRY_AUTHORIZED, payload);
  }

  async emitAccessExitRegistered(payload: RealtimeAccessEventPayload): Promise<void> {
    const rooms = [this.guardRoom(payload.residentialId)];
    if (payload.propertyId) {
      rooms.push(this.propertyRoom(payload.residentialId, payload.propertyId));
    }
    await this.emitVerifiedToRooms(rooms, REALTIME_EVENTS.ACCESS_EXIT_REGISTERED, payload);
  }

  /**
   * Los rechazos se emiten ÚNICAMENTE a la sala de vigilancia/supervisión del residencial,
   * nunca a residentes ni a otros residenciales.
   */
  async emitAccessEntryDenied(payload: RealtimeAccessEventPayload): Promise<void> {
    await this.emitVerifiedToRooms(
      [this.guardRoom(payload.residentialId)],
      REALTIME_EVENTS.ACCESS_ENTRY_DENIED,
      payload,
    );
  }

  async emitNotificationCreated(notification: NotificationDto): Promise<void> {
    const room = this.userResidentialRoom(notification.userId, notification.residentialId);
    await this.emitVerifiedToRooms([room], REALTIME_EVENTS.NOTIFICATIONS_CREATED, notification);
  }

  async emitNotificationsRead(
    userId: string,
    residentialId: string,
    payload: RealtimeNotificationsReadPayload,
  ): Promise<void> {
    const room = this.userResidentialRoom(userId, residentialId);
    await this.emitVerifiedToRooms([room], REALTIME_EVENTS.NOTIFICATIONS_READ, payload);
  }

  // ===========================================================================
  // DESCONEXIÓN INMEDIATA DE SESIONES REVOCADAS
  // ===========================================================================

  async disconnectSession(sessionId: string): Promise<void> {
    if (!this.server) return;
    const room = this.sessionRoom(sessionId);
    this.server.to(room).emit(REALTIME_EVENTS.SESSION_REVOKED, {
      message: 'Su sesión fue cerrada o cambió de contexto',
    });
    const sockets = await this.server.in(room).fetchSockets();
    for (const sock of sockets) {
      sock.disconnect(true);
    }
  }

  async disconnectUser(userId: string): Promise<void> {
    if (!this.server) return;
    const room = this.userRoom(userId);
    this.server.to(room).emit(REALTIME_EVENTS.SESSION_REVOKED, {
      message: 'Todas sus sesiones fueron cerradas',
    });
    const sockets = await this.server.in(room).fetchSockets();
    for (const sock of sockets) {
      sock.disconnect(true);
    }
  }

  // ===========================================================================
  // HELPERS DE RESOLUCIÓN DE SALAS Y SEGURIDAD
  // ===========================================================================

  async resolveAuthorizedRooms(user: RequestUser): Promise<string[]> {
    const rooms: string[] = [this.sessionRoom(user.sessionId), this.userRoom(user.userId)];

    if (!user.activeResidentialId) {
      return rooms;
    }

    const residentialId = user.activeResidentialId;
    rooms.push(this.userResidentialRoom(user.userId, residentialId));

    const canMonitorResidential =
      user.isPlatformAdmin ||
      user.activePermissions.includes(PermissionCode.ACCESS_EVENTS_READ) ||
      user.activePermissions.includes(PermissionCode.ACCESS_EVENTS_READ_ALL);

    if (canMonitorResidential) {
      rooms.push(this.guardRoom(residentialId));
    }

    // Salas de viviendas propias resueltas exclusivamente desde PostgreSQL con RLS activo
    const now = new Date();
    const residentLinks = await this.prisma.runWithTenantContext(
      { residentialId, isPlatformAdmin: false, actorUserId: user.userId },
      async (tx) =>
        tx.propertyResident.findMany({
          where: {
            residentialId,
            userId: user.userId,
            isActive: true,
            property: { isActive: true },
            AND: [
              { OR: [{ validFrom: null }, { validFrom: { lte: now } }] },
              { OR: [{ validUntil: null }, { validUntil: { gte: now } }] },
            ],
          },
          select: { propertyId: true },
        }),
    );

    for (const link of residentLinks) {
      rooms.push(this.propertyRoom(residentialId, link.propertyId));
    }

    return Array.from(new Set(rooms));
  }

  guardRoom(residentialId: string): string {
    return `guard:${residentialId}`;
  }

  propertyRoom(residentialId: string, propertyId: string): string {
    return `property:${residentialId}:${propertyId}`;
  }

  userResidentialRoom(userId: string, residentialId: string): string {
    return `user:${userId}:residential:${residentialId}`;
  }

  private userRoom(userId: string): string {
    return `user:${userId}`;
  }

  private sessionRoom(sessionId: string): string {
    return `session:${sessionId}`;
  }

  private extractTokenFromHandshake(client: Socket): string | null {
    const cookies = parseCookieHeader(client.handshake.headers?.cookie);
    if (cookies['sac_access_token']) {
      return cookies['sac_access_token'];
    }
    const authHeader = client.handshake.headers?.authorization;
    if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
      return authHeader.slice(7).trim();
    }
    const authToken = client.handshake.auth?.token;
    if (typeof authToken === 'string' && authToken.trim()) {
      return authToken.trim();
    }
    return null;
  }

  private async isSessionStillValid(sessionId: string, userId: string): Promise<boolean> {
    const session = await this.prisma.refreshSession.findFirst({
      where: {
        id: sessionId,
        userId,
        revokedAt: null,
        expiresAt: { gt: new Date() },
      },
      select: { id: true },
    });
    return Boolean(session);
  }

  /**
   * Verifica que cada socket conectado en las salas destino conserve una sesión válida
   * antes de emitir (desconectando sesiones revocadas incluso fuera de AuthService).
   */
  private async emitVerifiedToRooms(
    rooms: string[],
    event: string,
    payload: unknown,
  ): Promise<void> {
    if (!this.server || rooms.length === 0) return;

    const uniqueRooms = Array.from(new Set(rooms));
    const sockets = await this.server.in(uniqueRooms).fetchSockets();
    if (sockets.length === 0) return;

    const sessionIds = Array.from(
      new Set(
        sockets
          .map((s) => (s.data?.user as RequestUser | undefined)?.sessionId)
          .filter((sid): sid is string => Boolean(sid)),
      ),
    );

    const validSessions = await this.prisma.refreshSession.findMany({
      where: {
        id: { in: sessionIds },
        revokedAt: null,
        expiresAt: { gt: new Date() },
      },
      select: { id: true },
    });
    const validSet = new Set(validSessions.map((s) => s.id));

    for (const sock of sockets) {
      const user = sock.data?.user as RequestUser | undefined;
      if (!user || !validSet.has(user.sessionId)) {
        sock.emit(REALTIME_EVENTS.SESSION_REVOKED, {
          message: 'La sesión expiró o fue revocada',
        });
        sock.disconnect(true);
        continue;
      }
      sock.emit(event, payload);
    }
  }
}
