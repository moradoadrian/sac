import { ServiceUnavailableException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { EventEmitter } from 'node:events';
import { IS_PUBLIC_KEY, PLATFORM_ADMIN_ONLY_KEY } from '../decorators/auth.decorators';
import { ApiMetricsService, sanitizePathForMetrics } from './api-metrics.service';
import {
  CorrelatedRequest,
  CorrelationIdMiddleware,
  resolveCorrelationId,
} from './correlation-id.middleware';
import { HealthController } from '../../health.controller';
import { PrismaService } from '../prisma/prisma.service';

describe('Observability — CorrelationId, ApiMetrics & HealthController', () => {
  it('sanitiza rutas eliminando query strings, UUIDs y segmentos numéricos', () => {
    expect(
      sanitizePathForMetrics(
        '/api/v1/invitations/550e8400-e29b-41d4-a716-446655440000/qr?token=secret123',
      ),
    ).toBe('/api/v1/invitations/:id/qr');
    expect(sanitizePathForMetrics('/api/v1/vehicles/42?page=2')).toBe('/api/v1/vehicles/:num');
  });

  it('valida o genera Correlation ID seguro evitando inyección de cabeceras', () => {
    expect(resolveCorrelationId('req-abc_123.45')).toBe('req-abc_123.45');
    const generated = resolveCorrelationId('bad\r\nheader value with spaces');
    expect(generated).toMatch(/^[0-9a-f-]{36}$/i);
  });

  it('propaga X-Request-Id y registra métricas al finalizar la respuesta HTTP', () => {
    const metrics = new ApiMetricsService();
    const middleware = new CorrelationIdMiddleware(metrics);

    const headers: Record<string, string> = {};
    const resEmitter = new EventEmitter() as EventEmitter & {
      statusCode: number;
      setHeader: (k: string, v: string) => void;
    };
    resEmitter.statusCode = 200;
    resEmitter.setHeader = (k: string, v: string) => {
      headers[k] = v;
    };

    const req = {
      method: 'GET',
      originalUrl: '/api/v1/properties/550e8400-e29b-41d4-a716-446655440000?secret=no',
      headers: { 'x-request-id': 'trace-001' },
    } as unknown as CorrelatedRequest;

    const next = jest.fn();
    middleware.use(req, resEmitter as never, next);

    expect(next).toHaveBeenCalledTimes(1);
    expect(req.correlationId).toBe('trace-001');
    expect(headers['X-Request-Id']).toBe('trace-001');

    resEmitter.emit('finish');
    const snap = metrics.getSnapshot();
    expect(snap.requests.total).toBe(1);
    expect(snap.requests.status2xx).toBe(1);
    expect(snap.topRoutes[0]?.route).toBe('GET /api/v1/properties/:id');
  });

  it('HealthController responde liveness, readiness (200/503) y métricas operativas', async () => {
    const prismaMock = {
      $queryRaw: jest.fn().mockResolvedValue([{ '?column?': 1 }]),
    } as unknown as PrismaService;
    const metrics = new ApiMetricsService();
    metrics.recordRequest('POST', '/api/v1/access-control/entry/qr', 201, 45);
    metrics.recordRequest('POST', '/api/v1/access-control/entry/qr', 500, 120);

    const controller = new HealthController(prismaMock, metrics);

    const live = controller.check();
    expect(live.status).toBe('ok');

    const ready = await controller.readiness();
    expect(ready.status).toBe('ready');
    expect(ready.database).toBe('up');
    expect(typeof ready.dbLatencyMs).toBe('number');

    const stats = controller.getMetrics();
    expect(stats.requests.total).toBe(2);
    expect(stats.requests.status2xx).toBe(1);
    expect(stats.requests.status5xx).toBe(1);

    (prismaMock.$queryRaw as jest.Mock).mockRejectedValueOnce(new Error('DB connection lost'));
    await expect(controller.readiness()).rejects.toThrow(ServiceUnavailableException);
  });

  it('restringe /health/metrics exclusivamente a SUPERADMIN y mantiene /health y /health/ready públicos', () => {
    const reflector = new Reflector();
    expect(reflector.get<boolean>(IS_PUBLIC_KEY, HealthController.prototype.check)).toBe(true);
    expect(reflector.get<boolean>(IS_PUBLIC_KEY, HealthController.prototype.readiness)).toBe(true);
    expect(reflector.get<boolean>(IS_PUBLIC_KEY, HealthController.prototype.getMetrics)).toBeUndefined();
    expect(
      reflector.get<boolean>(PLATFORM_ADMIN_ONLY_KEY, HealthController.prototype.getMetrics),
    ).toBe(true);
  });
});
