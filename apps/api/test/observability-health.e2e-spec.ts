import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { AllExceptionsFilter } from '../src/common/filters/http-exception.filter';
import { LoggingInterceptor } from '../src/common/interceptors/logging.interceptor';

/**
 * Pruebas E2E reales contra Neon `development` para observabilidad, Correlation ID
 * y endpoints de salud/readiness/métricas manteniendo todos los guards activos.
 */
describe('Observability, Health & Readiness (E2E — Neon development)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.use(cookieParser());
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
        transformOptions: { enableImplicitConversion: true },
      }),
    );
    app.useGlobalFilters(new AllExceptionsFilter());
    app.useGlobalInterceptors(new LoggingInterceptor());
    await app.init();
  }, 30_000);

  afterAll(async () => {
    if (app) {
      await app.close();
    }
  });

  it('GET /api/v1/health responde liveness 200 y propaga X-Request-Id', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/v1/health')
      .set('X-Request-Id', 'e2e-corr-12345')
      .expect(200);

    expect(res.headers['x-request-id']).toBe('e2e-corr-12345');
    expect(res.body.status).toBe('ok');
    expect(res.body.service).toBe('sac-api');
  });

  it('GET /api/v1/health/ready verifica conexión real a PostgreSQL (Neon development)', async () => {
    const res = await request(app.getHttpServer()).get('/api/v1/health/ready').expect(200);

    expect(res.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/i);
    expect(res.body.status).toBe('ready');
    expect(res.body.database).toBe('up');
    expect(typeof res.body.dbLatencyMs).toBe('number');
  });

  it('GET /api/v1/health/metrics rechaza peticiones no autenticadas (401) con correlationId en error', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/v1/health/metrics')
      .set('X-Request-Id', 'e2e-unauth-999')
      .expect(401);

    expect(res.headers['x-request-id']).toBe('e2e-unauth-999');
    expect(res.body.correlationId).toBe('e2e-unauth-999');
  });
});
