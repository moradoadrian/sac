import { Injectable, NestMiddleware } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { NextFunction, Request, Response } from 'express';
import { ApiMetricsService } from './api-metrics.service';

export interface CorrelatedRequest extends Request {
  correlationId?: string;
}

const SAFE_CORRELATION_ID_REGEX = /^[a-zA-Z0-9._-]{1,64}$/;

export function resolveCorrelationId(rawHeader: string | string[] | undefined): string {
  const candidate = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader;
  const trimmed = candidate?.trim();
  if (trimmed && SAFE_CORRELATION_ID_REGEX.test(trimmed)) {
    return trimmed;
  }
  return randomUUID();
}

@Injectable()
export class CorrelationIdMiddleware implements NestMiddleware {
  constructor(private readonly metrics: ApiMetricsService) {}

  use(req: CorrelatedRequest, res: Response, next: NextFunction): void {
    const correlationId = resolveCorrelationId(
      req.headers['x-request-id'] ?? req.headers['x-correlation-id'],
    );
    req.correlationId = correlationId;
    res.setHeader('X-Request-Id', correlationId);

    const startedAt = Date.now();
    res.on('finish', () => {
      this.metrics.recordRequest(
        req.method,
        req.originalUrl || req.url,
        res.statusCode,
        Date.now() - startedAt,
      );
    });

    next();
  }
}
