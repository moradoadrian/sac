import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Response } from 'express';
import { CorrelatedRequest } from '../observability/correlation-id.middleware';

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<CorrelatedRequest>();
    const sanitizedPath = (request.originalUrl || request.url || '/').split('?')[0];
    const correlationId = request.correlationId ?? null;

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let message: string | string[] = 'Error interno del servidor';
    let code = 'INTERNAL_SERVER_ERROR';

    if (exception instanceof HttpException) {
      status = exception.getStatus();
      const res = exception.getResponse();
      if (typeof res === 'string') {
        message = res;
      } else if (typeof res === 'object' && res !== null) {
        const body = res as Record<string, unknown>;
        message = (body.message as string | string[]) ?? exception.message;
        code = (body.error as string) ?? exception.name;
      }
    } else if (exception instanceof Error) {
      this.logger.error(
        JSON.stringify({
          event: 'unhandled_exception',
          correlationId,
          method: request.method,
          path: sanitizedPath,
          errorName: exception.name,
          errorMessage: exception.message,
        }),
      );
    }

    response.status(status).json({
      statusCode: status,
      code,
      message,
      correlationId,
      timestamp: new Date().toISOString(),
      path: sanitizedPath,
    });
  }
}
