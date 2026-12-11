import {
  CallHandler,
  ExecutionContext,
  Injectable,
  Logger,
  NestInterceptor,
} from '@nestjs/common';
import { Response } from 'express';
import { Observable, tap } from 'rxjs';
import { RequestUser } from '../interfaces/request-user.interface';
import { CorrelatedRequest } from '../observability/correlation-id.middleware';

@Injectable()
export class LoggingInterceptor implements NestInterceptor {
  private readonly logger = new Logger('HTTP');

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== 'http') {
      return next.handle();
    }

    const req = context.switchToHttp().getRequest<CorrelatedRequest & { user?: RequestUser }>();
    const res = context.switchToHttp().getResponse<Response>();
    const startedAt = Date.now();
    // Elimina query string de logs para no registrar accidentalmente tokens en parámetros URL
    const sanitizedPath = (req.originalUrl || req.url || '/').split('?')[0];

    return next.handle().pipe(
      tap(() => {
        const durationMs = Date.now() - startedAt;
        this.logger.log(
          JSON.stringify({
            event: 'http_request',
            correlationId: req.correlationId ?? null,
            method: req.method,
            path: sanitizedPath,
            statusCode: res.statusCode,
            durationMs,
            ip: req.ip,
            userId: req.user?.userId ?? null,
            residentialId: req.user?.activeResidentialId ?? null,
          }),
        );
      }),
    );
  }
}
